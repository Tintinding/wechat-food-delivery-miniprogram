'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ACTIONS,
  ORDER_STATUS,
  DELIVERY_STATUS,
  REFUND_STATUS,
  createOrderShell,
  applyAction,
  isPendingCancel,
  isPendingRefund,
  isRefunded,
  isCallCancelled,
  isRiderAssigned,
  canCustomerCancel,
  canCustomerRequestCancel,
  canCustomerRequestRefund,
  canMerchantCancel,
  canMerchantAddTip,
  shouldAutoReady,
  shouldCancelUnpaid,
} = require('../packages/shared/order-rules');
const { buildShop } = require('../packages/shared/seed');
const { PAY_TIMEOUT_MS } = require('../packages/shared/constants');

const T0 = new Date(2026, 11, 16, 12, 0, 0).getTime();
const MIN = 60 * 1000;

function mk(overrides) {
  const base = createOrderShell({
    id: 'o1',
    no: '1027',
    amounts: { goodsCents: 2300, packFeeCents: 200, deliveryBaseCents: 600, heavyAddCents: 0, deliveryFeeCents: 600 },
    createdAt: T0,
  });
  return Object.assign(base, overrides || {});
}

function act(order, type, payload, at, extraCtx) {
  return applyAction(order, type, payload || {}, Object.assign({ at: at === undefined ? T0 + MIN : at }, extraCtx || {}));
}

function ok(res) {
  assert.equal(res.ok, true, res.message || JSON.stringify(res));
  return res.order;
}

function paidOrder() {
  return ok(act(mk(), ACTIONS.PAY_SUCCESS));
}

test('金额骨架：实付 = 商品 + 打包费 + 配送费（分）', () => {
  const o = mk();
  assert.equal(o.amounts.deliveryFeeCents, 600);
  assert.equal(o.amounts.totalCents, 3100);
  assert.equal(o.status, ORDER_STATUS.PENDING_PAY);
  assert.equal(o.delivery.status, DELIVERY_STATUS.NOT_DISPATCHED);
});

test('主流程：待支付 → 待接单 → 制作中 → 已出餐 → 配送中 → 已完成', () => {
  const pendingPay = mk();
  assert.equal(canCustomerCancel(pendingPay), true);

  const paid = ok(act(pendingPay, ACTIONS.PAY_SUCCESS));
  assert.equal(paid.status, ORDER_STATUS.PENDING_ACCEPT);
  assert.equal(paid.paid, true);
  assert.equal(pendingPay.status, ORDER_STATUS.PENDING_PAY, '不应修改入参');

  const accepted = ok(act(paid, ACTIONS.MERCHANT_ACCEPT));
  assert.equal(accepted.status, ORDER_STATUS.PREPARING);
  assert.equal(accepted.acceptedAt, T0 + MIN);

  const ready = ok(act(accepted, ACTIONS.MERCHANT_READY));
  assert.equal(ready.status, ORDER_STATUS.READY);
  assert.equal(ready.delivery.status, DELIVERY_STATUS.DISPATCHING, '出餐即自动呼叫骑手');

  const waiting = ok(act(ready, ACTIONS.DELIVERY_DISPATCH_SUCCESS));
  assert.equal(waiting.delivery.status, DELIVERY_STATUS.WAITING_RIDER);
  assert.equal(canMerchantAddTip(waiting), true);

  const riderAccepted = ok(act(waiting, ACTIONS.RIDER_ACCEPT, { rider: { name: '张师傅', phone: '138****6671' } }));
  assert.equal(riderAccepted.delivery.status, DELIVERY_STATUS.RIDER_ACCEPTED);
  assert.equal(riderAccepted.delivery.rider.name, '张师傅');
  assert.equal(isRiderAssigned(riderAccepted), true);
  assert.equal(canMerchantAddTip(riderAccepted), false);

  const arrived = ok(act(riderAccepted, ACTIONS.RIDER_ARRIVE));
  assert.equal(arrived.delivery.status, DELIVERY_STATUS.RIDER_ARRIVED);

  // 取餐前仍可取消申请 / 商家退单
  assert.equal(canCustomerRequestCancel(arrived), true);
  assert.equal(canMerchantCancel(arrived), true);

  const picked = ok(act(arrived, ACTIONS.RIDER_PICKUP));
  assert.equal(picked.status, ORDER_STATUS.DELIVERING);
  assert.equal(picked.delivery.status, DELIVERY_STATUS.PICKED_UP);
  assert.equal(canCustomerRequestCancel(picked), false);
  assert.equal(canMerchantCancel(picked), false);
  assert.equal(canCustomerCancel(picked), false);

  const done = ok(act(picked, ACTIONS.RIDER_DELIVER));
  assert.equal(done.status, ORDER_STATUS.COMPLETED);
  assert.equal(done.delivery.status, DELIVERY_STATUS.DELIVERED);
  assert.equal(done.completedAt, T0 + MIN);
  assert.equal(canCustomerRequestRefund(done), true);
  assert.equal(canMerchantCancel(done), false);
  assert.equal(canCustomerRequestCancel(done), false);
});

test('非法流转被拒绝', () => {
  const o = mk();
  assert.equal(act(o, ACTIONS.MERCHANT_ACCEPT).ok, false);
  assert.equal(act(o, ACTIONS.MERCHANT_READY).ok, false);
  assert.equal(act(o, ACTIONS.RIDER_PICKUP).ok, false);
  assert.equal(act(o, ACTIONS.MERCHANT_CANCEL, { reason: '无法配送' }).ok, false);
  assert.equal(act(o, ACTIONS.CUSTOMER_REQUEST_REFUND, { reason: '其他原因' }).ok, false);
  assert.equal(act(o, ACTIONS.UNKNOWN, {}).ok, false);
  const paid = paidOrder();
  assert.equal(act(paid, ACTIONS.PAY_SUCCESS).ok, false);
  const ready = ok(act(ok(act(paid, ACTIONS.MERCHANT_ACCEPT)), ACTIONS.MERCHANT_READY));
  assert.equal(act(ready, ACTIONS.RIDER_ACCEPT).ok, false, '未进入待骑手接单不可接单');
  assert.equal(act(ready, ACTIONS.DELIVERY_DISPATCH_SUCCESS).ok, true);
});

test('待接单顾客直接取消：全额退款、无需审核', () => {
  const paid = paidOrder();
  const res = act(paid, ACTIONS.CUSTOMER_CANCEL, { reason: '点错了 / 不想要了' });
  const o = ok(res);
  assert.equal(o.status, ORDER_STATUS.CANCELLED);
  assert.equal(o.cancelInfo.by, 'customer');
  assert.equal(o.cancelInfo.refunded, true);
  assert.equal(o.cancelInfo.reason, '点错了 / 不想要了');
  assert.equal(o.cancelRequest, null);
  assert.equal(canCustomerCancel(o), false);

  // 待支付取消不退款
  const unpaid = ok(act(mk(), ACTIONS.CUSTOMER_CANCEL));
  assert.equal(unpaid.cancelInfo.refunded, false);
});

test('已接单后顾客申请取消：可撤回；商家可拒绝（不可再次申请）或同意', () => {
  const preparing = ok(act(paidOrder(), ACTIONS.MERCHANT_ACCEPT));
  assert.equal(canCustomerRequestCancel(preparing), true);
  assert.equal(act(preparing, ACTIONS.CUSTOMER_REQUEST_CANCEL, {}).ok, false, '必须选原因');

  const requested = ok(act(preparing, ACTIONS.CUSTOMER_REQUEST_CANCEL, { reason: '配送时间太久' }));
  assert.equal(isPendingCancel(requested), true);
  assert.equal(canCustomerRequestCancel(requested), false);
  assert.equal(canMerchantCancel(requested), false, '待审核时商家走审核操作而不是直接退单');

  // 撤回后可再次申请
  const withdrawn = ok(act(requested, ACTIONS.CUSTOMER_WITHDRAW_CANCEL));
  assert.equal(withdrawn.cancelRequest, null);
  assert.equal(canCustomerRequestCancel(withdrawn), true);

  const requestedAgain = ok(act(withdrawn, ACTIONS.CUSTOMER_REQUEST_CANCEL, { reason: '想修改订单内容' }));
  assert.equal(act(requestedAgain, ACTIONS.MERCHANT_READY).ok, false, '待审核取消申请时不可出餐');

  const rejected = ok(act(requestedAgain, ACTIONS.MERCHANT_REJECT_CANCEL));
  assert.equal(rejected.status, ORDER_STATUS.PREPARING);
  assert.equal(rejected.cancelRequest, null);
  assert.equal(rejected.cancelRejected.reason, '想修改订单内容');
  assert.equal(canCustomerRequestCancel(rejected), false, '被拒后不再提供申请入口');
  assert.equal(canMerchantCancel(rejected), true);

  // 重新申请并同意：已取消 + 全额退款
  const req4 = ok(act(withdrawn, ACTIONS.CUSTOMER_REQUEST_CANCEL, { reason: '配送时间太久' }));
  const approved = ok(act(req4, ACTIONS.MERCHANT_APPROVE_CANCEL));
  assert.equal(approved.status, ORDER_STATUS.CANCELLED);
  assert.equal(approved.cancelInfo.by, 'customer');
  assert.equal(approved.cancelInfo.approvedBy, 'merchant');
  assert.equal(approved.cancelInfo.reason, '配送时间太久');
  assert.equal(approved.cancelInfo.refunded, true);
  assert.equal(approved.cancelRequest, null);
});

test('已出餐·骑手已接单时同意取消申请：同步取消骑手呼叫', () => {
  let o = paidOrder();
  o = ok(act(o, ACTIONS.MERCHANT_ACCEPT));
  o = ok(act(o, ACTIONS.MERCHANT_READY));
  o = ok(act(o, ACTIONS.DELIVERY_DISPATCH_SUCCESS));
  o = ok(act(o, ACTIONS.RIDER_ACCEPT, { rider: { name: '张师傅' } }));
  o = ok(act(o, ACTIONS.CUSTOMER_REQUEST_CANCEL, { reason: '配送时间太久' }));
  const approved = ok(act(o, ACTIONS.MERCHANT_APPROVE_CANCEL));
  assert.equal(approved.status, ORDER_STATUS.CANCELLED);
  assert.equal(approved.cancelInfo.riderCallCancelled, true);
  assert.equal(approved.delivery.status, DELIVERY_STATUS.CANCELLED);
});

test('商家拒单 / 主动退单：骑手取餐前可退，取餐后与已完成不可退', () => {
  const paid = paidOrder();
  assert.equal(act(paid, ACTIONS.MERCHANT_REJECT, {}).ok, true);
  const rejected = ok(act(paid, ACTIONS.MERCHANT_REJECT, { reason: '食材售罄 / 缺货' }));
  assert.equal(rejected.status, ORDER_STATUS.CANCELLED);
  assert.equal(rejected.cancelInfo.by, 'merchant');
  assert.equal(rejected.cancelInfo.refunded, true);

  const preparing = ok(act(paidOrder(), ACTIONS.MERCHANT_ACCEPT));
  assert.equal(act(preparing, ACTIONS.MERCHANT_CANCEL, {}).ok, false, '必须选原因');
  const cancelled = ok(act(preparing, ACTIONS.MERCHANT_CANCEL, { reason: '门店太忙，暂时无法出餐' }));
  assert.equal(cancelled.status, ORDER_STATUS.CANCELLED);
  assert.equal(cancelled.cancelInfo.by, 'merchant');
  assert.equal(cancelled.cancelInfo.riderCallCancelled, false);
  assert.equal(cancelled.cancelInfo.refunded, true);

  // 已出餐 · 待骑手接单 → 退单并取消呼叫
  let ready = ok(act(ok(act(paidOrder(), ACTIONS.MERCHANT_ACCEPT)), ACTIONS.MERCHANT_READY));
  ready = ok(act(ready, ACTIONS.DELIVERY_DISPATCH_SUCCESS));
  const r1 = ok(act(ready, ACTIONS.MERCHANT_CANCEL, { reason: '无法配送' }));
  assert.equal(r1.cancelInfo.riderCallCancelled, true);
  assert.equal(r1.delivery.status, DELIVERY_STATUS.CANCELLED);

  // 配送中不可退
  const delivering = ok(act(ok(act(ok(act(ready, ACTIONS.RIDER_ACCEPT)), ACTIONS.RIDER_ARRIVE)), ACTIONS.RIDER_PICKUP));
  assert.equal(delivering.status, ORDER_STATUS.DELIVERING);
  assert.equal(act(delivering, ACTIONS.MERCHANT_CANCEL, { reason: '无法配送' }).ok, false);
  const delivered = ok(act(delivering, ACTIONS.RIDER_DELIVER));
  assert.equal(act(delivered, ACTIONS.MERCHANT_CANCEL, { reason: '无法配送' }).ok, false);
});

test('呼叫取消与重新呼叫：已出餐订单只可重新呼叫骑手', () => {
  let o = ok(act(ok(act(paidOrder(), ACTIONS.MERCHANT_ACCEPT)), ACTIONS.MERCHANT_READY));
  o = ok(act(o, ACTIONS.DELIVERY_DISPATCH_FAIL));
  assert.equal(o.delivery.status, DELIVERY_STATUS.FAILED);
  assert.equal(isCallCancelled(o), true);
  assert.equal(canMerchantAddTip(o), false);
  assert.equal(act(o, ACTIONS.RIDER_ACCEPT).ok, false);

  o = ok(act(o, ACTIONS.MERCHANT_RECALL_RIDER, {}, T0 + 5 * MIN));
  assert.equal(o.delivery.status, DELIVERY_STATUS.DISPATCHING);
  assert.equal(o.readyAt, T0 + 5 * MIN, '重新呼叫后等待时长重新计时');

  o = ok(act(o, ACTIONS.DELIVERY_DISPATCH_SUCCESS));
  o = ok(act(o, ACTIONS.MERCHANT_CANCEL_RIDER_CALL));
  assert.equal(o.delivery.status, DELIVERY_STATUS.CANCELLED);
  assert.equal(isCallCancelled(o), true);
  assert.equal(act(o, ACTIONS.MERCHANT_CANCEL_RIDER_CALL).ok, false);

  o = ok(act(o, ACTIONS.MERCHANT_RECALL_RIDER));
  assert.equal(o.delivery.status, DELIVERY_STATUS.DISPATCHING);
});

test('追加配送费：仅待骑手接单可用，档位 ¥1/2/3/5，单笔上限默认 ¥5，不计入订单金额', () => {
  let o = ok(act(ok(act(paidOrder(), ACTIONS.MERCHANT_ACCEPT)), ACTIONS.MERCHANT_READY));
  assert.equal(canMerchantAddTip(o), false, '发单中不可追加');
  assert.equal(act(o, ACTIONS.MERCHANT_ADD_RIDER_TIP, { amountCents: 100 }).ok, false);
  o = ok(act(o, ACTIONS.DELIVERY_DISPATCH_SUCCESS));

  assert.equal(act(o, ACTIONS.MERCHANT_ADD_RIDER_TIP, { amountCents: 400 }).code, 'INVALID_TIP');
  o = ok(act(o, ACTIONS.MERCHANT_ADD_RIDER_TIP, { amountCents: 100 }));
  o = ok(act(o, ACTIONS.MERCHANT_ADD_RIDER_TIP, { amountCents: 200 }));
  assert.equal(o.delivery.riderTipCents, 300);
  assert.equal(o.delivery.tipLog.length, 2);
  assert.equal(o.amounts.totalCents, 3100, '追加配送费不进入买家实付');
  assert.equal(act(o, ACTIONS.MERCHANT_ADD_RIDER_TIP, { amountCents: 500 }).code, 'TIP_CAP');

  // 自定义上限
  const bigger = ok(act(o, ACTIONS.MERCHANT_ADD_RIDER_TIP, { amountCents: 500 }, undefined, { tipCapCents: 1000 }));
  assert.equal(bigger.delivery.riderTipCents, 800);

  // 骑手接单后不可追加
  const accepted = ok(act(o, ACTIONS.RIDER_ACCEPT));
  assert.equal(canMerchantAddTip(accepted), false);
  assert.equal(act(accepted, ACTIONS.MERCHANT_ADD_RIDER_TIP, { amountCents: 100 }).ok, false);
});

function completedOrder() {
  let o = paidOrder();
  o = ok(act(o, ACTIONS.MERCHANT_ACCEPT));
  o = ok(act(o, ACTIONS.MERCHANT_READY));
  o = ok(act(o, ACTIONS.DELIVERY_DISPATCH_SUCCESS));
  o = ok(act(o, ACTIONS.RIDER_ACCEPT));
  o = ok(act(o, ACTIONS.RIDER_ARRIVE));
  o = ok(act(o, ACTIONS.RIDER_PICKUP));
  o = ok(act(o, ACTIONS.RIDER_DELIVER));
  return o;
}

test('已完成订单退款申请：提交 / 撤回 / 同意 / 拒绝后重新申请', () => {
  const o = completedOrder();
  assert.equal(o.status, ORDER_STATUS.COMPLETED);
  assert.equal(o.paid, true);
  assert.equal(isRefunded(o), false);

  assert.equal(act(o, ACTIONS.CUSTOMER_REQUEST_REFUND, {}).ok, false, '必须选原因');
  const req = ok(act(o, ACTIONS.CUSTOMER_REQUEST_REFUND, { reason: '餐品撒漏 / 破损', note: '汤撒了一半' }));
  assert.equal(isPendingRefund(req), true);
  assert.equal(req.refundRequest.amountCents, 3100, '退款金额为实付金额');
  assert.equal(req.refundRequest.note, '汤撒了一半');
  assert.equal(canCustomerRequestRefund(req), false);

  const withdrawn = ok(act(req, ACTIONS.CUSTOMER_WITHDRAW_REFUND));
  assert.equal(withdrawn.refundRequest, null);
  assert.equal(canCustomerRequestRefund(withdrawn), true);

  const req2 = ok(act(withdrawn, ACTIONS.CUSTOMER_REQUEST_REFUND, { reason: '少送 / 漏送' }));
  const rejected = ok(act(req2, ACTIONS.MERCHANT_REJECT_REFUND, { rejectReason: '已核对出餐记录无漏送' }));
  assert.equal(rejected.refundInfo.status, REFUND_STATUS.REJECTED);
  assert.equal(rejected.refundInfo.refunded, false);
  assert.equal(rejected.refundInfo.amountCents, 3100);
  assert.equal(isRefunded(rejected), false);
  assert.equal(canCustomerRequestRefund(rejected), true, '被拒后可重新申请');

  const req3 = ok(act(rejected, ACTIONS.CUSTOMER_REQUEST_REFUND, { reason: '餐品异物 / 变质', note: '有异物' }));
  assert.equal(req3.refundInfo, null, '重新申请后以最新申请为准，旧结论清空');
  assert.equal(req3.refundRequest.reason, '餐品异物 / 变质');

  const approved = ok(act(req3, ACTIONS.MERCHANT_APPROVE_REFUND));
  assert.equal(approved.refundInfo.status, REFUND_STATUS.APPROVED);
  assert.equal(approved.refundInfo.refunded, true);
  assert.equal(approved.refundInfo.amountCents, 3100);
  assert.equal(approved.refundRequest, null);
  assert.equal(isRefunded(approved), true);
  assert.equal(canCustomerRequestRefund(approved), false, '已退款不可再申请');
  assert.equal(act(approved, ACTIONS.CUSTOMER_REQUEST_REFUND, { reason: '其他原因' }).ok, false);
  assert.equal(act(approved, ACTIONS.MERCHANT_APPROVE_REFUND).ok, false);
});

test('自动出餐判定：到点、开关、待审核取消时暂停', () => {
  const shop = buildShop(); // autoReady true, 10 分钟
  const accepted = ok(act(paidOrder(), ACTIONS.MERCHANT_ACCEPT, {}, T0));
  assert.equal(shouldAutoReady(accepted, shop, T0 + 9 * MIN), false);
  assert.equal(shouldAutoReady(accepted, shop, T0 + 10 * MIN), true);
  assert.equal(shouldAutoReady(accepted, Object.assign({}, shop, { autoReady: false }), T0 + 10 * MIN), false);
  assert.equal(shouldAutoReady(accepted, Object.assign({}, shop, { autoReadyMin: 5 }), T0 + 5 * MIN), true);
  assert.equal(shouldAutoReady(accepted, Object.assign({}, shop, { autoReadyMin: 0 }), T0 + 10 * MIN), false);
  const pendingCancel = ok(act(accepted, ACTIONS.CUSTOMER_REQUEST_CANCEL, { reason: '其他原因' }));
  assert.equal(shouldAutoReady(pendingCancel, shop, T0 + 30 * MIN), false);
  assert.equal(shouldAutoReady(ok(act(accepted, ACTIONS.MERCHANT_READY)), shop, T0 + 30 * MIN), false);
});

test('超时未支付自动取消（默认 15 分钟）', () => {
  const o = mk();
  assert.equal(shouldCancelUnpaid(o, T0 + PAY_TIMEOUT_MS - 1), false);
  assert.equal(shouldCancelUnpaid(o, T0 + PAY_TIMEOUT_MS), true);
  assert.equal(act(o, ACTIONS.PAY_TIMEOUT, {}, T0 + 5 * MIN).ok, false);
  const res = ok(act(o, ACTIONS.PAY_TIMEOUT, {}, T0 + PAY_TIMEOUT_MS));
  assert.equal(res.status, ORDER_STATUS.CANCELLED);
  assert.equal(res.cancelInfo.by, 'system');
  assert.equal(res.cancelInfo.refunded, false);
  assert.equal(paidOrder().paid, true);
  assert.equal(shouldCancelUnpaid(paidOrder(), T0 + PAY_TIMEOUT_MS + MIN), false);
});
