/* main/domain/cages.js — 笼位管理（既有模块）。 */
'use strict';

const C = require('../../shared/ipc-contract');
const {
  AppError, isValidDateStr, isPlainObject, requireString, optionalString, requireBool, deepCopy, nowIso, pad,
} = require('./common');

const E = C.ERROR_CODES;

function normalizeType(v) {
  if (typeof v !== 'string' || C.CAGE_TYPES.indexOf(v) === -1) {
    throw new AppError(E.VALIDATION, 'type 须为 标准间/豪华间/猫别墅 之一', { field: 'type' });
  }
  return v;
}

function normalizeRate(v) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 1000000) {
    throw new AppError(E.VALIDATION, 'dailyRateCents 须为 0..1000000 的整数（分）', { field: 'dailyRateCents' });
  }
  return v;
}

function listCages(store) {
  const items = store.get('cages').items.slice().sort((a, b) => (a.code === b.code ? a.id.localeCompare(b.id) : a.code.localeCompare(b.code)));
  return { items: deepCopy(items) };
}

function createCage(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const code = requireString(payload.code, 'code', { min: 1, max: 12 });
  const type = normalizeType(payload.type);
  const dailyRateCents = normalizeRate(payload.dailyRateCents);
  const notes = optionalString(payload.notes, 'notes', { max: 200, fallback: '' });
  const data = store.get('cages');
  if (data.items.some((c) => c.code === code)) throw new AppError(E.CAGE_CODE_DUPLICATE, `笼位编号重复: ${code}`);
  const seq = data.seq + 1;
  const now = nowIso();
  const cage = { id: 'CAGE-' + pad(seq, 3), code, type, dailyRateCents, active: true, cleaningOn: null, notes, createdAt: now, updatedAt: now };
  data.seq = seq;
  data.items.push(cage);
  store.save('cages', data);
  return { cage: deepCopy(cage) };
}

function updateCage(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const id = requireString(payload.id, 'id', { max: 40 });
  const data = store.get('cages');
  const cage = data.items.find((x) => x.id === id);
  if (!cage) throw new AppError(E.CAGE_NOT_FOUND, `笼位不存在: ${id}`);
  if (!isPlainObject(payload.patch)) throw new AppError(E.VALIDATION, 'patch 必须为对象');
  const patch = payload.patch;
  const next = {};
  if (patch.type !== undefined) next.type = normalizeType(patch.type);
  if (patch.dailyRateCents !== undefined) next.dailyRateCents = normalizeRate(patch.dailyRateCents);
  if (patch.active !== undefined) next.active = requireBool(patch.active, 'active');
  if (patch.notes !== undefined) next.notes = optionalString(patch.notes, 'notes', { max: 200, fallback: '' });
  Object.assign(cage, next, { updatedAt: nowIso() });
  store.save('cages', data);
  return { cage: deepCopy(cage) };
}

function deleteCage(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const id = requireString(payload.id, 'id', { max: 40 });
  const data = store.get('cages');
  const idx = data.items.findIndex((x) => x.id === id);
  if (idx === -1) throw new AppError(E.CAGE_NOT_FOUND, `笼位不存在: ${id}`);
  const orders = store.get('orders').items;
  if (orders.some((o) => o.cageId === id && o.status !== C.ORDER_STATUS.CANCELLED)) {
    throw new AppError(E.CAGE_IN_USE, '该笼位存在未取消的寄养订单，不能删除');
  }
  data.items.splice(idx, 1);
  store.save('cages', data);
  return { id };
}

function setCleaning(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const cageId = requireString(payload.cageId, 'cageId', { max: 40 });
  const date = payload.date === undefined ? null : payload.date;
  if (date !== null && !isValidDateStr(date)) throw new AppError(E.VALIDATION, 'date 须为合法日期（YYYY-MM-DD）或 null', { field: 'date' });
  const data = store.get('cages');
  const cage = data.items.find((x) => x.id === cageId);
  if (!cage) throw new AppError(E.CAGE_NOT_FOUND, `笼位不存在: ${cageId}`);
  cage.cleaningOn = date;
  cage.updatedAt = nowIso();
  store.save('cages', data);
  return { cage: deepCopy(cage) };
}

module.exports = { listCages, createCage, updateCage, deleteCage, setCleaning };
