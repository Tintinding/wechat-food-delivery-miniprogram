'use strict';

/**
 * 底部导航测试：app.json tabBar 图标配置、自定义 tabBar 组件交互、
 * 各 tab 页 onShow 选中同步与商家端「我的」角标联动。
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { loadPage, ROOT } = require('./helpers/mini-runtime');

const APPS = [
  {
    dir: 'customer',
    pages: {
      'pages/home/index.js': 0,
      'pages/orders/index.js': 1,
      'pages/mine/index.js': 2,
    },
  },
  {
    dir: 'merchant',
    pages: {
      'pages/orders/index.js': 0,
      'pages/dish/index.js': 1,
      'pages/shop/index.js': 2,
      'pages/mine/index.js': 3,
    },
  },
];

function readApp(dir) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, dir, 'app.json'), 'utf8'));
}

function pngSize(file) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.slice(0, 8).toString('hex'), '89504e470d0a1a0a', `${file} 不是有效 PNG`);
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

function loadTabComponent(dir) {
  const switchCalls = [];
  global.wx = { switchTab: (o) => switchCalls.push(o && o.url) };
  let cfg = null;
  global.Component = (c) => {
    cfg = c;
  };
  const abs = path.join(ROOT, dir, 'custom-tab-bar', 'index.js');
  delete require.cache[require.resolve(abs)];
  require(abs);
  assert.ok(cfg, `${dir}/custom-tab-bar 未调用 Component()`);
  const inst = {
    switchCalls,
    data: JSON.parse(JSON.stringify(cfg.data)),
    setData(patch) {
      Object.keys(patch).forEach((k) => {
        this.data[k] = patch[k];
      });
    },
  };
  Object.keys(cfg.methods).forEach((k) => {
    inst[k] = cfg.methods[k].bind(inst);
  });
  return inst;
}

test('两端 app.json：启用自定义 tabBar，list 图标齐全且为 96x96 PNG', () => {
  APPS.forEach(({ dir }) => {
    const app = readApp(dir);
    const bar = app.tabBar;
    assert.equal(bar.custom, true, `${dir} tabBar.custom 应为 true`);
    assert.ok(Array.isArray(bar.list) && bar.list.length >= 2);

    bar.list.forEach((item) => {
      assert.ok(item.text, `${dir} tab 缺少 text`);
      assert.ok(item.iconPath && item.selectedIconPath, `${dir} ${item.text} 缺少图标`);
      assert.notEqual(item.iconPath, item.selectedIconPath, `${dir} ${item.text} 选中/普通图标应区分`);
      [item.iconPath, item.selectedIconPath].forEach((rel) => {
        const file = path.join(ROOT, dir, rel);
        assert.ok(fs.existsSync(file), `${dir}/${rel} 不存在（请运行 python scripts/gen-tab-icons.py）`);
        const sc = pngSize(file);
        assert.equal(sc.w, 96);
        assert.equal(sc.h, 96);
      });
    });

    // 自定义 tabBar 组件四件套齐全
    const compDir = path.join(ROOT, dir, 'custom-tab-bar');
    ['index.js', 'index.json', 'index.wxml', 'index.wxss'].forEach((f) => {
      assert.ok(fs.existsSync(path.join(compDir, f)), `${dir}/custom-tab-bar/${f} 缺失`);
    });
    const compJson = JSON.parse(fs.readFileSync(path.join(compDir, 'index.json'), 'utf8'));
    assert.equal(compJson.component, true);
    const wxml = fs.readFileSync(path.join(compDir, 'index.wxml'), 'utf8');
    assert.ok(wxml.includes('<image') && wxml.includes('bindtap="onTabTap"'), '组件 WXML 应含图标与点击绑定');
    assert.ok(wxml.includes('item.badge'), '组件 WXML 应渲染角标');
    const wxss = fs.readFileSync(path.join(compDir, 'index.wxss'), 'utf8');
    assert.match(wxss, /safe-area-inset-bottom/, '组件应适配底部安全区');
    assert.match(wxss, /font-size:\s*24rpx/, 'tab 文字字号应为 24rpx（大于原生 tabBar 的 20rpx）');
  });
});

test('自定义 tabBar 组件：tabs 与 app.json 一致，点击切换、选中同步与角标读写', () => {
  APPS.forEach(({ dir }) => {
    const app = readApp(dir);
    const inst = loadTabComponent(dir);

    // tabs 配置与 app.json list 一一对应（路径带前导 /）
    assert.equal(inst.data.tabs.length, app.tabBar.list.length);
    app.tabBar.list.forEach((item, i) => {
      const t = inst.data.tabs[i];
      assert.equal(t.pagePath, '/' + item.pagePath);
      assert.equal(t.text, item.text);
      assert.equal(t.icon, '/' + item.iconPath);
      assert.equal(t.activeIcon, '/' + item.selectedIconPath);
      assert.equal(t.badge, '');
    });
    assert.equal(inst.data.selected, 0);

    // 点击未选中项：切选中并 switchTab
    inst.onTabTap({ currentTarget: { dataset: { idx: 1 } } });
    assert.equal(inst.data.selected, 1);
    assert.deepEqual(inst.switchCalls, ['/' + app.tabBar.list[1].pagePath]);

    // 重复点击当前项不重复跳转
    inst.onTabTap({ currentTarget: { dataset: { idx: 1 } } });
    assert.equal(inst.switchCalls.length, 1);

    // 越界 / 非法参数忽略
    inst.onTabTap({ currentTarget: { dataset: { idx: 99 } } });
    assert.equal(inst.data.selected, 1);

    inst.setSelected(0);
    assert.equal(inst.data.selected, 0);
    inst.setSelected(99);
    inst.setSelected('abc');
    assert.equal(inst.data.selected, 0);

    // 角标：写入、去重、清除、越界忽略
    const last = app.tabBar.list.length - 1;
    inst.setBadge(last, '2');
    assert.equal(inst.data.tabs[last].badge, '2');
    inst.setBadge(last, 0);
    assert.equal(inst.data.tabs[last].badge, '');
    inst.setBadge(last, 3);
    assert.equal(inst.data.tabs[last].badge, '3');
    inst.setBadge(99, '9');
    assert.equal(inst.data.tabs.length, app.tabBar.list.length);
  });
});

test('各 tab 页 onShow 同步对应选中项；商家接单台同步「我的」售后角标', () => {
  APPS.forEach(({ dir, pages }) => {
    Object.keys(pages).forEach((page) => {
      const rt = loadPage(`${dir}/${page}`, { storage: {} });
      assert.equal(typeof rt.page.onShow, 'function', `${dir}/${page} 缺少 onShow`);
      rt.page.onShow();
      assert.equal(rt.tabBar.selected, pages[page], `${dir}/${page} 未同步选中项`);
      if (typeof rt.page.onUnload === 'function') rt.page.onUnload();

      if (dir === 'merchant' && page === 'pages/orders/index.js') {
        // 演示种子订单含 2 个待处理售后 → 角标显示在「我的」（index 3）
        assert.equal(rt.tabBar.badges[3], '2');
      }
    });
  });
});
