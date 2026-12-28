/* main/domain/board.js — 笼位占用看板（新模块 v1）。 */
'use strict';

const C = require('../../shared/ipc-contract');
const { AppError, requireDate, isPlainObject } = require('./common');

const E = C.ERROR_CODES;
const S = C.ORDER_STATUS;

function occupancy(store, payload) {
  const p = isPlainObject(payload) ? payload : {};
  requireDate(p.date, 'date');
  const date = p.date;
  const pets = store.get('pets').items;
  const cages = store.get('cages').items.slice().sort((a, b) => (a.code === b.code ? a.id.localeCompare(b.id) : a.code.localeCompare(b.code)));
  const orders = store.get('orders').items;
  let occupied = 0, cleaning = 0, free = 0;
  const rows = cages.map((cage) => {
    const covering = orders
      .filter((o) => o.cageId === cage.id && (o.status === S.RESERVED || o.status === S.CHECKED_IN) && o.checkInDate <= date && date < o.checkOutDate)
      .sort((a, b) => a.id.localeCompare(b.id))[0] || null;
    const isCleaning = cage.cleaningOn === date;
    let status;
    if (covering) { status = 'occupied'; occupied += 1; }
    else if (isCleaning) { status = 'cleaning'; cleaning += 1; }
    else { status = 'free'; free += 1; }
    const pet = covering ? pets.find((x) => x.id === covering.petId) : null;
    return {
      cageId: cage.id, code: cage.code, type: cage.type, active: cage.active,
      status, orderId: covering ? covering.id : null, petName: pet ? pet.name : null, cleaning: isCleaning,
    };
  });
  const total = cages.filter((c) => c.active).length;
  const occupancyRatePct = total ? Math.round((occupied / total) * 1000) / 10 : 0;
  return { date, cages: rows, counts: { occupied, cleaning, free, total }, occupancyRatePct };
}

module.exports = { occupancy };
