#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""同名保存的冲突处理：先 409 问一句，再按 overwrite / auto_suffix 落地。

    python test_保存冲突.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
根 = os.path.dirname(HERE)
PORT = 8810


def 起服务(workspace):
    proc = subprocess.Popen([sys.executable, os.path.join(根, "服务.py"),
                             "--port", str(PORT), "--no-browser",
                             "--workspace", workspace],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(40):
        time.sleep(0.3)
        try:
            urllib.request.urlopen("http://127.0.0.1:%d/api/state" % PORT, timeout=1)
            return proc
        except Exception:
            continue
    raise SystemExit("服务没起来")


def 开():
    opener = urllib.request.build_opener()
    response = opener.open("http://127.0.0.1:%d/" % PORT)
    cookie = response.headers.get("Set-Cookie", "").split(";")[0]
    response.read()
    return opener, cookie


def 存(opener, cookie, body):
    data = json.dumps(body).encode("utf-8")
    request = urllib.request.Request("http://127.0.0.1:%d/api/save" % PORT, data=data,
                                     headers={"Content-Type": "application/json",
                                              "Cookie": cookie})
    try:
        with opener.open(request) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8"))


def main():
    work = tempfile.mkdtemp()
    try:
        os.makedirs(os.path.join(work, "data", "cuihom", "loot_tables"))
        with open(os.path.join(work, "pack.mcmeta"), "w", encoding="utf-8") as handle:
            handle.write('{"pack": {"pack_format": 15, "description": "t"}}')
        with open(os.path.join(work, "data", "cuihom", "loot_tables", "dig.json"),
                  "w", encoding="utf-8") as handle:
            handle.write('{"type": "minecraft:archaeology", "pools": []}')

        proc = 起服务(work)
        try:
            opener, cookie = 开()
            base = {"kind": "loot", "ns": "cuihom", "folder": "", "name": "dig",
                    "root": work,
                    "json": {"type": "minecraft:archaeology", "pools": []}}

            status, body = 存(opener, cookie, base)
            print("同名保存 ->", status, json.dumps(body, ensure_ascii=False))
            assert status == 409 and body.get("exists") and body.get("rel"), body

            status, body = 存(opener, cookie, dict(base, auto_suffix=True))
            print("加数字 ->", status, body.get("rel"))
            assert status == 200 and body["rel"].endswith("dig1.json"), body

            status, body = 存(opener, cookie, dict(base, overwrite=True))
            print("覆盖 ->", status, body.get("rel"))
            assert status == 200 and body["rel"].endswith("dig.json"), body

            print("全部通过")
            return 0
        finally:
            proc.terminate()
            proc.wait(timeout=10)
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())


