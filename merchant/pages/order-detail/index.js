const shared = require('../../lib/shared/index');
const store = require('../../lib/store');
const actions = require('../../lib/order-actions');

const S = shared.ORDER_STATUS;
const D = shared.DELIVERY_STATUS;

function buildStatusDesc(order) {
  if (order.status === S.PENDING_ACCEPT) return '新订单待接单，请尽快接单或拒单';
  if (order.status === S.PREPARING) {
    if (order.cancelRequest) return '顾客申请取消，请先处理取消申请';
    if (order.cancelRejected) return '已拒绝顾客的取消申请，订单继续制作';
    return '制作中，做好后点「出餐完成」将自动呼叫骑手';
  }
  if (order.status === S.READY) {
    if (order.cancelRequest) return '顾客申请取消，请先处理取消申请';
    const st = order.delivery.status;
    if (st === D.WAITING_RIDER) return '已出餐，等待骑手接单（可追加配送费，超时可取消呼叫后重新呼叫）';
    if (st === D.DISPATCHING) return '已出餐，正在呼叫骑手';
    if (st === D.RIDER_ACCEPTED) return '已出餐，骑手已接单，正在赶往门店';
    if (st === D.RIDER_ARRIVED) return '已出餐，骑手已到店，等待取餐';
    return '骑手呼叫已取消，可重新呼叫骑手，或在骑手取餐前主动退单';
  }
  if (order.status === S.DELIVERING) return '骑手已取餐，配送中（配送中不可退单）';
  if (order.status === S.COMPLETED) {
    if (order.refundRequest) return '顾客申请退款，请审核';
    if (shared.isRefunded(order)) return '订单已完成，已同意退款';
    if (order.refundInfo && order.refundInfo.status === 'REJECTED') return '订单已完成，已拒绝退款申请';
    return '订单已完成';
  }
  if (order.status === S.CANCELLED) {
    if (order.cancelInfo && order.cancelInfo.by === 'merchant') return '商家已取消订单并全额退款';
    if (order.cancelInfo && order.cancelInfo.by === 'customer') return '已同意顾客取消申请，订单取消并全额退款';
    return '订单已取消';
  }
  return '';
}

function buildFooterButtons(order) {
  if (order.status === S.PENDING_ACCEPT) {
    return [
      { key: 'reject', label: '拒单', type: 'ghost' },
      { key: 'accept', label: '接单', type: 'primary' },
    ];
  }
  if (order.status === S.PREPARING) {
    if (order.cancelRequest) {
      return [
        { key: 'rejectCancel', label: '拒绝申请', type: 'ghost' },
        { key: 'approveCancel', label: '同意取消并退款', type: 'primary' },
      ];
    }
    return [
      { key: 'cancel', label: '取消订单', type: 'ghost' },
      { key: 'ready', label: '出餐完成', type: 'primary' },
    ];
  }
  if (order.status === S.READY) {
    if (order.cancelRequest) {
      return [
        { key: 'rejectCancel', label: '拒绝申请', type: 'ghost' },
        { key: 'approveCancel', label: '同意取消并退款', type: 'primary' },
      ];
    }
    const st = order.delivery.status;
    if (st === D.FAILED || st === D.CANCELLED) {
      return [
        { key: 'cancel', label: '取消订单', type: 'ghost' },
        { key: 'recall', label: '重新呼叫骑手', type: 'primary' },
      ];
    }
    if (st === D.WAITING_RIDER) {
      return [
        { key: 'cancel', label: '取消订单', type: 'ghost' },
        { key: 'addTip', label: '追加配送费', type: 'primary' },
      ];
    }
    return [{ key: 'cancel', label: '取消订单', type: 'ghost' }];
  }
  if (order.status === S.COMPLETED && order.refundRequest) {
    return [
      { key: 'rejectRefund', label: '拒绝退款', type: 'ghost' },
      { key: 'approveRefund', label: '同意退款', type: 'primary' },
    ];
  }
  return [];
}

function buildDemoButtons(order) {
  const list = [];
  const st = order.delivery && order.delivery.status;
  if (order.status === S.READY) {
    if (st === D.DISPATCHING || st === D.NOT_DISPATCHED) list.push({ key: 'demo-dispatch', label: '发单成功（演示）' });
    if (st === D.WAITING_RIDER) list.push({ key: 'demo-rider-accept', label: '骑手接单' });
    if (st === D.RIDER_ACCEPTED) list.push({ key: 'demo-rider-arrive', label: '骑手到店' });
    if (st === D.RIDER_ARRIVED) list.push({ key: 'demo-rider-pickup', label: '骑手取餐' });
  }
  if (order.status === S.DELIVERING) list.push({ key: 'demo-rider-deliver', label: '骑手送达' });
  return list;
}

Page({
  data: {
    loaded: false,
    vm: null,
    sheet: null,
    toastText: '',
  },

  onLoad(options) {
    this.orderId = (options && options.id) || '';
    this.from = (options && options.from) || 'orders';
  },

  onShow() {
    this.reload();
  },

  onUnload() {
    if (this._toastTimer) clearTimeout(this._toastTimer);
  },

  reload() {
    const db = store.load();
    const order = store.getOrder(this.orderId);
    if (!order) {
      this.setData({ loaded: true, vm: null });
      return;
    }
    this.setData({ loaded: true, vm: this.buildVm(order, db) });
  },

  buildVm(order, db) {
    const now = Date.now();
    const main = shared.getMainTag(order);
    const subTags = shared.getSubTags(order, { side: 'merchant' });
    const a = order.amounts;
    const d = order.delivery || {};
    const rider = d.rider || null;
    const riderAssigned = shared.isRiderAssigned(order);
    const cust = order.customer || {};
    const addr = order.address || {};

    const timeline = [
      { label: '下单时间', value: order.createdAt ? shared.formatDateTime(order.createdAt) : '—', done: true },
      { label: '支付时间', value: order.paidAt ? shared.formatDateTime(order.paidAt) : '—', done: !!order.paidAt },
      { label: '接单时间', value: order.acceptedAt ? shared.formatDateTime(order.acceptedAt) : '—', done: !!order.acceptedAt },
      { label: '出餐时间', value: order.readyAt ? shared.formatDateTime(order.readyAt) : '—', done: !!order.readyAt },
      { label: '送达时间', value: order.completedAt ? shared.formatDateTime(order.completedAt) : '—', done: !!order.completedAt },
    ];
    if (order.cancelledAt) timeline.push({ label: '取消时间', value: shared.formatDateTime(order.cancelledAt), done: true, danger: true });

    let refundView = null;
    if (order.refundRequest) {
      refundView = {
        status: 'pending',
        title: '顾客申请退款',
        reason: order.refundRequest.reason,
        note: order.refundRequest.note || '',
        amountText: shared.formatCents(order.refundRequest.amountCents),
        timeText: shared.formatDateTime(order.refundRequest.requestedAt),
      };
    } else if (order.refundInfo) {
      const approved = order.refundInfo.status === 'APPROVED';
      refundView = {
        status: approved ? 'approved' : 'rejected',
        title: approved ? '退款处理结果 · 已同意退款' : '退款处理结果 · 已拒绝',
        reason: order.refundInfo.reason,
        note: order.refundInfo.note || '',
        rejectReason: order.refundInfo.rejectReason || '',
        amountText: shared.formatCents(order.refundInfo.amountCents),
        timeText: shared.formatDateTime(order.refundInfo.processedAt),
      };
    }

    const canceled = order.status === S.CANCELLED;
    const showDelivery = order.status === S.READY || order.status === S.DELIVERING || order.status === S.COMPLETED || (canceled && d.dadaNo);

    return {
      id: order.id,
      no: order.no,
      status: order.status,
      statusEmoji: { PENDING_PAY: '⏳', PENDING_ACCEPT: '🔔', PREPARING: '🍳', READY: '🥡', DELIVERING: '🛵', COMPLETED: '✅', CANCELLED: '🚫' }[order.status] || '🧾',
      mainTag: main,
      subTags,
      totalText: shared.formatCents(order.amounts.totalCents),
      statusDesc: buildStatusDesc(order),
      waitBadge: shared.getWaitBadge(order, db.shop, now),
      timeline,
      customer: {
        name: cust.name || addr.name || '顾客',
        phone: cust.phone || addr.phone || '',
        phoneText: shared.maskPhone(cust.phone || addr.phone || ''),
        addressLine: [addr.area, addr.detail].filter(Boolean).join(' · '),
        distText: addr.distKm !== undefined ? shared.formatNumber(addr.distKm) + ' km' : '',
        createdAtText: order.createdAt ? shared.formatDateTime(order.createdAt) : '',
      },
      items: (order.items || []).map((it, idx) => ({
        key: `${it.productId}-${idx}`,
        name: it.name,
        specText: it.specText || '',
        qty: it.qty,
        image: it.image || '',
        lineTotalText: shared.centsToYuanText(it.unitPriceCents * it.qty),
      })),
      amountRows: {
        goodsText: shared.formatCents(a.goodsCents),
        packText: shared.formatCents(a.packFeeCents),
        deliveryText: shared.formatCents(a.deliveryFeeCents),
        baseText: shared.formatCents(a.deliveryBaseCents),
        ruleText: a.ruleSurchargeCents > 0 ? shared.formatCents(a.ruleSurchargeCents) : '',
        heavyText: a.heavyAddCents > 0 ? shared.formatCents(a.heavyAddCents) : '',
        totalText: shared.formatCents(a.totalCents),
        tipText: d.riderTipCents > 0 ? shared.formatCents(d.riderTipCents) : '',
      },
      remark: order.remark || '',
      showDelivery,
      delivery: {
        riderStatusText: shared.riderStatusText(order),
        riderAssigned,
        rider: rider ? { name: rider.name || '骑手', phone: rider.phone || '' } : null,
        dadaNo: d.dadaNo || '',
        tipLog: (d.tipLog || []).map((l, i) => ({ key: `tip-${i}`, text: `${shared.formatCents(l.amountCents)} · ${shared.formatClock(l.at)}` })),
      },
      cancelView: shared.getCancelView(order),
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
      footerButtons: buildFooterButtons(order),
      demoButtons: buildDemoButtons(order),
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

  apply(type, payload, successMsg) {
    const res = actions.applyMerchantAction(this.orderId, type, payload || {});
    if (!res.ok) {
      this.toast(res.message || '操作失败');
      return false;
    }
    this.reload();
    if (successMsg) this.toast(successMsg);
    return true;
  },

  /* ---------------- 底部操作 ---------------- */
  onFooterAction(e) {
    const key = e.currentTarget.dataset.key;
    const vm = this.data.vm;
    if (!vm) return;

    if (key === 'reject') {
      this.openReasonSheet('reject-order', '拒单（取消并全额退款）', '确认拒单');
    } else if (key === 'accept') {
      this.apply(shared.ACTIONS.MERCHANT_ACCEPT, {}, '已接单，开始制作');
    } else if (key === 'ready') {
      const res = actions.readyAndDispatch(this.orderId);
      if (!res.ok) {
        this.toast(res.message || '出餐失败');
        return;
      }
      this.reload();
      this.toast('已出餐，已自动呼叫骑手，等待接单');
    } else if (key === 'recall') {
      const res = actions.recallAndDispatch(this.orderId);
      if (!res.ok) {
        this.toast(res.message || '重新呼叫失败');
        return;
      }
      this.reload();
      this.toast('已重新呼叫骑手，等待接单');
    } else if (key === 'cancel') {
      this.openReasonSheet('cancel-order', '取消订单（主动退单）', '确认取消并退款');
    } else if (key === 'addTip') {
      this.openTipSheet();
    } else if (key === 'rejectCancel') {
      wx.showModal({
        title: '拒绝取消申请',
        content: '拒绝后订单继续按原状态处理，顾客端会看到拒绝提示。确定拒绝吗？',
        confirmText: '拒绝申请',
        success: (res) => {
          if (res.confirm) this.apply(shared.ACTIONS.MERCHANT_REJECT_CANCEL, {}, '已拒绝取消申请，订单继续处理');
        },
      });
    } else if (key === 'approveCancel') {
      wx.showModal({
        title: '同意取消并退款',
        content: `同意后订单将取消并全额退款 ${vm.totalText}（演示环境直接标记已退款）。确定同意吗？`,
        confirmText: '同意取消',
        success: (res) => {
          if (res.confirm) this.apply(shared.ACTIONS.MERCHANT_APPROVE_CANCEL, {}, '已同意取消并全额退款（演示）');
        },
      });
    } else if (key === 'approveRefund') {
      wx.showModal({
        title: '同意退款',
        content: '同意后按申请金额原路退回（演示环境直接标记已退款），订单移入「已取消·已退款」。确定同意吗？',
        confirmText: '同意退款',
        success: (res) => {
          if (res.confirm) this.apply(shared.ACTIONS.MERCHANT_APPROVE_REFUND, {}, '已同意退款（演示）');
        },
      });
    } else if (key === 'rejectRefund') {
      wx.showModal({
        title: '拒绝退款',
        content: '拒绝后顾客可重新申请退款或联系商家协商。确定拒绝吗？',
        confirmText: '拒绝退款',
        success: (res) => {
          if (res.confirm) this.apply(shared.ACTIONS.MERCHANT_REJECT_REFUND, { rejectReason: '已核对出餐记录，不符合退款条件' }, '已拒绝退款申请');
        },
      });
    }
  },

  openReasonSheet(mode, title, submitLabel) {
    this.setData({
      sheet: {
        mode,
        title,
        submitLabel,
        reasons: shared.MERCHANT_CANCEL_REASONS,
        reason: shared.MERCHANT_CANCEL_REASONS[0],
      },
    });
  },

  openTipSheet() {
    const db = store.load();
    const order = store.getOrder(this.orderId);
    if (!order) return;
    const capCents = shared.yuanToCents(db.shop.tipCap);
    const current = (order.delivery && order.delivery.riderTipCents) || 0;
    this.setData({
      sheet: {
        mode: 'tip',
        title: '追加配送费',
        submitLabel: '确认追加',
        tipOptions: shared.RIDER_TIP_OPTIONS_YUAN.map((y) => ({ cents: shared.yuanToCents(y), label: `¥${y}` })),
        selectedCents: shared.yuanToCents(1),
        currentTipText: shared.formatCents(current),
        remainingText: shared.formatCents(Math.max(0, capCents - current)),
      },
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

  onSheetTipTap(e) {
    const sheet = this.data.sheet;
    if (!sheet) return;
    this.setData({ sheet: Object.assign({}, sheet, { selectedCents: Number(e.currentTarget.dataset.cents) }) });
  },

  onSheetSubmit() {
    const sheet = this.data.sheet;
    if (!sheet) return;
    let res;
    if (sheet.mode === 'reject-order') {
      res = this.apply(shared.ACTIONS.MERCHANT_REJECT, { reason: sheet.reason }, '已拒单并全额退款（演示）');
    } else if (sheet.mode === 'cancel-order') {
      const vm = this.data.vm;
      const riderActive = vm && vm.delivery.riderAssigned;
      res = this.apply(
        shared.ACTIONS.MERCHANT_CANCEL,
        { reason: sheet.reason },
        riderActive ? '已取消订单并同步取消骑手呼叫（演示）' : '已取消订单并全额退款（演示）'
      );
    } else if (sheet.mode === 'tip') {
      res = this.apply(shared.ACTIONS.MERCHANT_ADD_RIDER_TIP, { amountCents: sheet.selectedCents }, `已追加配送费 ${shared.formatCents(sheet.selectedCents)}（演示）`);
    }
    if (res !== false) this.setData({ sheet: null });
  },

  /* ---------------- 联系 ---------------- */
  onCallCustomer() {
    const vm = this.data.vm;
    if (!vm) return;
    const phone = vm.customer.phone;
    const digits = String(phone || '').replace(/[^\d]/g, '');
    const fallback = () => this.toast(`演示环境：模拟联系顾客 ${vm.customer.name} ${phone}`);
    if (!wx.makePhoneCall || digits.length < 7) {
      fallback();
      return;
    }
    wx.makePhoneCall({ phoneNumber: digits, fail: fallback });
  },

  onCallRider() {
    const vm = this.data.vm;
    if (!vm || !vm.delivery.rider) return;
    this.toast(`演示环境：模拟联系骑手 ${vm.delivery.rider.name} ${vm.delivery.rider.phone}`);
  },

  /* ---------------- 演示操作（本地模式模拟骑手） ---------------- */
  onDemoAction(e) {
    const key = e.currentTarget.dataset.key;
    const rider = { name: '张师傅', phone: '138****6671' };
    const map = {
      'demo-dispatch': [shared.ACTIONS.DELIVERY_DISPATCH_SUCCESS, {}, '发单成功，等待骑手接单（演示）'],
      'demo-rider-accept': [shared.ACTIONS.RIDER_ACCEPT, { rider }, '骑手已接单（演示）'],
      'demo-rider-arrive': [shared.ACTIONS.RIDER_ARRIVE, {}, '骑手已到店（演示）'],
      'demo-rider-pickup': [shared.ACTIONS.RIDER_PICKUP, {}, '骑手已取餐，开始配送（演示）'],
      'demo-rider-deliver': [shared.ACTIONS.RIDER_DELIVER, {}, '骑手已送达，订单完成（演示）'],
    }[key];
    if (!map) return;
    this.apply(map[0], map[1], map[2]);
  },

  goBack() {
    wx.navigateBack({
      fail: () => {
        wx.switchTab({ url: '/pages/orders/index' });
      },
    });
  },
});
