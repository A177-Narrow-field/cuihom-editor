#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""编辑器配置：工作区目录与游戏目录，存在 %APPDATA%\\工匠编辑器\\config.json。

为什么要单独一个文件：这个编辑器以后是发给玩家用的，不能假设自己住在仓库里，
"要编辑哪个文件夹""游戏装在哪"必须是可配置、可记住的东西。
配置里只存路径字符串，不存任何缓存；读不到或内容被改坏就退回默认值，绝不因为配置崩掉。
"""

import json
import os

APP_NAME = "工匠编辑器"
# 历次改名留下的目录名，第一次启动时按顺序整个搬过来，工作区列表不会丢
OLD_APP_NAMES = ("Cuihom工匠编辑器", "Cuihom配方编辑器")
CONFIG_NAME = "config.json"
# 最近打开的工作区最多记这么多条，多了顶掉最老的
MAX_RECENT = 8


def _migrate_old_dir(base):
    """旧配置目录还在、新目录还没有：整个改名搬过来（同一块盘上就是一次 rename）。"""
    new = os.path.join(base, APP_NAME)
    if os.path.exists(new):
        return
    for 旧名 in OLD_APP_NAMES:
        old = os.path.join(base, 旧名)
        if not os.path.isdir(old):
            continue
        try:
            os.replace(old, new)
            return
        except OSError:
            # 搬不动就算了，让玩家重新选一次工作区，别为了这个起不来
            return


def app_dir():
    """配置目录：Windows 用 %APPDATA%，其它平台退回用户目录下的隐藏目录。"""
    appdata = os.environ.get("APPDATA", "").strip()
    if appdata:
        _migrate_old_dir(appdata)
        return os.path.join(appdata, APP_NAME)
    home = os.path.expanduser("~")
    _migrate_old_dir(home)
    return os.path.join(home, ".cuihom-recipe-editor")


def config_path():
    return os.path.join(app_dir(), CONFIG_NAME)


def default_game_dir():
    """原版启动器的 .minecraft；没有就返回空串，让玩家自己选。"""
    appdata = os.environ.get("APPDATA", "").strip()
    if not appdata:
        return ""
    path = os.path.join(appdata, ".minecraft")
    return path if os.path.isdir(path) else ""


def defaults():
    # workspaces 是列表：玩家可以同时挂好几份目录（数据包 + 模组 resources），也能挂 jar
    # client_off：玩家点过版本旁边的 ×，就别再自动去找客户端 jar 了
    # json_dir：上次「另存为」挑的目录，下次从这儿开始
    return {"workspaces": [], "game_dir": default_game_dir(),
            "client_jar": "", "recent": [], "check_update": True,
            "client_off": False, "json_dir": ""}


def _像工作区(path):
    """目录算工作区；.jar / .zip 也算（只读），别的不要。"""
    if os.path.isdir(path):
        return True
    return os.path.isfile(path) and path.lower().endswith((".jar", ".zip"))


def load():
    """读配置；任何异常都当"没有配置"，返回默认值。"""
    data = defaults()
    try:
        with open(config_path(), encoding="utf-8-sig") as handle:
            raw = json.load(handle)
    except (OSError, ValueError):
        return data
    if not isinstance(raw, dict):
        return data

    # 兼容旧配置：以前只有一个 workspace 字符串，读进来当成列表的第一项
    spaces = []
    stored = raw.get("workspaces")
    if isinstance(stored, list):
        for item in stored:
            if isinstance(item, str) and _像工作区(item):
                path = os.path.normpath(item)
                if path not in spaces:
                    spaces.append(path)
    # 上一版"另外挂的模组 jar"并进工作区，一样只读
    extras = raw.get("mod_jars")
    if isinstance(extras, list):
        for item in extras:
            if isinstance(item, str) and _像工作区(item):
                path = os.path.normpath(item)
                if path not in spaces:
                    spaces.append(path)
    legacy = raw.get("workspace")
    if isinstance(legacy, str) and _像工作区(legacy):
        path = os.path.normpath(legacy)
        if path not in spaces:
            spaces.insert(0, path)
    data["workspaces"] = spaces

    # 指定的客户端 jar 只在文件还在时才算数，挪走了就退回自动挑选
    jar = raw.get("client_jar")
    if isinstance(jar, str) and os.path.isfile(jar.strip()):
        data["client_jar"] = os.path.normpath(jar.strip())

    game_dir = raw.get("game_dir")
    if isinstance(game_dir, str) and os.path.isdir(game_dir.strip()):
        data["game_dir"] = os.path.normpath(game_dir.strip())

    recent = []
    for item in raw.get("recent") or []:
        if not isinstance(item, str) or not os.path.isdir(item):
            continue
        path = os.path.normpath(item)
        # 当前工作区也留在最近列表里：前端挑掉重复的就行，别在这儿悄悄丢信息
        if path not in recent:
            recent.append(path)
    data["recent"] = recent[:MAX_RECENT]

    # 启动时要不要顺手看一眼有没有新版本；关掉就完全不联网
    if isinstance(raw.get("check_update"), bool):
        data["check_update"] = raw["check_update"]
    # 版本旁边点过 ×：不再自动挑客户端 jar
    if isinstance(raw.get("client_off"), bool):
        data["client_off"] = raw["client_off"]
    # 上次另存为挑的目录只在还存在的时才算数
    json_dir = raw.get("json_dir")
    if isinstance(json_dir, str) and os.path.isdir(json_dir.strip()):
        data["json_dir"] = os.path.normpath(json_dir.strip())
    return data


def save(config):
    """原子写：先写 .tmp 再替换，写到一半断电也不会留下半个坏配置。"""
    folder = app_dir()
    os.makedirs(folder, exist_ok=True)
    clean = {
        "workspaces": [str(item) for item in (config.get("workspaces") or []) if item],
        "game_dir": str(config.get("game_dir") or ""),
        "client_jar": str(config.get("client_jar") or ""),
        "recent": [str(item) for item in (config.get("recent") or []) if item][:MAX_RECENT],
        "check_update": bool(config.get("check_update", True)),
        "client_off": bool(config.get("client_off", False)),
        "json_dir": str(config.get("json_dir") or ""),
    }
    target = config_path()
    temp = target + ".tmp"
    with open(temp, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(clean, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    os.replace(temp, target)
    return clean


def remember_workspace(config, path):
    """加一份工作区（已存在就不重复），同时顶到最近列表前面，返回最近列表。"""
    path = os.path.normpath(path)
    # 新加的那份放最前面：第一份工作区是默认保存位置，玩家刚选的显然是他想编辑的
    spaces = [item for item in (config.get("workspaces") or []) if item and item != path]
    spaces.insert(0, path)
    config["workspaces"] = spaces
    recent = [item for item in (config.get("recent") or []) if item and item != path]
    recent.insert(0, path)
    config["recent"] = recent[:MAX_RECENT]
    save(config)
    return config["recent"]


def forget_workspace(config, path):
    """从工作区列表里摘掉一份（文件不动），返回剩下的列表。"""
    path = os.path.normpath(path)
    config["workspaces"] = [item for item in (config.get("workspaces") or []) if item != path]
    save(config)
    return config["workspaces"]
