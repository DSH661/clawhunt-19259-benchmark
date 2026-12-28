/* src/repo.js — ALT 实现：类式 JSON 数据目录仓储（userData/data/<name>.json）。
 * 原子写顺序与参考解相同：写 <name>.json.tmp → 旧主文件复制为 <name>.json.bak → rename 覆盖；
 * 读取坏 JSON 时回退 .bak 并把恢复结果写回主文件。结构与参考解 store.js（闭包函数）不同（类 + 元数据表）。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const SCHEMA_VERSION = 2;
const FILE_TABLE = Object.freeze({
  pets: 'pets.json',
  cages: 'cages.json',
  orders: 'orders.json',
  care: 'care.json',
});
const DATA_NAMES = Object.freeze(Object.keys(FILE_TABLE));

class JsonRepo {
  constructor(options) {
    const opts = options || {};
    this.fs = opts.fsImpl || fs;
    this.userDataDir = opts.userDataDir;
    this.dataDir = path.join(opts.userDataDir, 'data');
    this.docs = new Map();
    this.paths = Object.create(null);
    for (const name of DATA_NAMES) {
      const target = path.join(this.dataDir, FILE_TABLE[name]);
      this.paths[name] = { target, backup: target + '.bak', temp: target + '.tmp' };
    }
  }

  static blank() {
    return { schemaVersion: SCHEMA_VERSION, seq: 0, items: [] };
  }

  static coerce(parsed) {
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) return null;
    const seq = Number.isInteger(parsed.seq) && parsed.seq >= 0 ? parsed.seq : 0;
    return { schemaVersion: SCHEMA_VERSION, seq, items: parsed.items };
  }

  _parseFile(file) {
    try {
      if (!this.fs.existsSync(file)) return null;
      return JsonRepo.coerce(JSON.parse(this.fs.readFileSync(file, 'utf8')));
    } catch (e) {
      return null;
    }
  }

  _load(name) {
    const p = this.paths[name];
    const primary = this._parseFile(p.target);
    if (primary) return primary;
    const fallback = this._parseFile(p.backup);
    if (fallback) {
      try {
        this.fs.writeFileSync(p.target, JSON.stringify(fallback, null, 2) + '\n', 'utf8');
      } catch (e) { /* 保留恢复结果到内存 */ }
      return fallback;
    }
    return JsonRepo.blank();
  }

  boot() {
    this.fs.mkdirSync(this.dataDir, { recursive: true });
    for (const name of DATA_NAMES) {
      if (!this.docs.has(name)) this.docs.set(name, this._load(name));
    }
    return this;
  }

  _checkName(name) {
    if (!Object.prototype.hasOwnProperty.call(FILE_TABLE, name)) {
      throw new Error('unknown data file: ' + name);
    }
  }

  read(name) {
    this._checkName(name);
    if (!this.docs.has(name)) this.boot();
    return this.docs.get(name);
  }

  write(name, doc) {
    this._checkName(name);
    const p = this.paths[name];
    this.fs.mkdirSync(this.dataDir, { recursive: true });
    this.docs.set(name, doc);
    this.fs.writeFileSync(p.temp, JSON.stringify(doc, null, 2) + '\n', 'utf8');
    if (this.fs.existsSync(p.target)) this.fs.copyFileSync(p.target, p.backup);
    this.fs.renameSync(p.temp, p.target);
  }

  get names() {
    return DATA_NAMES.slice();
  }
}

module.exports = { JsonRepo, SCHEMA_VERSION, DATA_NAMES };
