#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""工匠编辑器：窗口版启动器。

一个进程里跑两件事：后面是 服务.py 的本地 HTTP 服务（只绑 127.0.0.1），
前面是 pywebview 开的一个无地址栏窗口，加载的就是那个地址。
所以界面代码和浏览器调试时完全同一份，打包成 exe 也不用两套 UI。

没有 pywebview 时退回"用默认浏览器打开"，命令行用法不受影响。

注意：打包成窗口程序（--windowed）后没有控制台，sys.stdout 是 None，直接 print 会抛
AttributeError 把程序打死。所以这里所有输出都走 记()，同时写一份启动日志到配置目录，
玩家那边出问题时能直接把这个文件发过来。
"""
import json
import os
import sys
import threading
import time
import traceback
import webbrowser
窗口标题 = "工匠编辑器"
默认宽 = 1500
默认高 = 940
最小宽 = 1100
最小高 = 680
def _标题():
    """窗口标题带版本号，收反馈时一眼能对上；版本模块没带进包里也不至于起不来。"""
    try:
        import 版本
        return 版本.完整名称()
    except BaseException:
        return 窗口标题
def _日志路径():
    """只用标准库算日志路径：连配置模块都没导进来的时候也能记下案发现场。

    跟 配置.app_dir() 保持一致：优先「程序目录\用户数据」，写不进去才退回 %APPDATA%。
    """
    if getattr(sys, "frozen", False):
        根 = os.path.dirname(os.path.abspath(sys.executable))
    else:
        根 = os.path.dirname(os.path.abspath(__file__))
    便携 = os.path.join(根, "用户数据")
    try:
        os.makedirs(便携, exist_ok=True)
        return os.path.join(便携, "启动日志.txt")
    except OSError:
        pass
    base = os.environ.get("APPDATA") or os.path.expanduser("~")
    新 = os.path.join(base, "工匠编辑器")
    for 旧名 in ("Cuihom工匠编辑器", "Cuihom配方编辑器"):
        旧 = os.path.join(base, 旧名)
        if os.path.isdir(旧) and not os.path.exists(新):
            try:
                os.replace(旧, 新)
            except OSError:
                pass
    return os.path.join(新, "启动日志.txt")
def _写盘(文本, 模式):
    try:
        os.makedirs(os.path.dirname(_日志路径()), exist_ok=True)
        with open(_日志路径(), 模式, encoding="utf-8") as handle:
            handle.write(文本)
    except OSError:
        pass
def 记(文本):
    """写一行日志：有控制台就打出来，同时追加到日志文件。"""
    line = "%s  %s" % (time.strftime("%Y-%m-%d %H:%M:%S"), 文本)
    try:
        if sys.stdout is not None:
            print(line)
            sys.stdout.flush()
    except (AttributeError, OSError, ValueError):
        pass
    _写盘(line + "\n", "a")
def 日志路径():
    return _日志路径()
def _记信息(editor, url):
    记("工作区：%s" % (editor.工作区.root if editor.工作区 else "还没选"))
    记("游戏目录：%s" % (editor.配置.get("game_dir") or "还没设置"))
    记("客户端 jar：%s" % (editor.来源.原版jar.路径 or "没找到"))
    for warning in editor.warnings():
        记("注意：%s" % warning)
    记("窗口地址：%s" % url)
def _选文件夹模式(argv):
    """由服务端以子进程方式调用：--pick-folder <结果文件> <标题> <初始目录>。

    打包成窗口程序后子进程也没有 stdout，所以结果写文件，父进程读回去。
    --save-file 多一个参数：默认文件名（另存为框里预填的名字）。
    """
    模式 = None
    for 候选 in ("--pick-folder", "--pick-file", "--save-file"):
        if 候选 in argv:
            模式 = 候选
            break
    if 模式 is None:
        return None
    index = argv.index(模式)
    result_path = argv[index + 1] if len(argv) > index + 1 else ""
    标题 = argv[index + 2] if len(argv) > index + 2 else "选择文件夹"
    初始目录 = argv[index + 3] if len(argv) > index + 3 else ""
    默认名 = argv[index + 4] if len(argv) > index + 4 else ""
    chosen = ""
    try:
        import 选文件夹
        if 模式 == "--pick-file":
            chosen = 选文件夹.选择文件(标题, 初始目录) or ""
        elif 模式 == "--save-file":
            chosen = 选文件夹.保存文件(标题, 初始目录, 默认名) or ""
        else:
            chosen = 选文件夹.选择文件夹(标题, 初始目录) or ""
    except BaseException:
        chosen = ""
    if result_path:
        try:
            with open(result_path, "w", encoding="utf-8") as handle:
                handle.write(chosen)
        except OSError:
            pass
    return 0
_主窗口 = None
def _接文件拖放(窗口):
    """把「把 jar / 安装包拖进窗口」真正接上。

    坑：页面 JS 里 dataTransfer.files 只有文件名，没有路径（浏览器规范如此，WebView2 也
    一样），所以以前界面读 files[0].pywebviewFullPath 永远是 undefined，拖 jar 和 exe
    都默默没反应。真实路径只有 pywebview 自己注册的 DOM 拖放事件里才有（它会把每个
    文件塞一个 pywebviewFullPath），所以这里在 body 上挂一个 drop 监听，再把路径用
    evaluate_js 回传给页面里的 window.__落下文件，后面加 jar / 覆盖更新照旧走前端那套。

    挂不上也不致命：页面会提示改用「＋ 加文件 / jar」。
    """
    def 落下(事件):
        try:
            数据 = (事件 or {}).get("dataTransfer") or {}
            文件们 = 数据.get("files") or []
            if not 文件们:
                return      # 页面里拖格子/拖物品也会冒到这里，只接资源管理器拖进来的文件
            路们 = []
            for 文件 in 文件们:
                路 = (文件 or {}).get("pywebviewFullPath") or ""
                if 路:
                    路们.append(路)
            记("拖进来：%s" % (路们 or ["没拿到真实路径"]))
            窗口.evaluate_js("window.__落下文件 && window.__落下文件(%s)"
                             % json.dumps(路们, ensure_ascii=False))
        except BaseException:
            记("处理拖放失败：\n" + traceback.format_exc())
    def 装():
        try:
            from webview.dom import DOMEventHandler
            窗口.dom.body.on("drop", DOMEventHandler(落下, prevent_default=True))
            窗口.evaluate_js("window.__落下桥 = 1")
            记("文件拖放已接上")
        except BaseException:
            记("接文件拖放失败（拖进来只会提示改用加文件）：\n" + traceback.format_exc())
    try:
        窗口.events.loaded += 装
    except BaseException:
        记("挂 loaded 事件失败：\n" + traceback.format_exc())
def _关窗口():
    """从别的线程关掉窗口：先试手里那个对象，再退回 webview.windows。"""
    try:
        if _主窗口 is not None:
            _主窗口.destroy()
            return True
    except BaseException:
        记("关窗口失败：" + traceback.format_exc())
    try:
        import webview
        for 窗口 in list(getattr(webview, "windows", []) or []):
            窗口.destroy()
        return True
    except BaseException:
        记("关窗口失败：" + traceback.format_exc())
        return False
def _跑():
    _写盘("", "w")
    try:
        import 配置
        import 服务
    except BaseException:
        记("导入模块失败：\n" + traceback.format_exc())
        raise
    标题 = _标题()
    editor = 服务.构建编辑器()
    server, port = 服务.起服务()
    url = "http://127.0.0.1:%d/" % port
    记(标题)
    _记信息(editor, url)
    threading.Thread(target=server.serve_forever, name="editor-http", daemon=True).start()
    try:
        import webview
    except ImportError:
        记("没有装 pywebview，改用默认浏览器打开")
        webbrowser.open(url)
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            pass
        finally:
            server.shutdown()
            server.server_close()
            editor.关闭()
        return 0
    服务.设置退出钩子(_关窗口)
    global _主窗口
    _主窗口 = webview.create_window(
        _标题(), url,
        width=默认宽, height=默认高,
        min_size=(最小宽, 最小高),
        text_select=True,
    )
    _接文件拖放(_主窗口)
    记("窗口已创建，进入消息循环")
    try:
        webview.start()
    finally:
        记("窗口关闭，退出")
        server.shutdown()
        server.server_close()
        editor.关闭()
    return 0
def _卸载助手模式(argv):
    """更新.卸载() 会起一个同程序的助手进程，等主进程退干净后再调卸载器。"""
    import 更新
    if len(argv) > 2 and argv[1] == 更新.卸载助手参数:
        return 0 if 更新.执行卸载助手(argv[2], argv[3] if len(argv) > 3 else 6) else 1
    return None
def _先准备好CLR():
    """打包成 exe 以后，pywebview 自己 import clr 偶尔会解析不到 Python.Runtime.Loader
    （报 Failed to resolve Python.Runtime.Loader.Initialize）。这里先把 netfx 运行时点名加载好，
    import clr 就只是拿现成的，不会再挑错那份 dll。源码跑的时候它照样是空的，没有副作用。
    """
    try:
        import pythonnet
        if not getattr(pythonnet, "_runtime", None):
            pythonnet.load("netfx")
    except BaseException:
        pass
def main():
    _先准备好CLR()
    try:
        return _跑()
    except SystemExit:
        raise
    except BaseException:
        记("启动失败：\n" + traceback.format_exc())
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(
                0, "启动失败，详情在：\n%s" % 日志路径(), 窗口标题, 0x10)
        except Exception:
            pass
        raise
if __name__ == "__main__":
    _卸载 = _卸载助手模式(sys.argv)
    if _卸载 is not None:
        sys.exit(_卸载)
    _模式 = _选文件夹模式(sys.argv)
    sys.exit(main() if _模式 is None else _模式)
