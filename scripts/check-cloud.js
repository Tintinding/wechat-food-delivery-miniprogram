'use strict';

/**
 * 云函数静态校验：入口 / 配置 / 依赖 / lib/{shared,cloud} 同步一致 / 语法解析。
 * 用法：node scripts/check-cloud.js（或 npm run check）
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { syncCloud, FUNCTIONS, SHARED_DIR, CLOUD_DIR, EXCLUDE_SHARED } = require('./sync-cloud');

const ROOT = path.resolve(__dirname, '..');
const CF_DIR = path.join(ROOT, 'cloudfunctions');

function checkCloud() {
  const errors = [];
  const sharedFiles = fs.readdirSync(SHARED_DIR).filter((f) => f.endsWith('.js') && !EXCLUDE_SHARED.has(f));
  const cloudFiles = fs.readdirSync(CLOUD_DIR).filter((f) => f.endsWith('.js'));

  const checkCopies = (fn, sub, srcDir, files) => {
    files.forEach((f) => {
      const dst = path.join(CF_DIR, fn, 'lib', sub, f);
      if (!fs.existsSync(dst)) errors.push(`cloudfunctions/${fn}/lib/${sub}/${f} 缺失（请运行 npm run sync:cloud）`);
      else if (fs.readFileSync(dst, 'utf8') !== fs.readFileSync(path.join(srcDir, f), 'utf8')) {
        errors.push(`cloudfunctions/${fn}/lib/${sub}/${f} 与源码不一致（请运行 npm run sync:cloud）`);
      }
    });
  };

  FUNCTIONS.forEach((fn) => {
    checkCopies(fn, 'shared', SHARED_DIR, sharedFiles);
    checkCopies(fn, 'cloud', CLOUD_DIR, cloudFiles);

    const libDir = path.join(CF_DIR, fn, 'lib');
    const entry = path.join(CF_DIR, fn, 'index.js');
    if (!fs.existsSync(entry)) {
      errors.push(`cloudfunctions/${fn}/index.js 缺失`);
    } else {
      const code = fs.readFileSync(entry, 'utf8');
      try {
        new vm.Script(code, { filename: entry });
      } catch (e) {
        errors.push(`cloudfunctions/${fn}/index.js 语法错误: ${e.message}`);
      }
      const re = /require\('\.\/lib\/([\w-]+)\/([\w-]+)'\)/g;
      let m;
      while ((m = re.exec(code))) {
        if (!fs.existsSync(path.join(libDir, m[1], `${m[2]}.js`))) {
          errors.push(`cloudfunctions/${fn}/index.js 引用了不存在的 ./lib/${m[1]}/${m[2]}.js`);
        }
      }
    }

    const pkgPath = path.join(CF_DIR, fn, 'package.json');
    if (!fs.existsSync(pkgPath)) {
      errors.push(`cloudfunctions/${fn}/package.json 缺失`);
    } else {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (!pkg.dependencies || !pkg.dependencies['wx-server-sdk']) errors.push(`cloudfunctions/${fn}/package.json 缺少 wx-server-sdk 依赖`);
      } catch (e) {
        errors.push(`cloudfunctions/${fn}/package.json 解析失败: ${e.message}`);
      }
    }
  });

  const timerCfg = path.join(CF_DIR, 'timer', 'config.json');
  if (!fs.existsSync(timerCfg)) errors.push('cloudfunctions/timer/config.json 缺失（需要每分钟定时触发器）');
  else {
    try {
      const cfg = JSON.parse(fs.readFileSync(timerCfg, 'utf8'));
      if (!Array.isArray(cfg.triggers) || !cfg.triggers.length) errors.push('cloudfunctions/timer/config.json 未配置 triggers');
    } catch (e) {
      errors.push(`cloudfunctions/timer/config.json 解析失败: ${e.message}`);
    }
  }

  fs.readdirSync(CF_DIR, { withFileTypes: true }).forEach((ent) => {
    if (ent.isDirectory() && FUNCTIONS.indexOf(ent.name) === -1) {
      errors.push(`cloudfunctions/${ent.name} 不是已登记的云函数（请同步更新 scripts/sync-cloud.js 的 FUNCTIONS）`);
    }
  });

  cloudFiles.forEach((f) => {
    try {
      new vm.Script(fs.readFileSync(path.join(CLOUD_DIR, f), 'utf8'), { filename: f });
    } catch (e) {
      errors.push(`packages/cloud/${f} 语法错误: ${e.message}`);
    }
  });

  return errors;
}

if (require.main === module) {
  const errs0 = checkCloud();
  if (errs0.some((e) => e.includes('缺失') || e.includes('不一致'))) syncCloud();
  const errors = checkCloud();
  if (errors.length) {
    console.error(`[check-cloud] 发现 ${errors.length} 个问题：`);
    errors.forEach((e) => console.error(' - ' + e));
    process.exit(1);
  }
  console.log('[check-cloud] 通过：云函数入口 / 配置 / 依赖 / lib 同步 / 语法均正常');
}

module.exports = { checkCloud };
