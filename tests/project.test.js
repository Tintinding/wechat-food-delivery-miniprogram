'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { checkAll, checkWxmlBalance } = require('../scripts/check-project');

test('工程静态校验通过（共享同步 / 配置 / 页面 / JS 语法 / WXML / 插画）', () => {
  const errors = checkAll();
  assert.deepEqual(errors, [], '存在校验问题:\n' + errors.join('\n'));
});

test('WXML 标签平衡检查能发现未闭合与错配', () => {
  assert.deepEqual(checkWxmlBalance('<view><text>ok</text></view>'), []);
  assert.deepEqual(checkWxmlBalance('<view><image src="a" /><!-- c --><text>{{a}}</text></view>'), []);
  assert.equal(checkWxmlBalance('<view><text>oops</view>').length >= 1, true);
  assert.equal(checkWxmlBalance('<view></text></view>').length >= 1, true);
  assert.equal(checkWxmlBalance('<view>').length, 1);
});
