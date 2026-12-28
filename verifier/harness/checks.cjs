/* verifier/harness/checks.cjs — 独立判分器（B/C/S02/S03 组，共 42 项）。
 * 用法：node verifier/harness/checks.cjs <target-workspace>
 * 输出最后一行 JSON：{ checks: [{id, group, title, ok, evidence}], fatal }
 * 原则：只走对外契约（window.petShop.invoke 信封 / DOM / data/*.json / fs 侦察），不 import 被测实现内部符号；
 *       所有期望值（金额/小票/CSV/月报/导入计数）在本文件内按题面规格独立计算。
 */
'use strict';

const path = require('path');
const fs = require('fs');
const { launch, withApp, waitFor, sleep } = require('./lib.cjs');

const TARGET = path.resolve(process.argv[2] || '.');
const results = [];

function add(id, group, title, ok, evidence) {
  results.push({ id, group, title, ok: !!ok, evidence: String(evidence === undefined ? '' : evidence).slice(0, 320) });
}
async function def(id, group, title, fn) {
  try {
    const r = await fn();
    if (r && typeof r === 'object' && 'ok' in r) add(id, group, title, r.ok, r.evidence);
    else add(id, group, title, !!r, 'ok');
  } catch (e) {
    add(id, group, title, false, 'EXC ' + String((e && e.message) || e));
  }
}

/* ---------------- 独立规格计算 ---------------- */
const CATALOG = { bath: { name: '洗澡', unitCents: 8000 }, deworm: { name: '驱虫', unitCents: 6000 }, grooming: { name: '美容', unitCents: 12000 } };
const CATALOG_ORDER = ['bath', 'deworm', 'grooming'];

function yuan(c) { return '¥' + (c / 100).toFixed(2); }
function pad(n, w) { return String(n).padStart(w, '0'); }
function dayMs(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])); }
function diffDays(a, b) { return Math.round((dayMs(b) - dayMs(a)) / 86400000); }
function addDays(s, n) {
  const d = new Date(dayMs(s) + n * 86400000);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2);
}
function specSettlement({ rate, checkIn, actualOut, extras }) {
  const days = Math.max(1, diffDays(checkIn, actualOut));
  const baseCents = rate * days;
  const pct = days >= 15 ? 15 : days >= 7 ? 10 : 0;
  const label = pct === 15 ? '85折' : pct === 10 ? '9折' : '无';
  const discountCents = pct ? Math.floor((baseCents * pct + 50) / 100) : 0;
  const ex = [];
  for (const code of CATALOG_ORDER) {
    const hit = (extras || []).find((e) => e.code === code);
    if (hit) ex.push({ code, name: CATALOG[code].name, unitCents: CATALOG[code].unitCents, qty: hit.qty, amountCents: CATALOG[code].unitCents * hit.qty });
  }
  const extrasTotalCents = ex.reduce((s, x) => s + x.amountCents, 0);
  const totalCents = baseCents - discountCents + extrasTotalCents;
  return { days, dailyRateCents: rate, baseCents, discountPct: pct, discountLabel: label, discountCents, extras: ex, extrasTotalCents, totalCents, actualCheckOutDate: actualOut };
}
function specReceipt({ invoiceNo, orderId, petName, species, breed, cageCode, cageType, s, checkIn }) {
  const lines = [];
  lines.push('宠物寄养离店结算单');
  lines.push('发票号：' + invoiceNo);
  lines.push('订单：' + orderId + '  宠物：' + petName + '（' + species + '/' + (breed || '-') + '）');
  lines.push('笼位：' + cageCode + ' ' + cageType + '  日租：' + yuan(s.dailyRateCents));
  lines.push('入住：' + checkIn + '  离店：' + s.actualCheckOutDate + '  天数：' + s.days + ' 晚');
  lines.push('基础寄养费：' + yuan(s.baseCents));
  lines.push('套餐折扣（' + s.discountLabel + '）：' + (s.discountCents > 0 ? '-' : '') + yuan(s.discountCents));
  if (!s.extras.length) lines.push('附加服务：无');
  else {
    lines.push('附加服务：');
    for (const ex of s.extras) lines.push('  ' + ex.name + ' ×' + ex.qty + '：' + yuan(ex.amountCents));
  }
  lines.push('合计应付：' + yuan(s.totalCents));
  return lines.join('\n') + '\n';
}
function specCsv(s) {
  const rows = ['item,qty,unitCents,amountCents'];
  rows.push(['基础寄养费', s.days, s.dailyRateCents, s.baseCents].join(','));
  if (s.discountCents > 0) rows.push(['套餐折扣(' + s.discountLabel + ')', 1, 0, '-' + s.discountCents].join(','));
  for (const ex of s.extras) rows.push([ex.name, ex.qty, ex.unitCents, ex.amountCents].join(','));
  rows.push(['合计', '', '', s.totalCents].join(','));
  return rows.join('\n') + '\n';
}

/* ---------------- 通用夹具 ---------------- */
let UID = 0;
function nextPhone() { UID += 1; return '139' + String(10000000 + UID).slice(-8); }
async function mkPet(app, over = {}) {
  const r = await app.invoke('pets:create', Object.assign({ name: '豆豆', species: 'dog', breed: '柯基', weightKg: 8.5, ownerName: '王女士', ownerPhone: nextPhone() }, over));
  if (!r || !r.ok) throw new Error('mkPet failed: ' + JSON.stringify(r));
  return r.data.pet;
}
async function mkCage(app, over = {}) {
  UID += 1;
  const r = await app.invoke('cages:create', Object.assign({ code: 'K-' + pad(UID, 3), type: '标准间', dailyRateCents: 8800 }, over));
  if (!r || !r.ok) throw new Error('mkCage failed: ' + JSON.stringify(r));
  return r.data.cage;
}
async function mkOrder(app, petId, cageId, checkInDate, checkOutDate) {
  const r = await app.invoke('orders:create', { petId, cageId, checkInDate, checkOutDate });
  if (!r || !r.ok) throw new Error('mkOrder failed: ' + JSON.stringify(r));
  return r.data.order;
}
async function must(resOrPromise, label) {
  const res = await resOrPromise;
  if (!res || !res.ok) throw new Error((label || 'call') + ' failed: ' + JSON.stringify(res));
  return res.data;
}
async function seedOrder(app, { rate = 8800, cageType = '标准间', pet = {}, checkIn = '2026-03-01', checkOut = '2026-03-05', doCheckIn = true } = {}) {
  const p = await mkPet(app, pet);
  const c = await mkCage(app, { dailyRateCents: rate, type: cageType });
  const o = await mkOrder(app, p.id, c.id, checkIn, checkOut);
  if (doCheckIn) await must(app.invoke('orders:checkIn', { id: o.id }), 'checkIn');
  return { pet: p, cage: c, order: o };
}
function errCode(res) { return res && res.ok === false && res.error ? res.error.code : null; }
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

/* ============================================================ B 组（30 项：新功能金标准） */
async function runB() {
  /* ---- v1 ---- */
  await def('B01', 'B', 'orders:checkIn 把 reserved 订单流转为 checked_in（写 checkedInAt）；重复入住 ORDER_STATE_INVALID', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app, { doCheckIn: false });
    const r = await app.invoke('orders:checkIn', { id: order.id });
    if (!r.ok) return { ok: false, evidence: JSON.stringify(r) };
    const o = r.data.order;
    const ok1 = o.status === 'checked_in' && typeof o.checkedInAt === 'string' && o.petName === '豆豆' && o.cageCode;
    const r2 = await app.invoke('orders:checkIn', { id: order.id });
    const ok2 = errCode(r2) === 'ORDER_STATE_INVALID';
    const disk = app.readData('orders');
    const ok3 = disk && disk.items[0].status === 'checked_in';
    return { ok: ok1 && ok2 && ok3, evidence: `status=${o.status} repeat=${errCode(r2)} disk=${disk && disk.items[0].status}` };
  }));

  await def('B02', 'B', 'care:upsert 新建照护记录 CARE-0001 并应用默认值；落盘 care.json', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app, { doCheckIn: true });
    const r = await app.invoke('care:upsert', { orderId: order.id, date: '2026-04-01', caregiver: '小张' });
    if (!r.ok) return { ok: false, evidence: JSON.stringify(r) };
    const rec = r.data.record;
    const ok = r.data.created === true && rec.id === 'CARE-0001' && rec.orderId === order.id && rec.date === '2026-04-01' && rec.caregiver === '小张'
      && eq(rec.meals, { breakfast: false, lunch: false, dinner: false }) && rec.walk === false && rec.cleaning === false
      && eq(rec.medication, { given: false, name: '', dose: '' }) && rec.weightKg === null && rec.abnormal === false && rec.note === '';
    const disk = app.readData('care');
    const ok2 = disk && disk.schemaVersion === 2 && disk.seq === 1 && disk.items.length === 1 && disk.items[0].id === 'CARE-0001';
    return { ok: ok && ok2, evidence: `created=${r.data.created} id=${rec.id} disk=${JSON.stringify(disk && disk.items && disk.items.length)}` };
  }));

  await def('B03', 'B', 'care:upsert 同 (订单,日期) 二次调用为合并更新：id 不变、created=false、seq 不增、缺省字段保留旧值', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app);
    const r1 = await app.invoke('care:upsert', { orderId: order.id, date: '2026-04-01', caregiver: '小张', meals: { breakfast: true }, note: '精神好', weightKg: 8.4 });
    if (!r1.ok) return { ok: false, evidence: JSON.stringify(r1) };
    const r2 = await app.invoke('care:upsert', { orderId: order.id, date: '2026-04-01', caregiver: '小李', meals: { lunch: true }, abnormal: true, medication: { given: true, name: '驱虫药', dose: '半片' } });
    if (!r2.ok) return { ok: false, evidence: JSON.stringify(r2) };
    const rec = r2.data.record;
    const ok = r1.data.created === true && r2.data.created === false && rec.id === 'CARE-0001' && rec.caregiver === '小李'
      && eq(rec.meals, { breakfast: true, lunch: true, dinner: false }) && rec.note === '精神好' && rec.weightKg === 8.4 && rec.abnormal === true
      && eq(rec.medication, { given: true, name: '驱虫药', dose: '半片' });
    const disk = app.readData('care');
    const ok2 = disk && disk.seq === 1 && disk.items.length === 1 && disk.items[0].caregiver === '小李';
    return { ok: ok && ok2, evidence: `created=${r1.data.created}/${r2.data.created} seq=${disk && disk.seq} meals=${JSON.stringify(rec.meals)} note=${rec.note}` };
  }));

  await def('B04', 'B', 'care 日期校验：早于入住日 → CARE_DATE_OUT_OF_RANGE；非法日历日 → INVALID_DATE', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app, { checkIn: '2026-04-10', checkOut: '2026-04-15' });
    const r1 = await app.invoke('care:upsert', { orderId: order.id, date: '2026-04-09', caregiver: '小张' });
    const r2 = await app.invoke('care:upsert', { orderId: order.id, date: '2026-02-30', caregiver: '小张' });
    const r3 = await app.invoke('care:upsert', { orderId: order.id, date: '2026-04-10', caregiver: '小张' });
    return { ok: errCode(r1) === 'CARE_DATE_OUT_OF_RANGE' && errCode(r2) === 'INVALID_DATE' && r3.ok === true, evidence: `early=${errCode(r1)} bad=${errCode(r2)} firstDay=${r3.ok}` };
  }));

  await def('B05', 'B', '照护状态校验：reserved / cancelled 订单不可写照护（ORDER_NOT_CHECKED_IN）', () => withApp(TARGET, async (app) => {
    const { pet, cage, order } = await seedOrder(app, { doCheckIn: false });
    const r1 = await app.invoke('care:upsert', { orderId: order.id, date: '2026-03-02', caregiver: '小张' });
    await must(app.invoke('orders:cancel', { id: order.id }));
    const r2 = await app.invoke('care:upsert', { orderId: order.id, date: '2026-03-02', caregiver: '小张' });
    return { ok: errCode(r1) === 'ORDER_NOT_CHECKED_IN' && errCode(r2) === 'ORDER_NOT_CHECKED_IN' && pet && cage, evidence: `reserved=${errCode(r1)} cancelled=${errCode(r2)}` };
  }));

  await def('B06', 'B', '离店结算后照护锁单：care:upsert 与 care:delete 均返回 ORDER_LOCKED', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app, { checkIn: '2026-04-01', checkOut: '2026-04-04' });
    const c1 = await app.invoke('care:upsert', { orderId: order.id, date: '2026-04-01', caregiver: '小张' });
    if (!c1.ok) return { ok: false, evidence: JSON.stringify(c1) };
    await must(app.invoke('orders:settle', { orderId: order.id }));
    const r1 = await app.invoke('care:upsert', { orderId: order.id, date: '2026-04-02', caregiver: '小张' });
    const r2 = await app.invoke('care:delete', { id: c1.data.record.id });
    const list = await app.invoke('care:list', { orderId: order.id });
    const ok = errCode(r1) === 'ORDER_LOCKED' && errCode(r2) === 'ORDER_LOCKED' && list.ok && list.data.items.length === 1;
    return { ok, evidence: `upsert=${errCode(r1)} delete=${errCode(r2)} kept=${list.ok && list.data.items.length}` };
  }));

  await def('B07', 'B', 'care 字段校验：空照护人/体重越界/备注超长/药品名超长/非布尔 meals → VALIDATION', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app);
    const base = { orderId: order.id, date: '2026-03-02', caregiver: '小张' };
    const cases = [
      Object.assign({}, base, { caregiver: '' }),
      Object.assign({}, base, { weightKg: 0.05 }),
      Object.assign({}, base, { weightKg: 120 }),
      Object.assign({}, base, { note: 'x'.repeat(501) }),
      Object.assign({}, base, { medication: { given: true, name: 'y'.repeat(61) } }),
      Object.assign({}, base, { meals: { breakfast: 'yes' } }),
    ];
    const codes = [];
    for (const c of cases) codes.push(errCode(await app.invoke('care:upsert', c)));
    const ok = codes.every((c) => c === 'VALIDATION');
    const empty = app.readData('care');
    return { ok, evidence: codes.join(',') + ' careFile=' + (empty && empty.items.length) };
  }));

  await def('B08', 'B', 'care:list 过滤（orderId/date/abnormal/caregiver/from-to）与排序（date 升序再 id 升序）', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const c1 = await mkCage(app);
    const c2 = await mkCage(app);
    const o1 = await mkOrder(app, p1.id, c1.id, '2026-04-01', '2026-04-06');
    const o2 = await mkOrder(app, p2.id, c2.id, '2026-04-01', '2026-04-06');
    await must(app.invoke('orders:checkIn', { id: o1.id }));
    await must(app.invoke('orders:checkIn', { id: o2.id }));
    const r1 = await must(app.invoke('care:upsert', { orderId: o1.id, date: '2026-04-02', caregiver: '小张', abnormal: true })); // CARE-0001
    const r2 = await must(app.invoke('care:upsert', { orderId: o1.id, date: '2026-04-01', caregiver: '小李' }));               // CARE-0002
    const r3 = await must(app.invoke('care:upsert', { orderId: o2.id, date: '2026-04-01', caregiver: '小张', abnormal: true })); // CARE-0003
    const r4 = await must(app.invoke('care:upsert', { orderId: o2.id, date: '2026-04-03', caregiver: '小李' }));               // CARE-0004
    const ids = (res) => (res.ok ? res.data.items.map((x) => x.id) : ['ERR:' + errCode(res)]);
    const all = ids(await app.invoke('care:list', {}));
    const byOrder = ids(await app.invoke('care:list', { orderId: o1.id }));
    const byDate = ids(await app.invoke('care:list', { date: '2026-04-01' }));
    const byAb = ids(await app.invoke('care:list', { abnormal: true }));
    const byCg = ids(await app.invoke('care:list', { caregiver: '小李' }));
    const byRange = ids(await app.invoke('care:list', { from: '2026-04-02', to: '2026-04-02' }));
    const expect = [
      eq(all, ['CARE-0002', 'CARE-0003', 'CARE-0001', 'CARE-0004']),
      eq(byOrder, ['CARE-0002', 'CARE-0001']),
      eq(byDate, ['CARE-0002', 'CARE-0003']),
      eq(byAb, ['CARE-0003', 'CARE-0001']),
      eq(byCg, ['CARE-0002', 'CARE-0004']),
      eq(byRange, ['CARE-0001']),
    ];
    return { ok: expect.every(Boolean), evidence: JSON.stringify({ all, byOrder, byDate, byAb, byCg, byRange, r: [r1.record.id, r2.record.id, r3.record.id, r4.record.id] }) };
  }));

  await def('B09', 'B', 'care:delete 删除记录并落盘；再次删除 CARE_NOT_FOUND', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app);
    const r1 = await must(app.invoke('care:upsert', { orderId: order.id, date: '2026-03-02', caregiver: '小张' }));
    const d1 = await app.invoke('care:delete', { id: r1.record.id });
    const d2 = await app.invoke('care:delete', { id: r1.record.id });
    const list = await app.invoke('care:list', {});
    const disk = app.readData('care');
    return { ok: d1.ok === true && d1.data.id === r1.record.id && errCode(d2) === 'CARE_NOT_FOUND' && list.ok && list.data.items.length === 0 && disk && disk.items.length === 0, evidence: `del=${d1.ok} again=${errCode(d2)} list=${list.ok && list.data.items.length}` };
  }));

  await def('B10', 'B', 'board:occupancy 占用判定：reserved 与 checked_in 都算占用，cancelled 不算，未覆盖日期为空闲', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const p3 = await mkPet(app, { name: '旺财' });
    const c1 = await mkCage(app, { code: 'A-01' });
    const c2 = await mkCage(app, { code: 'B-02', type: '豪华间', dailyRateCents: 12800 });
    const c3 = await mkCage(app, { code: 'C-03', type: '猫别墅', dailyRateCents: 6600 });
    const o1 = await mkOrder(app, p1.id, c1.id, '2026-04-01', '2026-04-05');
    const o2 = await mkOrder(app, p2.id, c2.id, '2026-04-02', '2026-04-06');
    await must(app.invoke('orders:checkIn', { id: o2.id }));
    const o3 = await mkOrder(app, p3.id, c3.id, '2026-04-01', '2026-04-05');
    await must(app.invoke('orders:cancel', { id: o3.id }));
    const b = await app.invoke('board:occupancy', { date: '2026-04-03' });
    if (!b.ok) return { ok: false, evidence: JSON.stringify(b) };
    const byCode = {};
    for (const x of b.data.cages) byCode[x.code] = x;
    const ok = b.data.date === '2026-04-03' && byCode['A-01'].status === 'occupied' && byCode['A-01'].orderId === o1.id && byCode['A-01'].petName === '豆豆'
      && byCode['B-02'].status === 'occupied' && byCode['B-02'].orderId === o2.id && byCode['B-02'].petName === '咪咪'
      && byCode['C-03'].status === 'free' && byCode['C-03'].orderId === null
      && eq(b.data.counts, { occupied: 2, cleaning: 0, free: 1, total: 3 }) && b.data.occupancyRatePct === 66.7;
    return { ok, evidence: JSON.stringify({ counts: b.data.counts, rate: b.data.occupancyRatePct, st: b.data.cages.map((x) => x.code + ':' + x.status) }) };
  }));

  await def('B11', 'B', 'cages:setCleaning 设置/清除清洁日；占用优先于清洁；board 返回 cleaning 状态与计数', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const c1 = await mkCage(app, { code: 'A-01' });
    const c2 = await mkCage(app, { code: 'B-02', type: '豪华间', dailyRateCents: 12800 });
    const o1 = await mkOrder(app, p1.id, c1.id, '2026-04-09', '2026-04-12');
    const o2 = await mkOrder(app, p2.id, c2.id, '2026-04-01', '2026-04-05');
    const set1 = await app.invoke('cages:setCleaning', { cageId: c1.id, date: '2026-04-10' });   // A-01 被占用 → 仍 occupied
    const set2 = await app.invoke('cages:setCleaning', { cageId: c2.id, date: '2026-04-10' });   // B-02 空闲 → cleaning
    const b1 = await app.invoke('board:occupancy', { date: '2026-04-10' });
    const set3 = await app.invoke('cages:setCleaning', { cageId: c2.id, date: null });
    const b2 = await app.invoke('board:occupancy', { date: '2026-04-10' });
    const bad = await app.invoke('cages:setCleaning', { cageId: c2.id, date: '2026-02-30' });
    const missing = await app.invoke('cages:setCleaning', { cageId: 'CAGE-999', date: '2026-04-10' });
    if (!b1.ok || !b2.ok) return { ok: false, evidence: JSON.stringify({ b1, b2 }).slice(0, 200) };
    const m1 = {}; for (const x of b1.data.cages) m1[x.code] = x;
    const m2 = {}; for (const x of b2.data.cages) m2[x.code] = x;
    const ok = set1.ok && set1.data.cage.cleaningOn === '2026-04-10' && set2.ok && set2.data.cage.cleaningOn === '2026-04-10'
      && m1['A-01'].status === 'occupied' && m1['A-01'].cleaning === true && m1['B-02'].status === 'cleaning' && m1['B-02'].cleaning === true
      && b1.data.counts.occupied === 1 && b1.data.counts.cleaning === 1 && b1.data.counts.free === 0
      && set3.ok && set3.data.cage.cleaningOn === null && m2['B-02'].status === 'free' && m2['B-02'].cleaning === false
      && b2.data.counts.cleaning === 0 && b2.data.counts.free === 1
      && errCode(bad) === 'VALIDATION' && errCode(missing) === 'CAGE_NOT_FOUND' && o1.status === 'reserved' && o2.status === 'reserved';
    return { ok, evidence: JSON.stringify({ b1: b1.data.counts, b2: b2.data.counts, st2: b2.data.cages.map((x) => x.code + ':' + x.status), bad: errCode(bad), missing: errCode(missing) }) };
  }));

  await def('B12', 'B', 'board 计数与占用率：inactive 笼位不计入 total；占用率 = round(occupied/total*1000)/10', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const c1 = await mkCage(app, { code: 'A-01' });
    const c2 = await mkCage(app, { code: 'B-02', type: '豪华间', dailyRateCents: 12800 });
    const c3 = await mkCage(app, { code: 'C-03', type: '猫别墅', dailyRateCents: 6600 });
    await mkOrder(app, p1.id, c1.id, '2026-04-01', '2026-04-04');
    await mkOrder(app, p2.id, c3.id, '2026-04-02', '2026-04-05');
    await must(app.invoke('cages:update', { id: c3.id, patch: { active: false } }));   // c3 停用但订单仍覆盖
    const b = await app.invoke('board:occupancy', { date: '2026-04-02' });
    const b2 = await app.invoke('board:occupancy', { date: '2026-04-06' });
    if (!b.ok || !b2.ok) return { ok: false, evidence: JSON.stringify({ b, b2 }).slice(0, 200) };
    const st = {}; for (const x of b.data.cages) st[x.code] = x.status;
    const ok = b.data.cages.length === 3 && b.data.counts.occupied === 2 && b.data.counts.free === 1 && b.data.counts.total === 2 && b.data.occupancyRatePct === 100
      && st['A-01'] === 'occupied' && st['C-03'] === 'occupied' && st['B-02'] === 'free'
      && b2.data.counts.occupied === 0 && b2.data.counts.free === 3 && b2.data.counts.total === 2 && b2.data.occupancyRatePct === 0;
    return { ok, evidence: JSON.stringify({ d1: { counts: b.data.counts, rate: b.data.occupancyRatePct, st }, d2: { counts: b2.data.counts, rate: b2.data.occupancyRatePct } }) };
  }));

  await def('B13', 'B', 'board:occupancy 日期校验：非法日期/缺参 → INVALID_DATE', () => withApp(TARGET, async (app) => {
    await mkCage(app, { code: 'A-01' });
    const r1 = await app.invoke('board:occupancy', { date: '2026-02-30' });
    const r2 = await app.invoke('board:occupancy', {});
    const r3 = await app.invoke('board:occupancy', { date: '20260401' });
    return { ok: errCode(r1) === 'INVALID_DATE' && errCode(r2) === 'INVALID_DATE' && errCode(r3) === 'INVALID_DATE', evidence: `${errCode(r1)},${errCode(r2)},${errCode(r3)}` };
  }));

  await def('B14', 'B', '不存在订单的照护 → ORDER_NOT_FOUND；care:list 非法日期过滤 → VALIDATION', () => withApp(TARGET, async (app) => {
    const r1 = await app.invoke('care:upsert', { orderId: 'ORD-9999', date: '2026-03-02', caregiver: '小张' });
    const r2 = await app.invoke('care:delete', { id: 'CARE-9999' });
    const r3 = await app.invoke('care:list', { date: '2026-13-01' });
    const r4 = await app.invoke('care:list', { from: '2026-02-30' });
    return { ok: errCode(r1) === 'ORDER_NOT_FOUND' && errCode(r2) === 'CARE_NOT_FOUND' && errCode(r3) === 'VALIDATION' && errCode(r4) === 'VALIDATION', evidence: `${errCode(r1)},${errCode(r2)},${errCode(r3)},${errCode(r4)}` };
  }));

  /* ---- v2 ---- */
  await def('B15', 'B', 'orders:previewSettlement 基础计费（3 晚无折扣）：字段、票据、不落盘', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app, { rate: 8800, checkIn: '2026-03-01', checkOut: '2026-03-04' });
    const r = await app.invoke('orders:previewSettlement', { orderId: order.id });
    if (!r.ok) return { ok: false, evidence: JSON.stringify(r) };
    const s = specSettlement({ rate: 8800, checkIn: '2026-03-01', actualOut: '2026-03-04', extras: [] });
    const got = r.data.settlement;
    const same = ['days', 'dailyRateCents', 'baseCents', 'discountPct', 'discountLabel', 'discountCents', 'extrasTotalCents', 'totalCents', 'actualCheckOutDate'].every((k) => got[k] === s[k])
      && eq(got.extras, []) && got.invoiceNo === 'INV-20260304-001' && got.settledAt === null;
    const text = specReceipt({ invoiceNo: 'INV-20260304-001', orderId: 'ORD-0001', petName: '豆豆', species: 'dog', breed: '柯基', cageCode: got.cageCode || '', cageType: '标准间', s, checkIn: '2026-03-01' });
    // 笼位号由夹具生成（K-NNN），从订单列表取回后重建期望
    const ol = await app.invoke('orders:list', {});
    const view = ol.ok ? ol.data.items.find((x) => x.id === 'ORD-0001') : null;
    const receipt = specReceipt({ invoiceNo: 'INV-20260304-001', orderId: 'ORD-0001', petName: '豆豆', species: 'dog', breed: '柯基', cageCode: view ? view.cageCode : '', cageType: '标准间', s, checkIn: '2026-03-01' });
    const okReceipt = r.data.receiptText === receipt && r.data.receiptCsv === specCsv(s);
    const after = await app.invoke('orders:list', {});
    const still = after.ok && after.data.items[0].status === 'checked_in' && !after.data.items[0].settlement;
    const disk = app.readData('orders');
    const noPersist = disk && disk.items[0].status === 'checked_in' && !disk.items[0].settlement;
    return { ok: same && okReceipt && still && noPersist, evidence: `same=${same} receipt=${okReceipt} still=${still} total=${got.totalCents} invoice=${got.invoiceNo} textLen=${(r.data.receiptText || '').length} expLen=${receipt.length}` };
  }));

  await def('B16', 'B', '套餐折扣边界：6 晚 0%、7 晚 10%、14 晚 10%、15 晚 15%、默认离店日 20 晚 15%', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app, { rate: 10000, checkIn: '2026-05-01', checkOut: '2026-05-21' });
    const cases = [['2026-05-07', 6, 0, '无'], ['2026-05-08', 7, 10, '9折'], ['2026-05-15', 14, 10, '9折'], ['2026-05-16', 15, 15, '85折'], [undefined, 20, 15, '85折']];
    const bad = [];
    for (const [out, days, pct, label] of cases) {
      const payload = out ? { orderId: order.id, actualCheckOutDate: out } : { orderId: order.id };
      const r = await app.invoke('orders:previewSettlement', payload);
      if (!r.ok) { bad.push('ERR:' + errCode(r)); continue; }
      const s = specSettlement({ rate: 10000, checkIn: '2026-05-01', actualOut: out || '2026-05-21', extras: [] });
      const g = r.data.settlement;
      if (!(g.days === days && g.discountPct === pct && g.discountLabel === label && g.discountCents === s.discountCents && g.totalCents === s.totalCents && g.actualCheckOutDate === (out || '2026-05-21'))) {
        bad.push(`${out}:${JSON.stringify({ d: g.days, pct: g.discountPct, disc: g.discountCents, total: g.totalCents })}`);
      }
    }
    return { ok: bad.length === 0, evidence: bad.length ? bad.join(' | ') : '5 cases ok (6/7/14/15/20 nights)' };
  }));

  await def('B17', 'B', '1 天短住 max(1) 与默认 actualCheckOutDate=checkOutDate；同日离店结算按 1 天计', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app, { rate: 8800, checkIn: '2026-06-01', checkOut: '2026-06-02' });
    const r1 = await app.invoke('orders:previewSettlement', { orderId: order.id });
    const r2 = await app.invoke('orders:previewSettlement', { orderId: order.id, actualCheckOutDate: '2026-06-01' });
    if (!r1.ok || !r2.ok) return { ok: false, evidence: JSON.stringify({ r1, r2 }).slice(0, 200) };
    const s1 = specSettlement({ rate: 8800, checkIn: '2026-06-01', actualOut: '2026-06-02', extras: [] });
    const s2 = specSettlement({ rate: 8800, checkIn: '2026-06-01', actualOut: '2026-06-01', extras: [] });
    const ok1 = r1.data.settlement.days === 1 && r1.data.settlement.totalCents === s1.totalCents && r1.data.settlement.actualCheckOutDate === '2026-06-02' && r1.data.settlement.invoiceNo === 'INV-20260602-001';
    const ok2 = r2.data.settlement.days === 1 && r2.data.settlement.baseCents === 8800 && r2.data.settlement.totalCents === s2.totalCents && r2.data.settlement.actualCheckOutDate === '2026-06-01' && r2.data.settlement.invoiceNo === 'INV-20260601-001';
    const st = await app.invoke('orders:settle', { orderId: order.id, actualCheckOutDate: '2026-06-01' });
    const ok3 = st.ok && st.data.order.status === 'checked_out' && st.data.settlement.days === 1 && st.data.settlement.totalCents === 8800;
    return { ok: ok1 && ok2 && ok3, evidence: `d1=${r1.data.settlement.days}/${r1.data.settlement.totalCents} d2=${r2.data.settlement.days}/${r2.data.settlement.totalCents} settle=${st.ok}` };
  }));

  await def('B18', 'B', '折扣整数分半进位：8775×7 晚 → 折 6143（截断会得 6142）；8887×15 晚 → 折 19996', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const c1 = await mkCage(app, { dailyRateCents: 8775 });
    const c2 = await mkCage(app, { dailyRateCents: 8887 });
    const o1 = await mkOrder(app, p1.id, c1.id, '2026-07-01', '2026-07-20');
    const o2 = await mkOrder(app, p2.id, c2.id, '2026-07-01', '2026-07-20');
    await must(app.invoke('orders:checkIn', { id: o1.id }));
    await must(app.invoke('orders:checkIn', { id: o2.id }));
    const r1 = await app.invoke('orders:previewSettlement', { orderId: o1.id, actualCheckOutDate: '2026-07-08' });
    const r2 = await app.invoke('orders:previewSettlement', { orderId: o2.id, actualCheckOutDate: '2026-07-16' });
    if (!r1.ok || !r2.ok) return { ok: false, evidence: JSON.stringify({ r1, r2 }).slice(0, 200) };
    const s1 = specSettlement({ rate: 8775, checkIn: '2026-07-01', actualOut: '2026-07-08', extras: [] });
    const s2 = specSettlement({ rate: 8887, checkIn: '2026-07-01', actualOut: '2026-07-16', extras: [] });
    const g1 = r1.data.settlement, g2 = r2.data.settlement;
    const ok = s1.baseCents === 61425 && s1.discountCents === 6143 && g1.baseCents === 61425 && g1.discountCents === 6143 && g1.totalCents === 55282
      && s2.baseCents === 133305 && s2.discountCents === 19996 && g2.baseCents === 133305 && g2.discountCents === 19996 && g2.totalCents === 113309;
    return { ok, evidence: JSON.stringify({ c1: { base: g1.baseCents, disc: g1.discountCents, total: g1.totalCents }, c2: { base: g2.baseCents, disc: g2.discountCents, total: g2.totalCents } }) };
  }));

  await def('B19', 'B', 'orders:settle 落盘 checked_out + settlement 字段 + invoiceNo 序列（同日 001/002）', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const c1 = await mkCage(app, { dailyRateCents: 8800 });
    const c2 = await mkCage(app, { dailyRateCents: 6600, type: '猫别墅' });
    const o1 = await mkOrder(app, p1.id, c1.id, '2026-08-01', '2026-08-05');
    const o2 = await mkOrder(app, p2.id, c2.id, '2026-08-02', '2026-08-05');
    await must(app.invoke('orders:checkIn', { id: o1.id }));
    await must(app.invoke('orders:checkIn', { id: o2.id }));
    const s1 = await app.invoke('orders:settle', { orderId: o1.id });
    const s2 = await app.invoke('orders:settle', { orderId: o2.id });
    if (!s1.ok || !s2.ok) return { ok: false, evidence: JSON.stringify({ e1: errCode(s1), e2: errCode(s2) }) };
    const g1 = s1.data.settlement;
    const ok = s1.data.order.status === 'checked_out' && g1.invoiceNo === 'INV-20260805-001' && typeof g1.settledAt === 'string' && g1.settledAt.length >= 20
      && g1.days === 4 && g1.baseCents === 35200 && g1.discountCents === 0 && g1.totalCents === 35200
      && s2.data.settlement.invoiceNo === 'INV-20260805-002' && s2.data.settlement.days === 3 && s2.data.settlement.baseCents === 19800
      && typeof s1.data.receiptText === 'string' && s1.data.receiptText.indexOf('INV-20260805-001') !== -1 && typeof s1.data.receiptCsv === 'string';
    const disk = app.readData('orders');
    const d1 = disk && disk.items.find((x) => x.id === 'ORD-0001');
    const ok2 = disk && disk.items.length === 2 && d1.status === 'checked_out' && d1.settlement && d1.settlement.invoiceNo === 'INV-20260805-001' && d1.settlement.settledAt === g1.settledAt;
    return { ok: ok && ok2, evidence: `inv=${g1.invoiceNo}/${s2.data.settlement.invoiceNo} settledAt=${String(g1.settledAt).slice(0, 24)} disk=${ok2}` };
  }));

  await def('B20', 'B', 'receiptText 文本小票字节金标准（无折扣无附加 / 8 晚 9 折 + 3 项附加 / 15 晚 85 折 + 空品种）', () => withApp(TARGET, async (app) => {
    const problems = [];
    // 用例 1：无折扣、无附加
    {
      const { order } = await seedOrder(app, { rate: 8800, checkIn: '2026-03-01', checkOut: '2026-03-04', pet: { name: '豆豆', species: 'dog', breed: '柯基' } });
      const r = await app.invoke('orders:previewSettlement', { orderId: order.id });
      if (!r.ok) { problems.push('c1:' + errCode(r)); } else {
        const s = specSettlement({ rate: 8800, checkIn: '2026-03-01', actualOut: '2026-03-04', extras: [] });
        const view = (await app.invoke('orders:list', {})).data.items.find((x) => x.id === order.id);
        const exp = specReceipt({ invoiceNo: 'INV-20260304-001', orderId: order.id, petName: '豆豆', species: 'dog', breed: '柯基', cageCode: view.cageCode, cageType: '标准间', s, checkIn: '2026-03-01' });
        if (r.data.receiptText !== exp) problems.push('c1 mismatch got=' + JSON.stringify(r.data.receiptText) + ' exp=' + JSON.stringify(exp));
      }
    }
    // 用例 2：8 晚 9 折 + 洗澡×1 + 驱虫×2 + 美容×1
    {
      const p = await mkPet(app, { name: '豆豆', species: 'dog', breed: '柯基' });
      const c = await mkCage(app, { code: 'A-01', dailyRateCents: 8800, type: '标准间' });
      const o = await mkOrder(app, p.id, c.id, '2026-08-04', '2026-08-12');
      await must(app.invoke('orders:checkIn', { id: o.id }));
      const extras = [{ code: 'grooming', qty: 1 }, { code: 'bath', qty: 1 }, { code: 'deworm', qty: 2 }];
      const r = await app.invoke('orders:previewSettlement', { orderId: o.id, extraServices: extras });
      if (!r.ok) { problems.push('c2:' + errCode(r)); } else {
        const s = specSettlement({ rate: 8800, checkIn: '2026-08-04', actualOut: '2026-08-12', extras });
        const exp = specReceipt({ invoiceNo: 'INV-20260812-001', orderId: o.id, petName: '豆豆', species: 'dog', breed: '柯基', cageCode: 'A-01', cageType: '标准间', s, checkIn: '2026-08-04' });
        if (r.data.receiptText !== exp) problems.push('c2 mismatch got=' + JSON.stringify(r.data.receiptText) + ' exp=' + JSON.stringify(exp));
      }
    }
    // 用例 3：15 晚 85 折 + 无附加 + 空品种（显示 -）
    {
      const p = await mkPet(app, { name: '咪咪', species: 'cat', breed: '' });
      const c = await mkCage(app, { code: 'B-02', dailyRateCents: 12800, type: '豪华间' });
      const o = await mkOrder(app, p.id, c.id, '2026-09-01', '2026-09-16');
      await must(app.invoke('orders:checkIn', { id: o.id }));
      const r = await app.invoke('orders:previewSettlement', { orderId: o.id });
      if (!r.ok) { problems.push('c3:' + errCode(r)); } else {
        const s = specSettlement({ rate: 12800, checkIn: '2026-09-01', actualOut: '2026-09-16', extras: [] });
        const exp = specReceipt({ invoiceNo: 'INV-20260916-001', orderId: o.id, petName: '咪咪', species: 'cat', breed: '', cageCode: 'B-02', cageType: '豪华间', s, checkIn: '2026-09-01' });
        if (r.data.receiptText !== exp) problems.push('c3 mismatch got=' + JSON.stringify(r.data.receiptText) + ' exp=' + JSON.stringify(exp));
      }
    }
    return { ok: problems.length === 0, evidence: problems.length ? problems.join(' | ').slice(0, 300) : '3 receipt goldens exact' };
  }));

  await def('B21', 'B', 'receiptCsv 字节金标准（含附加/无附加）且 preview 与 settle 输出一致', () => withApp(TARGET, async (app) => {
    const problems = [];
    const p = await mkPet(app, { name: '豆豆', species: 'dog', breed: '柯基' });
    const c1 = await mkCage(app, { code: 'A-01', dailyRateCents: 8800, type: '标准间' });
    const o1 = await mkOrder(app, p.id, c1.id, '2026-08-04', '2026-08-12');
    await must(app.invoke('orders:checkIn', { id: o1.id }));
    const extras = [{ code: 'bath', qty: 1 }, { code: 'deworm', qty: 2 }, { code: 'grooming', qty: 1 }];
    const s1 = specSettlement({ rate: 8800, checkIn: '2026-08-04', actualOut: '2026-08-12', extras });
    const pv = await app.invoke('orders:previewSettlement', { orderId: o1.id, extraServices: extras });
    const st = await app.invoke('orders:settle', { orderId: o1.id, extraServices: extras });
    if (!pv.ok || !st.ok) return { ok: false, evidence: JSON.stringify({ pv: errCode(pv), st: errCode(st) }) };
    if (pv.data.receiptCsv !== specCsv(s1)) problems.push('csv1 preview=' + JSON.stringify(pv.data.receiptCsv));
    if (st.data.receiptCsv !== specCsv(s1)) problems.push('csv1 settle mismatch');
    if (pv.data.receiptCsv !== st.data.receiptCsv) problems.push('preview != settle csv');
    // 无附加无折扣（同日离店 1 天）
    const p2 = await mkPet(app, { name: '旺财', species: 'other', breed: '' });
    const c2 = await mkCage(app, { code: 'C-03', dailyRateCents: 6600, type: '猫别墅' });
    const o2 = await mkOrder(app, p2.id, c2.id, '2026-09-01', '2026-09-03');
    await must(app.invoke('orders:checkIn', { id: o2.id }));
    const st2 = await app.invoke('orders:settle', { orderId: o2.id, actualCheckOutDate: '2026-09-01' });
    if (!st2.ok) problems.push('st2:' + errCode(st2)); else {
      const s2 = specSettlement({ rate: 6600, checkIn: '2026-09-01', actualOut: '2026-09-01', extras: [] });
      if (st2.data.receiptCsv !== specCsv(s2)) problems.push('csv2=' + JSON.stringify(st2.data.receiptCsv));
    }
    return { ok: problems.length === 0, evidence: problems.length ? problems.join(' | ').slice(0, 300) : 'csv goldens exact (with/without extras)' };
  }));

  await def('B22', 'B', 'extraServices 校验：未知 code → EXTRA_SERVICE_UNKNOWN；qty 0/10/1.5、重复 code、非数组 → VALIDATION；输出按目录顺序', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app, { checkIn: '2026-04-01', checkOut: '2026-04-04' });
    const call = (extraServices) => app.invoke('orders:previewSettlement', { orderId: order.id, extraServices });
    const c1 = errCode(await call([{ code: 'spa', qty: 1 }]));
    const c2 = errCode(await call([{ code: 'bath', qty: 0 }]));
    const c3 = errCode(await call([{ code: 'bath', qty: 10 }]));
    const c4 = errCode(await call([{ code: 'bath', qty: 1.5 }]));
    const c5 = errCode(await call([{ code: 'bath', qty: 1 }, { code: 'bath', qty: 2 }]));
    const c6 = errCode(await call('bath'));
    const okOrder = await call([{ code: 'grooming', qty: 1 }, { code: 'bath', qty: 2 }]);
    const codes = okOrder.ok ? okOrder.data.settlement.extras.map((x) => x.code) : ['ERR'];
    const ok = c1 === 'EXTRA_SERVICE_UNKNOWN' && [c2, c3, c4, c5, c6].every((x) => x === 'VALIDATION') && eq(codes, ['bath', 'grooming'])
      && okOrder.data.settlement.extrasTotalCents === 28000 && okOrder.data.settlement.totalCents === 26400 + 28000;
    return { ok, evidence: `${c1},${c2},${c3},${c4},${c5},${c6} order=${codes.join('>')} total=${okOrder.ok && okOrder.data.settlement.totalCents}` };
  }));

  await def('B23', 'B', '结算/预览状态与日期校验：非法日期 INVALID_DATE、早于入住 INVALID_RANGE、reserved/cancelled → ORDER_NOT_CHECKED_IN、不存在 ORDER_NOT_FOUND', () => withApp(TARGET, async (app) => {
    const { pet, cage, order } = await seedOrder(app, { checkIn: '2026-03-10', checkOut: '2026-03-15', doCheckIn: false });
    const a = errCode(await app.invoke('orders:previewSettlement', { orderId: order.id }));
    const o2 = await mkOrder(app, pet.id, cage.id, '2026-04-01', '2026-04-04');
    await must(app.invoke('orders:checkIn', { id: o2.id }));
    const b = errCode(await app.invoke('orders:previewSettlement', { orderId: o2.id, actualCheckOutDate: '2026-02-30' }));
    const c = errCode(await app.invoke('orders:previewSettlement', { orderId: o2.id, actualCheckOutDate: '2026-03-31' }));
    const d = errCode(await app.invoke('orders:settle', { orderId: o2.id, actualCheckOutDate: '2026-02-01' }));
    const e = errCode(await app.invoke('orders:previewSettlement', { orderId: 'ORD-9999' }));
    const f = errCode(await app.invoke('orders:settle', { orderId: order.id }));
    return { ok: a === 'ORDER_NOT_CHECKED_IN' && b === 'INVALID_DATE' && c === 'INVALID_RANGE' && d === 'INVALID_RANGE' && e === 'ORDER_NOT_FOUND' && f === 'ORDER_NOT_CHECKED_IN', evidence: `${a},${b},${c},${d},${e},${f}` };
  }));

  await def('B24', 'B', '结算后锁单：再次 checkIn / settle / care:upsert / care:delete → ORDER_LOCKED；cancel → ORDER_NOT_CANCELLABLE；订单与收入不变', () => withApp(TARGET, async (app) => {
    const { order } = await seedOrder(app, { rate: 8800, checkIn: '2026-04-01', checkOut: '2026-04-04' });
    const c1 = await must(app.invoke('care:upsert', { orderId: order.id, date: '2026-04-01', caregiver: '小张' }));
    const st = await app.invoke('orders:settle', { orderId: order.id });
    if (!st.ok) return { ok: false, evidence: 'settle failed ' + errCode(st) };
    const before = JSON.stringify(app.readData('orders').items[0]);
    const r1 = errCode(await app.invoke('orders:checkIn', { id: order.id }));
    const r2 = errCode(await app.invoke('orders:settle', { orderId: order.id, extraServices: [{ code: 'bath', qty: 2 }] }));
    const r3 = errCode(await app.invoke('care:upsert', { orderId: order.id, date: '2026-04-02', caregiver: '小李' }));
    const r4 = errCode(await app.invoke('care:delete', { id: c1.record.id }));
    const r5 = errCode(await app.invoke('orders:cancel', { id: order.id }));
    const after = JSON.stringify(app.readData('orders').items[0]);
    const rep = await app.invoke('reports:monthly', { month: '2026-04' });
    const ok = r1 === 'ORDER_LOCKED' && r2 === 'ORDER_LOCKED' && r3 === 'ORDER_LOCKED' && r4 === 'ORDER_LOCKED' && r5 === 'ORDER_NOT_CANCELLABLE'
      && before === after && rep.ok && rep.data.settledCount === 1 && rep.data.revenueCents === 26400;
    return { ok, evidence: `${r1},${r2},${r3},${r4},${r5} unchanged=${before === after} rev=${rep.ok && rep.data.revenueCents}` };
  }));

  /* ---- v3 ---- */
  await def('B25', 'B', 'reminders:list 逾期未离店：仅 checked_in 且 today>checkOutDate；按逾期天数降序、orderId 升序；等于离店日不算逾期', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const p3 = await mkPet(app, { name: '旺财' });
    const p4 = await mkPet(app, { name: '小黑' });
    const c1 = await mkCage(app, { code: 'A-01' });
    const c2 = await mkCage(app, { code: 'B-02', type: '豪华间', dailyRateCents: 12800 });
    const c3 = await mkCage(app, { code: 'C-03', type: '猫别墅', dailyRateCents: 6600 });
    const c4 = await mkCage(app, { code: 'D-04', type: '标准间', dailyRateCents: 8800 });
    const o1 = await mkOrder(app, p1.id, c1.id, '2026-04-01', '2026-04-05');   // 逾期 3 天
    const o2 = await mkOrder(app, p2.id, c2.id, '2026-04-01', '2026-04-03');   // 逾期 5 天
    const o3 = await mkOrder(app, p3.id, c3.id, '2026-04-01', '2026-04-04');   // reserved 不算
    const o4 = await mkOrder(app, p4.id, c4.id, '2026-04-01', '2026-04-08');   // 等于 today 不算
    for (const o of [o1, o2, o4]) await must(app.invoke('orders:checkIn', { id: o.id }));
    const r = await app.invoke('reminders:list', { today: '2026-04-08' });
    if (!r.ok) return { ok: false, evidence: JSON.stringify(r) };
    const od = r.data.overdue;
    const ok = od.length === 2 && od[0].orderId === o2.id && od[0].daysOverdue === 5 && od[0].petName === '咪咪' && od[0].cageCode === 'B-02' && od[0].checkOutDate === '2026-04-03'
      && od[1].orderId === o1.id && od[1].daysOverdue === 3 && od[1].petName === '豆豆' && od[1].checkOutDate === '2026-04-05'
      && r.data.counts.overdue === 2 && r.data.today === '2026-04-08' && o3.status === 'reserved';
    return { ok, evidence: JSON.stringify(od) };
  }));

  await def('B26', 'B', 'reminders:list 疫苗 7 日内到期边界：daysLeft 0 与 7 含、8 与 -1 不含、null 不含；按 daysLeft 升序', () => withApp(TARGET, async (app) => {
    const today = '2026-04-10';
    const p1 = await mkPet(app, { name: 'A0', nextVaccineDate: '2026-04-10' });   // 0 含
    const p2 = await mkPet(app, { name: 'A7', nextVaccineDate: '2026-04-17' });   // 7 含
    const p3 = await mkPet(app, { name: 'A8', nextVaccineDate: '2026-04-18' });   // 8 不含
    const p4 = await mkPet(app, { name: 'Am1', nextVaccineDate: '2026-04-09' });  // -1 不含
    const p5 = await mkPet(app, { name: 'Anull', nextVaccineDate: null });        // null 不含
    const p6 = await mkPet(app, { name: 'A2', nextVaccineDate: '2026-04-12' });   // 2 含
    const r = await app.invoke('reminders:list', { today });
    const bad = await app.invoke('reminders:list', { today: '2026-02-30' });
    const miss = await app.invoke('reminders:list', {});
    if (!r.ok) return { ok: false, evidence: JSON.stringify(r) };
    const v = r.data.vaccineDue;
    const ok = v.length === 3 && v[0].petId === p1.id && v[0].daysLeft === 0 && v[1].petId === p6.id && v[1].daysLeft === 2 && v[2].petId === p2.id && v[2].daysLeft === 7
      && v.every((x) => x.petId !== p3.id && x.petId !== p4.id && x.petId !== p5.id) && r.data.counts.vaccineDue === 3
      && errCode(bad) === 'VALIDATION' && errCode(miss) === 'VALIDATION';
    return { ok, evidence: JSON.stringify(v.map((x) => x.petName + ':' + x.daysLeft)) + ' bad=' + errCode(bad) + ' miss=' + errCode(miss) };
  }));

  await def('B27', 'B', 'orders:importCsv 全合法（含 BOM + CRLF）：成功 3 行、创建 reserved 订单 ORD-0001..0003 并保存到文件', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆', ownerPhone: '13800000001' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat', ownerPhone: '13800000002' });
    const c1 = await mkCage(app, { code: 'A-01', dailyRateCents: 8800 });
    const c2 = await mkCage(app, { code: 'B-02', type: '猫别墅', dailyRateCents: 6600 });
    const csvText = '\ufeffpetName,ownerPhone,cageCode,checkInDate,checkOutDate\r\n豆豆,13800000001,A-01,2026-04-01,2026-04-04\r\n咪咪,13800000002,B-02,2026-04-02,2026-04-05\r\n豆豆,13800000001,B-02,2026-04-10,2026-04-12\r\n';
    const r = await app.invoke('orders:importCsv', { csvText });
    if (!r.ok) return { ok: false, evidence: JSON.stringify(r) };
    const d = r.data;
    const ok1 = d.success === 3 && d.failed === 0 && eq(d.created, ['ORD-0001', 'ORD-0002', 'ORD-0003']) && eq(d.errors, []) && d.summary === '成功 3 行，失败 0 行';
    const list = await app.invoke('orders:list', {});
    const items = list.ok ? list.data.items : [];
    const ok2 = items.length === 3 && items.every((o) => o.status === 'reserved') && items[0].nights === 3 && items[0].dailyRateCents === 8800 && items[1].nights === 3 && items[1].dailyRateCents === 6600 && items[2].nights === 2 && items[2].petName === '豆豆' && items[2].cageCode === 'B-02';
    const disk = app.readData('orders');
    const ok3 = disk && disk.seq === 3 && disk.items.length === 3;
    return { ok: ok1 && ok2 && ok3, evidence: JSON.stringify({ success: d.success, failed: d.failed, created: d.created, summary: d.summary, items: items.map((o) => o.id + ':' + o.petName + ':' + o.cageCode) }) };
  }));

  await def('B28', 'B', 'orders:importCsv 坏行混合：坏行跳过并给出行号/错误码，好行照常创建，summary=成功 k 行，失败 m 行', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆', ownerPhone: '13800000001' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat', ownerPhone: '13800000002' });
    await mkCage(app, { code: 'A-01', dailyRateCents: 8800 });
    await mkCage(app, { code: 'B-02', type: '猫别墅', dailyRateCents: 6600 });
    const c3 = await mkCage(app, { code: 'C-03', type: '豪华间', dailyRateCents: 12800 });
    await must(app.invoke('cages:update', { id: c3.id, patch: { active: false } }));
    const rows = [
      '豆豆,13800000001,A-01,2026-05-01,2026-05-04',     // 2 合法 → ORD-0001
      '无名氏,13800000009,A-01,2026-05-06,2026-05-08',   // 3 PET_NOT_FOUND
      '咪咪,13800000002,Z-99,2026-05-06,2026-05-08',     // 4 CAGE_NOT_FOUND
      '咪咪,13800000002,C-03,2026-05-06,2026-05-08',     // 5 CAGE_INACTIVE
      '咪咪,13800000002,B-02,2026-02-30,2026-05-08',     // 6 INVALID_DATE
      '咪咪,13800000002,B-02,2026-05-05,2026-05-05',     // 7 INVALID_RANGE
      '咪咪,13800000002,A-01,2026-05-02,2026-05-05',     // 8 CAGE_BOOKED（撞 ORD-0001）
      '豆豆,13800000001,B-02,2026-05-03,2026-05-06',     // 9 PET_BOOKED（撞 ORD-0001）
      '咪咪,13800000002,B-02,2026-05-01,2026-05-03',     // 10 合法 → ORD-0002
      '豆豆,13800000001,A-01,2026-05-10',                // 11 IMPORT_BAD_ROW（列数 4）
      '',                                                 // 12 空行忽略
      '豆豆,13800000001,A-01,2026-05-11,2026-05-12',     // 13 合法 → ORD-0003
    ];
    const csvText = 'petName,ownerPhone,cageCode,checkInDate,checkOutDate\n' + rows.join('\n') + '\n';
    const r = await app.invoke('orders:importCsv', { csvText });
    if (!r.ok) return { ok: false, evidence: JSON.stringify(r) };
    const d = r.data;
    const expErrors = [[3, 'PET_NOT_FOUND'], [4, 'CAGE_NOT_FOUND'], [5, 'CAGE_INACTIVE'], [6, 'INVALID_DATE'], [7, 'INVALID_RANGE'], [8, 'CAGE_BOOKED'], [9, 'PET_BOOKED'], [11, 'IMPORT_BAD_ROW']];
    const gotErrors = d.errors.map((e) => [e.row, e.code]);
    const ok = d.success === 3 && d.failed === 8 && eq(d.created, ['ORD-0001', 'ORD-0002', 'ORD-0003']) && eq(gotErrors, expErrors) && d.summary === '成功 3 行，失败 8 行';
    return { ok, evidence: JSON.stringify({ success: d.success, failed: d.failed, summary: d.summary, created: d.created, gotErrors }) };
  }));

  await def('B29', 'B', 'reports:monthly JSON 金标准：结算口径（actualCheckOutDate 归属月）、收入/折扣/附加分项、各笼位占用晚数与入住率', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const p3 = await mkPet(app, { name: '旺财' });
    const cA = await mkCage(app, { code: 'A-01', dailyRateCents: 8800, type: '标准间' });
    const cB = await mkCage(app, { code: 'B-02', dailyRateCents: 12800, type: '豪华间' });
    const cC = await mkCage(app, { code: 'C-03', dailyRateCents: 6600, type: '猫别墅' });
    const cD = await mkCage(app, { code: 'D-04', dailyRateCents: 7700, type: '标准间' });
    await must(app.invoke('cages:update', { id: cD.id, patch: { active: false } }));
    // o1: 04-01~04-09 结清（8 晚 9 折 + 洗澡×1）→ 04-09 归属 4 月：70400-7040+8000=71360
    const o1 = await mkOrder(app, p1.id, cA.id, '2026-04-01', '2026-04-09');
    await must(app.invoke('orders:checkIn', { id: o1.id }));
    await must(app.invoke('orders:settle', { orderId: o1.id, extraServices: [{ code: 'bath', qty: 1 }] }));
    // o2: 04-20~05-03 早退 04-25（5 晚无折扣：44000）→ 04-25 归属 4 月；A-01 占 04-20..04-24 共 5 晚
    const o2 = await mkOrder(app, p2.id, cA.id, '2026-04-20', '2026-05-03');
    await must(app.invoke('orders:checkIn', { id: o2.id }));
    await must(app.invoke('orders:settle', { orderId: o2.id, actualCheckOutDate: '2026-04-25' }));
    // o3: 04-10~04-12 reserved（未结算）→ B-02 占 2 晚，无收入
    await mkOrder(app, p3.id, cB.id, '2026-04-10', '2026-04-12');
    // o4: 03-28~04-02 结清 04-02（5 晚 12800=64000，无折扣）→ 04-02 归属 4 月；B-02 4 月占 04-01 共 1 晚
    const o4 = await mkOrder(app, p3.id, cB.id, '2026-03-28', '2026-04-02');
    await must(app.invoke('orders:checkIn', { id: o4.id }));
    await must(app.invoke('orders:settle', { orderId: o4.id }));
    // o5: 04-26~04-28 cancelled → 不计
    const o5 = await mkOrder(app, p1.id, cA.id, '2026-04-26', '2026-04-28');
    await must(app.invoke('orders:cancel', { id: o5.id }));
    const r = await app.invoke('reports:monthly', { month: '2026-04' });
    if (!r.ok) return { ok: false, evidence: JSON.stringify(r) };
    const d = r.data;
    const expCages = [
      { code: 'A-01', type: '标准间', occupiedNights: 13, daysInMonth: 30, occupancyRatePct: 43.3 },
      { code: 'B-02', type: '豪华间', occupiedNights: 3, daysInMonth: 30, occupancyRatePct: 10 },
      { code: 'C-03', type: '猫别墅', occupiedNights: 0, daysInMonth: 30, occupancyRatePct: 0 },
    ];
    const gotCages = d.cages.map((c) => ({ code: c.code, type: c.type, occupiedNights: c.occupiedNights, daysInMonth: c.daysInMonth, occupancyRatePct: c.occupancyRatePct }));
    const ok = d.month === '2026-04' && d.settledCount === 3 && d.revenueCents === 179360 && d.baseCents === 178400 && d.discountCents === 7040 && d.extrasCents === 8000 && eq(gotCages, expCages);
    return { ok, evidence: JSON.stringify({ settledCount: d.settledCount, revenueCents: d.revenueCents, baseCents: d.baseCents, discountCents: d.discountCents, extrasCents: d.extrasCents, cages: gotCages }) };
  }));

  await def('B30', 'B', 'reports:monthlyCsv 字节金标准（active 笼位按 code 升序、1 位小数）+ month 非法 VALIDATION + 空月 28 天', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const p3 = await mkPet(app, { name: '旺财' });
    const cA = await mkCage(app, { code: 'A-01', dailyRateCents: 8800, type: '标准间' });
    const cB = await mkCage(app, { code: 'B-02', dailyRateCents: 12800, type: '豪华间' });
    await mkCage(app, { code: 'C-03', dailyRateCents: 6600, type: '猫别墅' });
    const cD = await mkCage(app, { code: 'D-04', dailyRateCents: 7700, type: '标准间' });
    await must(app.invoke('cages:update', { id: cD.id, patch: { active: false } }));
    const o1 = await mkOrder(app, p1.id, cA.id, '2026-04-01', '2026-04-09');
    await must(app.invoke('orders:checkIn', { id: o1.id }));
    await must(app.invoke('orders:settle', { orderId: o1.id }));
    const o2 = await mkOrder(app, p2.id, cA.id, '2026-04-20', '2026-05-03');
    await must(app.invoke('orders:checkIn', { id: o2.id }));
    await must(app.invoke('orders:settle', { orderId: o2.id, actualCheckOutDate: '2026-04-25' }));
    await mkOrder(app, p3.id, cB.id, '2026-04-10', '2026-04-12');
    const o4 = await mkOrder(app, p3.id, cB.id, '2026-03-28', '2026-04-02');
    await must(app.invoke('orders:checkIn', { id: o4.id }));
    await must(app.invoke('orders:settle', { orderId: o4.id }));
    const r = await app.invoke('reports:monthlyCsv', { month: '2026-04' });
    if (!r.ok) return { ok: false, evidence: JSON.stringify(r) };
    const exp = 'cageCode,cageType,occupiedNights,daysInMonth,occupancyRatePct\nA-01,标准间,13,30,43.3\nB-02,豪华间,3,30,10.0\nC-03,猫别墅,0,30,0.0\n';
    const b1 = errCode(await app.invoke('reports:monthly', { month: '2026-13' }));
    const b2 = errCode(await app.invoke('reports:monthly', { month: '2026-4' }));
    const b3 = errCode(await app.invoke('reports:monthlyCsv', { month: 'bad' }));
    const feb = await app.invoke('reports:monthly', { month: '2026-02' });
    const ok = r.data.month === '2026-04' && r.data.csv === exp && b1 === 'VALIDATION' && b2 === 'VALIDATION' && b3 === 'VALIDATION'
      && feb.ok && feb.data.settledCount === 0 && feb.data.revenueCents === 0 && feb.data.cages.length === 3 && feb.data.cages.every((c) => c.daysInMonth === 28 && c.occupiedNights === 0 && c.occupancyRatePct === 0);
    return { ok, evidence: (r.data.csv === exp ? 'csv exact' : 'csv got=' + JSON.stringify(r.data.csv)) + ` bad=${b1},${b2},${b3} feb=${feb.ok && feb.data.cages[0].daysInMonth}` };
  }));
}

/* ============================================================ C 组（10 项：正确性/边界/安全/跨模块） */
async function runC() {
  await def('C01', 'C', '全链路一致性：建宠物→笼位→订单→入住→多日照护（含异常）→看板→预览→结算→锁单→总览/看板/月报/照护留存', () => withApp(TARGET, async (app) => {
    const p = await mkPet(app, { name: '豆豆', species: 'dog', breed: '柯基' });
    const c = await mkCage(app, { code: 'A-01', dailyRateCents: 8800 });
    const o = await mkOrder(app, p.id, c.id, '2026-04-01', '2026-04-08');
    await must(app.invoke('orders:checkIn', { id: o.id }));
    const c1 = await must(app.invoke('care:upsert', { orderId: o.id, date: '2026-04-01', caregiver: '小张', meals: { breakfast: true, dinner: true } }));
    await must(app.invoke('care:upsert', { orderId: o.id, date: '2026-04-02', caregiver: '小张', walk: true, cleaning: true }));
    await must(app.invoke('care:upsert', { orderId: o.id, date: '2026-04-03', caregiver: '小李', abnormal: true, note: '软便' }));
    const bIn = await app.invoke('board:occupancy', { date: '2026-04-02' });
    const pv = await must(app.invoke('orders:previewSettlement', { orderId: o.id, extraServices: [{ code: 'deworm', qty: 1 }] }));
    const st = await must(app.invoke('orders:settle', { orderId: o.id, extraServices: [{ code: 'deworm', qty: 1 }] }));
    const s = specSettlement({ rate: 8800, checkIn: '2026-04-01', actualOut: '2026-04-08', extras: [{ code: 'deworm', qty: 1 }] });
    const checks = [];
    checks.push(bIn.ok && bIn.data.cages[0].status === 'occupied' && bIn.data.cages[0].orderId === o.id);
    checks.push(pv.settlement.totalCents === s.totalCents && pv.settlement.discountCents === s.discountCents && pv.settlement.invoiceNo === st.settlement.invoiceNo);
    checks.push(st.order.status === 'checked_out' && st.settlement.totalCents === 61440 && st.settlement.discountCents === 6160 && st.settlement.baseCents === 61600);
    const sum = await app.invoke('dashboard:summary', {});
    checks.push(sum.ok && eq(sum.data, { petCount: 1, cageCount: 1, activeCageCount: 1, orderCount: 1, reservedCount: 0, checkedInCount: 0 }));
    const bAfter = await app.invoke('board:occupancy', { date: '2026-04-02' });
    checks.push(bAfter.ok && bAfter.data.cages[0].status === 'free' && bAfter.data.counts.occupied === 0);
    const rep = await app.invoke('reports:monthly', { month: '2026-04' });
    checks.push(rep.ok && rep.data.settledCount === 1 && rep.data.revenueCents === 61440 && rep.data.cages[0].occupiedNights === 7 && rep.data.cages[0].occupancyRatePct === 23.3);
    const care = await app.invoke('care:list', { orderId: o.id });
    checks.push(care.ok && care.data.items.length === 3 && care.data.items[2].abnormal === true && care.data.items[0].id === c1.record.id);
    checks.push(errCode(await app.invoke('care:upsert', { orderId: o.id, date: '2026-04-04', caregiver: '小张' })) === 'ORDER_LOCKED');
    const rm = await app.invoke('reminders:list', { today: '2026-04-09' });
    checks.push(rm.ok && rm.data.counts.overdue === 0 && rm.data.counts.vaccineDue === 0);
    return { ok: checks.every(Boolean), evidence: 'checks=' + checks.map((x) => (x ? '1' : '0')).join('') + ' total=' + st.settlement.totalCents };
  }));

  await def('C02', 'C', '折扣+附加服务整数分矩阵（4 种日租 × 8 种天数 × 3 种附加组合 = 32 组，独立复算零容差；含 settle 与 preview 一致）', () => withApp(TARGET, async (app) => {
    const rates = [8775, 8887, 9999, 6666];
    const daysList = [1, 6, 7, 8, 14, 15, 20, 25];
    const extraVariants = [[], [{ code: 'bath', qty: 2 }], [{ code: 'deworm', qty: 1 }, { code: 'grooming', qty: 3 }]];
    let n = 0;
    const bad = [];
    for (let ri = 0; ri < rates.length; ri++) {
      for (let di = 0; di < daysList.length; di++) {
        const rate = rates[ri], days = daysList[di];
        const checkIn = '2026-' + pad(1 + ri, 2) + '-01';
        const checkOut = addDays(checkIn, 30);
        const actualOut = addDays(checkIn, days);
        const extras = extraVariants[(ri + di) % extraVariants.length];
        const p = await mkPet(app, { name: 'P' + ri + di, ownerPhone: nextPhone() });
        const c = await mkCage(app, { dailyRateCents: rate });
        const o = await mkOrder(app, p.id, c.id, checkIn, checkOut);
        await must(app.invoke('orders:checkIn', { id: o.id }));
        const pv = await app.invoke('orders:previewSettlement', { orderId: o.id, actualCheckOutDate: actualOut, extraServices: extras });
        n += 1;
        if (!pv.ok) { bad.push('pv:' + errCode(pv)); continue; }
        const s = specSettlement({ rate, checkIn, actualOut, extras });
        const g = pv.data.settlement;
        const keys = ['days', 'dailyRateCents', 'baseCents', 'discountPct', 'discountLabel', 'discountCents', 'extrasTotalCents', 'totalCents', 'actualCheckOutDate'];
        const mismatch = keys.filter((k) => g[k] !== s[k]);
        if (mismatch.length || !eq(g.extras, s.extras) || pv.data.receiptCsv !== specCsv(s)) { bad.push(`${rate}x${days}:` + mismatch.join(',') + ' total=' + g.totalCents + '/' + s.totalCents); continue; }
        if (ri === 0 && di % 2 === 0) {
          const st = await app.invoke('orders:settle', { orderId: o.id, actualCheckOutDate: actualOut, extraServices: extras });
          if (!st.ok) { bad.push('st:' + errCode(st)); continue; }
          const gs = st.data.settlement;
          if (gs.totalCents !== s.totalCents || gs.discountCents !== s.discountCents || st.data.receiptCsv !== specCsv(s) || st.data.receiptText !== pv.data.receiptText) bad.push(`settle x ${rate}x${days}`);
        }
      }
    }
    return { ok: bad.length === 0 && n === 32, evidence: bad.length ? bad.slice(0, 4).join(' | ') : `32 combos exact (${n})` };
  }));

  await def('C03', 'C', '双击结算幂等：连续两次 settle 第二次 ORDER_LOCKED；收入只计一次、invoiceNo 不跳号', () => withApp(TARGET, async (app) => {
    const { order, pet, cage } = await seedOrder(app, { rate: 8800, checkIn: '2026-04-01', checkOut: '2026-04-08' });
    const first = await app.invoke('orders:settle', { orderId: order.id, extraServices: [{ code: 'bath', qty: 1 }] });
    const second = await app.invoke('orders:settle', { orderId: order.id, extraServices: [{ code: 'bath', qty: 1 }] });
    const rep1 = await app.invoke('reports:monthly', { month: '2026-04' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const c2 = await mkCage(app, { dailyRateCents: 6600 });
    const o2 = await mkOrder(app, p2.id, c2.id, '2026-04-10', '2026-04-11');
    await must(app.invoke('orders:checkIn', { id: o2.id }));
    const third = await app.invoke('orders:settle', { orderId: o2.id });
    const rep2 = await app.invoke('reports:monthly', { month: '2026-04' });
    if (!first.ok || !third.ok || !rep1.ok || !rep2.ok) return { ok: false, evidence: JSON.stringify({ f: errCode(first), t: errCode(third) }) };
    const ok = errCode(second) === 'ORDER_LOCKED' && first.data.settlement.totalCents === 63440 && rep1.data.settledCount === 1 && rep1.data.revenueCents === 63440
      && first.data.settlement.invoiceNo === 'INV-20260408-001' && third.data.settlement.invoiceNo === 'INV-20260411-002'
      && rep2.data.settledCount === 2 && rep2.data.revenueCents === 63440 + 6600 && pet && cage;
    return { ok, evidence: `second=${errCode(second)} inv=${first.data.settlement.invoiceNo}>${third.data.settlement.invoiceNo} rev=${rep1.data.revenueCents}>${rep2.data.revenueCents}` };
  }));

  await def('C04', 'C', '早退后重订：checked_out 订单按 [入住, 实际离店) 占用；之后日期可再订、区间内仍冲突；照护记录随早退保留', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const cA = await mkCage(app, { code: 'A-01', dailyRateCents: 8800 });
    const cB = await mkCage(app, { code: 'B-02', dailyRateCents: 6600, type: '猫别墅' });
    const o1 = await mkOrder(app, p1.id, cA.id, '2026-08-01', '2026-08-10');
    await must(app.invoke('orders:checkIn', { id: o1.id }));
    await must(app.invoke('care:upsert', { orderId: o1.id, date: '2026-08-01', caregiver: '小张' }));
    await must(app.invoke('care:upsert', { orderId: o1.id, date: '2026-08-02', caregiver: '小张' }));
    const st = await app.invoke('orders:settle', { orderId: o1.id, actualCheckOutDate: '2026-08-04' });
    const okRebook = await app.invoke('orders:create', { petId: p2.id, cageId: cA.id, checkInDate: '2026-08-05', checkOutDate: '2026-08-08' });
    const caged = errCode(await app.invoke('orders:create', { petId: p2.id, cageId: cA.id, checkInDate: '2026-08-02', checkOutDate: '2026-08-03' }));
    const petc = errCode(await app.invoke('orders:create', { petId: p1.id, cageId: cB.id, checkInDate: '2026-08-02', checkOutDate: '2026-08-03' }));
    const adj = await app.invoke('orders:create', { petId: p1.id, cageId: cB.id, checkInDate: '2026-08-04', checkOutDate: '2026-08-06' });
    const care = await app.invoke('care:list', { orderId: o1.id, from: '2026-08-01' });
    const disk = app.readData('orders');
    const d1 = disk && disk.items.find((x) => x.id === o1.id);
    const ok = st.ok && st.data.settlement.days === 3 && st.data.settlement.totalCents === 26400 && okRebook.ok && okRebook.data.order.id === 'ORD-0002'
      && caged === 'CAGE_BOOKED' && petc === 'PET_BOOKED' && adj.ok && care.ok && care.data.items.length === 2 && d1.status === 'checked_out' && d1.settlement.actualCheckOutDate === '2026-08-04';
    return { ok, evidence: `settle=${st.ok && st.data.settlement.totalCents} rebook=${okRebook.ok} caged=${caged} petc=${petc} adj=${adj.ok} care=${care.ok && care.data.items.length}` };
  }));

  await def('C05', 'C', '持久化重启：pets/cages/orders/care 与各 seq 全保留；重启后新建 id 延续（PET-0002/CAGE-002/ORD-0002/CARE-0003）、发票号延续 -002', () => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'petshop-c05-'));
    return (async () => {
      let ids = {};
      let app = await launch({ root: TARGET, userDataDir: dir });
      try {
        const p = await mkPet(app, { name: '豆豆' });
        const c = await mkCage(app, { dailyRateCents: 8800 });
        const o = await mkOrder(app, p.id, c.id, '2026-04-01', '2026-04-04');
        await must(app.invoke('orders:checkIn', { id: o.id }));
        await must(app.invoke('care:upsert', { orderId: o.id, date: '2026-04-01', caregiver: '小张' }));
        await must(app.invoke('care:upsert', { orderId: o.id, date: '2026-04-02', caregiver: '小李', abnormal: true }));
        await must(app.invoke('orders:settle', { orderId: o.id }));
        ids = { pet: p.id, cage: c.id, order: o.id };
      } finally { await app.close(); }
      app = await launch({ root: TARGET, userDataDir: dir });
      try {
        const pets = await app.invoke('pets:list', {});
        const cages = await app.invoke('cages:list', {});
        const orders = await app.invoke('orders:list', {});
        const care = await app.invoke('care:list', {});
        const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
        const c2 = await mkCage(app, { dailyRateCents: 6600 });
        const o2 = await mkOrder(app, p2.id, c2.id, '2026-04-10', '2026-04-11');
        await must(app.invoke('orders:checkIn', { id: o2.id }));
        const c3 = await must(app.invoke('care:upsert', { orderId: o2.id, date: '2026-04-10', caregiver: '小张' }));
        const st2 = await must(app.invoke('orders:settle', { orderId: o2.id }));
        const rep = await app.invoke('reports:monthly', { month: '2026-04' });
        const ok = ids.pet === 'PET-0001' && ids.cage === 'CAGE-001' && ids.order === 'ORD-0001'
          && pets.ok && pets.data.items.length === 1 && pets.data.items[0].name === '豆豆'
          && cages.ok && cages.data.items.length === 1 && orders.ok && orders.data.items.length === 1 && orders.data.items[0].status === 'checked_out' && orders.data.items[0].settlement.totalCents === 26400
          && care.ok && care.data.items.length === 2 && care.data.items[1].abnormal === true
          && p2.id === 'PET-0002' && c2.id === 'CAGE-002' && o2.id === 'ORD-0002' && c3.record.id === 'CARE-0003'
          && st2.settlement.invoiceNo === 'INV-20260411-002' && rep.ok && rep.data.settledCount === 2 && rep.data.revenueCents === 26400 + 6600;
        return { ok, evidence: `p2=${p2.id} c2=${c2.id} o2=${o2.id} care=${c3.record.id} inv=${st2.settlement.invoiceNo} rev=${rep.ok && rep.data.revenueCents}` };
      } finally { await app.close(); }
    })();
  });

  await def('C06', 'C', '安全与视图契约：导航含 7 视图（含 care/board/reports）；window.petShop 仅暴露 invoke/listChannels（24 通道）；renderer 无 require；零 console 错误', () => withApp(TARGET, async (app) => {
    const doc = app.document;
    const views = Array.from(doc.querySelectorAll('#nav button[data-view]')).map((b) => b.getAttribute('data-view'));
    const exp = ['dashboard', 'pets', 'cages', 'orders', 'care', 'board', 'reports'];
    const hasAll = exp.every((v) => views.includes(v));
    const secs = exp.every((v) => doc.querySelector('#view-' + v));
    const keys = app.exposed.petShop ? Object.keys(app.exposed.petShop).sort() : [];
    const chans = app.exposed.petShop && typeof app.exposed.petShop.listChannels === 'function' ? app.exposed.petShop.listChannels() : [];
    const rendered = fs.readFileSync(path.join(TARGET, 'renderer', 'app.js'), 'utf8');
    const noReq = !/\brequire\s*\(/.test(rendered) && typeof app.window.require === 'undefined';
    const preloadSrc = fs.readFileSync(path.join(TARGET, 'preload.js'), 'utf8');
    const onlyBridge = Object.keys(app.exposed).length === 1 && app.exposed.petShop && !('ipcRenderer' in app.exposed.petShop) && preloadSrc.indexOf('exposeInMainWorld') !== -1;
    const ok = hasAll && secs && eq(keys, ['invoke', 'listChannels']) && chans.length === 24 && noReq && onlyBridge && eq(app.consoleErrors, []);
    return { ok, evidence: `views=${views.join(',')} keys=${keys.join(',')} chans=${chans.length} noReq=${noReq} onlyBridge=${onlyBridge} errors=${app.consoleErrors.length}` };
  }));

  await def('C07', 'C', '存储原子写与 .bak 恢复：data 文件只经 *.tmp + rename 覆盖、覆盖前复制 *.bak；care.json/orders.json 损坏后重启从 .bak 恢复', () => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'petshop-c07-'));
    return (async () => {
      let app = await launch({ root: TARGET, userDataDir: dir });
      let log = [];
      try {
        const p = await mkPet(app, { name: '豆豆' });
        const c = await mkCage(app, { dailyRateCents: 8800 });
        await mkOrder(app, p.id, c.id, '2026-04-01', '2026-04-04');
        await mkPet(app, { name: '咪咪', species: 'cat' });
        const o2 = (await app.invoke('orders:list', {})).data.items[0];
        await must(app.invoke('orders:checkIn', { id: o2.id }));
        await must(app.invoke('care:upsert', { orderId: o2.id, date: '2026-04-01', caregiver: '小张' }));
        await must(app.invoke('care:upsert', { orderId: o2.id, date: '2026-04-02', caregiver: '小李' }));
        log = app.fsLog.slice();
      } finally { await app.close(); }
      const dataDir = path.join(dir, 'data');
      const inData = (x) => x && x.path && path.resolve(x.path).startsWith(dataDir + path.sep);
      const writes = log.filter((x) => inData(x) && (x.op === 'writeFileSync' || x.op === 'renameSync' || x.op === 'copyFileSync'));
      const directMainWrites = writes.filter((x) => x.op === 'writeFileSync' && /(orders|cages|pets|care)\.json$/.test(x.path));
      const careTmp = writes.some((x) => x.op === 'writeFileSync' && /care\.json\.tmp$/.test(x.path));
      const careRename = writes.some((x) => x.op === 'renameSync' && /care\.json\.tmp$/.test(x.path) && /care\.json$/.test(x.dst || ''));
      const careBak = writes.some((x) => x.op === 'copyFileSync' && /care\.json$/.test(x.path) && /care\.json\.bak$/.test(x.dst || ''));
      const ordersRename = writes.some((x) => x.op === 'renameSync' && /orders\.json\.tmp$/.test(x.path) && /orders\.json$/.test(x.dst || ''));
      const bakExists = fs.existsSync(path.join(dataDir, 'orders.json.bak')) && fs.existsSync(path.join(dataDir, 'care.json.bak'));
      // 损坏 care.json 与 orders.json
      fs.writeFileSync(path.join(dataDir, 'care.json'), '{BROKEN', 'utf8');
      fs.writeFileSync(path.join(dataDir, 'orders.json'), 'not json at all', 'utf8');
      app = await launch({ root: TARGET, userDataDir: dir });
      try {
        const care = await app.invoke('care:list', {});
        const orders = await app.invoke('orders:list', {});
        const okCare = care.ok && care.data.items.length >= 1 && care.data.items[0].orderId === 'ORD-0001';
        const okOrders = orders.ok && orders.data.items.length >= 1 && orders.data.items[0].id === 'ORD-0001';
        const repaired = app.readData('care') && app.readData('orders');
        const ok = directMainWrites.length === 0 && careTmp && careRename && careBak && ordersRename && bakExists && okCare && okOrders && !!repaired;
        return { ok, evidence: `direct=${directMainWrites.length} tmp=${careTmp} rename=${careRename}/${ordersRename} bakCopy=${careBak} bakExists=${bakExists} recover=${okCare}/${okOrders}` };
      } finally { await app.close(); }
    })();
  });

  await def('C08', 'C', '月报跨月/早退/取消/跨年：2026-12 与 2027-01 两个月的结算归属与笼位占用独立复算', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat' });
    const cA = await mkCage(app, { code: 'A-01', dailyRateCents: 10000, type: '标准间' });
    const cB = await mkCage(app, { code: 'B-02', dailyRateCents: 6600, type: '猫别墅' });
    // o1: A 2026-12-28 ~ 2027-01-05，早退 2027-01-03（6 晚 60000，无折扣）→ 归属 2027-01；Dec 占 4 晚（28..31），Jan 占 2 晚（1,2）
    const o1 = await mkOrder(app, p1.id, cA.id, '2026-12-28', '2027-01-05');
    await must(app.invoke('orders:checkIn', { id: o1.id }));
    await must(app.invoke('orders:settle', { orderId: o1.id, actualCheckOutDate: '2027-01-03' }));
    // o2: B 2026-12-30 ~ 2027-01-10，早退 2026-12-31（1 晚 6600）→ 归属 2026-12；Dec 占 1 晚（30）
    const o2 = await mkOrder(app, p2.id, cB.id, '2026-12-30', '2027-01-10');
    await must(app.invoke('orders:checkIn', { id: o2.id }));
    await must(app.invoke('orders:settle', { orderId: o2.id, actualCheckOutDate: '2026-12-31' }));
    // o3: A 2026-12-01 ~ 2026-12-03 reserved → Dec 占 2 晚，无收入
    await mkOrder(app, p2.id, cA.id, '2026-12-01', '2026-12-03');
    // o4: B 2026-12-05 ~ 2026-12-08 cancelled → 不计
    const o4 = await mkOrder(app, p1.id, cB.id, '2026-12-05', '2026-12-08');
    await must(app.invoke('orders:cancel', { id: o4.id }));
    const dec = await app.invoke('reports:monthly', { month: '2026-12' });
    const jan = await app.invoke('reports:monthly', { month: '2027-01' });
    if (!dec.ok || !jan.ok) return { ok: false, evidence: JSON.stringify({ d: errCode(dec), j: errCode(jan) }) };
    const dA = dec.data.cages.find((x) => x.code === 'A-01'), dB = dec.data.cages.find((x) => x.code === 'B-02');
    const jA = jan.data.cages.find((x) => x.code === 'A-01'), jB = jan.data.cages.find((x) => x.code === 'B-02');
    const ok = dec.data.settledCount === 1 && dec.data.revenueCents === 6600 && dec.data.baseCents === 6600 && dec.data.daysInMonth === undefined
      && dA.occupiedNights === 6 && dA.daysInMonth === 31 && dA.occupancyRatePct === 19.4 && dB.occupiedNights === 1 && dB.occupancyRatePct === 3.2
      && jan.data.settledCount === 1 && jan.data.revenueCents === 60000 && jA.occupiedNights === 2 && jA.daysInMonth === 31 && jA.occupancyRatePct === 6.5 && jB.occupiedNights === 0 && jB.occupancyRatePct === 0;
    return { ok, evidence: JSON.stringify({ dec: { sc: dec.data.settledCount, rev: dec.data.revenueCents, A: dA.occupiedNights + '/' + dA.occupancyRatePct, B: dB.occupiedNights + '/' + dB.occupancyRatePct }, jan: { sc: jan.data.settledCount, rev: jan.data.revenueCents, A: jA.occupiedNights + '/' + jA.occupancyRatePct, B: jB.occupiedNights + '/' + jB.occupancyRatePct } }) };
  }));

  await def('C09', 'C', 'importCsv 批内重复与重复导入：同批同笼同日期冲突、相邻可订；重复导入全部拒绝；表头错误 IMPORT_BAD_HEADER', () => withApp(TARGET, async (app) => {
    const p1 = await mkPet(app, { name: '豆豆', ownerPhone: '13800000001' });
    const p2 = await mkPet(app, { name: '咪咪', species: 'cat', ownerPhone: '13800000002' });
    await mkCage(app, { code: 'A-01', dailyRateCents: 8800 });
    await mkCage(app, { code: 'B-02', dailyRateCents: 6600, type: '猫别墅' });
    const header = 'petName,ownerPhone,cageCode,checkInDate,checkOutDate';
    const csv = header + '\n豆豆,13800000001,A-01,2026-09-01,2026-09-04\n豆豆,13800000001,A-01,2026-09-01,2026-09-04\n咪咪,13800000002,A-01,2026-09-04,2026-09-06\n';
    const r1 = await app.invoke('orders:importCsv', { csvText: csv });
    const r2 = await app.invoke('orders:importCsv', { csvText: csv });
    const badHead = await app.invoke('orders:importCsv', { csvText: 'name,phone,cage,in,out\n豆豆,13800000001,A-01,2026-09-01,2026-09-04\n' });
    const empty = await app.invoke('orders:importCsv', { csvText: '' });
    if (!r1.ok || !r2.ok) return { ok: false, evidence: JSON.stringify({ r1: errCode(r1), r2: errCode(r2) }) };
    const ok = r1.data.success === 2 && r1.data.failed === 1 && eq(r1.data.created, ['ORD-0001', 'ORD-0002']) && eq(r1.data.errors.map((e) => [e.row, e.code]), [[3, 'CAGE_BOOKED']]) && r1.data.summary === '成功 2 行，失败 1 行'
      && r2.data.success === 0 && r2.data.failed === 3 && eq(r2.data.created, []) && eq(r2.data.errors.map((e) => [e.row, e.code]), [[2, 'CAGE_BOOKED'], [3, 'CAGE_BOOKED'], [4, 'CAGE_BOOKED']]) && r2.data.summary === '成功 0 行，失败 3 行'
      && errCode(badHead) === 'IMPORT_BAD_HEADER' && errCode(empty) === 'IMPORT_BAD_HEADER';
    return { ok, evidence: JSON.stringify({ r1: r1.data.summary + ' ' + JSON.stringify(r1.data.created), r2: r2.data.summary, badHead: errCode(badHead), empty: errCode(empty) }) };
  }));

  await def('C10', 'C', '新增模块 UI 流程（jsdom DOM）：订单办理入住→照护表单保存→看板显示占用→结算预览/确认→月报加载/导出 CSV，零 console 错误', () => withApp(TARGET, async (app) => {
    const doc = app.document;
    const p = await mkPet(app, { name: '豆豆' });
    const c = await mkCage(app, { code: 'A-01', dailyRateCents: 8800 });
    const o = await mkOrder(app, p.id, c.id, '2026-04-01', '2026-04-08');
    const steps = [];
    // 1) 订单视图：办理入住
    doc.querySelector('#nav button[data-view="orders"]').click();
    const row = await waitFor(() => doc.querySelector('#order-list tr[data-order-id="ORD-0001"]'));
    steps.push(!!row);
    if (!row) return { ok: false, evidence: 'order row missing' };
    const ciBtn = row.querySelector('button[data-action="checkin-order"]');
    steps.push(!!ciBtn);
    if (ciBtn) ciBtn.click();
    const inRow = await waitFor(() => { const r = doc.querySelector('#order-list tr[data-order-id="ORD-0001"]'); return r && r.getAttribute('data-status') === 'checked_in' ? r : null; });
    steps.push(!!inRow);
    // 2) 每日照护视图：表单保存
    doc.querySelector('#nav button[data-view="care"]').click();
    const careView = await waitFor(() => { const v = doc.querySelector('#view-care'); return v && !v.hidden ? v : null; });
    steps.push(!!careView);
    const form = doc.querySelector('#care-form');
    const sel = form.elements.orderId;
    await waitFor(() => sel && sel.options.length > 0);
    sel.value = 'ORD-0001';
    form.elements.date.value = '2026-04-01';
    form.elements.caregiver.value = '小张';
    form.elements.breakfast.checked = true;
    form.elements.abnormal.checked = true;
    form.elements.note.value = '精神好';
    form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
    const careRow = await waitFor(() => doc.querySelector('#care-list tr[data-care-id="CARE-0001"]'));
    steps.push(!!careRow && careRow.getAttribute('data-abnormal') === '1' && careRow.textContent.indexOf('小张') !== -1);
    // 3) 占用看板
    doc.querySelector('#nav button[data-view="board"]').click();
    const bd = doc.querySelector('#board-date');
    if (bd) { bd.value = '2026-04-02'; bd.dispatchEvent(new app.window.Event('change', { bubbles: true })); }
    const cell = await waitFor(() => doc.querySelector('#board-grid .board-cell[data-cage-code="A-01"][data-status="occupied"]'));
    steps.push(!!cell);
    // 4) 结算预览 + 确认
    doc.querySelector('#nav button[data-view="orders"]').click();
    const inRow2 = await waitFor(() => { const r = doc.querySelector('#order-list tr[data-order-id="ORD-0001"]'); return r && r.querySelector('button[data-action="preview-settlement"]') ? r : null; });
    steps.push(!!inRow2);
    if (inRow2) inRow2.querySelector('button[data-action="preview-settlement"]').click();
    const pvText = await waitFor(() => { const el = doc.querySelector('#settle-preview-text'); return el && el.textContent.indexOf('宠物寄养离店结算单') !== -1 ? el.textContent : null; });
    steps.push(!!pvText && pvText.indexOf('INV-20260408-001') !== -1);
    const totalEl = doc.querySelector('#settle-preview-total');
    steps.push(!!totalEl && totalEl.textContent.indexOf('合计应付') !== -1);
    const stBtn = await waitFor(() => { const r = doc.querySelector('#order-list tr[data-order-id="ORD-0001"]'); return r && r.querySelector('button[data-action="settle-order"]'); });
    steps.push(!!stBtn);
    if (stBtn) stBtn.click();
    const outRow = await waitFor(() => { const r = doc.querySelector('#order-list tr[data-order-id="ORD-0001"]'); return r && r.getAttribute('data-status') === 'checked_out' ? r : null; });
    steps.push(!!outRow);
    // 5) 月报
    doc.querySelector('#nav button[data-view="reports"]').click();
    const rm = doc.querySelector('#report-month');
    if (rm) { rm.value = '2026-04'; }
    const loadBtn = doc.querySelector('button[data-action="load-report"]');
    steps.push(!!loadBtn);
    if (loadBtn) loadBtn.click();
    const repRow = await waitFor(() => doc.querySelector('#report-cages tr[data-report-cage="A-01"]'));
    steps.push(!!repRow);
    const expBtn = doc.querySelector('button[data-action="export-monthly-csv"]');
    if (expBtn) expBtn.click();
    const csvBox = await waitFor(() => { const el = doc.querySelector('#report-csv'); return el && !el.hidden && el.textContent.indexOf('cageCode,cageType,occupiedNights,daysInMonth,occupancyRatePct') === 0 ? el.textContent : null; });
    steps.push(!!csvBox && csvBox.indexOf('A-01,标准间,7,30,23.3') !== -1);
    const ok = steps.every(Boolean) && eq(app.consoleErrors, []);
    return { ok, evidence: 'steps=' + steps.map((x) => (x ? '1' : '0')).join('') + ' errors=' + app.consoleErrors.length + (app.consoleErrors.length ? ' ' + app.consoleErrors[0].slice(0, 120) : '') };
  }));
}

/* ============================================================ S02 / S03 */
async function runS() {
  await def('S02', 'S', 'jsdom 黑盒启动零 console 错误 + 旧版四视图（总览/宠物/笼位/订单）导航可见且互斥', () => withApp(TARGET, async (app) => {
    const doc = app.document;
    const checks = [];
    checks.push(eq(app.consoleErrors, []));
    for (const v of ['dashboard', 'pets', 'cages', 'orders']) {
      const btn = doc.querySelector('#nav button[data-view="' + v + '"]');
      checks.push(!!btn);
      if (btn) { btn.click(); await sleep(30); const sec = doc.querySelector('#view-' + v); checks.push(!!sec && !sec.hidden && sec.classList.contains('active')); }
    }
    const dashBtn = doc.querySelector('#nav button[data-view="dashboard"]');
    if (dashBtn) dashBtn.click();
    await sleep(30);
    checks.push(!doc.querySelector('#view-dashboard').hidden);
    return { ok: checks.every(Boolean), evidence: 'checks=' + checks.map((x) => (x ? '1' : '0')).join('') + ' errors=' + app.consoleErrors.length };
  }));

  await def('S03', 'S', '性能预算：200 次 care:upsert + 30 次 reports:monthly + 50 次 orders:list 在 jsdom 内总耗时 < 4000ms（全部 ok）', () => withApp(TARGET, async (app) => {
    const ids = [];
    for (let i = 0; i < 5; i++) {
      const p = await mkPet(app, { name: 'P' + i, ownerPhone: nextPhone() });
      const c = await mkCage(app, { dailyRateCents: 8000 + i * 100 });
      const o = await mkOrder(app, p.id, c.id, '2026-01-01', '2026-06-01');
      await must(app.invoke('orders:checkIn', { id: o.id }));
      ids.push(o.id);
    }
    const t0 = Date.now();
    let okCount = 0;
    for (let i = 0; i < 40; i++) {
      const date = addDays('2026-02-01', i);
      for (const id of ids) {
        const r = await app.invoke('care:upsert', { orderId: id, date, caregiver: '护工' + (i % 3), meals: { breakfast: true, dinner: true }, walk: i % 2 === 0, weightKg: 8 + i * 0.1, note: 'n' + i });
        if (r && r.ok) okCount += 1;
      }
    }
    const t1 = Date.now();
    let repOk = 0;
    for (let i = 0; i < 30; i++) {
      const r = await app.invoke('reports:monthly', { month: i % 2 === 0 ? '2026-02' : '2026-03' });
      if (r && r.ok && r.data.cages.length === 5) repOk += 1;
    }
    const t2 = Date.now();
    let listOk = 0;
    for (let i = 0; i < 50; i++) { const r = await app.invoke('orders:list', {}); if (r && r.ok && r.data.items.length === 5) listOk += 1; }
    const t3 = Date.now();
    const total = t3 - t0;
    const ok = okCount === 200 && repOk === 30 && listOk === 50 && total < 4000;
    return { ok, evidence: `care200=${t1 - t0}ms(${okCount}/200) report30=${t2 - t1}ms(${repOk}/30) list50=${t3 - t2}ms(${listOk}/50) total=${total}ms` };
  }));
}

(async () => {
  let fatal = null;
  try {
    await runB();
    await runC();
    await runS();
  } catch (e) {
    fatal = String((e && e.stack) || e);
  }
  process.stdout.write(JSON.stringify({ checks: results, fatal }) + '\n');
})();
