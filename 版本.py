#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""版本信息只有这一份。

窗口标题、界面右下角、/api/state、exe 的右键属性、安装包的 AppVersion 全从这儿取，
发新版只改 版本 这一行。打包脚本会直接读这个文件生成 version_info.txt，
安装包脚本读它填 AppVersion，所以别改格式。
"""

版本 = "1.0.2"
名称 = "工匠台配方编辑器"
英文名 = "Cuihom Recipe Editor"
作者 = "A177-Narrow-field"
仓库 = "https://github.com/A177-Narrow-field/cuihom-recipe-editor"
许可证 = "MIT"
游戏版本 = "1.20.1"


def 完整名称():
    """窗口标题、关于框用的名字：带版本号，方便收反馈时对得上号。"""
    return "%s %s" % (名称, 版本)


def 元组():
    """PyInstaller 的 filevers 要四段整数。"""
    段 = []
    for item in 版本.split("."):
        数字 = ""
        for ch in item:
            if ch.isdigit():
                数字 += ch
            else:
                break
        段.append(int(数字) if 数字 else 0)
    while len(段) < 4:
        段.append(0)
    return tuple(段[:4])
