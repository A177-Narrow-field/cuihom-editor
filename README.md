# 工匠编辑器

在电脑上点点鼠标，就能做 Minecraft 1.20.1 的配方 —— 萃纮模组的工匠台，原版的工作台 / 熔炉 / 锻造台都能编，不用写代码，也不用记格式。

[![下载](https://img.shields.io/badge/下载-Windows%20安装包-2ea44f?style=for-the-badge&logo=windows)](https://github.com/A177-Narrow-field/cuihom-editor/releases/latest/download/Cuihom-Editor-Setup.exe)

Windows 10 / 11。点上面的按钮下载，双击安装包，一路点「下一步」就好 —— 不用装 Java，也不用装 Python。

<br>
<br>
<br>
<br>

---

## 第一次打开，按这三步走

1. **双击**桌面上的「工匠编辑器」。
2. 点右上角的 **＋ 加文件** → **选文件夹…**，选你放配方的那个文件夹（打开它，里面有个叫 `data` 的文件夹就对了）。手里只有 `.jar` 也行，一样能看能改，改完会另存成文件夹。
3. 右边是物品栏：点一件物品，再点左边的格子，就放进去了。摆好以后点 **保存到…**，挑个位置存下来。

游戏目录会自动认出来（用来显示物品的中文名和图标）。没认出来就点 **选择…** 手动选一次，以后它都记得。

## 它能做什么

- **摆配方**：工匠台 5×5（有形状 / 无形状）、修理台、原版工作台 3×3、熔炉、高炉、烟熏炉、营火、锻造台
- **编掉落**：箱子、方块、实体、考古的掉落表（编辑器里叫「战利品表」）—— 出什么、多少几率、一次几个
- **解锁进度**：让这条配方出现在玩家的配方书里
- **查用途**：一件物品被哪条配方当材料、哪条配方做它、哪张表会掉它、哪个修理台修它
- **看现成的**：配方库、战利品库里能翻你这个文件夹和原版游戏里现成的内容，选中「载入编辑器」就能接着改
- **直接看模组 jar**：不用解压，贴图和中文名照样有（jar 只能看，改完另存成文件夹）

## 会不会把我的文件改坏

不会。编辑器平时只是读，只有你点「保存到…」才写文件；写之前还会问一句：这个文件已经有了，是覆盖，还是换个名字存新的。改坏了再改回来就行。

## 常见问题

**Q：要装 Java 吗？**
不用。这是独立的 Windows 程序，安装包里什么都有。

**Q：保存了，游戏里怎么没变化？**
保存的位置要是游戏真正读的那个文件夹。数据包的话，一般是存档里的 `datapacks/你的包/data/…`；整合包的话，是整合包自己的 `data/…`。

**Q：打不开，或者一闪就没了？**
在文件夹窗口最上面的地址栏里粘贴 `%APPDATA%\工匠编辑器` 回车，打开里面的 `启动日志.txt`，最后几行会写原因。把这个文件发给我也行。

**Q：电脑上没装 Minecraft 能用吗？**
能，只是物品没有中文名和图标，会显示成 `minecraft:apple` 这种 id。

**Q：有新版本了怎么更新？**
顶栏会提示，点「更新」自己下载安装，你保存过的配置都留着。不想更新点「稍后」；点版本号能随时手动查。

**Q：怎么卸载？**
开始菜单 →「工匠编辑器」→ 右键卸载，或者从 Windows 的「应用」里卸。程序文件和配置会一起清掉，你的配方文件不动。

## 从源码跑（给开发者）

```
pip install -r requirements.txt
python 启动器.py
```

仓库里只有程序本身；打包、测试、生成图标、安装包脚本在仓库外的 `工匠编辑器开发工具\`，发版跑那里的 `发布.py`（打包 + 推 tag + 传 Release 一条龙）。

## 许可证

MIT，见 [LICENSE](LICENSE)

[![release](https://img.shields.io/github/v/release/A177-Narrow-field/cuihom-editor?label=release)](https://github.com/A177-Narrow-field/cuihom-editor/releases) [![downloads](https://img.shields.io/github/downloads/A177-Narrow-field/cuihom-editor/total?label=downloads)](https://github.com/A177-Narrow-field/cuihom-editor/releases) [![license](https://img.shields.io/github/license/A177-Narrow-field/cuihom-editor)](LICENSE) ![platform](https://img.shields.io/badge/platform-Windows%2010%2B-blue)
