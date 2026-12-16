/**
 * 同步底部「我的」Tab 的售后待处理角标（自定义 tabBar：直接写组件数据）
 * 用法：syncMineBadge(this, afterSale.pendingTotal)（在页面 refresh / onShow 中调用）
 */
function syncMineBadge(page, count) {
  try {
    if (!page || typeof page.getTabBar !== 'function') return;
    const bar = page.getTabBar();
    if (!bar || typeof bar.setBadge !== 'function') return;
    const n = Number(count) || 0;
    bar.setBadge(3, n > 0 ? String(n) : '');
  } catch (e) {
    // 自定义 tabBar 尚未挂载或低版本不支持时忽略
  }
}

module.exports = { syncMineBadge };
