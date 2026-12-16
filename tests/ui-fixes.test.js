'use strict';

/**
 * 本轮界面修正的自动化验证：
 *  1. 弹层防滚动穿透（遮罩 catchtouchmove + 弹层 scroll-view）；
 *  2. 点餐首页整页不滚、仅左右菜单栏独立滚动，切分类回顶；
 *  3. 订单列表去掉重复标题，已完成 / 已取消订单提供「再来一单」；
 *  4. 地址页不再展示配送费，编辑改为可视化胶囊按钮。
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { loadPage, ev, ROOT } = require('./helpers/mini-runtime');

const DB_KEY = 'wb_customer_db_v2';

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/* ---------------- 1. 弹层防穿透 ---------------- */

const SHEET_PAGES = [
  'customer/pages/home/index.js',
  'customer/pages/confirm/index.js',
  'customer/pages/order-detail/index.js',
  'merchant/pages/orders/index.js',
  'merchant/pages/dish/index.js',
  'merchant/pages/order-detail/index.js',
];

test('弹层：overlay 拦截 touchmove，弹层内容改为 scroll-view 独立滚动', () => {
  SHEET_PAGES.forEach((rel) => {
    const wxmlPath = rel.replace(/\.js$/, '.wxml');
    const wxml = read(wxmlPath);
    const overlayTag = wxml.match(/<view[^>]*class="overlay"[^>]*>/);
    assert.ok(overlayTag, `${wxmlPath} 缺少 overlay`);
    assert.ok(overlayTag[0].includes('catchtouchmove="noop"'), `${wxmlPath} overlay 未拦截 touchmove`);
    assert.ok(wxml.includes('<scroll-view scroll-y class="sheet"'), `${wxmlPath} 弹层未使用 scroll-view`);
    assert.equal(/<view[^>]*class="sheet"/.test(wxml), false, `${wxmlPath} 仍有普通 view 弹层`);

    // 页面均提供 noop 处理函数
    const rt = loadPage(rel, { storage: {} });
    assert.equal(typeof rt.page.noop, 'function', `${rel} 缺少 noop`);
    assert.doesNotThrow(() => rt.page.noop());

    // 弹层样式补 box-sizing，避免 scroll-view padding 撑宽
    const rt2 = loadPage(rel, { storage: {} });
    if (typeof rt2.page.onUnload === 'function') rt2.page.onUnload();
  });

  // scroll-view 样式容器
  assert.match(read('customer/app.wxss'), /\.sheet \{[^}]*box-sizing: border-box/);
  assert.match(read('merchant/app.wxss'), /\.sheet \{[^}]*box-sizing: border-box/);
  assert.match(read('customer/pages/home/index.wxss'), /\.sheet \{[^}]*box-sizing: border-box/);
});

/* ---------------- 2. 点餐首页独立滚动 ---------------- */

test('点餐首页：固定视口布局，仅分类栏与菜品栏各自滚动，切分类菜品回顶', () => {
  const wxml = read('customer/pages/home/index.wxml');
  assert.match(wxml, /<scroll-view scroll-y class="cats"/);
  assert.match(wxml, /<scroll-view[\s\S]*?class="products"[\s\S]*?scroll-top="\{\{productsScrollTop\}\}"/);
  assert.equal(wxml.includes('cart-space'), false, '旧整页滚动留白应移除');
  assert.ok(wxml.includes('class="products-inner"') && wxml.includes('class="cats-inner"'));

  const wxss = read('customer/pages/home/index.wxss');
  assert.match(wxss, /\.page\.home\.page-tab \{[\s\S]*?height: calc\(100vh - 112rpx - env\(safe-area-inset-bottom\)\)/);
  assert.match(wxss, /\.page\.home\.page-tab \{[\s\S]*?overflow: hidden/);
  assert.match(wxss, /\.menu \{[\s\S]*?flex: 1;[\s\S]*?min-height: 0/);
  assert.match(wxss, /\.products-inner \{[\s\S]*?padding-bottom: calc\(190rpx \+ env\(safe-area-inset-bottom\)\)/);
  assert.equal(/\.cats \{[\s\S]*?position: sticky/.test(wxss), false, '分类栏不再依赖整页 sticky');

  // 切分类：数据切换 + scroll-top 交替触发回顶
  const rt = loadPage('customer/pages/home/index.js', { storage: {} });
  rt.page.onLoad();
  assert.equal(rt.page.data.productsScrollTop, 0);
  assert.equal(rt.page.data.activeCat, 'c1');
  rt.page.onCatTap(ev({ id: 'c2' }));
  assert.equal(rt.page.data.activeCat, 'c2');
  assert.ok(rt.page.data.products.every((p) => p.id !== 'p1'));
  assert.equal(rt.page.data.productsScrollTop, 0.01);
  rt.page.onCatTap(ev({ id: 'c3' }));
  assert.equal(rt.page.data.productsScrollTop, 0);
  // 重复点击当前分类不切换
  rt.page.onCatTap(ev({ id: 'c3' }));
  assert.equal(rt.page.data.productsScrollTop, 0);
  rt.page.onUnload();
});

/* ---------------- 3. 订单列表：标题去重 + 再来一单 ---------------- */

test('订单列表：去掉页内重复标题，已完成 / 已取消卡片展示「再来一单」按钮', () => {
  const wxml = read('customer/pages/orders/index.wxml');
  assert.equal(wxml.includes('orders-head'), false);
  assert.equal(wxml.includes('orders-title'), false);
  assert.ok(wxml.includes('再来一单'));
  assert.ok(wxml.includes('catchtap="onReorder"'));
  assert.ok(wxml.includes('wx:if="{{item.canReorder}}"'));
  assert.ok(wxml.includes('catchtap="goDetail"'));

  const wxss = read('customer/pages/orders/index.wxss');
  assert.equal(wxss.includes('.orders-title'), false);
  assert.match(wxss, /\.oc-btn-primary \{[\s\S]*?background: linear-gradient/);
  assert.match(wxss, /\.oc-btn \{[\s\S]*?border-radius: 999rpx/);

  const json = JSON.parse(read('customer/pages/orders/index.json'));
  assert.equal(json.navigationBarTitleText, '我的订单');

  // 各标签下的 canReorder：进行中 false；已完成 / 已取消 true
  const storage = {};
  const rt = loadPage('customer/pages/orders/index.js', { storage });
  rt.page.onShow(); // active
  assert.ok(rt.page.data.orders.length > 0);
  assert.ok(rt.page.data.orders.every((c) => c.canReorder === false));
  rt.page.onTabTap(ev({ key: 'done' }));
  assert.ok(rt.page.data.orders.length > 0);
  assert.ok(rt.page.data.orders.every((c) => c.canReorder === true));
  rt.page.onTabTap(ev({ key: 'closed' }));
  assert.ok(rt.page.data.orders.length > 0);
  assert.ok(rt.page.data.orders.every((c) => c.canReorder === true));
});

test('订单列表「再来一单」：写入购物车并回到点餐页；商品全部售罄时提示且不跳转', () => {
  const storage = {};
  const rt = loadPage('customer/pages/orders/index.js', { storage });
  rt.page.onShow();

  // 找一张已完成且商品均未售罄的订单
  const db = JSON.parse(JSON.stringify(storage[DB_KEY]));
  const okOrder = db.orders.find(
    (o) =>
      o.status === 'COMPLETED' &&
      o.items.length > 0 &&
      o.items.every((it) => {
        const p = db.products.find((x) => x.id === it.productId);
        return p && !p.soldOut;
      })
  );
  assert.ok(okOrder, '演示数据中应存在可再来一单的已完成订单');
  const totalQty = okOrder.items.reduce((n, it) => n + it.qty, 0);

  rt.page.onTabTap(ev({ key: 'done' }));
  const card = rt.page.data.orders.find((c) => c.id === okOrder.id);
  assert.ok(card && card.canReorder === true);

  rt.page.onReorder(ev({ id: okOrder.id }));
  assert.deepEqual(rt.calls.switchTab, ['/pages/home/index']);
  const cart = JSON.parse(JSON.stringify(storage.wb_customer_cart_v1));
  assert.equal(cart.reduce((n, it) => n + it.qty, 0), totalQty);
  const pids = new Set(okOrder.items.map((it) => it.productId));
  assert.ok(cart.every((it) => pids.has(it.productId)));
  // 购物车行带上图片底色，首页可正常展示
  assert.ok(cart.every((it) => typeof it.emoji === 'string' && typeof it.bg === 'string'));

  // 全部售罄：提示且不跳转、不写入购物车
  const storage2 = {};
  const rt2 = loadPage('customer/pages/orders/index.js', { storage: storage2 });
  rt2.page.onShow();
  const db2 = JSON.parse(JSON.stringify(storage2[DB_KEY]));
  const soldOrder = db2.orders.find((o) => o.status === 'CANCELLED' && o.items.length > 0);
  assert.ok(soldOrder);
  const pids2 = new Set(soldOrder.items.map((it) => it.productId));
  db2.products.forEach((p) => {
    if (pids2.has(p.id)) p.soldOut = true;
  });
  storage2[DB_KEY] = db2;
  rt2.page.onTabTap(ev({ key: 'closed' }));
  assert.equal(rt2.page.data.orders.find((c) => c.id === soldOrder.id).canReorder, true);
  rt2.page.onReorder(ev({ id: soldOrder.id }));
  assert.equal(rt2.calls.switchTab.length, 0);
  assert.match(rt2.calls.toasts[rt2.calls.toasts.length - 1], /已售罄/);
  assert.equal(storage2.wb_customer_cart_v1, undefined);
});

/* ---------------- 4. 地址页：去配送费 + 可视化编辑按钮 ---------------- */

test('地址页：不再展示配送费，编辑为可视化胶囊按钮', () => {
  const wxml = read('customer/pages/address/index.wxml');
  assert.equal(wxml.includes('feeText'), false);
  assert.equal(wxml.includes('addr-fee'), false);
  assert.equal(wxml.includes('配送费'), false);
  assert.ok(wxml.includes('收货地址用于估算配送距离'));
  assert.ok(wxml.includes('hover-class="addr-edit-hover"'));
  assert.ok(wxml.includes('catchtap="onEdit">编辑<'));
  // 超范围提示仍保留
  assert.ok(wxml.includes('超过配送范围'));
  assert.ok(wxml.includes('addr-eta'));

  const wxss = read('customer/pages/address/index.wxss');
  assert.equal(wxss.includes('.addr-fee'), false);
  assert.match(wxss, /\.addr-edit \{[\s\S]*?border-radius: 999rpx/);
  assert.match(wxss, /\.addr-edit \{[\s\S]*?border: 2rpx solid var\(--brand-line\)/);
  assert.match(wxss, /\.addr-edit \{[\s\S]*?background: var\(--brand-soft\)/);
  assert.match(wxss, /\.addr-edit-hover \{/);
});

/* ---------------- 5. 弹层打开时隐藏自定义 tabBar ---------------- */

test('自定义 tabBar：弹层打开时隐藏、关闭后恢复（否则导航层会遮住弹层底部）', () => {
  ['customer', 'merchant'].forEach((dir) => {
    const wxml = read(`${dir}/custom-tab-bar/index.wxml`);
    assert.ok(wxml.includes("hidden ? 'tabbar-hidden'"));
    const wxss = read(`${dir}/custom-tab-bar/index.wxss`);
    assert.match(wxss, /\.tabbar-hidden \{[\s\S]*?display: none/);
    const js = read(`${dir}/custom-tab-bar/index.js`);
    assert.ok(js.includes('setHidden(hidden)'));
    const helper = read(`${dir}/lib/tab-bar.js`);
    assert.ok(helper.includes('syncTabBarHidden'));
  });

  // 顾客端首页：选规格弹层
  const home = loadPage('customer/pages/home/index.js', { storage: {} });
  home.page.onLoad();
  home.page.onAddTap(ev({ id: 'p1' })); // 有规格商品 → 打开选规格弹层
  assert.ok(home.page.data.sheet);
  assert.equal(home.tabBar.hidden, true);
  home.page.onCloseSheet();
  assert.equal(home.page.data.sheet, null);
  assert.equal(home.tabBar.hidden, false);
  // 打开商品详情弹层同样隐藏
  home.page.onProductTap(ev({ id: 'p1' }));
  assert.ok(home.page.data.sheet);
  assert.equal(home.tabBar.hidden, true);
  home.page.onCloseSheet();
  assert.equal(home.tabBar.hidden, false);
  home.page.onUnload();

  // 商家端菜品管理：新增分类弹层
  const dish = loadPage('merchant/pages/dish/index.js', { storage: {} });
  dish.page.onShow();
  dish.page.onAddCategoryTap();
  assert.ok(dish.page.data.sheet);
  assert.equal(dish.tabBar.hidden, true);
  dish.page.onCloseSheet();
  assert.equal(dish.page.data.sheet, null);
  assert.equal(dish.tabBar.hidden, false);
  if (typeof dish.page.onUnload === 'function') dish.page.onUnload();

  // 商家端接单台：拒单弹层
  const ord = loadPage('merchant/pages/orders/index.js', { storage: {} });
  ord.page.onShow();
  ord.page.onReject(ev({ id: '1026' }));
  assert.equal(ord.page.data.sheet.mode, 'reject');
  assert.equal(ord.tabBar.hidden, true);
  ord.page.onCloseSheet();
  assert.equal(ord.page.data.sheet, null);
  assert.equal(ord.tabBar.hidden, false);
  ord.page.onUnload();
});

/* ---------------- 6. 顾客端订单页标签固定 / 我的页移除订单入口 ---------------- */

test('顾客端订单页：三个状态标签吸顶固定；我的页移除「我的订单」入口（导航订单 Tab 唯一入口）', () => {
  const wxml = read('customer/pages/orders/index.wxml');
  assert.match(wxml, /<view class="tabs-wrap">[\s\S]*?<view class="tabs">/);
  assert.ok(wxml.indexOf('tabs-wrap') < wxml.indexOf('wx:elif="{{orders.length}}"'), '标签栏应在订单列表之前');
  assert.ok(wxml.includes('class="tab {{orderTab === item.key ? \'on\' : \'\'}}"'));

  const wxss = read('customer/pages/orders/index.wxss');
  assert.match(wxss, /\.tabs-wrap \{[\s\S]*?position: sticky;[\s\S]*?top: 0;/);
  assert.match(wxss, /\.tabs-wrap \{[\s\S]*?background: var\(--bg\)/);
  assert.equal(/\.tabs \{[^}]*margin-top:/.test(wxss), false);

  const mineWxml = read('customer/pages/mine/index.wxml');
  assert.equal(mineWxml.includes('我的订单'), false);
  assert.equal(mineWxml.includes('onOrdersTap'), false);
  assert.ok(mineWxml.includes('收货地址'));
  const mineJs = read('customer/pages/mine/index.js');
  assert.equal(mineJs.includes('onOrdersTap'), false);
  assert.equal(mineJs.includes('orderCounts'), false);
});

/* ---------------- 7. 商家端：售后处理并入订单管理 ---------------- */

test('商家端：售后处理并入订单管理为单一入口，页内双主区（售后处理 / 订单归档）', () => {
  const app = JSON.parse(read('merchant/app.json'));
  assert.equal(app.pages.includes('pages/after-sale/index'), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'merchant/pages/after-sale')), false);

  const wxml = read('merchant/pages/order-manage/index.wxml');
  assert.ok(wxml.includes("mainTab === 'aftersale'") && wxml.includes('saleList') && wxml.includes('archiveList'));
  assert.ok(wxml.includes('onMainTabTap') && wxml.includes('onSaleTabTap') && wxml.includes('onArchiveTabTap'));
  assert.ok(wxml.includes('onApprove') && wxml.includes('onReject') && wxml.includes('goDetail'));
  assert.equal(wxml.includes('page-title'), false);

  const wxss = read('merchant/pages/order-manage/index.wxss');
  assert.match(wxss, /\.seg-badge \{/);
  assert.match(wxss, /\.sub-tabs \{/);
  assert.match(wxss, /\.sale-card \{/);
  assert.match(wxss, /\.om-card \{/);

  const mineWxml = read('merchant/pages/mine/index.wxml');
  assert.equal(mineWxml.includes('onAfterSaleTap'), false);
  assert.equal(mineWxml.includes('售后处理<'), false);
  assert.ok(mineWxml.includes('订单管理') && mineWxml.includes('售后待处理'));
  const mineJs = read('merchant/pages/mine/index.js');
  assert.equal(mineJs.includes('onAfterSaleTap'), false);

  const ordersJs = read('merchant/pages/orders/index.js');
  assert.ok(ordersJs.includes("url: '/pages/order-manage/index?view=aftersale'"));
  assert.equal(ordersJs.includes('/pages/after-sale/index'), false);
});

/* ---------------- 8. 商家端：门店信息 + 营业设置合并 ---------------- */

test('商家端门店设置：门店信息与营业设置合并为同一卡片并精简页面头部', () => {
  const wxml = read('merchant/pages/shop/index.wxml');
  assert.equal(wxml.includes('page-title'), false);
  assert.equal(wxml.includes('page-sub'), false);
  assert.ok(wxml.includes('class="shop-tip"'));
  assert.ok(wxml.includes('card section shop-main'));
  assert.ok(wxml.includes('shop-head') && wxml.includes('shop-contact') && wxml.includes('merge-divider'));

  const mainStart = wxml.indexOf('shop-main');
  const mainEnd = wxml.indexOf('<!-- 自动出餐 -->');
  const mainBlock = wxml.slice(mainStart, mainEnd);
  assert.ok(mainStart > 0 && mainEnd > mainStart);
  ['{{shop.name}}', '{{shop.owner}}', '{{shop.address}}', '{{shop.phone}}'].forEach((t) => {
    assert.ok(mainBlock.includes(t), `合并卡片应包含 ${t}`);
  });
  ['onOpenChange', 'onTimeChange', 'onBasicInput'].forEach((h) => {
    assert.ok(mainBlock.includes(h), `合并卡片应包含营业设置处理 ${h}`);
  });
  assert.equal(wxml.includes('section-title">门店信息'), false);
  assert.equal(wxml.includes('section-title">营业设置'), false);

  // 开发方案：运力展示卡片不在门店设置页重复展示（已删除）
  assert.equal(wxml.includes('配送运力'), false);
  assert.equal(wxml.includes('provider'), false);

  const wxss = read('merchant/pages/shop/index.wxss');
  assert.equal(wxss.includes('.provider'), false);
  assert.match(wxss, /\.shop-head \{/);
  assert.match(wxss, /\.shop-avatar \{/);
  assert.match(wxss, /\.shop-contact \{/);
  assert.match(wxss, /\.merge-divider \{/);
});
