// Long-running programs started by Code Duck (dev servers, local tools, watchers).
// Each has a name, keeps its last output, and is stopped when Code Duck closes.
const { spawn } = require('child_process');

const procs = new Map();

function start(name, command, { cwd, env } = {}) {
  const old = procs.get(name);
  if (old && old.running) throw new Error('"' + name + '" is already running (pid ' + old.pid + '). Stop it first or use another name.');
  const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command],
    { cwd, windowsHide: true, env: { ...process.env, ...(env || {}) } });
  const rec = { name, command, cwd, pid: p.pid, started: new Date().toISOString(), running: true, code: null, out: '', proc: p };
  const add = (d) => { rec.out += d; if (rec.out.length > 60000) rec.out = rec.out.slice(-40000); };
  p.stdout.on('data', add);
  p.stderr.on('data', add);
  p.on('exit', (code) => { rec.running = false; rec.code = code; });
  p.on('error', (e) => { rec.running = false; add(String(e)); });
  procs.set(name, rec);
  return rec;
}

function stop(name) {
  const r = procs.get(name);
  if (!r) throw new Error('No program called "' + name + '". Running: ' + (list().map((x) => x.name).join(', ') || 'none'));
  if (r.running) spawn('taskkill', ['/pid', String(r.pid), '/T', '/F'], { windowsHide: true });
  r.running = false;
  return r;
}

function list() {
  return [...procs.values()].map(({ name, command, cwd, pid, started, running, code }) => ({ name, command, cwd, pid, started, running, code }));
}

function logs(name, lines = 60) {
  const r = procs.get(name);
  if (!r) throw new Error('No program called "' + name + '"');
  return r.out.split(/\r?\n/).slice(-lines).join('\n');
}

// Waits until a URL answers (any HTTP status) or the program exits.
async function waitFor(url, { name, timeoutMs = 90000 } = {}) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { await fetch(url, { signal: AbortSignal.timeout(2000) }); return true; } catch { /* not yet */ }
    if (name && procs.get(name) && !procs.get(name).running) return false;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

function stopAll() { for (const r of procs.values()) if (r.running) stop(r.name); }

module.exports = { start, stop, list, logs, waitFor, stopAll };
