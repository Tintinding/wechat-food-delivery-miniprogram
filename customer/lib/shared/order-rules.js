'use strict';

const {
  ORDER_STATUS,
  DELIVERY_STATUS,
  CANCEL_BY,
  REFUND_STATUS,
  RIDER_TIP_OPTIONS_YUAN,
  PAY_TIMEOUT_MS,
  RIDER_ACTIVE_STATUSES,
} = require('./constants');
const { yuanToCents } = require('./money');

/**
 * 订单状态机（纯函数：applyAction 不修改入参，返回 { ok, order } 或 { ok:false, code, message }）。
 * 规则来源：docs/产品设计文档.md §3、§4.3 与 docs/MVP方案.md §3、§4。
 */

const ACTIONS = {
  PAY_SUCCESS: 'pay:success',
  PAY_TIMEOUT: 'pay:timeout',
  CUSTOMER_CANCEL: 'customer:cancel',
  CUSTOMER_REQUEST_CANCEL: 'customer:requestCancel',
  CUSTOMER_WITHDRAW_CANCEL: 'customer:withdrawCancel',
  CUSTOMER_REQUEST_REFUND: 'customer:requestRefund',
  CUSTOMER_WITHDRAW_REFUND: 'customer:withdrawRefund',
  MERCHANT_ACCEPT: 'merchant:accept',
  MERCHANT_REJECT: 'merchant:reject',
  MERCHANT_READY: 'merchant:ready',
  MERCHANT_CANCEL: 'merchant:cancel',
  MERCHANT_CANCEL_RIDER_CALL: 'merchant:cancelRiderCall',
  MERCHANT_RECALL_RIDER: 'merchant:recallRider',
  MERCHANT_APPROVE_CANCEL: 'merchant:approveCancel',
  MERCHANT_REJECT_CANCEL: 'merchant:rejectCancel',
  MERCHANT_APPROVE_REFUND: 'merchant:approveRefund',
  MERCHANT_REJECT_REFUND: 'merchant:rejectRefund',
  MERCHANT_ADD_RIDER_TIP: 'merchant:addRiderTip',
  DELIVERY_DISPATCH_SUCCESS: 'delivery:dispatchSuccess',
  DELIVERY_DISPATCH_FAIL: 'delivery:dispatchFail',
  DELIVERY_MARK_FAILED: 'delivery:markFailed',
  DELIVERY_MARK_CANCELLED: 'delivery:markCancelled',
  RIDER_ACCEPT: 'rider:accept',
  RIDER_ARRIVE: 'rider:arrive',
  RIDER_PICKUP: 'rider:pickup',
  RIDER_DELIVER: 'rider:deliver',
};

const TIP_OPTION_CENTS = RIDER_TIP_OPTIONS_YUAN.map(yuanToCents);
const ORDER_TIP_CAP_CENTS = 500;

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/** 生成一张待支付外卖订单骨架（金额均为分） */
function createOrderShell(input) {
  const src = input || {};
  const amounts = Object.assign(
    {
      goodsCents: 0,
      packFeeCents: 0,
      deliveryBaseCents: 0,
      ruleSurchargeCents: 0,
      heavyAddCents: 0,
      deliveryFeeCents: 0,
      totalCents: 0,
    },
    src.amounts || {}
  );
  amounts.deliveryFeeCents = amounts.deliveryFeeCents || amounts.deliveryBaseCents + amounts.ruleSurchargeCents + amounts.heavyAddCents;
  amounts.totalCents = amounts.totalCents || amounts.goodsCents + amounts.packFeeCents + amounts.deliveryFeeCents;

  return {
    id: src.id || '',
    no: src.no || '',
    status: ORDER_STATUS.PENDING_PAY,
    paid: false,
    amounts,
    items: clone(src.items || []),
    address: clone(src.address || null),
    remark: src.remark || '',
    createdAt: src.createdAt !== undefined ? src.createdAt : Date.now(),
    paidAt: null,
    acceptedAt: null,
    readyAt: null,
    completedAt: null,
    cancelledAt: null,
    cancelRequest: null,
    cancelRejected: null,
    cancelInfo: null,
    refundRequest: null,
    refundInfo: null,
    delivery: {
      platform: 'dada',
      status: DELIVERY_STATUS.NOT_DISPATCHED,
      dadaNo: '',
      rider: null,
      riderTipCents: 0,
      tipLog: [],
    },
  };
}

function fail(code, message) {
  return { ok: false, code, message };
}

function done(order) {
  return { ok: true, order };
}

function isPendingCancel(order) {
  return !!(order && order.cancelRequest);
}

function isPendingRefund(order) {
  return !!(order && order.refundRequest);
}

function isRefunded(order) {
  return !!(order && order.refundInfo && order.refundInfo.status === REFUND_STATUS.APPROVED);
}

/** 已出餐且呼叫被取消 / 发单失败（仅可重新呼叫骑手） */
function isCallCancelled(order) {
  if (!order || order.status !== ORDER_STATUS.READY || !order.delivery) return false;
  return order.delivery.status === DELIVERY_STATUS.FAILED || order.delivery.status === DELIVERY_STATUS.CANCELLED;
}

/** 骑手已接单及之后的配送子状态（配送信息卡才可联系骑手） */
function isRiderAssigned(order) {
  if (!order || !order.delivery) return false;
  return RIDER_ACTIVE_STATUSES.indexOf(order.delivery.status) !== -1;
}

function canCustomerCancel(order) {
  if (!order) return false;
  return order.status === ORDER_STATUS.PENDING_PAY || order.status === ORDER_STATUS.PENDING_ACCEPT;
}

/** 已接单后（制作中 / 已出餐·骑手未取餐）提交取消申请；被拒后不可再次申请 */
function canCustomerRequestCancel(order) {
  if (!order) return false;
  const inKitchen = order.status === ORDER_STATUS.PREPARING || order.status === ORDER_STATUS.READY;
  return inKitchen && !order.cancelRequest && !order.cancelRejected;
}

function canCustomerRequestRefund(order) {
  if (!order || order.status !== ORDER_STATUS.COMPLETED) return false;
  if (order.refundRequest) return false;
  return !isRefunded(order);
}

/** 商家主动退单：骑手取餐前（制作中 / 已出餐）；待接单用拒单，配送中 / 已完成不允许 */
function canMerchantCancel(order) {
  if (!order) return false;
  const beforePickup = order.status === ORDER_STATUS.PREPARING || order.status === ORDER_STATUS.READY;
  return beforePickup && !order.cancelRequest;
}

function canMerchantAddTip(order) {
  if (!order || order.status !== ORDER_STATUS.READY || !order.delivery) return false;
  return order.delivery.status === DELIVERY_STATUS.WAITING_RIDER;
}

function hasActiveRiderCall(order) {
  if (!order || !order.delivery) return false;
  const s = order.delivery.status;
  return (
    s === DELIVERY_STATUS.DISPATCHING ||
    s === DELIVERY_STATUS.WAITING_RIDER ||
    s === DELIVERY_STATUS.RIDER_ACCEPTED ||
    s === DELIVERY_STATUS.RIDER_ARRIVED
  );
}

function applyAction(order, type, payload, ctx) {
  if (!order) return fail('INVALID_ORDER', '订单不存在');
  const p = payload || {};
  const c = ctx || {};
  const at = c.at !== undefined ? c.at : Date.now();
  const next = clone(order);
  const d = next.delivery || (next.delivery = { status: DELIVERY_STATUS.NOT_DISPATCHED, riderTipCents: 0, tipLog: [] });
  const S = ORDER_STATUS;
  const D = DELIVERY_STATUS;

  switch (type) {
    case ACTIONS.PAY_SUCCESS: {
      if (next.status !== S.PENDING_PAY) return fail('INVALID_STATUS', '仅待支付订单可支付');
      next.status = S.PENDING_ACCEPT;
      next.paid = true;
      next.paidAt = at;
      return done(next);
    }

    case ACTIONS.PAY_TIMEOUT: {
      if (next.status !== S.PENDING_PAY) return fail('INVALID_STATUS', '仅待支付订单可超时取消');
      const timeoutMs = c.timeoutMs !== undefined ? c.timeoutMs : PAY_TIMEOUT_MS;
      if (at - next.createdAt < timeoutMs) return fail('NOT_TIMEOUT', '尚未超过支付时限');
      next.status = S.CANCELLED;
      next.cancelledAt = at;
      next.cancelInfo = { by: CANCEL_BY.SYSTEM, reason: p.reason || '超时未支付', refunded: false, at };
      return done(next);
    }

    case ACTIONS.CUSTOMER_CANCEL: {
      if (!canCustomerCancel(next)) return fail('INVALID_STATUS', '当前状态不可直接取消，请提交取消申请或联系商家');
      const wasPaid = next.status === S.PENDING_ACCEPT;
      next.status = S.CANCELLED;
      next.cancelledAt = at;
      next.cancelInfo = {
        by: CANCEL_BY.CUSTOMER,
        reason: String(p.reason || '顾客取消订单'),
        refunded: !!next.paid || wasPaid,
        at,
      };
      next.cancelRequest = null;
      return done(next);
    }

    case ACTIONS.CUSTOMER_REQUEST_CANCEL: {
      if (!canCustomerRequestCancel(next)) {
        return fail('INVALID_STATUS', next.cancelRejected ? '取消申请已被拒绝，请联系商家协商' : '当前状态不可申请取消');
      }
      const reason = String(p.reason || '').trim();
      if (!reason) return fail('REASON_REQUIRED', '请选择取消原因');
      next.cancelRequest = { reason, note: String(p.note || '').trim(), requestedAt: at };
      return done(next);
    }

    case ACTIONS.CUSTOMER_WITHDRAW_CANCEL: {
      if (!next.cancelRequest) return fail('NO_PENDING_CANCEL', '没有待处理的取消申请');
      next.cancelRequest = null;
      return done(next);
    }

    case ACTIONS.CUSTOMER_REQUEST_REFUND: {
      if (!canCustomerRequestRefund(next)) {
        return fail('INVALID_STATUS', '仅已完成且未退款的订单可申请退款');
      }
      const reason = String(p.reason || '').trim();
      if (!reason) return fail('REASON_REQUIRED', '请选择退款原因');
      next.refundInfo = null; // 上次被拒后重新申请：以最新申请为准
      next.refundRequest = {
        reason,
        note: String(p.note || '').trim(),
        amountCents: next.amounts.totalCents,
        requestedAt: at,
      };
      return done(next);
    }

    case ACTIONS.CUSTOMER_WITHDRAW_REFUND: {
      if (!next.refundRequest) return fail('NO_PENDING_REFUND', '没有待处理的退款申请');
      next.refundRequest = null;
      return done(next);
    }

    case ACTIONS.MERCHANT_ACCEPT: {
      if (next.status !== S.PENDING_ACCEPT) return fail('INVALID_STATUS', '仅待接单订单可接单');
      next.status = S.PREPARING;
      next.acceptedAt = at;
      return done(next);
    }

    case ACTIONS.MERCHANT_REJECT: {
      if (next.status !== S.PENDING_ACCEPT) return fail('INVALID_STATUS', '仅待接单订单可拒单');
      next.status = S.CANCELLED;
      next.cancelledAt = at;
      next.cancelInfo = {
        by: CANCEL_BY.MERCHANT,
        reason: String(p.reason || '商家拒单'),
        refunded: !!next.paid,
        at,
      };
      return done(next);
    }

    case ACTIONS.MERCHANT_READY: {
      if (next.status !== S.PREPARING) return fail('INVALID_STATUS', '仅制作中订单可出餐');
      if (next.cancelRequest) return fail('PENDING_CANCEL', '顾客已申请取消，请先处理取消申请');
      next.status = S.READY;
      next.readyAt = at;
      d.status = D.DISPATCHING; // 出餐即自动呼叫骑手
      return done(next);
    }

    case ACTIONS.DELIVERY_DISPATCH_SUCCESS: {
      if (next.status !== S.READY || d.status !== D.DISPATCHING) return fail('INVALID_STATUS', '当前不在发单中');
      d.status = D.WAITING_RIDER;
      return done(next);
    }

    case ACTIONS.DELIVERY_DISPATCH_FAIL: {
      if (next.status !== S.READY || d.status !== D.DISPATCHING) return fail('INVALID_STATUS', '当前不在发单中');
      d.status = D.FAILED;
      return done(next);
    }

    case ACTIONS.DELIVERY_MARK_FAILED:
    case ACTIONS.DELIVERY_MARK_CANCELLED: {
      // 运力平台侧异常 / 取消（无人接单、已过期、骑士取消等）：订单仍留在「已出餐」，仅配送状态变为异常/已取消，商家可重新呼叫或退单
      const allowed = [D.DISPATCHING, D.WAITING_RIDER, D.RIDER_ACCEPTED, D.RIDER_ARRIVED];
      if (next.status !== S.READY || allowed.indexOf(d.status) === -1) {
        return fail('INVALID_STATUS', '仅已出餐且骑手取餐前的配送单可标记异常或取消（取餐后请走协商 / 售后）');
      }
      d.status = type === ACTIONS.DELIVERY_MARK_FAILED ? D.FAILED : D.CANCELLED;
      if (p.reason) d.statusReason = String(p.reason);
      return done(next);
    }

    case ACTIONS.MERCHANT_CANCEL_RIDER_CALL: {
      if (next.status !== S.READY || (d.status !== D.DISPATCHING && d.status !== D.WAITING_RIDER)) {
        return fail('INVALID_STATUS', '仅待骑手接单时可取消呼叫');
      }
      d.status = D.CANCELLED;
      return done(next);
    }

    case ACTIONS.MERCHANT_RECALL_RIDER: {
      if (!isCallCancelled(next)) return fail('INVALID_STATUS', '仅呼叫已取消的订单可重新呼叫骑手');
      d.status = D.DISPATCHING;
      next.readyAt = at; // 重新呼叫后等待时长重新计时
      return done(next);
    }

    case ACTIONS.RIDER_ACCEPT: {
      if (next.status !== S.READY || d.status !== D.WAITING_RIDER) return fail('INVALID_STATUS', '仅待骑手接单时可接单');
      d.status = D.RIDER_ACCEPTED;
      if (p.rider) d.rider = Object.assign({}, d.rider, p.rider);
      return done(next);
    }

    case ACTIONS.RIDER_ARRIVE: {
      if (next.status !== S.READY || d.status !== D.RIDER_ACCEPTED) return fail('INVALID_STATUS', '仅骑手已接单时可到店');
      d.status = D.RIDER_ARRIVED;
      return done(next);
    }

    case ACTIONS.RIDER_PICKUP: {
      if (next.status !== S.READY || d.status !== D.RIDER_ARRIVED) return fail('INVALID_STATUS', '仅骑手到店后可取餐');
      d.status = D.PICKED_UP;
      next.status = S.DELIVERING;
      return done(next);
    }

    case ACTIONS.RIDER_DELIVER: {
      if (next.status !== S.DELIVERING || d.status !== D.PICKED_UP) return fail('INVALID_STATUS', '仅配送中订单可送达');
      d.status = D.DELIVERED;
      next.status = S.COMPLETED;
      next.completedAt = at;
      return done(next);
    }

    case ACTIONS.MERCHANT_APPROVE_CANCEL: {
      if (!next.cancelRequest) return fail('NO_PENDING_CANCEL', '没有待处理的取消申请');
      if (next.status !== S.PREPARING && next.status !== S.READY) return fail('INVALID_STATUS', '当前状态不可处理取消申请');
      const riderCallCancelled = next.status === S.READY && hasActiveRiderCall(next);
      next.status = S.CANCELLED;
      next.cancelledAt = at;
      next.cancelInfo = {
        by: CANCEL_BY.CUSTOMER,
        approvedBy: CANCEL_BY.MERCHANT,
        reason: next.cancelRequest.reason,
        refunded: true,
        riderCallCancelled,
        at,
      };
      if (riderCallCancelled) d.status = D.CANCELLED;
      next.cancelRequest = null;
      return done(next);
    }

    case ACTIONS.MERCHANT_REJECT_CANCEL: {
      if (!next.cancelRequest) return fail('NO_PENDING_CANCEL', '没有待处理的取消申请');
      if (next.status !== S.PREPARING && next.status !== S.READY) return fail('INVALID_STATUS', '当前状态不可处理取消申请');
      next.cancelRejected = { reason: next.cancelRequest.reason, rejectedAt: at };
      next.cancelRequest = null;
      return done(next);
    }

    case ACTIONS.MERCHANT_CANCEL: {
      if (!canMerchantCancel(next)) {
        return fail('INVALID_STATUS', next.cancelRequest ? '顾客已申请取消，请处理取消申请' : '当前状态不可取消订单（骑手取餐后不允许商家单方面退单）');
      }
      const reason = String(p.reason || '').trim();
      if (!reason) return fail('REASON_REQUIRED', '请选择退单原因');
      const riderCallCancelled = next.status === S.READY && hasActiveRiderCall(next);
      next.status = S.CANCELLED;
      next.cancelledAt = at;
      next.cancelInfo = { by: CANCEL_BY.MERCHANT, reason, refunded: true, riderCallCancelled, at };
      if (riderCallCancelled) d.status = D.CANCELLED;
      return done(next);
    }

    case ACTIONS.MERCHANT_APPROVE_REFUND: {
      if (next.status !== S.COMPLETED || !next.refundRequest) return fail('NO_PENDING_REFUND', '没有待处理的退款申请');
      next.refundInfo = {
        status: REFUND_STATUS.APPROVED,
        reason: next.refundRequest.reason,
        note: next.refundRequest.note,
        amountCents: next.refundRequest.amountCents,
        processedAt: at,
        refunded: true,
      };
      next.refundRequest = null;
      return done(next);
    }

    case ACTIONS.MERCHANT_REJECT_REFUND: {
      if (next.status !== S.COMPLETED || !next.refundRequest) return fail('NO_PENDING_REFUND', '没有待处理的退款申请');
      next.refundInfo = {
        status: REFUND_STATUS.REJECTED,
        reason: next.refundRequest.reason,
        note: next.refundRequest.note,
        amountCents: next.refundRequest.amountCents,
        processedAt: at,
        refunded: false,
        rejectReason: String(p.rejectReason || '').trim(),
      };
      next.refundRequest = null;
      return done(next);
    }

    case ACTIONS.MERCHANT_ADD_RIDER_TIP: {
      if (!canMerchantAddTip(next)) return fail('INVALID_STATUS', '仅「已出餐 · 待骑手接单」时可追加配送费');
      const amountCents = Math.round(Number(p.amountCents));
      if (TIP_OPTION_CENTS.indexOf(amountCents) === -1) return fail('INVALID_TIP', '追加配送费仅支持 ¥1 / 2 / 3 / 5 档位');
      const cap = c.tipCapCents !== undefined ? c.tipCapCents : ORDER_TIP_CAP_CENTS;
      const current = Math.round(Number(d.riderTipCents) || 0);
      if (current + amountCents > cap) return fail('TIP_CAP', '已达到本单追加配送费上限');
      d.riderTipCents = current + amountCents;
      d.tipLog = (d.tipLog || []).concat([{ amountCents, at }]);
      return done(next);
    }

    default:
      return fail('UNKNOWN_ACTION', '未知操作');
  }
}

/** 「自动出餐」定时判定：制作中、无待处理取消申请、门店开启自动出餐且已到设定分钟 */
function shouldAutoReady(order, shop, now) {
  if (!order || order.status !== ORDER_STATUS.PREPARING) return false;
  if (order.cancelRequest) return false;
  if (!shop || shop.autoReady === false) return false;
  const minutes = Number(shop.autoReadyMin);
  if (!isFinite(minutes) || minutes < 1 || minutes > 120) return false;
  const acceptedAt = Number(order.acceptedAt);
  if (!isFinite(acceptedAt) || acceptedAt <= 0) return false;
  const t = now === undefined ? Date.now() : Number(now);
  return t - acceptedAt >= minutes * 60 * 1000;
}

/** 「超时未支付」定时判定 */
function shouldCancelUnpaid(order, now, timeoutMs) {
  if (!order || order.status !== ORDER_STATUS.PENDING_PAY) return false;
  const t = now === undefined ? Date.now() : Number(now);
  const limit = timeoutMs !== undefined ? timeoutMs : PAY_TIMEOUT_MS;
  return t - Number(order.createdAt) >= limit;
}

module.exports = {
  ORDER_STATUS,
  DELIVERY_STATUS,
  REFUND_STATUS,
  CANCEL_BY,
  ACTIONS,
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
};
