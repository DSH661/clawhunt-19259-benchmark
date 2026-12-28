/* src/records.js — ALT 实现：宠物档案 / 笼位管理 / 总览计数（类式服务；与参考解函数式模块划分不同）。
 * 全部通道复用既有 12 通道的对外行为：id 序列、校验顺序、错误码与参考解一致。
 */
'use strict';

const C = require('../shared/ipc-contract');
const civil = require('./civil');
const {
  raise, isPlain, needObject, needText, textOr, needBool, clone, nowIso, E,
} = require('./errors');

const SPECIES = C.SPECIES;
const CAGE_TYPES = C.CAGE_TYPES;
const STATUS = C.ORDER_STATUS;

function pad(n, width) {
  return String(n).padStart(width, '0');
}

function normalizeSpecies(value) {
  if (typeof value !== 'string' || SPECIES.indexOf(value) === -1) {
    raise(E.VALIDATION, 'species 须为 dog/cat/other', { field: 'species' });
  }
  return value;
}

function normalizePetWeight(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.1 || value > 100) {
    raise(E.VALIDATION, 'weightKg 须为 0.1..100 的数字', { field: 'weightKg' });
  }
  return Math.round(value * 10) / 10;
}

function normalizePhone(value) {
  const s = needText(value, 'ownerPhone', { min: 5, max: 20 });
  if (!/^[0-9+\-\s]+$/.test(s)) raise(E.VALIDATION, 'ownerPhone 仅允许数字/空格/+/-', { field: 'ownerPhone' });
  return s;
}

function normalizeVaccine(value) {
  if (value === undefined || value === null || value === '') return null;
  if (!civil.isDate(value)) raise(E.VALIDATION, 'nextVaccineDate 须为合法日期（YYYY-MM-DD）或 null', { field: 'nextVaccineDate' });
  return value;
}

const PET_FIELD_RULES = {
  name: (v) => needText(v, 'name', { min: 1, max: 40 }),
  species: normalizeSpecies,
  breed: (v) => textOr(v, 'breed', { max: 40, fallback: '' }),
  weightKg: normalizePetWeight,
  ownerName: (v) => needText(v, 'ownerName', { min: 1, max: 40 }),
  ownerPhone: normalizePhone,
  nextVaccineDate: normalizeVaccine,
  notes: (v) => textOr(v, 'notes', { max: 200, fallback: '' }),
};
const PET_FIELD_ORDER = ['name', 'species', 'breed', 'weightKg', 'ownerName', 'ownerPhone', 'nextVaccineDate', 'notes'];

function buildPetFields(src, base) {
  const out = Object.assign({}, base);
  for (const key of PET_FIELD_ORDER) {
    if (src[key] !== undefined) out[key] = PET_FIELD_RULES[key](src[key]);
  }
  return out;
}

function normalizeCageType(value) {
  if (typeof value !== 'string' || CAGE_TYPES.indexOf(value) === -1) {
    raise(E.VALIDATION, 'type 须为 标准间/豪华间/猫别墅 之一', { field: 'type' });
  }
  return value;
}

function normalizeRate(value) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1000000) {
    raise(E.VALIDATION, 'dailyRateCents 须为 0..1000000 的整数（分）', { field: 'dailyRateCents' });
  }
  return value;
}

function byId(a, b) {
  return a.id.localeCompare(b.id);
}

function byCodeThenId(a, b) {
  return a.code === b.code ? a.id.localeCompare(b.id) : a.code.localeCompare(b.code);
}

class RecordService {
  constructor(repo) {
    this.repo = repo;
  }

  /* ---------------- 总览 ---------------- */
  dashboardSummary() {
    const pets = this.repo.read('pets').items;
    const cages = this.repo.read('cages').items;
    const orders = this.repo.read('orders').items;
    let reservedCount = 0;
    let checkedInCount = 0;
    for (const o of orders) {
      if (o.status === STATUS.RESERVED) reservedCount += 1;
      else if (o.status === STATUS.CHECKED_IN) checkedInCount += 1;
    }
    return {
      petCount: pets.length,
      cageCount: cages.length,
      activeCageCount: cages.filter((c) => c.active).length,
      orderCount: orders.length,
      reservedCount,
      checkedInCount,
    };
  }

  /* ---------------- 宠物档案 ---------------- */
  listPets(payload) {
    const p = isPlain(payload) ? payload : {};
    const q = typeof p.query === 'string' ? p.query.trim().toLowerCase() : '';
    const pets = this.repo.read('pets').items;
    const matched = q
      ? pets.filter((pet) => [pet.name, pet.ownerName, pet.ownerPhone, pet.breed]
        .some((field) => String(field || '').toLowerCase().indexOf(q) !== -1))
      : pets.slice();
    return { items: clone(matched.sort(byId)) };
  }

  createPet(payload) {
    needObject(payload);
    const fields = buildPetFields(payload, { breed: '', nextVaccineDate: null, notes: '' });
    for (const key of ['name', 'species', 'weightKg', 'ownerName', 'ownerPhone']) {
      if (fields[key] === undefined) raise(E.VALIDATION, '缺少字段 ' + key, { field: key });
    }
    const data = this.repo.read('pets');
    const seq = data.seq + 1;
    const now = nowIso();
    const pet = Object.assign({ id: 'PET-' + pad(seq, 4) }, fields, { createdAt: now, updatedAt: now });
    data.seq = seq;
    data.items.push(pet);
    this.repo.write('pets', data);
    return { pet: clone(pet) };
  }

  updatePet(payload) {
    needObject(payload);
    const id = needText(payload.id, 'id', { max: 40 });
    const data = this.repo.read('pets');
    const pet = data.items.find((x) => x.id === id);
    if (!pet) raise(E.PET_NOT_FOUND, '宠物不存在: ' + id);
    if (!isPlain(payload.patch)) raise(E.VALIDATION, 'patch 必须为对象');
    const src = {};
    for (const key of PET_FIELD_ORDER) {
      if (payload.patch[key] !== undefined) src[key] = payload.patch[key];
    }
    const next = buildPetFields(src, pet);
    next.updatedAt = nowIso();
    Object.assign(pet, next);
    this.repo.write('pets', data);
    return { pet: clone(pet) };
  }

  deletePet(payload) {
    needObject(payload);
    const id = needText(payload.id, 'id', { max: 40 });
    const data = this.repo.read('pets');
    const idx = data.items.findIndex((x) => x.id === id);
    if (idx === -1) raise(E.PET_NOT_FOUND, '宠物不存在: ' + id);
    const referenced = this.repo.read('orders').items.some((o) => o.petId === id);
    if (referenced) raise(E.PET_HAS_ORDERS, '该宠物存在关联寄养订单，不能删除');
    data.items.splice(idx, 1);
    this.repo.write('pets', data);
    return { id };
  }

  /* ---------------- 笼位管理 ---------------- */
  listCages() {
    const items = this.repo.read('cages').items.slice().sort(byCodeThenId);
    return { items: clone(items) };
  }

  createCage(payload) {
    needObject(payload);
    const code = needText(payload.code, 'code', { min: 1, max: 12 });
    const type = normalizeCageType(payload.type);
    const dailyRateCents = normalizeRate(payload.dailyRateCents);
    const notes = textOr(payload.notes, 'notes', { max: 200, fallback: '' });
    const data = this.repo.read('cages');
    if (data.items.some((c) => c.code === code)) raise(E.CAGE_CODE_DUPLICATE, '笼位编号重复: ' + code);
    const seq = data.seq + 1;
    const now = nowIso();
    const cage = {
      id: 'CAGE-' + pad(seq, 3), code, type, dailyRateCents, active: true, cleaningOn: null, notes,
      createdAt: now, updatedAt: now,
    };
    data.seq = seq;
    data.items.push(cage);
    this.repo.write('cages', data);
    return { cage: clone(cage) };
  }

  updateCage(payload) {
    needObject(payload);
    const id = needText(payload.id, 'id', { max: 40 });
    const data = this.repo.read('cages');
    const cage = data.items.find((x) => x.id === id);
    if (!cage) raise(E.CAGE_NOT_FOUND, '笼位不存在: ' + id);
    if (!isPlain(payload.patch)) raise(E.VALIDATION, 'patch 必须为对象');
    const patch = payload.patch;
    const next = {};
    if (patch.type !== undefined) next.type = normalizeCageType(patch.type);
    if (patch.dailyRateCents !== undefined) next.dailyRateCents = normalizeRate(patch.dailyRateCents);
    if (patch.active !== undefined) next.active = needBool(patch.active, 'active');
    if (patch.notes !== undefined) next.notes = textOr(patch.notes, 'notes', { max: 200, fallback: '' });
    Object.assign(cage, next, { updatedAt: nowIso() });
    this.repo.write('cages', data);
    return { cage: clone(cage) };
  }

  deleteCage(payload) {
    needObject(payload);
    const id = needText(payload.id, 'id', { max: 40 });
    const data = this.repo.read('cages');
    const idx = data.items.findIndex((x) => x.id === id);
    if (idx === -1) raise(E.CAGE_NOT_FOUND, '笼位不存在: ' + id);
    const inUse = this.repo.read('orders').items.some((o) => o.cageId === id && o.status !== STATUS.CANCELLED);
    if (inUse) raise(E.CAGE_IN_USE, '该笼位存在未取消的寄养订单，不能删除');
    data.items.splice(idx, 1);
    this.repo.write('cages', data);
    return { id };
  }

  setCleaning(payload) {
    needObject(payload);
    const cageId = needText(payload.cageId, 'cageId', { max: 40 });
    const date = payload.date === undefined ? null : payload.date;
    if (date !== null && !civil.isDate(date)) {
      raise(E.VALIDATION, 'date 须为合法日期（YYYY-MM-DD）或 null', { field: 'date' });
    }
    const data = this.repo.read('cages');
    const cage = data.items.find((x) => x.id === cageId);
    if (!cage) raise(E.CAGE_NOT_FOUND, '笼位不存在: ' + cageId);
    cage.cleaningOn = date;
    cage.updatedAt = nowIso();
    this.repo.write('cages', data);
    return { cage: clone(cage) };
  }
}

module.exports = { RecordService, buildPetFields, byId, byCodeThenId };
