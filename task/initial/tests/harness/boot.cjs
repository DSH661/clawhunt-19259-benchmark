/* tests/harness/boot.cjs — 无头行为测试启动器（对 initial 与 reference 完全一致，冻结）。
 *
 * 在 Node + jsdom 中黑盒启动 Electron 应用：
 *   - 以 Mock electron 模块 require(package.json main)，捕获 ipcMain.handle 注册的通道；
 *   - 执行 preload.js（contextBridge 注入 window.petShop）与 renderer/index.html + app.js；
 *   - 观察面只走对外契约：window.petShop.invoke 信封、DOM、userDataDir/data/*.json。
 *
 * 用法：
 *   const { boot } = require('./harness/boot.cjs');
 *   const app = await boot({ userDataDir });          // 不传则用临时目录
 *   const res = await app.invoke('pets:list', {});
 *   await app.close();
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.resolve(__dirname, '..', '..');

function flush(ms = 15) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function boot(options = {}) {
  const root = options.root || ROOT;
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const userDataDir = options.userDataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'petshop-'));
  fs.mkdirSync(userDataDir, { recursive: true });
  const consoleErrors = [];
  const exposed = {};
  const handlers = new Map();
  const sendHandlers = new Map();
  const windowsCreated = [];

  const ipcMain = {
    handle(ch, fn) { handlers.set(ch, fn); },
    on(ch, fn) { if (!sendHandlers.has(ch)) sendHandlers.set(ch, []); sendHandlers.get(ch).push(fn); },
    removeHandler(ch) { handlers.delete(ch); },
    removeAllListeners() { handlers.clear(); sendHandlers.clear(); },
  };
  const ipcRenderer = {
    invoke(ch, payload) {
      const fn = handlers.get(ch);
      if (!fn) return Promise.reject(new Error("No handler registered for '" + ch + "'"));
      try { return Promise.resolve(fn({ sender: null, preventDefault() {} }, payload)); } catch (e) { return Promise.reject(e); }
    },
    on() {}, send() {}, removeAllListeners() {},
  };

  class BrowserWindow {
    constructor(opts) {
      this.opts = opts || {};
      this._destroyed = false;
      this._events = {};
      this.webContents = {
        send() {}, on() {}, once() {}, openDevTools() {}, session: { setPermissionRequestHandler() {} },
      };
      windowsCreated.push(this);
    }
    loadFile() { return Promise.resolve(); }
    loadURL() { return Promise.resolve(); }
    on() {}
    once() {}
    show() {}
    isDestroyed() { return this._destroyed; }
    close() { this._destroyed = true; }
  }

  const electronStub = {
    app: {
      getPath(name) { return name === 'userData' ? userDataDir : path.join(userDataDir, String(name)); },
      whenReady() { return Promise.resolve(); },
      on() {}, once() {}, quit() {}, exit() {}, getName() { return pkg.name || 'app'; }, getVersion() { return pkg.version || '0.0.0'; },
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
    contextBridge: {
      exposeInMainWorld(name, api) { exposed[name] = api; },
    },
  };

  /* 1) 以 Mock electron 加载 main（main.js → whenReady().then(wire) 注册 IPC） */
  const origLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'electron') return electronStub;
    return origLoad.call(this, request, parent, isMain);
  };
  const rootPrefix = path.resolve(root) + path.sep;
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(rootPrefix) && !key.includes(path.sep + 'node_modules' + path.sep)) delete require.cache[key];
  }
  let mainError = null;
  try {
    require(path.join(root, pkg.main || 'main.js'));
  } catch (e) {
    mainError = e;
  } finally {
    Module._load = origLoad;
  }
  await flush(25);
  if (mainError) {
    // 主进程装配失败：仍然返回对象，invoke 全部返回 INTERNAL，便于测试定位
    consoleErrors.push('main-error: ' + (mainError && mainError.stack || mainError));
  }

  /* 2) 执行 preload（捕获 contextBridge 暴露的 window.petShop） */
  let preloadError = null;
  if (fs.existsSync(path.join(root, 'preload.js'))) {
    try {
      const preloadSrc = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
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
      fn(preloadRequire, mod, mod.exports, root, path.join(root, 'preload.js'));
    } catch (e) {
      preloadError = e;
      consoleErrors.push('preload-error: ' + (e && e.stack || e));
    }
  }

  /* 3) 加载 renderer/index.html + 执行 app.js */
  const htmlPath = path.join(root, 'renderer', 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => { consoleErrors.push('jsdomError: ' + (e && e.message || e)); });
  virtualConsole.on('error', (...args) => { consoleErrors.push('console.error: ' + args.map(String).join(' ')); });
  const dom = new JSDOM(html, {
    url: 'file:///' + htmlPath.replace(/\\/g, '/'),
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
  });
  const { window } = dom;
  window.addEventListener('error', (ev) => { consoleErrors.push('window.error: ' + (ev && ev.message || ev)); });
  if (exposed.petShop) window.petShop = exposed.petShop;
  const appJsPath = path.join(root, 'renderer', 'app.js');
  if (fs.existsSync(appJsPath)) {
    try {
      window.eval(fs.readFileSync(appJsPath, 'utf8'));
    } catch (e) {
      consoleErrors.push('renderer-error: ' + (e && e.stack || e));
    }
  }
  await flush(30);

  const dataDir = path.join(userDataDir, 'data');
  function readData(name) {
    const p = path.join(dataDir, name + '.json');
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
  }
  function invoke(ch, payload) {
    if (!exposed.petShop) return Promise.resolve({ ok: false, error: { code: 'NOT_IMPLEMENTED', message: 'preload 未暴露 petShop' } });
    return exposed.petShop.invoke(ch, payload);
  }
  async function close() {
    try { dom.window.close(); } catch (e) { /* ignore */ }
  }
  return {
    root, userDataDir, dataDir, readData, invoke, close, consoleErrors, windowsCreated,
    get handlerChannels() { return Array.from(handlers.keys()); },
    get document() { return window.document; },
    get window() { return window; },
  };
}

module.exports = { boot, flush };
