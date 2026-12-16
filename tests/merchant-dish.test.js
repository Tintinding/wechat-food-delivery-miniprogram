'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, ev, inputEv } = require('./helpers/mini-runtime');

const DB_KEY = 'wb_merchant_db_v1';
const DISH = 'merchant/pages/dish/index.js';

function dbOf(storage) {
  return JSON.parse(JSON.stringify(storage[DB_KEY]));
}

function productOf(storage, id) {
  return dbOf(storage).products.find((p) => p.id === id);
}

test('菜品管理：总览 24 款、分类标签换行与数量、只读卡片摘要', () => {
  const storage = {};
  const { page } = loadPage(DISH, { storage });
  page.onShow();
  assert.equal(page.data.dishCat, 'all');
  assert.equal(page.data.total, 24);
  assert.equal(page.data.onList.length, 24);
  assert.equal(page.data.offList.length, 0);
  assert.deepEqual(page.data.cats.map((c) => `${c.name}:${c.count}`), ['总览:24', '招牌螺蛳粉:7', '卤味小吃:8', '饮品甜品:6', '超值套餐:3']);

  const p1 = page.data.onList.find((p) => p.id === 'p1');
  assert.equal(p1.priceText, '18');
  assert.equal(p1.specSummary, '规格：辣度（单选） / 加料（多选）');
  assert.deepEqual(
    dbOf(storage).products.find((p) => p.id === 'p1').specs.map((g) => `${g.name}:${g.multi}`),
    ['辣度:false', '加料:true'],
    '种子辣度单选、加料多选'
  );
  assert.equal(p1.image, '/assets/dishes/p1.svg');
  assert.equal(p1.catName, '招牌螺蛳粉');
  const p8 = page.data.onList.find((p) => p.id === '8');
  assert.equal(p8, undefined);
  const drink = page.data.onList.find((p) => p.id === 'p8');
  assert.equal(drink.specSummary, '无细分规格 · 点＋直接加购');
  const p4 = page.data.onList.find((p) => p.id === 'p4');
  assert.equal(p4.soldOut, true);

  page.onCatTap(ev({ id: 'c4' }));
  assert.equal(page.data.dishCat, 'c4');
  assert.equal(page.data.total, 3);
  assert.equal(page.data.onList[0].catName, '');
  assert.equal(page.data.cats.find((c) => c.id === 'c4').on, true);
});

test('菜品管理：新增分类（校验空、超长、重名），创建后切到新分类', () => {
  const storage = {};
  const { page } = loadPage(DISH, { storage });
  page.onShow();

  page.onAddCategoryTap();
  assert.equal(page.data.sheet.mode, 'category');
  page.onSaveCategory();
  assert.equal(page.data.sheet.error, '请填写分类名称');

  page.onCatNameInput({ detail: { value: '一二三四五六七八九' } });
  page.onSaveCategory();
  assert.equal(page.data.sheet.error, '分类名称最多 8 个字');

  page.onCatNameInput({ detail: { value: '招牌螺蛳粉' } });
  page.onSaveCategory();
  assert.equal(page.data.sheet.error, '已存在同名分类，请换一个名称');

  page.onCatNameInput({ detail: { value: ' 热销新品 ' } });
  page.onSaveCategory();
  assert.equal(page.data.sheet, null);
  assert.match(page.data.toastText, /已新增分类「热销新品」/);

  const db = dbOf(storage);
  assert.equal(db.categories.length, 5);
  const added = db.categories[4];
  assert.equal(added.name, '热销新品');
  assert.equal(page.data.dishCat, added.id);
  assert.equal(page.data.total, 0);
  assert.equal(page.data.cats.find((c) => c.id === added.id).on, true);

  // 重名再校验（切回总览后新增同名）
  page.onCatTap(ev({ id: 'all' }));
  page.onAddCategoryTap();
  page.onCatNameInput({ detail: { value: '热销新品' } });
  page.onSaveCategory();
  assert.equal(page.data.sheet.error, '已存在同名分类，请换一个名称');
});

test('菜品管理：在某分类下新增菜品（名称 / 价格 / 描述 / 主图 / 参考图上传上限 / 多级规格编辑 / 自动归入当前分类）', () => {
  const storage = {};
  const { page, calls } = loadPage(DISH, { storage, chooseMediaFiles: ['/tmp/a.png', '/tmp/b.png', '/tmp/c.png'] });
  page.onShow();
  page.onCatTap(ev({ id: 'c4' }));

  page.openNewDish();
  const sheet = page.data.sheet;
  assert.equal(sheet.mode, 'dish');
  assert.equal(sheet.page, 'main');
  assert.equal(sheet.draft.catId, 'c4', '在分类 tab 新增自动归入该分类');
  assert.equal(sheet.draft.onShelf, true);

  // 校验：名称、价格
  page.onSaveDish();
  assert.equal(page.data.sheet.error, '请填写菜品名称');
  page.onDishFieldInput(inputEv('name', '测试套餐'));
  page.onSaveDish();
  assert.equal(page.data.sheet.error, '请填写正确的价格（大于 0）');
  page.onDishFieldInput(inputEv('price', '0'));
  page.onSaveDish();
  assert.equal(page.data.sheet.error, '请填写正确的价格（大于 0）');
  page.onDishFieldInput(inputEv('price', '1000'));
  page.onSaveDish();
  assert.equal(page.data.sheet.error, '价格请填写 999 元以内');
  page.onDishFieldInput(inputEv('price', '19.9'));
  page.onDishFieldInput(inputEv('desc', '好吃不贵，套餐含饮品'));

  // 主图上传 / 移除
  page.onChooseMainImage();
  assert.equal(page.data.sheet.draft.image, '/tmp/a.png');
  page.onRemoveMainImage();
  assert.equal(page.data.sheet.draft.image, '');
  page.onChooseMainImage();
  assert.equal(page.data.sheet.draft.image, '/tmp/a.png');

  // 参考图：slots=5，mock 一次返回 3 张 → 3 张；再选 slots=2，返回 3 张 → 截断为 5 张并提示
  page.onChooseRefImage();
  assert.equal(page.data.sheet.refCount, 3);
  assert.equal(page.data.sheet.canAddRef, true);
  page.onChooseRefImage();
  assert.equal(page.data.sheet.refCount, 5);
  assert.equal(page.data.sheet.canAddRef, false);
  assert.match(page.data.toastText, /最多上传 5 张参考图，已保留前 5 张/);
  page.onChooseRefImage();
  assert.equal(calls.chooseMediaCalls.length, 4, '已满 5 张时不再拉起选图（2 次主图 + 2 次参考图）');
  page.onRemoveRefImage(ev({ idx: 1 }));
  assert.equal(page.data.sheet.refCount, 4);
  assert.equal(page.data.sheet.canAddRef, true);

  // 规格：主界面 → 分组页 → 选项页（三级）
  page.onAddSpecGroup();
  assert.equal(page.data.sheet.page, 'group');
  assert.equal(page.data.sheet.gi, 0);
  page.onSpecGroupNameInput({ detail: { value: '辣度' } });
  assert.equal(page.data.sheet.groupName, '辣度');

  page.onAddSpecOption();
  assert.equal(page.data.sheet.page, 'option');
  assert.equal(page.data.sheet.oi, 0);
  page.onSpecOptionNameInput({ detail: { value: '微辣' } });
  assert.equal(page.data.sheet.option.chargeOn, false);
  page.onSpecBack(ev({ page: 'group' }));
  assert.equal(page.data.sheet.page, 'group');
  assert.deepEqual(page.data.sheet.groupOptions.map((o) => `${o.name}:${o.addText}`), ['微辣:不加价']);

  page.onAddSpecOption();
  page.onSpecOptionNameInput({ detail: { value: '特辣' } });
  page.onOptionChargeChange({ detail: { value: true } });
  assert.equal(page.data.sheet.option.chargeOn, true);
  assert.equal(page.data.sheet.option.addCents, 100, '开启加价默认 ¥1');
  page.onOptionAddInput({ detail: { value: '2.5' } });
  assert.equal(page.data.sheet.option.addCents, 250);
  assert.equal(page.data.sheet.option.addInput, '2.5');
  page.onOptionChargeChange({ detail: { value: false } });
  assert.equal(page.data.sheet.option.addCents, 0);
  page.onOptionChargeChange({ detail: { value: true } });
  page.onOptionAddInput({ detail: { value: '2.5' } });
  page.onSpecBack(ev({ page: 'group' }));
  assert.deepEqual(page.data.sheet.groupOptions.map((o) => `${o.name}:${o.addText}`), ['微辣:不加价', '特辣:+¥2.5']);

  // 第三个空选项 + 第二个空分组：保存时应被过滤
  page.onAddSpecOption();
  page.onSpecBack(ev({ page: 'group' }));
  page.onAddSpecGroup();
  assert.equal(page.data.sheet.page, 'group');
  assert.equal(page.data.sheet.gi, 1);
  page.onSpecBack(ev({ page: 'main' }));
  assert.equal(page.data.sheet.specRows.length, 2);
  assert.deepEqual(page.data.sheet.specRows.map((r) => `${r.name}:${r.meta}`), ['辣度:2 个选项 · 最高 +¥2.5', '未命名分组:0 个选项 · 不加价']);

  page.onSaveDish();
  assert.equal(page.data.sheet, null);
  assert.match(page.data.toastText, /已新增菜品「测试套餐」/);
  const db = dbOf(storage);
  assert.equal(db.products.length, 25);
  const added = db.products.find((p) => p.name === '测试套餐');
  assert.ok(added);
  assert.equal(added.catId, 'c4');
  assert.equal(added.priceCents, 1990);
  assert.equal(added.desc, '好吃不贵，套餐含饮品');
  assert.equal(added.image, '/tmp/a.png');
  assert.equal(added.refImages.length, 4);
  assert.equal(added.onShelf, true);
  assert.equal(added.hasSpecs, true);
  assert.deepEqual(added.specs, [
    {
      name: '辣度',
      multi: false,
      options: [
        { name: '微辣', addCents: 0 },
        { name: '特辣', addCents: 250 },
      ],
    },
  ]);
  // 保存后仍留在当前分类 tab
  assert.equal(page.data.dishCat, 'c4');
  assert.equal(page.data.onList.some((p) => p.name === '测试套餐'), true);
  assert.equal(page.data.total, 4);
});

test('菜品管理：编辑菜品（规格加价、下架后沉底并归入已下架分组、重新上架）', () => {
  const storage = {};
  const { page } = loadPage(DISH, { storage });
  page.onShow();

  page.onEditDish(ev({ id: 'p1' }));
  assert.equal(page.data.sheet.draft.id, 'p1');
  assert.equal(page.data.sheet.draft.price, '18');
  assert.equal(page.data.sheet.draft.specs.length, 2);
  assert.deepEqual(page.data.sheet.draft.specs.map((g) => `${g.name}:${g.multi}`), ['辣度:false', '加料:true']);
  assert.deepEqual(page.data.sheet.specRows.map((r) => `${r.name}:${r.selectLabel}`), ['辣度:单选', '加料:多选']);

  // 修改「加料」分组的第一个选项（炸蛋 +¥3）为不加价
  page.onSpecGroupTap(ev({ gi: 1 }));
  assert.equal(page.data.sheet.page, 'group');
  assert.equal(page.data.sheet.groupName, '加料');
  // 选择方式：加料为多选，可切换单选再切回多选
  assert.equal(page.data.sheet.groupMulti, true, '加料为多选');
  page.onSpecGroupMultiTap(ev({ multi: '0' }));
  assert.equal(page.data.sheet.groupMulti, false);
  assert.equal(page.data.sheet.draft.specs[1].multi, false);
  page.onSpecGroupMultiTap(ev({ multi: '1' }));
  assert.equal(page.data.sheet.groupMulti, true);
  assert.equal(page.data.sheet.draft.specs[1].multi, true);
  page.onSpecOptionTap(ev({ oi: 0 }));
  assert.equal(page.data.sheet.option.name, '炸蛋');
  assert.equal(page.data.sheet.option.addCents, 300);
  page.onOptionChargeChange({ detail: { value: false } });
  assert.equal(page.data.sheet.option.addCents, 0);
  page.onSpecBack(ev({ page: 'group' }));
  page.onSpecBack(ev({ page: 'main' }));
  // 辣度分组为单选
  page.onSpecGroupTap(ev({ gi: 0 }));
  assert.equal(page.data.sheet.groupMulti, false, '辣度为单选');
  page.onSpecGroupMultiTap(ev({ multi: '1' }));
  assert.equal(page.data.sheet.groupMulti, true);
  page.onSpecGroupMultiTap(ev({ multi: '0' }));
  assert.equal(page.data.sheet.groupMulti, false);
  page.onSpecBack(ev({ page: 'main' }));

  page.onDishFieldInput(inputEv('price', '19.5'));
  page.onOnShelfChange({ detail: { value: false } });
  page.onSaveDish();
  assert.equal(page.data.sheet, null);
  assert.equal(page.data.toastText, '已保存菜品修改');

  const p1 = productOf(storage, 'p1');
  assert.equal(p1.priceCents, 1950);
  assert.equal(p1.onShelf, false);
  assert.equal(p1.specs[1].options[0].name, '炸蛋');
  assert.equal(p1.specs[1].options[0].addCents, 0);
  assert.equal(p1.specs[0].options.length, 4, '其他规格保留');
  assert.deepEqual(p1.specs.map((g) => `${g.name}:${g.multi}`), ['辣度:false', '加料:true'], '保存补全单选 / 多选');

  // 下架后：从默认上架列表消失，归入已下架分组（自动沉底）
  assert.equal(page.data.dishCat, 'all');
  assert.equal(page.data.onList.length, 23);
  assert.equal(page.data.onList.some((p) => p.id === 'p1'), false);
  assert.equal(page.data.offList.length, 1);
  assert.equal(page.data.offList[0].id, 'p1');
  assert.equal(page.data.offCount, 1);

  // 分类内也沉底
  page.onCatTap(ev({ id: 'c1' }));
  assert.equal(page.data.onList.length, 6);
  assert.equal(page.data.offList.length, 1);

  // 重新上架
  page.onToggleShelf(ev({ id: 'p1' }));
  assert.match(page.data.toastText, /已上架「原味螺蛳粉」/);
  assert.equal(productOf(storage, 'p1').onShelf, true);
  assert.equal(page.data.onList.length, 7);
  assert.equal(page.data.offList.length, 0);

  // 下架提示
  page.onToggleShelf(ev({ id: 'p1' }));
  assert.match(page.data.toastText, /已下架「原味螺蛳粉」，已排到列表底部/);

  // 取消编辑不写入
  page.onEditDish(ev({ id: 'p2' }));
  page.onDishFieldInput(inputEv('name', '不要保存'));
  page.onCloseSheet();
  assert.equal(page.data.sheet, null);
  assert.equal(productOf(storage, 'p2').name, '招牌炸蛋螺蛳粉');
});

test('菜品管理：删除规格分组 / 选项并同步摘要；空分组 / 空选项保存时自动忽略', () => {
  const storage = {};
  const { page } = loadPage(DISH, { storage });
  page.onShow();
  page.onEditDish(ev({ id: 'p1' }));
  assert.equal(page.data.sheet.draft.specs.length, 2);

  // 新建分组只有一个选项，删掉该选项后保存 → 该分组被忽略
  page.onAddSpecGroup();
  page.onSpecGroupNameInput({ detail: { value: '温度' } });
  page.onAddSpecOption();
  page.onSpecOptionNameInput({ detail: { value: '常温' } });
  page.onRemoveSpecOption();
  assert.equal(page.data.sheet.page, 'group');
  assert.equal(page.data.sheet.groupOptions.length, 0);
  page.onSpecBack(ev({ page: 'main' }));
  assert.equal(page.data.sheet.specRows.length, 3);
  // 删除原有「加料」分组
  page.onSpecGroupTap(ev({ gi: 1 }));
  page.onRemoveSpecGroup();
  assert.equal(page.data.sheet.page, 'main');
  assert.equal(page.data.sheet.specRows.length, 2);
  page.onSaveDish();
  const p1 = productOf(storage, 'p1');
  assert.equal(p1.specs.length, 1);
  assert.equal(p1.specs[0].name, '辣度');
  assert.equal(p1.specs[0].multi, false);
  assert.equal(p1.hasSpecs, true);
});

test('菜品管理：新增规格分组可设多选并保存；摘要行与列表显示单选 / 多选', () => {
  const storage = {};
  const { page } = loadPage(DISH, { storage });
  page.onShow();
  page.onEditDish(ev({ id: 'p1' }));
  page.onAddSpecGroup();
  assert.equal(page.data.sheet.page, 'group');
  assert.equal(page.data.sheet.groupMulti, false, '新增分组默认单选');

  page.onSpecGroupMultiTap(ev({ multi: '1' }));
  assert.equal(page.data.sheet.groupMulti, true);
  page.onSpecGroupNameInput({ detail: { value: '加辣加料' } });
  page.onAddSpecOption();
  page.onSpecOptionNameInput({ detail: { value: '双份酸笋' } });
  page.onOptionChargeChange({ detail: { value: true } });
  page.onSpecBack(ev({ page: 'group' }));
  assert.equal(page.data.sheet.page, 'group');
  assert.equal(page.data.sheet.groupMulti, true, '返回分组页仍为多选');
  page.onSpecBack(ev({ page: 'main' }));
  assert.deepEqual(
    page.data.sheet.specRows.map((r) => `${r.name}:${r.selectLabel}`),
    ['辣度:单选', '加料:多选', '加辣加料:多选']
  );
  assert.equal(page.data.sheet.specRows[2].meta, '1 个选项 · 最高 +¥1');

  page.onSaveDish();
  assert.equal(page.data.sheet, null);
  const p1 = productOf(storage, 'p1');
  assert.deepEqual(p1.specs.map((g) => `${g.name}:${g.multi}`), ['辣度:false', '加料:true', '加辣加料:true']);
  assert.equal(p1.specs[2].options[0].name, '双份酸笋');
  assert.equal(p1.specs[2].options[0].addCents, 100);
  assert.equal(
    page.data.onList.find((x) => x.id === 'p1').specSummary,
    '规格：辣度（单选） / 加料（多选） / 加辣加料（多选）'
  );
});
