// Knowledge search: the Markdown packs in knowledge/ (stack guides + notes on the owner's projects),
// the projects' own CLAUDE.md / brief files (read live, so they are always current), and any extra
// folders listed in settings.knowledgeSources. Plain keyword search (BM25): fast, no GPU, no downloads.
const fs = require('fs');
const path = require('path');
const config = require('./config');

const KDIR = path.join(config.APP_ROOT, 'knowledge');
const STOP = new Set('the a an and or of to in on for is are be with this that it as by at from use when not do does how what which your you can will should into only then than more any all its have has was were'.split(' '));

function tokens(s) {
  return (s.toLowerCase().match(/[a-z0-9_#+.]{2,}/g) || [])
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t.length > 1 && !STOP.has(t));
}

function chunkMarkdown(text, source, title) {
  const out = [];
  const lines = text.split(/\r?\n/);
  let head = title;
  let buf = [];
  const flush = () => {
    const body = buf.join('\n').trim();
    if (body.length > 20) {
      for (let i = 0; i < body.length; i += 1800) out.push({ source, heading: head, text: body.slice(i, i + 2000) });
    }
    buf = [];
  };
  let inCode = false;
  for (const l of lines) {
    if (/^```/.test(l)) inCode = !inCode;
    const h = !inCode && /^(#{1,3})\s+(.*)/.exec(l);
    if (h) { flush(); head = title + ' > ' + h[2].trim(); }
    buf.push(l);
  }
  flush();
  return out;
}

function walk(dir, ext, max = 3000, acc = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    if (acc.length >= max) break;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!/^(node_modules|\.git)$/.test(e.name)) walk(p, ext, max, acc); }
    else if (p.toLowerCase().endsWith(ext)) acc.push(p);
  }
  return acc;
}

// The owner's projects: private list in the user folder (older installs kept it in the app folder).
function projectsList() {
  for (const dir of [config.USER_KNOWLEDGE, KDIR]) {
    try { return JSON.parse(fs.readFileSync(path.join(dir, 'projects.json'), 'utf8')).projects || []; } catch { /* next */ }
  }
  return [];
}

// Built-in pages from the app, plus private pages from the user folder. A private page with the same
// relative name (e.g. stack/nextjs-vercel.md) replaces the built-in one.
function knowledgeFiles() {
  const files = new Map();
  for (const [dir, origin] of [[KDIR, 'built-in'], [config.USER_KNOWLEDGE, 'private']]) {
    for (const f of walk(dir, '.md')) files.set(path.relative(dir, f).replace(/\\/g, '/'), { file: f, origin });
  }
  return files;
}

class Knowledge {
  constructor() { this.chunks = []; this.df = new Map(); this.avg = 1; this.sources = []; }

  build() {
    const s = config.load();
    const chunks = [];
    const sources = [];
    const kf = knowledgeFiles();
    for (const [rel, { file, origin }] of kf) {
      chunks.push(...chunkMarkdown(fs.readFileSync(file, 'utf8'), (origin === 'private' ? 'my-knowledge/' : 'knowledge/') + rel, rel.replace(/\.md$/, '')));
    }
    const own = [...kf.values()].filter((x) => x.origin === 'private').length;
    sources.push({ name: 'Code Duck knowledge packs', files: kf.size - own });
    if (own) sources.push({ name: 'My private knowledge (' + config.USER_KNOWLEDGE + ')', files: own });
    for (const p of projectsList()) {
      let n = 0;
      for (const b of p.briefs || []) {
        const f = path.join(p.path, b);
        if (!fs.existsSync(f)) continue;
        chunks.push(...chunkMarkdown(fs.readFileSync(f, 'utf8'), f, p.name + ' ' + b));
        n++;
      }
      sources.push({ name: p.name + ' project files', files: n });
    }
    for (const src of s.knowledgeSources || []) {
      const files = fs.existsSync(src.path) ? walk(src.path, src.glob || '.md', 2500) : [];
      for (const f of files) {
        const rel = path.relative(src.path, f).replace(/\\/g, '/');
        chunks.push(...chunkMarkdown(fs.readFileSync(f, 'utf8'), f, src.name + ': ' + rel));
      }
      sources.push({ name: src.name, files: files.length, missing: !files.length });
    }
    this.index(chunks);
    this.sources = sources;
    return this;
  }

  index(chunks) {
    this.chunks = chunks.map((c) => {
      const toks = tokens(c.heading + ' ' + c.heading + ' ' + c.text);
      const tf = new Map();
      for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
      return { ...c, tf, len: toks.length };
    });
    this.df = new Map();
    for (const c of this.chunks) for (const t of c.tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
    this.avg = this.chunks.reduce((a, c) => a + c.len, 0) / Math.max(1, this.chunks.length);
    return this;
  }

  search(query, k = 5) {
    const q = [...new Set(tokens(query))];
    const N = this.chunks.length;
    const scored = [];
    for (const c of this.chunks) {
      let s = 0;
      for (const t of q) {
        const f = c.tf.get(t);
        if (!f) continue;
        const idf = Math.log(1 + (N - this.df.get(t) + 0.5) / (this.df.get(t) + 0.5));
        s += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * c.len / this.avg));
      }
      if (s > 0) scored.push([s, c]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    return scored.slice(0, k).map(([score, c]) => ({ score: +score.toFixed(2), source: c.source, heading: c.heading, text: c.text }));
  }
}

let shared = null;
function get() { if (!shared) shared = new Knowledge().build(); return shared; }
function rebuild() { shared = new Knowledge().build(); return shared; }

module.exports = { Knowledge, get, rebuild, tokens, chunkMarkdown, projectsList, KDIR };
