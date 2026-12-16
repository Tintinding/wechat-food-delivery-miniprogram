const shared = require('../../lib/shared/index');
const store = require('../../lib/store');

Page({
  data: {
    shopName: '',
    address: null,
    items: [],
    summary: null,
    cartEmpty: false,
    remark: '',
    paySheet: null,
    toastText: '',
  },

  onLoad() {
    this.remark = '';
    this.cart = [];
    this.address = null;
  },

  onShow() {
    this.db = store.load();
    this.cart = store.loadCart();
    this.address = store.getSelectedAddress();
    this.refresh();
  },

  onUnload() {
    if (this._payTimer) clearTimeout(this._payTimer);
    if (this._toastTimer) clearTimeout(this._toastTimer);
  },

  refresh() {
    const db = this.db;
    const shop = db.shop;
    const cart = this.cart || [];
    const address = this.address;

    if (!cart.length) {
      this.quote = null;
      this.setData({ shopName: shop.name, cartEmpty: true, items: [], summary: null, address: null, paySheet: null });
      return;
    }

    const items = cart.map((it) => {
      const p = db.products.find((x) => x.id === it.productId) || {};
      return {
        key: it.key,
        name: it.name,
        specText: it.specText,
        qty: it.qty,
        image: p.image || '',
        bg: p.bg || '#FFF3E8',
        lineTotalText: shared.centsToYuanText(it.unitPriceCents * it.qty),
      };
    });

    const quote = shared.buildCheckoutQuote({
      cartItems: cart,
      shop,
      distanceKm: address ? address.distKm : NaN,
      at: Date.now(),
    });
    this.quote = quote;

    const addrView = address
      ? {
          id: address.id,
          name: address.name,
          phoneText: shared.maskPhone(address.phone),
          area: address.area,
          detail: address.detail,
          distText: shared.formatNumber(address.distKm) + ' km',
          outOfRange: !quote.ok && quote.reason === shared.REASON.OUT_OF_RANGE,
        }
      : null;

    const q = quote.quote;
    let hintText = '';
    if (!quote.shopOpen) hintText = '门店休息中，暂时无法下单';
    else if (!address) hintText = '请先选择收货地址';
    else if (!quote.ok) {
      hintText =
        quote.reason === shared.REASON.OUT_OF_RANGE
          ? `该地址距门店 ${shared.formatNumber(address.distKm)} km，超过 ${shop.radius} km 配送范围，请更换地址`
          : quote.reason === shared.REASON.NO_TIER
            ? '该距离暂无可用配送档位，请更换地址或联系商家'
            : '收货地址距离无效，请检查地址';
    } else if (quote.belowMinPrice) {
      hintText = `还差 ${shared.formatCents(quote.minPriceCents - quote.goodsCents)} 起送（商品金额满 ${shared.formatCents(quote.minPriceCents)}）`;
    }

    let deliveryNote = '';
    let feeText = '—';
    if (quote.ok) {
      const feeParts = [`距门店 ${shared.formatNumber(address.distKm)} km`, `共 ${quote.portions} 份`];
      if (q.ruleSurchargeCents > 0) feeParts.push(`含浮动规则「${q.matchedRuleNames.join('、')}」+${shared.formatCents(q.ruleSurchargeCents)}`);
      if (q.heavyAddCents > 0) {
        feeParts.push(`含大单加价 +${shared.formatCents(q.heavyAddCents)}（满 ${q.heavyFreeCount} 份后按档位加收，当前 ${quote.portions} 份）`);
      } else {
        feeParts.push(`满 ${q.heavyFreeCount} 份内不加收大单费`);
      }
      deliveryNote = '达达（京东秒送）实时询价 · ' + feeParts.join(' · ');
      if (q.suggestSplit) deliveryNote += ' · 订单较多，建议分单或联系商家';
      feeText = shared.formatCents(q.deliveryFeeCents);
    }

    const summary = {
      deliverable: quote.ok,
      belowMinPrice: quote.belowMinPrice,
      portions: quote.portions,
      goodsText: shared.formatCents(quote.goodsCents),
      packText: shared.formatCents(quote.packFeeCents),
      deliveryFeeText: feeText,
      baseFeeText: quote.ok ? shared.formatCents(q.baseFeeCents) : '',
      ruleSurchargeText: quote.ok && q.ruleSurchargeCents > 0 ? '+' + shared.formatCents(q.ruleSurchargeCents) : '',
      heavyAddText: quote.ok && q.heavyAddCents > 0 ? '+' + shared.formatCents(q.heavyAddCents) : '',
      heavyAddCents: quote.ok ? q.heavyAddCents : 0,
      ruleSurchargeCents: quote.ok ? q.ruleSurchargeCents : 0,
      suggestSplit: quote.ok && q.suggestSplit,
      deliveryNote,
      totalText: quote.ok ? shared.formatCents(quote.totalCents) : '—',
      disabled: !quote.ok || quote.belowMinPrice || !quote.shopOpen,
      hintText,
    };

    this.setData({
      shopName: shop.name,
      cartEmpty: false,
      address: addrView,
      items,
      summary,
    });
  },

  toast(text) {
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this.setData({ toastText: text });
    this._toastTimer = setTimeout(() => {
      this.setData({ toastText: '' });
    }, 1800);
  },

  onChooseAddress() {
    wx.navigateTo({ url: '/pages/address/index?from=confirm' });
  },

  onRemarkInput(e) {
    this.remark = e.detail.value || '';
    this.setData({ remark: this.remark });
  },

  onSubmit() {
    const s = this.data.summary;
    if (!s) return;
    if (s.disabled) {
      this.toast(s.hintText || '当前无法下单');
      return;
    }
    this.setData({ paySheet: { amountText: s.totalText, paying: false } });
  },

  onClosePay() {
    if (this.data.paySheet && this.data.paySheet.paying) return;
    this.setData({ paySheet: null });
  },

  noop() {},

  onPayConfirm() {
    const sheet = this.data.paySheet;
    if (!sheet || sheet.paying) return;
    this.setData({ paySheet: { amountText: sheet.amountText, paying: true } });
    this._payTimer = setTimeout(() => this.finishPayment(), 700);
  },

  finishPayment() {
    const db = store.load();
    const at = Date.now();
    const user = db.user;
    const res = shared.createOrderFromCart({
      shop: db.shop,
      cartItems: this.cart,
      address: this.address,
      remark: this.remark,
      at,
      id: 'o' + at,
      no: '#' + store.takeNextOrderNo(),
      customer: { name: user.name, phone: user.phone },
    });
    if (!res.ok) {
      this.setData({ paySheet: null });
      this.toast(res.message);
      return;
    }
    const paid = shared.applyAction(res.order, shared.ACTIONS.PAY_SUCCESS, {}, { at: at + 800 });
    const order = paid.order;
    order.customer = { name: user.name, phone: user.phone };
    store.addOrder(order);
    store.saveCart([]);
    this.cart = [];
    this.setData({ paySheet: null });
    wx.redirectTo({ url: `/pages/order-detail/index?id=${order.id}&from=confirm&created=1` });
  },

  goMenu() {
    wx.switchTab({ url: '/pages/home/index' });
  },
});
