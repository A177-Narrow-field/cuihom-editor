# 工匠台配方编辑器

Minecraft 1.20.1 萃纮模组的配方编辑器：5×5 格子摆好，右边实时出 json，直接写回数据包。

[![下载](https://img.shields.io/badge/下载-Windows%20安装包-2ea44f?style=for-the-badge&logo=windows)](https://github.com/A177-Narrow-field/cuihom-recipe-editor/releases/latest/download/Cuihom-RecipeEditor-Setup.exe)

[![release](https://img.shields.io/github/v/release/A177-Narrow-field/cuihom-recipe-editor?label=release)](https://github.com/A177-Narrow-field/cuihom-recipe-editor/releases)
[![downloads](https://img.shields.io/github/downloads/A177-Narrow-field/cuihom-recipe-editor/total?label=downloads)](https://github.com/A177-Narrow-field/cuihom-recipe-editor/releases)
[![license](https://img.shields.io/github/license/A177-Narrow-field/cuihom-recipe-editor)](LICENSE)
![platform](https://img.shields.io/badge/platform-Windows%2010%2B-blue)

Windows 10 以上，装完直接能用，不用装 Python。安装位置可以改，开始菜单有快捷方式，卸载不留残留。

## 用法

1. 打开后点右上角 **加文件夹**，选要编辑的数据包目录（里面有 `data/<命名空间>/recipes/`）
2. 左摆格子，右挑物品，点保存写回
3. 游戏目录一般自动认出来，不认就点 **选择…**，原版中文名和贴图从那里取

支持工匠台 5×5、原版合成 3×3、熔炉、高炉、烟熏炉、营火、锻造台。

战利品表也在「编辑」页签里编：类型下拉选「战利品表 · 考古 / 方块 / 箱子 / 实体…」就行，可疑沙粒、可疑沙子的考古掉落就是考古那项。左边的「战利品表」页签用来浏览原版和工区的表，选中后点「载入编辑器」。

有新版本时顶栏会提示，点「更新」自动下载并覆盖安装，工作区配置都留着；不想更新点「稍后」，点版本号也能随时查。

## 从源码跑

```
pip install -r requirements.txt
python 启动器.py
```

仓库里只有程序本身；打包、测试、生成图标、安装包脚本在仓库外的 `配方编辑器开发工具\`，
发版跑那里的 `发布.py`（打包 + 推 tag + 传 Release 一条龙）。

## 许可证

MIT，见 [LICENSE](LICENSE)
