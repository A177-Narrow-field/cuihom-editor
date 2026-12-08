'use strict';
var 菜单 = { 目标: null, 按住: 0, 摁着: false };
function 掉落条目(目) {
    var pools = lootEdit.model && lootEdit.model.pools;
    var 池 = pools && 目 ? pools[目.pool] : null;
    return 池 && 池.entries ? 池.entries[目.entry] : null;
}
function 目标条目(目) {
    var 条 = 掉落条目(目);
    if (条 && 目 && 目.child !== undefined && 目.child !== null) {
        return Array.isArray(条.children) ? 条.children[目.child] || null : null;
    }
    return 条;
}
function 当前预览物品() {
    var 物 = state.预览物品;
    if (!物) {
        return null;
    }
    var 在库里 = (!$('viewBrowse').hidden) || (!$('viewLoot').hidden);
    return 在库里 ? 物 : null;
}
function 菜单目标(el) {
    if (el.closest('input, select, textarea')) {
        return null;
    }
    if (el.closest('#recipePreview, #lootPreview')) {
        var 物节点 = el.closest('[data-item]');
        if (!物节点) {
            return null;
        }
        var 件们 = String(物节点.getAttribute('data-item') || '').split('|')
            .filter(function (one) { return !!one; });
        var 小框 = el.closest('i[data-alt]');
        if (小框 && 件们.length > 1) {
            var 框号 = parseInt(小框.getAttribute('data-alt'), 10);
            if (件们[框号]) {
                件们 = [件们[框号]];
            }
        }
        var 物id = 件们[0];
        return 物id ? { 来源: '预览', id: 物id, 名: displayName(物id),
            label: displayName(物id) } : null;
    }
    var 行 = el.closest('.loot-row[data-entry]');
    if (行 && isLootMode() && lootEdit.model) {
        var 池节点 = 行.closest('.loot-pool');
        var 池号 = 池节点 ? parseInt(池节点.getAttribute('data-pool'), 10) : NaN;
        var 条号 = parseInt(行.getAttribute('data-entry'), 10);
        var 条目 = isNaN(池号) || isNaN(条号) ? null : 掉落条目({ pool: 池号, entry: 条号 });
        if (!条目) {
            return null;
        }
        var 子行 = el.closest('.loot-kid-line[data-child]');
        var 子号 = 子行 ? parseInt(子行.getAttribute('data-child'), 10) : null;
        var 基础 = { 来源: '掉落', pool: 池号, entry: 条号 };
        var 物件 = 条目;
        if (子号 !== null) {
            基础.child = 子号;
            物件 = Array.isArray(条目.children) ? 条目.children[子号] : null;
            if (!物件) {
                return null;
            }
        }
        if (物件.name) {
            return { 来源: '掉落', pool: 池号, entry: 条号,
                child: 基础.child, id: 物件.name,
                名: 条目名字(物件), label: 条目名字(物件) };
        }
        return { 来源: '掉落', pool: 池号, entry: 条号, child: 基础.child,
            id: '', 名: '', label: '' };
    }
    var 候选行 = el.closest('.cand-row[data-alt]');
    if (候选行) {
        var 候目 = 候选目标();
        if (!候目) {
            return null;
        }
        var 候号 = parseInt(候选行.getAttribute('data-alt'), 10);
        var 候格 = cellAt(候目.kind, 候目.index);
        var 候id = 候格 && 候格.items ? 候格.items[候号] : '';
        return { 来源: '候选', kind: 候目.kind, index: 候目.index, alt: 候号,
            id: 候id || '', 名: displayName(候id), label: displayName(候id) };
    }
    var 命中 = 点击命中(el);
    if (命中) {
        var kind = 命中.kind;
        var index = 命中.index;
        if (kind === 'out') {
            var out = state.data.outputs[index];
            if (out && out.id) {
                return { 来源: '格子', kind: 'out', index: index, alt: null,
                    id: out.id, 名: displayName(out.id), label: displayName(out.id) };
            }
            return state.剪贴
                ? { 来源: '格子', kind: 'out', index: index, alt: null, id: '', 名: '', label: '' }
                : null;
        }
        var cell = cellAt(kind, index);
        var items = cell && cell.items ? cell.items : [];
        if (!items.length) {
            return state.剪贴
                ? { 来源: '格子', kind: kind, index: index, alt: null, id: '', 名: '', label: '' }
                : null;
        }
        var 框 = el.closest('i[data-alt]');
        var 框号 = 框 ? 框.getAttribute('data-alt') : '';
        var alt = 框号 && 框号 !== 'add' ? parseInt(框号, 10) : null;
        var id = alt !== null && items[alt] ? items[alt] : items[0];
        return { 来源: '格子', kind: kind, index: index, alt: alt, id: id,
            名: displayName(id), label: displayName(id) +
                (items.length > 1 ? '（这一格有 ' + items.length + ' 种）' : '') };
    }
    var 列表 = el.closest('.item[data-id]');
    if (列表) {
        var 列表id = 列表.getAttribute('data-id');
        if (列表id) {
            return { 来源: '列表', id: 列表id, 名: displayName(列表id), label: displayName(列表id) };
        }
    }
    return null;
}
function 当前数量(目) {
    if (!目 || 目.来源 === '列表') {
        return null;
    }
    if (目.来源 === '掉落') {
        var 条 = 目标条目(目);
        if (!条 || (条.kind !== 'minecraft:item' && 条.kind !== 'minecraft:tag' &&
            条.kind !== 'minecraft:loot_table')) {
            return null;
        }
        return { 值: 条.countMin || 1, 提示: '填数量', 设: function (n) {
            条.countMin = n;
            条.countMax = n;
        } };
    }
    if (目.kind === 'out') {
        var out = state.data.outputs[目.index];
        if (!out || !out.id) {
            return null;
        }
        return { 值: out.count || 1, 提示: '滚轮调数', 设: function (n) {
            out.count = n;
        } };
    }
    if (core.layoutOf(state.data.mode) === 'repair' && 目.kind === 'cell') {
        return null;
    }
    var cell = cellAt(目.kind, 目.index);
    if (!cell) {
        return null;
    }
    return { 值: cell.count || 1, 提示: '滚轮调数', 设: function (n) {
        cell.count = n;
    } };
}
function 开物品菜单(event, 目) {
    var menu = $('itemMenu');
    菜单.目标 = 目;
    if (目.来源 === '掉落') {
        state.lootSel = { pool: 目.pool, entry: 目.entry };
        renderLootEdit();
    } else if (目.来源 === '格子' || 目.来源 === '候选') {
        if (state.cand && (state.cand.kind !== 目.kind || state.cand.index !== 目.index)) {
            关候选();
        }
        state.选中项 = 目.alt === null || 目.alt === undefined ? null
            : { kind: 目.kind, index: 目.index, alt: 目.alt };
        state.data.sel = { kind: 目.kind, index: 目.index };
        renderAll();
    } else {
        选物品(目.id);
    }
    $('menuHead').textContent = 目.label || '';
    var 有物品 = !!目.id;
    $('menuDelete').hidden = 目.来源 === '列表' || (!有物品 && 目.来源 !== '掉落');
    $('menuDeleteHint').textContent = 有物品 ? 'Shift 点删' : '点一下就删';
    $('menuDelete').classList.toggle('instant', !有物品);
    $('menuCopy').hidden = !有物品;
    $('menuPaste').hidden = !state.剪贴 || 目.来源 === '列表' || 目.来源 === '候选';
    $('menuBrush').hidden = !有物品;
    $('menuSniff').hidden = !有物品;
    $('sniffSub').hidden = true;
    $('menuSep1').hidden = !有物品 && !state.剪贴;
    $('menuSep2').hidden = !有物品;
    $('menuBrushMark').textContent = state.brushMode ? '✓' : '';
    $('menuAltMark').textContent = '';
    $('menuAlt').hidden = 目.来源 === '列表' || 目.来源 === '预览' ||
        目.kind === 'out' || !目.kind;
    var 数 = 有物品 ? 当前数量(目) : null;
    $('menuCountRow').hidden = !数;
    if (数) {
        $('menuCount').value = 数.值;
        $('menuCountHint').textContent = 数.提示;
    }
    menu.hidden = false;
    摆菜单(menu, event.clientX, event.clientY);
}
function 摆菜单(框, 光标x, 光标y) {
    var 留 = 6;
    框.style.maxHeight = '';
    框.style.overflowY = '';
    var 宽 = 框.offsetWidth || 196;
    var 高 = 框.offsetHeight || 160;
    var x = 光标x + 10;
    var y = 光标y - 6;
    if (x + 宽 > window.innerWidth - 留) {
        x = 光标x - 宽 - 10;
    }
    if (y + 高 > window.innerHeight - 留) {
        y = window.innerHeight - 高 - 留;
    }
    x = Math.max(留, Math.min(x, window.innerWidth - 宽 - 留));
    y = Math.max(留, y);
    if (高 > window.innerHeight - 留 * 2) {
        框.style.maxHeight = (window.innerHeight - 留 * 2) + 'px';
        框.style.overflowY = 'auto';
        y = 留;
    }
    框.style.left = Math.round(x) + 'px';
    框.style.top = Math.round(y) + 'px';
}
function 关闭菜单() {
    取消按住();
    $('itemMenu').hidden = true;
    菜单.目标 = null;
}
var 预览菜单 = { 目标: null, 点: null };
function 关闭预览菜单() {
    $('libMenu').hidden = true;
    $('libSniffSub').hidden = true;
    预览菜单.目标 = null;
}
function 开预览菜单(事件, 目) {
    关闭菜单();
    关闭预览菜单();
    预览菜单.目标 = 目;
    预览菜单.点 = { x: 事件.clientX, y: 事件.clientY };
    $('libMenuHead').textContent = 目.label || 目.id;
    $('libCopyItem').hidden = !目.id;
    $('libPasteItem').hidden = !state.剪贴;
    $('libSniff').hidden = !目.id;
    $('libSniffSub').hidden = true;
    var 菜单框 = $('libMenu');
    菜单框.hidden = false;
    摆菜单(菜单框, 事件.clientX, 事件.clientY);
}
function 摆库反查子菜单() {
    摆子菜单($('libSniff'), $('libSniffSub'));
}
function 摆子菜单(行, 子) {
    子.hidden = false;
    子.style.right = 'auto';
    var 行框 = 行.getBoundingClientRect();
    var 留 = 6;
    var 宽 = 子.offsetWidth || 168;
    var 高 = 子.offsetHeight || 150;
    var x = 行框.right - 2;
    if (x + 宽 > window.innerWidth - 留) {
        x = 行框.left - 宽 + 2;
    }
    var y = 行框.top - 4;
    if (y + 高 > window.innerHeight - 留) {
        y = window.innerHeight - 高 - 留;
    }
    x = Math.max(留, Math.min(x, window.innerWidth - 宽 - 留));
    y = Math.max(留, y);
    子.style.left = Math.round(x) + 'px';
    子.style.top = Math.round(y) + 'px';
}
function 复制预览物品(物) {
    var id = 物 && (物.id || '');
    if (!id) {
        $('banner').textContent = '这里没有可以复制的物品';
        return;
    }
    id = core.拆物品(id).id;
    state.剪贴 = { id: id, 名: displayName(id), 数量: 1 };
    $('banner').textContent = '复制了：' + displayName(id) + '，去编辑页 Ctrl+V 贴进格子';
}
function 库复制物品() {
    var 目 = 预览菜单.目标;
    关闭预览菜单();
    复制预览物品(目);
}
function 粘贴到编辑页() {
    if (!state.剪贴) {
        $('banner').textContent = '还没复制东西：先在库里右键「复制物品」或 Ctrl+C';
        return;
    }
    var 目 = 快捷键目标();
    if (!目) {
        $('banner').textContent = '先在编辑页点一个格子（或一条掉落），再 Ctrl+V';
        goEditTab();
        return;
    }
    goEditTab();
    粘贴目(目);
}
function 库粘贴物品() {
    关闭预览菜单();
    粘贴到编辑页();
}
function 库反查(模式) {
    var 目 = 预览菜单.目标;
    if (!目 || !目.id) {
        return;
    }
    var 点 = 预览菜单.点 || { x: 40, y: 40 };
    var 物品 = core.拆物品(目.id).id;
    关闭预览菜单();
    打开嗅探(物品, 模式 || 'result', 点);
}
function 取消按住() {
    if (菜单.按住) {
        clearTimeout(菜单.按住);
        菜单.按住 = 0;
    }
    菜单.摁着 = false;
    $('menuDelete').classList.remove('holding');
    var fill = $('menuHoldFill');
    fill.style.transition = 'none';
    fill.style.width = '0%';
}
function 按住删除开始(event) {
    if ($('menuDelete').hidden || !菜单.目标) {
        return;
    }
    event.preventDefault();
    if (!菜单.目标.id) {
        删除目标物品();
        return;
    }
    var fill = $('menuHoldFill');
    菜单.摁着 = true;
    $('menuDelete').classList.add('holding');
    fill.style.transition = 'none';
    fill.style.width = '0%';
    void fill.offsetWidth;
    fill.style.transition = 'width 1s linear';
    fill.style.width = '100%';
    菜单.按住 = setTimeout(function () {
        菜单.按住 = 0;
        菜单.摁着 = false;
        删除目标物品();
    }, 1000);
}
function 按住删除结束() {
    if (!菜单.摁着) {
        return;
    }
    取消按住();
}
function 删除目标物品() {
    var 目 = 菜单.目标;
    if (!目 || 目.来源 === '列表') {
        return;
    }
    var 名 = 目.名 || 目.label || '';
    if (目.来源 === '掉落') {
        var 父条 = 掉落条目(目);
        if (!父条) {
            return;
        }
        if (目.child !== undefined && 目.child !== null) {
            if (!Array.isArray(父条.children) || !父条.children[目.child]) {
                return;
            }
            父条.children.splice(目.child, 1);
            state.lootSel = { pool: 目.pool, entry: 目.entry,
                child: Math.max(0, 目.child - 1) };
            renderLootEdit();
            updateJson();
        } else if (!String(父条.name || '').trim() || LootCore.是组(父条.kind)) {
            var 池 = lootEdit.model && lootEdit.model.pools[目.pool];
            if (!池) {
                return;
            }
            池.entries.splice(目.entry, 1);
            state.lootSel = null;
            renderLootEdit();
            updateJson();
        } else if (清空物品(父条)) {
            state.lootSel = { pool: 目.pool, entry: 目.entry };
            renderLootEdit();
            updateJson();
        } else {
            return;
        }
    } else {
        var cell = cellAt(目.kind, 目.index);
        if (目.alt !== null && 目.alt !== undefined && 目.kind !== 'out' &&
            cell && cell.items.length > 1) {
            cell.items.splice(目.alt, 1);
        } else if (目.kind === 'shapeless') {
            state.data.shapeless.splice(目.index, 1);
            state.data.sel = { kind: 'shapeless', index: Math.max(0, 目.index - 1) };
        } else {
            clearTarget(目.kind, 目.index);
        }
        state.选中项 = null;
        renderAll();
    }
    $('banner').textContent = 名 ? '已删除：' + 名 : '已删掉这一条';
    关闭菜单();
}
function 菜单开连放() {
    var 目 = 菜单.目标;
    if (!目) {
        return;
    }
    // 跟中键一个口径：开着就关，不看点的是不是同一件
    if (state.brushMode) {
        关连放();
    } else {
        state.brush = 目.id;
        state.brushMode = true;
        state.选品 = null;
        $('banner').textContent = '连放：' + displayName(目.id) +
            '，点格子/掉落就填它；再右键或中键能关掉';
        renderPicker();
        renderTools();
    }
    关闭菜单();
}
function 菜单开候选() {
    var 目 = 菜单.目标;
    var 点 = 菜单坐标();
    关闭菜单();
    if (!目 || 目.来源 !== '格子' || 目.kind === 'out') {
        $('banner').textContent = '只有格子 / 材料行才有候选，产物只有一件';
        return;
    }
    开候选(目.kind, 目.index, 点.x, 点.y);
}
function 菜单坐标() {
    var 框 = $('itemMenu').getBoundingClientRect();
    return { x: Math.round(框.left), y: Math.round(框.top) };
}
function 复制目(目) {
    if (!目) {
        return;
    }
    var 数 = 当前数量(目);
    var 剪 = { 数量: 数 ? 数.值 : 1 };
    var cell = 目.来源 === '格子' && 目.kind !== 'out' ? cellAt(目.kind, 目.index) : null;
    var items = cell && cell.items ? cell.items.slice() : [];
    var 目标id = 目.id;
    if (!目标id && 目.来源 === '掉落') {
        var 条 = 目标条目(目);
        目标id = 条 && 条.name;
    }
    var 单 = 目.alt !== null && 目.alt !== undefined && items[目.alt] ? items[目.alt] : null;
    if (单) {
        剪.id = 单;
        剪.名 = displayName(单);
    } else if (items.length) {
        剪.物品 = items;
        剪.数量 = cell.count || 1;
        剪.名 = items.length > 1 ? items.length + ' 种候选' : displayName(items[0]);
    } else if (目标id) {
        剪.id = 目标id;
        剪.名 = 目.名 || displayName(目标id);
    } else {
        $('banner').textContent = '这里没东西可复制';
        return;
    }
    if (目.来源 === '格子' && 目.kind === 'out') {
        var 出 = state.data.outputs[目.index];
        剪.nbt = 出 && 出.nbt ? 出.nbt : '';
    }
    state.剪贴 = 剪;
    $('banner').textContent = '复制了：' + 剪.名 +
        (剪.数量 > 1 ? ' ×' + 剪.数量 : '') + '，Ctrl+V 或右键别的格子粘贴';
}
function 粘贴目(目) {
    var 剪 = state.剪贴;
    if (!剪) {
        $('banner').textContent = '还没复制东西：先选中格子/掉落，Ctrl+C 复制';
        return;
    }
    if (!目 || 目.来源 === '列表' || 目.来源 === '候选') {
        return;
    }
    var 物品 = 剪.物品 && 剪.物品.length ? 剪.物品.slice() : (剪.id ? [剪.id] : []);
    if (!物品.length) {
        return;
    }
    var 数量 = Math.max(1, Math.min(64, 剪.数量 || 1));
    if (目.来源 === '掉落') {
        var 条 = 目标条目(目);
        if (!条) {
            return;
        }
        换物品(条, { kind: 'minecraft:item', name: core.拆物品(物品[0]).id });
        条.countMin = 数量;
        条.countMax = 数量;
        state.lootSel = { pool: 目.pool, entry: 目.entry };
        if (目.child !== undefined && 目.child !== null) {
            state.lootSel.child = 目.child;
        }
        renderLootEdit();
        updateJson();
    } else if (目.kind === 'out') {
        state.data.outputs[目.index] = { id: core.拆物品(物品[0]).id, count: 数量, nbt: 剪.nbt || '' };
        state.选中项 = null;
        renderAll();
    } else {
        setCellAt(目.kind, 目.index, { items: 物品, count: 数量 });
        state.选中项 = null;
        renderAll();
    }
    $('banner').textContent = '粘贴了：' + (剪.物品 && 剪.物品.length ? 剪.物品.length + ' 种候选'
        : 剪.名) + (物品.length === 1 && 数量 > 1 ? ' ×' + 数量 : '');
}
function 快捷键目标() {
    if (isLootMode()) {
        if (!state.lootSel) {
            return null;
        }
        return {
            来源: '掉落', pool: state.lootSel.pool, entry: state.lootSel.entry,
            child: state.lootSel.child === undefined ? null : state.lootSel.child
        };
    }
    var sel = state.data.sel;
    if (!sel) {
        return null;
    }
    var 项 = state.选中项;
    var alt = 项 && 项.kind === sel.kind && 项.index === sel.index ? 项.alt : null;
    return { 来源: '格子', kind: sel.kind, index: sel.index, alt: alt };
}
function 菜单复制() {
    if (!菜单.目标) {
        return;
    }
    复制目(菜单.目标);
    关闭菜单();
}
function 菜单粘贴() {
    if (!菜单.目标) {
        return;
    }
    粘贴目(菜单.目标);
    关闭菜单();
}
var 反查 = { 物品: '', 模式: 'result', 手动: false };
var 反查名 = {
    result: '当结果', ingredient: '当材料', loot: '战利品',
    repair_result: '修理结果', repair_material: '修理材料', repair: '修理台'
};
function 嗅探这件(模式) {
    var 目 = 菜单.目标;
    if (!目 || !目.id) {
        return;
    }
    var 点 = 菜单坐标();
    打开嗅探(core.拆物品(目.id).id, 模式, 点);
}
function 摆反查子菜单() {
    摆子菜单($('menuSniff'), $('sniffSub'));
}
var 拖反查 = { 拖: false, dx: 0, dy: 0 };
function 反查按住(event) {
    if (event.target.closest('#sniffClose')) {
        return;
    }
    var 框 = $('sniffPanel').getBoundingClientRect();
    拖反查.拖 = true;
    拖反查.dx = event.clientX - 框.left;
    拖反查.dy = event.clientY - 框.top;
    $('sniffPanel').classList.add('dragging');
    event.preventDefault();
}
function 反查拖动(event) {
    if (!拖反查.拖) {
        return;
    }
    var 面板 = $('sniffPanel');
    var x = Math.max(0, Math.min(window.innerWidth - 面板.offsetWidth,
        event.clientX - 拖反查.dx));
    var y = Math.max(0, Math.min(window.innerHeight - 面板.offsetHeight,
        event.clientY - 拖反查.dy));
    面板.style.left = x + 'px';
    面板.style.top = y + 'px';
    反查.手动 = true;
}
function 反查松开() {
    if (!拖反查.拖) {
        return;
    }
    拖反查.拖 = false;
    $('sniffPanel').classList.remove('dragging');
}
function 摆嗅探(点) {
    var 面板 = $('sniffPanel');
    if (反查.手动) {
        return;   // 玩家自己拖过了，别抢位置
    }
    var 宽 = 面板.offsetWidth || 350;
    var 高 = 面板.offsetHeight || 200;
    var x = 点 ? 点.x : 40;
    var y = 点 ? 点.y : 40;
    if (x + 宽 > window.innerWidth - 8) {
        x = Math.max(8, window.innerWidth - 宽 - 8);
    }
    if (y + 高 > window.innerHeight - 8) {
        y = Math.max(8, window.innerHeight - 高 - 8);
    }
    面板.style.left = x + 'px';
    面板.style.top = y + 'px';
}
function 打开嗅探(物品, 模式, 点) {
    if (!物品) {
        return;
    }
    关闭菜单();
    反查.物品 = 物品;
    反查.模式 = 反查名[模式] ? 模式 : 'result';
    var 面板 = $('sniffPanel');
    var 标题 = '反查搜索 · ' + 反查名[反查.模式] + ' · ' + displayName(物品);
    $('sniffTitle').textContent = 标题;
    $('sniffTitle').title = 标题;
    $('sniffBody').innerHTML = '<div class="more">正在找…</div>';
    $('sniffBody').scrollTop = 0;
    面板.hidden = false;
    摆嗅探(点);
    var 这次 = 反查.物品;
    var 模式名 = 反查.模式;
    // 物品多的时候第一次搜要在后台建索引：等超过 0.7 秒就把话说明白，
    // 不然看着像卡死了（建好之后后面的搜索都是几十毫秒）
    var 慢提示 = setTimeout(function () {
        if (反查.物品 === 这次 && !面板.hidden) {
            $('sniffBody').innerHTML =
                '<div class="more">正在建反查索引…物品多的时候第一次要几秒，之后就好了</div>';
        }
    }, 700);
    getJson('/api/sniff?item=' + encodeURIComponent(物品) + '&mode=' + 模式名)
        .then(function (数据) {
            clearTimeout(慢提示);
            if (反查.物品 !== 这次 || 反查.模式 !== 模式名 || 面板.hidden) {
                return;
            }
            渲染嗅探(数据);
            摆嗅探(点);
        })
        .catch(function (错误) {
            clearTimeout(慢提示);
            if (反查.物品 !== 这次 || 面板.hidden) {
                return;
            }
            $('sniffBody').innerHTML = '<div class="more">找不动：' + esc(错误.message) + '</div>';
            摆嗅探(点);
        });
}
function 关闭嗅探() {
    $('sniffPanel').hidden = true;
    关闭嗅探菜单();
    反查.手动 = false;
}
function 嗅探行(row, 类型) {
    var 物 = 行物品(row);
    var 图 = 物 && iconUrl(lookup(物))
        ? '<img class="rico" loading="lazy" src="' + esc(iconUrl(lookup(物))) + '" alt="">'
        : '<span class="rico"></span>';
    var 结果 = String(row.result || '');
    if (row.result_item && 结果.indexOf(row.result_item) === 0) {
        结果 = displayName(row.result_item) + 结果.slice(row.result_item.length);
    }
    return '<div class="sniff-row" data-kind="' + 类型 + '" data-src="' + esc(row.src || '') +
        '" data-id="' + esc(row.id) + '" data-rel="' + esc(row.rel || '') +
        '" data-root="' + esc(row.root || '') + '" title="' + esc(row.id) + '">' + 图 +
        '<span class="sname">' + esc(row.id) + '</span>' +
        '<span class="sres">' + esc(结果) + '</span></div>';
}
function 渲染嗅探(数据) {
    var 配方 = (数据 && 数据.配方) || [];
    var 战利品 = (数据 && 数据.战利品) || [];
    var 模式 = 反查.模式;
    var html = '';
    if (!配方.length && !战利品.length) {
        html += '<div class="sniff-none">' + (模式 === 'loot' ? '没有战利品表会掉它'
            : 模式 === 'repair_result' ? '没有修理台配方要修它'
            : 模式 === 'repair_material' ? '没有修理台配方拿它当材料'
            : 模式 === 'repair' ? '没有修理台配方用得到它'
            : 模式 === 'ingredient' ? '没有配方拿它当材料'
            : '没有配方做它') + '</div>';
        $('sniffBody').innerHTML = html;
        return;
    }
    if (模式 === 'loot') {
        html += '<div class="sniff-sec">战利品表 · 会掉它' +
            '<span class="num">' + 战利品.length + ' 张</span></div>' +
            战利品.slice(0, 80).map(function (row) { return 嗅探行(row, '战利品'); }).join('');
        $('sniffBody').innerHTML = html;
        return;
    }
    var 标题 = 模式 === 'repair_result' ? '修理台配方 · 修的就是它'
        : 模式 === 'repair_material' ? '修理台配方 · 拿它当材料'
        : 模式 === 'repair' ? '修理台配方 · 拿它修 / 拿它当材料'
        : 模式 === 'ingredient' ? '配方 · 拿它当材料' : '配方 · 它当产物';
    var 空话 = 模式 === 'repair_result' ? '没有修理台配方要修它'
        : 模式 === 'repair_material' ? '没有修理台配方拿它当材料'
        : 模式 === 'ingredient' ? '没有配方拿它当材料' : '没有配方做它';
    html += '<div class="sniff-sec">' + 标题 +
        '<span class="num">' + 配方.length + ' 条</span></div>';
    html += 配方.length
        ? 配方.slice(0, 80).map(function (row) { return 嗅探行(row, '配方'); }).join('')
        : '<div class="more">' + 空话 + '</div>';
    $('sniffBody').innerHTML = html;
}
function 打开嗅探结果(row) {
    var 类型 = row.getAttribute('data-kind');
    var 行 = {
        id: row.getAttribute('data-id'),
        src: row.getAttribute('data-src'),
        rel: row.getAttribute('data-rel'),
        root: row.getAttribute('data-root')
    };
    if (类型 === '配方') {
        openRecipe(行.src || 'project', 行.id, 行.rel, 行.root);
    } else {
        $('tabLoot').click();
        openLootPreview(行);
    }
}
// 反查结果里右键一行：就地办事，不用先跳到库里再找。
// 以后要加菜单项别改这里，注册嗅探菜单项({ label, 显示(行), 做(行) }) 就行。
var 嗅探菜单 = { 行: null };
var 嗅探菜单项 = [];
function 注册嗅探菜单项(项) {
    嗅探菜单项.push(项);
}
function 关闭嗅探菜单() {
    $('sniffMenu').hidden = true;
    嗅探菜单.行 = null;
}
function 开嗅探菜单(事件, 行元素) {
    关闭菜单();
    关闭预览菜单();
    关闭嗅探菜单();
    var 行 = {
        kind: 行元素.getAttribute('data-kind'),
        id: 行元素.getAttribute('data-id'),
        src: 行元素.getAttribute('data-src'),
        rel: 行元素.getAttribute('data-rel'),
        root: 行元素.getAttribute('data-root')
    };
    嗅探菜单.行 = 行;
    $('sniffMenuHead').textContent = 行.id;
    $('sniffMenuHead').title = 行.id;
    var 多余 = [];
    嗅探菜单项.forEach(function (项, 号) {
        if (!项.显示 || 项.显示(行)) {
            多余.push({ 项: 项, 号: 号 });
        }
    });
    $('sniffMenuExtra').innerHTML = 多余.map(function (一条) {
        return '<div class="menu-row" data-sniffmenu="' + 一条.号 + '">' +
            '<span class="menu-label">' + esc(一条.项.label) + '</span></div>';
    }).join('');
    $('sniffMenuSep').hidden = !多余.length;
    $('sniffMenu').hidden = false;
    摆菜单($('sniffMenu'), 事件.clientX, 事件.clientY);
}
function 嗅探载入编辑() {
    var 行 = 嗅探菜单.行;
    if (!行) {
        return;
    }
    var 是战利品 = 行.kind === '战利品';
    var url;
    if (是战利品) {
        url = '/api/recipe?kind=loot&src=' + encodeURIComponent(行.src) +
            '&rel=' + encodeURIComponent(行.rel) + '&root=' + encodeURIComponent(行.root);
    } else {
        url = '/api/recipe?src=' + encodeURIComponent(行.src) + '&id=' + encodeURIComponent(行.id) +
            (行.rel ? '&rel=' + encodeURIComponent(行.rel) : '') +
            (行.root ? '&root=' + encodeURIComponent(行.root) : '');
    }
    getJson(url).then(function (detail) {
        if (是战利品) {
            $('tabLoot').click();
            装入战利品(LootCore.解析(detail.json || {}), detail, 行);
        } else {
            loadIntoEditor(detail.json, detail.id || 行.id, detail.rel || 行.rel,
                detail.src || 行.src, detail.root || 行.root);
        }
        $('banner').textContent = '载入编辑：' + 行.id;
    }).catch(function (错误) {
        $('banner').textContent = '载不进来：' + 错误.message;
    });
}
