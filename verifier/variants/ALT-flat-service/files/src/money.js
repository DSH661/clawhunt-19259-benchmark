/* src/money.js — ALT 实现：整数分金额格式化与折扣（BigInt 半进位 floor((base*pct+50)/100)）。
 * 与参考解（Number + toFixed / Math.floor）结构不同，输出字节与数值等价。
 */
'use strict';

const C = require('../shared/ipc-contract');

function formatYuan(cents) {
  const n = Math.trunc(Number(cents));
  const negative = n < 0;
  const abs = Math.abs(n);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const text = '¥' + whole + '.' + String(frac).padStart(2, '0');
  return negative ? '-' + text : text;
}

/* 套餐折扣：按 DISCOUNT_RULES 顺序（15 晚 15% → 7 晚 10%）。 */
function discountRuleFor(days) {
  const rules = C.DISCOUNT_RULES;
  for (let i = 0; i < rules.length; i += 1) {
    if (days >= rules[i].minNights) return rules[i];
  }
  return null;
}

/* 半进位（四舍五入到整数分）：floor((base*pct + 50) / 100)，用 BigInt 精确整数运算。 */
function halfUpDiscountCents(baseCents, pct) {
  if (!pct) return 0;
  const numerator = BigInt(baseCents) * BigInt(pct) + 50n;
  return Number(numerator / 100n);
}

function invoiceNumber(outDate, settledCountAfter) {
  return 'INV-' + outDate.replace(/-/g, '') + '-' + String(settledCountAfter).padStart(3, '0');
}

module.exports = { formatYuan, discountRuleFor, halfUpDiscountCents, invoiceNumber };
