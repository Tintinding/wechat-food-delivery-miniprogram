const shared = require('../../lib/shared/index');
const store = require('../../lib/store');
const { syncTabBar } = require('../../lib/tab-bar');

Page({
  data: {
    loggedIn: true,
    user: null,
    shopName: '',
    phone: '',
    version: '0.1.0',
    dataMode: 'local',
  },

  onLoad() {
    const app = getApp();
    const g = (app && app.globalData) || {};
    this.setData({ version: g.version || '0.1.0', dataMode: g.dataMode || 'local' });
  },

  onShow() {
    syncTabBar(this, 2);
    this.refresh();
  },

  refresh() {
    const db = store.load();
    const user = db.user || {};
    this.setData({
      loggedIn: !!user.loggedIn,
      user: user.loggedIn ? { name: user.name, phoneText: shared.maskPhone(user.phone) } : null,
      shopName: db.shop.name,
      phone: db.shop.phone,
    });
  },

  onLoginTap() {
    store.setLoggedIn(true);
    this.refresh();
    wx.showToast({ title: '已登录（演示）', icon: 'none' });
  },

  onLogoutTap() {
    if (wx.showModal) {
      wx.showModal({
        title: '退出登录',
        content: '退出后订单页与地址簿将需要重新登录（演示）。',
        confirmText: '退出',
        success: (res) => {
          if (!res.confirm) return;
          store.setLoggedIn(false);
          this.refresh();
          wx.showToast({ title: '已退出登录（演示）', icon: 'none' });
        },
      });
      return;
    }
    store.setLoggedIn(false);
    this.refresh();
  },

  onAddressTap() {
    if (!this.data.loggedIn) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: '/pages/address/index?from=mine' });
  },

  onCallTap() {
    wx.makePhoneCall({
      phoneNumber: this.data.phone.replace(/[^\d]/g, ''),
      fail() {},
    });
  },

  onAboutTap() {
    const modeText = this.data.dataMode === 'local' ? '本地演示（测试号阶段，数据保存在本机）' : '微信云开发';
    wx.showModal({
      title: '关于本演示',
      content: `外卖小程序模板 · 顾客端 v${this.data.version}。\n数据模式：${modeText}。\n下单使用模拟支付；取消 / 退款审核与骑手推进可在订单详情用「演示操作」模拟。`,
      showCancel: false,
      confirmText: '知道了',
    });
  },

  onResetTap() {
    wx.showModal({
      title: '重置演示数据',
      content: '将清空本机新增的订单、地址修改与购物车，恢复初始演示数据。',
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
