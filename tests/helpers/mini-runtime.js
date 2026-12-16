'use strict';

/**
 * 极简小程序页面运行时（仅用于 Node 单测）：
 * 拦截 Page() 注册，提供 wx.* 桩与 setData，用于验证页面逻辑（不渲染 WXML）。
 */

const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

// 页面计时器（接单台每秒 tick）不应阻止测试进程退出
const nativeSetInterval = global.setInterval;
global.setInterval = function patchedSetInterval() {
  const timer = nativeSetInterval.apply(this, arguments);
  if (timer && typeof timer.unref === 'function') timer.unref();
  return timer;
};

function loadPage(relPath, options) {
  const opts = options || {};
  const abs = path.resolve(ROOT, relPath);
  const storage = opts.storage || {};
  const calls = {
    toasts: [],
    modals: [],
    navigateTo: [],
    redirectTo: [],
    switchTab: [],
    navigateBack: 0,
    phoneCalls: [],
    openLocations: 0,
    chooseMediaCalls: [],
  };

  const wx = {
    getStorageSync: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? JSON.parse(JSON.stringify(storage[k])) : ''),
    setStorageSync: (k, v) => {
      storage[k] = JSON.parse(JSON.stringify(v));
    },
    removeStorageSync: (k) => {
      delete storage[k];
    },
    showToast: (o) => calls.toasts.push(o && o.title),
    showModal: (o) => {
      calls.modals.push(o);
      if (opts.modalConfirm !== false && o && typeof o.success === 'function') {
        o.success({ confirm: true, cancel: false });
      }
    },
    makePhoneCall: (o) => {
      calls.phoneCalls.push(o && o.phoneNumber);
      if (opts.phoneFail !== false && o && typeof o.fail === 'function') o.fail({ errMsg: 'mock:fail' });
    },
    chooseAddress: (o) => {
      if (opts.chooseAddressResult && o && typeof o.success === 'function') o.success(opts.chooseAddressResult);
      else if (o && typeof o.fail === 'function') o.fail({ errMsg: 'mock:fail' });
    },
    chooseLocation: (o) => {
      calls.openLocations += 1;
      if (opts.chooseLocationResult && o && typeof o.success === 'function') o.success(opts.chooseLocationResult);
      else if (o && typeof o.fail === 'function') o.fail({ errMsg: 'mock:fail' });
    },
    chooseMedia: (o) => {
      calls.chooseMediaCalls.push(o);
      const files = opts.chooseMediaFiles && opts.chooseMediaFiles.length ? opts.chooseMediaFiles : null;
      if (files && o && typeof o.success === 'function') o.success({ tempFiles: files.map((p) => ({ tempFilePath: p })) });
      else if (o && typeof o.fail === 'function') o.fail({ errMsg: 'cancel' });
    },
    setTabBarBadge: (o) => calls.tabBadge = o && o.text,
    removeTabBarBadge: () => { calls.tabBadge = ''; },
    switchTab: (o) => calls.switchTab.push(o && o.url),
    navigateTo: (o) => calls.navigateTo.push(o && o.url),
    redirectTo: (o) => calls.redirectTo.push(o && o.url),
    navigateBack: () => {
      calls.navigateBack += 1;
    },
    stopPullDownRefresh: () => {},
  };

  // 自定义 tabBar 桩（页面 onShow 通过 page.getTabBar() 同步选中项 / 角标）
  const tabBar = {
    selected: null,
    badges: {},
    hidden: false,
    setSelected(idx) {
      this.selected = idx;
    },
    setBadge(idx, text) {
      this.badges[idx] = text;
    },
    setHidden(hidden) {
      this.hidden = !!hidden;
    },
  };

  let config = null;
  global.wx = wx;
  global.Page = (c) => {
    config = c;
  };
  global.getApp = () => ({
    globalData: { version: '0.1.0', dataMode: 'local' },
  });

  delete require.cache[abs];
  require(abs);
  if (!config) throw new Error(`${relPath} 未调用 Page()`);

  const page = Object.assign({}, config);
  page.getTabBar = () => tabBar;
  page.data = JSON.parse(JSON.stringify(config.data || {}));
  page.setData = function setData(patch) {
    Object.keys(patch).forEach((k) => {
      this.data[k] = patch[k];
    });
  };
  return { page, storage, calls, wx, tabBar };
}

function ev(dataset, extra) {
  return Object.assign({ currentTarget: { dataset: dataset || {} } }, extra || {});
}

function inputEv(field, value) {
  return { currentTarget: { dataset: { field } }, detail: { value } };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { loadPage, ev, inputEv, sleep, ROOT };
