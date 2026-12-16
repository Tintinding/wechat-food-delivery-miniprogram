'use strict';

/**
 * 云数据库适配器：把 wx-server-sdk 的 cloud.database() 包装成统一异步接口
 *   get(collection, id) / find(collection, filter) / insert(collection, doc) / update(collection, id, patch) / remove(collection, id)
 * 服务层（services.js）只依赖该接口，单测用内存实现替换，云函数里传入 cloud.database()。
 */

function createCloudDb(database) {
  if (!database || typeof database.collection !== 'function') {
    throw new Error('createCloudDb 需要传入 cloud.database()');
  }
  return {
    async get(coll, id) {
      try {
        const res = await database.collection(coll).doc(String(id)).get();
        return (res && res.data) || null;
      } catch (e) {
        // 云开发在文档不存在时会抛错或返回空 data，统一按不存在处理
        return null;
      }
    },

    async find(coll, filter) {
      const query = filter && Object.keys(filter).length ? database.collection(coll).where(filter) : database.collection(coll);
      const res = await query.limit(100).get();
      return (res && res.data) || [];
    },

    async insert(coll, doc) {
      const id = String(doc._id || doc.id);
      const data = Object.assign({}, doc);
      delete data._id;
      await database.collection(coll).doc(id).set({ data });
      return Object.assign({ _id: id }, data);
    },

    async update(coll, id, patch) {
      const data = Object.assign({}, patch);
      delete data._id;
      await database.collection(coll).doc(String(id)).update({ data });
      const next = await database.collection(coll).doc(String(id)).get();
      return (next && next.data) || null;
    },

    async remove(coll, id) {
      try {
        await database.collection(coll).doc(String(id)).remove();
      } catch (e) {
        // 已不存在时忽略
      }
    },
  };
}

module.exports = { createCloudDb };
