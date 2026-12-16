'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildShop, createSeed } = require('../packages/shared/seed');
const { createOrderFromCart, buildCheckoutQuote, cartItemsFromOrder, orderListBucket, CHECKOUT_ERROR } = require('../packages/shared/order-service');
const { ACTIONS, applyAction, ORDER_STATUS, DELIVERY_STATUS, REFUND_STATUS } = require('../packages/shared/order-rules');
const { createDemoOrders } = require('../packages/shared/demo-orders');

const checkoutAt = () => new Date(2026, 11, 16, 12, 0).getTime();
const demoNow = () => new Date(2026, 11, 16, 19, 30).getTime();
const makeDemoOrders = (now) => createDemoOrders(now);

test('结算询价：商品 + 打包费 + 配送费（基础 + 浮动 + 大单加价）', () => {
  const shop = buildShop();
  const items = [
    { productId: 'p1', name: '原味螺蛳粉', specText: '微辣', unitPriceCents: 1800, qty: 2 },
    { productId: 'p8', name: '冰镇酸梅汤', specText: '', unitPriceCents: 500, qty: 1 },
  ];
  const q = buildCheckoutQuote({ cartItems: items, shop, distanceKm: 2.5, at: checkoutAt() });
  assert.equal(q.ok, true);
  assert.equal(q.portions, 3);
  assert.equal(q.goodsCents, 4100);
  assert.equal(q.packFeeCents, 200);
  assert.equal(q.amounts.deliveryBaseCents, 600);
  assert.equal(q.amounts.ruleSurchargeCents, 0);
  assert.equal(q.amounts.heavyAddCents, 0);
  assert.equal(q.amounts.totalCents, 4100 + 200 + 600);
  assert.equal(q.belowMinPrice, false);
});

test('结算询价：超半径不可配送、不足起送金额', () => {
  const shop = buildShop();
  const out = buildCheckoutQuote({
    cartItems: [{ productId: 'p1', name: '原味螺蛳粉', unitPriceCents: 1800, qty: 1 }],
    shop,
    distanceKm: 6.2,
    at: checkoutAt(),
  });
  assert.equal(out.ok, false);
  assert.equal(out.reason, 'OUT_OF_RANGE');
  assert.equal(out.totalCents, null);

  const small = buildCheckoutQuote({
    cartItems: [{ productId: 'p8', name: '冰镇酸梅汤', unitPriceCents: 500, qty: 2 }],
    shop,
    distanceKm: 1,
    at: checkoutAt(),
  });
  assert.equal(small.ok, true);
  assert.equal(small.belowMinPrice, true, '商品 ¥10 < 起送 ¥20');
});

test('结算询价：夜间规则开启 + 大单份数加价叠加', () => {
  const shop = buildShop();
  shop.feeRules[0].enabled = true; // 夜间 +¥2
  const atNight = new Date(2026, 11, 16, 23, 30).getTime();
  const items = Array.from({ length: 10 }, () => ({ productId: 'p1', name: '原味螺蛳粉', unitPriceCents: 1800, qty: 1 }));
  const q = buildCheckoutQuote({ cartItems: items, shop, distanceKm: 2.5, at: atNight });
  assert.equal(q.ok, true);
  assert.equal(q.portions, 10);
  assert.equal(q.amounts.deliveryBaseCents, 800); // 6 + 2
  assert.equal(q.amounts.ruleSurchargeCents, 200);
  assert.equal(q.amounts.heavyAddCents, 300); // 10 份 → 9–15 档 +3
  assert.equal(q.amounts.deliveryFeeCents, 1100);
  assert.equal(q.amounts.totalCents, 18000 + 200 + 1100);
  assert.equal(q.quote.suggestSplit, false);
});

test('提交订单：校验购物车 / 营业状态 / 地址 / 起送金额，并生成快照订单', () => {
  const shop = buildShop();
  const at = checkoutAt();
  const base = {
    shop,
    at,
    cartItems: [
      { productId: 'p2', name: '招牌炸蛋螺蛳粉', specText: '微辣', specKey: '微辣|', unitPriceCents: 2200, qty: 2, image: '/assets/dishes/p2.svg' },
    ],
    address: { name: '韦小柳', phone: '138****6621', area: '城中区', detail: '阳光100 2 号楼 1801', distKm: 1.8 },
    remark: ' 多加酸笋 ',
    customer: { name: '韦小柳', phone: '138****6621' },
    id: 'o-1001',
    no: '#1030',
  };

  assert.equal(createOrderFromCart(Object.assign({}, base, { cartItems: [] })).code, CHECKOUT_ERROR.EMPTY_CART);
  assert.equal(createOrderFromCart(Object.assign({}, base, { shop: Object.assign({}, shop, { open: false }) })).code, CHECKOUT_ERROR.SHOP_CLOSED);
  assert.equal(createOrderFromCart(Object.assign({}, base, { address: null })).code, CHECKOUT_ERROR.INVALID_ADDRESS);
  assert.equal(
    createOrderFromCart(Object.assign({}, base, { address: Object.assign({}, base.address, { distKm: 5.5 }) })).code,
    CHECKOUT_ERROR.OUT_OF_RANGE
  );
  const below = createOrderFromCart({
    shop,
    at,
    cartItems: [{ productId: 'p9', name: '原味豆奶', specText: '', unitPriceCents: 400, qty: 1 }],
    address: base.address,
  });
  assert.equal(below.code, CHECKOUT_ERROR.BELOW_MIN_PRICE);
  assert.match(below.message, /还差 ¥16 起送/);

  const res = createOrderFromCart(base);
  assert.equal(res.ok, true);
  const o = res.order;
  assert.equal(o.id, 'o-1001');
  assert.equal(o.no, '#1030');
  assert.equal(o.status, ORDER_STATUS.PENDING_PAY);
  assert.equal(o.paid, false);
  assert.equal(o.remark, '多加酸笋');
  assert.equal(o.items[0].lineTotalCents, 4400);
  assert.equal(o.items[0].image, '/assets/dishes/p2.svg');
  assert.equal(o.amounts.goodsCents, 4400);
  assert.equal(o.amounts.totalCents, 4400 + 200 + 600);
  assert.equal(o.address.distKm, 1.8);
  assert.equal(o.customer.name, '韦小柳');
  assert.equal(o.delivery.status, DELIVERY_STATUS.NOT_DISPATCHED);

  // 后续支付 → 待接单，可被商家接单
  const paid = applyAction(o, ACTIONS.PAY_SUCCESS, {}, { at: at + 1000 });
  assert.equal(paid.order.status, ORDER_STATUS.PENDING_ACCEPT);
  assert.equal(applyAction(paid.order, ACTIONS.MERCHANT_ACCEPT, {}, { at: at + 2000 }).ok, true);
});

test('再来一单：订单商品转回购物车行，可继续改数量', () => {
  const shop = buildShop();
  const res = createOrderFromCart({
    shop,
    at: checkoutAt(),
    cartItems: [
      { productId: 'p1', name: '原味螺蛳粉', specText: '微辣 · 炸蛋', specKey: '微辣|炸蛋', unitPriceCents: 2100, qty: 1, image: '/assets/dishes/p1.svg' },
      { productId: 'p8', name: '冰镇酸梅汤', specText: '', specKey: '', unitPriceCents: 500, qty: 2, image: '/assets/dishes/p8.svg' },
    ],
    address: { name: '韦小柳', phone: '138****6621', area: '城中区', detail: '阳光100 2 号楼 1801', distKm: 1.8 },
  });
  const rows = cartItemsFromOrder(res.order);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].productId, 'p1');
  assert.equal(rows[0].specKey, '微辣|炸蛋');
  assert.equal(rows[0].qty, 1);
  assert.equal(rows[1].qty, 2);
  assert.equal(rows[1].specText, '');
});

test('演示订单：覆盖各状态，归档桶计数与售后队列口径正确', () => {
  const now = new Date(2026, 11, 16, 19, 30).getTime();
  const orders = makeDemoOrders(now);
  assert.equal(orders.length, 15);
  const ids = orders.map((o) => o.id);
  assert.equal(new Set(ids).size, 15);

  const buckets = { active: 0, done: 0, closed: 0 };
  orders.forEach((o) => {
    buckets[orderListBucket(o)] += 1;
  });
  assert.deepEqual(buckets, { active: 8, done: 4, closed: 3 });

  // 各状态齐全
  const statuses = new Set(orders.map((o) => o.status));
  [ORDER_STATUS.PENDING_ACCEPT, ORDER_STATUS.PREPARING, ORDER_STATUS.READY, ORDER_STATUS.DELIVERING, ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED].forEach((s) => {
    assert.equal(statuses.has(s), true, `缺少状态 ${s}`);
  });
  // READY 覆盖 待骑手接单 / 骑手已接单 / 骑手已到店 / 呼叫已取消
  const readyStatuses = new Set(orders.filter((o) => o.status === ORDER_STATUS.READY).map((o) => o.delivery.status));
  [DELIVERY_STATUS.WAITING_RIDER, DELIVERY_STATUS.RIDER_ACCEPTED, DELIVERY_STATUS.RIDER_ARRIVED, DELIVERY_STATUS.FAILED].forEach((s) => {
    assert.equal(readyStatuses.has(s), true, `已出餐缺少配送子状态 ${s}`);
  });
  // 存在待审核取消申请与待审核退款申请
  assert.equal(orders.some((o) => o.cancelRequest), true);
  assert.equal(orders.some((o) => o.refundRequest), true);
  assert.equal(orders.some((o) => o.refundInfo && o.refundInfo.status === REFUND_STATUS.APPROVED), true);
  assert.equal(orders.some((o) => o.refundInfo && o.refundInfo.status === REFUND_STATUS.REJECTED), true);
  // 金额自洽
  orders.forEach((o) => {
    const a = o.amounts;
    assert.equal(a.totalCents, a.goodsCents + a.packFeeCents + a.deliveryFeeCents, `${o.no} 金额不一致`);
    assert.equal(a.deliveryFeeCents, a.deliveryBaseCents + a.ruleSurchargeCents + a.heavyAddCents, `${o.no} 配送费不一致`);
  });
  // 每次返回新副本
  orders[0].amounts.totalCents = 1;
  assert.notEqual(makeDemoOrders(now)[0].amounts.totalCents, 1);
});

test('测试辅助文件：结算时间在工作日白天', () => {
  const d = new Date(checkoutAt());
  assert.equal(d.getHours(), 12);
  assert.equal(demoNow() > 0, true);
});
