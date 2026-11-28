// Code Duck's private notebook: %APPDATA%\CodeDuck\notebook\
//   NOTES.md            what Code Duck has done, learned and decided (newest entries at the bottom)
//   projects/<name>.md  notes per project (kept OUT of the project folders so they are never deployed)
//   models.md           results of model checks
// The folder is git-ignored and the push/deploy gate refuses anything that would carry it.
const fs = require('fs');
const path = require('path');
const config = require('./config');

// In the user folder (never in the app folder, so it can never be published with the app).
const DIR = path.join(config.DATA_DIR, 'notebook');
// Older installs kept it in the app folder: copy it over once.
(function migrate() {
  const old = path.join(config.APP_ROOT, 'notebook');
  try { if (!fs.existsSync(DIR) && fs.existsSync(path.join(old, 'NOTES.md'))) fs.cpSync(old, DIR, { recursive: true }); } catch { /* read-only app folder */ }
})();
const NOTES = path.join(DIR, 'NOTES.md');
const HEADER = '# Code Duck notebook\n\nPrivate working notes. Lives only on this PC: never copy, commit, push or deploy this folder.\n' +
  'Newest entries are at the bottom. Code Duck reads the top section and the last entries at the start of every task.\n\n' +
  '## Standing notes\n- (add lasting lessons here)\n\n## Log\n';

function ensure() {
  fs.mkdirSync(path.join(DIR, 'projects'), { recursive: true });
  if (!fs.existsSync(NOTES)) fs.writeFileSync(NOTES, HEADER);
  const gi = path.join(DIR, '.gitignore');
  if (!fs.existsSync(gi)) fs.writeFileSync(gi, '*\n');
}

function slug(cwd) { return path.basename(path.resolve(cwd)).replace(/[^\w.-]+/g, '-').toLowerCase() || 'root'; }
function projectFile(cwd) { return path.join(DIR, 'projects', slug(cwd) + '.md'); }

// local time, e.g. "2026-11-27 16:52"
function stamp() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }

function append(text) { ensure(); fs.appendFileSync(NOTES, text.endsWith('\n') ? text : text + '\n'); }

// Standing notes + the last `n` log entries, for the system prompt.
function summary(n = 12, maxChars = 3500) {
  ensure();
  const t = fs.readFileSync(NOTES, 'utf8');
  const i = t.indexOf('## Log');
  const top = i >= 0 ? t.slice(0, i) : t;
  const log = i >= 0 ? t.slice(i).split(/\r?\n(?=- \d{4}-)/).slice(1).slice(-n).join('\n') : '';
  const out = top.replace(HEADER.split('## Standing notes')[0], '') + (log ? '\n## Recent log\n' + log : '');
  return out.length > maxChars ? out.slice(-maxChars) : out;
}

function projectNotes(cwd, maxChars = 3000) {
  ensure();
  let t = '';
  try { t = fs.readFileSync(projectFile(cwd), 'utf8'); } catch { /* none */ }
  // older versions kept notes in <project>/.codeduck/memory.md: still read them
  try { t = fs.readFileSync(path.join(cwd, '.codeduck', 'memory.md'), 'utf8') + t; } catch { /* none */ }
  return t.length > maxChars ? t.slice(-maxChars) : t;
}

function addProjectNote(cwd, note) {
  ensure();
  const f = projectFile(cwd);
  if (!fs.existsSync(f)) fs.writeFileSync(f, '# Notes for ' + path.resolve(cwd) + '\n\n');
  fs.appendFileSync(f, '- ' + stamp() + ': ' + note.replace(/\s*\n\s*/g, ' ') + '\n');
  return f;
}

function logTask({ cwd, request, answer, tools, model, ok }) {
  const first = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  append('- ' + stamp() + ' [' + path.basename(cwd) + '] ' + (ok ? '' : '(stopped/failed) ') + first(request, 160) +
    '\n  -> ' + (first(answer, 220) || '(no answer)') + (tools && tools.length ? '\n  tools: ' + summarizeTools(tools) : '') + (model ? ' | model: ' + model : ''));
}

function summarizeTools(tools) {
  const c = {};
  for (const t of tools) c[t] = (c[t] || 0) + 1;
  return Object.entries(c).map(([k, v]) => k + (v > 1 ? ' x' + v : '')).join(', ');
}

function isNotebookPath(p) {
  const r = path.relative(DIR, path.resolve(p));
  return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
}

module.exports = { stamp, DIR, NOTES, ensure, summary, projectNotes, addProjectNote, logTask, append, isNotebookPath, projectFile };
