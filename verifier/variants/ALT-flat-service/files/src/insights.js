/* src/insights.js — ALT 实现：提醒（逾期/疫苗）/ 预约 CSV 批量导入 / 月统计报表（JSON + CSV）。
 * 与参考解（reminders/importCsv/reports 三模块）结构不同：单服务类 + 字符扫描式 CSV 列切分 + 日序区间交集算入住晚数。
 */
'use strict';

const C = require('../shared/ipc-contract');
const civil = require('./civil');
const {
  raise, isPlain, clone, nowIso, E,
} = require('./errors');
const { occupiedRange, rangesOverlap } = require('./booking');

const STATUS = C.ORDER_STATUS;
/* 说明：isPlain 来自 errors；日期校验统一用 civil.isDate。 */
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function pad(n, width) {
  return String(n).padStart(width, '0');
}

/* 逐字符扫描一行，按 ',' 切列并 trim（等价于 split(',').map(trim)，但不用正则/数组分隔）。

 * 返回列数组。 */
function scanCsvCells(line) {
  const cells = [];
  let start = 0;
  for (let i = 0; i <= line.length; i += 1) {
    if (i === line.length || line.charAt(i) === ',') {
      cells.push(line.slice(start, i).trim());
      start = i + 1;
    }
  }
  return cells;
}

class InsightService {
  constructor(repo) {
    this.repo = repo;
  }

  /* ---------------- 提醒 ---------------- */
  listReminders(payload) {
    const p = isPlain(payload) ? payload : {};
    if (!civil.isDate(p.today)) raise(E.VALIDATION, 'today 须为合法日期（YYYY-MM-DD）', { field: 'today' });
    const today = p.today;
    const pets = this.repo.read('pets').items;
    const cages = this.repo.read('cages').items;
    const overdue = this.repo.read('orders').items
      .filter((o) => o.status === STATUS.CHECKED_IN && today > o.checkOutDate)
      .map((o) => {
        const pet = pets.find((x) => x.id === o.petId);
        const cage = cages.find((x) => x.id === o.cageId);
        return {
          orderId: o.id, petName: pet ? pet.name : '', cageCode: cage ? cage.code : '',
          checkOutDate: o.checkOutDate, daysOverdue: civil.diffDays(o.checkOutDate, today),
        };
      })
      .sort((a, b) => (b.daysOverdue - a.daysOverdue) || a.orderId.localeCompare(b.orderId));
    const vaccineDue = pets
      .filter((pet) => typeof pet.nextVaccineDate === 'string' && civil.isDate(pet.nextVaccineDate))
      .map((pet) => ({
        petId: pet.id, petName: pet.name, nextVaccineDate: pet.nextVaccineDate,
        daysLeft: civil.diffDays(today, pet.nextVaccineDate),
      }))
      .filter((x) => x.daysLeft >= 0 && x.daysLeft <= 7)
      .sort((a, b) => (a.daysLeft - b.daysLeft) || a.petId.localeCompare(b.petId));
    return { today, overdue, vaccineDue, counts: { overdue: overdue.length, vaccineDue: vaccineDue.length } };
  }

  /* ---------------- 预约 CSV 批量导入 ---------------- */
  importOrdersCsv(payload) {
    if (!isPlain(payload) || typeof payload.csvText !== 'string') {
      raise(E.VALIDATION, 'csvText 必须为字符串', { field: 'csvText' });
    }
    let text = payload.csvText;
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const lines = text.split(/\r?\n/);
    const header = (lines[0] || '').trim();
    if (header !== C.IMPORT_CSV_HEADER_LINE) {
      raise(E.IMPORT_BAD_HEADER, 'CSV 表头必须为 ' + C.IMPORT_CSV_HEADER_LINE,
        { expected: C.IMPORT_CSV_HEADER_LINE, got: header });
    }
    const petMap = this.repo.read('pets').items;
    const cageMap = this.repo.read('cages').items;
    const orders = this.repo.read('orders');
    const errors = [];
    const created = [];
    const accepted = [];
    let success = 0;

    const reject = (row, code, message) => errors.push({ row, code, message: message || code });

    for (let idx = 1; idx < lines.length; idx += 1) {
      const raw = lines[idx];
      if (raw.trim() === '') continue;
      const rowNo = idx + 1;
      const cells = scanCsvCells(raw);
      if (cells.length !== 5) {
        reject(rowNo, E.IMPORT_BAD_ROW, '列数应为 5，实际 ' + cells.length);
        continue;
      }
      const petName = cells[0];
      const ownerPhone = cells[1];
      const cageCode = cells[2];
      const checkInDate = cells[3];
      const checkOutDate = cells[4];
      const pet = petMap.find((x) => x.name === petName && x.ownerPhone === ownerPhone);
      if (!pet) { reject(rowNo, E.PET_NOT_FOUND, '宠物不存在: ' + petName + '/' + ownerPhone); continue; }
      const cage = cageMap.find((x) => x.code === cageCode);
      if (!cage) { reject(rowNo, E.CAGE_NOT_FOUND, '笼位不存在: ' + cageCode); continue; }
      if (!cage.active) { reject(rowNo, E.CAGE_INACTIVE, '笼位已停用: ' + cageCode); continue; }
      if (!civil.isDate(checkInDate) || !civil.isDate(checkOutDate)) {
        reject(rowNo, E.INVALID_DATE, '日期非法: ' + checkInDate + '~' + checkOutDate);
        continue;
      }
      if (!(checkOutDate > checkInDate)) {
        reject(rowNo, E.INVALID_RANGE, '离店日期必须晚于入住日期: ' + checkInDate + '~' + checkOutDate);
        continue;
      }
      let conflict = null;
      for (const o of orders.items.concat(accepted)) {
        const span = occupiedRange(o);
        if (!span) continue;
        if (o.cageId === cage.id && rangesOverlap(checkInDate, checkOutDate, span[0], span[1])) {
          conflict = { code: E.CAGE_BOOKED, message: '笼位 ' + cageCode + ' 已被 ' + o.id + ' 占用' };
          break;
        }
        if (o.petId === pet.id && rangesOverlap(checkInDate, checkOutDate, span[0], span[1])) {
          conflict = { code: E.PET_BOOKED, message: '宠物 ' + petName + ' 已被 ' + o.id + ' 占用' };
          break;
        }
      }
      if (conflict) { reject(rowNo, conflict.code, conflict.message); continue; }
      const seq = orders.seq + 1;
      const now = nowIso();
      const order = {
        id: 'ORD-' + pad(seq, 4), petId: pet.id, cageId: cage.id, checkInDate, checkOutDate,
        status: STATUS.RESERVED, dailyRateCents: cage.dailyRateCents,
        nights: civil.diffDays(checkInDate, checkOutDate), createdAt: now, updatedAt: now,
      };
      orders.seq = seq;
      orders.items.push(order);
      accepted.push(order);
      created.push(order.id);
      success += 1;
    }
    if (success > 0) this.repo.write('orders', orders);
    return {
      success, failed: errors.length, created, errors,
      summary: '成功 ' + success + ' 行，失败 ' + errors.length + ' 行',
    };
  }

  /* ---------------- 月统计报表 ---------------- */
  monthly(payload) {
    const p = isPlain(payload) ? payload : {};
    if (typeof p.month !== 'string' || !MONTH_PATTERN.test(p.month)) {
      raise(E.VALIDATION, 'month 须为 YYYY-MM 格式', { field: 'month' });
    }
    const month = p.month;
    const year = Number(month.slice(0, 4));
    const mon = Number(month.slice(5, 7));
    const daysInMonth = civil.monthLength(year, mon);
    const monthStart = civil.monthFirstDays(year, mon);
    const monthEnd = monthStart + daysInMonth;
    const orders = this.repo.read('orders').items;
    const settled = orders.filter((o) => o.status === STATUS.CHECKED_OUT && o.settlement
      && String(o.settlement.actualCheckOutDate).slice(0, 7) === month);
    let revenueCents = 0;
    let baseCents = 0;
    let discountCents = 0;
    let extrasCents = 0;
    for (const o of settled) {
      revenueCents += o.settlement.totalCents;
      baseCents += o.settlement.baseCents;
      discountCents += o.settlement.discountCents;
      extrasCents += o.settlement.extrasTotalCents;
    }
    const cages = this.repo.read('cages').items
      .filter((c) => c.active)
      .slice()
      .sort((a, b) => (a.code === b.code ? a.id.localeCompare(b.id) : a.code.localeCompare(b.code)))
      .map((cage) => {
        let occupiedNights = 0;
        for (const o of orders) {
          if (o.cageId !== cage.id || o.status === STATUS.CANCELLED) continue;
          const end = o.status === STATUS.CHECKED_OUT && o.settlement
            ? o.settlement.actualCheckOutDate : o.checkOutDate;
          if (!civil.isDate(o.checkInDate) || !civil.isDate(end)) continue;
          const span = civil.intersectDays(civil.toDays(o.checkInDate), civil.toDays(end), monthStart, monthEnd);
          occupiedNights += span;
        }
        return {
          cageId: cage.id, code: cage.code, type: cage.type, occupiedNights, daysInMonth,
          occupancyRatePct: Math.round((occupiedNights / daysInMonth) * 1000) / 10,
        };
      });
    return { month, settledCount: settled.length, revenueCents, baseCents, discountCents, extrasCents, cages };
  }

  monthlyCsv(payload) {
    const rep = this.monthly(payload);
    const rows = ['cageCode,cageType,occupiedNights,daysInMonth,occupancyRatePct'];
    for (const c of rep.cages) {
      rows.push([c.code, c.type, c.occupiedNights, c.daysInMonth, c.occupancyRatePct.toFixed(1)].join(','));
    }
    return { month: rep.month, csv: rows.join('\n') + '\n' };
  }
}

module.exports = { InsightService, scanCsvCells };
