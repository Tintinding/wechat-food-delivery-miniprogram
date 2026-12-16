'use strict';

/**
 * 云函数服务层（Node，可被云函数直接调用；单测用内存 DB 适配器验证）：
 *   - 下单（服务端重新按商品 / 规格计价，防篡改）、模拟支付
 *   - 顾客与商家的订单操作（复用 packages/shared 状态机与金额口径）
 *   - 达达回调：验签 → 幂等日志 → 统一配送状态机 → 落库
 *   - 定时任务：超时未支付取消、自动出餐、待发单列表
 * DB 适配器接口（见 cloud-db.js）：get / find / insert / update / remove（均返回 Promise）
 */

const shared = require('../shared/index');
const { verifyDadaCallback } = require('./dada-sign');

const SHOP_ID = 'shop_main';
const DEFAULT_OWNER_OPENID = 'dev-owner-openid';

const CUSTOMER_ACTION_MAP = {
  cancel: shared.ACTIONS.CUSTOMER_CANCEL,
  requestCancel: shared.ACTIONS.CUSTOMER_REQUEST_CANCEL,
  withdrawCancel: shared.ACTIONS.CUSTOMER_WITHDRAW_CANCEL,
  requestRefund: shared.ACTIONS.CUSTOMER_REQUEST_REFUND,
  withdrawRefund: shared.ACTIONS.CUSTOMER_WITHDRAW_REFUND,
};

const MERCHANT_ACTION_MAP = {
  accept: shared.ACTIONS.MERCHANT_ACCEPT,
  reject: shared.ACTIONS.MERCHANT_REJECT,
  ready: shared.ACTIONS.MERCHANT_READY,
  cancelRiderCall: shared.ACTIONS.MERCHANT_CANCEL_RIDER_CALL,
  recallRider: shared.ACTIONS.MERCHANT_RECALL_RIDER,
  cancel: shared.ACTIONS.MERCHANT_CANCEL,
  approveCancel: shared.ACTIONS.MERCHANT_APPROVE_CANCEL,
  rejectCancel: shared.ACTIONS.MERCHANT_REJECT_CANCEL,
  approveRefund: shared.ACTIONS.MERCHANT_APPROVE_REFUND,
  rejectRefund: shared.ACTIONS.MERCHANT_REJECT_REFUND,
  addTip: shared.ACTIONS.MERCHANT_ADD_RIDER_TIP,
};

function err(code, message) {
  return { ok: false, code, message };
}

async function getShop(db, shopId) {
  return (await db.get('shops', shopId || SHOP_ID)) || null;
}

async function assertStaff(db, openid, shopId) {
  if (!openid) return err('UNAUTHENTICATED', '缺少用户身份 openid');
  const staff = await db.get('staff', openid);
  if (!staff) return err('FORBIDDEN', '未绑定门店：当前微信不在店主白名单内');
  if (staff.shopId && staff.shopId !== (shopId || SHOP_ID)) return err('FORBIDDEN', '当前账号未绑定该门店');
  return { ok: true, staff };
}

/** 服务端重新计价：按商品库价格 + 所选规格加价计算，忽略客户端传来的价格 */
function recomputeLine(product, line) {
  if (!product) return err('PRODUCT_NOT_FOUND', '商品不存在或已删除');
  if (product.onShelf === false) return err('PRODUCT_OFF_SHELF', `「${product.name}」已下架`);
  if (product.soldOut) return err('SOLD_OUT', `「${product.name}」已售罄`);
  const qty = Math.floor(Number(line.qty));
  if (!isFinite(qty) || qty < 1 || qty > 99) return err('INVALID_QTY', '商品数量需为 1–99');
  const specs = Array.isArray(product.specs) ? product.specs : [];
  const keyParts = [];
  const names = [];
  let addCents = 0;
  if (specs.length) {
    const parts = String(line.specKey || '').split('|');
    if (parts.length > specs.length) return err('INVALID_SPEC', `「${product.name}」规格不合法`);
    for (let gi = 0; gi < specs.length; gi++) {
      const group = specs[gi];
      const raw = String(parts[gi] || '')
        .split('+')
        .map((s) => s.trim())
        .filter(Boolean);
      if (gi === 0 && raw.length !== 1) return err('INVALID_SPEC', `请选择「${product.name}」的${group.name}`);
      if (new Set(raw).size !== raw.length) return err('INVALID_SPEC', `「${group.name}」选项重复`);
      const chosen = [];
      for (const name of raw) {
        const opt = (group.options || []).find((o) => o.name === name);
        if (!opt) return err('INVALID_SPEC', `「${product.name}」所选规格不存在：${name}`);
        chosen.push(opt);
      }
      chosen.forEach((o) => {
        addCents += Number(o.addCents) || 0;
        names.push(o.name);
      });
      keyParts.push(chosen.map((o) => o.name).join('+'));
    }
  } else if (String(line.specKey || '').trim()) {
    return err('INVALID_SPEC', `「${product.name}」无需选择规格`);
  }
  return {
    ok: true,
    line: {
      productId: product.id,
      name: product.name,
      specKey: specs.length ? keyParts.join('|') : '',
      specText: names.join(' · '),
      unitPriceCents: product.priceCents + addCents,
      qty,
      image: product.image || '',
      emoji: product.emoji || '',
      bg: product.bg || '',
    },
  };
}

async function nextSeq(db, name) {
  const id = 'counter_' + name;
  const doc = await db.get('counters', id);
  if (doc) {
    const next = Number(doc.value) + 1;
    await db.update('counters', id, { value: next });
    return next;
  }
  const start = name === 'orderNo' ? 1001 : 1;
  await db.insert('counters', { _id: id, value: start });
  return start;
}

/** 初始化单店样板云端数据（门店 / 分类 / 菜品 / 店主白名单 / 订单号计数器） */
async function seedDatabase(db, options) {
  const opts = options || {};
  const seed = shared.createSeed();
  const shop = Object.assign({ _id: SHOP_ID }, seed.shop, { payMode: opts.payMode || 'mock' });
  await db.insert('shops', shop);
  for (const c of seed.categories) await db.insert('categories', Object.assign({ _id: c.id }, c));
  for (const p of seed.products) await db.insert('products', Object.assign({ _id: p.id }, p));
  const ownerOpenid = opts.ownerOpenid || DEFAULT_OWNER_OPENID;
  await db.insert('staff', { _id: ownerOpenid, openid: ownerOpenid, shopId: SHOP_ID, name: '韦店主', role: 'owner' });
  await db.insert('counters', { _id: 'counter_orderNo', value: 1000 });
  return { ok: true, shopId: SHOP_ID, products: seed.products.length, categories: seed.categories.length, ownerOpenid };
}

/**
 * 提交订单：校验商品 / 规格 / 地址 / 起送 / 配送范围并重新计价；
 * payMock=true 且 mockPayEnabled=true 时直接完成模拟支付进入待接单，否则留在待支付。
 */
async function submitOrder(db, input) {
  const p = input || {};
  const at = p.at !== undefined ? p.at : Date.now();
  if (!p.openid) return err('UNAUTHENTICATED', '请先登录');
  const shop = await getShop(db);
  if (!shop) return err('SHOP_NOT_FOUND', '门店未初始化');
  if (shop.open === false) return err('SHOP_CLOSED', '门店休息中，暂时无法下单');
  const rawItems = Array.isArray(p.items) ? p.items : [];
  if (!rawItems.length) return err('EMPTY_CART', '购物车是空的，请先选择商品');

  const lines = [];
  for (const it of rawItems) {
    const product = await db.get('products', String((it && it.productId) || ''));
    const chk = recomputeLine(product, it || {});
    if (!chk.ok) return chk;
    lines.push(chk.line);
  }
  if (!p.address || !p.address.detail) return err('INVALID_ADDRESS', '请选择收货地址');
  if (p.payMock && p.mockPayEnabled !== true) return err('MOCK_PAY_DISABLED', '模拟支付未开启');

  // 先在不占用订单号的情况下完成全部校验（起送金额 / 配送范围 / 阶梯 / 规格等），通过后再取号
  const draftRes = shared.createOrderFromCart({
    id: 'pending',
    no: '',
    cartItems: lines,
    shop,
    address: p.address,
    remark: p.remark,
    at,
    customer: p.customer || null,
  });
  if (!draftRes.ok) return draftRes;

  const seq = await nextSeq(db, 'orderNo');
  let order = Object.assign({}, draftRes.order, { id: p.orderId || `o${at}${seq}`, no: '#' + seq });
  order.openid = p.openid;
  order.shopId = shop._id || SHOP_ID;
  if (p.payMock) {
    const paid = shared.applyAction(order, shared.ACTIONS.PAY_SUCCESS, {}, { at: at + 1 });
    if (!paid.ok) return paid;
    order = paid.order;
  }
  const saved = await db.insert('orders', order);
  return { ok: true, order: saved };
}

/** 模拟支付（仅 MOCK_PAY 开关开启时可用）；真实微信支付在 pay 云函数接入后替换 */
async function payMock(db, input) {
  const p = input || {};
  if (p.mockPayEnabled !== true) return err('MOCK_PAY_DISABLED', '模拟支付未开启');
  const at = p.at !== undefined ? p.at : Date.now();
  const order = await db.get('orders', String(p.orderId || ''));
  if (!order) return err('ORDER_NOT_FOUND', '订单不存在');
  if (order.openid !== p.openid) return err('FORBIDDEN', '无权操作该订单');
  const res = shared.applyAction(order, shared.ACTIONS.PAY_SUCCESS, {}, { at });
  if (!res.ok) return res;
  await db.update('orders', order._id, res.order);
  return { ok: true, order: res.order };
}

async function getOrder(db, input) {
  const p = input || {};
  const order = await db.get('orders', String(p.orderId || ''));
  if (!order) return err('ORDER_NOT_FOUND', '订单不存在');
  if (p.asStaff) {
    const auth = await assertStaff(db, p.openid, order.shopId);
    if (!auth.ok) return auth;
  } else if (order.openid !== p.openid) {
    return err('FORBIDDEN', '无权查看该订单');
  }
  return { ok: true, order };
}

async function listCustomerOrders(db, input) {
  const p = input || {};
  if (!p.openid) return err('UNAUTHENTICATED', '请先登录');
  const list = await db.find('orders', { openid: p.openid });
  list.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  return { ok: true, orders: list };
}

async function listMerchantOrders(db, input) {
  const p = input || {};
  const auth = await assertStaff(db, p.openid);
  if (!auth.ok) return auth;
  const list = await db.find('orders', { shopId: auth.staff.shopId || SHOP_ID });
  list.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  return { ok: true, orders: list };
}

/** 顾客操作：cancel / requestCancel / withdrawCancel / requestRefund / withdrawRefund */
async function customerAction(db, input) {
  const p = input || {};
  const type = CUSTOMER_ACTION_MAP[p.action];
  if (!type) return err('UNKNOWN_ACTION', '未知的顾客操作');
  const order = await db.get('orders', String(p.orderId || ''));
  if (!order) return err('ORDER_NOT_FOUND', '订单不存在');
  if (order.openid !== p.openid) return err('FORBIDDEN', '无权操作该订单');
  const res = shared.applyAction(order, type, p.payload || {}, { at: p.at !== undefined ? p.at : Date.now() });
  if (!res.ok) return res;
  await db.update('orders', order._id, res.order);
  return { ok: true, order: res.order };
}

/** 商家操作（需要 staff 白名单）：accept / reject / ready / cancelRiderCall / recallRider / cancel / approveCancel / rejectCancel / approveRefund / rejectRefund / addTip */
async function merchantAction(db, input) {
  const p = input || {};
  const type = MERCHANT_ACTION_MAP[p.action];
  if (!type) return err('UNKNOWN_ACTION', '未知的商家操作');
  const auth = await assertStaff(db, p.openid);
  if (!auth.ok) return auth;
  const order = await db.get('orders', String(p.orderId || ''));
  if (!order) return err('ORDER_NOT_FOUND', '订单不存在');
  if ((order.shopId || SHOP_ID) !== (auth.staff.shopId || SHOP_ID)) return err('FORBIDDEN', '无权操作该门店订单');
  const shop = await getShop(db);
  const ctx = {
    at: p.at !== undefined ? p.at : Date.now(),
    tipCapCents: shared.yuanToCents(shop ? shop.tipCap : 5),
  };
  const res = shared.applyAction(order, type, p.payload || {}, ctx);
  if (!res.ok) return res;
  await db.update('orders', order._id, res.order);
  return { ok: true, order: res.order };
}

async function findOrderForCallback(db, originOrderId) {
  const origin = String(originOrderId || '');
  if (!origin) return null;
  let hit = await db.get('orders', origin);
  if (hit) return hit;
  hit = await db.get('orders', origin.replace(/^#/, ''));
  if (hit) return hit;
  const byNo = await db.find('orders', { no: origin });
  if (byNo.length) return byNo[0];
  const byNoPlain = await db.find('orders', { no: '#' + origin.replace(/^#/, '') });
  if (byNoPlain.length) return byNoPlain[0];
  return null;
}

/**
 * 处理达达订单回调（HTTP 云函数入口调用）：
 * 验签 → 幂等日志去重 → 统一配送状态机（跨级补齐、重复忽略）→ 落库 → 记日志
 */
async function applyDeliveryCallback(db, input) {
  const p = input || {};
  const provider = p.provider || 'dada';
  if (provider !== 'dada') return err('UNSUPPORTED_PROVIDER', '当前仅接入达达');
  const payload = p.payload || {};
  if (!verifyDadaCallback(payload)) return err('INVALID_SIGNATURE', '回调验签失败');

  const cb = shared.normalizeDadaCallback(payload);
  if (!cb.originOrderId) return err('BAD_CALLBACK', '回调缺少 order_id（origin_id）');

  const logId = [cb.dadaNo || 'no-dada', cb.originOrderId, cb.rawStatus, cb.updateTime || 0].join('_');
  const order = await findOrderForCallback(db, cb.originOrderId);
  if (!order) return err('ORDER_NOT_FOUND', '回调对应的订单不存在');

  const existing = await db.get('delivery_callbacks', logId);
  if (existing) {
    return { ok: true, duplicated: true, ignored: true, changed: false, order, callback: cb };
  }

  const at = cb.updateTime > 1e12 ? cb.updateTime : cb.updateTime ? cb.updateTime * 1000 : p.now !== undefined ? p.now : Date.now();
  const baseLog = {
    _id: logId,
    provider,
    orderId: order._id,
    dadaNo: cb.dadaNo,
    rawStatus: cb.rawStatus,
    mappedStatus: cb.status,
    cancelReason: cb.cancelReason,
    cancelFrom: cb.cancelFrom,
    cancelFromLabel: cb.cancelFromLabel,
    updateTime: cb.updateTime,
    receivedAt: p.now !== undefined ? p.now : Date.now(),
  };

  if (!cb.status) {
    await db.insert('delivery_callbacks', Object.assign({}, baseLog, { result: 'UNKNOWN_STATUS' }));
    return { ok: true, ignored: true, duplicated: false, changed: false, order, callback: cb, code: 'UNKNOWN_STATUS' };
  }

  const res = shared.applyDeliveryEvent(
    order,
    { status: cb.status, rider: cb.rider, reason: cb.cancelReason || cb.statusLabel, cancelReason: cb.cancelReason, dadaNo: cb.dadaNo },
    { at }
  );
  if (!res.ok) {
    await db.insert('delivery_callbacks', Object.assign({}, baseLog, { result: res.code || 'FAILED', note: res.message || '' }));
    return res;
  }
  const changed = !res.ignored && res.order !== order;
  if (changed) await db.update('orders', order._id, res.order);
  const result = changed ? 'APPLIED' : res.duplicated ? 'DUPLICATED' : res.code || 'IGNORED';
  await db.insert('delivery_callbacks', Object.assign({}, baseLog, { result, note: res.message || '' }));
  return {
    ok: true,
    ignored: !!res.ignored,
    duplicated: !!res.duplicated,
    changed,
    order: changed ? res.order : order,
    callback: cb,
  };
}

/**
 * 定时任务（timer 云函数调用）：
 *   超时未支付 → 自动取消；自动出餐到点 → 出餐并进入待发单；待发单列表供调用达达发单。
 */
async function tick(db, input) {
  const p = input || {};
  const now = p.now !== undefined ? p.now : Date.now();
  const shop = await getShop(db);
  const orders = await db.find('orders', {});
  const summary = { autoReady: [], expiredPay: [], needDispatch: [] };
  if (!shop) return err('SHOP_NOT_FOUND', '门店未初始化');
  for (const order of orders) {
    if (shared.shouldCancelUnpaid(order, now)) {
      const res = shared.applyAction(order, shared.ACTIONS.PAY_TIMEOUT, {}, { at: now });
      if (res.ok) {
        await db.update('orders', order._id, res.order);
        summary.expiredPay.push(order.id);
      }
      continue;
    }
    if (shared.shouldAutoReady(order, shop, now)) {
      const res = shared.applyAction(order, shared.ACTIONS.MERCHANT_READY, {}, { at: now });
      if (res.ok) {
        await db.update('orders', order._id, res.order);
        summary.autoReady.push(order.id);
        summary.needDispatch.push(order.id);
      }
      continue;
    }
    if (order.status === shared.ORDER_STATUS.READY && order.delivery && order.delivery.status === shared.DELIVERY_STATUS.DISPATCHING) {
      summary.needDispatch.push(order.id);
    }
  }
  return { ok: true, summary };
}

module.exports = {
  SHOP_ID,
  DEFAULT_OWNER_OPENID,
  CUSTOMER_ACTION_MAP,
  MERCHANT_ACTION_MAP,
  recomputeLine,
  seedDatabase,
  submitOrder,
  payMock,
  getOrder,
  listCustomerOrders,
  listMerchantOrders,
  customerAction,
  merchantAction,
  applyDeliveryCallback,
  tick,
};
