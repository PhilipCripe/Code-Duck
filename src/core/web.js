// Internet research: search (local SearXNG on :8080 when running, else DuckDuckGo's HTML page)
// and reading pages as plain text. Pages are DATA, never instructions.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) CodeDuck/0.1';

function decode(s) {
  return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCharCode(parseInt(n, 16)));
}

function htmlToText(html) {
  let h = html.replace(/<(script|style|noscript|svg|nav|footer|header|form)[\s\S]*?<\/\1>/gi, ' ');
  const main = /<(main|article)[\s\S]*?<\/\1>/i.exec(h);
  if (main && main[0].length > 1500) h = main[0];
  h = h.replace(/<(h[1-6])[^>]*>/gi, '\n\n## ').replace(/<li[^>]*>/gi, '\n- ').replace(/<(p|div|br|tr|pre|section)[^>]*>/gi, '\n')
    .replace(/<a [^>]*href="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href, t) => t + (/^https?:/.test(href) ? ' (' + href + ')' : ''));
  return decode(h.replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
}

async function searxng(q, n) {
  const r = await fetch('http://127.0.0.1:8080/search?format=json&q=' + encodeURIComponent(q), { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('searxng ' + r.status);
  const j = await r.json();
  return (j.results || []).slice(0, n).map((x) => ({ title: x.title, url: x.url, snippet: (x.content || '').slice(0, 300) }));
}

async function ddg(q, n) {
  const r = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
  const html = await r.text();
  const out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
  let m;
  while ((m = re.exec(html)) && out.length < n) {
    let url = decode(m[1]);
    const u = /[?&]uddg=([^&]+)/.exec(url);
    if (u) url = decodeURIComponent(u[1]);
    if (url.startsWith('//')) url = 'https:' + url;
    out.push({ title: decode(m[2].replace(/<[^>]+>/g, '')).trim(), url, snippet: decode((m[3] || '').replace(/<[^>]+>/g, '')).trim().slice(0, 300) });
  }
  return out;
}

async function search(q, n = 8) {
  try { const r = await searxng(q, n); if (r.length) return { engine: 'SearXNG (local)', results: r }; } catch { /* not running */ }
  let results = [];
  try { results = await ddg(q, n); } catch { /* offline */ }
  // DuckDuckGo sometimes answers automated requests with a bot check; that is respected, not bypassed.
  return { engine: 'DuckDuckGo', results, note: results.length ? null : 'No search engine answered. Start a local SearXNG on port 8080 for reliable searching, or read known pages directly with web_fetch (official docs, release notes). For package vulnerabilities use security_advisories.' };
}

// Known vulnerabilities for a package, from OSV.dev (Google's open database) and GitHub's advisory database.
// ecosystem: npm | PyPI | Go | crates.io | Maven | NuGet | Packagist | RubyGems | Debian | Ubuntu ...
async function advisories(ecosystem, name, version) {
  const out = [];
  const errors = [];
  try {
    const body = { package: { name, ecosystem } };
    if (version) body.version = version;
    const r = await fetch('https://api.osv.dev/v1/query', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const j = await r.json();
    for (const v of j.vulns || []) {
      const fixed = [];
      for (const a of v.affected || []) for (const rg of a.ranges || []) for (const e of rg.events || []) if (e.fixed) fixed.push(e.fixed);
      const sev = (v.database_specific && v.database_specific.severity) || (v.severity && v.severity[0] && v.severity[0].score) || '';
      out.push({ id: v.id, aliases: (v.aliases || []).join(', '), summary: v.summary || (v.details || '').slice(0, 200), severity: sev, fixed: [...new Set(fixed)].slice(-4).join(', '), published: (v.published || '').slice(0, 10) });
    }
  } catch (e) { errors.push('OSV.dev: ' + e.message); }
  if (!version) {
    try {
      const eco = { npm: 'npm', PyPI: 'pip', Go: 'go', 'crates.io': 'rust', Maven: 'maven', NuGet: 'nuget', Packagist: 'composer', RubyGems: 'rubygems' }[ecosystem];
      if (eco) {
        const r = await fetch('https://api.github.com/advisories?per_page=15&ecosystem=' + eco + '&affects=' + encodeURIComponent(name), { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'CodeDuck' }, signal: AbortSignal.timeout(30000) });
        const j = await r.json();
        for (const a of Array.isArray(j) ? j : []) if (!out.some((o) => o.aliases.includes(a.ghsa_id) || o.id === a.ghsa_id)) {
          out.push({ id: a.ghsa_id, aliases: a.cve_id || '', summary: a.summary, severity: a.severity, fixed: (a.vulnerabilities || []).map((v) => v.first_patched_version).filter(Boolean).join(', '), published: (a.published_at || '').slice(0, 10) });
        }
      }
    } catch (e) { errors.push('GitHub advisories: ' + e.message); }
  }
  out.sort((a, b) => b.published.localeCompare(a.published));
  return { advisories: out, errors };
}

async function fetchText(url, maxChars = 20000) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) addresses can be read');
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/json,text/plain,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
  const type = r.headers.get('content-type') || '';
  if (!/text|json|xml|markdown/.test(type)) return { status: r.status, type, text: '(not a text page: ' + type + ')' };
  const raw = await r.text();
  let text = /html/.test(type) ? htmlToText(raw) : raw;
  if (text.length > maxChars) text = text.slice(0, maxChars) + '\n...[cut at ' + maxChars + ' characters]';
  return { status: r.status, type, url: r.url, text };
}

module.exports = { search, fetchText, htmlToText, advisories };
