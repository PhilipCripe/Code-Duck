// First-run setup for a fresh PC: llama.cpp (the program that runs the model) and the default model.
// Nothing is downloaded until the user clicks the button that names the sizes and licences.
// Downloads resume if interrupted (curl -C -). Everything goes to %APPDATA%\CodeDuck.
const fs = require('fs');
const path = require('path');
const config = require('./config');
const shell = require('./shell');

const GH = 'https://api.github.com/repos/ggml-org/llama.cpp/releases';

async function hasNvidia() {
  const r = await shell.run('nvidia-smi --query-gpu=name,memory.total --format=csv,noheader', { timeoutMs: 15000 });
  return r.code === 0 && /\d/.test(r.output) ? r.output.split(/\r?\n/)[0].trim() : null;
}

// Which llama.cpp build fits this PC. NVIDIA (CUDA) wins when present, even next to a built-in AMD/Intel
// chip; AMD and Intel cards use the Vulkan build; no usable graphics card = CPU build.
// The owner can force one with settings.llamaCpp.variant (e.g. "rocm-10.0-x64" for newer Radeon RX cards).
async function detectGpu() {
  const nv = await hasNvidia();
  if (nv) return { vendor: 'nvidia', name: nv.split(',')[0].trim(), variant: 'cuda-12.4-x64' };
  const r = await shell.run('Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name + "|" + $_.AdapterCompatibility }', { timeoutMs: 15000 });
  const cards = r.output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const [name, maker] = l.split('|'); return { name, maker: maker || '' }; });
  return pickGpu(cards);
}

// cards: [{ name, maker }] from Windows (NVIDIA already ruled out). Pure, so it can be tested.
function pickGpu(cards) {
  const pick = (re) => cards.find((c) => re.test(c.name + ' ' + c.maker));
  // a separate (discrete) card first, then a built-in one
  const amd = pick(/Radeon (RX|Pro|AI)|Radeon\(TM\) RX/i) || pick(/AMD|Advanced Micro Devices|Radeon/i);
  const intel = pick(/Arc/i) || pick(/Intel/i);
  const g = amd ? { vendor: 'amd', name: amd.name } : intel ? { vendor: 'intel', name: intel.name } : null;
  if (!g) return { vendor: 'none', name: null, variant: 'cpu-x64' };
  return { ...g, variant: 'vulkan-x64', integrated: !/Radeon(\(TM\))? (RX|Pro|AI)|\bArc\b/i.test(g.name) };
}

async function status() {
  const s = config.load();
  const m = s.models.find((x) => x.id === s.model) || s.models[0];
  const llama = config.llamaServerPath(s);
  const gpu = await detectGpu();
  const variant = (s.llamaCpp && s.llamaCpp.variant && s.llamaCpp.variant !== 'cuda-12.4-x64') ? s.llamaCpp.variant : gpu.variant;
  const sizes = { 'cuda-12.4-x64': 730, 'vulkan-x64': 40, 'rocm-10.0-x64': 290, 'cpu-x64': 25 };
  const out = {
    llama: { ok: fs.existsSync(llama), path: llama, variant, sizeMb: sizes[variant] || 300, licence: 'MIT (llama.cpp)' + (/cuda/.test(variant) ? ' + NVIDIA CUDA runtime (redistributable)' : '') },
    model: m ? { ok: fs.existsSync(m.gguf) && (!m.mmproj || !m.vision || fs.existsSync(m.mmproj)), id: m.id, name: m.name, maker: m.maker, licence: m.licence, sizeGb: (m.download && m.download.sizeGb) || null, canDownload: !!m.download } : { ok: false },
    gpu: gpu.name ? gpu.name : null,
    gpuInfo: gpu,
  };
  out.ready = out.llama.ok && out.model.ok;
  return out;
}

async function releaseAssets(tag) {
  const get = async (u) => { const r = await fetch(u, { headers: { 'User-Agent': 'CodeDuck', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('GitHub ' + r.status); return r.json(); };
  try { return (await get(GH + '/tags/' + tag)).assets; } catch { return (await get(GH + '/latest')).assets; }
}

// Downloads url to file with curl (resumes), reporting progress from the growing file size.
async function download(url, file, expectBytes, onProgress, label) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let timer = setInterval(() => {
    try { const n = fs.statSync(file).size; onProgress(label + ': ' + (n / 1e6).toFixed(0) + ' MB' + (expectBytes ? ' of ' + (expectBytes / 1e6).toFixed(0) + ' MB (' + Math.floor(100 * n / expectBytes) + '%)' : '')); } catch { /* not started */ }
  }, 2000);
  try {
    const r = await shell.run('curl.exe -L -C - --fail --retry 3 -s -o "' + file + '" "' + url + '"', { timeoutMs: 8 * 3600 * 1000, maxChars: 4000 });
    if (r.code !== 0 && !(r.code === 33 && fs.existsSync(file))) throw new Error('Download failed (' + label + '): ' + r.output.slice(-400));
  } finally { clearInterval(timer); timer = null; }
  onProgress(label + ': done');
  return file;
}

async function installLlama(onProgress = () => {}) {
  const s = config.load();
  const st = await status();
  const variant = st.llama.variant;
  const assets = await releaseAssets((s.llamaCpp && s.llamaCpp.tag) || 'latest');
  const want = assets.filter((a) => a.name.endsWith('-bin-win-' + variant + '.zip') && /^(llama-|cudart-)/.test(a.name));
  if (!want.find((a) => a.name.startsWith('llama-'))) throw new Error('No llama.cpp download found for ' + variant);
  const tmp = path.join(config.DATA_DIR, 'downloads');
  config.ensureDir(config.LLAMA_DIR);
  for (const a of want) {
    const zip = path.join(tmp, a.name);
    await download(a.browser_download_url, zip, a.size, onProgress, a.name);
    onProgress('Unpacking ' + a.name + '...');
    const r = await shell.run('Expand-Archive -LiteralPath "' + zip + '" -DestinationPath "' + config.LLAMA_DIR + '" -Force', { timeoutMs: 600000 });
    if (r.code !== 0) throw new Error('Could not unpack ' + a.name + ': ' + r.output.slice(-300));
    try { fs.unlinkSync(zip); } catch { /* keep */ }
  }
  // some releases put the files in a sub-folder: find llama-server.exe and record where it is
  const found = (function find(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { const x = find(p); if (x) return x; } else if (e.name.toLowerCase() === 'llama-server.exe') return p; } return null; })(config.LLAMA_DIR);
  if (!found) throw new Error('llama-server.exe was not in the download');
  const patch = { llamaBuild: variant }; // remembered: non-CUDA builds let llama.cpp choose GPU layers itself
  if (path.resolve(found) !== path.resolve(config.llamaServerPath(config.DEFAULTS))) patch.llamaServer = found.replace(/\\/g, '/');
  config.update(patch);
  onProgress('llama.cpp installed (' + variant + ').');
  return found;
}

async function installModel(id, onProgress = () => {}) {
  const s = config.load();
  const m = s.models.find((x) => x.id === (id || s.model));
  if (!m || !m.download) throw new Error('This model has no download information');
  const base = 'https://huggingface.co/' + m.download.repo + '/resolve/main/';
  await download(base + m.download.file, m.gguf, Math.round((m.download.sizeGb - (m.download.mmproj ? 0.88 : 0)) * 1e9), onProgress, m.name);
  if (m.download.mmproj && m.mmproj) await download(base + m.download.mmproj, m.mmproj, 0.88e9, onProgress, m.name + ' (picture reading part)');
  onProgress(m.name + ' installed.');
  return m;
}

async function run(onProgress = () => {}) {
  const st = await status();
  if (!st.llama.ok) await installLlama(onProgress);
  if (!st.model.ok) await installModel(st.model.id, onProgress);
  return status();
}

module.exports = { status, run, installLlama, installModel, hasNvidia, detectGpu, pickGpu };
