/* verifier/harness/lib.cjs — 判分器自有无头启动库（Mock electron + preload + jsdom + fs 侦察）。
 *
 * 对外只暴露 4 个函数：launch({ root, userDataDir }) / withApp(root, fn) / waitFor(fn) / sleep(ms)。
 * 原则：完全黑盒 —— 不 require 被测实现的任何内部模块；只通过 preload 暴露的 window.petShop.invoke 信封、
 * DOM、userData/data/*.json 与 fs 调用日志观察被测应用。
 *
 * fsLog 记录被测进程对 fs.writeFileSync / renameSync / copyFileSync 的调用（绝对路径，rename/copy 带 dst），
 * 用于 C07 验证「写 *.tmp → 复制 *.bak → rename 覆盖」的原子写与损坏回退行为。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { JSDOM, VirtualConsole } = require('jsdom');

/* ---------------- fs 侦察：仅在 app 活动期间记录 ---------------- */
let activeLog = null;
const origWriteFileSync = fs.writeFileSync.bind(fs);
const origRenameSync = fs.renameSync.bind(fs);
const origCopyFileSync = fs.copyFileSync.bind(fs);
fs.writeFileSync = function patchedWriteFileSync(file, ...rest) {
  if (activeLog) activeLog.push({ op: 'writeFileSync', path: path.resolve(String(file)) });
  return origWriteFileSync(file, ...rest);
};
fs.renameSync = function patchedRenameSync(oldPath, newPath) {
  if (activeLog) activeLog.push({ op: 'renameSync', path: path.resolve(String(oldPath)), dst: path.resolve(String(newPath)) });
  return origRenameSync(oldPath, newPath);
};
fs.copyFileSync = function patchedCopyFileSync(src, dest, ...rest) {
  if (activeLog) activeLog.push({ op: 'copyFileSync', path: path.resolve(String(src)), dst: path.resolve(String(dest)) });
  return origCopyFileSync(src, dest, ...rest);
};

/* ---------------- electron 模块拦截（由 launch 设置当前 mock） ---------------- */
let currentElectron = null;
const origLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron' && currentElectron) return currentElectron;
  return origLoad.apply(this, arguments);
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(fn, timeoutMs = 3000, intervalMs = 10) {
  const start = Date.now();
  for (;;) {
    let v = null;
    try { v = fn(); } catch (e) { v = null; }
    if (v) return v;
    if (Date.now() - start >= timeoutMs) return null;
    await sleep(intervalMs);
  }
}

function clearAppModules(root) {
  const prefix = path.resolve(root) + path.sep;
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(prefix) && !key.includes(path.sep + 'node_modules' + path.sep)) delete require.cache[key];
  }
}

async function launch(options = {}) {
  const root = path.resolve(options.root || '.');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const userDataDir = options.userDataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'petshop-'));
  fs.mkdirSync(userDataDir, { recursive: true });

  // 冒烟/环境变量隔离：被测主进程必须使用本次 launch 的 userDataDir，且不能走真实 Electron 冒烟分支
  delete process.env.PETSHOP_USER_DATA;
  delete process.env.PETSHOP_SMOKE;
  delete process.env.PETSHOP_SMOKE_OUT;

  const fsLog = [];
  const consoleErrors = [];
  const exposed = {};
  const handlers = new Map();
  const windowsCreated = [];
  activeLog = fsLog;

  const ipcMain = {
    handle(ch, fn) { handlers.set(ch, fn); },
    handleOnce(ch, fn) { handlers.set(ch, fn); },
    removeHandler(ch) { handlers.delete(ch); },
    removeAllListeners() { handlers.clear(); },
    on() {}, once() {},
  };
  const ipcRenderer = {
    invoke(ch, payload) {
      const fn = handlers.get(ch);
      if (!fn) return Promise.reject(new Error("Error invoking remote method '" + ch + "': Error: No handler registered for '" + ch + "'"));
      try { return Promise.resolve(fn({ sender: null, preventDefault() {} }, payload)); } catch (e) { return Promise.reject(e); }
    },
    send() {}, on() {}, once() {}, removeAllListeners() {},
  };

  class BrowserWindow {
    constructor(opts) {
      this.opts = opts || {};
      this._destroyed = false;
      this._events = {};
      this.webContents = {
        send() {}, on() {}, once() {}, openDevTools() {},
        session: { setPermissionRequestHandler() {} },
        async capturePage() { return { toPNG: () => Buffer.alloc(0) }; },
      };
      windowsCreated.push(this);
    }
    loadFile() { return Promise.resolve(); }
    loadURL() { return Promise.resolve(); }
    on() {} once() {} show() {} focus() {} maximize() {}
    isDestroyed() { return this._destroyed; }
    close() { this._destroyed = true; }
    destroy() { this._destroyed = true; }
  }

  const electronStub = {
    app: {
      getPath(name) { return name === 'userData' ? userDataDir : path.join(userDataDir, String(name)); },
      whenReady() { return Promise.resolve(); },
      on() {}, once() {}, quit() {}, exit() {}, focus() {},
      requestSingleInstanceLock() { return true; },
      getName() { return pkg.name || 'app'; },
      getVersion() { return pkg.version || '0.0.0'; },
      isPackaged: false,
    },
    BrowserWindow,
    Menu: { setApplicationMenu() {}, buildFromTemplate() { return {}; } },
    ipcMain,
    ipcRenderer,
    dialog: {
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      showSaveDialog: async () => ({ canceled: true, filePath: undefined }),
      showMessageBox: async () => ({ response: 0 }),
    },
    shell: { openExternal() {} },
    contextBridge: { exposeInMainWorld(name, api) { exposed[name] = api; } },
  };

  /* 1) 以 Mock electron 加载主进程入口（main.js → app.whenReady().then(wire) 注册 IPC 与窗口） */
  currentElectron = electronStub;
  clearAppModules(root);
  let mainError = null;
  try {
    require(path.join(root, pkg.main || 'main.js'));
  } catch (e) {
    mainError = e;
  }
  await sleep(25);
  if (mainError) consoleErrors.push('main-error: ' + ((mainError && mainError.stack) || mainError));

  /* 2) 执行 preload.js（捕获 contextBridge.exposeInMainWorld 暴露的 API） */
  const preloadPath = path.join(root, 'preload.js');
  if (fs.existsSync(preloadPath)) {
    try {
      const preloadSrc = fs.readFileSync(preloadPath, 'utf8');
      const preloadRequire = (req) => {
        if (req === 'electron') return electronStub;
        if (req.startsWith('.')) {
          const abs = require.resolve(path.resolve(root, req));
          if (require.cache[abs]) delete require.cache[abs];
          return require(abs);
        }
        return require(req);
      };
      const fn = new Function('require', 'module', 'exports', '__dirname', '__filename', preloadSrc);
      const mod = { exports: {} };
      fn(preloadRequire, mod, mod.exports, root, preloadPath);
    } catch (e) {
      consoleErrors.push('preload-error: ' + ((e && e.stack) || e));
    }
  }

  /* 3) 加载 renderer/index.html 并执行 renderer/app.js（jsdom 黑盒） */
  const htmlPath = path.join(root, 'renderer', 'index.html');
  const html = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : '<!doctype html><html><body></body></html>';
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => { consoleErrors.push('jsdomError: ' + ((e && e.message) || e)); });
  virtualConsole.on('error', (...args) => { consoleErrors.push('console.error: ' + args.map(String).join(' ')); });
  const dom = new JSDOM(html, {
    url: 'file:///' + htmlPath.replace(/\\/g, '/'),
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
  });
  const { window } = dom;
  window.addEventListener('error', (ev) => { consoleErrors.push('window.error: ' + ((ev && ev.message) || ev)); });
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev && ev.reason;
    consoleErrors.push('unhandledrejection: ' + ((reason && reason.message) || String(reason)));
  });
  for (const key of Object.keys(exposed)) window[key] = exposed[key];
  const appJsPath = path.join(root, 'renderer', 'app.js');
  if (fs.existsSync(appJsPath)) {
    try {
      window.eval(fs.readFileSync(appJsPath, 'utf8'));
    } catch (e) {
      consoleErrors.push('renderer-error: ' + ((e && e.stack) || e));
    }
  }
  await sleep(30);

  const dataDir = path.join(userDataDir, 'data');
  function readData(name) {
    const p = path.join(dataDir, name + '.json');
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
  }
  function invoke(ch, payload) {
    if (!exposed.petShop || typeof exposed.petShop.invoke !== 'function') {
      return Promise.resolve({ ok: false, error: { code: 'NOT_IMPLEMENTED', message: 'preload 未暴露 petShop' } });
    }
    return Promise.resolve(exposed.petShop.invoke(ch, payload));
  }
  async function close() {
    try { dom.window.close(); } catch (e) { /* ignore */ }
    if (activeLog === fsLog) activeLog = null;
    if (currentElectron === electronStub) currentElectron = null;
  }

  return {
    root, userDataDir, dataDir, readData, invoke, close,
    exposed, consoleErrors, fsLog, windowsCreated,
    get document() { return window.document; },
    get window() { return window; },
    get handlerChannels() { return Array.from(handlers.keys()); },
  };
}

async function withApp(root, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petshop-v-'));
  const app = await launch({ root, userDataDir: dir });
  try {
    return await fn(app);
  } finally {
    try { await app.close(); } catch (e) { /* ignore */ }
    activeLog = null;
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

module.exports = { launch, withApp, waitFor, sleep };
