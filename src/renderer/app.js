/* global duck */
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let state = null;
let busy = false;
let cur = null;        // the duck message being written
const toolEls = new Map();

// ---------- small Markdown renderer (escaped first, so model output cannot inject HTML) ----------
function md(src) {
  const parts = String(src).split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g);
  let html = '';
  for (let i = 0; i < parts.length; i += 3) {
    html += inline(parts[i]);
    if (parts[i + 2] != null) html += '<pre><code>' + esc(parts[i + 2].replace(/\n$/, '')) + '</code></pre>';
  }
  return html;
}
function inline(t) {
  const lines = esc(t).split('\n');
  let out = '', list = null;
  const close = () => { if (list) { out += '</' + list + '>'; list = null; } };
  for (const l of lines) {
    const h = /^(#{1,4})\s+(.*)/.exec(l);
    const ul = /^\s*[-*]\s+(.*)/.exec(l);
    const ol = /^\s*\d+[.)]\s+(.*)/.exec(l);
    if (h) { close(); out += '<h3>' + fmt(h[2]) + '</h3>'; }
    else if (ul) { if (list !== 'ul') { close(); out += '<ul>'; list = 'ul'; } out += '<li>' + fmt(ul[1]) + '</li>'; }
    else if (ol) { if (list !== 'ol') { close(); out += '<ol>'; list = 'ol'; } out += '<li>' + fmt(ol[1]) + '</li>'; }
    else if (!l.trim()) { close(); }
    else { close(); out += '<p>' + fmt(l) + '</p>'; }
  }
  close();
  return out;
}
function fmt(s) {
  return s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
}

// ---------- chat ----------
function scroll() { const l = $('#log'); l.scrollTop = l.scrollHeight; }
function clearWelcome() { const w = document.querySelector('.welcome'); if (w) w.remove(); }

function addUser(text, pics) {
  clearWelcome();
  const m = el('div', 'msg user'); const b = el('div', 'bubble', text);
  for (const p of pics || []) { const i = el('img'); i.src = p.data; i.title = p.path; i.onclick = () => zoom(p.data); b.appendChild(i); }
  m.appendChild(b); $('#log').appendChild(m); scroll();
}
function duckMsg() {
  clearWelcome();
  const m = el('div', 'msg duck');
  const av = el('img', 'av'); av.src = '../../assets/duck.svg'; m.appendChild(av);
  const body = el('div', 'body'); m.appendChild(body);
  $('#log').appendChild(m);
  cur = { body, text: null, raw: '' };
  return cur;
}
function textBlock() {
  if (!cur) duckMsg();
  if (!cur.text) { cur.text = el('div', 'text typing'); cur.raw = ''; cur.body.appendChild(cur.text); }
  return cur.text;
}
function status(text, err) { if (!cur) duckMsg(); cur.body.appendChild(el('div', 'status' + (err ? ' err' : ''), text)); scroll(); }

function argSummary(name, a) {
  if (a.command) return a.command;
  if (a.path && a.old_string) return a.path;
  return a.path || a.pattern || a.query || a.url || a.window || a.kind || a.name || a.note || JSON.stringify(a);
}

async function showImage(container, p) {
  const data = await duck.imageData(p);
  if (!data) return;
  const img = el('img', 'shot'); img.src = data; img.title = p;
  img.onclick = () => zoom(data);
  container.appendChild(img); scroll();
}
function zoom(src) { const z = el('div', 'zoom'); const i = el('img'); i.src = src; z.appendChild(i); z.onclick = () => z.remove(); document.body.appendChild(z); }

duck.onEvent((e) => {
  switch (e.type) {
    case 'thinking': if (!cur) duckMsg(); textBlock(); break;
    case 'token': { const t = textBlock(); cur.raw += e.text; t.innerHTML = md(cur.raw); scroll(); break; }
    case 'assistant_done':
      if (cur && cur.text) { cur.text.classList.remove('typing'); if (!cur.raw.trim()) cur.text.remove(); cur.text = null; }
      break;
    case 'knowledge': if (!cur) duckMsg(); cur.body.appendChild(el('div', 'kb', '📚 Using notes: ' + e.hits.join(' · '))); break;
    case 'tool': {
      if (!cur) duckMsg();
      const d = el('details', 'tool');
      const s = el('summary');
      s.appendChild(el('span', 'name', e.name));
      s.appendChild(el('span', 'arg', argSummary(e.name, e.args)));
      const st = el('span', 'st', '…'); s.appendChild(st);
      d.appendChild(s);
      const pre = el('pre'); pre.textContent = JSON.stringify(e.args, null, 2); d.appendChild(pre);
      cur.body.appendChild(d);
      toolEls.set(e.id, { d, st, pre });
      scroll();
      break;
    }
    case 'tool_result': {
      const t = toolEls.get(e.id);
      if (!t) break;
      t.st.textContent = e.ok ? '✓' : '✗'; t.st.className = 'st ' + (e.ok ? 'ok' : 'bad');
      const out = el('pre'); out.textContent = e.text.length > 20000 ? e.text.slice(0, 20000) + '\n…' : e.text; t.d.appendChild(out);
      if (!e.ok) t.d.open = true;
      break;
    }
    case 'image': if (cur) showImage(cur.body, e.path); break;
    case 'screentests': break;
    case 'stats': if (e.usage && e.usage.timings) $('#stats').textContent = Math.round(e.usage.timings.predicted_per_second) + ' tokens/s · ' + (e.usage.prompt_tokens || e.usage.timings.prompt_n || 0) + ' in context'; break;
    case 'status': status(e.text); break;
    case 'error':
      status('Problem: ' + e.text, true);
      if (e.gpuBusy) {
        const b = el('button', 'small', 'Wait for the GPU'); b.title = 'Check every 30 seconds until the graphics card is free, then send this again. Other programs are never stopped.';
        b.onclick = () => { b.disabled = true; waitForGpu(() => { setBusy(true); duckMsg(); duck.send(e.retry || ''); }); };
        cur.body.appendChild(b);
      }
      break;
    case 'done': setBusy(false); if (cur && cur.text) cur.text.classList.remove('typing'); cur = null; refresh(); break;
  }
});

function setBusy(b) { busy = b; $('#sendBtn').disabled = b; $('#stopBtn').hidden = !b; }

$('#form').onsubmit = async (ev) => {
  ev.preventDefault();
  let text = $('#input').value.trim();
  if ((!text && !attached.length) || busy) return;
  if (!text) text = 'Look at the attached picture and tell me what you see.';
  const pics = attached.splice(0);
  renderAttached();
  $('#input').value = '';
  addUser(text, pics);
  setBusy(true);
  duckMsg();
  await duck.send(text, pics.map((p) => p.path));
};

// ---------- pictures: attach or paste (saved in the project's .codeduck/screens/shots/) ----------
const attached = []; // { path, data }
async function addPicture(file) {
  if (!/^image\/(png|jpeg)$/.test(file.type)) { alert('Only PNG and JPG pictures can be attached.'); return; }
  const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
  const r = await duck.saveImage(data, file.name || 'pasted');
  if (!r.ok) { alert(r.error); return; }
  attached.push({ path: r.path, data });
  renderAttached();
}
function renderAttached() {
  const box = $('#attachList'); box.innerHTML = ''; box.hidden = !attached.length;
  attached.forEach((p, i) => {
    const t = el('div', 'thumb'); const img = el('img'); img.src = p.data; img.title = p.path; t.appendChild(img);
    const x = el('button', null, '×'); x.type = 'button'; x.title = 'Remove'; x.onclick = () => { attached.splice(i, 1); renderAttached(); }; t.appendChild(x);
    box.appendChild(t);
  });
}
$('#attachBtn').onclick = () => $('#attachFile').click();
$('#attachFile').onchange = async () => { for (const f of $('#attachFile').files) await addPicture(f); $('#attachFile').value = ''; };
$('#input').addEventListener('paste', async (e) => {
  const items = (e.clipboardData && e.clipboardData.items) || [];
  const files = [...items].filter((i) => i.kind === 'file' && /^image\//.test(i.type)).map((i) => i.getAsFile());
  if (!files.length) return;
  e.preventDefault();
  for (const f of files) await addPicture(f);
});

// ---------- waiting for a busy graphics card ----------
let gpuWaiting = false;
async function waitForGpu(after) {
  if (gpuWaiting) return;
  gpuWaiting = true;
  const note = $('#gpuNote'); note.hidden = false; note.innerHTML = '';
  note.appendChild(el('span', null, 'Waiting for the graphics card...'));
  const c = el('button', 'small ghost', 'Stop waiting'); c.onclick = () => duck.cancelGpuWait(); note.appendChild(c);
  $('#dot').className = 'dot loading';
  const r = await duck.startModel($('#modelSel').value, { wait: true });
  gpuWaiting = false; note.hidden = true;
  if (r.ok) { if (after) after(); } else if (!r.stopped) alert('Could not start the model:\n' + r.error);
  refresh();
}
duck.onGpuWait((t) => { const s = document.querySelector('#gpuNote span'); if (s) s.textContent = t; });
$('#input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#form').requestSubmit(); } });
$('#stopBtn').onclick = () => duck.stop();
$('#newBtn').onclick = async () => { await duck.newChat(); $('#log').innerHTML = ''; welcome(); };

function welcome() {
  const w = el('div', 'welcome');
  w.innerHTML = '<img src="../../assets/duck.svg" alt=""><h1>Quack. What are we building?</h1><p>Code Duck runs on your own graphics card. Pick a project folder, then ask it to read, fix, build or test something.</p><div class="chips" id="chips"></div>';
  $('#log').appendChild(w);
  chips();
}
function chips() {
  const c = $('#chips'); if (!c) return;
  c.innerHTML = '';
  for (const t of ['Explain what this project does', 'Run the tests and fix what fails', 'Take a screenshot of http://localhost:3000 and check it looks right', 'Find TODOs and list them']) {
    const b = el('button', null, t); b.onclick = () => { $('#input').value = t; $('#input').focus(); }; c.appendChild(b);
  }
}

// ---------- permission dialog ----------
let permReq = null;
duck.onPermission((req) => {
  permReq = req;
  const what = { write: 'change a file', exec: 'run a command' }[req.kind] || req.kind;
  $('#permTitle').textContent = 'Code Duck wants to ' + what;
  const b = $('#permBody'); b.innerHTML = '';
  if (req.danger) b.appendChild(el('p', 'danger', '⚠ This command can delete or publish things. Check it carefully.'));
  if (req.security) { b.appendChild(el('p', null, '🛡 Security check of the code being sent:')); b.appendChild(el('pre', /^PASSED/.test(req.security) ? 'add' : 'del', req.security)); }
  if (req.args.command) { b.appendChild(el('p', null, 'Command (in ' + (state && state.cwd) + '):')); b.appendChild(el('pre', null, req.args.command)); }
  else if (req.preview) {
    b.appendChild(el('p', null, req.preview.path));
    if (req.preview.before != null) { b.appendChild(el('pre', 'del', req.preview.before)); }
    b.appendChild(el('pre', 'add', req.preview.after));
  } else b.appendChild(el('pre', null, JSON.stringify(req.args, null, 2)));
  $('#permAlways').textContent = req.kind === 'write' ? 'Yes, and stop asking for file edits' : 'Yes, and stop asking for commands';
  $('#permAlways').hidden = !!req.danger;
  $('#perm').hidden = false;
  // Safety: a key press that was meant for the chat box must never approve an action.
  // Focus goes to "No", and the buttons only work after a short pause.
  permShownAt = Date.now();
  if (document.activeElement) document.activeElement.blur();
  $('#permNo').focus();
});
let permShownAt = 0;
function answer(ok, always) { if (!permReq) return; if (ok && Date.now() - permShownAt < 700) return; duck.answer({ id: permReq.id, ok, always }); permReq = null; $('#perm').hidden = true; refresh(); }
$('#permYes').onclick = () => answer(true);
$('#permNo').onclick = () => answer(false);
$('#permAlways').onclick = () => answer(true, permReq.kind === 'write' ? 'edits' : 'auto');

// ---------- header ----------
async function refresh() {
  state = await duck.state();
  const s = state.settings;
  $('#folderName').textContent = state.cwd;
  $('#folderBtn').title = state.cwd;
  const sel = $('#modelSel');
  if (!sel.options.length) for (const m of s.models) sel.appendChild(new Option(m.name + ' — ' + m.maker, m.id));
  sel.value = state.server.model || s.model;
  $('#permSel').value = s.permissionMode;
  const ps = $('#profileSel');
  if (ps.options.length === 1) for (const a of state.agents) ps.appendChild(new Option(a.name, a.id));
  ps.value = state.profile || '';
  const dot = $('#dot');
  dot.className = 'dot' + (state.server.up ? ' up' : state.server.loading ? ' loading' : '');
  dot.title = state.server.up ? 'Model running at ' + state.server.url : 'Model not running';
  $('#modelBtn').textContent = state.server.up ? 'Stop' : 'Start';
  renderModels();
}
$('#folderBtn').onclick = async () => { const d = await duck.setFolder(); if (d) { $('#log').innerHTML = ''; welcome(); refresh(); } };
$('#profileSel').onchange = async () => { await duck.setProfile($('#profileSel').value); $('#log').innerHTML = ''; welcome(); };
$('#permSel').onchange =() => duck.settings({ permissionMode: $('#permSel').value });
$('#modelSel').onchange = () => duck.settings({ model: $('#modelSel').value });
$('#modelBtn').onclick = async () => {
  const btn = $('#modelBtn'); btn.disabled = true;
  if (state.server.up) await duck.stopModel();
  else {
    $('#dot').className = 'dot loading';
    const r = await duck.startModel($('#modelSel').value);
    if (!r.ok && r.gpuBusy) {
      if (confirm(r.error + '\n\nWait for the GPU? Code Duck checks every 30 seconds (up to ' + (state.settings.gpuWaitMinutes || 20) + ' minutes) and starts as soon as there is room. Other programs are never stopped.')) { btn.disabled = false; waitForGpu(); return; }
      if (confirm('Load it now instead, split between the graphics card and normal memory?\n\nIt uses only the free part of the card and runs the rest from RAM: it works, but answers come several times slower.')) {
        const r2 = await duck.startModel($('#modelSel').value, { split: true });
        if (!r2.ok) alert('Could not start the model:\n' + r2.error);
      }
    } else if (!r.ok) alert('Could not start the model:\n' + r.error);
  }
  btn.disabled = false; refresh();
};

// ---------- tabs ----------
document.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab));
  if (b.dataset.tab === 'tests') loadTests();
  if (b.dataset.tab === 'knowledge') loadKnowledge();
  if (b.dataset.tab === 'notebook') loadNotebook();
});

// ---------- tests tab ----------
async function loadTests() {
  const t = await duck.testsList();
  $('#testsCwd').textContent = t.cwd;
  const list = $('#testList'); list.innerHTML = '';
  if (!t.found.length) list.appendChild(el('div', 'hint', 'No tests found in this folder. Ask Code Duck to add some, or list commands in .codeduck/tests.json.'));
  for (const f of t.found) {
    const it = el('div', 'item');
    const g = el('div', 'grow'); g.appendChild(el('div', null, f.kind)); g.appendChild(el('div', 'sub', f.command || f.note)); it.appendChild(g);
    if (f.command) {
      const b = el('button', 'small', 'Run');
      b.onclick = async () => {
        b.disabled = true; const out = $('#testOut'); out.hidden = false; out.textContent = 'Running ' + f.command + ' ...';
        const r = await duck.testsRun(f.command);
        out.textContent = (r.code === 0 ? 'PASSED' : r.timedOut ? 'TIME LIMIT' : 'FAILED (exit ' + r.code + ')') + '\n\n' + r.output;
        b.disabled = false;
      };
      it.appendChild(b);
    }
    list.appendChild(it);
  }
  $('#stJson').value = JSON.stringify(t.screen.length ? t.screen : [
    { name: 'home', url: 'http://localhost:3000/', wait: 3000, threshold: 0.01, ask: 'Does the page show its normal content with no error message?' },
  ], null, 2);
  $('#stFile').textContent = t.screenFile;
}
async function runScreen(update) {
  const box = $('#stResults'); box.innerHTML = '<div class="hint">Taking pictures…</div>';
  const res = await duck.screenTestsRun(null, update);
  box.innerHTML = '';
  if (!res.length) { box.innerHTML = '<div class="hint">No screen tests yet. Click "Edit list", adjust the example and save.</div>'; return; }
  for (const r of res) {
    const c = el('div', 'card ' + (r.pass ? 'pass' : 'fail'));
    const h = el('div', 'row'); h.appendChild(el('span', 'badge ' + (r.pass ? 'pass' : 'fail'), r.pass ? 'PASS' : 'FAIL')); h.appendChild(el('b', null, r.name)); c.appendChild(h);
    for (const n of r.notes) c.appendChild(el('div', 'hint', n));
    if (r.visionAnswer) c.appendChild(el('div', 'hint', '👁 ' + r.visionAnswer));
    if (r.consoleErrors && r.consoleErrors.length) c.appendChild(el('pre', 'out small', r.consoleErrors.join('\n')));
    for (const p of [r.latest, r.pass ? null : r.diff].filter(Boolean)) {
      const d = await duck.imageData(p); if (!d) continue;
      const img = el('img'); img.src = d; img.title = p; img.onclick = () => zoom(d); c.appendChild(img);
    }
    box.appendChild(c);
  }
}
$('#stRun').onclick = () => runScreen(false);
$('#stUpdate').onclick = () => { if (confirm('Save the current pictures as the approved baseline?')) runScreen(true); };
$('#stEditBtn').onclick = () => { $('#stEdit').hidden = !$('#stEdit').hidden; };
$('#stSave').onclick = async () => {
  try { const tests = JSON.parse($('#stJson').value); const f = await duck.screenTestsSave(Array.isArray(tests) ? tests : tests.tests); $('#stFile').textContent = 'Saved: ' + f; }
  catch (e) { alert('That is not valid JSON: ' + e.message); }
};

// ---------- knowledge tab ----------
async function loadKnowledge(info) {
  const k = info || (await duck.state()).knowledge;
  const l = $('#kSources'); l.innerHTML = '';
  for (const s of k.sources) {
    const it = el('div', 'item'); const g = el('div', 'grow');
    g.appendChild(el('div', null, s.name)); g.appendChild(el('div', 'sub', s.missing ? 'folder not found' : s.files + ' file(s)'));
    it.appendChild(g); l.appendChild(it);
  }
  l.appendChild(el('div', 'hint', k.chunks + ' searchable sections in total.'));
}
$('#kRebuild').onclick = async () => loadKnowledge(await duck.rebuildKnowledge());
async function kSearch() {
  const r = await duck.searchKnowledge($('#kQuery').value);
  const box = $('#kResults'); box.innerHTML = '';
  if (!r.length) box.appendChild(el('div', 'hint', 'Nothing found.'));
  for (const h of r) { const d = el('div', 'kres'); d.appendChild(el('b', null, h.heading)); d.appendChild(el('div', 'hint', h.source + ' · score ' + h.score)); d.appendChild(el('pre', null, h.text)); box.appendChild(d); }
}
$('#kSearch').onclick = kSearch;
$('#kQuery').addEventListener('keydown', (e) => { if (e.key === 'Enter') kSearch(); });

// ---------- model tab ----------
function renderModels() {
  const box = $('#models'); box.innerHTML = '';
  for (const m of state.settings.models) {
    const it = el('div', 'item'); const g = el('div', 'grow');
    g.appendChild(el('div', null, m.name + ' — ' + m.maker + (m.vision ? ' · sees pictures' : '') + (state.server.model === m.id && state.server.up ? ' · running' : '')));
    g.appendChild(el('div', 'sub', m.gguf + ' · context ' + m.ctx + ' tokens · ' + m.licence));
    it.appendChild(g); box.appendChild(it);
  }
  $('#modelProblems').textContent = state.problems.length ? '⚠ ' + state.problems.join('; ') : 'Models run with llama.cpp. Settings, private knowledge and the notebook are in %APPDATA%\\CodeDuck';
}
duck.onServerLog((t) => { const l = $('#serverLog'); l.textContent = (l.textContent + t).slice(-20000); l.scrollTop = l.scrollHeight; });

// ---------- security check button (tests tab) ----------
$('#secBtn').onclick = async () => {
  const b = $('#secBtn'); b.disabled = true; $('#secState').textContent = 'Checking ' + (state && state.cwd) + ' (packages too; can take a minute)...';
  const r = await duck.securityCheck();
  const out = $('#secOut'); out.hidden = false;
  out.textContent = r.ok ? r.report : 'The check could not run: ' + r.error;
  out.className = 'out' + (r.ok && !r.passed ? ' err' : '');
  $('#secState').textContent = r.ok ? (r.passed ? 'No high-risk problems.' : 'High-risk problems found: ask Code Duck in the chat to fix them.') : '';
  b.disabled = false;
};

// ---------- newer models button (model tab) ----------
$('#scoutBtn').onclick = async () => {
  const b = $('#scoutBtn'); b.disabled = true; $('#scoutState').textContent = 'Looking on Hugging Face (about a minute)...';
  const r = await duck.modelScout();
  const box = $('#scoutList'); box.innerHTML = '';
  b.disabled = false;
  if (!r.ok) { $('#scoutState').textContent = 'Could not check: ' + r.error; return; }
  $('#scoutState').textContent = r.candidates.length ? r.candidates.length + ' candidate(s). Saved to notebook/models.md.' : 'Nothing new that fits this PC. Saved to notebook/models.md.';
  for (const c of r.candidates) {
    const it = el('div', 'item'); const g = el('div', 'grow');
    g.appendChild(el('div', null, c.id + ' — ' + c.maker + ' · ' + c.sizeB + 'B · ' + c.fit + (c.vision ? ' · sees pictures' : '') + (c.coding ? ' · coding model' : '')));
    g.appendChild(el('div', 'sub', c.repo + '/' + c.file + ' · ' + c.gb + ' GB · licence ' + c.licence + (c.licenceOk ? '' : ' (CHECK LICENCE)') + ' · ' + c.created));
    it.appendChild(g);
    const ask = el('button', 'small ghost', 'Ask in chat'); ask.title = 'Puts an install request in the chat box. Code Duck still asks your permission before downloading.';
    ask.onclick = () => {
      $('#input').value = 'Install the model ' + c.id + ' (' + c.repo + '/' + c.file + ', ' + c.gb + ' GB, licence ' + c.licence + ') as an extra model, then run the eval on it.';
      document.querySelector('.tabs button[data-tab="chat"]').click(); $('#input').focus();
    };
    it.appendChild(ask); box.appendChild(it);
  }
  for (const e of r.errors || []) box.appendChild(el('div', 'hint', 'Could not check ' + e));
};

// ---------- notebook tab ----------
let nb = null, nbView = 'notes';
async function loadNotebook() {
  nb = await duck.notebookRead();
  $('#nbDir').textContent = nb.dir;
  showNotebook();
}
function showNotebook() {
  if (!nb) return;
  document.querySelectorAll('.nbsel').forEach((b) => { const on = b.dataset.nb === nbView; b.classList.toggle('on', on); b.classList.toggle('ghost', !on); });
  const file = { notes: nb.notesFile, project: nb.projectFile, models: nb.modelsFile }[nbView];
  const text = nb[nbView];
  $('#nbFile').textContent = file;
  $('#nbText').innerHTML = text ? md(text) : '<p class="hint">' + esc(nbView === 'project' ? 'No notes yet for ' + nb.cwd + '. Code Duck adds some when it learns something about this project.' : 'Nothing written yet.') + '</p>';
}
document.querySelectorAll('.nbsel').forEach((b) => b.onclick = () => { nbView = b.dataset.nb; showNotebook(); });
$('#nbReload').onclick = loadNotebook;
$('#nbOpen').onclick = () => { if (nb) duck.openPath({ notes: nb.notesFile, project: nb.projectFile, models: nb.modelsFile }[nbView]); };

chips();
refresh();
