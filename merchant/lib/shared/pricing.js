'use strict';

const { yuanToCents } = require('./money');

/**
 * 配送费计算（纯函数，无环境依赖）：
 *   配送费 = 阶梯基础费（命中当前时间/星期/日期的浮动规则时取最高价，不叠加） + 大单份数加价
 * 规则见 docs/产品设计文档.md §4.3。
 */

const REASON = {
  INVALID_DISTANCE: 'INVALID_DISTANCE',
  OUT_OF_RANGE: 'OUT_OF_RANGE',
  NO_TIER: 'NO_TIER',
};

function isValidTime(hhmm) {
  return typeof hhmm === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm);
}

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function localDateKey(at) {
  const d = new Date(at);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function isValidDateKey(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

/** 规则是否在 at（默认当前时间）命中：开关、星期、日期段、时段（跨零点按次日） */
function matchFeeRule(rule, at) {
  if (!rule || !rule.enabled) return false;
  const when = at === undefined || at === null ? new Date() : new Date(at);
  if (isNaN(when.getTime())) return false;

  const days = Array.isArray(rule.days) ? rule.days.map(Number) : [];
  if (!days.length || days.indexOf(when.getDay()) === -1) return false;

  const key = localDateKey(when);
  if (isValidDateKey(rule.dateFrom) && key < rule.dateFrom) return false;
  if (isValidDateKey(rule.dateTo) && key > rule.dateTo) return false;

  if (!isValidTime(rule.start) || !isValidTime(rule.end)) return false;
  const start = toMinutes(rule.start);
  const end = toMinutes(rule.end);
  if (start === end) return false;
  const now = when.getHours() * 60 + when.getMinutes();
  if (start > end) return now >= start || now < end; // 跨零点
  return now >= start && now < end;
}

/** 按规则调整基础配送费（分）；规则数值非法返回 null */
function applyRuleToBaseCents(baseCents, rule) {
  const base = Number(baseCents);
  if (!isFinite(base)) return null;
  if (rule.value === '' || rule.value === null || rule.value === undefined) return null;
  const v = Number(rule.value);
  if (!isFinite(v) || v < 0) return null;
  if (rule.mode === 'percent') {
    return Math.round(base + (base * v) / 100);
  }
  return base + yuanToCents(v);
}

/** 大单加价：第一段起点之前份数免费（免费份数 = tiers[0].from - 1） */
function heavyFeeFreeCount(heavyFee) {
  const tiers = heavyFee && Array.isArray(heavyFee.tiers) ? heavyFee.tiers : [];
  if (!tiers.length) return 0;
  const f = Number(tiers[0].from);
  return isFinite(f) && f >= 1 ? Math.round(f - 1) : 0;
}

/**
 * 按订单总份数计算大单加价（分）。
 * 返回 { addCents, tierIndex, suggestSplit, freeCount }
 */
function heavyFeeAddCents(heavyFee, portions) {
  const tiers = heavyFee && Array.isArray(heavyFee.tiers) ? heavyFee.tiers : [];
  const freeCount = heavyFeeFreeCount(heavyFee);
  const count = Math.max(0, Math.floor(Number(portions) || 0));
  if (!tiers.length || count <= freeCount) {
    return { addCents: 0, tierIndex: -1, suggestSplit: false, freeCount };
  }
  const last = tiers[tiers.length - 1];
  const lastFiniteTo = last.to === null || last.to === undefined ? null : Number(last.to);
  const tipBoundary = lastFiniteTo === null && tiers.length >= 2 ? Number(tiers[tiers.length - 2].to) : lastFiniteTo;

  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const from = Number(t.from);
    const to = t.to === null || t.to === undefined ? null : Number(t.to);
    if (count >= from && (to === null || count <= to)) {
      const addCents = yuanToCents(t.add);
      return {
        addCents: isFinite(addCents) ? addCents : 0,
        tierIndex: i,
        suggestSplit: tipBoundary !== null && isFinite(tipBoundary) && count > tipBoundary,
        freeCount,
      };
    }
  }
  // 超出配置范围（最后一段也写了上限）：按最后一段加价并提示分单
  return {
    addCents: isFinite(yuanToCents(last.add)) ? yuanToCents(last.add) : 0,
    tierIndex: tiers.length - 1,
    suggestSplit: true,
    freeCount,
  };
}

/** 命中距离所在阶梯（闭区间，边界归靠近门店的一段）；未命中返回 -1 */
function findBaseTierIndex(tiers, distanceKm) {
  if (!Array.isArray(tiers)) return -1;
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const from = Number(t.from);
    const to = Number(t.to);
    if (!isFinite(from) || !isFinite(to)) continue;
    if (distanceKm >= from && distanceKm <= to) return i;
  }
  return -1;
}

/**
 * 下单 / 结算页配送费询价。
 * @param {object} params { distanceKm, portions, shop, at }
 * @returns {object} deliverable=false 时含 reason；可配送时返回分项金额（分）
 */
function quoteDeliveryFee(params) {
  const { distanceKm, portions, shop } = params || {};
  const at = params && params.at !== undefined ? params.at : Date.now();
  const dist = Number(distanceKm);
  const shopCfg = shop || {};
  const radius = Number(shopCfg.radius);
  const safePortions = Math.max(0, Math.floor(Number(portions) || 0));

  if (!isFinite(dist) || dist < 0) {
    return { deliverable: false, reason: REASON.INVALID_DISTANCE, distanceKm: dist, portions: safePortions };
  }
  if (!isFinite(radius) || dist > radius) {
    return { deliverable: false, reason: REASON.OUT_OF_RANGE, distanceKm: dist, portions: safePortions, radiusKm: radius };
  }

  const tiers = Array.isArray(shopCfg.tiers) ? shopCfg.tiers : [];
  const tierIndex = findBaseTierIndex(tiers, dist);
  if (tierIndex < 0) {
    return { deliverable: false, reason: REASON.NO_TIER, distanceKm: dist, portions: safePortions, radiusKm: radius };
  }

  const tier = tiers[tierIndex];
  const baseFeeCents = yuanToCents(tier.fee);
  const rules = Array.isArray(shopCfg.feeRules) ? shopCfg.feeRules : [];
  const matchedRules = rules.filter((r) => matchFeeRule(r, at));

  let ruleFeeCents = baseFeeCents;
  let appliedRuleId = null;
  const matchedRuleNames = [];
  matchedRules.forEach((r) => {
    matchedRuleNames.push(r.name);
    const adjusted = applyRuleToBaseCents(baseFeeCents, r);
    if (adjusted !== null && adjusted > ruleFeeCents) {
      ruleFeeCents = adjusted;
      appliedRuleId = r.id;
    }
  });

  const heavy = heavyFeeAddCents(shopCfg.heavyFee, safePortions);
  const deliveryFeeCents = ruleFeeCents + heavy.addCents;

  return {
    deliverable: true,
    reason: null,
    distanceKm: dist,
    portions: safePortions,
    radiusKm: radius,
    tierIndex,
    baseFeeCents,
    ruleFeeCents,
    ruleSurchargeCents: ruleFeeCents - baseFeeCents,
    matchedRuleIds: matchedRules.map((r) => r.id),
    matchedRuleNames,
    appliedRuleId,
    heavyAddCents: heavy.addCents,
    heavyTierIndex: heavy.tierIndex,
    heavyFreeCount: heavy.freeCount,
    suggestSplit: heavy.suggestSplit,
    deliveryFeeCents,
  };
}

/**
 * 商家端门店设置「阶梯配送费」参考价预览：不判断当前时间，取所有已开启规则中的最高价（不叠加）。
 * 返回 { baseCents, finalCents, ruleNames }
 */
function previewTierFinalCents(tier, shop) {
  const baseCents = yuanToCents(tier && tier.fee);
  const rules = shop && Array.isArray(shop.feeRules) ? shop.feeRules : [];
  let finalCents = baseCents;
  const ruleNames = [];
  rules
    .filter((r) => r.enabled)
    .forEach((r) => {
      const adjusted = applyRuleToBaseCents(baseCents, r);
      if (adjusted !== null && adjusted > finalCents) {
        finalCents = adjusted;
        ruleNames.length = 0;
        ruleNames.push(r.name);
      } else if (adjusted !== null && adjusted === finalCents && adjusted > baseCents) {
        ruleNames.push(r.name);
      }
    });
  return { baseCents, finalCents, ruleNames };
}

module.exports = {
  REASON,
  matchFeeRule,
  applyRuleToBaseCents,
  heavyFeeFreeCount,
  heavyFeeAddCents,
  findBaseTierIndex,
  quoteDeliveryFee,
  previewTierFinalCents,
};
