'use strict';
function renderModeSelect() {
    var select = $('mode');
    var 原版 = [];
    var 萃纮 = [];
    Object.keys(core.MODES).forEach(function (key) {
        var def = core.MODES[key];
        var option = '<option value="' + key + '">' + esc(def.label) + '</option>';
        if (String(def.type || '').indexOf('cuihom:') === 0) {
            萃纮.push(option);
        } else {
            原版.push(option);
        }
    });
    var loot = Object.keys(LOOT_TYPES).map(function (key) {
        return '<option value="' + key + '">' + esc(LOOT_TYPES[key].label) + '</option>';
    }).join('');
    select.innerHTML = '<optgroup label="原版配方">' + 原版.join('') + '</optgroup>' +
        '<optgroup label="萃纮的台子">' + 萃纮.join('') + '</optgroup>' +
        '<optgroup label="战利品表（掉落表）">' + loot + '</optgroup>';
    select.value = state.lootActive ? (state.lootMode || 'loot:archaeology') : state.data.mode;
}
function renderGrid() {
    var mode = state.data.mode;
    var def = core.MODES[mode];
    var size = def.size;
    var workbench = core.isWorkbench(mode);
    var center = core.centerIndex(mode);
    var sel = state.data.sel;
    var grid = $('grid');
    var layout = core.layoutOf(mode);
    if (layout === 'shapeless') {
        grid.className = 'grid shapeless-grid';
        grid.hidden = false;
        grid.innerHTML = '<div class="sec-title">材料</div>' +
            '<div class="mat-row">' + 材料格子们() + '</div>';
        return;
    }
    if (layout !== 'grid') {
        return;  // 烹饪/锻造交给 renderFlat
    }
    grid.className = 'grid';
    grid.hidden = false;
    grid.style.setProperty('--n', size);
    var html = '';
    for (var i = 0; i < size * size; i++) {
        var isCenter = workbench && i === center;
        var cell = isCenter ? state.data.center.cell : state.data.cells[i];
        var chosen = isCenter ? sel.kind === 'center'
            : (sel.kind === 'cell' && sel.index === i);
        html += slotNode(cell, {
            kind: isCenter ? 'center' : 'cell',
            index: isCenter ? null : i,
            cls: isCenter ? 'center' : '',
            selected: chosen
        });
    }
    grid.innerHTML = html;
}
function renderCenter() {
    var slot = $('centerSlot');
    var workbench = core.isWorkbench(state.data.mode);
    $('centerBox').hidden = !workbench;
    var cell = state.data.center.cell;
    var chosen = state.data.sel.kind === 'center';
    var classes = ['slot', 'big', 'center'];
    if (chosen) {
        classes.push('sel');
    }
    if (!cell || !cell.items.length) {
        classes.push('empty');
    }
    var inner = '';
    if (cell && cell.items.length) {
        inner = slotInner(cell, {});
    }
    slot.className = classes.join(' ');
    slot.setAttribute('data-kind', 'center');
    slot.draggable = !!(cell && cell.items.length);
    slot.innerHTML = inner;
    slot.title = cell && cell.items.length
        ? cell.items.map(displayName).join(' / ') + ' ×' + (cell.count || 1)
        : '点这里放选中的物品';
    $('inherit').disabled = !workbench;
    $('consume').disabled = !workbench;
    $('centerCount').disabled = !workbench;
}
function renderOutputs() {
    var workbench = core.isWorkbench(state.data.mode);
    var total = workbench ? 3 : 1;
    $('outputsTitle').textContent = workbench ? '产物（最多 3 个）' : '产物';
    var html = '';
    for (var i = 0; i < total; i++) {
        var out = state.data.outputs[i];
        var cell = out && out.id ? { items: [out.id], count: out.count || 1 } : null;
        html += slotNode(cell, {
            kind: 'out', index: i, cls: 'out',
            selected: state.data.sel.kind === 'out' && state.data.sel.index === i
        });
    }
    $('outputs').innerHTML = html;
}
function renderFlat() {
    var mode = state.data.mode;
    var layout = core.layoutOf(mode);
    var grid = $('grid');
    var flat = layout === 'cooking' || layout === 'smithing' || layout === 'repair' ||
        layout === 'cutting';
    if (!flat) {
        $('cookingPanel').hidden = true;
        $('repairPanel').hidden = true;
        return;
    }
    var labels = layout === 'smithing' ? core.SMITHING_LABELS
        : (layout === 'repair' ? ['目标'] : ['原料']);
    var html = '';
    for (var i = 0; i < core.slotCount(mode); i++) {
        var chosen = state.data.sel.kind === 'cell' && state.data.sel.index === i;
        var box = slotNode(state.data.cells[i], {
            kind: 'cell', index: i, selected: chosen, wide: layout === 'repair'
        });
        html += layout === 'repair' ? box
            : '<div class="slot-box"><div class="slot-label">' + esc(labels[i]) +
              '</div>' + box + '</div>';
    }
    grid.hidden = false;
    if (layout === 'repair') {
        var 选中目标 = state.data.sel.kind === 'cell' && state.data.sel.index === 0;
        grid.className = 'grid flat target-grid';
        grid.innerHTML = '<div class="flat-sec' + (选中目标 ? ' sel' : '') +
            '" data-kind="cell" data-index="0">' +
            '<div class="sec-title">目标 · 要修的东西</div>' +
            '<div class="slot-row">' + html + '</div></div>' +
            '<div class="mat-sec">' +
            '<div class="sec-title">材料 · 一份消耗多少</div>' +
            '<div class="mat-row">' + 材料格子们() + '</div></div>';
    } else {
        grid.className = 'grid flat';
        grid.innerHTML = '<div class="slot-row">' + html + '</div>';
    }
    $('cookingPanel').hidden = layout !== 'cooking';
    $('repairPanel').hidden = layout !== 'repair';
    if (layout === 'cooking') {
        $('cookXp').value = state.data.cooking.experience;
        $('cookTime').value = state.data.cooking.time;
    }
    if (layout === 'repair') {
        renderRepair();
    }
}
function renderRepair() {
    var repair = state.data.repair;
    $('repairMode').value = repair.mode;
    var 按比例 = repair.mode !== 'batch';
    $('repairValueBox').hidden = false;
    $('repairValue').step = 按比例 ? '5' : '1';
    $('repairValue').max = 按比例 ? '100' : '9999';
    $('repairValue').value = 按比例
        ? Math.round((repair.ratio || 0.25) * 100)
        : repair.batch;
    $('repairUnit').textContent = 按比例 ? '%' : '点';
    $('repairTier').value = repair.minTier;
    $('repairXpKind').value = repair.xpKind;
    $('repairXp').value = repair.xp;
    $('repairTag').value = repair.tag || '';
}
function 材料落点() {
    var 料们 = state.data.shapeless || [];
    var sel = state.data.sel;
    if (sel && sel.kind === 'shapeless' && sel.index < 料们.length) {
        return sel.index;
    }
    var 空格 = 下一个材料格();
    if (空格 >= 0) {
        return 空格;
    }
    return 料们.length ? 料们.length - 1 : -1;
}
function 材料格子们() {
    var 料们 = state.data.shapeless || [];
    var 上限 = 材料上限();
    var sel = state.data.sel;
    var html = '';
    for (var i = 0; i < 料们.length; i++) {
        html += slotNode(料们[i], {
            kind: 'shapeless', index: i,
            selected: sel.kind === 'shapeless' && sel.index === i
        });
    }
    if (料们.length < 上限) {
        html += slotNode(null, {
            kind: 'shapeless', index: 料们.length,
            selected: sel.kind === 'shapeless' && sel.index === 料们.length
        });
    }
    return html;
}
function renderOutputExtra() {
    var box = $('outputExtra');
    var sel = state.data.sel;
    var out = sel.kind === 'out' ? state.data.outputs[sel.index] : null;
    if (!out || !out.id) {
        box.hidden = true;
        return;
    }
    box.hidden = false;
    $('outputExtraName').textContent = '产物 ' + (sel.index + 1) + ' · ' + displayName(out.id);
    $('outCount').value = out.count || 1;
    $('outNbt').value = out.nbt || '';
}
function 标记选中项() {
    var 项 = state.选中项;
    if (!项) {
        return;
    }
    var 节点 = document.querySelectorAll('.slot[data-kind]');
    Array.prototype.forEach.call(节点, function (node) {
        var kind = node.getAttribute('data-kind');
        var raw = node.getAttribute('data-index');
        var index = kind === 'center' ? 0 : parseInt(raw, 10);
        if (kind !== 项.kind || index !== 项.index) {
            return;
        }
        var 框 = 项.alt === null || 项.alt === undefined ? null
            : node.querySelector('i[data-alt="' + 项.alt + '"]');
        if (框) {
            框.classList.add('pick');
        } else {
            node.classList.add('pick');
        }
    });
}
function 选物品项(kind, index, alt) {
    if (alt === null || alt === undefined) {
        state.选中项 = null;
    } else {
        state.选中项 = { kind: kind, index: index, alt: alt };
    }
    state.data.sel = { kind: kind, index: index || 0 };
    renderAll();
    var cell = cellAt(kind, index);
    return cell && cell.items ? cell.items[alt || 0] : null;
}
function renderWarnings(list) {
    var box = $('leftWarn');
    if (!list || !list.length) {
        box.hidden = true;
        box.innerHTML = '';
        return;
    }
    box.hidden = false;
    box.innerHTML = '<span class="warnicon">⚠</span><ul>' + list.map(function (text) {
        return '<li>' + esc(text) + '</li>';
    }).join('') + '</ul>';
}
function 候选目标() {
    if (isLootMode() || !state.cand) {
        return null;
    }
    return { kind: state.cand.kind, index: state.cand.index };
}
function 候选在哪(sel) {
    if (sel.kind === 'center') {
        return '中心格';
    }
    if (sel.kind === 'shapeless') {
        return '材料第 ' + (sel.index + 1) + ' 项';
    }
    return '第 ' + (sel.index + 1) + ' 格';
}
function 找位置框(kind, index) {
    var 组 = ['#viewEdit .slot[data-kind]',
        '#viewEdit .flat-sec[data-kind]'];
    for (var g = 0; g < 组.length; g++) {
        var 节点 = document.querySelectorAll(组[g]);
        for (var i = 0; i < 节点.length; i++) {
            var node = 节点[i];
            if (!node.offsetParent) {
                continue;
            }
            var k = node.getAttribute('data-kind');
            var raw = node.getAttribute('data-index');
            var idx = k === 'center' ? 0 : parseInt(raw, 10);
            if (k === kind && idx === index) {
                return node.getBoundingClientRect();
            }
        }
    }
    return null;
}
function 开候选(kind, index, x, y) {
    if (isLootMode()) {
        return;
    }
    var 号 = index || 0;
    if (kind === 'out') {
        $('banner').textContent = '产物只有一件，没有候选';
        return;
    }
    state.cand = { kind: kind, index: 号 };
    var 框 = null;
    if (kind === 'g') {
        泛用.选中 = 号;
        画泛用();
        框 = 泛用格框(号);
    } else {
        state.data.sel = { kind: kind, index: 号 };
        state.选中项 = null;
        renderAll();
    }
    var pop = $('candPop');
    pop.hidden = false;
    if (typeof x !== 'number' || typeof y !== 'number') {
        框 = 框 || 找位置框(kind, 号);
        x = 框 ? 框.right + 10 : 320;
        y = 框 ? 框.top + 6 : 200;
    }
    摆菜单(pop, x, y);
    renderTools();
}
function 关候选() {
    if (!state.cand) {
        $('candPop').hidden = true;
        return;
    }
    state.cand = null;
    $('candPop').hidden = true;
    renderTools();
}
function renderCand() {
    var sel = 候选目标();
    $('candPop').hidden = !sel;
    if (!sel) {
        return;
    }
    if (sel.kind === 'g') {
        var 格 = 泛用格们()[sel.index];
        var 子们 = 格 && 格.子 ? 格.子 : [];
        $('candWhere').textContent = '第 ' + (sel.index + 1) + ' 格 · 任意 ' +
            子们.length + ' 种';
        $('candHint').textContent = '点一行 = 选中它（再点右边物品就换掉这一种）；× 单独删；' +
            '这窗开着时点右边物品 = 再加一种';
        $('candList').innerHTML = 子们.map(function (子, i) {
            var id = 子.类型 === '标签' ? '#' + 子.id : 子.id;
            var 图 = iconUrl(lookup(id));
            var 中 = 泛用.选中 === sel.index && 泛用.子选 === i;
            return '<div class="cand-row' + (中 ? ' sel' : '') + '" data-alt="' + i +
                '" title="' + esc(id) + '">' +
                (id.charAt(0) === '#' ? '<span class="tagmark">#</span>' : '') +
                (图 ? '<img src="' + esc(图) + '" alt="">' : '') +
                '<span class="nm">' + esc(displayName(id)) + '</span>' +
                '<button class="cand-del" data-del="' + i + '" title="只删这一种">×</button></div>';
        }).join('') || '<div class="cand-empty">这一组空了</div>';
        return;
    }
    var cell = cellAt(sel.kind, sel.index);
    var items = cell && cell.items ? cell.items : [];
    var 项 = state.选中项;
    $('candWhere').textContent = 候选在哪(sel) +
        (items.length > 1 ? '　' + items.length + ' 种，任选一种' : '');
    $('candHint').textContent = items.length
        ? '点一行 = 选中它；nbt 写在行里；× 单独删。这窗开着时放物品 = 再加一种'
        : '还空着：右边点一件物品，再点「＋ 加一种」';
    $('candList').innerHTML = items.map(function (key, i) {
        var 选中 = 项 && 项.kind === sel.kind && 项.index === sel.index && 项.alt === i;
        var 件 = core.拆物品(key);
        var 图 = iconUrl(lookup(key));
        return '<div class="cand-row' + (选中 ? ' sel' : '') + '" data-alt="' + i +
            '" title="' + esc(件.id) + '">' +
            (件.id.charAt(0) === '#' ? '<span class="tagmark">#</span>' : '') +
            (图 ? '<img src="' + esc(图) + '" alt="">' : '') +
            '<span class="nm">' + esc(displayName(key)) + '</span>' +
            (件.id.charAt(0) === '#' ? '' :
                '<input class="cand-nbt" data-nbt="' + i + '" placeholder="nbt" spellcheck="false"' +
                ' value="' + esc(件.nbt) + '">') +
            '<button class="cand-del" data-del="' + i + '" title="只删这一种">×</button></div>';
    }).join('') || '<div class="cand-empty">还没有物品</div>';
}
function 删候选(i) {
    var sel = 候选目标();
    if (!sel) {
        return;
    }
    if (sel.kind === 'g') {
        var 格 = 泛用格们()[sel.index];
        var 子 = 格 && 格.子 ? 格.子[i] : null;
        if (!子) {
            return;
        }
        if (!格.子 || 格.子.length <= 1) {
            $('banner').textContent = '这一组只剩一种了：再删就成单件，想换就点右边物品';
            return;
        }
        if (!core.泛用删(state.raw.json, 子.路)) {
            $('banner').textContent = '这一种删不掉';
            return;
        }
        泛用.子选 = -1;
        泛用.模型 = core.泛用猜(state.raw.json);
        updateJson();
        画泛用();
        renderCand();
        $('banner').textContent = '已删掉这一种：结构变了，记得另存为试一份';
        return;
    }
    var cell = cellAt(sel.kind, sel.index);
    if (!cell || !cell.items || !cell.items[i]) {
        return;
    }
    var 名 = displayName(cell.items[i]);
    cell.items.splice(i, 1);
    if (!cell.items.length) {
        if (sel.kind === 'shapeless') {
            state.data.shapeless.splice(sel.index, 1);
            关候选();
        } else {
            setCellAt(sel.kind, sel.index, null);
        }
    }
    state.选中项 = null;
    renderAll();
    $('banner').textContent = '已删掉候选：' + 名;
}
function 原样json() {
    var 原 = state.raw;
    $('jsonOut').textContent = JSON.stringify(原.json || {}, null, 2);
    state.warnings = [];
    renderWarnings([]);
    var 名 = (原.name || '').trim() || 'new_recipe';
    var 坏 = !/^[a-z0-9_.-]+$/.test(名);
    $('fileHint').innerHTML = 坏
        ? '<span class="err">文件名只能用 小写字母、数字、下划线、点、减号</span>'
        : '存到 data/cuihom/recipes/' + esc(名) + '.json';
    renderSaveButtons();
    同步json框();
    return { json: 原.json || {}, warnings: [] };
}
function 同步json框() {
    var 框 = $('jsonEditBox');
    if (!状态json.在编 || !框 || document.activeElement === 框) {
        return;
    }
    框.value = $('jsonOut').textContent;
}
var 泛用 = { 开: false, 模型: null, 选中: -1, 子选: -1 };
function 泛用重置() {
    泛用.开 = false;
    泛用.模型 = null;
    泛用.选中 = -1;
    泛用.子选 = -1;
    $('genericBox').hidden = true;
    $('viewEdit').classList.remove('generic-on');
    关候选();
}
function 刷新泛用入口() {
    var 猜 = state.raw ? core.泛用猜(state.raw.json) : { 有东西: false };
    $('genericStart').hidden = !猜.有东西;
    $('genericCannot').hidden = 猜.有东西;
    if (!猜.有东西) {
        $('genericCannot').textContent = '这段 json 里没有 ingredients / results / result 这类字段，猜不出格子。';
    }
    return 猜;
}
function 泛用格们() {
    if (!泛用.模型) {
        return [];
    }
    return 泛用.模型.材料.concat(泛用.模型.产物);
}
function 泛用可拖(项) {
    return !!项 && (项.可换 || 项.类型 === '标签');
}
function 泛用多选html(项, 选中) {
    var 件 = 项.子.map(function (子, k) {
        var 标 = 子.类型 === '标签' ? 标签图标('#' + 子.id) : iconMark(子.id);
        var 亮 = 选中 && 泛用.子选 === k;
        return '<i data-gsub="' + k + '"' + (亮 ? ' class="on"' : '') +
            ' title="' + esc(子.类型 === '标签' ? '标签 #' + 子.id : 子.id) + '">' + 标 + '</i>';
    }).join('');
    return '<div class="slot gmulti' + (选中 ? ' sel' : '') + '">' +
        '<span class="gstrip">' + 件 + '</span></div>';
}
function 泛用格子html(项, 号) {
    var 选中 = 泛用.选中 === 号;
    var 芯;
    var 说明 = 项.称号 || (项.id ? 项.id.split(':').pop() : '原样');
    if (项.类型 === '标签') {
        芯 = '<div class="slot' + (选中 ? ' sel' : '') + '" title="标签：' + esc(项.id) +
            '（放别的标签直接换；放物品会先问你，硬改会换写法）"><span class="tagcell">#</span></div>';
        说明 = 项.id;
    } else if (项.类型 === '多选') {
        芯 = 泛用多选html(项, 选中);
        说明 = '任意 ' + 项.ids.length + ' 种';
    } else if (项.id === 'minecraft:air') {
        芯 = '<div class="slot' + (选中 ? ' sel' : '') + ' empty" title="空气（原版的空位）"></div>';
        说明 = '空气';
    } else if (项.类型 === '看不懂' || !项.id) {
        芯 = '<div class="slot' + (选中 ? ' sel' : '') + '" title="这一格看不懂，原样留着">?</div>';
    } else {
        芯 = slotNode({ items: [项.id], count: 项.数量 || 1 }, { selected: 选中 });
    }
    return '<div class="gb-cell' + (选中 ? ' sel' : '') + '" data-gslot="' + 号 + '"' +
        (泛用可拖(项) ? ' draggable="true"' : '') + '>' + 芯 +
        '<span class="cap">' + esc(说明) + '</span></div>';
}
function 泛用最近格(x, y) {
    if (!泛用.开) {
        return -1;
    }
    var 们 = document.querySelectorAll('#genericBody [data-gslot]');
    var 最近 = -1;
    var 最短 = Infinity;
    for (var i = 0; i < 们.length; i++) {
        var 框 = 们[i].getBoundingClientRect();
        if (!框.width || !框.height) {
            continue;
        }
        var dx = x < 框.left ? 框.left - x : (x > 框.right ? x - 框.right : 0);
        var dy = y < 框.top ? 框.top - y : (y > 框.bottom ? y - 框.bottom : 0);
        var 距 = dx * dx + dy * dy;
        if (距 < 最短) {
            最短 = 距;
            最近 = Number(们[i].getAttribute('data-gslot'));
        }
    }
    return 最近;
}
function 泛用拖到哪(event) {
    var 格 = event.target && event.target.closest ? event.target.closest('[data-gslot]') : null;
    if (格) {
        return Number(格.getAttribute('data-gslot'));
    }
    return 泛用最近格(event.clientX, event.clientY);
}
function 泛用亮格(号) {
    var 们 = document.querySelectorAll('#genericBody .gb-cell');
    for (var i = 0; i < 们.length; i++) {
        们[i].classList.toggle('drop',
            Number(们[i].getAttribute('data-gslot')) === 号);
    }
}
function 画泛用() {
    if (!泛用.开 || !state.raw) {
        $('genericBox').hidden = true;
        $('viewEdit').classList.remove('generic-on');
        return;
    }
    var 模 = 泛用.模型;
    var html = '';
    if (模.材料.length) {
        html += '<div class="gb-row"><span class="gb-label">材料（' + 模.材料.length +
            ' 格）</span>';
        for (var i = 0; i < 模.材料.length; i++) {
            html += 泛用格子html(模.材料[i], i);
        }
        html += '</div>';
    }
    if (模.产物.length) {
        html += '<div class="gb-row"><span class="gb-label">产物' +
            (模.产物.length > 1 ? '（' + 模.产物.length + ' 项）' : '') + '</span>';
        for (var j = 0; j < 模.产物.length; j++) {
            html += 泛用格子html(模.产物[j], 模.材料.length + j);
        }
        html += '</div>';
    }
    $('genericBody').innerHTML = html;
    $('genericHead').textContent = '按 json 猜着改 · ' +
        ((state.raw.json && state.raw.json.type) || '?') +
        (泛用.选中 >= 0 ? ' · 选中第 ' + (泛用.选中 + 1) + ' 格' : '');
    $('genericAdd').hidden = !Array.isArray(state.raw.json && state.raw.json.ingredients);
    $('genericBox').hidden = false;
    $('viewEdit').classList.add('generic-on');
    renderCand();
}
function 泛用快速放入(id) {
    var 材料 = (泛用.模型 && 泛用.模型.材料) || [];
    var 号 = 泛用.选中;
    if (号 < 0 || 号 >= 材料.length) {
        号 = -1;
        for (var i = 0; i < 材料.length; i++) {
            if (材料[i].id === 'minecraft:air' || !材料[i].id) {
                号 = i;
                break;
            }
        }
        if (号 < 0) {
            号 = 0;
        }
    }
    return 泛用放物品到(号, id);
}
function 泛用放物品到(号, id) {
    var 项 = 泛用格们()[号];
    if (!项) {
        $('banner').textContent = '先点左边一个格子，再点右边的物品';
        return false;
    }
    if (项.类型 === '看不懂') {
        $('banner').textContent = '这一格看不懂，原样留着（要改就直接改右边 json）';
        return false;
    }
    var 是标签 = String(id || '').charAt(0) === '#';
    // 多选格里点了某一种：只换那一种，不动整组
    if (项.类型 === '多选' && 泛用.子选 >= 0) {
        var 子 = 项.子[泛用.子选];
        if (!子) {
            $('banner').textContent = '这一种已经没了，点一下格子重新选';
            泛用.子选 = -1;
            画泛用();
            return false;
        }
        if ((是标签 && 子.类型 !== '标签') || (!是标签 && 子.类型 === '标签')) {
            问一下('把这一种硬改掉？',
                '这一种现在是「' + (子.类型 === '标签' ? '标签 #' + 子.id : 子.id) +
                '」，换成「' + (是标签 ? '标签 #' + id.slice(1) : id) + '」会换掉 item / tag 写法：结构变了。',
                '硬改').then(function (行) {
                    if (行) {
                        泛用硬写(号, id, 是标签, 子.路);
                    }
                });
            return false;
        }
        var 子写入 = 是标签
            ? core.泛用换值(state.raw.json, 子.路, id.slice(1))
            : core.泛用写(state.raw.json, 子.路, id);
        if (!子写入) {
            $('banner').textContent = '这一种写不进去，还是直接改右边 json 吧';
            return false;
        }
        泛用收尾(号, id, '这一种换成了 ' + displayName(id) + '（记得「保存」或「另存为」）');
        return true;
    }
    var 要变写法 = (是标签 && 项.类型 !== '标签') || (!是标签 && 项.类型 === '标签') ||
        项.类型 === '多选';
    if (要变写法) {
        var 原名 = 项.类型 === '标签' ? '标签 #' + 项.id
            : 项.类型 === '多选' ? '任意 ' + 项.ids.length + ' 种之一' : '物品 ' + 项.id;
        var 新名 = 是标签 ? '标签 #' + id.slice(1) : '物品 ' + id;
        问一下('把这一格硬改掉？',
            '这一格现在是「' + 原名 + '」，你要换成「' + 新名 + '」。\n' +
            (项.类型 === '多选'
                ? '这一格是“其中任意一种”，换成单件会把这一组塌成 1 种：结构变了。\n'
                : '这会把 json 里的写法从 ' + (项.类型 === '标签' ? 'tag' : 'item') +
                  ' 换成 ' + (是标签 ? 'tag' : 'item') + '：结构变了。\n') +
            '游戏认不认不敢保证，改完记得「另存为」试一份。',
            '硬改').then(function (行) {
                if (行) {
                    泛用硬写(号, id, 是标签);
                }
            });
        return false;
    }
    var 写入 = 是标签
        ? core.泛用换值(state.raw.json, 项.路, id.slice(1))
        : core.泛用写(state.raw.json, 项.路, id);
    if (!写入) {
        $('banner').textContent = '这一格写不进去，还是直接改右边 json 吧';
        return false;
    }
    泛用收尾(号, id, '换成了 ' + displayName(id) + '（记得「保存」或「另存为」）');
    return true;
}
function 泛用硬写(号, id, 是标签, 路) {
    var 项 = 泛用格们()[号];
    if (!项) {
        return false;
    }
    var 写入 = core.泛用强写(state.raw.json, 路 || 项.路, 是标签 ? '标签' : '物品',
        是标签 ? id.slice(1) : id);
    if (!写入) {
        $('banner').textContent = '这一格硬改不进去，还是直接改右边 json 吧';
        return false;
    }
    泛用收尾(号, id, '硬改成了 ' + displayName(id) + '（结构变了，记得「另存为」试一份）');
    return true;
}
// 多选格里删掉一种 / 再加一种（都会改结构，先问）
function 泛用删子(号, k) {
    var 项 = 泛用格们()[号];
    if (!项 || 项.类型 !== '多选') {
        return;
    }
    var 子 = 项.子[k];
    if (!子) {
        return;
    }
    if (项.子.length <= 1) {
        $('banner').textContent = '这一组只剩一种了：再删就成单件，想换就点右边物品';
        return;
    }
    问一下('删掉这一种？',
        '这一组里少了「' + (子.类型 === '标签' ? '标签 #' + 子.id : 子.id) +
        '」：结构变了，游戏不一定还认。\n只想换它的话，点它、再点右边物品就行。', '删').then(function (行) {
            if (!行) {
                return;
            }
            if (!core.泛用删(state.raw.json, 子.路)) {
                $('banner').textContent = '这一种删不掉';
                return;
            }
            泛用.子选 = -1;
            泛用.模型 = core.泛用猜(state.raw.json);
            updateJson();
            画泛用();
            $('banner').textContent = '删掉了一种：结构变了，记得另存为试一份';
        });
}
function 泛用格框(号) {
    var 格 = document.querySelector('#genericBody [data-gslot="' + 号 + '"]');
    return 格 ? 格.getBoundingClientRect() : null;
}
function 泛用加选中(号, id) {
    var 项 = 泛用格们()[号];
    if (!项 || 项.类型 !== '多选' || !id) {
        return false;
    }
    var k = core.泛用加选(state.raw.json, 项.路);
    if (k < 0) {
        return false;
    }
    var 是标签 = String(id).charAt(0) === '#';
    var 写进 = core.泛用强写(state.raw.json, 项.路.concat([k]),
        是标签 ? '标签' : '物品', 是标签 ? id.slice(1) : id);
    if (!写进) {
        return false;
    }
    泛用.选中 = 号;
    泛用.子选 = k;
    泛用.模型 = core.泛用猜(state.raw.json);
    updateJson();
    画泛用();
    renderCand();
    $('banner').textContent = '加了一种：' + displayName(id);
    return true;
}
function 泛用加一种(号) {
    var 项 = 泛用格们()[号];
    if (!项 || 项.类型 !== '多选') {
        return;
    }
    问一下('再加一种？',
        '这一组会多一件（先照最后一件复制，你再点它换掉）：结构变了，游戏认不认不敢保证。',
        '加一种').then(function (行) {
            if (!行) {
                return;
            }
            var k = core.泛用加选(state.raw.json, 项.路);
            if (k < 0) {
                $('banner').textContent = '加不了：这一格不是多选组';
                return;
            }
            泛用.选中 = 号;
            泛用.子选 = k;
            泛用.模型 = core.泛用猜(state.raw.json);
            updateJson();
            画泛用();
            $('banner').textContent = '加了一种：点它再点右边物品换掉，记得另存为试一份';
        });
}
function 泛用收尾(号, id, 话) {
    泛用.选中 = 号;
    泛用.模型 = core.泛用猜(state.raw.json);
    updateJson();
    画泛用();
    $('banner').textContent = 话;
}
function 泛用换位(从, 到) {
    var 们 = 泛用格们();
    var 甲 = 们[从];
    var 乙 = 们[到];
    if (!甲 || !乙 || 从 === 到) {
        return false;
    }
    if (!泛用可拖(甲) || !泛用可拖(乙)) {
        $('banner').textContent = '这一格拖不动（看不懂的那种）';
        return false;
    }
    if (甲.类型 !== 乙.类型) {
        var 甲名 = 甲.类型 === '标签' ? '标签 #' + 甲.id : '物品 ' + 甲.id;
        var 乙名 = 乙.类型 === '标签' ? '标签 #' + 乙.id : '物品 ' + 乙.id;
        问一下('两格写法不一样，硬换？',
            '第 ' + (从 + 1) + ' 格是「' + 甲名 + '」，第 ' + (到 + 1) + ' 格是「' + 乙名 + '」。\n' +
            '对调会把两格的 item / tag 写法互换：结构变了，游戏认不认不敢保证。\n' +
            '改完先「另存为」一份试试。', '硬换').then(function (行) {
                if (!行) {
                    return;
                }
                core.泛用强写(state.raw.json, 甲.路, 乙.类型, 乙.id);
                core.泛用强写(state.raw.json, 乙.路, 甲.类型, 甲.id);
                泛用.选中 = 到;
                泛用.模型 = core.泛用猜(state.raw.json);
                updateJson();
                画泛用();
                $('banner').textContent = '两格硬换好了（结构变了，记得另存为试一份）';
            });
        return false;
    }
    var 甲id = 甲.id;
    var 乙id = 乙.id;
    core.泛用换值(state.raw.json, 甲.路, 乙id);
    core.泛用换值(state.raw.json, 乙.路, 甲id);
    泛用.选中 = 到;
    泛用.模型 = core.泛用猜(state.raw.json);
    updateJson();
    画泛用();
    $('banner').textContent = '两格对调了（记得保存）';
    return true;
}
function 泛用清空(号) {
    var 项 = 泛用格们()[号];
    if (!项) {
        return;
    }
    if (项.类型 === '看不懂') {
        $('banner').textContent = '这一格看不懂，清不了（要清就直接改右边 json）';
        return;
    }
    if (项.类型 === '多选') {
        $('banner').textContent = '这一格是「任意 N 种」，要换就整组换成一件（会先问一句）';
        return;
    }
    if (项.类型 === '标签') {
        问一下('把标签格清成空气？',
            '这一格现在是「标签 #' + 项.id + '」，清空会把 tag 换成 item: minecraft:air：' +
            '结构变了，游戏认不认不敢保证。', '清空').then(function (行) {
                if (!行) {
                    return;
                }
                if (!core.泛用强写(state.raw.json, 项.路, '物品', 'minecraft:air')) {
                    $('banner').textContent = '这一格清不了，还是改右边 json 吧';
                    return;
                }
                泛用.模型 = core.泛用猜(state.raw.json);
                updateJson();
                画泛用();
                $('banner').textContent = '清成空气了（结构变了，记得另存为试一份）';
            });
        return;
    }
    if (!core.泛用换值(state.raw.json, 项.路, 'minecraft:air')) {
        $('banner').textContent = '这一格清不了，还是改右边 json 吧';
        return;
    }
    泛用.模型 = core.泛用猜(state.raw.json);
    updateJson();
    画泛用();
    $('banner').textContent = '清成空气了（minecraft:air）：格子还在，游戏里就是个空位';
}
function 泛用删格(号) {
    var 项 = 泛用格们()[号];
    if (!项) {
        return;
    }
    if (!项.可删) {
        $('banner').textContent = '这一格删不了（删了就没材料 / 没产物了），要删只能改右边 json';
        return;
    }
    var 在哪 = 项.路[0] === 'results' ? 'results' : 项.路[0];
    问一下('删掉这一格？',
        '删掉以后 ' + 在哪 + ' 就少一条：结构变了，游戏多半会把它当成"少一个材料 / 产物"的配方，' +
        '不保证还能用。\n只想换物品的话，点这一格再点右边物品就行，不用删。', '删').then(function (行) {
            if (!行) {
                return;
            }
            if (!core.泛用删(state.raw.json, 项.路)) {
                $('banner').textContent = '这一格删不掉';
                return;
            }
            泛用.选中 = -1;
            泛用.模型 = core.泛用猜(state.raw.json);
            updateJson();
            画泛用();
            $('banner').textContent = '删了一格：结构变了，记得另存为一份先试';
        });
}
function 泛用加格() {
    if (!state.raw || !Array.isArray(state.raw.json.ingredients)) {
        $('banner').textContent = '这段 json 没有 ingredients 列表，加不了格（硬加会改坏别的东西）';
        return;
    }
    问一下('在后面加一格？',
        '加了以后 ingredients 会多一条：结构变了，游戏认不认不敢保证。\n' +
        '新格先照最后一格复制一份，加完点它、再点右边物品换掉。', '加一格').then(function (行) {
            if (!行) {
                return;
            }
            var 号 = core.泛用加(state.raw.json);
            if (号 < 0) {
                $('banner').textContent = '加不了：这个 json 的 ingredients 不是列表';
                return;
            }
            泛用.选中 = 号;
            泛用.模型 = core.泛用猜(state.raw.json);
            updateJson();
            画泛用();
            $('banner').textContent = '加了一格：记得换成你要的物品，再另存为试一份';
        });
}
function 挪泛用(方向) {
    var 们 = 泛用格们();
    if (!们.length) {
        return false;
    }
    var 号 = 泛用.选中 < 0 ? 0 : 泛用.选中;
    if (方向 === 'left') {
        号 = Math.max(0, 号 - 1);
    } else if (方向 === 'right') {
        号 = Math.min(们.length - 1, 号 + 1);
    } else if (方向 === 'up') {
        号 = 0;
    } else if (方向 === 'down') {
        号 = 们.length - 1;
    } else {
        return false;
    }
    泛用.选中 = 号;
    画泛用();
    $('banner').textContent = '选中第 ' + (号 + 1) + ' 格：' + (们[号].id || '原样');
    return true;
}
function 开泛用菜单(event, 号) {
    var 项 = 泛用格们()[号];
    if (!项) {
        return;
    }
    泛用.选中 = 号;
    画泛用();
    $('gMenu').setAttribute('data-gslot', String(号));
    var 名 = 项.类型 === '标签' ? '标签 ' : '';
    $('gMenuHead').textContent = 名 + (项.id || '这一格') +
        (项.数量 > 1 ? ' ×' + 项.数量 : '');
    $('gMenuCopy').hidden = !项.id || 项.类型 === '多选';
    $('gMenuSniff').hidden = !项.id || 项.类型 !== '物品';
    $('gMenuAir').hidden = 项.类型 === '看不懂' || 项.id === 'minecraft:air';
    $('gMenuAdd').hidden = !Array.isArray(state.raw.json.ingredients);
    $('gMenuSub').hidden = 项.类型 !== '多选';
    $('gMenuCand').hidden = 项.类型 !== '多选';
    $('gMenuDel').hidden = !项.可删;
    $('gMenuSep').hidden = $('gMenuAdd').hidden && $('gMenuDel').hidden &&
        $('gMenuSub').hidden;
    $('gMenu').hidden = false;
    摆菜单($('gMenu'), event.clientX, event.clientY);
}
function 关泛用菜单() {
    $('gMenu').hidden = true;
}
function updateJson() {
    if (state.raw) {
        return 原样json();
    }
    if (isLootMode()) {
        var lootJson = 战利品json();
        $('jsonOut').textContent = JSON.stringify(lootJson, null, 2);
        state.warnings = 空掉落提醒();
        renderWarnings(state.warnings);
        $('lootWhere').textContent = '存到 ' + 战利品位置();
        renderSaveButtons();
        return { json: lootJson, warnings: state.warnings };
    }
    var built = core.build(state.data);
    var conflicts = gateConflicts();
    if (conflicts.length) {
        built.warnings.push('这个配方纸 id 已经在给 ' + conflicts.join('、') + ' 用，' +
            '同一张配方纸会一起解锁这些配方');
    }
    state.warnings = built.warnings;
    $('jsonOut').textContent = JSON.stringify(built.json, null, 2);
    renderWarnings(built.warnings);
    renderGate(built);
    if (state.nameAuto) {
        var auto = core.fileNameFor(built.json);
        if (auto) {
            state.data.name = auto;
            $('name').value = auto;
        }
    }
    var folder = core.MODES[state.data.mode].folder;
    var name = (state.data.name || '').trim() || 'new_recipe';
    var bad = !/^[a-z0-9_.-]+$/.test(name);
    var sub = (folder === 'workbench' || folder === 'repair') ? folder + '/' : '';
    $('fileHint').innerHTML = bad
        ? '<span class="err">文件名只能用 小写字母、数字、下划线、点、减号</span>'
        : '存到 data/cuihom/recipes/' + sub + esc(name) + '.json';
    renderSaveButtons();
    renderAdv(built.json);
    return built;
}
