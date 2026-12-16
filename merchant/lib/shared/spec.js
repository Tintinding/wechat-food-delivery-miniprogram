'use strict';

/**
 * 菜品规格分组的选择方式（唯一判定规则，两端与云端共用）：
 * - group.multi === true 多选；=== false 单选；
 * - 兼容旧数据：未写 multi 字段时沿用旧规则（第 1 组单选、其余多选）。
 * 商家端菜品编辑分组页可显式切换单选 / 多选，保存后一律写入布尔字段。
 */

function isSpecGroupMulti(group, groupIndex) {
  if (group && typeof group.multi === 'boolean') return group.multi;
  return Number(groupIndex) > 0;
}

/** 选择方式展示文案：单选 / 多选 */
function specSelectLabel(multi) {
  return multi ? '多选' : '单选';
}

/**
 * 规范化规格分组（用于保存菜品时落库）：
 * - 去掉空名称 / 空选项的分组，裁剪名称长度（分组 10 字、选项 12 字），金额取整为非负分；
 * - 补全 multi 布尔值（旧数据按 isSpecGroupMulti 兼容规则推断）。
 */
function normalizeSpecs(specs) {
  return (specs || [])
    .map((g, gi) => ({
      name: String((g && g.name) || '').trim().slice(0, 10),
      multi: isSpecGroupMulti(g, gi),
      options: ((g && g.options) || [])
        .map((o) => ({
          name: String((o && o.name) || '').trim().slice(0, 12),
          addCents: Math.max(0, Math.round(Number(o && o.addCents) || 0)),
        }))
        .filter((o) => o.name),
    }))
    .filter((g) => g.name && g.options.length);
}

module.exports = { isSpecGroupMulti, specSelectLabel, normalizeSpecs };
