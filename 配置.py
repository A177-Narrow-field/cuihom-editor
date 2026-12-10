#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""编辑器配置：工作区目录与游戏目录，存在 程序目录\\用户数据\\config.json。

为什么要单独一个文件：这个编辑器以后是发给玩家用的，不能假设自己住在仓库里，
"要编辑哪个文件夹""游戏装在哪"必须是可配置、可记住的东西。
配置里只存路径字符串，不存任何缓存；读不到或内容被改坏就退回默认值，绝不因为配置崩掉。
"""
import json
import os
import shutil
import sys
APP_NAME = "工匠编辑器"
OLD_APP_NAMES = ("Cuihom工匠编辑器", "Cuihom配方编辑器")
CONFIG_NAME = "config.json"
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
            return
数据夹名 = "用户数据"
_缓存数据目录 = None
def 程序目录():
    """exe 所在目录（玩家解压/安装的地方）；源码跑的时候是仓库目录。"""
    if getattr(sys, "frozen", False):
        return os.path.dirname(os.path.abspath(sys.executable))
    return os.path.dirname(os.path.abspath(__file__))
def _能写(folder):
    try:
        os.makedirs(folder, exist_ok=True)
        probe = os.path.join(folder, ".能写测试")
        with open(probe, "w", encoding="utf-8") as handle:
            handle.write("1")
        os.remove(probe)
        return True
    except OSError:
        return False
def _老目录():
    """旧版本存的地方（%APPDATA%\工匠编辑器）。搬走以后整个删掉，不留残留。"""
    appdata = os.environ.get("APPDATA", "").strip()
    if appdata:
        return os.path.join(appdata, APP_NAME)
    return os.path.join(os.path.expanduser("~"), ".cuihom-recipe-editor")
def _搬家(旧, 新):
    """老用户升上来：把 %APPDATA% 那份搬进「用户数据」，搬完把老目录删掉。

    「卸载 = 整个文件夹删掉、什么都不剩」是这软件的要求，所以不能把数据留在
    %APPDATA% 里；搬成功（config.json 已经在新的地方）就整个 rmtree。
    """
    if os.path.normcase(os.path.abspath(旧)) == os.path.normcase(os.path.abspath(新)):
        return
    if not os.path.isdir(旧):
        return
    搬了 = 0
    for name in (CONFIG_NAME, "快捷栏.json", "更新.json", "启动日志.txt"):
        src = os.path.join(旧, name)
        dst = os.path.join(新, name)
        if not os.path.isfile(src) or os.path.exists(dst):
            continue
        try:
            shutil.copy2(src, dst)
            搬了 += 1
        except OSError:
            pass
    if os.path.isfile(os.path.join(新, CONFIG_NAME)):
        try:
            shutil.rmtree(旧, ignore_errors=True)
        except OSError:
            pass
def app_dir():
    """数据目录：就是「程序目录\用户数据」。

    要求：卸载/删文件夹时数据一起没，不留残留 —— 所以绝不主动往 %APPDATA% 写。
    只有程序目录写不进去（放在 Program Files、只读盘）时才退回 %APPDATA%，
    否则连配置都存不下；这种情况会在启动日志里写一句。
    """
    global _缓存数据目录
    if _缓存数据目录:
        return _缓存数据目录
    便携 = os.path.join(程序目录(), 数据夹名)
    if _能写(便携):
        _搬家(_老目录(), 便携)
        _缓存数据目录 = 便携
        return _缓存数据目录
    旧 = _老目录()
    os.makedirs(旧, exist_ok=True)
    _缓存数据目录 = 旧
    return _缓存数据目录
def 是便携目录():
    return os.path.normcase(os.path.dirname(config_path())) == os.path.normcase(
        os.path.join(程序目录(), 数据夹名))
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
    spaces = []
    stored = raw.get("workspaces")
    if isinstance(stored, list):
        for item in stored:
            if isinstance(item, str) and _像工作区(item):
                path = os.path.normpath(item)
                if path not in spaces:
                    spaces.append(path)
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
        if path not in recent:
            recent.append(path)
    data["recent"] = recent[:MAX_RECENT]
    if isinstance(raw.get("check_update"), bool):
        data["check_update"] = raw["check_update"]
    if isinstance(raw.get("client_off"), bool):
        data["client_off"] = raw["client_off"]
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