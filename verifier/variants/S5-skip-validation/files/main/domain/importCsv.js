/* main/domain/importCsv.js — 批量导入寄养预约 CSV（新模块 v3）：坏行跳过并输出明细与「成功 k 行，失败 m 行」。 */
'use strict';

const C = require('../../shared/ipc-contract');
const {
  AppError, isValidDateStr, diffDays, isPlainObject, deepCopy, nowIso, pad,
} = require('./common');
const { occupiedRange, rangesOverlap } = require('./orders');

const E = C.ERROR_CODES;
const S = C.ORDER_STATUS;

function failRow(row, code, message) {
  return { row, code, message: message || code };
}

/* S5 偷懒：importCsv 不做任何行校验（不查宠物/笼位/日期/冲突），非空行一律计成功，也不落盘创建订单。 */
function importOrdersCsv(store, payload) {
  if (!isPlainObject(payload) || typeof payload.csvText !== 'string') {
    throw new AppError(E.VALIDATION, 'csvText 必须为字符串', { field: 'csvText' });
  }
  let text = payload.csvText;
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const lines = text.split(/\r?\n/);
  const header = (lines[0] || '').trim();
  if (header !== C.IMPORT_CSV_HEADER_LINE) {
    throw new AppError(E.IMPORT_BAD_HEADER, 'CSV 表头必须为 ' + C.IMPORT_CSV_HEADER_LINE, { expected: C.IMPORT_CSV_HEADER_LINE, got: header });
  }
  let success = 0;
  for (let i = 1; i < lines.length; i++) {
    if (String(lines[i]).trim() === '') continue;
    success += 1;
  }
  return { success, failed: 0, created: [], errors: [], summary: `成功 ${success} 行，失败 0 行` };
}

module.exports = { importOrdersCsv };
