# Electron and Windows tooling guide

## Electron app structure
- `main` process (Node): windows, files, child processes. `renderer` (web page): UI. `preload.js` bridges them with `contextBridge.exposeInMainWorld('api', {...})` and `ipcRenderer.invoke` / `ipcMain.handle`.
- Security: `contextIsolation: true`, `nodeIntegration: false`, a Content-Security-Policy meta tag, never `eval` remote content, open external links with `shell.openExternal`.
- Window icon: `new BrowserWindow({ icon: 'assets/icon.ico' })`; taskbar grouping: `app.setAppUserModelId('...')`.
- Screen capture: `webContents.capturePage()` for a window, `desktopCapturer` for screens. Hidden windows can load a URL and capture it (Code Duck screen tests do this and collect `console-message` errors).
- Packaging: electron-builder (`--win portable` or `nsis`) needs an `.ico` with a 256 px image.
- Install note: Electron's postinstall unzip fails under Node 24 (only `locales` gets extracted). Fix: unzip `%LOCALAPPDATA%\electron\Cache\<hash>\electron-v*-win32-x64.zip` into `node_modules/electron/dist` and write `electron.exe` into `node_modules/electron/path.txt`.

## PowerShell essentials (Windows PowerShell 5.1)
- No `&&`/`||`: use `cmd1; if ($?) { cmd2 }`.
- `Get-ChildItem -Recurse -Filter *.cs`, `Select-String -Path *.ts -Pattern 'foo'`, `Get-Content file -TotalCount 40`, `Test-Path`, `New-Item -ItemType Directory -Force`.
- Write UTF-8 files: `Set-Content -Encoding utf8` writes a BOM in 5.1, which can break JSON readers (package.json). Prefer the write_file tool.
- Run a long server in the background: `Start-Process npm.cmd -ArgumentList 'run','dev' -WorkingDirectory $PWD -WindowStyle Minimized`. Stop by port: `Get-NetTCPConnection -LocalPort 3000 | % { Stop-Process -Id $_.OwningProcess }` (ask first).
- Wait for a port: `for($i=0;$i -lt 60;$i++){ if (Test-NetConnection 127.0.0.1 -Port 3000 -InformationLevel Quiet) {break}; Start-Sleep 1 }`.
- Environment: `$env:NAME = 'x'`. Paths with spaces need quotes; call exes with `& "C:\path with space\x.exe" args`.

## Git
- `git status`, `git diff`, `git log --oneline -10`, `git switch -c feature/x`. Commit only when the owner asks. Never push to main / force-push without approval.

## Local AI with llama.cpp
- Good models for a 12 GB graphics card: Ministral 3 14B Instruct Q4_K_M (Mistral AI, Apache 2.0, vision via mmproj), Gemma 4 12B QAT Q4_0 (Google, vision).
- A 14B Q4 model uses about 8.5 GB; with an 8-bit KV cache a 24k context fits in 12 GB. Larger models (Devstral Small 24B, Mistral Small 24B) need about 14 GB at Q4 and would spill into system RAM (slower).
- llama-server API: OpenAI-compatible `/v1/chat/completions` (tools need `--jinja`), `/health`, `/v1/models`.
