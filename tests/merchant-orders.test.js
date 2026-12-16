'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, ev } = require('./helpers/mini-runtime');

const DB_KEY = 'wb_merchant_db_v1';

function dbOf(storage) {
  return JSON.parse(JSON.stringify(storage[DB_KEY]));
}

function orderOf(storage, id) {
  return dbOf(storage).orders.find((o) => o.id === id);
}

function openDetail(storage, id) {
  const rt = loadPage('merchant/pages/order-detail/index.js', { storage });
  rt.page.onLoad({ id: String(id), from: 'orders' });
  rt.page.onShow();
  return rt;
}

test('接单台：4 个状态卡数量、标签筛选、等待时长高亮与卡片信息', () => {
  const storage = {};
  const rt = loadPage('merchant/pages/orders/index.js', { storage });
  rt.page.onShow();
  const { page } = rt;

  assert.deepEqual(page.data.tabs.map((t) => `${t.label}:${t.count}`), ['待接单:1', '制作中:2', '已出餐:4', '配送中:1']);
  assert.equal(page.data.tabs.some((t) => t.label === '已完成'), false);
  assert.equal(page.data.pendingCount, 1);
  assert.deepEqual(page.data.afterSale, { pendingCancel: 1, pendingRefund: 1, pendingTotal: 2 });

  // 待接单卡片
  assert.equal(page.data.orders.length, 1);
  const pending = page.data.orders[0];
  assert.equal(pending.no, '#1025');
  assert.equal(pending.customerName, '韦小柳');
  assert.equal(pending.customerPhone, '138****6621');
  assert.equal(pending.totalText, '¥34');
  assert.equal(pending.countText, '共 2 份');
  assert.equal(pending.remark, '多加酸笋');
  assert.equal(pending.showTipBtn, false);

  // 制作中
  page.onTabTap(ev({ key: 'preparing' }));
  assert.equal(page.data.orders.length, 2);
  const c = page.data.orders.find((o) => o.id === '1023');
  assert.equal(c.isCancelRequest, true);
  assert.equal(c.cancelReason, '配送时间太久');
  assert.equal(c.showReadyBtn, false, '有待审核取消申请时不出餐');
  assert.equal(c.subTags[0].text, '顾客申请取消');
  assert.match(c.waitText, /^⏱ 已接单 [78] 分钟$/);
  assert.equal(c.waitTone, 'warn');
  const n = page.data.orders.find((o) => o.id === '1026');
  assert.equal(n.showReadyBtn, true);
  assert.equal(n.waitTone, 'ok');
  assert.match(n.waitText, /^⏱ 已接单 [34] 分钟$/);

  // 已出餐
  page.onTabTap(ev({ key: 'ready' }));
  assert.equal(page.data.orders.length, 4);
  const waiting = page.data.orders.find((o) => o.id === '1022');
  assert.equal(waiting.showTipBtn, true);
  assert.equal(waiting.showRecallBtn, false);
  assert.equal(waiting.waitText, '⏱ 待骑手接单 3 分钟');
  assert.equal(waiting.waitTone, 'ok');
  assert.equal(waiting.riderStatusText, '等待骑手接单');
  const accepted = page.data.orders.find((o) => o.id === '1021');
  assert.equal(accepted.showTipBtn, false);
  assert.equal(accepted.waitText, '');
  assert.equal(accepted.riderStatusText, '骑手已接单');
  const arrived = page.data.orders.find((o) => o.id === '1020');
  assert.equal(arrived.waitTone, '', '骑手已接单后不再等待高亮');
  const failed = page.data.orders.find((o) => o.id === '1029');
  assert.equal(failed.showRecallBtn, true);
  assert.equal(failed.waitTone, 'warn');
  assert.equal(failed.waitText, '⏱ 已出餐 6 分钟');

  // 配送中
  page.onTabTap(ev({ key: 'delivering' }));
  assert.equal(page.data.orders.length, 1);
  assert.equal(page.data.orders[0].id, '1017');
  assert.equal(page.data.orders[0].waitText, '');

  page.onUnload();
});

test('接单台：接单 / 拒单（选原因）/ 出餐完成（自动呼叫骑手）/ 追加配送费（档位与上限）', () => {
  const storage = {};
  const rt = loadPage('merchant/pages/orders/index.js', { storage });
  rt.page.onShow();

  // 接单
  rt.page.onAccept(ev({ id: '1025' }));
  assert.equal(orderOf(storage, '1025').status, 'PREPARING');
  assert.match(rt.page.data.toastText, /已接单「#1025」/);
  assert.equal(rt.page.data.pendingCount, 0);
  assert.equal(rt.page.data.orders.length, 0);
  // 待接单处理完后顶部提醒消失
  assert.equal(rt.page.data.tabs.find((t) => t.key === 'pending').hot, false);
  rt.page.onUnload();

  // 拒单：#1025 已接单，改用新 storage 的 #1025
  const s2 = {};
  const r2 = loadPage('merchant/pages/orders/index.js', { storage: s2 });
  r2.page.onShow();
  r2.page.onReject(ev({ id: '1025' }));
  assert.equal(r2.page.data.sheet.mode, 'reject');
  assert.equal(r2.page.data.sheet.reason, '食材售罄 / 缺货');
  r2.page.onSheetReasonTap(ev({ value: '无法配送' }));
  r2.page.onSheetSubmit();
  const rejected = orderOf(s2, '1025');
  assert.equal(rejected.status, 'CANCELLED');
  assert.equal(rejected.cancelInfo.by, 'merchant');
  assert.equal(rejected.cancelInfo.reason, '无法配送');
  assert.equal(rejected.cancelInfo.refunded, true);
  assert.equal(r2.page.data.sheet, null);
  assert.match(r2.page.data.toastText, /已拒单并全额退款/);
  r2.page.onUnload();

  // 出餐完成：#1026 → READY + 自动发单（本地模式直接进入待骑手接单）
  const s3 = {};
  const r3 = loadPage('merchant/pages/orders/index.js', { storage: s3 });
  r3.page.onShow();
  r3.page.onTabTap(ev({ key: 'preparing' }));
  r3.page.onReady(ev({ id: '1026' }));
  const ready = orderOf(s3, '1026');
  assert.equal(ready.status, 'READY');
  assert.equal(ready.delivery.status, 'WAITING_RIDER');
  assert.match(r3.page.data.toastText, /已出餐，已自动呼叫骑手/);
  assert.equal(r3.page.data.tabs.find((t) => t.key === 'ready').count, 5);

  // 追加配送费：#1022（¥1 默认）→ ¥3；再次追加 ¥2 成功；再追加 ¥1 超上限被拒
  r3.page.onTabTap(ev({ key: 'ready' }));
  r3.page.onAddTip(ev({ id: '1022' }));
  assert.equal(r3.page.data.sheet.mode, 'tip');
  assert.equal(r3.page.data.sheet.selectedCents, 100);
  assert.equal(r3.page.data.sheet.remainingText, '¥5');
  r3.page.onSheetTipTap(ev({ cents: 300 }));
  r3.page.onSheetSubmit();
  assert.equal(orderOf(s3, '1022').delivery.riderTipCents, 300);
  assert.equal(orderOf(s3, '1022').delivery.tipLog.length, 1);
  assert.equal(orderOf(s3, '1022').amounts.totalCents, 2900, '追加配送费不进顾客实付');

  r3.page.onAddTip(ev({ id: '1022' }));
  assert.equal(r3.page.data.sheet.currentTipText, '¥3');
  assert.equal(r3.page.data.sheet.remainingText, '¥2');
  r3.page.onSheetTipTap(ev({ cents: 200 }));
  r3.page.onSheetSubmit();
  assert.equal(orderOf(s3, '1022').delivery.riderTipCents, 500);

  r3.page.onAddTip(ev({ id: '1022' }));
  r3.page.onSheetTipTap(ev({ cents: 100 }));
  r3.page.onSheetSubmit();
  assert.equal(r3.page.data.sheet.mode, 'tip', '超上限时弹层保留');
  assert.match(r3.page.data.toastText, /已达到本单追加配送费上限/);
  assert.equal(orderOf(s3, '1022').delivery.riderTipCents, 500);

  // 重新呼叫：#1029 呼叫已取消 → 重新呼叫
  r3.page.onRecall(ev({ id: '1029' }));
  assert.equal(orderOf(s3, '1029').delivery.status, 'WAITING_RIDER');
  assert.match(r3.page.data.toastText, /已重新呼叫骑手/);
  r3.page.onUnload();
});

test('接单台定时：自动出餐到点自动出餐并呼叫骑手；发单中 1.5 秒后进入待骑手接单', () => {
  const storage = {};
  const rt = loadPage('merchant/pages/orders/index.js', { storage });
  rt.page.onShow(); // 初次生成种子数据
  // 让 #1026 接单时间超过 10 分钟，进入自动出餐条件
  const seeded = dbOf(storage);
  const target = seeded.orders.find((o) => o.id === '1026');
  target.acceptedAt = Date.now() - 11 * 60 * 1000;
  storage[DB_KEY] = seeded;
  rt.page.tick();
  const after = orderOf(storage, '1026');
  assert.equal(after.status, 'READY');
  assert.equal(after.delivery.status, 'WAITING_RIDER');
  assert.match(rt.page.data.toastText, /已自动出餐，已呼叫骑手/);
  // 待审核取消申请的 #1023 不应被自动出餐
  const blocked = orderOf(storage, '1023');
  assert.equal(blocked.status, 'PREPARING');

  // 发单中（模拟另一路只置了 DISPATCHING）：1.5 秒后 tick 自动成功
  const db2 = dbOf(storage);
  const t = db2.orders.find((o) => o.id === '1025');
  t.status = 'READY';
  t.acceptedAt = Date.now() - 60000;
  t.readyAt = Date.now() - 2000;
  t.delivery.status = 'DISPATCHING';
  storage[DB_KEY] = db2;
  rt.page.tick();
  assert.equal(orderOf(storage, '1025').delivery.status, 'WAITING_RIDER');
  rt.page.onUnload();
});

test('接单台：待处理取消 / 退款提醒条与我的 Tab 角标', () => {
  const storage = {};
  const rt = loadPage('merchant/pages/orders/index.js', { storage });
  rt.page.onShow();
  assert.equal(rt.page.data.afterSale.pendingTotal, 2);
  assert.equal(rt.tabBar.badges[3], '2');

  // 处理完 #1023 的取消申请（同意）后待处理减少为 1
  const res = require('../merchant/lib/order-actions');
  // 说明：order-actions 依赖当前 global.wx（由 loadPage 注入）
  const r = res.applyMerchantAction('1023', 'merchant:approveCancel', {});
  assert.equal(r.ok, true);
  rt.page.refresh();
  assert.equal(rt.page.data.afterSale.pendingTotal, 1);
  assert.equal(rt.tabBar.badges[3], '1');
  rt.page.onUnload();
});

test('商家端订单详情：主流程（接单→出餐→骑手接单→到店→取餐→送达）与底部操作栏变化', () => {
  const storage = {};
  const d = openDetail(storage, '1025'); // 待接单
  let vm = d.page.data.vm;
  assert.equal(vm.status, 'PENDING_ACCEPT');
  assert.equal(vm.mainTag.text, '待接单');
  assert.equal(vm.statusDesc, '新订单待接单，请尽快接单或拒单');
  assert.deepEqual(vm.footerButtons.map((b) => b.key), ['reject', 'accept']);
  assert.deepEqual(vm.demoButtons, []);
  assert.equal(vm.customer.name, '韦小柳');
  assert.equal(vm.customer.phoneText, '138****6621');
  assert.equal(vm.customer.addressLine, '城中区 · 阳光100城市广场 2 号楼 1801');
  assert.equal(vm.amountRows.totalText, '¥34');
  assert.equal(vm.showDelivery, false);

  // 联系顾客（演示环境拨号失败回落 toast）
  d.page.onCallCustomer();
  assert.deepEqual(d.calls.phoneCalls, ['1386621']);
  assert.match(d.page.data.toastText, /模拟联系顾客 韦小柳/);

  // 接单
  d.page.onFooterAction(ev({ key: 'accept' }));
  vm = d.page.data.vm;
  assert.equal(vm.status, 'PREPARING');
  assert.deepEqual(vm.footerButtons.map((b) => b.key), ['cancel', 'ready']);
  assert.equal(d.page.data.toastText, '已接单，开始制作');

  // 出餐完成 → 自动呼叫骑手（本地直接进入待骑手接单）
  d.page.onFooterAction(ev({ key: 'ready' }));
  vm = d.page.data.vm;
  assert.equal(vm.status, 'READY');
  assert.equal(vm.showDelivery, true);
  assert.equal(vm.delivery.riderStatusText, '等待骑手接单');
  assert.equal(vm.delivery.riderAssigned, false);
  assert.deepEqual(vm.footerButtons.map((b) => b.key), ['cancel', 'addTip']);
  assert.deepEqual(vm.demoButtons.map((b) => b.key), ['demo-rider-accept']);

  // 追加配送费（详情内）
  d.page.onFooterAction(ev({ key: 'addTip' }));
  assert.equal(d.page.data.sheet.mode, 'tip');
  d.page.onSheetTipTap(ev({ cents: 200 }));
  d.page.onSheetSubmit();
  vm = d.page.data.vm;
  assert.equal(vm.amountRows.tipText, '¥2');
  assert.equal(vm.amountRows.totalText, '¥34', '追加配送费不进实付');

  // 骑手接单 → 到店 → 取餐 → 送达
  d.page.onDemoAction(ev({ key: 'demo-rider-accept' }));
  vm = d.page.data.vm;
  assert.equal(vm.delivery.riderStatusText, '骑手已接单');
  assert.equal(vm.delivery.riderAssigned, true);
  assert.equal(vm.delivery.rider.name, '张师傅');
  assert.deepEqual(vm.footerButtons.map((b) => b.key), ['cancel']);
  assert.deepEqual(vm.demoButtons.map((b) => b.key), ['demo-rider-arrive']);
  d.page.onCallRider();
  assert.match(d.page.data.toastText, /模拟联系骑手 张师傅/);

  d.page.onDemoAction(ev({ key: 'demo-rider-arrive' }));
  assert.deepEqual(d.page.data.vm.demoButtons.map((b) => b.key), ['demo-rider-pickup']);
  d.page.onDemoAction(ev({ key: 'demo-rider-pickup' }));
  vm = d.page.data.vm;
  assert.equal(vm.status, 'DELIVERING');
  assert.deepEqual(vm.footerButtons, [], '配送中无底部操作栏');
  assert.deepEqual(vm.demoButtons.map((b) => b.key), ['demo-rider-deliver']);

  // 配送中不可退单
  const actions = require('../merchant/lib/order-actions');
  const blocked = actions.applyMerchantAction('1025', 'merchant:cancel', { reason: '无法配送' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'INVALID_STATUS');

  d.page.onDemoAction(ev({ key: 'demo-rider-deliver' }));
  vm = d.page.data.vm;
  assert.equal(vm.status, 'COMPLETED');
  assert.deepEqual(vm.footerButtons, [], '已完成无待处理售后时不显示底部栏');
  assert.deepEqual(vm.demoButtons, []);
  assert.equal(vm.timeline.every((t) => t.done), true);
  assert.equal(vm.delivery.riderStatusText, '已送达');
});

test('商家端订单详情：拒单、主动退单、待审核取消申请（拒绝 / 同意）、退款申请（拒绝 / 同意）', () => {
  const storage = {};
  // 待接单拒单
  const d1 = openDetail(storage, '1025');
  d1.page.onFooterAction(ev({ key: 'reject' }));
  assert.equal(d1.page.data.sheet.mode, 'reject-order');
  d1.page.onSheetReasonTap(ev({ value: '门店太忙，暂时无法出餐' }));
  d1.page.onSheetSubmit();
  let order = orderOf(storage, '1025');
  assert.equal(order.status, 'CANCELLED');
  assert.equal(order.cancelInfo.by, 'merchant');
  assert.equal(order.cancelInfo.reason, '门店太忙，暂时无法出餐');
  assert.equal(d1.page.data.vm.cancelView.reason, '门店太忙，暂时无法出餐');
  assert.equal(d1.page.data.vm.cancelView.byText, '商家取消');
  assert.deepEqual(d1.page.data.vm.footerButtons, []);

  // 制作中主动退单 #1026
  const d2 = openDetail(storage, '1026');
  d2.page.onFooterAction(ev({ key: 'cancel' }));
  assert.equal(d2.page.data.sheet.mode, 'cancel-order');
  d2.page.onSheetSubmit();
  order = orderOf(storage, '1026');
  assert.equal(order.status, 'CANCELLED');
  assert.equal(order.cancelInfo.by, 'merchant');
  assert.equal(order.cancelInfo.reason, '食材售罄 / 缺货');
  assert.equal(order.cancelInfo.riderCallCancelled, false);
  assert.equal(order.cancelInfo.refunded, true);

  // 待审核取消申请 #1023：先拒绝（订单继续），重新走同意需新 storage
  const s2 = {};
  const d3 = openDetail(s2, '1023');
  assert.equal(d3.page.data.vm.cancelRequest.reason, '配送时间太久');
  assert.deepEqual(d3.page.data.vm.footerButtons.map((b) => b.key), ['rejectCancel', 'approveCancel']);
  d3.page.onFooterAction(ev({ key: 'rejectCancel' }));
  order = orderOf(s2, '1023');
  assert.equal(order.status, 'PREPARING');
  assert.equal(order.cancelRequest, null);
  assert.equal(order.cancelRejected.reason, '配送时间太久');
  assert.equal(d3.page.data.vm.cancelRejected.reason, '配送时间太久');
  assert.deepEqual(d3.page.data.vm.footerButtons.map((b) => b.key), ['cancel', 'ready']);
  assert.match(d3.page.data.toastText, /已拒绝取消申请/);

  const s3 = {};
  const d4 = openDetail(s3, '1023');
  d4.page.onFooterAction(ev({ key: 'approveCancel' }));
  assert.equal(d4.calls.modals.length, 1);
  assert.match(d4.calls.modals[0].content, /¥32/);
  order = orderOf(s3, '1023');
  assert.equal(order.status, 'CANCELLED');
  assert.equal(order.cancelInfo.by, 'customer');
  assert.equal(order.cancelInfo.approvedBy, 'merchant');
  assert.equal(order.cancelInfo.reason, '配送时间太久');
  assert.equal(d4.page.data.vm.cancelView.byText, '顾客申请取消 · 商家已同意');

  // 已出餐·骑手已接单，顾客申请取消 → 同意后同步取消呼叫
  // 用 #1021 没有 cancelRequest，现场写入一个待审核申请（模拟顾客刚提交）
  const s4 = {};
  const d5 = openDetail(s4, '1021');
  const raw = JSON.parse(JSON.stringify(s4[DB_KEY]));
  raw.orders.find((o) => o.id === '1021').cancelRequest = { reason: '想修改订单内容', note: '', requestedAt: Date.now() };
  s4[DB_KEY] = raw;
  d5.page.onShow();
  assert.deepEqual(d5.page.data.vm.footerButtons.map((b) => b.key), ['rejectCancel', 'approveCancel']);
  d5.page.onFooterAction(ev({ key: 'approveCancel' }));
  order = orderOf(s4, '1021');
  assert.equal(order.status, 'CANCELLED');
  assert.equal(order.cancelInfo.riderCallCancelled, true);
  assert.equal(order.delivery.status, 'CANCELLED');

  // 已完成 + 退款申请待审核 #1018：拒绝 → 留在已完成，可再申请
  const s5 = {};
  const d6 = openDetail(s5, '1018');
  assert.equal(d6.page.data.vm.refundView.status, 'pending');
  assert.equal(d6.page.data.vm.refundView.amountText, '¥28');
  assert.deepEqual(d6.page.data.vm.footerButtons.map((b) => b.key), ['rejectRefund', 'approveRefund']);
  d6.page.onFooterAction(ev({ key: 'rejectRefund' }));
  order = orderOf(s5, '1018');
  assert.equal(order.refundRequest, null);
  assert.equal(order.refundInfo.status, 'REJECTED');
  assert.equal(order.refundInfo.refunded, false);
  assert.equal(d6.page.data.vm.refundView.status, 'rejected');
  assert.deepEqual(d6.page.data.vm.footerButtons, []);

  // 同意退款（新 storage）
  const s6 = {};
  const d7 = openDetail(s6, '1018');
  d7.page.onFooterAction(ev({ key: 'approveRefund' }));
  order = orderOf(s6, '1018');
  assert.equal(order.refundInfo.status, 'APPROVED');
  assert.equal(order.refundInfo.refunded, true);
  assert.equal(order.status, 'COMPLETED');
  assert.equal(d7.page.data.vm.mainTag.text, '已退款');
  assert.deepEqual(d7.page.data.vm.footerButtons, []);
});

test('商家端订单详情：取消呼叫、重新呼叫、骑手已到店主动退单、呼叫已取消时退单', () => {
  const storage = {};
  // #1029：呼叫已取消（发单失败）→ 底部「取消订单 / 重新呼叫骑手」
  const d = openDetail(storage, '1029');
  assert.equal(d.page.data.vm.delivery.riderStatusText, '呼叫已取消（发单失败）');
  assert.deepEqual(d.page.data.vm.footerButtons.map((b) => b.key), ['cancel', 'recall']);
  d.page.onFooterAction(ev({ key: 'recall' }));
  let order = orderOf(storage, '1029');
  assert.equal(order.delivery.status, 'WAITING_RIDER');
  assert.deepEqual(d.page.data.vm.demoButtons.map((b) => b.key), ['demo-rider-accept']);

  // 取消呼叫（通过 order-actions 调用状态机；详情页无取消呼叫按钮，接单台/详情走重新呼叫）
  const actions = require('../merchant/lib/order-actions');
  const r = actions.applyMerchantAction('1029', 'merchant:cancelRiderCall', {});
  assert.equal(r.ok, true);
  d.page.onShow();
  assert.equal(d.page.data.vm.delivery.riderStatusText, '呼叫已取消');
  assert.deepEqual(d.page.data.vm.footerButtons.map((b) => b.key), ['cancel', 'recall']);

  // #1020：骑手已到店（取餐前）→ 只剩「取消订单」；退单后同步取消骑手呼叫
  const d2 = openDetail(storage, '1020');
  assert.deepEqual(d2.page.data.vm.footerButtons.map((b) => b.key), ['cancel']);
  d2.page.onFooterAction(ev({ key: 'cancel' }));
  d2.page.onSheetSubmit();
  order = orderOf(storage, '1020');
  assert.equal(order.status, 'CANCELLED');
  assert.equal(order.cancelInfo.riderCallCancelled, true);
  assert.equal(order.delivery.status, 'CANCELLED');
  assert.match(d2.page.data.toastText, /已取消订单并同步取消骑手呼叫/);
});
