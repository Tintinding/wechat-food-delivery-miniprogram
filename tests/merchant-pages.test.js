'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadPage, ROOT } = require('./helpers/mini-runtime');

function pagesOf(app) {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, app, 'app.json'), 'utf8'));
  return cfg.pages;
}

test('页面冒烟：两套小程序所有页面可加载并执行 onLoad / onShow / onHide / onUnload 不抛错', () => {
  ['customer', 'merchant'].forEach((app) => {
    pagesOf(app).forEach((route) => {
      const storage = {};
      const rt = loadPage(`${app}/${route}.js`, { storage });
      const p = rt.page;
      try {
        if (typeof p.onLoad === 'function') p.onLoad({});
        if (typeof p.onShow === 'function') p.onShow();
        if (typeof p.onHide === 'function') p.onHide();
        if (typeof p.onUnload === 'function') p.onUnload();
      } catch (e) {
        throw new Error(`${app}/${route} 执行生命周期抛错: ${e.message}`);
      }
      assert.ok(p.data && typeof p.data === 'object', `${app}/${route} 应有 data`);
      assert.ok(Object.keys(p.data).length > 0, `${app}/${route} data 不应为空`);
    });
  });
});

test('顾客端 tabBar 与商家端 tabBar 页面均在 pages 中且配置为说明文字', () => {
  const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'customer', 'app.json'), 'utf8'));
  assert.deepEqual(c.tabBar.list.map((t) => t.text), ['点餐', '订单', '我的']);
  c.tabBar.list.forEach((t) => assert.equal(c.pages.indexOf(t.pagePath) !== -1, true));

  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'merchant', 'app.json'), 'utf8'));
  assert.deepEqual(m.tabBar.list.map((t) => t.text), ['接单台', '菜品', '门店', '我的']);
  m.tabBar.list.forEach((t) => assert.equal(m.pages.indexOf(t.pagePath) !== -1, true));
  assert.equal(m.pages.indexOf('pages/order-detail/index') !== -1, true);
  assert.equal(c.pages.indexOf('pages/confirm/index') !== -1, true);
  assert.equal(c.pages.indexOf('pages/order-detail/index') !== -1, true);
});
