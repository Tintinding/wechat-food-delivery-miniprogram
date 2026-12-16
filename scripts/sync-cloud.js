'use strict';

/**
 * 云函数依赖同步：把 packages/shared（除构建期插画模块）与 packages/cloud 分别复制到
 * 每个云函数目录的 lib/shared 与 lib/cloud，保持两套模块的相对路径（services.js 仍 require('../shared/index')）。
 * 用法：node scripts/sync-cloud.js（npm test 的 pretest 会自动执行）
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SHARED_DIR = path.join(ROOT, 'packages', 'shared');
const CLOUD_DIR = path.join(ROOT, 'packages', 'cloud');
const FUNCTIONS = ['order', 'pay', 'merchant', 'delivery', 'timer'];
const EXCLUDE_SHARED = new Set(['dish-art.js']);

function copyDirClean(srcDir, dstDir, files) {
  fs.mkdirSync(dstDir, { recursive: true });
  const keep = new Set(files);
  fs.readdirSync(dstDir).forEach((f) => {
    if (f.endsWith('.js') && !keep.has(f)) fs.unlinkSync(path.join(dstDir, f));
  });
  files.forEach((f) => fs.copyFileSync(path.join(srcDir, f), path.join(dstDir, f)));
}

function syncCloud() {
  const sharedFiles = fs.readdirSync(SHARED_DIR).filter((f) => f.endsWith('.js') && !EXCLUDE_SHARED.has(f));
  const cloudFiles = fs.readdirSync(CLOUD_DIR).filter((f) => f.endsWith('.js'));

  FUNCTIONS.forEach((fn) => {
    const libDir = path.join(ROOT, 'cloudfunctions', fn, 'lib');
    fs.mkdirSync(libDir, { recursive: true });
    // 清理旧版扁平结构遗留的 lib/*.js
    fs.readdirSync(libDir).forEach((f) => {
      if (f.endsWith('.js')) fs.unlinkSync(path.join(libDir, f));
    });
    copyDirClean(SHARED_DIR, path.join(libDir, 'shared'), sharedFiles);
    copyDirClean(CLOUD_DIR, path.join(libDir, 'cloud'), cloudFiles);
  });
  return { functions: FUNCTIONS, sharedFiles: sharedFiles.length, cloudFiles: cloudFiles.length };
}

if (require.main === module) {
  const r = syncCloud();
  console.log(`[sync-cloud] 已同步 ${r.sharedFiles} 个共享模块 + ${r.cloudFiles} 个云端模块到 ${r.functions.length} 个云函数的 lib/{shared,cloud}`);
}

module.exports = { syncCloud, FUNCTIONS, SHARED_DIR, CLOUD_DIR, EXCLUDE_SHARED };
