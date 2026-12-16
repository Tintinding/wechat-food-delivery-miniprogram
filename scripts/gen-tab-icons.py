#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
生成两套小程序底部导航（自定义 tabBar + 原生 tabBar 备用）的 PNG 图标。

用法：python scripts/gen-tab-icons.py
输出：customer/assets/tab/*.png、merchant/assets/tab/*.png（96x96，含普通态与选中态）
风格：线性圆头图标；未选中 #8A8F98 线稿，选中 #F4562A 描边 + #FFE3D6 浅橙填充。
画布按 96 网格设计，4x 超采样绘制后 LANCZOS 缩小，保证小尺寸下边缘平滑。
"""

import math
import os
import tempfile

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 4  # 超采样倍率
SIZE = 96
W = 7  # 线宽（96 网格坐标系内）
OFF = (138, 143, 152)   # #8A8F98
ON = (244, 86, 42)      # #F4562A
FILL = (255, 227, 214)  # #FFE3D6


def arc_pts(cx, cy, rx, ry, a0, a1, n=48):
    pts = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        pts.append((cx + rx * math.cos(a), cy + ry * math.sin(a)))
    return pts


def stroke(d, pts, color, w=W, closed=False):
    """圆头圆角折线（自动在端点/拐点补圆）"""
    p = [(x * S, y * S) for x, y in pts]
    if closed and p:
        p = p + [p[0]]
    ww = max(1, int(round(w * S)))
    d.line(p, fill=color, width=ww, joint='curve')
    r = ww / 2.0
    for x, y in p:
        d.ellipse([x - r, y - r, x + r, y + r], fill=color)


def fill_poly(d, pts, color):
    d.polygon([(x * S, y * S) for x, y in pts], fill=color)


def fill_dot(d, cx, cy, r, color):
    d.ellipse([(cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S], fill=color)


def ring(d, cx, cy, r, color, w=W):
    stroke(d, arc_pts(cx, cy, r, r, 0, 360, 72), color, w, closed=True)


def rrect(d, box, radius, color, w=W, fill=None):
    x0, y0, x1, y1 = box
    ww = max(1, int(round(w * S)))
    if fill:
        d.rounded_rectangle([x0 * S, y0 * S, x1 * S, y1 * S], radius=radius * S, fill=fill)
    d.rounded_rectangle([x0 * S, y0 * S, x1 * S, y1 * S], radius=radius * S, outline=color, width=ww)


# ---------------- 图标绘制（96 x 96 网格） ----------------

def draw_home(d, cl, fill):
    """点餐：一碗粉 + 筷子"""
    if fill:
        # 碗身（半椭圆）填充
        fill_poly(d, arc_pts(48, 45, 27, 25, 0, 180, 36), fill)
    stroke(d, arc_pts(48, 45, 27, 25, 0, 180, 36), cl)  # 碗身
    stroke(d, [(16, 45), (80, 45)], cl)                 # 碗沿
    stroke(d, [(37, 76), (59, 76)], cl)                 # 碗托
    stroke(d, [(61, 12), (69, 43)], cl, w=6)            # 筷子 1
    stroke(d, [(72, 10), (80, 43)], cl, w=6)            # 筷子 2


def draw_orders(d, cl, fill):
    """订单：小票清单"""
    rrect(d, (25, 12, 71, 84), 11, cl, fill=fill)
    stroke(d, [(36, 33), (60, 33)], cl)
    stroke(d, [(36, 46), (60, 46)], cl)
    stroke(d, [(36, 59), (51, 59)], cl)


def draw_mine(d, cl, fill):
    """我的：人像"""
    if fill:
        fill_dot(d, 48, 32, 14, fill)
    ring(d, 48, 32, 14, cl)
    shoulders = arc_pts(48, 84, 27, 26, 180, 360, 36)
    if fill:
        fill_poly(d, shoulders + [(75, 84), (21, 84)], fill)
    stroke(d, shoulders, cl)


def draw_bell(d, cl, fill):
    """接单台：铃铛"""
    body = arc_pts(48, 44, 22, 22, 180, 360, 36) + [(70, 58), (76, 68), (20, 68), (26, 58)]
    if fill:
        fill_poly(d, body, fill)
    stroke(d, body, cl, closed=True)
    ring(d, 48, 16, 5, cl, w=5.6)                      # 顶部挂环
    stroke(d, arc_pts(48, 68, 9, 9, 0, 180, 24), cl)  # 铃舌


def draw_dish(d, cl, fill):
    """菜品：餐盘盖"""
    cover = arc_pts(48, 68, 28, 28, 180, 360, 40)
    if fill:
        fill_poly(d, cover + [(76, 68), (20, 68)], fill)
    stroke(d, cover, cl)                       # 盖
    stroke(d, [(13, 68), (83, 68)], cl)        # 托盘
    fill_dot(d, 48, 34, 5.4, cl)               # 顶钮
    stroke(d, [(26, 78), (70, 78)], cl)        # 底座


def draw_store(d, cl, fill):
    """门店：店铺门脸"""
    roof = [(28, 15), (68, 15), (81, 35), (15, 35)]
    walls = [(22, 35), (22, 79), (74, 79), (74, 35)]
    if fill:
        fill_poly(d, roof, fill)
        fill_poly(d, walls, fill)
    stroke(d, roof, cl, closed=True)
    stroke(d, walls, cl, closed=True)
    rrect(d, (39, 53, 57, 79), 6, cl, w=W * 0.88)


ICONS = {
    'home': draw_home,
    'orders': draw_orders,
    'mine': draw_mine,
    'bell': draw_bell,
    'dish': draw_dish,
    'store': draw_store,
}

# 输出清单：文件名 -> 图标
TARGETS = {
    'customer': {
        'tab-home': 'home',
        'tab-orders': 'orders',
        'tab-mine': 'mine',
    },
    'merchant': {
        'tab-orders': 'bell',
        'tab-dish': 'dish',
        'tab-store': 'store',
        'tab-mine': 'mine',
    },
}


def render(icon_name, active):
    img = Image.new('RGBA', (SIZE * S, SIZE * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    ICONS[icon_name](d, ON if active else OFF, FILL if active else None)
    return img.resize((SIZE, SIZE), Image.LANCZOS)


def main():
    written = []
    for app, mapping in TARGETS.items():
        out_dir = os.path.join(ROOT, app, 'assets', 'tab')
        os.makedirs(out_dir, exist_ok=True)
        for base, icon in mapping.items():
            for suffix, active in (('', False), ('-on', True)):
                path = os.path.join(out_dir, base + suffix + '.png')
                render(icon, active).save(path)
                written.append(os.path.relpath(path, ROOT).replace('\\', '/'))
    # 预览拼图（仅脚本预览用，不写入工程）
    preview = Image.new('RGB', (SIZE * 2 * 7 + 80, (SIZE * 2 + 10) * 2 + 20), (255, 255, 255))
    icons = ['home', 'orders', 'mine', 'bell', 'dish', 'store']
    for i, name in enumerate(icons):
        for j, active in enumerate((False, True)):
            im = render(name, active).resize((SIZE * 2, SIZE * 2), Image.LANCZOS)
            preview.paste(im, (20 + i * (SIZE * 2 + 10), 20 + j * (SIZE * 2 + 10)), im)
    preview_path = os.path.join(tempfile.gettempdir(), 'wb_tab_icons_preview.png')
    preview.save(preview_path)
    print('[gen-tab-icons] 已生成 %d 张图标：' % len(written))
    for w in written:
        print('  ' + w)
    print('预览：' + os.path.relpath(preview_path, ROOT))


if __name__ == '__main__':
    main()
