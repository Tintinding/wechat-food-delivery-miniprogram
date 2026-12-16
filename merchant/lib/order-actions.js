const shared = require('./shared/index');
const store = require('./store');

/**
 * 商家端订单操作统一入口：读取最新订单 → 调用共享状态机 → 落库。
 * 返回状态机结果 { ok, order } 或 { ok:false, code, message }。
 */
function applyMerchantAction(orderId, type, payload, extraCtx) {
  const db = store.load();
  const order = store.getOrder(orderId);
  if (!order) return { ok: false, code: 'NOT_FOUND', message: '订单不存在' };
  const res = shared.applyAction(order, type, payload || {}, Object.assign({
    at: Date.now(),
    tipCapCents: shared.yuanToCents(db.shop.tipCap),
  }, extraCtx || {}));
  if (!res.ok) return res;
  store.replaceOrder(res.order);
  return res;
}

/** 出餐并模拟达达发单成功（本地模式：READY 后直接进入待骑手接单） */
function readyAndDispatch(orderId) {
  const first = applyMerchantAction(orderId, shared.ACTIONS.MERCHANT_READY, {});
  if (!first.ok) return first;
  const second = applyMerchantAction(orderId, shared.ACTIONS.DELIVERY_DISPATCH_SUCCESS, {});
  if (!second.ok) return second;
  return second;
}

/** 重新呼叫骑手（本地模式：发单成功 → 待骑手接单） */
function recallAndDispatch(orderId) {
  const first = applyMerchantAction(orderId, shared.ACTIONS.MERCHANT_RECALL_RIDER, {});
  if (!first.ok) return first;
  const second = applyMerchantAction(orderId, shared.ACTIONS.DELIVERY_DISPATCH_SUCCESS, {});
  if (!second.ok) return second;
  return second;
}

module.exports = { applyMerchantAction, readyAndDispatch, recallAndDispatch };
