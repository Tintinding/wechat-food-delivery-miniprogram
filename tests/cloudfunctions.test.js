'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { checkCloud } = require('../scripts/check-cloud');
const { dadaCallbackSignature } = require('../packages/cloud/dada-sign');
const { ROOT } = require('./helpers/mini-runtime');

/** 构造 wx-server-sdk 替身：内存文档存储 + 可切换 OPENID 的 getWXContext */
function createFakeCloud() {
  const docs = new Map();
  const state = { openid: 'anonymous' };
  const k = (c, id) => `${c}/${id}`;

  function collection(name) {
    return {
      doc(id) {
        return {
          async get() {
            const d = docs.get(k(name, id));
            if (!d) throw new Error('document.get:fail document not exist');
            return { data: JSON.parse(JSON.stringify(d)) };
          },
          async set({ data }) {
            docs.set(k(name, id), Object.assign({ _id: id }, JSON.parse(JSON.stringify(data))));
          },
          async update({ data }) {
            const cur = docs.get(k(name, id));
            if (!cur) throw new Error('document.update:fail document not exist');
            docs.set(k(name, id), Object.assign({}, cur, JSON.parse(JSON.stringify(data)), { _id: id }));
          },
          async remove() {
            docs.delete(k(name, id));
          },
        };
      },
      where(filter) {
        return {
          limit() {
            return {
              async get() {
                const all = Array.from(docs.entries())
                  .filter(([key]) => key.startsWith(name + '/'))
                  .map(([, v]) => v)
                  .filter((d) => Object.keys(filter).every((f) => d[f] === filter[f]));
                return { data: JSON.parse(JSON.stringify(all)) };
              },
            };
          },
        };
      },
      limit() {
        return {
          async get() {
            const all = Array.from(docs.entries())
              .filter(([key]) => key.startsWith(name + '/'))
              .map(([, v]) => v);
            return { data: JSON.parse(JSON.stringify(all)) };
          },
        };
      },
    };
  }

  const database = { collection };
  return {
    sdk: {
      DYNAMIC_CURRENT_ENV: 'dynamic-env',
      init() {},
      getWXContext() {
        return { OPENID: state.openid };
      },
      database() {
        return database;
      },
    },
    setOpenid(id) {
      state.openid = id;
    },
    dump(name) {
      return Array.from(docs.entries())
        .filter(([key]) => key.startsWith(name + '/'))
        .map(([, v]) => v);
    },
  };
}

/** 在隔离的 require 环境中加载云函数入口（wx-server-sdk 指向替身） */
function loadFunction(fnName, fake) {
  const fnDir = path.join(ROOT, 'cloudfunctions', fnName);
  const entry = path.join(fnDir, 'index.js');
  const code = fs.readFileSync(entry, 'utf8');
  const module = { exports: {} };
  const localRequire = (spec) => {
    if (spec === 'wx-server-sdk') return fake.sdk;
    if (spec.indexOf('./lib/') === 0) return require(path.join(fnDir, spec + '.js'));
    return require(require.resolve(spec, { paths: [fnDir] }));
  };
  // eslint-disable-next-line no-new-func
  const wrapper = new Function('exports', 'require', 'module', '__filename', '__dirname', code);
  wrapper(module.exports, localRequire, module, entry, fnDir);
  return module.exports.main;
}

function signedDadaCallback(order, rawStatus, extra) {
  const p = Object.assign(
    {
      client_id: 'DADA' + order.no.replace('#', ''),
      order_id: order.no,
      order_status: Number(rawStatus),
      cancel_reason: '',
      cancel_from: 0,
      update_time: 1800000000 + Number(rawStatus) * 10,
      dm_name: '张师傅',
      dm_mobile: '13800001111',
    },
    extra || {}
  );
  p.signature = dadaCallbackSignature(p);
  return p;
}

test('云函数静态校验：入口 / package / lib 同步 / timer 配置', () => {
  const errors = checkCloud();
  assert.deepEqual(errors, [], errors.join('\n'));
});

test('云函数端到端（wx-server-sdk 替身）：初始化 → 下单 → 模拟支付 → 履约 → 达达回调 → 查询', async () => {
  const fake = createFakeCloud();
  const orderMain = loadFunction('order', fake);
  const payMain = loadFunction('pay', fake);
  const merchantMain = loadFunction('merchant', fake);
  const deliveryMain = loadFunction('delivery', fake);
  const timerMain = loadFunction('timer', fake);

  const oldEnv = {
    MOCK_PAY: process.env.MOCK_PAY,
    SEED_TOKEN: process.env.SEED_TOKEN,
    DADA_APP_KEY: process.env.DADA_APP_KEY,
    DADA_APP_SECRET: process.env.DADA_APP_SECRET,
    DADA_SOURCE_ID: process.env.DADA_SOURCE_ID,
    DADA_SHOP_NO: process.env.DADA_SHOP_NO,
    DADA_CITY_CODE: process.env.DADA_CITY_CODE,
    DADA_CALLBACK_URL: process.env.DADA_CALLBACK_URL,
  };
  process.env.MOCK_PAY = '1';
  process.env.SEED_TOKEN = 'seed-token-test';
  process.env.DADA_APP_KEY = 'test-app-key';
  process.env.DADA_APP_SECRET = 'test-app-secret';
  process.env.DADA_SOURCE_ID = 'test-source';
  process.env.DADA_SHOP_NO = 'SHOP-001';
  process.env.DADA_CITY_CODE = '0772';
  process.env.DADA_CALLBACK_URL = 'https://example.com/dada/callback';

  try {
    // 1. 初始化（需 SEED_TOKEN）
    fake.setOpenid('owner-x');
    const badSeed = await merchantMain({ action: 'seed', token: 'wrong', ownerOpenid: 'owner-x' });
    assert.equal(badSeed.code, 'FORBIDDEN');
    const seed = await merchantMain({ action: 'seed', token: 'seed-token-test', ownerOpenid: 'owner-x' });
    assert.equal(seed.ok, true, JSON.stringify(seed));
    assert.equal(seed.products, 24);
    assert.equal(fake.dump('staff')[0]._id, 'owner-x');

    // 2. 顾客提交订单（未支付）
    fake.setOpenid('cust-x');
    const submit = await orderMain({
      action: 'submit',
      items: [
        { productId: 'p1', specKey: '微辣|炸蛋', qty: 2 },
        { productId: 'p8', specKey: '', qty: 1 },
      ],
      address: { name: '韦小柳', phone: '13800006621', area: '城中区', detail: '阳光100 2 号楼 1801', distKm: 1.8 },
      remark: '少辣',
      customer: { name: '韦小柳', phone: '13800006621' },
      payMock: false,
    });
    assert.equal(submit.ok, true, JSON.stringify(submit));
    const order = submit.order;
    assert.equal(order._id, order.id);
    assert.equal(order.no, '#1001');
    assert.equal(order.status, 'PENDING_PAY');
    assert.equal(order.amounts.totalCents, 5500);

    // 3. 模拟支付
    const paid = await payMain({ action: 'mockPay', orderId: order.id });
    assert.equal(paid.ok, true);
    assert.equal(paid.order.status, 'PENDING_ACCEPT');
    // 未接入真实支付时返回明确未实现
    assert.equal((await payMain({ action: 'unifiedOrder', orderId: order.id })).code, 'NOT_IMPLEMENTED');

    // 4. 权限与查询
    assert.equal((await merchantMain({ action: 'list' })).code, 'FORBIDDEN');
    fake.setOpenid('owner-x');
    const mList = await merchantMain({ action: 'list' });
    assert.equal(mList.ok, true);
    assert.equal(mList.orders.length, 1);
    assert.equal((await merchantMain({ action: 'detail', orderId: order.id })).order.status, 'PENDING_ACCEPT');
    assert.equal((await merchantMain({ action: 'accept', orderId: order.id })).order.status, 'PREPARING');
    const ready = await merchantMain({ action: 'ready', orderId: order.id });
    assert.equal(ready.order.status, 'READY');
    assert.equal(ready.order.delivery.status, 'DISPATCHING');

    // 5. 生成达达发单请求信封（需要店主身份 + 环境变量密钥）
    const dispatch = await deliveryMain({ action: 'dispatchRequest', orderId: order.id });
    assert.equal(dispatch.ok, true, JSON.stringify(dispatch));
    assert.equal(dispatch.request.app_key, 'test-app-key');
    assert.equal(dispatch.request.source_id, 'test-source');
    assert.match(dispatch.request.signature, /^[0-9A-F]{32}$/);
    const dadaBody = JSON.parse(dispatch.request.body);
    assert.equal(dadaBody.origin_id, order.no);
    assert.equal(dadaBody.shop_no, 'SHOP-001');
    assert.equal(dadaBody.cargo_num, 3);
    assert.equal(dadaBody.cargo_price, '47');
    fake.setOpenid('cust-x');
    assert.equal((await deliveryMain({ action: 'dispatchRequest', orderId: order.id })).code, 'FORBIDDEN');

    // 6. 达达 HTTP 回调（跨级：待接单 → 骑士到店 → 配送中 → 已完成）
    const cb = (status, extra) => signedDadaCallback(order, status, extra);
    const r1 = await deliveryMain({ httpMethod: 'POST', body: JSON.stringify(cb(1)) });
    assert.equal(r1.ok, true, JSON.stringify(r1));
    assert.equal(r1.order.delivery.status, 'WAITING_RIDER');
    const r100 = await deliveryMain({ httpMethod: 'POST', body: JSON.stringify(cb(100)) });
    assert.equal(r100.order.delivery.status, 'RIDER_ARRIVED');
    assert.equal(r100.order.delivery.rider.name, '张师傅');
    // 重复回调幂等
    const dup = await deliveryMain({ httpMethod: 'POST', body: JSON.stringify(cb(100)) });
    assert.equal(dup.duplicated, true);
    // 骑手取餐
    const r3 = await deliveryMain({ httpMethod: 'POST', body: JSON.stringify(cb(3)) });
    assert.equal(r3.order.status, 'DELIVERING');
    // 送达
    const r4 = await deliveryMain({ httpMethod: 'POST', body: JSON.stringify(cb(4)) });
    assert.equal(r4.order.status, 'COMPLETED');
    assert.equal(fake.dump('delivery_callbacks').length, 4);

    // 伪造签名的回调被拒绝
    const forged = cb(4);
    forged.signature = 'forged';
    const bad = await deliveryMain({ httpMethod: 'POST', body: JSON.stringify(forged) });
    assert.equal(bad.code, 'INVALID_SIGNATURE');

    // 7. 店主查看最终状态
    fake.setOpenid('owner-x');
    const finalDetail = await merchantMain({ action: 'detail', orderId: order.id });
    assert.equal(finalDetail.order.status, 'COMPLETED');
    assert.equal(finalDetail.order.delivery.status, 'DELIVERED');

    // 8. 定时任务
    const tick = await timerMain({});
    assert.equal(tick.ok, true);
    assert.deepEqual(tick.summary, { autoReady: [], expiredPay: [], needDispatch: [] });

    // 9. 顾客列表/取消入口与未知动作
    fake.setOpenid('cust-x');
    const list = await orderMain({ action: 'list' });
    assert.equal(list.orders.length, 1);
    assert.equal((await orderMain({ action: 'nope' })).code, 'UNKNOWN_ACTION');
    assert.equal((await orderMain({ action: 'cancel', orderId: order.id, payload: { reason: '点错了' } })).code, 'INVALID_STATUS');
  } finally {
    Object.keys(oldEnv).forEach((key) => {
      if (oldEnv[key] === undefined) delete process.env[key];
      else process.env[key] = oldEnv[key];
    });
  }
});
