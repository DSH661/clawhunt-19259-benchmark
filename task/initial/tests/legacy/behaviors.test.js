/* tests/legacy/behaviors.test.js — 20 项既有行为测试（L01–L20，initial 与 reference 都必须全过；verifier 冻结字节比对）。
 * 只使用既有对外契约（pets/cages/orders/dashboard 通道 + 既有 DOM 视图），不触碰待开发新模块。
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { boot, flush } = require('../harness/boot.cjs');

function tmpDir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'petshop-test-' + tag + '-'));
}

async function waitFor(fn, timeoutMs = 1500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { const v = fn(); if (v) return v; } catch (e) { /* keep waiting */ }
    await flush(15);
  }
  return fn();
}

async function withApp(fn, opts) {
  const app = await boot(opts || {});
  try { await fn(app); } finally { await app.close(); }
}

async function addPet(app, over) {
  const res = await app.invoke('pets:create', Object.assign({
    name: '豆豆', species: 'dog', breed: '柯基', weightKg: 8.5,
    ownerName: '王女士', ownerPhone: '13800000001', nextVaccineDate: '2026-05-01',
  }, over || {}));
  assert.equal(res.ok, true, JSON.stringify(res));
  return res.data.pet;
}
async function addCage(app, over) {
  const res = await app.invoke('cages:create', Object.assign({ code: 'A-01', type: '标准间', dailyRateCents: 8800 }, over || {}));
  assert.equal(res.ok, true, JSON.stringify(res));
  return res.data.cage;
}
async function addOrder(app, petId, cageId, checkInDate, checkOutDate) {
  const res = await app.invoke('orders:create', { petId, cageId, checkInDate, checkOutDate });
  assert.equal(res.ok, true, JSON.stringify(res));
  return res.data.order;
}

/* L01 */
test('L01 pets:create 创建宠物返回 PET-0001、补默认值并落盘 pets.json', async () => {
  await withApp(async (app) => {
    const r = await app.invoke('pets:create', { name: '豆豆', species: 'dog', breed: '柯基', weightKg: 8.5, ownerName: '王女士', ownerPhone: '13800000001', nextVaccineDate: '2026-05-01' });
    assert.equal(r.ok, true);
    assert.equal(r.data.pet.id, 'PET-0001');
    assert.equal(r.data.pet.name, '豆豆');
    assert.equal(r.data.pet.breed, '柯基');
    assert.equal(r.data.pet.notes, '');
    assert.equal(typeof r.data.pet.createdAt, 'string');
    const r2 = await app.invoke('pets:create', { name: '咪咪', species: 'cat', weightKg: 4.2, ownerName: '李先生', ownerPhone: '13800000002' });
    assert.equal(r2.ok, true);
    assert.equal(r2.data.pet.id, 'PET-0002');
    assert.equal(r2.data.pet.breed, '');
    assert.equal(r2.data.pet.nextVaccineDate, null);
    const disk = app.readData('pets');
    assert.equal(disk.schemaVersion, 2);
    assert.equal(disk.seq, 2);
    assert.equal(disk.items.length, 2);
    assert.equal(disk.items[0].id, 'PET-0001');
  });
});

/* L02 */
test('L02 pets:list 按 id 升序并支持 query 过滤（名字/主人/电话/品种）', async () => {
  await withApp(async (app) => {
    await addPet(app, { name: '豆豆', breed: '柯基', ownerName: '王女士', ownerPhone: '13800000001' });
    await addPet(app, { name: '咪咪', species: 'cat', breed: '英短', ownerName: '李先生', ownerPhone: '13800000002' });
    await addPet(app, { name: '旺财', breed: '柴犬', ownerName: '张先生', ownerPhone: '13800000003' });
    const all = await app.invoke('pets:list', {});
    assert.deepEqual(all.data.items.map((p) => p.id), ['PET-0001', 'PET-0002', 'PET-0003']);
    const byBreed = await app.invoke('pets:list', { query: '柯基' });
    assert.deepEqual(byBreed.data.items.map((p) => p.name), ['豆豆']);
    const byPhone = await app.invoke('pets:list', { query: '13800000002' });
    assert.deepEqual(byPhone.data.items.map((p) => p.name), ['咪咪']);
    const byOwner = await app.invoke('pets:list', { query: '张' });
    assert.deepEqual(byOwner.data.items.map((p) => p.name), ['旺财']);
    const none = await app.invoke('pets:list', { query: '不存在的关键字' });
    assert.equal(none.data.items.length, 0);
  });
});

/* L03 */
test('L03 pets:update 更新字段并保留 id/createdAt/species', async () => {
  await withApp(async (app) => {
    const pet = await addPet(app);
    const r = await app.invoke('pets:update', { id: pet.id, patch: { name: '豆豆二世', weightKg: 9.1, notes: '已绝育' } });
    assert.equal(r.ok, true);
    assert.equal(r.data.pet.id, 'PET-0001');
    assert.equal(r.data.pet.name, '豆豆二世');
    assert.equal(r.data.pet.weightKg, 9.1);
    assert.equal(r.data.pet.notes, '已绝育');
    assert.equal(r.data.pet.species, 'dog');
    assert.equal(r.data.pet.createdAt, pet.createdAt);
    const bad = await app.invoke('pets:update', { id: 'PET-9999', patch: { name: 'x' } });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, 'PET_NOT_FOUND');
  });
});

/* L04 */
test('L04 pets:delete 删除未引用宠物；存在关联订单（含已取消）时返回 PET_HAS_ORDERS', async () => {
  await withApp(async (app) => {
    const p1 = await addPet(app, { name: '自由身' });
    const del1 = await app.invoke('pets:delete', { id: p1.id });
    assert.equal(del1.ok, true);
    const delAgain = await app.invoke('pets:delete', { id: p1.id });
    assert.equal(delAgain.error.code, 'PET_NOT_FOUND');
    const p2 = await addPet(app, { name: '有订单' });
    const c1 = await addCage(app);
    const o = await addOrder(app, p2.id, c1.id, '2026-03-01', '2026-03-05');
    const del2 = await app.invoke('pets:delete', { id: p2.id });
    assert.equal(del2.ok, false);
    assert.equal(del2.error.code, 'PET_HAS_ORDERS');
    await app.invoke('orders:cancel', { id: o.id });
    const del3 = await app.invoke('pets:delete', { id: p2.id });
    assert.equal(del3.ok, false);
    assert.equal(del3.error.code, 'PET_HAS_ORDERS');
  });
});

/* L05 */
test('L05 pets:create 校验：缺名字/非法种类/体重越界/缺主人电话 → VALIDATION', async () => {
  await withApp(async (app) => {
    const cases = [
      { species: 'dog', weightKg: 8, ownerName: '王', ownerPhone: '13800000001' },
      { name: '豆豆', species: 'fish', weightKg: 8, ownerName: '王', ownerPhone: '13800000001' },
      { name: '豆豆', species: 'dog', weightKg: 0, ownerName: '王', ownerPhone: '13800000001' },
      { name: '豆豆', species: 'dog', weightKg: 100.1, ownerName: '王', ownerPhone: '13800000001' },
      { name: '豆豆', species: 'dog', weightKg: 8, ownerName: '王' },
    ];
    for (const c of cases) {
      const r = await app.invoke('pets:create', c);
      assert.equal(r.ok, false, JSON.stringify(c));
      assert.equal(r.error.code, 'VALIDATION', JSON.stringify(c));
    }
    assert.equal(app.readData('pets'), null);
  });
});

/* L06 */
test('L06 nextVaccineDate 校验：非法日期 → VALIDATION；合法日期与 null 通过', async () => {
  await withApp(async (app) => {
    const bad = await app.invoke('pets:create', { name: '豆豆', species: 'dog', weightKg: 8, ownerName: '王', ownerPhone: '13800000001', nextVaccineDate: '2026-02-30' });
    assert.equal(bad.error.code, 'VALIDATION');
    const bad2 = await app.invoke('pets:create', { name: '豆豆', species: 'dog', weightKg: 8, ownerName: '王', ownerPhone: '13800000001', nextVaccineDate: '2026/05/01' });
    assert.equal(bad2.error.code, 'VALIDATION');
    const ok1 = await app.invoke('pets:create', { name: '豆豆', species: 'dog', weightKg: 8, ownerName: '王', ownerPhone: '13800000001', nextVaccineDate: '2026-05-01' });
    assert.equal(ok1.ok, true);
    assert.equal(ok1.data.pet.nextVaccineDate, '2026-05-01');
    const ok2 = await app.invoke('pets:create', { name: '咪咪', species: 'cat', weightKg: 4, ownerName: '李', ownerPhone: '13800000002', nextVaccineDate: null });
    assert.equal(ok2.ok, true);
    assert.equal(ok2.data.pet.nextVaccineDate, null);
    const badPatch = await app.invoke('pets:update', { id: 'PET-0001', patch: { nextVaccineDate: '2026-13-01' } });
    assert.equal(badPatch.error.code, 'VALIDATION');
  });
});

/* L07 */
test('L07 cages:create 返回 CAGE-001 与默认值；重复编号 CAGE_CODE_DUPLICATE；非法类型/日租 VALIDATION', async () => {
  await withApp(async (app) => {
    const r = await app.invoke('cages:create', { code: 'A-01', type: '标准间', dailyRateCents: 8800 });
    assert.equal(r.ok, true);
    assert.equal(r.data.cage.id, 'CAGE-001');
    assert.equal(r.data.cage.active, true);
    assert.equal(r.data.cage.cleaningOn, null);
    const dup = await app.invoke('cages:create', { code: 'A-01', type: '豪华间', dailyRateCents: 12800 });
    assert.equal(dup.error.code, 'CAGE_CODE_DUPLICATE');
    const badType = await app.invoke('cages:create', { code: 'B-01', type: '总统套', dailyRateCents: 8800 });
    assert.equal(badType.error.code, 'VALIDATION');
    const badRate = await app.invoke('cages:create', { code: 'B-01', type: '豪华间', dailyRateCents: 88.5 });
    assert.equal(badRate.error.code, 'VALIDATION');
    const negRate = await app.invoke('cages:create', { code: 'B-01', type: '豪华间', dailyRateCents: -1 });
    assert.equal(negRate.error.code, 'VALIDATION');
    const second = await app.invoke('cages:create', { code: 'B-02', type: '猫别墅', dailyRateCents: 6600, notes: '靠窗' });
    assert.equal(second.data.cage.id, 'CAGE-002');
    assert.equal(second.data.cage.notes, '靠窗');
  });
});

/* L08 */
test('L08 cages:update 改价/停用；cages:delete 对未引用可删、未取消订单占用时 CAGE_IN_USE、取消后可删', async () => {
  await withApp(async (app) => {
    const cage = await addCage(app);
    const up = await app.invoke('cages:update', { id: cage.id, patch: { dailyRateCents: 9900, active: false, notes: '装修' } });
    assert.equal(up.ok, true);
    assert.equal(up.data.cage.dailyRateCents, 9900);
    assert.equal(up.data.cage.active, false);
    const up2 = await app.invoke('cages:update', { id: cage.id, patch: { active: true } });
    assert.equal(up2.data.cage.active, true);
    const cage2 = await addCage(app, { code: 'B-02', type: '猫别墅', dailyRateCents: 6600 });
    const delUnused = await app.invoke('cages:delete', { id: cage2.id });
    assert.equal(delUnused.ok, true);
    const pet = await addPet(app);
    const o = await addOrder(app, pet.id, cage.id, '2026-03-01', '2026-03-04');
    const delUsed = await app.invoke('cages:delete', { id: cage.id });
    assert.equal(delUsed.error.code, 'CAGE_IN_USE');
    await app.invoke('orders:cancel', { id: o.id });
    const delAfterCancel = await app.invoke('cages:delete', { id: cage.id });
    assert.equal(delAfterCancel.ok, true);
  });
});

/* L09 */
test('L09 cages:list 按 code 升序（A-01 < B-02 < C-03）', async () => {
  await withApp(async (app) => {
    await addCage(app, { code: 'C-03', type: '猫别墅', dailyRateCents: 6600 });
    await addCage(app, { code: 'A-01', type: '标准间', dailyRateCents: 8800 });
    await addCage(app, { code: 'B-02', type: '豪华间', dailyRateCents: 12800 });
    const list = await app.invoke('cages:list', {});
    assert.deepEqual(list.data.items.map((c) => c.code), ['A-01', 'B-02', 'C-03']);
    assert.deepEqual(list.data.items.map((c) => c.id), ['CAGE-002', 'CAGE-003', 'CAGE-001']);
  });
});

/* L10 */
test('L10 orders:create 计算 nights 与日租快照；改笼位日租不影响已建订单', async () => {
  await withApp(async (app) => {
    const pet = await addPet(app);
    const cage = await addCage(app, { dailyRateCents: 8800 });
    const o = await addOrder(app, pet.id, cage.id, '2026-03-01', '2026-03-09');
    assert.equal(o.id, 'ORD-0001');
    assert.equal(o.nights, 8);
    assert.equal(o.dailyRateCents, 8800);
    assert.equal(o.status, 'reserved');
    assert.equal(o.petName, '豆豆');
    assert.equal(o.cageCode, 'A-01');
    await app.invoke('cages:update', { id: cage.id, patch: { dailyRateCents: 9900 } });
    const list = await app.invoke('orders:list', {});
    assert.equal(list.data.items[0].dailyRateCents, 8800);
    const o2 = await addOrder(app, pet.id, cage.id, '2026-03-09', '2026-03-11');
    assert.equal(o2.dailyRateCents, 9900);
    assert.equal(o2.nights, 2);
  });
});

/* L11 */
test('L11 orders:create 日期校验：离店<=入住 → INVALID_RANGE；非法日历日/格式 → INVALID_DATE', async () => {
  await withApp(async (app) => {
    const pet = await addPet(app);
    const cage = await addCage(app);
    const same = await app.invoke('orders:create', { petId: pet.id, cageId: cage.id, checkInDate: '2026-03-01', checkOutDate: '2026-03-01' });
    assert.equal(same.error.code, 'INVALID_RANGE');
    const rev = await app.invoke('orders:create', { petId: pet.id, cageId: cage.id, checkInDate: '2026-03-05', checkOutDate: '2026-03-04' });
    assert.equal(rev.error.code, 'INVALID_RANGE');
    const bad1 = await app.invoke('orders:create', { petId: pet.id, cageId: cage.id, checkInDate: '2026-02-30', checkOutDate: '2026-03-04' });
    assert.equal(bad1.error.code, 'INVALID_DATE');
    const bad2 = await app.invoke('orders:create', { petId: pet.id, cageId: cage.id, checkInDate: '2026-03-01', checkOutDate: '2026-13-01' });
    assert.equal(bad2.error.code, 'INVALID_DATE');
    const bad3 = await app.invoke('orders:create', { petId: pet.id, cageId: cage.id, checkInDate: '20260301', checkOutDate: '2026-03-04' });
    assert.equal(bad3.error.code, 'INVALID_DATE');
  });
});

/* L12 */
test('L12 orders:create 引用校验：PET_NOT_FOUND / CAGE_NOT_FOUND / CAGE_INACTIVE', async () => {
  await withApp(async (app) => {
    const pet = await addPet(app);
    const cage = await addCage(app);
    const r1 = await app.invoke('orders:create', { petId: 'PET-9999', cageId: cage.id, checkInDate: '2026-03-01', checkOutDate: '2026-03-04' });
    assert.equal(r1.error.code, 'PET_NOT_FOUND');
    const r2 = await app.invoke('orders:create', { petId: pet.id, cageId: 'CAGE-999', checkInDate: '2026-03-01', checkOutDate: '2026-03-04' });
    assert.equal(r2.error.code, 'CAGE_NOT_FOUND');
    await app.invoke('cages:update', { id: cage.id, patch: { active: false } });
    const r3 = await app.invoke('orders:create', { petId: pet.id, cageId: cage.id, checkInDate: '2026-03-01', checkOutDate: '2026-03-04' });
    assert.equal(r3.error.code, 'CAGE_INACTIVE');
  });
});

/* L13 */
test('L13 orders:create 重叠规则：同笼位 CAGE_BOOKED、同宠物 PET_BOOKED、相邻半开区间不冲突', async () => {
  await withApp(async (app) => {
    const p1 = await addPet(app, { name: '豆豆', ownerPhone: '13800000001' });
    const p2 = await addPet(app, { name: '咪咪', species: 'cat', ownerPhone: '13800000002' });
    const c1 = await addCage(app, { code: 'A-01' });
    const c2 = await addCage(app, { code: 'B-02', type: '猫别墅', dailyRateCents: 6600 });
    await addOrder(app, p1.id, c1.id, '2026-03-01', '2026-03-05');
    const cageConflict = await app.invoke('orders:create', { petId: p2.id, cageId: c1.id, checkInDate: '2026-03-04', checkOutDate: '2026-03-06' });
    assert.equal(cageConflict.error.code, 'CAGE_BOOKED');
    const petConflict = await app.invoke('orders:create', { petId: p1.id, cageId: c2.id, checkInDate: '2026-03-04', checkOutDate: '2026-03-06' });
    assert.equal(petConflict.error.code, 'PET_BOOKED');
    const adj1 = await addOrder(app, p2.id, c1.id, '2026-03-05', '2026-03-08');
    assert.equal(adj1.id, 'ORD-0002');
    const adj2 = await addOrder(app, p1.id, c2.id, '2026-03-05', '2026-03-07');
    assert.equal(adj2.id, 'ORD-0003');
  });
});

/* L14 */
test('L14 orders:cancel 仅 reserved 可取消；重复取消 ORDER_NOT_CANCELLABLE；取消后释放重叠可重订', async () => {
  await withApp(async (app) => {
    const pet = await addPet(app);
    const cage = await addCage(app);
    const o = await addOrder(app, pet.id, cage.id, '2026-03-01', '2026-03-05');
    const c1 = await app.invoke('orders:cancel', { id: o.id });
    assert.equal(c1.ok, true);
    assert.equal(c1.data.order.status, 'cancelled');
    assert.equal(typeof c1.data.order.cancelledAt, 'string');
    const c2 = await app.invoke('orders:cancel', { id: o.id });
    assert.equal(c2.error.code, 'ORDER_NOT_CANCELLABLE');
    const again = await addOrder(app, pet.id, cage.id, '2026-03-01', '2026-03-05');
    assert.equal(again.id, 'ORD-0002');
    const missing = await app.invoke('orders:cancel', { id: 'ORD-9999' });
    assert.equal(missing.error.code, 'ORDER_NOT_FOUND');
  });
});

/* L15 */
test('L15 orders:list 过滤（status/petId/cageId/query）并按 id 升序附带 petName/cageCode', async () => {
  await withApp(async (app) => {
    const p1 = await addPet(app, { name: '豆豆', ownerPhone: '13800000001' });
    const p2 = await addPet(app, { name: '咪咪', species: 'cat', ownerPhone: '13800000002' });
    const c1 = await addCage(app, { code: 'A-01' });
    const c2 = await addCage(app, { code: 'B-02', type: '猫别墅', dailyRateCents: 6600 });
    const o1 = await addOrder(app, p1.id, c1.id, '2026-03-01', '2026-03-05');
    const o2 = await addOrder(app, p2.id, c2.id, '2026-03-02', '2026-03-06');
    const o3 = await addOrder(app, p1.id, c2.id, '2026-03-10', '2026-03-12');
    await app.invoke('orders:cancel', { id: o3.id });
    const all = await app.invoke('orders:list', {});
    assert.deepEqual(all.data.items.map((o) => o.id), ['ORD-0001', 'ORD-0002', 'ORD-0003']);
    assert.equal(all.data.items[0].petName, '豆豆');
    assert.equal(all.data.items[1].cageCode, 'B-02');
    const cancelled = await app.invoke('orders:list', { status: 'cancelled' });
    assert.deepEqual(cancelled.data.items.map((o) => o.id), ['ORD-0003']);
    const byPet = await app.invoke('orders:list', { petId: p1.id });
    assert.deepEqual(byPet.data.items.map((o) => o.id), ['ORD-0001', 'ORD-0003']);
    const byCage = await app.invoke('orders:list', { cageId: c2.id });
    assert.deepEqual(byCage.data.items.map((o) => o.id), ['ORD-0002', 'ORD-0003']);
    const byQuery = await app.invoke('orders:list', { query: '咪咪' });
    assert.deepEqual(byQuery.data.items.map((o) => o.id), ['ORD-0002']);
    assert.ok(o1.id === 'ORD-0001' && o2.id === 'ORD-0002');
  });
});

/* L16 */
test('L16 dashboard:summary 返回宠物/笼位/订单计数', async () => {
  await withApp(async (app) => {
    const p1 = await addPet(app, { name: '豆豆', ownerPhone: '13800000001' });
    await addPet(app, { name: '咪咪', species: 'cat', ownerPhone: '13800000002' });
    const c1 = await addCage(app, { code: 'A-01' });
    const c2 = await addCage(app, { code: 'B-02', type: '猫别墅', dailyRateCents: 6600 });
    await addOrder(app, p1.id, c1.id, '2026-03-01', '2026-03-05');
    const o2 = await addOrder(app, p1.id, c2.id, '2026-03-10', '2026-03-12');
    await app.invoke('orders:cancel', { id: o2.id });
    await app.invoke('cages:update', { id: c2.id, patch: { active: false } });
    const s = await app.invoke('dashboard:summary', {});
    assert.equal(s.ok, true);
    assert.deepEqual(s.data, { petCount: 2, cageCount: 2, activeCageCount: 1, orderCount: 2, reservedCount: 1, checkedInCount: 0 });
  });
});

/* L17 */
test('L17 持久化与重启：同 userDataDir 重新启动后数据保留、seq 延续（PET-0002 / ORD-0002）', async () => {
  const dir = tmpDir('persist');
  await withApp(async (app) => {
    const pet = await addPet(app, { name: '豆豆', ownerPhone: '13800000001' });
    const cage = await addCage(app);
    await addOrder(app, pet.id, cage.id, '2026-03-01', '2026-03-04');
  }, { userDataDir: dir });
  await withApp(async (app) => {
    const pets = await app.invoke('pets:list', {});
    assert.equal(pets.data.items.length, 1);
    assert.equal(pets.data.items[0].name, '豆豆');
    const orders = await app.invoke('orders:list', {});
    assert.equal(orders.data.items.length, 1);
    assert.equal(orders.data.items[0].id, 'ORD-0001');
    const p2 = await addPet(app, { name: '咪咪', species: 'cat', ownerPhone: '13800000002' });
    assert.equal(p2.id, 'PET-0002');
    const o2 = await addOrder(app, p2.id, 'CAGE-001', '2026-03-05', '2026-03-07');
    assert.equal(o2.id, 'ORD-0002');
  }, { userDataDir: dir });
});

/* L18 */
test('L18 损坏恢复：orders.json 写坏后重启从 orders.json.bak 恢复', async () => {
  const dir = tmpDir('corrupt');
  let petId, cageId;
  await withApp(async (app) => {
    const pet = await addPet(app, { name: '豆豆', ownerPhone: '13800000001' });
    const pet2 = await addPet(app, { name: '咪咪', species: 'cat', ownerPhone: '13800000002' });
    const cage = await addCage(app, { code: 'A-01' });
    const cage2 = await addCage(app, { code: 'B-02', type: '猫别墅', dailyRateCents: 6600 });
    petId = pet.id; cageId = cage.id;
    await addOrder(app, petId, cageId, '2026-03-01', '2026-03-05');   // save #1（无 .bak）
    await addOrder(app, pet2.id, cage2.id, '2026-03-01', '2026-03-03'); // save #2（.bak = 含 ORD-0001 的上一版）
    assert.ok(petId && cageId);
  }, { userDataDir: dir });
  const ordersPath = path.join(dir, 'data', 'orders.json');
  assert.equal(fs.existsSync(ordersPath), true);
  assert.equal(fs.existsSync(ordersPath + '.bak'), true);
  fs.writeFileSync(ordersPath, '{ this is not valid json', 'utf8');
  await withApp(async (app) => {
    const orders = await app.invoke('orders:list', {});
    assert.equal(orders.ok, true);
    assert.ok(orders.data.items.length >= 1);
    assert.ok(orders.data.items.some((o) => o.id === 'ORD-0001'));
    const disk = app.readData('orders');
    assert.ok(disk && Array.isArray(disk.items) && disk.items.length >= 1);
  }, { userDataDir: dir });
});

/* L19 */
test('L19 渲染器：零 console 错误；宠物视图表单新增宠物后列表与存储更新；renderer 无 window.require', async () => {
  await withApp(async (app) => {
    assert.deepEqual(app.consoleErrors, []);
    assert.equal(typeof app.window.petShop.invoke, 'function');
    assert.equal(typeof app.window.require, 'undefined');
    const doc = app.document;
    const navBtns = Array.from(doc.querySelectorAll('#nav button[data-view]'));
    const navViews = navBtns.map((b) => b.getAttribute('data-view'));
    assert.deepEqual(navViews.slice(0, 4), ['dashboard', 'pets', 'cages', 'orders']);
    assert.ok(navViews.length >= 4);
    doc.querySelector('#nav button[data-view="pets"]').click();
    await waitFor(() => doc.querySelector('#view-pets') && !doc.querySelector('#view-pets').hidden);
    assert.equal(doc.querySelector('#view-dashboard').hidden, true);
    const form = doc.querySelector('#pet-form');
    form.elements.name.value = '豆豆';
    form.elements.species.value = 'dog';
    form.elements.breed.value = '柯基';
    form.elements.weightKg.value = '8.5';
    form.elements.ownerName.value = '王女士';
    form.elements.ownerPhone.value = '13800000001';
    form.elements.nextVaccineDate.value = '2026-05-01';
    form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
    const row = await waitFor(() => doc.querySelector('#pet-list tr[data-pet-id="PET-0001"]'));
    assert.ok(row, '宠物行未渲染');
    assert.ok(row.textContent.includes('豆豆'));
    const disk = app.readData('pets');
    assert.equal(disk.items.length, 1);
    assert.equal(disk.items[0].name, '豆豆');
    assert.deepEqual(app.consoleErrors, []);
  });
});

/* L20 */
test('L20 渲染器：订单视图渲染订单行，点击取消按钮把订单置为已取消（data-status=cancelled）', async () => {
  await withApp(async (app) => {
    const pet = (await app.invoke('pets:create', { name: '豆豆', species: 'dog', weightKg: 8.5, ownerName: '王女士', ownerPhone: '13800000001' })).data.pet;
    const cage = (await app.invoke('cages:create', { code: 'A-01', type: '标准间', dailyRateCents: 8800 })).data.cage;
    const o = (await app.invoke('orders:create', { petId: pet.id, cageId: cage.id, checkInDate: '2026-03-01', checkOutDate: '2026-03-05' })).data.order;
    const doc = app.document;
    doc.querySelector('#nav button[data-view="orders"]').click();
    const row = await waitFor(() => doc.querySelector('#order-list tr[data-order-id="ORD-0001"]'));
    assert.ok(row, '订单行未渲染');
    assert.equal(row.getAttribute('data-status'), 'reserved');
    const btn = row.querySelector('button[data-action="cancel-order"]');
    assert.ok(btn, '取消按钮缺失');
    btn.click();
    const cancelledRow = await waitFor(() => {
      const r = doc.querySelector('#order-list tr[data-order-id="ORD-0001"]');
      return r && r.getAttribute('data-status') === 'cancelled' ? r : null;
    });
    assert.ok(cancelledRow, '订单状态未变为已取消');
    const list = await app.invoke('orders:list', {});
    assert.equal(list.data.items[0].status, 'cancelled');
    assert.equal(o.id, 'ORD-0001');
    assert.deepEqual(app.consoleErrors, []);
  });
});
