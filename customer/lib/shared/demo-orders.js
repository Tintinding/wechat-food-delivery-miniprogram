'use strict';

const { ORDER_STATUS, DELIVERY_STATUS, REFUND_STATUS, CANCEL_BY } = require('./constants');

/**
 * 本地演示订单（测试号阶段两端各自内置，覆盖各状态与售后场景，供接单台 / 订单列表 / 详情 / 售后演示）。
 * 时间戳均相对 now 计算；每次调用返回全新数组。
 */

const MIN = 60 * 1000;

function img(id) {
  return `/assets/dishes/${id}.svg`;
}

function amountsOf(goodsCents, deliveryBaseCents, opts) {
  const o = opts || {};
  const ruleSurchargeCents = o.ruleSurchargeCents || 0;
  const heavyAddCents = o.heavyAddCents || 0;
  const deliveryFeeCents = deliveryBaseCents + ruleSurchargeCents + heavyAddCents;
  return {
    goodsCents,
    packFeeCents: 200,
    deliveryBaseCents,
    ruleSurchargeCents,
    heavyAddCents,
    deliveryFeeCents,
    totalCents: goodsCents + 200 + deliveryFeeCents,
  };
}

function mkDelivery(status, opts) {
  const o = opts || {};
  return {
    platform: 'dada',
    status,
    dadaNo: o.dadaNo || '',
    rider: o.rider || null,
    riderTipCents: o.riderTipCents || 0,
    tipLog: o.tipLog || [],
  };
}

const RIDER_ZHANG = { name: '张师傅', phone: '138****6671' };
const RIDER_LI = { name: '李师傅', phone: '137****4410' };

/** 生成演示订单列表（新→旧排序由调用方决定，这里按编号展示顺序返回） */
function createDemoOrders(now) {
  const t = now === undefined ? Date.now() : now;
  const ago = (m) => t - m * MIN;
  const base = {
    paid: true,
    remark: '',
    createdAt: ago(60),
    paidAt: ago(60),
    acceptedAt: null,
    readyAt: null,
    completedAt: null,
    cancelledAt: null,
    cancelRequest: null,
    cancelRejected: null,
    cancelInfo: null,
    refundRequest: null,
    refundInfo: null,
  };

  const list = [
    // 1. 待接单（已支付）
    Object.assign({}, base, {
      id: '1025',
      no: '#1025',
      status: ORDER_STATUS.PENDING_ACCEPT,
      createdAt: ago(2),
      paidAt: ago(2),
      customer: { name: '韦小柳', phone: '138****6621' },
      address: { name: '韦小柳', phone: '138****6621', area: '城中区', detail: '阳光100城市广场 2 号楼 1801', distKm: 1.8 },
      items: [
        { productId: 'p1', name: '原味螺蛳粉', specText: '微辣 · 炸蛋', qty: 1, unitPriceCents: 2100, image: img('p1') },
        { productId: 'p8', name: '冰镇酸梅汤', specText: '', qty: 1, unitPriceCents: 500, image: img('p8') },
      ],
      amounts: amountsOf(2600, 600),
      remark: '多加酸笋',
      delivery: mkDelivery(DELIVERY_STATUS.NOT_DISPATCHED),
    }),

    // 2. 制作中 + 顾客申请取消待审核
    Object.assign({}, base, {
      id: '1023',
      no: '#1023',
      status: ORDER_STATUS.PREPARING,
      createdAt: ago(9),
      paidAt: ago(9),
      acceptedAt: ago(7),
      customer: { name: '覃先生', phone: '132****5580' },
      address: { name: '覃先生', phone: '132****5580', area: '城中区', detail: '五星步行街 金运来大厦 6F', distKm: 2.1 },
      items: [
        { productId: 'p2', name: '招牌炸蛋螺蛳粉', specText: '特辣', qty: 1, unitPriceCents: 2200, image: img('p2') },
        { productId: 'p7', name: '卤蛋', specText: '', qty: 1, unitPriceCents: 200, image: img('p7') },
      ],
      amounts: amountsOf(2400, 600),
      cancelRequest: { reason: '配送时间太久', note: '', requestedAt: ago(2) },
      delivery: mkDelivery(DELIVERY_STATUS.NOT_DISPATCHED),
    }),

    // 3. 制作中（无申请，自动出餐演示）
    Object.assign({}, base, {
      id: '1026',
      no: '#1026',
      status: ORDER_STATUS.PREPARING,
      createdAt: ago(5),
      paidAt: ago(5),
      acceptedAt: ago(3),
      customer: { name: '杨女士', phone: '186****9077' },
      address: { name: '杨女士', phone: '186****9077', area: '鱼峰区', detail: '窑埠古镇 5 栋', distKm: 2.9 },
      items: [
        { productId: 'p1', name: '原味螺蛳粉', specText: '微辣', qty: 1, unitPriceCents: 1800, image: img('p1') },
        { productId: 'p9', name: '原味豆奶', specText: '', qty: 1, unitPriceCents: 400, image: img('p9') },
      ],
      amounts: amountsOf(2200, 600),
      delivery: mkDelivery(DELIVERY_STATUS.NOT_DISPATCHED),
    }),

    // 4. 已出餐 · 待骑手接单
    Object.assign({}, base, {
      id: '1022',
      no: '#1022',
      status: ORDER_STATUS.READY,
      createdAt: ago(12),
      paidAt: ago(12),
      acceptedAt: ago(10),
      readyAt: ago(3),
      customer: { name: '陈女士', phone: '135****6172' },
      address: { name: '陈女士', phone: '135****6172', area: '城中区', detail: '地王大厦 12F', distKm: 2.3 },
      items: [
        { productId: 'p1', name: '原味螺蛳粉', specText: '微辣', qty: 1, unitPriceCents: 1800, image: img('p1') },
        { productId: 'p6', name: '炸腐竹', specText: '', qty: 1, unitPriceCents: 300, image: img('p6') },
      ],
      amounts: amountsOf(2100, 600),
      delivery: mkDelivery(DELIVERY_STATUS.WAITING_RIDER, { dadaNo: 'DD202612160001' }),
    }),

    // 5. 已出餐 · 骑手已接单（已追加配送费 ¥1）
    Object.assign({}, base, {
      id: '1021',
      no: '#1021',
      status: ORDER_STATUS.READY,
      createdAt: ago(20),
      paidAt: ago(20),
      acceptedAt: ago(18),
      readyAt: ago(8),
      customer: { name: '刘先生', phone: '139****2231' },
      address: { name: '刘先生', phone: '139****2231', area: '城中区', detail: '阳光100城市广场 3 号楼 502', distKm: 1.9 },
      items: [{ productId: 'p2', name: '招牌炸蛋螺蛳粉', specText: '微辣', qty: 2, unitPriceCents: 2200, image: img('p2') }],
      amounts: amountsOf(4400, 600),
      delivery: mkDelivery(DELIVERY_STATUS.RIDER_ACCEPTED, {
        dadaNo: 'DD202612160002',
        rider: RIDER_ZHANG,
        riderTipCents: 100,
        tipLog: [{ amountCents: 100, at: ago(6) }],
      }),
    }),

    // 6. 已出餐 · 骑手已到店
    Object.assign({}, base, {
      id: '1020',
      no: '#1020',
      status: ORDER_STATUS.READY,
      createdAt: ago(24),
      paidAt: ago(24),
      acceptedAt: ago(22),
      readyAt: ago(11),
      customer: { name: '郑女士', phone: '138****9032' },
      address: { name: '郑女士', phone: '138****9032', area: '城中区', detail: '金运来大厦 5F', distKm: 1.5 },
      items: [
        { productId: 'p10', name: '鸭脚螺蛳粉', specText: '中辣', qty: 1, unitPriceCents: 2400, image: img('p10') },
        { productId: 'p18', name: '绿豆沙', specText: '', qty: 1, unitPriceCents: 600, image: img('p18') },
      ],
      amounts: amountsOf(3000, 400),
      delivery: mkDelivery(DELIVERY_STATUS.RIDER_ARRIVED, { dadaNo: 'DD202612160003', rider: RIDER_LI }),
    }),

    // 7. 已出餐 · 呼叫已取消（发单失败）
    Object.assign({}, base, {
      id: '1029',
      no: '#1029',
      status: ORDER_STATUS.READY,
      createdAt: ago(15),
      paidAt: ago(15),
      acceptedAt: ago(13),
      readyAt: ago(6),
      customer: { name: '黄先生', phone: '137****1188' },
      address: { name: '黄先生', phone: '137****1188', area: '鱼峰区', detail: '万象城·华润大厦 12F', distKm: 3.2 },
      items: [{ productId: 'p22', name: '一人食套餐', specText: '', qty: 1, unitPriceCents: 2300, image: img('p22') }],
      amounts: amountsOf(2300, 800),
      delivery: mkDelivery(DELIVERY_STATUS.FAILED, { dadaNo: '' }),
    }),

    // 8. 配送中（骑手已取餐）
    Object.assign({}, base, {
      id: '1017',
      no: '#1017',
      status: ORDER_STATUS.DELIVERING,
      createdAt: ago(35),
      paidAt: ago(35),
      acceptedAt: ago(33),
      readyAt: ago(20),
      customer: { name: '韦小柳', phone: '138****6621' },
      address: { name: '韦小柳', phone: '138****6621', area: '城中区', detail: '阳光100城市广场 2 号楼 1801', distKm: 1.8 },
      items: [
        { productId: 'p3', name: '干捞螺蛳粉', specText: '微辣', qty: 1, unitPriceCents: 2000, image: img('p3') },
        { productId: 'p5', name: '卤鸭脚（2 只）', specText: '', qty: 1, unitPriceCents: 600, image: img('p5') },
      ],
      amounts: amountsOf(2600, 600),
      delivery: mkDelivery(DELIVERY_STATUS.PICKED_UP, { dadaNo: 'DD202612160004', rider: RIDER_ZHANG }),
    }),

    // 9. 已完成（正常）
    Object.assign({}, base, {
      id: '1019',
      no: '#1019',
      status: ORDER_STATUS.COMPLETED,
      createdAt: ago(60),
      paidAt: ago(60),
      acceptedAt: ago(58),
      readyAt: ago(46),
      completedAt: ago(30),
      customer: { name: '韦小柳', phone: '138****6621' },
      address: { name: '韦小柳', phone: '138****6621', area: '城中区', detail: '阳光100城市广场 2 号楼 1801', distKm: 1.8 },
      items: [
        { productId: 'p2', name: '招牌炸蛋螺蛳粉', specText: '微辣', qty: 1, unitPriceCents: 2200, image: img('p2') },
        { productId: 'p8', name: '冰镇酸梅汤', specText: '', qty: 1, unitPriceCents: 500, image: img('p8') },
      ],
      amounts: amountsOf(2700, 600),
      delivery: mkDelivery(DELIVERY_STATUS.DELIVERED, { dadaNo: 'DD202612160005', rider: RIDER_ZHANG }),
    }),

    // 10. 已完成 + 退款申请待审核
    Object.assign({}, base, {
      id: '1018',
      no: '#1018',
      status: ORDER_STATUS.COMPLETED,
      createdAt: ago(50),
      paidAt: ago(50),
      acceptedAt: ago(48),
      readyAt: ago(38),
      completedAt: ago(24),
      customer: { name: '陈女士', phone: '135****6172' },
      address: { name: '陈女士', phone: '135****6172', area: '城中区', detail: '地王大厦 12F', distKm: 2.3 },
      items: [{ productId: 'p3', name: '干捞螺蛳粉', specText: '微辣', qty: 1, unitPriceCents: 2000, image: img('p3') }],
      amounts: amountsOf(2000, 600),
      refundRequest: { reason: '餐品撒漏 / 破损', note: '送达时汤撒了一半', amountCents: 2800, requestedAt: ago(6) },
      delivery: mkDelivery(DELIVERY_STATUS.DELIVERED, { dadaNo: 'DD202612160006', rider: RIDER_LI }),
    }),

    // 11. 已完成 + 退款被拒
    Object.assign({}, base, {
      id: '1015',
      no: '#1015',
      status: ORDER_STATUS.COMPLETED,
      createdAt: ago(80),
      paidAt: ago(80),
      acceptedAt: ago(78),
      readyAt: ago(68),
      completedAt: ago(55),
      customer: { name: '刘先生', phone: '139****2231' },
      address: { name: '刘先生', phone: '139****2231', area: '城中区', detail: '阳光100城市广场 3 号楼 502', distKm: 1.9 },
      items: [{ productId: 'p3', name: '干捞螺蛳粉', specText: '中辣', qty: 1, unitPriceCents: 2000, image: img('p3') }],
      amounts: amountsOf(2000, 600),
      refundInfo: {
        status: REFUND_STATUS.REJECTED,
        reason: '少送 / 漏送',
        note: '少了一份卤蛋',
        amountCents: 2800,
        processedAt: ago(40),
        refunded: false,
        rejectReason: '已核对出餐记录，未发现漏送',
      },
      delivery: mkDelivery(DELIVERY_STATUS.DELIVERED, { dadaNo: 'DD202612160007', rider: RIDER_ZHANG }),
    }),

    // 12. 已完成 + 已退款
    Object.assign({}, base, {
      id: '1014',
      no: '#1014',
      status: ORDER_STATUS.COMPLETED,
      createdAt: ago(95),
      paidAt: ago(95),
      acceptedAt: ago(93),
      readyAt: ago(83),
      completedAt: ago(70),
      customer: { name: '郑女士', phone: '138****9032' },
      address: { name: '郑女士', phone: '138****9032', area: '城中区', detail: '金运来大厦 5F', distKm: 1.5 },
      items: [
        { productId: 'p1', name: '原味螺蛳粉', specText: '特辣', qty: 1, unitPriceCents: 1800, image: img('p1') },
        { productId: 'p6', name: '炸腐竹', specText: '', qty: 1, unitPriceCents: 300, image: img('p6') },
      ],
      amounts: amountsOf(2100, 600),
      refundInfo: {
        status: REFUND_STATUS.APPROVED,
        reason: '口味不符 / 做错了',
        note: '',
        amountCents: 2900,
        processedAt: ago(52),
        refunded: true,
      },
      delivery: mkDelivery(DELIVERY_STATUS.DELIVERED, { dadaNo: 'DD202612160008', rider: RIDER_LI }),
    }),

    // 13. 已完成（正常）
    Object.assign({}, base, {
      id: '1013',
      no: '#1013',
      status: ORDER_STATUS.COMPLETED,
      createdAt: ago(110),
      paidAt: ago(110),
      acceptedAt: ago(108),
      readyAt: ago(98),
      completedAt: ago(86),
      customer: { name: '杨女士', phone: '186****9077' },
      address: { name: '杨女士', phone: '186****9077', area: '鱼峰区', detail: '窑埠古镇 5 栋', distKm: 2.9 },
      items: [
        { productId: 'p1', name: '原味螺蛳粉', specText: '不辣', qty: 1, unitPriceCents: 1800, image: img('p1') },
        { productId: 'p9', name: '原味豆奶', specText: '', qty: 1, unitPriceCents: 400, image: img('p9') },
      ],
      amounts: amountsOf(2200, 600),
      delivery: mkDelivery(DELIVERY_STATUS.DELIVERED, { dadaNo: 'DD202612160009', rider: RIDER_ZHANG }),
    }),

    // 14. 已取消（商家主动退单）
    Object.assign({}, base, {
      id: '1016',
      no: '#1016',
      status: ORDER_STATUS.CANCELLED,
      createdAt: ago(42),
      paidAt: ago(42),
      acceptedAt: ago(40),
      cancelledAt: ago(35),
      customer: { name: '郑女士', phone: '138****9032' },
      address: { name: '郑女士', phone: '138****9032', area: '城中区', detail: '金运来大厦 5F', distKm: 1.5 },
      items: [
        { productId: 'p1', name: '原味螺蛳粉', specText: '微辣', qty: 1, unitPriceCents: 1800, image: img('p1') },
        { productId: 'p6', name: '炸腐竹', specText: '', qty: 1, unitPriceCents: 300, image: img('p6') },
      ],
      amounts: amountsOf(2100, 600),
      cancelInfo: { by: CANCEL_BY.MERCHANT, reason: '食材售罄 / 缺货', refunded: true, riderCallCancelled: false, at: ago(35) },
      delivery: mkDelivery(DELIVERY_STATUS.NOT_DISPATCHED),
    }),

    // 15. 已取消（顾客申请取消，商家同意，已同步取消骑手呼叫）
    Object.assign({}, base, {
      id: '1012',
      no: '#1012',
      status: ORDER_STATUS.CANCELLED,
      createdAt: ago(70),
      paidAt: ago(70),
      acceptedAt: ago(68),
      readyAt: ago(60),
      cancelledAt: ago(50),
      customer: { name: '覃先生', phone: '132****5580' },
      address: { name: '覃先生', phone: '132****5580', area: '城中区', detail: '五星步行街 金运来大厦 6F', distKm: 2.1 },
      items: [{ productId: 'p1', name: '原味螺蛳粉', specText: '不辣', qty: 1, unitPriceCents: 1800, image: img('p1') }],
      amounts: amountsOf(1800, 600),
      cancelInfo: { by: CANCEL_BY.CUSTOMER, approvedBy: CANCEL_BY.MERCHANT, reason: '想修改订单内容', refunded: true, riderCallCancelled: true, at: ago(50) },
      delivery: mkDelivery(DELIVERY_STATUS.CANCELLED, { dadaNo: 'DD202612160010' }),
    }),
  ];

  return list;
}

module.exports = { createDemoOrders, DEMO_NEXT_ORDER_NO: 1030 };
