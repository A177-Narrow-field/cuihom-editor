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
function 拖放(id, 命中) {
    if (state.搬) {
        var 源 = state.搬;
        state.搬 = null;
        搬动(源, 命中);
        return;
    }
    if (state.搬掉落) {
        var 源条 = state.搬掉落;
        state.搬掉落 = null;
        if (搬掉落(源条, 命中)) {
            return;
        }
        $('banner').textContent = '这两条不能换，物品没动';
        return;
    }
    if (!id || !命中) {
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
    if (!源 || !命中 || 命中.pool !== undefined) {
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
    var 乙物 = 取出物品(乙条);
    if (!甲物 || !乙物) {
        return false;
    }
    换物品(甲条, 乙物);
    换物品(乙条, 甲物);
    state.lootSel = { pool: 命中.pool, entry: 命中.entry };
    if (命中.child !== undefined && 命中.child !== null) {
        state.lootSel.child = 命中.child;
    }
    renderLootEdit();
    updateJson();
    $('banner').textContent = 乙物.name ? '两边的物品换过来了（权重留在原位）'
        : '物品挪过去了（权重留在原位）';
    return true;
}
function 最近目标(容器, x, y) {
    var 节点 = 容器.querySelectorAll(
        '.slot[data-kind], .loot-row[data-entry]');
    var 最近 = null;
    var 最近距 = Infinity;
    Array.prototype.forEach.call(节点, function (node) {
        var 框 = node.getBoundingClientRect();
        var dx = (框.left + 框.right) / 2 - x;
        var dy = (框.top + 框.bottom) / 2 - y;
        var 距 = dx * dx + dy * dy;
        if (距 < 最近距) {
            最近距 = 距;
            最近 = node;
        }
    });
    if (!最近) {
        return null;
    }
    var 行 = 最近.closest('.loot-row[data-entry]');
    if (行) {
        var 池 = 行.closest('.loot-pool');
        var 条 = parseInt(行.getAttribute('data-entry'), 10);
        var 池号 = 池 ? parseInt(池.getAttribute('data-pool'), 10) : NaN;
        if (isNaN(条) || isNaN(池号)) {
            return null;
        }
        return { pool: 池号, entry: 条 };
    }
    var kind = 最近.getAttribute('data-kind');
    var raw = 最近.getAttribute('data-index');
    var index = kind === 'center' ? 0 : parseInt(raw, 10);
    if (!kind || isNaN(index)) {
        return null;
    }
    return { kind: kind, index: index };
}
function 开拖动放置(容器, 解析) {
    var node = $(容器);
    if (!node) {
        return;
    }
    var 兜底 = 容器 === 'grid';
    function 算(event) {
        var 命中 = 解析(event.target);
        if (命中 || !兜底) {
            return 命中;
        }
        return 最近目标(node, event.clientX, event.clientY);
    }
    node.addEventListener('dragover', function (event) {
        if (算(event)) {
            event.preventDefault();
            if (event.dataTransfer) {
                event.dataTransfer.dropEffect = (state.搬 || state.搬掉落) ? 'move' : 'copy';
            }
        }
    });
    node.addEventListener('drop', function (event) {
        var 命中 = 算(event);
        if (!命中) {
            return;
        }
        var id = (event.dataTransfer && event.dataTransfer.getData('text/plain')) || state.拖拽;
        event.preventDefault();
        state.拖拽 = null;
        拖放(id, 命中);
    });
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
        关连放();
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
        '中键点空白处取消';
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
