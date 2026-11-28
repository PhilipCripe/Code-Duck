# Secure coding practices (checked before every push)

Code Duck runs `security_check` automatically before any git push or deploy and refuses while HIGH findings remain. Use `security_advisories` for known vulnerabilities in a package version, and web_fetch on official advisories (nextjs.org/blog, GitHub Security Advisories, NVD, OSV.dev) to learn the details.

## OWASP Top 10 in plain words
1. **Broken access control**: check on the server that THIS user may do THIS action on THIS record (admin routes, `/api/profile/[slug]` edits). Never trust IDs or roles sent by the browser.
2. **Cryptographic failures**: HTTPS everywhere; passwords with bcrypt/scrypt/argon2 (never MD5/SHA1/plain); secrets in env vars; HttpOnly + Secure + SameSite cookies.
3. **Injection**: parameterised SQL (`sql\`... ${x}\`` with Neon, `$1`, `?`); no shell commands built from input; no `eval`.
4. **Insecure design**: rate limits on login/signup/forms, bot protection (e.g. Turnstile) on public forms, limits on uploads.
5. **Security misconfiguration**: debug off, no default passwords, least-privilege database users, CORS only for needed origins, security headers (CSP, X-Content-Type-Options, Referrer-Policy, frame-ancestors).
6. **Vulnerable components**: keep frameworks patched (`npm audit`, `security_advisories`), remove unused packages, pin versions with lock files.
7. **Authentication failures**: lock-out/rate-limit, session expiry, rotate session on login, secure password reset tokens (random, single-use, short-lived).
8. **Integrity failures**: verify webhooks (Stripe signature on the RAW body), don't load scripts from untrusted CDNs without SRI, protect the CI/CD pipeline.
9. **Logging failures**: log security events (failed logins, admin actions) without logging secrets or personal data.
10. **SSRF**: when the server fetches a URL from user input, allow-list hosts and block internal addresses (127.0.0.1, 169.254.169.254, 10.x, 192.168.x).

## Per language
- **JavaScript/TypeScript/Next.js**: escape output (React does by default; `dangerouslySetInnerHTML` only with sanitised HTML, JSON-LD with `.replace(/</g,'\\u003c')`); validate input with a schema (zod) in route handlers and server actions; check auth inside every server action; never put secrets in `NEXT_PUBLIC_*`; set `images.remotePatterns` narrowly; keep Next.js on a patched version.
- **Python**: `subprocess.run([...])` without `shell=True`; `yaml.safe_load`; never `pickle` untrusted data; parameterised DB queries; `secrets` module for tokens; set `verify=True` (default) on requests.
- **C++**: no `strcpy/sprintf/gets`; bounds-checked containers; initialise variables; watch integer overflow in sizes; validate file formats before parsing (save files, mods, network packets); compile with `/W4` and use sanitizers (`/fsanitize=address`).
- **Unreal**: never trust the client in multiplayer (server-authoritative RPCs with `WithValidation`); validate mod/JSON content packs before loading.
- **SQL / MariaDB / Postgres**: separate database users per app with only the needed rights; no `root` for apps; backups encrypted; TLS for remote connections.
- **Linux servers**: SSH keys only (no password login), firewall (ufw), automatic security updates, fail2ban, services as non-root users.
- **Electron**: `contextIsolation: true`, `nodeIntegration: false`, CSP, validate IPC input in the main process, never load remote content with Node access.

## Secrets
- Never commit `.env*`, keys, tokens; `.gitignore` them. If one was committed, it must be rotated (changed), not just deleted from git.
- Tokens never in URLs (git remotes, query strings) or logs.
