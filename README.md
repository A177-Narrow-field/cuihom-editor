# 工匠编辑器

Minecraft 1.20.1 萃纮模组的配方 / 战利品表编辑器。左边摆格子，右边出 json，点保存写回数据包。

[![下载](https://img.shields.io/badge/下载-Windows%20安装包-2ea44f?style=for-the-badge&logo=windows)](https://github.com/A177-Narrow-field/cuihom-editor/releases/latest/download/Cuihom-Editor-Setup.exe)

[![release](https://img.shields.io/github/v/release/A177-Narrow-field/cuihom-editor?label=release)](https://github.com/A177-Narrow-field/cuihom-editor/releases)
[![downloads](https://img.shields.io/github/downloads/A177-Narrow-field/cuihom-editor/total?label=downloads)](https://github.com/A177-Narrow-field/cuihom-editor/releases)
[![license](https://img.shields.io/github/license/A177-Narrow-field/cuihom-editor)](LICENSE)
![platform](https://img.shields.io/badge/platform-Windows%2010%2B-blue)

Windows 10 以上，安装包自带运行环境，不用装 Python。

<br>
<br>
<br>
<br>

---

## 能做什么

- **工匠台 5×5**：有形状 / 无形状；特殊合成还能绑配方纸（`/cuihom formula <id>`）
- **修理台**：目标（物品或标签）+ 一行一项材料 + 每份修多少、最低台子等级、经验、优先级
- **原版那几种**：工作台 3×3（有形状 / 无形状）、熔炉、高炉、烟熏炉、营火、锻造台
- **战利品表**：考古 / 方块 / 箱子 / 实体…，池子、权重、数量、条件、nbt、组条目都能编
- **解锁进度**：给配方生成 advancement（玩家拿到材料后配方书里解锁），存到自己挑的数据包位置
- **配方库 / 战利品库**：浏览工作区和原版现有的内容，选中「载入编辑器」就能接着改
- **反查搜索**：当结果、当材料、战利品、修理结果、修理材料五种。索引启动后就在后台按工作区分线程建，右键基本秒开；改完保存会自动重建
- **工作区**：数据包目录 / 模组项目目录，或者模组 jar（只读，贴图和中文名照样能用）；客户端 jar 当原版来源

编辑器平时只读，点「保存到…」才写盘；改错也不会顺手把原文件改坏。有新版时顶栏会提示，点「更新」自动下载覆盖安装，工作区配置都留着。

## 怎么用

1. 打开后点「＋ 加文件」：选文件夹（数据包 / 项目目录）或者选 jar
2. 左边摆格子，右边点物品放进去，也可以直接把右边物品拖到格子上
3. 点「保存到…」写回工作区；jar 工作区写不进去，会另存到你挑的数据包
4. 游戏目录一般自动认出来，用来取原版中文名和贴图；不认就点「选择…」

## 操作小抄

- **右键物品**：删除、复制、粘贴、连放、候选、数量、反查搜索
- **连放**：开着点格子 / 中心格 / 材料行 / 产物 / 掉落，连续填同一件；中键点物品也能直接开连放；换成别的物品点一下就换刷子
- **候选**：开着放进去的是“其中任意一种”材料
- **删东西**：按住 Shift 点格子 / 中心格 / 材料行 / 产物 / 候选行 / 某条掉落 = 直接删；按住 Shift 点「清空」= 立刻清（不按要按住 1 秒）
- **键盘**：方向键 / WASD 挪选中框，格子、中心格、材料行、产物能一路挪过去；候选行、掉落、两个库的列表也认方向键
- **剪贴板**：选中格子后 Ctrl+C / Ctrl+V 复制粘贴整格（含候选和数量）
- **json**：右栏平时只读，点「编写」能直接改，改完点「应用」按这段 json 重画界面
- **反查结果**：点一条跳过去，面板不关；按住 Shift 点 = 跳过去顺便把面板关掉

## 安装

- 下载上面的安装包（`Cuihom-Editor-Setup.exe`），运行即可；安装位置能改
- 有开始菜单快捷方式，卸载会把程序文件和配置一起清掉
- 也可以从 [Releases](https://github.com/A177-Narrow-field/cuihom-editor/releases) 里挑历史版本

## 从源码跑

```
pip install -r requirements.txt
python 启动器.py
```

仓库里只有程序本身；打包、测试、生成图标、安装包脚本在仓库外的 `工匠编辑器开发工具\`，
发版跑那里的 `发布.py`（打包 + 推 tag + 传 Release 一条龙）。

## 许可证

MIT，见 [LICENSE](LICENSE)
