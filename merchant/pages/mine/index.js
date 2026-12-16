const shared = require('../../lib/shared/index');
const store = require('../../lib/store');
const { syncMineBadge } = require('../../lib/tab-badge');
const { syncTabBar } = require('../../lib/tab-bar');

Page({
  data: {
    shop: null,
    version: '0.1.0',
    dataMode: 'local',
    counts: { active: 0, done: 0, closed: 0 },
    afterSale: { pendingCancel: 0, pendingRefund: 0, pendingTotal: 0 },
  },

  onLoad() {
    const app = getApp();
    const g = (app && app.globalData) || {};
    this.setData({ version: g.version || '0.1.0', dataMode: g.dataMode || 'local' });
  },

  onShow() {
    syncTabBar(this, 3);
    this.refresh();
  },

  refresh() {
    const db = store.load();
    const buckets = shared.countBuckets(db.orders);
    const afterSale = shared.getAfterSaleSummary(db.orders);
    syncMineBadge(this, afterSale.pendingTotal);
    this.setData({
      shop: {
        name: db.shop.name,
        owner: db.shop.owner,
        open: db.shop.open !== false,
        openText: db.shop.open !== false ? '营业中' : '休息中',
        hours: db.shop.hours,
        address: db.shop.address,
        phone: db.shop.phone,
      },
      counts: buckets,
      afterSale,
    });
  },

  onOrderManageTap() {
    wx.navigateTo({ url: '/pages/order-manage/index' });
  },

  onProviderTap() {
    wx.showToast({ title: '配送账号绑定将在 M3 接入', icon: 'none' });
  },

  onAboutTap() {
    const modeText = this.data.dataMode === 'local' ? '本地演示（测试号阶段，数据保存在本机）' : '微信云开发';
    wx.showModal({
      title: '关于本演示',
      content: `外卖小程序模板 · 商家版 v${this.data.version}。\n单店版：不设账号密码登录，正式环境用微信静默登录 + 店主 openid 白名单校验。\n数据模式：${modeText}；骑手推进、发单回执在本地模式用「演示操作」模拟。`,
      showCancel: false,
      confirmText: '知道了',
    });
  },

  onResetTap() {
    wx.showModal({
      title: '重置演示数据',
      content: '将清空本机订单状态、菜品与门店设置的修改，恢复初始演示数据。',
      confirmText: '重置',
      confirmColor: '#E5484D',
      success: (res) => {
        if (!res.confirm) return;
        store.reset();
        this.refresh();
        wx.showToast({ title: '已重置演示数据', icon: 'none' });
      },
    });
  },
});
