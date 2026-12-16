'use strict';

/**
 * 工程静态校验（无需微信开发者工具）：
 *  1. 两套小程序内 lib/shared 与 packages/shared 源码一致；
 *  2. JSON 配置可解析，app.json 中的页面 / 分包 / tabBar 页面文件齐全（.js/.json/.wxml/.wxss）；
 *  3. 全部 JS 通过语法检查（vm.Script 仅解析不执行）；
 *  4. WXML 标签成对闭合（自闭合 / 注释 / 常见空元素除外）；
 *  5. 种子菜品的 SVG 资源在两套小程序中都存在；
 *  6. project.config.json 的基本字段合法（允许 touristappid 或 wx 开头的 AppID）。
 * 用法：node scripts/check-project.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createSeed } = require('../packages/shared/seed');
const { listSharedFiles, TARGETS, SRC_DIR } = require('./sync-shared');

const ROOT = path.resolve(__dirname, '..');
const APPS = [
  { name: 'customer', dir: path.join(ROOT, 'customer'), title: '顾客端小程序' },
  { name: 'merchant', dir: path.join(ROOT, 'merchant'), title: '商家版小程序' },
];

const VOID_TAGS = new Set(['image', 'input', 'icon', 'import', 'include', 'wxs', 'switch', 'slider', 'progress']);

function walk(dir, ext, out) {
  const list = out || [];
  if (!fs.existsSync(dir)) return list;
  fs.readdirSync(dir, { withFileTypes: true }).forEach((ent) => {
    if (ent.name === 'node_modules' || ent.name === 'miniprogram_npm' || ent.name.startsWith('.')) return;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, ext, list);
    else if (ent.name.endsWith(ext)) list.push(full);
  });
  return list;
}

function stripWxmlComments(src) {
  return src.replace(/<!--[\s\S]*?-->/g, '');
}

/** 简化版 WXML 标签配对检查，返回错误描述数组 */
function checkWxmlBalance(src) {
  const errors = [];
  const clean = stripWxmlComments(src);
  const tagRe = /<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>])*?)(\/?)>/g;
  const stack = [];
  let m;
  while ((m = tagRe.exec(clean))) {
    const closing = m[1] === '/';
    const name = m[2];
    const selfClosing = m[4] === '/';
    if (closing) {
      if (!stack.length) {
        errors.push(`多余的结束标签 </${name}>`);
      } else {
        const top = stack.pop();
        if (top.name !== name) errors.push(`标签未正确闭合：<${top.name}> 被 </${name}> 关闭`);
      }
    } else if (!selfClosing && !VOID_TAGS.has(name)) {
      stack.push({ name });
    }
  }
  stack.forEach((t) => errors.push(`标签 <${t.name}> 未闭合`));
  return errors;
}

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

function checkSharedSync(errors) {
  const files = listSharedFiles();
  TARGETS.forEach((dir) => {
    files.forEach((f) => {
      const src = fs.readFileSync(path.join(SRC_DIR, f), 'utf8');
      const dstPath = path.join(dir, f);
      if (!fs.existsSync(dstPath)) {
        errors.push(`缺少同步文件 ${rel(dstPath)}（请运行 npm run sync）`);
      } else if (fs.readFileSync(dstPath, 'utf8') !== src) {
        errors.push(`共享模块未同步：${rel(dstPath)} 与 packages/shared/${f} 不一致（请运行 npm run sync）`);
      }
    });
  });
}

function checkJsSyntax(file, errors) {
  const code = fs.readFileSync(file, 'utf8');
  try {
    new vm.Script(code, { filename: file });
  } catch (e) {
    errors.push(`JS 语法错误 ${rel(file)}: ${e.message}`);
  }
}

function checkJson(file, errors) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    errors.push(`JSON 解析失败 ${rel(file)}: ${e.message}`);
    return null;
  }
}

function checkApp(app, errors) {
  const appDir = app.dir;
  const cfgPath = path.join(appDir, 'project.config.json');
  if (!fs.existsSync(cfgPath)) {
    errors.push(`${app.name}: 缺少 project.config.json`);
    return;
  }
  const cfg = checkJson(cfgPath, errors);
  if (cfg) {
    if (!cfg.appid || !(cfg.appid === 'touristappid' || /^wx[0-9a-f]{16}$/i.test(cfg.appid))) {
      errors.push(`${app.name}: project.config.json 的 appid 应为 touristappid 或 wx 开头的 18 位 AppID，当前为 "${cfg.appid}"`);
    }
    if (cfg.compileType !== 'miniprogram') errors.push(`${app.name}: compileType 应为 miniprogram`);
    if (cfg.projectname !== `food-delivery-${app.name}`) {
      errors.push(`${app.name}: projectname 建议为 food-delivery-${app.name}，当前为 "${cfg.projectname}"`);
    }
  }

  const appJsonPath = path.join(appDir, 'app.json');
  if (!fs.existsSync(appJsonPath)) {
    errors.push(`${app.name}: 缺少 app.json`);
    return;
  }
  const appJson = checkJson(appJsonPath, errors);
  if (!appJson) return;
  const pages = Array.isArray(appJson.pages) ? appJson.pages : [];
  if (!pages.length) errors.push(`${app.name}: app.json 未配置 pages`);
  if (!fs.existsSync(path.join(appDir, 'app.js'))) errors.push(`${app.name}: 缺少 app.js`);
  if (!fs.existsSync(path.join(appDir, 'app.wxss'))) errors.push(`${app.name}: 缺少 app.wxss`);
  if (appJson.sitemapLocation && !fs.existsSync(path.join(appDir, appJson.sitemapLocation))) {
    errors.push(`${app.name}: sitemap 文件不存在 ${appJson.sitemapLocation}`);
  }

  pages.forEach((p) => {
    ['js', 'json', 'wxml', 'wxss'].forEach((ext) => {
      const f = path.join(appDir, `${p}.${ext}`);
      if (!fs.existsSync(f)) errors.push(`${app.name}: 页面文件缺失 ${p}.${ext}`);
    });
  });

  const tabs = appJson.tabBar && Array.isArray(appJson.tabBar.list) ? appJson.tabBar.list : [];
  tabs.forEach((t) => {
    if (pages.indexOf(t.pagePath) === -1) {
      errors.push(`${app.name}: tabBar 页面 ${t.pagePath} 不在 pages 中`);
    }
    if (t.iconPath && !fs.existsSync(path.join(appDir, t.iconPath))) {
      errors.push(`${app.name}: tabBar 图标不存在 ${t.iconPath}`);
    }
  });

  // JS 语法 & WXML 闭合
  walk(appDir, '.js').forEach((f) => checkJsSyntax(f, errors));
  walk(appDir, '.json').forEach((f) => checkJson(f, errors));
  walk(appDir, '.wxml').forEach((f) => {
    const src = fs.readFileSync(f, 'utf8');
    const errs = checkWxmlBalance(src);
    errs.forEach((e) => errors.push(`${rel(f)}: ${e}`));
    // 常见错误：mustache 内直接写 < 比较符，WXML 解析会异常
    const m = src.match(/\{\{[^}]*<[^}]*\}\}/);
    if (m) errors.push(`${rel(f)}: mustache 表达式中出现 "<"，请在 JS 中预计算布尔值`);
  });
}

function checkAssets(errors) {
  const { products } = createSeed();
  if (products.length !== 24) errors.push(`种子菜品数量应为 24，当前为 ${products.length}`);
  products.forEach((p) => {
    if (p.image !== `/assets/dishes/${p.id}.svg`) {
      errors.push(`种子菜品 ${p.id} 的 image 路径不符合约定：${p.image}`);
    }
    APPS.forEach((app) => {
      const f = path.join(app.dir, p.image.replace(/^\//, ''));
      if (!fs.existsSync(f)) errors.push(`缺少菜品插画 ${rel(f)}（请运行 npm run gen:dishes）`);
    });
  });
}

function checkAll() {
  const errors = [];
  checkSharedSync(errors);
  APPS.forEach((app) => checkApp(app, errors));
  checkAssets(errors);
  return errors;
}

if (require.main === module) {
  const errors = checkAll();
  if (errors.length) {
    console.error(`[check-project] 发现 ${errors.length} 个问题：`);
    errors.forEach((e) => console.error(' - ' + e));
    process.exit(1);
  }
  console.log('[check-project] 通过：共享同步、配置、页面文件、JS 语法、WXML 闭合、菜品插画均正常');
}

module.exports = { checkAll, checkWxmlBalance, APPS };
