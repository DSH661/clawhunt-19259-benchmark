/* src/booking.js — ALT 实现：寄养订单 / 办理入住 / 每日照护 / 笼位占用看板（单个类式服务 + Map 索引）。
 * 与参考解（orders/care/board 三个函数式模块）结构不同；对外信封、排序、错误码与参考解一致。
 */
'use strict';

const C = require('../shared/ipc-contract');
const civil = require('./civil');
const {
  raise, isPlain, needObject, needText, textOr, needBool, needDate, clone, nowIso, E,
} = require('./errors');

const STATUS = C.ORDER_STATUS;

function pad(n, width) {
  return String(n).padStart(width, '0');
}

function byId(a, b) {
  return a.id.localeCompare(b.id);
}

function indexById(items) {
  const m = new Map();
  for (const it of items) m.set(it.id, it);
  return m;
}

/* 订单占用半开区间 [start, end)；cancelled 为 null；checked_out 用 settlement.actualCheckOutDate。 */
function occupiedRange(order) {
  if (order.status === STATUS.CANCELLED) return null;
  const end = order.status === STATUS.CHECKED_OUT && order.settlement
    ? order.settlement.actualCheckOutDate
    : order.checkOutDate;
  if (!(order.checkInDate < end)) return null;
  return [order.checkInDate, end];
}

function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

function normalizeMeals(value, base) {
  const out = Object.assign({ breakfast: false, lunch: false, dinner: false }, base || {});
  if (value === undefined) return out;
  if (!isPlain(value)) raise(E.VALIDATION, 'meals 必须为对象', { field: 'meals' });
  for (const k of ['breakfast', 'lunch', 'dinner']) {
    if (value[k] !== undefined) out[k] = needBool(value[k], 'meals.' + k);
  }
  return out;
}

function normalizeMedication(value, base) {
  const out = Object.assign({ given: false, name: '', dose: '' }, base || {});
  if (value === undefined) return out;
  if (!isPlain(value)) raise(E.VALIDATION, 'medication 必须为对象', { field: 'medication' });
  if (value.given !== undefined) out.given = needBool(value.given, 'medication.given');
  if (value.name !== undefined) out.name = textOr(value.name, 'medication.name', { max: 60, fallback: '' });
  if (value.dose !== undefined) out.dose = textOr(value.dose, 'medication.dose', { max: 60, fallback: '' });
  return out;
}

function normalizeCareWeight(value, base) {
  if (value === undefined) return base === undefined ? null : base;
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.1 || value > 100) {
    raise(E.VALIDATION, 'weightKg 须为 0.1..100 的数字或 null', { field: 'weightKg' });
  }
  return Math.round(value * 10) / 10;
}

class BookingService {
  constructor(repo) {
    this.repo = repo;
  }

  /* ---------------- 订单视图 ---------------- */
  _view(order) {
    const pets = indexById(this.repo.read('pets').items);
    const cages = indexById(this.repo.read('cages').items);
    const pet = pets.get(order.petId);
    const cage = cages.get(order.cageId);
    return Object.assign(clone(order), {
      petName: pet ? pet.name : '',
      cageCode: cage ? cage.code : '',
      statusLabel: C.ORDER_STATUS_LABEL[order.status] || order.status,
    });
  }

  listOrders(payload) {
    const p = isPlain(payload) ? payload : {};
    const petMap = indexById(this.repo.read('pets').items);
    const cageMap = indexById(this.repo.read('cages').items);
    const q = typeof p.query === 'string' ? p.query.trim().toLowerCase() : '';
    const rows = this.repo.read('orders').items.map((order) => {
      const pet = petMap.get(order.petId);
      const cage = cageMap.get(order.cageId);
      return Object.assign(clone(order), {
        petName: pet ? pet.name : '',
        cageCode: cage ? cage.code : '',
        statusLabel: C.ORDER_STATUS_LABEL[order.status] || order.status,
      });
    });
    const items = rows.filter((o) => {
      if (p.status && o.status !== p.status) return false;
      if (p.petId && o.petId !== p.petId) return false;
      if (p.cageId && o.cageId !== p.cageId) return false;
      if (q) {
        const hay = [o.id, o.petName, o.cageCode].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(byId);
    return { items };
  }

  createOrder(payload) {
    needObject(payload);
    const petId = needText(payload.petId, 'petId', { max: 40 });
    const cageId = needText(payload.cageId, 'cageId', { max: 40 });
    const { checkInDate, checkOutDate } = payload;
    const petMap = indexById(this.repo.read('pets').items);
    const cageMap = indexById(this.repo.read('cages').items);
    const orders = this.repo.read('orders');
    const pet = petMap.get(petId);
    if (!pet) raise(E.PET_NOT_FOUND, '宠物不存在: ' + petId);
    const cage = cageMap.get(cageId);
    if (!cage) raise(E.CAGE_NOT_FOUND, '笼位不存在: ' + cageId);
    if (!cage.active) raise(E.CAGE_INACTIVE, '笼位已停用: ' + cage.code);
    needDate(checkInDate, 'checkInDate');
    needDate(checkOutDate, 'checkOutDate');
    if (!(checkOutDate > checkInDate)) raise(E.INVALID_RANGE, '离店日期必须晚于入住日期');
    for (const existing of orders.items) {
      const span = occupiedRange(existing);
      if (!span) continue;
      if (existing.cageId === cageId && rangesOverlap(checkInDate, checkOutDate, span[0], span[1])) {
        raise(E.CAGE_BOOKED, '笼位 ' + cage.code + ' 在所选日期已被订单 ' + existing.id + ' 占用', { orderId: existing.id });
      }
      if (existing.petId === petId && rangesOverlap(checkInDate, checkOutDate, span[0], span[1])) {
        raise(E.PET_BOOKED, '宠物 ' + pet.name + ' 在所选日期已有订单 ' + existing.id, { orderId: existing.id });
      }
    }
    const seq = orders.seq + 1;
    const now = nowIso();
    const order = {
      id: 'ORD-' + pad(seq, 4), petId, cageId, checkInDate, checkOutDate,
      status: STATUS.RESERVED, dailyRateCents: cage.dailyRateCents,
      nights: civil.diffDays(checkInDate, checkOutDate), createdAt: now, updatedAt: now,
    };
    orders.seq = seq;
    orders.items.push(order);
    this.repo.write('orders', orders);
    return { order: this._view(order) };
  }

  cancelOrder(payload) {
    needObject(payload);
    const id = needText(payload.id, 'id', { max: 40 });
    const orders = this.repo.read('orders');
    const order = orders.items.find((x) => x.id === id);
    if (!order) raise(E.ORDER_NOT_FOUND, '订单不存在: ' + id);
    if (order.status !== STATUS.RESERVED) raise(E.ORDER_NOT_CANCELLABLE, '当前状态不可取消: ' + order.status);
    const now = nowIso();
    order.status = STATUS.CANCELLED;
    order.cancelledAt = now;
    order.updatedAt = now;
    this.repo.write('orders', orders);
    return { order: this._view(order) };
  }

  checkInOrder(payload) {
    needObject(payload);
    const id = needText(payload.id, 'id', { max: 40 });
    const orders = this.repo.read('orders');
    const order = orders.items.find((x) => x.id === id);
    if (!order) raise(E.ORDER_NOT_FOUND, '订单不存在: ' + id);
    if (order.status === STATUS.CHECKED_OUT) raise(E.ORDER_LOCKED, '订单已离店结算，已锁单');
    if (order.status !== STATUS.RESERVED) raise(E.ORDER_STATE_INVALID, '当前状态不可办理入住: ' + order.status);
    const now = nowIso();
    order.status = STATUS.CHECKED_IN;
    order.checkedInAt = now;
    order.updatedAt = now;
    this.repo.write('orders', orders);
    return { order: this._view(order) };
  }

  /* ---------------- 每日照护 ---------------- */
  _findOrder(orderId) {
    const order = this.repo.read('orders').items.find((x) => x.id === orderId);
    if (!order) raise(E.ORDER_NOT_FOUND, '订单不存在: ' + orderId);
    return order;
  }

  _guardWritable(order) {
    if (order.status === STATUS.CHECKED_OUT) raise(E.ORDER_LOCKED, '订单已离店结算，已锁单');
    if (order.status !== STATUS.CHECKED_IN) {
      raise(E.ORDER_NOT_CHECKED_IN, '订单当前状态不可录入照护: ' + order.status);
    }
  }

  upsertCare(payload) {
    needObject(payload);
    const orderId = needText(payload.orderId, 'orderId', { max: 40 });
    const order = this._findOrder(orderId);
    this._guardWritable(order);
    needDate(payload.date, 'date');
    if (payload.date < order.checkInDate) {
      raise(E.CARE_DATE_OUT_OF_RANGE, '照护日期 ' + payload.date + ' 早于入住日期 ' + order.checkInDate,
        { checkInDate: order.checkInDate });
    }
    const caregiver = needText(payload.caregiver, 'caregiver', { min: 1, max: 40 });
    const data = this.repo.read('care');
    const existing = data.items.find((r) => r.orderId === orderId && r.date === payload.date);
    const prev = existing || null;
    const note = payload.note === undefined ? (prev ? prev.note : '') : textOr(payload.note, 'note', { max: 500, fallback: '' });
    const fields = {
      meals: normalizeMeals(payload.meals, prev ? prev.meals : null),
      walk: payload.walk === undefined ? (prev ? prev.walk : false) : needBool(payload.walk, 'walk'),
      cleaning: payload.cleaning === undefined ? (prev ? prev.cleaning : false) : needBool(payload.cleaning, 'cleaning'),
      medication: normalizeMedication(payload.medication, prev ? prev.medication : null),
      weightKg: normalizeCareWeight(payload.weightKg, prev ? prev.weightKg : null),
      abnormal: payload.abnormal === undefined ? (prev ? prev.abnormal : false) : needBool(payload.abnormal, 'abnormal'),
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
      record = Object.assign({ id: 'CARE-' + pad(seq, 4), orderId, date: payload.date }, fields,
        { recordedAt: now, updatedAt: now });
      data.seq = seq;
      data.items.push(record);
      created = true;
    }
    this.repo.write('care', data);
    return { record: clone(record), created };
  }

  deleteCare(payload) {
    needObject(payload);
    const id = needText(payload.id, 'id', { max: 40 });
    const data = this.repo.read('care');
    const idx = data.items.findIndex((r) => r.id === id);
    if (idx === -1) raise(E.CARE_NOT_FOUND, '照护记录不存在: ' + id);
    const record = data.items[idx];
    const order = this.repo.read('orders').items.find((o) => o.id === record.orderId);
    if (order) this._guardWritable(order);
    data.items.splice(idx, 1);
    this.repo.write('care', data);
    return { id };
  }

  listCare(payload) {
    const p = isPlain(payload) ? payload : {};
    for (const key of ['date', 'from', 'to']) {
      if (p[key] !== undefined && p[key] !== null && p[key] !== '' && !civil.isDate(p[key])) {
        raise(E.VALIDATION, key + ' 须为合法日期（YYYY-MM-DD）', { field: key });
      }
    }
    const items = this.repo.read('care').items.filter((r) => {
      if (p.orderId && r.orderId !== p.orderId) return false;
      if (p.date && r.date !== p.date) return false;
      if (p.from && r.date < p.from) return false;
      if (p.to && r.date > p.to) return false;
      if (p.abnormal !== undefined && p.abnormal !== null && r.abnormal !== Boolean(p.abnormal)) return false;
      if (p.caregiver && r.caregiver !== p.caregiver) return false;
      return true;
    }).sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date)));
    return { items: clone(items) };
  }

  /* ---------------- 笼位占用看板 ---------------- */
  boardOccupancy(payload) {
    const p = isPlain(payload) ? payload : {};
    needDate(p.date, 'date');
    const date = p.date;
    const petMap = indexById(this.repo.read('pets').items);
    const cages = this.repo.read('cages').items.slice()
      .sort((a, b) => (a.code === b.code ? a.id.localeCompare(b.id) : a.code.localeCompare(b.code)));
    const orders = this.repo.read('orders').items;
    const counts = { occupied: 0, cleaning: 0, free: 0, total: 0 };
    const rows = cages.map((cage) => {
      const covering = orders
        .filter((o) => o.cageId === cage.id
          && (o.status === STATUS.RESERVED || o.status === STATUS.CHECKED_IN)
          && o.checkInDate <= date && date < o.checkOutDate)
        .sort(byId)[0] || null;
      const isCleaning = cage.cleaningOn === date;
      let status = 'free';
      if (covering) { status = 'occupied'; counts.occupied += 1; }
      else if (isCleaning) { status = 'cleaning'; counts.cleaning += 1; }
      else { counts.free += 1; }
      const pet = covering ? petMap.get(covering.petId) : null;
      return {
        cageId: cage.id, code: cage.code, type: cage.type, active: cage.active,
        status, orderId: covering ? covering.id : null, petName: pet ? pet.name : null, cleaning: isCleaning,
      };
    });
    counts.total = cages.filter((c) => c.active).length;
    const rate = counts.total ? Math.round((counts.occupied / counts.total) * 1000) / 10 : 0;
    return { date, cages: rows, counts, occupancyRatePct: rate };
  }
}

module.exports = { BookingService, occupiedRange, rangesOverlap };
