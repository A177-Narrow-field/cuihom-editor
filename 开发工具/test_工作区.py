# -*- coding: utf-8 -*-
# 工作区与配置的自测：python test_工作区.py（在临时目录里造一个数据包，跑完自己删）
# 每次改 工作区.py / 配置.py 都要跑一遍，路径越界、重名、相对路径这几条最容易改坏。
import json
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
EDITOR = os.path.dirname(HERE)
sys.path.insert(0, EDITOR)

import 配置
import 工作区 as ws

failures = []


def check(name, cond, extra=""):
    if cond:
        print("  ok   " + name)
    else:
        failures.append(name)
        print("  FAIL " + name + ("  " + extra if extra else ""))


def make_pack(root):
    write(os.path.join(root, "pack.mcmeta"), '{"pack":{"pack_format":15}}')
    write(os.path.join(root, ".git", "ignore.json"), "{}")
    write(os.path.join(root, "data", "cuihom", "tags", "items", "x.json"), '{"values":[]}')
    write(os.path.join(root, "data", "minecraft", "recipes", "stone.json"),
          json.dumps({"type": "minecraft:stonecutting", "result": "minecraft:stone", "count": 1}))
    write(os.path.join(root, "data", "cuihom", "recipes", "工具", "workbench_bronze.json"),
          json.dumps({"type": "cuihom:workbench", "formula": "cuihom:纸1",
                      "results": [{"item": "minecraft:iron_pickaxe", "count": 2},
                                  {"item": "minecraft:apple", "count": 1}]}))
    write(os.path.join(root, "data", "cuihom", "recipes", "broken.json"), "{oops")


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


def main():
    temp = tempfile.mkdtemp(prefix="ws_test_")
    try:
        pack = os.path.join(temp, "pack")
        make_pack(pack)

        print("[1] 数据包根扫描")
        space = ws.工作区(pack)
        state = space.扫描()
        check("扫到 2 条配方", state["count"] == 2, str([r["id"] for r in state["recipes"]]))
        check("坏 JSON 跳过", state["skipped"] == 1, str(state["skipped"]))
        ids = {r["id"]: r for r in state["recipes"]}
        check("id 正确", "cuihom:工具/workbench_bronze" in ids and "minecraft:stone" in ids, str(list(ids)))
        entry = ids["cuihom:工具/workbench_bronze"]
        check("摘要 type", entry["type"] == "cuihom:workbench", entry["type"])
        check("摘要 formula", entry["formula"] == "cuihom:纸1", entry["formula"])
        check("摘要 result 多项", "等2项" in entry["result"], entry["result"])
        check("rel 是相对路径", entry["rel"] == "cuihom/recipes/工具/workbench_bronze.json", entry["rel"])
        check("不扫 tags", all("/tags/" not in r["rel"] for r in state["recipes"]))

        print("[2] 读一条")
        detail = space.读(entry["rel"])
        check("读到 json", detail["json"]["type"] == "cuihom:workbench")
        check("id 一致", detail["id"] == "cuihom:工具/workbench_bronze", detail["id"])

        print("[3] 覆盖保存")
        payload = {"rel": entry["rel"], "json": {"type": "cuihom:workbench", "formula": "",
                                                 "results": [{"item": "minecraft:apple", "count": 3}]}}
        result = space.保存(payload, overwrite=True)
        check("保存返回 ok", result.get("ok") is True, str(result))
        check("文件真的变了", space.读(entry["rel"])["json"]["results"][0]["count"] == 3)
        after = {r["id"]: r for r in space.清单}
        check("清单就地更新、没重扫", after["cuihom:工具/workbench_bronze"]["result"] == "minecraft:apple x3",
              str(after.get("cuihom:工具/workbench_bronze")))
        check("条数没变", len(space.清单) == 2, str(len(space.清单)))

        print("[4] 新建 / 重名")
        fresh = {"ns": "cuihom", "folder": "tools", "name": "newone",
                 "json": {"type": "cuihom:workbench", "results": []}}
        result = space.保存(dict(fresh), overwrite=False)
        check("新建 rel", result["rel"] == "cuihom/recipes/tools/newone.json", result["rel"])
        check("文件已落地", os.path.isfile(os.path.join(pack, "data", result["rel"])))
        check("新建 id", result["id"] == "cuihom:tools/newone", result["id"])
        check("清单多了 1 条", len(space.清单) == 3, str(len(space.清单)))
        try:
            space.保存(dict(fresh), overwrite=False)
            check("重名应报 409", False)
        except ws.工作区错误 as error:
            check("重名报 409", error.status == 409, str(error.status))
        result = space.保存(dict(fresh), overwrite=False, auto_suffix=True)
        check("重名自动加编号", result["rel"] == "cuihom/recipes/tools/newone1.json", result["rel"])

        print("[5] 越界")
        for bad in ("../evil.json", "cuihom/recipes/../../../../evil.json", "cuihom/evil.json"):
            try:
                space.保存({"rel": bad, "json": {}}, overwrite=True)
                check("越界应拒绝：" + bad, False)
            except ws.工作区错误 as error:
                check("越界拒绝：" + bad, error.status == 400, str(error.status))

        print("[6] 直接选 data 文件夹")
        second = ws.工作区(os.path.join(pack, "data"))
        state = second.扫描()
        check("data 根也能扫", state["count"] == 4, str(state["count"]))
        rel = [r["rel"] for r in state["recipes"] if r["id"].endswith("stone")][0]
        check("data 根的 rel 不带 data/", rel == "minecraft/recipes/stone.json", rel)
        result = second.保存({"ns": "cuihom", "folder": "", "name": "another",
                              "json": {"type": "cuihom:workbench"}}, overwrite=False)
        check("data 根新建路径", result["rel"] == "cuihom/recipes/another.json", result["rel"])
        check("data 根新建落地", os.path.isfile(os.path.join(pack, "data", result["rel"])))
        try:
            second.保存({"ns": "cuihom", "folder": "工具", "name": "x", "json": {}}, overwrite=False)
            check("中文目录应拒绝", False)
        except ws.工作区错误 as error:
            check("中文目录报 400", error.status == 400, str(error.status))

        print("[7] 空工作区 / 不存在")
        empty = os.path.join(temp, "empty")
        os.makedirs(empty)
        blank = ws.工作区(empty).扫描()
        check("空目录扫出 0 条", blank["count"] == 0, str(blank["count"]))
        try:
            ws.工作区(os.path.join(temp, "没有这个"))
            check("不存在应报错", False)
        except ws.工作区错误 as error:
            check("不存在报 400", error.status == 400)

        print("[8] 配置持久化")
        os.environ["APPDATA"] = temp
        cfg = 配置.defaults()
        check("默认游戏目录探测", isinstance(cfg["game_dir"], str))
        配置.remember_workspace(cfg, pack)
        配置.remember_workspace(cfg, os.path.join(pack, "data"))
        配置.remember_workspace(cfg, pack)
        loaded = 配置.load()
        check("配置读回工作区", loaded["workspaces"][0] == os.path.normpath(pack) and len(loaded["workspaces"]) == 2, str(loaded["workspaces"]))
        check("最近列表去重且新的在前",
              loaded["recent"] == [os.path.normpath(pack), os.path.normpath(os.path.join(pack, "data"))],
              str(loaded["recent"]))
        check("配置文件在 APPDATA 下", os.path.isfile(配置.config_path()), 配置.config_path())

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

