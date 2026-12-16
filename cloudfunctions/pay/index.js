/**
 * pay 云函数：模拟支付（开发期）与后续微信支付 / 退款的接入位。
 * 真实微信支付需要：商户号 + APIv3 密钥 + 证书（云函数环境变量），具体下单、回调、退款在 M4 按商户号开通资料实现。
 */
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { createCloudDb } = require('./lib/cloud/cloud-db');
const services = require('./lib/cloud/services');

exports.main = async (event) => {
  const db = createCloudDb(cloud.database());
  const { OPENID } = cloud.getWXContext();
  const e = event || {};
  try {
    if (e.action === 'mockPay') {
      return await services.payMock(db, { openid: OPENID, orderId: e.orderId, mockPayEnabled: process.env.MOCK_PAY === '1' });
    }
    if (e.action === 'unifiedOrder' || e.action === 'refund') {
      return {
        ok: false,
        code: 'NOT_IMPLEMENTED',
        message: '真实微信支付 / 退款尚未接入（缺少商户号与证书），当前开发期请使用 MOCK_PAY=1 的模拟支付',
      };
    }
    return { ok: false, code: 'UNKNOWN_ACTION', message: '未知操作' };
  } catch (err) {
    console.error('[pay]', e.action, err);
    return { ok: false, code: 'INTERNAL_ERROR', message: '服务异常，请稍后重试' };
  }
};
