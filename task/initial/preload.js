/* preload.js — 最小桥：只向 renderer 暴露 window.petShop（invoke 白名单通道 + listChannels）。
 * 不暴露 ipcRenderer / require / process / fs；所有调用返回信封（见 shared/ipc-contract.js）。
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const contract = require('./shared/ipc-contract');

const ERR = contract.ERROR_CODES;

function invoke(channel, payload) {
  if (typeof channel !== 'string' || contract.ALL_CHANNELS.indexOf(channel) === -1) {
    return Promise.resolve({ ok: false, error: { code: ERR.VALIDATION, message: '未知通道: ' + String(channel) } });
  }
  let p;
  try {
    p = payload === undefined ? null : JSON.parse(JSON.stringify(payload));
  } catch (e) {
    return Promise.resolve({ ok: false, error: { code: ERR.VALIDATION, message: '参数不可序列化' } });
  }
  return ipcRenderer.invoke(channel, p).catch((e) => {
    const msg = String((e && e.message) || e || '');
    if (msg.indexOf('No handler registered') !== -1) {
      return { ok: false, error: { code: ERR.NOT_IMPLEMENTED, message: '通道未实现: ' + channel } };
    }
    return { ok: false, error: { code: ERR.INTERNAL, message: msg } };
  });
}

contextBridge.exposeInMainWorld('petShop', {
  invoke,
  listChannels() { return contract.ALL_CHANNELS.slice(); },
});
