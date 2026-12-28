/* main/domain/summary.js — 总览计数（既有模块）。 */
'use strict';

const C = require('../../shared/ipc-contract');
const S = C.ORDER_STATUS;

function dashboardSummary(store) {
  const pets = store.get('pets').items;
  const cages = store.get('cages').items;
  const orders = store.get('orders').items;
  return {
    petCount: pets.length,
    cageCount: cages.length,
    activeCageCount: cages.filter((c) => c.active).length,
    orderCount: orders.length,
    reservedCount: orders.filter((o) => o.status === S.RESERVED).length,
    checkedInCount: orders.filter((o) => o.status === S.CHECKED_IN).length,
  };
}

module.exports = { dashboardSummary };
