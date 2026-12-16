const shared = require('../../lib/shared/index');
const store = require('../../lib/store');
const actions = require('../../lib/order-actions');
const { syncMineBadge } = require('../../lib/tab-badge');
const { syncTabBar, syncTabBarHidden } = require('../../lib/tab-bar');

const TAB_DEFS = [
  { key: 'pending', label: '待接单', icon: '🔔', status: shared.ORDER_STATUS.PENDING_ACCEPT },
  { key: 'preparing', label: '制作中', icon: '🍳', status: shared.ORDER_STATUS.PREPARING },
  { key: 'ready', label: '已出餐', icon: '🥡', status: shared.ORDER_STATUS.READY },
  { key: 'delivering', label: '配送中', icon: '🛵', status: shared.ORDER_STATUS.DELIVERING },
];

const STATUS_BY_TAB = {};
TAB_DEFS.forEach((t) => {
  STATUS_BY_TAB[t.key] = t.status;
});

Page({
  data: {
    shop: null,
    activeTab: 'pending',
    tabs: [],
    orders: [],
    pendingCount: 0,
    afterSale: { pendingCancel: 0, pendingRefund: 0, pendingTotal: 0 },
    sheet: null,
    toastText: '',
  },

  onShow() {
    syncTabBar(this, 0);
    syncTabBarHidden(this, !!this.data.sheet);
    this.refresh();
    this.startTimer();
  },

  onHide() {
    this.stopTimer();
  },

  onUnload() {
    this.stopTimer();
    if (this._toastTimer) clearTimeout(this._toastTimer);
  },

  onPullDownRefresh() {
    this.refresh();
    wx.stopPullDownRefresh();
  },

  /* ---------------- 定时：自动出餐 + 打单回执 ---------------- */
  startTimer() {
    this.stopTimer();
    this._lastMinute = Math.floor(Date.now() / 60000);
    this.tick();
    this._timer = setInterval(() => this.tick(), 1000);
  },

  stopTimer() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  },

  tick() {
    const db = store.load();
    const now = Date.now();
    let changed = false;
    const notices = [];

    // 自动出餐到点：制作中且无待审核取消申请 → 自动出餐并呼叫骑手
    db.orders.forEach((o) => {
      if (shared.shouldAutoReady(o, db.shop, now)) {
        const res = actions.readyAndDispatch(o.id);
        if (res.ok) {
          changed = true;
          notices.push(`「${o.no}」已自动出餐，已呼叫骑手`);
        }
      }
    });

    // 本地模拟达达发单回执：发单中 1.5 秒后自动成功进入待骑手接单
    db.orders.forEach((o) => {
      if (o.status === shared.ORDER_STATUS.READY && o.delivery && o.delivery.status === shared.DELIVERY_STATUS.DISPATCHING && o.readyAt && now - o.readyAt >= 1500) {
        const res = actions.applyMerchantAction(o.id, shared.ACTIONS.DELIVERY_DISPATCH_SUCCESS, {});
        if (res.ok) changed = true;
      }
    });

    const minute = Math.floor(now / 60000);
    if (changed) {
      this.refresh();
      if (notices.length) this.toast(notices[0]);
    } else if (minute !== this._lastMinute) {
      this._lastMinute = minute;
      this.refresh();
    }
  },

  /* ---------------- 数据装配 ---------------- */
  refresh() {
    const db = store.load();
    const now = Date.now();
    const counts = {};
    TAB_DEFS.forEach((t) => {
      counts[t.key] = 0;
    });
    db.orders.forEach((o) => {
      const hit = TAB_DEFS.find((t) => t.status === o.status);
      if (hit) counts[hit.key] += 1;
    });

    const activeTab = this.data.activeTab;
    const activeStatus = STATUS_BY_TAB[activeTab];
    const orders = db.orders
      .filter((o) => o.status === activeStatus)
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
      .map((o) => this.toCard(o, db, now));
    const afterSale = shared.getAfterSaleSummary(db.orders);
    syncMineBadge(this, afterSale.pendingTotal);

    this.setData({
      shop: {
        name: db.shop.name,
        open: db.shop.open,
        hours: `${db.shop.openTime || '10:00'}–${db.shop.closeTime || '22:00'}`,
        autoReadyText: db.shop.autoReady ? `自动出餐 ${db.shop.autoReadyMin} 分钟` : '自动出餐已关闭',
      },
      tabs: TAB_DEFS.map((t) => ({
        key: t.key,
        label: t.label,
        icon: t.icon,
        count: counts[t.key],
        hot: t.key === 'pending' && counts[t.key] > 0,
        current: t.key === activeTab,
      })),
      orders,
      pendingCount: counts.pending,
      afterSale,
    });
  },

  toCard(o, db, now) {
    const main = shared.getMainTag(o);
    const subTags = shared.getSubTags(o, { side: 'merchant' });
    const wait = shared.getWaitBadge(o, db.shop, now);
    const portions = (o.items || []).reduce((n, it) => n + it.qty, 0);
    const free = shared.heavyFeeFreeCount(db.shop.heavyFee);
    return {
      id: o.id,
      no: o.no,
      status: o.status,
      timeText: shared.formatClock(o.createdAt),
      mainTag: main,
      subTags,
      waitText: wait ? wait.text : '',
      waitTone: wait ? wait.tone : '',
      isCancelRequest: !!o.cancelRequest,
      cancelReason: o.cancelRequest ? o.cancelRequest.reason : '',
      customerName: (o.customer && o.customer.name) || (o.address && o.address.name) || '顾客',
      customerPhone: (o.customer && o.customer.phone) || '',
      addressLine: [o.address && o.address.area, o.address && o.address.detail].filter(Boolean).join(' · '),
      distText: o.address && o.address.distKm !== undefined ? shared.formatNumber(o.address.distKm) + ' km' : '',
      items: (o.items || []).map((it, idx) => ({
        key: `${it.productId}-${idx}`,
        name: it.name,
        specText: it.specText || '',
        qty: it.qty,
        image: it.image || '',
      })),
      portions,
      countText: `共 ${portions} 份`,
      isBig: portions > free,
      bigText: portions > free ? `大单 ${portions} 份` : '',
      totalText: shared.formatCents(o.amounts.totalCents),
      remark: o.remark || '',
      riderStatusText: o.status === shared.ORDER_STATUS.READY ? shared.riderStatusText(o) : '',
      showTipBtn: shared.canMerchantAddTip(o),
      showRecallBtn: shared.isCallCancelled(o),
      showReadyBtn: o.status === shared.ORDER_STATUS.PREPARING && !o.cancelRequest,
    };
  },

  toast(text) {
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this.setData({ toastText: text });
    this._toastTimer = setTimeout(() => {
      this.setData({ toastText: '' });
    }, 1900);
  },

  noop() {},

  /* ---------------- 交互 ---------------- */
  onTabTap(e) {
    const key = e.currentTarget.dataset.key;
    if (!key || key === this.data.activeTab || !STATUS_BY_TAB[key]) return;
    this.setData({ activeTab: key });
    this.refresh();
  },

  onCardTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/order-detail/index?id=${id}&from=orders` });
  },

  onGoAfterSale() {
    wx.navigateTo({ url: '/pages/order-manage/index?view=aftersale' });
  },

  callCustomer(name, phone) {
    const digits = String(phone || '').replace(/[^\d]/g, '');
    const fallback = () => this.toast(`演示环境：模拟联系顾客 ${name} ${phone || ''}`);
    if (!wx.makePhoneCall || digits.length < 7) {
      fallback();
      return;
    }
    wx.makePhoneCall({ phoneNumber: digits, fail: fallback });
  },

  onCallCustomer(e) {
    const d = e.currentTarget.dataset;
    this.callCustomer(d.name, d.phone);
  },

  onAccept(e) {
    const id = e.currentTarget.dataset.id;
    const res = actions.applyMerchantAction(id, shared.ACTIONS.MERCHANT_ACCEPT, {});
    if (!res.ok) {
      this.toast(res.message || '接单失败');
      return;
    }
    this.toast(`已接单「${res.order.no}」，开始制作`);
    this.refresh();
  },

  onReject(e) {
    const id = e.currentTarget.dataset.id;
    this.setSheet({
      mode: 'reject',
      orderId: id,
      title: '拒单（取消并全额退款）',
      submitLabel: '确认拒单',
      reasons: shared.MERCHANT_CANCEL_REASONS,
      reason: shared.MERCHANT_CANCEL_REASONS[0],
    });
  },

  onReady(e) {
    const id = e.currentTarget.dataset.id;
    const res = actions.readyAndDispatch(id);
    if (!res.ok) {
      this.toast(res.message || '出餐失败');
      return;
    }
    this.toast(`「${res.order.no}」已出餐，已自动呼叫骑手`);
    this.refresh();
  },

  onRecall(e) {
    const id = e.currentTarget.dataset.id;
    const res = actions.recallAndDispatch(id);
    if (!res.ok) {
      this.toast(res.message || '重新呼叫失败');
      return;
    }
    this.toast(`「${res.order.no}」已重新呼叫骑手`);
    this.refresh();
  },

  onAddTip(e) {
    const id = e.currentTarget.dataset.id;
    const db = store.load();
    const order = db.orders.find((o) => o.id === id);
    if (!order) return;
    const capCents = shared.yuanToCents(db.shop.tipCap);
    const current = (order.delivery && order.delivery.riderTipCents) || 0;
    this.setSheet({
      mode: 'tip',
      orderId: id,
      orderNo: order.no,
      title: '追加配送费',
      submitLabel: '确认追加',
      tipOptions: shared.RIDER_TIP_OPTIONS_YUAN.map((y) => ({ cents: shared.yuanToCents(y), label: `¥${y}` })),
      selectedCents: shared.yuanToCents(1),
      currentTipCents: current,
      capCents,
      currentTipText: shared.formatCents(current),
      remainingText: shared.formatCents(Math.max(0, capCents - current)),
    });
  },

  // 统一设置弹层状态：弹层打开时隐藏自定义 tabBar（其层级高于页面弹层，无法用 z-index 覆盖）
  setSheet(sheet) {
    this.setData({ sheet });
    syncTabBarHidden(this, !!sheet);
  },

  onCloseSheet() {
    this.setSheet(null);
  },

  onSheetReasonTap(e) {
    const sheet = this.data.sheet;
    if (!sheet) return;
    this.setData({ sheet: Object.assign({}, sheet, { reason: e.currentTarget.dataset.value }) });
  },

  onSheetTipTap(e) {
    const sheet = this.data.sheet;
    if (!sheet) return;
    this.setData({ sheet: Object.assign({}, sheet, { selectedCents: Number(e.currentTarget.dataset.cents) }) });
  },

  onSheetSubmit() {
    const sheet = this.data.sheet;
    if (!sheet) return;
    let res;
    if (sheet.mode === 'reject') {
      res = actions.applyMerchantAction(sheet.orderId, shared.ACTIONS.MERCHANT_REJECT, { reason: sheet.reason });
      if (res.ok) this.toast(`已拒单并全额退款（演示）`);
    } else if (sheet.mode === 'tip') {
      res = actions.applyMerchantAction(sheet.orderId, shared.ACTIONS.MERCHANT_ADD_RIDER_TIP, { amountCents: sheet.selectedCents });
      if (res.ok) this.toast(`已追加配送费 ${shared.formatCents(sheet.selectedCents)}（演示）`);
    }
    if (res && !res.ok) {
      this.toast(res.message || '操作失败');
      return;
    }
    if (res && res.ok) this.setSheet(null);
    this.refresh();
  },
});
