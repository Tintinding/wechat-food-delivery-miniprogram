/**
 * 商家版自定义底部导航（app.json tabBar.custom = true）
 * - 图标来自 assets/tab/*.png（scripts/gen-tab-icons.py 生成），文字与选中态样式见 index.wxss
 * - 各 tab 页 onShow 通过 lib/tab-bar.js 的 syncTabBar(this, index) 同步选中项
 * - 「我的」售后待处理角标通过 lib/tab-badge.js 调用本组件 setBadge(3, text)
 */
const TABS = [
  { pagePath: '/pages/orders/index', text: '接单台', icon: '/assets/tab/tab-orders.png', activeIcon: '/assets/tab/tab-orders-on.png' },
  { pagePath: '/pages/dish/index', text: '菜品', icon: '/assets/tab/tab-dish.png', activeIcon: '/assets/tab/tab-dish-on.png' },
  { pagePath: '/pages/shop/index', text: '门店', icon: '/assets/tab/tab-store.png', activeIcon: '/assets/tab/tab-store-on.png' },
  { pagePath: '/pages/mine/index', text: '我的', icon: '/assets/tab/tab-mine.png', activeIcon: '/assets/tab/tab-mine-on.png' },
];

Component({
  data: {
    selected: 0,
    hidden: false,
    tabs: TABS.map((t) => Object.assign({ badge: '' }, t)),
  },

  methods: {
    onTabTap(e) {
      const idx = Number(e.currentTarget.dataset.idx);
      const tab = this.data.tabs[idx];
      if (!tab) return;
      if (idx === this.data.selected) return;
      this.setData({ selected: idx });
      wx.switchTab({ url: tab.pagePath });
    },

    /** 页面 onShow 同步当前选中项（越界忽略） */
    setSelected(idx) {
      const n = Number(idx);
      if (!isFinite(n) || n < 0 || n >= this.data.tabs.length) return;
      if (this.data.selected === n) return;
      this.setData({ selected: n });
    },

    /** 弹层打开时隐藏导航（自定义 tabBar 渲染层级高于页面弹层遮罩，无法被页面 z-index 覆盖） */
    setHidden(hidden) {
      const v = !!hidden;
      if (this.data.hidden === v) return;
      this.setData({ hidden: v });
    },

    /** 设置某个 tab 的角标文本（传空 / 0 清除） */
    setBadge(idx, text) {
      const n = Number(idx);
      if (!isFinite(n) || n < 0 || n >= this.data.tabs.length) return;
      const val = text ? String(text) : '';
      if (this.data.tabs[n].badge === val) return;
      const tabs = this.data.tabs.map((t, i) => (i === n ? Object.assign({}, t, { badge: val }) : t));
      this.setData({ tabs });
    },
  },
});
