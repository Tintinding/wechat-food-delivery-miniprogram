'use strict';

/**
 * 规格选择方式（单一判定规则）：
 *  - 显式 multi 优先（true 多选 / false 单选）；
 *  - 旧数据缺省 multi 时沿用「第 1 组单选、其余多选」的兼容规则。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { isSpecGroupMulti, specSelectLabel, normalizeSpecs } = require('../packages/shared/spec');
const { createSeed } = require('../packages/shared/seed');

test('规格选择方式：显式 multi 优先；缺省沿用「第一组单选、其余多选」兼容旧数据', () => {
  assert.equal(isSpecGroupMulti({ multi: false }, 1), false);
  assert.equal(isSpecGroupMulti({ multi: true }, 0), true);
  assert.equal(isSpecGroupMulti({}, 0), false);
  assert.equal(isSpecGroupMulti({}, 1), true);
  assert.equal(isSpecGroupMulti({}, 3), true);
  assert.equal(isSpecGroupMulti(null, 0), false);
  assert.equal(specSelectLabel(false), '单选');
  assert.equal(specSelectLabel(true), '多选');
});

test('种子规格：辣度单选、加料多选且字段完整', () => {
  const seed = createSeed();
  const p1 = seed.products.find((p) => p.id === 'p1');
  assert.deepEqual(
    p1.specs.map((g) => `${g.name}:${g.multi}`),
    ['辣度:false', '加料:true']
  );
  seed.products
    .filter((p) => p.hasSpecs)
    .forEach((p) => {
      assert.equal(p.specs.every((g) => typeof g.multi === 'boolean'), true, `${p.id} 规格应带 multi 布尔`);
    });
  assert.equal(seed.products.find((p) => p.id === 'p8').hasSpecs, false);
});

test('normalizeSpecs：保存时补全 multi、过滤空分组 / 空选项、裁剪并取整金额', () => {
  const out = normalizeSpecs([
    { name: ' 辣度 ', options: [{ name: ' 微辣 ', addCents: 0 }, { name: '', addCents: 100 }] },
    { name: '加料', options: [{ name: '炸蛋', addCents: 299.6 }, { name: '卤蛋', addCents: -5 }] },
    { name: '空选项组', options: [{ name: '  ', addCents: 0 }] },
    { name: '', options: [{ name: 'X', addCents: 0 }] },
    { name: '已设单选', multi: false, options: [{ name: '大份', addCents: 0 }] },
    { name: '显式多选', multi: true, options: [{ name: '加辣', addCents: 0 }] },
  ]);
  assert.deepEqual(out, [
    { name: '辣度', multi: false, options: [{ name: '微辣', addCents: 0 }] },
    { name: '加料', multi: true, options: [{ name: '炸蛋', addCents: 300 }, { name: '卤蛋', addCents: 0 }] },
    { name: '已设单选', multi: false, options: [{ name: '大份', addCents: 0 }] },
    { name: '显式多选', multi: true, options: [{ name: '加辣', addCents: 0 }] },
  ]);
});
