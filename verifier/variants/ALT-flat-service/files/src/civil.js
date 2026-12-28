/* src/civil.js — ALT 实现：纯整数公历日期工具（days-from-civil / civil-from-days 前推/反推，不依赖 Date 解析）。
 * 与参考解（Date.UTC 毫秒差）结构不同，结果等价：严格 YYYY-MM-DD、1970..2100、公历闰年、UTC 日差。
 */
'use strict';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_YEAR = 1970;
const MAX_YEAR = 2100;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function monthLength(year, month) {
  if (month === 2 && isLeapYear(year)) return 29;
  return MONTH_DAYS[month - 1];
}

function parseDate(text) {
  if (typeof text !== 'string') return null;
  const m = DATE_PATTERN.exec(text);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > monthLength(year, month)) return null;
  return { year, month, day };
}

function isDate(text) {
  return parseDate(text) !== null;
}

/* 以 1970-01-01 为 0 的整数日序（Howard Hinnant days_from_civil）。 */
function toDays(text) {
  const p = parseDate(text);
  const y = p.month <= 2 ? p.year - 1 : p.year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (p.month + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + p.day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function fromDays(z) {
  const zz = z + 719468;
  const era = Math.floor(zz / 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: month <= 2 ? y + 1 : y, month, day };
}

function padNum(n, width) {
  return String(n).padStart(width, '0');
}

function formatYmd(year, month, day) {
  return padNum(year, 4) + '-' + padNum(month, 2) + '-' + padNum(day, 2);
}

function diffDays(fromText, toText) {
  return toDays(toText) - toDays(fromText);
}

function addDays(text, n) {
  const c = fromDays(toDays(text) + n);
  return formatYmd(c.year, c.month, c.day);
}

function monthFirstDays(year, month) {
  return toDays(formatYmd(year, month, 1));
}

/* 两日序闭开区间交集天数：[start, end) ∩ [lo, hi)。 */
function intersectDays(startDay, endDay, lo, hi) {
  const a = Math.max(startDay, lo);
  const b = Math.min(endDay, hi);
  return b > a ? b - a : 0;
}

module.exports = {
  parseDate, isDate, toDays, fromDays, formatYmd, diffDays, addDays,
  monthFirstDays, intersectDays, monthLength, isLeapYear, padNum, MONTH_DAYS,
};
