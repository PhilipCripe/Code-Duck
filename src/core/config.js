// Settings for Code Duck. Stored as JSON in %APPDATA%\CodeDuck\settings.json.
// Plain Node: used by both the Electron app and the command-line version (src/cli.js).
//
// Public vs private: everything personal lives in the user folder (DATA_DIR), never in the app folder:
//   settings.json   machine paths, owner rules, models
//   knowledge/      private knowledge pages (project notes, personal versions of guides: same name = overrides)
//   agents/         private role profiles
//   notebook/       the private notebook
//   models/, llama/ downloaded model files and llama.cpp (first-run setup)
// So the app folder can be published as-is.
const fs = require('fs');
const path = require('path');
const os = require('os');

const APP_ROOT = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'CodeDuck');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const USER_KNOWLEDGE = path.join(DATA_DIR, 'knowledge');
const USER_AGENTS = path.join(DATA_DIR, 'agents');
const MODELS_DIR = path.join(DATA_DIR, 'models');
const LLAMA_DIR = path.join(DATA_DIR, 'llama');

const DEFAULTS = {
  // Settings only ever gain keys; old settings files keep working (missing keys come from here).
  settingsVersion: 3,
  // llama.cpp's server. Empty = the copy first-run setup installs into %APPDATA%\CodeDuck\llama.
  llamaServer: '',
  // llama.cpp build installed by first-run setup (GitHub ggml-org/llama.cpp). Tested build first, latest as fallback.
  llamaCpp: { tag: 'b12830', variant: 'cuda-12.4-x64' },
  port: 8016,
  modelFolders: [MODELS_DIR],
  model: 'ministral3-14b',
  models: [
    {
      id: 'ministral3-14b',
      name: 'Ministral 3 14B',
      maker: 'Mistral AI (France)',
      gguf: path.join(MODELS_DIR, 'ministral3_14b', 'Ministral-3-14B-Instruct-2512-Q4_K_M.gguf').replace(/\\/g, '/'),
      mmproj: path.join(MODELS_DIR, 'ministral3_14b', 'Ministral-3-14B-Instruct-2512-BF16-mmproj.gguf').replace(/\\/g, '/'),
      ctx: 24576,
      vision: true,
      licence: 'Apache 2.0',
      // where first-run setup downloads it from (official Mistral AI repository, no sign-in needed)
      download: { repo: 'mistralai/Ministral-3-14B-Instruct-2512-GGUF', file: 'Ministral-3-14B-Instruct-2512-Q4_K_M.gguf', mmproj: 'Ministral-3-14B-Instruct-2512-BF16-mmproj.gguf', sizeGb: 9.1 },
    },
  ],
  // ask = every edit and command asks first; edits = file edits run, commands ask; auto = nothing asks
  permissionMode: 'ask',
  // block = a push/deploy with HIGH security findings is refused; warn = shown but allowed after the owner's yes
  securityGate: 'block',
  maxSteps: 40,
  // When the graphics card is busy, the MCP server and `cli --json` wait this many minutes for it
  // (checking every 30 s) instead of failing. 0 = fail at once. The app asks first.
  gpuWaitMinutes: 20,
  // When the card is busy: true = load right away, split between graphics card and RAM (slower);
  // false = wait or ask. Cards too small for the model are always split automatically.
  ramSplitWhenBusy: false,
  // Extra llama-server options for advanced/hybrid setups, e.g. ["--tensor-split", "3,1"] for two cards
  // or ["--rpc", "192.168.1.20:50052"] to also use another PC's card. Empty = none.
  extraLlamaArgs: [],
  // Graphics card memory in GB when it cannot be measured (AMD/Intel); used by the model check.
  gpuMemoryGb: 0,
  temperature: 0.15,
  recentProjects: [],
  // Rules Code Duck always follows (shown in every system prompt). Each user can change these.
  ownerRules: [
    'Ask before installing large software, downloading models, deleting files, spending money, or touching accounts, passwords, tokens or security settings. Never read or print secret files (.env*, tokens).',
    'Never commit, push, merge or deploy unless the owner asks in this chat.',
    'One heavy GPU job at a time.',
  ],
  // Model makers the model check must skip (judged by developer). Empty = no restriction.
  excludedModelMakers: [],
  // Optional integrations; empty = turned off.
  assetforge: null,          // { dir: 'C:/path/to/AssetForge', url: 'http://127.0.0.1:8765' }
  unrealEditorCmd: '',       // e.g. 'C:/Epic/UE_5.8/Engine/Binaries/Win64/UnrealEditor-Cmd.exe'
  hfCli: '',                 // Hugging Face CLI (hf.exe) for gated models; empty = plain download
  // Extra folders whose Markdown is added to the knowledge search (read live, never copied).
  knowledgeSources: [],
};

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); return p; }

function load() {
  ensureDir(DATA_DIR);
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { /* first run */ }
  const s = { ...DEFAULTS, ...saved };
  // keep built-in models even if an older settings file lacks them
  const ids = new Set((saved.models || []).map((m) => m.id));
  s.models = [...(saved.models || []), ...DEFAULTS.models.filter((m) => !ids.has(m.id))];
  return s;
}

function save(s) {
  ensureDir(DATA_DIR);
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2));
  return s;
}

function update(patch) { return save({ ...load(), ...patch }); }

function addRecent(dir) {
  const s = load();
  s.recentProjects = [dir, ...s.recentProjects.filter((d) => d.toLowerCase() !== dir.toLowerCase())].slice(0, 12);
  return save(s);
}

// The llama-server to use: the configured one, else the copy first-run setup installed.
function llamaServerPath(s = load()) {
  return s.llamaServer || path.join(LLAMA_DIR, 'llama-server.exe');
}

module.exports = { APP_ROOT, DATA_DIR, SETTINGS_FILE, USER_KNOWLEDGE, USER_AGENTS, MODELS_DIR, LLAMA_DIR, DEFAULTS, load, save, update, addRecent, ensureDir, llamaServerPath };
