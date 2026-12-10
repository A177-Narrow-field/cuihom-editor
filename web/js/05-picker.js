'use strict';
function renderAll() {
    var looty = isLootMode();
    if (typeof 渲染快捷栏 === 'function') {
        渲染快捷栏();
    }
    $('viewEdit').classList.toggle('raw-mode', !!state.raw);
    $('lootPanel').hidden = !looty;
    var stage = document.querySelector('#viewEdit .stage');
    if (stage) {
        stage.hidden = looty;
    }
    $('gateBox').hidden = looty;
    $('cookingPanel').hidden = looty ? true : $('cookingPanel').hidden;
    $('repairPanel').hidden = looty ? true : $('repairPanel').hidden;
    if (looty) {
        $('advPanel').hidden = true;
        $('advJson').hidden = true;
        renderLootEdit();
        renderCand();
        updateJson();
        renderSaveButtons();
        return;
    }
    $('name').value = state.raw ? state.raw.name : state.data.name;
    $('formulaOn').checked = !!state.data.formulaOn;
    $('formula').value = state.data.formula || '';
    $('formula').disabled = !core.isWorkbench(state.data.mode) || !state.data.formulaOn;
    $('inherit').checked = !!state.data.center.inherit;
    $('consume').checked = !!state.data.center.consume;
    $('centerCount').value = state.data.center.count || 1;
    renderGrid();
    renderFlat();
    renderCenter();
    $('outputBox').hidden = core.layoutOf(state.data.mode) === 'repair';
    var 边栏 = document.querySelector('#viewEdit .stage .side');
    if (边栏) {
        边栏.hidden = core.layoutOf(state.data.mode) === 'repair';
    }
    renderOutputs();
    renderOutputExtra();
    renderCand();
    updateJson();
    标记选中项();
}
function filteredItems() {
    var text = state.filter.text.trim().toLowerCase();
    var list;
    if (state.filter.ns === 'tag') {
        list = state.tags;
    } else {
        list = state.items.filter(function (item) {
            var 筛 = state.filter.ns;
            if (筛 === 'mod' && item.ns === 'minecraft') {
                return false;
            }
            if (筛 === 'minecraft' && item.ns !== 'minecraft') {
                return false;
            }
            if (筛 !== 'all' && 筛 !== 'mod' && 筛 !== 'minecraft' && item.ns !== 筛) {
                return false;
            }
            if (!text) {
                return true;
            }
            return item.name.toLowerCase().indexOf(text) >= 0 ||
                item.id.toLowerCase().indexOf(text) >= 0;
        });
    }
    if (state.filter.ns === 'tag' && text) {
        list = list.filter(function (tag) {
            return tag.id.toLowerCase().indexOf(text) >= 0;
        });
    }
    return list;
}
var LIMIT = 400;
function renderPicker() {
    if (typeof 渲染快捷栏 === 'function') {
        渲染快捷栏();      // 连放换刷子时，快捷栏那格的高亮要跟着动
    }
    var list = filteredItems();
    var html = list.slice(0, LIMIT).map(function (item) {
        var isTag = item.id.charAt(0) === '#';
        var icon = isTag ? 标签图标(item.id)
            : (iconUrl(item) ? '<img src="' + esc(iconUrl(item)) + '" alt="" loading="lazy">'
                : '<span class="tagmark">?</span>');
        var 选中 = state.选品 === item.id ? ' on' : '';
        if (isTag) {
            return '<div class="item' + 选中 + '" data-id="' +
                esc(item.id) + '">' + icon +
                '<span class="nm">' + esc(item.label || item.id) + '</span>' +
                (item.hint ? '<span class="taghint">' + esc(item.hint) + '</span>' : '') +
                '<span class="id">' + esc(item.id) + '</span></div>';
        }
        return '<div class="item' + 选中 + '" data-id="' +
            esc(item.id) + '">' + icon +
            '<span class="nm">' + esc(item.name) + '</span>' +
            '<span class="id">' + esc(item.id) + '</span></div>';
    }).join('');
    if (list.length > LIMIT) {
        html += '<div class="more">还有 ' + (list.length - LIMIT) + ' 项，再输点字缩小范围</div>';
    }
    if (!list.length) {
        html = '<div class="more">没搜到</div>';
    }
    $('itemList').innerHTML = html;
    renderTools();
}
function 当前物品() {
    if (state.brushMode && state.brush) {
        return state.brush;
    }
    return state.选品;
}
function 刷选品高亮() {
    var 手里 = 当前物品();
    var 行们 = document.querySelectorAll('#itemList .item');
    Array.prototype.forEach.call(行们, function (行) {
        行.classList.toggle('on', 行.getAttribute('data-id') === 手里);
    });
}
function renderTools() {
    刷选品高亮();
    $('brushMode').classList.toggle('on', state.brushMode);
    var 图 = 当前物品();
    var chip = $('pickChip');
    var 连放中 = !!(state.brushMode && state.brush);
    chip.hidden = !图;
    chip.classList.toggle('brush', 连放中);
    if (图) {
        var url = iconUrl(lookup(图));
        $('pickChipIcon').hidden = !url;
        if (url) {
            $('pickChipIcon').src = url;
        }
        $('pickTag').textContent = 连放中 ? '连放' : '选';
        $('pickChipName').textContent = displayName(图);
        chip.title = (连放中 ? '连放：' : '选中：') + displayName(图) + '（× 取消）';
    }
    $('brushHint').textContent = !图 && state.brushMode ? '先点一个物品开连放' : '';
}
function 关模式() {
    state.brushMode = false;
    state.brush = null;
    state.选品 = null;
    关候选();
    renderPicker();
    renderTools();
}
function 选物品(id) {
    if (!id) {
        return;
    }
    if (state.选品 === id) {
        state.选品 = null;
        $('banner').textContent = '取消选中';
    } else {
        state.选品 = id;
        state.brush = null;
        state.brushMode = false;
        $('banner').textContent = '已选：' + displayName(id) + '，点左边的格子放进去';
    }
    // 选中只是换个高亮：重画整份列表（几百行 + 每行一张图）会明显卡一下
    renderTools();
}
function 放物品(kind, index, id, 追加) {
    if (!id) {
        return false;
    }
    if (kind === 'g') {
        return 泛用放物品到(index, id);
    }
    if (kind === 'out') {
        var 旧 = state.data.outputs[index] || {};
        state.data.outputs[index] = {
            id: id, count: 旧.count || 1, nbt: 旧.nbt || ''
        };
        return true;
    }
    var 格 = cellAt(kind, index);
    var 修理目标 = core.layoutOf(state.data.mode) === 'repair' && kind === 'cell';
    var 候选中 = !!(state.cand && state.cand.kind === kind && state.cand.index === index);
    if ((追加 || 修理目标 || 候选中) && 格 && 格.items && 格.items.length) {
        if (格.items.indexOf(id) < 0) {
            格.items.push(id);
        }
        return true;
    }
    setCellAt(kind, index, { items: [id], count: 格 ? 格.count : 1 });
    return true;
}
function 位置名(kind, index) {
    if (kind === 'out') {
        return '产物 ' + (index + 1);
    }
    return 候选在哪({ kind: kind, index: index });
}
function 放置选品(kind, index, event) {
    if (要删点击(event)) {
        return false;
    }
    var id = 当前物品();
    if (!id) {
        return false;
    }
    if (kind === 'g') {
        泛用放物品到(index, id);
        state.选品 = null;
        renderTools();
        return true;
    }
    var 连放中 = !!(state.brushMode && state.brush);
    放物品(kind, index, id, false);
    if (!连放中) {
        state.选品 = null;
    }
    selectTarget(kind, index);
    renderPicker();
    renderTools();
    $('banner').textContent = (连放中 ? '连放：' + displayName(id) + ' → ' : '已放入：' + displayName(id)) +
        位置名(kind, index);
    return true;
}
function 快速放入(id) {
    if (!id) {
        return false;
    }
    if (泛用.开 && state.raw) {
        return 泛用快速放入(id);
    }
    if (isLootMode()) {
        if (!lootEdit.model) {
            $('banner').textContent = '先进一张战利品表再放物品';
            return false;
        }
        if (!state.lootSel) {
            var 池们 = lootEdit.model.pools || [];
            for (var i = 0; i < 池们.length; i++) {
                var 池 = 池们[i];
                if (池 && 池.entries && 池.entries.length) {
                    state.lootSel = { pool: i, entry: 0 };
                    break;
                }
            }
        }
        if (!state.lootSel) {
            $('banner').textContent = '先点一条掉落，或者点「加池子」加一张';
            return false;
        }
        焦点.区 = '掉落';
        return 放置到掉落(state.lootSel.pool, state.lootSel.entry, id, state.lootSel.child);
    }
    var sel = 候选目标();
    if (!sel) {
        sel = Shift放哪();
    }
    // 格子满了、又没有「加一格」的台子（原版切石机 / 熔炉 / 3×3 摆满 / 修理台 4 份材料）：
    // 不让人先去清一格，直接换掉当前选中的那一格。选中那格本来就是空的，上面已经返回它了。
    var 换掉 = false;
    if (!sel) {
        var 现 = state.data.sel;
        if (现 && 现.kind !== 'out' && cellFilled(现.kind, 现.index)) {
            sel = { kind: 现.kind, index: 现.index };
            换掉 = true;
        }
    }
    if (!sel) {
        $('banner').textContent = (core.layoutOf(state.data.mode) === 'repair' &&
            state.data.shapeless.length >= 材料上限())
            ? '修理台最多 4 份材料：先点一份材料，Shift 点物品会换掉它'
            : '左边格子都满了：先点一格选中它，Shift 点物品会换掉它';
        return false;
    }
    焦点.区 = '格子';
    state.data.sel = { kind: sel.kind, index: sel.index };
    assign(id, false);
    renderAll();
    renderTools();
    $('banner').textContent = (换掉 ? '已换掉 ' : '已放入 ') + 候选在哪(sel) + '：' + displayName(id);
    return true;
}
var 方向键表 = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    w: 'up', s: 'down', a: 'left', d: 'right'
};
function 可挪位置() {
    var 节点 = document.querySelectorAll(
        '#viewEdit .slot[data-kind]');
    var 们 = [];
    var 见过 = {};
    Array.prototype.forEach.call(节点, function (node) {
        if (!node.offsetParent) {
            return;
        }
        var kind = node.getAttribute('data-kind');
        var raw = node.getAttribute('data-index');
        var index = kind === 'center' ? 0 : parseInt(raw, 10);
        if (!kind || isNaN(index)) {
            return;
        }
        var 键 = kind + ':' + index;
        if (见过[键]) {
            return;
        }
        var 框 = node.getBoundingClientRect();
        if (!框.width && !框.height) {
            return;
        }
        见过[键] = true;
        们.push({ kind: kind, index: index, 框: 框 });
    });
    return 们;
}
function 找下一格(们, 现在, 方向) {
    if (现在 < 0) {
        return 0;      // 没选中过（或者选中的那块现在看不见）：从第一个开始
    }
    var 起 = 们[现在].框;
    var 心x = 起.left + 起.width / 2;
    var 心y = 起.top + 起.height / 2;
    var 最好 = -1;
    var 最好分 = 0;
    for (var i = 0; i < 们.length; i++) {
        if (i === 现在) {
            continue;
        }
        var 框 = 们[i].框;
        var dx = 框.left + 框.width / 2 - 心x;
        var dy = 框.top + 框.height / 2 - 心y;
        var 主;
        var 副;
        if (方向 === 'up') {
            主 = -dy;
            副 = Math.abs(dx);
        } else if (方向 === 'down') {
            主 = dy;
            副 = Math.abs(dx);
        } else if (方向 === 'left') {
            主 = -dx;
            副 = Math.abs(dy);
        } else {
            主 = dx;
            副 = Math.abs(dy);
        }
        if (主 <= 1) {
            continue;      // 不在这一方向上
        }
        var 分 = 主 + 副 * 2.5;
        if (最好 < 0 || 分 < 最好分) {
            最好 = i;
            最好分 = 分;
        }
    }
    return 最好;
}
function 挪选中框(方向) {
    if (isLootMode() || !state.data.sel) {
        return false;
    }
    var 们 = 可挪位置();
    if (!们.length) {
        return false;
    }
    var sel = state.data.sel;
    var 现在 = -1;
    for (var i = 0; i < 们.length; i++) {
        if (们[i].kind === sel.kind && 们[i].index === (sel.index || 0)) {
            现在 = i;
            break;
        }
    }
    var 目标 = 找下一格(们, 现在, 方向);
    if (目标 < 0 || 目标 === 现在) {
        return false;
    }
    selectTarget(们[目标].kind, 们[目标].index);
    return true;
}
function 挪候选(方向) {
    var sel = 候选目标();
    if (!sel || $('candPop').hidden) {
        return false;
    }
    var 行们 = document.querySelectorAll('#candList .cand-row');
    if (!行们.length) {
        return false;
    }
    var 项 = state.选中项;
    var 现在 = 项 && 项.kind === sel.kind && 项.index === sel.index ? 项.alt : -1;
    var 步 = (方向 === 'up' || 方向 === 'left') ? -1 : 1;
    var 目标 = 现在 < 0 ? 0 : 现在 + 步;
    if (目标 < 0 || 目标 >= 行们.length) {
        return false;
    }
    选物品项(sel.kind, sel.index, 目标);
    var cell = cellAt(sel.kind, sel.index);
    if (cell && cell.items && cell.items[目标]) {
        $('banner').textContent = '选中候选：' + displayName(cell.items[目标]);
    }
    return true;
}
function 滚到掉落() {
    var 选 = state.lootSel;
    if (!选) {
        return;
    }
    var 池 = document.querySelector('#lootPools .loot-pool[data-pool="' + 选.pool + '"]');
    var 行 = 池 && 池.querySelector('.loot-row[data-entry="' + 选.entry + '"]');
    if (行) {
        行.scrollIntoView({ block: 'nearest' });
    }
}
function 挪掉落(方向) {
    var 模型 = lootEdit.model;
    if (!isLootMode() || !模型 || !模型.pools) {
        return false;
    }
    var 步 = (方向 === 'up' || 方向 === 'left') ? -1 : 1;
    var 现在 = state.lootSel;
    if (!现在) {
        var 首 = 模型.pools[0] && 模型.pools[0].entries;
        if (!首 || !首.length) {
            return false;
        }
        state.lootSel = { pool: 0, entry: 0 };
        renderLootEdit();
        updateJson();
        滚到掉落();
        return true;
    }
    var 池 = 模型.pools[现在.pool];
    var 条们 = (池 && 池.entries) || [];
    var 有子 = 现在.child !== undefined && 现在.child !== null;
    if (有子) {
        var 条 = 条们[现在.entry];
        var 子们 = (条 && 条.children) || [];
        var 新子 = 现在.child + 步;
        if (新子 >= 0 && 新子 < 子们.length) {
            state.lootSel = { pool: 现在.pool, entry: 现在.entry, child: 新子 };
            renderLootEdit();
            updateJson();
            滚到掉落();
            return true;
        }
    }
    var 新行 = 现在.entry + 步;
    if (新行 >= 0 && 新行 < 条们.length) {
        state.lootSel = { pool: 现在.pool, entry: 新行 };
        renderLootEdit();
        updateJson();
        滚到掉落();
        return true;
    }
    var 新池 = 现在.pool + 步;
    while (新池 >= 0 && 新池 < 模型.pools.length &&
           !((模型.pools[新池] && 模型.pools[新池].entries) || []).length) {
        新池 += 步;
    }
    if (新池 < 0 || 新池 >= 模型.pools.length) {
        return false;
    }
    var 目标条们 = 模型.pools[新池].entries;
    state.lootSel = { pool: 新池, entry: 步 > 0 ? 0 : 目标条们.length - 1 };
    renderLootEdit();
    updateJson();
    滚到掉落();
    return true;
}
function 标战利品行(行) {
    var 列表 = $('lootList');
    if (!列表) {
        return;
    }
    Array.prototype.forEach.call(列表.querySelectorAll('.recipe-row.sel'), function (老) {
        老.classList.remove('sel');
    });
    if (行) {
        行.classList.add('sel');
        行.scrollIntoView({ block: 'nearest' });
    }
}
function 挪库列表(方向, 列表id, 种类) {
    var 列表 = $(列表id);
    if (!列表) {
        return false;
    }
    var 行们 = 列表.querySelectorAll('.recipe-row');
    if (!行们.length) {
        return false;
    }
    var 现在 = -1;
    for (var i = 0; i < 行们.length; i++) {
        if (行们[i].classList.contains('sel')) {
            现在 = i;
            break;
        }
    }
    var 步 = (方向 === 'up' || 方向 === 'left') ? -1 : 1;
    var 目标 = 现在 < 0 ? 0 : 现在 + 步;
    if (目标 < 0 || 目标 >= 行们.length) {
        return false;
    }
    var 行 = 行们[目标];
    if (种类 === '配方') {
        openRecipe(行.getAttribute('data-src'), 行.getAttribute('data-id'),
            undefined, undefined, true);
        Array.prototype.forEach.call(行们, function (r) {
            r.classList.remove('sel');
        });
        行.classList.add('sel');
        行.scrollIntoView({ block: 'nearest' });
        return true;
    }
    var 存 = 列表.scrollTop;
    var id = 行.getAttribute('data-id');
    var src = 行.getAttribute('data-src');
    var 全 = loot.list.filter(function (one) {
        return one.id === id && one.src === src;
    })[0];
    openLootPreview(全 || {
        src: src, id: id,
        rel: 行.getAttribute('data-rel'),
        root: 行.getAttribute('data-root')
    });
    列表.scrollTop = 存;
    标战利品行(行);
    return true;
}
function 当前区() {
    if (!$('viewBrowse').hidden) {
        return '配方库';
    }
    if (!$('viewLoot').hidden) {
        return '战利品库';
    }
    if (isLootMode()) {
        return '掉落';
    }
    if (焦点.区 === '掉落') {
        return '格子';
    }
    if (焦点.区 === '候选' && $('candPop').hidden) {
        return '格子';
    }
    return 焦点.区;
}
function Shift放哪() {
    var 当前 = state.data.sel;
    var 布局 = core.layoutOf(state.data.mode);
    if (当前 && 当前.kind === 'out') {
        return 当前;
    }
    if (当前 && 当前.kind === 'shapeless') {
        if (布局 === 'repair' || 布局 === 'shapeless') {
            if (!cellFilled('shapeless', 当前.index)) {
                return { kind: 'shapeless', index: 当前.index };
            }
            var 空格 = 下一个材料格();
            return 空格 < 0 ? null : { kind: 'shapeless', index: 空格 };
        }
    }
    if (当前 && !cellFilled(当前.kind, 当前.index)) {
        return { kind: 当前.kind, index: 当前.index };
    }
    return 第一个空格子();
}
function 材料上限() {
    return core.layoutOf(state.data.mode) === 'repair' ? 4 : 999;
}
function 下一个材料格() {
    var 料们 = state.data.shapeless || [];
    if (料们.length >= 材料上限()) {
        return -1;
    }
    return 料们.length;
}
function 第一个空格子() {
    var 布局 = core.layoutOf(state.data.mode);
    if (布局 === 'repair') {
        return { kind: 'cell', index: 0 };
    }
    if (布局 === 'shapeless') {
        var 空格 = 下一个材料格();
        return 空格 < 0 ? null : { kind: 'shapeless', index: 空格 };
    }
    var 格们 = state.data.cells || [];
    for (var 号 = 0; 号 < 格们.length; 号++) {
        if (!格们[号] || !格们[号].items || !格们[号].items.length) {
            return { kind: 'cell', index: 号 };
        }
    }
    return null;
}

// 通用「按住才做」：按钮上按住够久才执行，.holdfill 会跟着涨。
// 保存 / 清空 / 移除工作区都用它，别再各写一套定时器。
function 按住才做(按钮, 取毫秒, 做) {
    var 定时 = 0;
    function 收手() {
        clearTimeout(定时);
        定时 = 0;
        var fill = 按钮.querySelector('.holdfill');
        if (fill) {
            fill.style.transition = 'none';
            fill.style.width = '0%';
        }
    }
    function 开始(event) {
        if (event.button !== 0) {
            return;
        }
        event.preventDefault();
        收手();
        var 毫秒 = 取毫秒(event);
        var fill = 按钮.querySelector('.holdfill');
        if (fill) {
            fill.style.transition = 'none';
            fill.style.width = '0%';
            void fill.offsetWidth;
            fill.style.transition = 'width ' + 毫秒 + 'ms linear';
            fill.style.width = '100%';
        }
        定时 = setTimeout(function () {
            定时 = 0;
            收手();
            做(event);
        }, 毫秒);
    }
    按钮.addEventListener('pointerdown', 开始);
    按钮.addEventListener('pointerup', 收手);
    按钮.addEventListener('pointerleave', 收手);
    window.addEventListener('pointerup', 收手);
    window.addEventListener('pointercancel', 收手);
    按钮.addEventListener('click', function (event) {
        if (event.detail === 0) {
            做(event);
        }
    });
    return 按钮;
}

