#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""工作区：玩家手动选的一个文件夹，扫一次拿到里面的配方清单，之后按需读写单个文件。

三条规矩（"不频繁扫描、不内存泄漏"就落在这儿）：
1. 只有 新建工作区 / 玩家点刷新 / 保存后改自己那一条 这三种时候碰磁盘，没有轮询、
   没有文件监视线程，也没有后台定时任务；
2. 扫目录只留摘要（id、类型、产物、相对路径、大小、修改时间），配方 JSON 本体不进内存，
   点开哪一条才读哪一个文件，读完不攒着；
3. 遍历有上限（深度、文件数、单文件大小），碰上看不懂的文件跳过并计数，不抛异常。

认的目录形状（三种都行，玩家不用管自己选的是哪种）：
    <包根>/data/<ns>/recipes/**.json      数据包根
    <资源根>/data/<ns>/recipes/**.json    模组 resources 根（assets 与 data 并列）
    <data 根>/<ns>/recipes/**.json        直接选到 data 文件夹
"""
import json
import os
import threading
import time
import zipfile
SKIP_DIRS = {
    ".git", ".idea", ".vscode", ".gradle", ".venv", "venv", "__pycache__",
    "node_modules", "build", "dist", "out", "logs", "crash-reports",
}
MAX_FILES = 4000
MAX_DEPTH = 12
MAX_BYTES = 1024 * 1024
NAME_PATTERN = ("abcdefghijklmnopqrstuvwxyz0123456789_.-")
种类目录 = {
    "recipes": "recipe", "loot_tables": "loot",
    "recipe": "recipe", "loot_table": "loot",
}
目录种类 = {"recipe": "recipes", "loot": "loot_tables"}
单数目录 = {"recipe": "recipe", "loot": "loot_table"}
class 工作区错误(Exception):
    """工作区操作失败：status 是返回给前端的码，message 直接给玩家看。

    extra 会被塞进返回的 JSON（比如 409 时的 exists / rel，前端靠它弹"覆盖还是加数字"）。
    """
    def __init__(self, status, message, **extra):
        super().__init__(message)
        self.status = status
        self.message = message
        self.extra = extra
def _可能是命名空间(name):
    return bool(name) and all(ch in NAME_PATTERN for ch in name)
def 推测资源根(root):
    """玩家可能直接选模组项目根目录（有 build.gradle 那层）或者 src，
    这里帮着往下找真正装 data / assets 的那层；找不到就原样返回。"""
    root = os.path.normpath(os.path.abspath(root))
    if not os.path.isdir(root):
        return root
    def 像资源根(path):
        """resources 根：有 assets，或者 data/<命名空间>/recipes（loot_tables）。"""
        if os.path.isdir(os.path.join(path, "assets")):
            return True
        data = os.path.join(path, "data")
        if not os.path.isdir(data):
            return False
        try:
            for entry in os.scandir(data):
                if not entry.is_dir(follow_symlinks=False):
                    continue
                if (os.path.isdir(os.path.join(entry.path, "recipes"))
                        or os.path.isdir(os.path.join(entry.path, "loot_tables"))
                        or os.path.isdir(os.path.join(entry.path, "recipe"))
                        or os.path.isdir(os.path.join(entry.path, "loot_table"))):
                    return True
        except OSError:
            return False
        return False
    path = os.path.join(root, "src", "main", "resources")
    if os.path.isdir(path):
        return os.path.normpath(path)
    if 像资源根(root):
        return root
    stack = [(root, 0)]
    while stack:
        folder, depth = stack.pop()
        if depth > 3:
            continue
        try:
            entries = list(os.scandir(folder))
        except OSError:
            continue
        for entry in entries:
            try:
                if not entry.is_dir(follow_symlinks=False):
                    continue
            except OSError:
                continue
            if entry.name in SKIP_DIRS:
                continue
            if entry.name == "resources" and 像资源根(entry.path):
                return os.path.normpath(entry.path)
            stack.append((entry.path, depth + 1))
    return root
class 工作区:
    """一个选中的文件夹（或模组 jar）+ 它的一次扫描摘要。"""
    def __init__(self, root):
        root = os.path.normpath(os.path.abspath(str(root or "")))
        self.是jar = os.path.isfile(root) and root.lower().endswith((".jar", ".zip"))
        if self.是jar:
            try:
                with zipfile.ZipFile(root) as archive:
                    archive.namelist()
            except (OSError, zipfile.BadZipFile):
                raise 工作区错误(400, "这个 jar 打不开：%s" % root)
        else:
            root = 推测资源根(root)
            if not os.path.isdir(root):
                raise 工作区错误(400, "这个文件夹不存在：%s" % root)
        self.root = root
        self.清单 = []
        self.文件数 = 0
        self.跳过数 = 0
        self.截断 = False
        self.扫描时刻 = 0.0
        self.扫描用时 = 0.0
        self.目录名 = dict(目录种类)
        self._边界缓存 = None
        self._数据根缓存 = None
        self._jar句柄 = None       # jar 工作区：一直开着一个句柄，别每读一条都重解一遍中央目录
        self._jar名单 = None
        self._jar锁 = threading.Lock()
    def _认目录(self, rel):
        """看这条 rel 用的是单数还是复数目录，记下来给保存用。"""
        parts = rel.split("/")
        if parts and parts[0] == "data":
            parts = parts[1:]
        if len(parts) < 3:
            return
        种类 = 种类目录.get(parts[1])
        if not 种类:
            return
        if parts[1] in ("recipe", "loot_table"):
            self.目录名[种类] = parts[1]
    def _数据根(self):
        """data 目录（没有 data 就用 root 自己）。算一次记住：反查建索引时每条都要用，
        每次都去 isdir 一下，几千条下来光 stat 就要一两秒。"""
        if self._数据根缓存 is None:
            if self.是jar:
                self._数据根缓存 = self.root
            else:
                data = os.path.join(self.root, "data")
                self._数据根缓存 = data if os.path.isdir(data) else self.root
        return self._数据根缓存
    def 扫描(self):
        """遍历一次，重建清单；重复调用等于玩家点了刷新。"""
        start = time.time()
        self._数据根缓存 = None     # data/ 可能是刚建出来的（第一次保存之后），别用旧的
        self._边界缓存 = None
        if self.是jar:
            self._扫jar()
        else:
            self._扫目录()
        self.扫描时刻 = time.time()
        self.扫描用时 = time.time() - start
        return self.状态()
    def _扫jar(self):
        """jar 里的配方：条目路径按 data/<ns>/recipes/... 认，只读，不写盘。"""
        found = []
        skipped = 0
        truncated = False
        try:
            archive = zipfile.ZipFile(self.root)
        except (OSError, zipfile.BadZipFile):
            self.清单 = []
            self.文件数 = 0
            self.跳过数 = 1
            self.截断 = False
            return
        with archive:
            for name in archive.namelist():
                if not name.lower().endswith(".json"):
                    continue
                if not name.startswith("data/"):
                    continue
                if not self._种类(name):
                    continue
                if len(found) >= MAX_FILES:
                    truncated = True
                    break
                info = archive.getinfo(name)
                if info.file_size > MAX_BYTES:
                    skipped += 1
                    continue
                try:
                    data = json.loads(archive.read(name).decode("utf-8-sig"))
                except (ValueError, UnicodeDecodeError, OSError):
                    skipped += 1
                    continue
                if not isinstance(data, dict):
                    skipped += 1
                    continue
                ids = self._拆分(name)
                if ids is None:
                    skipped += 1
                    continue
                self._认目录(name)
                summary = 工作区.概括(ids[0], ids[1], data, ids[2])
                summary["rel"] = name
                summary["size"] = info.file_size
                try:
                    summary["mtime"] = int(time.mktime(info.date_time + (0, 0, -1)))
                except (OverflowError, ValueError):
                    summary["mtime"] = 0
                found.append(summary)
        found.sort(key=lambda entry: (entry["ns"] != "cuihom", entry["id"]))
        self.清单 = found
        self.文件数 = len(found)
        self.跳过数 = skipped
        self.截断 = truncated
    def _扫目录(self):
        base = self._数据根()
        found = []
        files = 0
        skipped = 0
        truncated = False
        stack = [(base, 0)]
        while stack:
            folder, depth = stack.pop()
            try:
                entries = list(os.scandir(folder))
            except OSError:
                skipped += 1
                continue
            for entry in entries:
                try:
                    if entry.is_dir(follow_symlinks=False):
                        if depth >= MAX_DEPTH or entry.name.lower() in SKIP_DIRS:
                            continue
                        stack.append((entry.path, depth + 1))
                        continue
                    if not entry.name.lower().endswith(".json"):
                        continue
                except OSError:
                    skipped += 1
                    continue
                rel = os.path.relpath(entry.path, base).replace(os.sep, "/")
                if not self._种类(rel):
                    continue
                self._认目录(rel)
                if files >= MAX_FILES:
                    truncated = True
                    break
                files += 1
                summary = self._摘要(entry.path, rel)
                if summary is None:
                    skipped += 1
                    continue
                found.append(summary)
            if truncated:
                break
        found.sort(key=lambda entry: (entry["ns"] != "cuihom", entry["id"]))
        self.清单 = found
        self.文件数 = len(found)
        self.跳过数 = skipped
        self.截断 = truncated
    def rel带data(self):
        """清单里的 rel 是不是以 data/ 开头（jar 是，直接选 data 文件夹的不是）。"""
        if self.清单:
            return str(self.清单[0].get("rel") or "").startswith("data/")
        return bool(self.是jar)
    def 状态(self):
        配方 = [item for item in self.清单 if item.get("kind") != "loot"]
        战利品 = [item for item in self.清单 if item.get("kind") == "loot"]
        return {
            "root": self.root,
            "base": self._数据根(),
            "jar": self.是jar,
            "recipes": 配方,
            "loot": 战利品,
            "count": len(配方),
            "loot_count": len(战利品),
            "skipped": self.跳过数,
            "truncated": self.截断,
            "scanned_at": self.扫描时刻,
            "elapsed_ms": int(self.扫描用时 * 1000),
        }
    @staticmethod
    def _种类(rel):
        """相对路径属于哪种 json：只认 data/<ns>/recipes 和 data/<ns>/loot_tables。

        注意别用“路径里含 recipes 就算”：模组里 data/<ns>/advancements/recipes/... 是
        “解锁配方”的进度文件，不是配方，混进配方库会读成一个没法画的怪东西。
        """
        parts = rel.split("/")
        if parts and parts[0] == "data":
            parts = parts[1:]
        if len(parts) < 3:
            return ""
        return 种类目录.get(parts[1], "")
    @staticmethod
    def _拆分(rel):
        """相对路径 -> (命名空间, 名字, 种类)；不是认识的路径就返回 None。"""
        parts = rel.split("/")
        if parts and parts[0] == "data":
            parts = parts[1:]
        种类 = 工作区._种类(rel)
        if not 种类 or len(parts) < 3:
            return None
        ns = parts[0]
        name = "/".join(parts[2:])
        if not _可能是命名空间(ns) or not name.endswith(".json") or len(name) <= 5:
            return None
        return ns, name[:-5], 种类
    def _摘要(self, full, rel):
        """读一个配方文件，压成列表要用的摘要；读不动就返回 None。"""
        ids = self._拆分(rel)
        if ids is None:
            return None
        try:
            stat = os.stat(full)
            if stat.st_size > MAX_BYTES:
                return None
            with open(full, encoding="utf-8-sig") as handle:
                data = json.load(handle)
        except (OSError, ValueError):
            return None
        if not isinstance(data, dict):
            return None
        summary = 工作区.概括(ids[0], ids[1], data, ids[2])
        summary["rel"] = rel
        summary["size"] = stat.st_size
        summary["mtime"] = int(stat.st_mtime)
        return summary
    def 读(self, rel):
        """读一条配方的完整 JSON（只在点开时调用）。"""
        rel = str(rel or "").replace("\\", "/").strip("/")
        if self.是jar:
            data = self._读jar(rel)
        else:
            full = self._路径(rel)
            if not os.path.isfile(full):
                raise 工作区错误(404, "这个配方文件不在了：%s" % rel)
            try:
                with open(full, encoding="utf-8-sig") as handle:
                    data = json.load(handle)
            except OSError as error:
                raise 工作区错误(500, "读不动这个文件：%s" % error)
            except ValueError as error:
                raise 工作区错误(400, "JSON 格式不对：%s" % error)
        if not isinstance(data, dict):
            raise 工作区错误(400, "这个文件不是一条配方")
        ids = self._拆分(rel)
        return {
            "rel": rel,
            "id": "%s:%s" % (ids[0], ids[1]) if ids else "",
            "kind": ids[2] if ids else "recipe",
            "json": data,
        }
    def _打开jar(self):
        """拿到这个 jar 的句柄（开一次记住）。

        以前每读一条都 `zipfile.ZipFile(root)`：开一次要把中央目录整个解析一遍，
        上百兆的模组 jar 一次两三百毫秒，点一条配方看预览就明显卡。
        """
        with self._jar锁:
            if self._jar句柄 is None:
                try:
                    self._jar句柄 = zipfile.ZipFile(self.root)
                    self._jar名单 = set(self._jar句柄.namelist())
                except (OSError, zipfile.BadZipFile) as error:
                    self._jar句柄 = None
                    self._jar名单 = None
                    raise 工作区错误(500, "读不动这个 jar：%s" % error)
            return self._jar句柄, (self._jar名单 or set())
    def 关闭(self):
        """放掉 jar 句柄（换工作区 / 退出时调）：不然玩家在资源管理器里删不掉这个 jar。"""
        with getattr(self, "_jar锁", threading.Lock()):
            句柄 = getattr(self, "_jar句柄", None)
            self._jar句柄 = None
            self._jar名单 = None
        if 句柄 is not None:
            try:
                句柄.close()
            except OSError:
                pass
    def _读jar(self, rel):
        if not self.是jar:
            return {}
        try:
            archive, 名单 = self._打开jar()
            if rel not in 名单:
                raise 工作区错误(404, "这个配方文件不在了：%s" % rel)
            raw = archive.read(rel)
        except (OSError, zipfile.BadZipFile) as error:
            raise 工作区错误(500, "读不动这个 jar：%s" % error)
        try:
            return json.loads(raw.decode("utf-8-sig"))
        except (ValueError, UnicodeDecodeError) as error:
            raise 工作区错误(400, "JSON 格式不对：%s" % error)
    def 批量读(self, rel们, 线程数=None):
        """一次读一整批（建反查索引时用）。

        为什么不能一条一条 读()：jar 工作区每读一条都要重新打开一次 jar、重读一遍中央
        目录，一两千条配方光这个就要几十秒（实测 100 条 2.1 秒，而共用一个句柄只要
        0.03 秒）。这里每个线程自己开一个句柄、按片读，解 json 和 zlib 都不占 GIL，
        物品再多也快得下来。读不动的条目给 None，不影响别的。
        """
        rel们 = [str(rel or "").replace("\\", "/").strip("/") for rel in (rel们 or [])]
        rel们 = [rel for rel in rel们 if rel]
        出 = {}
        if not rel们:
            return 出
        if 线程数 is None:
            线程数 = min(8, max(2, os.cpu_count() or 4))
        线程数 = max(1, min(int(线程数), len(rel们)))
        if 线程数 <= 1 or len(rel们) < 16:
            for rel in rel们:
                出[rel] = self._批量读一条(rel, None)
            return 出
        分片 = [[] for _ in range(线程数)]
        for 号, rel in enumerate(rel们):
            分片[号 % 线程数].append(rel)
        名单 = self._全名单() if self.是jar else None
        def 干(片):
            if self.是jar:
                try:
                    archive = zipfile.ZipFile(self.root)
                except (OSError, zipfile.BadZipFile):
                    return
                with archive:
                    for rel in 片:
                        出[rel] = self._批量读一条(rel, archive, 名单)
                return
            for rel in 片:
                出[rel] = self._批量读一条(rel, None)
        线们 = [threading.Thread(target=干, args=(片,), daemon=True) for 片 in 分片]
        for 线 in 线们:
            线.start()
        for 线 in 线们:
            线.join()
        return 出
    def _全名单(self):
        """jar 里全部条目名：批量读时用它挡掉不存在的条目（免得每条都抛 KeyError）。"""
        try:
            with zipfile.ZipFile(self.root) as archive:
                return set(archive.namelist())
        except (OSError, zipfile.BadZipFile):
            return set()
    def _批量读一条(self, rel, archive=None, 名单=None):
        """批量读里的一条：给了解压好的句柄就直接用，出错给 None。"""
        try:
            if self.是jar:
                if 名单 is not None and rel not in 名单:
                    return None
                if archive is None:
                    with zipfile.ZipFile(self.root) as 临时:
                        raw = 临时.read(rel)
                else:
                    raw = archive.read(rel)
                data = json.loads(raw.decode("utf-8-sig"))
                return data if isinstance(data, dict) else None
            return self.读(rel)["json"]
        except (OSError, KeyError, ValueError, UnicodeDecodeError,
                zipfile.BadZipFile, 工作区错误):
            return None
    def 保存(self, payload, overwrite=False, auto_suffix=False):
        """写一条配方或战利品表；rel 为空就按 ns/folder/name 新建一个。"""
        if self.是jar:
            raise 工作区错误(400, "jar 里的东西是只读的：要用「保存到…」另存到文件夹里")
        raw = payload.get("json")
        if not isinstance(raw, dict):
            raise 工作区错误(400, "内容不是 JSON 对象")
        种类 = str(payload.get("kind") or "recipe")
        if 种类 not in 目录种类:
            种类 = "recipe"
        rel = str(payload.get("rel") or "").replace("\\", "/").strip("/")
        if rel:
            rel = self._检查相对路径(rel)
        else:
            rel = self._新路径(payload, 种类)
        full = self._路径(rel, 严格=True)
        if os.path.exists(full) and not overwrite:
            if auto_suffix:
                rel = self._往后编号(rel)
                full = self._路径(rel, 严格=True)
            else:
                raise 工作区错误(409, "文件已存在：%s" % rel,
                                 exists=True, rel=rel, kind=种类)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        temp = full + ".tmp"
        with open(temp, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(raw, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(temp, full)
        self._更新一条(rel, full, raw)
        ids = self._拆分(rel)
        return {"ok": True, "rel": rel, "id": "%s:%s" % (ids[0], ids[1]) if ids else "",
                "kind": ids[2] if ids else "recipe"}
    def _检查进度路径(self, rel):
        rel = str(rel or "").replace("\\", "/").strip("/")
        if not rel.endswith(".json"):
            raise 工作区错误(400, "只能写 .json 文件")
        parts = rel.split("/")
        if parts and parts[0] == "data":
            parts = parts[1:]
        if len(parts) < 4 or parts[1] != "advancements" or parts[2] != "recipes":
            raise 工作区错误(400, "解锁进度要放在 data/<命名空间>/advancements/recipes/ 下面")
        if not _可能是命名空间(parts[0]):
            raise 工作区错误(400, "命名空间不合法")
        for 段 in parts[3:-1]:
            if not _可能是命名空间(段):
                raise 工作区错误(400, "子目录只能用 小写字母、数字、下划线、点、减号")
        if not _可能是命名空间(parts[-1][:-5]):
            raise 工作区错误(400, "文件名只能用 小写字母、数字、下划线、点、减号")
        return rel
    def _归一到数据根(self, rel):
        """rel 统一成"相对 data 根"的写法。

        jar 工作区里的 rel 带 data/ 前缀，从 data 文件夹扫出来的不带；前端按工作区给的形式
        发过来，这里统一一下，免得拼出 data/data/… 这种双层路径。
        """
        rel = str(rel or "").replace("\\", "/").strip("/")
        if rel.startswith("data/") and os.path.basename(self._数据根()).lower() == "data":
            return rel[len("data/"):]
        return rel
    def 读进度(self, rel):
        """读一条解锁进度；文件不在返回 None。"""
        if self.是jar:
            try:
                return self._读jar(self._检查进度路径(rel))
            except 工作区错误:
                return None
        try:
            full = self._路径(self._检查进度路径(self._归一到数据根(rel)))
        except 工作区错误:
            return None
        if not os.path.isfile(full):
            return None
        try:
            with open(full, encoding="utf-8-sig") as handle:
                return json.load(handle)
        except (OSError, ValueError):
            return None
    def 保存进度(self, rel, data, overwrite=False):
        """写一条解锁进度（data/<ns>/advancements/recipes/...）；只碰这个目录。"""
        if self.是jar:
            raise 工作区错误(400, "jar 里的东西是只读的：先「保存到…」另存到文件夹里")
        if not isinstance(data, dict):
            raise 工作区错误(400, "内容不是 JSON 对象")
        rel = self._检查进度路径(self._归一到数据根(rel))
        full = self._路径(rel, 严格=True)
        if os.path.exists(full) and not overwrite:
            raise 工作区错误(409, "解锁进度文件已存在：%s" % rel, exists=True, rel=rel)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        temp = full + ".tmp"
        with open(temp, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(temp, full)
        return {"ok": True, "rel": rel}
    def 删除(self, rel):
        """删掉一个已经存在的配方 / 战利品表文件（只删这个 .json，目录和别的文件不碰）。"""
        if self.是jar:
            raise 工作区错误(400, "jar 里的东西是只读的，删不了")
        rel = self._检查相对路径(str(rel or "").replace("\\", "/").strip("/"))
        full = self._路径(rel, 严格=True)
        if not os.path.isfile(full):
            raise 工作区错误(404, "这个文件不在了：%s" % rel)
        try:
            os.remove(full)
        except OSError as error:
            raise 工作区错误(500, "删不掉这个文件：%s" % error)
        self.清单 = [item for item in self.清单 if item["rel"] != rel]
        self.文件数 = len(self.清单)
        return {"ok": True, "rel": rel}
    def _更新一条(self, rel, full, data):
        ids = self._拆分(rel)
        if ids is None:
            return
        summary = 工作区.概括(ids[0], ids[1], data, ids[2])
        summary["rel"] = rel
        try:
            stat = os.stat(full)
            summary["size"] = stat.st_size
            summary["mtime"] = int(stat.st_mtime)
        except OSError:
            summary["size"] = 0
            summary["mtime"] = int(time.time())
        for index, item in enumerate(self.清单):
            if item["rel"] == rel:
                self.清单[index] = summary
                return
        self.清单.append(summary)
        self.清单.sort(key=lambda entry: (entry["ns"] != "cuihom", entry["id"]))
        self.文件数 = len(self.清单)
    def _边界(self):
        """数据根 / 工作区根的 realpath，算一次记住。

        Windows 上 realpath -> GetFinalPathNameByHandle 很贵（一次几百微秒），
        反查建索引时每条配方都要查一次路径，不缓存的话光这个就两秒多。
        """
        if self._边界缓存 is None:
            self._边界缓存 = (os.path.realpath(self._数据根()), os.path.realpath(self.root))
        return self._边界缓存
    def _路径(self, rel, 严格=None):
        """相对路径 -> 绝对路径，并在需要时保证没跑出工作区。

        相对路径一律按"数据根"算：清单里的 rel 就是这么来的，读写必须同一套基准。
        只有 rel 里带 ".."（或者调用方要求 严格=True，比如写盘、删除）才跑 realpath 比对；
        扫描出来的 rel 都是自己拼的、拼不出越界，没必要每条都去解一次真实路径。
        """
        rel = str(rel or "").replace("\\", "/")
        base = self._数据根()
        full = os.path.normpath(os.path.join(base, rel.replace("/", os.sep)))
        if 严格 is None:
            严格 = ".." in rel.split("/")
        if 严格:
            real_full = os.path.realpath(full)
            for boundary in self._边界():
                if real_full != boundary and not real_full.startswith(boundary + os.sep):
                    raise 工作区错误(400, "路径跑到工作区外面了：%s" % rel)
        return full
    def _检查相对路径(self, rel):
        if not rel.endswith(".json"):
            raise 工作区错误(400, "只能写 .json 文件")
        if not 工作区._种类(rel):
            raise 工作区错误(400, "只能写 data/<命名空间>/recipes 或 loot_tables 目录下面的文件")
        if self._拆分(rel) is None:
            raise 工作区错误(400, "路径不像配方或战利品表：%s" % rel)
        self._路径(rel, 严格=True)  # 顺便做越界检查
        return rel
    def _新路径(self, payload, 种类="recipe"):
        ns = str(payload.get("ns") or "cuihom").strip()
        folder = str(payload.get("folder") or "").replace("\\", "/").strip("/")
        name = str(payload.get("name") or "").strip()
        if not _可能是命名空间(ns):
            raise 工作区错误(400, "命名空间不合法")
        if not _可能是命名空间(name):
            raise 工作区错误(400, "文件名只能用 小写字母、数字、下划线、点、减号")
        segments = [part for part in folder.split("/") if part]
        for part in segments:
            if not _可能是命名空间(part):
                raise 工作区错误(400, "子目录只能用 小写字母、数字、下划线、点、减号")
        base = self._数据根()
        parts = [base]
        if os.path.basename(base) != "data":
            parts.append("data")
        parts.extend([ns, self.目录名.get(种类, 目录种类.get(种类, "recipes"))])
        parts.extend(part for part in folder.split("/") if part)
        parts.append(name + ".json")
        full = os.path.normpath(os.path.join(*parts))
        rel = os.path.relpath(full, base).replace(os.sep, "/")
        return self._检查相对路径(rel)
    def _往后编号(self, rel):
        base = rel[:-5]
        index = 1
        while index < 1000:
            candidate = "%s%d.json" % (base, index)
            if not os.path.exists(self._路径(candidate)):
                return candidate
            index += 1
        raise 工作区错误(409, "同名文件太多了，换个名字")
    @staticmethod
    def 概括(ns, name, data, kind="recipe"):
        """JSON -> 列表用的摘要；战利品表走另一套，别混着算。"""
        if kind == "loot":
            return 工作区.概括战利品(ns, name, data)
        recipe_type = data.get("type") or ""
        result = ""
        result_item = ""
        if recipe_type == "cuihom:repair":
            目标 = 工作区._目标物品(data.get("target"))
            材料 = data.get("materials")
            材料数 = len(材料) if isinstance(材料, list) else 0
            return {
                "src": "project",
                "kind": "recipe",
                "ns": ns,
                "name": name,
                "id": "%s:%s" % (ns, name),
                "type": recipe_type,
                "result": "%s · %d 种材料" % (目标 or "?", 材料数),
                "result_item": 目标,
                "formula": "",
            }
        outputs = data.get("results")
        if isinstance(outputs, list) and outputs:
            first = outputs[0] if isinstance(outputs[0], dict) else {}
            result_item = first.get("item") or first.get("id") or ""
            result_item = result_item if isinstance(result_item, str) else ""
            result = first.get("item") or first.get("id") or "?"
            if len(outputs) > 1:
                result += " 等%d项" % len(outputs)
        else:
            first = data.get("result")
            if isinstance(first, dict):
                result_item = first.get("item") or first.get("id") or ""
                result_item = result_item if isinstance(result_item, str) else ""
                result = first.get("item") or first.get("id") or "?"
            elif isinstance(first, str):
                result_item = first
                result = first
        formula = data.get("formula")
        return {
            "src": "project",
            "kind": "recipe",
            "ns": ns,
            "name": name,
            "id": "%s:%s" % (ns, name),
            "type": recipe_type,
            "result": result,
            "result_item": result_item,
            "formula": formula if isinstance(formula, str) else "",
        }
    @staticmethod
    def _目标物品(value):
        """修理台配方的 target 可能是字符串、对象或数组，取出第一个物品 id（标签返回空）。"""
        if isinstance(value, str):
            return "" if value.startswith("#") else value
        if isinstance(value, dict):
            item = value.get("item") or value.get("id") or ""
            return item if isinstance(item, str) else ""
        if isinstance(value, list):
            for each in value:
                got = 工作区._目标物品(each)
                if got:
                    return got
        return ""
    @staticmethod
    def 概括战利品(ns, name, data):
        """战利品表 -> 摘要：几条池子、几条掉落、代表物品（列表里要显示图标）。"""
        pools = data.get("pools")
        pools = pools if isinstance(pools, list) else []
        条目 = 0
        物品 = []
        图标物品 = []
        def 收代表(entries):
            for entry in entries or []:
                if not isinstance(entry, dict):
                    continue
                名字 = entry.get("name") or entry.get("value") or ""
                if isinstance(名字, str) and 名字 and len(图标物品) < 3:
                    图标物品.append(名字)
                子 = entry.get("children")
                if isinstance(子, list):
                    收代表(子)
        for pool in pools:
            if not isinstance(pool, dict):
                continue
            for entry in pool.get("entries") or []:
                if not isinstance(entry, dict):
                    continue
                条目 += 1
                名字 = entry.get("name") or entry.get("value") or ""
                if isinstance(名字, str) and 名字 and len(物品) < 3:
                    物品.append(名字)
            收代表(pool.get("entries"))
        代表 = ""
        for 名字 in 物品:
            if ":" in 名字:
                代表 = 名字
                break
        图标 = ""
        for 名字 in 图标物品:
            if ":" in 名字:
                图标 = 名字
                break
        return {
            "src": "project",
            "kind": "loot",
            "ns": ns,
            "name": name,
            "id": "%s:%s" % (ns, name),
            "type": str(data.get("type") or ""),
            "result": "%d 池 · %d 条" % (len(pools), 条目),
            "result_item": 代表,
            "icon_item": 图标 or 代表,
            "pools": len(pools),
            "entries": 条目,
            "formula": "",
        }
