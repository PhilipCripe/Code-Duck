// Screen tests. A project lists them in .codeduck/screentests.json:
// { "tests": [
//   { "name": "home", "url": "http://localhost:3000/", "width": 1280, "height": 800, "wait": 3000,
//     "threshold": 0.01, "ask": "Is there a visible header with the site logo and no error text?" },
//   { "name": "editor", "window": "UnrealEditor", "ask": "Is the level viewport showing a landscape?" },
//   { "name": "desktop", "screen": true }
// ] }
// Each run captures the picture, compares it with the saved baseline (first run saves it), and,
// when "ask" is set, asks the local vision model a yes/no question about the picture.
const fs = require('fs');
const path = require('path');
const imagediff = require('./imagediff');

function file(cwd) { return path.join(cwd, '.codeduck', 'screentests.json'); }

function load(cwd) {
  try { return JSON.parse(fs.readFileSync(file(cwd), 'utf8')).tests || []; } catch { return []; }
}

function safe(name) { return String(name).replace(/[^\w.-]+/g, '_'); }

async function capture(t, out, screen) {
  if (t.url) return screen.captureUrl(t.url, out, { width: t.width || 1280, height: t.height || 800, waitMs: t.wait || 2500 });
  if (t.window) { await screen.captureWindow(t.window, out); return { path: out }; }
  await screen.captureScreen(out);
  return { path: out };
}

async function runOne(cwd, t, { screen, vision, updateBaseline = false } = {}) {
  const dir = path.join(cwd, '.codeduck', 'screens');
  const base = path.join(dir, 'baseline', safe(t.name) + '.png');
  const latest = path.join(dir, 'latest', safe(t.name) + '.png');
  const diff = path.join(dir, 'diff', safe(t.name) + '.png');
  for (const d of ['baseline', 'latest', 'diff']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  // pictures stay on this PC: keep them out of the project's git (and so out of any deploy)
  const gi = path.join(cwd, '.codeduck', '.gitignore');
  if (!fs.existsSync(gi)) fs.writeFileSync(gi, 'screens/\nmemory.md\n');
  const res = { name: t.name, latest, baseline: base, pass: true, notes: [] };
  try {
    const cap = await capture(t, latest, screen);
    if (cap && cap.consoleErrors && cap.consoleErrors.length) {
      res.consoleErrors = cap.consoleErrors;
      if (t.failOnConsoleErrors !== false) { res.pass = false; res.notes.push(cap.consoleErrors.length + ' console error(s) on the page'); }
    }
    if (cap && cap.loadError) { res.pass = false; res.notes.push('page failed to load: ' + cap.loadError); }
    if (updateBaseline || !fs.existsSync(base)) {
      fs.copyFileSync(latest, base);
      res.notes.push(updateBaseline ? 'baseline updated' : 'no baseline yet: saved this picture as the baseline');
    } else if (t.compare !== false) {
      const c = imagediff.compare(base, latest, diff, { tolerance: t.tolerance || 24 });
      res.diff = diff;
      res.changed = c.sizeChanged ? 1 : c.ratio;
      const limit = t.threshold ?? 0.01;
      if (c.sizeChanged) { res.pass = false; res.notes.push('picture size changed from ' + c.a.join('x') + ' to ' + c.b.join('x')); }
      else if (c.ratio > limit) { res.pass = false; res.notes.push((c.ratio * 100).toFixed(2) + '% of pixels changed (limit ' + (limit * 100) + '%), area ' + c.box.join(',')); }
      else res.notes.push((c.ratio * 100).toFixed(3) + '% of pixels changed (within limit)');
    }
    if (t.ask && vision) {
      const q = t.ask + '\nAnswer on the first line with only YES or NO, then one short sentence explaining why.';
      const a = (await vision(latest, q)).trim();
      res.visionAnswer = a;
      if (!/^\W*yes\b/i.test(a)) { res.pass = false; res.notes.push('vision check said: ' + a.split('\n')[0]); }
    }
  } catch (e) {
    res.pass = false;
    res.notes.push('error: ' + e.message);
  }
  return res;
}

async function runAll(cwd, opts = {}) {
  let tests = load(cwd);
  if (opts.names && opts.names.length) tests = tests.filter((t) => opts.names.includes(t.name));
  const results = [];
  for (const t of tests) results.push(await runOne(cwd, t, opts));
  return results;
}

module.exports = { load, runOne, runAll, file };
