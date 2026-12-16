'use strict';

/**
 * 购物车纯函数（顾客端本机保存；后续云开发阶段可原样复用其计算口径）。
 * 行结构：{ productId, name, specKey, specText, unitPriceCents, qty, emoji, bg }
 * 同一 productId + specKey 视为同一行并合并数量。
 */

function clone(list) {
  return JSON.parse(JSON.stringify(Array.isArray(list) ? list : []));
}

function lineKey(productId, specKey) {
  return `${productId}|${specKey || ''}`;
}

function cartCount(items) {
  return (items || []).reduce((n, it) => n + (Number(it.qty) || 0), 0);
}

/** 订单总份数（用于大单加价判定） */
function cartPortions(items) {
  return cartCount(items);
}

function cartGoodsCents(items) {
  return (items || []).reduce((sum, it) => sum + Math.round(Number(it.unitPriceCents) || 0) * (Number(it.qty) || 0), 0);
}

/** 某个商品在购物车中的总份数（不区分规格），用于「已点 N 份」角标 */
function productQtyInCart(items, productId) {
  return (items || [])
    .filter((it) => it.productId === productId)
    .reduce((n, it) => n + (Number(it.qty) || 0), 0);
}

/**
 * 加入购物车，返回新数组。
 * @param {Array} items 现有行
 * @param {object} line { productId, name, specKey, specText, unitPriceCents, qty, emoji, bg }
 */
function addCartItem(items, line) {
  const qty = Math.max(1, Math.floor(Number(line.qty) || 1));
  const next = clone(items);
  const key = lineKey(line.productId, line.specKey);
  const hit = next.find((it) => it.key === key);
  if (hit) {
    hit.qty += qty;
  } else {
    next.push({
      key,
      productId: line.productId,
      name: line.name,
      specKey: line.specKey || '',
      specText: line.specText || '',
      unitPriceCents: Math.round(Number(line.unitPriceCents) || 0),
      qty,
      emoji: line.emoji || '',
      bg: line.bg || '',
    });
  }
  return next;
}

/** 修改某行数量；数量 <= 0 时移除该行；找不到该行返回原列表副本 */
function updateCartQty(items, key, delta) {
  const next = clone(items);
  const idx = next.findIndex((it) => it.key === key);
  if (idx === -1) return next;
  next[idx].qty += Math.floor(Number(delta) || 0);
  if (next[idx].qty <= 0) next.splice(idx, 1);
  return next;
}

function removeCartItem(items, key) {
  return clone(items).filter((it) => it.key !== key);
}

function clearCart() {
  return [];
}

module.exports = {
  lineKey,
  cartCount,
  cartPortions,
  cartGoodsCents,
  productQtyInCart,
  addCartItem,
  updateCartQty,
  removeCartItem,
  clearCart,
};
