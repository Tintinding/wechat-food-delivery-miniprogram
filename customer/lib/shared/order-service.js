'use strict';

const { ORDER_STATUS } = require('./constants');
const { yuanToCents } = require('./money');
const { quoteDeliveryFee, REASON } = require('./pricing');
const { cartCount, cartPortions, cartGoodsCents } = require('./cart');
const { createOrderShell } = require('./order-rules');

/**
 * 下单构建与金额口径（纯函数，顾客端页面与云函数共用）：
 *   实付 = 商品金额 + 打包费 + 配送费（阶梯基础费 ± 浮动规则 + 大单份数加价）
 */

const CHECKOUT_ERROR = {
  EMPTY_CART: 'EMPTY_CART',
  SHOP_CLOSED: 'SHOP_CLOSED',
  BELOW_MIN_PRICE: 'BELOW_MIN_PRICE',
  INVALID_ADDRESS: 'INVALID_ADDRESS',
  OUT_OF_RANGE: 'OUT_OF_RANGE',
  INVALID_DISTANCE: 'INVALID_DISTANCE',
  NO_TIER: 'NO_TIER',
};

/** 依据购物车 / 地址计算确认订单页与下单所需的金额明细（分） */
function buildCheckoutQuote(params) {
  const { cartItems, shop, distanceKm } = params || {};
  const portions = cartPortions(cartItems);
  const goodsCents = cartGoodsCents(cartItems);
  const packFeeCents = yuanToCents(shop && shop.packFee);
  const quote = quoteDeliveryFee({
    distanceKm,
    portions,
    shop,
    at: params && params.at !== undefined ? params.at : Date.now(),
  });
  const minPriceCents = yuanToCents(shop && shop.minPrice);
  const base = {
    portions,
    count: cartCount(cartItems),
    goodsCents,
    packFeeCents: isFinite(packFeeCents) ? packFeeCents : 0,
    minPriceCents: isFinite(minPriceCents) ? minPriceCents : 0,
    shopOpen: !shop || shop.open !== false,
    quote,
  };
  base.belowMinPrice = base.goodsCents < base.minPriceCents;
  if (!quote.deliverable) {
    return Object.assign(base, { ok: false, reason: quote.reason || 'OUT_OF_RANGE', totalCents: null });
  }
  const amounts = {
    goodsCents: base.goodsCents,
    packFeeCents: base.packFeeCents,
    deliveryBaseCents: quote.ruleFeeCents,
    ruleSurchargeCents: quote.ruleSurchargeCents,
    heavyAddCents: quote.heavyAddCents,
    deliveryFeeCents: quote.deliveryFeeCents,
    totalCents: base.goodsCents + base.packFeeCents + quote.deliveryFeeCents,
  };
  return Object.assign(base, { ok: true, reason: null, amounts, totalCents: amounts.totalCents });
}

/**
 * 提交订单（写单前校验，与云函数同口径）。
 * @returns {{ok:boolean, code?:string, message?:string, order?:object, quote?:object}}
 */
function createOrderFromCart(params) {
  const p = params || {};
  const items = Array.isArray(p.cartItems) ? p.cartItems : [];
  if (!items.length) return { ok: false, code: CHECKOUT_ERROR.EMPTY_CART, message: '购物车是空的，请先选择商品' };

  const shop = p.shop || {};
  if (shop.open === false) return { ok: false, code: CHECKOUT_ERROR.SHOP_CLOSED, message: '门店休息中，暂时无法下单' };

  if (!p.address || !p.address.detail) {
    return { ok: false, code: CHECKOUT_ERROR.INVALID_ADDRESS, message: '请选择收货地址' };
  }

  const at = p.at !== undefined ? p.at : Date.now();
  const quote = buildCheckoutQuote({
    cartItems: items,
    shop,
    distanceKm: p.address.distKm,
    at,
  });

  if (!quote.ok) {
    const msg =
      quote.reason === REASON.OUT_OF_RANGE
        ? `该地址距门店 ${p.address.distKm} km，超过 ${shop.radius} km 配送范围，请更换地址`
        : quote.reason === REASON.NO_TIER
          ? '该距离暂无可用配送费阶梯，请更换地址或联系商家'
          : '收货地址距离无效，请检查地址';
    return { ok: false, code: quote.reason, message: msg, quote };
  }
  if (quote.belowMinPrice) {
    return {
      ok: false,
      code: CHECKOUT_ERROR.BELOW_MIN_PRICE,
      message: `还差 ¥${(quote.minPriceCents - quote.goodsCents) / 100} 起送（商品金额满 ¥${quote.minPriceCents / 100}）`,
      quote,
    };
  }

  const order = createOrderShell({
    id: p.id || '',
    no: p.no || '',
    items: items.map((it) => ({
      productId: it.productId,
      name: it.name,
      specText: it.specText || '',
      specKey: it.specKey || '',
      qty: it.qty,
      unitPriceCents: it.unitPriceCents,
      lineTotalCents: Math.round(it.unitPriceCents) * it.qty,
      image: it.image || '',
    })),
    amounts: quote.amounts,
    remark: String(p.remark || '').trim().slice(0, 100),
    createdAt: at,
    address: {
      name: p.address.name || '',
      phone: p.address.phone || '',
      area: p.address.area || '',
      detail: p.address.detail || '',
      distKm: p.address.distKm,
    },
  });
  order.customer = p.customer || null;
  order.delivery.platform = shop.mainProvider || 'dada';
  return { ok: true, order, quote };
}

/** 「再来一单」：把订单商品转回购物车行（图片/规格用快照） */
function cartItemsFromOrder(order) {
  const items = order && Array.isArray(order.items) ? order.items : [];
  return items.map((it) => ({
    productId: it.productId,
    name: it.name,
    specKey: it.specKey || it.specText || '',
    specText: it.specText || '',
    unitPriceCents: it.unitPriceCents,
    qty: it.qty,
    emoji: '',
    bg: '#FFF3E8',
  }));
}

/** 订单归档桶：进行中 / 已完成 / 已取消·已退款（两端列表共用口径） */
function orderListBucket(order) {
  if (!order) return 'active';
  if (order.status === ORDER_STATUS.CANCELLED) return 'closed';
  if (order.status === ORDER_STATUS.COMPLETED) {
    const refunded = order.refundInfo && order.refundInfo.status === 'APPROVED';
    return refunded ? 'closed' : 'done';
  }
  return 'active';
}

module.exports = {
  CHECKOUT_ERROR,
  buildCheckoutQuote,
  createOrderFromCart,
  cartItemsFromOrder,
  orderListBucket,
};
