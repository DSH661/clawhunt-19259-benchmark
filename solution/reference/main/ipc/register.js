/* main/ipc/register.js — IPC 注册表（reference 完整版：既有 12 通道 + 新模块 12 通道）。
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
    [CH.CAGES_SET_CLEANING]: (p) => cages.setCleaning(store, p),
    [CH.ORDERS_CHECK_IN]: (p) => orders.checkInOrder(store, p),
    [CH.CARE_LIST]: (p) => care.listCare(store, p),
    [CH.CARE_UPSERT]: (p) => care.upsertCare(store, p),
    [CH.CARE_DELETE]: (p) => care.deleteCare(store, p),
    [CH.BOARD_OCCUPANCY]: (p) => board.occupancy(store, p),
    // ---- 新模块 v2 ----
    [CH.ORDERS_PREVIEW_SETTLEMENT]: (p) => billing.previewSettlement(store, p),
    [CH.ORDERS_SETTLE]: (p) => billing.settleOrder(store, p),
    // ---- 新模块 v3 ----
    [CH.REMINDERS_LIST]: (p) => reminders.listReminders(store, p),
    [CH.ORDERS_IMPORT_CSV]: (p) => importCsv.importOrdersCsv(store, p),
    [CH.REPORTS_MONTHLY]: (p) => reports.monthly(store, p),
    [CH.REPORTS_MONTHLY_CSV]: (p) => reports.monthlyCsv(store, p),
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
