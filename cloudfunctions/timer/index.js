/**
 * timer 云函数：每分钟定时触发（config.json 配置定时器）
 *  - 超时未支付 → 自动取消
 *  - 自动出餐到点 → 出餐并进入待发单（needDispatch）
 *  - 待发单订单：M3 接入达达发单 HTTP 调用后在此调用 delivery.dispatchRequest 发送
 */
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { createCloudDb } = require('./lib/cloud/cloud-db');
const services = require('./lib/cloud/services');

exports.main = async () => {
  const db = createCloudDb(cloud.database());
  try {
    return await services.tick(db, { now: Date.now() });
  } catch (err) {
    console.error('[timer]', err);
    return { ok: false, code: 'INTERNAL_ERROR', message: '服务异常，请稍后重试' };
  }
};
