const shared = require('../../lib/shared/index');
const store = require('../../lib/store');

Page({
  data: {
    list: [],
    selectedId: '',
    hasAddress: false,
    from: 'home',
    note: '',
  },

  onLoad(options) {
    this.from = (options && options.from) || 'home';
    this.setData({
      from: this.from,
      note: this.from === 'confirm' ? '选择地址后自动返回确认订单' : '选择地址后自动返回点餐首页',
    });
  },

  onShow() {
    this.refresh();
  },

  refresh() {
    const db = store.load();
    const selected = store.getSelectedAddress();
    const at = Date.now();
    const list = db.addresses.map((a) => {
      const q = shared.quoteDeliveryFee({ distanceKm: a.distKm, portions: 1, shop: db.shop, at });
      const out = !q.deliverable;
      const eta = a.etaMin || 30 + Math.round(Number(a.distKm) * 4);
      return {
        id: a.id,
        name: a.name,
        phoneText: shared.maskPhone(a.phone),
        area: a.area,
        detail: a.detail,
        distText: shared.formatNumber(a.distKm) + ' km',
        isDefault: !!a.isDefault,
        outOfRange: out,
        etaText: out ? '' : `约 ${eta} 分钟`,
        selected: !!selected && a.id === selected.id,
      };
    });
    this.setData({ list, selectedId: selected ? selected.id : '', hasAddress: db.addresses.length > 0 });
  },

  onSelect(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    store.setSelectedAddress(id);
    this.refresh();
    wx.navigateBack({
      fail() {
        wx.switchTab({ url: '/pages/home/index' });
      },
    });
  },

  onEdit(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/address-edit/index?id=' + id });
  },

  onAdd() {
    wx.navigateTo({ url: '/pages/address-edit/index' });
  },

  onImportWechat() {
    if (!wx.chooseAddress) {
      wx.showToast({ title: '当前环境不支持微信地址导入', icon: 'none' });
      return;
    }
    wx.chooseAddress({
      success: (res) => {
        const db = store.load();
        const area = res.countyName || res.cityName || '柳州';
        store.upsertAddress({
          name: res.userName || '微信用户',
          phone: res.telNumber || '',
          area,
          detail: res.detailInfo || '',
          distKm: 2.0,
          isDefault: db.addresses.length === 0,
        });
        this.refresh();
        wx.showToast({ title: '已导入微信地址（距离按 2 km 估算）', icon: 'none' });
      },
      fail: () => {
        wx.showToast({ title: '未能获取微信地址，可手动新增', icon: 'none' });
      },
    });
  },
});
