'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildShop, createSeed } = require('../packages/shared/seed');
const {
  REASON,
  matchFeeRule,
  applyRuleToBaseCents,
  heavyFeeFreeCount,
  heavyFeeAddCents,
  findBaseTierIndex,
  quoteDeliveryFee,
  previewTierFinalCents,
} = require('../packages/shared/pricing');

const DAY = 24 * 60 * 60 * 1000;

function shopWith(overrides) {
  return Object.assign(buildShop(), overrides || {});
}

test('阶梯配送费：闭区间边界归靠近门店的一段，超半径不可配送', () => {
  const shop = shopWith();
  assert.equal(findBaseTierIndex(shop.tiers, 0), 0);
  assert.equal(findBaseTierIndex(shop.tiers, 1.5), 0);
  assert.equal(findBaseTierIndex(shop.tiers, 1.51), 1);
  assert.equal(findBaseTierIndex(shop.tiers, 3), 1);
  assert.equal(findBaseTierIndex(shop.tiers, 3.01), 2);
  assert.equal(findBaseTierIndex(shop.tiers, 5), 2);
  assert.equal(findBaseTierIndex(shop.tiers, 5.01), -1);
});

test('询价：基础距离费 + 大单份数加价', () => {
  const shop = shopWith();
  const at = new Date(2026, 11, 16, 12, 0).getTime(); // 白天，夜间规则未开启

  const a = quoteDeliveryFee({ distanceKm: 1.2, portions: 2, shop, at });
  assert.equal(a.deliverable, true);
  assert.equal(a.baseFeeCents, 400);
  assert.equal(a.heavyAddCents, 0);
  assert.equal(a.deliveryFeeCents, 400);
  assert.equal(a.suggestSplit, false);

  assert.equal(quoteDeliveryFee({ distanceKm: 3, portions: 8, shop, at }).baseFeeCents, 600);
  assert.equal(quoteDeliveryFee({ distanceKm: 3.01, portions: 8, shop, at }).baseFeeCents, 800);

  const out = quoteDeliveryFee({ distanceKm: 5.01, portions: 1, shop, at });
  assert.equal(out.deliverable, false);
  assert.equal(out.reason, REASON.OUT_OF_RANGE);

  const invalid = quoteDeliveryFee({ distanceKm: -1, portions: 1, shop, at });
  assert.equal(invalid.deliverable, false);
  assert.equal(invalid.reason, REASON.INVALID_DISTANCE);

  const noTier = quoteDeliveryFee({
    distanceKm: 4,
    portions: 1,
    shop: shopWith({ tiers: [{ from: 0, to: 2, fee: 4 }], radius: 5 }),
    at,
  });
  assert.equal(noTier.deliverable, false);
  assert.equal(noTier.reason, REASON.NO_TIER);
});

test('大单份数加价档位（默认 8 份免费、9–15 +3、16–25 +6、26 以上 +10 并提示分单）', () => {
  const hf = buildShop().heavyFee;
  assert.equal(heavyFeeFreeCount(hf), 8);
  assert.equal(heavyFeeAddCents(hf, 0).addCents, 0);
  assert.equal(heavyFeeAddCents(hf, 8).addCents, 0);
  assert.equal(heavyFeeAddCents(hf, 9).addCents, 300);
  assert.equal(heavyFeeAddCents(hf, 15).addCents, 300);
  assert.equal(heavyFeeAddCents(hf, 16).addCents, 600);
  assert.equal(heavyFeeAddCents(hf, 25).addCents, 600);
  const big = heavyFeeAddCents(hf, 26);
  assert.equal(big.addCents, 1000);
  assert.equal(big.suggestSplit, true);
  assert.equal(heavyFeeAddCents(hf, 25).suggestSplit, false);

  // 未配置档位：不加价
  assert.equal(heavyFeeAddCents({ tiers: [] }, 30).addCents, 0);
  assert.equal(heavyFeeFreeCount(null), 0);

  // 超过最后一段有限上限：按最后一段加价并提示分单
  const capped = heavyFeeAddCents({ tiers: [{ from: 9, to: 12, add: 3 }] }, 13);
  assert.equal(capped.addCents, 300);
  assert.equal(capped.suggestSplit, true);
});

test('浮动规则命中：开关、时段（含跨零点）、星期、日期段', () => {
  const night = buildShop().feeRules[0];
  const off = new Date(2026, 11, 16, 23, 30).getTime();
  assert.equal(matchFeeRule(night, off), false, '默认关闭不生效');

  const on = Object.assign({}, night, { enabled: true });
  assert.equal(matchFeeRule(on, new Date(2026, 11, 16, 23, 0).getTime()), true);
  assert.equal(matchFeeRule(on, new Date(2026, 11, 16, 5, 59).getTime()), true);
  assert.equal(matchFeeRule(on, new Date(2026, 11, 16, 6, 0).getTime()), false);
  assert.equal(matchFeeRule(on, new Date(2026, 11, 16, 12, 0).getTime()), false);
  assert.equal(matchFeeRule(on, new Date(2026, 11, 16, 21, 59).getTime()), false);

  // 2026-12-21 周一，2026-12-20 周日
  const weekday = { id: 'r2', name: '工作日午市', enabled: true, start: '11:00', end: '13:00', days: [1, 2, 3, 4, 5], dateFrom: '', dateTo: '', mode: 'fixed', value: 1 };
  assert.equal(matchFeeRule(weekday, new Date(2026, 11, 21, 12, 0).getTime()), true);
  assert.equal(matchFeeRule(weekday, new Date(2026, 11, 20, 12, 0).getTime()), false);
  assert.equal(matchFeeRule(weekday, new Date(2026, 11, 21, 13, 0).getTime()), false);

  const ranged = Object.assign({}, weekday, { dateFrom: '2026-12-21', dateTo: '2026-12-22' });
  assert.equal(matchFeeRule(ranged, new Date(2026, 11, 21, 12, 0).getTime()), true);
  assert.equal(matchFeeRule(ranged, new Date(2026, 11, 22, 12, 0).getTime()), true);
  assert.equal(matchFeeRule(ranged, new Date(2026, 11, 23, 12, 0).getTime()), false);
  assert.equal(matchFeeRule(ranged, new Date(2026, 11, 20, 12, 0).getTime()), false);

  // 非法配置不命中
  assert.equal(matchFeeRule(Object.assign({}, on, { start: '22:00', end: '22:00' }), off), false);
  assert.equal(matchFeeRule(Object.assign({}, on, { days: [] }), off), false);
});

test('规则调价：固定加价与按比例上浮（四舍五入到分）', () => {
  assert.equal(applyRuleToBaseCents(600, { mode: 'fixed', value: 2 }), 800);
  assert.equal(applyRuleToBaseCents(400, { mode: 'percent', value: 15 }), 460);
  assert.equal(applyRuleToBaseCents(600, { mode: 'percent', value: 50 }), 900);
  assert.equal(applyRuleToBaseCents(600, { mode: 'fixed', value: '' }), null);
  assert.equal(applyRuleToBaseCents(600, { mode: 'fixed', value: -1 }), null);
});

test('多条规则同时命中取最高价、不叠加，大单加价另计', () => {
  const night = Object.assign({}, buildShop().feeRules[0], { enabled: true }); // 22–06 +¥2
  const peak = { id: 'r2', name: '晚高峰上浮', enabled: true, start: '18:00', end: '02:00', days: [1, 2, 3, 4, 5, 6, 0], dateFrom: '', dateTo: '', mode: 'percent', value: 50 };
  const shop = shopWith({ feeRules: [night, peak] });
  const at = new Date(2026, 11, 16, 23, 10).getTime();

  // 距离 2.5km → 基础 ¥6；夜间 +2 → ¥8；另一条同时命中 50% → ¥9，取 ¥9
  const both = quoteDeliveryFee({ distanceKm: 2.5, portions: 2, shop, at });
  assert.equal(both.baseFeeCents, 600);
  assert.equal(both.ruleFeeCents, 900);
  assert.equal(both.ruleSurchargeCents, 300);
  assert.deepEqual(both.matchedRuleIds.sort(), ['r1', 'r2']);
  assert.equal(both.appliedRuleId, 'r2');
  assert.equal(both.deliveryFeeCents, 900);

  // 16 份：另加大单 +¥6，不参与浮动
  const big = quoteDeliveryFee({ distanceKm: 2.5, portions: 16, shop, at });
  assert.equal(big.heavyAddCents, 600);
  assert.equal(big.deliveryFeeCents, 1500);
});

test('阶梯表参考价预览：不判断当前时间，取已开启规则最高价', () => {
  const night = Object.assign({}, buildShop().feeRules[0], { enabled: true });
  const peak = { id: 'r2', name: '高峰上浮', enabled: true, start: '17:00', end: '20:00', days: [1], dateFrom: '', dateTo: '', mode: 'percent', value: 50 };
  const off = { id: 'r3', name: '未开启', enabled: false, start: '00:00', end: '23:00', days: [1], dateFrom: '', dateTo: '', mode: 'fixed', value: 50 };
  const shop = shopWith({ feeRules: [night, peak, off] });
  const tier = shop.tiers[1]; // 1.5–3km ¥6
  const p = previewTierFinalCents(tier, shop);
  assert.equal(p.baseCents, 600);
  assert.equal(p.finalCents, 900);
  assert.deepEqual(p.ruleNames, ['高峰上浮']);

  const noRules = previewTierFinalCents(tier, shopWith({ feeRules: [] }));
  assert.equal(noRules.finalCents, 600);
  assert.deepEqual(noRules.ruleNames, []);
});

test('种子门店默认参数可完成白天正常询价', () => {
  const { shop } = createSeed();
  const at = new Date(2026, 11, 16, 12, 0).getTime();
  const q = quoteDeliveryFee({ distanceKm: 1.8, portions: 2, shop, at });
  assert.equal(q.deliverable, true);
  assert.equal(q.deliveryFeeCents, 600);
  // 深夜夜间规则默认关闭，价格不变
  const qNight = quoteDeliveryFee({ distanceKm: 1.8, portions: 2, shop, at: at + DAY / 2 });
  assert.equal(qNight.deliveryFeeCents, 600);
});
