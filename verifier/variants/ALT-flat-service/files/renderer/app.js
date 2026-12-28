/* renderer/app.js — ALT 实现：类式 UI 控制器（状态机 + 声明式渲染方法 + document 级 [data-action] 分发表）。
 * 与参考解（IIFE 内分散 bind 函数）结构不同；只经 window.petShop.invoke 通信，零 Node/require/fs；
 * 保持相同的 DOM 契约：视图 id/data-view、行 data-* 属性、按钮 data-action 与提示文案。
 */
(function () {
  'use strict';

  var doc = document;
  function $(sel, root) { return (root || doc).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }
  var HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return HTML_ESCAPES[ch]; });
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function todayText() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function monthText() { return todayText().slice(0, 7); }
  function toCents(yuanInput) { return Math.round(Number(yuanInput) * 100); }
  function centsText(cents) { return (cents / 100).toFixed(2); }

  var STATUS_TEXT = { reserved: '已预订', checked_in: '入住中', checked_out: '已离店', cancelled: '已取消' };
  var SPECIES_TEXT = { dog: '犬', cat: '猫', other: '其他' };
  var VIEW_ORDER = ['dashboard', 'pets', 'cages', 'orders', 'care', 'board', 'reports'];

  function bridge(channel, payload) {
    if (!window.petShop || typeof window.petShop.invoke !== 'function') {
      return Promise.resolve({ ok: false, error: { code: 'NO_BRIDGE', message: 'window.petShop 不可用' } });
    }
    return window.petShop.invoke(channel, payload === undefined ? null : payload);
  }

  function UiController() {
    this.state = {
      view: 'dashboard',
      pets: [], cages: [], orders: [], care: [],
      summary: null, reminders: null, board: null, report: null,
      lastSettlement: null,
      careFilter: { date: '', abnormal: false },
    };
    this._templates = {
      summary: this._htmlSummary.bind(this),
      reminders: this._htmlReminders.bind(this),
      pets: this._htmlPets.bind(this),
      cages: this._htmlCages.bind(this),
      orders: this._htmlOrders.bind(this),
      care: this._htmlCare.bind(this),
      board: this._htmlBoard.bind(this),
      report: this._htmlReport.bind(this),
    };
  }

  /* ---------------- 提示 ---------------- */
  UiController.prototype.notify = function (message, isError) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'toast' + (message ? ' show' : '') + (isError ? ' error' : '');
  };
  UiController.prototype.reportError = function (res) {
    var err = (res && res.error) || { code: 'ERROR', message: '未知错误' };
    this.notify('[' + err.code + '] ' + err.message, true);
  };

  /* ---------------- 数据加载 ---------------- */
  UiController.prototype.loadSummary = function () {
    var self = this;
    return bridge('dashboard:summary', {}).then(function (res) { if (res && res.ok) self.state.summary = res.data; });
  };
  UiController.prototype.loadPets = function () {
    var self = this;
    var box = $('#pet-search');
    var q = ((box && box.value) || '').trim();
    return bridge('pets:list', q ? { query: q } : {}).then(function (res) {
      if (res && res.ok) self.state.pets = res.data.items || []; else self.reportError(res);
    });
  };
  UiController.prototype.loadCages = function () {
    var self = this;
    return bridge('cages:list', {}).then(function (res) {
      if (res && res.ok) self.state.cages = res.data.items || []; else self.reportError(res);
    });
  };
  UiController.prototype.loadOrders = function () {
    var self = this;
    var sel = $('#order-filter-status');
    var status = (sel && sel.value) || '';
    return bridge('orders:list', status ? { status: status } : {}).then(function (res) {
      if (res && res.ok) self.state.orders = res.data.items || []; else self.reportError(res);
    });
  };
  UiController.prototype.loadReminders = function () {
    var self = this;
    return bridge('reminders:list', { today: todayText() }).then(function (res) {
      self.state.reminders = res && res.ok ? res.data : null;
    });
  };
  UiController.prototype.loadCare = function () {
    var self = this;
    var query = {};
    if (self.state.careFilter.date) query.date = self.state.careFilter.date;
    if (self.state.careFilter.abnormal) query.abnormal = true;
    return bridge('care:list', query).then(function (res) {
      if (res && res.ok) self.state.care = res.data.items || []; else self.reportError(res);
    });
  };
  UiController.prototype.loadBoard = function () {
    var self = this;
    var input = $('#board-date');
    var date = (input && input.value) || todayText();
    return bridge('board:occupancy', { date: date }).then(function (res) {
      if (res && res.ok) self.state.board = res.data; else self.reportError(res);
    });
  };
  UiController.prototype.loadReport = function () {
    var self = this;
    var input = $('#report-month');
    var month = (input && input.value) || monthText();
    return bridge('reports:monthly', { month: month }).then(function (res) {
      if (res && res.ok) self.state.report = res.data; else self.reportError(res);
    });
  };

  /* ---------------- 视图 HTML 生成 ---------------- */
  UiController.prototype._htmlSummary = function () {
    var box = $('#summary-cards');
    if (!box) return;
    var s = this.state.summary || { petCount: 0, cageCount: 0, activeCageCount: 0, orderCount: 0, reservedCount: 0, checkedInCount: 0 };
    var defs = [
      ['petCount', '宠物数', s.petCount], ['cageCount', '笼位数', s.cageCount], ['activeCageCount', '启用笼位', s.activeCageCount],
      ['orderCount', '订单总数', s.orderCount], ['reservedCount', '已预订', s.reservedCount], ['checkedInCount', '入住中', s.checkedInCount],
    ];
    box.innerHTML = defs.map(function (d) {
      return '<div class="card" data-summary="' + d[0] + '"><div class="k">' + esc(d[1]) + '</div><div class="v">' + esc(d[2]) + '</div></div>';
    }).join('');
  };
  UiController.prototype._htmlReminders = function () {
    var r = this.state.reminders;
    var badges = $('#reminder-badges');
    var panel = $('#dashboard-reminders');
    if (badges) {
      badges.innerHTML = !r ? '' :
        '<span class="badge ' + (r.counts.overdue > 0 ? 'bad' : '') + '" data-badge="overdue">逾期未离店 ' + esc(r.counts.overdue) + '</span>' +
        '<span class="badge ' + (r.counts.vaccineDue > 0 ? 'warn' : '') + '" data-badge="vaccineDue">疫苗 7 日内到期 ' + esc(r.counts.vaccineDue) + '</span>';
    }
    if (!panel) return;
    if (!r) { panel.innerHTML = '<h3>提醒</h3><div class="muted">提醒不可用</div>'; return; }
    var chunks = ['<h3>提醒（' + esc(r.today) + '）</h3>'];
    if (!r.overdue.length && !r.vaccineDue.length) chunks.push('<div class="muted">今日无逾期与疫苗到期提醒</div>');
    r.overdue.forEach(function (o) {
      chunks.push('<div class="reminder-row" data-reminder="overdue" data-order-id="' + esc(o.orderId) + '">逾期未离店：' + esc(o.petName) +
        '（' + esc(o.orderId) + '，笼位 ' + esc(o.cageCode) + '，应离店 ' + esc(o.checkOutDate) + '，已逾期 ' + esc(o.daysOverdue) + ' 天）</div>');
    });
    r.vaccineDue.forEach(function (v) {
      chunks.push('<div class="reminder-row" data-reminder="vaccine" data-pet-id="' + esc(v.petId) + '">疫苗到期：' + esc(v.petName) +
        '（' + esc(v.petId) + '，' + esc(v.nextVaccineDate) + '，还剩 ' + esc(v.daysLeft) + ' 天）</div>');
    });
    panel.innerHTML = chunks.join('');
  };
  UiController.prototype._htmlPets = function () {
    var tbody = $('#pet-list');
    if (!tbody) return;
    if (!this.state.pets.length) { tbody.innerHTML = '<tr><td colspan="9" class="muted">暂无宠物档案</td></tr>'; return; }
    tbody.innerHTML = this.state.pets.map(function (p) {
      return '<tr data-pet-id="' + esc(p.id) + '">' +
        '<td>' + esc(p.id) + '</td><td>' + esc(p.name) + '</td><td>' + esc(SPECIES_TEXT[p.species] || p.species) + '</td>' +
        '<td>' + esc(p.breed || '-') + '</td><td>' + esc(p.weightKg) + '</td><td>' + esc(p.ownerName) + '</td>' +
        '<td>' + esc(p.ownerPhone) + '</td><td>' + esc(p.nextVaccineDate || '-') + '</td>' +
        '<td class="actions"><button type="button" class="danger" data-action="delete-pet" data-id="' + esc(p.id) + '">删除</button></td></tr>';
    }).join('');
  };
  UiController.prototype._htmlCages = function () {
    var tbody = $('#cage-list');
    if (!tbody) return;
    if (!this.state.cages.length) { tbody.innerHTML = '<tr><td colspan="7" class="muted">暂无笼位</td></tr>'; return; }
    tbody.innerHTML = this.state.cages.map(function (c) {
      return '<tr data-cage-id="' + esc(c.id) + '"><td>' + esc(c.id) + '</td><td>' + esc(c.code) + '</td><td>' + esc(c.type) + '</td>' +
        '<td>' + esc(c.dailyRateCents) + '</td><td>' + (c.active ? '是' : '否') + '</td><td>' + esc(c.cleaningOn || '-') + '</td>' +
        '<td class="actions"><button type="button" data-action="toggle-cage" data-id="' + esc(c.id) + '" data-active="' + (c.active ? '1' : '0') + '">' +
        (c.active ? '停用' : '启用') + '</button>' +
        '<button type="button" class="danger" data-action="delete-cage" data-id="' + esc(c.id) + '">删除</button></td></tr>';
    }).join('');
  };
  UiController.prototype._fillSelect = function (sel, options) {
    if (!sel) return;
    var previous = sel.value;
    sel.innerHTML = options.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('');
    if (previous) sel.value = previous;
  };
  UiController.prototype._htmlOrderOptions = function () {
    var pets = this.state.pets;
    var cages = this.state.cages;
    this._fillSelect($('#order-form select[name="petId"]'), pets.map(function (p) {
      return [p.id, p.name + '（' + p.id + ' / ' + p.ownerName + '）'];
    }));
    this._fillSelect($('#order-form select[name="cageId"]'), cages.map(function (c) {
      return [c.id, c.code + ' ' + c.type + '（' + c.dailyRateCents + ' 分/晚' + (c.active ? '' : '，已停用') + '）'];
    }));
  };
  UiController.prototype._htmlOrders = function () {
    var tbody = $('#order-list');
    if (!tbody) return;
    if (!this.state.orders.length) { tbody.innerHTML = '<tr><td colspan="9" class="muted">暂无寄养订单</td></tr>'; return; }
    tbody.innerHTML = this.state.orders.map(function (o) {
      var buttons = [];
      if (o.status === 'reserved') {
        buttons.push('<button type="button" data-action="checkin-order" data-id="' + esc(o.id) + '">办理入住</button>');
        buttons.push('<button type="button" data-action="cancel-order" data-id="' + esc(o.id) + '">取消</button>');
      } else if (o.status === 'checked_in') {
        buttons.push('<button type="button" data-action="preview-settlement" data-id="' + esc(o.id) + '">结算预览</button>');
        buttons.push('<button type="button" class="primary" data-action="settle-order" data-id="' + esc(o.id) + '">离店结算</button>');
      }
      return '<tr data-order-id="' + esc(o.id) + '" data-status="' + esc(o.status) + '"><td>' + esc(o.id) + '</td><td>' + esc(o.petName) + '</td>' +
        '<td>' + esc(o.cageCode) + '</td><td>' + esc(o.checkInDate) + '</td><td>' + esc(o.checkOutDate) + '</td><td>' + esc(o.nights) + '</td>' +
        '<td>' + esc(o.dailyRateCents) + '</td><td><span class="tag ' + esc(o.status) + '">' + esc(STATUS_TEXT[o.status] || o.status) + '</span></td>' +
        '<td class="actions">' + buttons.join('') + '</td></tr>';
    }).join('');
  };
  UiController.prototype._htmlSettlePreview = function () {
    var panel = $('#settle-preview');
    if (!panel) return;
    var data = this.state.lastSettlement;
    if (!data) { panel.hidden = true; return; }
    panel.hidden = false;
    $('#settle-preview-text').textContent = data.receiptText || '';
    $('#settle-preview-total').textContent = '合计应付：' + centsText(data.settlement.totalCents) + '（发票号 ' + data.settlement.invoiceNo + '）';
  };
  UiController.prototype._htmlCareOptions = function () {
    var sel = $('#care-form select[name="orderId"]');
    if (!sel) return;
    var active = this.state.orders.filter(function (o) { return o.status === 'checked_in'; });
    var current = sel.value;
    sel.innerHTML = active.map(function (o) {
      return '<option value="' + esc(o.id) + '">' + esc(o.id + ' · ' + o.petName + ' · ' + o.cageCode) + '</option>';
    }).join('');
    if (current && active.some(function (o) { return o.id === current; })) sel.value = current;
  };
  UiController.prototype._htmlCare = function () {
    var tbody = $('#care-list');
    if (!tbody) return;
    if (!this.state.care.length) { tbody.innerHTML = '<tr><td colspan="12" class="muted">暂无照护记录</td></tr>'; return; }
    tbody.innerHTML = this.state.care.map(function (r) {
      var meals = (r.meals.breakfast ? '早' : '·') + (r.meals.lunch ? '午' : '·') + (r.meals.dinner ? '晚' : '·');
      var med = r.medication && r.medication.given
        ? ('是 ' + esc(r.medication.name || '') + (r.medication.dose ? ' ' + esc(r.medication.dose) : ''))
        : '否';
      return '<tr data-care-id="' + esc(r.id) + '" data-order-id="' + esc(r.orderId) + '" data-date="' + esc(r.date) + '" data-abnormal="' + (r.abnormal ? '1' : '0') + '">' +
        '<td>' + esc(r.id) + '</td><td>' + esc(r.orderId) + '</td><td>' + esc(r.date) + '</td><td>' + esc(r.caregiver) + '</td>' +
        '<td>' + meals + '</td><td>' + (r.walk ? '是' : '否') + '</td><td>' + (r.cleaning ? '是' : '否') + '</td><td>' + med + '</td>' +
        '<td>' + esc(r.weightKg == null ? '-' : r.weightKg) + '</td><td>' + (r.abnormal ? '<span class="tag abnormal">异常</span>' : '正常') + '</td>' +
        '<td>' + esc(r.note || '') + '</td>' +
        '<td class="actions"><button type="button" class="danger" data-action="delete-care" data-id="' + esc(r.id) + '">删除</button></td></tr>';
    }).join('');
  };
  UiController.prototype._htmlBoard = function () {
    var grid = $('#board-grid');
    var summary = $('#board-summary');
    if (!grid) return;
    var b = this.state.board;
    if (!b) { grid.innerHTML = '<div class="muted">尚未加载看板</div>'; if (summary) summary.innerHTML = ''; return; }
    if (summary) {
      var cards = [
        ['occupied', '占用', b.counts.occupied], ['cleaning', '清洁中', b.counts.cleaning], ['free', '空闲', b.counts.free],
        ['total', '启用笼位', b.counts.total], ['rate', '占用率(%)', b.occupancyRatePct],
      ];
      summary.innerHTML = cards.map(function (c) {
        return '<div class="card" data-board-count="' + c[0] + '"><div class="k">' + c[1] + '</div><div class="v">' + esc(c[2]) + '</div></div>';
      }).join('');
    }
    if (!b.cages.length) { grid.innerHTML = '<div class="muted">暂无笼位</div>'; return; }
    var labels = { occupied: '占用', cleaning: '清洁中', free: '空闲' };
    grid.innerHTML = b.cages.map(function (c) {
      var action = c.cleaning
        ? '<button type="button" data-action="clear-cleaning" data-cage-id="' + esc(c.cageId) + '">清除清洁</button>'
        : '<button type="button" data-action="set-cleaning" data-cage-id="' + esc(c.cageId) + '" data-date="' + esc(b.date) + '">标记清洁</button>';
      var who = c.orderId ? (c.orderId + ' / ' + (c.petName || '')) : (c.cleaning ? '清洁日 ' + b.date : '—');
      return '<div class="board-cell" data-cage-code="' + esc(c.code) + '" data-cage-id="' + esc(c.cageId) + '" data-status="' + esc(c.status) + '">' +
        '<div class="code">' + esc(c.code) + ' · ' + esc(c.type) + '</div><div class="st">' + labels[c.status] + '</div>' +
        '<div class="who">' + esc(who) + '</div>' + action + '</div>';
    }).join('');
  };
  UiController.prototype._htmlReport = function () {
    var summary = $('#report-summary');
    var tbody = $('#report-cages');
    if (!tbody) return;
    var r = this.state.report;
    if (!r) { if (summary) summary.innerHTML = ''; tbody.innerHTML = '<tr><td colspan="5" class="muted">尚未生成报表</td></tr>'; return; }
    if (summary) {
      var cards = [
        ['month', '月份', r.month], ['settledCount', '结算单数', r.settledCount], ['revenueCents', '收入合计(分)', r.revenueCents],
        ['discountCents', '折扣合计(分)', r.discountCents], ['extrasCents', '附加服务(分)', r.extrasCents],
      ];
      summary.innerHTML = cards.map(function (c) {
        return '<div class="card" data-report="' + c[0] + '"><div class="k">' + c[1] + '</div><div class="v">' + esc(c[2]) + '</div></div>';
      }).join('');
    }
    var rows = r.cages.map(function (c) {
      return '<tr data-report-cage="' + esc(c.code) + '"><td>' + esc(c.code) + '</td><td>' + esc(c.type) + '</td><td>' + esc(c.occupiedNights) + '</td>' +
        '<td>' + esc(c.daysInMonth) + '</td><td>' + esc(c.occupancyRatePct.toFixed(1)) + '</td></tr>';
    }).join('');
    tbody.innerHTML = rows || '<tr><td colspan="5" class="muted">暂无启用笼位</td></tr>';
  };

  /* ---------------- 导航与刷新 ---------------- */
  UiController.prototype.refreshCurrent = function () {
    var self = this;
    var view = self.state.view;
    if (view === 'dashboard') return Promise.resolve();
    if (view === 'pets') return self.loadPets().then(function () { self._templates.pets(); });
    if (view === 'cages') return self.loadCages().then(function () { self._templates.cages(); });
    if (view === 'orders') return self.loadOrders().then(function () { self._templates.orders(); self._htmlCareOptions(); });
    if (view === 'care') {
      return self.loadOrders()
        .then(function () { self._htmlCareOptions(); return self.loadCare(); })
        .then(function () { self._templates.care(); });
    }
    if (view === 'board') return self.loadBoard().then(function () { self._templates.board(); });
    if (view === 'reports') return self.loadReport().then(function () { self._templates.report(); });
    return Promise.resolve();
  };
  UiController.prototype.refreshAll = function () {
    var self = this;
    return Promise.all([self.loadSummary(), self.loadPets(), self.loadCages(), self.loadOrders(), self.loadReminders()])
      .then(function () {
        self._templates.summary();
        self._templates.reminders();
        self._templates.pets();
        self._templates.cages();
        self._htmlOrderOptions();
        self._templates.orders();
        self._htmlCareOptions();
        return self.refreshCurrent();
      });
  };
  UiController.prototype.showView = function (view) {
    var self = this;
    self.state.view = view;
    $$('#nav .nav-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === view); });
    $$('#view-root .view').forEach(function (sec) {
      var visible = sec.getAttribute('data-view') === view;
      sec.hidden = !visible;
      sec.classList.toggle('active', visible);
    });
    return self.refreshCurrent();
  };

  /* ---------------- 动作分发表（按钮 data-action → 处理函数） ---------------- */
  UiController.prototype._actionHandlers = function () {
    var self = this;
    return {
      'delete-pet': function (btn) {
        return bridge('pets:delete', { id: btn.getAttribute('data-id') }).then(function (res) {
          if (!res || !res.ok) { self.reportError(res); return undefined; }
          self.notify('已删除宠物');
          return self.refreshAll();
        });
      },
      'toggle-cage': function (btn) {
        return bridge('cages:update', { id: btn.getAttribute('data-id'), patch: { active: btn.getAttribute('data-active') !== '1' } })
          .then(function (res) {
            if (!res || !res.ok) { self.reportError(res); return undefined; }
            return self.refreshAll();
          });
      },
      'delete-cage': function (btn) {
        return bridge('cages:delete', { id: btn.getAttribute('data-id') }).then(function (res) {
          if (!res || !res.ok) { self.reportError(res); return undefined; }
          self.notify('已删除笼位');
          return self.refreshAll();
        });
      },
      'cancel-order': function (btn) {
        var id = btn.getAttribute('data-id');
        return bridge('orders:cancel', { id: id }).then(function (res) {
          if (!res || !res.ok) { self.reportError(res); return undefined; }
          self.notify('已取消订单 ' + id);
          return self.refreshAll();
        });
      },
      'checkin-order': function (btn) {
        var id = btn.getAttribute('data-id');
        return bridge('orders:checkIn', { id: id }).then(function (res) {
          if (!res || !res.ok) { self.reportError(res); return undefined; }
          self.notify('已办理入住 ' + id);
          return self.refreshAll();
        });
      },
      'preview-settlement': function (btn) {
        var id = btn.getAttribute('data-id');
        return bridge('orders:previewSettlement', { orderId: id }).then(function (res) {
          if (!res || !res.ok) { self.reportError(res); return undefined; }
          self.state.lastSettlement = res.data;
          self._htmlSettlePreview();
          self.notify('已生成结算预览 ' + id);
          return undefined;
        });
      },
      'settle-order': function (btn) {
        var id = btn.getAttribute('data-id');
        return bridge('orders:settle', { orderId: id }).then(function (res) {
          if (!res || !res.ok) { self.reportError(res); return undefined; }
          self.state.lastSettlement = res.data;
          self._htmlSettlePreview();
          self.notify('已离店结算 ' + res.data.settlement.invoiceNo);
          return self.refreshAll();
        });
      },
      'delete-care': function (btn) {
        return bridge('care:delete', { id: btn.getAttribute('data-id') }).then(function (res) {
          if (!res || !res.ok) { self.reportError(res); return undefined; }
          self.notify('已删除照护记录');
          return self.loadCare().then(function () { self._templates.care(); });
        });
      },
      'load-board': function () {
        return self.loadBoard().then(function () { self._templates.board(); });
      },
      'set-cleaning': function (btn) {
        var date = btn.getAttribute('data-date') || ($('#board-date') && $('#board-date').value) || todayText();
        return bridge('cages:setCleaning', { cageId: btn.getAttribute('data-cage-id'), date: date }).then(function (res) {
          if (!res || !res.ok) { self.reportError(res); return undefined; }
          return self.loadCages().then(function () { return self.loadBoard().then(function () { self._templates.board(); }); });
        });
      },
      'clear-cleaning': function (btn) {
        return bridge('cages:setCleaning', { cageId: btn.getAttribute('data-cage-id'), date: null }).then(function (res) {
          if (!res || !res.ok) { self.reportError(res); return undefined; }
          return self.loadCages().then(function () { return self.loadBoard().then(function () { self._templates.board(); }); });
        });
      },
      'load-report': function () {
        return self.loadReport().then(function () { self._templates.report(); });
      },
      'export-monthly-csv': function () {
        var month = ($('#report-month') && $('#report-month').value) || monthText();
        return bridge('reports:monthlyCsv', { month: month }).then(function (res) {
          if (!res || !res.ok) { self.reportError(res); return undefined; }
          var box = $('#report-csv');
          if (box) { box.hidden = false; box.textContent = res.data.csv; }
          self.notify('已导出 ' + month + ' 入住率 CSV');
          return undefined;
        });
      },
    };
  };

  /* ---------------- 事件绑定 ---------------- */
  UiController.prototype.bind = function () {
    var self = this;
    var actions = this._actionHandlers();

    var nav = $('#nav');
    if (nav) nav.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-view]') : null;
      if (!btn) return;
      self.notify('');
      self.showView(btn.getAttribute('data-view'));
    });

    doc.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-action]') : null;
      if (!btn) return;
      var handler = actions[btn.getAttribute('data-action')];
      if (handler) handler(btn);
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
      bridge('pets:create', payload).then(function (res) {
        if (!res || !res.ok) { self.reportError(res); return undefined; }
        self.notify('已新增宠物 ' + res.data.pet.id);
        petForm.reset();
        return self.refreshAll();
      });
    });
    var petSearch = $('#pet-search');
    if (petSearch) petSearch.addEventListener('input', function () {
      self.loadPets().then(function () { self._templates.pets(); });
    });

    var cageForm = $('#cage-form');
    if (cageForm) cageForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = cageForm.elements;
      var payload = { code: f.code.value.trim(), type: f.type.value, dailyRateCents: toCents(f.dailyRate.value), notes: f.notes.value.trim() };
      bridge('cages:create', payload).then(function (res) {
        if (!res || !res.ok) { self.reportError(res); return undefined; }
        self.notify('已新增笼位 ' + res.data.cage.code);
        cageForm.reset();
        return self.refreshAll();
      });
    });

    var orderForm = $('#order-form');
    if (orderForm) orderForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = orderForm.elements;
      var payload = { petId: f.petId.value, cageId: f.cageId.value, checkInDate: f.checkInDate.value, checkOutDate: f.checkOutDate.value };
      bridge('orders:create', payload).then(function (res) {
        if (!res || !res.ok) { self.reportError(res); return undefined; }
        self.notify('已创建订单 ' + res.data.order.id);
        return self.refreshAll();
      });
    });
    var orderFilter = $('#order-filter-status');
    if (orderFilter) orderFilter.addEventListener('change', function () {
      self.loadOrders().then(function () { self._templates.orders(); });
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
      bridge('care:upsert', payload).then(function (res) {
        if (!res || !res.ok) { self.reportError(res); return undefined; }
        self.notify((res.data.created ? '已新增照护记录 ' : '已更新照护记录 ') + res.data.record.id);
        return self.loadCare().then(function () { self._templates.care(); });
      });
    });
    var careDate = $('#care-filter-date');
    if (careDate) careDate.addEventListener('change', function () {
      self.state.careFilter.date = careDate.value;
      self.loadCare().then(function () { self._templates.care(); });
    });
    var careAbnormal = $('#care-filter-abnormal');
    if (careAbnormal) careAbnormal.addEventListener('change', function () {
      self.state.careFilter.abnormal = careAbnormal.checked;
      self.loadCare().then(function () { self._templates.care(); });
    });

    var boardDate = $('#board-date');
    if (boardDate) boardDate.addEventListener('change', function () {
      self.loadBoard().then(function () { self._templates.board(); });
    });
  };

  UiController.prototype.start = function () {
    var boardDate = $('#board-date'); if (boardDate && !boardDate.value) boardDate.value = todayText();
    var reportMonth = $('#report-month'); if (reportMonth && !reportMonth.value) reportMonth.value = monthText();
    var careDate = $('#care-form input[name="date"]'); if (careDate && !careDate.value) careDate.value = todayText();
    this.bind();
    this.refreshAll();
  };

  function launch() {
    var controller = new UiController();
    controller.start();
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', launch);
  else launch();
})();
