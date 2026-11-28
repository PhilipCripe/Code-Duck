// Runs PowerShell commands with a time limit and captured, size-limited output.
const { spawn } = require('child_process');

const fs = require('fs');
const GIT_BASH = ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files (x86)/Git/bin/bash.exe'].find((p) => fs.existsSync(p));

// shell: "powershell" (default), "bash" (Git Bash: Linux-style commands on Windows files),
// "wsl" (a real Linux distribution in WSL; needs one installed)
function argv(shell, command, cwd) {
  if (shell === 'bash') {
    if (!GIT_BASH) throw new Error('Git Bash is not installed');
    return [GIT_BASH, ['-lc', command]];
  }
  if (shell === 'wsl') return ['wsl.exe', ['--cd', cwd || '~', '-e', 'bash', '-lc', command]];
  return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference="SilentlyContinue"; ' + command]];
}

function run(command, { cwd, timeoutMs = 120000, maxChars = 30000, signal, env, shell } = {}) {
  return new Promise((resolve) => {
    let exe, args;
    try { [exe, args] = argv(shell, command, cwd); } catch (e) { resolve({ code: -1, output: e.message }); return; }
    const p = spawn(exe, args, { cwd, windowsHide: true, env: { ...process.env, ...(env || {}) } });
    let out = '';
    let killed = false;
    const add = (d) => { out += d; if (out.length > maxChars * 3) out = out.slice(-maxChars * 2); };
    p.stdout.on('data', add);
    p.stderr.on('data', add);
    const kill = () => { killed = true; spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); };
    const t = setTimeout(kill, timeoutMs);
    if (signal) signal.addEventListener('abort', kill, { once: true });
    p.on('close', (code) => {
      clearTimeout(t);
      let text = out.replace(/\u0000/g, ''); // wsl.exe prints UTF-16 messages
      if (text.length > maxChars) text = text.slice(0, maxChars / 3) + '\n...[' + (text.length - maxChars) + ' characters cut]...\n' + text.slice(-maxChars * 2 / 3);
      resolve({ code: killed ? null : code, timedOut: killed, output: text.trim() });
    });
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, output: String(e) }); });
  });
}

module.exports = { run, GIT_BASH };
