#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""打包成 Windows 便携 exe（onedir，不装 Python 也能双击运行）。

用法：python 打包exe.py            出 onedir 版：dist\配方编辑器\（约 26MB 文件夹）
      python 打包exe.py --单文件    出单文件版：dist_onefile\配方编辑器_单文件.exe（约 12.7MB）

版本号从 版本.py 读，同时写进 exe 的右键属性（文件版本 / 产品名称 / 版权）。

给玩家发：单文件最省事（双击即用、一个文件）；自己调试用 onedir（启动快、报错好查）。

为什么用 onedir 而不是 onefile：onefile 每次启动都要把自己解压到临时目录，
冷启动多两三秒，还容易被杀软误报；onedir 就是双击即开，代价是得发一个文件夹。
"""

import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))       # 开发工具\
根 = os.path.dirname(HERE)                               # 仓库根
sys.path.insert(0, 根)

import 版本

入口 = os.path.join(根, "启动器.py")
网页目录 = os.path.join(根, "web")
图标 = os.path.join(HERE, "app.ico")

# exe 的「详细信息」面板：公司、描述、版本号都在这儿。
# PyInstaller 只认这种固定格式，所以用 %r 把中文字符串写成 Python 字面量塞进去。
版本资源模板 = """# 由 打包exe.py 从 版本.py 生成，别手改
VSVersionInfo(
  ffi=FixedFileInfo(
    filevers=%(四段)s,
    prodvers=%(四段)s,
    mask=0x3f,
    flags=0x0,
    OS=0x40004,
    fileType=0x1,
    subtype=0x0,
    date=(0, 0)
  ),
  kids=[
    StringFileInfo(
      [
        StringTable(
          '080404b0',
          [StringStruct('CompanyName', %(作者)r),
           StringStruct('FileDescription', %(描述)r),
           StringStruct('FileVersion', %(版本)r),
           StringStruct('InternalName', 'CuihomRecipeEditor'),
           StringStruct('LegalCopyright', %(版权)r),
           StringStruct('OriginalFilename', %(文件名)r),
           StringStruct('ProductName', %(名称)r),
           StringStruct('ProductVersion', %(版本)r)])
      ]),
    VarFileInfo([VarStruct('Translation', [2052, 1200])])
  ]
)
"""


def 写版本资源(目录, 文件名):
    """写一份 version_info.txt，交给 PyInstaller 的 --version-file。"""
    os.makedirs(目录, exist_ok=True)
    路径 = os.path.join(目录, "version_info.txt")
    四段 = "(%d, %d, %d, %d)" % 版本.元组()
    内容 = 版本资源模板 % {
        "四段": 四段,
        "作者": 版本.作者,
        "描述": 版本.完整名称(),
        "版本": 版本.版本,
        "版权": "Copyright (C) 2026 %s" % 版本.作者,
        "文件名": 文件名,
        "名称": 版本.名称,
    }
    with open(路径, "w", encoding="utf-8") as handle:
        handle.write(内容)
    return 路径


def main():
    if not os.path.isfile(入口):
        raise SystemExit("找不到 %s" % 入口)

    单文件 = "--单文件" in sys.argv or "--onefile" in sys.argv
    名字 = "配方编辑器_单文件" if 单文件 else "配方编辑器"
    产物目录 = "dist_onefile" if 单文件 else "dist"
    目标 = (os.path.join(根, 产物目录, 名字 + ".exe") if 单文件
            else os.path.join(根, 产物目录, 名字))

    # 先把上次的产物删干净：pyinstaller 本身会覆盖，但残留的旧文件会让人以为"又多了一个 exe"
    if os.path.exists(目标):
        try:
            shutil.rmtree(目标) if os.path.isdir(目标) else os.remove(目标)
        except OSError:
            raise SystemExit(
                "旧产物还在被占用：%s\\n"
                "多半是配方编辑器还开着——关掉它再打包（exe 运行时不能被覆盖）。" % 目标)

    构建目录 = os.path.join(根, "build_onefile" if 单文件 else "build")
    资源 = 写版本资源(构建目录, 名字 + ".exe")
    args = [
        sys.executable, "-m", "PyInstaller",
        "--noconfirm", "--clean",
        "--name", 名字,
        "--windowed",
        "--version-file", 资源,
    ]
    if os.path.isfile(图标):
        args += ["--icon", 图标]
    # 单文件：全部塞进一个 exe，启动时解压到 %TEMP%，冷启动慢一两秒但发出去只有一个文件
    if 单文件:
        args.append("--onefile")
    args += [
        # 界面文件必须一起带上：exe 解包后 web/ 要在启动器旁边
        "--add-data", os.pathsep.join([网页目录, "web"]),
        # pywebview 在 Windows 上走 EdgeChromium，运行时要 pythonnet 的 clr
        "--hidden-import", "clr",
        # 版本.py 是函数里延迟导入的，保险起见也点名带上
        "--hidden-import", "版本",
        "--collect-all", "webview",
        "--distpath", os.path.join(根, 产物目录),
        "--workpath", 构建目录,
        "--specpath", 构建目录,
        # 中文路径下打包时 pyinstaller 会扫到很多无关的大目录，排除掉省时间
        "--exclude-module", "tkinter",
        "--exclude-module", "numpy",
        "--exclude-module", "pandas",
        "--exclude-module", "PIL",
        "--exclude-module", "matplotlib",
        入口,
    ]
    print("运行：%s" % " ".join(args[2:]))
    result = subprocess.run(args, cwd=HERE)
    if result.returncode != 0:
        return result.returncode

    exe = (os.path.join(根, 产物目录, 名字 + ".exe") if 单文件
           else os.path.join(根, 产物目录, 名字, 名字 + ".exe"))
    print()
    print("打包完成（覆盖到同一个位置，不会多出新文件）：%s" % exe)
    # --部署：顺手覆盖到桌面的固定目录，省得每次手工复制出一堆副本
    if "--部署" in sys.argv and not 单文件:
        桌面 = os.path.join(os.path.expanduser("~"), "Desktop", "配方编辑器")
        if os.path.isdir(桌面):
            shutil.rmtree(桌面)
        shutil.copytree(os.path.dirname(exe), 桌面)
        print("已部署到：%s" % 桌面)
        # 原地覆盖同名 exe 后，资源管理器常还显示旧图标（图标缓存），刷一下
        try:
            subprocess.run(["ie4uinit.exe", "-show"], timeout=10,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            print("已刷新系统图标缓存（资源管理器里还是旧图标就 F5 一下）")
        except (OSError, subprocess.SubprocessError):
            pass
    if os.path.isfile(exe):
        size = sum(os.path.getsize(os.path.join(base, name))
                   for base, _dirs, names in os.walk(os.path.dirname(exe))
                   for name in names)
        if 单文件:
            print("单文件 %.1f MB，直接把这一个 exe 发出去即可" % (os.path.getsize(exe) / 1024 / 1024))
        else:
            print("整个文件夹 %.0f MB，把 %s 压成 zip 发出去即可" % (size / 1024 / 1024, 产物目录))
    return 0


if __name__ == "__main__":
    sys.exit(main())
