'use strict';

/**
 * 把 packages/shared 的领域模块同步到两套小程序内（小程序只能 require 自身目录内的文件）。
 * 用法：node scripts/sync-shared.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'packages', 'shared');
const TARGETS = [
  path.join(ROOT, 'customer', 'lib', 'shared'),
  path.join(ROOT, 'merchant', 'lib', 'shared'),
];
// 仅构建期使用（生成 SVG 资源），不进小程序运行时
const BUILD_ONLY = new Set(['dish-art.js']);

function listSharedFiles() {
  return fs
    .readdirSync(SRC_DIR)
    .filter((f) => f.endsWith('.js') && !BUILD_ONLY.has(f))
    .sort();
}

function sync() {
  const files = listSharedFiles();
  TARGETS.forEach((dir) => {
    fs.mkdirSync(dir, { recursive: true });
    // 清理目标目录中已不存在的旧文件
    fs.readdirSync(dir).forEach((f) => {
      if (f.endsWith('.js') && files.indexOf(f) === -1) fs.unlinkSync(path.join(dir, f));
    });
    files.forEach((f) => {
      fs.copyFileSync(path.join(SRC_DIR, f), path.join(dir, f));
    });
  });
  return files;
}

if (require.main === module) {
  const files = sync();
  console.log(`[sync-shared] 已同步 ${files.length} 个模块到 customer/lib/shared 与 merchant/lib/shared`);
}

module.exports = { sync, listSharedFiles, TARGETS, SRC_DIR };
