/* src/ipc.js — ALT 实现：通道 → 服务方法映射表（Map）+ 统一信封包装 + ipcMain.handle 注册。 */
'use strict';

const { ipcMain } = require('electron');
const C = require('../shared/ipc-contract');

const CH = C.CHANNELS;

function createChannelTable(services) {
  const { records, booking, settlement, insights } = services;
  const bind = (receiver, method) => (payload) => receiver[method](payload);
  const table = new Map();
  // 既有 12 通道
  table.set(CH.DASHBOARD_SUMMARY, () => records.dashboardSummary());
  table.set(CH.PETS_LIST, bind(records, 'listPets'));
  table.set(CH.PETS_CREATE, bind(records, 'createPet'));
  table.set(CH.PETS_UPDATE, bind(records, 'updatePet'));
  table.set(CH.PETS_DELETE, bind(records, 'deletePet'));
  table.set(CH.CAGES_LIST, () => records.listCages());
  table.set(CH.CAGES_CREATE, bind(records, 'createCage'));
  table.set(CH.CAGES_UPDATE, bind(records, 'updateCage'));
  table.set(CH.CAGES_DELETE, bind(records, 'deleteCage'));
  table.set(CH.ORDERS_LIST, bind(booking, 'listOrders'));
  table.set(CH.ORDERS_CREATE, bind(booking, 'createOrder'));
  table.set(CH.ORDERS_CANCEL, bind(booking, 'cancelOrder'));
  // 新模块 v1：入住 / 照护 / 看板
  table.set(CH.CAGES_SET_CLEANING, bind(records, 'setCleaning'));
  table.set(CH.ORDERS_CHECK_IN, bind(booking, 'checkInOrder'));
  table.set(CH.CARE_LIST, bind(booking, 'listCare'));
  table.set(CH.CARE_UPSERT, bind(booking, 'upsertCare'));
  table.set(CH.CARE_DELETE, bind(booking, 'deleteCare'));
  table.set(CH.BOARD_OCCUPANCY, bind(booking, 'boardOccupancy'));
  // 新模块 v2：离店结算
  table.set(CH.ORDERS_PREVIEW_SETTLEMENT, bind(settlement, 'previewSettlement'));
  table.set(CH.ORDERS_SETTLE, bind(settlement, 'settleOrder'));
  // 新模块 v3：提醒 / CSV 导入 / 月报表
  table.set(CH.REMINDERS_LIST, bind(insights, 'listReminders'));
  table.set(CH.ORDERS_IMPORT_CSV, bind(insights, 'importOrdersCsv'));
  table.set(CH.REPORTS_MONTHLY, bind(insights, 'monthly'));
  table.set(CH.REPORTS_MONTHLY_CSV, bind(insights, 'monthlyCsv'));
  return table;
}

function registerIpc({ services }) {
  const table = createChannelTable(services);
  for (const [channel, handler] of table) {
    ipcMain.handle(channel, async (_event, payload) => {
      try {
        return C.ok(handler(payload));
      } catch (err) {
        if (err && err.code) return C.fail(err.code, err.message, err.details);
        return C.fail(C.ERROR_CODES.INTERNAL, String((err && err.message) || err));
      }
    });
  }
  return { channels: Array.from(table.keys()), table };
}

module.exports = { registerIpc, createChannelTable };
