#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""资源来源：物品名、模型、贴图从哪儿读。

玩家机器上没有 gradle 缓存，也没有 MDK，所以来源改成四路，都是玩家自己机器上现成的：

    1. 工作区自己的 assets/          —— 手上这个数据包/模组目录，优先级最高，改完立刻能看到
    2. 原版客户端 jar                —— 贴图和模型在这里（.minecraft/versions/1.20.1/1.20.1.jar）
    3. 游戏目录的 assets/indexes     —— 音效和 lang（zh_cn 语言表）在这儿，按哈希存在 objects 里
    4. 游戏目录的 mods/*.jar         —— 模组自己的 assets（钉锹、铭心剑这些的贴图与中文名）

为什么贴图不在索引里：原版客户端 jar 本身就带 textures/models，索引里只放 sounds 和 lang。
所以在玩家机器上找贴图必须找到那个客户端 jar，找不到就只剩索引里的语言表可用。

内存上的规矩：字节缓存按"条数 + 总字节"双上限做 LRU 淘汰；模组 jar 只记
"这个 jar 里有哪个命名空间"，不把每个 jar 的 namelist 常驻内存
（一百个模组 jar 的条目全留就是几十 MB，纯浪费）。
"""

import json
import os
import re
import threading
import tomllib
import zipfile
from collections import OrderedDict

# 字节缓存的默认上限：400 条 / 8MB。原版 16×16 贴图大多几百字节，够用很久
DEFAULT_CACHE_ITEMS = 400
DEFAULT_CACHE_BYTES = 8 * 1024 * 1024
# 同时打开的 jar 句柄数上限：Windows 上句柄不释放会挡住玩家更新模组
MAX_OPEN_JARS = 4
# 拿它探测"这个 jar 是不是带 assets 的客户端 jar"：版本不一样路径会变
# （1.21.4 起模型挪到 assets/minecraft/items/，老版本只有 models/item/）
PROBE_ENTRIES = (
    "assets/minecraft/models/item/apple.json",
    "assets/minecraft/items/apple.json",
    "assets/minecraft/textures/item/apple.png",
    "assets/minecraft/lang/en_us.json",
)


class 限量缓存:
    """按条数和总字节双上限的 LRU，满了淘汰最久没用的。"""

    def __init__(self, 条数上限=DEFAULT_CACHE_ITEMS, 字节上限=DEFAULT_CACHE_BYTES):
        self.条数上限 = max(1, int(条数上限))
        self.字节上限 = max(0, int(字节上限))
        self._data = OrderedDict()
        self._bytes = 0
        self.命中 = 0
        self.未命中 = 0
        self._lock = threading.RLock()

    def get(self, key):
        with self._lock:
            if key not in self._data:
                self.未命中 += 1
                return None
            value = self._data.pop(key)
            self._data[key] = value
            self.命中 += 1
            return value

    def put(self, key, value):
        size = len(value) if isinstance(value, (bytes, bytearray)) else 0
        with self._lock:
            if key in self._data:
                old = self._data.pop(key)
                self._bytes -= len(old) if isinstance(old, (bytes, bytearray)) else 0
            self._data[key] = value
            self._bytes += size
            while self._data and (len(self._data) > self.条数上限
                                  or (self.字节上限 and self._bytes > self.字节上限)):
                _, dropped = self._data.popitem(last=False)
                self._bytes -= len(dropped) if isinstance(dropped, (bytes, bytearray)) else 0

    def clear(self):
        with self._lock:
            self._data.clear()
            self._bytes = 0

    def 状态(self):
        with self._lock:
            return {"条数": len(self._data), "字节": self._bytes}


class 原版索引:
    """游戏目录下 assets/indexes + objects：音效与 lang 都在这里。"""

    def __init__(self, 游戏目录, 客户端jar="", 允许gradle兜底=True):
        self.目录 = (游戏目录 or "").strip()
        self.客户端jar = (客户端jar or "").strip()
        self.索引 = {}
        self.对象目录 = ""
        self.索引名 = ""
        self.可用 = False
        self._load()
        # 开发机上没有真的 .minecraft（或者它没下资源），gradle 缓存里有同一套索引，
        # 里面就存着 zh_cn 语言表；玩家机器上没有这个目录，等于没这一路。
        if not self.可用 and 允许gradle兜底:
            self.目录 = os.path.join(os.path.expanduser("~"), ".gradle", "caches", "forge_gradle")
            self._load()

    def _assets目录(self):
        """从游戏目录往上找带 assets/indexes 的那层（玩家可能指着版本文件夹）。"""
        base = self.目录
        for _step in range(4):
            if not base:
                return ""
            if os.path.isdir(os.path.join(base, "assets", "indexes")):
                return os.path.join(base, "assets")
            parent = os.path.dirname(base)
            if parent == base:
                break
            base = parent
        return os.path.join(self.目录, "assets")

    def _想要的索引名(self):
        """客户端 jar 旁边那份 <版本>.json 里写着 assetIndex.id，有就用它。"""
        jar = self.客户端jar
        if not jar:
            return ""
        folder, name = os.path.split(jar)
        for base in (folder,):
            for guess in (name[:-4] + ".json", name[:-4] + ".json"):
                path = os.path.join(base, guess)
                try:
                    with open(path, encoding="utf-8-sig") as handle:
                        data = json.load(handle)
                except (OSError, ValueError):
                    continue
                index = data.get("assetIndex") if isinstance(data, dict) else None
                if isinstance(index, dict) and isinstance(index.get("id"), str):
                    return index["id"]
        return ""

    def _load(self):
        if not self.目录 or not os.path.isdir(self.目录):
            return
        assets = self._assets目录()
        index_dir = os.path.join(assets, "indexes")
        objects = os.path.join(assets, "objects")
        if not os.path.isdir(index_dir) or not os.path.isdir(objects):
            return
        candidates = [name for name in os.listdir(index_dir) if name.lower().endswith(".json")]
        if not candidates:
            return
        want = self._想要的索引名()
        # 优先客户端 jar 自己那份版本 json 指的索引；没有就按版本号最像的挑，
        # 再没有才取最新的（玩家可能还装着别的版本）
        版本 = 原版jar._读版本(self.客户端jar) if self.客户端jar else ""
        candidates.sort(key=lambda name: (
            0 if want and name[:-5] == want else 1,
            0 if 版本 and name[:-5] == 版本.rsplit(".", 1)[0] else 1,
            0 if "1.20.1" in name else 1,
            -os.path.getmtime(os.path.join(index_dir, name))))
        path = os.path.join(index_dir, candidates[0])
        try:
            with open(path, encoding="utf-8-sig") as handle:
                data = json.load(handle)
        except (OSError, ValueError):
            return
        objects_map = data.get("objects") if isinstance(data, dict) else None
        if not isinstance(objects_map, dict) or not objects_map:
            return
        self.索引 = objects_map
        self.对象目录 = objects
        self.索引名 = candidates[0]
        self.可用 = True

    def read(self, key):
        """key 形如 minecraft/lang/zh_cn.json。"""
        entry = self.索引.get(key)
        if not isinstance(entry, dict):
            return None
        digest = entry.get("hash")
        if not isinstance(digest, str) or len(digest) < 3:
            return None
        path = os.path.join(self.对象目录, digest[:2], digest)
        try:
            with open(path, "rb") as handle:
                return handle.read()
        except OSError:
            return None

    def has(self, key):
        return key in self.索引

    def listed(self, ns, prefix):
        head = "%s/%s" % (ns, prefix)
        return {name[len(head):] for name in self.索引
                if name.startswith(head) and not name.endswith("/")}

    def namespaces(self):
        found = set()
        for name in self.索引:
            if "/" in name:
                found.add(name.split("/", 1)[0])
        return found

    def 状态(self):
        return {"可用": self.可用, "索引": self.索引名, "条目": len(self.索引)}


class 原版jar:
    """原版客户端 jar：贴图、模型、配方与物品标签都在这里（索引里只有 sounds 和 lang）。

    玩家机器上就是 .minecraft/versions/<版本>/<版本>.jar，开发机上是 gradle 缓存里的
    client.jar。判断标准只有一条：里面真的有一张原版物品模型，别的 jar（Forge 补丁 jar、
    整合包里的模组）都不满足。
    """

    def __init__(self, 游戏目录, 显式路径="", 允许gradle兜底=True, 工作区目录=""):
        self.路径 = ""
        self.版本 = ""
        self._jar = None
        self._names = None
        self._lock = threading.RLock()
        explicit = (显式路径 or os.environ.get("CUIHOM_CLIENT_JAR", "")).strip()
        for candidate in self._候选(游戏目录, explicit, 允许gradle兜底, 工作区目录)[:12]:
            if self._探测(candidate):
                self.路径 = candidate
                self.版本 = self._读版本(candidate)
                break

    @staticmethod
    def _读版本(path):
        """客户端 jar 里带 version.json（{"id": "1.20.1"}），比猜文件名可靠。

        读不到就退回文件名：versions/1.19.2/1.19.2.jar 这种布局能猜对。
        """
        try:
            with zipfile.ZipFile(path) as archive:
                data = json.loads(archive.read("version.json").decode("utf-8-sig"))
                version = data.get("id") or data.get("name") or ""
                if isinstance(version, str) and version.strip():
                    return version.strip()
        except (OSError, KeyError, ValueError, zipfile.BadZipFile):
            pass
        name = os.path.basename(os.path.dirname(path)) or os.path.basename(path)
        match = re.search(r"\d+\.\d+(?:\.\d+)?", name)
        return match.group(0) if match else ""

    @staticmethod
    def _版本目录候选(base):
        """<base>/versions/<名字>/<任意>.jar 里挑客户端 jar 候选，按"像 1.20.1"和大小排。

        大小只用来排序（原版 jar 二十多兆，Forge 补丁 jar 只有几十 K），
        到底是不是客户端 jar 由 _探测 说了算。
        """
        versions = os.path.join(base, "versions") if base else ""
        if not versions or not os.path.isdir(versions):
            return []
        found = []
        try:
            for name in os.listdir(versions):
                folder = os.path.join(versions, name)
                if not os.path.isdir(folder):
                    continue
                for jar_name in os.listdir(folder):
                    if not jar_name.lower().endswith(".jar"):
                        continue
                    path = os.path.join(folder, jar_name)
                    try:
                        size = os.path.getsize(path)
                    except OSError:
                        continue
                    found.append((0 if "1.20.1" in name else 1, -size, path))
        except OSError:
            return []
        found.sort()
        return [path for _a, _b, path in found]

    @staticmethod
    def _候选(游戏目录, 显式路径, 允许gradle兜底=True, 工作区目录=""):
        out = []
        if 显式路径 and os.path.isfile(显式路径):
            out.append(显式路径)
        out.extend(原版jar._版本目录候选(游戏目录))
        # 玩家可能直接指着某个版本文件夹（HMCL 的"版本隔离"就是这样，
        # …/versions/1.14.4/ 下面直接摊着 1.14.4.jar），那里的 jar 也得认
        out.extend(原版jar._同目录候选(游戏目录))
        # 工作区本身如果就是一份 .minecraft（或者里面摊着 versions/），也顺手当游戏目录用：
        # 玩家常把整合包 / .minecraft 当工作区挂进来，就不用再去指定 jar 了
        for base in (工作区目录, os.path.join(工作区目录, ".minecraft") if 工作区目录 else ""):
            for path in 原版jar._版本目录候选(base) + 原版jar._同目录候选(base):
                if path not in out:
                    out.append(path)
        # 开发机兜底：gradle 缓存里的 client.jar（玩家机器上没有这个目录，等于没这一路）
        if 允许gradle兜底:
            out.extend(原版jar._gradle候选())
        return out

    @staticmethod
    def _同目录候选(base):
        """base 自己就是版本文件夹时，里面那个 <任意>.jar 就是客户端 jar。"""
        if not base or not os.path.isdir(base):
            return []
        found = []
        try:
            for name in os.listdir(base):
                if not name.lower().endswith(".jar"):
                    continue
                path = os.path.join(base, name)
                try:
                    found.append((-os.path.getsize(path), path))
                except OSError:
                    continue
        except OSError:
            return []
        found.sort()
        return [path for _size, path in found]

    @staticmethod
    def _gradle候选():
        root = os.path.join(os.path.expanduser("~"), ".gradle", "caches", "forge_gradle")
        if not os.path.isdir(root):
            return []
        found = []
        for base, dirs, files in os.walk(root):
            dirs[:] = [name for name in dirs if name not in ("assets", "libraries")]
            if "client.jar" in files:
                found.append(os.path.join(base, "client.jar"))
            if len(found) >= 4:
                break
        # minecraft_repo/versions/1.20.1 那份最正，排前面
        found.sort(key=lambda path: (0 if "minecraft_repo" in path else 1, path))
        return found

    @staticmethod
    def _探测(path):
        try:
            with zipfile.ZipFile(path) as archive:
                names = set(archive.namelist())
        except (OSError, zipfile.BadZipFile):
            return False
        if any(entry in names for entry in PROBE_ENTRIES):
            return True
        # 老版本 / 别的打包方式：有原版语言表 + 贴图目录，也算客户端 jar
        if "assets/minecraft/lang/en_us.json" in names:
            return any(name.startswith("assets/minecraft/textures/") for name in names)
        return False

    def _打开(self):
        with self._lock:
            if self._jar is None and self.路径:
                try:
                    self._jar = zipfile.ZipFile(self.路径)
                    self._names = set(self._jar.namelist())
                except (OSError, zipfile.BadZipFile):
                    self._jar = None
                    self._names = None
                    self.路径 = ""
            return self._jar

    def _名单(self):
        if self._names is None:
            self._打开()
        return self._names or set()

    def 读条目(self, name):
        archive = self._打开()
        if archive is None:
            return None
        try:
            return archive.read(name)
        except (KeyError, OSError, zipfile.BadZipFile):
            return None

    def 有条目(self, name):
        return name in self._名单()

    def 列条目(self, prefix):
        return {name[len(prefix):] for name in self._名单()
                if name.startswith(prefix) and not name.endswith("/")}

    def 命名空间(self):
        """客户端 jar 里有 assets/<ns>/ 的命名空间（原版就是 minecraft，还有 realms）。"""
        found = set()
        for name in self._名单():
            if name.startswith("assets/") and name.count("/") >= 2:
                found.add(name.split("/")[1])
        return found

    def read(self, ns, rel):
        return self.读条目("assets/%s/%s" % (ns, rel))

    def has(self, ns, rel):
        return self.有条目("assets/%s/%s" % (ns, rel))

    def listed(self, ns, prefix):
        return self.列条目("assets/%s/%s" % (ns, prefix))

    def close(self):
        with self._lock:
            if self._jar is not None:
                try:
                    self._jar.close()
                except OSError:
                    pass
                self._jar = None
                self._names = None

    def 状态(self):
        return {"路径": self.路径, "版本": self.版本, "就绪": self._jar is not None}


# ==================== 模组显示名 ====================
# 物品列表的筛选片要写"萃纮"而不是"本模组"，名字从 mods.toml / fabric.mod.json 读

在jar里的元数据 = ("META-INF/mods.toml", "META-INF/neoforge.mods.toml", "fabric.mod.json")


def 读jar文本(path, 名字们=在jar里的元数据):
    """从 jar 里读几个小文件的原始字节；没有的就跳过。"""
    out = []
    try:
        with zipfile.ZipFile(path) as archive:
            for name in 名字们:
                try:
                    out.append((name, archive.read(name)))
                except KeyError:
                    continue
    except (OSError, zipfile.BadZipFile):
        return []
    return out


def 解析模组声明(文本们):
    """[(文件名, 字节)] -> {modId: 显示名}；mods.toml 和 fabric.mod.json 都认。"""
    出 = {}
    for name, raw in 文本们:
        if name.endswith(".json"):
            try:
                data = json.loads(raw.decode("utf-8-sig"))
            except ValueError:
                continue
            if isinstance(data, dict) and data.get("id"):
                出[str(data["id"]).strip()] = str(data.get("name") or "").strip()
            continue
        try:
            data = tomllib.loads(raw.decode("utf-8-sig", "replace"))
        except (ValueError, TypeError):
            continue
        for mod in data.get("mods") or []:
            if not isinstance(mod, dict):
                continue
            mid = str(mod.get("modId") or "").strip()
            if mid:
                出[mid] = str(mod.get("displayName") or "").strip()
    return 出


def _向上找gradle(路径):
    """从工作区往上最多 6 层找 gradle.properties：开发目录里的 mods.toml 还是模板。"""
    目录 = 路径 if os.path.isdir(路径) else os.path.dirname(路径)
    for _ in range(6):
        path = os.path.join(目录, "gradle.properties")
        if os.path.isfile(path):
            属性 = {}
            try:
                with open(path, encoding="utf-8-sig", errors="replace") as handle:
                    for line in handle:
                        line = line.strip()
                        if not line or line.startswith("#") or "=" not in line:
                            continue
                        键, _, 值 = line.partition("=")
                        属性[键.strip()] = 值.strip()
            except OSError:
                return {}
            return 属性
        上级 = os.path.dirname(目录)
        if 上级 == 目录:
            break
        目录 = 上级
    return {}


def 模组名表(jar="", 目录=""):
    """一个 jar / 开发目录里 {modId: 显示名}；${mod_name} 这种模板用 gradle.properties 补。"""
    if jar:
        文本们 = 读jar文本(jar)
    elif 目录:
        文本们 = []
        for name in 在jar里的元数据:
            path = os.path.join(目录, *name.split("/"))
            if not os.path.isfile(path):
                continue
            try:
                with open(path, "rb") as handle:
                    文本们.append((name, handle.read()))
            except OSError:
                pass
    else:
        return {}
    声明 = 解析模组声明(文本们)
    属性 = _向上找gradle(jar or 目录)
    mod_id = 属性.get("mod_id") or ""
    mod_name = 属性.get("mod_name") or ""
    出 = {}
    for mid, 标 in 声明.items():
        if mid.startswith("${"):
            if not mod_id:
                continue
            mid = mod_id
        if not 标 or "${" in 标:
            标 = mod_name if mid == mod_id and mod_name else mid
        出[mid] = 标
    if not 出 and mod_id:
        出[mod_id] = mod_name or mod_id
    return 出


class 模组资源:
    """游戏目录 mods/*.jar 里的 assets 与 data（贴图、语言表、物品标签）。

    只记"哪个 jar 里有哪个命名空间"，用到才开那个 jar 读条目；
    同时打开的句柄有上限，多了就关最久没用的，免得挡住玩家更新模组。
    """

    def __init__(self, 模组目录, 额外jar=None):
        self.目录 = (模组目录 or "").strip()
        # 玩家另外挑的 jar：不放在 .minecraft/mods 里的也能读
        self.额外 = []
        for path in (额外jar or []):
            path = str(path or "").strip()
            if path and os.path.isfile(path) and path not in self.额外:
                self.额外.append(path)
        # [(jar 路径, {assets 命名空间}, {data 命名空间})]
        self.路径表 = []
        self.就绪 = False
        self._open = OrderedDict()  # 路径 -> ZipFile，最多 MAX_OPEN_JARS 个
        self._lock = threading.RLock()

    @staticmethod
    def _数命名空间(path):
        assets = set()
        data = set()
        try:
            with zipfile.ZipFile(path) as archive:
                for entry in archive.namelist():
                    parts = entry.split("/")
                    if len(parts) < 3:
                        continue
                    if parts[0] == "assets":
                        assets.add(parts[1])
                    elif parts[0] == "data":
                        data.add(parts[1])
        except (OSError, zipfile.BadZipFile):
            return None
        return (assets, data)

    def _扫一遍(self):
        """第一次用到时统计每个 jar 的命名空间；之后只按结果挑 jar。"""
        with self._lock:
            if self.就绪:
                return
            self.就绪 = True
            候选 = []
            if self.目录 and os.path.isdir(self.目录):
                try:
                    names = sorted(os.listdir(self.目录))
                except OSError:
                    names = []
                for name in names:
                    if name.lower().endswith(".jar"):
                        候选.append(os.path.join(self.目录, name))
            for path in self.额外:
                if path not in 候选:
                    候选.append(path)
            for path in 候选:
                数过 = self._数命名空间(path)
                if not 数过:
                    continue
                assets, data = 数过
                if assets or data:
                    self.路径表.append((path, assets, data))

    def 命名空间(self):
        """assets 里的命名空间（决定物品表能列出哪些模组物品）。"""
        self._扫一遍()
        found = set()
        for _path, assets, _data in self.路径表:
            found |= assets
        return found

    def 命名空间名(self):
        """命名空间 -> 模组显示名：游戏目录 mods 里每个 jar 读一次 mods.toml。"""
        self._扫一遍()
        名 = {}
        for path, assets, _data in self.路径表:
            for ns, 标 in 模组名表(jar=path).items():
                if ns in assets and 标:
                    名.setdefault(ns, 标)
        return 名

    def _候选(self, kind, ns):
        self._扫一遍()
        out = []
        for path, assets, data in self.路径表:
            if ns in (assets if kind == "assets" else data):
                out.append(path)
        return out

    def _jar(self, path):
        with self._lock:
            archive = self._open.pop(path, None)
            if archive is not None:
                self._open[path] = archive
                return archive
        try:
            archive = zipfile.ZipFile(path)
        except (OSError, zipfile.BadZipFile):
            return None
        with self._lock:
            self._open[path] = archive
            while len(self._open) > MAX_OPEN_JARS:
                _, dropped = self._open.popitem(last=False)
                try:
                    dropped.close()
                except OSError:
                    pass
        return archive

    def _拆条目(self, name):
        parts = name.split("/")
        if len(parts) < 3 or parts[0] not in ("assets", "data"):
            return None, None
        return parts[0], parts[1]

    def 读条目(self, name):
        """按完整条目名读（assets/... 或 data/... 都行）。"""
        kind, ns = self._拆条目(name)
        if not ns:
            return None
        for path in self._候选(kind, ns):
            archive = self._jar(path)
            if archive is None:
                continue
            try:
                return archive.read(name)
            except KeyError:
                continue
            except (OSError, zipfile.BadZipFile):
                continue
        return None

    def 有条目(self, name):
        kind, ns = self._拆条目(name)
        if not ns:
            return False
        for path in self._候选(kind, ns):
            archive = self._jar(path)
            if archive is None:
                continue
            try:
                archive.getinfo(name)
                return True
            except KeyError:
                continue
            except (OSError, zipfile.BadZipFile):
                continue
        return False

    def 列条目(self, prefix):
        kind, ns = self._拆条目(prefix + "x")
        if not ns:
            return set()
        found = set()
        for path in self._候选(kind, ns):
            archive = self._jar(path)
            if archive is None:
                continue
            try:
                names = archive.namelist()
            except (OSError, zipfile.BadZipFile):
                continue
            for name in names:
                if name.startswith(prefix) and not name.endswith("/"):
                    found.add(name[len(prefix):])
        return found

    def read(self, ns, rel):
        return self.读条目("assets/%s/%s" % (ns, rel))

    def has(self, ns, rel):
        return self.有条目("assets/%s/%s" % (ns, rel))

    def listed(self, ns, prefix):
        return self.列条目("assets/%s/%s" % (ns, prefix))

    def close(self):
        with self._lock:
            for archive in self._open.values():
                try:
                    archive.close()
                except OSError:
                    pass
            self._open.clear()

    def 状态(self):
        self._扫一遍()
        return {"模组数": len(self.路径表), "已打开": len(self._open)}


class 资源来源:
    """四路来源按优先级合起来用：工作区 > 原版 jar > 原版索引 > 模组 jar。"""

    def __init__(self, 游戏目录="", 工作区目录="", 客户端jar="", 允许gradle兜底=True, 额外模组jar=None):
        self.游戏目录 = (游戏目录 or "").strip()
        self.工作区目录 = (工作区目录 or "").strip()
        self.原版jar = 原版jar(self.游戏目录, 客户端jar, 允许gradle兜底, self.工作区目录)
        self.原版索引 = 原版索引(self.游戏目录, self.原版jar.路径, 允许gradle兜底)
        self.模组 = 模组资源(self.根目录("mods") if self.游戏目录 else "",
                         额外模组jar)
        self.缓存 = 限量缓存()
        self.语言表 = {}
        self._ns_ok = {}
        self._lock = threading.RLock()

    # ==================== 读 ====================

    def 根目录(self, name):
        """游戏目录可能给的是某个版本文件夹（HMCL 版本隔离），往上找到带 assets/ 的那层。"""
        base = self.游戏目录
        for _step in range(4):
            if not base:
                break
            if os.path.isdir(os.path.join(base, "assets")):
                return os.path.join(base, name)
            parent = os.path.dirname(base)
            if parent == base:
                break
            base = parent
        return os.path.join(self.游戏目录, name)

    def read(self, ns, rel):
        """读 assets/<ns>/<rel> 的原始字节，没有返回 None。"""
        key = (ns, rel)
        cached = self.缓存.get(key)
        if cached is not None:
            return cached
        data = self._read_uncached(ns, rel)
        if data is not None:
            self.缓存.put(key, data)
        return data

    def _工作区文件(self, ns, rel, kind="assets"):
        if not self.工作区目录:
            return None
        return os.path.join(self.工作区目录, kind, ns, rel.replace("/", os.sep))

    def _read_uncached(self, ns, rel):
        # 1. 工作区自己的 assets
        path = self._工作区文件(ns, rel)
        if path and os.path.isfile(path):
            try:
                with open(path, "rb") as handle:
                    return handle.read()
            except OSError:
                pass
        # 2. 原版客户端 jar：贴图与模型
        data = self.原版jar.read(ns, rel)
        if data is not None:
            return data
        # 3. 原版索引：语言表与音效
        if self.原版索引.可用:
            data = self.原版索引.read("%s/%s" % (ns, rel))
            if data is not None:
                return data
        # 4. 模组 jar
        return self.模组.read(ns, rel)

    def exists(self, ns, rel):
        """只查存在性：每一路都走"查名字"，一张贴图都不解压。"""
        path = self._工作区文件(ns, rel)
        if path and os.path.isfile(path):
            return True
        if self.原版jar.has(ns, rel):
            return True
        if self.原版索引.可用 and self.原版索引.has("%s/%s" % (ns, rel)):
            return True
        return self.模组.has(ns, rel)

    # ==================== 列 ====================

    def listed(self, ns, prefix):
        found = set()
        if self.工作区目录:
            folder = os.path.join(self.工作区目录, "assets", ns, prefix.replace("/", os.sep))
            if os.path.isdir(folder):
                for base, _dirs, files in os.walk(folder):
                    for name in files:
                        full = os.path.join(base, name)
                        found.add(os.path.relpath(full, folder).replace(os.sep, "/"))
        found |= self.原版jar.listed(ns, prefix)
        if self.原版索引.可用:
            found |= self.原版索引.listed(ns, prefix)
        found |= self.模组.listed(ns, prefix)
        return found

    def namespaces(self):
        found = set(self.原版索引.namespaces()) if self.原版索引.可用 else set()
        if self.原版jar.路径:
            # 原版贴图与模型都在客户端 jar 里，索引只给语言表，所以这一路不能漏
            found |= self.原版jar.命名空间()
        if self.工作区目录:
            folder = os.path.join(self.工作区目录, "assets")
            if os.path.isdir(folder):
                for name in os.listdir(folder):
                    if os.path.isdir(os.path.join(folder, name)):
                        found.add(name)
        found |= self.模组.命名空间()
        found.discard("")
        # 只留真有模型 / 贴图 / 语言的命名空间，免得把 .gitignore 这种目录名当命名空间
        return sorted(name for name in found if self._像命名空间(name))

    def _像命名空间(self, ns):
        """只留真有模型 / 贴图 / 语言的命名空间：索引里还有 realms 这种纯数据包。"""
        if ns in self._ns_ok:
            return self._ns_ok[ns]
        ok = False
        if ns and "/" not in ns and "\\" not in ns:
            ok = (bool(self.listed(ns, "models/")) or bool(self.listed(ns, "lang/"))
                  or bool(self.listed(ns, "textures/")))
        self._ns_ok[ns] = ok
        return ok

    # ==================== 数据（标签等内容，data/ 下） ====================

    def 读数据(self, ns, rel):
        """读 data/<ns>/<rel>：物品标签这类内容，工作区优先。"""
        path = self._工作区文件(ns, rel, "data")
        if path and os.path.isfile(path):
            try:
                with open(path, "rb") as handle:
                    return handle.read()
            except OSError:
                pass
        name = "data/%s/%s" % (ns, rel)
        data = self.原版jar.读条目(name)
        if data is not None:
            return data
        return self.模组.读条目(name)

    def 列数据(self, ns, prefix):
        found = set()
        if self.工作区目录:
            folder = os.path.join(self.工作区目录, "data", ns, prefix.replace("/", os.sep))
            if os.path.isdir(folder):
                for base, _dirs, files in os.walk(folder):
                    for name in files:
                        full = os.path.join(base, name)
                        found.add(os.path.relpath(full, folder).replace(os.sep, "/"))
        found |= self.原版jar.列条目("data/%s/%s" % (ns, prefix))
        found |= self.模组.列条目("data/%s/%s" % (ns, prefix))
        return found

    # ==================== 语言 ====================

    def lang(self, ns):
        """该命名空间的中文名表；中文没有才退回英文，读不到返回空表。"""
        if ns in self.语言表:
            return self.语言表[ns]
        table = {}
        # 1.14 之前语言表是 .lang 文本，之后是 .json；客户端 jar 里通常只有 en_us，
        # 中文在 assets 索引（objects）里，所以两路都得试
        for name in ("zh_cn.json", "zh_cn.lang", "en_us.json", "en_us.lang"):
            raw = self.read(ns, "lang/" + name)
            if not raw:
                continue
            text = raw.decode("utf-8-sig", "replace")
            if name.endswith(".json"):
                try:
                    table = json.loads(text)
                except ValueError:
                    table = {}
            else:
                table = {}
                for line in text.splitlines():
                    if line.startswith("#") or "=" not in line:
                        continue
                    key, _, value = line.partition("=")
                    if key.strip():
                        table[key.strip()] = value.strip()
            if table:
                break
        self.语言表[ns] = table
        return table

    # ==================== 生命周期 ====================

    def close(self):
        """关掉所有 jar 句柄、清掉缓存；关两次也不炸。"""
        self.模组.close()
        self.原版jar.close()
        self.缓存.clear()
        self.语言表.clear()

    def 警告(self):
        out = []
        if not self.游戏目录:
            out.append("还没设置游戏目录，只能选工作区里的物品。")
            return out
        if not self.原版jar.路径:
            out.append("没找到客户端 jar：把 .minecraft 文件夹（或者里面那个版本 jar）拖进窗口，"
                       "编辑器会自己认出来。原版物品现在没有贴图。")
        elif self.原版jar.版本 and not self.原版jar.版本.startswith("1.20"):
            # 别的版本也认（配方目录单复数、result 写 id 还是 item 都按原文件来），
            # 只是太新的版本万一又改了格式，没适配到的那部分会读不全
            out.append("读到的原版 jar 是 %s 版本，按它自己的格式读写；"
                       "这个版本要是还有没适配的字段，会在下面 json 里原样留着。"
                       % self.原版jar.版本)
        if not self.原版索引.可用:
            out.append("没找到原版语言索引（assets\\indexes），原版物品会显示成英文 id："
                       "把整个 .minecraft 拖进窗口就能补上。")
        return out

    def 状态(self):
        return {"原版jar": self.原版jar.状态(), "索引": self.原版索引.状态(),
                "模组": self.模组.状态(), "缓存": self.缓存.状态()}
