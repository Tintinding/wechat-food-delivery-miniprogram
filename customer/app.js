const shared = require('./lib/shared/index');

App({
  globalData: {
    appName: '外卖小程序模板 · 顾客端',
    version: '0.1.0',
    // 测试号阶段：云开发不可用（测试号不支持云开发），先使用共享种子 + 本机存储；
    // 正式 AppID 与云环境就绪后，在 lib/api.js 中切换为云函数调用（M1 起逐步接入）。
    dataMode: 'local',
    seed: null,
  },

  onLaunch() {
    this.globalData.seed = shared.createSeed();
  },
});
