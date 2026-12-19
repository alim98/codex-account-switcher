// Codex Account Switcher
// Saves copies of Codex's auth.json per account (e.g. work, school, personal)
// and swaps them in on demand. Shows the active account's usage from Codex session logs.
'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');

const STORE_DIR = path.join(os.homedir(), '.codex-switcher');
const PROFILES_DIR = path.join(STORE_DIR, 'profiles');
const INDEX_FILE = path.join(STORE_DIR, 'index.json');
const POLL_MS = 20000;

let statusItem;
let output;
let pollTimer;
let authWatcher;
let pendingLogin = null; // { previousKey, resolve }

// ---------- paths & helpers ----------

function codexHome() {
  const cfg = vscode.workspace.getConfiguration('codexSwitcher').get('codexHome');
  if (cfg) return cfg.replace(/^~(?=$|\/)/, os.homedir());
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}
const authPath = () => path.join(codexHome(), 'auth.json');
const cfg = (k) => vscode.workspace.getConfiguration('codexSwitcher').get(k);
const log = (m) => output && output.appendLine(`[${new Date().toISOString()}] ${m}`);

function ensureDirs() {
  fs.mkdirSync(PROFILES_DIR, { recursive: true, mode: 0o700 });
}

function writeSecret(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch (_) {}
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}

function loadIndex() {
  const idx = readJson(INDEX_FILE) || {};
  idx.profiles = idx.profiles || [];
  idx.lastSwitchAt = idx.lastSwitchAt || 0;
  return idx;
}
function saveIndex(idx) {
  ensureDirs();
  writeSecret(INDEX_FILE, JSON.stringify(idx, null, 2));
}

function decodeJwt(token) {
  try {
    const part = token.split('.')[1];
    return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch (_) { return {}; }
}

/** Identity of an auth.json object: { key, email, plan } or null. */
function identityOf(auth) {
  if (!auth) return null;
  if (auth.tokens && auth.tokens.id_token) {
    const p = decodeJwt(auth.tokens.id_token);
    const prof = p['https://api.openai.com/profile'] || {};
    const authc = p['https://api.openai.com/auth'] || {};
    const email = p.email || prof.email || '';
    const sub = p.sub || '';
    const acct = auth.tokens.account_id || authc.chatgpt_account_id || '';
    return { key: `${sub || email}|${acct}`, email: email || sub || 'unknown', plan: authc.chatgpt_plan_type || '' };
  }
  if (auth.OPENAI_API_KEY) {
    const k = auth.OPENAI_API_KEY;
    return { key: `apikey|${k.slice(-8)}`, email: `API key …${k.slice(-4)}`, plan: 'api' };
  }
  return null;
}

function readCurrentAuth() {
  const text = fs.existsSync(authPath()) ? fs.readFileSync(authPath(), 'utf8') : null;
  if (!text) return { text: null, auth: null, id: null };
  let auth = null;
  try { auth = JSON.parse(text); } catch (_) {}
  return { text, auth, id: identityOf(auth) };
}

function profileFile(p) { return path.join(PROFILES_DIR, `${p.id}.json`); }

function findProfileByKey(idx, key) { return idx.profiles.find((p) => p.key === key); }

function activeProfile(idx) {
  const { id } = readCurrentAuth();
  return id ? findProfileByKey(idx, id.key) : undefined;
}

/** Copy the live auth.json back into its saved profile (tokens get refreshed/rotated by Codex). */
function syncCurrentToProfile(idx) {
  const cur = readCurrentAuth();
  if (!cur.id) return undefined;
  const p = findProfileByKey(idx, cur.id.key);
  if (!p) return undefined;
  const file = profileFile(p);
  const saved = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (saved !== cur.text) {
    writeSecret(file, cur.text);
    log(`synced live tokens into profile "${p.name}"`);
  }
  if (cur.id.plan) p.plan = cur.id.plan;
  return p;
}

// ---------- usage / rate limits ----------

function effectiveUsage(u) {
  if (!u) return { five: null, week: null };
  const now = Date.now() / 1000;
  const pick = (w) => (w && typeof w.used_percent === 'number' ? (w.resets_at && w.resets_at < now ? 0 : w.used_percent) : null);
  return { five: pick(u.primary), week: pick(u.secondary) };
}
function fmtReset(w) {
  if (!w || !w.resets_at) return '';
  const s = w.resets_at - Date.now() / 1000;
  if (s <= 0) return 'reset';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${m}m`;
}
function usageText(u) {
  const e = effectiveUsage(u);
  if (e.five == null && e.week == null) return 'usage unknown';
  const parts = [];
  if (e.five != null) parts.push(`5h ${Math.round(e.five)}%${e.five > 0 ? ` (resets ${fmtReset(u.primary)})` : ''}`);
  if (e.week != null) parts.push(`week ${Math.round(e.week)}%${e.week > 0 ? ` (resets ${fmtReset(u.secondary)})` : ''}`);
  return parts.join(' · ');
}

/** Newest rollout file under sessions/YYYY/MM/DD/. */
function newestRollout() {
  const root = path.join(codexHome(), 'sessions');
  const newestChild = (dir, filter) => {
    try {
      const names = fs.readdirSync(dir).filter(filter).sort();
      return names.length ? path.join(dir, names[names.length - 1]) : null;
    } catch (_) { return null; }
  };
  let dir = root;
  for (let i = 0; i < 3; i++) {
    dir = newestChild(dir, (n) => /^\d+$/.test(n));
    if (!dir) return null;
  }
  // newest by mtime inside the latest day
  try {
    let best = null, bestM = 0;
    for (const n of fs.readdirSync(dir)) {
      if (!n.endsWith('.jsonl')) continue;
      const f = path.join(dir, n);
      const m = fs.statSync(f).mtimeMs;
      if (m > bestM) { bestM = m; best = f; }
    }
    return best ? { file: best, mtime: bestM } : null;
  } catch (_) { return null; }
}

function findKey(obj, key, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
  for (const v of Object.values(obj)) {
    const r = findKey(v, key, depth + 1);
    if (r !== undefined) return r;
  }
  return undefined;
}

function latestRateLimits(sinceMs) {
  const r = newestRollout();
  if (!r || r.mtime < sinceMs) return null;
  let fd;
  try {
    fd = fs.openSync(r.file, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, 512 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"rate_limits"')) continue;
      try {
        const rl = findKey(JSON.parse(lines[i]), 'rate_limits');
        if (rl && (rl.primary || rl.secondary)) return rl;
      } catch (_) { /* partial first line */ }
    }
  } catch (_) {
  } finally { if (fd !== undefined) fs.closeSync(fd); }
  return null;
}

let checking = false;
async function poll() {
  if (checking) return;
  checking = true;
  try {
    importStrayLogin();
    const idx = loadIndex();
    const p = syncCurrentToProfile(idx);
    if (p) {
      const rl = latestRateLimits(idx.lastSwitchAt);
      if (rl) {
        p.usage = { primary: rl.primary || null, secondary: rl.secondary || null, updatedAt: Date.now() };
      }
    }
    saveIndex(idx);
    updateStatus(idx);
  } catch (e) {
    log(`poll error: ${e.stack || e}`);
  } finally { checking = false; }
}

// ---------- status bar ----------

function updateStatus(idx = loadIndex()) {
  if (!statusItem) return;
  const cur = readCurrentAuth();
  const p = cur.id ? findProfileByKey(idx, cur.id.key) : undefined;
  if (!cur.id && pendingLogin) {
    statusItem.text = '$(sync~spin) Codex: adding account…';
    statusItem.tooltip = 'Finish the login in the "Codex login" terminal. Click to switch/cancel.';
  } else if (!cur.id) {
    statusItem.text = '$(account) Codex: logged out';
    statusItem.tooltip = 'No Codex login. Click to switch or add an account.';
  } else if (!p) {
    statusItem.text = `$(account) Codex: ${cur.id.email} (unsaved)`;
    statusItem.tooltip = 'This login is not saved yet. Click → "Save current login".';
  } else {
    const e = effectiveUsage(p.usage);
    const pct = e.five == null && e.week == null ? '' : ` ${Math.round(e.five ?? 0)}%/${Math.round(e.week ?? 0)}%`;
    statusItem.text = `$(account) Codex: ${p.name}${pct}`;
    const md = new vscode.MarkdownString(
      `**${p.name}** — ${p.email}${p.plan ? ` (${p.plan})` : ''}\n\n${usageText(p.usage)}\n\n_5h% / weekly% · click to switch_`);
    statusItem.tooltip = md;
  }
  statusItem.show();
}

// ---------- actions ----------

function slug(s) {
  return (s || 'account').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'account';
}

async function saveCurrentAs(defaultName) {
  const cur = readCurrentAuth();
  if (!cur.id) {
    vscode.window.showErrorMessage(`No Codex login found at ${authPath()}.`);
    return undefined;
  }
  const idx = loadIndex();
  let p = findProfileByKey(idx, cur.id.key);
  if (p) {
    syncCurrentToProfile(idx);
    saveIndex(idx);
    vscode.window.showInformationMessage(`This login is already saved as "${p.name}" (tokens updated).`);
    return p;
  }
  const name = await vscode.window.showInputBox({
    prompt: `Name for Codex account ${cur.id.email}`,
    value: defaultName || cur.id.email.split('@')[0],
  });
  if (!name) return undefined;
  let id = slug(name), n = 2;
  while (idx.profiles.some((q) => q.id === id)) id = `${slug(name)}-${n++}`;
  p = { id, name, email: cur.id.email, plan: cur.id.plan, key: cur.id.key, usage: null };
  ensureDirs();
  writeSecret(profileFile(p), cur.text);
  idx.profiles.push(p);
  saveIndex(idx);
  log(`saved profile "${name}" (${cur.id.email})`);
  updateStatus(idx);
  vscode.window.showInformationMessage(`Saved Codex account "${name}" (${cur.id.email}).`);
  return p;
}

async function afterSwitch(name) {
  const mode = cfg('afterSwitch');
  if (mode === 'none') {
    vscode.window.showInformationMessage(`Codex switched to "${name}". Restart Codex sessions to use it.`);
    return;
  }
  let doIt = mode;
  if (mode === 'ask') {
    const pick = await vscode.window.showInformationMessage(
      `Codex switched to "${name}". Restart so the Codex extension uses the new login?`,
      'Restart Extensions', 'Reload Window', 'Later');
    doIt = pick === 'Restart Extensions' ? 'restartExtensionHost' : pick === 'Reload Window' ? 'reloadWindow' : 'none';
  }
  if (doIt === 'restartExtensionHost') {
    vscode.window.showInformationMessage(`Codex switched to "${name}" — restarting extensions…`);
    await vscode.commands.executeCommand('workbench.action.restartExtensionHost');
  } else if (doIt === 'reloadWindow') {
    await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }
}

async function switchTo(profileId) {
  const idx = loadIndex();
  const target = idx.profiles.find((p) => p.id === profileId);
  if (!target) return;
  const cur = readCurrentAuth();
  if (cur.id && cur.id.key === target.key) {
    vscode.window.showInformationMessage(`"${target.name}" is already active.`);
    return;
  }
  // Keep the outgoing account's (possibly rotated) tokens.
  if (cur.id && !findProfileByKey(idx, cur.id.key)) {
    const choice = await vscode.window.showWarningMessage(
      `The current login (${cur.id.email}) is not saved. Save it before switching, or it will be lost.`,
      { modal: true }, 'Save then switch', 'Switch anyway');
    if (!choice) return;
    if (choice === 'Save then switch' && !(await saveCurrentAs())) return;
  }
  const idx2 = loadIndex();
  syncCurrentToProfile(idx2);
  const text = fs.readFileSync(profileFile(target), 'utf8');
  fs.mkdirSync(codexHome(), { recursive: true });
  writeSecret(authPath(), text);
  idx2.lastSwitchAt = Date.now();
  idx2.activeId = target.id;
  saveIndex(idx2);
  log(`switched to "${target.name}"`);
  updateStatus(idx2);
  await afterSwitch(target.name);
}

async function cmdSwitch() {
  const idx = loadIndex();
  syncCurrentToProfile(idx);
  saveIndex(idx);
  const cur = readCurrentAuth();
  const items = idx.profiles.map((p) => {
    const active = cur.id && cur.id.key === p.key;
    return {
      label: `${active ? '$(check)' : '$(account)'} ${p.name}`,
      description: `${p.email}${p.plan ? ` · ${p.plan}` : ''}${active ? ' · active' : ''}`,
      detail: usageText(p.usage) + (p.usage?.updatedAt ? ` — seen ${new Date(p.usage.updatedAt).toLocaleString()}` : ''),
      id: p.id,
    };
  });
  if (cur.id && !findProfileByKey(idx, cur.id.key)) {
    items.unshift({ label: '$(save) Save current login…', description: cur.id.email, action: 'save' });
  }
  items.push({ label: '', kind: vscode.QuickPickItemKind.Separator });
  if (pendingLogin) items.push({ label: '$(close) Cancel adding account (restore previous login)', action: 'cancel' });
  items.push({ label: '$(add) Add account (log in)…', action: 'add' });
  items.push({ label: '$(edit) Rename account…', action: 'rename' });
  items.push({ label: '$(trash) Remove account…', action: 'remove' });
  const pick = await vscode.window.showQuickPick(items, { placeHolder: 'Switch Codex account' });
  if (!pick) return;
  if (pick.action === 'save') return saveCurrentAs();
  if (pick.action === 'cancel') return cancelPendingLogin();
  if (pick.action === 'add') return cmdAdd();
  if (pick.action === 'rename') return cmdRename();
  if (pick.action === 'remove') return cmdRemove();
  return switchTo(pick.id);
}

async function cmdNext() {
  const idx = loadIndex();
  if (idx.profiles.length < 2) {
    vscode.window.showInformationMessage('Save at least two Codex accounts first.');
    return;
  }
  const cur = activeProfile(idx);
  const next = idx.profiles[(idx.profiles.findIndex((p) => cur && p.id === cur.id) + 1) % idx.profiles.length];
  return switchTo(next.id);
}

async function cmdAdd() {
  const cur = readCurrentAuth();
  const idx = loadIndex();
  if (cur.id && !findProfileByKey(idx, cur.id.key)) {
    const ok = await vscode.window.showInformationMessage(
      `First, save the current login (${cur.id.email}) so it isn't lost.`, { modal: true }, 'Save it');
    if (ok !== 'Save it' || !(await saveCurrentAs())) return;
  }
  const idx2 = loadIndex();
  syncCurrentToProfile(idx2);
  saveIndex(idx2);
  // Log out locally (the token copy is safe in the profile store) so `codex login` starts fresh.
  if (fs.existsSync(authPath())) fs.renameSync(authPath(), path.join(STORE_DIR, 'auth.before-add.json'));
  pendingLogin = { previousKey: cur.id ? cur.id.key : null, startedAt: Date.now() };

  const bin = bundledCodex();
  const cmd = cfg('loginCommand') || `${bin ? `"${bin}"` : 'codex'} login --device-auth`;
  log(`login command: ${cmd} (CODEX_HOME=${codexHome()})`);
  const term = vscode.window.createTerminal({ name: 'Codex login', env: { CODEX_HOME: codexHome() } });
  term.show();
  term.sendText(cmd);
  updateStatus();
  vscode.window.showInformationMessage(
    'In the "Codex login" terminal: open the link it shows, sign in with the OTHER account ' +
    '(private window, or sign out of ChatGPT first), and enter the code it shows. ' +
    'The account is saved automatically once the login finishes.', 'Cancel login')
    .then((b) => { if (b === 'Cancel login') cancelPendingLogin(); });
}

/** The codex binary bundled with the OpenAI VS Code extension (uses ~/.codex, unlike a snap install). */
function bundledCodex() {
  const ext = vscode.extensions.getExtension('openai.chatgpt');
  if (!ext) return null;
  try {
    const binDir = path.join(ext.extensionPath, 'bin');
    for (const d of fs.readdirSync(binDir)) {
      const f = path.join(binDir, d, process.platform === 'win32' ? 'codex.exe' : 'codex');
      if (fs.existsSync(f)) return f;
    }
  } catch (_) {}
  return null;
}

/** A snap-installed codex writes to ~/snap/codex/<rev>/auth.json; pull a fresh login from there. */
function importStrayLogin() {
  if (!pendingLogin || fs.existsSync(authPath())) return;
  const snapRoot = path.join(os.homedir(), 'snap', 'codex');
  let dirs = [];
  try { dirs = fs.readdirSync(snapRoot); } catch (_) { return; }
  for (const d of dirs) {
    for (const f of [path.join(snapRoot, d, 'auth.json'), path.join(snapRoot, d, '.codex', 'auth.json')]) {
      try {
        if (fs.statSync(f).mtimeMs < pendingLogin.startedAt) continue;
        writeSecret(authPath(), fs.readFileSync(f, 'utf8'));
        fs.unlinkSync(f);
        log(`imported login from ${f}`);
        return;
      } catch (_) {}
    }
  }
}

function cancelPendingLogin() {
  if (!pendingLogin) return;
  pendingLogin = null;
  const backup = path.join(STORE_DIR, 'auth.before-add.json');
  if (!fs.existsSync(authPath()) && fs.existsSync(backup)) {
    fs.renameSync(backup, authPath());
    log('login cancelled, previous auth restored');
  }
  updateStatus();
}

async function onAuthChanged() {
  if (pendingLogin) {
    const cur = readCurrentAuth();
    if (!cur.id) return;
    const idx = loadIndex();
    pendingLogin = null;
    try { fs.unlinkSync(path.join(STORE_DIR, 'auth.before-add.json')); } catch (_) {}
    const existing = findProfileByKey(idx, cur.id.key);
    if (existing) {
      syncCurrentToProfile(idx);
      saveIndex(idx);
      vscode.window.showWarningMessage(
        `You logged in as ${cur.id.email}, which is already saved as "${existing.name}". ` +
        'To add a different account, sign out of ChatGPT in the browser and run Add Account again.');
    } else {
      idx.lastSwitchAt = Date.now();
      saveIndex(idx);
      await saveCurrentAs();
    }
    updateStatus();
    await afterSwitch(readCurrentAuth().id?.email || 'new account');
    return;
  }
  updateStatus();
}

async function pickProfile(placeHolder) {
  const idx = loadIndex();
  if (!idx.profiles.length) { vscode.window.showInformationMessage('No saved Codex accounts.'); return undefined; }
  const pick = await vscode.window.showQuickPick(
    idx.profiles.map((p) => ({ label: p.name, description: p.email, id: p.id })), { placeHolder });
  return pick && idx.profiles.find((p) => p.id === pick.id);
}

async function cmdRename() {
  const p = await pickProfile('Rename which account?');
  if (!p) return;
  const name = await vscode.window.showInputBox({ prompt: 'New name', value: p.name });
  if (!name) return;
  const idx = loadIndex();
  idx.profiles.find((q) => q.id === p.id).name = name;
  saveIndex(idx);
  updateStatus(idx);
}

async function cmdRemove() {
  const p = await pickProfile('Remove which saved account?');
  if (!p) return;
  const ok = await vscode.window.showWarningMessage(
    `Remove saved account "${p.name}" (${p.email})? The active Codex login is not touched.`, { modal: true }, 'Remove');
  if (ok !== 'Remove') return;
  const idx = loadIndex();
  idx.profiles = idx.profiles.filter((q) => q.id !== p.id);
  try { fs.unlinkSync(profileFile(p)); } catch (_) {}
  saveIndex(idx);
  updateStatus(idx);
}

// ---------- lifecycle ----------

function watchAuth(context) {
  if (authWatcher) authWatcher.close();
  let t;
  try {
    fs.mkdirSync(codexHome(), { recursive: true });
    authWatcher = fs.watch(codexHome(), (_ev, file) => {
      if (file !== 'auth.json') return;
      clearTimeout(t);
      t = setTimeout(() => onAuthChanged().catch((e) => log(`auth change error: ${e}`)), 800);
    });
    context.subscriptions.push({ dispose: () => authWatcher && authWatcher.close() });
  } catch (e) {
    log(`cannot watch ${codexHome()}: ${e}`);
  }
}

function activate(context) {
  output = vscode.window.createOutputChannel('Codex Switcher');
  ensureDirs();
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.command = 'codexSwitcher.switch';
  context.subscriptions.push(output, statusItem,
    vscode.commands.registerCommand('codexSwitcher.switch', cmdSwitch),
    vscode.commands.registerCommand('codexSwitcher.next', cmdNext),
    vscode.commands.registerCommand('codexSwitcher.add', cmdAdd),
    vscode.commands.registerCommand('codexSwitcher.saveCurrent', () => saveCurrentAs()),
    vscode.commands.registerCommand('codexSwitcher.rename', cmdRename),
    vscode.commands.registerCommand('codexSwitcher.remove', cmdRemove),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('codexSwitcher.codexHome')) watchAuth(context);
      if (e.affectsConfiguration('codexSwitcher')) updateStatus();
    }),
  );
  // An "Add account" that never finished (window reloaded mid-login): put the previous login back.
  const backup = path.join(STORE_DIR, 'auth.before-add.json');
  if (!fs.existsSync(authPath()) && fs.existsSync(backup)) {
    fs.renameSync(backup, authPath());
    log('restored previous login after an unfinished Add account');
  }
  watchAuth(context);
  updateStatus();
  poll();
  pollTimer = setInterval(poll, POLL_MS);
  context.subscriptions.push({ dispose: () => clearInterval(pollTimer) });
  log(`active; codex home = ${codexHome()}`);
}

function deactivate() {}

module.exports = { activate, deactivate };
