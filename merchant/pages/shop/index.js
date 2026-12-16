const shared = require('../../lib/shared/index');
const store = require('../../lib/store');
const { syncTabBar } = require('../../lib/tab-bar');

const WEEK = [
  { v: 1, label: '一' },
  { v: 2, label: '二' },
  { v: 3, label: '三' },
  { v: 4, label: '四' },
  { v: 5, label: '五' },
  { v: 6, label: '六' },
  { v: 0, label: '日' },
];
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 0];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function normDays(days) {
  const arr = (Array.isArray(days) ? days : []).map(Number);
  return ALL_DAYS.filter((d) => arr.indexOf(d) !== -1);
}

function daysText(days) {
  const arr = normDays(days);
  if (!arr.length) return '未选星期';
  const has = (d) => arr.indexOf(d) !== -1;
  if (ALL_DAYS.every(has)) return '每天';
  if ([1, 2, 3, 4, 5].every(has) && !has(0) && !has(6)) return '工作日';
  if (arr.length === 2 && has(6) && has(0)) return '周末';
  const map = { 0: '周日', 1: '周一', 2: '周二', 3: '周三', 4: '周四', 5: '周五', 6: '周六' };
  return arr.map((d) => map[d]).join('、');
}

function timeBrief(r) {
  if (!r.start || !r.end) return '未设时段';
  return r.start > r.end ? `${r.start}–次日${r.end}` : `${r.start}–${r.end}`;
}

function ruleDateText(r) {
  if (r.dateFrom && r.dateTo) return `${r.dateFrom} 至 ${r.dateTo}`;
  if (r.dateFrom) return `${r.dateFrom} 起`;
  if (r.dateTo) return `至 ${r.dateTo}`;
  return '';
}

function ruleActionText(r) {
  const raw = r.value;
  if (raw === '' || raw === null || raw === undefined || !isFinite(Number(raw))) {
    return r.mode === 'percent' ? '上浮 —' : '固定 —';
  }
  const v = shared.centsToYuanText(shared.yuanToCents(Number(raw)));
  return r.mode === 'percent' ? `配送费上浮 ${v}%` : `配送费固定 +¥${v}`;
}

function buildRuleView(r) {
  const days = normDays(r.days);
  return {
    id: r.id,
    name: r.name || '',
    enabled: !!r.enabled,
    start: r.start || '',
    end: r.end || '',
    days,
    dateFrom: r.dateFrom || '',
    dateTo: r.dateTo || '',
    mode: r.mode === 'percent' ? 'percent' : 'fixed',
    value: r.value === undefined || r.value === null ? '' : String(r.value),
    weekdays: WEEK.map((d) => ({ v: d.v, label: d.label, on: days.indexOf(d.v) !== -1 })),
    dateOpen: !!(r.dateOpen || r.dateFrom || r.dateTo),
    condText: `${timeBrief(r)} · ${daysText(days)}${ruleDateText(r) ? ' · ' + ruleDateText(r) : ''}`,
    actionText: ruleActionText(r),
    hasDate: !!(r.dateFrom || r.dateTo),
    fixedOn: r.mode !== 'percent',
    percentOn: r.mode === 'percent',
  };
}

function heavyTextOf(heavyFee) {
  const tiers = (heavyFee && heavyFee.tiers) || [];
  const free = shared.heavyFeeFreeCount(heavyFee);
  return `前 ${free} 份免费：` + tiers.map((t) => `${t.from}–${t.to === null || t.to === undefined ? '以上' : t.to} 份 +¥${shared.centsToYuanText(shared.yuanToCents(t.add))}`).join('、');
}

function cloneRules(rules) {
  return (rules || []).map((r) => ({
    id: r.id,
    name: r.name,
    enabled: !!r.enabled,
    start: r.start,
    end: r.end,
    days: (r.days || []).slice(),
    dateFrom: r.dateFrom || '',
    dateTo: r.dateTo || '',
    mode: r.mode === 'percent' ? 'percent' : 'fixed',
    value: String(r.value),
  }));
}

Page({
  data: {
    shop: null,
    vm: null,
    rules: [],
    feeEditing: false,
    feeDraft: null,
    feeError: '',
    rulesEditing: false,
    ruleError: '',
    toastText: '',
  },

  onShow() {
    syncTabBar(this, 2);
    this.loadFromDb();
  },

  onHide() {
    if (this.data.feeEditing || this.data.rulesEditing) this.loadFromDb();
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

  buildShopView(s) {
    return {
      name: s.name,
      address: s.address,
      phone: s.phone,
      owner: s.owner,
      open: s.open !== false,
      openTime: s.openTime || '10:00',
      closeTime: s.closeTime || '22:00',
      hours: s.hours || `${s.openTime || '10:00'}–${s.closeTime || '22:00'}`,
      minPrice: String(s.minPrice),
      packFee: String(s.packFee),
      notice: s.notice || '',
      autoReady: s.autoReady !== false,
      autoReadyMin: String(s.autoReadyMin),
    };
  },

  buildVm(s) {
    const tiers = s.tiers.map((t, i) => {
      const p = shared.previewTierFinalCents(t, s);
      const adjusted = p.finalCents > p.baseCents;
      return {
        key: `tier-${i}`,
        rangeText: `${shared.formatNumber(t.from)}–${shared.formatNumber(t.to)} km`,
        baseText: shared.formatCents(p.baseCents),
        finalText: shared.formatCents(p.finalCents),
        adjusted,
        ruleText: adjusted ? `含浮动：${p.ruleNames.join('、')}` : '',
      };
    });
    const enabledNames = s.feeRules.filter((r) => r.enabled).map((r) => r.name.trim() || '未命名规则');
    return {
      tiers,
      heavyText: heavyTextOf(s.heavyFee),
      rulesSummary: enabledNames.length
        ? `已开启规则：${enabledNames.join('、')}（多条同时命中时取最高价，不叠加）`
        : '已开启规则：无（当前按基础配送费）',
      radiusText: shared.formatNumber(s.radius) + ' km',
      diffCapText: shared.formatCents(shared.yuanToCents(s.diffCap)),
      tipCapText: shared.formatCents(shared.yuanToCents(s.tipCap)),
      providerName: '达达（京东秒送）',
      providerMode: '渠道型 · 商家自有运力账号（方案 B）· M3 接入询价 / 发单 / 回调',
    };
  },

  loadFromDb() {
    const db = store.load();
    this.setData({
      shop: this.buildShopView(db.shop),
      vm: this.buildVm(db.shop),
      rules: db.shop.feeRules.map(buildRuleView),
      feeEditing: false,
      feeDraft: null,
      feeError: '',
      rulesEditing: false,
      ruleError: '',
    });
  },

  patchShopView(patch) {
    this.setData({ shop: Object.assign({}, this.data.shop, patch) });
  },

  /* ---------------- 营业设置（即时生效，失焦校验） ---------------- */

  persistShop(mutator) {
    const db = store.load();
    mutator(db.shop);
    store.saveShop(db.shop);
    this.loadFromDb();
  },

  onOpenChange(e) {
    const open = !!e.detail.value;
    this.persistShop((s) => {
      s.open = open;
    });
    this.toast(open ? '已开启营业' : '已暂停营业');
  },

  onTimeChange(e) {
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value;
    if (field !== 'openTime' && field !== 'closeTime') return;
    if (!TIME_RE.test(value)) {
      this.toast('请选择正确的营业时间');
      return;
    }
    this.persistShop((s) => {
      s[field] = value;
      s.hours = `${s.openTime}–${s.closeTime}`;
    });
  },

  onBasicInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    let value = e.detail.value;
    if (value === undefined || value === null) value = '';
    this.patchShopView({ [field]: String(value) });
  },

  onBasicBlur(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const shop = this.data.shop;
    const raw = e.detail.value !== undefined ? e.detail.value : shop[field];
    const text = String(raw === undefined || raw === null ? '' : raw).trim();

    if (field === 'minPrice') {
      const n = Number(text);
      if (text === '' || !isFinite(n) || n < 0 || n > 999) {
        this.toast('起送金额需为 0–999 的数字');
        this.loadFromDb();
        return;
      }
      const v = round2(n);
      if (v !== Number(store.load().shop.minPrice)) {
        this.persistShop((s) => {
          s.minPrice = v;
        });
      } else {
        this.patchShopView({ minPrice: String(v) });
      }
    } else if (field === 'packFee') {
      const n = Number(text);
      if (text === '' || !isFinite(n) || n < 0 || n > 99) {
        this.toast('打包费需为 0–99 的数字（可设 0 不收）');
        this.loadFromDb();
        return;
      }
      const v = round2(n);
      if (v !== Number(store.load().shop.packFee)) {
        this.persistShop((s) => {
          s.packFee = v;
        });
      } else {
        this.patchShopView({ packFee: String(v) });
      }
    } else if (field === 'autoReadyMin') {
      const n = Number(text);
      if (text === '' || !/^\d+$/.test(text) || n < 1 || n > 120) {
        this.toast('自动出餐时间需为 1–120 的整数（分钟）');
        this.loadFromDb();
        return;
      }
      if (n !== Number(store.load().shop.autoReadyMin)) {
        this.persistShop((s) => {
          s.autoReadyMin = n;
        });
      } else {
        this.patchShopView({ autoReadyMin: String(n) });
      }
    } else if (field === 'notice') {
      const v = text.slice(0, 60);
      if (v !== (store.load().shop.notice || '')) {
        this.persistShop((s) => {
          s.notice = v;
        });
      }
    }
  },

  onAutoReadyChange(e) {
    const on = !!e.detail.value;
    this.persistShop((s) => {
      s.autoReady = on;
    });
    this.toast(on ? '已开启自动出餐' : '已关闭自动出餐');
  },

  /* ---------------- 送费设置（只读 ↔ 分区内编辑） ---------------- */

  onFeeEdit() {
    const s = store.load().shop;
    this.setData({
      feeEditing: true,
      feeError: '',
      rulesEditing: false,
      ruleError: '',
      feeDraft: {
        radius: String(s.radius),
        tiers: s.tiers.map((t) => ({ from: String(t.from), to: String(t.to), fee: String(t.fee) })),
        heavyTiers: s.heavyFee.tiers.map((t) => ({
          from: String(t.from),
          to: t.to === null || t.to === undefined ? '' : String(t.to),
          add: String(t.add),
        })),
        diffCap: String(s.diffCap),
        tipCap: String(s.tipCap),
      },
    });
  },

  onFeeCancel() {
    this.setData({ feeEditing: false, feeDraft: null, feeError: '' });
  },

  patchFeeDraft(mutator) {
    const draft = JSON.parse(JSON.stringify(this.data.feeDraft));
    mutator(draft);
    this.setData({ feeDraft: draft, feeError: '' });
  },

  onFeeFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value || '';
    if (field !== 'radius' && field !== 'diffCap' && field !== 'tipCap') return;
    this.patchFeeDraft((d) => {
      d[field] = value;
      if (field === 'radius' && d.tiers.length) {
        // 改半径时最后一段阶梯自动跟随
        d.tiers[d.tiers.length - 1].to = value;
      }
    });
  },

  onTierInput(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value || '';
    if (['from', 'to', 'fee'].indexOf(field) === -1) return;
    this.patchFeeDraft((d) => {
      if (!d.tiers[idx]) return;
      d.tiers[idx][field] = value;
      if (idx === d.tiers.length - 1 && field === 'to') {
        // 最后一段终点与半径联动
        d.radius = value;
      }
    });
  },

  onAddTier() {
    const d = this.data.feeDraft;
    if (!d) return;
    const last = d.tiers[d.tiers.length - 1];
    const from = Number(last.from);
    const to = Number(last.to);
    if (d.tiers.length >= 8) {
      this.toast('最多 8 个阶梯阶段');
      return;
    }
    if (!isFinite(from) || !isFinite(to) || to - from < 0.6) {
      this.toast('最后一段过窄，无法再拆分；可先调大配送半径');
      return;
    }
    const mid = Math.round(((from + to) / 2) * 10) / 10;
    this.patchFeeDraft((draft) => {
      const prev = draft.tiers[draft.tiers.length - 1];
      prev.to = String(mid);
      draft.tiers.push({ from: String(mid), to: String(to), fee: String(round2(Number(prev.fee || 0) + 2)) });
    });
  },

  onRemoveTier(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const d = this.data.feeDraft;
    if (!d) return;
    if (d.tiers.length <= 1) {
      this.toast('至少保留一个阶梯阶段');
      return;
    }
    this.patchFeeDraft((draft) => {
      const removed = draft.tiers[idx];
      draft.tiers.splice(idx, 1);
      if (idx === 0) draft.tiers[0].from = '0';
      else draft.tiers[idx - 1].to = removed.to;
      draft.tiers[draft.tiers.length - 1].to = draft.radius;
    });
  },

  onHeavyInput(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value || '';
    if (['from', 'to', 'add'].indexOf(field) === -1) return;
    if (field === 'to' && idx === this.data.feeDraft.heavyTiers.length - 1) return;
    this.patchFeeDraft((d) => {
      if (!d.heavyTiers[idx]) return;
      d.heavyTiers[idx][field] = value;
      if (field === 'to') d.heavyTiers[idx + 1] && (d.heavyTiers[idx + 1].from = String(Number(value || 0) + 1));
    });
  },

  onAddHeavyTier() {
    const d = this.data.feeDraft;
    if (!d) return;
    if (d.heavyTiers.length >= 6) {
      this.toast('最多 6 个大单加价阶段');
      return;
    }
    const last = d.heavyTiers[d.heavyTiers.length - 1];
    const lastFrom = Number(last.from);
    if (String(last.from).trim() === '' || !/^\d+$/.test(String(last.from).trim()) || lastFrom < 1) {
      this.toast('请先填写最后一档起点份数（需为不小于 1 的整数）');
      return;
    }
    // 拆分最后一段：按上一档的份数跨度给最后一段补上终点，再追加新的「以上」档位
    let lastTo;
    if (String(last.to).trim() !== '') {
      lastTo = Number(last.to);
      if (!isFinite(lastTo) || lastTo < lastFrom) {
        this.toast('请先修正最后一档的起止份数');
        return;
      }
    } else {
      const prev = d.heavyTiers[d.heavyTiers.length - 2];
      let span = 10;
      if (prev && /^\d+$/.test(String(prev.from).trim()) && /^\d+$/.test(String(prev.to).trim())) {
        const pf = Number(prev.from);
        const pt = Number(prev.to);
        if (pt >= pf) span = pt - pf + 1;
      }
      lastTo = lastFrom + Math.max(1, span) - 1;
    }
    this.patchFeeDraft((draft) => {
      const prevLast = draft.heavyTiers[draft.heavyTiers.length - 1];
      prevLast.to = String(lastTo);
      draft.heavyTiers.push({
        from: String(lastTo + 1),
        to: '',
        add: String(round2(Number(prevLast.add || 0) + 2)),
      });
    });
  },

  onRemoveHeavyTier(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const d = this.data.feeDraft;
    if (!d) return;
    if (d.heavyTiers.length <= 1) {
      this.toast('至少保留一个大单加价阶段');
      return;
    }
    this.patchFeeDraft((draft) => {
      const removed = draft.heavyTiers[idx];
      draft.heavyTiers.splice(idx, 1);
      if (idx === 0) draft.heavyTiers[0].from = '1';
      else if (removed.to === '') draft.heavyTiers[draft.heavyTiers.length - 1].to = '';
      else draft.heavyTiers[idx - 1].to = removed.to;
    });
  },

  validateFeeDraft(d) {
    const radius = round2(Number(d.radius));
    if (String(d.radius).trim() === '' || !isFinite(radius) || radius < 0.5 || radius > 10) {
      return { error: '配送半径需为 0.5–10 km 的数字' };
    }
    const diffCap = round2(Number(d.diffCap));
    if (String(d.diffCap).trim() === '' || !isFinite(diffCap) || diffCap < 0 || diffCap > 100) {
      return { error: '差价承担上限需为 0–100 的数字' };
    }
    const tipCap = round2(Number(d.tipCap));
    if (String(d.tipCap).trim() === '' || !isFinite(tipCap) || tipCap < 0 || tipCap > 100) {
      return { error: '单笔小费上限需为 0–100 的数字' };
    }
    if (!d.tiers.length) return { error: '至少需要一个阶梯配送费阶段' };

    const tiers = [];
    for (let i = 0; i < d.tiers.length; i++) {
      const t = d.tiers[i];
      const from = round2(Number(t.from));
      const to = round2(Number(t.to));
      const fee = round2(Number(t.fee));
      const label = `第 ${i + 1} 段阶梯`;
      if (String(t.from).trim() === '' || !isFinite(from) || from < 0) return { error: `${label}起点需为不小于 0 的数字` };
      if (String(t.to).trim() === '' || !isFinite(to)) return { error: `${label}终点需为数字` };
      if (to <= from) return { error: `${label}终点需大于起点` };
      if (String(t.fee).trim() === '' || !isFinite(fee) || fee < 0) return { error: `${label}配送费需为不小于 0 的数字` };
      if (to > radius + 0.0001) return { error: `${label}终点不能超过配送半径 ${shared.formatNumber(radius)} km` };
      if (i === 0 && Math.abs(from) > 0.0001) return { error: '阶梯配送费需从 0 km 起' };
      if (i > 0 && Math.abs(from - tiers[i - 1].to) > 0.0001) {
        return { error: `${label}起点需等于上一段终点（${shared.formatNumber(tiers[i - 1].to)} km）` };
      }
      tiers.push({ from, to, fee });
    }
    if (Math.abs(tiers[tiers.length - 1].to - radius) > 0.0001) {
      return { error: `最后一段阶梯终点需等于配送半径 ${shared.formatNumber(radius)} km` };
    }

    const heavyTiers = [];
    for (let i = 0; i < d.heavyTiers.length; i++) {
      const t = d.heavyTiers[i];
      const isLast = i === d.heavyTiers.length - 1;
      const label = `第 ${i + 1} 档大单加价`;
      const from = Number(t.from);
      const add = round2(Number(t.add));
      if (String(t.from).trim() === '' || !/^\d+$/.test(String(t.from).trim()) || from < 1) return { error: `${label}起点需为不小于 1 的整数份数` };
      if (String(t.add).trim() === '' || !isFinite(add) || add < 0) return { error: `${label}加价金额需为不小于 0 的数字` };
      if (i === 0 && from > 50) return { error: '首档起点份数不宜超过 50 份' };
      if (i > 0 && from !== heavyTiers[i - 1].to + 1) {
        return { error: `${label}起点需等于上一档终点份数 + 1（${heavyTiers[i - 1].to + 1} 份）` };
      }
      if (isLast) {
        heavyTiers.push({ from, to: null, add });
      } else {
        const to = Number(t.to);
        if (String(t.to).trim() === '' || !/^\d+$/.test(String(t.to).trim()) || to < from) {
          return { error: `${label}终点需为不小于起点的整数份数` };
        }
        heavyTiers.push({ from, to, add });
      }
    }

    return {
      value: {
        radius,
        tiers,
        heavyFee: { tiers: heavyTiers },
        diffCap,
        tipCap,
      },
    };
  },

  onFeeSave() {
    const d = this.data.feeDraft;
    if (!d) return;
    const res = this.validateFeeDraft(d);
    if (res.error) {
      this.setData({ feeError: res.error });
      this.toast(res.error);
      return;
    }
    const db = store.load();
    const shop = Object.assign({}, db.shop, res.value);
    store.saveShop(shop);
    this.loadFromDb();
    this.toast('送费设置已保存');
  },

  /* ---------------- 配送费浮动规则 ---------------- */

  syncRuleViews() {
    const rules = this.data.rulesEditing ? this.rawRules() : store.load().shop.feeRules;
    this.setData({ rules: rules.map(buildRuleView) });
  },

  rawRules() {
    return this.draftRules || [];
  },

  updateDraftRule(id, mutator) {
    const list = cloneRules(this.draftRules);
    const rule = list.find((r) => r.id === id);
    if (!rule) return;
    mutator(rule);
    this.draftRules = list;
    this.setData({ rules: list.map(buildRuleView), ruleError: '' });
  },

  onRulesEditTap() {
    if (this.data.rulesEditing) {
      this.onRulesDone();
      return;
    }
    const db = store.load();
    this.draftRules = cloneRules(db.shop.feeRules);
    this.setData({ rulesEditing: true, ruleError: '', feeEditing: false, feeDraft: null, feeError: '' });
    this.syncRuleViews();
  },

  onRuleToggle(e) {
    const id = e.currentTarget.dataset.id;
    const on = !!e.detail.value;
    if (this.data.rulesEditing) {
      this.updateDraftRule(id, (r) => {
        r.enabled = on;
      });
      return;
    }
    const db = store.load();
    const rule = db.shop.feeRules.find((r) => r.id === id);
    if (!rule) return;
    rule.enabled = on;
    store.saveShop(db.shop);
    this.setData({ vm: this.buildVm(db.shop), rules: db.shop.feeRules.map(buildRuleView) });
    this.toast(on ? `已开启规则「${rule.name}」` : `已关闭规则「${rule.name}」`);
  },

  onRuleAdd() {
    if (!this.data.rulesEditing) return;
    const id = 'r' + Date.now();
    this.draftRules = this.rawRules().concat([
      { id, name: '新规则', enabled: false, start: '22:00', end: '06:00', days: ALL_DAYS.slice(), dateFrom: '', dateTo: '', mode: 'fixed', value: '2' },
    ]);
    this.setData({ rules: this.draftRules.map(buildRuleView), ruleError: '' });
  },

  onRuleRemove(e) {
    if (!this.data.rulesEditing) return;
    const id = e.currentTarget.dataset.id;
    this.draftRules = this.rawRules().filter((r) => r.id !== id);
    this.setData({ rules: this.draftRules.map(buildRuleView), ruleError: '' });
  },

  onRuleNameInput(e) {
    const id = e.currentTarget.dataset.id;
    const value = (e.detail.value || '').slice(0, 12);
    this.updateDraftRule(id, (r) => {
      r.name = value;
    });
  },

  onRuleTimeChange(e) {
    const id = e.currentTarget.dataset.id;
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value;
    if (field !== 'start' && field !== 'end') return;
    if (!TIME_RE.test(value)) return;
    this.updateDraftRule(id, (r) => {
      r[field] = value;
    });
  },

  onRuleDayToggle(e) {
    const id = e.currentTarget.dataset.id;
    const v = Number(e.currentTarget.dataset.v);
    this.updateDraftRule(id, (r) => {
      const days = r.days.slice();
      const idx = days.indexOf(v);
      if (idx >= 0) days.splice(idx, 1);
      else days.push(v);
      r.days = normDays(days);
    });
  },

  onRuleDaysQuick(e) {
    const id = e.currentTarget.dataset.id;
    const preset = e.currentTarget.dataset.preset;
    const map = { all: ALL_DAYS, workday: [1, 2, 3, 4, 5], weekend: [6, 0] };
    if (!map[preset]) return;
    this.updateDraftRule(id, (r) => {
      r.days = map[preset].slice();
    });
  },

  onRuleDateToggle(e) {
    const id = e.currentTarget.dataset.id;
    this.updateDraftRule(id, (r) => {
      if (r.dateOpen || r.dateFrom || r.dateTo) {
        r.dateOpen = false;
        r.dateFrom = '';
        r.dateTo = '';
      } else {
        r.dateOpen = true;
      }
    });
  },

  onRuleDateChange(e) {
    const id = e.currentTarget.dataset.id;
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value;
    if (field !== 'dateFrom' && field !== 'dateTo') return;
    if (!DATE_RE.test(value)) return;
    this.updateDraftRule(id, (r) => {
      r[field] = value;
      r.dateOpen = true;
    });
  },

  onRuleModeTap(e) {
    const id = e.currentTarget.dataset.id;
    const mode = e.currentTarget.dataset.mode === 'percent' ? 'percent' : 'fixed';
    this.updateDraftRule(id, (r) => {
      r.mode = mode;
    });
  },

  onRuleValueInput(e) {
    const id = e.currentTarget.dataset.id;
    const raw = (e.detail.value || '').replace(/[^\d.]/g, '');
    this.updateDraftRule(id, (r) => {
      r.value = raw;
    });
  },

  validateRules(list) {
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const name = String(r.name || '').trim();
      const label = name || `第 ${i + 1} 条规则`;
      if (!name) return { error: `第 ${i + 1} 条规则名称不能为空` };
      if (name.length > 12) return { error: `「${name}」名称最多 12 个字` };
      if (!TIME_RE.test(r.start || '') || !TIME_RE.test(r.end || '')) return { error: `「${label}」请填写生效时段` };
      if (r.start === r.end) return { error: `「${label}」开始与结束时间不能相同` };
      const days = normDays(r.days);
      if (!days.length) return { error: `「${label}」请至少选择一天生效星期` };
      const dateFrom = String(r.dateFrom || '').trim();
      const dateTo = String(r.dateTo || '').trim();
      if (dateFrom && !DATE_RE.test(dateFrom)) return { error: `「${label}」生效开始日期格式不正确` };
      if (dateTo && !DATE_RE.test(dateTo)) return { error: `「${label}」生效结束日期格式不正确` };
      if (dateFrom && dateTo && dateFrom > dateTo) return { error: `「${label}」生效日期段不合法（开始不能晚于结束）` };
      const raw = String(r.value === undefined || r.value === null ? '' : r.value).trim();
      const v = Number(raw);
      if (raw === '' || !isFinite(v) || v < 0) return { error: `「${label}」请填写正确的浮动数值` };
      if (r.mode === 'percent' && v > 100) return { error: `「${label}」按比例上浮请填写 0–100 的数值` };
      if (r.mode !== 'percent' && v > 999) return { error: `「${label}」固定加价请填写 999 元以内的数值` };
    }
    return {
      value: list.map((r) => ({
        id: r.id,
        name: String(r.name).trim(),
        enabled: !!r.enabled,
        start: r.start,
        end: r.end,
        days: normDays(r.days),
        dateFrom: String(r.dateFrom || '').trim(),
        dateTo: String(r.dateTo || '').trim(),
        mode: r.mode === 'percent' ? 'percent' : 'fixed',
        value: round2(Number(r.value)),
      })),
    };
  },

  onRulesDone() {
    if (!this.data.rulesEditing) return;
    const res = this.validateRules(this.rawRules());
    if (res.error) {
      this.setData({ ruleError: res.error });
      this.toast(res.error);
      return;
    }
    const db = store.load();
    db.shop.feeRules = res.value;
    store.saveShop(db.shop);
    this.draftRules = null;
    this.loadFromDb();
    this.toast('浮动规则已保存');
  },
});
