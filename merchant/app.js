const shared = require('./lib/shared/index');

App({
  globalData: {
    appName: '外卖小程序模板 · 商家版',
    version: '0.1.0',
    // 测试号阶段：云开发不可用，先使用共享种子 + 本机存储；
    // 正式 AppID 与云环境就绪后切换为云函数 + 云数据库（M2 起接入）。
    dataMode: 'local',
    seed: null,
  },

  onLaunch() {
    this.globalData.seed = shared.createSeed();
  },
});
