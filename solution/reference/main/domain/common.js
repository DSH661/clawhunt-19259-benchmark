/* main/domain/common.js — 领域通用：AppError、日期/金额/校验助手。 */
'use strict';

const { ERROR_CODES } = require('../../shared/ipc-contract');

class AppError extends Error {
  constructor(code, message, details) {
    super(message || code);
    this.name = 'AppError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidDateStr(s) {
  if (typeof s !== 'string') return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 1970 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function requireDate(value, field, code) {
  if (!isValidDateStr(value)) {
    throw new AppError(code || ERROR_CODES.INVALID_DATE, `${field} 不是合法日期（YYYY-MM-DD）`, { field, value });
  }
  return value;
}

function toUtcMs(s) {
  const m = DATE_RE.exec(s);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function diffDays(a, b) {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / 86400000);
}

function pad(n, width) {
  return String(n).padStart(width, '0');
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function requireString(value, field, { min = 1, max = 200 } = {}) {
  if (typeof value !== 'string') throw new AppError(ERROR_CODES.VALIDATION, `${field} 必须为字符串`, { field });
  const s = value.trim();
  if (s.length < min || s.length > max) {
    throw new AppError(ERROR_CODES.VALIDATION, `${field} 长度须在 ${Math.max(min, 1)}..${max} 之间`, { field });
  }
  return s;
}

function optionalString(value, field, { max = 200, fallback = '' } = {}) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') throw new AppError(ERROR_CODES.VALIDATION, `${field} 必须为字符串`, { field });
  const s = value.trim();
  if (s.length > max) throw new AppError(ERROR_CODES.VALIDATION, `${field} 长度不得超过 ${max}`, { field });
  return s;
}

function requireBool(value, field) {
  if (typeof value !== 'boolean') throw new AppError(ERROR_CODES.VALIDATION, `${field} 必须为布尔值`, { field });
  return value;
}

function deepCopy(v) {
  return JSON.parse(JSON.stringify(v));
}

function nowIso() {
  return new Date().toISOString();
}

function formatYuan(cents) {
  return '¥' + (cents / 100).toFixed(2);
}

module.exports = {
  AppError, isValidDateStr, requireDate, toUtcMs, diffDays, pad,
  isPlainObject, requireString, optionalString, requireBool, deepCopy, nowIso, formatYuan,
};
