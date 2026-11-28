// Before publishing (GitHub) or building the .exe: lists the files that would be public and refuses
// if any of them mention the owner's private projects, folders, user name, or contain secrets.
// The private words come from the owner's own private files, so nothing personal is written here.
//   node tools/check-public.js            check
//   node tools/check-public.js --list     also print the file list
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const config = require('../src/core/config');
const security = require('../src/core/security');
const knowledge = require('../src/core/knowledge');

const ROOT = path.resolve(__dirname, '..');
const list = process.argv.includes('--list');

// Files git would publish (tracked + new, minus .gitignore).
function publicFiles() {
  try {
    const out = execSync('git ls-files --cached --others --exclude-standard', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split(/\r?\n/).filter(Boolean);
  } catch {
    console.error('This folder is not a git repository yet. Run "git init" first so .gitignore can be applied.');
    process.exit(2);
  }
}

// Words that would reveal private information: project names and folders from the private project
// list, the Windows user name, the private data folder, plus the owner's own extra words.
function privateWords() {
  const w = new Set();
  for (const p of knowledge.projectsList()) {
    if (p.name && p.name.length > 3 && !/^code duck$/i.test(p.name)) w.add(p.name.replace(/\s*\(.*\)\s*/, ''));
    if (p.path) w.add(path.dirname(p.path.replace(/\\/g, '/')));
  }
  const user = os.userInfo().username;
  if (user && user.length > 2) w.add(user);
  for (const x of config.load().privateWords || []) w.add(x);
  // words the owner decided may be public (private setting publicOkWords, e.g. a tool they publish too)
  const ok = new Set((config.load().publicOkWords || []).map((x) => x.toLowerCase()));
  return [...w].filter((x) => x && x.length > 2 && !ok.has(x.toLowerCase()));
}

const words = privateWords();
const okPhrases = (config.load().publicOkPhrases || []).filter((p) => p && p.length > 3);
const re = words.length ? new RegExp(words.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\//g, '[\\\\/]+')).join('|'), 'i') : null;
const files = publicFiles();
const problems = [];
const findings = [];
for (const rel of files) {
  const f = path.join(ROOT, rel);
  let buf;
  try { buf = fs.readFileSync(f); } catch { continue; }
  if (buf.includes(0)) continue; // binary (pictures)
  const text = buf.toString('utf8');
  if (re) text.split(/\r?\n/).forEach((line, i) => {
    // phrases the owner wants public (private setting publicOkPhrases, e.g. their full name as author)
    // are removed first, so the same word elsewhere (like a C:\Users\<name> path) is still caught
    let l = line;
    for (const p of okPhrases) l = l.split(new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')).join(' ');
    const m = re.exec(l);
    if (m) problems.push(rel + ':' + (i + 1) + '  mentions "' + m[0] + '"');
  });
  security.scanFile(f, rel, findings);
}
const secrets = findings.filter((x) => x.kind === 'secret' && x.severity === 'high');
for (const s of secrets) problems.push(s.file + ':' + s.line + '  ' + s.title);
// private folders must never be in the public list
for (const rel of files) if (/^(notebook|models)\//.test(rel) || /^knowledge\/(projects|learned)/.test(rel) || rel === 'CLAUDE.md') problems.push(rel + '  is private and must not be published');

if (list) console.log(files.join('\n') + '\n');
console.log(files.length + ' public file(s) checked against ' + words.length + ' private word(s) and the secret scanner.');
if (problems.length) {
  console.log('NOT SAFE TO PUBLISH:\n' + problems.map((p) => '  ' + p).join('\n'));
  process.exit(1);
}
console.log('OK: nothing private found.');
