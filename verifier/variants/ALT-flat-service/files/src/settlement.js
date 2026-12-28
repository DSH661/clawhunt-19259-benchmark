/* src/settlement.js — ALT 实现：离店结算 / 小票文本与 CSV / 锁单（类式服务 + 段落化票据构建器）。
 * 计费、四舍五入（BigInt 半进位）、发票号、文本/CSV 字节与参考解完全一致；结构不同（单文件服务 + 段落数组拼装）。
 */
'use strict';

const C = require('../shared/ipc-contract');
const civil = require('./civil');
const money = require('./money');
const {
  raise, isPlain, needObject, needText, needDate, clone, nowIso, E,
} = require('./errors');

const STATUS = C.ORDER_STATUS;

const RECEIPT_HEADER = 'item,qty,unitCents,amountCents';

function normalizeExtraList(extraServices) {
  if (extraServices === undefined || extraServices === null) return [];
  if (!Array.isArray(extraServices)) raise(E.VALIDATION, 'extraServices 必须为数组', { field: 'extraServices' });
  const picked = {};
  for (const entry of extraServices) {
    if (!isPlain(entry)) raise(E.VALIDATION, 'extraServices 项必须为对象');
    const code = entry.code;
    if (typeof code !== 'string' || !C.SERVICE_CATALOG[code]) {
      raise(E.EXTRA_SERVICE_UNKNOWN, '未知附加服务: ' + String(code), { code });
    }
    const qty = entry.qty;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 9) {
      raise(E.VALIDATION, '附加服务数量须为 1..9 的整数: ' + code, { field: 'qty', code });
    }
    if (Object.prototype.hasOwnProperty.call(picked, code)) {
      raise(E.VALIDATION, '附加服务重复: ' + code, { field: 'extraServices', code });
    }
    picked[code] = qty;
  }
  return C.SERVICE_ORDER.filter((code) => Object.prototype.hasOwnProperty.call(picked, code))
    .map((code) => ({ code, qty: picked[code] }));
}

function receiptTextSections(order, pet, cage, s) {
  const petLine = pet ? pet.name + '（' + pet.species + '/' + (pet.breed || '-') + '）' : '（/ -）';
  const cageLine = (cage ? cage.code : '') + ' ' + (cage ? cage.type : '') + '  日租：' + money.formatYuan(s.dailyRateCents);
  const lines = [
    '宠物寄养离店结算单',
    '发票号：' + s.invoiceNo,
    '订单：' + order.id + '  宠物：' + petLine,
    '笼位：' + cageLine,
    '入住：' + order.checkInDate + '  离店：' + s.actualCheckOutDate + '  天数：' + s.days + ' 晚',
    '基础寄养费：' + money.formatYuan(s.baseCents),
    '套餐折扣（' + s.discountLabel + '）：' + (s.discountCents > 0 ? '-' : '') + money.formatYuan(s.discountCents),
  ];
  if (s.extras.length === 0) {
    lines.push('附加服务：无');
  } else {
    lines.push('附加服务：');
    s.extras.forEach((ex) => lines.push('  ' + ex.name + ' ×' + ex.qty + '：' + money.formatYuan(ex.amountCents)));
  }
  lines.push('合计应付：' + money.formatYuan(s.totalCents));
  return lines.join('\n') + '\n';
}

function receiptCsvRows(s) {
  const rows = [RECEIPT_HEADER];
  rows.push('基础寄养费,' + s.days + ',' + s.dailyRateCents + ',' + s.baseCents);
  if (s.discountCents > 0) rows.push('套餐折扣(' + s.discountLabel + '),1,0,-' + s.discountCents);
  s.extras.forEach((ex) => rows.push(ex.name + ',' + ex.qty + ',' + ex.unitCents + ',' + ex.amountCents));
  rows.push('合计,,,' + s.totalCents);
  return rows.join('\n') + '\n';
}

class SettlementService {
  constructor(repo) {
    this.repo = repo;
  }

  _previewCore(payload) {
    needObject(payload);
    const orderId = needText(payload.orderId, 'orderId', { max: 40 });
    const orders = this.repo.read('orders');
    const order = orders.items.find((x) => x.id === orderId);
    if (!order) raise(E.ORDER_NOT_FOUND, '订单不存在: ' + orderId);
    if (order.status === STATUS.CHECKED_OUT) raise(E.ORDER_LOCKED, '订单已离店结算，已锁单');
    if (order.status !== STATUS.CHECKED_IN) raise(E.ORDER_NOT_CHECKED_IN, '订单当前状态不可结算: ' + order.status);
    const extras = normalizeExtraList(payload.extraServices);
    let settledExisting = 0;
    for (const o of orders.items) if (o.status === STATUS.CHECKED_OUT) settledExisting += 1;
    const outDate = payload.actualCheckOutDate === undefined || payload.actualCheckOutDate === null
      ? order.checkOutDate : payload.actualCheckOutDate;
    needDate(outDate, 'actualCheckOutDate');
    if (outDate < order.checkInDate) raise(E.INVALID_RANGE, '离店日期不得早于入住日期');
    const days = Math.max(1, civil.diffDays(order.checkInDate, outDate));
    const baseCents = order.dailyRateCents * days;
    const rule = money.discountRuleFor(days);
    const discountPct = rule ? rule.pct : 0;
    const discountLabel = rule ? rule.label : '无';
    const discountCents = money.halfUpDiscountCents(baseCents, discountPct);
    const extrasArr = extras.map((e) => {
      const svc = C.SERVICE_CATALOG[e.code];
      return { code: svc.code, name: svc.name, unitCents: svc.unitCents, qty: e.qty, amountCents: svc.unitCents * e.qty };
    });
    let extrasTotalCents = 0;
    for (const x of extrasArr) extrasTotalCents += x.amountCents;
    const settlement = {
      days, dailyRateCents: order.dailyRateCents, baseCents, discountPct, discountLabel, discountCents,
      extras: extrasArr, extrasTotalCents, totalCents: baseCents - discountCents + extrasTotalCents,
      actualCheckOutDate: outDate, invoiceNo: money.invoiceNumber(outDate, settledExisting + 1), settledAt: null,
    };
    const pet = this.repo.read('pets').items.find((p) => p.id === order.petId) || null;
    const cage = this.repo.read('cages').items.find((c) => c.id === order.cageId) || null;
    return { orders, order, settlement, pet, cage };
  }

  previewSettlement(payload) {
    const { order, settlement, pet, cage } = this._previewCore(payload);
    return {
      settlement: clone(settlement),
      receiptText: receiptTextSections(order, pet, cage, settlement),
      receiptCsv: receiptCsvRows(settlement),
    };
  }

  settleOrder(payload) {
    const { orders, order, settlement, pet, cage } = this._previewCore(payload);
    const now = nowIso();
    settlement.settledAt = now;
    order.status = STATUS.CHECKED_OUT;
    order.settlement = clone(settlement);
    order.updatedAt = now;
    this.repo.write('orders', orders);
    const petName = pet ? pet.name : '';
    const cageCode = cage ? cage.code : '';
    const orderView = Object.assign(clone(order), {
      petName, cageCode, statusLabel: C.ORDER_STATUS_LABEL[order.status] || order.status,
    });
    return {
      order: orderView,
      settlement: clone(settlement),
      receiptText: receiptTextSections(order, pet, cage, settlement),
      receiptCsv: receiptCsvRows(settlement),
    };
  }
}

module.exports = { SettlementService, normalizeExtraList, receiptTextSections, receiptCsvRows };
