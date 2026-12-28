/* src/kernel.js — ALT 实现：装配内核（JsonRepo → 四个服务 → IPC 表 → 窗口管理器）。 */
'use strict';

const path = require('path');
const { BrowserWindow } = require('electron');
const { JsonRepo } = require('./repo');
const { RecordService } = require('./records');
const { BookingService } = require('./booking');
const { SettlementService } = require('./settlement');
const { InsightService } = require('./insights');
const { registerIpc } = require('./ipc');

function createWindowManager(appRoot) {
  let current = null;
  return {
    create() {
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
    },
    get current() { return current; },
    all() { return current ? [current] : []; },
    broadcast(channel, payload) {
      if (current && !current.isDestroyed()) current.webContents.send(channel, payload);
    },
  };
}

function createKernel({ appRoot, userDataDir, fsImpl }) {
  const repo = new JsonRepo({ userDataDir, fsImpl });
  repo.boot();
  const services = {
    records: new RecordService(repo),
    booking: new BookingService(repo),
    settlement: new SettlementService(repo),
    insights: new InsightService(repo),
  };
  const windows = createWindowManager(appRoot);
  const ipc = registerIpc({ services });
  return { repo, services, windows, ipc };
}

module.exports = { createKernel, createWindowManager };
