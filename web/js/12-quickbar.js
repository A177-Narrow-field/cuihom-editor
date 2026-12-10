'use strict';
// ==== 区块：快捷栏（左边那排小格子，相当于画画的调色盘） ====
// 存的是物品 id 本身，所以跟工作区无关：换个配方照样点着用。
// 格子数 = 行数 × 「一行能塞几个」。一行塞几个是量出来的（量 .qb-slots 的宽，扣掉把手/叉/gap），
// 铺完再用 校正每行() 按 scrollWidth 自检一格，所以多宽的窗口都刚好铺满一行。
// 放进去：从右边列表 / 格子里拖到槽上；用：点=拿着，Shift 点=放进选中格，中键=连放；
// 清掉：右键按住 0.5 秒 / Shift+右键 / 右键菜单那格；删行：每行右端那个 ×。
// 换整行：拖每行左端的 ⠿ 把手。左上角三角折叠（折叠只留第一行）。
var 快捷栏 = {
    槽: [],
    键: 'cuihom.quickbar',
    键行: 'cuihom.quickbar.rows',
    键折: 'cuihom.quickbar.fold',
    行数: 1,
    折叠: false,
    最少行: 1,
    最多行: 8,
    每行: 0,
    格宽: 30,
    格缝: 4,
    兜底每行: 12,
    上限格: 400          // 只是数组兜底；真正用几格 = 每行几个 × 行数
};

function 快捷栏读() {
    var 存 = [];
    try {
        存 = JSON.parse(window.localStorage.getItem(快捷栏.键) || '[]') || [];
    } catch (e) {
        存 = [];
    }
    var 出 = [];
    for (var i = 0; i < 快捷栏.上限格; i++) {
        出.push(typeof 存[i] === 'string' && 存[i] ? 存[i] : '');
    }
    快捷栏.槽 = 出;
    var 行 = parseInt(window.localStorage.getItem(快捷栏.键行) || '1', 10);
    快捷栏.行数 = Math.max(快捷栏.最少行, Math.min(快捷栏.最多行, 行 || 1));
    快捷栏.折叠 = window.localStorage.getItem(快捷栏.键折) === '1';
    // localStorage 是 WebView2 自己的存储：换机器、清缓存、换 exe 目录都可能没有。
    // 再跟服务端那份 %APPDATA%\工匠编辑器\快捷栏.json 对一次：盘上有就用盘上的，
    // 盘上没有就把本地这份推上去（老用户的快捷栏不用重新摆）。
    getJson('/api/quickbar').then(function (data) {
        var 盘 = data && data.quickbar;
        if (盘 && Array.isArray(盘.槽) && 盘.槽.filter(Boolean).length) {
            装快捷栏(盘);
            快捷栏存();
            渲染快捷栏();
            return;
        }
        if (快捷栏.槽.filter(Boolean).length) {
            快捷栏存();
        }
    }).catch(function () {
        // 拉不到就用本地这份，别挡着界面
    });
}
function 装快捷栏(盘) {
    var 出 = [];
    var 源 = (盘 && 盘.槽) || [];
    for (var i = 0; i < 快捷栏.上限格; i++) {
        出.push(typeof 源[i] === 'string' && 源[i] ? 源[i] : '');
    }
    快捷栏.槽 = 出;
    var 行 = parseInt(盘 && 盘.行数, 10);
    快捷栏.行数 = Math.max(快捷栏.最少行, Math.min(快捷栏.最多行, 行 || 1));
    快捷栏.折叠 = !!(盘 && 盘.折叠);
}
var 快捷栏存待 = 0;
function 快捷栏存() {
    try {
        window.localStorage.setItem(快捷栏.键, JSON.stringify(快捷栏.槽));
        window.localStorage.setItem(快捷栏.键行, String(快捷栏.行数));
        window.localStorage.setItem(快捷栏.键折, 快捷栏.折叠 ? '1' : '0');
    } catch (e) {
        // 浏览器不让存就算了，这一轮照样能用
    }
    // 再落一份到磁盘（%APPDATA%\工匠编辑器\快捷栏.json）：拖一下别存一次盘，攒 400ms
    if (快捷栏存待) {
        clearTimeout(快捷栏存待);
    }
    快捷栏存待 = setTimeout(function () {
        快捷栏存待 = 0;
        postJson('/api/quickbar', {
            槽: 快捷栏.槽,
            行数: 快捷栏.行数,
            折叠: 快捷栏.折叠
        }).catch(function () { });
    }, 400);
}
// 一行能放几个。量的时候只量「别的兄弟」（三角、标题、两个行按钮）——它们宽度固定；
// 反过来直接量 .qb-slots 会自己打转：格子越多它越宽、越宽又算出更多格子。
// 折叠时容器宽是 0，量不到，就沿用上次记在 快捷栏.每行 里的数。
function 每行格数() {
    var 条 = $('quickBar');
    var 盒 = $('qbSlots');
    if (条 && 盒 && !盒.hidden) {
        var 占 = 0;
        var 个数 = 0;
        Array.prototype.forEach.call(条.children, function (子) {
            个数++;
            if (子 === 盒 || 子.hidden) {
                return;
            }
            占 += 子.getBoundingClientRect().width;
        });
        // .quick-bar 的 gap 是 8px；兄弟之间的缝要一起扣掉，再留 2px 安全边，
        // 否则算出来正好偏一格，最后一格会被挤到下一行
        // 每行左端 14px 的把手、右端 22px 的 ×，加上它们各自的 4px 缝，一起扣掉
        var 宽 = 条.clientWidth - 占 - 8 * (个数 - 1) - 2 - (14 + 4) - (22 + 4);
        if (宽 > 60) {
            快捷栏.每行 = Math.max(4, Math.min(30,
                Math.floor((宽 + 快捷栏.格缝) / (快捷栏.格宽 + 快捷栏.格缝))));
        }
    }
    return 快捷栏.每行 || 快捷栏.兜底每行;
}
function 快捷栏容量() {
    // 就是「每行几个 × 行数」，别再拿一个小上限去截：截了最后一行就只剩半个（甚至只剩个叉）
    return 每行格数() * 快捷栏.行数;
}
function 快槽存(号, id) {
    if (!号 || 号 < 1 || 号 > 快捷栏.上限格) {
        return;
    }
    快捷栏.槽[号 - 1] = id || '';
    快捷栏存();
    渲染快捷栏();
}
// Shift 点物品栏那件 / 或者想在别处塞进来：找最左边一个空位
function 加进快捷栏(id) {
    if (!id) {
        return 0;
    }
    var 容量 = 快捷栏容量();
    for (var i = 0; i < 容量; i++) {
        if (!快捷栏.槽[i]) {
            快槽存(i + 1, id);
            $('banner').textContent = '放进快捷栏第 ' + (i + 1) + ' 格：' + displayName(id);
            return i + 1;
        }
    }
    $('banner').textContent = '这一排都满了：点「＋行」加一行，或者右键按住 0.5 秒清掉一格';
    return 0;
}
function 快捷栏渲染() {
    var 盒 = $('qbSlots');
    if (!盒) {
        return;
    }
    var 折 = $('qbFold');
    var 加 = $('qbRowAdd');
    // 1) 先把显隐定好：量宽度时要算上「＋行 在不在」，不然展开那一刻会多量出一截
    盒.hidden = false;
    if (加) {
        加.hidden = 快捷栏.折叠;
    }
    // 2) 再算容量，按行铺格子；每行右端挂一个 ×（长按 0.5 秒或 Shift 点删这一行）
    //    折叠时只铺第一行（收起也要看得见最上面那一行），别的行不画
    var 每 = 每行格数();
    var 铺几行 = 快捷栏.折叠 ? 1 : 快捷栏.行数;
    // 容量就是「每行几个 × 行数」，别再用小上限去截：一截最后一行只剩一两个格，
    // 再往后干脆只剩个叉（用户看到的「加多行以后最后几行空的」就是这个）
    var 容量 = 快捷栏容量();
    var 有内容 = 快捷栏.槽.slice(0, 容量).filter(Boolean).length;
    var html = '';
    for (var 行 = 0; 行 < 铺几行; 行++) {
        html += '<div class="qb-row" data-qbrowi="' + (行 + 1) + '">';
        if (!快捷栏.折叠) {
            // 左边这个小把手专门用来「整行拖走换行」，拖它别拖格子
            html += '<span class="qb-grip" data-qbgrip="' + (行 + 1) +
                '" title="拖我换整行（拖到别的行上就换过来）">⠿</span>';
        }
        for (var 列 = 0; 列 < 每; 列++) {
            var i = 行 * 每 + 列;
            if (i >= 快捷栏.上限格) {
                break;
            }
            var id = 快捷栏.槽[i];
            var 选中 = id && (state.选品 === id || state.brush === id) ? ' on' : '';
            html += '<button class="qb-slot' + 选中 + '" data-qb="' + (i + 1) + '"' +
                (id ? ' data-item="' + esc(id) + '" title="' + esc(displayName(id)) +
                    '（点一下拿着用 / Shift 点=放进选中格 / 连放开着时点它=换刷子 / ' +
                    '中键=直接连放 / 右键按住 0.5 秒=清掉）"' :
                    ' title="空着：把物品拖进来"') +
                '>' + (id ? iconMark(id) : '<span class="qb-empty">·</span>') + '</button>';
        }
        if (!快捷栏.折叠) {
            html += '<button class="qb-rowdel" data-qbrow="' + (行 + 1) +
                '" title="按住 0.5 秒（或 Shift 点）删掉这一行">×</button>';
        }
        html += '</div>';
    }
    盒.innerHTML = html;
    // 3) 最后是按钮状态和说明文字
    if (折) {
        折.textContent = 快捷栏.折叠 ? '▸' : '▾';
        折.title = 快捷栏.折叠 ? '展开快捷栏（' + 快捷栏.行数 + ' 行 × ' + 每 + ' 格，' + 有内容 + ' 格在用）'
            : '收起快捷栏';
        折.setAttribute('aria-expanded', 快捷栏.折叠 ? 'false' : 'true');
    }
    if (加) {
        加.disabled = 快捷栏.行数 >= 快捷栏.最多行;
        加.title = '加一行（最多 ' + 快捷栏.最多行 + ' 行）';
    }
    // 提示不占横向空间：挂在格子的 title 上，鼠标停一下就能看到
    盒.title = '快捷栏 ' + 快捷栏.行数 + ' 行 × ' + 每 + ' 格，在用 ' + 有内容 +
        ' 格；拖物品进来存着，点一下拿着用';
    排校正();
}
// 铺完再量一次真的：多了就减一格、少了就加一格，自己收敛到「一行刚好放下」。
// 算宽度那套会被字号、滚动条、gap 的小数点带偏，靠这一步兜底，别指望一次算准。
var 待校正 = false;
function 排校正() {
    if (待校正) {
        return;
    }
    待校正 = true;
    window.requestAnimationFrame(function () {
        待校正 = false;
        校正每行();
    });
}
var 校正次数 = 0;
function 校正每行() {
    var 盒 = qbSlots;
    var 行 = 盒 ? 盒.querySelector('.qb-row') : null;
    if (!行 || !盒.clientWidth) {
        return;
    }
    if (校正次数 > 30) {
        return;      // 怎么调都合不上就别调了，免得来回弹
    }
    var 差 = 盒.clientWidth - 行.scrollWidth;
    if (差 < -1 && 快捷栏.每行 > 4) {
        快捷栏.每行 = 快捷栏.每行 - 1;
    } else if (差 >= 快捷栏.格宽 + 快捷栏.格缝 + 2 && 快捷栏.每行 < 30) {
        快捷栏.每行 = 快捷栏.每行 + 1;
    } else {
        校正次数 = 0;
        return;
    }
    校正次数++;
    快捷栏存();
    快捷栏渲染();
}
// 拖一个格子到另一个格子：两边都有东西就换位，目标空着就挪过去
function 换快槽(从, 到) {
    if (!从 || !到 || 从 === 到) {
        return;
    }
    var 甲 = 快捷栏.槽[从 - 1];
    var 乙 = 快捷栏.槽[到 - 1];
    if (!甲) {
        return;
    }
    快捷栏.槽[从 - 1] = 乙 || '';
    快捷栏.槽[到 - 1] = 甲;
    快捷栏存();
    渲染快捷栏();
    banner.textContent = 乙 ? '换好了：第 ' + 从 + ' 格 ↔ 第 ' + 到 + ' 格'
        : '挪到第 ' + 到 + ' 格了';
}
// 拖到某一行上（没对准具体格子）：放进这一行的第一个空位
function 进行里放(行号, id) {
    if (!id) {
        return false;
    }
    var 每 = 每行格数();
    var 起 = (行号 - 1) * 每;
    for (var i = 起; i < 起 + 每 && i < 快捷栏.上限格; i++) {
        if (!快捷栏.槽[i]) {
            快槽存(i + 1, id);
            banner.textContent = '放进第 ' + 行号 + ' 行第 ' + (i - 起 + 1) + ' 格：' + displayName(id);
            return true;
        }
    }
    banner.textContent = '第 ' + 行号 + ' 行满了';
    return false;
}
// 右键某格弹出的小菜单：清掉这一格 / 删这一行
var 快槽菜单 = { 号: 0, 点: { x: 0, y: 0 } };
function 关快槽菜单() {
    var 层 = qbMenu;
    if (层) {
        层.hidden = true;
    }
    快槽菜单.号 = 0;
}
function 开快槽菜单(号, 事件) {
    var 层 = qbMenu;
    if (!层) {
        return;
    }
    var id = 快捷栏.槽[号 - 1];
    快槽菜单.号 = 号;
    qbMenuHead.textContent = id ? displayName(id) + '（第 ' + 号 + ' 格）' : '第 ' + 号 + ' 格（空）';
    层.hidden = false;
    摆菜单(层, 事件.clientX, 事件.clientY);
    快槽菜单.点 = { x: 事件.clientX, y: 事件.clientY };
}
// 换两行：整行内容对调（拖把手拖出来的那一下）
function 换快捷栏行(甲, 乙) {
    if (!甲 || !乙 || 甲 === 乙) {
        return;
    }
    var 每 = 每行格数();
    for (var i = 0; i < 每; i++) {
        var a = (甲 - 1) * 每 + i;
        var b = (乙 - 1) * 每 + i;
        if (a >= 快捷栏.上限格 || b >= 快捷栏.上限格) {
            break;
        }
        var 甲物 = 快捷栏.槽[a];
        快捷栏.槽[a] = 快捷栏.槽[b];
        快捷栏.槽[b] = 甲物;
    }
    快捷栏存();
    渲染快捷栏();
    banner.textContent = '第 ' + 甲 + ' 行和第 ' + 乙 + ' 行换过来了';
}
// 删掉第 行 行：这一行清空，后面的行整体往上补（不留空洞）
function 删快捷栏行(行) {
    var 每 = 每行格数();
    var 起 = (行 - 1) * 每;
    var 止 = 起 + 每;
    var 剩 = 快捷栏.槽.filter(function (id, i) {
        return i < 起 || i >= 止;
    });
    for (var i = 0; i < 快捷栏.上限格; i++) {
        快捷栏.槽[i] = 剩[i] || '';
    }
    快捷栏.行数 = Math.max(快捷栏.最少行, 快捷栏.行数 - 1);
    快捷栏存();
    渲染快捷栏();
    $('banner').textContent = '删掉第 ' + 行 + ' 行，后面的往前挪了';
}function 渲染快捷栏() {
    快捷栏渲染();
}
function 折快捷栏() {
    快捷栏.折叠 = !快捷栏.折叠;
    快捷栏存();
    渲染快捷栏();
}
function 改快捷栏行数(加减) {
    var 新 = 快捷栏.行数 + 加减;
    新 = Math.max(快捷栏.最少行, Math.min(快捷栏.最多行, 新));
    if (新 === 快捷栏.行数) {
        $('banner').textContent = 加减 > 0
            ? '最多 ' + 快捷栏.最多行 + ' 行（再要就折叠起来分两屏用）'
            : '最少 ' + 快捷栏.最少行 + ' 行';
        return;
    }
    快捷栏.行数 = 新;
    快捷栏存();
    渲染快捷栏();
}
function 点快槽(号, event) {
    var id = 快捷栏.槽[号 - 1];
    // 连放开着 & 手里有刷子：点快捷栏就是「把刷子涂进这一格」
    // 想换刷子走右键菜单的「拿来连放」，别把两件事挤在同一个手势上
    if (state.brushMode && state.brush && id !== state.brush) {
        快槽存(号, state.brush);
        $('banner').textContent = '连放：把 ' + displayName(state.brush) + ' 放进第 ' + 号 + ' 格';
        return;
    }
    if (!id) {
        $('banner').textContent = '这一格空着：把右边列表（或格子里）的物品拖进来';
        return;
    }
    // Shift 点 = 跟物品栏里 Shift 点一样：直接放进选中/默认那一格
    if (event && event.shiftKey) {
        快速放入(id);
        return;
    }
    // 连放开着的时候，点快捷栏 = 换刷子（不用再回物品列表去找）
    if (state.brushMode) {
        中键取名字(id);
        渲染快捷栏();
        return;
    }
    选物品(id);
    渲染快捷栏();
}
// 中键点快捷栏那格：跟中键点物品一样，直接开连放
function 中键快槽(号) {
    var id = 快捷栏.槽[号 - 1];
    if (!id) {
        $('banner').textContent = '这一格空着：把右边列表（或格子里）的物品拖进来';
        return;
    }
    中键取名字(id);
    渲染快捷栏();
}
// 右键按住 0.5 秒的那一下：清掉这一格（跟别处一样，不给人一点就删的机会）
function 清快槽(号) {
    if (!快捷栏.槽[号 - 1]) {
        return;
    }
    快槽存(号, '');
    $('banner').textContent = '快捷栏第 ' + 号 + ' 格清掉了';
}
// 拖东西进来（06-dnd 的结束搬 也会调这个）
function 快槽接物品(号, id) {
    if (!id) {
        return false;
    }
    if (号 > 快捷栏容量()) {
        $('banner').textContent = '先点「＋行」加一行，才有这一格';
        return false;
    }
    快槽存(号, id);
    $('banner').textContent = '放进快捷栏第 ' + 号 + ' 格：' + displayName(id);
    return true;
}
(function () {
    快捷栏读();
    var 待 = null;
    window.addEventListener('resize', function () {
        // 窗口一变宽窄，一行能放几个就变了，重排一次（抖一下再算，别每像素都重画几十张图）
        if (待) {
            clearTimeout(待);
        }
        待 = setTimeout(function () {
            待 = null;
            渲染快捷栏();
        }, 150);
    });
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', 渲染快捷栏);
    } else {
        渲染快捷栏();
    }
})();