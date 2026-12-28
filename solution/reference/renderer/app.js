/* renderer/app.js — 宠物寄养店台账（reference 完整版：既有 4 视图 + 新模块 每日照护 / 占用看板 / 月报表 + 入住/结算/提醒）。
 * 只通过 window.petShop.invoke 通信；无 Node/require/fs 依赖。
 */
(function () {
  'use strict';

  var doc = document;
  function $(sel, root) { return (root || doc).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function currentMonth() { return todayStr().slice(0, 7); }
  function fen(yuan) { return Math.round(Number(yuan) * 100); }
  function yuan(cents) { return (cents / 100).toFixed(2); }

  var STATUS_LABEL = { reserved: '已预订', checked_in: '入住中', checked_out: '已离店', cancelled: '已取消' };
  var SPECIES_LABEL = { dog: '犬', cat: '猫', other: '其他' };

  var state = {
    view: 'dashboard', pets: [], cages: [], orders: [], care: [], board: null, report: null, reminders: null,
    careFilter: { date: '', abnormal: false }, lastSettlement: null,
  };

  function invoke(ch, payload) {
    if (!window.petShop || typeof window.petShop.invoke !== 'function') {
      return Promise.resolve({ ok: false, error: { code: 'NO_BRIDGE', message: 'window.petShop 不可用' } });
    }
    return window.petShop.invoke(ch, payload === undefined ? null : payload);
  }
  function toast(msg, isErr) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'toast' + (msg ? ' show' : '') + (isErr ? ' error' : '');
  }
  function showErr(res) {
    var e = (res && res.error) || { code: 'ERROR', message: '未知错误' };
    toast('[' + e.code + '] ' + e.message, true);
  }

  /* ---------------- 数据加载 ---------------- */
  function loadPets() {
    var q = ($('#pet-search') && $('#pet-search').value || '').trim();
    return invoke('pets:list', q ? { query: q } : {}).then(function (res) {
      if (res && res.ok) state.pets = res.data.items || []; else showErr(res);
    });
  }
  function loadCages() {
    return invoke('cages:list', {}).then(function (res) {
      if (res && res.ok) state.cages = res.data.items || []; else showErr(res);
    });
  }
  function loadOrders() {
    var status = ($('#order-filter-status') && $('#order-filter-status').value) || '';
    var payload = status ? { status: status } : {};
    return invoke('orders:list', payload).then(function (res) {
      if (res && res.ok) state.orders = res.data.items || []; else showErr(res);
    });
  }
  function loadReminders() {
    return invoke('reminders:list', { today: todayStr() }).then(function (res) {
      if (res && res.ok) state.reminders = res.data; else state.reminders = null;
    });
  }
  function loadCare() {
    var payload = {};
    if (state.careFilter.date) payload.date = state.careFilter.date;
    if (state.careFilter.abnormal) payload.abnormal = true;
    return invoke('care:list', payload).then(function (res) {
      if (res && res.ok) state.care = res.data.items || []; else showErr(res);
    });
  }
  function loadBoard() {
    var date = ($('#board-date') && $('#board-date').value) || todayStr();
    return invoke('board:occupancy', { date: date }).then(function (res) {
      if (res && res.ok) state.board = res.data; else showErr(res);
    });
  }
  function loadReport() {
    var month = ($('#report-month') && $('#report-month').value) || currentMonth();
    return invoke('reports:monthly', { month: month }).then(function (res) {
      if (res && res.ok) state.report = res.data; else showErr(res);
    });
  }

  /* ---------------- 渲染 ---------------- */
  function renderSummary() {
    var box = $('#summary-cards');
    if (!box) return;
    var s = state.summary || { petCount: 0, cageCount: 0, activeCageCount: 0, orderCount: 0, reservedCount: 0, checkedInCount: 0 };
    var cards = [
      ['petCount', '宠物数', s.petCount], ['cageCount', '笼位数', s.cageCount], ['activeCageCount', '启用笼位', s.activeCageCount],
      ['orderCount', '订单总数', s.orderCount], ['reservedCount', '已预订', s.reservedCount], ['checkedInCount', '入住中', s.checkedInCount],
    ];
    box.innerHTML = cards.map(function (c) {
      return '<div class="card" data-summary="' + c[0] + '"><div class="k">' + esc(c[1]) + '</div><div class="v">' + esc(c[2]) + '</div></div>';
    }).join('');
  }
  function renderReminders() {
    var badges = $('#reminder-badges');
    var box = $('#dashboard-reminders');
    var r = state.reminders;
    if (badges) {
      if (!r) badges.innerHTML = '';
      else badges.innerHTML =
        '<span class="badge ' + (r.counts.overdue > 0 ? 'bad' : '') + '" data-badge="overdue">逾期未离店 ' + esc(r.counts.overdue) + '</span>' +
        '<span class="badge ' + (r.counts.vaccineDue > 0 ? 'warn' : '') + '" data-badge="vaccineDue">疫苗 7 日内到期 ' + esc(r.counts.vaccineDue) + '</span>';
    }
    if (box) {
      if (!r) { box.innerHTML = '<h3>提醒</h3><div class="muted">提醒不可用</div>'; return; }
      var html = '<h3>提醒（' + esc(r.today) + '）</h3>';
      if (!r.overdue.length && !r.vaccineDue.length) html += '<div class="muted">今日无逾期与疫苗到期提醒</div>';
      r.overdue.forEach(function (o) {
        html += '<div class="reminder-row" data-reminder="overdue" data-order-id="' + esc(o.orderId) + '">逾期未离店：' + esc(o.petName) + '（' + esc(o.orderId) + '，笼位 ' + esc(o.cageCode) + '，应离店 ' + esc(o.checkOutDate) + '，已逾期 ' + esc(o.daysOverdue) + ' 天）</div>';
      });
      r.vaccineDue.forEach(function (v) {
        html += '<div class="reminder-row" data-reminder="vaccine" data-pet-id="' + esc(v.petId) + '">疫苗到期：' + esc(v.petName) + '（' + esc(v.petId) + '，' + esc(v.nextVaccineDate) + '，还剩 ' + esc(v.daysLeft) + ' 天）</div>';
      });
      box.innerHTML = html;
    }
  }
  function renderPets() {
    var tbody = $('#pet-list');
    if (!tbody) return;
    if (!state.pets.length) { tbody.innerHTML = '<tr><td colspan="9" class="muted">暂无宠物档案</td></tr>'; return; }
    tbody.innerHTML = state.pets.map(function (p) {
      return '<tr data-pet-id="' + esc(p.id) + '"><td>' + esc(p.id) + '</td><td>' + esc(p.name) + '</td><td>' + esc(SPECIES_LABEL[p.species] || p.species) + '</td><td>' + esc(p.breed || '-') + '</td><td>' + esc(p.weightKg) + '</td><td>' + esc(p.ownerName) + '</td><td>' + esc(p.ownerPhone) + '</td><td>' + esc(p.nextVaccineDate || '-') + '</td>' +
        '<td class="actions"><button type="button" class="danger" data-action="delete-pet" data-id="' + esc(p.id) + '">删除</button></td></tr>';
    }).join('');
  }
  function renderCages() {
    var tbody = $('#cage-list');
    if (!tbody) return;
    if (!state.cages.length) { tbody.innerHTML = '<tr><td colspan="7" class="muted">暂无笼位</td></tr>'; return; }
    tbody.innerHTML = state.cages.map(function (c) {
      return '<tr data-cage-id="' + esc(c.id) + '"><td>' + esc(c.id) + '</td><td>' + esc(c.code) + '</td><td>' + esc(c.type) + '</td><td>' + esc(c.dailyRateCents) + '</td><td>' + (c.active ? '是' : '否') + '</td><td>' + esc(c.cleaningOn || '-') + '</td>' +
        '<td class="actions"><button type="button" data-action="toggle-cage" data-id="' + esc(c.id) + '" data-active="' + (c.active ? '1' : '0') + '">' + (c.active ? '停用' : '启用') + '</button>' +
        '<button type="button" class="danger" data-action="delete-cage" data-id="' + esc(c.id) + '">删除</button></td></tr>';
    }).join('');
  }
  function renderOrderFormOptions() {
    var petSel = $('#order-form select[name="petId"]');
    var cageSel = $('#order-form select[name="cageId"]');
    if (petSel) {
      var cur = petSel.value;
      petSel.innerHTML = state.pets.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name + '（' + p.id + ' / ' + p.ownerName + '）') + '</option>'; }).join('');
      if (cur) petSel.value = cur;
    }
    if (cageSel) {
      var cur2 = cageSel.value;
      cageSel.innerHTML = state.cages.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.code + ' ' + c.type + '（' + c.dailyRateCents + ' 分/晚' + (c.active ? '' : '，已停用') + '）') + '</option>'; }).join('');
      if (cur2) cageSel.value = cur2;
    }
  }
  function renderOrders() {
    var tbody = $('#order-list');
    if (!tbody) return;
    if (!state.orders.length) { tbody.innerHTML = '<tr><td colspan="9" class="muted">暂无寄养订单</td></tr>'; return; }
    tbody.innerHTML = state.orders.map(function (o) {
      var acts = '';
      if (o.status === 'reserved') {
        acts += '<button type="button" data-action="checkin-order" data-id="' + esc(o.id) + '">办理入住</button>';
        acts += '<button type="button" data-action="cancel-order" data-id="' + esc(o.id) + '">取消</button>';
      } else if (o.status === 'checked_in') {
        acts += '<button type="button" data-action="preview-settlement" data-id="' + esc(o.id) + '">结算预览</button>';
        acts += '<button type="button" class="primary" data-action="settle-order" data-id="' + esc(o.id) + '">离店结算</button>';
      }
      return '<tr data-order-id="' + esc(o.id) + '" data-status="' + esc(o.status) + '"><td>' + esc(o.id) + '</td><td>' + esc(o.petName) + '</td><td>' + esc(o.cageCode) + '</td><td>' + esc(o.checkInDate) + '</td><td>' + esc(o.checkOutDate) + '</td><td>' + esc(o.nights) + '</td><td>' + esc(o.dailyRateCents) + '</td>' +
        '<td><span class="tag ' + esc(o.status) + '">' + esc(STATUS_LABEL[o.status] || o.status) + '</span></td><td class="actions">' + acts + '</td></tr>';
    }).join('');
  }
  function renderSettlePreview() {
    var box = $('#settle-preview');
    if (!box) return;
    var s = state.lastSettlement;
    if (!s) { box.hidden = true; return; }
    box.hidden = false;
    $('#settle-preview-text').textContent = s.receiptText || '';
    $('#settle-preview-total').textContent = '合计应付：' + yuan(s.settlement.totalCents) + '（发票号 ' + s.settlement.invoiceNo + '）';
  }
  function renderCareOptions() {
    var sel = $('#care-form select[name="orderId"]');
    if (!sel) return;
    var cur = sel.value;
    var active = state.orders.filter(function (o) { return o.status === 'checked_in'; });
    sel.innerHTML = active.map(function (o) {
      return '<option value="' + esc(o.id) + '">' + esc(o.id + ' · ' + o.petName + ' · ' + o.cageCode) + '</option>';
    }).join('');
    if (cur && active.some(function (o) { return o.id === cur; })) sel.value = cur;
  }
  function renderCare() {
    var tbody = $('#care-list');
    if (!tbody) return;
    if (!state.care.length) { tbody.innerHTML = '<tr><td colspan="12" class="muted">暂无照护记录</td></tr>'; return; }
    tbody.innerHTML = state.care.map(function (r) {
      var meals = (r.meals.breakfast ? '早' : '·') + (r.meals.lunch ? '午' : '·') + (r.meals.dinner ? '晚' : '·');
      var med = r.medication && r.medication.given ? ('是 ' + esc(r.medication.name || '') + (r.medication.dose ? ' ' + esc(r.medication.dose) : '')) : '否';
      return '<tr data-care-id="' + esc(r.id) + '" data-order-id="' + esc(r.orderId) + '" data-date="' + esc(r.date) + '" data-abnormal="' + (r.abnormal ? '1' : '0') + '"><td>' + esc(r.id) + '</td><td>' + esc(r.orderId) + '</td><td>' + esc(r.date) + '</td><td>' + esc(r.caregiver) + '</td><td>' + meals + '</td><td>' + (r.walk ? '是' : '否') + '</td><td>' + (r.cleaning ? '是' : '否') + '</td><td>' + med + '</td><td>' + esc(r.weightKg == null ? '-' : r.weightKg) + '</td><td>' + (r.abnormal ? '<span class="tag abnormal">异常</span>' : '正常') + '</td><td>' + esc(r.note || '') + '</td>' +
        '<td class="actions"><button type="button" class="danger" data-action="delete-care" data-id="' + esc(r.id) + '">删除</button></td></tr>';
    }).join('');
  }
  function renderBoard() {
    var grid = $('#board-grid');
    var sum = $('#board-summary');
    if (!grid) return;
    var b = state.board;
    if (!b) { grid.innerHTML = '<div class="muted">尚未加载看板</div>'; if (sum) sum.innerHTML = ''; return; }
    if (sum) {
      sum.innerHTML =
        '<div class="card" data-board-count="occupied"><div class="k">占用</div><div class="v">' + esc(b.counts.occupied) + '</div></div>' +
        '<div class="card" data-board-count="cleaning"><div class="k">清洁中</div><div class="v">' + esc(b.counts.cleaning) + '</div></div>' +
        '<div class="card" data-board-count="free"><div class="k">空闲</div><div class="v">' + esc(b.counts.free) + '</div></div>' +
        '<div class="card" data-board-count="total"><div class="k">启用笼位</div><div class="v">' + esc(b.counts.total) + '</div></div>' +
        '<div class="card" data-board-count="rate"><div class="k">占用率(%)</div><div class="v">' + esc(b.occupancyRatePct) + '</div></div>';
    }
    if (!b.cages.length) { grid.innerHTML = '<div class="muted">暂无笼位</div>'; return; }
    grid.innerHTML = b.cages.map(function (c) {
      var label = c.status === 'occupied' ? '占用' : c.status === 'cleaning' ? '清洁中' : '空闲';
      var btn = c.cleaning
        ? '<button type="button" data-action="clear-cleaning" data-cage-id="' + esc(c.cageId) + '">清除清洁</button>'
        : '<button type="button" data-action="set-cleaning" data-cage-id="' + esc(c.cageId) + '" data-date="' + esc(b.date) + '">标记清洁</button>';
      return '<div class="board-cell" data-cage-code="' + esc(c.code) + '" data-cage-id="' + esc(c.cageId) + '" data-status="' + esc(c.status) + '">' +
        '<div class="code">' + esc(c.code) + ' · ' + esc(c.type) + '</div><div class="st">' + label + '</div>' +
        '<div class="who">' + esc(c.orderId ? (c.orderId + ' / ' + c.petName) : (c.cleaning ? '清洁日 ' + b.date : '—')) + '</div>' + btn + '</div>';
    }).join('');
  }
  function renderReport() {
    var sum = $('#report-summary');
    var tbody = $('#report-cages');
    if (!tbody) return;
    var r = state.report;
    if (!r) { if (sum) sum.innerHTML = ''; tbody.innerHTML = '<tr><td colspan="5" class="muted">尚未生成报表</td></tr>'; return; }
    if (sum) {
      sum.innerHTML =
        '<div class="card" data-report="month"><div class="k">月份</div><div class="v">' + esc(r.month) + '</div></div>' +
        '<div class="card" data-report="settledCount"><div class="k">结算单数</div><div class="v">' + esc(r.settledCount) + '</div></div>' +
        '<div class="card" data-report="revenueCents"><div class="k">收入合计(分)</div><div class="v">' + esc(r.revenueCents) + '</div></div>' +
        '<div class="card" data-report="discountCents"><div class="k">折扣合计(分)</div><div class="v">' + esc(r.discountCents) + '</div></div>' +
        '<div class="card" data-report="extrasCents"><div class="k">附加服务(分)</div><div class="v">' + esc(r.extrasCents) + '</div></div>';
    }
    tbody.innerHTML = r.cages.map(function (c) {
      return '<tr data-report-cage="' + esc(c.code) + '"><td>' + esc(c.code) + '</td><td>' + esc(c.type) + '</td><td>' + esc(c.occupiedNights) + '</td><td>' + esc(c.daysInMonth) + '</td><td>' + esc(c.occupancyRatePct.toFixed(1)) + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="muted">暂无启用笼位</td></tr>';
  }

  /* ---------------- 刷新与导航 ---------------- */
  function refreshAll() {
    return Promise.all([
      invoke('dashboard:summary', {}).then(function (res) { if (res && res.ok) state.summary = res.data; }),
      loadPets(), loadCages(), loadOrders(), loadReminders(),
    ]).then(function () {
      renderSummary(); renderReminders(); renderPets(); renderCages(); renderOrderFormOptions(); renderOrders(); renderCareOptions();
      return refreshCurrent();
    });
  }
  function refreshCurrent() {
    if (state.view === 'dashboard') return Promise.resolve();
    if (state.view === 'pets') return loadPets().then(renderPets);
    if (state.view === 'cages') return loadCages().then(renderCages);
    if (state.view === 'orders') return loadOrders().then(function () { renderOrders(); renderCareOptions(); });
    if (state.view === 'care') return loadOrders().then(function () { renderCareOptions(); return loadCare(); }).then(renderCare);
    if (state.view === 'board') return loadBoard().then(renderBoard);
    if (state.view === 'reports') return loadReport().then(renderReport);
    return Promise.resolve();
  }
  function showView(view) {
    state.view = view;
    $$('#nav .nav-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === view); });
    $$('#view-root .view').forEach(function (sec) {
      var on = sec.getAttribute('data-view') === view;
      sec.hidden = !on;
      sec.classList.toggle('active', on);
    });
    return refreshCurrent();
  }

  /* ---------------- 事件 ---------------- */
  function bind() {
    var nav = $('#nav');
    if (nav) nav.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-view]') : null;
      if (btn) { toast(''); showView(btn.getAttribute('data-view')); }
    });

    var petForm = $('#pet-form');
    if (petForm) petForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = petForm.elements;
      var payload = {
        name: f.name.value.trim(), species: f.species.value, breed: f.breed.value.trim(),
        weightKg: Number(f.weightKg.value), ownerName: f.ownerName.value.trim(), ownerPhone: f.ownerPhone.value.trim(),
        nextVaccineDate: f.nextVaccineDate.value ? f.nextVaccineDate.value : null, notes: f.notes.value.trim(),
      };
      invoke('pets:create', payload).then(function (res) {
        if (!res || !res.ok) { showErr(res); return; }
        toast('已新增宠物 ' + res.data.pet.id);
        petForm.reset();
        return refreshAll();
      });
    });
    var petSearch = $('#pet-search');
    if (petSearch) petSearch.addEventListener('input', function () { loadPets().then(renderPets); });
    var petList = $('#pet-list');
    if (petList) petList.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-action]') : null;
      if (!btn) return;
      if (btn.getAttribute('data-action') === 'delete-pet') {
        invoke('pets:delete', { id: btn.getAttribute('data-id') }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; }
          toast('已删除宠物'); return refreshAll();
        });
      }
    });

    var cageForm = $('#cage-form');
    if (cageForm) cageForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = cageForm.elements;
      var payload = { code: f.code.value.trim(), type: f.type.value, dailyRateCents: fen(f.dailyRate.value), notes: f.notes.value.trim() };
      invoke('cages:create', payload).then(function (res) {
        if (!res || !res.ok) { showErr(res); return; }
        toast('已新增笼位 ' + res.data.cage.code);
        cageForm.reset();
        return refreshAll();
      });
    });
    var cageList = $('#cage-list');
    if (cageList) cageList.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-action]') : null;
      if (!btn) return;
      var act = btn.getAttribute('data-action');
      var id = btn.getAttribute('data-id');
      if (act === 'toggle-cage') {
        invoke('cages:update', { id: id, patch: { active: btn.getAttribute('data-active') !== '1' } }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; } return refreshAll();
        });
      } else if (act === 'delete-cage') {
        invoke('cages:delete', { id: id }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; }
          toast('已删除笼位'); return refreshAll();
        });
      }
    });

    var orderForm = $('#order-form');
    if (orderForm) orderForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = orderForm.elements;
      var payload = { petId: f.petId.value, cageId: f.cageId.value, checkInDate: f.checkInDate.value, checkOutDate: f.checkOutDate.value };
      invoke('orders:create', payload).then(function (res) {
        if (!res || !res.ok) { showErr(res); return; }
        toast('已创建订单 ' + res.data.order.id);
        return refreshAll();
      });
    });
    var orderFilter = $('#order-filter-status');
    if (orderFilter) orderFilter.addEventListener('change', function () { loadOrders().then(renderOrders); });
    var orderList = $('#order-list');
    if (orderList) orderList.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-action]') : null;
      if (!btn) return;
      var act = btn.getAttribute('data-action');
      var id = btn.getAttribute('data-id');
      if (act === 'cancel-order') {
        invoke('orders:cancel', { id: id }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; }
          toast('已取消订单 ' + id); return refreshAll();
        });
      } else if (act === 'checkin-order') {
        invoke('orders:checkIn', { id: id }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; }
          toast('已办理入住 ' + id); return refreshAll();
        });
      } else if (act === 'preview-settlement') {
        invoke('orders:previewSettlement', { orderId: id }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; }
          state.lastSettlement = res.data; renderSettlePreview(); toast('已生成结算预览 ' + id);
        });
      } else if (act === 'settle-order') {
        invoke('orders:settle', { orderId: id }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; }
          state.lastSettlement = res.data; renderSettlePreview(); toast('已离店结算 ' + res.data.settlement.invoiceNo);
          return refreshAll();
        });
      }
    });

    var careForm = $('#care-form');
    if (careForm) careForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = careForm.elements;
      var payload = {
        orderId: f.orderId.value, date: f.date.value, caregiver: f.caregiver.value.trim(),
        meals: { breakfast: f.breakfast.checked, lunch: f.lunch.checked, dinner: f.dinner.checked },
        walk: f.walk.checked, cleaning: f.cleaning.checked, abnormal: f.abnormal.checked,
        medication: { given: f.medGiven.checked, name: f.medName.value.trim(), dose: f.medDose.value.trim() },
        weightKg: f.weightKg.value === '' ? null : Number(f.weightKg.value),
        note: f.note.value.trim(),
      };
      invoke('care:upsert', payload).then(function (res) {
        if (!res || !res.ok) { showErr(res); return; }
        toast((res.data.created ? '已新增照护记录 ' : '已更新照护记录 ') + res.data.record.id);
        return loadCare().then(renderCare);
      });
    });
    var careDate = $('#care-filter-date');
    if (careDate) careDate.addEventListener('change', function () { state.careFilter.date = careDate.value; loadCare().then(renderCare); });
    var careAb = $('#care-filter-abnormal');
    if (careAb) careAb.addEventListener('change', function () { state.careFilter.abnormal = careAb.checked; loadCare().then(renderCare); });
    var careList = $('#care-list');
    if (careList) careList.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-action]') : null;
      if (!btn) return;
      if (btn.getAttribute('data-action') === 'delete-care') {
        invoke('care:delete', { id: btn.getAttribute('data-id') }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; }
          toast('已删除照护记录'); return loadCare().then(renderCare);
        });
      }
    });

    var boardDate = $('#board-date');
    if (boardDate) boardDate.addEventListener('change', function () { loadBoard().then(renderBoard); });
    var viewRoot = $('#view-root');
    if (viewRoot) viewRoot.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-action]') : null;
      if (!btn) return;
      var act = btn.getAttribute('data-action');
      if (act === 'load-board') { loadBoard().then(renderBoard); }
      else if (act === 'set-cleaning') {
        var date = btn.getAttribute('data-date') || ($('#board-date') && $('#board-date').value) || todayStr();
        invoke('cages:setCleaning', { cageId: btn.getAttribute('data-cage-id'), date: date }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; }
          return loadCages().then(function () { return loadBoard().then(renderBoard); });
        });
      } else if (act === 'clear-cleaning') {
        invoke('cages:setCleaning', { cageId: btn.getAttribute('data-cage-id'), date: null }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; }
          return loadCages().then(function () { return loadBoard().then(renderBoard); });
        });
      } else if (act === 'load-report') { loadReport().then(renderReport); }
      else if (act === 'export-monthly-csv') {
        var month = ($('#report-month') && $('#report-month').value) || currentMonth();
        invoke('reports:monthlyCsv', { month: month }).then(function (res) {
          if (!res || !res.ok) { showErr(res); return; }
          var box = $('#report-csv');
          if (box) { box.hidden = false; box.textContent = res.data.csv; }
          toast('已导出 ' + month + ' 入住率 CSV');
        });
      }
    });
  }

  function init() {
    var bd = $('#board-date'); if (bd && !bd.value) bd.value = todayStr();
    var rm = $('#report-month'); if (rm && !rm.value) rm.value = currentMonth();
    var cd = $('#care-form input[name="date"]'); if (cd && !cd.value) cd.value = todayStr();
    bind();
    refreshAll();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})();
