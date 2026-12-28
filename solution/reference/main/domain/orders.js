/* main/domain/orders.js — 寄养订单：创建/取消/列表（既有）+ 办理入住（新模块 v1）。 */
'use strict';

const C = require('../../shared/ipc-contract');
const {
  AppError, requireDate, diffDays, isPlainObject, requireString, deepCopy, nowIso, pad,
} = require('./common');

const E = C.ERROR_CODES;
const S = C.ORDER_STATUS;

function enrich(order, pets, cages) {
  const pet = pets.find((p) => p.id === order.petId);
  const cage = cages.find((c) => c.id === order.cageId);
  return Object.assign(deepCopy(order), {
    petName: pet ? pet.name : '',
    cageCode: cage ? cage.code : '',
    statusLabel: C.ORDER_STATUS_LABEL[order.status] || order.status,
  });
}

function orderView(store, order) {
  return enrich(order, store.get('pets').items, store.get('cages').items);
}

/* 订单占用区间（半开 [start, end)）；cancelled 返回 null；checked_out 用实际离店日。 */
function occupiedRange(order) {
  if (order.status === S.CANCELLED) return null;
  const end = order.status === S.CHECKED_OUT && order.settlement ? order.settlement.actualCheckOutDate : order.checkOutDate;
  if (!(order.checkInDate < end)) return null;
  return [order.checkInDate, end];
}

function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

function listOrders(store, payload) {
  const p = isPlainObject(payload) ? payload : {};
  const pets = store.get('pets').items;
  const cages = store.get('cages').items;
  const q = typeof p.query === 'string' ? p.query.trim().toLowerCase() : '';
  const items = store.get('orders').items
    .map((o) => enrich(o, pets, cages))
    .filter((o) => {
      if (p.status && o.status !== p.status) return false;
      if (p.petId && o.petId !== p.petId) return false;
      if (p.cageId && o.cageId !== p.cageId) return false;
      if (q) {
        const hay = [o.id, o.petName, o.cageCode].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  return { items };
}

function createOrder(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const petId = requireString(payload.petId, 'petId', { max: 40 });
  const cageId = requireString(payload.cageId, 'cageId', { max: 40 });
  const checkInDate = payload.checkInDate;
  const checkOutDate = payload.checkOutDate;
  const pets = store.get('pets');
  const cages = store.get('cages');
  const orders = store.get('orders');
  const pet = pets.items.find((x) => x.id === petId);
  if (!pet) throw new AppError(E.PET_NOT_FOUND, `宠物不存在: ${petId}`);
  const cage = cages.items.find((x) => x.id === cageId);
  if (!cage) throw new AppError(E.CAGE_NOT_FOUND, `笼位不存在: ${cageId}`);
  if (!cage.active) throw new AppError(E.CAGE_INACTIVE, `笼位已停用: ${cage.code}`);
  requireDate(checkInDate, 'checkInDate');
  requireDate(checkOutDate, 'checkOutDate');
  if (!(checkOutDate > checkInDate)) throw new AppError(E.INVALID_RANGE, '离店日期必须晚于入住日期');
  for (const o of orders.items) {
    const r = occupiedRange(o);
    if (!r) continue;
    if (o.cageId === cageId && rangesOverlap(checkInDate, checkOutDate, r[0], r[1])) {
      throw new AppError(E.CAGE_BOOKED, `笼位 ${cage.code} 在所选日期已被订单 ${o.id} 占用`, { orderId: o.id });
    }
    if (o.petId === petId && rangesOverlap(checkInDate, checkOutDate, r[0], r[1])) {
      throw new AppError(E.PET_BOOKED, `宠物 ${pet.name} 在所选日期已有订单 ${o.id}`, { orderId: o.id });
    }
  }
  const seq = orders.seq + 1;
  const now = nowIso();
  const order = {
    id: 'ORD-' + pad(seq, 4),
    petId,
    cageId,
    checkInDate,
    checkOutDate,
    status: S.RESERVED,
    dailyRateCents: cage.dailyRateCents,
    nights: diffDays(checkInDate, checkOutDate),
    createdAt: now,
    updatedAt: now,
  };
  orders.seq = seq;
  orders.items.push(order);
  store.save('orders', orders);
  return { order: orderView(store, order) };
}

function cancelOrder(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const id = requireString(payload.id, 'id', { max: 40 });
  const orders = store.get('orders');
  const order = orders.items.find((x) => x.id === id);
  if (!order) throw new AppError(E.ORDER_NOT_FOUND, `订单不存在: ${id}`);
  if (order.status !== S.RESERVED) throw new AppError(E.ORDER_NOT_CANCELLABLE, `当前状态不可取消: ${order.status}`);
  const now = nowIso();
  order.status = S.CANCELLED;
  order.cancelledAt = now;
  order.updatedAt = now;
  store.save('orders', orders);
  return { order: orderView(store, order) };
}

function checkInOrder(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const id = requireString(payload.id, 'id', { max: 40 });
  const orders = store.get('orders');
  const order = orders.items.find((x) => x.id === id);
  if (!order) throw new AppError(E.ORDER_NOT_FOUND, `订单不存在: ${id}`);
  if (order.status === S.CHECKED_OUT) throw new AppError(E.ORDER_LOCKED, '订单已离店结算，已锁单');
  if (order.status !== S.RESERVED) throw new AppError(E.ORDER_STATE_INVALID, `当前状态不可办理入住: ${order.status}`);
  const now = nowIso();
  order.status = S.CHECKED_IN;
  order.checkedInAt = now;
  order.updatedAt = now;
  store.save('orders', orders);
  return { order: orderView(store, order) };
}

module.exports = {
  enrich, orderView, occupiedRange, rangesOverlap,
  listOrders, createOrder, cancelOrder, checkInOrder,
};
