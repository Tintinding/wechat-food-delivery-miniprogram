'use strict';

/** 内存版 DB 适配器（接口与 packages/cloud/cloud-db.js 一致），用于云函数服务层单测 */

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function createMemoryDb(initial) {
  const store = new Map();

  function coll(name) {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  }

  const db = {
    async get(name, id) {
      const doc = coll(name).get(String(id));
      return doc ? clone(doc) : null;
    },
    async find(name, filter) {
      const keys = filter ? Object.keys(filter) : [];
      const out = [];
      coll(name).forEach((doc) => {
        if (keys.every((k) => doc[k] === filter[k])) out.push(clone(doc));
      });
      return out;
    },
    async insert(name, doc) {
      const c = clone(doc);
      const id = String(c._id || c.id);
      c._id = id;
      if (coll(name).has(id)) throw new Error(`duplicate key: ${name}/${id}`);
      coll(name).set(id, c);
      return clone(c);
    },
    async update(name, id, patch) {
      const cur = coll(name).get(String(id));
      if (!cur) throw new Error(`doc not found: ${name}/${id}`);
      const next = Object.assign({}, cur, clone(patch), { _id: cur._id });
      coll(name).set(String(id), next);
      return clone(next);
    },
    async remove(name, id) {
      coll(name).delete(String(id));
    },
    _dump(name) {
      return Array.from(coll(name).values()).map(clone);
    },
  };

  if (initial) {
    Object.keys(initial).forEach((name) => {
      initial[name].forEach((doc) => {
        const c = clone(doc);
        c._id = String(c._id || c.id);
        coll(name).set(c._id, c);
      });
    });
  }
  return db;
}

module.exports = { createMemoryDb };
