'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, ev } = require('./helpers/mini-runtime');
const { ACTIONS } = require('../packages/shared/order-rules');

const DB_KEY = 'wb_merchant_db_v1';
const MANAGE = 'merchant/pages/order-manage/index.js';

function orderOf(storage, id) {
  return JSON.parse(JSON.stringify(storage[DB_KEY])).orders.find((o) => o.id === id);
}

test('订单管理·售后处理：有待处理先看售后；待处理 / 已处理 / 全部汇总与卡片信息', () => {
  const storage = {};
  const { page, calls } = loadPage(MANAGE, { storage });
  page.onShow();
  assert.equal(page.data.mainTab, 'aftersale');
  assert.deepEqual(page.data.mainTabs.map((t) => `${t.label}:${t.count}:${t.badge}`), ['售后处理:5:2', '订单归档:7:0']);
  assert.deepEqual(page.data.saleTabs.map((t) => `${t.label}:${t.count}`), ['待处理:2', '已处理:3', '全部:5']);
  assert.equal(page.data.pendingCount, 2);
  assert.equal(page.data.saleList.length, 2);

  const c = page.data.saleList.find((i) => i.orderId === '1023');
  assert.equal(c.type, 'cancel');
  assert.equal(c.typeLabel, '取消申请');
  assert.equal(c.statusLabel, '待处理');
  assert.equal(c.statusTone, 'red');
  assert.equal(c.customerName, '覃先生');
  assert.equal(c.reason, '配送时间太久');
  assert.equal(c.amountText, '¥32');
  assert.equal(c.amountLabel, '订单金额');
  assert.equal(c.isPending, true);

  const r = page.data.saleList.find((i) => i.orderId === '1018');
  assert.equal(r.type, 'refund');
  assert.equal(r.typeLabel, '退款申请');
  assert.equal(r.customerName, '陈女士');
  assert.equal(r.note, '送达时汤撒了一半');
  assert.equal(r.amountLabel, '申请退款');
  assert.equal(r.amountText, '¥28');

  // 已处理
  page.onSaleTabTap(ev({ key: 'done' }));
  assert.equal(page.data.saleList.length, 3);
  assert.deepEqual(
    page.data.saleList.map((i) => `${i.orderId}:${i.type}:${i.statusLabel}`).sort(),
    ['1012:cancel:已同意', '1014:refund:已同意', '1015:refund:已拒绝']
  );
  page.onSaleTabTap(ev({ key: 'all' }));
  assert.equal(page.data.saleList.length, 5);

  // 查看订单 → 详情（同一详情页，来源标记为订单管理）
  page.goDetail(ev({ id: '1023' }));
  assert.deepEqual(calls.navigateTo, ['/pages/order-detail/index?id=1023&from=order-manage']);
});

test('订单管理·售后处理：同意取消并退款 / 同意退款 / 拒绝，两端状态与计数同步', () => {
  const storage = {};
  const { page, calls } = loadPage(MANAGE, { storage });
  page.onShow();

  // 同意取消申请（#1023）
  page.onApprove(ev({ id: '1023', type: 'cancel', amount: '¥32' }));
  assert.equal(calls.modals.length, 1);
  assert.equal(calls.modals[0].title, '同意取消并退款');
  let o = orderOf(storage, '1023');
  assert.equal(o.status, 'CANCELLED');
  assert.equal(o.cancelInfo.by, 'customer');
  assert.equal(o.cancelInfo.approvedBy, 'merchant');
  assert.equal(o.cancelInfo.riderCallCancelled, false);
  assert.equal(o.cancelInfo.refunded, true);
  assert.equal(page.data.pendingCount, 1);
  assert.equal(page.data.saleList.some((i) => i.orderId === '1023'), false);
  assert.match(page.data.toastText, /已同意取消并全额退款/);
  // 待处理清零后仍停留当前主区与子标签，便于核对剩余待办
  assert.equal(page.data.mainTab, 'aftersale');

  // 拒绝退款申请（#1018）
  page.onReject(ev({ id: '1018', type: 'refund' }));
  o = orderOf(storage, '1018');
  assert.equal(o.refundRequest, null);
  assert.equal(o.refundInfo.status, 'REJECTED');
  assert.equal(o.refundInfo.refunded, false);
  assert.equal(o.refundInfo.rejectReason, '已核对出餐记录，不符合退款条件');
  assert.equal(page.data.pendingCount, 0);
  assert.equal(page.data.saleList.length, 0);
  assert.equal(page.data.emptyTitle, '暂无待处理售后');
  assert.match(page.data.toastText, /已拒绝退款申请/);
  assert.equal(page.data.saleTabs.find((t) => t.key === 'pending').count, 0);
  assert.equal(page.data.mainTabs.find((t) => t.key === 'aftersale').badge, 0);

  // 已拒绝的退款申请出现在「已处理」
  page.onSaleTabTap(ev({ key: 'done' }));
  assert.equal(page.data.saleList.some((i) => i.key === '1018-refund-rejected' && i.statusLabel === '已拒绝'), true);
});

test('订单管理：同意已完成订单退款后订单移入已取消·已退款，并出现在归档', () => {
  const storage = {};
  const { page } = loadPage(MANAGE, { storage });
  page.onShow();
  page.onApprove(ev({ id: '1018', type: 'refund', amount: '¥28' }));
  const o = orderOf(storage, '1018');
  assert.equal(o.status, 'COMPLETED');
  assert.equal(o.refundInfo.status, 'APPROVED');
  assert.equal(o.refundInfo.refunded, true);
  assert.match(page.data.toastText, /已同意退款/);

  // 切到订单归档：已完成 3、已取消·已退款 4；1018 在 closed 且显示已退款
  page.onMainTabTap(ev({ key: 'archive' }));
  assert.equal(page.data.mainTab, 'archive');
  assert.equal(page.data.archiveTab, 'completed');
  assert.deepEqual(page.data.archiveTabs.map((t) => `${t.label}:${t.count}`), ['已完成:3', '已取消·已退款:4']);
  assert.equal(page.data.archiveList.length, 3);
  page.onArchiveTabTap(ev({ key: 'closed' }));
  const card = page.data.archiveList.find((c) => c.id === '1018');
  assert.equal(card.mainTag.text, '已退款');
  assert.match(card.noteText, /^已退款 ¥28：餐品撒漏 \/ 破损$/);

  // 接单台/售后汇总的待处理减少后，我的页角标同步
  const mined = loadPage('merchant/pages/mine/index.js', { storage });
  mined.page.onShow();
  assert.equal(mined.page.data.afterSale.pendingTotal, 1);
  assert.equal(mined.tabBar.badges[3], '1');
});

test('订单管理：归档标签、卡片信息、详情跳转与我的页单一入口', () => {
  const storage = {};
  const manage = loadPage(MANAGE, { storage });
  manage.page.onShow();

  // 有待处理售后：默认售后主区；手动切到订单归档
  manage.page.onMainTabTap(ev({ key: 'archive' }));
  assert.equal(manage.page.data.mainTab, 'archive');
  assert.equal(manage.page.data.archiveTab, 'completed');
  assert.equal(manage.page.data.archiveList.length, 4);
  assert.deepEqual(manage.page.data.archiveList.map((c) => c.id).sort(), ['1013', '1015', '1018', '1019']);

  const refunding = manage.page.data.archiveList.find((c) => c.id === '1018');
  assert.equal(refunding.mainTag.text, '已完成');
  assert.deepEqual(refunding.subTags, [{ text: '退款申请待审核', tone: 'red' }]);
  assert.equal(refunding.noteText, '退款申请待审核：餐品撒漏 / 破损');
  assert.equal(refunding.customerName, '陈女士');
  assert.equal(refunding.totalText, '¥28');

  const rejected = manage.page.data.archiveList.find((c) => c.id === '1015');
  assert.deepEqual(rejected.subTags, [{ text: '退款被拒', tone: 'gray' }]);
  assert.match(rejected.noteText, /^退款被拒：少送 \/ 漏送$/);

  // 切回售后主区再回归档：保留归档子标签状态
  manage.page.onMainTabTap(ev({ key: 'aftersale' }));
  assert.equal(manage.page.data.mainTab, 'aftersale');
  assert.equal(manage.page.data.saleList.length, 2);
  manage.page.onMainTabTap(ev({ key: 'archive' }));
  assert.equal(manage.page.data.archiveTab, 'completed');

  // 已取消·已退款
  manage.page.onArchiveTabTap(ev({ key: 'closed' }));
  assert.equal(manage.page.data.archiveList.length, 3);
  const refunded = manage.page.data.archiveList.find((c) => c.id === '1014');
  assert.equal(refunded.mainTag.text, '已退款');
  assert.deepEqual(refunded.subTags, []);
  const cancelled = manage.page.data.archiveList.find((c) => c.id === '1016');
  assert.equal(cancelled.mainTag.text, '已取消');
  assert.match(cancelled.noteText, /^商家取消：食材售罄 \/ 缺货（已全额退款 ¥29）$/);
  const cancelledByCustomer = manage.page.data.archiveList.find((c) => c.id === '1012');
  assert.match(cancelledByCustomer.noteText, /^顾客申请取消 · 商家已同意：想修改订单内容（已全额退款 ¥26）$/);

  manage.page.goDetail(ev({ id: '1014' }));
  assert.deepEqual(manage.calls.navigateTo, ['/pages/order-detail/index?id=1014&from=order-manage']);

  // 从订单管理进入详情后仍可返回来源页
  const detail = loadPage('merchant/pages/order-detail/index.js', { storage });
  detail.page.onLoad({ id: '1014', from: 'order-manage' });
  detail.page.onShow();
  assert.equal(detail.page.data.vm.status, 'COMPLETED');
  assert.equal(detail.page.data.vm.mainTag.text, '已退款');
  assert.deepEqual(detail.page.data.vm.footerButtons, []);
  assert.equal(detail.page.data.vm.cancelView, null);

  // 我的页：订单管理（合并售后）为单一入口，计数与售后待处理仍在
  const mine = loadPage('merchant/pages/mine/index.js', { storage });
  mine.page.onShow();
  assert.equal(mine.page.data.counts.done, 4);
  assert.equal(mine.page.data.counts.closed, 3);
  assert.equal(mine.page.data.afterSale.pendingTotal, 2);
  mine.page.onOrderManageTap();
  assert.deepEqual(mine.calls.navigateTo, ['/pages/order-manage/index']);
  assert.equal(typeof mine.page.onAfterSaleTap, 'undefined');
});

test('订单管理：view 参数指定主区；无待处理售后时新进入默认看归档', () => {
  // 1) view=archive 即使有待处理售后也直接看归档
  const s1 = {};
  const r1 = loadPage(MANAGE, { storage: s1 });
  r1.page.onLoad({ view: 'archive' });
  r1.page.onShow();
  assert.equal(r1.page.data.mainTab, 'archive');
  assert.equal(r1.page.data.archiveList.length, 4);

  // 2) 清空待处理售后后，新实例默认进入订单归档
  const s2 = {};
  const seed = loadPage(MANAGE, { storage: s2 });
  seed.page.onShow();
  const acts = require('../merchant/lib/order-actions');
  assert.equal(acts.applyMerchantAction('1023', ACTIONS.MERCHANT_APPROVE_CANCEL, {}).ok, true);
  assert.equal(acts.applyMerchantAction('1018', ACTIONS.MERCHANT_REJECT_REFUND, { rejectReason: '已核对' }).ok, true);
  const fresh = loadPage(MANAGE, { storage: s2 });
  fresh.page.onShow();
  assert.equal(fresh.page.data.pendingCount, 0);
  assert.equal(fresh.page.data.mainTab, 'archive');
  assert.equal(fresh.page.data.archiveTabs.find((t) => t.key === 'completed').count, 4);

  // 3) view=aftersale 仍可指定售后区（空态）
  const r3 = loadPage(MANAGE, { storage: s2 });
  r3.page.onLoad({ view: 'aftersale' });
  r3.page.onShow();
  assert.equal(r3.page.data.mainTab, 'aftersale');
  assert.equal(r3.page.data.saleList.length, 0);
  assert.equal(r3.page.data.emptyTitle, '暂无待处理售后');
});

test('我的：重置演示数据恢复初始订单 / 菜品 / 门店设置', () => {
  const storage = {};
  const rt = loadPage('merchant/pages/mine/index.js', { storage });
  rt.page.onShow();
  // 改动数据：修改门店
  const db = JSON.parse(JSON.stringify(storage[DB_KEY]));
  db.shop.minPrice = 30;
  db.orders.find((o) => o.id === '1025').status = 'CANCELLED';
  storage[DB_KEY] = db;
  rt.page.onShow();
  assert.equal(rt.page.data.shop.name, '阿柳螺蛳粉（城中万达店）');

  rt.page.onResetTap();
  const reset = JSON.parse(JSON.stringify(storage[DB_KEY]));
  assert.equal(reset.shop.minPrice, 20);
  assert.equal(reset.orders.find((o) => o.id === '1025').status, 'PENDING_ACCEPT');
  assert.equal(reset.orders.length, 15);
  assert.equal(rt.page.data.counts.done, 4);
  assert.equal(rt.page.data.afterSale.pendingTotal, 2);
});
