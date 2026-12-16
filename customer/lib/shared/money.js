'use strict';

/**
 * 金额工具：内部统一用「分」的整数；元只在输入/展示时出现。
 */

function yuanToCents(yuan) {
  if (yuan === null || yuan === undefined || yuan === '') return NaN;
  const n = Number(yuan);
  if (!isFinite(n)) return NaN;
  return Math.round(n * 100);
}

function centsToYuan(cents) {
  return Math.round(Number(cents)) / 100;
}

/** 分 → 元字符串（不带 ¥）：整数不带小数，否则保留 1–2 位有效小数，如 5 / 5.5 / 5.55 */
function centsToYuanText(cents) {
  const n = Number(cents);
  if (!isFinite(n)) return '—';
  const yuan = Math.round(n) / 100;
  if (Number.isInteger(yuan)) return String(yuan);
  const s = yuan.toFixed(2);
  return s.endsWith('0') ? s.slice(0, -1) : s;
}

/** 分 → "¥5" / "¥5.5" */
function formatCents(cents) {
  const t = centsToYuanText(cents);
  return t === '—' ? t : '¥' + t;
}

/** 元 → "¥5" / "¥5.5" */
function formatYuan(yuan) {
  return formatCents(yuanToCents(yuan));
}

/** 数值展示（距离/份数等）：最多两位小数，去掉多余的 0 */
function formatNumber(n) {
  const v = Number(n);
  if (!isFinite(v)) return '—';
  const r = Math.round(v * 100) / 100;
  return String(r);
}

module.exports = {
  yuanToCents,
  centsToYuan,
  centsToYuanText,
  formatCents,
  formatYuan,
  formatNumber,
};
