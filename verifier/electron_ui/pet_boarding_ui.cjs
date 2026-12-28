/* #19259 真实 Electron UI 场景（宠物寄养店台账）：legacy=既有 4 视图流程；full=+ 入住/照护/看板/结算/月报。
 * 供 build\19259\env\scripts\electron_ui_test.cjs 使用（ctx = {page, app, shot, step, sleep, expectText, log, result}）。
 */
'use strict';

module.exports = async function (ctx, info) {
  const { page, shot, step, sleep, expectText } = ctx;
  const mode = (info && info.mode) || 'legacy';
  const hasNew = !!(info && info.hasNewModule);

  await step('render: 首屏中文标题 + 既有 4 视图导航', async () => {
    await page.waitForSelector('#nav', { timeout: 15000 });
    await expectText('宠物寄养店台账');
    const views = await page.evaluate(() => Array.from(document.querySelectorAll('#nav button[data-view]')).map((b) => b.getAttribute('data-view')));
    for (const v of ['dashboard', 'pets', 'cages', 'orders']) if (!views.includes(v)) throw new Error('missing legacy view ' + v);
    const title = await page.title();
    return { title, views };
  });
  await shot('01-initial');

  await step('pets: 表单新增宠物 → 列表出现 PET-0001', async () => {
    await page.click('#nav button[data-view="pets"]');
    await page.waitForSelector('#view-pets:not([hidden])');
    await page.fill('#pet-form input[name="name"]', '豆豆');
    await page.selectOption('#pet-form select[name="species"]', 'dog');
    await page.fill('#pet-form input[name="breed"]', '柯基');
    await page.fill('#pet-form input[name="weightKg"]', '8.5');
    await page.fill('#pet-form input[name="ownerName"]', '王女士');
    await page.fill('#pet-form input[name="ownerPhone"]', '13800000001');
    await page.fill('#pet-form input[name="nextVaccineDate"]', '2026-04-02');
    await page.click('#pet-form button[type="submit"]');
    await page.waitForSelector('#pet-list tr[data-pet-id="PET-0001"]', { timeout: 8000 });
    const row = await page.locator('#pet-list tr[data-pet-id="PET-0001"]').innerText();
    if (!row.includes('豆豆') || !row.includes('柯基')) throw new Error('pet row text mismatch: ' + row);
    return { row: row.replace(/\s+/g, ' ').slice(0, 80) };
  });
  await shot('02-pet-added');

  await step('cages: 表单新增笼位 → 列表出现 CAGE-001 A-01（88 元 → 8800 分）', async () => {
    await page.click('#nav button[data-view="cages"]');
    await page.waitForSelector('#view-cages:not([hidden])');
    await page.fill('#cage-form input[name="code"]', 'A-01');
    await page.selectOption('#cage-form select[name="type"]', '标准间');
    await page.fill('#cage-form input[name="dailyRate"]', '88');
    await page.click('#cage-form button[type="submit"]');
    await page.waitForSelector('#cage-list tr[data-cage-id="CAGE-001"]', { timeout: 8000 });
    const row = await page.locator('#cage-list tr[data-cage-id="CAGE-001"]').innerText();
    if (!row.includes('A-01') || !row.includes('8800')) throw new Error('cage row text mismatch: ' + row);
    return { row: row.replace(/\s+/g, ' ').slice(0, 80) };
  });
  await shot('03-cage-added');

  await step('orders: 新建寄养订单（2026-04-01 → 2026-04-09，8 晚）→ ORD-0001 reserved', async () => {
    await page.click('#nav button[data-view="orders"]');
    await page.waitForSelector('#view-orders:not([hidden])');
    await page.waitForFunction(() => {
      const p = document.querySelector('#order-form select[name="petId"]');
      const c = document.querySelector('#order-form select[name="cageId"]');
      return p && c && p.options.length > 0 && c.options.length > 0;
    });
    await page.selectOption('#order-form select[name="petId"]', 'PET-0001');
    await page.selectOption('#order-form select[name="cageId"]', 'CAGE-001');
    await page.fill('#order-form input[name="checkInDate"]', '2026-04-01');
    await page.fill('#order-form input[name="checkOutDate"]', '2026-04-09');
    await page.click('#order-form button[type="submit"]');
    await page.waitForSelector('#order-list tr[data-order-id="ORD-0001"][data-status="reserved"]', { timeout: 8000 });
    const row = await page.locator('#order-list tr[data-order-id="ORD-0001"]').innerText();
    if (!row.includes('豆豆') || !row.includes('A-01') || !row.includes('8')) throw new Error('order row text mismatch: ' + row);
    return { row: row.replace(/\s+/g, ' ').slice(0, 100) };
  });
  await shot('04-order-created');

  if (mode !== 'full' || !hasNew) {
    await step('legacy: 新模块未实现（care:list → NOT_IMPLEMENTED；无办理入住按钮/无 care 视图）', async () => {
      const probe = await page.evaluate(() => window.petShop.invoke('care:list', {}));
      if (!probe || probe.ok !== false || !probe.error || probe.error.code !== 'NOT_IMPLEMENTED') throw new Error('expected NOT_IMPLEMENTED, got ' + JSON.stringify(probe));
      const chk = await page.evaluate(() => {
        const anyView = !!document.querySelector('#view-care, #view-board, #view-reports');
        const btn = !!document.querySelector('#order-list button[data-action="checkin-order"]');
        const cancel = !!document.querySelector('#order-list tr[data-order-id="ORD-0001"] button[data-action="cancel-order"]');
        const totalCh = (window.petShop.listChannels ? window.petShop.listChannels() : []).length;
        return { anyView, btn, cancel, totalCh };
      });
      if (chk.anyView || chk.btn || !chk.cancel) throw new Error('legacy DOM unexpected: ' + JSON.stringify(chk));
      return { probe: probe.error.code, ...chk };
    });
    await step('legacy: 取消订单按钮 → cancelled', async () => {
      await page.click('#order-list tr[data-order-id="ORD-0001"] button[data-action="cancel-order"]');
      await page.waitForSelector('#order-list tr[data-order-id="ORD-0001"][data-status="cancelled"]', { timeout: 8000 });
      return { status: 'cancelled' };
    });
    await shot('05-legacy-cancelled');
    return;
  }

  await step('full: 办理入住 → 订单行 checked_in（出现结算预览/离店结算按钮）', async () => {
    await page.click('#order-list tr[data-order-id="ORD-0001"] button[data-action="checkin-order"]');
    await page.waitForSelector('#order-list tr[data-order-id="ORD-0001"][data-status="checked_in"]', { timeout: 8000 });
    const info = await page.evaluate(() => {
      const r = document.querySelector('#order-list tr[data-order-id="ORD-0001"]');
      return { preview: !!r.querySelector('button[data-action="preview-settlement"]'), settle: !!r.querySelector('button[data-action="settle-order"]') };
    });
    if (!info.preview || !info.settle) throw new Error('settlement buttons missing');
    return info;
  });
  await shot('05-checked-in');

  await step('full: 每日照护打卡（2026-04-01 / 小张 / 早餐+清洁）→ CARE-0001', async () => {
    await page.click('#nav button[data-view="care"]');
    await page.waitForSelector('#view-care:not([hidden])');
    await page.waitForFunction(() => {
      const s = document.querySelector('#care-form select[name="orderId"]');
      return s && Array.from(s.options).some((o) => o.value === 'ORD-0001');
    }, null, { timeout: 8000 });
    await page.selectOption('#care-form select[name="orderId"]', 'ORD-0001');
    await page.fill('#care-form input[name="date"]', '2026-04-01');
    await page.fill('#care-form input[name="caregiver"]', '小张');
    await page.check('#care-form input[name="breakfast"]');
    await page.check('#care-form input[name="cleaning"]');
    await page.fill('#care-form input[name="note"]', '精神好');
    await page.click('#care-form button[type="submit"]');
    await page.waitForSelector('#care-list tr[data-care-id="CARE-0001"]', { timeout: 8000 });
    const row = await page.locator('#care-list tr[data-care-id="CARE-0001"]').innerText();
    if (!row.includes('小张') || !row.includes('2026-04-01')) throw new Error('care row mismatch: ' + row);
    return { row: row.replace(/\s+/g, ' ').slice(0, 110) };
  });
  await shot('06-care-saved');

  await step('full: 占用看板（2026-04-01）→ A-01 occupied，计数/占用率显示', async () => {
    await page.click('#nav button[data-view="board"]');
    await page.waitForSelector('#view-board:not([hidden])');
    await page.evaluate(() => {
      const el = document.querySelector('#board-date');
      el.value = '2026-04-01';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForSelector('#board-grid .board-cell[data-cage-code="A-01"][data-status="occupied"]', { timeout: 8000 });
    const summary = await page.locator('#board-summary').innerText();
    if (!summary.includes('1')) throw new Error('board summary missing occupied=1: ' + summary);
    return { summary: summary.replace(/\s+/g, ' ').slice(0, 110) };
  });
  await shot('07-board');

  await step('full: 结算预览 → 文本小票（INV-20260409-001 / 合计应付 ¥633.60）', async () => {
    await page.click('#nav button[data-view="orders"]');
    await page.waitForSelector('#order-list tr[data-order-id="ORD-0001"] button[data-action="preview-settlement"]', { timeout: 8000 });
    await page.click('#order-list tr[data-order-id="ORD-0001"] button[data-action="preview-settlement"]');
    await page.waitForSelector('#settle-preview:not([hidden])', { timeout: 8000 });
    await page.waitForFunction(() => {
      const el = document.querySelector('#settle-preview-text');
      return el && el.textContent.includes('宠物寄养离店结算单');
    }, null, { timeout: 8000 });
    const text = await page.locator('#settle-preview-text').innerText();
    const total = await page.locator('#settle-preview-total').innerText();
    if (!text.includes('INV-20260409-001') || !text.includes('633.60') || !text.includes('70.40') || !text.includes('9折') || !text.includes('套餐折扣') || !text.includes('宠物寄养离店结算单')) {
      throw new Error('receipt preview mismatch: ' + text.replace(/\n/g, ' | '));
    }
    if (!total.includes('633.60') || !total.includes('发票号 INV-20260409-001')) throw new Error('preview total mismatch: ' + total);
    return { invoice: 'INV-20260409-001', total: total.replace(/\s+/g, ' ').slice(0, 80) };
  });
  await shot('08-settle-preview');

  await step('full: 离店结算 → 订单行 checked_out（锁单）', async () => {
    await page.click('#order-list tr[data-order-id="ORD-0001"] button[data-action="settle-order"]');
    await page.waitForSelector('#order-list tr[data-order-id="ORD-0001"][data-status="checked_out"]', { timeout: 8000 });
    const info = await page.evaluate(() => {
      const r = document.querySelector('#order-list tr[data-order-id="ORD-0001"]');
      return { status: r.getAttribute('data-status'), buttons: r.querySelectorAll('button[data-action]').length, previewHidden: document.querySelector('#settle-preview').hidden };
    });
    if (info.status !== 'checked_out') throw new Error('not checked_out');
    return info;
  });
  await shot('09-settled');

  await step('full: 月报表（2026-04）→ A-01 行（占 8 晚/30 天/26.7%）+ 导出 CSV', async () => {
    await page.click('#nav button[data-view="reports"]');
    await page.waitForSelector('#view-reports:not([hidden])');
    await page.fill('#report-month', '2026-04');
    await page.click('button[data-action="load-report"]');
    await page.waitForSelector('#report-cages tr[data-report-cage="A-01"]', { timeout: 8000 });
    const row = await page.locator('#report-cages tr[data-report-cage="A-01"]').innerText();
    if (!row.includes('8') || !row.includes('30') || !row.includes('26.7')) throw new Error('monthly row mismatch: ' + row);
    const summary = await page.locator('#report-summary').innerText();
    if (!summary.includes('63360')) throw new Error('report revenue mismatch: ' + summary.replace(/\s+/g, ' '));
    await page.click('button[data-action="export-monthly-csv"]');
    await page.waitForSelector('#report-csv:not([hidden])', { timeout: 8000 });
    const csv = await page.locator('#report-csv').innerText();
    if (!csv.startsWith('cageCode,cageType,occupiedNights,daysInMonth,occupancyRatePct') || !csv.includes('A-01,标准间,8,30,26.7')) {
      throw new Error('monthly csv mismatch: ' + csv.slice(0, 160));
    }
    return { row: row.replace(/\s+/g, ' ').slice(0, 80), csvLine: csv.split('\n')[1] };
  });
  await shot('10-report');
};
