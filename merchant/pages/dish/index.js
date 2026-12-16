const shared = require('../../lib/shared/index');
const store = require('../../lib/store');
const { syncTabBar, syncTabBarHidden } = require('../../lib/tab-bar');

const MAX_REF_IMAGES = 5;

function cloneSpecs(specs) {
  return (specs || []).map((g, gi) => ({
    name: g.name || '',
    multi: shared.isSpecGroupMulti(g, gi),
    options: (g.options || []).map((o) => ({ name: o.name || '', addCents: Number(o.addCents) || 0 })),
  }));
}

Page({
  data: {
    cats: [],
    dishCat: 'all',
    onList: [],
    offList: [],
    offCount: 0,
    total: 0,
    sheet: null,
    toastText: '',
  },

  onShow() {
    syncTabBar(this, 1);
    syncTabBarHidden(this, !!this.data.sheet);
    this.refresh();
  },

  onUnload() {
    if (this._toastTimer) clearTimeout(this._toastTimer);
  },

  toast(text) {
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this.setData({ toastText: text });
    this._toastTimer = setTimeout(() => {
      this.setData({ toastText: '' });
    }, 1900);
  },

  noop() {},

  /* ---------------- 列表 ---------------- */

  refresh(overrideCat) {
    const db = store.load();
    let dishCat = overrideCat || this.data.dishCat || 'all';
    if (dishCat !== 'all' && !db.categories.some((c) => c.id === dishCat)) dishCat = 'all';
    const catName = (id) => (db.categories.find((c) => c.id === id) || {}).name || '未分类';

    const all = db.products.slice().sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const filtered = all.filter((p) => dishCat === 'all' || p.catId === dishCat);
    const toVm = (p) => ({
      id: p.id,
      name: p.name,
      image: p.image || '',
      bg: p.bg || '#FFF3E8',
      emoji: p.emoji || '🍽️',
      priceText: shared.centsToYuanText(p.priceCents),
      specSummary:
        p.hasSpecs && p.specs && p.specs.length
          ? '规格：' +
            p.specs
              .map((g, gi) => `${g.name}（${shared.specSelectLabel(shared.isSpecGroupMulti(g, gi))}）`)
              .join(' / ')
          : '无细分规格 · 点＋直接加购',
      catName: dishCat === 'all' ? catName(p.catId) : '',
      soldOut: !!p.soldOut,
    });
    const onList = filtered.filter((p) => p.onShelf !== false).map(toVm);
    const offList = filtered.filter((p) => p.onShelf === false).map(toVm);
    const cats = [{ id: 'all', name: '总览', count: db.products.length, on: dishCat === 'all' }].concat(
      db.categories.map((c) => ({
        id: c.id,
        name: c.name,
        count: db.products.filter((p) => p.catId === c.id).length,
        on: c.id === dishCat,
      }))
    );

    this.setData({
      cats,
      dishCat,
      onList,
      offList,
      offCount: offList.length,
      total: filtered.length,
    });
  },

  onCatTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id || id === this.data.dishCat) return;
    this.refresh(id);
  },

  onToggleShelf(e) {
    const id = e.currentTarget.dataset.id;
    const db = store.load();
    const p = db.products.find((x) => x.id === id);
    if (!p) return;
    const nextOn = p.onShelf === false;
    p.onShelf = nextOn;
    store.save(db);
    this.refresh();
    this.toast(nextOn ? `已上架「${p.name}」` : `已下架「${p.name}」，已排到列表底部`);
  },

  /* ---------------- 弹层统一入口 ---------------- */

  decorateSheet(sheet) {
    if (!sheet) return null;
    const out = Object.assign({}, sheet);
    if (sheet.mode !== 'dish') return out;
    const d = sheet.draft;
    const db = store.load();
    out.catOptions = db.categories.map((c) => ({ id: c.id, name: c.name, on: c.id === d.catId }));
    out.descLen = String(d.desc || '').length;
    out.refCount = (d.refImages || []).length;
    out.canAddRef = (d.refImages || []).length < MAX_REF_IMAGES;
    out.specRows = (d.specs || []).map((g, gi) => {
      // 只统计已命名的有效选项（保存时会过滤空项）
      const named = (g.options || []).filter((o) => String(o.name || '').trim());
      const maxAdd = named.reduce((m, o) => Math.max(m, Number(o.addCents) || 0), 0);
      const multi = shared.isSpecGroupMulti(g, gi);
      return {
        gi,
        name: String(g.name || '').trim() || '未命名分组',
        multi,
        selectLabel: shared.specSelectLabel(multi),
        meta: `${named.length} 个选项` + (maxAdd > 0 ? ` · 最高 +${shared.formatCents(maxAdd)}` : ' · 不加价'),
      };
    });
    if (sheet.page === 'group') {
      const g = (d.specs || [])[sheet.gi] || { name: '', options: [] };
      out.groupMulti = shared.isSpecGroupMulti(g, sheet.gi);
      out.groupName = g.name || '';
      out.groupOptions = (g.options || []).map((o, oi) => ({
        oi,
        name: o.name || '未命名选项',
        addText: Number(o.addCents) > 0 ? '+' + shared.formatCents(o.addCents) : '不加价',
      }));
    }
    if (sheet.page === 'option') {
      const g = (d.specs || [])[sheet.gi] || { options: [] };
      const o = (g.options || [])[sheet.oi] || { name: '', addCents: 0 };
      out.option = {
        name: o.name || '',
        addCents: Number(o.addCents) || 0,
        chargeOn: Number(o.addCents) > 0,
        addInput: sheet.addInput !== undefined ? sheet.addInput : shared.centsToYuanText(Number(o.addCents) || 0),
      };
    }
    return out;
  },

  // 统一设置弹层状态：弹层打开时隐藏自定义 tabBar（其层级高于页面弹层，无法用 z-index 覆盖）
  setSheet(next) {
    const sheet = next ? this.decorateSheet(next) : null;
    this.setData({ sheet });
    syncTabBarHidden(this, !!sheet);
  },

  closeSheet() {
    this.setSheet(null);
  },

  onCloseSheet() {
    this.closeSheet();
  },

  /* ---------------- 新增分类 ---------------- */

  onAddCategoryTap() {
    this.setSheet({ mode: 'category', name: '', error: '' });
  },

  onCatNameInput(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'category') return;
    this.setData({ sheet: Object.assign({}, sheet, { name: e.detail.value || '', error: '' }) });
  },

  onSaveCategory() {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'category') return;
    const db = store.load();
    const name = String(sheet.name || '').trim();
    if (!name) {
      this.setData({ sheet: Object.assign({}, sheet, { error: '请填写分类名称' }) });
      return;
    }
    if (name.length > 8) {
      this.setData({ sheet: Object.assign({}, sheet, { error: '分类名称最多 8 个字' }) });
      return;
    }
    if (db.categories.some((c) => c.name === name)) {
      this.setData({ sheet: Object.assign({}, sheet, { error: '已存在同名分类，请换一个名称' }) });
      return;
    }
    if (db.categories.length >= 12) {
      this.setData({ sheet: Object.assign({}, sheet, { error: '最多 12 个分类，请先删除或合并分类' }) });
      return;
    }
    const cat = store.addCategory(name);
    this.closeSheet();
    this.refresh(cat.id);
    this.toast(`已新增分类「${name}」`);
  },

  /* ---------------- 新增 / 编辑菜品 ---------------- */

  openNewDish() {
    const db = store.load();
    if (!db.categories.length) {
      this.toast('请先新增分类');
      return;
    }
    const catId = this.data.dishCat === 'all' ? db.categories[0].id : this.data.dishCat;
    this.setSheet({
      mode: 'dish',
      page: 'main',
      error: '',
      draft: {
        id: '',
        name: '',
        price: '',
        image: '',
        refImages: [],
        desc: '',
        catId,
        onShelf: true,
        soldOut: false,
        emoji: '🍽️',
        bg: '#FFF3E8',
        specs: [],
      },
    });
  },

  onEditDish(e) {
    const p = store.getProduct(e.currentTarget.dataset.id);
    if (!p) return;
    this.setSheet({
      mode: 'dish',
      page: 'main',
      error: '',
      draft: {
        id: p.id,
        name: p.name,
        price: shared.centsToYuanText(p.priceCents),
        image: p.image || '',
        refImages: (p.refImages || []).slice(),
        desc: p.desc || '',
        catId: p.catId,
        onShelf: p.onShelf !== false,
        soldOut: !!p.soldOut,
        emoji: p.emoji || '🍽️',
        bg: p.bg || '#FFF3E8',
        specs: cloneSpecs(p.specs),
      },
    });
  },

  patchDraft(patch, extra) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish') return;
    const next = Object.assign({}, sheet, extra || {}, { draft: Object.assign({}, sheet.draft, patch) });
    delete next.groupName;
    delete next.groupOptions;
    delete next.option;
    this.setSheet(next);
  },

  onDishFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    let value = e.detail.value || '';
    if (field === 'desc') value = value.slice(0, 60);
    this.patchDraft({ [field]: value });
  },

  onDishCatTap(e) {
    this.patchDraft({ catId: e.currentTarget.dataset.id });
  },

  onOnShelfChange(e) {
    this.patchDraft({ onShelf: !!e.detail.value });
  },

  pickImages(count, cb) {
    if (!wx.chooseMedia) {
      this.toast('当前环境不支持选择图片');
      return;
    }
    wx.chooseMedia({
      count,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const files = (res.tempFiles || []).map((f) => f.tempFilePath).filter(Boolean);
        cb(files);
      },
      fail: () => {
        this.toast('未选择图片');
      },
    });
  },

  onChooseMainImage() {
    this.pickImages(1, (files) => {
      if (!files.length) return;
      this.patchDraft({ image: files[0] });
    });
  },

  onRemoveMainImage() {
    this.patchDraft({ image: '' });
  },

  onChooseRefImage() {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish') return;
    const current = sheet.draft.refImages || [];
    const slots = MAX_REF_IMAGES - current.length;
    if (slots <= 0) {
      this.toast('最多上传 5 张参考图');
      return;
    }
    this.pickImages(slots, (files) => {
      if (!files.length) return;
      let merged = current.concat(files);
      if (merged.length > MAX_REF_IMAGES) {
        merged = merged.slice(0, MAX_REF_IMAGES);
        this.toast('最多上传 5 张参考图，已保留前 5 张');
      }
      this.patchDraft({ refImages: merged });
    });
  },

  onRemoveRefImage(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish') return;
    const idx = Number(e.currentTarget.dataset.idx);
    const refImages = (sheet.draft.refImages || []).filter((_, i) => i !== idx);
    this.patchDraft({ refImages });
  },

  /* ---------------- 多级规格编辑 ---------------- */

  onAddSpecGroup() {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish') return;
    const specs = sheet.draft.specs.concat([{ name: '', multi: false, options: [] }]);
    const gi = specs.length - 1;
    this.setSheet(Object.assign({}, sheet, { page: 'group', gi, oi: -1, error: '', draft: Object.assign({}, sheet.draft, { specs }) }));
  },

  onSpecGroupTap(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish') return;
    const gi = Number(e.currentTarget.dataset.gi);
    this.setSheet(Object.assign({}, sheet, { page: 'group', gi, oi: -1, error: '' }));
  },

  onSpecGroupNameInput(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish') return;
    const specs = sheet.draft.specs.map((g, i) => (i === sheet.gi ? Object.assign({}, g, { name: e.detail.value || '' }) : g));
    this.setSheet(Object.assign({}, sheet, { draft: Object.assign({}, sheet.draft, { specs }), error: '' }));
  },

  // 分组选择方式：单选（multi=false）/ 多选（multi=true）
  onSpecGroupMultiTap(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish' || sheet.page !== 'group') return;
    const multi = String(e.currentTarget.dataset.multi) === '1';
    const specs = sheet.draft.specs.map((g, i) => (i === sheet.gi ? Object.assign({}, g, { multi }) : g));
    this.setSheet(Object.assign({}, sheet, { draft: Object.assign({}, sheet.draft, { specs }), error: '' }));
  },

  onAddSpecOption() {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish' || sheet.page !== 'group') return;
    const group = sheet.draft.specs[sheet.gi];
    if (!group) return;
    if ((group.options || []).length >= 12) {
      this.toast('每个分组最多 12 个选项');
      return;
    }
    const options = (group.options || []).concat([{ name: '', addCents: 0 }]);
    const specs = sheet.draft.specs.map((g, i) => (i === sheet.gi ? Object.assign({}, g, { options }) : g));
    const oi = options.length - 1;
    const next = Object.assign({}, sheet, { page: 'option', oi, error: '', draft: Object.assign({}, sheet.draft, { specs }) });
    delete next.addInput;
    this.setSheet(next);
  },

  onSpecOptionTap(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish') return;
    const oi = Number(e.currentTarget.dataset.oi);
    const next = Object.assign({}, sheet, { page: 'option', oi, error: '' });
    delete next.addInput;
    this.setSheet(next);
  },

  onSpecOptionNameInput(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish' || sheet.page !== 'option') return;
    const specs = sheet.draft.specs.map((g, gi) =>
      gi === sheet.gi
        ? Object.assign({}, g, { options: g.options.map((o, oi) => (oi === sheet.oi ? Object.assign({}, o, { name: e.detail.value || '' }) : o)) })
        : g
    );
    this.setSheet(Object.assign({}, sheet, { draft: Object.assign({}, sheet.draft, { specs }), error: '' }));
  },

  setOptionPatch(patch, sheetExtra) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish' || sheet.page !== 'option') return;
    const specs = sheet.draft.specs.map((g, gi) =>
      gi === sheet.gi
        ? Object.assign({}, g, { options: g.options.map((o, oi) => (oi === sheet.oi ? Object.assign({}, o, patch) : o)) })
        : g
    );
    this.setSheet(
      Object.assign({}, sheet, sheetExtra || {}, {
        draft: Object.assign({}, sheet.draft, { specs }),
        error: '',
      })
    );
  },

  onOptionChargeChange(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish' || sheet.page !== 'option') return;
    const current = Number(sheet.option && sheet.option.addCents) || 0;
    const on = !!e.detail.value;
    const addCents = on ? (current > 0 ? current : 100) : 0;
    this.setOptionPatch({ addCents }, { addInput: shared.centsToYuanText(addCents) });
  },

  onOptionAddInput(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish' || sheet.page !== 'option') return;
    const raw = e.detail.value || '';
    let addCents = Math.round(Number(raw) * 100);
    if (raw === '' || !isFinite(addCents) || addCents < 0) addCents = 0;
    if (addCents > 99900) addCents = 99900;
    this.setOptionPatch({ addCents }, { addInput: raw });
  },

  onRemoveSpecGroup() {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish') return;
    const specs = sheet.draft.specs.filter((_, i) => i !== sheet.gi);
    this.setSheet(Object.assign({}, sheet, { page: 'main', gi: -1, oi: -1, error: '', draft: Object.assign({}, sheet.draft, { specs }) }));
    this.toast('已删除规格分组');
  },

  onRemoveSpecOption() {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish' || sheet.page !== 'option') return;
    const specs = sheet.draft.specs.map((g, gi) =>
      gi === sheet.gi ? Object.assign({}, g, { options: g.options.filter((_, oi) => oi !== sheet.oi) }) : g
    );
    this.setSheet(Object.assign({}, sheet, { page: 'group', oi: -1, draft: Object.assign({}, sheet.draft, { specs }) }));
    this.toast('已删除该选项');
  },

  onSpecBack(e) {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish') return;
    const page = e.currentTarget.dataset.page === 'group' ? 'group' : 'main';
    this.setSheet(Object.assign({}, sheet, { page, oi: page === 'main' ? -1 : sheet.oi, error: '' }));
  },

  /* ---------------- 保存菜品 ---------------- */

  setSheetError(error) {
    const sheet = this.data.sheet;
    if (!sheet) return;
    this.setSheet(Object.assign({}, sheet, { error }));
    if (error) this.toast(error);
  },

  onSaveDish() {
    const sheet = this.data.sheet;
    if (!sheet || sheet.mode !== 'dish') return;
    const d = sheet.draft;
    const db = store.load();

    const name = String(d.name || '').trim();
    if (!name) return this.setSheetError('请填写菜品名称');
    if (name.length > 20) return this.setSheetError('菜品名称最多 20 个字');

    const price = Number(d.price);
    if (d.price === '' || !isFinite(price) || price <= 0) return this.setSheetError('请填写正确的价格（大于 0）');
    if (price > 999) return this.setSheetError('价格请填写 999 元以内');
    const priceCents = shared.yuanToCents(price);

    const desc = String(d.desc || '').trim();
    if (desc.length > 60) return this.setSheetError('餐品描述最多 60 个字');

    const catId = db.categories.some((c) => c.id === d.catId) ? d.catId : db.categories[0].id;
    const refImages = (d.refImages || []).slice(0, MAX_REF_IMAGES);

    // 保存时自动忽略空分组与空选项并补全单选 / 多选（multi），有有效选项才标记为有规格
    const specs = shared.normalizeSpecs(d.specs);

    const existing = d.id ? store.getProduct(d.id) : null;
    const maxSort = db.products.reduce((m, p) => Math.max(m, Number(p.sort) || 0), 0);
    const product = Object.assign(
      {
        id: existing ? existing.id : 'p' + Date.now(),
        sort: existing ? existing.sort : maxSort + 1,
        sales: existing ? existing.sales || 0 : 0,
        tag: existing ? existing.tag || '' : '',
        weightG: existing ? existing.weightG || 0 : 0,
        soldOut: existing ? !!existing.soldOut : false,
        emoji: existing ? existing.emoji || '🍽️' : '🍽️',
        bg: existing ? existing.bg || '#FFF3E8' : '#FFF3E8',
      },
      {
        name,
        desc,
        priceCents,
        image: d.image || '',
        refImages,
        catId,
        onShelf: d.onShelf !== false,
        specs,
        hasSpecs: specs.length > 0,
      }
    );

    store.upsertProduct(product);
    this.closeSheet();
    this.refresh();
    this.toast(existing ? '已保存菜品修改' : `已新增菜品「${name}」`);
  },
});
