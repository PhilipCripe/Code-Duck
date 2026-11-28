#!/usr/bin/env node
// Regular check-up:  npm run checkup  [-- --skip "Name" --only "Name" --no-models]
//  1. looks for newer approved models that fit the 12 GB card (modelscout.scout; never downloads anything)
//  2. runs the full security check (all files, packages included) on every project in knowledge/projects.json
//  3. writes a dated summary to notebook/NOTES.md and the full report to notebook/checkups/<date>.md
// Read-only for the projects: it never changes, commits or pushes anything. Uses no GPU.
const fs = require('fs');
const path = require('path');
const notebook = require('../src/core/notebook');

function readProjects(file) {
  const f = file || path.join(__dirname, '..', 'knowledge', 'projects.json');
  return JSON.parse(fs.readFileSync(f, 'utf8')).projects || [];
}

function date() { return notebook.stamp().slice(0, 10); }

// deps can be replaced in tests: { scout, check, report, write }
async function run({ projects = readProjects(), only = [], skip = [], models = true, deps = {}, onLog = () => {} } = {}) {
  const security = require('../src/core/security');
  const scout = deps.scout || (() => require('../src/core/modelscout').scout());
  const check = deps.check || ((dir) => security.check(dir, { scope: 'all', deps: true }));
  const report = deps.report || security.report;
  const lower = (a) => a.map((x) => x.toLowerCase());
  const list = projects.filter((p) => (!only.length || lower(only).includes(p.name.toLowerCase())) && !lower(skip).includes(p.name.toLowerCase()));

  const out = { date: date(), models: null, projects: [] };
  if (models) {
    onLog('Looking for newer models...\n');
    try { const r = await scout(); out.models = { candidates: r.candidates || [], errors: r.errors || [] }; } catch (e) { out.models = { error: e.message, candidates: [] }; }
  }
  for (const p of list) {
    if (!fs.existsSync(p.path)) { out.projects.push({ name: p.name, path: p.path, missing: true }); onLog('- ' + p.name + ': folder not found\n'); continue; }
    onLog('Security check: ' + p.name + ' ...\n');
    try {
      const r = await check(p.path);
      out.projects.push({ name: p.name, path: p.path, ok: r.ok, high: r.high, medium: r.medium, low: r.low, files: r.files, report: report(r, 120) });
      onLog('  ' + (r.ok ? 'passed' : 'FAILED') + ': ' + r.high + ' high, ' + r.medium + ' medium, ' + r.low + ' low\n');
    } catch (e) { out.projects.push({ name: p.name, path: p.path, error: e.message }); onLog('  could not run: ' + e.message + '\n'); }
  }
  out.summary = summarize(out);
  out.file = write(out, deps.dir);
  return out;
}

function line(p) {
  if (p.missing) return p.name + ': folder not found';
  if (p.error) return p.name + ': check could not run (' + p.error.slice(0, 100) + ')';
  return p.name + ': ' + (p.ok ? 'passed' : 'FAILED') + ' (' + p.high + ' high, ' + p.medium + ' medium, ' + p.low + ' low)';
}

function summarize(out) {
  const m = out.models;
  const models = !m ? 'models not checked' : m.error ? 'model check failed (' + m.error.slice(0, 80) + ')' :
    m.candidates.length + ' new model candidate(s)' + (m.candidates[0] ? ', best: ' + m.candidates[0].id + ' (' + m.candidates[0].fit + ')' : '');
  const bad = out.projects.filter((p) => p.ok === false);
  const good = out.projects.filter((p) => p.ok === true);
  const notRun = out.projects.filter((p) => p.ok === undefined);
  return models + '; security: ' + good.length + '/' + out.projects.length + ' project(s) without high findings' +
    (bad.length ? ' (needs attention: ' + bad.map((p) => p.name + ' ' + p.high + ' high').join(', ') + ')' : '') +
    (notRun.length ? ' (not checked: ' + notRun.map((p) => p.name).join(', ') + ')' : '');
}

function write(out, dir) {
  notebook.ensure();
  const d = dir || path.join(notebook.DIR, 'checkups');
  fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, out.date + '.md');
  const md = ['# Check-up ' + notebook.stamp(), '', out.summary, '', '## Models'];
  if (!out.models) md.push('Not checked.');
  else if (out.models.error) md.push('Could not check: ' + out.models.error);
  else if (!out.models.candidates.length) md.push('Nothing new from approved makers that fits this PC.');
  else for (const c of out.models.candidates) md.push('- **' + c.id + '** (' + c.maker + ', ' + c.sizeB + 'B): ' + c.fit + '; ' + c.repo + '/' + c.file + ' ' + c.gb + ' GB; licence ' + c.licence + '. Installing needs the owner\'s yes.');
  md.push('', '## Security');
  for (const p of out.projects) {
    md.push('', '### ' + line(p), p.path);
    if (p.report) md.push('```', p.report, '```');
  }
  // the same day can run twice: add to the day's file
  fs.appendFileSync(f, (fs.existsSync(f) ? '\n\n' : '') + md.join('\n') + '\n');
  if (!dir) notebook.append('- ' + notebook.stamp() + ' [checkup] ' + out.summary + '. Full report: notebook/checkups/' + out.date + '.md');
  return f;
}

module.exports = { run, summarize, readProjects };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const only = [], skip = [];
  let models = true;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') only.push(argv[++i]);
    else if (argv[i] === '--skip') skip.push(argv[++i]);
    else if (argv[i] === '--no-models') models = false;
  }
  run({ only, skip, models, onLog: (t) => process.stdout.write(t) })
    .then((o) => { console.log('\n' + o.summary + '\nSaved: ' + o.file); process.exit(0); })
    .catch((e) => { console.error(e.message); process.exit(1); });
}
