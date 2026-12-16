'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const shared = require('../packages/shared/index');
const { signDadaRequest, buildDadaRequest, dadaCallbackSignature, verifyDadaCallback } = require('../packages/cloud/dada-sign');

const S = shared.ORDER_STATUS;
const D = shared.DELIVERY_STATUS;
const T0 = new Date(2026, 11, 16, 12, 0, 0).getTime();

function readyOrder(deliveryStatus) {
  let o = shared.createOrderShell({
    id: '1026',
    no: '#1026',
    createdAt: T0,
    amounts: { goodsCents: 2600, packFeeCents: 200, deliveryBaseCents: 600, deliveryFeeCents: 600 },
    items: [
      { productId: 'p1', name: '原味螺蛳粉', specText: '微辣', unitPriceCents: 1800, qty: 1, image: '/assets/dishes/p1.svg', weightG: 650 },
      { productId: 'p6', name: '炸腐竹', specText: '', unitPriceCents: 300, qty: 2, image: '/assets/dishes/p6.svg', weightG: 60 },
    ],
    address: { name: '韦小柳', phone: '138****6621', area: '城中区', detail: '阳光100 2 号楼 1801', distKm: 1.8 },
  });
  let r = shared.applyAction(o, shared.ACTIONS.PAY_SUCCESS, {}, { at: T0 + 1000 });
  r = shared.applyAction(r.order, shared.ACTIONS.MERCHANT_ACCEPT, {}, { at: T0 + 2000 });
  r = shared.applyAction(r.order, shared.ACTIONS.MERCHANT_READY, {}, { at: T0 + 3000 });
  if (deliveryStatus === 'FAILED') {
    r = shared.applyAction(r.order, shared.ACTIONS.DELIVERY_DISPATCH_FAIL, {}, { at: T0 + 3500 });
  } else {
    r = shared.applyAction(r.order, shared.ACTIONS.DELIVERY_DISPATCH_SUCCESS, {}, { at: T0 + 3500 });
  }
  return r.order;
}

test('达达状态码映射（文档 2026-12-16 核对）', () => {
  assert.equal(shared.mapDadaStatus(1).status, D.WAITING_RIDER);
  assert.equal(shared.mapDadaStatus(1).retryable, true);
  assert.equal(shared.mapDadaStatus(2).status, D.RIDER_ACCEPTED);
  assert.equal(shared.mapDadaStatus(3).status, D.PICKED_UP);
  assert.equal(shared.mapDadaStatus(4).status, D.DELIVERED);
  assert.equal(shared.mapDadaStatus(5).status, D.CANCELLED);
  assert.equal(shared.mapDadaStatus(7).status, D.FAILED);
  assert.equal(shared.mapDadaStatus(8).status, D.WAITING_RIDER);
  assert.equal(shared.mapDadaStatus(9).status, D.FAILED);
  assert.equal(shared.mapDadaStatus(10).status, D.FAILED);
  assert.equal(shared.mapDadaStatus(100).status, D.RIDER_ARRIVED);
  assert.equal(shared.mapDadaStatus(1000).status, D.FAILED);
  const unknown = shared.mapDadaStatus(6);
  assert.equal(unknown.known, false);
  assert.equal(unknown.status, null);
});

test('回调规范化：兼容 snake_case 与 camelCase，包含骑手与取消来源', () => {
  const snake = shared.normalizeDadaCallback({
    client_id: 'DADA001',
    order_id: '1026',
    order_status: 2,
    cancel_reason: '',
    cancel_from: 0,
    update_time: 1797000000,
    dm_id: 7,
    dm_name: '张师傅',
    dm_mobile: '13800001111',
    signature: 'abc',
  });
  assert.equal(snake.dadaNo, 'DADA001');
  assert.equal(snake.originOrderId, '1026');
  assert.equal(snake.rawStatus, 2);
  assert.equal(snake.status, D.RIDER_ACCEPTED);
  assert.deepEqual(snake.rider, { name: '张师傅', phone: '13800001111' });
  assert.equal(snake.cancelFromLabel, '默认值');

  const camel = shared.normalizeDadaCallback({
    clientId: 'DADA002',
    orderId: '#1030',
    orderStatus: 100,
    cancelFrom: 2,
    cancelReason: '商家取消',
    updateTime: 1797000100,
    dmName: '李师傅',
    dmMobile: '13900002222',
  });
  assert.equal(camel.originOrderId, '#1030');
  assert.equal(camel.status, D.RIDER_ARRIVED);
  assert.equal(camel.cancelFromLabel, '商家主动取消');
  assert.equal(camel.cancelReason, '商家取消');
  assert.deepEqual(camel.rider, { name: '李师傅', phone: '13900002222' });
});

test('签名：请求签名规则与回调验签（已知 MD5 向量）', () => {
  // 回调签名：client_id/order_id/update_time 三个值升序拼接后取 MD5
  const payload = { client_id: 'c', order_id: 'a', update_time: 'b' };
  assert.equal(dadaCallbackSignature(payload), '900150983cd24fb0d6963f7d28e17f72'); // md5('abc')
  payload.signature = '900150983CD24FB0D6963F7D28E17F72'; // 大小写不敏感
  assert.equal(verifyDadaCallback(payload), true);
  payload.signature = 'deadbeef';
  assert.equal(verifyDadaCallback(payload), false);
  assert.equal(verifyDadaCallback({ client_id: 'c', order_id: 'a', update_time: 'b' }), false);

  // 请求签名：key 升序拼 key+value，首尾加 app_secret，MD5 大写
  const params = { app_key: 'k', timestamp: '1', format: 'json', v: '1.0', source_id: 's', body: '{"a":1}' };
  const sign = signDadaRequest(params, 'secret');
  assert.equal(sign, sign.toUpperCase());
  assert.equal(sign.length, 32);
  const envelope = buildDadaRequest({ body: { order_id: 'x' }, appKey: 'k', appSecret: 'secret', sourceId: 's', timestamp: 1234567890 });
  assert.equal(envelope.format, 'json');
  assert.equal(envelope.v, '1.0');
  assert.equal(envelope.body, '{"order_id":"x"}');
  assert.equal(envelope.signature, signDadaRequest(envelope, 'secret'));
  assert.notEqual(signDadaRequest(params, 'secret2'), sign);
});

test('配送事件：前进状态幂等、可跨级补齐、回退与重复忽略', () => {
  const order = readyOrder(); // READY + WAITING_RIDER

  // 重复待接单 → 忽略
  let res = shared.applyDeliveryEvent(order, { status: D.WAITING_RIDER }, { at: T0 + 5000 });
  assert.equal(res.ok, true);
  assert.equal(res.ignored, true);
  assert.equal(res.duplicated, true);

  // 骑手接单
  res = shared.applyDeliveryEvent(order, { status: D.RIDER_ACCEPTED, rider: { name: '张师傅', phone: '138****6671' }, dadaNo: 'D1' }, { at: T0 + 6000 });
  assert.equal(res.ignored, false);
  assert.equal(res.order.delivery.status, D.RIDER_ACCEPTED);
  assert.equal(res.order.delivery.rider.name, '张师傅');
  assert.equal(res.order.delivery.dadaNo, 'D1');

  // 回退事件（待接单）忽略
  const back = shared.applyDeliveryEvent(res.order, { status: D.WAITING_RIDER }, { at: T0 + 7000 });
  assert.equal(back.ignored, true);
  assert.equal(back.duplicated, true);

  // 跨级：直接送达（跳过到店 / 取餐 / 配送中）
  const jump = shared.applyDeliveryEvent(res.order, { status: D.DELIVERED }, { at: T0 + 9000 });
  assert.equal(jump.ok, true);
  assert.equal(jump.ignored, false);
  assert.equal(jump.order.status, S.COMPLETED);
  assert.equal(jump.order.delivery.status, D.DELIVERED);
  assert.equal(jump.order.completedAt, T0 + 9000);

  // 已完成后再来的任何事件都忽略
  const after = shared.applyDeliveryEvent(jump.order, { status: D.CANCELLED, cancelReason: '取消' }, { at: T0 + 10000 });
  assert.equal(after.ignored, true);
  assert.equal(after.order.status, S.COMPLETED);

  // 发单中 → 待接单（dispatchSuccess）
  const dispatching = (() => {
    let r = shared.applyAction(readyOrder('FAILED'), shared.ACTIONS.MERCHANT_RECALL_RIDER, {}, { at: T0 + 4000 });
    return r.order; // READY + DISPATCHING
  })();
  const wait = shared.applyDeliveryEvent(dispatching, { status: D.WAITING_RIDER }, { at: T0 + 5000 });
  assert.equal(wait.order.delivery.status, D.WAITING_RIDER);
});

test('配送事件：平台取消 / 异常仅改配送状态，不自动取消订单；取餐后不自动处理', () => {
  const order = readyOrder(); // READY + WAITING_RIDER
  let res = shared.applyDeliveryEvent(order, { status: D.CANCELLED, reason: '无人接单' }, { at: T0 + 5000 });
  assert.equal(res.ok, true);
  assert.equal(res.order.status, S.READY, '订单仍留在已出餐，等待商家重新呼叫或退单');
  assert.equal(res.order.delivery.status, D.CANCELLED);
  assert.equal(res.order.delivery.statusReason, '无人接单');
  assert.equal(res.order.cancelInfo, null);

  // 取消后被重新呼叫前的旧“待接单”回调忽略
  const late = shared.applyDeliveryEvent(res.order, { status: D.WAITING_RIDER }, { at: T0 + 6000 });
  assert.equal(late.ignored, true);

  // 商家重新呼叫（DISPATCHING）→ 新回调正常生效
  const recalled = shared.applyAction(res.order, shared.ACTIONS.MERCHANT_RECALL_RIDER, {}, { at: T0 + 7000 }).order;
  const again = shared.applyDeliveryEvent(recalled, { status: D.WAITING_RIDER }, { at: T0 + 8000 });
  assert.equal(again.order.delivery.status, D.WAITING_RIDER);

  // 已过期（7）映射 FAILED
  const expired = shared.applyDeliveryEvent(order, { status: D.FAILED, reason: '已过期' }, { at: T0 + 5000 });
  assert.equal(expired.order.status, S.READY);
  assert.equal(expired.order.delivery.status, D.FAILED);

  // 骑手取餐后（配送中）收到取消 / 异常：不自动改订单
  let picked = shared.applyDeliveryEvent(order, { status: D.PICKED_UP, rider: { name: '张师傅' } }, { at: T0 + 5000 }).order;
  assert.equal(picked.status, S.DELIVERING);
  const afterPick = shared.applyDeliveryEvent(picked, { status: D.CANCELLED, reason: '骑士取消' }, { at: T0 + 6000 });
  assert.equal(afterPick.ignored, true);
  assert.equal(afterPick.code, 'AFTER_PICKUP_IGNORED');
  assert.equal(afterPick.order.status, S.DELIVERING);
  assert.equal(afterPick.order.delivery.status, D.PICKED_UP);

  // 未出餐订单不适用配送异常事件
  const shell = shared.createOrderShell({ id: 'x', amounts: { goodsCents: 2000, packFeeCents: 200, deliveryFeeCents: 600 } });
  const bad = shared.applyAction(shell, shared.ACTIONS.DELIVERY_MARK_FAILED, {}, { at: T0 });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'INVALID_STATUS');

  // 取餐后状态机同样禁止标记异常 / 取消
  const bad2 = shared.applyAction(picked, shared.ACTIONS.DELIVERY_MARK_CANCELLED, {}, { at: T0 + 6000 });
  assert.equal(bad2.ok, false);
});

test('金额：询价与实付差额计算（超出承担上限需二次确认）', () => {
  const within = shared.computeFeeDiff(600, 800, 200);
  assert.equal(within.diffCents, 200);
  assert.equal(within.withinCap, true);
  assert.equal(within.decision, 'ACCEPT');

  const over = shared.computeFeeDiff(600, 900, 200);
  assert.equal(over.diffCents, 300);
  assert.equal(over.overCents, 100);
  assert.equal(over.withinCap, false);
  assert.equal(over.decision, 'CONFIRM_REQUIRED');
  assert.deepEqual(over.options, ['BEAR', 'SWITCH_PROVIDER', 'CONTACT_CUSTOMER']);

  const cheaper = shared.computeFeeDiff(600, 500, 200);
  assert.equal(cheaper.diffCents, -100);
  assert.equal(cheaper.withinCap, true);
  assert.equal(cheaper.decision, 'ACCEPT');
});

test('达达请求体：发单 / 取消 / 追加小费与档位上限', () => {
  const order = readyOrder();
  const shop = Object.assign(shared.buildShop(), { dadaShopNo: 'SHOP-001', cityCode: '0772', dadaCallbackUrl: 'https://example.com/dada/callback' });
  const body = shared.buildDadaDispatchBody({ order, shop, receiver: { latitude: 24.32, longitude: 109.42 } });
  assert.equal(body.origin_id, '#1026');
  assert.equal(body.shop_no, 'SHOP-001');
  assert.equal(body.city_code, '0772');
  assert.equal(body.cargo_price, '26');
  assert.equal(body.cargo_num, 3);
  assert.equal(body.receiver_name, '韦小柳');
  assert.equal(body.receiver_phone, '138****6621');
  assert.equal(body.receiver_address, '城中区 阳光100 2 号楼 1801');
  assert.equal(body.receiver_lat, 24.32);
  assert.equal(body.receiver_lng, 109.42);
  assert.equal(body.callback, 'https://example.com/dada/callback');
  assert.equal(body.is_finish_code_needed, 0);
  assert.equal(body.cargo_weight, 0.8, '650g + 2×60g = 770g，按 0.1kg 取整为 0.8kg');

  assert.deepEqual(shared.buildDadaCancelBody({ originId: '#1026', cancelReasonId: 100, cancelReason: '食材售罄' }), {
    origin_id: '#1026',
    cancel_reason_id: 100,
    cancel_reason: '食材售罄',
  });
  assert.deepEqual(shared.buildDadaTipBody({ originId: '#1026', tipsYuan: 3, cityCode: '0772' }), {
    origin_id: '#1026',
    tips: 3,
    is_finish_code_needed: 0,
    city_code: '0772',
  });

  assert.equal(shared.isTipAmountAllowed(100, 0, 500), true);
  assert.equal(shared.isTipAmountAllowed(400, 0, 500), false);
  assert.equal(shared.isTipAmountAllowed(100, 400, 500), true);
  assert.equal(shared.isTipAmountAllowed(200, 400, 500), false);
  assert.equal(shared.isTipAmountAllowed(500, 100, 500), false);
});
