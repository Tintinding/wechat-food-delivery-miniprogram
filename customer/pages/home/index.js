const shared = require('../../lib/shared/index');
const store = require('../../lib/store');
const { syncTabBar, syncTabBarHidden } = require('../../lib/tab-bar');

Page({
  data: {
    shop: null,
    categories: [],
    activeCat: '',
    products: [],
    cartCount: 0,
    cartPortions: 0,
    cartGoodsText: '0',
    deliveryFromText: '4',
    address: null,
    sheet: null,
    toastText: '',
    productsScrollTop: 0,
  },

  onLoad() {
    const seed = shared.createSeed();
    this.seed = seed;
    this.productIndex = {};
    seed.products.forEach((p) => {
      this.productIndex[p.id] = p;
    });
    this.shop = seed.shop;
    this.cart = store.loadCart();

    const shop = seed.shop;
    this.setData({
      shop: {
        name: shop.name,
        rating: shop.rating,
        monthlySales: shop.monthlySales,
        etaText: shop.etaText,
        address: shop.address,
        notice: shop.notice,
        radius: shop.radius,
        minPrice: shop.minPrice,
      },
      activeCat: seed.categories[0].id,
      deliveryFromText: shared.centsToYuanText(shared.yuanToCents(shop.tiers[0].fee)),
    });
    this.refreshAddress();
    this.refresh();
  },

  onShow() {
    syncTabBar(this, 0);
    syncTabBarHidden(this, !!this.data.sheet);
    if (!this.seed) return;
    // 从地址页 / 确认订单 / 订单详情返回时同步本机数据（地址选择、再来一单写入的购物车）
    this.cart = store.loadCart();
    this.refreshAddress();
    this.refresh();
  },

  onUnload() {
    if (this._toastTimer) clearTimeout(this._toastTimer);
  },

  /* ---------------- 数据刷新 ---------------- */

  refresh(activeCatOverride) {
    const activeCat = activeCatOverride || this.data.activeCat;
    const cart = this.cart;
    const products = this.seed.products
      .filter((p) => p.catId === activeCat)
      .map((p) => ({
        id: p.id,
        name: p.name,
        desc: p.desc,
        image: p.image,
        bg: p.bg,
        sales: p.sales,
        tag: p.tag,
        tagClass: p.tag === '限量' ? 'tag-gray' : 'tag-brand',
        priceText: shared.centsToYuanText(p.priceCents),
        hasSpecs: p.hasSpecs,
        soldOut: p.soldOut,
        qty: shared.productQtyInCart(cart, p.id),
      }));
    const categories = this.seed.categories.map((c) => ({
      id: c.id,
      name: c.name,
      count: this.seed.products.filter((p) => p.catId === c.id).length,
    }));

    const next = {
      activeCat,
      categories,
      products,
      cartCount: shared.cartCount(cart),
      cartPortions: shared.cartPortions(cart),
      cartGoodsText: shared.centsToYuanText(shared.cartGoodsCents(cart)),
    };
    if (this.data.sheet && this.data.sheet.mode === 'cart') {
      next.sheet = this.cart.length ? this.buildCartSheet() : null;
    }
    this.setData(next);
    if ('sheet' in next) syncTabBarHidden(this, !!next.sheet);
    this.refreshAddress();
  },

  saveCart() {
    store.saveCart(this.cart);
  },

  refreshAddress() {
    const shop = this.shop;
    const addr = store.getSelectedAddress();
    if (!addr) {
      this.setData({ address: null });
      return;
    }
    const portions = Math.max(1, shared.cartPortions(this.cart));
    const q = shared.quoteDeliveryFee({ distanceKm: addr.distKm, portions, shop, at: Date.now() });
    const eta = addr.etaMin || 30 + Math.round(Number(addr.distKm) * 4);
    this.setData({
      address: {
        id: addr.id,
        area: addr.area,
        detail: addr.detail,
        outOfRange: !q.deliverable,
        feeText: q.deliverable ? shared.formatCents(q.deliveryFeeCents) : '不可配送',
        subtitle: q.deliverable
          ? `${shared.formatNumber(addr.distKm)} km · 约 ${eta} 分钟送达 · 起送 ¥${shop.minPrice}`
          : `超出 ${shop.radius} km 配送范围，点击更换地址`,
      },
    });
  },

  toast(text) {
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this.setData({ toastText: text });
    this._toastTimer = setTimeout(() => {
      this.setData({ toastText: '' });
    }, 1700);
  },

  noop() {},

  /* ---------------- 菜单交互 ---------------- */

  onCatTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id || id === this.data.activeCat) return;
    // 切换分类后菜品栏回到顶部（scroll-top 需要数值变化才触发滚动，用 0 / 0.01 交替）
    this.setData({ productsScrollTop: this.data.productsScrollTop === 0 ? 0.01 : 0 });
    this.refresh(id);
  },

  onServiceTap() {
    wx.navigateTo({ url: '/pages/address/index?from=home' });
  },

  onProductTap(e) {
    const p = this.productIndex[e.currentTarget.dataset.id];
    if (!p) return;
    if (p.soldOut) {
      this.toast('该商品已售罄');
      return;
    }
    if (p.hasSpecs) this.openSpec(p);
    else this.openDetail(p);
  },

  // 点「＋」：有规格打开选规格弹层（不冒泡触发卡片点击），无规格直接加入购物车
  onAddTap(e) {
    const p = this.productIndex[e.currentTarget.dataset.id];
    if (!p || p.soldOut) return;
    if (p.hasSpecs) this.openSpec(p);
    else this.quickAdd(p);
  },

  quickAdd(p) {
    this.cart = shared.addCartItem(this.cart, {
      productId: p.id,
      name: p.name,
      specKey: '',
      specText: '',
      unitPriceCents: p.priceCents,
      qty: 1,
      emoji: p.emoji,
      bg: p.bg,
    });
    this.saveCart();
    this.refresh();
    this.toast(`已加入购物车，已点 ${shared.productQtyInCart(this.cart, p.id)} 份`);
  },

  /* ---------------- 弹层：选规格 / 商品详情 / 购物车 ---------------- */

  sheetProduct(p) {
    return {
      id: p.id,
      name: p.name,
      desc: p.desc,
      image: p.image,
      bg: p.bg,
      emoji: p.emoji,
      priceCents: p.priceCents,
      priceText: shared.centsToYuanText(p.priceCents),
    };
  },

  openSpec(p) {
    const groups = p.specs.map((g, gi) => {
      // 选择方式由分组数据决定（multi: true 多选 / false 单选）；
      // 单选分组默认选中第 2 项（仅 1 项时选中该项），多选默认都不选
      const multi = shared.isSpecGroupMulti(g, gi);
      return {
        gi,
        name: g.name,
        multi,
        selectLabel: shared.specSelectLabel(multi),
        options: g.options.map((o, oi) => ({
          oi,
          name: o.name,
          addCents: o.addCents,
          addText: o.addCents > 0 ? '+¥' + shared.centsToYuanText(o.addCents) : '',
          on: multi ? false : oi === (g.options.length > 1 ? 1 : 0),
        })),
      };
    });
    const sheet = {
      mode: 'spec',
      product: this.sheetProduct(p),
      groups,
      qty: 1,
      unitCents: p.priceCents,
      priceText: shared.centsToYuanText(p.priceCents),
      totalText: shared.centsToYuanText(p.priceCents),
    };
    this.setSheet(sheet);
  },

  openDetail(p) {
    this.setSheet({
      mode: 'detail',
      product: this.sheetProduct(p),
      qty: 1,
      unitCents: p.priceCents,
      priceText: shared.centsToYuanText(p.priceCents),
      totalText: shared.centsToYuanText(p.priceCents),
    });
  },

  openCart() {
    if (!this.cart.length) return;
    this.setSheet(this.buildCartSheet());
  },

  onOpenCart() {
    this.openCart();
  },

  buildCartSheet() {
    const lines = this.cart.map((it) => {
      const p = this.productIndex[it.productId] || {};
      return {
        key: it.key,
        name: it.name,
        specText: it.specText,
        image: p.image || '',
        bg: p.bg || '#FFF3E8',
        qty: it.qty,
        lineTotalText: shared.centsToYuanText(it.unitPriceCents * it.qty),
      };
    });
    return {
      mode: 'cart',
      lines,
      portions: shared.cartPortions(this.cart),
      count: shared.cartCount(this.cart),
      goodsText: shared.centsToYuanText(shared.cartGoodsCents(this.cart)),
    };
  },

  // 统一设置弹层状态：弹层打开时隐藏自定义 tabBar（其层级高于页面弹层，无法用 z-index 覆盖）
  setSheet(sheet) {
    this.setData({ sheet });
    syncTabBarHidden(this, !!sheet);
  },

  onCloseSheet() {
    this.setSheet(null);
  },

  onSpecOptionTap(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'spec') return;
    const gi = Number(e.currentTarget.dataset.gi);
    const oi = Number(e.currentTarget.dataset.oi);
    const groups = sheet.groups.map((g, gIdx) => {
      if (gIdx !== gi) return g;
      const options = g.options.map((o, oIdx) => {
        if (g.multi) return Object.assign({}, o, { on: oIdx === oi ? !o.on : o.on });
        return Object.assign({}, o, { on: oIdx === oi });
      });
      return Object.assign({}, g, { options });
    });
    const product = sheet.product;
    let unitCents = product.priceCents;
    groups.forEach((g) => {
      g.options.forEach((o) => {
        if (o.on) unitCents += o.addCents;
      });
    });
    this.setData({
      sheet: Object.assign({}, sheet, {
        groups,
        unitCents,
        priceText: shared.centsToYuanText(unitCents),
        totalText: shared.centsToYuanText(unitCents * sheet.qty),
      }),
    });
  },

  onSheetQty(e) {
    const sheet = this.data.sheet;
    if (!sheet || (sheet.mode !== 'spec' && sheet.mode !== 'detail')) return;
    const delta = Number(e.currentTarget.dataset.delta) || 0;
    const qty = Math.max(1, Math.min(99, sheet.qty + delta));
    if (qty === sheet.qty) return;
    this.setData({
      sheet: Object.assign({}, sheet, {
        qty,
        totalText: shared.centsToYuanText(sheet.unitCents * qty),
      }),
    });
  },

  onAddSpec() {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'spec') return;
    const p = this.productIndex[sheet.product.id];
    if (!p) return;

    const specNames = [];
    let addCents = 0;
    const specKeyParts = [];
    sheet.groups.forEach((g) => {
      const chosen = g.options.filter((o) => o.on);
      chosen.forEach((o) => {
        specNames.push(o.name);
        addCents += o.addCents;
      });
      specKeyParts.push(chosen.map((o) => o.name).join('+'));
    });

    this.cart = shared.addCartItem(this.cart, {
      productId: p.id,
      name: p.name,
      specKey: specKeyParts.join('|'),
      specText: specNames.join(' · '),
      unitPriceCents: p.priceCents + addCents,
      qty: sheet.qty,
      emoji: p.emoji,
      bg: p.bg,
    });
    this.saveCart();
    this.setSheet(null);
    this.refresh();
    this.toast(`已加入购物车，已点 ${shared.productQtyInCart(this.cart, p.id)} 份`);
  },

  onAddDetail() {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'detail') return;
    const p = this.productIndex[sheet.product.id];
    if (!p) return;
    this.cart = shared.addCartItem(this.cart, {
      productId: p.id,
      name: p.name,
      specKey: '',
      specText: '',
      unitPriceCents: p.priceCents,
      qty: sheet.qty,
      emoji: p.emoji,
      bg: p.bg,
    });
    this.saveCart();
    this.setSheet(null);
    this.refresh();
    this.toast(`已加入购物车，已点 ${shared.productQtyInCart(this.cart, p.id)} 份`);
  },

  /* ---------------- 购物车操作 ---------------- */

  changeCartLine(key, delta) {
    this.cart = shared.updateCartQty(this.cart, key, delta);
    this.saveCart();
    this.refresh();
    if (!this.cart.length) this.setSheet(null);
  },

  onCartMinus(e) {
    this.changeCartLine(e.currentTarget.dataset.key, -1);
  },

  onCartPlus(e) {
    this.changeCartLine(e.currentTarget.dataset.key, 1);
  },

  onClearCart() {
    this.cart = [];
    this.saveCart();
    this.setSheet(null);
    this.refresh();
    this.toast('购物车已清空');
  },

  onGoConfirm() {
    const portions = shared.cartPortions(this.cart);
    if (!portions) {
      this.toast('请先选择商品');
      return;
    }
    this.setSheet(null);
    wx.navigateTo({ url: '/pages/confirm/index' });
  },
});
