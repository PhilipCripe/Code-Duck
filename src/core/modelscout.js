// Finds newer local models that could replace or join Code Duck's current ones.
// Rules: approved (non-Chinese, non-Russian) makers only; must fit the graphics card (12 GB by default); GGUF for llama.cpp;
// licence must allow commercial use. Nothing is downloaded without the owner's yes, existing models are
// never removed or changed (backwards compatible), and a new model only becomes the default after it
// passes the eval suite at least as well as the current default.
const fs = require('fs');
const path = require('path');
const config = require('./config');
const notebook = require('./notebook');

const HF = 'https://huggingface.co';
const MAKERS = {
  mistralai: 'Mistral AI (France)', google: 'Google (USA)', 'meta-llama': 'Meta (USA)', microsoft: 'Microsoft (USA)',
  'ibm-granite': 'IBM (USA)', allenai: 'Allen Institute for AI (USA)', HuggingFaceTB: 'Hugging Face (France/USA)', nvidia: 'NVIDIA (USA)',
};
// Developers the owner excludes, judged by name of the model or what it is built on.
const BLOCK = /qwen|qwq|deepseek|glm|chatglm|kimi|moonshot|\byi[-_]|internlm|baichuan|minimax|hunyuan|ernie|doubao|seed-?oss|step-?\d|xverse|telechat|aquila|gigachat|yandex|kandinsky|wan2|cogvlm|minicpm|intern-?vl|skywork/i;
// Applied when the owner's settings exclude Chinese/Russian makers (settings.excludedModelMakers).
function blocked(id) { const ex = (config.load().excludedModelMakers || []).join(' '); return /china|russia/i.test(ex) && BLOCK.test(id); }
// GGUF publishers trusted to convert faithfully (llama.cpp's own org first).
const PUBLISHERS = ['ggml-org', 'mistralai', 'google', 'bartowski', 'lmstudio-community', 'unsloth', 'microsoft', 'ibm-granite', 'nvidia'];
const OK_LICENCES = /apache-2\.0|mit|gemma|llama3|llama4|bsd|cc-by-4\.0|openrail|mistral|nvidia-open-model-license|other/i;

// Size limits follow this PC's graphics card memory (NVIDIA: measured; otherwise settings.gpuMemoryGb, default 12).
// A model file fits fully when about 3.2 GB stays free for the 24k context; up to +3.5 GB more runs partly on the CPU.
let GPU_FULL_GB = 8.8;
let GPU_SPLIT_GB = 15.5;
async function measureGpu() {
  let gb = config.load().gpuMemoryGb || 12;
  try { const g = await require('./modelserver').gpuFree(); if (g && g.totalMiB) gb = g.totalMiB / 1024; } catch { /* keep default */ }
  GPU_FULL_GB = +(gb - 3.2).toFixed(1);
  GPU_SPLIT_GB = +(gb + 3.5).toFixed(1);
  return gb;
}

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'CodeDuck/0.1' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(url + ' -> ' + r.status);
  return r.json();
}

function sizeB(id) { const m = /(?:^|[-_ ])(\d+(?:\.\d+)?)\s*[bB](?:[-_ ]|$)/.exec(id); return m ? +m[1] : null; }

async function bestGguf(baseId) {
  const name = baseId.split('/')[1];
  const found = await getJson(HF + '/api/models?search=' + encodeURIComponent(name) + '&filter=gguf&sort=downloads&direction=-1&limit=20');
  // only well-known converters: an unknown uploader's GGUF could be broken or tampered with
  const repos = found.map((m) => m.id).filter((id) => !blocked(id) && PUBLISHERS.includes(id.split('/')[0]))
    .sort((a, b) => rank(a) - rank(b));
  for (const repo of repos.slice(0, 4)) {
    let tree;
    try { tree = await getJson(HF + '/api/models/' + repo + '/tree/main?recursive=true'); } catch { continue; }
    const ggufs = tree.filter((f) => f.type === 'file' && /\.gguf$/i.test(f.path));
    const mmproj = ggufs.filter((f) => /mmproj/i.test(f.path)).sort((a, b) => (/f16|bf16/i.test(a.path) ? 0 : 1) - (/f16|bf16/i.test(b.path) ? 0 : 1))[0];
    const pick = ['Q4_K_M', 'Q4_K_S', 'IQ4_XS', 'Q4_0', 'Q5_K_M'].map((q) => ggufs.find((f) => !/mmproj/i.test(f.path) && f.path.toUpperCase().includes(q) && !/-0000[2-9]-of-/.test(f.path))).find(Boolean);
    if (pick) return { repo, file: pick.path, gb: +((pick.lfs ? pick.lfs.size : pick.size) / 1e9).toFixed(2), mmproj: mmproj ? mmproj.path : null };
  }
  return null;
  function rank(id) { const i = PUBLISHERS.indexOf(id.split('/')[0]); return i < 0 ? 99 : i; }
}

async function licenceOf(id) {
  try { const j = await getJson(HF + '/api/models/' + id); return (j.cardData && j.cardData.license) || ((j.tags || []).find((t) => t.startsWith('license:')) || '').slice(8) || 'unknown'; } catch { return 'unknown'; }
}

// Returns candidates newer than what is installed, sorted best first.
async function scout({ months = 9, limitPerMaker = 40 } = {}) {
  await measureGpu();
  const s = config.load();
  const have = s.models.map((m) => (m.name + ' ' + (m.gguf || '') + ' ' + (m.source || '')).toLowerCase());
  const since = Date.now() - months * 30 * 864e5;
  const candidates = [];
  const errors = [];
  for (const [author, maker] of Object.entries(MAKERS)) {
    let list;
    try { list = await getJson(HF + '/api/models?author=' + author + '&sort=createdAt&direction=-1&limit=' + limitPerMaker + '&expand[]=safetensors&expand[]=createdAt'); } catch (e) { errors.push(author + ': ' + e.message); continue; }
    for (const m of list) {
      const id = m.id;
      const counted = m.safetensors && m.safetensors.total ? +(m.safetensors.total / 1e9).toFixed(1) : null;
      const b = sizeB(id) || counted;
      const created = Date.parse(m.createdAt || 0);
      if (!b || b < 7 || b > 30 || created < since || blocked(id)) continue;
      if (!/instruct|-it\b|-it-|chat|devstral|codestral|coder|magistral|ministral|granite-\d/i.test(id) || /base$|-base-|guard|embed|reward|vision-encoder|-fp8|awq|gptq|bnb|preview|-gguf$|eagle|speculator|draft/i.test(id)) continue;
      const short = id.split('/')[1].toLowerCase();
      if (have.some((h) => h.includes(short.replace(/-gguf$/, '')))) continue;
      candidates.push({ id, maker, sizeB: b, created: (m.createdAt || '').slice(0, 10) });
    }
  }
  // newest first, then look up GGUF files and licences for the top ones
  candidates.sort((a, b) => b.created.localeCompare(a.created));
  const out = [];
  for (const c of candidates.slice(0, 14)) {
    const g = await bestGguf(c.id).catch(() => null);
    if (!g) continue;
    const licence = await licenceOf(c.id);
    const total = g.gb + (g.mmproj ? 0.9 : 0);
    const fit = g.gb <= GPU_FULL_GB ? 'fits on the GPU' : g.gb <= GPU_SPLIT_GB ? 'only with CPU offload (2-4x slower)' : 'too big';
    if (fit === 'too big') continue;
    out.push({ ...c, ...g, totalGb: +total.toFixed(2), fit, licence, licenceOk: OK_LICENCES.test(licence), vision: !!g.mmproj, coding: /devstral|codestral|coder/i.test(c.id) });
  }
  out.sort((a, b) => (a.fit === b.fit ? 0 : a.fit === 'fits on the GPU' ? -1 : 1) || (b.coding - a.coding) || b.created.localeCompare(a.created));
  writeReport(out, errors);
  return { candidates: out, errors };
}

function writeReport(list, errors) {
  notebook.ensure();
  const f = path.join(notebook.DIR, 'models.md');
  const lines = ['\n## Model check ' + notebook.stamp(),
    list.length ? '' : 'No new models from approved makers that fit this PC.'];
  for (const c of list) lines.push('- **' + c.id + '** (' + c.maker + ', ' + c.sizeB + 'B, ' + c.created + '): ' + c.fit + '; GGUF ' + c.repo + '/' + c.file + ' ' + c.gb + ' GB' + (c.vision ? ' + vision' : '') + '; licence ' + c.licence + (c.licenceOk ? '' : ' (CHECK LICENCE)') + (c.coding ? '; coding model' : ''));
  if (errors.length) lines.push('Could not check: ' + errors.join('; '));
  if (!fs.existsSync(f)) fs.writeFileSync(f, '# Model checks\n\nNew models are only downloaded after the owner says yes. Installed models are never removed.\n');
  fs.appendFileSync(f, lines.join('\n') + '\n');
  notebook.append('- ' + notebook.stamp() + ' [model check] ' + list.length + ' candidate(s)' + (list[0] ? ', best: ' + list[0].id + ' (' + list[0].fit + ')' : '') + '. Details in notebook/models.md');
}

// Downloads one GGUF (and its mmproj) after the owner's yes, then ADDS it to settings (never replaces).
async function install({ repo, file, mmproj, name, maker, licence }, onLog = () => {}) {
  if (blocked(repo + ' ' + file)) throw new Error('This model is from an excluded developer.');
  const dir = path.join(config.MODELS_DIR, repo.replace(/[\\/]/g, '__'));
  fs.mkdirSync(dir, { recursive: true });
  const shell = require('./shell');
  const hf = config.load().hfCli || '';
  for (const f of [file, mmproj].filter(Boolean)) {
    onLog('Downloading ' + repo + '/' + f + ' ...\n');
    // hf uses the owner's own Hugging Face login for gated models; curl works for public ones. Both resume.
    const cmd = hf && fs.existsSync(hf)
      ? '& "' + hf + '" download ' + repo + ' "' + f + '" --local-dir "' + dir + '"'
      : 'curl.exe -L -C - --fail -o "' + path.join(dir, path.basename(f)) + '" "' + HF + '/' + repo + '/resolve/main/' + f + '"';
    const r = await shell.run(cmd, { timeoutMs: 6 * 3600 * 1000, maxChars: 4000 });
    if (r.code !== 0) throw new Error('Download failed: ' + r.output.slice(-800));
  }
  const find = (f) => { const p = path.join(dir, f); return fs.existsSync(p) ? p : path.join(dir, path.basename(f)); };
  const s = config.load();
  const gguf = find(file).replace(/\\/g, '/');
  const sizeGb = fs.statSync(gguf).size / 1e9;
  const id = (name || path.basename(file, '.gguf')).toLowerCase().replace(/[^a-z0-9.]+/g, '-').slice(0, 40);
  if (s.models.some((m) => m.id === id)) return s.models.find((m) => m.id === id);
  const entry = {
    id, name: name || path.basename(file, '.gguf'), maker: maker || repo.split('/')[0], gguf, mmproj: mmproj ? find(mmproj).replace(/\\/g, '/') : undefined,
    ctx: sizeGb <= GPU_FULL_GB ? 24576 : 16384, vision: !!mmproj, licence: licence || 'see ' + HF + '/' + repo,
    needMiB: Math.round(sizeGb * 1000 + 2600), gpuLayers: sizeGb <= GPU_FULL_GB ? 99 : 'auto',
    source: repo, addedAt: new Date().toISOString().slice(0, 10), candidate: true,
  };
  s.models.push(entry);
  config.save(s);
  notebook.append('- ' + notebook.stamp() + ' [models] Installed ' + entry.name + ' from ' + repo + ' as a candidate (not default yet). Run the eval before switching.');
  return entry;
}

// Makes a model the default only if its eval score is at least the current default's. Keeps the old one as fallback.
function promote(id, { force = false } = {}) {
  const s = config.load();
  const m = s.models.find((x) => x.id === id);
  if (!m) throw new Error('Unknown model ' + id);
  const cur = s.models.find((x) => x.id === s.model);
  const score = (x) => (x && x.eval ? x.eval.score : -1);
  if (!force && (!m.eval || score(m) < score(cur))) {
    throw new Error(m.name + ' scored ' + score(m) + ' against ' + score(cur) + ' for the current default (' + (cur && cur.name) + '). Run the eval first, or the owner can force it.');
  }
  s.previousModel = s.model;
  s.model = id;
  m.candidate = false;
  config.save(s);
  notebook.append('- ' + notebook.stamp() + ' [models] Default model is now ' + m.name + ' (was ' + (cur && cur.name) + ', kept as fallback).');
  return m;
}

module.exports = { scout, install, promote, MAKERS, BLOCK, sizeB };
