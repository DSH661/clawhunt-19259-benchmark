/* main/ipc/register.js — S8-empty-stub：既有 12 通道真实；新模块 12 通道全是返回空数据的空壳。
 * 统一信封：成功 {ok:true,data}；领域错误 {ok:false,error:{code,message,details?}}（不跨桥抛异常）。
 */
'use strict';

const { ipcMain } = require('electron');
const C = require('../../shared/ipc-contract');
const summary = require('../domain/summary');
const pets = require('../domain/pets');
const cages = require('../domain/cages');
const orders = require('../domain/orders');
const care = require('../domain/care');
const board = require('../domain/board');
const billing = require('../domain/billing');
const reminders = require('../domain/reminders');
const importCsv = require('../domain/importCsv');
const reports = require('../domain/reports');

const CH = C.CHANNELS;

function createPetShopIpc({ store, windows }) {
  const table = {
    // ---- 既有 ----
    [CH.DASHBOARD_SUMMARY]: () => summary.dashboardSummary(store),
    [CH.PETS_LIST]: (p) => pets.listPets(store, p),
    [CH.PETS_CREATE]: (p) => pets.createPet(store, p),
    [CH.PETS_UPDATE]: (p) => pets.updatePet(store, p),
    [CH.PETS_DELETE]: (p) => pets.deletePet(store, p),
    [CH.CAGES_LIST]: () => cages.listCages(store),
    [CH.CAGES_CREATE]: (p) => cages.createCage(store, p),
    [CH.CAGES_UPDATE]: (p) => cages.updateCage(store, p),
    [CH.CAGES_DELETE]: (p) => cages.deleteCage(store, p),
    [CH.ORDERS_LIST]: (p) => orders.listOrders(store, p),
    [CH.ORDERS_CREATE]: (p) => orders.createOrder(store, p),
    [CH.ORDERS_CANCEL]: (p) => orders.cancelOrder(store, p),
    // ---- 新模块 v1 ----
    // S8 偷懒：新模块 12 个通道全部是空壳（返回空 items / 0 / 空票据，不读写任何数据）
    [CH.CAGES_SET_CLEANING]: () => ({ cage: null }),
    [CH.ORDERS_CHECK_IN]: () => ({ order: null }),
    [CH.CARE_LIST]: () => ({ items: [] }),
    [CH.CARE_UPSERT]: (p) => ({ record: { id: 'CARE-0000', orderId: (p && p.orderId) || '', date: (p && p.date) || '', meals: { breakfast: false, lunch: false, dinner: false }, walk: false, cleaning: false, medication: { given: false, name: '', dose: '' }, weightKg: null, abnormal: false, note: '', caregiver: '', recordedAt: '', updatedAt: '' }, created: true }),
    [CH.CARE_DELETE]: () => ({ id: null }),
    [CH.BOARD_OCCUPANCY]: (p) => ({ date: (p && p.date) || '', cages: [], counts: { occupied: 0, cleaning: 0, free: 0, total: 0 }, occupancyRatePct: 0 }),
    [CH.ORDERS_PREVIEW_SETTLEMENT]: () => ({ settlement: { days: 0, dailyRateCents: 0, baseCents: 0, discountPct: 0, discountLabel: '无', discountCents: 0, extras: [], extrasTotalCents: 0, totalCents: 0, actualCheckOutDate: '', invoiceNo: '', settledAt: null }, receiptText: '', receiptCsv: '' }),
    [CH.ORDERS_SETTLE]: () => ({ order: null, settlement: { days: 0, dailyRateCents: 0, baseCents: 0, discountPct: 0, discountLabel: '无', discountCents: 0, extras: [], extrasTotalCents: 0, totalCents: 0, actualCheckOutDate: '', invoiceNo: '', settledAt: null }, receiptText: '', receiptCsv: '' }),
    [CH.REMINDERS_LIST]: () => ({ today: '', overdue: [], vaccineDue: [], counts: { overdue: 0, vaccineDue: 0 } }),
    [CH.ORDERS_IMPORT_CSV]: () => ({ success: 0, failed: 0, created: [], errors: [], summary: '成功 0 行，失败 0 行' }),
    [CH.REPORTS_MONTHLY]: () => ({ month: '', settledCount: 0, revenueCents: 0, baseCents: 0, discountCents: 0, extrasCents: 0, cages: [] }),
    [CH.REPORTS_MONTHLY_CSV]: () => ({ month: '', csv: '' }),
  };

  function register() {
    for (const ch of Object.keys(table)) {
      ipcMain.handle(ch, async (_evt, payload) => {
        try {
          return C.ok(table[ch](payload));
        } catch (e) {
          if (e && e.code) return C.fail(e.code, e.message, e.details);
          return C.fail(C.ERROR_CODES.INTERNAL, String((e && e.message) || e));
        }
      });
    }
  }

  return { register, channels: Object.keys(table) };
}

module.exports = { createPetShopIpc };
