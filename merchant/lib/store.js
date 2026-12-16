const shared = require('./shared/index');

/**
 * 商家版本地数据层（测试号阶段）：
 * 门店设置 / 菜品 / 订单均保存在本机存储；与顾客端数据不互通（正式环境由云数据库共享）。
 */

const DB_KEY = 'wb_merchant_db_v1';
const DB_VERSION = 1;

function createDefaultDb() {
  const seed = shared.createSeed();
  const now = Date.now();
  const shop = Object.assign({}, seed.shop, {
    openTime: '10:00',
    closeTime: '22:00',
  });
  return {
    version: DB_VERSION,
    shop,
    categories: seed.categories,
    products: seed.products,
    orders: shared.createDemoOrders(now),
    nextOrderNo: shared.DEMO_NEXT_ORDER_NO,
    seededAt: now,
  };
}

function load() {
  try {
    const raw = wx.getStorageSync(DB_KEY);
    if (raw && raw.version === DB_VERSION && Array.isArray(raw.orders) && Array.isArray(raw.products) && Array.isArray(raw.categories) && raw.shop) {
      if (!raw.shop.openTime || !raw.shop.closeTime) {
        raw.shop.openTime = '10:00';
        raw.shop.closeTime = '22:00';
      }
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
  return db;
}

function getOrder(id) {
  return load().orders.find((o) => o.id === id) || null;
}

function replaceOrder(order) {
  const db = load();
  db.orders = db.orders.map((o) => (o.id === order.id ? order : o));
  save(db);
  return order;
}

function getProduct(id) {
  return load().products.find((p) => p.id === id) || null;
}

/** 新增或更新菜品后保存 */
function upsertProduct(product) {
  const db = load();
  const idx = db.products.findIndex((p) => p.id === product.id);
  if (idx >= 0) db.products[idx] = product;
  else db.products.push(product);
  save(db);
  return product;
}

function deleteProduct(id) {
  const db = load();
  db.products = db.products.filter((p) => p.id !== id);
  save(db);
}

function addCategory(name) {
  const db = load();
  const cat = { id: 'c' + Date.now(), name, sort: db.categories.length + 1 };
  db.categories.push(cat);
  save(db);
  return cat;
}

function saveShop(shop) {
  const db = load();
  db.shop = shop;
  save(db);
  return shop;
}

function saveCategories(categories) {
  const db = load();
  db.categories = categories;
  save(db);
  return categories;
}

module.exports = {
  DB_KEY,
  DB_VERSION,
  load,
  save,
  reset,
  getOrder,
  replaceOrder,
  getProduct,
  upsertProduct,
  deleteProduct,
  addCategory,
  saveShop,
  saveCategories,
};
