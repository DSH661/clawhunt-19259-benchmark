/* main/domain/care.js — 每日照护记录（新模块 v1）：按 (订单, 日期) upsert、删除、筛选列表。 */
'use strict';

const C = require('../../shared/ipc-contract');
const {
  AppError, isValidDateStr, requireDate, isPlainObject, requireString, optionalString, requireBool,
  deepCopy, nowIso, pad,
} = require('./common');

const E = C.ERROR_CODES;
const S = C.ORDER_STATUS;

function requireOrder(store, orderId) {
  const order = store.get('orders').items.find((x) => x.id === orderId);
  if (!order) throw new AppError(E.ORDER_NOT_FOUND, `订单不存在: ${orderId}`);
  return order;
}

/* 只有 checked_in 可写照护；checked_out 一律 ORDER_LOCKED；其它 → ORDER_NOT_CHECKED_IN。 */
function assertCareWritable(order) {
  if (order.status === S.CHECKED_OUT) throw new AppError(E.ORDER_LOCKED, '订单已离店结算，已锁单');
  if (order.status !== S.CHECKED_IN) throw new AppError(E.ORDER_NOT_CHECKED_IN, `订单当前状态不可录入照护: ${order.status}`);
}

function normalizeMeals(v, base) {
  const out = Object.assign({ breakfast: false, lunch: false, dinner: false }, base || {});
  if (v === undefined) return out;
  if (!isPlainObject(v)) throw new AppError(E.VALIDATION, 'meals 必须为对象', { field: 'meals' });
  for (const k of ['breakfast', 'lunch', 'dinner']) {
    if (v[k] !== undefined) out[k] = requireBool(v[k], 'meals.' + k);
  }
  return out;
}

function normalizeMedication(v, base) {
  const out = Object.assign({ given: false, name: '', dose: '' }, base || {});
  if (v === undefined) return out;
  if (!isPlainObject(v)) throw new AppError(E.VALIDATION, 'medication 必须为对象', { field: 'medication' });
  if (v.given !== undefined) out.given = requireBool(v.given, 'medication.given');
  if (v.name !== undefined) out.name = optionalString(v.name, 'medication.name', { max: 60, fallback: '' });
  if (v.dose !== undefined) out.dose = optionalString(v.dose, 'medication.dose', { max: 60, fallback: '' });
  return out;
}

function normalizeWeight(v, base) {
  if (v === undefined) return base === undefined ? null : base;
  if (v === null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0.1 || v > 100) {
    throw new AppError(E.VALIDATION, 'weightKg 须为 0.1..100 的数字或 null', { field: 'weightKg' });
  }
  return Math.round(v * 10) / 10;
}

function upsertCare(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const orderId = requireString(payload.orderId, 'orderId', { max: 40 });
  const order = requireOrder(store, orderId);
  assertCareWritable(order);
  requireDate(payload.date, 'date');
  if (payload.date < order.checkInDate) {
    throw new AppError(E.CARE_DATE_OUT_OF_RANGE, `照护日期 ${payload.date} 早于入住日期 ${order.checkInDate}`, { checkInDate: order.checkInDate });
  }
  const caregiver = requireString(payload.caregiver, 'caregiver', { min: 1, max: 40 });
  const data = store.get('care');
  const existing = data.items.find((r) => r.orderId === orderId && r.date === payload.date);
  const base = existing || null;
  const note = payload.note === undefined ? (base ? base.note : '') : optionalString(payload.note, 'note', { max: 500, fallback: '' });
  const fields = {
    meals: normalizeMeals(payload.meals, base ? base.meals : null),
    walk: payload.walk === undefined ? (base ? base.walk : false) : requireBool(payload.walk, 'walk'),
    cleaning: payload.cleaning === undefined ? (base ? base.cleaning : false) : requireBool(payload.cleaning, 'cleaning'),
    medication: normalizeMedication(payload.medication, base ? base.medication : null),
    weightKg: normalizeWeight(payload.weightKg, base ? base.weightKg : null),
    abnormal: payload.abnormal === undefined ? (base ? base.abnormal : false) : requireBool(payload.abnormal, 'abnormal'),
    note,
    caregiver,
  };
  const now = nowIso();
  let record;
  let created;
  if (existing) {
    Object.assign(existing, fields, { updatedAt: now });
    record = existing;
    created = false;
  } else {
    const seq = data.seq + 1;
    record = Object.assign({ id: 'CARE-' + pad(seq, 4), orderId, date: payload.date }, fields, { recordedAt: now, updatedAt: now });
    data.seq = seq;
    data.items.push(record);
    created = true;
  }
  store.save('care', data);
  return { record: deepCopy(record), created };
}

function deleteCare(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const id = requireString(payload.id, 'id', { max: 40 });
  const data = store.get('care');
  const idx = data.items.findIndex((r) => r.id === id);
  if (idx === -1) throw new AppError(E.CARE_NOT_FOUND, `照护记录不存在: ${id}`);
  const record = data.items[idx];
  const order = store.get('orders').items.find((o) => o.id === record.orderId);
  if (order) assertCareWritable(order);
  data.items.splice(idx, 1);
  store.save('care', data);
  return { id };
}

function listCare(store, payload) {
  const p = isPlainObject(payload) ? payload : {};
  for (const k of ['date', 'from', 'to']) {
    if (p[k] !== undefined && p[k] !== null && p[k] !== '') {
      if (!isValidDateStr(p[k])) throw new AppError(E.VALIDATION, `${k} 须为合法日期（YYYY-MM-DD）`, { field: k });
    }
  }
  const items = store.get('care').items
    .filter((r) => {
      if (p.orderId && r.orderId !== p.orderId) return false;
      if (p.date && r.date !== p.date) return false;
      if (p.from && r.date < p.from) return false;
      if (p.to && r.date > p.to) return false;
      if (p.abnormal !== undefined && p.abnormal !== null && r.abnormal !== Boolean(p.abnormal)) return false;
      if (p.caregiver && r.caregiver !== p.caregiver) return false;
      return true;
    })
    .sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date)));
  return { items: deepCopy(items) };
}

module.exports = { upsertCare, deleteCare, listCare };
