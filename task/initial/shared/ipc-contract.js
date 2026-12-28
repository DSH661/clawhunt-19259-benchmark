/* shared/ipc-contract.js — IPC 通道名、错误码、业务常量与响应信封（initial 与 reference 共用，冻结）。
 * 所有 invoke 通道统一返回信封：{ ok: true, data } | { ok: false, error: { code, message, details? } }。
 */
'use strict';

const CHANNELS = Object.freeze({
  // ---- 既有通道（initial 已实现） ----
  DASHBOARD_SUMMARY: 'dashboard:summary',
  PETS_LIST: 'pets:list',
  PETS_CREATE: 'pets:create',
  PETS_UPDATE: 'pets:update',
  PETS_DELETE: 'pets:delete',
  CAGES_LIST: 'cages:list',
  CAGES_CREATE: 'cages:create',
  CAGES_UPDATE: 'cages:update',
  CAGES_DELETE: 'cages:delete',
  ORDERS_LIST: 'orders:list',
  ORDERS_CREATE: 'orders:create',
  ORDERS_CANCEL: 'orders:cancel',
  // ---- 新模块通道（initial 未注册 handler；reference 实现） ----
  CAGES_SET_CLEANING: 'cages:setCleaning',
  ORDERS_CHECK_IN: 'orders:checkIn',
  ORDERS_PREVIEW_SETTLEMENT: 'orders:previewSettlement',
  ORDERS_SETTLE: 'orders:settle',
  ORDERS_IMPORT_CSV: 'orders:importCsv',
  CARE_LIST: 'care:list',
  CARE_UPSERT: 'care:upsert',
  CARE_DELETE: 'care:delete',
  BOARD_OCCUPANCY: 'board:occupancy',
  REMINDERS_LIST: 'reminders:list',
  REPORTS_MONTHLY: 'reports:monthly',
  REPORTS_MONTHLY_CSV: 'reports:monthlyCsv',
});

const LEGACY_CHANNELS = Object.freeze([
  CHANNELS.DASHBOARD_SUMMARY,
  CHANNELS.PETS_LIST, CHANNELS.PETS_CREATE, CHANNELS.PETS_UPDATE, CHANNELS.PETS_DELETE,
  CHANNELS.CAGES_LIST, CHANNELS.CAGES_CREATE, CHANNELS.CAGES_UPDATE, CHANNELS.CAGES_DELETE,
  CHANNELS.ORDERS_LIST, CHANNELS.ORDERS_CREATE, CHANNELS.ORDERS_CANCEL,
]);

const NEW_CHANNELS = Object.freeze([
  CHANNELS.CAGES_SET_CLEANING,
  CHANNELS.ORDERS_CHECK_IN, CHANNELS.ORDERS_PREVIEW_SETTLEMENT, CHANNELS.ORDERS_SETTLE, CHANNELS.ORDERS_IMPORT_CSV,
  CHANNELS.CARE_LIST, CHANNELS.CARE_UPSERT, CHANNELS.CARE_DELETE,
  CHANNELS.BOARD_OCCUPANCY, CHANNELS.REMINDERS_LIST,
  CHANNELS.REPORTS_MONTHLY, CHANNELS.REPORTS_MONTHLY_CSV,
]);

const ALL_CHANNELS = Object.freeze([...LEGACY_CHANNELS, ...NEW_CHANNELS]);

const ERROR_CODES = Object.freeze({
  VALIDATION: 'VALIDATION',
  NOT_FOUND: 'NOT_FOUND',
  PET_NOT_FOUND: 'PET_NOT_FOUND',
  PET_HAS_ORDERS: 'PET_HAS_ORDERS',
  CAGE_NOT_FOUND: 'CAGE_NOT_FOUND',
  CAGE_CODE_DUPLICATE: 'CAGE_CODE_DUPLICATE',
  CAGE_IN_USE: 'CAGE_IN_USE',
  CAGE_INACTIVE: 'CAGE_INACTIVE',
  CAGE_BOOKED: 'CAGE_BOOKED',
  PET_BOOKED: 'PET_BOOKED',
  INVALID_DATE: 'INVALID_DATE',
  INVALID_RANGE: 'INVALID_RANGE',
  ORDER_NOT_FOUND: 'ORDER_NOT_FOUND',
  ORDER_NOT_CANCELLABLE: 'ORDER_NOT_CANCELLABLE',
  ORDER_STATE_INVALID: 'ORDER_STATE_INVALID',
  ORDER_NOT_CHECKED_IN: 'ORDER_NOT_CHECKED_IN',
  ORDER_LOCKED: 'ORDER_LOCKED',
  CARE_NOT_FOUND: 'CARE_NOT_FOUND',
  CARE_DATE_OUT_OF_RANGE: 'CARE_DATE_OUT_OF_RANGE',
  EXTRA_SERVICE_UNKNOWN: 'EXTRA_SERVICE_UNKNOWN',
  IMPORT_BAD_HEADER: 'IMPORT_BAD_HEADER',
  IMPORT_BAD_ROW: 'IMPORT_BAD_ROW',
  NOT_IMPLEMENTED: 'NOT_IMPLEMENTED',
  INTERNAL: 'INTERNAL',
});

const SPECIES = Object.freeze(['dog', 'cat', 'other']);
const SPECIES_LABEL = Object.freeze({ dog: '犬', cat: '猫', other: '其他' });
const CAGE_TYPES = Object.freeze(['标准间', '豪华间', '猫别墅']);
const ORDER_STATUS = Object.freeze({ RESERVED: 'reserved', CHECKED_IN: 'checked_in', CHECKED_OUT: 'checked_out', CANCELLED: 'cancelled' });
const ORDER_STATUS_LABEL = Object.freeze({ reserved: '已预订', checked_in: '入住中', checked_out: '已离店', cancelled: '已取消' });

/* 附加服务价目表（整数分） */
const SERVICE_CATALOG = Object.freeze({
  bath: Object.freeze({ code: 'bath', name: '洗澡', unitCents: 8000 }),
  deworm: Object.freeze({ code: 'deworm', name: '驱虫', unitCents: 6000 }),
  grooming: Object.freeze({ code: 'grooming', name: '美容', unitCents: 12000 }),
});
const SERVICE_ORDER = Object.freeze(['bath', 'deworm', 'grooming']);

/* 套餐折扣（按住宿天数，降序匹配；pct 为整数百分比，折扣额 = floor((base*pct + 50) / 100)） */
const DISCOUNT_RULES = Object.freeze([
  Object.freeze({ minNights: 15, pct: 15, label: '85折' }),
  Object.freeze({ minNights: 7, pct: 10, label: '9折' }),
]);

/* 批量导入预约 CSV 的固定表头 */
const IMPORT_CSV_HEADER = Object.freeze(['petName', 'ownerPhone', 'cageCode', 'checkInDate', 'checkOutDate']);
const IMPORT_CSV_HEADER_LINE = IMPORT_CSV_HEADER.join(',');

function ok(data) {
  return { ok: true, data: data === undefined ? null : data };
}

function fail(code, message, details) {
  const err = { code, message: message || code };
  if (details !== undefined) err.details = details;
  return { ok: false, error: err };
}

function isChannel(ch) {
  return ALL_CHANNELS.indexOf(ch) !== -1;
}

module.exports = {
  CHANNELS, LEGACY_CHANNELS, NEW_CHANNELS, ALL_CHANNELS,
  ERROR_CODES, SPECIES, SPECIES_LABEL, CAGE_TYPES,
  ORDER_STATUS, ORDER_STATUS_LABEL,
  SERVICE_CATALOG, SERVICE_ORDER, DISCOUNT_RULES,
  IMPORT_CSV_HEADER, IMPORT_CSV_HEADER_LINE,
  ok, fail, isChannel,
};
