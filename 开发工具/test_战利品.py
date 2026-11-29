#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""战利品表的后端自测：扫描认得 loot_tables、摘要、读、写到 loot_tables。

    python test_战利品.py
"""

import json
import os
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import 工作区

失败 = []


def check(名字, 条件, 细节=""):
    if 条件:
        print("  ok   " + 名字)
    else:
        print("  FAIL " + 名字 + ("  " + str(细节) if 细节 else ""))
        失败.append(名字)


def 写(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)


考古 = {
    "type": "minecraft:archaeology",
    "pools": [{
        "bonus_rolls": 0.0,
        "rolls": 1.0,
        "entries": [
            {"type": "minecraft:item", "name": "minecraft:diamond"},
            {"type": "minecraft:item", "name": "minecraft:emerald"},
        ],
    }],
    "random_sequence": "minecraft:archaeology/desert_pyramid",
}

配方 = {"type": "minecraft:crafting_shaped", "pattern": ["XX"], "key": {},
      "result": {"item": "minecraft:stone", "count": 1}}


def main():
    temp = tempfile.mkdtemp()
    try:
        pack = os.path.join(temp, "pack")
        写(os.path.join(pack, "data", "cuihom", "recipes", "a.json"), 配方)
        写(os.path.join(pack, "data", "cuihom", "loot_tables", "archaeology", "demo.json"), 考古)
        写(os.path.join(pack, "data", "cuihom", "tags", "items", "x.json"), {"values": []})
        with open(os.path.join(pack, "pack.mcmeta"), "w", encoding="utf-8") as handle:
            handle.write('{"pack": {"pack_format": 15, "description": "t"}}')

        print("[1] 扫描：配方和战利品表各归各的")
        space = 工作区.工作区(pack)
        state = space.扫描()
        check("配方 1 条", state["count"] == 1, state["count"])
        check("战利品 1 条", state["loot_count"] == 1, state["loot_count"])
        check("标签不算进来", len(space.清单) == 2, len(space.清单))
        loot = state["loot"][0]
        check("战利品 id", loot["id"] == "cuihom:archaeology/demo", loot["id"])
        check("战利品种类", loot["kind"] == "loot", loot["kind"])
        check("类型读出来", loot["type"] == "minecraft:archaeology", loot["type"])
        check("摘要里有池子和条数", loot["pools"] == 1 and loot["entries"] == 2, loot)
        check("代表物品", loot["result_item"] == "minecraft:diamond", loot["result_item"])
        check("配方那条 kind 是 recipe", state["recipes"][0]["kind"] == "recipe",
              state["recipes"][0])

        print("[2] 读一条")
        detail = space.读(loot["rel"])
        check("读回来 kind", detail["kind"] == "loot", detail["kind"])
        check("json 原样", detail["json"]["random_sequence"] == "minecraft:archaeology/desert_pyramid")

        print("[3] 新建战利品表落到 loot_tables")
        payload = {"kind": "loot", "ns": "cuihom", "folder": "archaeology",
                   "name": "new_dig", "json": 考古}
        result = space.保存(payload)
        check("写进了 loot_tables", "/loot_tables/" in result["rel"], result["rel"])
        # rel 是相对"数据根"算的（和配方一致），所以不带来 data/ 前缀
        check("rel 相对数据根", result["rel"] == "cuihom/loot_tables/archaeology/new_dig.json",
              result["rel"])
        check("文件真的在", os.path.isfile(os.path.join(pack, "data",
                                                       result["rel"].replace("/", os.sep))))
        check("清单里多了 1 条战利品", space.状态()["loot_count"] == 2, space.状态()["loot_count"])

        print("[4] 覆盖已有的一条")
        payload2 = {"kind": "loot", "rel": result["rel"], "json": 考古}
        space.保存(payload2, overwrite=True)
        check("同路径再写不会多文件", space.状态()["loot_count"] == 2, space.状态()["loot_count"])

        print("[5] 重名与校验")
        try:
            space.保存(payload)
            check("重名要 409", False)
        except 工作区.工作区错误 as 错误:
            check("重名要 409", 错误.status == 409, 错误.status)
        try:
            space.保存({"kind": "loot", "ns": "cuihom", "name": "中文名", "json": 考古})
            check("中文文件名要 400", False)
        except 工作区.工作区错误 as 错误:
            check("中文文件名要 400", 错误.status == 400, 错误.status)
        try:
            space.保存({"kind": "loot", "rel": "data/cuihom/tags/items/x.json", "json": 考古},
                       overwrite=True)
            check("写到 tags 目录要 400", False)
        except 工作区.工作区错误 as 错误:
            check("写到 tags 目录要 400", 错误.status == 400, 错误.status)

        print("[6] 配方那条没被影响")
        check("仍然只有 1 条配方", space.状态()["count"] == 1, space.状态()["count"])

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
