// Help chat engine: the saved help topics and learned answers live in the database; the AI (Claude Haiku)
// is asked only when no saved answer fits. It sees the question and a few plain-language help topics, never
// code, page structure or records. Identical copy in ccpc-teachers/lib and ccpc-students/lib.
// Tables: migration_help_chat.sql in ccpc-teachers.
import * as H from './help-core.mjs';

const SB_URL = () => process.env.SUPABASE_URL;
const SB_KEY = () => process.env.SUPABASE_SERVICE_KEY;
const enc = encodeURIComponent;
const MODEL = 'claude-haiku-4-5-20251001';

export async function sb(path, { method = 'GET', body, prefer, schema } = {}) {
  const res = await fetch(`${SB_URL()}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: SB_KEY(), Authorization: `Bearer ${SB_KEY()}`, 'Content-Type': 'application/json',
      ...(schema ? { 'Accept-Profile': schema, 'Content-Profile': schema } : {}),
      ...(method === 'GET' ? {} : { Prefer: prefer || 'return=representation' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : [];
}

// ── small in-memory caches (the chat is read-heavy) ─────────────────────────
const cache = new Map();
async function cached(key, ttlMs, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}
export const forget = () => cache.clear();

const DEFAULT_RULES = { ai_order: ['claude-haiku', 'gemini-flash'], enabled: true, screen_aware: true, per_person_hour: 20, ai_daily_cap: 400, reuse_after: 2, match_min: 0.78, general_staff: true, general_students: false, general_limit: 3, general_hours: 3 };
export const loadRules = () => cached('rules', 20e3, async () => {
  const [row] = await sb('ai_settings?key=eq.help_chat&select=value');
  return { ...DEFAULT_RULES, ...((row && row.value) || {}) };
});
const loadFaqs = () => cached('faqs', 15e3, () =>
  sb('help_faq?status=neq.blocked&select=id,portal,question,answer,status,ask_count,served_count,up,down,source&order=ask_count.desc&limit=2000'));
const loadKb = () => cached('kb', 60e3, () => sb('help_kb?active=eq.true&select=id,portal,topic,body,keywords,active,menu_key&limit=500'));

// Menus an Admin switched Gyany off for: everyone in a portal, a role, or one person (ai_settings key gyany_menus).
const loadMenuRules = () => cached('menus', 20e3, async () => {
  try { const [row] = await sb('ai_settings?key=eq.gyany_menus&select=value'); return (row && row.value) || {}; } catch (_) { return {}; }
});
// `lacking` = menus the person's own screen does not have. Gyany does not explain those either. The browser sends it,
// and it can only ever narrow what is explained.
export async function blockedFor(who, lacking) {
  const set = new Set(await adminBlocked(who));
  const known = new Set(H.menuKeys(who.portal === 'students' ? 'students' : 'teachers'));
  (Array.isArray(lacking) ? lacking : []).slice(0, 80).map(String).forEach(k => { if (known.has(k)) set.add(k); });
  return set;
}
async function adminBlocked(who) {
  const m = await loadMenuRules(), portal = who.portal === 'students' ? 'students' : 'teachers';
  const set = new Set([...((m.all || {})[portal] || []), ...((m.users || {})[who.asker] || [])]);
  if (portal === 'teachers') (Array.isArray(who.roles) && who.roles.length ? who.roles : [who.role_label]).forEach(r => ((m.roles || {})[r] || []).forEach(k => set.add(k)));
  return set;
}

// The AI keys: the ones an Admin saved in the portal settings (AI & Gyany > AI settings), or the server's own settings.
const ENV_KEY = { 'claude-haiku': 'ANTHROPIC_API_KEY', 'gemini-flash': 'GOOGLE_AI_API_KEY' };
export const AI_LABEL = { 'claude-haiku': 'Claude Haiku', 'gemini-flash': 'Gemini' };
const loadKeys = () => cached('keys', 5 * 60e3, async () => {
  let stored = {};
  try {
    const [row] = await sb('system_settings?key=eq.ai_provider_keys&select=value', { schema: 'teacher_staff' });
    stored = (row && row.value) || {};
  } catch (_) { /* use the server settings only */ }
  const out = {};
  for (const id of Object.keys(ENV_KEY)) { const k = stored[id] || process.env[ENV_KEY[id]]; if (k) out[id] = String(k).trim(); }
  return out;
});

// An Admin's personal settings for one person (block the AI, change their limit). null when there are none.
export const userRule = asker => cached('u:' + asker, 30e3, async () => {
  try { return (await sb(`ai_user_rules?asker=eq.${enc(asker)}&select=chat_ai_blocked,chat_per_hour`))[0] || null; } catch (_) { return null; }
});

// The admin's "what should we improve" summary: written from people's own words, with no names.
export async function advise({ suggestions, unknown, disliked }) {
  const list = (title, a) => a.length ? `${title}:\n${a.map(x => '- ' + String(x).replace(/\s+/g, ' ').slice(0, 300)).join('\n')}` : '';
  const system = 'You help the admins of a school website decide what to improve. You are given messages people wrote in the help chat: ideas and complaints, questions the chat could not answer, and questions whose answers got a thumbs down. ' +
    'Group similar items. Write a short plain-language summary: first the top improvements to make (most often mentioned first, with how many people), then help topics that are missing. ' +
    'Use simple words, no technical terms, no names of people, at most 250 words. Use short lines, not tables.';
  const text = [list('IDEAS AND COMPLAINTS', suggestions), list('QUESTIONS THE CHAT COULD NOT ANSWER', unknown), list('ANSWERS PEOPLE MARKED NOT HELPFUL (the question)', disliked)].filter(Boolean).join('\n\n');
  if (!text) return 'Nothing to summarise yet.';
  return (await askAi(system, text, [], await loadRules())).text.replace(/```/g, '').trim().slice(0, 3000);
}

async function callClaude(key, system, question, turns) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 500, temperature: 0.6, system, messages: [...turns.flatMap(t => [{ role: 'user', content: t.question }, { role: 'assistant', content: t.answer }]), { role: 'user', content: question }] }),
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data && data.error && data.error.message) || `AI error ${res.status}`);
  return (data.content || []).map(b => b.text || '').join('').trim();
}

// Google Gemini (the "Gemini Flash" key in the portal settings). Same question, same rules, different company.
async function callGemini(key, system, question, turns) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent', {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [...turns.flatMap(t => [{ role: 'user', parts: [{ text: t.question }] }, { role: 'model', parts: [{ text: t.answer }] }]), { role: 'user', parts: [{ text: question }] }],
      generationConfig: { temperature: 0.6, maxOutputTokens: 4096 }, // the model's own thinking counts toward this, so keep it roomy or answers stop mid-sentence
    }),
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data && data.error && data.error.message) || `AI error ${res.status}`);
  const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
  const text = (parts || []).map(p => p.text || '').join('').trim();
  if (!text) throw new Error('The AI gave no answer');
  return text;
}

// A general question answered with Google Search. Google requires its search suggestions to be shown with the answer.
async function callGeminiWeb(key, system, question, turns) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent', {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [...turns.flatMap(t => [{ role: 'user', parts: [{ text: t.question }] }, { role: 'model', parts: [{ text: t.answer }] }]), { role: 'user', parts: [{ text: question }] }],
      tools: [{ google_search: {} }],
      safetySettings: ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT'].map(category => ({ category, threshold: 'BLOCK_LOW_AND_ABOVE' })),
      generationConfig: { temperature: 0.4, maxOutputTokens: 4096 },
    }),
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data && data.error && data.error.message) || `AI error ${res.status}`);
  const c = data.candidates && data.candidates[0];
  const text = ((c && c.content && c.content.parts) || []).map(p => p.text || '').join('').trim();
  if (!text) throw new Error('The AI gave no answer');
  const g = c.groundingMetadata || {};
  return { text, search: (g.searchEntryPoint && g.searchEntryPoint.renderedContent) || null };
}

// Try the AIs in the admin's order; the first that answers wins. Returns { text, model }.
async function askAi(system, question, turns, rules) {
  const keys = await loadKeys();
  const order = (Array.isArray(rules.ai_order) ? rules.ai_order : DEFAULT_RULES.ai_order).filter(id => ENV_KEY[id]);
  const call = { 'claude-haiku': callClaude, 'gemini-flash': callGemini };
  const errors = [];
  for (const id of order) {
    if (!keys[id]) { errors.push(`${AI_LABEL[id]}: no key saved`); continue; }
    try { return { text: await call[id](keys[id], system, question, turns), model: id }; }
    catch (e) { errors.push(`${AI_LABEL[id]}: ${e.message}`); console.error('help ai', id, e.message); }
  }
  throw new Error(errors.join(' · ') || 'No AI is set up');
}

const clip = (v, n) => String(v == null ? '' : v).slice(0, n);

// Remember whether the AI is answering, so admins can see a warning (for example when the saved Claude key stops working).
let aiState = null, aiNoted = 0;
async function noteAi(ok, message) {
  if (aiState === ok && (ok || Date.now() - aiNoted < 10 * 60e3)) return;
  aiState = ok; aiNoted = Date.now();
  try {
    const at = new Date().toISOString();
    await sb('ai_settings?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { key: 'help_chat_status', value: { ok, at, error: ok ? null : clip(message, 160) }, updated_at: at } });
  } catch (_) { /* a warning only */ }
}

// This person's last few questions and answers (the last two hours): used to understand a short follow-up.
async function recentTurns(asker, limit = 4) {
  const since = new Date(Date.now() - 2 * 3600e3).toISOString();
  const rows = await sb(`help_log?asker=eq.${enc(clip(asker, 60))}&user_cleared=eq.false&source=in.(faq,ai,topic,general)&at=gte.${enc(since)}&select=question,answer&order=id.desc&limit=${limit}`);
  return rows.filter(r => r.answer).reverse().map(r => ({ question: clip(r.question, 300), answer: clip(r.answer, 700) }));
}

// The person's own earlier conversation, oldest first, to show again when the chat is opened.
export async function history(who, limit = 40) {
  const rows = await sb(`help_log?asker=eq.${enc(clip(who.asker, 60))}&user_cleared=eq.false&select=id,at,question,answer,source,faq_id,rating,feedback&order=id.desc&limit=${limit}`);
  return rows.reverse().map(r => ({ id: r.id, at: r.at, question: r.question, answer: r.answer, source: r.source, faq_id: r.faq_id, rating: r.rating, feedback: r.feedback }));
}

export async function clearHistory(who) {
  await sb(`help_log?asker=eq.${enc(clip(who.asker, 60))}&user_cleared=eq.false`, { method: 'PATCH', prefer: 'return=minimal', body: { user_cleared: true } });
  return { ok: true };
}

async function logQuestion(row) {
  try {
    const [r] = await sb('help_log', { method: 'POST', body: row });
    return r && r.id;
  } catch (e) { console.error('help log', e.message); return null; }
}

// A result answered from the saved marks (lib/results-chat.mjs). The marks themselves are not written to the history,
// and the source 'result' keeps the question out of everything that is sent to an AI.
export async function logResult(who, { question, answer, session, refused }) {
  return logQuestion({ portal: who.portal, asker: clip(who.asker, 60), role_label: clip(who.role_label, 40) || null, session: clip(session, 40) || null, question: clip(question, H.MAX_QUESTION), answer, source: refused ? 'refused' : 'result' });
}

// "People who asked A then asked B": strengthen A→B and B→A (one step each way).
async function learnLink(fromId, toId) {
  if (!fromId || !toId || fromId === toId) return;
  try {
    const rows = await sb(`help_links?or=(and(from_id.eq.${fromId},to_id.eq.${toId}),and(from_id.eq.${toId},to_id.eq.${fromId}))&select=from_id,to_id,strength`);
    const have = new Map(rows.map(r => [`${r.from_id}>${r.to_id}`, r.strength]));
    const up = [];
    for (const [a, b] of [[fromId, toId], [toId, fromId]]) {
      up.push({ from_id: a, to_id: b, strength: (have.get(`${a}>${b}`) || 0) + 1 });
    }
    await sb('help_links?on_conflict=from_id,to_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: up });
  } catch (e) { console.error('help link', e.message); }
}

// Questions to offer after an answer: admin and learned links first, then look-alikes.
export async function relatedFor(faqId, question, portal, limit = 4, blocked = null) {
  const faqs = await loadFaqs();
  const byId = new Map(faqs.map(f => [f.id, f]));
  const out = [];
  const seen = new Set(faqId ? [faqId] : []);
  if (faqId) {
    try {
      const links = await sb(`help_links?from_id=eq.${faqId}&hidden=eq.false&select=to_id,strength,manual&order=manual.desc,strength.desc&limit=12`);
      for (const l of links) {
        const f = byId.get(l.to_id);
        if (f && (f.portal === 'both' || f.portal === portal) && !seen.has(f.id)) { out.push({ id: f.id, question: f.question }); seen.add(f.id); }
      }
    } catch (_) { /* no links yet */ }
  }
  if (out.length < limit && question) {
    for (const m of H.matchFaq(question, faqs, portal, limit + 2)) {
      if (out.length >= limit) break;
      if (!seen.has(m.faq.id) && m.score < 0.98 && H.canReuse(m.faq, DEFAULT_RULES)) { out.push({ id: m.faq.id, question: m.faq.question }); seen.add(m.faq.id); }
    }
  }
  const kbAll = blocked && blocked.size ? await loadKb() : null;
  return out.filter(x => !kbAll || !H.blockedByMenu(x.question, kbAll, portal, blocked)).slice(0, limit);
}

export async function suggest({ portal, q, blocked = null }) {
  const kbAll = blocked && blocked.size ? await loadKb() : null;
  const allowed = f => !kbAll || !H.blockedByMenu(f.question, kbAll, portal, blocked);
  const faqs = (await loadFaqs()).filter(f => (H.canReuse(f, DEFAULT_RULES) || f.status === 'approved') && allowed(f));
  const typed = clip(q, H.MAX_QUESTION).trim();
  if (typed.length < 2) {
    const top = faqs.filter(f => f.portal === 'both' || f.portal === portal).slice(0, 5);
    return top.map(f => ({ id: f.id, question: f.question }));
  }
  return H.suggestFaq(typed, faqs, portal, 5).map(m => ({ id: m.faq.id, question: m.faq.question }));
}

async function bump(faq, patch) {
  try { await sb(`help_faq?id=eq.${faq.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { ...patch, last_asked_at: new Date().toISOString() } }); forget(); } catch (_) { /* counts only */ }
}

// One question in, one answer out. `who` = { portal, asker, role_label }.
export async function ask(who, { question, faq_id, session, prev_faq_id, screen, lacking }) {
  const portal = who.portal === 'students' ? 'students' : 'teachers';
  const rules = await loadRules();
  const blocked = await blockedFor(who, lacking);             // menus Gyany may not help this person with
  const blockedLabels = new Set(H.MENUS[portal].filter(m => blocked.has(m[0])).map(m => m[1].toLowerCase()));
  let scr = rules.screen_aware === false ? null : H.cleanScreen(screen);   // menu, tab and button names on the person's screen
  const onBlockedPage = !!scr && blockedLabels.has(scr.page.toLowerCase());
  scr = H.filterScreen(scr, blockedLabels);
  const actions = text => H.pointActions(text, scr);
  const q = clip(question, H.MAX_QUESTION).replace(/\s+/g, ' ').trim();
  let sg = H.suggestionKind(q) ? { suggestion: q.slice(0, 300), suggestion_status: 'new' } : {};
  const base = { portal, asker: clip(who.asker, 60), role_label: clip(who.role_label, 40) || null, session: clip(session, 40) || null };
  if (!rules.enabled) return { answer: `The help chat is switched off for now. Please ask ${H.askWho(portal)} or the school office.`, source: 'error' };
  if (q.length < 2) return { answer: 'Please type your question.', source: 'error' };
  if (H.isGreeting(q)) {                                          // saved as 'chat': part of the conversation, never counted as a question
    const answer = H.greetingText(q, portal);
    await logQuestion({ ...base, question: q, answer, source: 'chat' });
    return { answer, source: 'faq', suggestions: await suggest({ portal, q: '', blocked }) };
  }
  const chat = H.smallTalk(q, portal);                            // thanks, bye, "who are you": answered at once, no AI, saved as 'chat'
  if (chat) {
    await logQuestion({ ...base, question: q, answer: chat.text, source: 'chat' });
    return { answer: chat.text, source: 'faq', ...(['ack', 'identity', 'howru'].includes(chat.kind) ? { suggestions: await suggest({ portal, q: '', blocked }) } : {}) };
  }

  // fair use: a limit for each person per hour
  const hourAgo = new Date(Date.now() - 3600e3).toISOString();
  const urule = await userRule(base.asker);
  const hourLimit = urule && urule.chat_per_hour != null ? urule.chat_per_hour : rules.per_person_hour;
  const recent = await sb(`help_log?asker=eq.${enc(base.asker)}&at=gte.${enc(hourAgo)}&source=not.in.(limit,chat,result)&select=id&limit=${hourLimit + 1}`);
  if (recent.length >= hourLimit) {
    const id = await logQuestion({ ...base, ...sg, question: q, answer: H.BUSY_TEXT, source: 'limit' });
    return { answer: `You have asked many questions in the last hour. Please wait a little and ask again, or ask ${H.askWho(portal)}.`, source: 'limit', log_id: id };
  }

  if (H.suggestionKind(q) === 'pure') {                   // an idea with no question in it: save it and say thanks
    const id = await logQuestion({ ...base, ...sg, question: q, answer: H.ideaThanksText(q, portal), source: 'suggestion' });
    return { answer: H.ideaThanksText(q, portal), source: 'suggestion', log_id: id, suggestions: await suggest({ portal, q: '', blocked }) };
  }

  if (H.needsCare(q)) {                                           // someone may be unsafe: a fixed, caring reply, never an AI one
    const text = H.careText(q);
    const id = await logQuestion({ ...base, question: q, answer: text, source: 'refused' });
    return { answer: text, source: 'refused', log_id: id };
  }

  if (H.isOffLimits(q)) {
    const refusal = H.refusalText(q, portal);
    const id = await logQuestion({ ...base, ...sg, question: q, answer: refusal, source: 'refused' });
    return { answer: refusal, source: 'refused', log_id: id };
  }

  const kbAll = await loadKb();
  if (blocked.size && (H.blockedByMenu(q, kbAll, portal, blocked) || (onBlockedPage && H.isDeictic(q)))) {   // a menu an Admin switched off for this person
    const text = H.menuBlockedText(q, portal);
    const id = await logQuestion({ ...base, ...sg, question: q, answer: text, source: 'refused' });
    return { answer: text, source: 'refused', log_id: id };
  }

  const faqs = await loadFaqs();
  let hit = null;
  if (faq_id) {                                           // a suggested question was tapped: show its saved answer
    const f = faqs.find(x => x.id === Number(faq_id) && (x.portal === 'both' || x.portal === portal));
    if (f && (H.canReuse(f, rules) || f.status === 'approved')) hit = { faq: f, score: 1 };
  }
  const turns = await recentTurns(base.asker).catch(() => []);
  const kb = blocked.size ? kbAll.filter(t => !blocked.has(t.menu_key)) : kbAll;   // blocked menus' topics are never used
  const follow = turns.length > 0 && !faq_id && (H.startsLikeFollowUp(q) || (H.isShort(q) && !H.matchTopics(q, kb, portal, 1).length));   // understood from the previous question, not on its own
  const deictic = !!scr && H.isDeictic(q);                 // "what can I do on this page?": depends on the screen, so no saved answer
  if (!hit && !follow && !deictic) {
    const best = H.matchFaq(q, faqs, portal, 1)[0];
    if (best && best.score >= rules.match_min && H.canReuse(best.faq, rules)) hit = best;
  }
  if (hit) {
    await bump(hit.faq, { ask_count: hit.faq.ask_count + 1, served_count: hit.faq.served_count + 1 });
    const id = await logQuestion({ ...base, ...sg, question: q, answer: hit.faq.answer, source: 'faq', faq_id: hit.faq.id, score: Number(hit.score.toFixed(3)) });
    await learnLink(prev_faq_id && Number(prev_faq_id), hit.faq.id);
    return { answer: hit.faq.answer, source: 'faq', log_id: id, faq_id: hit.faq.id, related: await relatedFor(hit.faq.id, q, portal, 4, blocked), actions: actions(hit.faq.answer) };
  }

  // nothing saved fits: ask the AI, but only with the few help topics that look relevant
  const topics = H.matchTopics(`${follow ? `${turns[turns.length - 1].question} ${q}` : q}${deictic && scr.page ? ' ' + scr.page : ''}`, kb, portal, 4).map(m => m.topic);
  const useScreen = !!scr && (deictic || !topics.length);   // the screen names fill the gap when no help topic fits
  let text = null, failed = false, aiModel = null;
  const aiOff = (Array.isArray(rules.ai_order) && rules.ai_order.length === 0) || !!(urule && urule.chat_ai_blocked);   // an Admin switched the chat's AI off, for everyone or for this person
  if ((topics.length || useScreen) && aiOff) {
    failed = true;                                        // no AI: show the closest help topic as it is written
  } else if (topics.length || useScreen) {
    const dayAgo = new Date(Date.now() - 24 * 3600e3).toISOString();
    const used = await sb(`help_log?source=in.(ai,general)&at=gte.${enc(dayAgo)}&select=id&limit=${rules.ai_daily_cap + 1}`);
    if (used.length < rules.ai_daily_cap) {
      try {
        const got = await askAi(H.buildSystemPrompt({ portal, topics, role: who.role_label, screen: useScreen ? scr : null }), q, turns, rules);
        aiModel = got.model;
        let reply = got.text;
        const sm = reply.match(/\n?[ \t]*SUGGESTION:[ \t]*([^\n]+)\s*$/i);   // the AI noticed an idea or a problem
        if (sm) { sg = { suggestion: clip(sm[1], 300).trim() || q.slice(0, 300), suggestion_status: 'new' }; reply = reply.slice(0, sm.index); }
        noteAi(true);
        text = reply.trim() === H.NO_ANSWER_TAG || reply.includes(H.NO_ANSWER_TAG) ? null : H.cleanAnswer(reply);
      } catch (e) { failed = true; console.error('help ai', e.message); noteAi(false, e.message); }
    } else failed = true;
  }

  if (text && (follow || useScreen)) {                    // depends on the earlier question or on this screen: answer it, but do not save it as a standalone answer
    const id = await logQuestion({ ...base, ...sg, question: q, answer: text, source: 'ai', ai_model: aiModel });
    return { answer: text, source: 'ai', log_id: id, related: await relatedFor(null, q, portal, 4, blocked), actions: actions(text) };
  }

  if (text) {
    // learn it: attach to a near-identical saved question, or save a new one
    let faq = H.matchFaq(q, faqs, portal, 1)[0];
    if (faq && faq.score >= 0.9) {
      faq = faq.faq;
      await bump(faq, { ask_count: faq.ask_count + 1 });
    } else {
      const [row] = await sb('help_faq', { method: 'POST', body: { portal: topics.every(t => t.portal === portal) ? portal : 'both', question: q, q_norm: H.normQuestion(q), answer: text, source: 'ai', status: 'auto' } });
      faq = row; forget();
    }
    const id = await logQuestion({ ...base, ...sg, question: q, answer: text, source: 'ai', faq_id: faq.id, ai_model: aiModel });
    await learnLink(prev_faq_id && Number(prev_faq_id), faq.id);
    return { answer: text, source: 'ai', log_id: id, faq_id: faq.id, related: await relatedFor(faq.id, q, portal, 4, blocked), actions: actions(text) };
  }

  if (failed && topics.length) {                          // AI is unavailable: show the closest help topic as it is written
    const t = topics[0];
    const body = H.topicAnswer(t, q, portal);
    const id = await logQuestion({ ...base, ...sg, question: q, answer: body, source: 'topic' });
    return { answer: body, source: 'topic', log_id: id, related: await relatedFor(null, q, portal, 4, blocked), actions: actions(body) };
  }

  // not a portal question: one sentence from the web, where an Admin allows it (never saved as a learned answer)
  let capped = false;
  if (!failed && !deictic && !aiOff && (portal === 'students' ? rules.general_students === true : rules.general_staff !== false)) {
    const since = new Date(Date.now() - rules.general_hours * 3600e3).toISOString();
    const mine = await sb(`help_log?asker=eq.${enc(base.asker)}&source=eq.general&at=gte.${enc(since)}&select=id&limit=${rules.general_limit}`);
    capped = mine.length >= rules.general_limit;
    const got = capped ? null : await general(q, portal, turns, rules);
    if (got && got.care) {
      const text = H.careText(q);
      const id = await logQuestion({ ...base, question: q, answer: text, source: 'refused' });
      return { answer: text, source: 'refused', log_id: id };
    }
    if (got) {
      const id = await logQuestion({ ...base, ...sg, question: q, answer: got.text, source: 'general', ai_model: 'gemini-flash' });
      return { answer: got.text, source: 'general', log_id: id, note: H.generalNote(q, portal), search: got.search };
    }
  }

  // past the limit it still goes to "To answer", in case it was a real portal question
  const unk = H.unknownText(q, portal) + (capped ? ` (General questions are limited to ${rules.general_limit} every ${rules.general_hours} hours.)` : '');
  const id = await logQuestion({ ...base, ...sg, question: q, answer: unk, source: 'unknown' });
  return { answer: unk, source: 'unknown', log_id: id, related: await relatedFor(null, q, portal, 4, blocked) };
}

async function general(q, portal, turns, rules) {
  const order = Array.isArray(rules.ai_order) ? rules.ai_order : DEFAULT_RULES.ai_order;
  if (!order.includes('gemini-flash')) return null;
  try {
    const dayAgo = new Date(Date.now() - 24 * 3600e3).toISOString();
    const used = await sb(`help_log?source=in.(ai,general)&at=gte.${enc(dayAgo)}&select=id&limit=${rules.ai_daily_cap + 1}`);
    if (used.length >= rules.ai_daily_cap) return null;
    const key = (await loadKeys())['gemini-flash'];
    if (!key) return null;
    const got = await callGeminiWeb(key, H.buildGeneralPrompt({ portal }), q, turns);
    if (got.text.includes(H.CARE_TAG)) return { care: true };
    if (got.text.includes(H.NO_ANSWER_TAG)) return null;
    return { text: H.oneSentence(got.text), search: got.search };
  } catch (e) { console.error('help web', e.message); return null; }
}

// "Did this solve your problem?" The ticked boxes are kept, and they count as a thumbs up or down.
export async function feedback(who, { log_id, choices }) {
  const picked = H.cleanFeedback(choices);
  if (!picked.length) return { ok: false };
  const r = await rate(who, { log_id, value: picked[0] === 'solved' ? 1 : -1 });
  if (!r.ok) return r;
  await sb(`help_log?id=eq.${Number(log_id) || 0}&asker=eq.${enc(clip(who.asker, 60))}`, { method: 'PATCH', prefer: 'return=minimal', body: { feedback: picked.join(',') } });
  return { ok: true };
}

// The welcome card: shown once to each person, the first time they open the portal after Gyany arrived.
export async function introCheck(who) {
  const rules = await loadRules();
  if (!rules.enabled) return { show: false };
  const rows = await sb(`help_intro?asker=eq.${enc(clip(who.asker, 60))}&select=asker&limit=1`);
  return { show: rows.length === 0 };
}
export async function introDone(who) {
  await sb('help_intro?on_conflict=asker', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { asker: clip(who.asker, 60) } });
  return { ok: true };
}

// Thumbs up / down on an answer. Changing your mind moves the count, it never counts twice.
export async function rate(who, { log_id, value }) {
  const v = Number(value) > 0 ? 1 : -1;
  const [row] = await sb(`help_log?id=eq.${Number(log_id) || 0}&asker=eq.${enc(clip(who.asker, 60))}&select=id,rating,faq_id`);
  if (!row) return { ok: false };
  if (row.rating === v) return { ok: true };
  await sb(`help_log?id=eq.${row.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { rating: v } });
  if (row.faq_id) {
    const [f] = await sb(`help_faq?id=eq.${row.faq_id}&select=id,up,down`);
    if (f) {
      const patch = { up: f.up, down: f.down };
      if (row.rating === 1) patch.up -= 1;
      if (row.rating === -1) patch.down -= 1;
      if (v === 1) patch.up += 1; else patch.down += 1;
      await sb(`help_faq?id=eq.${f.id}`, { method: 'PATCH', prefer: 'return=minimal', body: patch });
      forget();
    }
  }
  return { ok: true };
}
