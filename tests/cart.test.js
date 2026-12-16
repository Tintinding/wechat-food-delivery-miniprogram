'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  lineKey,
  cartCount,
  cartPortions,
  cartGoodsCents,
  productQtyInCart,
  addCartItem,
  updateCartQty,
  removeCartItem,
  clearCart,
} = require('../packages/shared/cart');

const NOODLE = { productId: 'p1', name: '原味螺蛳粉', specKey: '微辣|炸蛋', specText: '微辣 · 炸蛋', unitPriceCents: 2100, qty: 1, emoji: '🍜', bg: '#FFF1E4' };
const DRINK = { productId: 'p8', name: '冰镇酸梅汤', specKey: '', specText: '', unitPriceCents: 500, qty: 2 };

test('加入购物车：同商品同规格合并，不同规格分行', () => {
  let items = addCartItem([], NOODLE);
  items = addCartItem(items, Object.assign({}, NOODLE, { qty: 2 }));
  assert.equal(items.length, 1);
  assert.equal(items[0].qty, 3);
  assert.equal(items[0].key, 'p1|微辣|炸蛋');

  items = addCartItem(items, Object.assign({}, NOODLE, { specKey: '特辣|', specText: '特辣', qty: 1 }));
  items = addCartItem(items, DRINK);
  assert.equal(items.length, 3);
  assert.equal(cartCount(items), 6);
  assert.equal(cartPortions(items), 6);
  assert.equal(productQtyInCart(items, 'p1'), 4);
  assert.equal(productQtyInCart(items, 'p8'), 2);
  assert.equal(productQtyInCart(items, 'p99'), 0);
});

test('金额按分累加且不修改入参', () => {
  const origin = [];
  const items = addCartItem(addCartItem(origin, NOODLE), DRINK);
  assert.equal(origin.length, 0, '不应修改入参数组');
  assert.equal(cartGoodsCents(items), 2100 + 1000);
});

test('修改数量：减到 0 移除该行；找不到的行安全返回', () => {
  let items = addCartItem([], NOODLE);
  items = addCartItem(items, DRINK);
  const key = lineKey('p1', '微辣|炸蛋');
  items = updateCartQty(items, key, 1);
  assert.equal(items.find((it) => it.key === key).qty, 2);
  items = updateCartQty(items, key, -2);
  assert.equal(items.find((it) => it.key === key), undefined);
  assert.equal(items.length, 1);

  const same = updateCartQty(items, 'not-exist', 1);
  assert.deepEqual(same, items);
  assert.deepEqual(removeCartItem(items, items[0].key), []);
  assert.deepEqual(clearCart(), []);
});
