'use strict';

const { DELIVERY_STATUS, ORDER_STATUS } = require('./constants');
const { RIDER_TIP_OPTIONS_YUAN } = require('./constants');
const { yuanToCents } = require('./money');
const { ACTIONS, applyAction } = require('./order-rules');

/**
 * 统一配送适配层（第一版实现达达 / 京东秒送；其他运力按同一接口扩展）：
 *  - 平台状态码 → 统一配送状态映射（达达订单回调文档，2026-12-16 核对 https://newopen.imdada.cn/#/development/file/order）
 *  - 回调规范化 + 事件驱动状态机（幂等、可跨级补偿）
 *  - 达达发单 / 取消 / 追加小费请求体构造（字段以开通后开放平台文档为准）
 */

const PROVIDERS = {
  DADA: 'dada',
  UU: 'uu',
  SF: 'sf',
  FN: 'fn',
  MT: 'mt',
  FLASH: 'flash',
};

const PROVIDER_LABEL = {
  dada: '达达（京东秒送）',
  uu: 'UU 跑腿',
  sf: '顺丰同城',
  fn: '蜂鸟即配',
  mt: '美团配送',
  flash: '闪送',
};

/**
 * 达达订单回调 order_status → 统一配送状态：
 * 1 待接单、2 待取货、3 配送中、4 已完成、5 已取消、7 已过期、8 指派单、9/10 妥投异常退回、100 骑士到店、1000 创建运单失败
 */
const DADA_CALLBACK_STATUS = {
  1: { status: DELIVERY_STATUS.WAITING_RIDER, label: '待接单', retryable: true },
  2: { status: DELIVERY_STATUS.RIDER_ACCEPTED, label: '待取货（骑手已接单）', retryable: false },
  3: { status: DELIVERY_STATUS.PICKED_UP, label: '配送中', retryable: false },
  4: { status: DELIVERY_STATUS.DELIVERED, label: '已完成', retryable: false },
  5: { status: DELIVERY_STATUS.CANCELLED, label: '已取消', retryable: true },
  7: { status: DELIVERY_STATUS.FAILED, label: '已过期（无人接单）', retryable: true },
  8: { status: DELIVERY_STATUS.WAITING_RIDER, label: '指派单（待骑手接单）', retryable: true },
  9: { status: DELIVERY_STATUS.FAILED, label: '妥投异常之物品返回中', retryable: false },
  10: { status: DELIVERY_STATUS.FAILED, label: '妥投异常之物品返回完成', retryable: false },
  100: { status: DELIVERY_STATUS.RIDER_ARRIVED, label: '骑士到店', retryable: false },
  1000: { status: DELIVERY_STATUS.FAILED, label: '创建达达运单失败', retryable: true },
};

/** 达达回调 cancel_from 来源 */
const DADA_CANCEL_FROM = {
  0: '默认值',
  1: '达达配送员取消',
  2: '商家主动取消',
  3: '系统或客服取消',
};

const FORWARD_SEQUENCE = [
  DELIVERY_STATUS.WAITING_RIDER,
  DELIVERY_STATUS.RIDER_ACCEPTED,
  DELIVERY_STATUS.RIDER_ARRIVED,
  DELIVERY_STATUS.PICKED_UP,
  DELIVERY_STATUS.DELIVERED,
];

const STATUS_RANK = {
  NOT_DISPATCHED: 0,
  DISPATCHING: 0,
  WAITING_RIDER: 1,
  RIDER_ACCEPTED: 2,
  RIDER_ARRIVED: 3,
  PICKED_UP: 4,
  DELIVERED: 5,
};

function mapDadaStatus(code) {
  const hit = DADA_CALLBACK_STATUS[Number(code)];
  if (!hit) return { status: null, label: '未知状态', retryable: false, known: false };
  return Object.assign({ known: true }, hit);
}

/** 规范化达达回调（同时兼容 snake_case 与 camelCase 字段） */
function normalizeDadaCallback(payload) {
  const p = payload || {};
  const rawStatus = Number(p.order_status !== undefined ? p.order_status : p.orderStatus);
  const mapped = mapDadaStatus(rawStatus);
  const cancelFrom = p.cancel_from !== undefined ? p.cancel_from : p.cancelFrom;
  const namaRaw = p.dm_name !== undefined ? p.dm_name : p.dmName;
  const mobileRaw = p.dm_mobile !== undefined ? p.dm_mobile : p.dmMobile;
  return {
    provider: PROVIDERS.DADA,
    dadaNo: String(p.client_id || p.clientId || ''),
    originOrderId: String(p.order_id || p.originId || p.orderId || ''),
    rawStatus,
    status: mapped.status,
    statusLabel: mapped.label,
    known: mapped.known,
    retryable: mapped.retryable,
    cancelReason: String(p.cancel_reason || p.cancelReason || ''),
    cancelFrom: Number(cancelFrom || 0),
    cancelFromLabel: DADA_CANCEL_FROM[Number(cancelFrom || 0)] || '',
    rider: namaRaw || mobileRaw ? { name: String(namaRaw || ''), phone: String(mobileRaw || '') } : null,
    updateTime: Number(p.update_time !== undefined ? p.update_time : p.updateTime) || 0,
    signature: String(p.signature || ''),
    finishCode: p.finish_code !== undefined ? p.finish_code : p.finishCode,
    raw: p,
  };
}

function currentRank(order) {
  const st = order && order.delivery ? order.delivery.status : null;
  if (STATUS_RANK[st] !== undefined) return STATUS_RANK[st];
  return -1;
}

/**
 * 把配送事件应用到订单（幂等 + 可跨级补偿）：
 *   事件 status 为 WAITING_RIDER / RIDER_ACCEPTED / RIDER_ARRIVED / PICKED_UP / DELIVERED / CANCELLED / FAILED
 *   重复或过期的前进事件被忽略（ignored=true，duplicated=true）。
 * @returns {{ok:boolean, order:object, ignored?:boolean, duplicated?:boolean, code?:string, message?:string}}
 */
function applyDeliveryEvent(order, event, ctx) {
  if (!order) return { ok: false, code: 'INVALID_ORDER', message: '订单不存在' };
  const ev = event || {};
  const at = ctx && ctx.at !== undefined ? ctx.at : Date.now();
  const target = ev.status;
  if (!target || target === DELIVERY_STATUS.NOT_DISPATCHED || target === DELIVERY_STATUS.DISPATCHING) {
    return { ok: true, order, ignored: true, duplicated: false };
  }
  const current = order.delivery ? order.delivery.status : DELIVERY_STATUS.NOT_DISPATCHED;

  // 已取消订单：任何配送事件不再改变订单，仅记录被忽略
  if (order.status === ORDER_STATUS.CANCELLED) {
    return { ok: true, order, ignored: true, duplicated: true };
  }

  // 异常 / 取消事件
  if (target === DELIVERY_STATUS.CANCELLED || target === DELIVERY_STATUS.FAILED) {
    if (order.status === ORDER_STATUS.COMPLETED) return { ok: true, order, ignored: true, duplicated: true };
    if (current === target) return { ok: true, order, ignored: true, duplicated: true };
    if (current === DELIVERY_STATUS.FAILED || current === DELIVERY_STATUS.CANCELLED) {
      return { ok: true, order, ignored: true, duplicated: true };
    }
    const rank = STATUS_RANK[current] === undefined ? -1 : STATUS_RANK[current];
    if (rank >= STATUS_RANK[DELIVERY_STATUS.PICKED_UP] || order.status !== ORDER_STATUS.READY) {
      // 骑手已取餐 / 配送中 / 已完成：不自动改订单，交由人工协商 / 售后
      return { ok: true, order, ignored: true, duplicated: false, code: 'AFTER_PICKUP_IGNORED', message: '骑手已取餐后的取消 / 异常不自动改订单' };
    }
    const action = target === DELIVERY_STATUS.FAILED ? ACTIONS.DELIVERY_MARK_FAILED : ACTIONS.DELIVERY_MARK_CANCELLED;
    const res = applyAction(order, action, { reason: ev.reason || ev.cancelReason || '' }, { at });
    if (!res.ok) return { ok: false, code: res.code, message: res.message, order };
    return { ok: true, order: res.order, ignored: false, duplicated: false };
  }

  const targetRank = STATUS_RANK[target];
  if (targetRank === undefined) return { ok: true, order, ignored: true, duplicated: false, code: 'UNKNOWN_STATUS' };
  // 配送中之后，运力回传的早期状态（如重新指派待接单）不再回退
  if (current === DELIVERY_STATUS.FAILED || current === DELIVERY_STATUS.CANCELLED) {
    return { ok: true, order, ignored: true, duplicated: true };
  }
  const curRank = currentRank(order);
  if (curRank < 0) return { ok: true, order, ignored: true, duplicated: false, code: 'INVALID_ORDER_STATUS' };
  if (targetRank <= curRank) {
    return { ok: true, order, ignored: true, duplicated: true };
  }

  // 从 curRank+1 逐级推进到目标状态（跨级回调自动补齐中间节点）
  const riderDefaults = ev.rider || { name: '', phone: '' };
  let next = order;
  for (let r = curRank + 1; r <= targetRank; r++) {
    const step = FORWARD_SEQUENCE[r - 1];
    let res;
    if (step === DELIVERY_STATUS.WAITING_RIDER) {
      if (next.status === ORDER_STATUS.READY && next.delivery.status === DELIVERY_STATUS.DISPATCHING) {
        res = applyAction(next, ACTIONS.DELIVERY_DISPATCH_SUCCESS, {}, { at });
      } else {
        res = { ok: true, order: next }; // 已在待骑手接单之后无需补发单
      }
    } else if (step === DELIVERY_STATUS.RIDER_ACCEPTED) {
      res = applyAction(next, ACTIONS.RIDER_ACCEPT, { rider: riderDefaults }, { at });
    } else if (step === DELIVERY_STATUS.RIDER_ARRIVED) {
      res = applyAction(next, ACTIONS.RIDER_ARRIVE, {}, { at });
    } else if (step === DELIVERY_STATUS.PICKED_UP) {
      res = applyAction(next, ACTIONS.RIDER_PICKUP, {}, { at });
    } else if (step === DELIVERY_STATUS.DELIVERED) {
      res = applyAction(next, ACTIONS.RIDER_DELIVER, {}, { at });
    }
    if (!res.ok) return { ok: false, code: res.code, message: res.message, order: next };
    next = res.order;
  }
  if (ev.dadaNo) next.delivery.dadaNo = String(ev.dadaNo);
  return { ok: true, order: next, ignored: false, duplicated: false };
}

/** 下单询价与达达实际发单实付的差额（商家承担，超出上限需二次确认：承担 / 改运力 / 联系顾客） */
function computeFeeDiff(quotedCents, paidCents, capCents) {
  const quoted = Math.round(Number(quotedCents) || 0);
  const paid = Math.round(Number(paidCents) || 0);
  const cap = Math.max(0, Math.round(Number(capCents) || 0));
  const diffCents = paid - quoted;
  const overCents = Math.max(0, diffCents - cap);
  return {
    quotedCents: quoted,
    paidCents: paid,
    diffCents,
    capCents: cap,
    withinCap: overCents === 0,
    overCents,
    decision: overCents > 0 ? 'CONFIRM_REQUIRED' : 'ACCEPT',
    options: overCents > 0 ? ['BEAR', 'SWITCH_PROVIDER', 'CONTACT_CUSTOMER'] : [],
  };
}

/** 达达发单请求体（addOrder；字段与枚举以上线前开通的开放平台文档为准） */
function buildDadaDispatchBody(params) {
  const { order, shop, receiver, at } = params || {};
  const s = shop || {};
  const r = receiver || {};
  const items = (order && order.items) || [];
  const portions = items.reduce((n, it) => n + (Number(it.qty) || 0), 0);
  const weightG = items.reduce((n, it) => n + (Number(it.weightG) || 650) * (Number(it.qty) || 0), 0);
  const body = {
    origin_id: params.originId || (order && (order.no || order.id)) || '',
    shop_no: params.shopNo || s.dadaShopNo || '',
    city_code: params.cityCode || s.cityCode || '',
    cargo_price: String(Number(order && order.amounts ? order.amounts.goodsCents / 100 : 0)),
    is_prepay: 0,
    receiver_name: r.name || (order && order.address && order.address.name) || '',
    receiver_address: [r.area || (order && order.address && order.address.area), r.detail || (order && order.address && order.address.detail)].filter(Boolean).join(' '),
    receiver_lat: r.latitude !== undefined ? r.latitude : (order && order.address && order.address.latitude) || '',
    receiver_lng: r.longitude !== undefined ? r.longitude : (order && order.address && order.address.longitude) || '',
    receiver_phone: r.phone || (order && order.address && order.address.phone) || '',
    callback: params.callback || s.dadaCallbackUrl || '',
    cargo_weight: Math.max(0.1, Math.round(weightG / 100) / 10),
    cargo_num: Math.max(1, portions),
    is_finish_code_needed: 0,
    is_direct_delivery: 0,
    info: params.info || (order ? `外卖订单 ${order.no || order.id}` : ''),
  };
  if (at !== undefined) body.delay_publish = 0;
  return body;
}

/** 达达取消订单请求体（order/cancel） */
function buildDadaCancelBody(params) {
  const p = params || {};
  return {
    origin_id: p.originId || '',
    cancel_reason_id: p.cancelReasonId === undefined ? 0 : p.cancelReasonId,
    cancel_reason: String(p.cancelReason || ''),
  };
}

/** 达达追加小费请求体（order/addTip；仅在待接单可用，新增小费不能小于原小费，单次 ≥ ¥1） */
function buildDadaTipBody(params) {
  const p = params || {};
  return {
    origin_id: p.originId || '',
    tips: Number(p.tipsYuan || 0),
    is_finish_code_needed: 0,
    city_code: p.cityCode || '',
  };
}

function isTipAmountAllowed(amountCents, accumulatedCents, capCents) {
  const cents = Math.round(Number(amountCents));
  const allowed = RIDER_TIP_OPTIONS_YUAN.map((y) => yuanToCents(y));
  if (allowed.indexOf(cents) === -1) return false;
  return Math.round(Number(accumulatedCents) || 0) + cents <= Math.max(0, Math.round(Number(capCents) || 0));
}

module.exports = {
  PROVIDERS,
  PROVIDER_LABEL,
  DADA_CALLBACK_STATUS,
  DADA_CANCEL_FROM,
  FORWARD_SEQUENCE,
  mapDadaStatus,
  normalizeDadaCallback,
  applyDeliveryEvent,
  computeFeeDiff,
  buildDadaDispatchBody,
  buildDadaCancelBody,
  buildDadaTipBody,
  isTipAmountAllowed,
};
