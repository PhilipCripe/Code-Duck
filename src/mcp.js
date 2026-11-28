#!/usr/bin/env node
// Code Duck as an MCP server (stdio), so Claude Code can hand work to the local model.
// Add it to Claude Code once:
//   claude mcp add code-duck -- node "<path to Code Duck>/src/mcp.js"
// Tools: code_duck_task (run a task in a folder), code_duck_knowledge (search the knowledge packs),
//        code_duck_status (model / GPU state), code_duck_unload (free the GPU).
const readline = require('readline');
const config = require('./core/config');
const server = require('./core/modelserver');
const knowledge = require('./core/knowledge');
const procs = require('./core/procs');
const { Agent } = require('./core/agent');

const TOOLS = [
  {
    name: 'code_duck_task',
    description: 'Give a coding task to Code Duck, a local agent running an open model (default Ministral 3 14B) on this computer\'s graphics card. It can read/edit files, run commands and tests, take screenshots, and drive optional local tools. Good for well-defined, smaller jobs (fix a failing test, add a function, check a page). Returns its final answer and a log of the steps it took. Without permission_mode "auto" it may not run commands or edit files (there is nobody to ask).',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string' },
        cwd: { type: 'string', description: 'Project folder (absolute path)' },
        agent: { type: 'string', description: 'Optional profile from Code Duck/agents: web-designer, linux-builder, reviewer, deployer, or your own in %APPDATA%/CodeDuck/agents' },
        permission_mode: { type: 'string', enum: ['read-only', 'edits', 'auto'], description: 'read-only (default): no edits or commands; edits: may edit files in cwd; auto: edits and commands (risky ones like push/deploy/delete/install are still refused)' },
        max_steps: { type: 'integer' },
        wait_for_gpu_minutes: { type: 'integer', description: 'If the GPU is busy (another AI job, a game engine), wait up to this many minutes for it (default from settings, 20). 0 = fail at once. Other programs are never stopped.' },
      },
      required: ['task', 'cwd'],
    },
  },
  { name: 'code_duck_knowledge', description: 'Search Code Duck\'s knowledge packs (stack guides, owner project notes, Next.js 16 docs).', inputSchema: { type: 'object', properties: { query: { type: 'string' }, count: { type: 'integer' } }, required: ['query'] } },
  { name: 'code_duck_status', description: 'Is Code Duck\'s local model loaded, and how much GPU memory is free?', inputSchema: { type: 'object', properties: {} } },
  { name: 'code_duck_unload', description: 'Unload Code Duck\'s model to free the GPU (e.g. before other GPU-heavy work).', inputSchema: { type: 'object', properties: {} } },
];

async function call(name, a) {
  if (name === 'code_duck_knowledge') {
    return knowledge.get().search(a.query, Math.min(10, a.count || 5)).map((h) => '--- ' + h.heading + ' (' + h.source + ')\n' + h.text).join('\n\n') || 'Nothing found.';
  }
  if (name === 'code_duck_status') return JSON.stringify({ model: await server.status(), gpu: await server.gpuFree() }, null, 1);
  if (name === 'code_duck_unload') { await server.stop(); return 'Unloaded.'; }
  if (name !== 'code_duck_task') throw new Error('unknown tool ' + name);
  const settings = config.load();
  const log = [];
  // A busy graphics card (another AI job, a game engine) is waited for, never interrupted.
  const waitMinutes = a.wait_for_gpu_minutes != null ? a.wait_for_gpu_minutes : settings.gpuWaitMinutes;
  const st = await server.ensure((t) => process.stderr.write(t), {
    waitMinutes, onStatus: (t) => { log.push('! ' + t); process.stderr.write('[code-duck] ' + t + '\n'); },
  });
  const mode = a.permission_mode || 'read-only';
  settings.permissionMode = mode === 'auto' ? 'auto' : mode === 'edits' ? 'edits' : 'ask';
  if (a.max_steps) settings.maxSteps = a.max_steps;
  const agent = new Agent({
    cwd: a.cwd, url: st.url, settings, profile: a.agent,
    askPermission: async (p) => { log.push('REFUSED (no one to ask): ' + p.tool + ' ' + (p.args.command || p.args.path || '')); return false; },
    onEvent: (e) => {
      if (e.type === 'tool') log.push('> ' + e.name + ' ' + JSON.stringify(e.args).slice(0, 300));
      else if (e.type === 'tool_result') log.push((e.ok ? '  ok: ' : '  FAILED: ') + e.text.split('\n').slice(0, 3).join(' | ').slice(0, 300));
      else if (e.type === 'status' || e.type === 'error') log.push('! ' + e.text);
    },
  });
  const answer = await agent.run(a.task);
  return 'ANSWER:\n' + (answer || '(no final answer)') + '\n\nSTEPS:\n' + log.join('\n');
}

const rl = readline.createInterface({ input: process.stdin });
const out = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
rl.on('line', async (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return; // notifications
  try {
    if (m.method === 'initialize') return out({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params && m.params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'code-duck', version: '0.1.0' } } });
    if (m.method === 'tools/list') return out({ jsonrpc: '2.0', id: m.id, result: { tools: TOOLS } });
    if (m.method === 'tools/call') {
      const text = await call(m.params.name, m.params.arguments || {});
      return out({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text }] } });
    }
    if (m.method === 'ping') return out({ jsonrpc: '2.0', id: m.id, result: {} });
    out({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'unknown method ' + m.method } });
  } catch (e) {
    out({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true } });
  }
});
rl.on('close', async () => { procs.stopAll(); await server.stop(); process.exit(0); });
