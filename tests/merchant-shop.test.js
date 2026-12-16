'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, ev, inputEv } = require('./helpers/mini-runtime');

const DB_KEY = 'wb_merchant_db_v1';
const SHOP = 'merchant/pages/shop/index.js';

function shopOf(storage) {
  return JSON.parse(JSON.stringify(storage[DB_KEY])).shop;
}

function bootShop(storage) {
  const rt = loadPage(SHOP, { storage });
  rt.page.onShow();
  return rt;
}

test('门店设置：只读视图展示默认配置与阶梯参考价', () => {
  const storage = {};
  const { page } = bootShop(storage);
  assert.equal(page.data.shop.minPrice, '20');
  assert.equal(page.data.shop.packFee, '2');
  assert.equal(page.data.shop.autoReady, true);
  assert.equal(page.data.shop.autoReadyMin, '10');
  assert.equal(page.data.shop.openTime, '10:00');
  assert.equal(page.data.shop.closeTime, '22:00');
  assert.equal(page.data.feeEditing, false);
  assert.equal(page.data.rulesEditing, false);

  const vm = page.data.vm;
  assert.equal(vm.radiusText, '5 km');
  assert.equal(vm.diffCapText, '¥2');
  assert.equal(vm.tipCapText, '¥5');
  assert.deepEqual(vm.tiers.map((t) => [t.rangeText, t.finalText, t.adjusted]), [
    ['0–1.5 km', '¥4', false],
    ['1.5–3 km', '¥6', false],
    ['3–5 km', '¥8', false],
  ]);
  assert.equal(vm.heavyText, '前 8 份免费：9–15 份 +¥3、16–25 份 +¥6、26–以上 份 +¥10');
  assert.equal(vm.rulesSummary, '已开启规则：无（当前按基础配送费）');

  assert.equal(page.data.rules.length, 1);
  const r = page.data.rules[0];
  assert.equal(r.name, '夜间配送');
  assert.equal(r.enabled, false);
  assert.equal(r.condText, '22:00–次日06:00 · 每天');
  assert.equal(r.actionText, '配送费固定 +¥2');
});

test('营业设置：修改即生效，非法输入失焦校验后回退并提示', () => {
  const storage = {};
  const { page } = bootShop(storage);

  page.onOpenChange({ detail: { value: false } });
  assert.equal(shopOf(storage).open, false);
  assert.equal(page.data.shop.open, false);
  assert.equal(page.data.toastText, '已暂停营业');
  page.onOpenChange({ detail: { value: true } });
  assert.equal(shopOf(storage).open, true);

  page.onTimeChange({ currentTarget: { dataset: { field: 'openTime' } }, detail: { value: '09:30' } });
  assert.equal(shopOf(storage).openTime, '09:30');
  assert.equal(shopOf(storage).hours, '09:30–22:00');
  page.onTimeChange({ currentTarget: { dataset: { field: 'closeTime' } }, detail: { value: '23:00' } });
  assert.equal(shopOf(storage).hours, '09:30–23:00');

  // 起送金额：非法 → 回退 20 并提示
  page.onBasicInput(ev({ field: 'minPrice' }, { detail: { value: 'abc' } }));
  assert.equal(page.data.shop.minPrice, 'abc');
  page.onBasicBlur(ev({ field: 'minPrice' }, { detail: { value: 'abc' } }));
  assert.match(page.data.toastText, /起送金额需为 0–999 的数字/);
  assert.equal(shopOf(storage).minPrice, 20);
  assert.equal(page.data.shop.minPrice, '20');
  // 合法
  page.onBasicInput(ev({ field: 'minPrice' }, { detail: { value: '15.5' } }));
  page.onBasicBlur(ev({ field: 'minPrice' }, { detail: { value: '15.5' } }));
  assert.equal(shopOf(storage).minPrice, 15.5);
  assert.equal(page.data.shop.minPrice, '15.5');

  // 打包费可设 0 元不收；非法负数/超限回退
  page.onBasicBlur(ev({ field: 'packFee' }, { detail: { value: '0' } }));
  assert.equal(shopOf(storage).packFee, 0);
  assert.equal(page.data.shop.packFee, '0');
  page.onBasicInput(ev({ field: 'packFee' }, { detail: { value: '100' } }));
  page.onBasicBlur(ev({ field: 'packFee' }, { detail: { value: '100' } }));
  assert.match(page.data.toastText, /打包费需为 0–99 的数字/);
  assert.equal(shopOf(storage).packFee, 0);

  // 公告
  page.onBasicInput(ev({ field: 'notice' }, { detail: { value: '  新公告：今日加料半价  ' } }));
  page.onBasicBlur(ev({ field: 'notice' }, { detail: { value: '  新公告：今日加料半价  ' } }));
  assert.equal(shopOf(storage).notice, '新公告：今日加料半价');

  // 自动出餐
  page.onAutoReadyChange({ detail: { value: false } });
  assert.equal(shopOf(storage).autoReady, false);
  assert.equal(page.data.toastText, '已关闭自动出餐');
  page.onAutoReadyChange({ detail: { value: true } });
  assert.equal(shopOf(storage).autoReady, true);
  page.onBasicBlur(ev({ field: 'autoReadyMin' }, { detail: { value: '0' } }));
  assert.match(page.data.toastText, /自动出餐时间需为 1–120 的整数（分钟）/);
  assert.equal(shopOf(storage).autoReadyMin, 10);
  page.onBasicBlur(ev({ field: 'autoReadyMin' }, { detail: { value: '121' } }));
  assert.equal(shopOf(storage).autoReadyMin, 10);
  page.onBasicBlur(ev({ field: 'autoReadyMin' }, { detail: { value: '15' } }));
  assert.equal(shopOf(storage).autoReadyMin, 15);
  assert.equal(page.data.shop.autoReadyMin, '15');
});

test('送费设置：进入编辑 / 取消恢复 / 半径与阶梯联动 / 校验规则 / 保存', () => {
  const storage = {};
  const { page } = bootShop(storage);

  page.onFeeEdit();
  assert.equal(page.data.feeEditing, true);
  assert.equal(page.data.feeDraft.radius, '5');
  assert.deepEqual(page.data.feeDraft.tiers, [
    { from: '0', to: '1.5', fee: '4' },
    { from: '1.5', to: '3', fee: '6' },
    { from: '3', to: '5', fee: '8' },
  ]);
  assert.equal(page.data.feeDraft.heavyTiers.length, 3);
  assert.deepEqual(page.data.feeDraft.heavyTiers[2], { from: '26', to: '', add: '10' });

  // 取消恢复原值
  page.onFeeFieldInput(ev({ field: 'radius' }, { detail: { value: '4' } }));
  assert.equal(page.data.feeDraft.tiers[2].to, '4', '改半径时最后一段自动跟随');
  page.onFeeCancel();
  assert.equal(page.data.feeEditing, false);
  assert.equal(shopOf(storage).radius, 5);

  // 进入编辑并逐项破坏校验
  page.onFeeEdit();
  page.onFeeFieldInput(ev({ field: 'radius' }, { detail: { value: 'abc' } }));
  page.onFeeSave();
  assert.match(page.data.feeError, /配送半径需为 0\.5–10 km 的数字/);
  assert.equal(page.data.feeEditing, true);
  assert.equal(shopOf(storage).radius, 5);

  page.onFeeFieldInput(ev({ field: 'radius' }, { detail: { value: '5' } }));
  assert.equal(page.data.feeDraft.tiers[2].to, '5');

  // 不是从 0 km 起
  page.onTierInput(ev({ idx: 0, field: 'from' }, { detail: { value: '1' } }));
  page.onFeeSave();
  assert.match(page.data.feeError, /阶梯配送费需从 0 km 起/);
  page.onTierInput(ev({ idx: 0, field: 'from' }, { detail: { value: '0' } }));

  // 首尾不衔接
  page.onTierInput(ev({ idx: 1, field: 'from' }, { detail: { value: '1.8' } }));
  page.onFeeSave();
  assert.match(page.data.feeError, /第 2 段阶梯起点需等于上一段终点（1\.5 km）/);
  page.onTierInput(ev({ idx: 1, field: 'from' }, { detail: { value: '1.5' } }));

  // 超过配送半径
  page.onTierInput(ev({ idx: 1, field: 'to' }, { detail: { value: '6' } }));
  page.onFeeSave();
  assert.match(page.data.feeError, /第 2 段阶梯终点不能超过配送半径 5 km/);
  page.onTierInput(ev({ idx: 1, field: 'to' }, { detail: { value: '3' } }));

  // 最后一段终点不等于半径（改半径后把最后一段改小）
  page.onFeeFieldInput(ev({ field: 'radius' }, { detail: { value: '6' } }));
  assert.equal(page.data.feeDraft.tiers[2].to, '6');
  page.onFeeFieldInput(ev({ field: 'radius' }, { detail: { value: '5' } }));
  assert.equal(page.data.feeDraft.tiers[2].to, '5');

  // 差价上限 / 小费上限
  page.onFeeFieldInput(ev({ field: 'diffCap' }, { detail: { value: '-1' } }));
  page.onFeeSave();
  assert.match(page.data.feeError, /差价承担上限需为 0–100 的数字/);
  page.onFeeFieldInput(ev({ field: 'diffCap' }, { detail: { value: '3' } }));
  page.onFeeFieldInput(ev({ field: 'tipCap' }, { detail: { value: '6' } }));

  // 保存成功
  page.onFeeSave();
  assert.equal(page.data.feeEditing, false);
  assert.equal(page.data.feeError, '');
  assert.equal(page.data.toastText, '送费设置已保存');
  const s = shopOf(storage);
  assert.equal(s.radius, 5);
  assert.equal(s.diffCap, 3);
  assert.equal(s.tipCap, 6);
  assert.deepEqual(s.tiers, [
    { from: 0, to: 1.5, fee: 4 },
    { from: 1.5, to: 3, fee: 6 },
    { from: 3, to: 5, fee: 8 },
  ]);
  assert.equal(page.data.vm.diffCapText, '¥3');
  assert.equal(page.data.vm.tipCapText, '¥6');
});

test('送费设置：阶梯阶段添加（拆分最后一段）/ 删除合并；大单档位添加（拆分跨度）/ 删除与校验', () => {
  const storage = {};
  const { page } = bootShop(storage);
  page.onFeeEdit();

  // 阶梯：默认拆最后一段 3–5 → 3–4 ¥8（保留原价）+ 4–5 ¥10（原价 +2）
  page.onAddTier();
  assert.equal(page.data.feeDraft.tiers.length, 4);
  assert.deepEqual(page.data.feeDraft.tiers[2], { from: '3', to: '4', fee: '8' });
  assert.deepEqual(page.data.feeDraft.tiers[3], { from: '4', to: '5', fee: '10' });
  // 再拆 4–5 → 4–4.5 ¥10 + 4.5–5 ¥12
  page.onAddTier();
  assert.equal(page.data.feeDraft.tiers.length, 5);
  assert.deepEqual(page.data.feeDraft.tiers[3], { from: '4', to: '4.5', fee: '10' });
  assert.deepEqual(page.data.feeDraft.tiers[4], { from: '4.5', to: '5', fee: '12' });
  // 4.5–5 跨度 0.5 < 0.6，不可再拆
  page.onAddTier();
  assert.match(page.data.toastText, /最后一段过窄/);
  assert.equal(page.data.feeDraft.tiers.length, 5);
  // 删除中间段 3–4 → 前一段（1.5–3）终点合并为 4
  page.onRemoveTier(ev({ idx: 2 }));
  assert.deepEqual(page.data.feeDraft.tiers.map((t) => `${t.from}-${t.to}:${t.fee}`), ['0-1.5:4', '1.5-4:6', '4-4.5:10', '4.5-5:12']);
  page.onFeeSave();
  assert.equal(page.data.toastText, '送费设置已保存');
  assert.equal(shopOf(storage).tiers.length, 4);
  assert.deepEqual(shopOf(storage).tiers[3], { from: 4.5, to: 5, fee: 12 });

  // 大单档位：新增按上一档跨度拆分最后一段：9–15 / 16–25 / 26–35 +¥10 / 36 以上 +¥12
  page.onFeeEdit();
  page.onAddHeavyTier();
  assert.deepEqual(page.data.feeDraft.heavyTiers, [
    { from: '9', to: '15', add: '3' },
    { from: '16', to: '25', add: '6' },
    { from: '26', to: '35', add: '10' },
    { from: '36', to: '', add: '12' },
  ]);
  // 起点不连续校验
  page.onHeavyInput(ev({ idx: 1, field: 'from' }, { detail: { value: '17' } }));
  page.onFeeSave();
  assert.match(page.data.feeError, /第 2 档大单加价起点需等于上一档终点份数 \+ 1（16 份）/);
  page.onHeavyInput(ev({ idx: 1, field: 'from' }, { detail: { value: '16' } }));

  // 最后一段不能编辑终点，输入被忽略（保持为空）
  page.onHeavyInput(ev({ idx: 3, field: 'to' }, { detail: { value: '50' } }));
  assert.equal(page.data.feeDraft.heavyTiers[3].to, '');

  page.onFeeSave();
  assert.equal(page.data.toastText, '送费设置已保存');
  const hf = shopOf(storage).heavyFee;
  assert.deepEqual(hf.tiers, [
    { from: 9, to: 15, add: 3 },
    { from: 16, to: 25, add: 6 },
    { from: 26, to: 35, add: 10 },
    { from: 36, to: null, add: 12 },
  ]);
  assert.match(page.data.vm.heavyText, /36–以上 份 \+¥12/);

  // 删除最后一段（以上）→ 上一段变为「以上」
  page.onFeeEdit();
  page.onRemoveHeavyTier(ev({ idx: 3 }));
  assert.deepEqual(page.data.feeDraft.heavyTiers[2], { from: '26', to: '', add: '10' });
  // 起点为空校验
  page.onHeavyInput(ev({ idx: 2, field: 'from' }, { detail: { value: '' } }));
  page.onFeeSave();
  assert.match(page.data.feeError, /第 3 档大单加价起点需为不小于 1 的整数份数/);
  page.onHeavyInput(ev({ idx: 2, field: 'from' }, { detail: { value: '26' } }));
  page.onFeeSave();
  assert.equal(page.data.toastText, '送费设置已保存');
  assert.deepEqual(shopOf(storage).heavyFee.tiers.map((t) => [t.from, t.to, t.add]), [[9, 15, 3], [16, 25, 6], [26, null, 10]]);

  // 不能删到只剩空
  page.onFeeEdit();
  page.onRemoveHeavyTier(ev({ idx: 2 }));
  page.onRemoveHeavyTier(ev({ idx: 1 }));
  page.onRemoveHeavyTier(ev({ idx: 0 }));
  assert.match(page.data.toastText, /至少保留一个大单加价阶段/);
  assert.equal(page.data.feeDraft.heavyTiers.length, 1);

  // 删除第一段阶梯 → 下一段起点归 0
  page.onRemoveTier(ev({ idx: 0 }));
  page.onRemoveTier(ev({ idx: 0 }));
  page.onRemoveTier(ev({ idx: 0 }));
  page.onRemoveTier(ev({ idx: 0 }));
  assert.match(page.data.toastText, /至少保留一个阶梯阶段/);
  assert.equal(page.data.feeDraft.tiers.length, 1);
  assert.equal(page.data.feeDraft.tiers[0].from, '0');
});

test('浮动规则：只读卡片开关即时生效，阶梯参考价按已开启规则取最高价（不叠加）', () => {
  const storage = {};
  const { page } = bootShop(storage);

  // 开启夜间配送（+¥2）
  page.onRuleToggle(ev({ id: 'r1' }, { detail: { value: true } }));
  assert.equal(shopOf(storage).feeRules[0].enabled, true);
  assert.match(page.data.vm.rulesSummary, /已开启规则：夜间配送/);
  assert.deepEqual(page.data.vm.tiers.map((t) => [t.finalText, t.adjusted]), [
    ['¥6', true],
    ['¥8', true],
    ['¥10', true],
  ]);
  assert.equal(page.data.vm.tiers[1].baseText, '¥6');
  assert.equal(page.data.vm.tiers[1].ruleText, '含浮动：夜间配送');

  // 新增一条固定 +¥1.5 的规则并开启：¥6 + 1.5 = ¥7.5 > ¥8? 不，¥7.5 < ¥8，仍取 ¥8（不叠加）
  page.onRulesEditTap();
  assert.equal(page.data.rulesEditing, true);
  page.onRuleAdd();
  assert.equal(page.data.rules.length, 2);
  const newId = page.data.rules[1].id;
  page.onRuleNameInput(ev({ id: newId }, { detail: { value: '午市加价' } }));
  page.onRuleValueInput(ev({ id: newId }, { detail: { value: '1.5' } }));
  page.onRulesEditTap(); // 完成
  assert.equal(page.data.rulesEditing, false);
  assert.equal(page.data.toastText, '浮动规则已保存');
  assert.equal(shopOf(storage).feeRules.length, 2);

  page.onRuleToggle(ev({ id: newId }, { detail: { value: true } }));
  const tier2 = page.data.vm.tiers.find((t) => t.rangeText === '1.5–3 km');
  assert.equal(tier2.finalText, '¥8', '一条 +¥2 与一条 +¥1.5 同时命中取最高价，不叠加');
  assert.equal(tier2.ruleText, '含浮动：夜间配送');

  // 午市加价改为 +¥3 → 基础 ¥6 + 3 = ¥9 > ¥8
  page.onRulesEditTap();
  page.onRuleValueInput(ev({ id: newId }, { detail: { value: '3' } }));
  page.onRulesEditTap();
  const t2 = page.data.vm.tiers.find((t) => t.rangeText === '1.5–3 km');
  assert.equal(t2.finalText, '¥9');
  assert.equal(t2.ruleText, '含浮动：午市加价');
  assert.match(page.data.vm.rulesSummary, /午市加价、夜间配送|夜间配送、午市加价/);
});

test('浮动规则编辑态：改名 / 时段 / 星期 / 日期段 / 方式 / 数值校验与保存；离开页面自动退出丢弃', () => {
  const storage = {};
  const { page } = bootShop(storage);
  page.onRulesEditTap();
  assert.equal(page.data.rulesEditing, true);
  assert.equal(page.data.rules[0].name, '夜间配送');

  // 名称必填
  page.onRuleNameInput(ev({ id: 'r1' }, { detail: { value: '   ' } }));
  page.onRulesEditTap();
  assert.equal(page.data.ruleError, '第 1 条规则名称不能为空');
  assert.equal(page.data.rulesEditing, true);

  page.onRuleNameInput(ev({ id: 'r1' }, { detail: { value: '夜间加价' } }));
  assert.equal(page.data.ruleError, '');

  // 时段相同非法
  page.onRuleTimeChange(ev({ id: 'r1', field: 'start' }, { detail: { value: '23:00' } }));
  page.onRuleTimeChange(ev({ id: 'r1', field: 'end' }, { detail: { value: '23:00' } }));
  page.onRulesEditTap();
  assert.equal(page.data.ruleError, '「夜间加价」开始与结束时间不能相同');
  page.onRuleTimeChange(ev({ id: 'r1', field: 'end' }, { detail: { value: '05:00' } }));
  assert.equal(page.data.rules[0].condText, '23:00–次日05:00 · 每天');

  // 星期：取消周一 → 6 天；快捷工作日
  page.onRuleDayToggle(ev({ id: 'r1', v: '1' }));
  assert.deepEqual(page.data.rules[0].days, [2, 3, 4, 5, 6, 0]);
  assert.match(page.data.rules[0].condText, /周二、周三、周四、周五、周六、周日/);
  page.onRuleDaysQuick(ev({ id: 'r1', preset: 'workday' }));
  assert.deepEqual(page.data.rules[0].days, [1, 2, 3, 4, 5]);
  assert.match(page.data.rules[0].condText, /工作日/);
  // 全部取消 → 校验至少一天
  for (const d of [1, 2, 3, 4, 5]) page.onRuleDayToggle(ev({ id: 'r1', v: String(d) }));
  page.onRulesEditTap();
  assert.equal(page.data.ruleError, '「夜间加价」请至少选择一天生效星期');
  page.onRuleDaysQuick(ev({ id: 'r1', preset: 'workday' }));

  // 方式：按比例上浮，数值上限 100
  page.onRuleModeTap(ev({ id: 'r1', mode: 'percent' }));
  page.onRuleValueInput(ev({ id: 'r1' }, { detail: { value: '150' } }));
  page.onRulesEditTap();
  assert.equal(page.data.ruleError, '「夜间加价」按比例上浮请填写 0–100 的数值');
  page.onRuleValueInput(ev({ id: 'r1' }, { detail: { value: '' } }));
  page.onRulesEditTap();
  assert.equal(page.data.ruleError, '「夜间加价」请填写正确的浮动数值');
  page.onRuleValueInput(ev({ id: 'r1' }, { detail: { value: '20' } }));

  // 日期段：展开 → 起止非法 → 修正
  page.onRuleDateToggle(ev({ id: 'r1' }));
  assert.equal(page.data.rules[0].dateOpen, true);
  page.onRuleDateChange(ev({ id: 'r1', field: 'dateFrom' }, { detail: { value: '2026-12-20' } }));
  page.onRuleDateChange(ev({ id: 'r1', field: 'dateTo' }, { detail: { value: '2026-12-19' } }));
  page.onRulesEditTap();
  assert.equal(page.data.ruleError, '「夜间加价」生效日期段不合法（开始不能晚于结束）');
  page.onRuleDateChange(ev({ id: 'r1', field: 'dateTo' }, { detail: { value: '2026-12-22' } }));
  assert.match(page.data.rules[0].condText, / · 2026-12-20 至 2026-12-22$/);

  page.onRulesEditTap();
  assert.equal(page.data.rulesEditing, false);
  assert.equal(page.data.ruleError, '');
  assert.equal(page.data.toastText, '浮动规则已保存');
  const saved = shopOf(storage).feeRules[0];
  assert.deepEqual(saved, {
    id: 'r1',
    name: '夜间加价',
    enabled: false,
    start: '23:00',
    end: '05:00',
    days: [1, 2, 3, 4, 5],
    dateFrom: '2026-12-20',
    dateTo: '2026-12-22',
    mode: 'percent',
    value: 20,
  });

  // 离开页面自动退出编辑态并丢弃未保存修改
  page.onRulesEditTap();
  page.onRuleNameInput(ev({ id: 'r1' }, { detail: { value: '临时改名' } }));
  page.onRuleAdd();
  assert.equal(page.data.rules.length, 2);
  page.onHide();
  assert.equal(page.data.rulesEditing, false);
  assert.equal(page.data.rules.length, 1);
  assert.equal(page.data.rules[0].name, '夜间加价');
  assert.equal(shopOf(storage).feeRules[0].name, '夜间加价');

  // 送费编辑态离开页面同样丢弃
  page.onFeeEdit();
  page.onFeeFieldInput(ev({ field: 'radius' }, { detail: { value: '8' } }));
  page.onHide();
  assert.equal(page.data.feeEditing, false);
  assert.equal(page.data.feeDraft, null);
  assert.equal(shopOf(storage).radius, 5);

  // 删除规则
  page.onRulesEditTap();
  page.onRuleRemove(ev({ id: 'r1' }));
  assert.equal(page.data.rules.length, 0);
  page.onRulesEditTap();
  assert.equal(page.data.rulesEditing, false);
  assert.deepEqual(shopOf(storage).feeRules, []);
  assert.equal(page.data.vm.rulesSummary, '已开启规则：无（当前按基础配送费）');
});
