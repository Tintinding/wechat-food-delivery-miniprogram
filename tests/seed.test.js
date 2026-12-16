'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { createSeed, buildShop, DISH_ART_KINDS, dishImage } = require('../packages/shared/seed');
const { dishArtSvg } = require('../packages/shared/dish-art');

const ROOT = path.resolve(__dirname, '..');

test('种子数据：1 家门店、4 分类、24 款菜品（7 / 8 / 6 / 3）', () => {
  const { shop, categories, products } = createSeed();
  assert.equal(shop.name, '阿柳螺蛳粉（城中万达店）');
  assert.equal(shop.mainProvider, 'dada');
  assert.equal(categories.length, 4);
  assert.equal(products.length, 24);
  assert.equal(new Set(products.map((p) => p.id)).size, 24, '菜品 id 不重复');

  const byCat = {};
  products.forEach((p) => {
    byCat[p.catId] = (byCat[p.catId] || 0) + 1;
  });
  assert.deepEqual(byCat, { c1: 7, c2: 8, c3: 6, c4: 3 });

  products.forEach((p) => {
    assert.equal(p.image, dishImage(p.id));
    assert.ok(Number.isInteger(p.priceCents) && p.priceCents > 0, `${p.id} 价格为正整数分`);
    assert.ok(DISH_ART_KINDS.indexOf(p.artKind) !== -1, `${p.id} 插画类型合法`);
    if (p.catId === 'c1') {
      assert.equal(p.hasSpecs, true);
      assert.equal(p.specs.length, 2);
      assert.equal(p.specs[0].name, '辣度');
      assert.equal(p.specs[1].name, '加料');
      assert.ok(p.specs[1].options.some((o) => o.addCents > 0), '加料含加价选项');
    } else {
      assert.equal(p.hasSpecs, false, '小吃/饮品/套餐无细分规格');
      assert.deepEqual(p.specs, []);
    }
  });

  const soldOut = products.filter((p) => p.soldOut);
  assert.deepEqual(soldOut.map((p) => p.id), ['p4'], '默认仅脆皮叉烧螺蛳粉售罄');
});

test('门店默认设置符合产品设计文档', () => {
  const shop = buildShop();
  assert.equal(shop.minPrice, 20);
  assert.equal(shop.packFee, 2);
  assert.equal(shop.radius, 5);
  assert.equal(shop.diffCap, 2);
  assert.equal(shop.tipCap, 5);
  assert.equal(shop.autoReady, true);
  assert.equal(shop.autoReadyMin, 10);
  assert.deepEqual(shop.tiers.map((t) => [t.from, t.to, t.fee]), [[0, 1.5, 4], [1.5, 3, 6], [3, 5, 8]]);
  assert.deepEqual(shop.heavyFee.tiers.map((t) => [t.from, t.to, t.add]), [[9, 15, 3], [16, 25, 6], [26, null, 10]]);
  assert.equal(shop.feeRules.length, 1);
  assert.equal(shop.feeRules[0].name, '夜间配送');
  assert.equal(shop.feeRules[0].enabled, false);
  assert.deepEqual([shop.feeRules[0].start, shop.feeRules[0].end], ['22:00', '06:00']);
});

test('createSeed 每次返回独立副本', () => {
  const a = createSeed();
  const b = createSeed();
  a.shop.name = '被修改';
  a.shop.tiers[0].fee = 999;
  a.products[0].specs[0].options[0].name = '被修改';
  assert.equal(b.shop.name, '阿柳螺蛳粉（城中万达店）');
  assert.equal(b.shop.tiers[0].fee, 4);
  assert.equal(b.products[0].specs[0].options[0].name, '不辣');
});

test('24 款菜品插画在两套小程序中均已生成且为有效 SVG', () => {
  const { products } = createSeed();
  products.forEach((p) => {
    ['customer', 'merchant'].forEach((app) => {
      const file = path.join(ROOT, app, 'assets', 'dishes', `${p.id}.svg`);
      assert.ok(fs.existsSync(file), `缺少 ${app}/assets/dishes/${p.id}.svg`);
      const svg = fs.readFileSync(file, 'utf8');
      assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), `${p.id}.svg 不是完整 SVG`);
    });
    assert.equal(dishArtSvg(p.artKind).startsWith('<svg'), true);
  });
});
