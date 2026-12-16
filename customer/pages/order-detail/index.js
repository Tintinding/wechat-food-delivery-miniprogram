const shared = require('../../lib/shared/index');
const store = require('../../lib/store');

const S = shared.ORDER_STATUS;
const D = shared.DELIVERY_STATUS;

function buildStatusDesc(order) {
  if (order.status === S.PENDING_PAY) return '订单待支付，超时将自动取消';
  if (order.status === S.PENDING_ACCEPT) return '已支付成功，等待商家接单';
  if (order.status === S.PREPARING) {
    if (order.cancelRequest) return '已申请取消，等待商家审核';
    if (order.cancelRejected) return '商家已拒绝取消申请，订单继续制作';
    return '商家已接单，正在制作中';
  }
  if (order.status === S.READY) {
    if (order.cancelRequest) return '已申请取消，等待商家审核';
    const st = order.delivery.status;
    if (st === D.WAITING_RIDER || st === D.DISPATCHING || st === D.NOT_DISPATCHED) return '商家已出餐，正在呼叫骑手';
    if (st === D.RIDER_ACCEPTED) return '商家已出餐，骑手已接单，正在赶往门店';
    if (st === D.RIDER_ARRIVED) return '商家已出餐，骑手已到店取餐';
    return '骑手呼叫已取消，商家会重新呼叫骑手';
  }
  if (order.status === S.DELIVERING) return '骑手已取餐，正在配送中';
  if (order.status === S.COMPLETED) {
    if (shared.isRefunded(order)) return '退款已完成，款项将原路退回';
    if (order.refundRequest) return '退款申请已提交，等待商家审核';
    if (order.refundInfo && order.refundInfo.status === 'REJECTED') return '退款申请未通过，可重新申请或联系商家';
    return '订单已完成，感谢您的光临';
  }
  if (order.status === S.CANCELLED) {
    if (order.cancelInfo && order.cancelInfo.refunded) return '订单已取消，已全额退款';
    return '订单已取消';
  }
  return '';
}

function buildFooterButtons(order) {
  const btns = [{ key: 'contact', label: '联系商家', type: 'ghost' }];
  if (order.status === S.PENDING_ACCEPT) {
    btns.push({ key: 'cancel', label: '取消订单', type: 'ghost' });
  } else if (order.status === S.PREPARING || order.status === S.READY) {
    if (order.cancelRequest) btns.push({ key: 'withdrawCancel', label: '撤回申请', type: 'primary' });
    else if (shared.canCustomerRequestCancel(order)) btns.push({ key: 'requestCancel', label: '申请取消', type: 'ghost' });
  } else if (order.status === S.COMPLETED) {
    if (order.refundRequest) {
      btns.push({ key: 'withdrawRefund', label: '撤回退款申请', type: 'primary' });
    } else if (shared.canCustomerRequestRefund(order)) {
      btns.push({
        key: 'requestRefund',
        label: order.refundInfo && order.refundInfo.status === 'REJECTED' ? '重新申请退款' : '申请退款',
        type: 'primary',
      });
    } else {
      btns.push({ key: 'reorder', label: '再来一单', type: 'primary' });
    }
  } else if (order.status === S.CANCELLED) {
    btns.push({ key: 'reorder', label: '再来一单', type: 'primary' });
  }
  return btns;
}

function buildDemoButtons(order) {
  const list = [];
  if (order.status === S.PENDING_ACCEPT) list.push({ key: 'demo-accept', label: '商家接单' });
  if (order.status === S.PREPARING && !order.cancelRequest) list.push({ key: 'demo-ready', label: '出餐并呼叫骑手' });
  if (order.status === S.READY) {
    const st = order.delivery.status;
    if (st === D.WAITING_RIDER) list.push({ key: 'demo-rider-accept', label: '骑手接单' });
    if (st === D.RIDER_ACCEPTED) list.push({ key: 'demo-rider-arrive', label: '骑手到店' });
    if (st === D.RIDER_ARRIVED) list.push({ key: 'demo-rider-pickup', label: '骑手取餐' });
    if (st === D.FAILED || st === D.CANCELLED) list.push({ key: 'demo-recall', label: '重新呼叫骑手' });
  }
  if (order.status === S.DELIVERING) list.push({ key: 'demo-deliver', label: '骑手送达' });
  if (order.cancelRequest && (order.status === S.PREPARING || order.status === S.READY)) {
    list.push({ key: 'demo-cancel-approve', label: '同意取消并退款' });
    list.push({ key: 'demo-cancel-reject', label: '拒绝取消申请' });
  }
  if (order.refundRequest && order.status === S.COMPLETED) {
    list.push({ key: 'demo-refund-approve', label: '同意退款' });
    list.push({ key: 'demo-refund-reject', label: '拒绝退款' });
  }
  return list;
}

Page({
  data: {
    loaded: false,
    from: 'orders',
    vm: null,
    sheet: null,
    toastText: '',
  },

  onLoad(options) {
    this.orderId = (options && options.id) || '';
    this.from = (options && options.from) || 'orders';
    this.setData({ from: this.from });
  },

  onShow() {
    this.reload();
  },

  onUnload() {
    if (this._toastTimer) clearTimeout(this._toastTimer);
  },

  reload() {
    const order = store.getOrder(this.orderId);
    if (!order) {
      this.setData({ loaded: true, vm: null });
      return;
    }
    this.setData({ loaded: true, vm: this.buildVm(order) });
  },

  buildVm(order) {
    const db = store.load();
    const now = Date.now();
    const main = shared.getMainTag(order);
    const subTags = shared.getSubTags(order, { side: 'customer' });
    const a = order.amounts;
    const d = order.delivery || {};
    const rider = d.rider || null;
    const riderAssigned = shared.isRiderAssigned(order);
    const isRefunded = shared.isRefunded(order);

    const amounts = {
      goodsText: shared.formatCents(a.goodsCents),
      packText: shared.formatCents(a.packFeeCents),
      deliveryText: shared.formatCents(a.deliveryFeeCents),
      baseText: shared.formatCents(a.deliveryBaseCents),
      ruleText: a.ruleSurchargeCents > 0 ? shared.formatCents(a.ruleSurchargeCents) : '',
      heavyText: a.heavyAddCents > 0 ? shared.formatCents(a.heavyAddCents) : '',
      totalText: shared.formatCents(a.totalCents),
    };

    const addr = order.address || {};
    const cancelView = shared.getCancelView(order);

    let refundView = null;
    if (order.refundRequest) {
      refundView = {
        status: 'pending',
        title: '退款申请 · 待审核',
        reason: order.refundRequest.reason,
        note: order.refundRequest.note || '',
        amountText: shared.formatCents(order.refundRequest.amountCents),
        timeText: shared.formatDateTime(order.refundRequest.requestedAt),
      };
    } else if (order.refundInfo) {
      const approved = order.refundInfo.status === 'APPROVED';
      refundView = {
        status: approved ? 'approved' : 'rejected',
        title: approved ? '退款结果 · 已退款' : '退款结果 · 未通过',
        reason: order.refundInfo.reason,
        note: order.refundInfo.note || '',
        rejectReason: order.refundInfo.rejectReason || '',
        amountText: shared.formatCents(order.refundInfo.amountCents),
        timeText: shared.formatDateTime(order.refundInfo.processedAt),
      };
    }

    return {
      id: order.id,
      no: order.no,
      status: order.status,
      statusEmoji: { PENDING_PAY: '⏳', PENDING_ACCEPT: '🔔', PREPARING: '🍳', READY: '🥡', DELIVERING: '🛵', COMPLETED: '✅', CANCELLED: '🚫' }[order.status] || '🧾',
      mainTag: main,
      subTags,
      statusDesc: buildStatusDesc(order),
      progress: shared.getProgressSteps(order),
      items: (order.items || []).map((it, idx) => ({
        key: `${it.productId}-${idx}`,
        name: it.name,
        specText: it.specText || '',
        qty: it.qty,
        image: it.image || '',
        lineTotalText: shared.centsToYuanText(it.unitPriceCents * it.qty),
      })),
      amounts,
      address: {
        name: addr.name || '',
        phoneText: shared.maskPhone(addr.phone),
        line: [addr.area, addr.detail].filter(Boolean).join(' · '),
        distText: addr.distKm !== undefined ? shared.formatNumber(addr.distKm) + ' km' : '',
      },
      remark: order.remark || '',
      createdText: shared.formatDateTime(order.createdAt),
      cancelView,
      cancelRequest: order.cancelRequest
        ? {
            reason: order.cancelRequest.reason,
            note: order.cancelRequest.note || '',
            timeText: shared.formatDateTime(order.cancelRequest.requestedAt),
          }
        : null,
      cancelRejected: order.cancelRejected
        ? { reason: order.cancelRejected.reason, timeText: shared.formatDateTime(order.cancelRejected.rejectedAt) }
        : null,
      refundView,
      isRefunded,
      showRiderCard: order.status === S.READY || order.status === S.DELIVERING || order.status === S.COMPLETED,
      riderAssigned,
      rider: rider ? { name: rider.name || '骑手', phone: rider.phone || '' } : null,
      riderStatusText: shared.riderStatusText(order),
      riderTipText: d.riderTipCents > 0 ? shared.formatCents(d.riderTipCents) : '',
      footerButtons: buildFooterButtons(order),
      demoButtons: buildDemoButtons(order),
      shopPhone: (db.shop.phone || '').replace(/[^\d]/g, ''),
      shopName: db.shop.name,
      waitBadge: shared.getWaitBadge(order, db.shop, now),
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

  applyOrderAction(type, payload, successMsg) {
    const db = store.load();
    const order = store.getOrder(this.orderId);
    if (!order) return false;
    const res = shared.applyAction(order, type, payload || {}, {
      at: Date.now(),
      tipCapCents: shared.yuanToCents(db.shop.tipCap),
    });
    if (!res.ok) {
      this.toast(res.message || '操作失败');
      return false;
    }
    store.replaceOrder(res.order);
    this.reload();
    if (successMsg) this.toast(successMsg);
    return true;
  },

  /* ---------------- 底部操作 ---------------- */

  onFooterAction(e) {
    const key = e.currentTarget.dataset.key;
    const order = store.getOrder(this.orderId);
    if (!order) return;
    if (key === 'contact') {
      this.onContactMerchant();
    } else if (key === 'cancel') {
      this.openSheet('cancel', '取消订单', '确认取消', shared.CANCEL_REASONS);
    } else if (key === 'requestCancel') {
      this.openSheet('request-cancel', '申请取消', '提交取消申请', shared.CANCEL_REASONS);
    } else if (key === 'requestRefund') {
      this.openSheet('refund', '申请退款', '提交退款申请', shared.REFUND_REASONS);
    } else if (key === 'withdrawCancel') {
      this.confirmWithdraw('withdraw-cancel');
    } else if (key === 'withdrawRefund') {
      this.confirmWithdraw('withdraw-refund');
    } else if (key === 'reorder') {
      this.onReorder();
    }
  },

  openSheet(mode, title, submitLabel, reasons) {
    this.setData({
      sheet: { mode, title, submitLabel, reasons, reason: reasons[0], note: '' },
    });
  },

  onCloseSheet() {
    this.setData({ sheet: null });
  },

  onSheetReasonTap(e) {
    const sheet = this.data.sheet;
    if (!sheet) return;
    this.setData({ sheet: Object.assign({}, sheet, { reason: e.currentTarget.dataset.value }) });
  },

  onSheetNoteInput(e) {
    const sheet = this.data.sheet;
    if (!sheet) return;
    this.setData({ sheet: Object.assign({}, sheet, { note: e.detail.value || '' }) });
  },

  onSheetSubmit() {
    const sheet = this.data.sheet;
    if (!sheet) return;
    let ok = false;
    if (sheet.mode === 'cancel') {
      ok = this.applyOrderAction(shared.ACTIONS.CUSTOMER_CANCEL, { reason: sheet.reason }, '订单已取消，已全额退款（演示）');
    } else if (sheet.mode === 'request-cancel') {
      ok = this.applyOrderAction(shared.ACTIONS.CUSTOMER_REQUEST_CANCEL, { reason: sheet.reason, note: sheet.note }, '已提交取消申请，等待商家审核');
    } else if (sheet.mode === 'refund') {
      ok = this.applyOrderAction(shared.ACTIONS.CUSTOMER_REQUEST_REFUND, { reason: sheet.reason, note: sheet.note }, '已提交退款申请，等待商家审核');
    }
    this.setData({ sheet: null });
    return ok;
  },

  confirmWithdraw(kind) {
    wx.showModal({
      title: kind === 'withdraw-cancel' ? '撤回取消申请' : '撤回退款申请',
      content: kind === 'withdraw-cancel' ? '撤回后订单继续按原状态处理，确定撤回吗？' : '撤回后商家将不再审核这笔退款申请，确定撤回吗？',
      confirmText: '撤回',
      success: (res) => {
        if (!res.confirm) return;
        if (kind === 'withdraw-cancel') {
          this.applyOrderAction(shared.ACTIONS.CUSTOMER_WITHDRAW_CANCEL, {}, '已撤回取消申请');
        } else {
          this.applyOrderAction(shared.ACTIONS.CUSTOMER_WITHDRAW_REFUND, {}, '已撤回退款申请');
        }
      },
    });
  },

  onContactMerchant() {
    const vm = this.data.vm;
    if (!vm) return;
    if (!wx.makePhoneCall) {
      this.toast('当前环境不支持拨号');
      return;
    }
    wx.makePhoneCall({
      phoneNumber: vm.shopPhone,
      fail: () => {
        this.toast(`演示环境：模拟联系商家 ${vm.shopName}`);
      },
    });
  },

  onCallRider() {
    const vm = this.data.vm;
    if (!vm || !vm.rider) return;
    this.toast(`演示环境：模拟联系骑手 ${vm.rider.name} ${vm.rider.phone}`);
  },

  onReorder() {
    const res = store.reorderToCart(this.orderId);
    if (!res.ok) {
      this.toast(res.reason === 'NOT_FOUND' ? '订单不存在' : '订单内商品已售罄，无法再来一单');
      return;
    }
    if (res.skipped > 0) this.toast('部分商品已售罄，已加入其余商品');
    wx.switchTab({ url: '/pages/home/index' });
  },

  /* ---------------- 演示操作（本地模式模拟商家 / 骑手） ---------------- */

  onDemoAction(e) {
    const key = e.currentTarget.dataset.key;
    const rider = { name: '张师傅', phone: '138****6671' };
    const plan = {
      'demo-accept': { steps: [[shared.ACTIONS.MERCHANT_ACCEPT, {}]], msg: '商家已接单（演示）' },
      'demo-ready': {
        steps: [
          [shared.ACTIONS.MERCHANT_READY, {}],
          [shared.ACTIONS.DELIVERY_DISPATCH_SUCCESS, {}],
        ],
        msg: '商家已出餐，已自动呼叫骑手（演示）',
      },
      'demo-rider-accept': { steps: [[shared.ACTIONS.RIDER_ACCEPT, { rider }]], msg: '骑手已接单（演示）' },
      'demo-rider-arrive': { steps: [[shared.ACTIONS.RIDER_ARRIVE, {}]], msg: '骑手已到店（演示）' },
      'demo-rider-pickup': { steps: [[shared.ACTIONS.RIDER_PICKUP, {}]], msg: '骑手已取餐，开始配送（演示）' },
      'demo-deliver': { steps: [[shared.ACTIONS.RIDER_DELIVER, {}]], msg: '订单已送达（演示）' },
      'demo-recall': {
        steps: [
          [shared.ACTIONS.MERCHANT_RECALL_RIDER, {}],
          [shared.ACTIONS.DELIVERY_DISPATCH_SUCCESS, {}],
        ],
        msg: '已重新呼叫骑手（演示）',
      },
      'demo-cancel-approve': { steps: [[shared.ACTIONS.MERCHANT_APPROVE_CANCEL, {}]], msg: '商家已同意取消并退款（演示）' },
      'demo-cancel-reject': { steps: [[shared.ACTIONS.MERCHANT_REJECT_CANCEL, {}]], msg: '商家已拒绝取消申请（演示）' },
      'demo-refund-approve': { steps: [[shared.ACTIONS.MERCHANT_APPROVE_REFUND, {}]], msg: '商家已同意退款（演示）' },
      'demo-refund-reject': {
        steps: [[shared.ACTIONS.MERCHANT_REJECT_REFUND, { rejectReason: '已核对出餐记录，不符合退款条件' }]],
        msg: '商家已拒绝退款申请（演示）',
      },
    }[key];
    if (!plan) return;

    const db = store.load();
    let order = store.getOrder(this.orderId);
    if (!order) return;
    let at = Date.now();
    for (let i = 0; i < plan.steps.length; i++) {
      const step = plan.steps[i];
      const res = shared.applyAction(order, step[0], step[1], { at: at + i, tipCapCents: shared.yuanToCents(db.shop.tipCap) });
      if (!res.ok) {
        this.toast(res.message || '演示操作失败');
        return;
      }
      order = res.order;
    }
    store.replaceOrder(order);
    this.reload();
    this.toast(plan.msg);
  },

  goBackToOrders() {
    wx.switchTab({ url: '/pages/orders/index' });
  },
});
