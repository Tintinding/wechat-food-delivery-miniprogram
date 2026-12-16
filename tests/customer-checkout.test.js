'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, ev, inputEv, sleep } = require('./helpers/mini-runtime');

const HOME = 'customer/pages/home/index.js';
const CONFIRM = 'customer/pages/confirm/index.js';
const ADDRESS = 'customer/pages/address/index.js';
const ADDRESS_EDIT = 'customer/pages/address-edit/index.js';
const ORDERS = 'customer/pages/orders/index.js';
const DETAIL = 'customer/pages/order-detail/index.js';
const MINE = 'customer/pages/mine/index.js';
const DB_KEY = 'wb_customer_db_v2';

/** 通过真实首页逻辑往购物车加一份「原味螺蛳粉 · 微辣」并设置数量 */
function seedCart(storage, productId, qty, opts) {
  const o = opts || {};
  const home = loadPage(HOME, { storage });
  home.page.onLoad();
  if (o.withSpec) {
    home.page.onCatTap(ev({ id: 'c1' }));
    home.page.onProductTap(ev({ id: productId }));
    for (let i = 1; i < qty; i++) home.page.onSheetQty(ev({ delta: '1' }));
    home.page.onAddSpec();
  } else {
    const cat = home.page.seed.products.find((p) => p.id === productId).catId;
    home.page.onCatTap(ev({ id: cat }));
    for (let i = 0; i < qty; i++) home.page.onAddTap(ev({ id: productId }));
  }
  home.page.onUnload();
}

function openDetail(storage, id, from) {
  const rt = loadPage(DETAIL, { storage });
  rt.page.onLoad({ id: String(id), from: from || 'orders' });
  rt.page.onShow();
  return rt;
}

test('确认订单：地址 / 商品 / 金额明细与配送费说明', () => {
  const storage = {};
  seedCart(storage, 'p1', 2, { withSpec: true }); // ¥18 × 2（默认微辣）
  const { page } = loadPage(CONFIRM, { storage });
  page.onLoad();
  page.onShow();

  assert.equal(page.data.cartEmpty, false);
  assert.equal(page.data.address.name, '韦小柳');
  assert.equal(page.data.address.phoneText, '138****6621');
  assert.equal(page.data.address.distText, '1.8 km');
  assert.equal(page.data.items.length, 1);
  assert.equal(page.data.items[0].name, '原味螺蛳粉');
  assert.equal(page.data.items[0].specText, '微辣');
  assert.equal(page.data.items[0].lineTotalText, '36');

  const s = page.data.summary;
  assert.equal(s.portions, 2);
  assert.equal(s.goodsText, '¥36');
  assert.equal(s.packText, '¥2');
  assert.equal(s.deliveryFeeText, '¥6');
  assert.equal(s.totalText, '¥44');
  assert.equal(s.disabled, false);
  assert.equal(s.hintText, '');
  assert.match(s.deliveryNote, /距门店 1\.8 km · 共 2 份/);
  assert.match(s.deliveryNote, /满 8 份内不加收大单费/);
});

test('确认订单：不足起送 / 超出配送范围时不可提交并给出提示', () => {
  const storage = {};
  seedCart(storage, 'p8', 1); // 冰镇酸梅汤 ¥5
  const low = loadPage(CONFIRM, { storage });
  low.page.onLoad();
  low.page.onShow();
  assert.equal(low.page.data.summary.belowMinPrice, true);
  assert.equal(low.page.data.summary.disabled, true);
  assert.match(low.page.data.summary.hintText, /还差 ¥15 起送/);
  low.page.onSubmit();
  assert.equal(low.page.data.paySheet, null);
  assert.equal(low.page.data.toastText, low.page.data.summary.hintText);

  // 将已选地址切到超出范围的 a4（柳东新区 12 km）
  const db = JSON.parse(JSON.stringify(storage[DB_KEY]));
  db.selectedAddressId = 'a4';
  storage[DB_KEY] = db;
  const out = loadPage(CONFIRM, { storage });
  out.page.onLoad();
  out.page.onShow();
  assert.equal(out.page.data.address.outOfRange, true);
  assert.equal(out.page.data.summary.deliverable, false);
  assert.equal(out.page.data.summary.deliveryFeeText, '—');
  assert.equal(out.page.data.summary.disabled, true);
  assert.match(out.page.data.summary.hintText, /超过 5 km 配送范围/);
});

test('确认订单：大单份数加价（9 份起）与浮动规则（夜间）展示', () => {
  const storage = {};
  // 10 份原味螺蛳粉（微辣）：商品 ¥180，基础配送 ¥6，大单 +¥3 → 合计 ¥191
  const orders = [];
  const HOME = 'customer/pages/home/index.js';
  const home = loadPage(HOME, { storage });
  home.page.onLoad();
  home.page.onProductTap(ev({ id: 'p1' }));
  home.page.onSheetQty(ev({ delta: '9' }));
  home.page.onAddSpec();
  home.page.onUnload();

  const c = loadPage(CONFIRM, { storage });
  c.page.onLoad();
  c.page.onShow();
  const s = c.page.data.summary;
  assert.equal(s.portions, 10);
  assert.equal(s.goodsText, '¥180');
  assert.equal(s.deliveryFeeText, '¥9');
  assert.equal(s.heavyAddCents, 300);
  assert.equal(s.heavyAddText, '+¥3');
  assert.match(s.deliveryNote, /含大单加价 \+¥3/);
  assert.equal(s.totalText, '¥191');
  assert.equal(orders.length, 0);

  // 26 份：商品 ¥18×26=468，配送 6+10=16 → 合计 468+2+16=486；提示建议分单
  const storage2 = {};
  const home2 = loadPage(HOME, { storage: storage2 });
  home2.page.onLoad();
  home2.page.onProductTap(ev({ id: 'p1' }));
  home2.page.onSheetQty(ev({ delta: '25' }));
  home2.page.onAddSpec();
  home2.page.onUnload();
  const c2 = loadPage(CONFIRM, { storage: storage2 });
  c2.page.onLoad();
  c2.page.onShow();
  assert.equal(c2.page.data.summary.portions, 26);
  assert.equal(c2.page.data.summary.deliveryFeeText, '¥16');
  assert.equal(c2.page.data.summary.suggestSplit, true);
  assert.match(c2.page.data.summary.deliveryNote, /建议分单/);
  assert.equal(c2.page.data.summary.totalText, '¥486');
});

test('模拟支付下单：生成待接单订单、清空购物车并跳转订单详情', async () => {
  const storage = {};
  seedCart(storage, 'p1', 2, { withSpec: true });
  const { page, calls } = loadPage(CONFIRM, { storage });
  page.onLoad();
  page.onShow();
  page.onRemarkInput({ detail: { value: '多加酸笋' } });

  page.onSubmit();
  assert.deepEqual(page.data.paySheet, { amountText: '¥44', paying: false });
  page.onPayConfirm();
  assert.equal(page.data.paySheet.paying, true);
  page.onPayConfirm(); // 连点不重复下单
  await sleep(820);

  assert.equal(calls.redirectTo.length, 1);
  assert.match(calls.redirectTo[0], /^\/pages\/order-detail\/index\?id=o\d+&from=confirm&created=1$/);
  const db = JSON.parse(JSON.stringify(storage[DB_KEY]));
  assert.equal(db.orders.length, 16);
  const created = db.orders[0];
  assert.equal(created.no, '#1030');
  assert.equal(created.status, 'PENDING_ACCEPT');
  assert.equal(created.paid, true);
  assert.equal(created.remark, '多加酸笋');
  assert.equal(created.amounts.totalCents, 4400);
  assert.equal(created.customer.name, '韦小柳');
  assert.equal(storage.wb_customer_cart_v1.length, 0);
  assert.equal(db.nextOrderNo, 1031);

  // 用跳转链接打开订单详情
  const id = created.id;
  const detail = openDetail(storage, id, 'confirm');
  assert.equal(detail.page.data.vm.no, '#1030');
  assert.equal(detail.page.data.vm.status, 'PENDING_ACCEPT');
  assert.equal(detail.page.data.vm.mainTag.text, '待接单');
  assert.equal(detail.page.data.vm.amounts.totalText, '¥44');
  assert.deepEqual(detail.page.data.vm.footerButtons.map((b) => b.key), ['contact', 'cancel']);
  assert.deepEqual(detail.page.data.vm.demoButtons.map((b) => b.key), ['demo-accept']);
});

test('地址簿：切换地址、超范围标记、新增 / 编辑 / 删除与校验收敛', () => {
  const storage = {};
  // 先放一件商品便于确认订单页联动
  seedCart(storage, 'p1', 1, { withSpec: true });

  const addr = loadPage(ADDRESS, { storage });
  addr.page.onLoad({ from: 'confirm' });
  addr.page.onShow();
  assert.equal(addr.page.data.list.length, 4);
  const a1 = addr.page.data.list.find((a) => a.id === 'a1');
  const a4 = addr.page.data.list.find((a) => a.id === 'a4');
  assert.equal(a1.selected, true);
  // 地址卡片不再展示配送费
  assert.equal(a1.feeText, undefined);
  assert.equal(a1.etaText, '约 37 分钟');
  assert.equal(a4.outOfRange, true);
  assert.equal(a4.feeText, undefined);
  assert.equal(addr.page.data.note, '选择地址后自动返回确认订单');

  // 选择 a2（3.2 km → 3–5 km 档 ¥8）
  addr.page.onSelect(ev({ id: 'a2' }));
  assert.equal(addr.calls.navigateBack, 1);
  const db = JSON.parse(JSON.stringify(storage[DB_KEY]));
  assert.equal(db.selectedAddressId, 'a2');
  assert.equal(addr.page.data.list.find((a) => a.id === 'a2').selected, true);

  // 确认订单页联动（3.2 km → 配送 ¥8，合计 ¥18+2+8=28）
  const confirm = loadPage(CONFIRM, { storage });
  confirm.page.onLoad();
  confirm.page.onShow();
  assert.equal(confirm.page.data.address.id, 'a2');
  assert.equal(confirm.page.data.address.distText, '3.2 km');
  assert.equal(confirm.page.data.summary.deliveryFeeText, '¥8');
  assert.equal(confirm.page.data.summary.totalText, '¥28');

  // 新增地址：校验失败 → 修正 → 保存为默认
  const edit = loadPage(ADDRESS_EDIT, { storage });
  edit.page.onLoad({});
  edit.page.onFieldInput(inputEv('name', '韦小柳'));
  edit.page.onFieldInput(inputEv('phone', '1380000'));
  edit.page.onFieldInput(inputEv('area', '鱼峰区'));
  edit.page.onFieldInput(inputEv('detail', '屏山大道 88 号 3 栋 501'));
  edit.page.onFieldInput(inputEv('distKm', '3.0'));
  edit.page.onSave();
  assert.match(edit.page.data.errorText, /11 位手机号/);
  assert.equal(edit.calls.navigateBack, 0);

  edit.page.onFieldInput(inputEv('phone', '13900002001'));
  edit.page.onFieldInput(inputEv('distKm', 'abc'));
  edit.page.onSave();
  assert.match(edit.page.data.errorText, /配送距离/);

  edit.page.onFieldInput(inputEv('distKm', '0.0'));
  edit.page.onSave();
  assert.match(edit.page.data.errorText, /配送距离/);

  edit.page.onFieldInput(inputEv('distKm', '3.0'));
  edit.page.onDefaultChange({ detail: { value: true } });
  edit.page.onSave();
  assert.equal(edit.page.data.errorText, '');
  assert.equal(edit.calls.navigateBack, 1);
  const db2 = JSON.parse(JSON.stringify(storage[DB_KEY]));
  assert.equal(db2.addresses.length, 5);
  const added = db2.addresses.find((a) => a.phone === '13900002001');
  assert.equal(added.isDefault, true);
  assert.equal(added.distKm, 3);
  assert.equal(db2.selectedAddressId, added.id);

  // 编辑已有地址
  const edit2 = loadPage(ADDRESS_EDIT, { storage });
  edit2.page.onLoad({ id: 'a3' });
  assert.equal(edit2.page.data.isEdit, true);
  assert.equal(edit2.page.data.form.area, '柳北区');
  edit2.page.onFieldInput(inputEv('detail', '保利·大江郡 8 栋 302（改）'));
  edit2.page.onSave();
  assert.equal(edit2.page.data.errorText, '');
  const db3 = JSON.parse(JSON.stringify(storage[DB_KEY]));
  assert.equal(db3.addresses.find((a) => a.id === 'a3').detail, '保利·大江郡 8 栋 302（改）');

  // 删除地址（mock 弹窗默认确认）
  const edit3 = loadPage(ADDRESS_EDIT, { storage: storage });
  edit3.page.onLoad({ id: added.id });
  edit3.page.onDelete();
  const db4 = JSON.parse(JSON.stringify(storage[DB_KEY]));
  assert.equal(db4.addresses.some((a) => a.id === added.id), false);
});

test('订单列表：三标签归档、审核 / 退款副标签与未登录态', () => {
  const storage = {};
  const { page, calls } = loadPage(ORDERS, { storage });
  page.onShow();
  assert.equal(page.data.tabs.map((t) => t.count).join(','), '8,4,3');
  assert.equal(page.data.orders.length, 8);
  assert.equal(page.data.emptyText, '暂无进行中的订单');

  const pendingCancel = page.data.orders.find((o) => o.id === '1023');
  assert.equal(pendingCancel.mainTag.text, '制作中');
  assert.equal(pendingCancel.isCancelRequest, true);
  assert.deepEqual(pendingCancel.subTags, [{ text: '申请取消待审核', tone: 'red' }]);
  assert.equal(pendingCancel.cancelReason, '配送时间太久');

  page.onTabTap(ev({ key: 'done' }));
  assert.equal(page.data.orders.length, 4);
  const refunding = page.data.orders.find((o) => o.id === '1018');
  assert.deepEqual(refunding.subTags, [{ text: '退款申请待审核', tone: 'red' }]);
  const refundedRejected = page.data.orders.find((o) => o.id === '1015');
  assert.deepEqual(refundedRejected.subTags, [{ text: '退款被拒', tone: 'gray' }]);

  page.onTabTap(ev({ key: 'closed' }));
  assert.equal(page.data.orders.length, 3);
  const refunded = page.data.orders.find((o) => o.id === '1014');
  assert.equal(refunded.mainTag.text, '已退款');

  page.goDetail(ev({ id: '1014' }));
  assert.deepEqual(calls.navigateTo, ['/pages/order-detail/index?id=1014&from=orders']);

  // 退出登录后订单页提示登录
  const mine = loadPage(MINE, { storage });
  mine.page.onLoad();
  mine.page.onShow();
  assert.equal(mine.page.data.loggedIn, true);
  mine.page.onLogoutTap();
  assert.equal(mine.page.data.loggedIn, false);
  const again = loadPage(ORDERS, { storage });
  again.page.onShow();
  assert.equal(again.page.data.loggedIn, false);
  assert.equal(again.page.data.orders.length, 0);
  again.page.onLoginTap();
  assert.equal(again.page.data.loggedIn, true);
  assert.equal(again.page.data.orders.length, 8);
});

test('订单详情：演示推进全流程（接单→出餐→骑手→送达→退款申请与审核）', () => {
  const storage = {};
  const detail = openDetail(storage, '1025'); // 待接单 #1025

  let vm = detail.page.data.vm;
  assert.equal(vm.status, 'PENDING_ACCEPT');
  assert.equal(vm.mainTag.text, '待接单');
  assert.equal(vm.statusDesc, '已支付成功，等待商家接单');
  assert.deepEqual(vm.demoButtons.map((b) => b.key), ['demo-accept']);
  assert.equal(vm.showRiderCard, false);

  // 演示：商家接单
  detail.page.onDemoAction(ev({ key: 'demo-accept' }));
  vm = detail.page.data.vm;
  assert.equal(vm.status, 'PREPARING');
  assert.equal(vm.mainTag.text, '制作中');
  assert.deepEqual(vm.demoButtons.map((b) => b.key), ['demo-ready']);
  assert.equal(vm.footerButtons.some((b) => b.key === 'requestCancel'), true);

  // 演示：出餐并呼叫骑手（READY + WAITING_RIDER）
  detail.page.onDemoAction(ev({ key: 'demo-ready' }));
  const order = JSON.parse(JSON.stringify(storage[DB_KEY])).orders.find((o) => o.id === '1025');
  assert.equal(order.status, 'READY');
  assert.equal(order.delivery.status, 'WAITING_RIDER');
  vm = detail.page.data.vm;
  assert.equal(vm.riderStatusText, '等待骑手接单');
  assert.equal(vm.riderAssigned, false);
  assert.equal(vm.showRiderCard, true);
  assert.equal(vm.rider, null);
  assert.deepEqual(vm.demoButtons.map((b) => b.key), ['demo-rider-accept']);

  // 演示：骑手接单 → 到店 → 取餐 → 送达
  detail.page.onDemoAction(ev({ key: 'demo-rider-accept' }));
  vm = detail.page.data.vm;
  assert.equal(vm.riderStatusText, '骑手已接单');
  assert.equal(vm.riderAssigned, true);
  assert.equal(vm.rider.name, '张师傅');
  detail.page.onCallRider();
  assert.match(detail.page.data.toastText, /模拟联系骑手 张师傅/);

  detail.page.onDemoAction(ev({ key: 'demo-rider-arrive' }));
  assert.equal(detail.page.data.vm.riderStatusText, '骑手已到店');
  detail.page.onDemoAction(ev({ key: 'demo-rider-pickup' }));
  vm = detail.page.data.vm;
  assert.equal(vm.status, 'DELIVERING');
  assert.equal(vm.statusDesc, '骑手已取餐，正在配送中');
  assert.deepEqual(vm.demoButtons.map((b) => b.key), ['demo-deliver']);
  assert.equal(vm.footerButtons.some((b) => b.key === 'requestCancel'), false);

  detail.page.onDemoAction(ev({ key: 'demo-deliver' }));
  vm = detail.page.data.vm;
  assert.equal(vm.status, 'COMPLETED');
  assert.equal(vm.mainTag.text, '已完成');
  assert.deepEqual(vm.demoButtons, []);
  assert.equal(vm.progress.every((s) => s.done), true);
  assert.deepEqual(vm.footerButtons.map((b) => b.key), ['contact', 'requestRefund']);

  // 申请退款：选原因 + 补充说明
  detail.page.onFooterAction(ev({ key: 'requestRefund' }));
  assert.equal(detail.page.data.sheet.mode, 'refund');
  assert.equal(detail.page.data.sheet.reason, '餐品撒漏 / 破损');
  detail.page.onSheetReasonTap(ev({ value: '少送 / 漏送' }));
  detail.page.onSheetNoteInput({ detail: { value: '少送了一份炸蛋' } });
  detail.page.onSheetSubmit();
  vm = detail.page.data.vm;
  assert.equal(vm.refundView.status, 'pending');
  assert.equal(vm.refundView.reason, '少送 / 漏送');
  assert.equal(vm.refundView.note, '少送了一份炸蛋');
  assert.equal(vm.refundView.amountText, '¥34');
  assert.deepEqual(vm.demoButtons.map((b) => b.key), ['demo-refund-approve', 'demo-refund-reject']);
  assert.deepEqual(vm.footerButtons.map((b) => b.key), ['contact', 'withdrawRefund']);
  // 列表仍留在已完成 + 退款审核中标签
  const orders = loadPage(ORDERS, { storage });
  orders.page.onShow();
  orders.page.onTabTap(ev({ key: 'done' }));
  const card = orders.page.data.orders.find((o) => o.id === '1025');
  assert.equal(card.mainTag.text, '已完成');
  assert.deepEqual(card.subTags, [{ text: '退款申请待审核', tone: 'red' }]);

  // 撤回 → 重新申请 → 商家拒绝 → 重新申请 → 同意退款
  detail.page.onFooterAction(ev({ key: 'withdrawRefund' }));
  assert.equal(detail.page.data.vm.refundView, null);
  detail.page.onFooterAction(ev({ key: 'requestRefund' }));
  detail.page.onSheetSubmit();
  detail.page.onDemoAction(ev({ key: 'demo-refund-reject' }));
  vm = detail.page.data.vm;
  assert.equal(vm.refundView.status, 'rejected');
  assert.equal(vm.statusDesc, '退款申请未通过，可重新申请或联系商家');
  assert.equal(vm.footerButtons[1].label, '重新申请退款');

  detail.page.onFooterAction(ev({ key: 'requestRefund' }));
  detail.page.onSheetSubmit();
  detail.page.onDemoAction(ev({ key: 'demo-refund-approve' }));
  vm = detail.page.data.vm;
  assert.equal(vm.refundView.status, 'approved');
  assert.equal(vm.mainTag.text, '已退款');
  assert.deepEqual(vm.footerButtons.map((b) => b.key), ['contact', 'reorder']);

  // 已退款订单归档到「已取消·已退款」
  const after = loadPage(ORDERS, { storage });
  after.page.onShow();
  assert.equal(after.page.data.tabs.find((t) => t.key === 'done').count, 4);
  assert.equal(after.page.data.tabs.find((t) => t.key === 'closed').count, 4);
  after.page.onTabTap(ev({ key: 'closed' }));
  assert.equal(after.page.data.orders.some((o) => o.id === '1025'), true);
});

test('订单详情：待接单直接取消（需选原因）、已接单后申请取消 / 撤回、演示审核', () => {
  const storage = {};
  // 待接单直接取消
  const d1 = openDetail(storage, '1025');
  d1.page.onFooterAction(ev({ key: 'cancel' }));
  assert.equal(d1.page.data.sheet.mode, 'cancel');
  d1.page.onSheetReasonTap(ev({ value: '点错了 / 不想要了' }));
  d1.page.onSheetSubmit();
  let o = JSON.parse(JSON.stringify(storage[DB_KEY])).orders.find((x) => x.id === '1025');
  assert.equal(o.status, 'CANCELLED');
  assert.equal(o.cancelInfo.by, 'customer');
  assert.equal(o.cancelInfo.reason, '点错了 / 不想要了');
  assert.equal(o.cancelInfo.refunded, true);
  assert.equal(d1.page.data.vm.cancelView.reason, '点错了 / 不想要了');
  assert.equal(d1.page.data.vm.cancelView.refundText, '已全额退款 ¥34');
  assert.deepEqual(d1.page.data.vm.footerButtons.map((b) => b.key), ['contact', 'reorder']);

  // 制作中 + 已有申请（#1023）：撤回申请
  const d2 = openDetail(storage, '1023');
  assert.equal(d2.page.data.vm.cancelRequest.reason, '配送时间太久');
  assert.deepEqual(d2.page.data.vm.footerButtons.map((b) => b.key), ['contact', 'withdrawCancel']);
  assert.deepEqual(d2.page.data.vm.demoButtons.map((b) => b.key), ['demo-cancel-approve', 'demo-cancel-reject']);
  d2.page.onFooterAction(ev({ key: 'withdrawCancel' }));
  assert.equal(d2.page.data.vm.cancelRequest, null);
  // 撤回后可重新申请取消
  d2.page.onFooterAction(ev({ key: 'requestCancel' }));
  assert.equal(d2.page.data.sheet.mode, 'request-cancel');
  d2.page.onSheetNoteInput({ detail: { value: '临时有事' } });
  d2.page.onSheetSubmit();
  o = JSON.parse(JSON.stringify(storage[DB_KEY])).orders.find((x) => x.id === '1023');
  assert.equal(o.cancelRequest.reason, '点错了 / 不想要了');
  assert.equal(o.cancelRequest.note, '临时有事');
  // 演示：商家拒绝 → 不可再次申请
  d2.page.onDemoAction(ev({ key: 'demo-cancel-reject' }));
  o = JSON.parse(JSON.stringify(storage[DB_KEY])).orders.find((x) => x.id === '1023');
  assert.equal(o.cancelRequest, null);
  assert.equal(o.cancelRejected.reason, '点错了 / 不想要了');
  assert.equal(d2.page.data.vm.cancelRejected.reason, '点错了 / 不想要了');
  assert.deepEqual(d2.page.data.vm.footerButtons.map((b) => b.key), ['contact']);
  assert.deepEqual(d2.page.data.vm.demoButtons.map((b) => b.key), ['demo-ready']);
});

test('订单详情：已出餐同意取消（同步取消骑手呼叫）、呼叫已取消重新呼叫、再来一单', () => {
  const storage = {};
  // #1021：已出餐 · 骑手已接单 → 同意取消
  const d = openDetail(storage, '1021');
  assert.equal(d.page.data.vm.riderStatusText, '骑手已接单');
  assert.equal(d.page.data.vm.riderTipText, '¥1');
  d.page.onFooterAction(ev({ key: 'requestCancel' }));
  d.page.onSheetSubmit();
  d.page.onDemoAction(ev({ key: 'demo-cancel-approve' }));
  let o = JSON.parse(JSON.stringify(storage[DB_KEY])).orders.find((x) => x.id === '1021');
  assert.equal(o.status, 'CANCELLED');
  assert.equal(o.cancelInfo.by, 'customer');
  assert.equal(o.cancelInfo.approvedBy, 'merchant');
  assert.equal(o.cancelInfo.riderCallCancelled, true);
  assert.equal(o.delivery.status, 'CANCELLED');
  assert.equal(d.page.data.vm.cancelView.riderText, '已同步取消骑手呼叫');

  // 再来一单：写入购物车并回到点餐页（#1021 商品为招牌炸蛋螺蛳粉，未售罄）
  d.page.onFooterAction(ev({ key: 'reorder' }));
  assert.deepEqual(d.calls.switchTab, ['/pages/home/index']);
  const cartAfter = JSON.parse(JSON.stringify(storage.wb_customer_cart_v1));
  assert.equal(cartAfter.length, 1);
  assert.equal(cartAfter[0].productId, 'p2');
  assert.equal(cartAfter[0].qty, 2);
  assert.equal(cartAfter[0].unitPriceCents, 2200);

  // #1029：呼叫已取消（FAILED）→ 演示重新呼叫 → 待骑手接单
  const d2 = openDetail(storage, '1029');
  assert.equal(d2.page.data.vm.riderStatusText, '呼叫已取消（发单失败）');
  assert.deepEqual(d2.page.data.vm.demoButtons.map((b) => b.key), ['demo-recall']);
  d2.page.onDemoAction(ev({ key: 'demo-recall' }));
  o = JSON.parse(JSON.stringify(storage[DB_KEY])).orders.find((x) => x.id === '1029');
  assert.equal(o.delivery.status, 'WAITING_RIDER');
  assert.equal(d2.page.data.vm.riderStatusText, '等待骑手接单');
});

test('订单详情：联系商家 / 联系骑手 / 不存在的订单', () => {
  const storage = {};
  const d = openDetail(storage, '1020'); // 骑手已到店
  d.page.onFooterAction(ev({ key: 'contact' }));
  assert.deepEqual(d.calls.phoneCalls, ['07728886621']);
  assert.match(d.page.data.toastText, /模拟联系商家 阿柳螺蛳粉/);

  const missing = openDetail(storage, 'nope');
  assert.equal(missing.page.data.vm, null);
  assert.equal(missing.page.data.loaded, true);
});
