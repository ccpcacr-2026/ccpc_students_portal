// Value of the day: a moving line at the bottom of the page, a focus card, and (staff managers) the list itself.
// Same file in both portals. <script src="/js/daily-value.js" data-app="teacher|student">
(function () {
  if (window.CCPC_VALUE) return;
  var me = document.currentScript, STAFF = me && me.getAttribute('data-app') === 'teacher';
  var value = null, manage = false, rows = [], lastAt = 0, busy = false;
  var phone = function () { return window.matchMedia('(max-width: 767px)').matches; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var el = function (id) { return document.getElementById(id); };
  var dateText = function (iso) { var d = new Date(iso + 'T00:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); };

  // Each weekday has its own colour (Sunday first): the two ends of the card's heading and a light tint for its text area.
  var DAY_COLOURS = [['#b91c1c', '#9d174d', '#fef2f2'], ['#1d4ed8', '#3730a3', '#eff6ff'], ['#047857', '#115e59', '#ecfdf5'],
    ['#6d28d9', '#86198f', '#f5f3ff'], ['#c2410c', '#92400e', '#fff7ed'], ['#0e7490', '#1e40af', '#ecfeff'], ['#be185d', '#6b21a8', '#fdf2f8']];
  function dayColour() { var d = new Date((value && value.date) + 'T00:00:00'); return DAY_COLOURS[isNaN(d) ? 1 : d.getDay()]; }

  function call(action, data) {
    var opts = STAFF
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(Object.assign({ action: action }, data || {})) }
      : { cache: 'no-store' };
    return fetch('/api/daily-value', opts).then(function (r) { return r.json(); }).then(function (j) {
      if (j.result !== 'success') throw new Error(j.message || 'Could not load.');
      return j;
    });
  }
  function signedIn() {
    if (STAFF) { var a = el('app-screen'); return !!a && !a.classList.contains('hidden'); }
    var n = el('bottom-nav-container'); return !!n && n.children.length > 0;
  }

  function css() {
    if (el('dvCss')) return;
    var st = document.createElement('style'); st.id = 'dvCss';
    st.textContent = '#dvBar{display:flex;align-items:center;gap:8px;height:40px;padding:0 8px;background:#0f172a;color:#fff;flex:none;overflow:hidden;z-index:30;font-family:inherit}'
      + '#dvBar.fixed{position:fixed;left:0;right:0;bottom:0}'
      + '#dvBtn{flex:none;border:0;border-radius:999px;background:#f59e0b;color:#111827;font-weight:900;font-size:11px;text-transform:uppercase;letter-spacing:.04em;padding:0 12px;height:30px;cursor:pointer;white-space:nowrap}'
      + '#dvTrack{flex:1;min-width:0;overflow:hidden;white-space:nowrap;border:0;background:none;color:#fff;font:inherit;font-size:13px;font-weight:700;text-align:left;height:40px;cursor:pointer;padding:0}'
      + '#dvMove{display:inline-block;padding-left:100%;animation:dvMove linear infinite}#dvTrack:hover #dvMove,#dvTrack:focus-visible #dvMove{animation-play-state:paused}'
      + '@keyframes dvMove{to{transform:translateX(-100%)}}'
      + '@media(prefers-reduced-motion:reduce){#dvMove{animation:none;padding-left:0;display:block;overflow:hidden;text-overflow:ellipsis}}'
      + '#dvBtn:focus-visible,#dvTrack:focus-visible{outline:2px solid #fbbf24;outline-offset:-2px}'
      + 'body.dv-on #gy-btn{margin-bottom:40px}body.dv-pad{padding-bottom:40px}'
      + '.dv-ov{position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,.72);display:flex;align-items:center;justify-content:center;padding:14px}'
      + '.dv-card{background:#fff;color:#0f172a;border-radius:22px;width:100%;max-width:640px;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.35)}'
      + '.dv-head{background:linear-gradient(135deg,#0f766e,#1e40af);color:#fff;padding:18px 20px;text-align:center}'
      + '.dv-head .k{font-size:11px;font-weight:900;letter-spacing:.14em;text-transform:uppercase;opacity:.85}'
      + '.dv-head h2{margin:8px 0 2px;font-size:26px;line-height:1.3;font-weight:900;color:#fff}.dv-head h3{margin:0;font-size:15px;font-weight:700;opacity:.92;color:#fff}.dv-head .d{margin-top:8px;font-size:12px;font-weight:700;opacity:.8}'
      + '.dv-body{padding:16px 20px;overflow:auto;font-size:15px;line-height:1.75;white-space:pre-wrap;overflow-wrap:anywhere;flex:1}'
      + '.dv-foot{display:flex;gap:8px;padding:12px 16px;border-top:1px solid #e2e8f0;flex-wrap:wrap}'
      + '.dv-b{border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:12px;font:inherit;font-size:13px;font-weight:800;padding:0 14px;min-height:44px;cursor:pointer}'
      + '.dv-b.pri{background:#0f766e;border-color:#0f766e;color:#fff;flex:1}.dv-b.del{color:#b91c1c;border-color:#fecaca}'
      + '.dv-card.wide{max-width:980px;height:92vh}'
      + '.dv-tools{display:flex;gap:8px;flex-wrap:wrap;padding:12px 16px;border-bottom:1px solid #e2e8f0;align-items:center}'
      + '.dv-in{border:1.5px solid #cbd5e1;border-radius:12px;padding:10px 12px;font:inherit;font-size:14px;color:#0f172a;background:#fff;width:100%;box-sizing:border-box;min-height:44px}'
      + '.dv-list{flex:1;overflow:auto;padding:8px 16px}.dv-t{width:100%;border-collapse:collapse;font-size:13px}.dv-t th{position:sticky;top:-8px;background:#f1f5f9;text-align:left;padding:8px;font-size:11px;text-transform:uppercase}.dv-t td{border-bottom:1px solid #e2e8f0;padding:8px;vertical-align:top}'
      + '.dv-row{border:1px solid #e2e8f0;border-radius:14px;padding:10px 12px;margin-bottom:8px}.dv-row b{display:block;font-size:14px}.dv-acts{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}.dv-acts .dv-b{min-height:38px;font-size:12px}'
      + '.dv-lab{display:block;font-size:11px;font-weight:900;text-transform:uppercase;color:#475569;margin:10px 0 4px}'
      + '@media(max-width:767px){.dv-ov{padding:0;align-items:flex-end}.dv-card{border-radius:22px 22px 0 0;max-height:94vh}.dv-card.wide{height:100%;max-height:100%;border-radius:0}.dv-head h2{font-size:22px}}'
      // a phone gets a slim strip that can be folded to a thin handle; it steps aside while typing
      + '#dvHide,#dvOpen{display:none;border:0;background:none;color:#cbd5e1;font:inherit;font-weight:900;cursor:pointer}'
      + '@media(max-width:767px){#dvBar{height:28px;gap:6px;padding:0 4px 0 6px}#dvBtn{height:20px;font-size:9px;padding:0 8px}#dvTrack{height:28px;font-size:11.5px}#dvHide{display:block;flex:none;width:34px;height:28px;font-size:13px}'
      + '#dvBar.small{height:18px;padding:0}#dvOpen{display:block;width:100%;height:18px;font-size:10px}body.dv-on #gy-btn{margin-bottom:28px}body.dv-pad{padding-bottom:28px}body.dv-min #gy-btn{margin-bottom:18px}body.dv-pad.dv-min{padding-bottom:18px}html.kb-open #dvBar{display:none}}'
      + '@media print{#dvBar,.dv-ov{display:none!important}}';
    document.head.appendChild(st);
  }

  function removeBar() { var b = el('dvBar'); if (b) b.remove(); document.body.classList.remove('dv-on', 'dv-pad', 'dv-min'); }
  function small() { try { return !!value && phone() && localStorage.getItem('ccpc_value_small') === value.date; } catch (e) { return false; } }
  function fold(yes) { try { if (yes) localStorage.setItem('ccpc_value_small', value.date); else localStorage.removeItem('ccpc_value_small'); } catch (e) {} drawBar(); }
  function drawBar() {
    if (!value && !(STAFF && manage)) { removeBar(); return; }
    css();
    var bar = el('dvBar');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'dvBar';
      var host = STAFF ? el('app-screen') : null;
      if (host) host.appendChild(bar); else { bar.className = 'fixed'; document.body.appendChild(bar); }
    }
    document.body.classList.add('dv-on');
    if (!STAFF) {
      document.body.classList.add('dv-pad');
      var nav = el('bottom-nav-container'); bar.style.bottom = (nav ? nav.offsetHeight : 0) + 'px';
    }
    var label = value ? (value.upcoming ? 'Next value' : 'Today’s value') : 'Add values';
    var min = small();
    bar.classList.toggle('small', min); document.body.classList.toggle('dv-min', min);
    if (min) {
      bar.innerHTML = '<button type="button" id="dvOpen">★ ' + esc(label) + ' ▴</button>';
      bar.style.borderTop = '2px solid ' + dayColour()[0];
      el('dvOpen').onclick = function () { fold(false); };
      return;
    }
    var text = value ? [value.title_bn || value.title, value.title_bn && value.title !== value.title_bn ? value.title : '', (value.detail || '').replace(/\s+/g, ' ').trim()].filter(Boolean).join('  •  ') : 'No values in the list yet. Tap to add them.';
    bar.innerHTML = '<button type="button" id="dvBtn">★ ' + esc(label) + '</button><button type="button" id="dvTrack" aria-label="' + esc(label + ': ' + text) + '"><span id="dvMove">' + esc(text) + '</span></button>' + (value ? '<button type="button" id="dvHide" aria-label="Make this line smaller">▾</button>' : '');
    if (value) el('dvHide').onclick = function () { fold(true); };
    // one steady speed whatever the length, and the first words already on screen at the start
    var whole = el('dvMove').offsetWidth || 1, seen = el('dvTrack').clientWidth * 0.75, secs = Math.max(12, whole / 60);
    el('dvMove').style.animationDuration = secs + 's';
    el('dvMove').style.animationDelay = -secs * Math.min(seen / whole, 0.9) + 's';
    var c = dayColour();
    el('dvBtn').style.background = c[0]; el('dvBtn').style.color = '#fff'; bar.style.borderTop = '3px solid ' + c[0];
    el('dvBtn').onclick = el('dvTrack').onclick = function () { if (value) focusCard(); else manager(); };
  }

  function overlay(id, html, wide) {
    close(id);
    var o = document.createElement('div'); o.id = id; o.className = 'dv-ov';
    o.innerHTML = '<div class="dv-card' + (wide ? ' wide' : '') + '" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.appendChild(o);
    o.addEventListener('click', function (e) { if (e.target === o) close(id); });
    return o;
  }
  function close(id) { var o = el(id); if (o) o.remove(); }

  function focusCard() {
    if (!value) return;
    css();
    var o = overlay('dvCard', '<div class="dv-head"><div class="k">' + (value.upcoming ? 'Next working day’s value' : 'Today’s value') + '</div>'
      + '<h2>' + esc(value.title_bn || value.title) + '</h2>' + (value.title_bn && value.title !== value.title_bn ? '<h3>' + esc(value.title) + '</h3>' : '')
      + '<div class="d">' + esc(dateText(value.date)) + ' · ' + value.number + ' of ' + value.total + '</div></div>'
      + '<div class="dv-body">' + esc(value.detail) + '</div>'
      + '<div class="dv-foot"><button type="button" class="dv-b" data-size>A+ Bigger text</button>' + (manage ? '<button type="button" class="dv-b" data-manage>Manage values</button>' : '') + '<button type="button" class="dv-b pri" data-close>Close</button></div>');
    var c = dayColour(), body = o.querySelector('.dv-body'), size = 15, main = o.querySelector('[data-close]');
    o.querySelector('.dv-head').style.background = 'linear-gradient(135deg,' + c[0] + ',' + c[1] + ')';
    body.style.background = c[2];
    main.style.background = main.style.borderColor = c[0];
    o.querySelector('[data-size]').onclick = function () { size = size >= 24 ? 15 : size + 3; body.style.fontSize = size + 'px'; };
    o.querySelector('[data-close]').onclick = function () { close('dvCard'); };
    var m = o.querySelector('[data-manage]'); if (m) m.onclick = function () { close('dvCard'); manager(); };
    o.querySelector('[data-close]').focus();
  }

  // ── staff managers: the list ──
  function manager() {
    css();
    var o = overlay('dvManage', '<div class="dv-tools"><b style="font-size:17px;flex:1">Values of the day</b><button type="button" class="dv-b" data-close>✕ Close</button></div>'
      + '<div class="dv-tools"><button type="button" class="dv-b pri" style="flex:none" data-add>+ Add a value</button><button type="button" class="dv-b" data-import>⬆ Import Excel</button><button type="button" class="dv-b" data-template>⬇ Sample file</button>'
      + '<input class="dv-in" style="flex:1 1 180px;width:auto" placeholder="Search" data-search><input type="file" accept=".xlsx,.xls,.csv" hidden data-file></div>'
      + '<div class="dv-list" id="dvList">Loading…</div>', true);
    o.querySelector('[data-close]').onclick = function () { close('dvManage'); };
    o.querySelector('[data-add]').onclick = function () { form(null); };
    o.querySelector('[data-search]').oninput = function () { drawList(this.value); };
    var file = o.querySelector('[data-file]');
    o.querySelector('[data-import]').onclick = function () { file.value = ''; file.click(); };
    file.onchange = function () { if (file.files[0]) readFile(file.files[0]); };
    o.querySelector('[data-template]').onclick = sample;
    call('list').then(function (j) { rows = j.values; drawList(''); }).catch(fail);
  }
  function fail(e) { var l = el('dvList'); if (l) l.innerHTML = '<p style="color:#b91c1c;font-weight:800">' + esc(e.message) + '</p>'; else alert(e.message); }
  function done(j) { if (j.values) rows = j.values; var s = document.querySelector('#dvManage [data-search]'); drawList(s ? s.value : ''); load(true); }

  function drawList(q) {
    var box = el('dvList'); if (!box) return;
    q = String(q || '').toLowerCase();
    var shown = rows.filter(function (r) { return !q || (r.title + ' ' + r.title_bn + ' ' + r.detail).toLowerCase().indexOf(q) >= 0; });
    if (!rows.length) { box.innerHTML = '<p>No values yet. Add one, or import an Excel file.</p>'; return; }
    var acts = function (r) { return '<div class="dv-acts"><button type="button" class="dv-b" data-edit="' + r.id + '">Edit</button><button type="button" class="dv-b" data-use="' + r.id + '">Use today</button><button type="button" class="dv-b del" data-del="' + r.id + '">Delete</button></div>'; };
    var mark = function (r) { return value && value.id === r.id ? ' <span style="background:#fde68a;border-radius:6px;padding:0 6px;font-size:10px;font-weight:900">' + (value.upcoming ? 'NEXT' : 'TODAY') + '</span>' : ''; };
    box.innerHTML = phone()
      ? shown.map(function (r) { return '<div class="dv-row"><b>' + r.position + '. ' + esc(r.title_bn || r.title) + mark(r) + '</b><div style="font-size:12px;color:#475569">' + esc(r.title_bn ? r.title : '') + '</div>' + acts(r) + '</div>'; }).join('')
      : '<table class="dv-t"><thead><tr><th>Serial</th><th>Value</th><th>Key points</th><th></th></tr></thead><tbody>' + shown.map(function (r) { return '<tr><td><b>' + r.position + '</b></td><td style="width:32%"><b>' + esc(r.title_bn || r.title) + '</b>' + mark(r) + '<div style="color:#475569">' + esc(r.title_bn ? r.title : '') + '</div></td><td style="color:#334155">' + esc(r.detail.slice(0, 160)) + (r.detail.length > 160 ? '…' : '') + '</td><td style="width:230px">' + acts(r) + '</td></tr>'; }).join('') + '</tbody></table>';
    box.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var id = Number(b.dataset.edit || b.dataset.use || b.dataset.del), r = rows.filter(function (x) { return x.id === id; })[0];
      if (!r) return;
      if (b.dataset.edit) return form(r);
      if (b.dataset.use) { if (confirm('Show “' + (r.title_bn || r.title) + '” as today’s value? The list continues from here.')) call('use_today', { id: id }).then(function (j) { value = j.value; drawBar(); done({}); }).catch(function (x) { alert(x.message); }); return; }
      if (confirm('Delete “' + (r.title_bn || r.title) + '” from the list?')) call('remove', { id: id }).then(done).catch(function (x) { alert(x.message); });
    };
  }

  function form(r) {
    var o = overlay('dvForm', '<div class="dv-tools"><b style="font-size:16px;flex:1">' + (r ? 'Edit value' : 'Add a value') + '</b><button type="button" class="dv-b" data-close>✕ Close</button></div>'
      + '<div style="padding:4px 16px 12px;overflow:auto"><label class="dv-lab">Serial (leave empty for the end)</label><input class="dv-in" type="number" min="1" data-f="position" value="' + (r ? r.position : '') + '">'
      + '<label class="dv-lab">Value (English)</label><input class="dv-in" data-f="title" value="' + esc(r ? r.title : '') + '">'
      + '<label class="dv-lab">Value (বাংলা)</label><input class="dv-in" data-f="title_bn" value="' + esc(r ? r.title_bn : '') + '">'
      + '<label class="dv-lab">Key points to discuss</label><textarea class="dv-in" rows="8" data-f="detail">' + esc(r ? r.detail : '') + '</textarea></div>'
      + '<div class="dv-foot"><button type="button" class="dv-b pri" data-save>Save</button></div>');
    o.querySelector('[data-close]').onclick = function () { close('dvForm'); };
    var save = o.querySelector('[data-save]');
    save.onclick = function () {
      var data = { id: r ? r.id : null };
      o.querySelectorAll('[data-f]').forEach(function (x) { data[x.dataset.f] = x.value; });
      save.disabled = true;
      call('save', data).then(function (j) { close('dvForm'); done(j); }).catch(function (x) { save.disabled = false; alert(x.message); });
    };
  }

  function xlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
      s.onload = function () { ok(window.XLSX); }; s.onerror = function () { no(new Error('Could not load the Excel reader.')); };
      document.head.appendChild(s);
    });
  }
  var HEAD = ['Serial', 'Value (English)', 'Value (Bangla)', 'Key points'];
  function sample() {
    xlsx().then(function (X) {
      var wb = X.utils.book_new(), ws = X.utils.aoa_to_sheet([HEAD, [1, 'Punctuality', 'সময়ানুবর্তিতা', 'Why being on time matters.']]);
      ws['!cols'] = [{ wch: 8 }, { wch: 34 }, { wch: 30 }, { wch: 70 }];
      X.utils.book_append_sheet(wb, ws, 'Values'); X.writeFile(wb, 'values-sample.xlsx');
    }).catch(function (e) { alert(e.message); });
  }
  function readFile(f) {
    xlsx().then(function (X) { return f.arrayBuffer().then(function (buf) {
      var wb = X.read(buf, { type: 'array' }), table = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      var at = function (names) { var h = (table[0] || []).map(function (x) { return String(x).toLowerCase(); }); for (var i = 0; i < h.length; i++) if (names.some(function (n) { return h[i].indexOf(n) >= 0; })) return i; return -1; };
      var bn = at(['bangla', 'বাংলা']), serial = at(['serial', 'sl']), detail = at(['key point', 'detail', 'discuss']);
      var title = -1, head = (table[0] || []).map(function (x) { return String(x).toLowerCase(); });
      head.forEach(function (h, i) { if (title < 0 && i !== bn && i !== serial && i !== detail && /value|topic|title|english/.test(h)) title = i; });
      if (title < 0 && bn < 0) throw new Error('The first row must have column names, such as Serial, Value, Key points. Use the sample file.');
      var data = table.slice(1).map(function (r) { return { serial: serial < 0 ? '' : r[serial], title: title < 0 ? '' : r[title], title_bn: bn < 0 ? '' : r[bn], detail: detail < 0 ? '' : r[detail] }; })
        .filter(function (r) { return String(r.title).trim() || String(r.title_bn).trim(); });
      if (!data.length) throw new Error('No values were found in the file.');
      var replace = rows.length ? confirm(data.length + ' values found.\n\nOK = REPLACE the current ' + rows.length + ' values\nCancel = add them after the current ones') : true;
      if (rows.length && !confirm((replace ? 'Replace all ' + rows.length + ' current values with ' : 'Add ') + data.length + ' values from the file?')) return;
      return call('import', { rows: data, mode: replace ? 'replace' : 'append' }).then(function (j) { done(j); alert(j.added + ' values saved.'); });
    }); }).catch(function (e) { alert(e.message); });
  }

  // ── load and keep current ──
  function load(force) {
    if (!signedIn()) { removeBar(); return; }
    if (busy || (!force && Date.now() - lastAt < 15 * 60e3)) { if (!el('dvBar') && lastAt) drawBar(); return; }
    busy = true;
    call('today').then(function (j) {
      busy = false; lastAt = Date.now(); value = j.value; manage = !!j.manage; drawBar();
      // once a day, on the first visit, bring the value to the front
      if (value && !value.upcoming) {
        var seen = ''; try { seen = localStorage.getItem('ccpc_value_seen') || ''; } catch (e) {}
        if (seen !== value.date) { try { localStorage.setItem('ccpc_value_seen', value.date); } catch (e) {} focusCard(); }
      }
    }).catch(function () { busy = false; lastAt = Date.now() - 14 * 60e3; });
  }
  window.CCPC_VALUE = { show: focusCard, manage: manager, refresh: function () { load(true); } };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') ['dvForm', 'dvCard', 'dvManage'].some(function (id) { if (el(id)) { close(id); return true; } return false; }); });
  var was = false;
  setInterval(function () { var now = signedIn(); if (now !== was) { was = now; if (now) load(true); else { removeBar(); close('dvCard'); close('dvManage'); close('dvForm'); lastAt = 0; value = null; manage = false; } } else if (now) load(false); }, 2000);
})();
