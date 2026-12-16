'use strict';

/**
 * 达达（京东秒送）开放平台签名（Node 环境，仅云函数使用；小程序端不引用本文件）。
 * 依据：2026-12-16 核对的达达开放平台文档「接口签名规则」「订单回调」。
 */

const crypto = require('crypto');

function md5(str) {
  return crypto.createHash('md5').update(String(str), 'utf8').digest('hex');
}

/**
 * 请求签名：参数按 key 升序，拼接 key+value（对象转 JSON 字符串），首尾拼上 app_secret，MD5 后转大写。
 */
function signDadaRequest(params, appSecret) {
  const p = params || {};
  const keys = Object.keys(p)
    .filter((k) => k !== 'signature' && p[k] !== undefined && p[k] !== null)
    .sort();
  let str = '';
  keys.forEach((k) => {
    const v = p[k];
    str += k + (typeof v === 'object' ? JSON.stringify(v) : String(v));
  });
  return md5(`${appSecret}${str}${appSecret}`).toUpperCase();
}

/**
 * 构造达达开放平台公共请求参数（app_key / timestamp / format / v / source_id / body / signature）。
 * @param {object} input { body, appKey, appSecret, sourceId, timestamp, version }
 */
function buildDadaRequest(input) {
  const i = input || {};
  const body = typeof i.body === 'string' ? i.body : JSON.stringify(i.body || {});
  const envelope = {
    app_key: i.appKey,
    timestamp: String(i.timestamp),
    format: 'json',
    v: i.version || '1.0',
    source_id: i.sourceId,
    body,
  };
  envelope.signature = signDadaRequest(envelope, i.appSecret);
  return envelope;
}

/**
 * 订单回调签名：对 client_id、order_id、update_time 三个字段的值按字符串升序排列，连接后取 MD5。
 * 返回小写 MD5 十六进制串。
 */
function dadaCallbackSignature(payload) {
  const p = payload || {};
  const clientId = p.client_id !== undefined ? p.client_id : p.clientId;
  const orderId = p.order_id !== undefined ? p.order_id : p.originId !== undefined ? p.originId : p.orderId;
  const updateTime = p.update_time !== undefined ? p.update_time : p.updateTime;
  const joined = [clientId, orderId, updateTime].map((v) => String(v === undefined || v === null ? '' : v)).sort().join('');
  return md5(joined);
}

/** 回调验签（大小写不敏感；缺少 signature 视为不通过） */
function verifyDadaCallback(payload) {
  const actual = String((payload && payload.signature) || '');
  if (!actual) return false;
  try {
    return actual.toLowerCase() === dadaCallbackSignature(payload).toLowerCase();
  } catch (e) {
    return false;
  }
}

module.exports = {
  md5,
  signDadaRequest,
  buildDadaRequest,
  dadaCallbackSignature,
  verifyDadaCallback,
};
