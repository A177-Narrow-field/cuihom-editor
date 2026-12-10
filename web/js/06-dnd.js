'use strict';
function 放置到掉落(poolIndex, rowIndex, 指定, 子号) {
    var id = 指定 || state.选品;
    if (!id) {
        return false;
    }
    var 条 = 掉落条目({ pool: poolIndex, entry: rowIndex });
    var 组 = 条 && LootCore.是组(条.kind);
    var 落在子条目 = 子号 !== undefined && 子号 !== null;
    state.选品 = null;
    state.lootSel = { pool: poolIndex, entry: rowIndex };
    if (落在子条目) {
        state.lootSel.child = 子号;
    }
    assign(id);
    renderTools();
    $('banner').textContent = (落在子条目 ? '已替换：'
        : 组 ? '已加进「' + 条目类型名(条.kind) + '」：' : '已放入：') + displayName(id);
    return true;
}
// 候选小窗里加一种（从右边列表拖到小窗上、或 Shift 点物品都走这儿）
function 加进候选(id) {
    var sel = 候选目标();
    if (!sel || !id) {
        return;
    }
    var cell = cellAt(sel.kind, sel.index);
    if (!cell || !cell.items) {
        cell = { items: [], count: 1 };
        setCellAt(sel.kind, sel.index, cell);
    }
    if (cell.items.indexOf(id) < 0) {
        cell.items.push(id);
    }
    renderAll();
    $('banner').textContent = '已加进候选：' + displayName(id);
}
function 拖放(id, 命中) {
    if (!id || !命中) {
        return;
    }
    if (命中.kind === 'g') {
        泛用放物品到(命中.index, id);
        return;
    }
    if (命中.pool !== undefined) {
        放置到掉落(命中.pool, 命中.entry, id, 命中.child);
        return;
    }
    selectTarget(命中.kind, 命中.index);
    assign(id, false);
    renderTools();
    $('banner').textContent = '已放入：' + displayName(id);
}
function 搬动(源, 命中) {
    if (!源 || !命中 || 命中.pool !== undefined || 命中.kind === 'g') {
        $('banner').textContent = '这里放不了，东西还在原来的地方';
        return false;
    }
    if (源.kind === 命中.kind && 源.index === 命中.index) {
        $('banner').textContent = '还放在原来那一格，没动';
        return false;
    }
    if (core.layoutOf(state.data.mode) === 'repair') {
        $('banner').textContent = '修理台的目标只有一格，拖不动';
        return false;
    }
    function 取(位) {
        return 位.kind === 'out' ? state.data.outputs[位.index] : cellAt(位.kind, 位.index);
    }
    function 放(位, 值) {
        if (位.kind === 'out') {
            state.data.outputs[位.index] = 值;
        } else if (位.kind === 'shapeless' && !值) {
            state.data.shapeless.splice(位.index, 1);
        } else {
            setCellAt(位.kind, 位.index, 值);
        }
    }
    function 当格(值) {
        if (!值) {
            return null;
        }
        if (值.items) {
            return 值;
        }
        if (!值.id) {
            return null;
        }
        return { items: [core.拼物品(值.id, 值.nbt)], count: 值.count || 1 };
    }
    function 当产物(值) {
        if (!值) {
            return null;
        }
        if (值.id) {
            return 值;
        }
        if (!值.items || !值.items.length || 值.items.length > 1) {
            return null;
        }
        var 件 = core.拆物品(值.items[0]);
        return { id: 件.id, nbt: 件.nbt, count: 值.count || 1 };
    }
    var 甲 = 取(源);
    if (!甲 || (!甲.items && !甲.id)) {
        $('banner').textContent = '原来那一格已经空了，没动';
        return false;
    }
    if (命中.kind === 'out') {
        var 产物形 = 当产物(甲);
        if (!产物形) {
            $('banner').textContent = '这一格有好几种候选，产物里只能放一种：先删到只剩一种再拖';
            return false;
        }
        放(命中, 产物形);
        if (源.kind === 'out') {
            放(源, null);
        }
        state.data.sel = { kind: 'out', index: 命中.index };
        renderAll();
        updateJson();
        $('banner').textContent = '产物设成了：' + displayName(产物形.id);
        return true;
    }
    if (源.kind === 'out') {
        var 格形 = 当格(甲);
        if (!格形) {
            $('banner').textContent = '这里放不了，产物还在原来的地方';
            return false;
        }
        放(命中, 格形);
        放(源, null);
        state.data.sel = { kind: 命中.kind, index: 命中.index };
        renderAll();
        updateJson();
        $('banner').textContent = '把产物放到 ' + 位置名(命中.kind, 命中.index) + ' 了';
        return true;
    }
    var 乙 = 取(命中);
    放(源, 乙 || null);
    放(命中, 甲);
    state.data.sel = { kind: 命中.kind, index: 命中.index };
    renderAll();
    updateJson();
    $('banner').textContent = 乙 ? '两个位置对调了' : '挪过去了';
    return true;
}
// ==== 区块：拖动（全走指针事件，绝不起原生 HTML5 拖放） ====
// WebView2 里起一次原生拖放就开一个系统拖放会话：松手之后整页要等它收尾，能愣好几秒，
// 期间点什么都没反应。所以拖动全自己用 pointer 事件做：按下记下来源，移过 5px 才算开始拖，
// 松手直接落到指到的地方。来源四种，落点统一用 拖动落点() 认：
//   右边列表的物品 / 槽（格子、产物、中心格、材料行，全按 data-kind 走，加新台子不用改这儿）/
//   泛用格（模组自定义台子「试试可视化改」那套）/ 战利品条目。
var 拖搬 = null;            // { 物品: id } 或 { 源: 命中 }
var 拖搬影 = null;
var 拖搬到 = null;
var 拖搬吞点击 = false;
function 拖搬取(源) {
    return 源.kind === 'out' ? state.data.outputs[源.index] : cellAt(源.kind, 源.index);
}
// 拖着的那件东西的 id：画影子、往泛用格 / 候选里放都靠它
function 拖搬物品(记) {
    var 源 = 记 && 记.源;
    if (!源) {
        return 记 && 记.物品;
    }
    if (源.pool !== undefined) {
        var 条 = 搬运节点(源, lootEdit.model && lootEdit.model.pools);
        var 物 = 条 ? 取出物品(条) : null;
        if (!物 || !物.name) {
            return null;
        }
        return 物.kind === 'minecraft:tag' ? '#' + 物.name : 物.name;
    }
    if (源.kind === 'g') {
        var 项 = 泛用格们()[源.index];
        return 项 && 项.id ? (项.类型 === '标签' ? '#' + 项.id : 项.id) : null;
    }
    var 值 = cellFilled(源.kind, 源.index) ? 拖搬取(源) : null;
    return 值 && (值.items ? 值.items[0] : 值.id);
}
// pointerdown 时认来源；返回 null 就还是普通点击
function 拖搬起(event) {
    var 目标 = event.target;
    // Shift 是连清的手势，留给 mousedown 那套
    if (!目标 || !目标.closest || event.button !== 0 || event.shiftKey) {
        return null;
    }
    var 列表行 = 目标.closest('#itemList .item');
    if (列表行) {
        var id = 列表行.getAttribute('data-id');
        return id ? { 物品: id } : null;
    }
    // 快捷栏那格：拖出来就能往格子里放
    var 把手 = 目标.closest('.qb-grip[data-qbgrip]');
    if (把手) {
        return { 整行: parseInt(把手.getAttribute('data-qbgrip'), 10) };
    }
    var 快槽 = 目标.closest('.qb-slot[data-item]');
    if (快槽) {
        var 槽物 = 快槽.getAttribute('data-item');
        // 记着自己是从哪格拖出来的：拖到别的格子就换位，拖到编辑区就是普通物品
        return 槽物 ? { 物品: 槽物, 快槽: parseInt(快槽.getAttribute('data-qb'), 10) } : null;
    }
    if (state.刷按住 || (state.brushMode && state.brush)) {
        return null;      // 连放时按下是刷，不是拖（只开开关没选刷子照样能拖）
    }
    // 战利品条目：行里的输入框 / 下拉 / × 是在改数据，别当成拖动（图标按钮 .loot-item 例外）
    if (isLootMode() && 目标.closest('.loot-row[data-entry]') &&
            !目标.closest('input, select, textarea, label, button:not(.loot-item)')) {
        var 行 = 目标.closest('.loot-row[data-entry]');
        var 池节点 = 行.closest('.loot-pool');
        var 池号 = 池节点 ? parseInt(池节点.getAttribute('data-pool'), 10) : NaN;
        var 行号 = parseInt(行.getAttribute('data-entry'), 10);
        if (isNaN(池号) || isNaN(行号)) {
            return null;
        }
        var 源条 = { pool: 池号, entry: 行号 };
        var 子行 = 目标.closest('.loot-kid-line[data-child]');
        if (子行) {
            源条.child = parseInt(子行.getAttribute('data-child'), 10);
        }
        return { 源: 源条 };
    }
    var 命中 = 点击命中(目标);
    if (!命中) {
        return null;
    }
    if (命中.kind === 'g') {
        return 泛用可拖(泛用格们()[命中.index]) ? { 源: 命中 } : null;
    }
    return cellFilled(命中.kind, 命中.index) ? { 源: 命中 } : null;
}
// 拖整行时的那块影子：写着「第 N 行」，再带上前几个格子的图，手里拎的是哪行一眼就看出来
var 拖搬行 = { 源: 0, 亮: null };
function 行鬼影(行号) {
    var 行 = document.querySelector('.qb-row[data-qbrowi="' + 行号 + '"]');
    if (!行) {
        return;
    }
    var 图们 = Array.prototype.slice.call(行.querySelectorAll('.qb-slot'))
        .map(function (n) { return n.innerHTML; })
        .filter(function (s) { return s && s.indexOf('qb-empty') < 0; })
        .slice(0, 8).join('');
    拖搬影 = document.createElement('div');
    拖搬影.className = 'drag-ghost row-ghost';
    拖搬影.innerHTML = '<span class="row-ghost-cap">第 ' + 行号 + ' 行 ⠿</span>' +
        '<span class="row-ghost-cells">' + (图们 || '<span class="qb-empty">·</span>') + '</span>';
    document.body.appendChild(拖搬影);
    行.classList.add('qb-drag-src');
    拖搬行.源 = 行号;
}
// 指到哪一行就亮哪一行：虚线框 + 底下一行字，松手就换过去
function 亮落行(节点) {
    var 行 = 节点 && 节点.closest ? 节点.closest('.qb-row[data-qbrowi]') : null;
    if (行 && 行.classList.contains('qb-drag-src')) {
        行 = null;
    }
    if (拖搬行.亮 === 行) {
        return;
    }
    if (拖搬行.亮) {
        拖搬行.亮.classList.remove('qb-drop-row');
    }
    拖搬行.亮 = 行;
    if (行) {
        行.classList.add('qb-drop-row');
    }
}
function 关行亮() {
    if (拖搬行.亮) {
        拖搬行.亮.classList.remove('qb-drop-row');
    }
    拖搬行.亮 = null;
    if (拖搬行.源) {
        var 源行 = document.querySelector('.qb-row[data-qbrowi="' + 拖搬行.源 + '"]');
        if (源行) {
            源行.classList.remove('qb-drag-src');
        }
    }
    拖搬行.源 = 0;
}
function 开搬影(记) {
    if (记.整行) {
        行鬼影(记.整行);
        return;
    }
    var id = 拖搬物品(记);
    if (!id) {
        return;
    }
    var 图 = iconMark(core.拆物品(id).id);
    拖搬影 = document.createElement('div');
    拖搬影.className = 'drag-ghost';
    拖搬影.innerHTML = 图;
    document.body.appendChild(拖搬影);
}
function 移搬影(x, y) {
    if (!拖搬影) {
        return;
    }
    // 块头影子挪到光标右上方：压在手底下就看不见要落到哪一行了
    var 整行影 = 拖搬影.classList.contains('row-ghost');
    拖搬影.style.left = (x + (整行影 ? 16 : 0)) + 'px';
    拖搬影.style.top = (y + (整行影 ? -34 : 0)) + 'px';
}
function 关搬影() {
    if (拖搬影 && 拖搬影.parentNode) {
        拖搬影.parentNode.removeChild(拖搬影);
    }
    拖搬影 = null;
    关行亮();
}
function 换拖搬亮(节点) {
    if (拖搬到 === 节点) {
        return;
    }
    if (拖搬到) {
        拖搬到.classList.remove('drop-hot');
    }
    拖搬到 = 节点 || null;
    if (拖搬到) {
        拖搬到.classList.add('drop-hot');
    }
}
// 落到哪儿：连放落点 认槽 / 泛用格 / 掉落条目，落在权重框、× 按钮上时也算那一行
function 拖动落点(落) {
    var 命中 = 连放落点(落);
    if (命中 || !落 || !落.closest) {
        return 命中;
    }
    var 行 = 落.closest('.loot-row[data-entry]');
    var 池节点 = 行 ? 行.closest('.loot-pool') : null;
    if (!池节点 || !isLootMode() || !lootEdit.model) {
        return null;
    }
    var 池号 = parseInt(池节点.getAttribute('data-pool'), 10);
    var 行号 = parseInt(行.getAttribute('data-entry'), 10);
    if (isNaN(池号) || isNaN(行号)) {
        return null;
    }
    var 回 = { pool: 池号, entry: 行号 };
    var 子行 = 落.closest('.loot-kid-line[data-child]');
    if (子行) {
        回.child = parseInt(子行.getAttribute('data-child'), 10);
    }
    return 回;
}
// 手指底下那个能接东西的块：亮一下，让人知道松手会落到这儿
function 高亮落点(落) {
    if (!落 || !落.closest || !拖动落点(落)) {
        return null;
    }
    return 落.closest('.slot[data-kind], .flat-sec[data-kind], .gb-cell[data-gslot], ' +
        '.loot-row[data-entry]');
}
function 丢弃槽(源) {
    var 名 = '';
    if (源.kind === 'out') {
        var 出 = state.data.outputs[源.index];
        名 = 出 && 出.id ? displayName(出.id) : '';
    } else {
        var 格 = cellAt(源.kind, 源.index);
        名 = 格 && 格.items && 格.items.length ? 格.items.map(displayName).join(' / ') : '';
    }
    clearTarget(源.kind, 源.index);
    renderAll();
    updateJson();
    $('banner').textContent = 名 ? '已丢弃：' + 名 : '已丢弃';
}
// 战利品条目拖到外面：只丢物品、条目还留着（子条目才整条删）
function 丢掉掉落(源) {
    var pools = lootEdit.model && lootEdit.model.pools;
    var 池 = pools && pools[源.pool];
    var 条 = 池 && 池.entries[源.entry];
    if (!条) {
        return;
    }
    if (源.child !== undefined && 源.child !== null) {
        if (Array.isArray(条.children) && 条.children[源.child]) {
            条.children.splice(源.child, 1);
            renderLootEdit();
            updateJson();
            $('banner').textContent = '已丢掉这条子条目';
        }
        return;
    }
    if (清空物品(条)) {
        renderLootEdit();
        updateJson();
        $('banner').textContent = '已丢弃这一条的物品（条目还在）';
    }
}
function 结束搬(event, 取消) {
    var 记 = 拖搬;
    拖搬 = null;
    换拖搬亮(null);
    关搬影();
    document.body.classList.remove('moving-item');
    if (!记 || 取消 || !记.动) {
        return;
    }
    拖搬吞点击 = true;
    var 落 = event ? document.elementFromPoint(event.clientX, event.clientY) : null;
    // 落在快捷栏某格上：把那件物品存进这一格，别的什么都不动
    if (记.整行) {
        var 落行整 = 落 && 落.closest ? 落.closest('.qb-row[data-qbrowi]') : null;
        if (落行整) {
            换快捷栏行(记.整行, parseInt(落行整.getAttribute('data-qbrowi'), 10));
        } else {
            $('banner').textContent = '松手的地方没有行：要换行就拖到另一行上';
        }
        return;
    }
    var 快槽 = 落 && 落.closest ? 落.closest('.qb-slot[data-qb]') : null;
    if (快槽) {
        var 槽号 = parseInt(快槽.getAttribute('data-qb'), 10);
        if (记.快槽 && 槽号) {
            换快槽(记.快槽, 槽号);      // 快捷栏内部拖动：换位/挪位
            return;
        }
        var 存它 = 记.物品 || 拖搬物品(记);
        if (槽号 && 存它 && 快槽接物品(槽号, 存它)) {
            return;
        }
    }
    // 拖到某一行上（没对准格子）：放进这一行第一个空位
    var 落行 = 落 && 落.closest ? 落.closest('.qb-row') : null;
    if (落行 && 记.物品) {
        var 行序 = Array.prototype.indexOf.call(落行.parentNode.children, 落行) + 1;
        if (进行里放(行序, 记.物品)) {
            return;
        }
    }
    var 命中 = 落 ? 拖动落点(落) : null;
    if (记.物品) {
        // 从右边列表拖进来的：泛用格、槽、掉落条目都行，落到别处就算了
        if (命中 && 命中.kind === 'g') {
            泛用放物品到(命中.index, 记.物品);
        } else if (命中) {
            拖放(记.物品, 命中);
        }
        return;
    }
    var 源 = 记.源 || {};   // 拖着行/格子的情况上面已经 return 了，这里只可能是没源的记录，兜一下别炸
    if (源.pool !== undefined) {
        if (命中 && 命中.pool !== undefined) {
            if (!搬掉落(源, 命中)) {
                $('banner').textContent = '这两条不能换，物品没动';
            }
        } else if (落在外面(event, 编辑栏框())) {
            丢掉掉落(源);
        } else {
            $('banner').textContent = '战利品条目只跟别的掉落条目换，拖到编辑区外面才是丢掉';
        }
        return;
    }
    if (源.kind === 'g') {
        if (命中 && 命中.kind === 'g') {
            泛用换位(源.index, 命中.index);
        } else {
            $('banner').textContent = '这一格只能跟别的泛用格对调（要清就 Shift 点它）';
        }
        return;
    }
    if (命中 && 命中.kind === 'g') {
        $('banner').textContent = '模组自定义台子的格子只接右边列表拖来的物品';
        return;
    }
    if (命中) {
        搬动(源, 命中);
        return;
    }
    if (落在外面(event, 编辑栏框())) {
        丢弃槽(源);
    }
}
function 取出物品(entry) {
    var kind = entry.kind || 'minecraft:item';
    if (kind !== 'minecraft:item' && kind !== 'minecraft:tag' && kind !== 'minecraft:loot_table') {
        return null;
    }
    return { kind: kind, name: entry.name || '' };
}
function 换物品(entry, 物) {
    entry.kind = 物 && 物.kind ? 物.kind : 'minecraft:item';
    entry.name = 物 && 物.name ? 物.name : '';
    entry.raw = entry.raw && typeof entry.raw === 'object' ? entry.raw : {};
    entry.raw.type = entry.kind;
    if (entry.kind === 'minecraft:loot_table') {
        entry.raw.value = entry.name;
        delete entry.raw.name;
    } else {
        entry.raw.name = entry.name;
        delete entry.raw.value;
    }
    // 换了物品，上一条的 nbt 就不该跟着过来：配方纸的 Formula、改过的名字都是给旧物品写的
    if (Array.isArray(entry.raw.functions)) {
        entry.raw.functions = entry.raw.functions.filter(function (fn) {
            return !(fn && fn.function === 'minecraft:set_nbt');
        });
        if (!entry.raw.functions.length) {
            delete entry.raw.functions;
        }
    }
}
function 搬运节点(位, pools) {
    var 池 = pools && 位 ? pools[位.pool] : null;
    var 条 = 池 && 池.entries ? 池.entries[位.entry] : null;
    if (!条) {
        return null;
    }
    if (位.child === undefined || 位.child === null) {
        return 条;
    }
    return Array.isArray(条.children) ? 条.children[位.child] || null : null;
}
function 搬掉落(源, 命中) {
    var pools = lootEdit.model && lootEdit.model.pools;
    if (!pools || !命中 || 命中.pool === undefined || !源) {
        return false;
    }
    if (源.pool === 命中.pool && 源.entry === 命中.entry &&
        (源.child || 0) === (命中.child || 0)) {
        return false;
    }
    var 甲条 = 搬运节点(源, pools);
    var 乙条 = 搬运节点(命中, pools);
    if (!甲条 || !乙条) {
        return false;
    }
    var 甲物 = 取出物品(甲条);
    if (!甲物) {
        return false;
    }
    var 乙物 = 取出物品(乙条);
    if (!乙物) {
        // 目标那条还空着：直接把物品挪过去（权重、条件、附加都留在原位不动）
        if (!清空物品(乙条)) {
            return false;
        }
        换物品(乙条, 甲物);
        清空物品(甲条);
        state.lootSel = { pool: 命中.pool, entry: 命中.entry };
        if (命中.child !== undefined && 命中.child !== null) {
            state.lootSel.child = 命中.child;
        }
        renderLootEdit();
        updateJson();
        $('banner').textContent = '物品挪过去了（权重留在原位）';
        return true;
    }
    换物品(甲条, 乙物);
    换物品(乙条, 甲物);
    state.lootSel = { pool: 命中.pool, entry: 命中.entry };
    if (命中.child !== undefined && 命中.child !== null) {
        state.lootSel.child = 命中.child;
    }
    renderLootEdit();
    updateJson();
    $('banner').textContent = '两边的物品换过来了（权重留在原位）';
    return true;
}

function 编辑栏框() {
    var 栏 = document.querySelector('#viewEdit > .col');
    return 栏 ? 栏.getBoundingClientRect() : null;
}
function 落在外面(event, 区) {
    if (!区) {
        return true;
    }
    if (!event || (!event.clientX && !event.clientY)) {
        return false;      // Esc 取消时坐标是 0,0，别当成拖到外面
    }
    return event.clientX < 区.left || event.clientX > 区.right ||
        event.clientY < 区.top || event.clientY > 区.bottom;
}
function 中键取物(holder, event) {
    var kind = holder.getAttribute('data-kind');
    var raw = holder.getAttribute('data-index');
    var index = kind === 'center' ? 0 : (parseInt(raw, 10) || 0);
    var id = null;
    if (kind === 'out') {
        var out = state.data.outputs[index];
        id = out && out.id;
    } else {
        var cell = cellAt(kind, index);
        var items = cell && cell.items ? cell.items : [];
        var box = event.target.closest('i[data-alt]');
        var alt = box ? box.getAttribute('data-alt') : '';
        id = alt && alt !== 'add' ? items[parseInt(alt, 10)] : items[0];
    }
    if (!id) {
        return;
    }
    中键取名字(id);
}
function 中键取名字(id) {
    if (!id) {
        return;
    }
    state.brush = id;
    state.brushMode = true;
    state.选品 = null;
    renderTools();
    renderPicker();
    $('banner').textContent = '连放：' + displayName(id) +
        (isLootMode() ? '，点一条掉落就填它；' : '，点格子就填它；') +
        '按住左键滑 = 连刷，按住 Shift 滑 = 连清，再按中键关掉';
}
function 关连放() {
    if (!state.brushMode && !state.brush) {
        return;
    }
    state.brush = null;
    state.brushMode = false;
    renderTools();
    renderPicker();
    $('banner').textContent = '连放关掉了';
}
// 连放拖动：按住左键滑过的格子/掉落都填上，指到哪儿算哪儿
function 连放落点(节点) {
    if (!节点 || !节点.closest) {
        return null;
    }
    // 落在输入框/按钮上别当成画布：战利品行里有 weight、数量这些控件，Shift 拖过去是在选字
    if (节点.closest('input, select, textarea, label, button')) {
        return null;
    }
    var 命中 = 点击命中(节点);
    if (命中) {
        return 命中;
    }
    var 行 = 节点.closest('.loot-row[data-entry]');
    if (!行 || !isLootMode() || !lootEdit.model) {
        return null;
    }
    var 池节点 = 行.closest('.loot-pool');
    var 池号 = 池节点 ? parseInt(池节点.getAttribute('data-pool'), 10) : NaN;
    var 行号 = parseInt(行.getAttribute('data-entry'), 10);
    if (isNaN(池号) || isNaN(行号)) {
        return null;
    }
    return { pool: 池号, entry: 行号 };
}
// 刷/清按「位置 + 刷还是清」记账：同一个位置一次拖动只涂一次，免得每动一下都重画。
// 「刷」和「清」分开记，拖到半路按下 / 松开 Shift，同一格也能再按新意思来一次。
function 落点键(落点, 清) {
    return (落点.pool === undefined
        ? 落点.kind + ':' + 落点.index
        : '池' + 落点.pool + ':' + 落点.entry) + (清 ? '|清' : '|刷');
}
function 连放涂一处(落点, 清) {
    // 刷要开着连放且有刷子；清（Shift）随时都能用
    if (!落点 || (!清 && (!state.brushMode || !state.brush))) {
        return false;
    }
    var 键 = 落点键(落点, 清);
    if (state.刷上一格 === 键) {
        return false;
    }
    state.刷上一格 = 键;
    if (清) {
        return 连清清一处(落点);
    }
    if (落点.pool !== undefined) {
        放置到掉落(落点.pool, 落点.entry, state.brush, 落点.child);
        return true;
    }
    放物品(落点.kind, 落点.index, state.brush, false);
    state.data.sel = { kind: 落点.kind, index: 落点.index || 0 };
    state.选中项 = null;
    renderAll();
    return true;
}
// Shift 按在某一个小图标上（一格有好几种候选、摊开成一排的那种，比如修理台目标）：
// 只删按到的那一种，别把整格端了。按在格子空处还是照旧整格清。
// 这一趟先只把图标藏起来（visibility: hidden，位置不动），松手再统一重画——当场重画会把
// 后面的图标往前挪，接着刷就刷错位置了。删的是哪个按 data-item 认，不信 data-alt。
function 连清子项(节点, 落点, 清) {
    if (!清 || !节点 || !节点.closest || !落点 || 落点.pool !== undefined) {
        return false;
    }
    var 小框 = 节点.closest('.strip i[data-alt]');
    var 号 = 小框 ? 小框.getAttribute('data-alt') : '';
    if (!号 || 号 === 'add' || 小框.classList.contains('gone')) {
        return false;
    }
    var 格 = cellAt(落点.kind, 落点.index);
    var 件 = 小框.getAttribute('data-item');
    var 序 = 格 && 格.items ? 格.items.indexOf(件) : -1;
    if (序 < 0) {
        return false;
    }
    格.items.splice(序, 1);
    if (!格.items.length) {
        clearTarget(落点.kind, 落点.index);
    }
    小框.classList.add('gone');
    state.选中项 = null;
    state.刷脏 = true;
    $('banner').textContent = '已删除：' + displayName(件);
    return true;
}
// 这一趟（按住不放那一趟）结束了：删过的图标在这里统一重画一次
function 刷收尾() {
    state.刷按住 = false;
    state.刷上一格 = null;
    state.刷起格 = null;
    if (!state.刷脏) {
        return;
    }
    state.刷脏 = false;
    setTimeout(function () {     // 等这一下 click 走完再换 DOM，免得吞点击的钩子错过
        renderAll();
        updateJson();
    }, 0);
}
// 按住 Shift 拖过哪儿清哪儿。掉落表只清物品、不删条目——删条目会让后面的行整体上移，
// 拖着拖着就把没碰过的行也删了；要删条目还是单点那条的 ×。
function 连清清一处(落点) {
    if (落点.pool !== undefined) {
        if (!isLootMode() || !lootEdit.model) {
            return false;
        }
        var 池 = lootEdit.model.pools[落点.pool];
        var 条 = 池 && 池.entries[落点.entry];
        if (!条 || !String(条.name || '').trim() || !清空物品(条)) {
            return false;
        }
        state.lootSel = { pool: 落点.pool, entry: 落点.entry };
        renderLootEdit();
        updateJson();
        $('banner').textContent = '已清空这条的物品';
        return true;
    }
    if (!cellFilled(落点.kind, 落点.index)) {
        return false;
    }
    clearTarget(落点.kind, 落点.index);
    state.选中项 = null;
    renderAll();
    $('banner').textContent = 落点.kind === 'shapeless'
        ? '已删掉这一份材料' : '已清空：' + 位置名(落点.kind, 落点.index);
    return true;
}
function assign(id, asAlternative) {
    if (isLootMode()) {
        if (!state.lootSel) {
            $('banner').textContent = '先在右边选好物品，再点一条掉落（或先点「加掉落」加一条）';
            return;
        }
        var pool = lootEdit.model && lootEdit.model.pools[state.lootSel.pool];
        var entry = pool && pool.entries[state.lootSel.entry];
        if (!entry) {
            return;
        }
        var 有子 = state.lootSel.child !== undefined && state.lootSel.child !== null;
        var 子 = 有子 && Array.isArray(entry.children) ? entry.children[state.lootSel.child] : null;
        if (有子) {
            if (!子) {
                return;
            }
            换物品(子, { kind: 'minecraft:item', name: id });
        } else if (LootCore.是组(entry.kind)) {
            var 新条 = 新子条目();
            换物品(新条, { kind: 'minecraft:item', name: id });
            if (!Array.isArray(entry.children)) {
                entry.children = [];
            }
            entry.children.push(新条);
            state.lootSel = { pool: state.lootSel.pool, entry: state.lootSel.entry,
                child: entry.children.length - 1 };
            $('banner').textContent = '已加进「' + 条目类型名(entry.kind) + '」：' + displayName(id);
        } else {
            换物品(entry, { kind: 'minecraft:item', name: id });
        }
        renderLootEdit();
        updateJson();
        renderTools();
        return;
    }
    var sel = state.data.sel;
    放物品(sel.kind, sel.index, id, asAlternative);
    renderAll();
    renderTools();
}
function cookMeta(json) {
    var bits = [];
    if (typeof json.experience === 'number') {
        bits.push('经验 ' + json.experience);
    }
    if (json.cookingtime > 0) {
        bits.push('时间 ' + json.cookingtime + ' tick');
    }
    return bits.length ? '<div class="hint">' + esc(bits.join(' · ')) + '</div>' : '';
}
function 配方纸指令(recipeId) {
    if (!recipeId) {
        return '';
    }
    var cmd = '/cuihom formula ' + recipeId;
    return ' <button class="cmdCopy" type="button" data-copy="' + esc(cmd) +
        '" title="复制 ' + esc(cmd) + '">复制指令</button>';
}
function 台子名(type) {
    var 全 = String(type || '');
    var 短 = 全.indexOf(':') >= 0 ? 全.slice(全.indexOf(':') + 1) : 全;
    var 表 = {
        'workbench': '工匠台',
        'repair': '修理台',
        'crafting_shaped': '工作台（3×3）',
        'crafting_shapeless': '工作台（3×3）',
        'smelting': '熔炉',
        'blasting': '高炉',
        'smoking': '烟熏炉',
        'campfire_cooking': '营火',
        'stonecutting': '切石机',
        'crafting_transmute': '工作台（转化配方）',
        'crafting_special_armordye': '工作台（染色）',
        'crafting_special_mapcloning': '工作台（复制地图）',
        'smithing_transform': '锻造台',
        'smithing_trim': '锻造台（纹饰）'
    };
    if (表[短]) {
        return 表[短];
    }
    return '模组的自定义台子：' + 全;
}
function previewJson(json, recipeId) {
    var html = '<div class="hint" style="margin-bottom:6px">在哪做：' + esc(台子名(json.type)) +
        '</div>';
    if (json.type === 'cuihom:workbench') {
        html += json.formula
            ? '<div class="hint" style="margin-bottom:6px;color:var(--warn)">' +
              '特殊合成 · 要配方纸 ' + esc(json.formula) + 配方纸指令(recipeId) + '</div>'
            : '<div class="hint" style="margin-bottom:6px">普通合成 · 不需要配方纸</div>';
    }
    if (Array.isArray(json.pattern)) {
        var rows = json.pattern.map(String);
        var width = rows.reduce(function (max, row) {
            return Math.max(max, row.replace(/[ ]+$/, '').length);
        }, 0);
        var size = Math.max(width, rows.length, 1);
        var key = json.key || {};
        html += '<div class="preview-grid" style="grid-template-columns:repeat(' + size +
            ',38px)">';
        var mid = (json.center && size % 2 === 1) ? Math.floor(size / 2) : -1;
        var centerInGrid = false;
        for (var r = 0; r < size; r++) {
            for (var c = 0; c < size; c++) {
                var line = rows[r] || '';
                var symbol = line.charAt(c);
                var cell = null;
                if (symbol && symbol !== ' ' && symbol !== '.' && key[symbol]) {
                    var ids = core.ingredientIds(key[symbol].ingredient || key[symbol]);
                    if (ids.length) {
                        cell = { items: ids, count: key[symbol].count || 1 };
                    }
                }
                if (!cell && r === mid && c === mid) {
                    var midIds = core.ingredientIds(json.center.ingredient || json.center);
                    if (midIds.length) {
                        centerInGrid = true;
                        html += slotNode({ items: midIds, count: json.center.count || 1 },
                            { cls: 'center' });
                        continue;
                    }
                }
                html += slotNode(cell, {});
            }
        }
        html += '</div>';
        // 图样上只有图标，名字得写出来（不然从反查跳过来根本对不上是哪件东西）
        var 用过的符号 = {};
        var 材料名字 = [];
        rows.forEach(function (row) {
            String(row).split('').forEach(function (ch) {
                if (!ch || ch === ' ' || ch === '.') {
                    return;
                }
                if (!key[ch] || 用过的符号[ch]) {
                    return;
                }
                用过的符号[ch] = true;
                var 种 = core.ingredientIds(key[ch].ingredient || key[ch]);
                var 名 = 种.map(displayName).join(' / ');
                if (名) {
                    材料名字.push(名 + ((key[ch].count || 1) > 1 ? ' ×' + key[ch].count : ''));
                }
            });
        });
        if (材料名字.length) {
            html += '<div class="pv-mats">材料：' + esc(材料名字.join('、')) + '</div>';
        }
    } else if (Array.isArray(json.ingredients)) {
        html += '<div class="shapeless-list">';
        json.ingredients.forEach(function (entry) {
            var ids = core.ingredientIds(entry.ingredient || entry);
            html += '<div class="shapeless-row">' +
                (ids.length ? slotNode({ items: ids, count: entry.count || 1 }, { wide: true }) : '') +
                '<span>' + esc(ids.map(displayName).join(' / ') || '?') + '</span>' +
                '<span class="hint">×' + (entry.count || 1) + '</span></div>';
        });
        html += '</div>';
    }
    if (json.ingredient && !Array.isArray(json.ingredients)) {
        var cookIds = core.ingredientIds(json.ingredient);
        html += '<div class="hint" style="margin:6px 0 4px">原料</div>' +
            '<div class="pv-item">' + slotNode({ items: cookIds, count: 1 }, {}) +
            '<div class="pv-name">' + esc(cookIds.map(displayName).join(' / ') || '?') +
            '</div></div>' + cookMeta(json);
    }
    if (json.template || json.base || json.addition) {
        var smithSlots = [
            ['模板', json.template], ['基座', json.base], ['附加', json.addition]
        ];
        html += '<div class="slot-row" style="margin:6px 0 4px">';
        smithSlots.forEach(function (pair) {
            var ids = core.ingredientIds(pair[1]);
            html += '<div class="slot-box"><div class="slot-label">' + pair[0] +
                '</div>' + (ids.length ? slotNode({ items: ids, count: 1 }, {}) : '') +
                '<div class="pv-name">' + esc(ids.map(displayName).join(' / ')) +
                '</div></div>';
        });
        html += '</div>';
    }
    if (json.center) {
        var centerIds = core.ingredientIds(json.center.ingredient || json.center);
        var centerBits = [];
        if (json.center.inherit) {
            centerBits.push('继承到产物');
        }
        if (json.center.consume === false) {
            centerBits.push('不消耗');
        }
        if ((json.center.count || 1) > 1) {
            centerBits.push('×' + json.center.count);
        }
        if (centerIds.length) {
            html += '<div class="hint" style="margin:6px 0 4px">中心格' +
                (centerBits.length ? '：' + esc(centerBits.join(' · ')) : '') + '</div>';
            if (!centerInGrid) {
                html += '<div class="pv-item">' +
                    slotNode({ items: centerIds, count: json.center.count || 1 },
                        { cls: 'center' }) +
                    '<div class="pv-name">' + esc(centerIds.map(displayName).join(' / ')) +
                    '</div></div>';
            }
        }
    }
    if (json.type === 'cuihom:repair') {
        var targets = core.ingredientIds(json.target);
        html += '<div class="pv-block"><div class="pv-title">目标 · 要修的东西</div>' +
            slotNode({ items: targets, count: 1 }, { wide: true }) + '</div>';
        html += '<div class="pv-block"><div class="pv-title">材料 · 一份消耗多少</div>' +
            '<div class="shapeless-list">';
        (json.materials || []).forEach(function (entry) {
            var ids = core.ingredientIds(entry.ingredient || entry);
            html += '<div class="shapeless-row">' +
                (ids.length ? slotNode({ items: ids, count: entry.count || 1 }, { wide: true }) : '') +
                '<span>' + esc(ids.map(displayName).join(' / ') || '?') + '</span>' +
                '<span class="hint">×' + (entry.count || 1) + '</span></div>';
        });
        html += '</div></div>';
        var repairBits = [];
        if (json.batch) {
            repairBits.push('每份 ' + json.batch + ' 点');
        } else if (json.ratio) {
            repairBits.push('每份 ' + Math.round(json.ratio * 100) + '%');
        } else {
            repairBits.push('每份跟台子比例（默认 25%）');
        }
        if (json.min_tier) {
            repairBits.push('要 ' + json.min_tier + ' 级台子');
        }
        if (json.experience) {
            repairBits.push('经验 ' + json.experience + ' 点');
        }
        if (json.experience_levels) {
            repairBits.push('经验 ' + json.experience_levels + ' 级');
        }
        html += '<div class="hint" style="margin-top:6px">' + esc(repairBits.join(' · ')) + '</div>';
        return html;
    }
    var outputs = core.outputsOf(json);
    if (outputs.length) {
        html += '<div class="hint" style="margin:8px 0 4px">产物</div><div class="outputs">';
        outputs.forEach(function (out) {
            html += '<div class="pv-item">' +
                slotNode({ items: [out.id], count: out.count }, { cls: 'out' }) +
                '<div class="pv-name">' + esc(displayName(out.id)) +
                ((out.count || 1) > 1 ? ' ×' + out.count : '') + '</div></div>';
        });
        html += '</div>';
    }
    return html || '<div class="hint">这条配方没有图样可画（可能是特殊配方），看下面的 json</div>';
}
