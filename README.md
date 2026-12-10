# 工匠编辑器

能用于原版Minecraft 1.20.1的原版工作台 / 熔炉 / 锻造台，或者萃纮模组的 工匠台/修理台。不用写代码，要么直接点或者直接拖。

[![下载](https://img.shields.io/badge/下载-Windows%20安装包-2ea44f?style=for-the-badge&logo=windows)](https://github.com/A177-Narrow-field/cuihom-editor/releases/latest/download/Cuihom-Editor-Setup.exe)

Windows 10 / 11。点上面的按钮下载，双击安装包，直接点「下一步」就好了不用装 Java

> 要改代码 / 让 AI 改：先读 [代码索引.md](代码索引.md)，那里写了文件分工、每个功能在哪个函数、改之前必须守的规则和怎么自测。

<br>
<br>
<br>

## 基础操作
选完游戏目录会自动认出来（用来显示物品的中文名和图标）


1.双击打开，选工作区。

2.选好工作区如果是模组项目会直接识别，也可以直接导入jar（模组/游戏版本都支持）。

3.摆好以后**按住「保存」0.25 秒**，会弹「另存为」让你挑位置。想直接改回原来那个文件：按着 Shift 按住 1 秒（按钮会变成「覆盖」）；按着 Shift 按住「清空」1 秒 = 连文件一起删掉



## 基础按键

1.键盘可以选上下左右移框（wsad）。

2.右键菜单有些功能。

3.Shift 点物品可以快速放入 / 删除；格子都满了（原版切石机、熔炉这种格数固定的台子）就直接换掉你选中的那一格；清空按钮按着 Shift 会变「删除」

4.ctrl+c复制，ctrl+v粘贴


## 它能做什么

- **摆配方**：原版工作台 3×3、熔炉、高炉、烟熏炉、营火、切石机、锻造台、工匠台 5×5（有形状 / 无形状）、修理台
- **别的模组的配方**：编辑器不认识的台子（别的模组自定义的那种），载入后直接改 json，保存时原样写回去
- **编掉落**：箱子、方块、实体、考古的掉落表（编辑器里叫「战利品表」）—— 出什么、多少几率、一次几个
- **解锁进度**：让这条配方出现在玩家的配方书里
- **查用途**：一件物品被哪条配方当材料、哪条配方做它、哪张表会掉它、哪个修理台修它
- **看现成的**：配方库、战利品库里能翻你这个文件夹和原版游戏里现成的内容，选中「载入编辑器」就能接着改
- **直接看模组 jar**：不用解压，贴图和中文名照样有（jar 只能看，改完另存成文件夹）

## 会不会把我的文件改坏

不会。编辑器平时只是读，只有你按住「保存」才写文件；重名会自动加个数字，不会悄悄把原来那份盖掉——真要覆盖得按着 Shift 按住 1 秒。改坏了再改回来就行。

## 常见问题

**Q：要装 Java 吗？**
不用。这是独立的 Windows 程序，安装包里什么都有。

**Q：保存了，游戏里怎么没变化？**
保存的位置要是游戏真正读的那个文件夹。数据包的话，一般是存档里的 `datapacks/你的包/data/…`；整合包的话，是整合包自己的 `data/…`。

**Q：打不开，或者一闪就没了？**
在文件夹窗口最上面的地址栏里粘贴 `%APPDATA%\工匠编辑器` 回车，打开里面的 `启动日志.txt`，最后几行会写原因。把这个文件发给我也行。

**Q：有新版本了怎么更新？**
顶栏会提示，点「更新」自己下载安装，你保存过的配置都留着。不想更新点「稍后」；点版本号能随时手动查。

**Q：怎么卸载？**
开始菜单 →「工匠编辑器」→ 右键卸载，或者从 Windows 的「应用」里卸。程序文件和配置会一起清掉，你的配方文件不动。



## 许可证

MIT，见 [LICENSE](LICENSE)

[![release](https://img.shields.io/github/v/release/A177-Narrow-field/cuihom-editor?label=release)](https://github.com/A177-Narrow-field/cuihom-editor/releases) [![downloads](https://img.shields.io/github/downloads/A177-Narrow-field/cuihom-editor/total?label=downloads)](https://github.com/A177-Narrow-field/cuihom-editor/releases) [![license](https://img.shields.io/github/license/A177-Narrow-field/cuihom-editor)](LICENSE) ![platform](https://img.shields.io/badge/platform-Windows%2010%2B-blue)
