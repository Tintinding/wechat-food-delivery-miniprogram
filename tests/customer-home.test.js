'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, ev } = require('./helpers/mini-runtime');

const HOME = 'customer/pages/home/index.js';

function bootHome(storage) {
  const rt = loadPage(HOME, { storage });
  rt.page.onLoad();
  return rt;
}

test('点餐首页：加载种子门店 / 分类 / 菜单并按分类筛选', () => {
  const { page } = bootHome();
  assert.equal(page.data.shop.name, '阿柳螺蛳粉（城中万达店）');
  assert.equal(page.data.categories.length, 4);
  assert.deepEqual(page.data.categories.map((c) => c.count), [7, 8, 6, 3]);
  assert.equal(page.data.activeCat, 'c1');
  assert.equal(page.data.products.length, 7);
  assert.equal(page.data.deliveryFromText, '4');

  const first = page.data.products[0];
  assert.equal(first.name, '原味螺蛳粉');
  assert.equal(first.priceText, '18');
  assert.equal(first.hasSpecs, true);
  assert.equal(first.image, '/assets/dishes/p1.svg');
  assert.equal(first.qty, 0);

  const soldOut = page.data.products.find((p) => p.id === 'p4');
  assert.equal(soldOut.soldOut, true);

  page.onCatTap(ev({ id: 'c2' }));
  assert.equal(page.data.activeCat, 'c2');
  assert.equal(page.data.products.length, 8);
  assert.equal(page.data.products[0].name, '卤鸭脚（2 只）');
  assert.equal(page.data.products[0].priceText, '6');
  assert.equal(page.data.products[0].hasSpecs, false);
});

test('无规格商品：点＋直接加购、合并数量、显示已点 N 份并写入本机存储', () => {
  const storage = {};
  const { page } = bootHome(storage);
  page.onCatTap(ev({ id: 'c3' }));
  page.onAddTap(ev({ id: 'p8' }));
  page.onAddTap(ev({ id: 'p8' }));

  assert.equal(page.data.cartCount, 2);
  assert.equal(page.data.cartPortions, 2);
  assert.equal(page.data.cartGoodsText, '10');
  assert.equal(page.data.products.find((p) => p.id === 'p8').qty, 2);
  assert.equal(page.data.sheet, null, '无规格商品不弹层');
  assert.equal(page.data.toastText, '已加入购物车，已点 2 份');
  assert.equal(storage.wb_customer_cart_v1.length, 1);
  assert.equal(storage.wb_customer_cart_v1[0].qty, 2);

  // 切分类后已点份数仍在
  page.onCatTap(ev({ id: 'c1' }));
  page.onCatTap(ev({ id: 'c3' }));
  assert.equal(page.data.products.find((p) => p.id === 'p8').qty, 2);
});

test('商品卡片：整卡点击无规格商品打开详情弹层，可调数量加入购物车', () => {
  const { page } = bootHome();
  page.onCatTap(ev({ id: 'c3' }));
  page.onProductTap(ev({ id: 'p9' })); // 原味豆奶 ¥4
  assert.equal(page.data.sheet.mode, 'detail');
  assert.equal(page.data.sheet.product.name, '原味豆奶');
  assert.equal(page.data.sheet.totalText, '4');

  page.onSheetQty(ev({ delta: '1' }));
  page.onSheetQty(ev({ delta: '1' }));
  assert.equal(page.data.sheet.qty, 3);
  assert.equal(page.data.sheet.totalText, '12');

  page.onSheetQty(ev({ delta: '-1' }));
  page.onSheetQty(ev({ delta: '-1' }));
  page.onSheetQty(ev({ delta: '-1' }));
  assert.equal(page.data.sheet.qty, 1, '数量最小为 1');

  page.onSheetQty(ev({ delta: '1' }));
  page.onAddDetail();
  assert.equal(page.data.sheet, null);
  assert.equal(page.data.cartCount, 2);
  assert.equal(page.data.cartGoodsText, '8');
  assert.equal(page.data.products.find((p) => p.id === 'p9').qty, 2);
});

test('有规格商品：默认微辣，加料多选加价，同规格合并、不同规格分行', () => {
  const { page } = bootHome();
  page.onProductTap(ev({ id: 'p1' })); // 原味螺蛳粉 ¥18
  let sheet = page.data.sheet;
  assert.equal(sheet.mode, 'spec');
  assert.equal(sheet.groups.length, 2);
  assert.equal(sheet.groups[0].name, '辣度');
  assert.equal(sheet.groups[1].name, '加料');
  assert.equal(sheet.groups[0].options.filter((o) => o.on).length, 1);
  assert.equal(sheet.groups[0].options[1].name, '微辣');
  assert.equal(sheet.groups[0].options[1].on, true);
  assert.equal(sheet.groups[1].options.some((o) => o.on), false);
  assert.equal(sheet.priceText, '18');

  // 选加料：炸蛋 +3、卤蛋 +2；再选一个辣度仍单选
  page.onSpecOptionTap(ev({ gi: 1, oi: 0 }));
  page.onSpecOptionTap(ev({ gi: 1, oi: 1 }));
  page.onSpecOptionTap(ev({ gi: 0, oi: 3 }));
  sheet = page.data.sheet;
  assert.equal(sheet.priceText, '23');
  assert.equal(sheet.groups[0].options.filter((o) => o.on)[0].name, '特辣');
  assert.equal(sheet.groups[1].options.filter((o) => o.on).length, 2);

  // 取消炸蛋
  page.onSpecOptionTap(ev({ gi: 1, oi: 0 }));
  assert.equal(page.data.sheet.priceText, '20');

  // 加回炸蛋，数量 2，加入购物车
  page.onSpecOptionTap(ev({ gi: 1, oi: 0 }));
  page.onSheetQty(ev({ delta: '1' }));
  assert.equal(page.data.sheet.totalText, '46');
  page.onAddSpec();
  assert.equal(page.data.sheet, null);
  assert.equal(page.data.cartCount, 2);
  assert.equal(page.data.cartGoodsText, '46');
  assert.equal(page.data.products.find((p) => p.id === 'p1').qty, 2);
  assert.equal(page.data.toastText, '已加入购物车，已点 2 份');

  // 再点卡片默认微辣（无加料）：不同规格分行
  page.onProductTap(ev({ id: 'p1' }));
  page.onAddSpec();
  assert.equal(page.data.cartCount, 3);
  assert.equal(page.data.cartGoodsText, '64');
  assert.equal(page.data.products.find((p) => p.id === 'p1').qty, 3);
});

test('已售罄商品：点击提示不可加入；点＋无效', () => {
  const { page } = bootHome();
  page.onProductTap(ev({ id: 'p4' }));
  assert.equal(page.data.sheet, null);
  assert.equal(page.data.toastText, '该商品已售罄');
  page.onAddTap(ev({ id: 'p4' }));
  assert.equal(page.data.cartCount, 0);
});

test('购物车弹层：改数量、减到 0 移除行、清空、去结算提示', () => {
  const { page, calls } = bootHome();
  page.onAddTap(ev({ id: 'p1' })); // 有规格商品点＋ → 打开选规格
  assert.equal(page.data.sheet.mode, 'spec');
  page.onAddSpec();
  page.onCatTap(ev({ id: 'c2' }));
  page.onAddTap(ev({ id: 'p6' })); // 炸腐竹 ¥3
  page.onAddTap(ev({ id: 'p6' }));
  assert.equal(page.data.cartCount, 3);

  page.onOpenCart();
  assert.equal(page.data.sheet.mode, 'cart');
  assert.equal(page.data.sheet.lines.length, 2);
  const drinkKey = page.data.sheet.lines.find((l) => l.name === '炸腐竹').key;

  page.onCartPlus(ev({ key: drinkKey }));
  assert.equal(page.data.cartCount, 4);
  assert.equal(page.data.sheet.portions, 4);

  page.onCartMinus(ev({ key: drinkKey }));
  page.onCartMinus(ev({ key: drinkKey }));
  page.onCartMinus(ev({ key: drinkKey }));
  assert.equal(page.data.sheet.lines.length, 1, '减到 0 的行被移除');
  assert.equal(page.data.cartCount, 1);

  page.onGoConfirm();
  assert.equal(page.data.sheet, null);
  assert.deepEqual(calls.navigateTo, ['/pages/confirm/index']);

  page.onOpenCart();
  page.onClearCart();
  assert.equal(page.data.cartCount, 0);
  assert.equal(page.data.sheet, null);
  assert.equal(page.data.toastText, '购物车已清空');
});

test('购物车本机持久化：重新进入首页自动恢复', () => {
  const storage = {};
  const first = bootHome(storage);
  first.page.onAddTap(ev({ id: 'p1' }));
  first.page.onAddSpec();
  assert.equal(first.page.data.cartCount, 1);

  const second = bootHome(storage);
  assert.equal(second.page.data.cartCount, 1);
  assert.equal(second.page.data.cartGoodsText, '18');
  assert.equal(second.page.data.products.find((p) => p.id === 'p1').qty, 1);

  // 损坏的存储值按空购物车处理
  const third = bootHome({ wb_customer_cart_v1: 'bad' });
  assert.equal(third.page.data.cartCount, 0);
});

test('规格选择方式由分组数据决定：多选改单选后同组互斥；改回多选可多项并可取消', () => {
  const storage = {};
  const home = loadPage('customer/pages/home/index.js', { storage });
  home.page.onLoad();
  const p1 = home.page.seed.products.find((p) => p.id === 'p1');

  // 商家把「加料」改为单选
  p1.specs[1].multi = false;
  home.page.onAddTap(ev({ id: 'p1' }));
  let sheet = home.page.data.sheet;
  assert.deepEqual(sheet.groups.map((g) => `${g.name}:${g.multi}:${g.selectLabel}`), ['辣度:false:单选', '加料:false:单选']);
  // 单选分组默认选中第 2 项（卤蛋）；点第 1 项（炸蛋）后互斥
  assert.deepEqual(sheet.groups[1].options.filter((o) => o.on).map((o) => o.name), ['卤蛋']);
  home.page.onSpecOptionTap(ev({ gi: 1, oi: 0 }));
  sheet = home.page.data.sheet;
  assert.deepEqual(sheet.groups[1].options.filter((o) => o.on).map((o) => o.name), ['炸蛋']);

  // 改回多选：默认全不选，可同时选多项，再点取消
  home.page.onCloseSheet();
  p1.specs[1].multi = true;
  home.page.onAddTap(ev({ id: 'p1' }));
  sheet = home.page.data.sheet;
  assert.deepEqual(sheet.groups.map((g) => `${g.name}:${g.multi}:${g.selectLabel}`), ['辣度:false:单选', '加料:true:多选']);
  assert.equal(sheet.groups[1].options.some((o) => o.on), false);
  home.page.onSpecOptionTap(ev({ gi: 1, oi: 0 }));
  home.page.onSpecOptionTap(ev({ gi: 1, oi: 2 }));
  sheet = home.page.data.sheet;
  assert.deepEqual(sheet.groups[1].options.filter((o) => o.on).map((o) => o.name), ['炸蛋', '炸腐竹']);
  home.page.onSpecOptionTap(ev({ gi: 1, oi: 0 }));
  assert.deepEqual(home.page.data.sheet.groups[1].options.filter((o) => o.on).map((o) => o.name), ['炸腐竹']);

  // 辣度单选仍只一项
  home.page.onSpecOptionTap(ev({ gi: 0, oi: 3 }));
  assert.equal(home.page.data.sheet.groups[0].options.filter((o) => o.on).map((o) => o.name).join(), '特辣');
  home.page.onUnload();
});
