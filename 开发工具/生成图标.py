#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成程序图标 app.ico：直接拿工匠台的方块贴图，不另画。

为什么用这张：编辑器就是摆工匠台那个 5×5 的格子，方块顶面（木色网格 + 正中金点）
和界面上的一模一样，玩家一眼就认得。

做法：16×16 原图按整数倍 NEAREST 放大到各档尺寸，再手写 ICO 容器（每个尺寸塞一张 PNG），
不让 Pillow 从大图统一重采样——那样 16/24 这类小尺寸会糊。

用法：python 生成图标.py [源贴图路径]
（要装 Pillow；本项目用的是 DSH 自带的那份 python）
"""

import os
import struct
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))       # 开发工具\
根 = os.path.dirname(HERE)                               # 仓库根
默认源 = os.path.join(根, "..", "..", "Cuihom", "src", "main", "resources",
                     "assets", "cuihom", "textures", "block", "workbench_top.png")
# Windows 资源管理器/任务栏实际会用到这几档
尺寸表 = [16, 20, 24, 32, 40, 48, 64, 128, 256]


def 缩放到(原图, 边长):
    """整数倍就用 NEAREST（像素块整齐）；除不尽的尺寸也走 NEAREST，保证硬边不糊。"""
    return 原图.resize((边长, 边长), Image.NEAREST)


def 写ico(路径, 原图):
    """手写 ICO：每个尺寸单独画一张 PNG，再拼进容器里。"""
    图像 = [(边长, 缩放到(原图, 边长)) for 边长 in 尺寸表]
    数据 = []
    for 边长, 图 in 图像:
        临时 = os.path.join(HERE, "_icon_%d.png" % 边长)
        图.save(临时, format="PNG")
        with open(临时, "rb") as 文件:
            数据.append((边长, 文件.read()))
        os.remove(临时)

    头 = struct.pack("<HHH", 0, 1, len(数据))
    偏移 = len(头) + 16 * len(数据)
    目录 = b""
    内容 = b""
    for 边长, 字节 in 数据:
        宽高 = 0 if 边长 >= 256 else 边长
        目录 += struct.pack("<BBBBHHII", 宽高, 宽高, 0, 0, 1, 32, len(字节), 偏移)
        内容 += 字节
        偏移 += len(字节)
    with open(路径, "wb") as 文件:
        文件.write(头 + 目录 + 内容)


def main():
    源 = sys.argv[1] if len(sys.argv) > 1 else 默认源
    if not os.path.isfile(源):
        raise SystemExit("找不到源贴图：%s" % 源)
    原图 = Image.open(源).convert("RGBA")
    if 原图.width != 原图.height:
        raise SystemExit("源贴图不是正方形：%dx%d" % 原图.size)

    目标 = os.path.join(HERE, "app.ico")
    写ico(目标, 原图)
    print("已生成：%s（%d 档：%s）" % (目标, len(尺寸表),
                                  "、".join(str(边长) for 边长 in 尺寸表)))

    # 顺便给网页一个 favicon（标题栏/书签用），服务端会把它挂在 /favicon.ico
    网页副本 = os.path.join(根, "web", "favicon.ico")
    with open(目标, "rb") as 输入, open(网页副本, "wb") as 输出:
        输出.write(输入.read())
    print("已复制到网页目录：%s" % 网页副本)
    return 0


if __name__ == "__main__":
    sys.exit(main())
