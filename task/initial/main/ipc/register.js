/* main/ipc/register.js — IPC 注册表（initial：既有 12 通道；新模块 12 通道尚未注册 handler，preload 会返回 NOT_IMPLEMENTED）。 */
'use strict';

const { ipcMain } = require('electron');
const C = require('../../shared/ipc-contract');
const summary = require('../domain/summary');
const pets = require('../domain/pets');
const cages = require('../domain/cages');
const orders = require('../domain/orders');

const CH = C.CHANNELS;

function createPetShopIpc({ store, windows }) {
  const table = {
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
