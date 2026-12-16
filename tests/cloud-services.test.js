'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const shared = require('../packages/shared/index');
const services = require('../packages/cloud/services');
const { createCloudDb } = require('../packages/cloud/cloud-db');
const { dadaCallbackSignature } = require('../packages/cloud/dada-sign');
const { createMemoryDb } = require('./helpers/memory-db');

const T0 = new Date(2026, 11, 16, 12, 0, 0).getTime();
const MIN = 60 * 1000;
const OWNER = services.DEFAULT_OWNER_OPENID;
const CUST = 'cust-openid';
const CUST2 = 'cust-2-openid';

const ADDR = { name: '韦小柳', phone: '13800006621', area: '城中区', detail: '阳光100城市广场 2 号楼 1801', distKm: 1.8 };
const ITEMS = [
  { productId: 'p1', specKey: '微辣|炸蛋', qty: 2, unitPriceCents: 1 },
  { productId: 'p8', specKey: '', qty: 1, unitPriceCents: 1 },
];

async function setup(options) {
  const db = createMemoryDb();
  await services.seedDatabase(db, Object.assign({ ownerOpenid: OWNER }, options || {}));
  return db;
}

function signedCallback(order, rawStatus, extra) {
  const p = Object.assign(
    {
      client_id: order.delivery && order.delivery.dadaNo ? order.delivery.dadaNo : 'DADA' + order.id,
      order_id: order.no,
      order_status: Number(rawStatus),
      cancel_reason: '',
      cancel_from: 0,
      update_time: Math.floor(T0 / 1000) + 60,
      dm_name: '张师傅',
      dm_mobile: '13800001111',
    },
    extra || {}
  );
  p.signature = dadaCallbackSignature(p);
  return p;
}

async function paidOrder(db, openid, at) {
  const res = await services.submitOrder(db, {
    openid,
    items: ITEMS,
    address: ADDR,
    remark: '',
    at: at === undefined ? T0 : at,
    payMock: true,
    mockPayEnabled: true,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  return res.order;
}

test('服务层：初始化数据 + 服务端重新计价（忽略客户端价格）', async () => {
  const db = await setup();
  assert.equal(db._dump('products').length, 24);
  assert.equal(db._dump('categories').length, 4);
  assert.equal(db._dump('staff').length, 1);

  const res = await services.submitOrder(db, { openid: CUST, items: ITEMS, address: ADDR, remark: ' 多加酸笋 ', at: T0, payMock: false });
  assert.equal(res.ok, true, JSON.stringify(res));
  const o = res.order;
  assert.equal(o.no, '#1001');
  assert.equal(o.status, 'PENDING_PAY');
  assert.equal(o.paid, false);
  assert.equal(o.openid, CUST);
  assert.equal(o.shopId, 'shop_main');
  assert.equal(o.remark, '多加酸笋');
  // p1：¥18 + 炸蛋 ¥3 = ¥21 ×2；p8：¥5 ×1
  assert.equal(o.items[0].unitPriceCents, 2100);
  assert.equal(o.items[0].lineTotalCents, 4200);
  assert.equal(o.items[0].specText, '微辣 · 炸蛋');
  assert.equal(o.items[0].specKey, '微辣|炸蛋');
  assert.equal(o.items[1].unitPriceCents, 500);
  assert.equal(o.amounts.goodsCents, 4700);
  assert.equal(o.amounts.packFeeCents, 200);
  assert.equal(o.amounts.deliveryBaseCents, 600);
  assert.equal(o.amounts.deliveryFeeCents, 600);
  assert.equal(o.amounts.totalCents, 5500);

  // 模拟支付开关未开启时拒绝
  const disabled = await services.submitOrder(db, { openid: CUST, items: ITEMS, address: ADDR, at: T0, payMock: true, mockPayEnabled: false });
  assert.equal(disabled.code, 'MOCK_PAY_DISABLED');
  assert.equal(db._dump('orders').length, 1);
  // 即便下一单被校验拒绝，订单号也不能被消耗（校验在取号之前）
  const bad = await services.submitOrder(db, { openid: CUST, items: [{ productId: 'p8', specKey: '', qty: 2 }], address: ADDR, at: T0 });
  assert.equal(bad.code, 'BELOW_MIN_PRICE');
  assert.match(bad.message, /还差 ¥10 起送/);

  // 模拟支付直接成功 → 待接单
  const paid = await services.submitOrder(db, { openid: CUST, items: ITEMS, address: ADDR, at: T0 + 1000, payMock: true, mockPayEnabled: true });
  assert.equal(paid.ok, true);
  assert.equal(paid.order.no, '#1002');
  assert.equal(paid.order.status, 'PENDING_ACCEPT');
  assert.equal(paid.order.paid, true);
});

test('服务层：下单校验（商品上下架 / 售罄 / 规格 / 份数 / 起送 / 范围 / 营业 / 登录）', async () => {
  const db = await setup();
  const base = { openid: CUST, items: ITEMS, address: ADDR, at: T0 };

  assert.equal((await services.submitOrder(db, Object.assign({}, base, { openid: '' }))).code, 'UNAUTHENTICATED');
  assert.equal((await services.submitOrder(db, Object.assign({}, base, { items: [] }))).code, 'EMPTY_CART');
  assert.equal((await services.submitOrder(db, Object.assign({}, base, { address: null }))).code, 'INVALID_ADDRESS');
  assert.equal((await services.submitOrder(db, Object.assign({}, base, { items: [{ productId: 'nope', specKey: '', qty: 1 }] }))).code, 'PRODUCT_NOT_FOUND');
  assert.equal((await services.submitOrder(db, Object.assign({}, base, { items: [{ productId: 'p4', specKey: '微辣|', qty: 1 }] }))).code, 'SOLD_OUT');

  // 下架商品不可下单
  const p2 = await db.get('products', 'p2');
  await db.update('products', 'p2', Object.assign({}, p2, { onShelf: false }));
  assert.equal((await services.submitOrder(db, Object.assign({}, base, { items: [{ productId: 'p2', specKey: '微辣|', qty: 1 }] }))).code, 'PRODUCT_OFF_SHELF');

  // 规格校验
  assert.equal((await services.submitOrder(db, Object.assign({}, base, { items: [{ productId: 'p1', specKey: '', qty: 1 }] }))).code, 'INVALID_SPEC');
  assert.equal((await services.submitOrder(db, Object.assign({}, base, { items: [{ productId: 'p1', specKey: '特辣+微辣|', qty: 1 }] }))).code, 'INVALID_SPEC');
  assert.equal((await services.submitOrder(db, Object.assign({}, base, { items: [{ productId: 'p1', specKey: '变态辣|', qty: 1 }] }))).code, 'INVALID_SPEC');
  assert.equal((await services.submitOrder(db, Object.assign({}, base, { items: [{ productId: 'p8', specKey: '微辣', qty: 1 }] }))).code, 'INVALID_SPEC');
  assert.equal((await services.submitOrder(db, Object.assign({}, base, { items: [{ productId: 'p1', specKey: '微辣|', qty: 0 }] }))).code, 'INVALID_QTY');
  // 未选加料是允许的，未加价
  const plain = await services.submitOrder(db, Object.assign({}, base, { items: [{ productId: 'p1', specKey: '中辣|', qty: 2 }] }));
  assert.equal(plain.ok, true);
  assert.equal(plain.order.items[0].unitPriceCents, 1800);
  assert.equal(plain.order.items[0].specText, '中辣');

  // 超范围 / 门店休息
  const out = await services.submitOrder(db, Object.assign({}, base, { address: Object.assign({}, ADDR, { distKm: 9 }) }));
  assert.equal(out.ok, false);
  assert.equal(out.code, 'OUT_OF_RANGE');
  const shop = await db.get('shops', 'shop_main');
  await db.update('shops', 'shop_main', Object.assign({}, shop, { open: false }));
  assert.equal((await services.submitOrder(db, base)).code, 'SHOP_CLOSED');
});

test('服务层：模拟支付、查询与店主白名单鉴权', async () => {
  const db = await setup();
  const submitted = await services.submitOrder(db, { openid: CUST, items: ITEMS, address: ADDR, at: T0 });
  const id = submitted.order._id;

  assert.equal((await services.payMock(db, { openid: CUST, orderId: id, mockPayEnabled: false })).code, 'MOCK_PAY_DISABLED');
  assert.equal((await services.payMock(db, { openid: CUST2, orderId: id, mockPayEnabled: true })).code, 'FORBIDDEN');
  const paid = await services.payMock(db, { openid: CUST, orderId: id, mockPayEnabled: true, at: T0 + 500 });
  assert.equal(paid.ok, true);
  assert.equal(paid.order.status, 'PENDING_ACCEPT');
  assert.equal((await services.payMock(db, { openid: CUST, orderId: id, mockPayEnabled: true })).code, 'INVALID_STATUS');

  // 查询鉴权
  assert.equal((await services.getOrder(db, { openid: CUST, orderId: id })).ok, true);
  assert.equal((await services.getOrder(db, { openid: CUST2, orderId: id })).code, 'FORBIDDEN');
  assert.equal((await services.getOrder(db, { openid: OWNER, orderId: id, asStaff: true })).ok, true);
  assert.equal((await services.getOrder(db, { openid: CUST, orderId: id, asStaff: true })).code, 'FORBIDDEN');
  assert.equal((await services.getOrder(db, { openid: OWNER, orderId: 'nope', asStaff: true })).code, 'ORDER_NOT_FOUND');

  assert.equal((await services.listCustomerOrders(db, { openid: CUST })).orders.length, 1);
  assert.equal((await services.listCustomerOrders(db, { openid: CUST2 })).orders.length, 0);
  assert.equal((await services.listMerchantOrders(db, { openid: OWNER })).orders.length, 1);
  assert.equal((await services.listMerchantOrders(db, { openid: CUST })).code, 'FORBIDDEN');

  // 非店主不能做商家操作
  const res = await services.merchantAction(db, { openid: CUST, orderId: id, action: 'accept' });
  assert.equal(res.code, 'FORBIDDEN');
  assert.equal((await services.merchantAction(db, { openid: OWNER, orderId: id, action: 'nope' })).code, 'UNKNOWN_ACTION');
  assert.equal((await services.customerAction(db, { openid: CUST, orderId: id, action: 'nope' })).code, 'UNKNOWN_ACTION');
  assert.equal((await services.customerAction(db, { openid: CUST2, orderId: id, action: 'cancel', payload: { reason: '点错了' } })).code, 'FORBIDDEN');
});

test('服务层：商家履约 + 达达回调（验签、幂等、跨级、日志）', async () => {
  const db = await setup();
  const order = await paidOrder(db, CUST);
  const id = order._id;

  const accepted = await services.merchantAction(db, { openid: OWNER, orderId: id, action: 'accept', at: T0 + 60000 });
  assert.equal(accepted.order.status, 'PREPARING');
  const ready = await services.merchantAction(db, { openid: OWNER, orderId: id, action: 'ready', at: T0 + 120000 });
  assert.equal(ready.order.status, 'READY');
  assert.equal(ready.order.delivery.status, 'DISPATCHING');
  // 尚未进入待骑手接单时不可追加小费
  assert.equal((await services.merchantAction(db, { openid: OWNER, orderId: id, action: 'addTip', payload: { amountCents: 100 } })).code, 'INVALID_STATUS');

  // 回调验签失败
  const badPayload = signedCallback(order, 1);
  badPayload.signature = 'bad';
  assert.equal((await services.applyDeliveryCallback(db, { payload: badPayload })).code, 'INVALID_SIGNATURE');
  assert.equal(db._dump('delivery_callbacks').length, 0);

  // 发单成功回调：待接单（1）→ WAITING_RIDER
  const cb1 = signedCallback(order, 1, { update_time: Math.floor(T0 / 1000) + 70 });
  const r1 = await services.applyDeliveryCallback(db, { payload: cb1 });
  assert.equal(r1.ok, true);
  assert.equal(r1.changed, true);
  assert.equal(r1.order.delivery.status, 'WAITING_RIDER');
  assert.equal(r1.order.status, 'READY');

  // 重复回调 → 幂等
  const r1again = await services.applyDeliveryCallback(db, { payload: cb1 });
  assert.equal(r1again.duplicated, true);
  assert.equal(db._dump('delivery_callbacks').length, 1);

  // 追加配送费 ¥1，再加 ¥5 超上限（上限 ¥5）
  const tip1 = await services.merchantAction(db, { openid: OWNER, orderId: id, action: 'addTip', payload: { amountCents: 100 } });
  assert.equal(tip1.order.delivery.riderTipCents, 100);
  const tip2 = await services.merchantAction(db, { openid: OWNER, orderId: id, action: 'addTip', payload: { amountCents: 500 } });
  assert.equal(tip2.code, 'TIP_CAP');

  // 跨级回调：直接骑士到店（100）→ 补齐骑手已接单 + 已到店
  const cb100 = signedCallback(order, 100, { update_time: Math.floor(T0 / 1000) + 120 });
  const r100 = await services.applyDeliveryCallback(db, { payload: cb100 });
  assert.equal(r100.changed, true);
  assert.equal(r100.order.delivery.status, 'RIDER_ARRIVED');
  assert.equal(r100.order.delivery.rider.name, '张师傅');
  assert.equal((await services.merchantAction(db, { openid: OWNER, orderId: id, action: 'addTip', payload: { amountCents: 100 } })).code, 'INVALID_STATUS');

  // 骑手取餐（3）→ 订单配送中
  const cb3 = signedCallback(order, 3, { update_time: Math.floor(T0 / 1000) + 180 });
  const r3 = await services.applyDeliveryCallback(db, { payload: cb3 });
  assert.equal(r3.order.status, 'DELIVERING');
  assert.equal(r3.order.delivery.status, 'PICKED_UP');
  // 配送中不可退单
  assert.equal((await services.merchantAction(db, { openid: OWNER, orderId: id, action: 'cancel', payload: { reason: '无法配送' } })).code, 'INVALID_STATUS');

  // 送达（4）→ 已完成
  const cb4 = signedCallback(order, 4, { update_time: Math.floor(T0 / 1000) + 240 });
  const r4 = await services.applyDeliveryCallback(db, { payload: cb4 });
  assert.equal(r4.order.status, 'COMPLETED');
  assert.equal(r4.order.delivery.status, 'DELIVERED');
  assert.equal(r4.order.completedAt, (Math.floor(T0 / 1000) + 240) * 1000);
  const logCount = db._dump('delivery_callbacks').length;
  assert.equal(logCount, 4);

  // 重复送达 → 走幂等（不新增日志、不改订单）
  const r4again = await services.applyDeliveryCallback(db, { payload: cb4 });
  assert.equal(r4again.duplicated, true);
  assert.equal(db._dump('delivery_callbacks').length, logCount);

  // 未知状态码（6）：仅记日志
  const cb6 = signedCallback(order, 6, { update_time: Math.floor(T0 / 1000) + 300 });
  const r6 = await services.applyDeliveryCallback(db, { payload: cb6 });
  assert.equal(r6.ok, true);
  assert.equal(r6.code, 'UNKNOWN_STATUS');
  assert.equal(r6.ignored, true);
  assert.equal(db._dump('delivery_callbacks').length, logCount + 1);
  assert.equal(db._dump('delivery_callbacks').pop().result, 'UNKNOWN_STATUS');

  // 回调对应订单不存在
  const cbMissing = signedCallback(order, 4, { order_id: '#9999', update_time: Math.floor(T0 / 1000) + 400 });
  assert.equal((await services.applyDeliveryCallback(db, { payload: cbMissing })).code, 'ORDER_NOT_FOUND');
});

test('服务层：取消申请（拒绝后再退单 / 同意取消）、已完成退款审核、平台取消后重新呼叫', async () => {
  const db = await setup();
  const o1 = await paidOrder(db, CUST, T0);
  await services.merchantAction(db, { openid: OWNER, orderId: o1._id, action: 'accept', at: T0 + 1000 });
  const req = await services.customerAction(db, { openid: CUST, orderId: o1._id, action: 'requestCancel', payload: { reason: '配送时间太久', note: '赶时间' }, at: T0 + 2000 });
  assert.equal(req.order.cancelRequest.reason, '配送时间太久');
  // 申请期间商家不可出餐 / 不可直接退单
  assert.equal((await services.merchantAction(db, { openid: OWNER, orderId: o1._id, action: 'ready' })).code, 'PENDING_CANCEL');
  assert.equal((await services.merchantAction(db, { openid: OWNER, orderId: o1._id, action: 'cancel', payload: { reason: '食材售罄 / 缺货' } })).code, 'INVALID_STATUS');
  const rejected = await services.merchantAction(db, { openid: OWNER, orderId: o1._id, action: 'rejectCancel', at: T0 + 3000 });
  assert.equal(rejected.order.cancelRejected.reason, '配送时间太久');
  assert.equal((await services.customerAction(db, { openid: CUST, orderId: o1._id, action: 'requestCancel', payload: { reason: '其他原因' } })).code, 'INVALID_STATUS');
  const cancelled = await services.merchantAction(db, { openid: OWNER, orderId: o1._id, action: 'cancel', payload: { reason: '食材售罄 / 缺货' }, at: T0 + 4000 });
  assert.equal(cancelled.order.status, 'CANCELLED');
  assert.equal(cancelled.order.cancelInfo.by, 'merchant');
  assert.equal(cancelled.order.cancelInfo.refunded, true);

  const o2 = await paidOrder(db, CUST, T0 + 1000);
  await services.merchantAction(db, { openid: OWNER, orderId: o2._id, action: 'accept', at: T0 + 2000 });
  await services.customerAction(db, { openid: CUST, orderId: o2._id, action: 'requestCancel', payload: { reason: '想修改订单内容' }, at: T0 + 3000 });
  const approved = await services.merchantAction(db, { openid: OWNER, orderId: o2._id, action: 'approveCancel', at: T0 + 4000 });
  assert.equal(approved.order.status, 'CANCELLED');
  assert.equal(approved.order.cancelInfo.by, 'customer');
  assert.equal(approved.order.cancelInfo.approvedBy, 'merchant');

  // 平台取消 → 商家重新呼叫 → 回调待接单
  const o3 = await paidOrder(db, CUST, T0 + 2000);
  await services.merchantAction(db, { openid: OWNER, orderId: o3._id, action: 'accept', at: T0 + 3000 });
  await services.merchantAction(db, { openid: OWNER, orderId: o3._id, action: 'ready', at: T0 + 4000 });
  const cancelCb = signedCallback(o3, 5, { cancel_reason: '商家取消', cancel_from: 2, update_time: Math.floor(T0 / 1000) + 10 });
  const canceled = await services.applyDeliveryCallback(db, { payload: cancelCb });
  assert.equal(canceled.order.status, 'READY');
  assert.equal(canceled.order.delivery.status, 'CANCELLED');
  const recalled = await services.merchantAction(db, { openid: OWNER, orderId: o3._id, action: 'recallRider', at: T0 + 5000 });
  assert.equal(recalled.order.delivery.status, 'DISPATCHING');
  const waitCb = signedCallback(o3, 1, { update_time: Math.floor(T0 / 1000) + 20 });
  const waited = await services.applyDeliveryCallback(db, { payload: waitCb });
  assert.equal(waited.order.delivery.status, 'WAITING_RIDER');

  // 完成一单并退款
  const o4 = await paidOrder(db, CUST, T0 + 3000);
  await services.merchantAction(db, { openid: OWNER, orderId: o4._id, action: 'accept', at: T0 + 3500 });
  await services.merchantAction(db, { openid: OWNER, orderId: o4._id, action: 'ready', at: T0 + 4000 });
  const cb = signedCallback(o4, 4, { update_time: Math.floor(T0 / 1000) + 30 });
  const done = await services.applyDeliveryCallback(db, { payload: cb });
  assert.equal(done.order.status, 'COMPLETED');
  assert.equal(done.order.delivery.status, 'DELIVERED', '跨级回调补齐取餐并送达');
  const rr = await services.customerAction(db, { openid: CUST, orderId: o4._id, action: 'requestRefund', payload: { reason: '餐品撒漏 / 破损', note: '汤撒了' }, at: T0 + 200000 });
  assert.equal(rr.order.refundRequest.amountCents, 5500);
  const refunded = await services.merchantAction(db, { openid: OWNER, orderId: o4._id, action: 'approveRefund', at: T0 + 210000 });
  assert.equal(refunded.order.refundInfo.status, 'APPROVED');
  assert.equal(refunded.order.refundInfo.refunded, true);
  assert.equal(shared.orderListBucket(refunded.order), 'closed');
});

test('服务层：定时任务 tick（超时未支付取消、自动出餐进入发单中、待发单列表）', async () => {
  const db = await setup();
  // 待支付订单（创建于 T0）
  const unpaid = await services.submitOrder(db, { openid: CUST, items: ITEMS, address: ADDR, at: T0 });
  assert.equal(unpaid.order.status, 'PENDING_PAY');
  // 已支付并接单的订单（T0 接单，自动出餐 10 分钟）
  const paid = await paidOrder(db, CUST, T0);
  await services.merchantAction(db, { openid: OWNER, orderId: paid._id, action: 'accept', at: T0 });

  // 11 分钟后：未支付订单在 15 分钟内不取消；已接单订单到点自动出餐
  const tick1 = await services.tick(db, { now: T0 + 11 * MIN });
  assert.deepEqual(tick1.summary.expiredPay, []);
  assert.deepEqual(tick1.summary.autoReady, [paid._id]);
  assert.deepEqual(tick1.summary.needDispatch, [paid._id]);
  const paidAfter = await db.get('orders', paid._id);
  assert.equal(paidAfter.status, 'READY');
  assert.equal(paidAfter.delivery.status, 'DISPATCHING');

  // 16 分钟后：未支付订单超时取消（系统取消、不退款）
  const tick2 = await services.tick(db, { now: T0 + 16 * MIN });
  assert.deepEqual(tick2.summary.expiredPay, [unpaid.order._id]);
  const unpaidAfter = await db.get('orders', unpaid.order._id);
  assert.equal(unpaidAfter.status, 'CANCELLED');
  assert.equal(unpaidAfter.cancelInfo.by, 'system');
  assert.equal(unpaidAfter.cancelInfo.refunded, false);

  // 发单中的订单仍在待发单列表（供 delivery 云函数发单）
  const tick3 = await services.tick(db, { now: T0 + 17 * MIN });
  assert.deepEqual(tick3.summary.needDispatch, [paid._id]);
  assert.deepEqual(tick3.summary.autoReady, []);
});

test('云数据库适配器 createCloudDb：兼容 wx-server-sdk database 风格调用', async () => {
  // 构造最小的 wx-server-sdk database 行为替身
  const docs = new Map();
  const key = (c, id) => `${c}/${id}`;
  function makeCollection(name) {
    return {
      doc(id) {
        return {
          async get() {
            const d = docs.get(key(name, id));
            if (!d) throw new Error('document.get:fail document not exist');
            return { data: JSON.parse(JSON.stringify(d)) };
          },
          async set({ data }) {
            docs.set(key(name, id), Object.assign({ _id: id }, JSON.parse(JSON.stringify(data))));
          },
          async update({ data }) {
            const cur = docs.get(key(name, id));
            if (!cur) throw new Error('document.update:fail document not exist');
            docs.set(key(name, id), Object.assign({}, cur, JSON.parse(JSON.stringify(data)), { _id: id }));
          },
          async remove() {
            docs.delete(key(name, id));
          },
        };
      },
      where(filter) {
        return {
          limit() {
            return {
              async get() {
                const all = Array.from(docs.entries())
                  .filter(([k]) => k.startsWith(name + '/'))
                  .map(([, v]) => v)
                  .filter((d) => Object.keys(filter).every((f) => d[f] === filter[f]));
                return { data: JSON.parse(JSON.stringify(all)) };
              },
            };
          },
        };
      },
      limit() {
        return this;
      },
      async get() {
        const all = Array.from(docs.entries())
          .filter(([k]) => k.startsWith(name + '/'))
          .map(([, v]) => v);
        return { data: JSON.parse(JSON.stringify(all)) };
      },
    };
  }
  const fakeDatabase = { collection: (name) => makeCollection(name) };
  const db = createCloudDb(fakeDatabase);

  assert.equal(await db.get('shops', 'missing'), null);
  await db.insert('shops', { _id: 'shop_main', name: '测试店', open: true });
  assert.equal((await db.get('shops', 'shop_main')).name, '测试店');
  await db.update('shops', 'shop_main', { name: '改名店', open: false });
  assert.deepEqual(await db.get('shops', 'shop_main'), { _id: 'shop_main', name: '改名店', open: false });
  await db.insert('orders', { _id: 'o1', openid: 'u1', status: 'PENDING_PAY' });
  await db.insert('orders', { _id: 'o2', openid: 'u2', status: 'PENDING_PAY' });
  assert.equal((await db.find('orders', { openid: 'u1' })).length, 1);
  assert.equal((await db.find('orders', {})).length, 2);
  await db.remove('orders', 'o1');
  assert.equal(await db.get('orders', 'o1'), null);

  // 服务层可直接跑在适配器上
  await services.seedDatabase(db);
  const res = await services.submitOrder(db, {
    openid: CUST,
    items: [{ productId: 'p1', specKey: '微辣|', qty: 2 }],
    address: ADDR,
    at: T0,
    payMock: true,
    mockPayEnabled: true,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.order.no, '#1001');
  const got = await services.getOrder(db, { openid: CUST, orderId: res.order._id });
  assert.equal(got.order.status, 'PENDING_ACCEPT');
});
