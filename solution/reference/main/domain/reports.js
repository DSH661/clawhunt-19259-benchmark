/* main/domain/reports.js — 月统计报表（新模块 v3）：寄养单数/收入合计/各笼位入住率，JSON + CSV。 */
'use strict';

const C = require('../../shared/ipc-contract');
const { AppError, isPlainObject, pad } = require('./common');

const E = C.ERROR_CODES;
const S = C.ORDER_STATUS;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function dayList(year, mon) {
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const out = [];
  for (let d = 1; d <= daysInMonth; d++) out.push(`${year}-${pad(mon, 2)}-${pad(d, 2)}`);
  return out;
}

function monthly(store, payload) {
  const p = isPlainObject(payload) ? payload : {};
  if (typeof p.month !== 'string' || !MONTH_RE.test(p.month)) {
    throw new AppError(E.VALIDATION, 'month 须为 YYYY-MM 格式', { field: 'month' });
  }
  const month = p.month;
  const year = Number(month.slice(0, 4)), mon = Number(month.slice(5, 7));
  const days = dayList(year, mon);
  const daysInMonth = days.length;
  const orders = store.get('orders').items;
  const settled = orders.filter((o) => o.status === S.CHECKED_OUT && o.settlement && String(o.settlement.actualCheckOutDate).slice(0, 7) === month);
  const sum = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0);
  const revenueCents = sum(settled, (o) => o.settlement.totalCents);
  const baseCents = sum(settled, (o) => o.settlement.baseCents);
  const discountCents = sum(settled, (o) => o.settlement.discountCents);
  const extrasCents = sum(settled, (o) => o.settlement.extrasTotalCents);

  const cages = store.get('cages').items
    .filter((c) => c.active)
    .slice()
    .sort((a, b) => (a.code === b.code ? a.id.localeCompare(b.id) : a.code.localeCompare(b.code)))
    .map((cage) => {
      let occupiedNights = 0;
      for (const o of orders) {
        if (o.cageId !== cage.id || o.status === S.CANCELLED) continue;
        const end = o.status === S.CHECKED_OUT && o.settlement ? o.settlement.actualCheckOutDate : o.checkOutDate;
        for (const d of days) {
          if (o.checkInDate <= d && d < end) occupiedNights += 1;
        }
      }
      return {
        cageId: cage.id, code: cage.code, type: cage.type, occupiedNights, daysInMonth,
        occupancyRatePct: Math.round((occupiedNights / daysInMonth) * 1000) / 10,
      };
    });

  return { month, settledCount: settled.length, revenueCents, baseCents, discountCents, extrasCents, cages };
}

function monthlyCsv(store, payload) {
  const rep = monthly(store, payload);
  const lines = ['cageCode,cageType,occupiedNights,daysInMonth,occupancyRatePct'];
  for (const c of rep.cages) {
    lines.push([c.code, c.type, c.occupiedNights, c.daysInMonth, c.occupancyRatePct.toFixed(1)].join(','));
  }
  return { month: rep.month, csv: lines.join('\n') + '\n' };
}

module.exports = { monthly, monthlyCsv };
