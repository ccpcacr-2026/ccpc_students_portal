// Gyany, the help chat, for signed-in students and guardians. The student is read from the signed pass
// issued at login (never from the request body). The chat itself (saved answers, help topics, Claude Haiku,
// limits) is in lib/help-engine.mjs, shared with the staff portal. The AI never sees code, page structure or records.
// A question about the student's own result is answered first, without AI, by lib/results-chat.mjs.
import { NextResponse } from 'next/server';
import { verifyQuizToken } from '../../../lib/quiz-token.mjs';
import * as E from '../../../lib/help-engine.mjs';
import { askOwn, LOG_TEXT } from '../../../lib/results-chat.mjs';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const studentId = verifyQuizToken(body.token);
    if (!studentId) return NextResponse.json({ result: 'error', code: 'reauth', message: 'Please sign in again to use the help chat.' }, { status: 401 });
    const who = { asker: 's:' + studentId, role_label: 'Student', portal: 'students' };
    const p = body.payload || {};
    const session = String(body.session || '').slice(0, 40);
    switch (body.action) {
      case 'ask': {
        const question = String(p.question || '').slice(0, 400);
        if (question && !p.faq_id && (await E.loadRules()).enabled !== false) {
          const got = await askOwn(path => E.sb(path, { schema: 'student' }), studentId, question);
          if (got) {
            const log_id = await E.logResult(who, { question, answer: got.refused ? got.answer : LOG_TEXT, session, refused: got.refused });
            return NextResponse.json({ result: 'success', answer: got.answer, source: 'result', log_id });
          }
        }
        return NextResponse.json({ result: 'success', ...(await E.ask(who, { question: p.question, faq_id: p.faq_id, prev_faq_id: p.prev_faq_id, screen: p.screen, lacking: p.lacking, session })) });
      }
      case 'suggest': return NextResponse.json({ result: 'success', items: await E.suggest({ portal: who.portal, q: p.q, blocked: await E.blockedFor(who, p.lacking) }) });
      case 'feedback': return NextResponse.json({ result: 'success', ...(await E.feedback(who, { log_id: p.log_id, choices: p.choices })) });
      case 'rate':    return NextResponse.json({ result: 'success', ...(await E.rate(who, { log_id: p.log_id, value: p.value })) });
      case 'history': return NextResponse.json({ result: 'success', items: await E.history(who) });
      case 'clear':   return NextResponse.json({ result: 'success', ...(await E.clearHistory(who)) });
      case 'intro_check': return NextResponse.json({ result: 'success', ...(await E.introCheck(who)) });
      case 'intro_done':  return NextResponse.json({ result: 'success', ...(await E.introDone(who)) });
      default:        return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 404 });
    }
  } catch (err) {
    console.error('help-chat error', err.message);
    return NextResponse.json({ result: 'error', message: 'Gyany could not answer just now. Please try again.' }, { status: 500 });
  }
}
