'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { yuanToCents, centsToYuan, centsToYuanText, formatCents, formatYuan, formatNumber } = require('../packages/shared/money');

test('yuanToCents 规避浮点误差并拒绝非法值', () => {
  assert.equal(yuanToCents(0.1 + 0.2), 30);
  assert.equal(yuanToCents('1.5'), 150);
  assert.equal(yuanToCents(2), 200);
  assert.equal(yuanToCents(0), 0);
  assert.ok(Number.isNaN(yuanToCents('abc')));
  assert.ok(Number.isNaN(yuanToCents('')));
  assert.ok(Number.isNaN(yuanToCents(null)));
  assert.ok(Number.isNaN(yuanToCents(undefined)));
  assert.ok(Number.isNaN(yuanToCents(Infinity)));
});

test('分 → 元：整数不带小数，非整数保留 1–2 位', () => {
  assert.equal(centsToYuan(550), 5.5);
  assert.equal(centsToYuanText(500), '5');
  assert.equal(centsToYuanText(550), '5.5');
  assert.equal(centsToYuanText(555), '5.55');
  assert.equal(centsToYuanText(0), '0');
  assert.equal(centsToYuanText(NaN), '—');
});

test('formatCents / formatYuan / formatNumber', () => {
  assert.equal(formatCents(400), '¥4');
  assert.equal(formatCents(150), '¥1.5');
  assert.equal(formatCents(1560), '¥15.6');
  assert.equal(formatYuan(1.5), '¥1.5');
  assert.equal(formatYuan('2'), '¥2');
  assert.equal(formatNumber(1.8), '1.8');
  assert.equal(formatNumber(5), '5');
  assert.equal(formatNumber(2.25), '2.25');
});
