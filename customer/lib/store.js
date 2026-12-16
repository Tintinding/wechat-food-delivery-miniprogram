const shared = require('./shared/index');

/**
 * 顾客端本地数据层（测试号阶段）：
 * 门店 / 菜品来自共享种子，订单 / 地址 / 登录态 / 购物车保存在本机存储。
 * 接入云开发后，页面改为调用云函数，数据结构保持一致。
 */

const DB_KEY = 'wb_customer_db_v2';
const CART_KEY = 'wb_customer_cart_v1';
const DB_VERSION = 2;

function defaultAddresses() {
  return [
    { id: 'a1', name: '韦小柳', phone: '13800006621', area: '城中区', detail: '阳光100城市广场 2 号楼 1801', distKm: 1.8, isDefault: true },
    { id: 'a2', name: '韦小柳', phone: '13800006621', area: '鱼峰区', detail: '万象城·华润大厦 12F', distKm: 3.2, isDefault: false },
    { id: 'a3', name: '韦小柳', phone: '13800006621', area: '柳北区', detail: '保利·大江郡 8 栋 302', distKm: 4.8, isDefault: false },
    { id: 'a4', name: '韦小柳', phone: '13800006621', area: '柳东新区', detail: '柳州职教园·学生公寓', distKm: 12.0, isDefault: false },
  ];
}

function createDefaultDb() {
  const seed = shared.createSeed();
  const now = Date.now();
  return {
    version: DB_VERSION,
    shop: seed.shop,
    categories: seed.categories,
    products: seed.products,
    orders: shared.createDemoOrders(now),
    addresses: defaultAddresses(),
    selectedAddressId: 'a1',
    user: { loggedIn: true, name: '韦小柳', phone: '13800006621' },
    nextOrderNo: shared.DEMO_NEXT_ORDER_NO,
    seededAt: now,
  };
}

function load() {
  try {
    const raw = wx.getStorageSync(DB_KEY);
    if (raw && raw.version === DB_VERSION && Array.isArray(raw.orders) && Array.isArray(raw.addresses)) {
      return raw;
    }
  } catch (e) {
    // 读取失败则重建
  }
  const db = createDefaultDb();
  save(db);
  return db;
}

function save(db) {
  try {
    wx.setStorageSync(DB_KEY, db);
  } catch (e) {
    // 存储失败不阻塞本次会话
  }
  return db;
}

function reset() {
  const db = createDefaultDb();
  save(db);
  saveCart([]);
  return db;
}

/* ---------------- 购物车 ---------------- */

function loadCart() {
  try {
    const raw = wx.getStorageSync(CART_KEY);
    return Array.isArray(raw) ? raw : [];
  } catch (e) {
    return [];
  }
}

function saveCart(items) {
  try {
    wx.setStorageSync(CART_KEY, Array.isArray(items) ? items : []);
  } catch (e) {
    // ignore
  }
}

/* ---------------- 地址 ---------------- */

function getAddress(id) {
  return load().addresses.find((a) => a.id === id) || null;
}

function getSelectedAddress() {
  const db = load();
  return db.addresses.find((a) => a.id === db.selectedAddressId) || db.addresses.find((a) => a.isDefault) || db.addresses[0] || null;
}

function setSelectedAddress(id) {
  const db = load();
  if (db.addresses.some((a) => a.id === id)) {
    db.selectedAddressId = id;
    save(db);
  }
  return db.selectedAddressId;
}

function upsertAddress(addr) {
  const db = load();
  const next = Object.assign({}, addr);
  if (next.id) {
    const idx = db.addresses.findIndex((a) => a.id === next.id);
    if (idx >= 0) db.addresses[idx] = next;
    else db.addresses.push(next);
  } else {
    next.id = 'a' + Date.now();
    db.addresses.push(next);
  }
  if (next.isDefault) {
    db.addresses.forEach((a) => {
      a.isDefault = a.id === next.id;
    });
  }
  if (db.selectedAddressId === next.id || next.isDefault) db.selectedAddressId = next.id;
  save(db);
  return next;
}

function removeAddress(id) {
  const db = load();
  db.addresses = db.addresses.filter((a) => a.id !== id);
  if (!db.addresses.some((a) => a.isDefault) && db.addresses.length) db.addresses[0].isDefault = true;
  if (!db.addresses.some((a) => a.id === db.selectedAddressId)) {
    const def = db.addresses.find((a) => a.isDefault) || db.addresses[0];
    db.selectedAddressId = def ? def.id : '';
  }
  save(db);
  return db;
}

/* ---------------- 订单 ---------------- */

function getOrders() {
  return load().orders;
}

function getOrder(id) {
  return load().orders.find((o) => o.id === id) || null;
}

function addOrder(order) {
  const db = load();
  db.orders = [order].concat(db.orders);
  save(db);
  return order;
}

function replaceOrder(order) {
  const db = load();
  db.orders = db.orders.map((o) => (o.id === order.id ? order : o));
  save(db);
  return order;
}

function takeNextOrderNo() {
  const db = load();
  const no = db.nextOrderNo;
  db.nextOrderNo += 1;
  save(db);
  return no;
}

/* ---------------- 再来一单 ---------------- */

/** 再来一单：把订单内未售罄的商品按当前规格 / 价格加入购物车（合并已有购物车，不覆盖） */
function reorderToCart(orderId) {
  const db = load();
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, reason: 'NOT_FOUND', added: 0, skipped: 0 };
  const rows = shared.cartItemsFromOrder(order);
  let cart = loadCart();
  let added = 0;
  let skipped = 0;
  rows.forEach((row) => {
    const product = db.products.find((p) => p.id === row.productId);
    if (!product || product.soldOut) {
      skipped += 1;
      return;
    }
    cart = shared.addCartItem(cart, Object.assign({}, row, { emoji: product.emoji, bg: product.bg }));
    added += Math.max(1, Math.floor(Number(row.qty) || 1));
  });
  if (!added) return { ok: false, reason: 'SOLD_OUT', added: 0, skipped };
  saveCart(cart);
  return { ok: true, added, skipped };
}

/* ---------------- 登录态（演示） ---------------- */

function setLoggedIn(loggedIn) {
  const db = load();
  db.user.loggedIn = !!loggedIn;
  save(db);
  return db.user;
}

module.exports = {
  DB_KEY,
  CART_KEY,
  DB_VERSION,
  load,
  save,
  reset,
  loadCart,
  saveCart,
  getAddress,
  getSelectedAddress,
  setSelectedAddress,
  upsertAddress,
  removeAddress,
  getOrders,
  getOrder,
  addOrder,
  replaceOrder,
  takeNextOrderNo,
  reorderToCart,
  setLoggedIn,
};
