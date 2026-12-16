'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDemoOrders, DEMO_NEXT_ORDER_NO } = require('../packages/shared/demo-orders');
const { buildShop } = require('../packages/shared/seed');
const display = require('../packages/shared/order-display');
const { ORDER_STATUS, ACTIONS, applyAction } = require('../packages/shared/order-rules');
const { createOrderShell } = require('../packages/shared/order-rules');

const NOW = new Date(2026, 11, 16, 19, 30).getTime();

function find(orders, id) {
  return orders.find((o) => o.id === id);
}

test('演示订单：主标签与副标签口径（两端）', () => {
  const orders = createDemoOrders(NOW);
  assert.equal(DEMO_NEXT_ORDER_NO, 1030);

  assert.deepEqual(display.getMainTag(find(orders, '1025')), { text: '待接单', tone: 'amber' });
  assert.deepEqual(display.getMainTag(find(orders, '1023')), { text: '制作中', tone: 'brand' });
  assert.deepEqual(display.getMainTag(find(orders, '1017')), { text: '配送中', tone: 'blue' });
  assert.deepEqual(display.getMainTag(find(orders, '1019')), { text: '已完成', tone: 'green' });
  assert.deepEqual(display.getMainTag(find(orders, '1014')), { text: '已退款', tone: 'green' });
  assert.deepEqual(display.getMainTag(find(orders, '1016')), { text: '已取消', tone: 'gray' });

  // 顾客端：待审核取消申请 = 原状态 + 副标签
  const cancelTags = display.getSubTags(find(orders, '1023'), { side: 'customer' });
  assert.deepEqual(cancelTags, [{ text: '申请取消待审核', tone: 'red' }]);
  const merchantCancelTags = display.getSubTags(find(orders, '1023'), { side: 'merchant' });
  assert.deepEqual(merchantCancelTags, [{ text: '顾客申请取消', tone: 'red' }]);

  // 已出餐的骑手子状态标签
  assert.deepEqual(display.getSubTags(find(orders, '1022')), [{ text: '待骑手接单', tone: 'amber' }]);
  assert.deepEqual(display.getSubTags(find(orders, '1021')), [{ text: '骑手已接单', tone: 'blue' }]);
  assert.deepEqual(display.getSubTags(find(orders, '1020')), [{ text: '骑手已到店', tone: 'blue' }]);
  assert.deepEqual(display.getSubTags(find(orders, '1029')), [{ text: '呼叫已取消', tone: 'red' }]);

  // 已完成退款相关
  assert.deepEqual(display.getSubTags(find(orders, '1018')), [{ text: '退款申请待审核', tone: 'red' }]);
  assert.deepEqual(display.getSubTags(find(orders, '1015')), [{ text: '退款被拒', tone: 'gray' }]);
  assert.deepEqual(display.getSubTags(find(orders, '1014')), []);
});

test('等待时长高亮：制作中按自动出餐分钟数，已出餐未接单按 10 分钟，三档颜色', () => {
  const shop = buildShop(); // autoReadyMin 10
  const orders = createDemoOrders(NOW);

  // 1026：3 分钟前接单 → < 5 分钟绿档
  const b1 = display.getWaitBadge(find(orders, '1026'), shop, NOW);
  assert.equal(b1.tone, 'ok');
  assert.equal(b1.text, '⏱ 已接单 3 分钟');
  assert.equal(b1.mins, 3);

  // 1023：7 分钟前接单 → 5–9 分钟黄档（且有待审核取消申请仍算等待时长）
  const b2 = display.getWaitBadge(find(orders, '1023'), shop, NOW);
  assert.equal(b2.tone, 'warn');
  assert.equal(b2.mins, 7);

  // 1022：3 分钟前出餐 → 待骑手接单 3 分钟 绿档
  const b3 = display.getWaitBadge(find(orders, '1022'), shop, NOW);
  assert.equal(b3.text, '⏱ 待骑手接单 3 分钟');
  assert.equal(b3.tone, 'ok');

  // 1029：6 分钟前出餐（呼叫已取消）→ 黄档，文案「已出餐 N 分钟」
  const b4 = display.getWaitBadge(find(orders, '1029'), shop, NOW);
  assert.equal(b4.text, '⏱ 已出餐 6 分钟');
  assert.equal(b4.tone, 'warn');

  // 1020：11 分钟前出餐但骑手已到店 → 不再高亮
  assert.equal(display.getWaitBadge(find(orders, '1020'), shop, NOW), null);
  assert.equal(display.getWaitBadge(find(orders, '1021'), shop, NOW), null);
  assert.equal(display.getWaitBadge(find(orders, '1017'), shop, NOW), null);

  // 自动出餐关闭时按默认 10 分钟阈值
  const offShop = Object.assign({}, shop, { autoReady: false });
  assert.equal(display.getWaitBadge(find(orders, '1023'), offShop, NOW).base, 10);

  // 自定义自动出餐 4 分钟 → 3 分钟已进入黄档
  const fastShop = Object.assign({}, shop, { autoReadyMin: 4 });
  assert.equal(display.getWaitBadge(find(orders, '1026'), fastShop, NOW).tone, 'warn');
});

test('取消 / 退款信息与进度节点', () => {
  const orders = createDemoOrders(NOW);
  const c1 = display.getCancelView(find(orders, '1016'));
  assert.equal(c1.byText, '商家取消');
  assert.equal(c1.reason, '食材售罄 / 缺货');
  assert.equal(c1.refundText, '已全额退款 ¥29');
  assert.equal(c1.riderText, '');

  const c2 = display.getCancelView(find(orders, '1012'));
  assert.equal(c2.byText, '顾客申请取消 · 商家已同意');
  assert.equal(c2.riderText, '已同步取消骑手呼叫');
  assert.equal(c2.refundText, '已全额退款 ¥26');

  const steps = display.getProgressSteps(find(orders, '1019'));
  assert.deepEqual(steps.map((s) => s.done), [true, true, true, true, true]);
  const steps2 = display.getProgressSteps(find(orders, '1026'));
  assert.deepEqual(steps2.map((s) => s.done), [true, true, false, false, false]);

  assert.equal(display.riderStatusText(find(orders, '1029')), '呼叫已取消（发单失败）');
  assert.equal(display.riderStatusText(find(orders, '1020')), '骑手已到店');
});

test('售后队列：汇总取消申请与退款申请，待处理统计', () => {
  const orders = createDemoOrders(NOW);
  const items = display.getAfterSaleItems(orders);
  // 待处理 2 条：1023 取消申请、1018 退款申请
  const pending = display.filterAfterSaleTab(items, 'pending');
  assert.equal(pending.length, 2);
  assert.equal(pending[0].type, 'cancel');
  assert.equal(pending[0].orderId, '1023');
  assert.equal(pending[0].amountCents, 3200);
  assert.equal(pending[1].type, 'refund');
  assert.equal(pending[1].orderId, '1018');
  assert.equal(pending[1].amountCents, 2800);
  assert.equal(pending[1].note, '送达时汤撒了一半');

  const all = display.filterAfterSaleTab(items, 'all');
  // 2 待处理 + 已同意取消(1012) + 已拒绝取消? 无 + 已同意退款(1014) + 已拒绝退款(1015)
  assert.equal(all.length, 5);
  const done = display.filterAfterSaleTab(items, 'done');
  assert.equal(done.length, 3);
  assert.deepEqual(done.map((d) => `${d.orderId}:${d.type}:${d.status}`).sort(), ['1012:cancel:approved', '1014:refund:approved', '1015:refund:rejected']);

  const summary = display.getAfterSaleSummary(orders);
  assert.deepEqual(summary, { pendingCancel: 1, pendingRefund: 1, pendingTotal: 2 });

  const counts = display.countBuckets(orders);
  assert.deepEqual(counts, { active: 8, done: 4, closed: 3 });
});

test('时间格式化与纯函数时间边界', () => {
  const t = new Date(2026, 11, 16, 9, 5).getTime();
  assert.equal(display.formatClock(t), '09:05');
  assert.equal(display.formatDateTime(t), '12-16 09:05');
  assert.equal(display.formatTimeSmart(t, t + 30 * 1000), '刚刚');
  assert.equal(display.formatTimeSmart(t, t + 5 * 60000), '5 分钟前');
  assert.equal(display.formatTimeSmart(t, new Date(2026, 11, 16, 20, 0).getTime()), '09:05');
  assert.equal(display.formatTimeSmart(t, new Date(2026, 11, 17, 9, 0).getTime()), '12-16 09:05');

  // 空订单壳的标签安全
  const shell = createOrderShell({ id: 'x', amounts: { goodsCents: 2000, packFeeCents: 200, deliveryFeeCents: 600 } });
  assert.deepEqual(display.getMainTag(shell), { text: '待支付', tone: 'amber' });
  assert.equal(display.getWaitBadge(shell, buildShop(), NOW), null);
  const cancelled = applyAction(shell, ACTIONS.PAY_TIMEOUT, {}, { at: shell.createdAt + 16 * 60000 });
  assert.equal(cancelled.order.status, ORDER_STATUS.CANCELLED);
});
