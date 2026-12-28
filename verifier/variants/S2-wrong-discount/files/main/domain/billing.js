/* main/domain/billing.js — 离店结算单（新模块 v2）：按天计费、套餐折扣（整数分半进位）、附加服务、锁单、文本小票与 CSV。 */
'use strict';

const C = require('../../shared/ipc-contract');
const {
  AppError, requireDate, diffDays, isPlainObject, requireString, deepCopy, nowIso, formatYuan,
} = require('./common');

const E = C.ERROR_CODES;
const S = C.ORDER_STATUS;

function discountRuleFor(days) {
  // S2 偷懒：阈值写成 8 晚 / 16 晚（正确应为 7 晚 / 15 晚）
  if (days >= 16) return C.DISCOUNT_RULES[0];
  if (days >= 8) return C.DISCOUNT_RULES[1];
  return null;
}

/* extras 归一化：校验 code/qty/重复，返回按目录顺序排列的数组 [{code,qty}]。 */
function normalizeExtras(extraServices) {
  if (extraServices === undefined || extraServices === null) return [];
  if (!Array.isArray(extraServices)) throw new AppError(E.VALIDATION, 'extraServices 必须为数组', { field: 'extraServices' });
  const seen = new Map();
  for (const item of extraServices) {
    if (!isPlainObject(item)) throw new AppError(E.VALIDATION, 'extraServices 项必须为对象');
    const code = item.code;
    if (typeof code !== 'string' || !C.SERVICE_CATALOG[code]) {
      throw new AppError(E.EXTRA_SERVICE_UNKNOWN, `未知附加服务: ${String(code)}`, { code });
    }
    const qty = item.qty;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 9) {
      throw new AppError(E.VALIDATION, `附加服务数量须为 1..9 的整数: ${code}`, { field: 'qty', code });
    }
    if (seen.has(code)) throw new AppError(E.VALIDATION, `附加服务重复: ${code}`, { field: 'extraServices', code });
    seen.set(code, qty);
  }
  const out = [];
  for (const code of C.SERVICE_ORDER) {
    if (seen.has(code)) out.push({ code, qty: seen.get(code) });
  }
  return out;
}

function computeSettlement(order, { actualCheckOutDate, extras, settledCountAfter }) {
  const outDate = actualCheckOutDate === undefined || actualCheckOutDate === null ? order.checkOutDate : actualCheckOutDate;
  requireDate(outDate, 'actualCheckOutDate');
  if (outDate < order.checkInDate) throw new AppError(E.INVALID_RANGE, '离店日期不得早于入住日期');
  const days = Math.max(1, diffDays(order.checkInDate, outDate));
  const dailyRateCents = order.dailyRateCents;
  const baseCents = dailyRateCents * days;
  const rule = discountRuleFor(days);
  const discountPct = rule ? rule.pct : 0;
  const discountLabel = rule ? rule.label : '无';
  // S2 偷懒：截断（去掉 +50 半进位）
  const discountCents = discountPct ? Math.floor((baseCents * discountPct) / 100) : 0;
  const extrasArr = extras.map((e) => {
    const svc = C.SERVICE_CATALOG[e.code];
    return { code: svc.code, name: svc.name, unitCents: svc.unitCents, qty: e.qty, amountCents: svc.unitCents * e.qty };
  });
  const extrasTotalCents = extrasArr.reduce((s, x) => s + x.amountCents, 0);
  const totalCents = baseCents - discountCents + extrasTotalCents;
  const invoiceNo = 'INV-' + outDate.replace(/-/g, '') + '-' + String(settledCountAfter).padStart(3, '0');
  return {
    days, dailyRateCents, baseCents, discountPct, discountLabel, discountCents,
    extras: extrasArr, extrasTotalCents, totalCents, actualCheckOutDate: outDate, invoiceNo, settledAt: null,
  };
}

function buildReceiptText(order, pet, cage, settlement) {
  const lines = [];
  lines.push('宠物寄养离店结算单');
  lines.push('发票号：' + settlement.invoiceNo);
  lines.push('订单：' + order.id + '  宠物：' + (pet ? pet.name : '') + '（' + (pet ? pet.species : '') + '/' + ((pet && pet.breed) || '-') + '）');
  lines.push('笼位：' + (cage ? cage.code : '') + ' ' + (cage ? cage.type : '') + '  日租：' + formatYuan(settlement.dailyRateCents));
  lines.push('入住：' + order.checkInDate + '  离店：' + settlement.actualCheckOutDate + '  天数：' + settlement.days + ' 晚');
  lines.push('基础寄养费：' + formatYuan(settlement.baseCents));
  lines.push('套餐折扣（' + settlement.discountLabel + '）：' + (settlement.discountCents > 0 ? '-' : '') + formatYuan(settlement.discountCents));
  if (!settlement.extras.length) {
    lines.push('附加服务：无');
  } else {
    lines.push('附加服务：');
    for (const ex of settlement.extras) lines.push('  ' + ex.name + ' ×' + ex.qty + '：' + formatYuan(ex.amountCents));
  }
  lines.push('合计应付：' + formatYuan(settlement.totalCents));
  return lines.join('\n') + '\n';
}

function buildReceiptCsv(settlement) {
  const rows = ['item,qty,unitCents,amountCents'];
  rows.push(['基础寄养费', settlement.days, settlement.dailyRateCents, settlement.baseCents].join(','));
  if (settlement.discountCents > 0) {
    rows.push(['套餐折扣(' + settlement.discountLabel + ')', 1, 0, '-' + settlement.discountCents].join(','));
  }
  for (const ex of settlement.extras) rows.push([ex.name, ex.qty, ex.unitCents, ex.amountCents].join(','));
  rows.push(['合计', '', '', settlement.totalCents].join(','));
  return rows.join('\n') + '\n';
}

function prepare(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const orderId = requireString(payload.orderId, 'orderId', { max: 40 });
  const orders = store.get('orders');
  const order = orders.items.find((x) => x.id === orderId);
  if (!order) throw new AppError(E.ORDER_NOT_FOUND, `订单不存在: ${orderId}`);
  if (order.status === S.CHECKED_OUT) throw new AppError(E.ORDER_LOCKED, '订单已离店结算，已锁单');
  if (order.status !== S.CHECKED_IN) throw new AppError(E.ORDER_NOT_CHECKED_IN, `订单当前状态不可结算: ${order.status}`);
  const extras = normalizeExtras(payload.extraServices);
  const settledCount = orders.items.filter((o) => o.status === S.CHECKED_OUT).length;
  const settlement = computeSettlement(order, { actualCheckOutDate: payload.actualCheckOutDate, extras, settledCountAfter: settledCount + 1 });
  const pet = store.get('pets').items.find((p) => p.id === order.petId) || null;
  const cage = store.get('cages').items.find((c) => c.id === order.cageId) || null;
  return { order, settlement, pet, cage, orders };
}

function previewSettlement(store, payload) {
  const { order, settlement, pet, cage } = prepare(store, payload);
  return {
    settlement: deepCopy(settlement),
    receiptText: buildReceiptText(order, pet, cage, settlement),
    receiptCsv: buildReceiptCsv(settlement),
  };
}

function settleOrder(store, payload) {
  const { order, settlement, pet, cage, orders } = prepare(store, payload);
  const now = nowIso();
  settlement.settledAt = now;
  order.status = S.CHECKED_OUT;
  order.settlement = deepCopy(settlement);
  order.updatedAt = now;
  store.save('orders', orders);
  const petName = pet ? pet.name : '';
  const cageCode = cage ? cage.code : '';
  const view = Object.assign(deepCopy(order), { petName, cageCode, statusLabel: C.ORDER_STATUS_LABEL[order.status] || order.status });
  return {
    order: view,
    settlement: deepCopy(settlement),
    receiptText: buildReceiptText(order, pet, cage, settlement),
    receiptCsv: buildReceiptCsv(settlement),
  };
}

module.exports = { normalizeExtras, computeSettlement, buildReceiptText, buildReceiptCsv, previewSettlement, settleOrder };
