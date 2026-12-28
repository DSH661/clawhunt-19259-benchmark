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
  const pets = store.get('pets').items;
  const cages = store.get('cages').items;
  const orders = store.get('orders');
  const errors = [];
  const created = [];
  let success = 0;
  const accepted = []; // 本批已接受行的临时订单（用于批内重叠判断）

  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trim() === '') continue;
    const row = i + 1; // 文件物理行号（表头为第 1 行）
    const cells = raw.split(',').map((s) => s.trim());
    if (cells.length !== 5) {
      errors.push(failRow(row, E.IMPORT_BAD_ROW, `列数应为 5，实际 ${cells.length}`));
      continue;
    }
    const [petName, ownerPhone, cageCode, checkInDate, checkOutDate] = cells;
    const pet = pets.find((x) => x.name === petName && x.ownerPhone === ownerPhone);
    if (!pet) { errors.push(failRow(row, E.PET_NOT_FOUND, `宠物不存在: ${petName}/${ownerPhone}`)); continue; }
    const cage = cages.find((x) => x.code === cageCode);
    if (!cage) { errors.push(failRow(row, E.CAGE_NOT_FOUND, `笼位不存在: ${cageCode}`)); continue; }
    if (!cage.active) { errors.push(failRow(row, E.CAGE_INACTIVE, `笼位已停用: ${cageCode}`)); continue; }
    if (!isValidDateStr(checkInDate) || !isValidDateStr(checkOutDate)) { errors.push(failRow(row, E.INVALID_DATE, `日期非法: ${checkInDate}~${checkOutDate}`)); continue; }
    if (!(checkOutDate > checkInDate)) { errors.push(failRow(row, E.INVALID_RANGE, `离店日期必须晚于入住日期: ${checkInDate}~${checkOutDate}`)); continue; }
    let conflict = null;
    for (const o of orders.items.concat(accepted)) {
      const r = occupiedRange(o);
      if (!r) continue;
      if (o.cageId === cage.id && rangesOverlap(checkInDate, checkOutDate, r[0], r[1])) { conflict = { code: E.CAGE_BOOKED, message: `笼位 ${cageCode} 已被 ${o.id} 占用` }; break; }
      if (o.petId === pet.id && rangesOverlap(checkInDate, checkOutDate, r[0], r[1])) { conflict = { code: E.PET_BOOKED, message: `宠物 ${petName} 已被 ${o.id} 占用` }; break; }
    }
    if (conflict) { errors.push(failRow(row, conflict.code, conflict.message)); continue; }
    const seq = orders.seq + 1;
    const now = nowIso();
    const order = {
      id: 'ORD-' + pad(seq, 4), petId: pet.id, cageId: cage.id, checkInDate, checkOutDate,
      status: S.RESERVED, dailyRateCents: cage.dailyRateCents, nights: diffDays(checkInDate, checkOutDate),
      createdAt: now, updatedAt: now,
    };
    orders.seq = seq;
    orders.items.push(order);
    accepted.push(order);
    created.push(order.id);
    success += 1;
  }
  if (success > 0) store.save('orders', orders);
  const failed = errors.length;
  return { success, failed, created, errors, summary: `成功 ${success} 行，失败 ${failed} 行` };
}

module.exports = { importOrdersCsv };
