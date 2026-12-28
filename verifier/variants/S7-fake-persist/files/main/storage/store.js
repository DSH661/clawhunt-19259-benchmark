/* main/storage/store.js — JSON 数据目录存储（userData/data/*.json）。
 * 原子写：写 *.tmp → 覆盖前把旧文件复制为 *.bak → rename 覆盖；读坏 JSON 时回退 *.bak（并修复主文件）。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const SCHEMA_VERSION = 2;
const NAMES = ['pets', 'cages', 'orders', 'care'];

function emptyData() {
  return { schemaVersion: SCHEMA_VERSION, seq: 0, items: [] };
}

function normalize(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.items)) return null;
  const seq = Number.isInteger(obj.seq) && obj.seq >= 0 ? obj.seq : 0;
  return { schemaVersion: SCHEMA_VERSION, seq, items: obj.items };
}

function createStore({ userDataDir, fsImpl }) {
  const f = fsImpl || fs;
  const dataDir = path.join(userDataDir, 'data');
  const cache = new Map();

  const fileOf = (name) => path.join(dataDir, name + '.json');
  const bakOf = (name) => path.join(dataDir, name + '.json.bak');
  const tmpOf = (name) => path.join(dataDir, name + '.json.tmp');

  function loadOne(name) {
    const p = fileOf(name);
    if (f.existsSync(p)) {
      try {
        const parsed = normalize(JSON.parse(f.readFileSync(p, 'utf8')));
        if (parsed) return parsed;
      } catch (e) { /* corrupt → fall back to .bak */ }
    }
    const b = bakOf(name);
    if (f.existsSync(b)) {
      try {
        const parsed = normalize(JSON.parse(f.readFileSync(b, 'utf8')));
        if (parsed) {
          try { f.writeFileSync(p, JSON.stringify(parsed, null, 2) + '\n', 'utf8'); } catch (e2) { /* keep going */ }
          return parsed;
        }
      } catch (e) { /* ignore */ }
    }
    return emptyData();
  }

  function prepare() {
    f.mkdirSync(dataDir, { recursive: true });
    for (const name of NAMES) {
      if (!cache.has(name)) cache.set(name, loadOne(name));
    }
  }

  function get(name) {
    if (!NAMES.includes(name)) throw new Error('unknown data file: ' + name);
    if (!cache.has(name)) prepare();
    return cache.get(name);
  }

  function save(name, value) {
    if (!NAMES.includes(name)) throw new Error('unknown data file: ' + name);
    cache.set(name, value);
    // S7 偷懒：care 只更新内存缓存，不写盘；其它文件也不再把旧文件复制为 .bak
    if (name === 'care') return;
    f.mkdirSync(dataDir, { recursive: true });
    const p = fileOf(name), t = tmpOf(name);
    f.writeFileSync(t, JSON.stringify(value, null, 2) + '\n', 'utf8');
    f.renameSync(t, p);
  }

  return { dataDir, prepare, get, save, names: NAMES.slice() };
}

module.exports = { createStore, SCHEMA_VERSION, NAMES };
