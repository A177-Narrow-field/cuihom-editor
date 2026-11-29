#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""更新模块的自测：版本比较、解析 Release 返回、缓存、下载。全程不联网。

    python test_更新.py
"""

import json
import os
import pathlib
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import 更新

失败 = []


def check(名字, 条件, 细节=""):
    if 条件:
        print("  ok   " + 名字)
    else:
        print("  FAIL " + 名字 + ("  " + str(细节) if 细节 else ""))
        失败.append(名字)


def 假数据(标签, 带资产=True, 说明="改了这些"):
    数据 = {"tag_name": 标签, "html_url": "https://example.invalid/r", "body": 说明, "assets": []}
    if 带资产:
        数据["assets"].append({
            "name": "Cuihom-RecipeEditor-Setup.exe",
            "browser_download_url": "https://example.invalid/x.exe",
        })
    return 数据


def main():
    temp = tempfile.mkdtemp()
    os.environ["APPDATA"] = temp  # 缓存写到临时目录，别碰真配置

    try:
        print("[1] 版本比较")
        check("1.0.1 比 1.0.0 新", 更新.比版本("1.0.1", "1.0.0") == 1)
        check("1.0.0 比 1.0.1 旧", 更新.比版本("1.0.0", "1.0.1") == -1)
        check("一样", 更新.比版本("1.0.0", "v1.0.0") == 0)
        check("1.10 比 1.9 新", 更新.比版本("1.10.0", "1.9.9") == 1)
        check("少写的段当 0", 更新.拆版本("v2") == (2, 0, 0), 更新.拆版本("v2"))
        check("乱写的也能拆", 更新.拆版本("v1.2.3-beta") == (1, 2, 3), 更新.拆版本("v1.2.3-beta"))

        print("[2] 有新版")
        结果 = 更新.检查(强制=True, 取数据=lambda: 假数据("v9.9.9"))
        check("ok", 结果["ok"], 结果)
        check("最新版本", 结果["最新"] == "9.9.9", 结果.get("最新"))
        check("有新版", 结果["有新版"] is True)
        check("下载地址", 结果["下载地址"] == "https://example.invalid/x.exe", 结果.get("下载地址"))
        check("说明带回来了", 结果["说明"] == "改了这些", 结果.get("说明"))

        print("[3] 已经是最新")
        旧 = 更新.检查(强制=True, 取数据=lambda: 假数据("v0.0.1"))
        check("不算新版", 旧["有新版"] is False, 旧)

        print("[4] 缓存：24 小时内不再联网")
        炸掉 = 更新.检查(强制=False, 取数据=lambda: 1 / 0)
        check("用上了缓存", 炸掉.get("缓存") is True and 炸掉.get("ok") is True, 炸掉)
        check("缓存里也是 0.0.1", 炸掉.get("最新") == "0.0.1", 炸掉.get("最新"))

        print("[5] Release 里没有安装包")
        没资产 = 更新.检查(强制=True, 取数据=lambda: 假数据("v9.9.9", 带资产=False))
        check("ok 但没地址", 没资产["ok"] and 没资产["下载地址"] == "", 没资产)

        print("[6] 没有版本号 / 连不上")
        空 = 更新.检查(强制=True, 取数据=lambda: {"assets": []})
        check("报错说清楚", 空["ok"] is False and "版本号" in 空["错误"], 空)
        断网 = 更新.检查(强制=True, 取数据=lambda: (_ for _ in ()).throw(OSError("超时")))
        check("连不上不算崩", 断网["ok"] is False and "连不上" in 断网["错误"], 断网)

        print("[7] 下载：先写 .part 再换名")
        源 = os.path.join(temp, "payload.bin")
        with open(源, "wb") as 文件:
            文件.write(b"x" * (1024 * 1024 + 10))
        地址 = pathlib.Path(源).as_uri()
        收到的 = []
        路径 = 更新.下载(地址, 进度=lambda 已收, 总数: 收到的.append(已收), 目录=os.path.join(temp, "dl"))
        check("落盘大小对", os.path.getsize(路径) == 1024 * 1024 + 10, os.path.getsize(路径))
        check("文件名固定", os.path.basename(路径) == "Cuihom-RecipeEditor-Setup.exe", 路径)
        check("没有留下 .part", not os.path.exists(路径 + ".part"))
        check("进度回调被调用", bool(收到的))

        print("[8] 下载：太小的文件不认")
        小 = os.path.join(temp, "tiny.bin")
        with open(小, "wb") as 文件:
            文件.write(b"x" * 100)
        try:
            更新.下载(pathlib.Path(小).as_uri(), 目录=os.path.join(temp, "dl2"))
            check("小文件要报错", False)
        except ValueError as 错误:
            check("小文件要报错", "太小" in str(错误), 错误)

        print("[9] 安装：文件不在就别瞎跑")
        try:
            更新.安装(os.path.join(temp, "没有这个.exe"))
            check("缺文件要报错", False)
        except ValueError as 错误:
            check("缺文件要报错", "不见了" in str(错误), 错误)

        print()
        if 失败:
            print("失败 %d 项：%s" % (len(失败), 失败))
            return 1
        print("全部通过")
        return 0
    finally:
        shutil.rmtree(temp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
