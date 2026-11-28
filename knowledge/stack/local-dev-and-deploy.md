# Local development environments and deploying to servers

## Node.js project
```
mkdir myapp; cd myapp; npm.cmd init -y
npm.cmd install express          # small project dependencies are fine; ask before big or global installs
```
- New Next.js app: `npx.cmd create-next-app@latest myapp --ts --tailwind --app --eslint --use-npm` (downloads ~200 MB of packages: ask).
- New Vite app (React/Vue/plain): `npx.cmd create-vite@latest myapp -- --template react-ts`.
- Pin the Node version in `package.json` `"engines": {"node": ">=22"}` and/or `.nvmrc`.
- Start the dev server with the background tool and wait for its URL.

## Python project
```
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install fastapi uvicorn
.\.venv\Scripts\python.exe -m pip freeze > requirements.txt
```
- Run FastAPI: background tool, command `.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8001 --reload`, wait_url `http://127.0.0.1:8001/docs`.

## Static or simple local web server
- `python -m http.server 5500 --bind 127.0.0.1` in the site folder, or `npx.cmd serve -l 5500`.

## Local databases
- PostgreSQL in Docker: `docker run -d --name pg -e POSTGRES_PASSWORD=<owner chooses> -p 5432:5432 -v pgdata:/var/lib/postgresql/data postgres:17`.
- MariaDB in Docker: `docker run -d --name mariadb -e MARIADB_ROOT_PASSWORD=<owner chooses> -p 3306:3306 -v mariadata:/var/lib/mysql mariadb:11`.
- Docker Desktop must be running first. Passwords: the owner types them; keep them in `.env` files that are git-ignored, never in code.

## Docker basics
- `Dockerfile` + `docker build -t myapp .` + `docker run -p 3000:3000 myapp`. Compose: `docker compose up -d`, `docker compose logs -f`, `docker compose down`.
- Node image pattern: `FROM node:22-slim`, `WORKDIR /app`, `COPY package*.json ./`, `RUN npm ci --omit=dev`, `COPY . .`, `CMD ["node","server.js"]`.

## Deploying (always show the plan and wait for the owner's yes)
Git-based: merging to `main` deploys production; other branches get preview URLs. Run `npm.cmd run build` and tests first. Env vars live in the Vercel dashboard.

- Connect: `ssh user@server-ip` with an SSH key (the owner adds the public key in the DigitalOcean panel). Never paste passwords into commands.
- First-time hardening (owner approves each): create a non-root sudo user, `ufw allow OpenSSH; ufw allow 80,443/tcp; ufw enable`, automatic security updates (`unattended-upgrades`).
- Copy files: `scp -r dist user@host:/var/www/site` or `rsync -avz --delete dist/ user@host:/var/www/site/` (`--delete` removes extra files on the server: double-check the path).
- Node app as a service: systemd unit `/etc/systemd/system/myapp.service` (`ExecStart=/usr/bin/node /srv/myapp/server.js`, `Restart=always`, `User=www-data`, `Environment=NODE_ENV=production`), then `systemctl enable --now myapp`. Or pm2: `pm2 start server.js --name myapp && pm2 save && pm2 startup`.
- Python app: gunicorn/uvicorn behind systemd the same way.
- Reverse proxy nginx: `server { server_name example.com; location / { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme; } }`, test `nginx -t`, reload `systemctl reload nginx`.
- HTTPS: `certbot --nginx -d example.com` (Let's Encrypt, free).
- Rollback plan: keep the previous release folder (`/srv/app/releases/<date>` + `current` symlink) or a git tag to redeploy.

### Static hosting
GitHub Pages, Cloudflare Pages or Vercel serve plain HTML for free; deploy from the git repository.
