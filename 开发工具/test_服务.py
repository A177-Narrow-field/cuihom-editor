# -*- coding: utf-8 -*-
# 服务端冒烟测试：python test_服务.py（起一个真进程，按浏览器的方式走一遍接口）
# 改了 服务.py / 工作区.py / 来源.py 都要跑：保存凭据、rel 取配方、物品表、贴图这几条最容易断。
# -*- coding: utf-8 -*-
"""服务端冒烟测试：起一个真进程，按浏览器的方式走一遍接口。"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from http.cookiejar import CookieJar

HERE = os.path.dirname(os.path.abspath(__file__))
根 = os.path.dirname(HERE)
sys.path.insert(0, 根)
PORT = 8799
failures = []


def check(name, cond, extra=""):
    if cond:
        print("  ok   " + name)
    else:
        failures.append(name)
        print("  FAIL " + name + ("  " + str(extra) if extra else ""))


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


def opener():
    jar = CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)), jar


def get(op, path, raw=False):
    with op.open("http://127.0.0.1:%d%s" % (PORT, path), timeout=30) as response:
        body = response.read()
        return response.status, (body if raw else json.loads(body.decode("utf-8")))


def post(op, path, payload):
    data = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request("http://127.0.0.1:%d%s" % (PORT, path), data=data,
                                     headers={"Content-Type": "application/json"},
                                     method="POST")
    try:
        with op.open(request, timeout=30) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8"))


def main():
    temp = tempfile.mkdtemp(prefix="srv_test_")
    pack = os.path.join(temp, "pack")
    write(os.path.join(pack, "pack.mcmeta"), '{"pack":{"pack_format":15}}')
    rel = "cuihom/recipes/tools/workbench_a.json"
    write(os.path.join(pack, "data", rel),
          json.dumps({"type": "cuihom:workbench", "formula": "cuihom:paper",
                      "results": [{"item": "minecraft:apple", "count": 1}]}, ensure_ascii=False))
    gradle = os.path.join(os.path.expanduser("~"), ".gradle", "caches", "forge_gradle")

    env = dict(os.environ)
    env["APPDATA"] = temp          # 别碰真配置
    env["PYTHONIOENCODING"] = "utf-8"
    proc = subprocess.Popen(
        [sys.executable, os.path.join(根, "服务.py"), "--no-browser", "--port", str(PORT),
         "--workspace", pack, "--game-dir", gradle],
        cwd=根, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        op, jar = opener()
        for _ in range(60):
            try:
                get(op, "/api/state")
                break
            except Exception:
                time.sleep(0.25)
        else:
            out = proc.stdout.read().decode("utf-8", "replace") if proc.stdout else ""
            print(out)
            print("服务没起来")
            return 1

        print("[1] 页面与凭据")
        status, html = get(op, "/", raw=True)
        check("首页 200", status == 200, status)
        check("首页有标题", "工匠台" in html.decode("utf-8", "replace"))
        check("拿到凭据 cookie", any(c.name == "cuihom_editor" for c in jar), "cookie")
        status, icon = get(op, "/favicon.ico", raw=True)
        check("图标能取到", status == 200 and icon[:4] in (b"\x00\x00\x01\x00", b"\x89PNG"),
              icon[:4])

        print("[2] 状态与配方")
        status, state = get(op, "/api/state")
        check("状态里有工作区", os.path.normpath(state["workspace"]) == os.path.normpath(pack),
              state.get("workspace"))
        check("状态里有版本号", bool(state.get("version")), state.get("version"))
        status, listed = get(op, "/api/recipes")
        check("扫到 1 条", listed["count"] == 1, listed["count"])
        entry = listed["recipes"][0]
        check("配方 id", entry["id"] == "cuihom:tools/workbench_a", entry["id"])
        status, detail = get(op, "/api/recipe?rel=" + urllib.parse.quote(entry["rel"]))
        check("按 rel 取到配方", detail["json"]["type"] == "cuihom:workbench", detail)
        status, detail2 = get(op, "/api/recipe?src=project&id=" + urllib.parse.quote(entry["id"]))
        check("旧的 src+id 也认", detail2["json"]["type"] == "cuihom:workbench", detail2)

        print("[3] 保存")
        no_cookie, _ = opener()
        status, payload = post(no_cookie, "/api/save", {"rel": entry["rel"], "json": {"type": "x"}})
        check("没凭据写不了", status == 403, (status, payload))
        status, payload = post(op, "/api/save", {
            "rel": entry["rel"], "overwrite": True,
            "json": {"type": "cuihom:workbench", "results": [{"item": "minecraft:stone", "count": 5}]}})
        check("覆盖保存成功", status == 200 and payload.get("ok"), (status, payload))
        with open(os.path.join(pack, "data", rel), encoding="utf-8") as handle:
            written = json.load(handle)
        check("文件真被改了", written["results"][0]["item"] == "minecraft:stone", written)
        status, payload = post(op, "/api/save", {"ns": "cuihom", "folder": "tools", "name": "brand_new",
                                                 "json": {"type": "cuihom:workbench"}})
        check("新建成功", status == 200, (status, payload))
        check("新文件落地", os.path.isfile(os.path.join(pack, "data", "cuihom", "recipes", "tools",
                                                       "brand_new.json")))
        status, listed = get(op, "/api/recipes")
        check("列表变 2 条", listed["count"] == 2, listed["count"])
        status, listed = get(op, "/api/recipes?refresh=1")
        check("刷新也是 2 条", listed["count"] == 2, listed["count"])

        print("[4] 物品与贴图")
        start = time.time()
        status, items = get(op, "/api/items")
        cost = time.time() - start
        check("物品表非空", len(items["items"]) > 200, "耗时 %.1fs 共 %d 个" % (cost, len(items["items"])))
        check("物品有中文名", any(i["name"] == "苹果" for i in items["items"]),
              [i["name"] for i in items["items"][:5]])
        check("有标签表", isinstance(items["tags"], list) and len(items["tags"]) > 10,
              len(items["tags"]))
        status, png = get(op, "/api/tex?ns=minecraft&path=textures/item/apple.png", raw=True)
        check("贴图是 PNG", png[:8] == b"\x89PNG\r\n\x1a\n", png[:8])
        status, items2 = get(op, "/api/items?refresh=1")
        check("第二次拉物品表不炸", len(items2["items"]) == len(items["items"]))

        print("[5] 多工作区与原版配方")
        pack2 = os.path.join(temp, "pack2")
        rel2 = "testmod/recipes/sticks.json"
        write(os.path.join(pack2, "data", rel2),
              json.dumps({"type": "cuihom:workbench",
                          "results": [{"item": "minecraft:stick", "count": 4}]}))
        status, payload = post(op, "/api/config", {"workspaces": [pack, pack2]})
        check("加第二份工作区", status == 200 and len(payload["state"]["workspaces"]) == 2,
              (status, payload.get("state", {}).get("workspaces")))
        status, listed = get(op, "/api/recipes")
        check("两份目录的配方都在", listed["count"] == 3, listed["count"])
        check("原版配方也列出来了", listed["vanilla_count"] > 500, listed.get("vanilla_count"))
        shorts = [r for r in listed["recipes"] if r["src"] == "project"]
        check("每条带根路径", all(r.get("root") for r in shorts), shorts[:1])
        vanilla = [r for r in listed["recipes"] if r["src"] == "vanilla"][0]
        status, detail = get(op, "/api/recipe?src=vanilla&rel=" + urllib.parse.quote(vanilla["rel"]))
        check("原版配方能读", detail.get("readonly") is True and detail["json"].get("type"),
              detail.get("id"))
        # 带 root 保存：写进 pack2 而不是默认的 pack
        status, payload = post(op, "/api/save", {
            "root": pack2, "ns": "testmod", "folder": "", "name": "from_ui",
            "json": {"type": "cuihom:workbench", "results": []}})
        check("按 root 保存成功", status == 200 and os.path.normpath(payload.get("root", "")) ==
              os.path.normpath(pack2), payload)
        check("文件落在 pack2", os.path.isfile(os.path.join(pack2, "data", "testmod", "recipes",
                                                          "from_ui.json")))
        # 移除第二份
        status, payload = post(op, "/api/workspace/remove", {"path": pack2})
        check("移除工作区", status == 200 and len(payload["state"]["workspaces"]) == 1,
              payload.get("state", {}).get("workspaces"))
        status, listed = get(op, "/api/recipes")
        check("移除后只剩第一份", listed["count"] == 2, listed["count"])

        print("[6] 指定客户端 jar")
        gradle_client = os.path.join(
            os.path.expanduser("~"), ".gradle", "caches", "forge_gradle",
            "minecraft_repo", "versions", "1.20.1", "client.jar")
        if os.path.isfile(gradle_client):
            status, payload = post(op, "/api/config", {"client_jar": gradle_client})
            check("指定 jar 成功", status == 200 and payload.get("state", {}).get("vanilla_version"),
                  (status, payload.get("state", {}).get("vanilla_version")))
            check("版本认出来了",
                  payload["state"]["vanilla_version"].startswith("1.20"),
                  payload["state"]["vanilla_version"])
            status, listed = get(op, "/api/recipes")
            check("指定后原版配方还在", listed["vanilla_count"] > 500, listed["vanilla_count"])
            # 拿一个有 assets 但没有 apple 模型的假 jar：应当被拒
            fake = os.path.join(temp, "fake.jar")
            with zipfile.ZipFile(fake, "w") as archive:
                archive.writestr("assets/minecraft/lang/zh_cn.json", "{}")
            status, payload = post(op, "/api/config", {"client_jar": fake})
            check("不是客户端 jar 就拒绝", status == 400, (status, payload))
        else:
            print("  skip 本机没有 gradle client.jar")

        print("[7] 设置")
        status, payload = post(op, "/api/config", {"game_dir": gradle})
        check("改游戏目录", status == 200 and payload.get("ok"), (status, payload))
        status, state = get(op, "/api/state")
        check("设置记住了", os.path.normpath(state["game_dir"]) == os.path.normpath(gradle),
              state.get("game_dir"))

        print()
        if failures:
            print("失败 %d 项：%s" % (len(failures), failures))
            return 1
        print("全部通过")
        return 0
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(temp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())


