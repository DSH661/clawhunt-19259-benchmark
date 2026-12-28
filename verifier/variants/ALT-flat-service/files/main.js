/* main.js — ALT 装配入口：createKernel（src/ 平铺结构）→ 窗口 → 真实 Electron 冒烟（PETSHOP_SMOKE=1）。 */
'use strict';

const path = require('path');
const fs = require('fs');
const { app, Menu } = require('electron');
const { createKernel } = require('./src/kernel');

const APP_ROOT = __dirname;
const IS_SMOKE = process.env.PETSHOP_SMOKE === '1';
const SMOKE_OUT = process.env.PETSHOP_SMOKE_OUT || path.join(APP_ROOT, 'smoke-out');
const SMOKE_WAIT_MS = Number(process.env.PETSHOP_SMOKE_WAIT_MS || 45000);
const smokeConsole = [];
let kernel = null;

function installMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function attachSmoke(win) {
  const timer = setTimeout(() => finish('timeout', 1), SMOKE_WAIT_MS);
  function finish(reason, code) {
    clearTimeout(timer);
    try { fs.mkdirSync(SMOKE_OUT, { recursive: true }); } catch (e) { /* ignore */ }
    const errors = smokeConsole.filter((entry) => entry.level === 'error').length;
    fs.writeFileSync(path.join(SMOKE_OUT, 'smoke-marker.txt'), 'ready reason=' + reason + ' consoleErrors=' + errors + '\n');
    fs.writeFileSync(path.join(SMOKE_OUT, 'smoke-console.log'), smokeConsole.map((entry) => entry.level + ' ' + entry.text).join('\n') + '\n');
    app.exit(code);
  }
  win.webContents.on('console-message', (_event, level, message) => {
    smokeConsole.push({ level: level >= 3 ? 'error' : 'info', text: String(message) });
  });
  win.webContents.once('did-finish-load', async () => {
    try {
      let png = Buffer.alloc(0);
      for (let attempt = 0; attempt < 20; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        const image = await win.webContents.capturePage();
        png = image.toPNG();
        if (png.length > 1000) break;
      }
      fs.writeFileSync(path.join(SMOKE_OUT, 'smoke-page.png'), png);
      if (png.length > 1000) finish('loaded', 0); else finish('empty-capture', 1);
    } catch (e) {
      finish('capture-failed:' + e.message, 1);
    }
  });
}

app.whenReady().then(() => {
  installMenu();
  const userDataDir = process.env.PETSHOP_USER_DATA || app.getPath('userData');
  kernel = createKernel({ appRoot: APP_ROOT, userDataDir });
  const win = kernel.windows.create();
  if (IS_SMOKE) attachSmoke(win);
  app.on('activate', () => {
    if (!kernel.windows.current) {
      const next = kernel.windows.create();
      if (IS_SMOKE) attachSmoke(next);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
