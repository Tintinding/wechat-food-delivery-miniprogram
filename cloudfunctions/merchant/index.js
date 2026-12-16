/**
 * merchant 云函数：商家版入口（店主 openid 白名单校验）
 * 支持：seed（初始化云端数据，需 SEED_TOKEN 环境变量）/ list / detail / 订单履约与售后审核动作
 */
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { createCloudDb } = require('./lib/cloud/cloud-db');
const services = require('./lib/cloud/services');

const MERCHANT_ACTIONS = [
  'accept',
  'reject',
  'ready',
  'cancelRiderCall',
  'recallRider',
  'cancel',
  'approveCancel',
  'rejectCancel',
  'approveRefund',
  'rejectRefund',
  'addTip',
];

exports.main = async (event) => {
  const db = createCloudDb(cloud.database());
  const { OPENID } = cloud.getWXContext();
  const e = event || {};
  try {
    if (e.action === 'seed') {
      const token = process.env.SEED_TOKEN;
      if (!token || e.token !== token) return { ok: false, code: 'FORBIDDEN', message: '初始化口令不正确或未配置 SEED_TOKEN' };
      return await services.seedDatabase(db, { ownerOpenid: e.ownerOpenid || OPENID, payMode: process.env.MOCK_PAY === '1' ? 'mock' : 'wechat' });
    }
    if (e.action === 'list') {
      return await services.listMerchantOrders(db, { openid: OPENID });
    }
    if (e.action === 'detail') {
      return await services.getOrder(db, { openid: OPENID, orderId: e.orderId, asStaff: true });
    }
    if (MERCHANT_ACTIONS.indexOf(e.action) !== -1) {
      return await services.merchantAction(db, { openid: OPENID, orderId: e.orderId, action: e.action, payload: e.payload || {} });
    }
    return { ok: false, code: 'UNKNOWN_ACTION', message: '未知操作' };
  } catch (err) {
    console.error('[merchant]', e.action, err);
    return { ok: false, code: 'INTERNAL_ERROR', message: '服务异常，请稍后重试' };
  }
};
