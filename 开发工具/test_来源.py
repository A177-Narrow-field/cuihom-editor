# -*- coding: utf-8 -*-
# 资源来源自测：python test_来源.py
# 一半用临时目录造假客户端 / 假模组（确定性），一半读本机真实 assets 索引与 client.jar（真数据）。
# 改了 来源.py 就跑一遍：四路优先级、LRU 上限、句柄释放这三条最容易改坏。

import hashlib
import json
import os
import shutil
import sys
import tempfile
import time
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import 来源

failures = []
PNG = b"\x89PNG\r\n\x1a\n" + b"vanilla-apple"


def check(name, cond, extra=""):
    if cond:
        print("  ok   " + name)
    else:
        failures.append(name)
        print("  FAIL " + name + ("  " + str(extra) if extra else ""))


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if isinstance(data, bytes):
        with open(path, "wb") as handle:
            handle.write(data)
    else:
        with open(path, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(data)


def put_object(game, key, data, index):
    """按 assets 索引的规矩把内容塞进 objects，并登记哈希。"""
    raw = data if isinstance(data, bytes) else data.encode("utf-8")
    digest = hashlib.sha1(raw).hexdigest()
    write(os.path.join(game, "assets", "objects", digest[:2], digest), raw)
    index["objects"][key] = {"hash": digest, "size": len(raw)}


def make_game(root):
    """造一个假 .minecraft：客户端 jar 带贴图模型，索引只带 lang，mods 里一个模组 jar。"""
    index = {"objects": {}}
    put_object(root, "minecraft/lang/zh_cn.json",
               json.dumps({"item.minecraft.apple": "苹果"}, ensure_ascii=False), index)
    write(os.path.join(root, "assets", "indexes", "1.20.1.json"), json.dumps(index))

    versions = os.path.join(root, "versions", "1.20.1")
    os.makedirs(versions, exist_ok=True)
    with zipfile.ZipFile(os.path.join(versions, "1.20.1.jar"), "w") as archive:
        archive.writestr("assets/minecraft/models/item/apple.json", "{}")
        archive.writestr("assets/minecraft/textures/item/apple.png", PNG)
    # 小的补丁 jar（Forge 那种）里没有 assets，不该被当成客户端 jar
    patch = os.path.join(root, "versions", "1.20.1-forge-47.4.16")
    os.makedirs(patch, exist_ok=True)
    with zipfile.ZipFile(os.path.join(patch, "1.20.1-forge-47.4.16.jar"), "w") as archive:
        archive.writestr("net/minecraftforge/Foo.class", b"\xca\xfe")

    mods = os.path.join(root, "mods")
    os.makedirs(mods, exist_ok=True)
    with zipfile.ZipFile(os.path.join(mods, "cuihom-1.0.jar"), "w") as archive:
        archive.writestr("assets/cuihom/lang/zh_cn.json",
                         json.dumps({"item.cuihom.bronze_dingqiao": "青铜钉锹"},
                                    ensure_ascii=False).encode("utf-8"))
        archive.writestr("assets/cuihom/textures/item/bronze_dingqiao.png", b"mod-png")
        archive.writestr("assets/cuihom/models/item/bronze_dingqiao.json", "{}")
    # 一个坏 jar 不该把整条链子带崩
    write(os.path.join(mods, "broken.jar"), b"not a zip")


def main():
    temp = tempfile.mkdtemp(prefix="src_test_")
    try:
        game = os.path.join(temp, "game")
        make_game(game)
        work = os.path.join(temp, "work")
        write(os.path.join(work, "assets", "cuihom", "lang", "zh_cn.json"),
              json.dumps({"item.cuihom.bronze_dingqiao": "青铜钉锹（本地）"}, ensure_ascii=False))
        write(os.path.join(work, "assets", "cuihom", "textures", "item", "local.png"), b"local-png")

        print("[1] 客户端 jar 找对了没有")
        src = 来源.资源来源(game, work, 允许gradle兜底=False)
        check("挑中的是 1.20.1.jar", src.原版jar.路径.endswith(os.path.join("1.20.1", "1.20.1.jar")),
              src.原版jar.路径)
        data = src.read("minecraft", "textures/item/apple.png")
        check("贴图来自 jar", data == PNG, data)
        check("exists 命中（jar）", src.exists("minecraft", "textures/item/apple.png"))
        check("exists 未命中", not src.exists("minecraft", "textures/item/apple.png.bak"))
        check("模型条目来自 jar", "apple.json" in src.listed("minecraft", "models/item/"),
              sorted(src.listed("minecraft", "models/item/")))

        print("[2] 索引只提供 lang")
        check("索引就绪", src.原版索引.可用, src.原版索引.状态())
        check("原版中文名", src.lang("minecraft").get("item.minecraft.apple") == "苹果",
              src.lang("minecraft"))
        check("namespaces 含 minecraft", "minecraft" in src.namespaces(), src.namespaces())

        print("[3] 模组 jar")
        check("读到模组贴图", src.read("cuihom", "textures/item/bronze_dingqiao.png") == b"mod-png")
        check("模组命名空间被认出来", "cuihom" in src.namespaces(), src.namespaces())
        check("坏 jar 不影响", src.read("cuihom", "models/item/bronze_dingqiao.json") == b"{}")
        check("模组 jar 条目按需列", "bronze_dingqiao.json" in src.listed("cuihom", "models/item/"))

        print("[4] 工作区优先")
        check("工作区语言覆盖模组",
              src.lang("cuihom").get("item.cuihom.bronze_dingqiao") == "青铜钉锹（本地）",
              src.lang("cuihom"))
        check("工作区贴图能读", src.read("cuihom", "textures/item/local.png") == b"local-png")
        check("工作区贴图 exists", src.exists("cuihom", "textures/item/local.png"))

        print("[5] LRU 上限")
        cache = 来源.限量缓存(条数上限=2)
        for index in range(5):
            cache.put(("k", index), b"x" * 10)
        check("条数上限生效", cache.状态()["条数"] == 2, cache.状态())
        cache = 来源.限量缓存(条数上限=100, 字节上限=25)
        for index in range(5):
            cache.put(("k", index), b"x" * 10)
        check("字节上限生效", cache.状态()["字节"] <= 25, cache.状态())
        check("最近用的还在", cache.get(("k", 4)) is not None)

        print("[6] 关掉之后句柄释放")
        check("关之前能读", src.read("cuihom", "textures/item/bronze_dingqiao.png") == b"mod-png")
        check("关之前 jar 已打开", src.原版jar.状态()["就绪"])
        src.close()
        src.close()  # 关两次也不能炸
        check("原版 jar 已关", not src.原版jar.状态()["就绪"])
        for folder in ("mods", os.path.join("versions", "1.20.1")):
            target = os.path.join(game, folder)
            try:
                shutil.rmtree(target)
                removed = True
            except OSError as error:
                removed = False
                print("     删不掉：", error)
            check("句柄已释放：" + folder, removed)

        print("[7] 没有游戏目录 / 只有工作区")
        empty = 来源.资源来源("", work, 允许gradle兜底=False)
        check("无游戏目录读原版返回 None", empty.read("minecraft", "textures/item/apple.png") is None)
        check("无游戏目录有提示", any("游戏目录" in w for w in empty.警告()), empty.警告())
        check("工作区资源照旧能读", empty.read("cuihom", "textures/item/local.png") == b"local-png")
        empty.close()

        print("[8] 别的版本也能用，但要说清楚版本")
        other = os.path.join(temp, "other", "versions", "1.19.2")
        os.makedirs(other, exist_ok=True)
        with zipfile.ZipFile(os.path.join(other, "1.19.2.jar"), "w") as archive:
            archive.writestr("version.json", json.dumps({"id": "1.19.2"}))
            archive.writestr("assets/minecraft/models/item/apple.json", "{}")
            archive.writestr("data/minecraft/recipes/stone.json", "{}")
        old = 来源.资源来源(os.path.join(temp, "other"), "", 允许gradle兜底=False)
        check("版本从 version.json 读出来", old.原版jar.版本 == "1.19.2", old.原版jar.版本)
        check("非 1.20 的 jar 会提示", any("1.19.2" in w for w in old.警告()), old.警告())
        check("别的版本也能列配方", "stone.json" in old.列数据("minecraft", "recipes/"),
              sorted(old.列数据("minecraft", "recipes/")))
        old.close()

        print("[9] 本机真实数据（gradle 缓存：client.jar + 精简索引）")
        real = os.path.join(os.path.expanduser("~"), ".gradle", "caches", "forge_gradle")
        if os.path.isdir(real):
            start = time.time()
            sure = 来源.资源来源(real)
            cost = (time.time() - start) * 1000
            check("找到真客户端 jar", bool(sure.原版jar.路径), sure.原版jar.路径)
            icon = sure.read("minecraft", "textures/item/apple.png")
            check("真原版贴图可读", icon is not None and icon.startswith(b"\x89PNG"),
                  "耗时 %.0f ms" % cost)
            lang = sure.lang("minecraft")
            check("真原版中文名", lang.get("item.minecraft.apple") == "苹果",
                  lang.get("item.minecraft.apple"))
            listed = sure.listed("minecraft", "models/item/")
            check("真原版模型条目够多", len(listed) > 500, len(listed))
            sure.close()
        else:
            print("  skip 本机没有 gradle 缓存")

        print()
        if failures:
            print("失败 %d 项：%s" % (len(failures), failures))
            return 1
        print("全部通过")
        return 0
    finally:
        shutil.rmtree(temp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())

