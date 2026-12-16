'use strict';

const { ORDER_STATUS, DELIVERY_STATUS, CANCEL_BY, REFUND_STATUS } = require('./constants');
const { formatCents } = require('./money');

/**
 * 订单展示辅助（纯函数）：两端页面共用同一套标签、等待时长高亮、售后汇总口径。
 */

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

/** 手机号脱敏：13800006621 → 138****6621 */
function maskPhone(phone) {
  const s = String(phone || '').replace(/\D/g, '');
  if (s.length === 11) return `${s.slice(0, 3)}****${s.slice(7)}`;
  return String(phone || '');
}

function formatClock(ts) {
  const d = new Date(Number(ts));
  if (isNaN(d.getTime())) return '';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDateTime(ts) {
  const d = new Date(Number(ts));
  if (isNaN(d.getTime())) return '';
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 卡片上的时间：1 分钟内「刚刚」、1 小时内「N 分钟前」、当天「HH:mm」、否则「MM-DD HH:mm」 */
function formatTimeSmart(ts, now) {
  const t = Number(ts);
  if (!isFinite(t) || t <= 0) return '';
  const n = now === undefined ? Date.now() : Number(now);
  const diff = n - t;
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`;
  const a = new Date(t);
  const b = new Date(n);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()) {
    return formatClock(t);
  }
  return formatDateTime(t);
}

function getMainTag(order) {
  const S = ORDER_STATUS;
  switch (order.status) {
    case S.PENDING_PAY:
      return { text: '待支付', tone: 'amber' };
    case S.PENDING_ACCEPT:
      return { text: '待接单', tone: 'amber' };
    case S.PREPARING:
      return { text: '制作中', tone: 'brand' };
    case S.READY:
      return { text: '已出餐', tone: 'brand' };
    case S.DELIVERING:
      return { text: '配送中', tone: 'blue' };
    case S.COMPLETED:
      return order.refundInfo && order.refundInfo.status === REFUND_STATUS.APPROVED
        ? { text: '已退款', tone: 'green' }
        : { text: '已完成', tone: 'green' };
    case S.CANCELLED:
      return { text: '已取消', tone: 'gray' };
    default:
      return { text: order.status || '', tone: 'gray' };
  }
}

/** 配送子状态标签（只在已出餐时作为标签展示；骑手接单后配送中状态已由主标签表达） */
function getRiderTag(order) {
  if (!order || order.status !== ORDER_STATUS.READY || !order.delivery) return null;
  switch (order.delivery.status) {
    case DELIVERY_STATUS.WAITING_RIDER:
      return { text: '待骑手接单', tone: 'amber' };
    case DELIVERY_STATUS.RIDER_ACCEPTED:
      return { text: '骑手已接单', tone: 'blue' };
    case DELIVERY_STATUS.RIDER_ARRIVED:
      return { text: '骑手已到店', tone: 'blue' };
    case DELIVERY_STATUS.DISPATCHING:
      return { text: '呼叫骑手中', tone: 'amber' };
    case DELIVERY_STATUS.FAILED:
    case DELIVERY_STATUS.CANCELLED:
      return { text: '呼叫已取消', tone: 'red' };
    default:
      return null;
  }
}

/** 订单卡片副标签（审核中 / 已退款 / 已拒绝 / 骑手状态等），side = customer | merchant */
function getSubTags(order, opts) {
  const side = opts && opts.side === 'merchant' ? 'merchant' : 'customer';
  const tags = [];
  if (order.cancelRequest) {
    tags.push({ text: side === 'merchant' ? '顾客申请取消' : '申请取消待审核', tone: 'red' });
  }
  if (order.cancelRejected) {
    tags.push({ text: side === 'merchant' ? '已拒绝取消申请' : '取消申请被拒', tone: 'gray' });
  }
  if (order.refundRequest) {
    tags.push({ text: '退款申请待审核', tone: 'red' });
  }
  if (order.refundInfo && order.refundInfo.status === REFUND_STATUS.REJECTED) {
    tags.push({ text: '退款被拒', tone: 'gray' });
  }
  const rider = getRiderTag(order);
  if (rider) tags.push(rider);
  return tags;
}

/** 配送状态文案（详情页） */
function riderStatusText(order) {
  const d = order && order.delivery;
  if (!d) return '';
  switch (d.status) {
    case DELIVERY_STATUS.NOT_DISPATCHED:
      return '待发单';
    case DELIVERY_STATUS.DISPATCHING:
      return '正在呼叫骑手';
    case DELIVERY_STATUS.WAITING_RIDER:
      return '等待骑手接单';
    case DELIVERY_STATUS.RIDER_ACCEPTED:
      return '骑手已接单';
    case DELIVERY_STATUS.RIDER_ARRIVED:
      return '骑手已到店';
    case DELIVERY_STATUS.PICKED_UP:
      return '骑手已取餐，配送中';
    case DELIVERY_STATUS.DELIVERED:
      return '已送达';
    case DELIVERY_STATUS.CANCELLED:
      return '呼叫已取消';
    case DELIVERY_STATUS.FAILED:
      return '呼叫已取消（发单失败）';
    default:
      return '';
  }
}

function waitTone(mins, base) {
  const b = Number(base) > 0 ? Number(base) : 10;
  if (mins >= b) return 'late';
  if (mins >= b / 2) return 'warn';
  return 'ok';
}

/**
 * 等待时长徽标：制作中「已接单 N 分钟」；已出餐且骑手未接单「待骑手接单 / 已出餐 N 分钟」。
 * 骑手接单后不再高亮。
 */
function getWaitBadge(order, shop, now) {
  if (!order) return null;
  const n = now === undefined ? Date.now() : Number(now);
  const minsSince = (ts) => {
    const t = Number(ts);
    if (!isFinite(t) || t <= 0) return 0;
    return Math.max(0, Math.floor((n - t) / 60000));
  };
  if (order.status === ORDER_STATUS.PREPARING) {
    const base = shop && shop.autoReady !== false && Number(shop.autoReadyMin) > 0 ? Number(shop.autoReadyMin) : 10;
    const mins = minsSince(order.acceptedAt);
    return { text: `⏱ 已接单 ${mins} 分钟`, tone: waitTone(mins, base), mins, base };
  }
  if (order.status === ORDER_STATUS.READY && order.delivery) {
    const st = order.delivery.status;
    const waitingSide = st === DELIVERY_STATUS.WAITING_RIDER || st === DELIVERY_STATUS.DISPATCHING || st === DELIVERY_STATUS.NOT_DISPATCHED;
    const cancelledSide = st === DELIVERY_STATUS.FAILED || st === DELIVERY_STATUS.CANCELLED;
    if (waitingSide || cancelledSide) {
      const mins = minsSince(order.readyAt);
      const base = 10;
      const prefix = st === DELIVERY_STATUS.WAITING_RIDER ? '待骑手接单' : '已出餐';
      return { text: `⏱ ${prefix} ${mins} 分钟`, tone: waitTone(mins, base), mins, base };
    }
  }
  return null;
}

/** 取消与退款信息卡文案 */
function getCancelView(order) {
  const ci = order && order.cancelInfo;
  if (!ci) return null;
  let byText = '系统取消';
  if (ci.by === CANCEL_BY.CUSTOMER) {
    byText = ci.approvedBy === CANCEL_BY.MERCHANT ? '顾客申请取消 · 商家已同意' : '顾客取消';
  } else if (ci.by === CANCEL_BY.MERCHANT) {
    byText = '商家取消';
  }
  return {
    byText,
    reason: ci.reason || '',
    refundText: ci.refunded ? `已全额退款 ${formatCents(order.amounts.totalCents)}` : '订单未支付，无需退款',
    riderText: ci.riderCallCancelled ? '已同步取消骑手呼叫' : '',
    timeText: formatDateTime(ci.at),
  };
}

/** 详情页进度条节点（依据各时间戳是否已产生） */
function getProgressSteps(order) {
  const d = order.delivery || {};
  return [
    { key: 'created', label: '已下单', done: !!order.paidAt },
    { key: 'accepted', label: '商家接单', done: !!order.acceptedAt },
    { key: 'ready', label: '已出餐', done: !!order.readyAt },
    { key: 'picked', label: '配送中', done: d.status === DELIVERY_STATUS.PICKED_UP || d.status === DELIVERY_STATUS.DELIVERED },
    { key: 'done', label: '已完成', done: !!order.completedAt },
  ];
}

/**
 * 售后汇总：顾客发起的取消申请（进行中订单）与退款申请（已完成订单）。
 * 返回数组（时间倒序）：{ key, orderId, orderNo, type, typeLabel, status, statusLabel, customerName, reason, note, amountCents, time, timeText, order }
 */
function getAfterSaleItems(orders) {
  const items = [];
  (orders || []).forEach((o) => {
    const customerName = (o.customer && o.customer.name) || (o.address && o.address.name) || '顾客';
    const total = (o.amounts && o.amounts.totalCents) || 0;

    const push = (spec) => {
      items.push(
        Object.assign(
          {
            orderId: o.id,
            orderNo: o.no,
            customerName,
            reason: '',
            note: '',
            amountCents: total,
            order: o,
          },
          spec,
          { timeText: formatDateTime(spec.time) }
        )
      );
    };

    if (o.cancelRequest) {
      push({
        key: `${o.id}-cancel-pending`,
        type: 'cancel',
        typeLabel: '取消申请',
        status: 'pending',
        statusLabel: '待处理',
        reason: o.cancelRequest.reason,
        note: o.cancelRequest.note || '',
        time: o.cancelRequest.requestedAt,
      });
    } else if (o.cancelInfo && o.cancelInfo.by === CANCEL_BY.CUSTOMER && o.cancelInfo.approvedBy === CANCEL_BY.MERCHANT) {
      push({
        key: `${o.id}-cancel-approved`,
        type: 'cancel',
        typeLabel: '取消申请',
        status: 'approved',
        statusLabel: '已同意',
        reason: o.cancelInfo.reason,
        note: '',
        time: o.cancelInfo.at,
      });
    } else if (o.cancelRejected) {
      push({
        key: `${o.id}-cancel-rejected`,
        type: 'cancel',
        typeLabel: '取消申请',
        status: 'rejected',
        statusLabel: '已拒绝',
        reason: o.cancelRejected.reason,
        note: '',
        time: o.cancelRejected.rejectedAt,
      });
    }

    if (o.refundRequest) {
      push({
        key: `${o.id}-refund-pending`,
        type: 'refund',
        typeLabel: '退款申请',
        status: 'pending',
        statusLabel: '待处理',
        reason: o.refundRequest.reason,
        note: o.refundRequest.note || '',
        amountCents: o.refundRequest.amountCents,
        time: o.refundRequest.requestedAt,
      });
    } else if (o.refundInfo) {
      const approved = o.refundInfo.status === REFUND_STATUS.APPROVED;
      push({
        key: `${o.id}-refund-${approved ? 'approved' : 'rejected'}`,
        type: 'refund',
        typeLabel: '退款申请',
        status: approved ? 'approved' : 'rejected',
        statusLabel: approved ? '已同意' : '已拒绝',
        reason: o.refundInfo.reason,
        note: o.refundInfo.note || '',
        amountCents: o.refundInfo.amountCents,
        time: o.refundInfo.processedAt,
      });
    }
  });
  return items.sort((a, b) => Number(b.time) - Number(a.time));
}

function filterAfterSaleTab(items, tab) {
  if (tab === 'pending') return items.filter((it) => it.status === 'pending');
  if (tab === 'done') return items.filter((it) => it.status !== 'pending');
  return items;
}

/** 待处理售后统计（商家端角标 / 提醒条 / 接单台红条） */
function getAfterSaleSummary(orders) {
  let pendingCancel = 0;
  let pendingRefund = 0;
  (orders || []).forEach((o) => {
    if (o.cancelRequest) pendingCancel += 1;
    if (o.refundRequest) pendingRefund += 1;
  });
  return { pendingCancel, pendingRefund, pendingTotal: pendingCancel + pendingRefund };
}

function countBuckets(orders) {
  const counts = { active: 0, done: 0, closed: 0 };
  (orders || []).forEach((o) => {
    if (o.status === ORDER_STATUS.CANCELLED) counts.closed += 1;
    else if (o.status === ORDER_STATUS.COMPLETED) {
      if (o.refundInfo && o.refundInfo.status === REFUND_STATUS.APPROVED) counts.closed += 1;
      else counts.done += 1;
    } else counts.active += 1;
  });
  return counts;
}

module.exports = {
  maskPhone,
  formatClock,
  formatDateTime,
  formatTimeSmart,
  getMainTag,
  getRiderTag,
  getSubTags,
  riderStatusText,
  waitTone,
  getWaitBadge,
  getCancelView,
  getProgressSteps,
  getAfterSaleItems,
  filterAfterSaleTab,
  getAfterSaleSummary,
  countBuckets,
};
