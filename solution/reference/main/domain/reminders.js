/* main/domain/reminders.js — 提醒（新模块 v3）：逾期未离店与疫苗 7 日内到期。 */
'use strict';

const C = require('../../shared/ipc-contract');
const { AppError, isValidDateStr, diffDays, isPlainObject } = require('./common');

const E = C.ERROR_CODES;
const S = C.ORDER_STATUS;

function listReminders(store, payload) {
  const p = isPlainObject(payload) ? payload : {};
  if (!isValidDateStr(p.today)) {
    throw new AppError(E.VALIDATION, 'today 须为合法日期（YYYY-MM-DD）', { field: 'today' });
  }
  const today = p.today;
  const pets = store.get('pets').items;
  const cages = store.get('cages').items;
  const overdue = store.get('orders').items
    .filter((o) => o.status === S.CHECKED_IN && today > o.checkOutDate)
    .map((o) => {
      const pet = pets.find((x) => x.id === o.petId);
      const cage = cages.find((x) => x.id === o.cageId);
      return {
        orderId: o.id,
        petName: pet ? pet.name : '',
        cageCode: cage ? cage.code : '',
        checkOutDate: o.checkOutDate,
        daysOverdue: diffDays(o.checkOutDate, today),
      };
    })
    .sort((a, b) => (b.daysOverdue - a.daysOverdue) || a.orderId.localeCompare(b.orderId));
  const vaccineDue = pets
    .filter((pet) => typeof pet.nextVaccineDate === 'string' && isValidDateStr(pet.nextVaccineDate))
    .map((pet) => ({ petId: pet.id, petName: pet.name, nextVaccineDate: pet.nextVaccineDate, daysLeft: diffDays(today, pet.nextVaccineDate) }))
    .filter((x) => x.daysLeft >= 0 && x.daysLeft <= 7)
    .sort((a, b) => (a.daysLeft - b.daysLeft) || a.petId.localeCompare(b.petId));
  return { today, overdue, vaccineDue, counts: { overdue: overdue.length, vaccineDue: vaccineDue.length } };
}

module.exports = { listReminders };
