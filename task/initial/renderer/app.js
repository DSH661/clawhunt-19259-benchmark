/* renderer/app.js — 宠物寄养店台账（initial 既有系统：总览 / 宠物档案 / 笼位管理 / 寄养订单创建与取消）。
 * 只通过 window.petShop.invoke 通信；无 Node/require/fs 依赖。新模块（每日照护/占用看板/离店结算/提醒/导入/月报）待开发。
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
  function fen(yuan) { return Math.round(Number(yuan) * 100); }

  var STATUS_LABEL = { reserved: '已预订', checked_in: '入住中', checked_out: '已离店', cancelled: '已取消' };
  var SPECIES_LABEL = { dog: '犬', cat: '猫', other: '其他' };

  var state = { view: 'dashboard', pets: [], cages: [], orders: [], summary: null };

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
        acts += '<button type="button" data-action="cancel-order" data-id="' + esc(o.id) + '">取消</button>';
      }
      return '<tr data-order-id="' + esc(o.id) + '" data-status="' + esc(o.status) + '"><td>' + esc(o.id) + '</td><td>' + esc(o.petName) + '</td><td>' + esc(o.cageCode) + '</td><td>' + esc(o.checkInDate) + '</td><td>' + esc(o.checkOutDate) + '</td><td>' + esc(o.nights) + '</td><td>' + esc(o.dailyRateCents) + '</td>' +
        '<td><span class="tag ' + esc(o.status) + '">' + esc(STATUS_LABEL[o.status] || o.status) + '</span></td><td class="actions">' + acts + '</td></tr>';
    }).join('');
  }

  function refreshAll() {
    return Promise.all([
      invoke('dashboard:summary', {}).then(function (res) { if (res && res.ok) state.summary = res.data; }),
      loadPets(), loadCages(), loadOrders(),
    ]).then(function () {
      renderSummary(); renderPets(); renderCages(); renderOrderFormOptions(); renderOrders();
      return refreshCurrent();
    });
  }
  function refreshCurrent() {
    if (state.view === 'pets') return loadPets().then(renderPets);
    if (state.view === 'cages') return loadCages().then(renderCages);
    if (state.view === 'orders') return loadOrders().then(renderOrders);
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
          if (!res || !res.ok) { showErr(res); return; }
          return refreshAll();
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
      }
    });
  }

  function init() {
    bind();
    refreshAll();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})();
