/* main/windows/window-manager.js — 创建/持有主窗口（沙箱化 renderer：contextIsolation=true / nodeIntegration=false / preload）。 */
'use strict';

const path = require('path');
const { BrowserWindow } = require('electron');

function createWindowManager({ appRoot }) {
  let current = null;

  function create() {
    const win = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 1024,
      minHeight: 680,
      show: true,
      title: '宠物寄养店台账',
      webPreferences: {
        preload: path.join(appRoot, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: false,
      },
    });
    win.loadFile(path.join(appRoot, 'renderer', 'index.html'));
    win.on('closed', () => { if (current === win) current = null; });
    current = win;
    return win;
  }

  return {
    create,
    get current() { return current; },
    all() { return current ? [current] : []; },
    broadcast(channel, payload) {
      for (const w of (current ? [current] : [])) {
        if (!w.isDestroyed()) w.webContents.send(channel, payload);
      }
    },
  };
}

module.exports = { createWindowManager };
