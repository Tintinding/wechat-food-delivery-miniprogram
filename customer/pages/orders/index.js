const shared = require('../../lib/shared/index');
const store = require('../../lib/store');
const { syncTabBar } = require('../../lib/tab-bar');

const EMPTY_MAP = {
  active: '暂无进行中的订单',
  done: '暂无已完成的订单',
  closed: '暂无已取消或已退款的订单',
};

Page({
  data: {
    tabs: [],
    orderTab: 'active',
    loggedIn: true,
    orders: [],
    emptyText: '',
    counts: { active: 0, done: 0, closed: 0 },
  },

  onShow() {
    syncTabBar(this, 1);
    this.refresh();
  },

  onPullDownRefresh() {
    this.refresh();
    wx.stopPullDownRefresh();
  },

  onTabTap(e) {
    const key = e.currentTarget.dataset.key;
    if (!key || key === this.data.orderTab) return;
    this.setData({ orderTab: key });
    this.refresh();
  },

  toCard(order, now) {
    const main = shared.getMainTag(order);
    return {
      id: order.id,
      no: order.no,
      timeText: shared.formatTimeSmart(order.createdAt, now),
      mainTag: main,
      subTags: shared.getSubTags(order, { side: 'customer' }),
      isCancelRequest: !!order.cancelRequest,
      cancelReason: order.cancelRequest
        ? order.cancelRequest.reason
        : order.cancelInfo
          ? order.cancelInfo.reason
          : '',
      cancelByText: order.cancelRequest
        ? '取消申请待商家审核'
        : order.cancelInfo
          ? order.cancelInfo.by === 'merchant'
            ? '商家取消'
            : order.cancelInfo.by === 'system'
              ? '系统取消'
              : order.cancelInfo.approvedBy === 'merchant'
                ? '已同意取消申请'
                : '顾客取消'
          : '',
      thumb: order.items && order.items[0] ? order.items[0].image : '',
      items: (order.items || []).map((it, idx) => ({
        key: `${it.productId}-${idx}`,
        name: it.name,
        specText: it.specText,
        qty: it.qty,
        unitPriceText: shared.centsToYuanText(it.unitPriceCents),
      })),
      countText: `共 ${(order.items || []).reduce((n, it) => n + it.qty, 0)} 份`,
      totalText: shared.formatCents(order.amounts.totalCents),
      canReorder:
        order.status === shared.ORDER_STATUS.COMPLETED || order.status === shared.ORDER_STATUS.CANCELLED,
    };
  },

  refresh() {
    const db = store.load();
    const loggedIn = !!(db.user && db.user.loggedIn);
    const counts = shared.countBuckets(db.orders);
    const tab = this.data.orderTab;
    const now = Date.now();
    const orders = loggedIn
      ? db.orders
          .filter((o) => shared.orderListBucket(o) === tab)
          .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
          .map((o) => this.toCard(o, now))
      : [];

    this.setData({
      loggedIn,
      counts,
      orders,
      emptyText: EMPTY_MAP[tab] || '暂无订单',
      tabs: [
        { key: 'active', label: '进行中', count: counts.active },
        { key: 'done', label: '已完成', count: counts.done },
        { key: 'closed', label: '已取消·已退款', count: counts.closed },
      ],
    });
  },

  onLoginTap() {
    store.setLoggedIn(true);
    this.refresh();
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/order-detail/index?id=${id}&from=orders` });
  },

  // 已完成 / 已取消订单：再来一单（加入购物车并回到点餐页）
  onReorder(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    const res = store.reorderToCart(id);
    if (!res.ok) {
      wx.showToast({
        title: res.reason === 'NOT_FOUND' ? '订单不存在' : '订单内商品已售罄，无法再来一单',
        icon: 'none',
      });
      return;
    }
    if (res.skipped > 0) wx.showToast({ title: '部分商品已售罄，已加入其余商品', icon: 'none' });
    wx.switchTab({ url: '/pages/home/index' });
  },

  goMenu() {
    wx.switchTab({ url: '/pages/home/index' });
  },
});
