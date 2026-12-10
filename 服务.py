#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# 本文件按「# ==== 区块：名字 ====」分段：先 grep "区块：" 拿到目录，再只读那一段。
# 别通读整份（1900 多行，读一遍两万多 token）。
"""工匠编辑器：本地服务，只用 Python 标准库。

两种跑法：
    python 启动器.py            玩家用的窗口（打包成 exe 后双击即可）
    python 服务.py              开发用，浏览器打开 http://127.0.0.1:8770

数据来源（全部来自玩家自己的机器，不再假设自己住在仓库里）：
    工作区：玩家手动选的文件夹，只扫一次，按需读写里面的 data/*/recipes/*.json
    物品名与贴图：工作区 assets > 原版客户端 jar > .minecraft/assets 索引 > mods/*.jar

写盘只发生在"保存"和"改设置"两处，其余全是只读。
"""
import argparse
import hashlib
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
import 配置
import 来源
import 工作区 as 工作区模块
import 选文件夹
import 版本
import 更新
def _程序目录():
    """打包成 exe 后 web/ 在解包目录里，源码运行时就在本文件旁边。"""
    if getattr(sys, "frozen", False):
        return getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    return os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(_程序目录(), "web")
PREFERRED_PORT = 8770
MAX_BODY = 4 * 1024 * 1024
COOKIE_NAME = "cuihom_editor"
TEXTURE_KEYS = (
    "layer0", "layer1", "layer2", "layer3", "texture", "particle", "all",
    "side", "top", "bottom", "front", "back", "end", "base", "wall", "cross",
    "north", "south", "east", "west", "up", "down",
)
TAG_NAMES = {
    "minecraft:planks": "木板",
    "minecraft:logs": "原木",
    "minecraft:logs_that_burn": "可烧的原木",
    "minecraft:wooden_slabs": "木台阶",
    "minecraft:wooden_stairs": "木楼梯",
    "minecraft:wooden_fences": "木栅栏",
    "minecraft:wooden_doors": "木门",
    "minecraft:wooden_trapdoors": "木活板门",
    "minecraft:wooden_buttons": "木按钮",
    "minecraft:wooden_pressure_plates": "木压力板",
    "minecraft:saplings": "树苗",
    "minecraft:leaves": "树叶",
    "minecraft:wool": "羊毛",
    "minecraft:wool_carpets": "地毯",
    "minecraft:coals": "煤炭",
    "minecraft:stone_bricks": "石砖",
    "minecraft:stone_crafting_materials": "石头类材料",
    "minecraft:stone_tool_materials": "石制工具材料",
    "minecraft:iron_ores": "铁矿石",
    "minecraft:gold_ores": "金矿石",
    "minecraft:copper_ores": "铜矿石",
    "minecraft:coal_ores": "煤矿石",
    "minecraft:diamond_ores": "钻石矿石",
    "minecraft:emerald_ores": "绿宝石矿石",
    "minecraft:lapis_ores": "青金石矿石",
    "minecraft:redstone_ores": "红石矿石",
    "minecraft:beacon_payment_items": "信标支付物",
    "minecraft:buttons": "按钮",
    "minecraft:doors": "门",
    "minecraft:fences": "栅栏",
    "minecraft:fishes": "鱼",
    "minecraft:flowers": "花",
    "minecraft:small_flowers": "小花",
    "minecraft:tall_flowers": "高花",
    "minecraft:swords": "剑",
    "minecraft:axes": "斧",
    "minecraft:pickaxes": "镐",
    "minecraft:shovels": "锹",
    "minecraft:hoes": "锄",
    "minecraft:tools": "工具",
    "minecraft:trimmable_armor": "可纹饰盔甲",
    "minecraft:music_discs": "唱片",
    "minecraft:arrows": "箭",
    "minecraft:boats": "船",
    "minecraft:candles": "蜡烛",
    "minecraft:signs": "告示牌",
    "minecraft:slabs": "台阶",
    "minecraft:stairs": "楼梯",
    "minecraft:trapdoors": "活板门",
    "minecraft:pressure_plates": "压力板",
    "minecraft:sand": "沙子",
    "minecraft:dirt": "泥土",
    "minecraft:terracotta": "陶瓦",
}
# 附魔是哪一版加进来的。语言表只告诉你「这个 jar 里有这个名字」，不告诉你先后；
# 高版本 jar 或几份资源混在一起时，1.21 才有的会混进 1.20.1 的清单。
# 写进低版本存档的 Enchantments 里就是不认的垃圾 nbt，以以按目标版本过一遍。
附魔出现版本 = {
    "minecraft:wind_burst": (1, 20, 5),   # 风爆
    "minecraft:density": (1, 21, 0),      # 致密
    "minecraft:breach": (1, 21, 0),       # 破甲
}
def _版本号(文本):
    """'1.20.1' / '1.20.1-Forge_47.4.16' -> (1, 20, 1)；认不出给 None（那就不过滤）。"""
    m = re.match(r"(\d+)\.(\d+)(?:\.(\d+))?", str(文本 or ""))
    if not m:
        return None
    return tuple(int(part or 0) for part in m.groups())
# ==== 区块：快捷栏（关掉再开，那几行东西还得在） ====
# 前端本来存 localStorage，但那是 WebView2 自己的存储：换机器、清缓存、换 exe 目录都可能丢，
# 玩家看到的就是「重开软件快捷栏空了」。以以再落一份到 %APPDATA%\工匠编辑器\快捷栏.json。
快捷栏文件名 = "快捷栏.json"
def 快捷栏路径():
    return os.path.join(配置.app_dir(), 快捷栏文件名)
def 读快捷栏():
    """读不出、坏掉都返回 None（不要因为一份界面状态把启动搞崩）。"""
    try:
        with open(快捷栏路径(), encoding="utf-8") as fp:
            data = json.load(fp)
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict):
        return None
    槽 = [item if isinstance(item, str) else "" for item in (data.get("槽") or [])][:400]
    return {
        "槽": 槽,
        "行数": max(1, min(8, int(data.get("行数") or 1))),
        "折叠": bool(data.get("折叠")),
    }
def 写快捷栏(body):
    """只收「格子里的物品 id」和行数/折叠，别的一概忽略；先写 .tmp 再换名，写一半断电不会坏。"""
    槽 = []
    for item in (body.get("槽") or [])[:400]:
        槽.append(item[:200] if isinstance(item, str) else "")
    payload = {
        "槽": 槽,
        "行数": max(1, min(8, int(body.get("行数") or 1))),
        "折叠": bool(body.get("折叠")),
    }
    path = 快捷栏路径()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fp:
        json.dump(payload, fp, ensure_ascii=False, indent=1)
    os.replace(tmp, path)
    return payload
def split_id(text, default_ns="minecraft"):
    """把 minecraft:block/stone 拆成 (命名空间, 路径)。"""
    if ":" in text:
        ns, path = text.split(":", 1)
        return ns, path
    return default_ns, text
# ==== 区块：物品与图标（Assets：模型链 / 贴图 / 中文名） ====
class Assets:
    """物品表与贴图的解析层：来源交给 来源.资源来源，这里只管模型链和图标。

    缓存全部走"条数上限"的 LRU：原版 1500 个物品的模型与图标解析结果常驻也就几 MB，
    但绝不无限增长（玩家换工作区/换游戏目录时整层丢掉重建）。
    """
    def __init__(self, 来源实例):
        self.来源 = 来源实例
        self._models = 来源.限量缓存(条数上限=2000, 字节上限=0)
        self._icons = 来源.限量缓存(条数上限=2000, 字节上限=0)
    def read(self, ns, rel):
        return self.来源.read(ns, rel)
    def exists(self, ns, rel):
        return self.来源.exists(ns, rel)
    def namespaces(self):
        return self.来源.namespaces()
    def listed(self, ns, prefix):
        return self.来源.listed(ns, prefix)
    def lang(self, ns):
        return self.来源.lang(ns)
    def model(self, ns, path):
        key = (ns, path)
        cached = self._models.get(key)
        if cached is not None:
            return cached
        data = None
        raw = self.read(ns, "models/%s.json" % path)
        if raw:
            try:
                data = json.loads(raw.decode("utf-8-sig"))
            except ValueError:
                data = None
        self._models.put(key, data)
        return data
    def item_name(self, ns, path):
        table = self.lang(ns)
        for kind in ("item", "block"):
            name = table.get("%s.%s.%s" % (kind, ns, path))
            if name:
                return name
        return None
    def entity_name(self, ns, path):
        """实体的中文名：entities/zombie -> entity.minecraft.zombie -> 僵尸。"""
        if path.startswith("entities/"):
            path = path[len("entities/"):]
        table = self.lang(ns)
        return table.get("entity.%s.%s" % (ns, path)) or None
    def enchantments(self):
        """可选的附魔：[{id, name}]，从语言表里认（enchantment.<ns>.<id> 这种键）。

        原版附魔在代码里写死、data 里没有清单，唯一能枚举的地方就是语言表。
        level 系列（enchantment.level.1）是等级说法，不是附魔，跳过。
        语言表只反映「这个 jar 里有这个名字」，不反映版本先后：装了高版本 jar 或者
        几份资源混在一起时，1.21 才有的风爆/致密/破甲会混进 1.20.1 的清单，
        写进低版本存档就是不认的 nbt。以以最后按 附魔出现版本 过一遍。
        """
        out = []
        seen = set()
        目标版本 = _版本号(getattr(getattr(self.来源, "原版jar", None), "版本", ""))
        命名空间们 = set(self.namespaces() or [])
        命名空间们.add("minecraft")
        for ns in sorted(命名空间们):
            table = self.lang(ns)
            for key, value in table.items():
                if not key.startswith("enchantment."):
                    continue
                parts = key.split(".")
                if len(parts) != 3 or parts[2].isdigit():
                    continue
                ident = "%s:%s" % (ns, parts[2])
                if ident in seen:
                    continue
                起始 = 附魔出现版本.get(ident)
                if 起始 and 目标版本 and 目标版本 < 起始:
                    continue
                seen.add(ident)
                out.append({"id": ident, "name": value})
        out.sort(key=lambda row: (0 if row["id"].startswith("minecraft:") else 1, row["name"]))
        return out
    def texture_of(self, ns, ref, scope):
        """把模型里的一条贴图引用变成 (ns, textures/xxx.png)，可能返回 None。"""
        if not ref:
            return None
        if ref.startswith("#"):
            return None
        tex_ns, tex_path = split_id(ref, scope)
        rel = "textures/%s.png" % tex_path
        if rel == "textures/.png":
            return None
        if self.exists(tex_ns, rel):
            return (tex_ns, rel)
        return None
    def resolve_model(self, ns, path, depth=0):
        """顺着 parent 链找这张模型的主贴图。"""
        if depth > 8 or not path:
            return None
        data = self.model(ns, path)
        if not data:
            return None
        textures = data.get("textures") or {}
        keys = list(TEXTURE_KEYS) + [k for k in textures if k not in TEXTURE_KEYS]
        for key in keys:
            ref = textures.get(key)
            if not isinstance(ref, str):
                continue
            if ref.startswith("#"):
                ref = textures.get(ref[1:])
                if not isinstance(ref, str):
                    continue
            found = self.texture_of(ns, ref, ns)
            if found:
                return found
        parent = data.get("parent")
        if isinstance(parent, str):
            parent_ns, parent_path = split_id(parent, ns)
            return self.resolve_model(parent_ns, parent_path, depth + 1)
        return None
    def block_model_texture(self, ns, block_id):
        """物品没模型时退回方块状态里的模型。"""
        raw = self.read(ns, "blockstates/%s.json" % block_id)
        if not raw:
            return None
        try:
            data = json.loads(raw.decode("utf-8-sig"))
        except ValueError:
            return None
        models = []
        variants = data.get("variants") or {}
        if isinstance(variants, dict):
            for value in variants.values():
                if isinstance(value, dict) and isinstance(value.get("model"), str):
                    models.append(value["model"])
                elif isinstance(value, list):
                    for item in value:
                        if isinstance(item, dict) and isinstance(item.get("model"), str):
                            models.append(item["model"])
        for part in data.get("multipart") or []:
            apply = part.get("apply") if isinstance(part, dict) else None
            if isinstance(apply, dict) and isinstance(apply.get("model"), str):
                models.append(apply["model"])
        for model in models:
            model_ns, model_path = split_id(model, ns)
            found = self.resolve_model(model_ns, model_path)
            if found:
                return found
        return None
    def icon(self, ns, item_id):
        """物品图标：先走 item 模型，再走方块状态，最后猜 item/block 贴图。"""
        key = (ns, item_id)
        cached = self._icons.get(key)
        if cached is not None:
            return cached
        found = self.resolve_model(ns, "item/" + item_id)
        if not found:
            found = self.block_model_texture(ns, item_id)
        if not found:
            for folder in ("item", "block"):
                rel = "textures/%s/%s.png" % (folder, item_id)
                if self.exists(ns, rel):
                    found = (ns, rel)
                    break
        self._icons.put(key, found)
        return found
    def items(self):
        """全部可选物品：[{id, ns, path, name, icon}]。"""
        out = []
        for ns in self.namespaces():
            ids = set()
            for name in self.listed(ns, "models/item/"):
                if name.endswith(".json"):
                    ids.add(name[:-5])
            if ns != "minecraft":
                for name in self.listed(ns, "blockstates/"):
                    if name.endswith(".json"):
                        ids.add(name[:-5])
            for item_id in sorted(ids):
                name = self.item_name(ns, item_id)
                icon = self.icon(ns, item_id)
                # 只给了客户端 jar（没给 .minecraft）时读不到 lang，名字全是空的。
                # 这时候退一步用 id 顶着，否则整张物品表会被这一句筛空，
                # 配方库 / 战利品库连图标都找不到东西对。
                if not name and not self.lang(ns):
                    name = item_id
                if not name:
                    continue
                out.append({
                    "id": "%s:%s" % (ns, item_id),
                    "ns": ns,
                    "path": item_id,
                    "name": name or item_id,
                    "icon": {"ns": icon[0], "path": icon[1]} if icon else None,
                })
        out.sort(key=lambda item: (0 if item["ns"] != "minecraft" else 1, item["name"]))
        return out
def _收物品值(值, 出):
    """递归收集像物品 id 的字符串（含 #标签）；type / function / condition 这些跳过。"""
    if isinstance(值, str):
        文本 = 值.strip()
        if 文本.startswith("#"):
            出.add(文本)
        elif ":" in 文本 and " " not in 文本:
            出.add(文本)
    elif isinstance(值, dict):
        for 键, 内 in 值.items():
            if 键 in ("type", "function", "condition", "formula"):
                continue
            if 键 == "tag" and isinstance(内, str):
                出.add("#" + 内.lstrip("#"))
                continue
            _收物品值(内, 出)
    elif isinstance(值, list):
        for 内 in 值:
            _收物品值(内, 出)
def _收结果值(data, 出):
    """配方产物：result / results 里的 item 或 id。"""
    for 键 in ("result", "results"):
        值 = data.get(键)
        列表 = 值 if isinstance(值, list) else [值]
        for 内 in 列表:
            if isinstance(内, str):
                _收物品值(内, 出)
            elif isinstance(内, dict):
                物品 = 内.get("item") or 内.get("id")
                if isinstance(物品, str) and 物品:
                    出.add(物品)
                else:
                    _收物品值(内.get("items"), 出)
def _去重(行们):
    见过 = set()
    出 = []
    for row in 行们:
        键 = (row.get("id"), row.get("root"), row.get("src"))
        if 键 in 见过:
            continue
        见过.add(键)
        出.append(row)
    return 出
# ==== 区块：Editor：全部业务状态都在这个对象里 ====
class Editor:
    """一份配置 + 若干工作区 + 一层资源来源：全部状态都在这里。"""
    def __init__(self, config):
        self.配置 = config
        self.锁 = threading.RLock()
        self.工作区们 = []
        self.来源 = None
        self.资源 = None
        self._items = None
        self._tags = None
        self._命名空间名 = None
        self._原版配方 = None
        self._原版战利品表 = None
        self._嗅探缓存 = {}
        self._嗅探旧了 = set()      # 数据改过、后台正在重建的种类
        self._嗅探建造中 = set()
        self._嗅探代 = 0            # 来源换过就 +1，旧的建造结果直接丢掉
        self._嗅探锁 = {}           # 种类 -> Lock：同一份索引只建一次，别两个请求各建一遍
        self._预热延迟 = None       # 合并短时间内的多次"数据换过"，省得加 17 个模组建 17 遍
        self._预热种类 = set()
        self.打开工作区们(config.get("workspaces") or [])
        self.设置游戏目录(config.get("game_dir") or "", 重建=True)
    @property
    def 工作区(self):
        """第一份工作区：资源来源与老接口都看它。"""
        return self.工作区们[0] if self.工作区们 else None
# ==== 区块：工作区管理（打开 / 加 / 清 / 移除 / 刷新） ====
    def 打开工作区们(self, paths):
        """整批换掉工作区；目录被删/挪走的直接跳过，不让启动报错。"""
        with self.锁:
            spaces = []
            for path in paths:
                if not path:
                    continue
                try:
                    space = 工作区模块.工作区(path)
                    space.扫描()
                except 工作区模块.工作区错误:
                    continue
                spaces.append(space)
            for 旧 in self.工作区们:
                旧.关闭()
            self.工作区们 = spaces
            self._重建来源()
            return spaces
    def 添加工作区(self, path):
        """加一份工作区；已经在列表里就只把那一份重扫一遍。"""
        with self.锁:
            space = 工作区模块.工作区(path)
            space.扫描()
            for index, existing in enumerate(self.工作区们):
                if existing.root == space.root:
                    self.工作区们[index] = space
                    existing.关闭()
                    self._重建来源()
                    self.数据换过()
                    return space
            self.工作区们.append(space)
            self._重建来源()
            self.数据换过()
            return space
    def 清工作区(self):
        """换工作区：把挂着的全摘掉（文件一个不动），游戏版本那套设置留着。"""
        with self.锁:
            for 旧 in self.工作区们:
                旧.关闭()
            self.工作区们 = []
            self.配置["workspaces"] = []
            self._重建来源()
            self.数据换过()
            配置.save(self.配置)
            return self.状态()
    def 移除工作区(self, path):
        with self.锁:
            target = os.path.normpath(path)
            for 旧 in self.工作区们:
                if 旧.root == target:
                    旧.关闭()
            self.工作区们 = [space for space in self.工作区们 if space.root != target]
            self._重建来源()
            self.数据换过()
    def 找工作区(self, root=""):
        """按根路径找；没给就返回第一份。"""
        if root:
            target = os.path.normpath(root)
            for space in self.工作区们:
                if space.root == target:
                    return space
            return None
        return self.工作区
    def 刷新工作区(self):
        with self.锁:
            留下 = []
            for space in self.工作区们:
                还在 = os.path.isfile(space.root) if space.是jar else os.path.isdir(space.root)
                if not 还在:
                    space.关闭()
                    continue        # 目录/jar 被删了：直接从列表里摘掉，别留个空壳
                space.扫描()
                留下.append(space)
            if len(留下) != len(self.工作区们):
                self.工作区们 = 留下
                self.配置["workspaces"] = [space.root for space in 留下]
                self._重建来源()
            self.数据换过()
            return self.状态()
# ==== 区块：原版来源（客户端 jar / 游戏目录 / 版本表 / 打开版本） ====
    def 设置客户端jar(self, path):
        """指定客户端 jar（空串 = 退回自动挑选）；换完要把原版缓存一起丢掉。"""
        with self.锁:
            self.配置["client_jar"] = (path or "").strip()
            if self.配置["client_jar"]:
                self.配置["client_off"] = False
            self._重建来源()
            self.数据换过()
            return self.配置["client_jar"]
    def 清原版(self):
        """不用这个游戏版本了：客户端 jar 和游戏目录一起清掉，也不再自动去找。"""
        with self.锁:
            self.配置["client_jar"] = ""
            self.配置["game_dir"] = ""
            self.配置["client_off"] = True
            self.配置.pop("client_version", None)
            self._重建来源()
            self.数据换过()
            配置.save(self.配置)
            return self.状态()
    def 设置游戏目录(self, path, 重建=False):
        with self.锁:
            self.配置["game_dir"] = (path or "").strip()
            if 重建 or self.来源 is not None:
                self._重建来源()
                self.数据换过()
            return self.配置["game_dir"]
    @staticmethod
    def _版本表(path):
        """给一层目录，列出里面的游戏版本：[{"id","folder","jar"}]。"""
        found = []
        versions = os.path.join(path, "versions")
        if os.path.isdir(versions):
            try:
                名字们 = sorted(os.listdir(versions))
            except OSError:
                名字们 = []
            for name in 名字们:
                folder = os.path.join(versions, name)
                if not os.path.isdir(folder):
                    continue
                jars = 来源.原版jar._同目录候选(folder)
                if jars:
                    found.append({"id": name, "folder": folder, "jar": jars[0]})
            return found
        jars = 来源.原版jar._同目录候选(path)
        if jars and (os.path.isfile(os.path.join(path, "version.json"))
                     or any(os.path.isfile(os.path.join(path, name[:-4] + ".json")) for name in
                            [os.path.basename(p) for p in jars])):
            found.append({"id": os.path.basename(path), "folder": path, "jar": jars[0]})
        return found
    def 打开版本(self, 根, 版本, mods=True):
        """用某一版客户端 jar 当原版来源，把它旁边的 mods/*.jar 一条条挂成工作区。"""
        with self.锁:
            版本表 = self._版本表(根)
            if not 版本表:
                raise 工作区模块.工作区错误(400, "这个文件夹里没找到游戏版本：%s" % 根)
            选中 = None
            for 项 in 版本表:
                if 项["id"] == 版本 or not 版本:
                    选中 = 项
                    break
            if 选中 is None:
                raise 工作区模块.工作区错误(400, "没有这个版本：%s" % 版本)
            self.设置客户端jar(选中["jar"])
            self.设置游戏目录(根)
            self.配置["client_version"] = 选中["id"]
            已加 = 0
            if mods:
                可能 = [os.path.join(选中["folder"], "mods"), os.path.join(根, "mods")]
                for 目录 in 可能:
                    if not os.path.isdir(目录):
                        continue
                    for name in sorted(os.listdir(目录)):
                        if not name.lower().endswith(".jar"):
                            continue
                        路 = os.path.join(目录, name)
                        try:
                            空间 = self.添加工作区(路)
                        except 工作区模块.工作区错误:
                            continue
                        配置.remember_workspace(self.配置, 空间.root if 空间 else 路)
                        已加 += 1
                    break           # 只认第一处存在的 mods
            for 目录 in (选中["folder"], 根):
                if os.path.isdir(os.path.join(目录, "data")):
                    try:
                        空间 = self.添加工作区(目录)
                    except 工作区模块.工作区错误:
                        continue
                    配置.remember_workspace(self.配置, 空间.root if 空间 else 目录)
                    break
            配置.save(self.配置)
            原版版本 = (self.来源.原版jar.版本 if self.来源 is not None else "") or 选中["id"]
            return {"ok": True, "kind": "game", "version": 原版版本, "folder": 选中["id"],
                    "jar": 选中["jar"], "mods": 已加, "root": 根, "state": self.状态()}
    def _认原版(self, path):
        """换了工作区：往上找它属于哪个游戏版本，原版来源跟着换过去。

        数据包常放在 versions/<版本>/saves/… 里，这种时候要认到那个版本，不能只认 .minecraft。
        """
        if not path or not os.path.isdir(path):
            return ""
        当前 = os.path.normcase(os.path.normpath(self.配置.get("client_jar") or ""))
        base = path
        for _step in range(6):
            if not base or not os.path.isdir(base):
                break
            版本表 = self._版本表(base)
            if 版本表:
                if os.path.isdir(os.path.join(base, "versions")) and len(版本表) > 1:
                    return ""
                要的 = self.配置.get("client_version") or ""
                选中 = None
                for 项 in 版本表:
                    if len(版本表) == 1 or (要的 and 项["id"] == 要的):
                        选中 = 项
                if 选中 is None:
                    选中 = 版本表[0]
                if 当前 and os.path.normcase(os.path.normpath(选中["jar"])) == 当前:
                    return ""
                根 = base if os.path.isdir(os.path.join(base, "versions")) else (
                    _游戏根(base) or os.path.dirname(base))
                self.设置客户端jar(选中["jar"])
                self.设置游戏目录(根)
                self.配置["client_version"] = 选中["id"]
                配置.save(self.配置)
                return 选中["id"]
            parent = os.path.dirname(base)
            if parent == base:
                break
            base = parent
        return ""
    def _版本选择(self, path):
        """工作区外面套着一份装了好几个版本的游戏目录时，返回 (根, 版本名列表)。"""
        base = path
        for _step in range(6):
            if not base or not os.path.isdir(base):
                break
            if os.path.isdir(os.path.join(base, "versions")):
                版本表 = self._版本表(base)
                if len(版本表) > 1:
                    return base, [项["id"] for 项 in 版本表]
                return "", []
            if self._版本表(base):
                return "", []
            parent = os.path.dirname(base)
            if parent == base:
                break
            base = parent
        return "", []
# ==== 区块：识别玩家选的目录（游戏目录 / 整合包 / 项目 / 数据包） ====
    def 识别目录(self, path):
        """玩家随便选一层目录：自己判断是游戏目录、版本文件夹、模组项目还是数据包。"""
        with self.锁:
            path = os.path.normpath(os.path.abspath(str(path or "")))
            if not os.path.isdir(path):
                raise 工作区模块.工作区错误(400, "这个文件夹不存在：%s" % path)
            版本表 = self._版本表(path)
            if 版本表:
                根 = path if os.path.isdir(os.path.join(path, "versions")) else (
                    _游戏根(path) or os.path.dirname(path))
                if len(版本表) > 1:
                    return {"ok": True, "kind": "choose-version", "root": 根,
                            "path": path, "versions": [项["id"] for 项 in 版本表]}
                return self.打开版本(根, 版本表[0]["id"])
            mods = os.path.join(path, "mods")
            已加 = 0
            if os.path.isdir(mods):
                self.设置游戏目录(path)
                for name in sorted(os.listdir(mods)):
                    if not name.lower().endswith(".jar"):
                        continue
                    路 = os.path.join(mods, name)
                    try:
                        空间 = self.添加工作区(路)
                    except 工作区模块.工作区错误:
                        continue
                    配置.remember_workspace(self.配置, 空间.root if 空间 else 路)
                    已加 += 1
                配置.save(self.配置)
                原版 = self._认原版(path)
                return {"ok": True, "kind": "modpack", "path": path, "mods": 已加,
                        "vanilla": 原版, "state": self.状态()}
            空间 = self.添加工作区(path)
            配置.remember_workspace(self.配置, 空间.root if 空间 else path)
            配置.save(self.配置)
            原版 = self._认原版(path)
            if not 原版:
                根, 版本们 = self._版本选择(path)
                if 版本们:
                    return {"ok": True, "kind": "choose-version", "root": 根,
                            "versions": 版本们, "state": self.状态()}
            return {"ok": True, "kind": "workspace", "path": 空间.root if 空间 else path,
                    "vanilla": 原版, "state": self.状态()}
    def _重建来源(self):
        """资源来源跟着工作区与游戏目录重开一次；旧的要 close，否则 jar 句柄会攒着。"""
        old = self.来源
        workspace = ""
        jar工作区 = []
        for space in self.工作区们:
            if space.是jar:
                jar工作区.append(space.root)
                continue
            if not workspace and os.path.isdir(os.path.join(space.root, "assets")):
                workspace = space.root
        if not workspace:
            for space in self.工作区们:
                if not space.是jar:
                    workspace = space.root
                    break
        if self.配置.get("client_off"):
            self.来源 = 来源.资源来源("", workspace, "", False, 额外模组jar=jar工作区)
        else:
            self.来源 = 来源.资源来源(self.配置.get("game_dir") or "", workspace,
                                    self.配置.get("client_jar") or "",
                                    额外模组jar=jar工作区)
        self.资源 = Assets(self.来源)
        self._items = None
        self._tags = None
        self._命名空间名 = None
        self._原版配方 = None
        self._原版战利品表 = None
        self._嗅探缓存 = {}
        self._嗅探旧了.clear()
        self._嗅探代 += 1
        if old is not None:
            old.close()
# ==== 区块：状态快照 / 警告（/api/state 的字段就在这儿） ====
    def 状态(self):
        with self.锁:
            spaces = []
            total = 0
            loot = 0
            for space in self.工作区们:
                state = space.状态()
                spaces.append({
                    "root": space.root,
                    "base": space._数据根(),
                    "jar": bool(space.是jar),
                    "rel_data": space.rel带data(),
                    "count": state["count"],
                    "loot_count": state["loot_count"],
                    "skipped": space.跳过数,
                    "truncated": space.截断,
                    "elapsed_ms": int(space.扫描用时 * 1000),
                    "scanned_at": space.扫描时刻,
                })
                total += state["count"]
                loot += state["loot_count"]
            return {
                "version": 版本.版本,
                "game_version": 版本.游戏版本,
                "installed": bool(更新.卸载器()),
                "workspaces": spaces,
                "workspace": spaces[0]["root"] if spaces else "",
                "base": spaces[0]["base"] if spaces else "",
                "game_dir": self.配置.get("game_dir") or "",
                "client_jar": self.配置.get("client_jar") or "",
                "jar_path": (self.来源.原版jar.路径 if self.来源 else ""),
                "vanilla_version": (self.来源.原版jar.版本 if self.来源 else ""),
                "recent": list(self.配置.get("recent") or []),
                "count": total,
                "loot_count": loot,
                "elapsed_ms": sum(item["elapsed_ms"] for item in spaces),
                "scanned_at": max([item["scanned_at"] for item in spaces] or [0]),
                "truncated": any(item["truncated"] for item in spaces),
                "skipped": sum(item["skipped"] for item in spaces),
                "ui_stamp": _界面时间(),
                "warnings": self.warnings(),
            }
    def warnings(self):
        out = []
        if not self.工作区们:
            有原版 = bool(self.来源 is not None and self.来源.原版jar.路径)
            out.append("原版已经就绪：原版配方和战利品表可以直接看；要改自己的配方，"
                       "点「＋ 加文件 / jar」再选一个数据包 / 模组文件夹。"
                       if 有原版 else
                       "还没选文件夹：点「＋ 加文件 / jar」，选数据包、模组项目或游戏目录。")
        else:
            empty = [space for space in self.工作区们 if space.文件数 == 0]
            if empty and len(empty) == len(self.工作区们):
                out.append("工作区里没扫到配方：它下面应该有 data/<命名空间>/recipes/*.json。"
                           "点「重新扫描」可以再试一次。")
            elif empty:
                out.append("有 %d 份工作区没扫到配方：%s"
                           % (len(empty), "、".join(space.root for space in empty[:2])))
        if self.来源 is not None:
            out.extend(self.来源.警告())
        return out
# ==== 区块：原版配方 + 配方表（列表用的摘要） ====
    def 原版配方(self, 种类="recipe"):
        """客户端 jar 里 data/minecraft 的配方或战利品表：只读参考，能载入编辑器再另存。"""
        with self.锁:
            if 种类 == "loot":
                return self._原版战利品()
            if self._原版配方 is not None:
                return self._原版配方
            found = []
            if self.来源 is not None and self.来源.原版jar.路径:
                for 目录 in ("recipes/", "recipe/"):
                    for rel in sorted(self.来源.列数据("minecraft", 目录)):
                        if not rel.endswith(".json"):
                            continue
                        name = rel[:-5]
                        entry = "data/minecraft/" + 目录 + rel
                        data = self._读原版配方(entry)
                        summary = 工作区模块.工作区.概括("minecraft", name, data)
                        summary.update({"src": "vanilla", "readonly": True, "root": "",
                                        "rel": entry})
                        found.append(summary)
            self._原版配方 = found
            return found
    def _原版战利品(self):
        if self._原版战利品表 is not None:
            return self._原版战利品表
        found = []
        if self.来源 is not None and self.来源.原版jar.路径:
            for 目录 in ("loot_tables/", "loot_table/"):
                for rel in sorted(self.来源.列数据("minecraft", 目录)):
                    if not rel.endswith(".json"):
                        continue
                    entry = "data/minecraft/" + 目录 + rel
                    data = self._读原版配方(entry)
                    if not data:
                        continue
                    summary = 工作区模块.工作区.概括("minecraft", rel[:-5], data, "loot")
                    summary.update({"src": "vanilla", "readonly": True, "root": "",
                                    "rel": entry})
                    found.append(summary)
        self._原版战利品表 = found
        return found
    def _读原版配方(self, entry):
        if self.来源 is None:
            return {}
        raw = self.来源.原版jar.读条目(entry)
        if not raw:
            return {}
        try:
            data = json.loads(raw.decode("utf-8-sig"))
        except ValueError:
            return {}
        return data if isinstance(data, dict) else {}
    def 配方表(self, 刷新=False, 种类="recipe", 查文件=True):
        """查文件=False：不逐条 os.path.isfile 确认（建反查索引时用，反正马上要读，
        读不到自然就没有；几千条 stat 在 Windows 上要半秒多）。"""
        with self.锁:
            if 刷新:
                for space in self.工作区们:
                    space.扫描()
                self._原版配方 = None
                self._原版战利品表 = None
            out = []
            for space in self.工作区们:
                for entry in space.清单:
                    if entry.get("kind", "recipe") != 种类:
                        continue
                    if 查文件 and not space.是jar:
                        try:
                            if not os.path.isfile(space._路径(entry["rel"])):
                                continue
                        except 工作区模块.工作区错误:
                            continue
                    item = dict(entry)
                    item["root"] = space.root
                    item["readonly"] = bool(space.是jar)
                    out.append(item)
            out.extend(self.原版配方(种类))
            if 种类 == "loot":
                self._补方块名(out)
            out.sort(key=lambda row: (row.get("src") != "project",
                                      0 if row.get("ns") == "cuihom" else 1,
                                      row.get("type", ""), row.get("id", "")))
            return out
    def _补方块名(self, rows):
        """方块表 / 实体表顺手带上"这是哪个方块、哪个实体会掉"的中文名。"""
        for row in rows:
            种类 = row.get("type")
            if 种类 == "minecraft:block" and not row.get("block_name"):
                表 = str(row.get("id") or "")
                ns, _, path = 表.partition(":")
                if not path:
                    ns, path = "minecraft", ns
                if path.startswith("blocks/"):
                    path = path[len("blocks/"):]
                name = self.资源.item_name(ns, path) if self.资源 else None
                if name:
                    row["block_name"] = name
                    row["result"] = "%s · %s" % (name, row.get("result") or "")
            elif 种类 == "minecraft:entity" and not row.get("entity_name"):
                表 = str(row.get("id") or "")
                ns, _, path = 表.partition(":")
                if not path:
                    ns, path = "minecraft", ns
                name = self.资源.entity_name(ns, path) if self.资源 else None
                if name:
                    row["entity_name"] = name
                    row["result"] = "%s · %s" % (name, row.get("result") or "")
    def 按id找(self, rid, root="", 种类="recipe"):
        for entry in self.配方表(False, 种类):
            if entry["id"] == rid and (not root or entry["root"] == root):
                return entry
        return None
# ==== 区块：读一条配方 / 战利品表 ====
    def 配方(self, rel, root="", src="project", 种类="recipe"):
        with self.锁:
            if src == "vanilla":
                data = self._读原版配方(rel)
                if not data:
                    raise 工作区模块.工作区错误(404, "原版 jar 里没有这个文件：%s" % rel)
                目录们 = ("loot_tables", "loot_table") if 种类 == "loot" else ("recipes", "recipe")
                name = rel
                for 目录 in 目录们:
                    if "/%s/" % 目录 in rel:
                        name = rel.split("/%s/" % 目录, 1)[-1]
                        break
                return {"src": "vanilla", "rel": rel, "root": "", "kind": 种类,
                        "id": "minecraft:" + (name[:-5] if name.endswith(".json") else name),
                        "json": data, "readonly": True}
            space = self.找工作区(root)
            if space is None and not root:
                hits = [item for item in self.工作区们
                        if any(entry["rel"] == rel for entry in item.清单)]
                space = hits[0] if hits else None
            if space is None:
                raise 工作区模块.工作区错误(
                    400, "还没有选择工作区" if not self.工作区们 else "找不到这条配方以在的工作区")
            detail = space.读(rel)
            detail["src"] = "project"
            detail["root"] = space.root
            detail["readonly"] = bool(space.是jar)
            return detail
# ==== 区块：反查索引（建 / 取 / 预热 / 作废） ====
    def _建嗅探索引(self, 种类):
        """真去读一遍建索引。不长时间拿锁：后台重建时不能把界面卡住。

        读文件这一步按工作区分批、多线程来（见 工作区.批量读）：一条一条直读 jar 的话，
        每读一条都要重开一次 jar，物品一多反查就明显发慢。
        """
        索引 = {"result": {}, "ingredient": {}, "item": {},
                "repair_target": {}, "repair_material": {}}
        rows = self.配方表(False, 种类, 查文件=False)
        原版行 = []
        分堆 = {}
        for row in rows:
            if row.get("src") == "vanilla":
                原版行.append(row)
            else:
                分堆.setdefault(row.get("root") or "", []).append(row)
        读好的 = {}
        for root, 组 in 分堆.items():
            space = self.找工作区(root)
            if space is None:
                continue
            try:
                结果 = space.批量读([row.get("rel") or "" for row in 组])
            except Exception:
                结果 = {}
            for row in 组:
                读好的[(root, row.get("rel") or "")] = 结果.get(row.get("rel") or "")
        for row in 原版行:
            读好的[("", row.get("rel") or "")] = self._读原版配方(row.get("rel") or "")
        for row in rows:
            data = 读好的.get((row.get("root") or "", row.get("rel") or ""))
            if not isinstance(data, dict) or not data:
                continue
            if 种类 == "loot":
                物品 = set()
                _收物品值(data.get("pools"), 物品)
                for 名字 in 物品:
                    索引["item"].setdefault(名字, []).append(row)
                continue
            结果集 = set()
            _收结果值(data, 结果集)
            是修理 = str(data.get("type") or "") == "cuihom:repair"
            目标集 = set()
            材料 = set()
            剩余 = dict((k, v) for k, v in data.items() if k not in ("result", "results"))
            _收物品值(剩余, 材料)
            if 是修理:
                结果集 = set()
                _收物品值(data.get("target"), 目标集)
                for 名字 in 目标集:
                    索引["repair_target"].setdefault(名字, []).append(row)
                for 名字 in 材料 - 目标集:
                    索引["repair_material"].setdefault(名字, []).append(row)
                continue
            for 名字 in 结果集:
                索引["result"].setdefault(名字, []).append(row)
            for 名字 in 材料 - 结果集:
                索引["ingredient"].setdefault(名字, []).append(row)
        for 桶 in 索引.values():
            for 名字 in list(桶.keys()):
                桶[名字] = _去重(桶[名字])
        return 索引
    def _嗅探索引(self, 种类):
        """拿现成的索引；没有就现建一份（建的时候不占着大锁）。

        同一份索引可能被"后台预热"和"玩家点了反查"同时要求：这里按种类加锁，
        谁先到谁建，后来的等它建完直接拿结果，别两个线程各读一遍几万个文件。
        """
        with self.锁:
            已有 = self._嗅探缓存.get(种类)
            if 已有 is not None and 种类 not in self._嗅探旧了:
                return 已有
            锁 = self._嗅探锁.get(种类)
            if 锁 is None:
                锁 = self._嗅探锁[种类] = threading.Lock()
        with 锁:
            with self.锁:
                已有 = self._嗅探缓存.get(种类)
                if 已有 is not None and 种类 not in self._嗅探旧了:
                    return 已有
            代 = self._嗅探代
            索引 = self._建嗅探索引(种类)
            with self.锁:
                if 代 == self._嗅探代:
                    self._嗅探缓存[种类] = 索引
                    self._嗅探旧了.discard(种类)
                return self._嗅探缓存.get(种类) or 索引
    def 嗅探过时(self, 种类=None):
        """数据改过了：旧索引先留着照常秒回，后台重建成新的再换上去。"""
        with self.锁:
            for 名 in ([种类] if 种类 else list(self._嗅探缓存.keys())):
                if 名 in self._嗅探缓存:
                    self._嗅探旧了.add(名)
        self.预热嗅探((种类,) if 种类 else None)
    def 数据换过(self, 种类们=None):
        """工作区 / 原版换了：反查索引整份作废，过一会儿在后台重建。

        加模组、切版本这类操作会连着改好几次，以以不立刻建——1.5 秒内还有改动就
        重新计时，等稳定下来建一次。这样玩家一点反查就是现成的（不用等好几秒），
        也不会为一次加 17 个模组建 17 遍索引。
        """
        种类们 = tuple(种类们 or ("recipe", "loot"))
        with self.锁:
            self._原版配方 = None
            self._原版战利品表 = None
            self._嗅探缓存 = {}
            self._嗅探旧了.clear()
            self._嗅探代 += 1
            self._预热种类.update(种类们)
            if self._预热延迟 is not None:
                self._预热延迟.cancel()
            延迟 = threading.Timer(1.5, self._预热到点)
            延迟.daemon = True
            self._预热延迟 = 延迟
            延迟.start()
    def _预热到点(self):
        with self.锁:
            种类们 = tuple(self._预热种类)
            self._预热种类.clear()
            self._预热延迟 = None
        self.预热嗅探(种类们)
    def 预热嗅探(self, 种类们=None):
        """后台建索引：只建缺的 / 过时的那些，建完换上去。"""
        要建 = []
        with self.锁:
            for 名 in (种类们 or ("recipe", "loot")):
                if 名 in self._嗅探建造中:
                    continue
                if 名 in self._嗅探缓存 and 名 not in self._嗅探旧了:
                    continue
                self._嗅探建造中.add(名)
                要建.append(名)
        if not 要建:
            return
        def 跑():
            for 名 in 要建:
                try:
                    self._嗅探索引(名)     # 里面带种类锁：和请求线程撞上时只建一次
                except Exception:
                    pass
                with self.锁:
                    self._嗅探建造中.discard(名)
        threading.Thread(target=跑, daemon=True).start()
# ==== 区块：反查查询（/api/sniff） ====
    def 嗅探(self, 物品, 模式="result"):
        """这个物品在哪当结果 / 当材料、哪张战利品表会掉它、哪个修理台配方修它 / 拿它修。"""
        物品 = (物品 or "").strip()
        if not 物品:
            return {"配方": [], "战利品": []}
        模式 = 模式 if 模式 in ("result", "ingredient", "loot",
                              "repair", "repair_result", "repair_material") else "result"
        if 模式 == "loot":
            return {"配方": [],
                    "战利品": list(self._嗅探索引("loot").get("item", {}).get(物品, []))}
        配方索引 = self._嗅探索引("recipe")
        if 模式 == "repair_result":
            行们 = 配方索引.get("repair_target", {}).get(物品, [])
        elif 模式 == "repair_material":
            行们 = 配方索引.get("repair_material", {}).get(物品, [])
        elif 模式 == "repair":
            行们 = 配方索引.get("repair_target", {}).get(物品, []) + \
                配方索引.get("repair_material", {}).get(物品, [])
        else:
            return {"配方": list(配方索引.get(模式, {}).get(物品, [])), "战利品": []}
        return {"配方": _去重(行们), "战利品": []}
# ==== 区块：保存 / 删除 / 另存为 ====
    def 保存(self, payload, overwrite=False, auto_suffix=False):
        with self.锁:
            root = str(payload.get("root") or "")
            space = self.找工作区(root)
            if space is None and not root:
                rel = str(payload.get("rel") or "")
                if rel:
                    hits = [item for item in self.工作区们
                            if any(entry["rel"] == rel for entry in item.清单)]
                    space = hits[0] if hits else None
                if space is None and self.工作区们:
                    space = self.工作区们[0]
            if space is None:
                raise 工作区模块.工作区错误(400, "还没有选择工作区")
            result = space.保存(payload, overwrite, auto_suffix)
            result["root"] = space.root
            self.嗅探过时("loot" if str(payload.get("kind") or "") == "loot" else "recipe")
            return result
    def 保存进度(self, payload, overwrite=False):
        """写一条解锁进度。

        默认落在 data/<命名空间>/advancements/recipes/…（跟配方路径一一对应，游戏必认）；
        玩家想单独放一个文件夹也行：pick=True 时先弹「另存为」框让他挑位置，挑完存那儿。
        位置挑过一次前端会记住，之后 Shift 点击直接把同一套文件写回去，不再弹框。
        """
        space = self.找工作区(str(payload.get("root") or "")) or self.工作区
        rel = str(payload.get("rel") or "").replace("\\", "/").strip("/")
        目标 = str(payload.get("abs") or "").strip()
        if payload.get("pick"):
            if space is None:
                raise 工作区模块.工作区错误(400, "还没有选择工作区")
            默认 = ""
            if rel and not space.是jar:
                try:
                    默认 = space._路径(space._检查进度路径(space._归一到数据根(rel)))
                except (工作区模块.工作区错误, AttributeError):
                    默认 = ""
            if 默认:
                初始目录 = os.path.dirname(默认)
                try:
                    os.makedirs(初始目录, exist_ok=True)
                except OSError:
                    初始目录 = _最近的目录(初始目录)
                名字 = os.path.basename(默认)
            else:
                初始目录 = _最近的目录(space._数据根() if not space.是jar
                                        else os.path.dirname(space.root))
                名字 = str(payload.get("name") or "unlock") + ".json"
            选中 = _在子进程里选文件夹("保存解锁进度到…", 初始目录, "save", 名字)
            if not 选中:
                return {"ok": False, "cancel": True}
            目标 = 选中
        if not 目标:
            if space is None:
                raise 工作区模块.工作区错误(400, "还没有选择工作区")
            return space.保存进度(rel, payload.get("json"), overwrite)
        结果 = self._写进度文件(目标, payload.get("json"),
                                True if payload.get("pick") else overwrite, space)
        return 结果
    def _写进度文件(self, 路径, data, overwrite, space=None):
        """往玩家挑的绝对路径写一条解锁进度（能落在工作区里就在返回值里带上 rel）。"""
        if not isinstance(data, dict):
            raise 工作区模块.工作区错误(400, "内容不是 JSON 对象")
        真 = os.path.abspath(str(路径 or "").strip())
        if not 真.lower().endswith(".json"):
            raise 工作区模块.工作区错误(400, "解锁进度只能是 .json 文件")
        if os.path.isdir(真):
            raise 工作区模块.工作区错误(400, "这个位置是个文件夹：%s" % 真)
        if os.path.exists(真) and not overwrite:
            raise 工作区模块.工作区错误(409, "解锁进度文件已存在：%s" % 真,
                                        exists=True, path=真, rel="")
        try:
            if os.path.dirname(真):
                os.makedirs(os.path.dirname(真), exist_ok=True)
            temp = 真 + ".tmp"
            with open(temp, "w", encoding="utf-8", newline="\n") as handle:
                json.dump(data, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
            os.replace(temp, 真)
        except OSError as error:
            raise 工作区模块.工作区错误(500, "写不动这个位置：%s" % error)
        rel = ""
        if space is not None and not space.是jar:
            基准 = os.path.realpath(space._数据根())
            if os.path.realpath(真).startswith(基准 + os.sep):
                rel = os.path.relpath(真, 基准).replace(os.sep, "/")
        规范 = os.path.realpath(真).replace(os.sep, "/")
        像进度 = "/data/" in 规范 and "/advancements/recipes/" in 规范
        return {"ok": True, "path": 真, "rel": rel, "outside": not 像进度}
    def 读进度(self, root, rel, 绝对=""):
        space = self.找工作区(root or "") or self.工作区
        绝对 = str(绝对 or "").strip()
        if 绝对:
            真 = os.path.abspath(绝对)
            if not os.path.isfile(真):
                return {"exists": False, "path": 真}
            try:
                with open(真, encoding="utf-8-sig") as handle:
                    data = json.load(handle)
            except (OSError, ValueError):
                return {"exists": False, "path": 真}
            return {"exists": True, "json": data, "path": 真}
        if space is None or not rel:
            return {"exists": False}
        data = space.读进度(rel)
        return {"exists": data is not None, "json": data}
    def 删除(self, payload):
        """删掉工作区里那个已经存在的 json（界面上"删除"按钮长按 1 秒后走这里）。"""
        with self.锁:
            rel = str(payload.get("rel") or "").replace("\\", "/").strip("/")
            if not rel:
                raise 工作区模块.工作区错误(400, "没给要删的文件")
            space = self.找工作区(str(payload.get("root") or ""))
            if space is None:
                hits = [item for item in self.工作区们
                        if any(entry["rel"] == rel for entry in item.清单)]
                space = hits[0] if hits else (self.工作区们[0] if self.工作区们 else None)
            if space is None:
                raise 工作区模块.工作区错误(400, "还没有选择工作区")
            self.嗅探过时("loot" if str(payload.get("kind") or "") == "loot" else "recipe")
            return space.删除(rel)
    def 另存为(self, payload):
        """弹系统「另存为」框，把这段 json 写到玩家选的位置。

        选在工作区 data 下就当成那一条配方（存完能接着覆盖、列表里也更新）；
        选在别处（或者还没开工作区、工作区是 jar）就是个普通 json 文件，工作区不动。
        取消返回 {"ok": False, "cancel": True}。
        """
        raw = payload.get("json")
        if not isinstance(raw, dict):
            raise 工作区模块.工作区错误(400, "内容不是 JSON 对象")
        种类 = "loot" if payload.get("kind") == "loot" else "recipe"
        名字 = _文件名(payload.get("name"))
        if not 名字:
            名字 = "new_" + 种类
        if not 名字.lower().endswith(".json"):
            名字 += ".json"
        with self.锁:
            space = self.找工作区(str(payload.get("root") or ""))
            if space is None and self.工作区们:
                space = self.工作区们[0]
            if space is not None and space.是jar:
                space = None
            默认绝对 = ""
            if space is not None:
                默认 = str(payload.get("rel") or "").replace("\\", "/").strip("/")
                试法 = []
                if 默认:
                    试法.append(lambda: space._检查相对路径(默认))
                试法.append(lambda: space._新路径(payload, 种类))
                试法.append(lambda: space._新路径(
                    dict(payload, ns="cuihom", folder="", name="new_" + 种类), 种类))
                for 试 in 试法:
                    try:
                        默认绝对 = space._路径(试())
                        break
                    except 工作区模块.工作区错误:
                        continue
            基准 = os.path.realpath(space._数据根()) if space is not None else ""
            if not 默认绝对:
                默认绝对 = os.path.join(self._存json目录(space), 名字)
        选中 = _在子进程里选文件夹("保存 json 到…", os.path.dirname(默认绝对), "save",
                                    os.path.basename(默认绝对) or 名字)
        if not 选中:
            return {"ok": False, "cancel": True}
        if not 选中.lower().endswith(".json"):
            选中 += ".json"
        真 = os.path.realpath(选中)
        if 基准 and 真.startswith(基准 + os.sep):
            rel = os.path.relpath(真, 基准).replace(os.sep, "/")
            try:
                rel = space._检查相对路径(rel)
            except 工作区模块.工作区错误:
                rel = ""
            if rel:
                with self.锁:
                    result = space.保存({"json": raw, "rel": rel, "kind": 种类}, overwrite=True)
                    result["root"] = space.root
                result["path"] = 选中
                result["inside"] = True
                self._记住存json目录(选中)
                return result
        os.makedirs(os.path.dirname(选中) or ".", exist_ok=True)
        temp = 选中 + ".tmp"
        with open(temp, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(raw, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(temp, 选中)
        self._记住存json目录(选中)
        return {"ok": True, "path": 选中, "rel": "", "inside": False}
    def _存json目录(self, space):
        """另存为框从哪儿开始：上次存过的目录 → 工作区 data → 桌面。"""
        for 候选 in (self.配置.get("json_dir"),
                     (space._数据根() if space is not None else ""),
                     os.path.join(os.path.expanduser("~"), "Desktop")):
            候选 = str(候选 or "").strip()
            if 候选 and os.path.isdir(候选):
                return 候选
        return os.path.expanduser("~")
    def _记住存json目录(self, 选中):
        """记下这次挑的目录，下次另存为直接从这儿开始。"""
        try:
            self.配置["json_dir"] = os.path.dirname(选中)
            配置.save(self.配置)
        except OSError:
            pass
# ==== 区块：物品表与标签（/api/items） ====
    def items(self, refresh=False):
        with self.锁:
            if self._items is None or refresh:
                self._items = self.资源.items()
            return self._items
    def enchantments(self):
        """附魔清单（给界面的附魔下拉用）；跟着语言表走，换客户端 jar 就重算。"""
        with self.锁:
            return self.资源.enchantments()
    def 命名空间标签(self):
        """非原版命名空间 -> 模组显示名（工作区优先，其次游戏目录 mods 里的 jar）。"""
        with self.锁:
            if self._命名空间名 is not None:
                return self._命名空间名
            名 = {}
            if self.来源 is not None:
                名.update(self.来源.模组.命名空间名())
            for space in self.工作区们:
                try:
                    声明 = (来源.模组名表(jar=space.root) if space.是jar
                            else 来源.模组名表(目录=space.root))
                except Exception:
                    声明 = {}
                for ns, 标 in 声明.items():
                    if 标:
                        名[ns] = 标
            self._命名空间名 = 名
            return 名
    def 命名空间们(self):
        """物品列表筛选片用的：[{ns, label, count}]，按物品多的排前面。"""
        with self.锁:
            计数 = {}
            for item in self.items():
                ns = item["ns"]
                if ns == "minecraft":
                    continue
                计数[ns] = 计数.get(ns, 0) + 1
            标签 = self.命名空间标签()
            出 = [{"ns": ns, "label": 标签.get(ns) or ns, "count": 计数[ns]}
                  for ns in 计数]
            出.sort(key=lambda row: (-row["count"], row["ns"]))
            return 出
    def tags(self):
        """可选的物品标签（写配方时可以只要求"任何木板"）；hint 是中文说明。"""
        with self.锁:
            if self._tags is not None:
                return self._tags
            found = []
            for 前缀 in ("tags/items/", "tags/item/"):
                for rel in sorted(self.来源.列数据("minecraft", 前缀)):
                    if not rel.endswith(".json"):
                        continue
                    tag_id = "minecraft:" + rel[:-5]
                    data = self._读标签("minecraft", 前缀 + rel)
                    found.append({"id": "#" + tag_id,
                                  "label": "#" + rel.split("/")[-1][:-5],
                                  "hint": self._tag_hint(tag_id, data),
                                  "first": self._tag_first(data),
                                  "ns": "minecraft"})
            for ns in self.资源.namespaces():
                if ns == "minecraft":
                    continue
                for 前缀 in ("tags/items/", "tags/item/"):
                    for rel in sorted(self.来源.列数据(ns, 前缀)):
                        if not rel.endswith(".json"):
                            continue
                        tag_id = "%s:%s" % (ns, rel[:-5])
                        data = self._读标签(ns, 前缀 + rel)
                        found.append({"id": "#" + tag_id,
                                      "label": "#" + rel.split("/")[-1][:-5],
                                      "hint": self._tag_hint(tag_id, data),
                                      "first": self._tag_first(data),
                                      "ns": ns})
            found.sort(key=lambda entry: entry["id"])
            self._tags = found
            return found
    def _tag_first(self, data, 深度=0, 见过=None):
        """标签里第一个具体物品的 id：列表里拿它当图标，比一个 # 好看懂。

        标签里套标签很常见（#minecraft:logs 里第一条就是 #minecraft:logs_that_burn），
        以前只往下看一层，这种就拿到空串、列表里一片没图标。现在顺着嵌套往下找，
        最多 4 层，见过的标签记下来防打结。
        """
        见过 = 见过 if 见过 is not None else set()
        values = data.get("values") if isinstance(data, dict) else None
        for value in values or []:
            if isinstance(value, dict):
                value = value.get("id")
            if not isinstance(value, str) or not value:
                continue
            if not value.startswith("#"):
                return value
            if 深度 >= 4:
                continue
            内层 = value[1:]
            if 内层 in 见过:
                continue
            见过.add(内层)
            ns, _, rel = 内层.partition(":")
            if not rel:
                ns, rel = "minecraft", ns
            for 前缀 in ("tags/items/", "tags/item/"):
                内数据 = self._读标签(ns, 前缀 + rel + ".json")
                if 内数据:
                    找到 = self._tag_first(内数据, 深度 + 1, 见过)
                    if 找到:
                        return 找到
        return ""
    def _读标签(self, ns, rel):
        raw = self.来源.读数据(ns, rel)
        if not raw:
            return {}
        try:
            data = json.loads(raw.decode("utf-8-sig"))
        except ValueError:
            return {}
        return data if isinstance(data, dict) else {}
    def _tag_hint(self, tag_id, data):
        name = TAG_NAMES.get(tag_id)
        if name:
            return name
        values = data.get("values") if isinstance(data, dict) else None
        for value in values or []:
            if isinstance(value, dict):
                value = value.get("id")
            if not isinstance(value, str) or value.startswith("#"):
                continue
            ns, path = split_id(value)
            label = self.资源.item_name(ns, path)
            if label:
                return label + " 等"
        return ""
# ==== 区块：退出清理 ====
    def 关闭(self):
        with self.锁:
            结束选文件夹()
            for space in self.工作区们:
                space.关闭()
            if self.来源 is not None:
                self.来源.close()
EDITOR = None
TOKEN = secrets.token_hex(16)
_已下载 = {"路径": ""}
_退出钩子 = None
def 设置退出钩子(函数):
    """启动器把"关窗口"的动作注册进来；浏览器模式下没有钩子，装完自己关页面就行。"""
    global _退出钩子
    _退出钩子 = 函数
def _延迟退出(秒=1.5, 强退=1.5):
    """先让 HTTP 回应到达页面，再关窗口——不然按钮点了像没反应。

    关窗口单独一个线程去做，强退再单独一个：关闭窗口那一步在某些情况下会卡住
    （比如 WebView2 正忙），卡住也必须在 秒+强退 之后把进程干掉，卸载才能继续。
    """
    def 关窗口():
        time.sleep(秒)
        if _退出钩子 is not None:
            try:
                _退出钩子()
            except Exception:
                traceback.print_exc()
    def 强退进程():
        time.sleep(秒 + 强退)
        os._exit(0)
    threading.Thread(target=关窗口, name="editor-exit", daemon=True).start()
    threading.Thread(target=强退进程, name="editor-exit-hard", daemon=True).start()
def _启动器路径():
    """子进程要跑的就是打包入口；源码运行时它躺在服务.py 旁边。"""
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "启动器.py")
_选文件夹锁 = threading.Lock()
_选文件夹子进程 = set()
def 结束选文件夹():
    """退出时把还开着的选择框子进程杀掉，免得关掉编辑器后留一个孤儿窗口在桌面上。"""
    for proc in list(_选文件夹子进程):
        try:
            proc.kill()
        except OSError:
            pass
    _选文件夹子进程.clear()
def _最近的目录(path):
    """往上找一层已经存在的目录（存档位置还没建出来时，对话框得有个能打开的起点）。"""
    path = os.path.abspath(str(path or ""))
    while path and not os.path.isdir(path):
        上一级 = os.path.dirname(path)
        if 上一级 == path:
            break
        path = 上一级
    return path
def _游戏根(path):
    """从任意一层往上找 .minecraft 根（带 assets/indexes 或 versions/ 的那层）。

    玩家经常直接把某个版本文件夹当"游戏目录"选进来（HMCL 的版本隔离就是这样），
    中文名在 assets 索引里，找不到根就只剩 jar 里的英文名。
    """
    path = os.path.abspath(str(path or ""))
    while path:
        if (os.path.isdir(os.path.join(path, "assets", "indexes"))
                or os.path.isdir(os.path.join(path, "versions"))):
            return path
        上一级 = os.path.dirname(path)
        if 上一级 == path:
            break
        path = 上一级
    return ""
def _文件名(文本):
    """默认文件名：把 Windows 认不了的符号换成下划线，中文照留。"""
    禁 = set('\\/:*?"<>|')
    文本 = "".join("_" if ch in 禁 else ch for ch in str(文本 or ""))
    return 文本.strip(" .")
def _界面时间():
    """界面文件里最新那个的修改时间，显示在「怎么用」里对版本。"""
    base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
    候选 = [os.path.join(base, "index.html")]
    夹 = os.path.join(base, "js")
    try:
        候选 += [os.path.join(夹, 名) for 名 in os.listdir(夹) if 名.endswith(".js")]
    except OSError:
        pass
    try:
        最新 = max(os.path.getmtime(path) for path in 候选)
    except (OSError, ValueError):
        return ""
    return time.strftime("%m-%d %H:%M", time.localtime(最新))
# ==== 区块：选文件子进程（原生对话框在子进程里跑） ====
def _在子进程里选文件夹(标题, 初始目录, 模式="folder", 默认名=""):
    """在子进程里弹原生对话框，父进程只读结果。

    为什么要多开一个进程：IFileOpenDialog 走的是 ctypes + COM 虚表调用，
    万一某个系统上虚表对不上，崩的是那个子进程，编辑器和正在改的配方都还在。
    结果写到临时文件里读回来——打包成窗口程序后子进程没有 stdout。
    模式：folder 选文件夹、file 选文件、save 另存为。
    """
    if not _选文件夹锁.acquire(blocking=False):
        return None
    handle, result_path = tempfile.mkstemp(prefix="cuihom_pick_", suffix=".txt")
    os.close(handle)
    proc = None
    try:
        开关 = {"file": "--pick-file", "save": "--save-file"}.get(模式, "--pick-folder")
        if getattr(sys, "frozen", False):
            args = [sys.executable, 开关, result_path, 标题, 初始目录]
        else:
            args = [sys.executable, _启动器路径(), 开关, result_path, 标题, 初始目录]
        if 模式 == "save":
            args.append(默认名 or "")
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = subprocess.Popen(args, creationflags=flags, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL)
        _选文件夹子进程.add(proc)
        try:
            proc.wait(timeout=900)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)
        with open(result_path, encoding="utf-8-sig") as handle:
            text = handle.read().strip()
        return text or None
    except (OSError, subprocess.SubprocessError):
        return None
    finally:
        if proc is not None:
            _选文件夹子进程.discard(proc)
        try:
            os.remove(result_path)
        except OSError:
            pass
        _选文件夹锁.release()
class 服务(ThreadingHTTPServer):
    """Windows 上必须关掉 allow_reuse_address。

    Python 的 HTTPServer 默认开着它，而 Windows 的 SO_REUSEADDR 语义和 Linux 不一样：
    第二个进程能"抢绑"同一个端口而不报错，结果开两个编辑器时，两个窗口的请求会随机
    落到对方身上（看到的配方列表莫名变成另一份）。关掉之后端口被占就会老实抛错，
    起服务() 顺势换下一个端口，两个窗口各用各的。
    """
    daemon_threads = True
    allow_reuse_address = os.name != "nt"
# ==== 区块：HTTP 服务：路由 / 静态文件 / 响应工具 ====
class Handler(BaseHTTPRequestHandler):
    server_version = "CuihomRecipeEditor"
    protocol_version = "HTTP/1.1"
    def log_message(self, fmt, *args):
        pass
    def _头(self, status, ctype, length, extra=None, cache="no-store"):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", cache)
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
    def send_image(self, data):
        tag = '"%s"' % hashlib.sha1(data).hexdigest()
        if self.headers.get("If-None-Match") == tag:
            self.send_response(304)
            self.send_header("ETag", tag)
            self.send_header("Cache-Control", "public, max-age=300")
            self.end_headers()
            return
        self._头(200, "image/png", len(data),
                 {"ETag": tag}, cache="public, max-age=300")
        self.wfile.write(data)
    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._头(status, "application/json; charset=utf-8", len(body))
        self.wfile.write(body)
    def send_bytes(self, body, ctype, extra=None):
        self._头(200, ctype, len(body), extra)
        self.wfile.write(body)
    def send_file(self, path, ctype, extra=None):
        try:
            with open(path, "rb") as handle:
                body = handle.read()
        except OSError:
            return self.send_json({"error": "文件不见了：%s" % os.path.basename(path)}, 404)
        self.send_bytes(body, ctype, extra)
    def send_error(self, status, message):
        self.send_json({"error": message}, status)
    def _有凭据(self):
        """跨站请求带不上这个 cookie（SameSite=Strict），以以能挡住别处网页乱发保存。"""
        cookie = self.headers.get("Cookie") or ""
        for part in cookie.split(";"):
            name, _, value = part.strip().partition("=")
            if name == COOKIE_NAME and value == TOKEN:
                return True
        return False
    def _读体(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0:
            return {}
        if length > MAX_BODY:
            raise ValueError("请求体太大了")
        raw = self.rfile.read(length)
        if not raw:
            return {}
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else {}
# ==== 区块：GET 路由 ====
    def do_GET(self):
        parsed = urlparse(self.path)
        route = parsed.path
        query = parse_qs(parsed.query)
        try:
            if route in ("/", "/index.html"):
                return self.send_file(os.path.join(WEB, "index.html"), "text/html; charset=utf-8",
                                      {"Set-Cookie": "%s=%s; Path=/; SameSite=Strict"
                                                     % (COOKIE_NAME, TOKEN)})
            if route.startswith("/js/"):
                name = os.path.basename(route)
                path = os.path.join(WEB, "js", name)
                if not name.endswith(".js") or not os.path.isfile(path):
                    return self.send_json({"error": "没有这个文件"}, 404)
                return self.send_file(path, "text/javascript; charset=utf-8")
            if route == "/recipe.js":
                return self.send_file(os.path.join(WEB, "recipe.js"),
                                      "text/javascript; charset=utf-8")
            if route == "/loot.js":
                return self.send_file(os.path.join(WEB, "loot.js"),
                                      "text/javascript; charset=utf-8")
            if route == "/favicon.ico":
                return self.send_file(os.path.join(WEB, "favicon.ico"), "image/x-icon")
            if route == "/style.css":
                return self.send_file(os.path.join(WEB, "style.css"),
                                      "text/css; charset=utf-8")
            if route == "/api/quickbar":
                return self.send_json({"quickbar": 读快捷栏()})
            if route == "/api/state":
                return self.send_json(EDITOR.状态())
            if route == "/api/recipes":
                种类 = "loot" if (query.get("kind") or [""])[0] == "loot" else "recipe"
                recipes = EDITOR.配方表("refresh" in query, 种类)
                state = EDITOR.状态()
                return self.send_json({
                    "kind": 种类,
                    "recipes": recipes,
                    "count": sum(1 for row in recipes if row.get("src") != "vanilla"),
                    "vanilla_count": sum(1 for row in recipes if row.get("src") == "vanilla"),
                    "elapsed_ms": state["elapsed_ms"],
                    "truncated": state["truncated"],
                    "workspaces": state["workspaces"],
                    "warnings": state["warnings"],
                })
            if route == "/api/recipe":
                src = (query.get("src") or ["project"])[0]
                root = (query.get("root") or [""])[0]
                rel = (query.get("rel") or [""])[0]
                种类 = "loot" if (query.get("kind") or [""])[0] == "loot" else "recipe"
                if not rel:
                    entry = EDITOR.按id找((query.get("id") or [""])[0], root, 种类)
                    if entry is None:
                        raise 工作区模块.工作区错误(404, "没有这一条")
                    rel = entry["rel"]
                    root = entry.get("root", "")
                    src = entry.get("src", "project")
                return self.send_json(EDITOR.配方(rel, root, src, 种类))
            if route == "/api/sniff":
                item = (query.get("item") or [""])[0]
                mode = (query.get("mode") or ["result"])[0]
                return self.send_json(EDITOR.嗅探(item, mode))
            if route == "/api/name":
                想要 = (query.get("id") or [""])[0].strip()
                if not 想要:
                    return self.send_json({"id": "", "name": ""})
                ns, path = split_id(想要)
                name = None
                if EDITOR.资源:
                    name = EDITOR.资源.item_name(ns, path) or EDITOR.资源.entity_name(ns, path)
                return self.send_json({"id": 想要, "name": name or ""})
            if route == "/api/advancement":
                return self.send_json(EDITOR.读进度(
                    (query.get("root") or [""])[0], (query.get("rel") or [""])[0],
                    (query.get("abs") or [""])[0]))
            if route == "/api/items":
                return self.send_json({
                    "items": EDITOR.items("refresh" in query),
                    "tags": EDITOR.tags(),
                    "namespaces": EDITOR.命名空间们(),
                    "warnings": EDITOR.warnings(),
                })
            if route == "/api/enchantments":
                return self.send_json({
            "enchantments": EDITOR.enchantments(),
            # 列表是按这个版本过滤过的（语言表会混进高版本附魔）
            "version": (EDITOR.来源.原版jar.版本 if EDITOR.来源 is not None else ""),
        })
            if route == "/api/tex":
                ns = (query.get("ns") or ["minecraft"])[0]
                path = (query.get("path") or [""])[0]
                data = EDITOR.资源.read(ns, path)
                if data is None:
                    return self.send_json({"error": "没有这张贴图"}, 404)
                return self.send_image(data)
            if route == "/api/update":
                return self.send_json(self._检查更新("force" in query))
            return self.send_error(404, "没有这个地址：%s" % route)
        except 工作区模块.工作区错误 as error:
            return self.send_json({"error": error.message}, error.status)
        except Exception:  # 兜底：别让一个意外把服务打死
            traceback.print_exc()
            return self.send_json({"error": "服务端出错，看控制台"}, 500)
# ==== 区块：POST 路由 ====
    def do_POST(self):
        parsed = urlparse(self.path)
        route = parsed.path
        try:
            if not self._有凭据():
                return self.send_json({"error": "请从编辑器页面里操作（凭据已失效，刷新一下页面）"}, 403)
            ctype = self.headers.get("Content-Type") or ""
            if "application/json" not in ctype:
                return self.send_json({"error": "只收 JSON"}, 415)
            body = self._读体()
            if route == "/api/quickbar":
                return self.send_json({"ok": True, "quickbar": 写快捷栏(body)})
            if route == "/api/config":
                return self._存设置(body)
            if route == "/api/update/download":
                return self._下载更新(body)
            if route == "/api/update/install":
                return self._安装更新(body)
            if route == "/api/update/install-local":
                return self._安装本地安装包(body)
            if route == "/api/uninstall":
                return self._卸载()
            if route == "/api/pick-folder":
                return self._选文件夹(body)
            if route == "/api/workspace/remove":
                path = str(body.get("path") or "").strip()
                if not path:
                    return self.send_json({"error": "没给要移除的目录"}, 400)
                EDITOR.移除工作区(path)
                配置.forget_workspace(EDITOR.配置, path)
                配置.save(EDITOR.配置)
                return self.send_json({"ok": True, "state": EDITOR.状态()})
            if route == "/api/workspace/clear":
                return self.send_json({"ok": True, "state": EDITOR.清工作区()})
            if route == "/api/warm":
                EDITOR.预热嗅探()
                return self.send_json({"ok": True})
            if route == "/api/add-path":
                return self._加本地路径(body)
            if route == "/api/open-version":
                return self._打开版本(body)
            if route == "/api/clear-version":
                return self._清原版(body)
            if route == "/api/refresh":
                EDITOR.刷新工作区()
                配置.save(EDITOR.配置)
                return self.send_json({"ok": True, "state": EDITOR.状态()})
            if route == "/api/save":
                result = EDITOR.保存(body,
                                     overwrite=bool(body.get("overwrite")),
                                     auto_suffix=bool(body.get("auto_suffix")))
                return self.send_json(result)
            if route == "/api/save-advancement":
                return self.send_json(EDITOR.保存进度(body, bool(body.get("overwrite"))))
            if route == "/api/save-as":
                return self.send_json(EDITOR.另存为(body))
            if route == "/api/delete":
                return self.send_json(EDITOR.删除(body))
            return self.send_error(404, "没有这个地址：%s" % route)
        except 工作区模块.工作区错误 as error:
            return self.send_json(dict({"error": error.message}, **(error.extra if hasattr(error, "extra") else {})),
                                  error.status)
        except ValueError as error:
            return self.send_json({"error": str(error)}, 400)
        except Exception:
            traceback.print_exc()
            return self.send_json({"error": "服务端出错，看控制台"}, 500)
    def _检查更新(self, 强制):
        if not 强制 and not bool(EDITOR.配置.get("check_update", True)):
            return {"ok": True, "停用": True, "当前": 版本.版本}
        return 更新.检查(强制)
    def _下载更新(self, body):
        地址 = str(body.get("url") or "").strip()
        if not 地址:
            结果 = 更新.检查(True)
            if not 结果.get("ok"):
                return self.send_json(结果, 502)
            地址 = 结果.get("下载地址") or ""
        if not 地址.startswith("https://"):
            return self.send_json({"error": "下载地址不对：%s" % 地址}, 400)
        try:
            路径 = 更新.下载(地址)
        except Exception as 错误:
            return self.send_json({"error": "下载失败：%s" % 错误}, 502)
        _已下载["路径"] = 路径
        return self.send_json({"ok": True, "size": os.path.getsize(路径)})
    def _安装更新(self, body):
        路径 = _已下载["路径"]
        if not 路径 or not os.path.isfile(路径):
            return self.send_json({"error": "还没下载好，先点更新"}, 400)
        try:
            更新.安装(路径)
        except Exception as 错误:
            return self.send_json({"error": "启动安装程序失败：%s" % 错误}, 500)
        _延迟退出()
        return self.send_json({"ok": True,
                               "message": "安装程序已启动，编辑器马上关掉"})
    def _安装本地安装包(self, body):
        """手动下载的安装包拖进窗口：只认像本编辑器安装包的 exe，静默覆盖装。"""
        路径 = str(body.get("path") or "").strip()
        if not 路径 or not os.path.isfile(路径):
            return self.send_json({"error": "没找到这个文件：%s" % 路径}, 400)
        if not 路径.lower().endswith(".exe"):
            return self.send_json({"error": "只认 .exe 安装包"}, 400)
        名字 = os.path.basename(路径).lower()
        if "cuihom" not in 名字 and "工匠" not in 名字 and "setup" not in 名字:
            return self.send_json({"error": "这个 exe 不像是本编辑器的安装包"}, 400)
        try:
            太小 = os.path.getsize(路径) < 1024 * 1024
        except OSError:
            太小 = True
        if 太小:
            return self.send_json({"error": "文件太小，不像是安装包"}, 400)
        try:
            更新.安装(路径)
        except Exception as 错误:
            return self.send_json({"error": "启动安装程序失败：%s" % 错误}, 500)
        _延迟退出()
        return self.send_json({"ok": True,
                               "message": "安装程序已启动，编辑器马上关掉，装完重新打开就是新版"})
    def _卸载(self):
        if not 更新.卸载器():
            return self.send_json({"error": "这个版本不是安装出来的，没有卸载程序"}, 400)
        try:
            更新.卸载()
        except Exception as 错误:
            return self.send_json({"error": "启动卸载程序失败：%s" % 错误}, 500)
        _延迟退出(0.2, 0.8)
        return self.send_json({"ok": True, "message": "正在卸载，编辑器马上关掉"})
    def _存设置(self, body):
        game_dir = body.get("game_dir")
        spaces = body.get("workspaces")
        if isinstance(spaces, list):
            paths = [str(item).strip() for item in spaces if isinstance(item, str) and item.strip()]
            EDITOR.打开工作区们(paths)
            EDITOR.配置["workspaces"] = [space.root for space in EDITOR.工作区们]
            配置.save(EDITOR.配置)
        legacy = body.get("workspace")
        if isinstance(legacy, str) and legacy.strip():
            path = legacy.strip()
            EDITOR.添加工作区(path)
            配置.remember_workspace(EDITOR.配置, path)
        if isinstance(game_dir, str) and game_dir.strip():
            EDITOR.设置游戏目录(game_dir.strip())
        if "client_jar" in body:
            jar = str(body.get("client_jar") or "").strip()
            if jar and not 来源.原版jar._探测(jar):
                return self.send_json(
                    {"error": "这个 jar 里没有 assets/minecraft/models/item/apple.json，"
                              "不像是客户端 jar（模组 jar 或 Forge 补丁 jar？）"}, 400)
            EDITOR.设置客户端jar(jar)
        配置.save(EDITOR.配置)
        return self.send_json({"ok": True, "state": EDITOR.状态()})
# ==== 区块：POST 的实现：挑 jar / 文件夹 / 版本 / 设置 ====
    def _选客户端jar(self, body):
        current = (EDITOR.配置.get("client_jar") or EDITOR.配置.get("game_dir") or "")
        初始 = current if os.path.isdir(current) else os.path.dirname(current)
        模组目录 = _游戏根(EDITOR.配置.get("game_dir") or "")
        if os.path.isdir(os.path.join(模组目录, "mods")):
            初始 = os.path.join(模组目录, "mods")
        chosen = _在子进程里选文件夹("选客户端 jar 或模组 jar（模组 jar 会当工作区挂上）",
                                        初始, "file")
        if not chosen:
            return self.send_json({"ok": False, "canceled": True})
        结果, 码 = self._收下jar(chosen)
        return self.send_json(结果, 码)
    def _收下jar(self, chosen):
        """一个 jar 进来，是客户端 jar 就当原版来源，是模组 jar 就当只读工作区。

        拖进窗口、点「＋ 加 jar」、选 jar 都走这一条，玩家不用自己判断它是哪种。
        返回 (结果, 状态码)：发响应交给调用方，因为 /api/add-path 也要用同一套判断。
        """
        if not 来源.原版jar._探测(chosen):
            数过 = 来源.模组资源._数命名空间(chosen) if chosen.lower().endswith((".jar", ".zip")) else None
            if 数过 and (数过[0] or 数过[1]):
                try:
                    space = EDITOR.添加工作区(chosen)
                except 工作区模块.工作区错误 as error:
                    return {"ok": False, "error": error.message}, 400
                配置.remember_workspace(EDITOR.配置, space.root if space else chosen)
                配置.save(EDITOR.配置)
                return {"ok": True, "path": chosen, "state": EDITOR.状态(),
                        "message": "这不是客户端 jar，已经当工作区挂上（只读）：%s"
                                   % os.path.basename(chosen)}, 200
            return {"ok": False, "error": "这个 jar 里既没有客户端 jar 的 assets/，"
                                         "也没有模组 jar 的 assets/ 或 data/"}, 400
        EDITOR.设置客户端jar(chosen)
        根 = _游戏根(os.path.dirname(chosen))
        if 根 and os.path.isdir(os.path.join(根, "assets", "indexes")):
            EDITOR.设置游戏目录(根)
        配置.save(EDITOR.配置)
        return {"ok": True, "path": chosen, "state": EDITOR.状态(),
                "message": "已经把 %s 当客户端 jar（原版物品和中文名从它读）"
                           % os.path.basename(chosen)}, 200
    @staticmethod
    def _像游戏目录(path):
        """选错成 .minecraft 的常见情况：有 versions/ 或 assets/indexes，却没有 data/。"""
        if os.path.isdir(os.path.join(path, "data")):
            return False
        return (os.path.isdir(os.path.join(path, "versions"))
                or os.path.isdir(os.path.join(path, "assets", "indexes")))
    def _加本地路径(self, body):
        """拖进窗口的东西：文件按 jar 认，文件夹按目录认（可能要先选版本）。"""
        path = str(body.get("path") or "").strip()
        if not path or not os.path.exists(path):
            return self.send_json({"ok": False, "error": "拖进来的东西找不到：%s" % path}, 400)
        if os.path.isdir(path):
            try:
                结果 = EDITOR.识别目录(path)
            except 工作区模块.工作区错误 as error:
                return self.send_json({"ok": False, "error": error.message}, 400)
            结果["state"] = EDITOR.状态()
            return self.send_json(结果)
        if not path.lower().endswith((".jar", ".zip")):
            return self.send_json(
                {"ok": False, "error": "只认 .jar / .zip 文件或者文件夹：%s"
                                       % os.path.basename(path)}, 400)
        结果, 码 = self._收下jar(path)
        return self.send_json(结果, 码)
    def _打开版本(self, body):
        """目录里有好几个游戏版本时，玩家选完这一版再打开。"""
        root = str(body.get("root") or "").strip()
        version = str(body.get("version") or "").strip()
        if not root:
            return self.send_json({"ok": False, "error": "没给游戏目录"}, 400)
        try:
            return self.send_json(EDITOR.打开版本(root, version))
        except 工作区模块.工作区错误 as error:
            return self.send_json({"ok": False, "error": error.message}, 400)
    def _清原版(self, body):
        return self.send_json({"ok": True, "state": EDITOR.清原版()})
    def _选文件夹(self, body):
        what = body.get("what") or "workspace"
        current = (EDITOR.工作区.root if EDITOR.工作区 else "") or EDITOR.配置.get("game_dir") or ""
        if what == "jar":
            # 「＋ 加文件 / jar」里选了 jar：弹的是文件对话框，选 .jar / .zip
            return self._选客户端jar(body)
        if what == "auto":
            chosen = _在子进程里选文件夹(
                "选一个文件夹（游戏目录 / 整合包 / 模组项目 / 数据包都行）", current)
            if not chosen:
                return self.send_json({"ok": False, "canceled": True})
            结果 = EDITOR.识别目录(chosen)
            结果["state"] = EDITOR.状态()
            return self.send_json(结果)
        chosen = _在子进程里选文件夹(
            "选择模组项目根目录（或 src/main/resources / 数据包根）" if what == "workspace"
            else "选择 .minecraft 文件夹",
            current)
        if not chosen:
            return self.send_json({"ok": False, "canceled": True})
        message = ""
        kind = ""
        if what == "game":
            EDITOR.设置游戏目录(chosen)
            配置.save(EDITOR.配置)
            kind = "game"
        elif self._像游戏目录(chosen):
            EDITOR.设置游戏目录(chosen)
            配置.save(EDITOR.配置)
            kind = "game"
            message = "这个文件夹看起来是游戏目录（.minecraft），已经设为「游戏目录」。请再选一次要编辑的数据包文件夹。"
        else:
            space = EDITOR.添加工作区(chosen)
            配置.remember_workspace(EDITOR.配置, space.root if space else chosen)
            if space and os.path.normpath(space.root) != os.path.normpath(chosen):
                message = "选的是项目根目录，已经自动用里面的 %s 当工作区。" % space.root
        return self.send_json({"ok": True, "path": chosen, "state": EDITOR.状态(),
                               "message": message, "kind": kind})
# ==== 区块：启动（构建编辑器 / 起服务 / 命令行） ====
def 构建编辑器(workspace="", game_dir=""):
    """按配置建一份编辑器状态；启动器和命令行都走这里，避免两套逻辑。"""
    global EDITOR
    config = 配置.load()
    if workspace:
        config["workspaces"] = [os.path.normpath(workspace)]
    if game_dir:
        config["game_dir"] = os.path.normpath(game_dir)
    EDITOR = Editor(config)
    return EDITOR
def 起服务(port=PREFERRED_PORT, 尝试次数=12):
    """绑到 127.0.0.1，返回 (server, 实际端口)；不阻塞，也不开浏览器。"""
    for offset in range(尝试次数):
        try:
            server = 服务(("127.0.0.1", port + offset), Handler)
            return server, port + offset
        except OSError:
            continue
    raise SystemExit("端口都被占用了，用 --port 换一个")
def main():
    parser = argparse.ArgumentParser(description="%s %s" % (版本.名称, 版本.版本))
    parser.add_argument("--version", action="version", version=版本.完整名称())
    parser.add_argument("--port", type=int, default=PREFERRED_PORT)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--workspace", default="", help="直接指定工作区（调试用）")
    parser.add_argument("--game-dir", default="", help="直接指定 .minecraft（调试用）")
    args = parser.parse_args()
    editor = 构建编辑器(args.workspace, args.game_dir)
    print(版本.完整名称())
    print("工作区：%s" % (editor.工作区.root if editor.工作区 else "还没选"))
    print("游戏目录：%s" % (editor.配置.get("game_dir") or "还没设置"))
    print("客户端 jar：%s" % (editor.来源.原版jar.路径 or "没找到"))
    for warning in editor.warnings():
        print("注意：%s" % warning)
    server, port = 起服务(args.port)
    url = "http://127.0.0.1:%d/" % port
    print("编辑器地址：%s" % url)
    print("按 Ctrl+C 退出")
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("退出中……")
    finally:
        server.server_close()
        editor.关闭()
if __name__ == "__main__":
    main()