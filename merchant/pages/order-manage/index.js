const shared = require('../../lib/shared/index');
const store = require('../../lib/store');
const actions = require('../../lib/order-actions');

/**
 * 商家端「订单管理」：合并原「订单管理」与「售后处理」两个页面为单一入口
 *  - 售后处理（主区 1）：待处理 / 已处理 / 全部，可直接同意 / 拒绝
 *  - 订单归档（主区 2）：已完成 / 已取消·已退款，查看详情
 * 首次进入默认：有待处理售后看售后处理，否则看订单归档；支持 onLoad({ view: 'aftersale' | 'archive' }) 指定。
 */
Page({
  data: {
    mainTab: 'aftersale',
    mainTabs: [],
    saleTab: 'pending',
    saleTabs: [],
    archiveTab: 'completed',
    archiveTabs: [],
    saleList: [],
    archiveList: [],
    pendingCount: 0,
    emptyTitle: '',
    emptyDesc: '',
    emptyIcon: '🛟',
    toastText: '',
  },

  onLoad(options) {
    const view = options && options.view;
    if (view === 'aftersale' || view === 'archive') {
      this._mainInited = true;
      this.setData({ mainTab: view });
    }
  },

  onShow() {
    this.refresh();
  },

  onUnload() {
    if (this._toastTimer) clearTimeout(this._toastTimer);
  },

  onMainTabTap(e) {
    const key = e.currentTarget.dataset.key;
    if (!key || key === this.data.mainTab) return;
    this._mainInited = true;
    this.setData({ mainTab: key });
    this.refresh();
  },

  onSaleTabTap(e) {
    const key = e.currentTarget.dataset.key;
    if (!key || key === this.data.saleTab) return;
    this.setData({ saleTab: key });
    this.refresh();
  },

  onArchiveTabTap(e) {
    const key = e.currentTarget.dataset.key;
    if (!key || key === this.data.archiveTab) return;
    this.setData({ archiveTab: key });
    this.refresh();
  },

  /* ---------------- 售后卡片 ---------------- */

  decorateSale(it) {
    const pending = it.status === 'pending';
    return {
      key: it.key,
      orderId: it.orderId,
      orderNo: it.orderNo,
      type: it.type,
      typeLabel: it.typeLabel,
      status: it.status,
      statusLabel: it.statusLabel,
      statusTone: pending ? 'red' : it.status === 'approved' ? 'green' : 'gray',
      isPending: pending,
      customerName: it.customerName,
      reason: it.reason,
      note: it.note,
      amountLabel: it.type === 'refund' ? '申请退款' : '订单金额',
      amountText: shared.formatCents(it.amountCents),
      timeLabel: pending ? '提交时间' : '处理时间',
      timeText: it.timeText,
      orderMainTag: shared.getMainTag(it.order),
    };
  },

  /* ---------------- 归档卡片 ---------------- */

  toArchiveCard(o, now) {
    const main = shared.getMainTag(o);
    const portions = (o.items || []).reduce((n, it) => n + it.qty, 0);
    let noteText = '';
    if (o.status === shared.ORDER_STATUS.CANCELLED && o.cancelInfo) {
      const view = shared.getCancelView(o);
      noteText = `${view.byText}：${view.reason}（${view.refundText}）`;
    } else if (o.refundInfo && o.refundInfo.status === 'APPROVED') {
      noteText = `已退款 ${shared.formatCents(o.refundInfo.amountCents)}：${o.refundInfo.reason}`;
    } else if (o.refundInfo && o.refundInfo.status === 'REJECTED') {
      noteText = `退款被拒：${o.refundInfo.reason}`;
    } else if (o.refundRequest) {
      noteText = `退款申请待审核：${o.refundRequest.reason}`;
    }
    return {
      id: o.id,
      no: o.no,
      status: o.status,
      timeText: shared.formatTimeSmart(o.createdAt, now),
      mainTag: main,
      subTags: shared.getSubTags(o, { side: 'merchant' }),
      customerName: (o.customer && o.customer.name) || (o.address && o.address.name) || '顾客',
      thumb: o.items && o.items[0] ? o.items[0].image : '',
      itemSummary: (o.items || [])
        .map((it) => `${it.name}${it.specText ? '（' + it.specText + '）' : ''} ×${it.qty}`)
        .join('、'),
      countText: `共 ${portions} 份`,
      totalText: shared.formatCents(o.amounts.totalCents),
      noteText,
    };
  },

  refresh() {
    const db = store.load();
    const now = Date.now();
    const buckets = shared.countBuckets(db.orders);
    const saleItems = shared.getAfterSaleItems(db.orders).map((it) => this.decorateSale(it));
    const pendingCount = saleItems.filter((i) => i.isPending).length;
    const doneCount = saleItems.length - pendingCount;

    // 首次进入自动选主区；之后保持用户当前选择
    let mainTab = this.data.mainTab;
    if (!this._mainInited) {
      mainTab = pendingCount > 0 ? 'aftersale' : 'archive';
      this._mainInited = true;
    }

    const saleTab = this.data.saleTab;
    const archiveTab = this.data.archiveTab;
    const saleList = shared.filterAfterSaleTab(saleItems, saleTab);
    const archiveTarget = archiveTab === 'completed' ? 'done' : 'closed';
    const archiveList = db.orders
      .filter((o) => shared.orderListBucket(o) === archiveTarget)
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
      .map((o) => this.toArchiveCard(o, now));

    let emptyTitle;
    let emptyDesc;
    let emptyIcon;
    if (mainTab === 'aftersale') {
      emptyIcon = '🛟';
      emptyTitle = saleTab === 'pending' ? '暂无待处理售后' : saleTab === 'done' ? '暂无已处理售后' : '暂无售后记录';
      emptyDesc = '顾客在制作中 / 已出餐申请取消，或在已完成订单申请退款后，会出现在这里等待审核。';
    } else {
      emptyIcon = '📦';
      emptyTitle = archiveTab === 'completed' ? '暂无已完成订单' : '暂无已取消或已退款订单';
      emptyDesc = '订单送达后进入「已完成」；顾客申请取消并同意、或已完成订单同意退款后，归档到「已取消·已退款」。';
    }

    this.setData({
      mainTab,
      mainTabs: [
        { key: 'aftersale', label: '售后处理', count: saleItems.length, badge: pendingCount },
        { key: 'archive', label: '订单归档', count: buckets.done + buckets.closed, badge: 0 },
      ],
      saleTab,
      saleTabs: [
        { key: 'pending', label: '待处理', count: pendingCount },
        { key: 'done', label: '已处理', count: doneCount },
        { key: 'all', label: '全部', count: saleItems.length },
      ],
      archiveTab,
      archiveTabs: [
        { key: 'completed', label: '已完成', count: buckets.done },
        { key: 'closed', label: '已取消·已退款', count: buckets.closed },
      ],
      saleList,
      archiveList,
      pendingCount,
      emptyTitle,
      emptyDesc,
      emptyIcon,
    });
  },

  toast(text) {
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this.setData({ toastText: text });
    this._toastTimer = setTimeout(() => {
      this.setData({ toastText: '' });
    }, 1900);
  },

  /* ---------------- 交互 ---------------- */

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/order-detail/index?id=${id}&from=order-manage` });
  },

  onReject(e) {
    const d = e.currentTarget.dataset;
    const order = store.getOrder(d.id);
    if (!order) return;
    let res;
    if (d.type === 'cancel') {
      res = actions.applyMerchantAction(d.id, shared.ACTIONS.MERCHANT_REJECT_CANCEL, {});
    } else {
      res = actions.applyMerchantAction(d.id, shared.ACTIONS.MERCHANT_REJECT_REFUND, { rejectReason: '已核对出餐记录，不符合退款条件' });
    }
    if (!res.ok) {
      this.toast(res.message || '操作失败');
      return;
    }
    this.toast(d.type === 'cancel' ? '已拒绝取消申请，订单继续处理' : '已拒绝退款申请');
    this.refresh();
  },

  onApprove(e) {
    const d = e.currentTarget.dataset;
    const isCancel = d.type === 'cancel';
    const amountText = d.amount;
    wx.showModal({
      title: isCancel ? '同意取消并退款' : '同意退款',
      content: isCancel
        ? `同意后订单取消并全额退款 ${amountText}（骑手未取餐时同步取消呼叫，演示环境直接标记已退款）。确定同意吗？`
        : `同意后原路退回 ${amountText}（演示环境直接标记已退款），订单移入「已取消·已退款」。确定同意吗？`,
      confirmText: isCancel ? '同意取消' : '同意退款',
      success: (res) => {
        if (!res.confirm) return;
        const r = actions.applyMerchantAction(d.id, isCancel ? shared.ACTIONS.MERCHANT_APPROVE_CANCEL : shared.ACTIONS.MERCHANT_APPROVE_REFUND, {});
        if (!r.ok) {
          this.toast(r.message || '操作失败');
          return;
        }
        this.toast(isCancel ? '已同意取消并全额退款（演示）' : '已同意退款（演示）');
        this.refresh();
      },
    });
  },

  goBack() {
    wx.navigateBack({ fail() {} });
  },
});
