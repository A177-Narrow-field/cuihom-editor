#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Windows 原生「选择文件夹」对话框，只用 ctypes，不靠 tkinter 或第三方库。

用的是 Vista 之后的标准对话框（IFileOpenDialog + FOS_PICKFOLDERS），和系统里
「浏览文件夹」长得一样：有地址栏能直接粘路径、有「上一级」、能新建文件夹、
左边一排常用位置。老的 SHBrowseForFolderW 只当兜底（COM 起不来的极端情况）。

为什么不用 tkinter.askdirectory：它得先建 Tk 根窗口，会闪一下白窗，
打包成 exe 还得多带 tcl/tk 一整套。

返回玩家选中的绝对路径，取消返回 None。
"""

import ctypes
import os
import sys
import uuid
from ctypes import wintypes

# ==================== 通用 ====================

CLSCTX_INPROC_SERVER = 0x1
HRESULT_CANCELLED = 0x800704C7  # 用户按了取消，当正常情况处理

# 文件夹选择 + 只认真实路径 + 路径必须存在
FOS_OVERWRITEPROMPT = 0x00000002
FOS_PICKFOLDERS = 0x00000020
FOS_FORCEFILESYSTEM = 0x00000040
FOS_PATHMUSTEXIST = 0x00000800
FOS_FILEMUSTEXIST = 0x00001000
SIGDN_FILESYSPATH = 0x80058000

class _取消(Exception):
    """玩家点了取消/关掉了对话框：这不是"COM 起不来"，绝不能再补弹一个老式对话框。"""


CLSID_FileOpenDialog = "dc1c5a9c-e88a-4dde-a5a1-60f82a20aef7"
IID_IFileOpenDialog = "d57c7288-d4ad-4768-be02-9d969532d960"
CLSID_FileSaveDialog = "c0b4e2f3-ba21-4773-8dba-335ec946eb8b"
IID_IFileSaveDialog = "84bccd23-5fde-4cdb-aea4-af64b83d78ab"
IID_IShellItem = "43826d1e-e718-42ee-bc55-a1e261c37bfe"

# 旧的浏览文件夹框（兜底）
BIF_RETURNONLYFSDIRS = 0x0001
BIF_EDITBOX = 0x0010
BIF_NEWDIALOGSTYLE = 0x0040
BIF_USENEWUI = BIF_NEWDIALOGSTYLE | BIF_EDITBOX
MAX_PATH = 260


class GUID(ctypes.Structure):
    _fields_ = [("Data1", wintypes.DWORD),
                ("Data2", wintypes.WORD),
                ("Data3", wintypes.WORD),
                ("Data4", ctypes.c_ubyte * 8)]


def _guid(text):
    """字符串 -> GUID；bytes_le 的排布就是 GUID 在内存里的排布。"""
    return GUID.from_buffer_copy(uuid.UUID(text).bytes_le)


def _com(ptr, index, restype, *argtypes):
    """按虚表下标取 COM 方法：0~2 是 QueryInterface/AddRef/Release，之后才是自己的。"""
    table = ctypes.cast(ptr, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
    prototype = ctypes.WINFUNCTYPE(restype, ctypes.c_void_p, *argtypes)
    return prototype(table[index])


def _release(ptr):
    if ptr:
        try:
            _com(ptr, 2, ctypes.c_ulong)(ptr)
        except Exception:
            pass


# ==================== 新对话框（IFileOpenDialog） ====================

class FILTERSPEC(ctypes.Structure):
    """shell32!COMDLG_FILTERSPEC：下拉框里的"类型名 + 通配符"，两个都是宽字符串。"""

    _fields_ = [("pszName", wintypes.LPCWSTR), ("pszSpec", wintypes.LPCWSTR)]


def _新对话框(标题, 初始目录, 父窗口, 选文件夹=True, 扩展名=".jar"):
    ole32 = ctypes.windll.ole32
    shell32 = ctypes.windll.shell32

    ole32.CoCreateInstance.argtypes = [ctypes.POINTER(GUID), ctypes.c_void_p,
                                       wintypes.DWORD, ctypes.POINTER(GUID),
                                       ctypes.POINTER(ctypes.c_void_p)]
    ole32.CoCreateInstance.restype = ctypes.c_long
    shell32.SHCreateItemFromParsingName.argtypes = [wintypes.LPCWSTR, ctypes.c_void_p,
                                                    ctypes.POINTER(GUID),
                                                    ctypes.POINTER(ctypes.c_void_p)]
    shell32.SHCreateItemFromParsingName.restype = ctypes.c_long

    dialog = ctypes.c_void_p()
    hr = ole32.CoCreateInstance(ctypes.byref(_guid(CLSID_FileOpenDialog)), None,
                                CLSCTX_INPROC_SERVER, ctypes.byref(_guid(IID_IFileOpenDialog)),
                                ctypes.byref(dialog))
    if hr < 0 or not dialog:
        return None

    folder = ctypes.c_void_p()
    try:
        options = wintypes.DWORD()
        _com(dialog, 10, ctypes.c_long, ctypes.POINTER(wintypes.DWORD))(dialog, ctypes.byref(options))
        flags = options.value | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST
        flags |= FOS_PICKFOLDERS if 选文件夹 else FOS_FILEMUSTEXIST
        _com(dialog, 9, ctypes.c_long, wintypes.DWORD)(dialog, flags)
        _com(dialog, 17, ctypes.c_long, wintypes.LPCWSTR)(dialog, 标题)
        if not 选文件夹:
            # 只列 jar，省得玩家点到别的东西
            spec = FILTERSPEC("Minecraft jar", "*" + 扩展名)
            _com(dialog, 4, ctypes.c_long, ctypes.c_uint, ctypes.POINTER(FILTERSPEC))(
                dialog, 1, ctypes.byref(spec))

        # 从当前目录开始浏览；拿不到就算了，系统会落在"上次用的位置"
        if 初始目录 and os.path.isdir(初始目录):
            hr = shell32.SHCreateItemFromParsingName(初始目录, None,
                                                     ctypes.byref(_guid(IID_IShellItem)),
                                                     ctypes.byref(folder))
            if hr >= 0 and folder:
                _com(dialog, 12, ctypes.c_long, ctypes.c_void_p)(dialog, folder)

        hr = _com(dialog, 3, ctypes.c_long, wintypes.HWND)(dialog, 父窗口)
        # HRESULT_CANCELLED 在 c_long 里是负数；只要 Show 没成功就是"玩家关掉了"，
        # 抛 _取消 让上层直接返回 None，不要退到老的 SHBrowseForFolderW（那样会又弹一个窗）
        if hr < 0 or (hr & 0xFFFFFFFF) == HRESULT_CANCELLED:
            raise _取消()

        item = ctypes.c_void_p()
        hr = _com(dialog, 20, ctypes.c_long, ctypes.POINTER(ctypes.c_void_p))(dialog,
                                                                            ctypes.byref(item))
        if hr < 0 or not item:
            raise _取消()
        try:
            text = wintypes.LPWSTR()
            hr = _com(item, 5, ctypes.c_long, ctypes.c_uint, ctypes.POINTER(wintypes.LPWSTR))(
                item, SIGDN_FILESYSPATH, ctypes.byref(text))
            if hr < 0 or not text:
                raise _取消()
            try:
                chosen = text.value.strip().strip('"')
                return os.path.normpath(chosen) if chosen else None
            finally:
                ole32.CoTaskMemFree(text)
        finally:
            _release(item)
    finally:
        if folder:
            _release(folder)
        _release(dialog)


# ==================== 另存为对话框（IFileSaveDialog） ====================

def _保存对话框(标题, 初始目录, 默认名, 父窗口, 扩展名=".json"):
    """和 _新对话框 同一套 COM 调用，只是换成"保存"那个类。

    虚表下标两个类一样（IFileSaveDialog 继承 IFileDialog）：
    3 Show、4 SetFileTypes、9 SetOptions、10 GetOptions、12 SetFolder、
    15 SetFileName、17 SetTitle、20 GetResult、22 SetDefaultExtension。
    """
    ole32 = ctypes.windll.ole32
    shell32 = ctypes.windll.shell32

    ole32.CoCreateInstance.argtypes = [ctypes.POINTER(GUID), ctypes.c_void_p,
                                       wintypes.DWORD, ctypes.POINTER(GUID),
                                       ctypes.POINTER(ctypes.c_void_p)]
    ole32.CoCreateInstance.restype = ctypes.c_long
    shell32.SHCreateItemFromParsingName.argtypes = [wintypes.LPCWSTR, ctypes.c_void_p,
                                                    ctypes.POINTER(GUID),
                                                    ctypes.POINTER(ctypes.c_void_p)]
    shell32.SHCreateItemFromParsingName.restype = ctypes.c_long

    dialog = ctypes.c_void_p()
    hr = ole32.CoCreateInstance(ctypes.byref(_guid(CLSID_FileSaveDialog)), None,
                                CLSCTX_INPROC_SERVER, ctypes.byref(_guid(IID_IFileSaveDialog)),
                                ctypes.byref(dialog))
    if hr < 0 or not dialog:
        return None

    folder = ctypes.c_void_p()
    try:
        options = wintypes.DWORD()
        _com(dialog, 10, ctypes.c_long, ctypes.POINTER(wintypes.DWORD))(dialog, ctypes.byref(options))
        flags = (options.value | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_OVERWRITEPROMPT)
        _com(dialog, 9, ctypes.c_long, wintypes.DWORD)(dialog, flags)
        _com(dialog, 17, ctypes.c_long, wintypes.LPCWSTR)(dialog, 标题)
        spec = FILTERSPEC("JSON 文件", "*" + 扩展名)
        _com(dialog, 4, ctypes.c_long, ctypes.c_uint, ctypes.POINTER(FILTERSPEC))(
            dialog, 1, ctypes.byref(spec))
        _com(dialog, 22, ctypes.c_long, wintypes.LPCWSTR)(dialog, 扩展名)
        if 默认名:
            _com(dialog, 15, ctypes.c_long, wintypes.LPCWSTR)(dialog, 默认名)
        if 初始目录 and os.path.isdir(初始目录):
            hr = shell32.SHCreateItemFromParsingName(初始目录, None,
                                                     ctypes.byref(_guid(IID_IShellItem)),
                                                     ctypes.byref(folder))
            if hr >= 0 and folder:
                _com(dialog, 12, ctypes.c_long, ctypes.c_void_p)(dialog, folder)

        hr = _com(dialog, 3, ctypes.c_long, wintypes.HWND)(dialog, 父窗口)
        if hr < 0 or (hr & 0xFFFFFFFF) == HRESULT_CANCELLED:
            raise _取消()

        item = ctypes.c_void_p()
        hr = _com(dialog, 20, ctypes.c_long, ctypes.POINTER(ctypes.c_void_p))(dialog,
                                                                            ctypes.byref(item))
        if hr < 0 or not item:
            raise _取消()
        try:
            text = wintypes.LPWSTR()
            hr = _com(item, 5, ctypes.c_long, ctypes.c_uint, ctypes.POINTER(wintypes.LPWSTR))(
                item, SIGDN_FILESYSPATH, ctypes.byref(text))
            if hr < 0 or not text:
                raise _取消()
            try:
                chosen = text.value.strip().strip('"')
                return os.path.normpath(chosen) if chosen else None
            finally:
                ole32.CoTaskMemFree(text)
        finally:
            _release(item)
    finally:
        if folder:
            _release(folder)
        _release(dialog)


# ==================== 旧对话框（兜底） ====================

class BROWSEINFOW(ctypes.Structure):
    """shell32!BROWSEINFOW：字段顺序和 SDK 里一致，少一个就花屏或崩。"""

    _fields_ = [
        ("hwndOwner", wintypes.HWND),
        ("pidlRoot", ctypes.c_void_p),
        ("pszDisplayName", wintypes.LPWSTR),
        ("lpszTitle", wintypes.LPCWSTR),
        ("ulFlags", wintypes.UINT),
        ("lpfn", ctypes.c_void_p),
        ("lParam", wintypes.LPARAM),
        ("iImage", ctypes.c_int),
    ]


def _旧对话框(标题, 初始目录, 父窗口):
    ole32 = ctypes.windll.ole32
    shell32 = ctypes.windll.shell32

    shell32.SHBrowseForFolderW.argtypes = [ctypes.POINTER(BROWSEINFOW)]
    shell32.SHBrowseForFolderW.restype = ctypes.c_void_p
    shell32.SHGetPathFromIDListW.argtypes = [ctypes.c_void_p, wintypes.LPWSTR]
    shell32.SHGetPathFromIDListW.restype = wintypes.BOOL
    shell32.SHParseDisplayName.argtypes = [wintypes.LPCWSTR, ctypes.c_void_p,
                                           ctypes.POINTER(ctypes.c_void_p),
                                           wintypes.ULONG, ctypes.POINTER(wintypes.ULONG)]
    shell32.SHParseDisplayName.restype = ctypes.c_long
    ole32.CoTaskMemFree.argtypes = [ctypes.c_void_p]

    pidl_root = ctypes.c_void_p()
    pidl = None
    try:
        if 初始目录 and os.path.isdir(初始目录):
            try:
                shell32.SHParseDisplayName(初始目录, None, ctypes.byref(pidl_root), 0, None)
            except OSError:
                pidl_root = ctypes.c_void_p()

        display = ctypes.create_unicode_buffer(MAX_PATH)
        info = BROWSEINFOW()
        info.hwndOwner = 父窗口
        info.pidlRoot = pidl_root
        info.pszDisplayName = ctypes.cast(display, wintypes.LPWSTR)
        info.lpszTitle = 标题
        info.ulFlags = BIF_RETURNONLYFSDIRS | BIF_USENEWUI
        info.lpfn = None
        info.lParam = 0
        info.iImage = 0

        pidl = shell32.SHBrowseForFolderW(ctypes.byref(info))
        if not pidl:
            return None
        path = ctypes.create_unicode_buffer(32768)
        if not shell32.SHGetPathFromIDListW(pidl, path):
            return None
        chosen = path.value.strip().strip('"')
        return os.path.normpath(chosen) if chosen else None
    finally:
        if pidl:
            ole32.CoTaskMemFree(pidl)
        if pidl_root:
            ole32.CoTaskMemFree(pidl_root)


# ==================== 对外 ====================

def 可用():
    """只有 Windows 才能弹这个窗。"""
    return sys.platform == "win32"


def 选择文件(标题="选择文件", 初始目录="", 父窗口=0, 扩展名=".jar"):
    """选单个文件（用来指定客户端 jar）；取消返回 None。"""
    if not 可用():
        return None

    ole32 = ctypes.windll.ole32
    hr = ole32.CoInitialize(None)
    com_ready = hr >= 0
    try:
        try:
            # 空串也算取消：别把空路径当成功
            return _新对话框(标题, 初始目录, 父窗口, 选文件夹=False, 扩展名=扩展名) or None
        except _取消:
            return None
        except Exception:
            # 只有新对话框根本起不来（COM 异常）才退回老接口
            chosen = _旧对话框(标题, 初始目录, 父窗口)
            return chosen if chosen and os.path.isfile(chosen) else None
    finally:
        if com_ready:
            ole32.CoUninitialize()


def 保存文件(标题="另存为", 初始目录="", 默认名="", 父窗口=0, 扩展名=".json"):
    """弹出系统「另存为」框，返回玩家选的绝对路径；取消返回 None。

    没有老接口兜底：_旧对话框 只能选文件夹，选不了新文件名。
    """
    if not 可用():
        return None

    ole32 = ctypes.windll.ole32
    hr = ole32.CoInitialize(None)
    com_ready = hr >= 0
    try:
        try:
            return _保存对话框(标题, 初始目录, 默认名, 父窗口, 扩展名) or None
        except _取消:
            return None
        except Exception:
            return None
    finally:
        if com_ready:
            ole32.CoUninitialize()


def 选择文件夹(标题="选择文件夹", 初始目录="", 父窗口=0):
    """弹出系统文件夹选择框，返回选中的路径；取消或系统不支持时返回 None。

    父窗口传 hwnd 可以让对话框跟着主窗口走（不传就是独立窗口，也能用）。
    先试标准对话框，COM 这一套要是起不来再退回老接口。
    """
    if not 可用():
        return None

    ole32 = ctypes.windll.ole32
    hr = ole32.CoInitialize(None)
    com_ready = hr >= 0
    try:
        try:
            return _新对话框(标题, 初始目录, 父窗口) or None
        except _取消:
            # 玩家点了取消：安安静静返回 None，别再弹第二个窗
            return None
        except Exception:
            # 只有新对话框根本起不来（COM 异常）才退回老接口
            try:
                return _旧对话框(标题, 初始目录, 父窗口)
            except Exception:
                return None
    finally:
        if com_ready:
            ole32.CoUninitialize()
