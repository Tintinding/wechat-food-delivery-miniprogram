/**
 * 自定义 tabBar 选中项同步（app.json tabBar.custom = true）
 * 各 tab 页 onShow 时调用 syncTabBar(this, index)；非 tab 页 / 组件未挂载时静默跳过。
 */
function syncTabBar(page, selected) {
  try {
    if (!page || typeof page.getTabBar !== 'function') return;
    const bar = page.getTabBar();
    if (bar && typeof bar.setSelected === 'function') bar.setSelected(selected);
  } catch (e) {
    // 自定义 tabBar 尚未挂载或低版本不支持时忽略
  }
}

/** 弹层打开 / 关闭时隐藏或恢复自定义 tabBar（自定义 tabBar 层级高于页面弹层，无法用 z-index 覆盖） */
function syncTabBarHidden(page, hidden) {
  try {
    if (!page || typeof page.getTabBar !== 'function') return;
    const bar = page.getTabBar();
    if (bar && typeof bar.setHidden === 'function') bar.setHidden(!!hidden);
  } catch (e) {
    // 自定义 tabBar 尚未挂载或低版本不支持时忽略
  }
}

module.exports = { syncTabBar, syncTabBarHidden };
