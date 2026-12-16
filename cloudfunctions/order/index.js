/**
 * order 云函数：顾客端订单入口（提交 / 列表 / 详情 / 顾客取消与退款申请）
 * 依赖 lib/ 下的共享模块（运行 `npm run sync:cloud` 生成）。
 */
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { createCloudDb } = require('./lib/cloud/cloud-db');
const services = require('./lib/cloud/services');

const CUSTOMER_ACTIONS = ['cancel', 'requestCancel', 'withdrawCancel', 'requestRefund', 'withdrawRefund'];

exports.main = async (event) => {
  const db = createCloudDb(cloud.database());
  const { OPENID } = cloud.getWXContext();
  const e = event || {};
  try {
    if (e.action === 'submit') {
      return await services.submitOrder(db, {
        openid: OPENID,
        items: e.items,
        address: e.address,
        remark: e.remark,
        customer: e.customer,
        payMock: e.payMock === true,
        mockPayEnabled: process.env.MOCK_PAY === '1',
      });
    }
    if (e.action === 'list') {
      return await services.listCustomerOrders(db, { openid: OPENID });
    }
    if (e.action === 'detail') {
      return await services.getOrder(db, { openid: OPENID, orderId: e.orderId });
    }
    if (CUSTOMER_ACTIONS.indexOf(e.action) !== -1) {
      return await services.customerAction(db, { openid: OPENID, orderId: e.orderId, action: e.action, payload: e.payload || {} });
    }
    return { ok: false, code: 'UNKNOWN_ACTION', message: '未知操作' };
  } catch (err) {
    console.error('[order]', e.action, err);
    return { ok: false, code: 'INTERNAL_ERROR', message: '服务异常，请稍后重试' };
  }
};
