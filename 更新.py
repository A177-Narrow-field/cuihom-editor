#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""检查更新：问一声 GitHub 有没有新版本，能下能装。

三件事，各管一段，全部可选：
    检查   GET api.github.com/repos/<仓库>/releases/latest，超时 6 秒，连不上就当没网
    下载   把 release 里那个安装包下到 %TEMP%\\Cuihom更新\\，边下边回调进度
    安装   静默覆盖安装（AppId 不变，配置不会丢），装完由启动器自己退出

结果是缓存的：%APPDATA%\\Cuihom配方编辑器\\更新.json，24 小时内不重复打接口，
所以启动时检查一次不会变成每次开都联网。
"""

import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request

import 配置
import 版本

仓库 = "A177-Narrow-field/cuihom-editor"
接口 = "https://api.github.com/repos/%s/releases/latest" % 仓库
# Release 里的安装包文件名不带版本号，所以下载地址永远固定
资产名 = "Cuihom-Editor-Setup.exe"
缓存名 = "更新.json"
缓存秒数 = 24 * 3600
下载目录名 = "Cuihom更新"


def 拆版本(文本):
    """'v1.2.3' → (1, 2, 3)；认不出的段当 0。"""
    结果 = []
    for 段 in str(文本 or "").strip().lstrip("vV").split("."):
        数字 = ""
        for 字符 in 段:
            if 字符.isdigit():
                数字 += 字符
            else:
                break
        结果.append(int(数字) if 数字 else 0)
    while len(结果) < 3:
        结果.append(0)
    return tuple(结果[:3])


def 比版本(甲, 乙):
    """甲比乙新返回 1，旧返回 -1，一样返回 0。"""
    前, 后 = 拆版本(甲), 拆版本(乙)
    return (前 > 后) - (前 < 后)


def _缓存路径():
    return os.path.join(配置.app_dir(), 缓存名)


def _读缓存():
    try:
        with open(_缓存路径(), encoding="utf-8-sig") as 文件:
            数据 = json.load(文件)
    except (OSError, ValueError):
        return None
    return 数据 if isinstance(数据, dict) else None


def _写缓存(结果):
    try:
        os.makedirs(配置.app_dir(), exist_ok=True)
        临时 = _缓存路径() + ".tmp"
        with open(临时, "w", encoding="utf-8") as 文件:
            json.dump({"时间": time.time(), "结果": 结果}, 文件, ensure_ascii=False)
        os.replace(临时, _缓存路径())
    except OSError:
        pass


def _取接口(超时=6):
    """真的去问 GitHub；测试时用 检查(取数据=...) 替掉这一层。"""
    请求 = urllib.request.Request(接口, headers={
        "User-Agent": "%s/%s" % (版本.英文名.replace(" ", "-"), 版本.版本),
        "Accept": "application/vnd.github+json",
    })
    with urllib.request.urlopen(请求, timeout=超时) as 响应:
        return json.loads(响应.read().decode("utf-8", "replace"))


def 检查(强制=False, 取数据=None):
    """返回 {ok, 当前, 最新, 有新版, 下载地址, 说明, 缓存}。

    强制=True 或缓存过期才真的联网；连不上返回 ok=False + 错误，调用方别当灾难。
    """
    当前 = 版本.版本
    缓存 = _读缓存()
    if not 强制 and 缓存 and time.time() - float(缓存.get("时间") or 0) < 缓存秒数:
        结果 = dict(缓存.get("结果") or {})
        if 结果:
            结果["缓存"] = True
            结果["当前"] = 当前
            # 缓存里的判断是上次那个版本算的，换成现在这个版本重新算
            结果["有新版"] = bool(结果.get("ok")) and 比版本(结果.get("最新"), 当前) > 0
            return 结果

    try:
        数据 = (取数据 or _取接口)()
    except Exception as 错误:  # 没网、被墙、超时都走这里
        return {"ok": False, "当前": 当前, "错误": "连不上 GitHub：%s" % 错误}

    标签 = str(数据.get("tag_name") or "").strip()
    最新 = 标签.lstrip("vV")
    if not 最新:
        return {"ok": False, "当前": 当前, "错误": "GitHub 的返回里没有版本号"}

    地址 = ""
    for 资产 in 数据.get("assets") or []:
        if isinstance(资产, dict) and 资产.get("name") == 资产名:
            地址 = str(资产.get("browser_download_url") or "")
            break

    结果 = {
        "ok": True,
        "当前": 当前,
        "最新": 最新,
        "标签": 标签,
        "有新版": 比版本(最新, 当前) > 0,
        "下载地址": 地址,
        "说明": str(数据.get("body") or "").strip()[:600],
        "页面": str(数据.get("html_url") or ""),
        "缓存": False,
    }
    _写缓存(结果)
    return 结果


def 下载(地址, 进度=None, 超时=60, 目录=""):
    """下到 %TEMP%\\Cuihom更新\\Cuihom-Editor-Setup.exe，先写 .part 再换名。"""
    if not 地址:
        raise ValueError("没有下载地址（Release 里少了 %s？）" % 资产名)
    if not 目录:
        目录 = os.path.join(tempfile.gettempdir(), 下载目录名)
    os.makedirs(目录, exist_ok=True)
    目标 = os.path.join(目录, 资产名)
    临时 = 目标 + ".part"

    请求 = urllib.request.Request(地址, headers={"User-Agent": "CuihomRecipeEditor/%s" % 版本.版本})
    with urllib.request.urlopen(请求, timeout=超时) as 响应:
        总数 = int(响应.headers.get("Content-Length") or 0)
        已收 = 0
        with open(临时, "wb") as 文件:
            while True:
                块 = 响应.read(262144)
                if not 块:
                    break
                文件.write(块)
                已收 += len(块)
                if 进度 is not None:
                    进度(已收, 总数)
    if 已收 < 1024 * 1024:
        os.remove(临时) if os.path.isfile(临时) else None
        raise ValueError("下载下来的文件太小（%d 字节），可能不是安装包" % 已收)
    os.replace(临时, 目标)
    return 目标


def 安装(路径):
    """静默跑安装包：同一个 AppId 会原地覆盖，配置和工作区都留着。"""
    if not os.path.isfile(路径):
        raise ValueError("安装包不见了：%s" % 路径)
    参数 = [路径, "/SILENT", "/NORESTART", "/CLOSEAPPLICATIONS", "/FORCECLOSEAPPLICATIONS"]
    # 装到"现在这一份"所在的地方：安装包默认会落到系统盘，玩家当初自己选了别的盘就会被装出第二份
    if getattr(sys, "frozen", False):
        目录 = os.path.dirname(os.path.abspath(sys.executable))
        if os.path.isdir(目录):
            参数.append("/DIR=" + 目录)
    选项 = 0
    if sys.platform == "win32":
        选项 = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    subprocess.Popen(参数, close_fds=True, creationflags=选项)
    return True


def 卸载器():
    """装出来的版本才有卸载程序（Inno 的 unins000.exe）；源码运行找不到，返回空串。"""
    if not getattr(sys, "frozen", False):
        return ""
    目录 = os.path.dirname(os.path.abspath(sys.executable))
    for 名字 in ("unins000.exe", "unins001.exe"):
        路径 = os.path.join(目录, 名字)
        if os.path.isfile(路径):
            return 路径
    return ""


卸载助手参数 = "--卸载助手"


def 卸载(路径=""):
    """静默卸载：交给自己的一个"助手"进程去跑，主进程马上退出。

    为什么绕一圈：卸载器必须在编辑器完全退出之后才能删 exe 和 _internal 里的 pyd/dll，
    否则它会一句 "may be in use" 跳过、最后剩半个目录（甚至配置目录都清不掉）。
    所以这里起一个同程序的助手进程（--卸载助手），它睡几秒、等主进程死透，
    再去调安装包自带的卸载程序。用同程序的 exe 而不是 cmd，省掉一堆引号转义的坑。
    """
    路径 = 路径 or 卸载器()
    if not 路径 or not os.path.isfile(路径):
        raise ValueError("没找到卸载程序（这个版本不是安装出来的？）")
    选项 = 0
    if sys.platform == "win32":
        选项 = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    subprocess.Popen([sys.executable, 卸载助手参数, 路径, "6"], close_fds=True, creationflags=选项)
    return 路径


def 执行卸载助手(路径, 秒=6.0):
    """助手进程本体：等主进程退干净，再静默调卸载程序。"""
    时间 = max(1.0, float(秒))
    deadline = time.time() + 时间
    while time.time() < deadline:
        time.sleep(0.2)
    日志 = os.path.join(tempfile.gettempdir(), "cuihom_uninstall.log")
    参数 = [路径, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/LOG=" + 日志]
    选项 = 0
    if sys.platform == "win32":
        选项 = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    subprocess.Popen(参数, close_fds=True, creationflags=选项)
    return True
