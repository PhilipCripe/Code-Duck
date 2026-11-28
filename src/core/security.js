// Security check over a batch of code: leaked secrets, risky code patterns, vulnerable
// dependencies (npm audit, OSV.dev for Python), and risky config. Used by the security_check tool
// and automatically before any push or deploy (see agent.js PUSH gate).
const fs = require('fs');
const path = require('path');
const shell = require('./shell');

const SECRET_RULES = [
  ['high', 'Private key', /-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ['high', 'AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['high', 'Stripe live secret key', /\b(sk|rk)_live_[0-9a-zA-Z]{20,}/],
  ['high', 'GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ['high', 'Anthropic / OpenAI style API key', /\bsk-(ant-)?[A-Za-z0-9_-]{30,}/],
  ['high', 'Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
  ['high', 'Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['high', 'Hugging Face token', /\bhf_[A-Za-z0-9]{30,}\b/],
  ['high', 'Token inside a git/https URL', /https?:\/\/[^\s/:@'"]+:[^\s/@'"]{8,}@/],
  ['high', 'Database URL with password', /\b(postgres(ql)?|mysql|mariadb|mongodb(\+srv)?):\/\/[^\s:'"]+:[^\s@'"]{4,}@/],
  ['medium', 'Hard-coded password or secret', /\b(password|passwd|secret|api[_-]?key|token)\b\s*[:=]\s*['"][^'"\s]{6,}['"]/i],
];

// [severity, title, regex, file extensions it applies to, advice]
const CODE_RULES = [
  ['high', 'eval / new Function on dynamic input', /\beval\s*\(|new Function\s*\(/, /\.(m?[jt]sx?|cjs)$/, 'Never evaluate strings as code.'],
  // real SQL shape (SELECT..FROM, INSERT INTO, UPDATE x SET, DELETE FROM) glued to a variable; tagged sql`` templates are safe
  ['high', 'SQL built by joining strings', /\b(SELECT\b[^;\n]{0,120}\bFROM|INSERT\s+INTO|UPDATE\s+[\w."`]+\s+SET|DELETE\s+FROM)\b[^;\n]{0,200}(['"]\s*\+\s*[\w(]|\$\{[^}]+\}[^`]*`\s*[,)]|%s['"]\s*%|['"]\s*\.format\(|^\s*f["'])/i, /\.(m?[jt]sx?|py|php|java|cs)$/, 'Use parameterised queries ($1 / ? placeholders or the sql`` tagged template).'],
  ['high', 'SQL built by joining strings', /\b(query|execute|raw|unsafe)\s*\(\s*(f["']|`[^`]*\$\{|["'][^"']*\b(SELECT|INSERT|UPDATE|DELETE)\b[^"']*["']\s*\+)/i, /\.(m?[jt]sx?|py|php)$/, 'Use parameterised queries ($1 / ? placeholders or the sql`` tagged template).'],
  ['medium', 'HTML injected without escaping (XSS)', /dangerouslySetInnerHTML(?!=\{\{\s*__html:\s*JSON\.stringify)|\.innerHTML\s*=(?!\s*['"`]\s*['"`]\s*;)|\.insertAdjacentHTML\(|document\.write\s*\(|v-html=/, /\.(m?[jt]sx?|vue|html)$/, 'Escape user content or sanitise it (e.g. DOMPurify) before inserting HTML.'],
  ['high', 'Shell command built from variables', /(exec|execSync|spawn)\s*\(\s*`[^`]*\$\{|child_process[^\n]*\+\s*\w|subprocess\.\w+\([^)]*shell\s*=\s*True|os\.system\s*\(|os\.popen\s*\(/, /\.(m?[jt]sx?|cjs|py)$/, 'Pass arguments as a list and never through a shell.'],
  ['high', 'Unsafe deserialisation', /pickle\.loads?\s*\(|yaml\.load\s*\((?![^)]*SafeLoader)|marshal\.loads|unserialize\s*\(/, /\.(py|php)$/, 'Use json, or yaml.safe_load.'],
  ['medium', 'TLS certificate checks turned off', /verify\s*=\s*False|rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0|CURLOPT_SSL_VERIFYPEER\s*,\s*(0|false)/i, /./, 'Keep certificate verification on.'],
  ['medium', 'Weak hashing for passwords or tokens', /\b(md5|sha1)\b\s*\(|createHash\(\s*['"](md5|sha1)['"]\)|hashlib\.(md5|sha1)\(/i, /\.(m?[jt]sx?|py|php)$/, 'Use bcrypt/scrypt/argon2 for passwords, SHA-256+ elsewhere.'],
  ['medium', 'CORS open to every site', /Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*|cors\(\s*\)|allow_origins\s*=\s*\[\s*['"]\*['"]/, /./, 'Allow only the site origins that need it.'],
  ['medium', 'Debug mode left on', /\bDEBUG\s*=\s*True\b|app\.run\([^)]*debug\s*=\s*True|display_errors\s*=\s*On/, /\.(py|php|ini)$/, 'Turn debug off for production.'],
  // publishable keys and site keys are public by design (Stripe pk_, Turnstile site key)
  ['medium', 'Secret exposed to the browser', /NEXT_PUBLIC_(?![A-Z_]*(PUBLISHABLE|SITE_KEY|PUBLIC|ANON))[A-Z_]*(SECRET|PRIVATE|PASSWORD|TOKEN|API_KEY|_KEY)\b/, /\.(m?[jt]sx?|env[\w.]*)$|(^|[\\/])\.env[^\\/]*$/, 'NEXT_PUBLIC_ values are sent to every visitor. Keep secrets server-side.'],
  ['medium', 'JSON put into a <script> tag without escaping "<"', /dangerouslySetInnerHTML=\{\{\s*__html:\s*JSON\.stringify/, /\.(m?[jt]sx?)$/, 'Use JSON.stringify(x).replace(/</g, "\\u003c") so a "</script>" inside the data cannot break out.'],
  ['medium', 'Path built from user input (path traversal)', /(readFile|createReadStream|sendFile|open)\s*\([^)]*(req\.|params\.|query\.|searchParams)/, /\.(m?[jt]sx?|py)$/, 'Resolve the path and check it stays inside the allowed folder.'],
  ['medium', 'Open redirect', /redirect\s*\(\s*(req\.|searchParams\.get|request\.args)/, /\.(m?[jt]sx?|py)$/, 'Only redirect to known paths.'],
  ['low', 'Math.random used for something secret', /Math\.random\(\)[^\n]*(token|secret|password|id|key)|(token|secret|password|key)[^\n]*Math\.random\(\)/i, /\.(m?[jt]sx?)$/, 'Use crypto.randomUUID() or crypto.getRandomValues().'],
  ['high', 'Unsafe C string function', /\b(strcpy|strcat|sprintf|gets)\s*\(/, /\.(c|cc|cpp|cxx|h|hpp)$/, 'Use bounded versions (snprintf, std::string) to avoid buffer overflows.'],
  ['medium', 'Insecure http:// address in code', /['"]http:\/\/(?!localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|schemas\.|www\.w3\.org)[a-z0-9.-]+\.[a-z]{2,}/i, /\.(m?[jt]sx?|py|php|json)$/, 'Use https:// for anything leaving this PC.'],
  ['medium', 'chmod 777 / world-writable', /chmod\s+(-R\s+)?777|0o?777/, /./, 'Give the least permissions needed.'],
];

const SKIP = /(^|[\\/])(node_modules|\.git|\.next|dist|build|out|\.venv[\w-]*|venv|__pycache__|Binaries|Intermediate|Saved|DerivedDataCache|models|\.codeduck|notebook)([\\/]|$)/;
const TEXT_EXT = /\.(m?[jt]sx?|cjs|py|php|java|cs|go|rs|rb|c|cc|cpp|cxx|h|hpp|sql|sh|ps1|bat|ya?ml|toml|ini|json|env|html|vue|svelte|conf|tf|properties|txt|md)$|(^|[\\/])\.env[^\\/]*$|Dockerfile$/i;

async function git(cwd, args) { const r = await shell.run('git ' + args, { cwd, timeoutMs: 30000 }); return r.code === 0 ? r.output : null; }

// Which files to check: what would be pushed (commits not on the remote yet + uncommitted changes),
// or everything when scope is "all" or this is not a git repository.
async function filesToCheck(cwd, scope) {
  const inRepo = (await git(cwd, 'rev-parse --is-inside-work-tree')) === 'true';
  if (scope !== 'all' && inRepo) {
    let names = '';
    const up = await git(cwd, 'rev-parse --abbrev-ref --symbolic-full-name @{u}');
    if (up && !/fatal/.test(up)) names += (await git(cwd, 'diff --name-only ' + up + '...HEAD')) || '';
    else names += (await git(cwd, 'diff --name-only HEAD~20..HEAD')) || (await git(cwd, 'ls-files')) || '';
    names += '\n' + ((await git(cwd, 'diff --name-only HEAD')) || '') + '\n' + ((await git(cwd, 'ls-files --others --exclude-standard')) || '');
    const list = [...new Set(names.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))].map((f) => path.join(cwd, f)).filter((f) => fs.existsSync(f));
    return { inRepo, files: list, what: up ? 'changes not yet on ' + up : 'recent and uncommitted changes' };
  }
  const out = [];
  (function walk(d) {
    let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) { const p = path.join(d, e.name); if (SKIP.test(p.slice(cwd.length))) continue; if (e.isDirectory()) walk(p); else if (out.length < 5000) out.push(p); }
  })(cwd);
  return { inRepo, files: out, what: 'all files' };
}

function scanFile(f, rel, findings) {
  if (!TEXT_EXT.test(f) || SKIP.test(rel)) return;
  let text;
  try { if (fs.statSync(f).size > 1.5e6) return; text = fs.readFileSync(f, 'utf8'); } catch { return; }
  if (/\.min\.js$/.test(f)) return;
  const isTest = /(\.test\.|\.spec\.|[\\/]tests?[\\/]|__tests__)/.test(rel);
  const isDoc = /\.(md|txt)$|\.env\.(example|sample|template)$/i.test(f);
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (line.length > 2000) return;
    for (const [sev, title, re] of SECRET_RULES) {
      if (re.test(line) && !/(example|placeholder|your[-_ ]?(key|token)|xxxx|<[^>]+>|process\.env|os\.environ|getenv)/i.test(line)) {
        findings.push({ severity: isTest && sev === 'medium' ? 'low' : sev, kind: 'secret', title, file: rel, line: i + 1, text: line.trim().replace(/(['"]?)[A-Za-z0-9_\-+/=]{12,}/g, '$1***').slice(0, 160) });
      }
    }
    for (const [sev, title, re, ext, advice] of CODE_RULES) {
      if (isDoc) continue; // documentation mentions risky things on purpose
      if (/^\s*(\/\/|#|\*|\/\*|--)/.test(line)) continue; // comments
      if (/SQL built/.test(title) && /\bsql\s*`/.test(line)) continue; // tagged sql`` templates are parameterised
      if (ext.test(f) && re.test(line) && !/codeduck-ignore/.test(line)) {
        findings.push({ severity: isTest ? 'low' : sev, kind: 'code', title, file: rel, line: i + 1, text: line.trim().slice(0, 160), advice });
      }
    }
  });
}

async function npmAudit(cwd) {
  if (!fs.existsSync(path.join(cwd, 'package-lock.json'))) return [];
  const r = await shell.run('npm.cmd audit --json --omit=dev', { cwd, timeoutMs: 120000, maxChars: 400000 });
  let j; try { j = JSON.parse(r.output.slice(r.output.indexOf('{'))); } catch { return [{ severity: 'low', kind: 'deps', title: 'npm audit could not run (offline?)', file: 'package-lock.json' }]; }
  return Object.values(j.vulnerabilities || {}).map((v) => ({
    severity: v.severity === 'critical' || v.severity === 'high' ? 'high' : v.severity === 'moderate' ? 'medium' : 'low',
    kind: 'deps', title: 'Vulnerable package ' + v.name + ' (' + v.severity + ')', file: 'package-lock.json',
    advice: v.fixAvailable ? 'Fix available: npm.cmd audit fix' + (v.fixAvailable.isSemVerMajor ? ' (major version change: test after)' : '') : 'No fix yet; check whether it is reachable.',
    text: (v.via || []).map((x) => (typeof x === 'string' ? x : x.title)).filter(Boolean).slice(0, 2).join('; '),
  }));
}

async function pythonOsv(cwd) {
  const req = path.join(cwd, 'requirements.txt');
  if (!fs.existsSync(req)) return [];
  const pins = fs.readFileSync(req, 'utf8').split(/\r?\n/).map((l) => /^([A-Za-z0-9_.-]+)==([^\s;#]+)/.exec(l.trim())).filter(Boolean);
  if (!pins.length) return [];
  try {
    const r = await fetch('https://api.osv.dev/v1/querybatch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ queries: pins.map((m) => ({ package: { name: m[1], ecosystem: 'PyPI' }, version: m[2] })) }) });
    const j = await r.json();
    const out = [];
    (j.results || []).forEach((res, i) => { if (res.vulns && res.vulns.length) out.push({ severity: 'high', kind: 'deps', title: 'Vulnerable Python package ' + pins[i][1] + '==' + pins[i][2], file: 'requirements.txt', text: res.vulns.slice(0, 4).map((v) => v.id).join(', '), advice: 'Upgrade to a fixed version (see osv.dev).' }); });
    return out;
  } catch { return [{ severity: 'low', kind: 'deps', title: 'OSV.dev could not be reached (offline?)', file: 'requirements.txt' }]; }
}

async function trackedSecretsFiles(cwd, inRepo) {
  if (!inRepo) return [];
  const files = (await git(cwd, 'ls-files')) || '';
  const hasToken = (f) => { try { return /_authToken|_password|:_auth\b/.test(fs.readFileSync(path.join(cwd, f), 'utf8')); } catch { return false; } };
  return files.split(/\r?\n/).filter((f) => /(^|\/)\.env(\.(?!example$|sample$|template$)[\w.]+)?$|\.(pem|key|p12|pfx)$|(^|\/)id_(rsa|ed25519)$|credentials\.json$/.test(f) || (/(^|\/)\.npmrc$/.test(f) && hasToken(f)))
    .map((f) => ({ severity: 'high', kind: 'secret', title: 'Secret file is tracked by git', file: f, advice: 'Remove it from git (git rm --cached), add it to .gitignore, and change the secret.' }));
}

async function check(cwd, { scope = 'changes', deps = true } = {}) {
  const { inRepo, files, what } = await filesToCheck(cwd, scope);
  const findings = [];
  for (const f of files) scanFile(f, path.relative(cwd, f).replace(/\\/g, '/'), findings);
  findings.push(...await trackedSecretsFiles(cwd, inRepo));
  if (deps) {
    const dep = [...await npmAudit(cwd), ...await pythonOsv(cwd)];
    // Packages that were already vulnerable before this batch: reported, but they only block a push
    // when this batch changes the package files (otherwise every unrelated fix would be stuck).
    const touched = files.some((f) => /(package(-lock)?\.json|requirements[\w.-]*\.txt|pyproject\.toml)$/i.test(f));
    for (const d of dep) {
      if (scope !== 'all' && !touched && d.severity === 'high') { d.severity = 'medium'; d.title += ' (already there before these changes)'; }
      findings.push(d);
    }
  }
  const count = (s) => findings.filter((x) => x.severity === s).length;
  return { ok: count('high') === 0, scope: what, files: files.length, high: count('high'), medium: count('medium'), low: count('low'), findings };
}

function report(r, max = 40) {
  const head = (r.ok ? 'PASSED' : 'FAILED') + ' security check of ' + r.files + ' file(s) (' + r.scope + '): ' + r.high + ' high, ' + r.medium + ' medium, ' + r.low + ' low.';
  const order = { high: 0, medium: 1, low: 2 };
  const lines = r.findings.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, max)
    .map((f) => '[' + f.severity.toUpperCase() + '] ' + f.title + ' - ' + f.file + (f.line ? ':' + f.line : '') + (f.text ? '\n    ' + f.text : '') + (f.advice ? '\n    fix: ' + f.advice : ''));
  return head + (lines.length ? '\n' + lines.join('\n') : '') + (r.findings.length > max ? '\n...and ' + (r.findings.length - max) + ' more' : '');
}

module.exports = { check, report, scanFile, SECRET_RULES, CODE_RULES };
