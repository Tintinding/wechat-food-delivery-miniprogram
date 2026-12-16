'use strict';

/**
 * 根据共享种子菜品生成 24 款卡通 SVG 插画，写入两套小程序的 assets/dishes/。
 * 用法：node scripts/gen-dishes.js
 */

const fs = require('fs');
const path = require('path');
const { dishArtSvg } = require('../packages/shared/dish-art');
const { createSeed } = require('../packages/shared/seed');

const ROOT = path.resolve(__dirname, '..');
const TARGETS = [
  path.join(ROOT, 'customer', 'assets', 'dishes'),
  path.join(ROOT, 'merchant', 'assets', 'dishes'),
];

function generate() {
  const { products } = createSeed();
  const svgs = products.map((p) => {
    const svg = dishArtSvg(p.artKind);
    if (!svg.startsWith('<svg') || !svg.endsWith('</svg>')) {
      throw new Error(`菜品 ${p.id} 的插画生成失败（artKind=${p.artKind}）`);
    }
    return { file: `${p.id}.svg`, svg };
  });

  TARGETS.forEach((dir) => {
    fs.mkdirSync(dir, { recursive: true });
    const keep = new Set(svgs.map((s) => s.file));
    fs.readdirSync(dir).forEach((f) => {
      if (f.endsWith('.svg') && !keep.has(f)) fs.unlinkSync(path.join(dir, f));
    });
    svgs.forEach((s) => fs.writeFileSync(path.join(dir, s.file), s.svg, 'utf8'));
  });
  return svgs.length;
}

if (require.main === module) {
  const n = generate();
  console.log(`[gen-dishes] 已生成 ${n} 张菜品 SVG 到 customer/assets/dishes 与 merchant/assets/dishes`);
}

module.exports = { generate, TARGETS };
