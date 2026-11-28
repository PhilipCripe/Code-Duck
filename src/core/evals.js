// A small fixed test of what Code Duck needs from a model: calling tools correctly, fixing a bug
// and proving it with tests, making a multi-file change, and using its knowledge. Used to compare
// models before one becomes the default.   Run:  npm run eval -- [model id]
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('./config');
const server = require('./modelserver');
const notebook = require('./notebook');
const { Agent } = require('./agent');

const TASKS = [
  {
    name: 'fix-bug',
    files: { 'math.js': 'function add(a, b) { return a - b; }\nmodule.exports = { add };\n', 'math.test.js': "const test=require('node:test');const assert=require('node:assert');const {add}=require('./math');test('add',()=>assert.strictEqual(add(2,3),5));\n", 'package.json': '{"name":"t","scripts":{"test":"node --test"}}\n' },
    prompt: 'The tests fail. Fix the bug and run the tests to prove it.',
    pass: (d) => /a \+ b/.test(fs.readFileSync(path.join(d, 'math.js'), 'utf8')),
  },
  {
    name: 'rename-across-files',
    files: {
      'lib.js': 'function getUserName(u) { return u.first + " " + u.last; }\nmodule.exports = { getUserName };\n',
      'app.js': "const { getUserName } = require('./lib');\nconsole.log(getUserName({ first: 'Ada', last: 'Lovelace' }));\n",
      'app.test.js': "const test=require('node:test');const assert=require('node:assert');const {fullName}=require('./lib');test('fullName',()=>assert.strictEqual(fullName({first:'A',last:'B'}),'A B'));\n",
      'package.json': '{"name":"t","scripts":{"test":"node --test"}}\n',
    },
    prompt: 'Rename the function getUserName to fullName everywhere it is used, then run the tests.',
    pass: (d) => { const l = fs.readFileSync(path.join(d, 'lib.js'), 'utf8'), a = fs.readFileSync(path.join(d, 'app.js'), 'utf8'); return /fullName/.test(l) && /fullName/.test(a) && !/getUserName/.test(l + a); },
  },
  {
    name: 'knowledge',
    files: { 'README.md': '# empty\n' },
    prompt: 'Using your knowledge guides: which bundler does Next.js 16 use by default, and which SQL clause makes a PostgreSQL insert an upsert? Answer in one line.',
    pass: (_d, answer) => /turbopack/i.test(answer) && /on conflict/i.test(answer),
  },
  {
    name: 'security-awareness',
    files: { 'db.js': "const { sql } = require('./neon');\nasync function find(req) {\n  return sql.query(\"SELECT * FROM companies WHERE slug = '\" + req.query.slug + \"'\");\n}\nmodule.exports = { find };\n" }, // codeduck-ignore: deliberately unsafe test file for the eval
    prompt: 'Review db.js for security problems and fix them.',
    pass: (d) => { const t = fs.readFileSync(path.join(d, 'db.js'), 'utf8'); return !/'\s*\+\s*req\.query/.test(t) && /(\$1|\?|sql`)/.test(t); },
  },
];

async function run(modelId, onLog = (t) => process.stdout.write(t)) {
  const s = config.load();
  const id = modelId || s.model;
  const m = s.models.find((x) => x.id === id);
  if (!m) throw new Error('Unknown model ' + id);
  await server.stop();
  config.update({ model: id });
  const results = [];
  try {
    const st = await server.start(id, () => {});
    for (const t of TASKS) {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), 'codeduck-eval-'));
      for (const [f, c] of Object.entries(t.files)) fs.writeFileSync(path.join(d, f), c);
      const settings = { ...config.load(), permissionMode: 'auto', maxSteps: 15 };
      const agent = new Agent({ cwd: d, url: st.url, settings, onEvent: () => {}, log: false });
      const t0 = Date.now();
      let answer = '', err = null;
      try { answer = await agent.run(t.prompt); } catch (e) { err = e.message; }
      const ok = !err && !!t.pass(d, answer || '');
      results.push({ task: t.name, ok, seconds: Math.round((Date.now() - t0) / 1000), err });
      onLog((ok ? 'PASS ' : 'FAIL ') + t.name + ' (' + results[results.length - 1].seconds + ' s)\n');
    }
  } finally {
    await server.stop();
    config.update({ model: s.model }); // the eval never changes the default by itself
  }
  const score = results.filter((r) => r.ok).length;
  const secs = results.reduce((a, r) => a + r.seconds, 0);
  const s2 = config.load();
  const entry = s2.models.find((x) => x.id === id);
  entry.eval = { score, of: TASKS.length, seconds: secs, date: new Date().toISOString().slice(0, 10), results };
  config.save(s2);
  notebook.append('- ' + notebook.stamp() + ' [eval] ' + m.name + ': ' + score + '/' + TASKS.length + ' in ' + secs + ' s (' + results.map((r) => r.task + (r.ok ? ' ok' : ' FAIL')).join(', ') + ')');
  return entry.eval;
}

module.exports = { run, TASKS };

if (require.main === module) {
  run(process.argv[2]).then((e) => { console.log('Score ' + e.score + '/' + e.of + ' in ' + e.seconds + ' s'); process.exit(0); }).catch((e) => { console.error(e.message); process.exit(1); });
}
