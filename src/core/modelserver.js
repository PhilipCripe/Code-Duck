// Starts and stops llama-server (llama.cpp) with the chosen local model.
// One model on the GPU at a time. If something already answers on the port,
// it is reused instead of starting a second copy.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const config = require('./config');

let proc = null;
let current = null;
const LOG = path.join(config.DATA_DIR, 'llama-server.log');

function baseUrl(s = config.load()) { return 'http://127.0.0.1:' + s.port; }

async function health(s = config.load()) {
  try {
    const r = await fetch(baseUrl(s) + '/health', { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return { up: false, loading: r.status === 503 };
    return { up: true };
  } catch { return { up: false }; }
}

async function servedModel(s = config.load()) {
  try {
    const r = await fetch(baseUrl(s) + '/v1/models', { signal: AbortSignal.timeout(1500) });
    const j = await r.json();
    return (j.data && j.data[0] && j.data[0].id) || null;
  } catch { return null; }
}

function modelInfo(id, s = config.load()) { return s.models.find((m) => m.id === id) || null; }

function problems(m, s = config.load()) {
  const out = [];
  if (!fs.existsSync(config.llamaServerPath(s))) out.push('llama-server.exe not found at ' + config.llamaServerPath(s));
  if (!m) out.push('unknown model');
  else if (!fs.existsSync(m.gguf)) out.push('model file not found: ' + m.gguf);
  return out;
}

// Free GPU memory and which known heavy programs are running (nvidia-smi cannot name processes without admin rights).
async function gpuFree() {
  const shell = require('./shell');
  const r = await shell.run("nvidia-smi --query-gpu=memory.total,memory.used --format=csv,noheader,nounits; (Get-Process UnrealEditor,llama-server,blender -ErrorAction SilentlyContinue | % { $_.ProcessName + ' (' + $_.Id + ')' }) -join ', '; (Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | ? { $_.CommandLine -match 'AssetForge.*(stages|jobs|trellis|run_stage)' } | % { 'AssetForge job (' + $_.ProcessId + ')' }) -join ', '", { timeoutMs: 15000 });
  const lines = r.output.split(/\r?\n/);
  const m = /(\d+),\s*(\d+)/.exec(lines[0] || '');
  if (!m) return null;
  return { totalMiB: +m[1], freeMiB: +m[1] - +m[2], users: lines.slice(1).filter((l) => l.trim()).join(', ') || 'desktop apps only' };
}

const sleep = (ms, signal) => new Promise((ok, no) => {
  const t = setTimeout(ok, ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(t); no(Object.assign(new Error('Stopped waiting for the graphics card.'), { name: 'AbortError' })); }, { once: true });
});

// Waits until enough GPU memory is free, checking every 30 s, for up to `minutes`. Only watches:
// it never stops or kills other programs (other AI jobs, game engines, other llama-servers).
async function waitForGpu(needMiB, { minutes = 20, pollMs = 30000, onStatus = () => {}, check = gpuFree, signal } = {}) {
  const until = Date.now() + minutes * 60000;
  const hhmm = (t) => new Date(t).toTimeString().slice(0, 5);
  for (;;) {
    if (signal && signal.aborted) throw Object.assign(new Error('Stopped waiting for the graphics card.'), { name: 'AbortError' });
    const g = await check();
    if (!g || g.freeMiB >= needMiB) return { ok: true, gpu: g };
    if (Date.now() + pollMs > until) return { ok: false, gpu: g };
    onStatus('Waiting for the graphics card: ' + g.freeMiB + ' MiB free, about ' + needMiB + ' needed (in use by: ' + g.users + '). Checking again in ' + Math.round(pollMs / 1000) + ' s; giving up at ' + hhmm(until) + '.');
    await sleep(pollMs, signal);
  }
}

// opts.force: load anyway; opts.waitMinutes: wait that long for free GPU memory instead of failing at once;
// opts.onStatus: progress messages while waiting; opts.signal: stop waiting.
async function start(id, onLog = () => {}, opts = {}) {
  const s = config.load();
  const m = modelInfo(id || s.model, s);
  const bad = problems(m, s);
  if (bad.length) throw new Error(bad.join('; '));
  const h = await health(s);
  if (h.up && current === m.id) return status();
  if (h.up && !proc) {
    const served = await servedModel(s);
    if (served === m.id) { current = m.id; return status(); }
    throw new Error('Port ' + s.port + ' is used by another program (' + served + '). Change the port in Settings.');
  }
  await stop();
  // Vulkan (AMD/Intel), ROCm and CPU builds: llama.cpp decides how many layers fit (their card memory is not
  // measured here); flash attention 'auto' because not every backend supports it.
  const cuda = !s.llamaBuild || /cuda/.test(s.llamaBuild);
  const args = [
    '-m', m.gguf, '--host', '127.0.0.1', '--port', String(s.port),
    // 'auto' lets llama.cpp put as many layers on the GPU as fit (for models a bit bigger than the card)
    ...(m.gpuLayers === 'auto' || !cuda ? [] : ['-ngl', String(m.gpuLayers || 99)]), '-c', String(m.ctx || 16384), '--flash-attn', cuda ? 'on' : 'auto',
    // 8-bit KV cache keeps a 24k context inside 12 GB next to a 14B model.
    // One slot only: the default 4 slots overflowed the 3060 and prompt reading fell from ~1100 to ~28 tokens/s.
    '-ctk', 'q8_0', '-ctv', 'q8_0', '-np', '1', '--jinja', '--alias', m.id, '--no-webui',
  ];
  // The picture-reading part stays on the CPU (saves ~1 GB of GPU memory; only screenshots are slower).
  if (m.vision && m.mmproj && fs.existsSync(m.mmproj)) args.push('--mmproj', m.mmproj, '--no-mmproj-offload');
  else args.push('--no-mmproj');
  // Advanced / hybrid setups (several graphics cards, another PC's card over the network...):
  // settings.extraLlamaArgs, e.g. ["--tensor-split", "3,1"] or ["--rpc", "192.168.1.20:50052"].
  if (Array.isArray(s.extraLlamaArgs)) args.push(...s.extraLlamaArgs.map(String));
  const need = m.needMiB || 10200;
  let gpu = await (opts.check || gpuFree)();
  // Split between graphics card and RAM: llama.cpp puts as many layers on the card as fit and runs the
  // rest on the processor from normal memory. Slower, but works when the card is too small, or (if
  // allowed) while another program holds part of the card. Never overfills the card.
  const split = () => {
    const i = args.indexOf('-ngl');
    if (i >= 0) args.splice(i, 2);
    splitMode = true;
  };
  let splitMode = false;
  if (gpu && gpu.totalMiB && gpu.totalMiB < need + 700) {
    split();
    onLog('This graphics card has ' + Math.round(gpu.totalMiB / 1024) + ' GB; the model needs about ' + Math.round(need / 1024) + ' GB, so part of it runs from normal memory (slower).\n');
  } else if (gpu && gpu.freeMiB < need && (opts.force || s.ramSplitWhenBusy)) {
    split();
    onLog('The graphics card is partly in use (' + gpu.users + '), so part of the model runs from normal memory (slower).\n');
  }
  if (gpu && gpu.freeMiB < need && !splitMode && opts.waitMinutes > 0) {
    const say = (t) => { onLog(t + '\n'); if (opts.onStatus) opts.onStatus(t); };
    const w = await waitForGpu(need, { minutes: opts.waitMinutes, pollMs: opts.pollMs, onStatus: say, check: opts.check, signal: opts.signal });
    gpu = w.gpu;
    say(w.ok ? 'The graphics card is free now; loading the model.' : 'Still not enough GPU memory after ' + opts.waitMinutes + ' minutes.');
  }
  if (gpu && gpu.freeMiB < need && !splitMode) {
    onLog('WARNING: only ' + gpu.freeMiB + ' MiB of GPU memory is free; the model needs about ' + need + '. Programs using the GPU: ' + gpu.users + '\n');
    throw new Error('Not enough free GPU memory (' + gpu.freeMiB + ' MiB free, about ' + need + ' needed). Close other programs that use the graphics card (games, game engines, other AI jobs) or wait for them to finish, or load it split between graphics card and memory (slower). Using the GPU: ' + gpu.users);
  }
  const log = fs.createWriteStream(LOG, { flags: 'w' });
  proc = spawn(config.llamaServerPath(s), args, { windowsHide: true, cwd: path.dirname(config.llamaServerPath(s)) });
  current = m.id;
  const tap = (d) => { log.write(d); onLog(String(d)); };
  proc.stdout.on('data', tap);
  proc.stderr.on('data', tap);
  proc.on('exit', (code) => { log.write('\n[exited ' + code + ']\n'); proc = null; current = null; });
  for (let i = 0; i < 240; i++) {
    if (!proc) throw new Error('llama-server stopped while loading. See ' + LOG);
    if ((await health(s)).up) return status();
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Model did not finish loading in 4 minutes. See ' + LOG);
}

async function stop() {
  if (!proc) return;
  const p = proc;
  p.kill();
  for (let i = 0; i < 20 && proc; i++) await new Promise((r) => setTimeout(r, 250));
  proc = null; current = null;
}

async function ensure(onLog, opts = {}) {
  const s = config.load();
  if ((await health(s)).up) {
    if (!current) current = (await servedModel(s)) || s.model;
    return status();
  }
  try {
    return await start(s.model, onLog, opts);
  } catch (e) {
    // Backwards compatible: if a newly chosen model will not load, fall back to the previous default.
    if (e.name !== 'AbortError' && s.previousModel && s.previousModel !== s.model && !/GPU memory|Port /.test(e.message)) {
      onLog('Could not load ' + s.model + ' (' + e.message + '). Falling back to ' + s.previousModel + '.\n');
      try { require('./notebook').append('- ' + require('./notebook').stamp() + ' [models] ' + s.model + ' failed to load (' + e.message.slice(0, 150) + '); fell back to ' + s.previousModel + '.'); } catch { /* ignore */ }
      return start(s.previousModel, onLog, opts);
    }
    throw e;
  }
}

async function status() {
  const s = config.load();
  const h = await health(s);
  return { up: h.up, loading: !!h.loading || (!!proc && !h.up), model: current, ownProcess: !!proc, url: baseUrl(s), log: LOG };
}

function currentModel() { return modelInfo(current || config.load().model); }

module.exports = { start, stop, ensure, status, health, baseUrl, currentModel, problems, modelInfo, gpuFree, waitForGpu, LOG };
