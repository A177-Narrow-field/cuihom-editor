#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""出 Windows 安装包。

用法：
    python 打包安装包.py           用现成的 dist\\配方编辑器\\ 出安装包
    python 打包安装包.py --全部    先重新跑 打包exe.py，再出安装包

产物在 dist_installer\\ 下：
    配方编辑器_v1.0.0_安装包.exe       本地用，文件名带版本号
    release\\Cuihom-RecipeEditor-Setup.exe   传 GitHub 用，不带版本号，
                                              这样 /releases/latest/download/ 永远指向最新版

安装包用 Inno Setup 6 编译。没装的话先去 https://jrsoftware.org/isdl.php 装一个，
或者用 winget install JRSoftware.InnoSetup。
"""

import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))       # 开发工具\
根 = os.path.dirname(HERE)                               # 仓库根
sys.path.insert(0, 根)

import 版本

产物目录 = os.path.join(根, "dist_installer")
载荷目录 = os.path.join(根, "dist", "配方编辑器")
脚本 = os.path.join(HERE, "安装包", "安装包.iss")
语言文件 = os.path.join(HERE, "安装包", "ChineseSimplified.isl")

# 常见安装位置；PATH 里有也认
ISCC候选 = [
    os.path.join(os.environ.get("ProgramFiles(x86)", ""), "Inno Setup 6", "ISCC.exe"),
    os.path.join(os.environ.get("ProgramFiles", ""), "Inno Setup 6", "ISCC.exe"),
    os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "Inno Setup 6", "ISCC.exe"),
]


def 找ISCC():
    直接 = shutil.which("ISCC.exe") or shutil.which("iscc")
    if 直接:
        return 直接
    for item in ISCC候选:
        if item and os.path.isfile(item):
            return item
    return ""


def 补BOM(路径):
    """Inno 的脚本和语言文件有中文就必须是带 BOM 的 UTF-8，少了会满屏乱码。"""
    if not os.path.isfile(路径):
        return
    with open(路径, "rb") as handle:
        原始 = handle.read()
    if 原始.startswith(b"\xef\xbb\xbf"):
        return
    with open(路径, "wb") as handle:
        handle.write(b"\xef\xbb\xbf" + 原始)
    print("已给 %s 补上 UTF-8 BOM" % os.path.basename(路径))


def main():
    if "--全部" in sys.argv or "--all" in sys.argv:
        print("先重新打包 exe……")
        结果 = subprocess.run([sys.executable, os.path.join(HERE, "打包exe.py")], cwd=HERE)
        if 结果.returncode != 0:
            return 结果.returncode

    if not os.path.isfile(os.path.join(载荷目录, "配方编辑器.exe")):
        raise SystemExit("没有找到 %s\n先跑 python 打包exe.py，或者加 --全部 一次做完。"
                         % os.path.join(载荷目录, "配方编辑器.exe"))

    iscc = 找ISCC()
    if not iscc:
        raise SystemExit("没找到 Inno Setup 6 的 ISCC.exe。\n"
                         "装一个：winget install JRSoftware.InnoSetup\n"
                         "装完重跑这条命令即可。")

    os.makedirs(产物目录, exist_ok=True)
    补BOM(语言文件)
    补BOM(脚本)

    四段 = "%d.%d.%d.%d" % 版本.元组()
    参数 = [iscc, "/Q",
            "/DAppVersion=%s" % 版本.版本,
            "/DAppVersion4=%s" % 四段,
            脚本]
    print("编译安装包：%s" % 版本.完整名称())
    结果 = subprocess.run(参数, cwd=os.path.dirname(脚本))
    if 结果.returncode != 0:
        print("ISCC 返回 %d，看看上面的报错" % 结果.returncode)
        return 结果.returncode

    安装包 = os.path.join(产物目录, "配方编辑器_v%s_安装包.exe" % 版本.版本)
    if not os.path.isfile(安装包):
        raise SystemExit("编译好像成功了，但没看到 %s" % 安装包)

    # 旧版本号的安装包顺手删掉，别在 dist_installer 里堆一排
    for 名字 in os.listdir(产物目录):
        if (名字.startswith("配方编辑器_v") and 名字.endswith("_安装包.exe")
                and 名字 != os.path.basename(安装包)):
            try:
                os.remove(os.path.join(产物目录, 名字))
            except OSError:
                pass

    # 另存一份发布用的文件名：不带版本号，这样 /releases/latest/download/... 永远指向最新版
    发布目录 = os.path.join(产物目录, "release")
    os.makedirs(发布目录, exist_ok=True)
    发布 = os.path.join(发布目录, "Cuihom-RecipeEditor-Setup.exe")
    shutil.copyfile(安装包, 发布)

    print()
    print("%-46s %6.1f MB" % (os.path.basename(安装包), os.path.getsize(安装包) / 1024 / 1024))
    print("%-46s %6.1f MB  ← 传这个到 Release" % (os.path.basename(发布),
                                                 os.path.getsize(发布) / 1024 / 1024))
    print("\n下载地址（点一下就开始下载）：")
    print("https://github.com/A177-Narrow-field/cuihom-recipe-editor/releases/latest/download/"
          "Cuihom-RecipeEditor-Setup.exe")
    return 0


if __name__ == "__main__":
    sys.exit(main())
