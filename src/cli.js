#!/usr/bin/env node
// Command-line Code Duck:  node src/cli.js [--cwd <folder>] [--auto] ["one request"]
// Without a request it opens a chat prompt. Starts the local model if it is not running.
const readline = require('readline');
const path = require('path');
const config = require('./core/config');
const server = require('./core/modelserver');
const { Agent } = require('./core/agent');

const argv = process.argv.slice(2);
let cwd = process.cwd();
let auto = false;
let keep = false;
let profile = null;
let waitGpu = null;
let json = false; // --json: no colours or questions; prints one JSON result (for Claude Code and scripts)
const words = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--cwd') cwd = path.resolve(argv[++i]);
  else if (argv[i] === '--auto') auto = true;
  else if (argv[i] === '--keep-server') keep = true;
  else if (argv[i] === '--agent') profile = argv[++i];
  else if (argv[i] === '--json') json = true;
  else if (argv[i] === '--wait-gpu') waitGpu = Number(argv[++i]) || 0; // minutes to wait for a busy GPU (--json; default from settings)
  else words.push(argv[i]);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((r) => rl.question(q, r));
const C = { y: '\x1b[33m', d: '\x1b[2m', r: '\x1b[31m', g: '\x1b[32m', x: '\x1b[0m' };

async function jsonRun() {
  const settings = config.load();
  const waited = [];
  // Busy graphics card: wait (progress on stderr so stdout stays one JSON result); never stop other programs.
  let st;
  try {
    st = await server.ensure(undefined, {
      waitMinutes: waitGpu != null ? waitGpu : settings.gpuWaitMinutes,
      onStatus: (t) => { waited.push(t); process.stderr.write('[code-duck] ' + t + '\n'); },
    });
  } catch (e) {
    process.stdout.write(JSON.stringify({ answer: '', error: e.message, refused: [], steps: [], gpuWait: waited }, null, 1) + '\n');
    return;
  }
  settings.permissionMode = auto ? 'auto' : 'ask';
  const steps = [];
  const refused = [];
  const agent = new Agent({
    cwd, url: st.url, settings, profile,
    askPermission: async (p) => { refused.push(p.tool + ': ' + (p.args.command || p.args.path || JSON.stringify(p.args))); return false; },
    onEvent: (e) => {
      if (e.type === 'tool') steps.push({ tool: e.name, args: e.args });
      else if (e.type === 'tool_result' && steps.length) { steps[steps.length - 1].ok = e.ok; steps[steps.length - 1].result = e.text.slice(0, 800); }
    },
  });
  let answer = '', error = null;
  try { answer = await agent.run(words.join(' ')); } catch (e) { error = e.message; }
  process.stdout.write(JSON.stringify({ answer, error, refused, steps, gpuWait: waited }, null, 1) + '\n');
}

(async () => {
  if (json) { await jsonRun(); rl.close(); require('./core/procs').stopAll(); if (!keep) await server.stop(); process.exit(0); }
  process.stdout.write(C.y + 'Code Duck' + C.x + ' starting the local model...\n');
  const st = await server.ensure();
  const settings = config.load();
  if (auto) settings.permissionMode = 'auto';
  const agent = new Agent({
    cwd, url: st.url, settings, profile,
    askPermission: async (p) => {
      const what = p.args.command || p.args.path || JSON.stringify(p.args);
      const a = await ask(C.y + '\nAllow ' + p.tool + (p.danger ? C.r + ' (risky)' + C.y : '') + ': ' + what + ' ? [y/N] ' + C.x);
      return /^y/i.test(a.trim());
    },
    onEvent: (e) => {
      if (e.type === 'token') process.stdout.write(e.text);
      else if (e.type === 'tool') process.stdout.write('\n' + C.d + '> ' + e.name + ' ' + JSON.stringify(e.args).slice(0, 200) + C.x + '\n');
      else if (e.type === 'tool_result') process.stdout.write(C.d + (e.ok ? '  ok: ' : C.r + '  failed: ') + e.text.split('\n').slice(0, 4).join(' | ').slice(0, 300) + C.x + '\n');
      else if (e.type === 'status' || e.type === 'error') process.stdout.write('\n' + C.r + e.text + C.x + '\n');
      else if (e.type === 'stats' && e.usage && e.usage.timings) process.stdout.write(C.d + ' [' + Math.round(e.usage.timings.predicted_per_second) + ' tok/s]' + C.x);
    },
  });
  process.stdout.write(C.d + 'Model: ' + st.model + ' | folder: ' + cwd + ' | permissions: ' + settings.permissionMode + C.x + '\n');
  if (words.length) {
    await agent.run(words.join(' ')).catch(() => {});
    process.stdout.write('\n');
  } else {
    for (;;) {
      const q = await ask('\n' + C.y + 'you> ' + C.x);
      if (!q.trim()) continue;
      if (/^(exit|quit)$/i.test(q.trim())) break;
      if (q.trim() === '/new') { agent.reset(); continue; }
      await agent.run(q).catch(() => {});
      process.stdout.write('\n');
    }
  }
  rl.close();
  require('./core/procs').stopAll();
  if (!keep) await server.stop();
  process.exit(0);
})().catch((e) => { console.error(C.r + e.message + C.x); process.exit(1); });
