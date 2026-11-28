// Web page capture as a small Electron program, used by the command line and the MCP server:
//   CD_CAPTURE='{"url":..,"out":..,"width":..,"height":..,"waitMs":..}' electron src/main/capture-cli.js
// (Settings come through an environment variable: Electron opens any URL found on its command line
// instead of running the script.) Prints one JSON line: { ok, consoleErrors, loadError }.
// Exact viewport sizes (Edge headless cannot go below ~490 px wide). Note: enableDeviceEmulation
// crashes Electron 39 in a hidden window, so phone widths are a plain narrow window (media queries still apply).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const opt = JSON.parse(process.env.CD_CAPTURE || '{}');
const { url, out } = opt;
const width = +opt.width || 1280, height = +opt.height || 800, waitMs = +opt.waitMs || 2500;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const consoleErrors = [];
  let loadError = null;
  const win = new BrowserWindow({ show: false, width, height, useContentSize: true, webPreferences: { sandbox: true } });
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) consoleErrors.push(e.message); });
  win.webContents.on('did-fail-load', (_e, code, desc, u) => { if (code !== -3) loadError = desc + ' (' + u + ')'; });
  try {
    await win.loadURL(url).catch((e) => { loadError = loadError || e.message; });
    await new Promise((r) => setTimeout(r, waitMs));
    const img = await win.webContents.capturePage({ x: 0, y: 0, width, height });
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, img.resize({ width, height }).toPNG());
    process.stdout.write(JSON.stringify({ ok: true, consoleErrors, loadError }) + '\n');
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: e.message, consoleErrors, loadError }) + '\n');
  }
  app.exit(0);
});
