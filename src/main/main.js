// Electron main process: the window, the local model server, the agent, and screen capture.
const { app, BrowserWindow, ipcMain, dialog, shell: eshell, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const config = require('../core/config');
const server = require('../core/modelserver');
const knowledge = require('../core/knowledge');
const screentest = require('../core/screentest');
const nodeScreen = require('../core/screen');
const { Agent } = require('../core/agent');
const { detectTests } = require('../core/tools');
const shellRun = require('../core/shell');
const procs = require('../core/procs');
const attach = require('../core/attach');
const notebook = require('../core/notebook');
const security = require('../core/security');
const modelscout = require('../core/modelscout');
// built-in roles plus private ones from %APPDATA%\CodeDuck\agents (same name = private wins)
const fsAgents = () => {
  const byId = new Map();
  for (const dir of [path.join(config.APP_ROOT, 'agents'), config.USER_AGENTS]) {
    try { for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) byId.set(f.slice(0, -5), { id: f.slice(0, -5), ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }); } catch { /* none */ }
  }
  return [...byId.values()];
};

app.setAppUserModelId('local.codeduck.app');
// New file name for each new logo: Windows caches icons by file name (logo 2 = mallard + duckling, 2026-11-27).
const ICON = path.join(config.APP_ROOT, 'assets', 'codeduck-logo-2.ico');
let win = null;
let agent = null;
const pending = new Map(); // permission requests waiting for the owner

function send(ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }

// Web page capture inside Electron: also collects console errors and load failures.
async function captureUrl(url, out, { width = 1280, height = 800, waitMs = 2500 } = {}) {
  const w = new BrowserWindow({ show: false, width, height, useContentSize: true, webPreferences: { offscreen: false, sandbox: true } });
  const consoleErrors = [];
  let loadError = null;
  w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) consoleErrors.push(e.message); });
  w.webContents.on('did-fail-load', (_e, code, desc, u) => { if (code !== -3) loadError = desc + ' (' + u + ')'; });
  try {
    await w.loadURL(url).catch((e) => { loadError = loadError || e.message; });
    await new Promise((r) => setTimeout(r, waitMs));
    const img = await w.webContents.capturePage();
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, img.resize({ width, height }).toPNG());
  } finally { w.destroy(); }
  return { path: out, consoleErrors, loadError };
}

const screen = { ...nodeScreen, captureUrl };

function currentCwd() {
  const s = config.load();
  // packaged app: start in the user's home folder (the app's own folder is a temporary unpack location)
  return (agent && agent.cwd) || s.recentProjects[0] || (app.isPackaged ? require('os').homedir() : config.APP_ROOT);
}

async function makeAgent(cwd) {
  const st = await server.status();
  agent = new Agent({
    cwd, url: st.url, screen,
    onEvent: (e) => send('agent-event', e),
    askPermission: (req) => new Promise((resolve) => { pending.set(req.id, resolve); send('permission', req); }),
  });
  return agent;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 820, minHeight: 560, title: 'Code Duck', icon: ICON,
    backgroundColor: '#14161a', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  // taskbar button icon (Windows keeps its own copy per app ID)
  if (process.platform === 'win32') win.setAppDetails({ appId: 'local.codeduck.app', appIconPath: ICON, appIconIndex: 0 });
  win.loadFile(path.join(config.APP_ROOT, 'src', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) eshell.openExternal(url); return { action: 'deny' }; });
}

// First-run setup (fresh PC): what is missing, and installing it after the user clicks.
const setup = require('../core/setup');
ipcMain.handle('setup-status', () => setup.status());
ipcMain.handle('setup-run', async () => {
  try { return { ok: true, status: await setup.run((t) => send('setup-progress', t)) }; } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('state', async () => {
  const s = config.load();
  const kb = knowledge.get();
  return {
    settings: s, server: await server.status(), cwd: currentCwd(), knowledge: { chunks: kb.chunks.length, sources: kb.sources },
    projects: knowledge.projectsList(), problems: server.problems(s.models.find((m) => m.id === s.model), s),
    agents: fsAgents().map((a) => ({ id: a.id, name: a.name })), profile: agent && agent.profile ? agent.profile.id : '',
    background: procs.list(),
  };
});

// The app fails at once when the GPU is busy and then offers "Wait for the GPU" (opts.wait).
let gpuWait = null;
ipcMain.handle('start-model', async (_e, id, opts = {}) => {
  if (id) config.update({ model: id });
  send('server-log', 'Loading ' + (id || config.load().model) + '...\n');
  try {
    let wopts = {};
    if (opts.wait) {
      gpuWait = new AbortController();
      wopts = { waitMinutes: config.load().gpuWaitMinutes || 20, signal: gpuWait.signal, onStatus: (t) => send('gpu-wait', t) };
    }
    if (opts.split) wopts.force = true; // split between graphics card and RAM instead of waiting
    const st = await server.start(id, (t) => send('server-log', t), wopts);
    await makeAgent(currentCwd());
    return { ok: true, status: st };
  } catch (e) { return { ok: false, error: e.message, gpuBusy: /GPU memory/.test(e.message), stopped: e.name === 'AbortError' }; }
  finally { gpuWait = null; }
});
ipcMain.handle('cancel-gpu-wait', () => { if (gpuWait) gpuWait.abort(); });

ipcMain.handle('stop-model', async () => { await server.stop(); return server.status(); });

ipcMain.handle('set-folder', async (_e, dir) => {
  if (!dir) {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], defaultPath: currentCwd() });
    if (r.canceled) return null;
    dir = r.filePaths[0];
  }
  if (!fs.existsSync(dir)) return null;
  config.addRecent(dir);
  if (agent) agent.setCwd(dir); else await makeAgent(dir);
  return dir;
});

ipcMain.handle('send', async (_e, text, images) => {
  if (images && images.length) text += attach.attachNote(images);
  const st = await server.status();
  if (!st.up) {
    send('agent-event', { type: 'status', text: 'Starting the model first...' });
    try { await server.ensure((t) => send('server-log', t)); } catch (e) { send('agent-event', { type: 'error', text: e.message, gpuBusy: /GPU memory/.test(e.message), retry: text }); send('agent-event', { type: 'done' }); return; }
  }
  if (!agent) await makeAgent(currentCwd());
  agent.url = (await server.status()).url;
  agent.settings = config.load();
  agent.model = agent.settings.models.find((m) => m.id === (server.currentModel() || {}).id) || agent.model;
  agent.run(text).catch(() => {});
});

ipcMain.handle('stop', () => { if (agent) agent.stop(); for (const r of pending.values()) r(false); pending.clear(); });
ipcMain.handle('new-chat', () => { if (agent) agent.reset(); });
ipcMain.handle('permission-answer', (_e, { id, ok, always }) => {
  if (always) { config.update({ permissionMode: always }); if (agent) agent.settings = config.load(); }
  const r = pending.get(id); pending.delete(id); if (r) r(!!ok);
});
ipcMain.handle('settings', (_e, patch) => { const s = config.update(patch); if (agent) agent.settings = s; return s; });
ipcMain.handle('rebuild-knowledge', () => { const kb = knowledge.rebuild(); return { chunks: kb.chunks.length, sources: kb.sources }; });
ipcMain.handle('search-knowledge', (_e, q) => knowledge.get().search(q, 8));
ipcMain.handle('open-path', (_e, p) => eshell.openPath(p));
ipcMain.handle('image-data', (_e, p) => { try { return nativeImage.createFromPath(p).toDataURL(); } catch { return null; } });

// Pictures attached or pasted into the chat
ipcMain.handle('save-image', (_e, dataUrl, name) => {
  try { return { ok: true, path: attach.saveImage(currentCwd(), dataUrl, name) }; } catch (e) { return { ok: false, error: e.message }; }
});

// Notebook tab (read-only view of the private notebook)
ipcMain.handle('notebook-read', () => {
  notebook.ensure();
  const read = (f, max = 80000) => { try { const t = fs.readFileSync(f, 'utf8'); return t.length > max ? '...(older part cut; open the file for all of it)\n' + t.slice(-max) : t; } catch { return null; } };
  const cwd = currentCwd();
  const pf = notebook.projectFile(cwd);
  const mf = path.join(notebook.DIR, 'models.md');
  return { dir: notebook.DIR, cwd, notes: read(notebook.NOTES), notesFile: notebook.NOTES, project: read(pf), projectFile: pf, models: read(mf), modelsFile: mf };
});

// Security check button: whole current folder, packages included
ipcMain.handle('security-check', async () => {
  const cwd = currentCwd();
  try {
    const r = await security.check(cwd, { scope: 'all', deps: true });
    notebook.append('- ' + notebook.stamp() + ' [security] Check of ' + path.basename(cwd) + ' from the app: ' + r.high + ' high, ' + r.medium + ' medium, ' + r.low + ' low.');
    return { ok: true, cwd, passed: r.ok, report: security.report(r, 200) };
  } catch (e) { return { ok: false, cwd, error: e.message }; }
});

// "Check for newer models" button: only looks; installing goes through the chat with the owner's yes
ipcMain.handle('model-scout', async () => {
  try { const r = await modelscout.scout(); return { ok: true, ...r }; } catch (e) { return { ok: false, error: e.message }; }
});

// Tests tab
ipcMain.handle('tests-list', () => {
  const cwd = currentCwd();
  return { cwd, found: detectTests(cwd), screen: screentest.load(cwd), screenFile: screentest.file(cwd) };
});
ipcMain.handle('tests-run', async (_e, { command }) => {
  const r = await shellRun.run(command, { cwd: currentCwd(), timeoutMs: 900000, maxChars: 40000 });
  return r;
});
ipcMain.handle('screentests-run', async (_e, { names, update }) => {
  const cwd = currentCwd();
  const st = await server.status();
  let vision = null;
  if (st.up) { if (!agent) await makeAgent(cwd); vision = agent.vision; }
  return screentest.runAll(cwd, { screen, vision, names, updateBaseline: update });
});
ipcMain.handle('screentests-save', (_e, tests) => {
  const f = screentest.file(currentCwd());
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ tests }, null, 2));
  return f;
});

// Screenshot mode for checking the window: CD_SNAPSHOT=<folder> saves one PNG per tab, then quits.
// (An env var, because Electron opens anything on its command line.)
async function snapshotTabs(dir) {
  fs.mkdirSync(dir, { recursive: true });
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(1500);
  for (const tab of ['chat', 'tests', 'knowledge', 'model', 'notebook']) {
    await win.webContents.executeJavaScript('document.querySelector(\'.tabs button[data-tab="' + tab + '"]\').click()');
    await wait(1200);
    fs.writeFileSync(path.join(dir, tab + '.png'), (await win.webContents.capturePage()).toPNG());
  }
  // CD_SNAPSHOT_BUTTONS=1 also presses Security check, Check for newer models and attaches a test picture.
  if (process.env.CD_SNAPSHOT_BUTTONS) {
    const js = (s) => win.webContents.executeJavaScript(s);
    const until = async (cond, ms = 240000) => { for (let t = 0; t < ms; t += 1000) { if (await js(cond)) return; await wait(1000); } };
    const shot = async (name) => fs.writeFileSync(path.join(dir, name + '.png'), (await win.webContents.capturePage()).toPNG());
    await js('document.querySelector(\'.tabs button[data-tab="tests"]\').click(); document.querySelector("#secBtn").click()');
    await until('!document.querySelector("#secBtn").disabled'); await shot('tests-security');
    await js('document.querySelector(\'.tabs button[data-tab="model"]\').click(); document.querySelector("#scoutBtn").click()');
    await until('!document.querySelector("#scoutBtn").disabled'); await shot('model-scout');
    await js(`(async () => { document.querySelector('.tabs button[data-tab="chat"]').click();
      const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d');
      g.fillStyle = '#ffc93c'; g.fillRect(0, 0, 320, 200); g.fillStyle = '#000'; g.font = '28px sans-serif'; g.fillText('test picture', 70, 110);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      await addPicture(new File([blob], 'snapshot-test.png', { type: 'image/png' })); })()`);
    await wait(800); await shot('chat-attached');
  }
  app.quit();
}

app.whenReady().then(() => {
  createWindow();
  if (process.env.CD_SNAPSHOT) snapshotTabs(process.env.CD_SNAPSHOT).catch((e) => { console.error(e); app.quit(); });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
ipcMain.handle('set-profile', async (_e, id) => { if (!agent) await makeAgent(currentCwd()); agent.setProfile(id || null); return id; });

app.on('window-all-closed', async () => { procs.stopAll(); await server.stop(); app.quit(); });
app.on('before-quit', () => { procs.stopAll(); server.stop(); });
