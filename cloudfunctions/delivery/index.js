/**
 * delivery 云函数：达达（京东秒送）接入位
 *  - HTTP 回调入口：云函数开启 HTTP 访问后，把达达开放平台回调地址指向该函数；event.body 为达达回调 JSON
 *  - action=callback：云调用方式转发回调 payload（便于测试）
 *  - action=dispatchRequest：商家端发起「呼叫骑手」时生成带签名的达达发单请求信封（实际 HTTP 发送在 M3 商户号开通后补全）
 * 依赖环境变量：DADA_APP_KEY / DADA_APP_SECRET / DADA_SOURCE_ID；DADA_SHOP_NO / DADA_CITY_CODE / DADA_CALLBACK_URL 可从门店配置读取（MVP 用环境变量兜底）
 */
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { createCloudDb } = require('./lib/cloud/cloud-db');
const services = require('./lib/cloud/services');
const shared = require('./lib/shared/index');
const { buildDadaRequest } = require('./lib/cloud/dada-sign');

function parseHttpBody(event) {
  if (!event) return null;
  if (typeof event.body === 'string' && event.body) {
    try {
      return JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body);
    } catch (e) {
      return null;
    }
  }
  if (event.body && typeof event.body === 'object') return event.body;
  return null;
}

exports.main = async (event) => {
  const db = createCloudDb(cloud.database());
  const { OPENID } = cloud.getWXContext();
  const e = event || {};
  try {
    // 1) 达达 HTTP 回调（API 网关事件带 httpMethod / body）
    if (e.httpMethod || e.body) {
      const payload = parseHttpBody(e);
      if (!payload) return { ok: false, code: 'BAD_CALLBACK', message: '回调报文不是合法 JSON' };
      return await services.applyDeliveryCallback(db, { provider: 'dada', payload });
    }
    // 2) 回调（云调用）
    if (e.action === 'callback') {
      return await services.applyDeliveryCallback(db, { provider: e.provider || 'dada', payload: e.payload || null });
    }
    // 3) 生成发单请求信封（校验店主身份；仅生成请求，不直接外发）
    if (e.action === 'dispatchRequest') {
      const got = await services.getOrder(db, { openid: OPENID, orderId: e.orderId, asStaff: true });
      if (!got.ok) return got;
      const order = got.order;
      const shop = await db.get('shops', order.shopId || 'shop_main');
      if (!shop) return { ok: false, code: 'SHOP_NOT_FOUND', message: '门店未初始化' };
      const body = shared.buildDadaDispatchBody({
        order,
        shop: Object.assign({}, shop, {
          dadaShopNo: process.env.DADA_SHOP_NO || shop.dadaShopNo || '',
          cityCode: process.env.DADA_CITY_CODE || shop.cityCode || '',
          dadaCallbackUrl: process.env.DADA_CALLBACK_URL || shop.dadaCallbackUrl || '',
        }),
      });
      const request = buildDadaRequest({
        body,
        appKey: process.env.DADA_APP_KEY || '',
        appSecret: process.env.DADA_APP_SECRET || '',
        sourceId: process.env.DADA_SOURCE_ID || '',
        timestamp: Math.floor(Date.now() / 1000),
      });
      return { ok: true, request };
    }
    return { ok: false, code: 'UNKNOWN_ACTION', message: '未知操作' };
  } catch (err) {
    console.error('[delivery]', e.action, err);
    return { ok: false, code: 'INTERNAL_ERROR', message: '服务异常，请稍后重试' };
  }
};
