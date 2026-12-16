'use strict';

/**
 * 单店样板种子数据（与 prototype 的「阿柳螺蛳粉（城中万达店）」一致）：
 * 门店 1 家、4 个分类、24 款菜品（招牌螺蛳粉 7 / 卤味小吃 8 / 饮品甜品 6 / 超值套餐 3）。
 * 金额用「分」；商家真实上线时由云端 shops / categories / products 集合下发同构数据。
 */

const DISH_ART_KINDS = [
  'plain', 'egg', 'dry', 'charsiu', 'duck', 'beef', 'double',
  'snackDuck', 'snackTofu', 'snackEgg', 'snackWing', 'oilTofu', 'snackBamboo', 'crispyPork', 'snackFriedEgg',
  'plum', 'soymilk', 'mungbean', 'corn', 'jelly', 'soybean',
  'combo1', 'combo2', 'combo3',
];

function dishImage(id) {
  return `/assets/dishes/${id}.svg`;
}

function buildShop() {
  return {
    id: 'shop_main',
    name: '阿柳螺蛳粉（城中万达店）',
    shortName: '阿柳螺蛳粉',
    owner: '韦店主',
    rating: '4.8',
    monthlySales: '月售 1200+',
    etaText: '约 32 分钟',
    notice: '今日例汤免费；加炸腐竹第二份半价～',
    address: '城中区·城中万达广场 1 楼',
    phone: '0772-888 6621',
    hours: '10:00–22:00',
    // 地图选点用坐标（模拟值，上线前按门店实际位置校准）
    location: { latitude: 24.3264, longitude: 109.4206 },
    open: true,
    /** 以下为门店设置（元 / km / 分钟 / 份） */
    minPrice: 20, // 起送金额（仅商品金额门槛，不含配送费）
    packFee: 2, // 打包费（每单固定，可设 0 不收）
    radius: 5, // 配送半径（0.5–10 km）
    diffCap: 2, // 下单与发单价差商家承担上限（元/单）
    tipCap: 5, // 单笔追加配送费上限（元）
    autoReady: true, // 自动出餐开关（默认开启）
    autoReadyMin: 10, // 自动出餐分钟（1–120）
    mainProvider: 'dada',
    heavyFee: {
      // 第一段起点之前份数免费（8 份）；超过 25 份提示建议分单
      tiers: [
        { from: 9, to: 15, add: 3 },
        { from: 16, to: 25, add: 6 },
        { from: 26, to: null, add: 10 },
      ],
    },
    tiers: [
      { from: 0, to: 1.5, fee: 4 },
      { from: 1.5, to: 3, fee: 6 },
      { from: 3, to: 5, fee: 8 },
    ],
    feeRules: [
      {
        id: 'r1',
        name: '夜间配送',
        enabled: false,
        start: '22:00',
        end: '06:00',
        days: [1, 2, 3, 4, 5, 6, 0],
        dateFrom: '',
        dateTo: '',
        mode: 'fixed',
        value: 2,
      },
    ],
  };
}

function buildCategories() {
  return [
    { id: 'c1', name: '招牌螺蛳粉', sort: 1 },
    { id: 'c2', name: '卤味小吃', sort: 2 },
    { id: 'c3', name: '饮品甜品', sort: 3 },
    { id: 'c4', name: '超值套餐', sort: 4 },
  ];
}

function noodleSpecs() {
  return [
    {
      name: '辣度',
      multi: false, // 单选（默认选中微辣）
      options: [
        { name: '不辣', addCents: 0 },
        { name: '微辣', addCents: 0 },
        { name: '中辣', addCents: 0 },
        { name: '特辣', addCents: 0 },
      ],
    },
    {
      name: '加料',
      multi: true, // 多选（可同时加多种）
      options: [
        { name: '炸蛋', addCents: 300 },
        { name: '卤蛋', addCents: 200 },
        { name: '炸腐竹', addCents: 200 },
        { name: '油豆腐', addCents: 150 },
      ],
    },
  ];
}

function buildProducts() {
  const raw = [
    { id: 'p1', catId: 'c1', name: '原味螺蛳粉', desc: '慢熬螺蛳汤底 · 酸笋、腐竹、花生', priceCents: 1800, emoji: '🍜', bg: '#FFF1E4', sales: 328, tag: '招牌', artKind: 'plain', weightG: 650 },
    { id: 'p2', catId: 'c1', name: '招牌炸蛋螺蛳粉', desc: '现炸蛋吸满汤汁，一口爆汁', priceCents: 2200, emoji: '🍳', bg: '#FFF4D6', sales: 210, tag: '热销', artKind: 'egg', weightG: 720 },
    { id: 'p3', catId: 'c1', name: '干捞螺蛳粉', desc: '浓香干拌，卤水入味', priceCents: 2000, emoji: '🥢', bg: '#F0F6EA', sales: 156, tag: '', artKind: 'dry', weightG: 620 },
    { id: 'p4', catId: 'c1', name: '脆皮叉烧螺蛳粉', desc: '每日限量 · 现烤叉烧', priceCents: 2600, emoji: '🍖', bg: '#FDECEA', sales: 88, tag: '限量', artKind: 'charsiu', weightG: 760, soldOut: true },
    { id: 'p10', catId: 'c1', name: '鸭脚螺蛳粉', desc: '先卤后煮的鸭脚，软糯脱骨', priceCents: 2400, emoji: '🍜', bg: '#FFF3E6', sales: 132, tag: '', artKind: 'duck', weightG: 780 },
    { id: 'p11', catId: 'c1', name: '牛腩螺蛳粉', desc: '大块牛腩，汤头更浓', priceCents: 2800, emoji: '🥩', bg: '#FFF1E8', sales: 76, tag: '', artKind: 'beef', weightG: 820 },
    { id: 'p12', catId: 'c1', name: '双拼螺蛳粉', desc: '炸蛋 + 叉烧，一次满足', priceCents: 3000, emoji: '🍱', bg: '#FFF6E8', sales: 64, tag: '新品', artKind: 'double', weightG: 820 },
    { id: 'p5', catId: 'c2', name: '卤鸭脚（2 只）', desc: '软糯脱骨，越啃越香', priceCents: 600, emoji: '🦆', bg: '#F3EEFF', sales: 120, tag: '', artKind: 'snackDuck', weightG: 180 },
    { id: 'p6', catId: 'c2', name: '炸腐竹', desc: '加一份更满足', priceCents: 300, emoji: '🥠', bg: '#FFF3DF', sales: 96, tag: '', artKind: 'snackTofu', weightG: 60 },
    { id: 'p7', catId: 'c2', name: '卤蛋', desc: '老卤入味', priceCents: 200, emoji: '🥚', bg: '#FFF7DE', sales: 140, tag: '', artKind: 'snackEgg', weightG: 60 },
    { id: 'p13', catId: 'c2', name: '卤鸭翅（2 只）', desc: '卤香入骨，越啃越有味', priceCents: 800, emoji: '🍗', bg: '#FFF1E4', sales: 58, tag: '', artKind: 'snackWing', weightG: 200 },
    { id: 'p14', catId: 'c2', name: '油豆腐', desc: '吸满汤汁更好吃', priceCents: 200, emoji: '🧆', bg: '#FFF6E3', sales: 82, tag: '', artKind: 'oilTofu', weightG: 80 },
    { id: 'p15', catId: 'c2', name: '酸笋', desc: '柳州酸笋，酸辣开胃', priceCents: 300, emoji: '🥬', bg: '#F5F7E8', sales: 71, tag: '', artKind: 'snackBamboo', weightG: 90 },
    { id: 'p16', catId: 'c2', name: '脆皮锅烧', desc: '现炸锅烧，外酥里嫩', priceCents: 1200, emoji: '🥓', bg: '#FDEEE2', sales: 49, tag: '', artKind: 'crispyPork', weightG: 150 },
    { id: 'p17', catId: 'c2', name: '炸蛋', desc: '现炸虎皮炸蛋，吸汁一绝', priceCents: 300, emoji: '🍳', bg: '#FFF4D9', sales: 118, tag: '', artKind: 'snackFriedEgg', weightG: 70 },
    { id: 'p8', catId: 'c3', name: '冰镇酸梅汤', desc: '解辣解腻，冰镇更爽', priceCents: 500, emoji: '🥤', bg: '#EDF5FF', sales: 180, tag: '', artKind: 'plum', weightG: 480 },
    { id: 'p9', catId: 'c3', name: '原味豆奶', desc: '柳州人的标配', priceCents: 400, emoji: '🥛', bg: '#F4F7F0', sales: 110, tag: '', artKind: 'soymilk', weightG: 450 },
    { id: 'p18', catId: 'c3', name: '绿豆沙', desc: '绵密细滑，清热解辣', priceCents: 600, emoji: '🥣', bg: '#F0F7EA', sales: 66, tag: '', artKind: 'mungbean', weightG: 450 },
    { id: 'p19', catId: 'c3', name: '甜玉米汁', desc: '现榨玉米，清甜浓香', priceCents: 600, emoji: '🌽', bg: '#FFF7E1', sales: 53, tag: '', artKind: 'corn', weightG: 480 },
    { id: 'p20', catId: 'c3', name: '红糖凉粉', desc: '手搓凉粉配红糖水', priceCents: 700, emoji: '🍧', bg: '#F9F0EA', sales: 47, tag: '', artKind: 'jelly', weightG: 450 },
    { id: 'p21', catId: 'c3', name: '冰镇豆浆', desc: '现磨黄豆，冰爽顺口', priceCents: 300, emoji: '🥛', bg: '#F6F4EC', sales: 39, tag: '', artKind: 'soybean', weightG: 450 },
    { id: 'p22', catId: 'c4', name: '一人食套餐', desc: '原味螺蛳粉 + 卤蛋 + 原味豆奶', priceCents: 2300, emoji: '🍱', bg: '#FFF2E6', sales: 95, tag: '超值', artKind: 'combo1', weightG: 1100 },
    { id: 'p23', catId: 'c4', name: '炸蛋鸭脚套餐', desc: '招牌炸蛋螺蛳粉 + 卤鸭脚 + 酸梅汤', priceCents: 3000, emoji: '🍱', bg: '#FFF3E0', sales: 72, tag: '热销', artKind: 'combo2', weightG: 1350 },
    { id: 'p24', catId: 'c4', name: '双人分享餐', desc: '2 份原味螺蛳粉 + 卤鸭脚 + 炸腐竹 + 2 杯酸梅汤', priceCents: 5600, emoji: '🍱', bg: '#FFF0EC', sales: 38, tag: '超值', artKind: 'combo3', weightG: 2100 },
  ];

  return raw.map((p, idx) => {
    const hasSpecs = p.catId === 'c1';
    return Object.assign({}, p, {
      image: dishImage(p.id),
      soldOut: !!p.soldOut,
      hasSpecs,
      specs: hasSpecs ? noodleSpecs() : [],
      sort: idx + 1,
    });
  });
}

/** 返回一份全新的种子数据（避免调用方修改共享引用） */
function createSeed() {
  return {
    shop: buildShop(),
    categories: buildCategories(),
    products: buildProducts(),
  };
}

module.exports = {
  DISH_ART_KINDS,
  dishImage,
  buildShop,
  buildCategories,
  buildProducts,
  createSeed,
};
