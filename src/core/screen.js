// Screen capture without extra installs:
//  - whole screen or one program's window: PowerShell + .NET (System.Drawing)
//  - a web page: Microsoft Edge in headless mode (the Electron app swaps in its own page capture,
//    which also collects console errors)
const fs = require('fs');
const path = require('path');
const shell = require('./shell');

const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

function psq(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }

const WIN32 = `Add-Type -AssemblyName System.Drawing,System.Windows.Forms;
if (-not ('CD.W' -as [type])) { Add-Type -Namespace CD -Name W -MemberDefinition '
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
public struct RECT { public int L; public int T; public int R; public int B; }' }
[CD.W]::SetProcessDPIAware() | Out-Null;`;

function saveScaled(maxWidth) {
  return `$w=$bmp.Width; $h=$bmp.Height; if ($w -gt ${maxWidth}) { $nh=[int]($h*${maxWidth}/$w); $s=New-Object System.Drawing.Bitmap ${maxWidth},$nh; $g2=[System.Drawing.Graphics]::FromImage($s); $g2.InterpolationMode='HighQualityBicubic'; $g2.DrawImage($bmp,0,0,${maxWidth},$nh); $bmp.Dispose(); $bmp=$s };`;
}

async function captureScreen(outPath, { maxWidth = 1600 } = {}) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const cmd = WIN32 + `$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); ` +
    saveScaled(maxWidth) + `$bmp.Save(${psq(outPath)},[System.Drawing.Imaging.ImageFormat]::Png); 'ok'`;
  const r = await shell.run(cmd, { timeoutMs: 30000 });
  if (!fs.existsSync(outPath)) throw new Error('Screen capture failed: ' + r.output);
  return outPath;
}

// Captures the main window of a running program, e.g. "UnrealEditor" or "electron". Brings it to the front first.
async function captureWindow(processName, outPath, { maxWidth = 1600 } = {}) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const name = processName.replace(/\.exe$/i, '');
  // match the window title first (e.g. "Code Duck"), then the program name (e.g. "UnrealEditor")
  const cmd = WIN32 + `$all=Get-Process | Where-Object { $_.MainWindowHandle -ne 0 };
$p=$all | Where-Object { $_.MainWindowTitle -eq ${psq(name)} } | Select-Object -First 1;
if (-not $p) { $p=$all | Where-Object { $_.ProcessName -eq ${psq(name)} } | Select-Object -First 1 }
if (-not $p) { $p=$all | Where-Object { $_.MainWindowTitle -like ('*' + ${psq(name)} + '*') } | Select-Object -First 1 }
if (-not $p) { 'NOWINDOW'; exit }
$hw=$p.MainWindowHandle; [CD.W]::ShowWindow($hw,9) | Out-Null; [CD.W]::SetForegroundWindow($hw) | Out-Null; Start-Sleep -Milliseconds 400;
$r=New-Object CD.W+RECT; [CD.W]::GetWindowRect($hw,[ref]$r) | Out-Null; $W=$r.R-$r.L; $H=$r.B-$r.T;
$bmp=New-Object System.Drawing.Bitmap $W,$H; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($r.L,$r.T,0,0,(New-Object System.Drawing.Size $W,$H)); ` +
    saveScaled(maxWidth) + `$bmp.Save(${psq(outPath)},[System.Drawing.Imaging.ImageFormat]::Png); 'ok'`;
  const r = await shell.run(cmd, { timeoutMs: 30000 });
  if (/NOWINDOW/.test(r.output)) throw new Error('No open window found for program "' + name + '"');
  if (!fs.existsSync(outPath)) throw new Error('Window capture failed: ' + r.output);
  return outPath;
}

// Web page via a small Electron program (exact sizes, console errors). Falls back to Edge headless.
const ELECTRON = path.join(__dirname, '..', '..', 'node_modules', 'electron', 'dist', 'electron.exe');
async function captureUrl(url, outPath, opts = {}) {
  if (!fs.existsSync(ELECTRON)) return captureUrlEdge(url, outPath, opts);
  const { width = 1280, height = 800, waitMs = 2500 } = opts;
  const script = path.join(__dirname, '..', 'main', 'capture-cli.js');
  const out = await new Promise((resolve) => {
    const p = require('child_process').spawn(ELECTRON, [script], { windowsHide: true, env: { ...process.env, CD_CAPTURE: JSON.stringify({ url, out: outPath, width, height, waitMs }) } });
    let s = '';
    p.stdout.on('data', (d) => { s += d; });
    const t = setTimeout(() => p.kill(), 60000 + waitMs);
    p.on('close', () => { clearTimeout(t); resolve(s); });
  });
  const line = out.split('\n').find((l) => l.startsWith('{'));
  const j = line ? JSON.parse(line) : { ok: false, error: 'no answer from the capture program' };
  if (!j.ok || !fs.existsSync(outPath)) throw new Error('Could not capture ' + url + ': ' + (j.error || j.loadError || 'unknown error'));
  return { path: outPath, consoleErrors: j.consoleErrors, loadError: j.loadError };
}

async function captureUrlEdge(url, outPath, { width = 1280, height = 800, waitMs = 2500 } = {}) {
  if (!EDGE) throw new Error('Microsoft Edge was not found, so web pages cannot be captured from the command line');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  try { fs.unlinkSync(outPath); } catch { /* none */ }
  const prof = path.join(require('os').tmpdir(), 'codeduck-edge');
  const cmd = `& ${psq(EDGE)} --headless=new --disable-gpu --hide-scrollbars --no-first-run --user-data-dir=${psq(prof)} --window-size=${width},${height} --virtual-time-budget=${waitMs} --screenshot=${psq(outPath)} ${psq(url)} 2>&1 | Out-Null; 'ok'`;
  await shell.run(cmd, { timeoutMs: 60000 + waitMs });
  if (!fs.existsSync(outPath)) throw new Error('Edge could not capture ' + url);
  return { path: outPath, consoleErrors: null };
}

module.exports = { captureScreen, captureWindow, captureUrl, captureUrlEdge, EDGE };
