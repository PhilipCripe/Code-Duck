const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PNG } = require('pngjs');
const llm = require('../src/core/llm');
const tools = require('../src/core/tools');
const knowledge = require('../src/core/knowledge');
const imagediff = require('../src/core/imagediff');
const { DANGER } = require('../src/core/agent');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'codeduck-'));

test('reads Mistral raw tool calls written as text', () => {
  const r = llm.parseTextToolCalls('Let me look.[TOOL_CALLS]read_file[ARGS]{"path": "a.js"}', ['read_file']);
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].function.name, 'read_file');
  assert.deepEqual(JSON.parse(r.calls[0].function.arguments), { path: 'a.js' });
  assert.equal(r.rest, 'Let me look.');
});

test('reads tool calls from a json code block and ignores unknown tools', () => {
  const r = llm.parseTextToolCalls('```json\n{"tool": "run_command", "args": {"command": "dir"}}\n```\n```json\n{"tool":"nope","args":{}}\n```', ['run_command']);
  assert.equal(r.calls.length, 1);
  assert.equal(JSON.parse(r.calls[0].function.arguments).command, 'dir');
});

test('repairs trailing commas in tool arguments', () => {
  assert.deepEqual(llm.parseArgs('{"a": 1,}'), { a: 1 });
});

test('edit_file replaces exact text, keeps CRLF, refuses ambiguous edits', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'x.txt'), 'one\r\ntwo\r\ntwo\r\n');
  const edit = tools.byName('edit_file');
  assert.throws(() => edit.run({ path: 'x.txt', old_string: 'two', new_string: '2' }, { cwd: d }), /appears 2 times/);
  edit.run({ path: 'x.txt', old_string: 'one\ntwo', new_string: 'ONE\nTWO' }, { cwd: d });
  assert.equal(fs.readFileSync(path.join(d, 'x.txt'), 'utf8'), 'ONE\r\nTWO\r\ntwo\r\n');
  assert.throws(() => edit.run({ path: 'x.txt', old_string: 'zzz', new_string: 'y' }, { cwd: d }), /not found/);
});

test('list_files and search_code skip node_modules', () => {
  const d = tmp();
  fs.mkdirSync(path.join(d, 'src', 'deep'), { recursive: true });
  fs.mkdirSync(path.join(d, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(d, 'src', 'deep', 'a.ts'), 'export const duck = 1;\n');
  fs.writeFileSync(path.join(d, 'node_modules', 'x', 'b.ts'), 'duck\n');
  const lf = tools.byName('list_files').run({ pattern: '**/*.ts' }, { cwd: d });
  assert.equal(lf, 'src/deep/a.ts');
  const sc = tools.byName('search_code').run({ pattern: 'duck' }, { cwd: d });
  assert.match(sc, /src\/deep\/a\.ts:1:/);
  assert.doesNotMatch(sc, /node_modules/);
});

test('glob patterns', () => {
  assert.ok(tools.globToRegex('src/**/*.{ts,tsx}').test('src/app/page.tsx'));
  assert.ok(!tools.globToRegex('src/*.ts').test('src/a/b.ts'));
});

test('detects npm tests', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
  assert.equal(tools.detectTests(d)[0].kind, 'npm');
});

test('risky commands are recognised', () => {
  for (const c of ['Remove-Item -Recurse -Force build', 'git push origin main', 'git reset --hard HEAD~1', 'rm -rf ~/build',
    'ssh root@1.2.3.4 systemctl restart nginx', 'rsync -avz --delete dist/ u@h:/var/www/', 'winget install GitHub.cli',
    'wsl --install -d Debian', 'sudo lb build', 'dd if=out.iso of=/dev/sdb', 'vercel deploy --prod', 'DROP TABLE users', 'pip install torch']) {
    assert.ok(DANGER.test(c), c);
  }
  for (const c of ['npm.cmd test', 'Get-ChildItem -Recurse', 'git status', 'git diff', 'npm.cmd run build', 'python -m pytest -q', 'docker ps']) {
    assert.ok(!DANGER.test(c), c);
  }
});

test('http_request is free for local GETs only', () => {
  const t = tools.byName('http_request');
  assert.equal(t.kindFor({ url: 'http://127.0.0.1:8765/api/status' }), 'read');
  assert.equal(t.kindFor({ url: 'http://localhost:3000/', method: 'GET' }), 'read');
  assert.equal(t.kindFor({ url: 'http://127.0.0.1:8765/api/projects', method: 'POST' }), 'exec');
  assert.equal(t.kindFor({ url: 'https://example.com/' }), 'exec');
});

test('background programs start, show output and stop', async () => {
  const procs = require('../src/core/procs');
  procs.start('echo-test', 'Write-Output quack; Start-Sleep 30', { cwd: os.tmpdir() });
  await new Promise((r) => setTimeout(r, 2500));
  assert.match(procs.logs('echo-test'), /quack/);
  assert.ok(procs.list().find((p) => p.name === 'echo-test').running);
  procs.stop('echo-test');
  assert.ok(!procs.list().find((p) => p.name === 'echo-test').running);
});

test('Git Bash runs Linux-style commands', async () => {
  const shell = require('../src/core/shell');
  const r = await shell.run('echo duck | tr a-z A-Z', { shell: 'bash' });
  assert.match(r.output, /DUCK/);
});

test('MCP server answers initialize and tools/list', async () => {
  const { spawn } = require('child_process');
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'mcp.js')]);
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) + '\n');
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'code_duck_knowledge', arguments: { query: 'live-build debian iso' } } }) + '\n');
  for (let i = 0; i < 50 && out.split('\n').filter(Boolean).length < 3; i++) await new Promise((r) => setTimeout(r, 100));
  p.stdin.end();
  const lines = out.split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(lines[0].result.serverInfo.name, 'code-duck');
  assert.ok(lines[1].result.tools.some((t) => t.name === 'code_duck_task'));
  assert.match(lines[2].result.content[0].text, /live-build/);
});

test('security check finds secrets, injection and tracked .env files', async () => {
  const security = require('../src/core/security');
  const shell = require('../src/core/shell');
  const d = tmp();
  fs.writeFileSync(path.join(d, 'db.js'), "const q = \"SELECT * FROM users WHERE id = '\" + req.query.id + \"'\";\nconst key = 'sk_live_" + 'a'.repeat(24) + "';\n");
  fs.writeFileSync(path.join(d, 'safe.js'), 'const rows = await sql`SELECT * FROM users WHERE id = ${id}`;\n');
  fs.writeFileSync(path.join(d, '.env'), 'X=1\n');
  await shell.run('git init -q; git add -A; git -c user.email=t@t -c user.name=t commit -qm x', { cwd: d });
  const r = await security.check(d, { scope: 'all', deps: false });
  const titles = r.findings.map((f) => f.title + ' ' + f.file);
  assert.ok(!r.ok);
  assert.ok(titles.some((t) => /Stripe live/.test(t)), titles.join('\n'));
  assert.ok(titles.some((t) => /SQL built/.test(t) && /db\.js/.test(t)), titles.join('\n'));
  assert.ok(titles.some((t) => /tracked by git/.test(t) && /\.env/.test(t)), titles.join('\n'));
  assert.ok(!titles.some((t) => /safe\.js/.test(t)), 'parameterised query must not be flagged');
  assert.doesNotMatch(security.report(r), /a{24}/, 'report must not print the secret');
});

test('push gate refuses while high security findings remain', async () => {
  const { Agent } = require('../src/core/agent');
  const shell = require('../src/core/shell');
  const d = tmp();
  fs.writeFileSync(path.join(d, 'a.py'), 'import pickle\ndata = pickle.loads(blob)\n');
  await shell.run('git init -q; git add -A; git -c user.email=t@t -c user.name=t commit -qm x', { cwd: d });
  let asked = false;
  const a = new Agent({ cwd: d, url: 'http://127.0.0.1:1', settings: { ...require('../src/core/config').load(), permissionMode: 'auto' }, askPermission: async () => { asked = true; return true; }, log: false });
  const out = await a.runTool({ id: 'x', function: { name: 'run_command', arguments: JSON.stringify({ command: 'git push origin main' }) } }, { cwd: d });
  assert.match(out, /Refused by the security check/);
  assert.ok(!asked);
});

test('notebook logs tasks and stays out of projects', () => {
  const notebook = require('../src/core/notebook');
  const d = tmp();
  notebook.logTask({ cwd: d, request: 'unit test entry', answer: 'done', tools: ['read_file', 'read_file'], ok: true });
  assert.match(fs.readFileSync(notebook.NOTES, 'utf8'), /unit test entry[\s\S]*read_file x2/);
  const f = notebook.addProjectNote(d, 'a project note');
  assert.ok(notebook.isNotebookPath(f));
  assert.ok(!fs.existsSync(path.join(d, '.codeduck')));
  assert.match(notebook.projectNotes(d), /a project note/);
  // tidy: remove the test entry lines again
  fs.writeFileSync(notebook.NOTES, fs.readFileSync(notebook.NOTES, 'utf8').replace(/- [^\n]*unit test entry[\s\S]*?read_file x2[^\n]*\n/, ''));
  fs.unlinkSync(f);
});

test('model scout blocks excluded developers and reads sizes', () => {
  const ms = require('../src/core/modelscout');
  for (const id of ['Qwen/Qwen3-14B', 'deepseek-ai/DeepSeek-R1-Distill-Llama-8B', 'bartowski/DeepSeek-R1-Distill-Qwen-14B-GGUF', 'zai-org/GLM-4-9B', 'moonshotai/Kimi-Dev', 'internlm/internlm3-8b']) assert.ok(ms.BLOCK.test(id), id);
  for (const id of ['mistralai/Devstral-Small-2-24B-Instruct-2512', 'google/gemma-4-12b-it', 'microsoft/phi-4', 'ibm-granite/granite-4.0-h-small']) assert.ok(!ms.BLOCK.test(id), id);
  assert.equal(ms.sizeB('mistralai/Ministral-3-14B-Instruct-2512'), 14);
  assert.equal(ms.sizeB('google/gemma-4-12b-it'), 12);
});

test('web pages become readable text', () => {
  const { htmlToText } = require('../src/core/web');
  const t = htmlToText('<html><head><script>evil()</script></head><body><nav>menu</nav><main><h1>Title</h1><p>Hello &amp; welcome</p><ul><li>one</li></ul></main></body></html>');
  assert.match(t, /## Title/);
  assert.match(t, /Hello & welcome/);
  assert.match(t, /- one/);
  assert.doesNotMatch(t, /evil|menu/);
});

test('first-run setup picks the right llama.cpp build for AMD, Intel and no graphics card', () => {
  const { pickGpu } = require('../src/core/setup');
  const rx = pickGpu([{ name: 'AMD Radeon 740M Graphics', maker: 'Advanced Micro Devices, Inc.' }, { name: 'AMD Radeon RX 7800 XT', maker: 'Advanced Micro Devices, Inc.' }]);
  assert.equal(rx.variant, 'vulkan-x64');
  assert.equal(rx.name, 'AMD Radeon RX 7800 XT', 'the separate card wins over the built-in chip');
  assert.equal(rx.integrated, false);
  const igpu = pickGpu([{ name: 'AMD Radeon(TM) Graphics', maker: 'Advanced Micro Devices, Inc.' }]);
  assert.equal(igpu.variant, 'vulkan-x64');
  assert.equal(igpu.integrated, true);
  const arc = pickGpu([{ name: 'Intel(R) Arc(TM) A770 Graphics', maker: 'Intel Corporation' }]);
  assert.equal(arc.vendor, 'intel');
  assert.equal(arc.integrated, false);
  assert.equal(pickGpu([{ name: 'Microsoft Basic Display Adapter', maker: 'Microsoft' }]).variant, 'cpu-x64');
});

test('agent profiles load and limit tools', () => {
  const { Agent } = require('../src/core/agent');
  const a = new Agent({ cwd: os.tmpdir(), url: 'http://127.0.0.1:1', profile: 'reviewer' });
  assert.equal(a.profile.name, 'Code reviewer');
  assert.ok(!a.toolList().some((t) => t.name === 'edit_file'));
  assert.match(a.messages[0].content, /Your role in this session: Code reviewer/);
});

test('knowledge search finds the right packs', () => {
  const kb = knowledge.get();
  assert.ok(kb.chunks.length > 50);
  assert.match(kb.search('nextjs params promise cookies async')[0].source, /nextjs/);
  assert.match(kb.search('mariadb upsert on duplicate key')[0].text, /DUPLICATE KEY/);
  assert.match(kb.search('UPROPERTY garbage collection UCLASS')[0].source, /unreal/);
  assert.match(kb.search('live-build debootstrap iso remaster')[0].source, /linux-distro/);
});

test('image diff counts changed pixels', () => {
  const d = tmp();
  const make = (p, red) => { const png = new PNG({ width: 10, height: 10 }); png.data.fill(255); if (red) { png.data[0] = 255; png.data[1] = 0; png.data[2] = 0; } fs.writeFileSync(p, PNG.sync.write(png)); };
  make(path.join(d, 'a.png'), false);
  make(path.join(d, 'b.png'), true);
  const r = imagediff.compare(path.join(d, 'a.png'), path.join(d, 'b.png'), path.join(d, 'diff.png'));
  assert.equal(r.changed, 1);
  assert.deepEqual(r.box, [0, 0, 0, 0]);
  assert.ok(fs.existsSync(path.join(d, 'diff.png')));
});

// A fake llama-server: answers each /v1/chat/completions with the next scripted reply (SSE stream).
function fakeModel(replies) {
  const http = require('http');
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push(JSON.parse(body));
      const r = replies[Math.min(seen.length - 1, replies.length - 1)];
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const delta = r.tool ? { tool_calls: [{ index: 0, id: 'abcdefghi', function: { name: r.tool, arguments: JSON.stringify(r.args) } }] } : { content: r.text };
      res.write('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: r.tool ? 'tool_calls' : 'stop' }] }) + '\n\n');
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ url: 'http://127.0.0.1:' + srv.address().port, seen, close: () => srv.close() })));
}

test('follow-through rule: change requests only, once, not after a write', () => {
  const { needsFollowThrough } = require('../src/core/agent');
  assert.ok(needsFollowThrough('Review db.js for security problems and fix them.', { wrote: false, nudged: false }));
  assert.ok(needsFollowThrough('Rename getUserName to fullName', { wrote: false, nudged: false }));
  assert.ok(!needsFollowThrough('Fix the bug', { wrote: true, nudged: false }));
  assert.ok(!needsFollowThrough('Fix the bug', { wrote: false, nudged: true }));
  assert.ok(!needsFollowThrough('Fix the bug', { wrote: false, nudged: false, hasWriteTool: false }));
  assert.ok(!needsFollowThrough('Explain what this project does', { wrote: false, nudged: false }));
  assert.ok(!needsFollowThrough('How do I add a page?', { wrote: false, nudged: false }));
});

test('agent nudges once when it describes a fix without making it', async () => {
  const { Agent, NUDGE } = require('../src/core/agent');
  const d = tmp();
  fs.writeFileSync(path.join(d, 'a.js'), 'const x = 1 - 1;\n');
  const m = await fakeModel([
    { text: 'You should change 1 - 1 to 1 + 1.' },
    { tool: 'edit_file', args: { path: 'a.js', old_string: '1 - 1', new_string: '1 + 1' } },
    { text: 'Fixed.' },
  ]);
  try {
    const a = new Agent({ cwd: d, url: m.url, settings: { ...require('../src/core/config').load(), permissionMode: 'auto' }, log: false });
    const answer = await a.run('Fix the bug in a.js');
    assert.equal(answer, 'Fixed.');
    assert.equal(fs.readFileSync(path.join(d, 'a.js'), 'utf8'), 'const x = 1 + 1;\n');
    assert.equal(m.seen.length, 3);
    assert.equal(m.seen[1].messages.filter((x) => x.role === 'user' && x.content === NUDGE).length, 1);
  } finally { m.close(); }
  // a model that keeps refusing is nudged only once
  const m2 = await fakeModel([{ text: 'I would change it.' }]);
  try {
    const a = new Agent({ cwd: d, url: m2.url, settings: { ...require('../src/core/config').load(), permissionMode: 'auto' }, log: false });
    await a.run('Fix the bug in a.js');
    assert.equal(m2.seen.length, 2);
  } finally { m2.close(); }
});

test('waiting for the GPU: polls until there is room, gives up in time, can be stopped', async () => {
  const server = require('../src/core/modelserver');
  let calls = 0;
  const msgs = [];
  const freeing = async () => ({ totalMiB: 12288, freeMiB: ++calls >= 3 ? 11000 : 2000, users: 'AssetForge job (1)' });
  const r = await server.waitForGpu(10200, { minutes: 1, pollMs: 10, check: freeing, onStatus: (t) => msgs.push(t) });
  assert.ok(r.ok);
  assert.equal(calls, 3);
  assert.equal(msgs.length, 2);
  assert.match(msgs[0], /2000 MiB free.*AssetForge job/);
  const busy = async () => ({ totalMiB: 12288, freeMiB: 2000, users: 'UnrealEditor (9)' });
  const t0 = Date.now();
  const r2 = await server.waitForGpu(10200, { minutes: 0.002, pollMs: 40, check: busy });
  assert.ok(!r2.ok);
  assert.ok(Date.now() - t0 < 2000);
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 30);
  await assert.rejects(server.waitForGpu(10200, { minutes: 5, pollMs: 1000, check: busy, signal: ac.signal }), { name: 'AbortError' });
  // nvidia-smi missing: do not block
  assert.ok((await server.waitForGpu(10200, { check: async () => null })).ok);
});

test('settings gain gpuWaitMinutes without breaking old files', () => {
  const config = require('../src/core/config');
  assert.equal(config.DEFAULTS.gpuWaitMinutes, 20);
  assert.ok('gpuWaitMinutes' in config.load());
});

test('attached pictures are saved in the project and passed to look_at_image', () => {
  const attach = require('../src/core/attach');
  const d = tmp();
  const png = new PNG({ width: 2, height: 2 }); png.data.fill(200);
  const f = attach.saveImage(d, 'data:image/png;base64,' + PNG.sync.write(png).toString('base64'), 'my shot.png');
  assert.ok(f.startsWith(path.join(d, '.codeduck', 'screens', 'shots')));
  assert.ok(fs.existsSync(f));
  assert.match(fs.readFileSync(path.join(d, '.codeduck', '.gitignore'), 'utf8'), /screens\//);
  assert.throws(() => attach.saveImage(d, 'data:text/html;base64,PGI+'), /PNG and JPG/);
  assert.match(attach.attachNote([f]), /look_at_image[\s\S]*attached-/);
  assert.equal(attach.attachNote([]), '');
});

test('checkup scans every project and writes a dated report', async () => {
  const checkup = require('../tools/checkup');
  const d = tmp();
  const a = path.join(d, 'a'); fs.mkdirSync(a);
  const projects = [{ name: 'A', path: a }, { name: 'Gone', path: path.join(d, 'nope') }, { name: 'Skipped', path: a }];
  const checked = [];
  const o = await checkup.run({
    projects, skip: ['skipped'],
    deps: {
      dir: path.join(d, 'checkups'),
      scout: async () => ({ candidates: [{ id: 'mistralai/X-8B', maker: 'Mistral AI', sizeB: 8, fit: 'fits on the GPU', repo: 'r', file: 'f.gguf', gb: 5, licence: 'apache-2.0' }], errors: [] }),
      check: async (p) => { checked.push(p); return { ok: false, high: 1, medium: 0, low: 2, files: 3, findings: [] }; },
      report: () => 'FAILED security check',
    },
  });
  assert.deepEqual(checked, [a]);
  assert.match(o.summary, /1 new model candidate.*mistralai\/X-8B/);
  assert.match(o.summary, /0\/2 project.*A 1 high/);
  const t = fs.readFileSync(o.file, 'utf8');
  assert.match(path.basename(o.file), /^\d{4}-\d\d-\d\d\.md$/);
  assert.match(t, /### A: FAILED[\s\S]*### Gone: folder not found/);
  assert.doesNotMatch(t, /Skipped/);
});
