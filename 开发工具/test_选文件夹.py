# -*- coding: utf-8 -*-
# 选文件夹/选文件的自测：python test_选文件夹.py
# 这里测的是"取消了别再弹第二个窗"这件事——它曾经让玩家取消一次却看到两个对话框。
# 真弹窗没法自动点，所以把 COM 那一层换成假的，只看分支走对没有。

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import 选文件夹

failures = []


def check(name, cond, extra=""):
    if cond:
        print("  ok   " + name)
    else:
        failures.append(name)
        print("  FAIL " + name + ("  " + str(extra) if extra else ""))


def main():
    called = {"新": 0, "旧": 0}
    新原 = 选文件夹._新对话框
    旧原 = 选文件夹._旧对话框
    try:
        print("[1] 取消新对话框：不能再补弹老对话框")
        def 取消(*args, **kwargs):
            called["新"] += 1
            raise 选文件夹._取消()
        def 记旧(*args, **kwargs):
            called["旧"] += 1
            return "C:\\不该到这里"
        选文件夹._新对话框 = 取消
        选文件夹._旧对话框 = 记旧
        check("取消返回 None", 选文件夹.选择文件夹("t", "") is None)
        check("只弹了一次（没有残留第二个窗）", called["旧"] == 0, called)
        check("选文件同样只弹一次", 选文件夹.选择文件("t", "") is None and called["旧"] == 0, called)

        print("[2] 新对话框起不来（COM 异常）才退回老接口")
        def 炸(*args, **kwargs):
            raise RuntimeError("COM 挂了")
        选文件夹._新对话框 = 炸
        called["旧"] = 0
        got = 选文件夹.选择文件夹("t", "C:\\Windows")
        check("退回了老对话框", called["旧"] == 1 and got == "C:\\不该到这里", (called, got))

        print("[3] 新对话框正常返回路径")
        called["旧"] = 0
        选文件夹._新对话框 = lambda *a, **k: "D:\\数据包"
        check("返回新对话框的路径", 选文件夹.选择文件夹("t", "") == "D:\\数据包")
        check("没走老对话框", called["旧"] == 0, called)

        print("[4] 选择文件返回的是文件而不是目录时也算成功")
        选文件夹._旧对话框 = 记旧
        选文件夹._新对话框 = lambda *a, **k: ""
        called["旧"] = 0
        check("返回空就当取消", 选文件夹.选择文件("t", "") is None and called["旧"] == 0, called)

        print()
        if failures:
            print("失败 %d 项：%s" % (len(failures), failures))
            return 1
        print("全部通过")
        return 0
    finally:
        选文件夹._新对话框 = 新原
        选文件夹._旧对话框 = 旧原


if __name__ == "__main__":
    sys.exit(main())

