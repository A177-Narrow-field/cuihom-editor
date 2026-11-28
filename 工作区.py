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
import time

# 这些目录一定不是配方，进去只是浪费时间；build/dist 是给开发仓库用的
SKIP_DIRS = {
    ".git", ".idea", ".vscode", ".gradle", ".venv", "venv", "__pycache__",
    "node_modules", "build", "dist", "out", "logs", "crash-reports",
}
# 扫描上限：正常数据包几十上百条，到四千条说明选错文件夹了，直接截断
MAX_FILES = 4000
MAX_DEPTH = 12
MAX_BYTES = 1024 * 1024
# 配方 id 的命名空间部分允许的字符，和原版资源路径规则一致
NAME_PATTERN = ("abcdefghijklmnopqrstuvwxyz0123456789_.-")


class 工作区错误(Exception):
    """工作区操作失败：status 是返回给前端的码，message 直接给玩家看。"""

    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def _可能是命名空间(name):
    return bool(name) and all(ch in NAME_PATTERN for ch in name)


class 工作区:
    """一个选中的文件夹 + 它的一次扫描摘要。"""

    def __init__(self, root):
        root = os.path.normpath(os.path.abspath(root))
        if not os.path.isdir(root):
            raise 工作区错误(400, "这个文件夹不存在：%s" % root)
        self.root = root
        self.清单 = []
        self.文件数 = 0
        self.跳过数 = 0
        self.截断 = False
        self.扫描时刻 = 0.0
        self.扫描用时 = 0.0

    # ==================== 扫描 ====================

    # 找到真正装配方的那一层：有 data 就用 data，没有就把自己当 data
    def _数据根(self):
        data = os.path.join(self.root, "data")
        if os.path.isdir(data):
            return data
        return self.root

    def 扫描(self):
        """遍历一次，重建清单；重复调用等于玩家点了刷新。"""
        start = time.time()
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
                # 只认 .../recipes/... 下面的 json：数据包里其它 json（标签、战利品表）不是配方
                rel = os.path.relpath(entry.path, base).replace(os.sep, "/")
                if not self._在配方目录下(rel):
                    continue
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
        self.扫描时刻 = time.time()
        self.扫描用时 = time.time() - start
        return self.状态()

    def 状态(self):
        return {
            "root": self.root,
            "base": self._数据根(),
            "recipes": self.清单,
            "count": self.文件数,
            "skipped": self.跳过数,
            "truncated": self.截断,
            "scanned_at": self.扫描时刻,
            "elapsed_ms": int(self.扫描用时 * 1000),
        }

    @staticmethod
    def _在配方目录下(rel):
        parts = rel.split("/")
        return "recipes" in parts[:-1]

    @staticmethod
    def _拆分(rel):
        """相对路径 -> (命名空间, 配方名)；不是配方路径就返回 None。"""
        parts = rel.split("/")
        if parts and parts[0] == "data":
            parts = parts[1:]
        if len(parts) < 3 or "recipes" not in parts[:-1]:
            return None
        index = parts.index("recipes")
        ns = parts[0]
        name = "/".join(parts[index + 1:])
        if not _可能是命名空间(ns) or not name.endswith(".json") or len(name) <= 5:
            return None
        return ns, name[:-5]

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
        summary = 工作区.概括(ids[0], ids[1], data)
        summary["rel"] = rel
        summary["size"] = stat.st_size
        summary["mtime"] = int(stat.st_mtime)
        return summary

    # ==================== 读写 ====================

    def 读(self, rel):
        """读一条配方的完整 JSON（只在点开时调用）。"""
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
            "id": "%s:%s" % ids if ids else "",
            "json": data,
        }

    def 保存(self, payload, overwrite=False, auto_suffix=False):
        """写一条配方；rel 为空就按 ns/folder/name 新建一个。"""
        raw = payload.get("json")
        if not isinstance(raw, dict):
            raise 工作区错误(400, "配方内容不是 JSON 对象")
        rel = str(payload.get("rel") or "").replace("\\", "/").strip("/")
        if rel:
            rel = self._检查相对路径(rel)
        else:
            rel = self._新路径(payload)

        full = self._路径(rel)
        if os.path.exists(full) and not overwrite:
            if auto_suffix:
                rel = self._往后编号(rel)
                full = self._路径(rel)
            else:
                raise 工作区错误(409, "文件已存在：%s" % rel)

        os.makedirs(os.path.dirname(full), exist_ok=True)
        # 原子写：先写同目录临时文件再换名，写一半崩掉也不会留下半个配方
        temp = full + ".tmp"
        with open(temp, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(raw, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(temp, full)

        # 只更新这一条，不重扫整个工作区
        self._更新一条(rel, full, raw)
        ids = self._拆分(rel)
        return {"ok": True, "rel": rel, "id": "%s:%s" % ids if ids else ""}

    def _更新一条(self, rel, full, data):
        ids = self._拆分(rel)
        if ids is None:
            return
        summary = 工作区.概括(ids[0], ids[1], data)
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

    # ==================== 路径安全 ====================

    def _路径(self, rel):
        """相对路径 -> 绝对路径，并保证没跑出工作区（挡 ../ 和符号链接）。

        相对路径一律按"数据根"算：清单里的 rel 就是这么来的，读写必须同一套基准。
        """
        base = self._数据根()
        full = os.path.normpath(os.path.join(base, rel.replace("/", os.sep)))
        # realpath 再比一次：符号链接指到外面也算越界
        real_full = os.path.realpath(full)
        for boundary in (os.path.realpath(base), os.path.realpath(self.root)):
            if real_full != boundary and not real_full.startswith(boundary + os.sep):
                raise 工作区错误(400, "路径跑到工作区外面了：%s" % rel)
        return full

    def _检查相对路径(self, rel):
        if not rel.endswith(".json"):
            raise 工作区错误(400, "只能写 .json 文件")
        parts = rel.split("/")
        if parts and parts[0] == "data":
            parts = parts[1:]
        if "recipes" not in parts:
            raise 工作区错误(400, "只能写 recipes 目录下面的文件")
        if self._拆分(rel) is None:
            raise 工作区错误(400, "路径不像一条配方：%s" % rel)
        self._路径(rel)  # 顺便做越界检查
        return rel

    def _新路径(self, payload):
        ns = str(payload.get("ns") or "cuihom").strip()
        folder = str(payload.get("folder") or "").replace("\\", "/").strip("/")
        name = str(payload.get("name") or "").strip()
        if not _可能是命名空间(ns):
            raise 工作区错误(400, "命名空间不合法")
        if not _可能是命名空间(name):
            raise 工作区错误(400, "文件名只能用 小写字母、数字、下划线、点、减号")
        # 子目录也走资源路径规则：Minecraft 认不了中文目录，建了也白建
        segments = [part for part in folder.split("/") if part]
        for part in segments:
            if not _可能是命名空间(part):
                raise 工作区错误(400, "子目录只能用 小写字母、数字、下划线、点、减号")
        # 工作区根可能是 data 根，也可能还带着 data 这一层，按扫描时用的那层对齐
        base = self._数据根()
        parts = [base]
        if os.path.basename(base) != "data":
            parts.append("data")
        parts.extend([ns, "recipes"])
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

    # ==================== 摘要 ====================

    @staticmethod
    def 概括(ns, name, data):
        """配方 JSON -> 列表用的摘要（和旧版服务端返回的字段保持一致）。"""
        recipe_type = data.get("type") or ""
        result = ""
        # 列表里要显示产物图标，所以除了给人看的文案，还单独留一个物品 id
        result_item = ""
        outputs = data.get("results")
        if isinstance(outputs, list) and outputs:
            first = outputs[0] if isinstance(outputs[0], dict) else {}
            # 1.20.5 之后 result 里的字段从 item 改成了 id，两种都认
            result_item = first.get("item") or first.get("id") or ""
            result_item = result_item if isinstance(result_item, str) else ""
            result = "%s x%s" % (first.get("item", "?"), first.get("count", 1))
            if len(outputs) > 1:
                result += " 等%d项" % len(outputs)
        else:
            first = data.get("result")
            if isinstance(first, dict):
                # 1.20.5 之后 result 里的字段从 item 改成了 id，两种都认
                result_item = first.get("item") or first.get("id") or ""
                result_item = result_item if isinstance(result_item, str) else ""
                result = "%s x%s" % (first.get("item") or first.get("id") or "?",
                                     first.get("count", 1))
            elif isinstance(first, str):
                # 熔炼、切石这类写法里 result 直接就是物品 id
                result_item = first
                result = "%s x%s" % (first, data.get("count", 1))
        formula = data.get("formula")
        return {
            "src": "project",
            "ns": ns,
            "name": name,
            "id": "%s:%s" % (ns, name),
            "type": recipe_type,
            "result": result,
            "result_item": result_item,
            "formula": formula if isinstance(formula, str) else "",
        }
