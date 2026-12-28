/* src/errors.js — ALT 实现：领域错误 ShopError 与入参校验助手（信封错误码与参考解一致）。 */
'use strict';

const C = require('../shared/ipc-contract');
const civil = require('./civil');

const E = C.ERROR_CODES;

class ShopError extends Error {
  constructor(code, message, details) {
    super(message || code);
    this.name = 'ShopError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

function raise(code, message, details) {
  throw new ShopError(code, message, details);
}

function isPlain(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function needObject(payload, message) {
  if (!isPlain(payload)) raise(E.VALIDATION, message || 'payload 必须为对象');
  return payload;
}

function needText(value, field, opts) {
  const o = opts || {};
  const min = o.min === undefined ? 1 : o.min;
  const max = o.max === undefined ? 200 : o.max;
  if (typeof value !== 'string') raise(E.VALIDATION, field + ' 必须为字符串', { field });
  const s = value.trim();
  const low = Math.max(min, 1);
  if (s.length < min || s.length > max) {
    raise(E.VALIDATION, field + ' 长度须在 ' + low + '..' + max + ' 之间', { field });
  }
  return s;
}

function textOr(value, field, opts) {
  const o = opts || {};
  const max = o.max === undefined ? 200 : o.max;
  const fallback = o.fallback === undefined ? '' : o.fallback;
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') raise(E.VALIDATION, field + ' 必须为字符串', { field });
  const s = value.trim();
  if (s.length > max) raise(E.VALIDATION, field + ' 长度不得超过 ' + max, { field });
  return s;
}

function needBool(value, field) {
  if (typeof value !== 'boolean') raise(E.VALIDATION, field + ' 必须为布尔值', { field });
  return value;
}

function needDate(value, field, code) {
  if (!civil.isDate(value)) {
    raise(code || E.INVALID_DATE, field + ' 不是合法日期（YYYY-MM-DD）', { field, value });
  }
  return value;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function nowIso() {
  return new Date().toISOString();
}

module.exports = {
  ShopError, raise, isPlain, needObject, needText, textOr, needBool, needDate, clone, nowIso, E,
};
