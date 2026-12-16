'use strict';

/**
 * 业务常量与状态定义（唯一来源：docs/产品设计文档.md §3 / §4.3）。
 * 金额一律用「分」的整数表示，仅展示层格式化为元。
 */

const ORDER_STATUS = {
  PENDING_PAY: 'PENDING_PAY',
  PENDING_ACCEPT: 'PENDING_ACCEPT',
  PREPARING: 'PREPARING',
  READY: 'READY',
  DELIVERING: 'DELIVERING',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

const ORDER_STATUS_LABEL = {
  PENDING_PAY: '待支付',
  PENDING_ACCEPT: '待接单',
  PREPARING: '制作中',
  READY: '已出餐',
  DELIVERING: '配送中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
};

const DELIVERY_STATUS = {
  NOT_DISPATCHED: 'NOT_DISPATCHED',
  DISPATCHING: 'DISPATCHING',
  WAITING_RIDER: 'WAITING_RIDER',
  RIDER_ACCEPTED: 'RIDER_ACCEPTED',
  RIDER_ARRIVED: 'RIDER_ARRIVED',
  PICKED_UP: 'PICKED_UP',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  FAILED: 'FAILED',
};

const DELIVERY_STATUS_LABEL = {
  NOT_DISPATCHED: '待发单',
  DISPATCHING: '发单中',
  WAITING_RIDER: '待骑手接单',
  RIDER_ACCEPTED: '骑手已接单',
  RIDER_ARRIVED: '骑手已到店',
  PICKED_UP: '配送中',
  DELIVERED: '已送达',
  CANCELLED: '已取消',
  FAILED: '异常',
};

/** 顾客待接单直接取消 / 已接单后申请取消的原因（顾客端） */
const CANCEL_REASONS = ['点错了 / 不想要了', '配送时间太久', '想修改订单内容', '其他原因'];

/** 已完成订单申请退款的原因（顾客端） */
const REFUND_REASONS = ['餐品撒漏 / 破损', '餐品异物 / 变质', '口味不符 / 做错了', '少送 / 漏送', '其他原因'];

/** 商家拒单 / 主动退单的原因（商家端） */
const MERCHANT_CANCEL_REASONS = ['食材售罄 / 缺货', '门店太忙，暂时无法出餐', '无法配送', '其他原因'];

const CANCEL_BY = {
  CUSTOMER: 'customer',
  MERCHANT: 'merchant',
  SYSTEM: 'system',
};

const REFUND_STATUS = {
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
};

/** 追加配送费档位（元），仅商家端在「已出餐 · 待骑手接单」时可用 */
const RIDER_TIP_OPTIONS_YUAN = [1, 2, 3, 5];

/** 未支付订单自动取消时限（毫秒），默认 15 分钟（MVP 可配置） */
const PAY_TIMEOUT_MS = 15 * 60 * 1000;

/** 骑手接单后仍可查看/联系骑手的配送子状态 */
const RIDER_ACTIVE_STATUSES = [
  DELIVERY_STATUS.RIDER_ACCEPTED,
  DELIVERY_STATUS.RIDER_ARRIVED,
  DELIVERY_STATUS.PICKED_UP,
  DELIVERY_STATUS.DELIVERED,
];

module.exports = {
  ORDER_STATUS,
  ORDER_STATUS_LABEL,
  DELIVERY_STATUS,
  DELIVERY_STATUS_LABEL,
  CANCEL_REASONS,
  REFUND_REASONS,
  MERCHANT_CANCEL_REASONS,
  CANCEL_BY,
  REFUND_STATUS,
  RIDER_TIP_OPTIONS_YUAN,
  PAY_TIMEOUT_MS,
  RIDER_ACTIVE_STATUSES,
};
