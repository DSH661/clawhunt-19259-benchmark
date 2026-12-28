/* main/domain/pets.js — 宠物档案（既有模块）。 */
'use strict';

const C = require('../../shared/ipc-contract');
const {
  AppError, isValidDateStr, isPlainObject, requireString, optionalString, deepCopy, nowIso, pad,
} = require('./common');

const E = C.ERROR_CODES;

function normalizeWeight(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0.1 || v > 100) {
    throw new AppError(E.VALIDATION, 'weightKg 须为 0.1..100 的数字', { field: 'weightKg' });
  }
  return Math.round(v * 10) / 10;
}

function normalizePhone(v) {
  const s = requireString(v, 'ownerPhone', { min: 5, max: 20 });
  if (!/^[0-9+\-\s]+$/.test(s)) throw new AppError(E.VALIDATION, 'ownerPhone 仅允许数字/空格/+/-', { field: 'ownerPhone' });
  return s;
}

function normalizeVaccine(v) {
  if (v === undefined || v === null || v === '') return null;
  if (!isValidDateStr(v)) throw new AppError(E.VALIDATION, 'nextVaccineDate 须为合法日期（YYYY-MM-DD）或 null', { field: 'nextVaccineDate' });
  return v;
}

function normalizeSpecies(v) {
  if (typeof v !== 'string' || C.SPECIES.indexOf(v) === -1) {
    throw new AppError(E.VALIDATION, 'species 须为 dog/cat/other', { field: 'species' });
  }
  return v;
}

function buildFields(src, base) {
  const out = Object.assign({}, base);
  if (src.name !== undefined) out.name = requireString(src.name, 'name', { min: 1, max: 40 });
  if (src.species !== undefined) out.species = normalizeSpecies(src.species);
  if (src.breed !== undefined) out.breed = optionalString(src.breed, 'breed', { max: 40, fallback: '' });
  if (src.weightKg !== undefined) out.weightKg = normalizeWeight(src.weightKg);
  if (src.ownerName !== undefined) out.ownerName = requireString(src.ownerName, 'ownerName', { min: 1, max: 40 });
  if (src.ownerPhone !== undefined) out.ownerPhone = normalizePhone(src.ownerPhone);
  if (src.nextVaccineDate !== undefined) out.nextVaccineDate = normalizeVaccine(src.nextVaccineDate);
  if (src.notes !== undefined) out.notes = optionalString(src.notes, 'notes', { max: 200, fallback: '' });
  return out;
}

function listPets(store, payload) {
  const p = isPlainObject(payload) ? payload : {};
  const q = typeof p.query === 'string' ? p.query.trim().toLowerCase() : '';
  const items = store.get('pets').items
    .filter((pet) => {
      if (!q) return true;
      return [pet.name, pet.ownerName, pet.ownerPhone, pet.breed].some((s) => String(s || '').toLowerCase().indexOf(q) !== -1);
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  return { items: deepCopy(items) };
}

function createPet(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const fields = buildFields(payload, { breed: '', nextVaccineDate: null, notes: '' });
  for (const req of ['name', 'species', 'weightKg', 'ownerName', 'ownerPhone']) {
    if (fields[req] === undefined) throw new AppError(E.VALIDATION, `缺少字段 ${req}`, { field: req });
  }
  const data = store.get('pets');
  const seq = data.seq + 1;
  const now = nowIso();
  const pet = Object.assign({ id: 'PET-' + pad(seq, 4) }, fields, { createdAt: now, updatedAt: now });
  data.seq = seq;
  data.items.push(pet);
  store.save('pets', data);
  return { pet: deepCopy(pet) };
}

function updatePet(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const id = requireString(payload.id, 'id', { max: 40 });
  const data = store.get('pets');
  const pet = data.items.find((x) => x.id === id);
  if (!pet) throw new AppError(E.PET_NOT_FOUND, `宠物不存在: ${id}`);
  if (!isPlainObject(payload.patch)) throw new AppError(E.VALIDATION, 'patch 必须为对象');
  const allowed = ['name', 'species', 'breed', 'weightKg', 'ownerName', 'ownerPhone', 'nextVaccineDate', 'notes'];
  const src = {};
  for (const k of allowed) if (payload.patch[k] !== undefined) src[k] = payload.patch[k];
  const next = buildFields(src, pet);
  next.updatedAt = nowIso();
  Object.assign(pet, next);
  store.save('pets', data);
  return { pet: deepCopy(pet) };
}

function deletePet(store, payload) {
  if (!isPlainObject(payload)) throw new AppError(E.VALIDATION, 'payload 必须为对象');
  const id = requireString(payload.id, 'id', { max: 40 });
  const data = store.get('pets');
  const idx = data.items.findIndex((x) => x.id === id);
  if (idx === -1) throw new AppError(E.PET_NOT_FOUND, `宠物不存在: ${id}`);
  const orders = store.get('orders').items;
  if (orders.some((o) => o.petId === id)) {
    throw new AppError(E.PET_HAS_ORDERS, '该宠物存在关联寄养订单，不能删除');
  }
  data.items.splice(idx, 1);
  store.save('pets', data);
  return { id };
}

module.exports = { listPets, createPet, updatePet, deletePet };
