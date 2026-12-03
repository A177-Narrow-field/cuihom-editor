/* 界面逻辑：读物品表/配方，拼 5×5 或 3×3，实时出 json。 */
(function () {
    'use strict';

    var core = window.RecipeCore;
    var $ = function (id) { return document.getElementById(id); };

    var 焦点 = { 区: '格子' };
    var state = {
        data: core.createState('workbench-shaped'),
        items: [],
        itemMap: new Map(),
        tags: [],
        tagMap: new Map(),
        namespaces: [],
        recipes: [],
        // 配方库 / 战利品库右面板里点中一件物品：记下来，Ctrl+C 就复制它
        预览物品: null,
        workspaces: [],
        filter: { text: '', ns: 'all' },
            browse: { query: '', kind: 'all', json: null, id: '', src: '', jsonText: '', path: '', rel: '', root: '' },
        brush: null,
        // 候选小窗开着的那一格（右键 →「候选…」才开）：{kind, index}
        cand: null,
        brushMode: false,
        // 右侧列表里点中的物品：只"选上"，要再点左边的格子（或拖过去）才真放进去
        选品: null,
        拖拽: null,
        搬掉落: null,
        // 单独选中的是哪一种物品（一格里有好几种“任意一种”时，右键/左键能指认到某一个）
        选中项: null,
        // 右键「复制」复制下来的物品：{id, 名, 数量}
        剪贴: null,
        source: null,
        // 不认识的配方类型（切石、别的模组自定义）：不进表单，按原样 json 编辑、原样写回
        raw: null,
        nameAuto: true,
        updateUrl: '',
        updateLatest: '',
        // 上一次生成的警告：有警告就不覆盖原文件
        warnings: [],
        // 编辑页签里现在编的是战利品表还是配方；战利品表不动 state.data，
        // 切回去配方内容还在
        lootActive: false,
        lootMode: '',
        lootSel: null,
        lootPreview: null
    };

    // ==================== 小工具 ====================

    function esc(text) {
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function getJson(url) {
        return fetch(url).then(function (response) {
            if (!response.ok) {
                throw new Error('请求失败 ' + response.status);
            }
            return response.json();
        });
    }

    function iconUrl(entry) {
        if (!entry || !entry.icon) {
            return null;
        }
        return '/api/tex?ns=' + encodeURIComponent(entry.icon.ns) +
            '&path=' + encodeURIComponent(entry.icon.path);
    }

    // 标签的图标：拿标签里第一件物品的贴图，右下角压一个 # 角标
    function 标签图标(id) {
        var tag = state.tagMap.get(id);
        var 首 = tag && tag.first ? state.itemMap.get(tag.first) : null;
        var url = iconUrl(首);
        if (url) {
            return '<span class="tagicon" title="标签 ' + esc(id) + '"><img src="' +
                esc(url) + '" alt=""><em>#</em></span>';
        }
        return '<span class="tagmark">#</span>';
    }

    // 一个物品的图标；标签用成员图标 + # 角标，认不出来的用 ?
    function iconMark(id) {
        if (id.charAt(0) === '#') {
            return 标签图标(id);
        }
        var url = iconUrl(lookup(id));
        return url ? '<img src="' + esc(url) + '" alt="">' : '<span class="tagmark">?</span>';
    }

    function slotInner(cell, opts) {
        opts = opts || {};
        var items = cell && cell.items ? cell.items : [];
        if (!items.length) {
            return '';
        }
        function 框(id, index, clickable) {
            return '<i' + (clickable ? ' data-alt="' + index + '"' : '') +
                ' data-item="' + esc(id) + '"' +
                ' title="' + esc(displayName(id)) + '">' + iconMark(id) + '</i>';
        }
        var html;
        if (opts.wide && (items.length > 1 || opts.add)) {
            html = '<span class="strip">' +
                items.map(function (id, index) { return 框(id, index, true); }).join('') +
                (opts.add ? '<i class="add" data-alt="add" title="点这里放右边选中的物品，多添一种">+</i>' : '') +
                '</span>';
        } else if (items.length === 1) {
            html = iconMark(items[0]);
        } else {
            var shown = items.slice(0, 4);
            html = '<span class="mini n' + shown.length + '">' +
                shown.map(function (id) { return 框(id, 0, false); }).join('') + '</span>';
            if (items.length > shown.length) {
                html += '<span class="alt">+' + (items.length - shown.length) + '</span>';
            }
        }
        if (cell.count > 1) {
            html += '<span class="count">' + cell.count + '</span>';
        }
        return html;
    }

    function lookup(id) {
        if (!id) {
            return null;
        }
        var 件 = core.拆物品(id);
        if (件.id.charAt(0) === '#') {
            return state.tagMap.get(件.id) || { id: 件.id, label: 件.id, tag: true };
        }
        return state.itemMap.get(件.id) || { id: 件.id, name: 件.id, icon: null };
    }

    function displayName(id) {
        var entry = lookup(id);
        if (!entry) {
            return '';
        }
        var 件 = core.拆物品(id);
        if (件.id.charAt(0) === '#') {
            return (entry.label || 件.id) + (entry.hint ? '（' + entry.hint + '）' : '');
        }
        return entry.name || 件.id;
    }

    // 一个格子/槽位的 html。cell 形如 {items, count}，可以是 null。
    function slotNode(cell, opts) {
        opts = opts || {};
        var classes = ['slot'];
        if (opts.cls) {
            classes.push(opts.cls);
        }
        if (opts.selected) {
            classes.push('sel');
        }
        var items = cell && cell.items ? cell.items : [];
        var first = items[0];
        var inner = '';
        if (!first) {
            classes.push('empty');
        } else {
            inner = slotInner(cell, { wide: !!opts.wide, add: !!opts.add });
            if (items.length > 1 || (opts.wide && opts.add)) {
                classes.push('multi');
                if (opts.wide) {
                    classes.push('wide');
                }
            }
        }
        var attrs = [];
        if (opts.kind) {
            attrs.push('data-kind="' + opts.kind + '"');
        }
        if (opts.index !== undefined && opts.index !== null) {
            attrs.push('data-index="' + opts.index + '"');
        }
        // 预览里的槽记下里面是哪些物品：右键能复制 / 反查
        if (items.length) {
            attrs.push('data-item="' + esc(items.join('|')) + '"');
        }
        var title = first ? displayName(first) + ' ×' + (cell.count || 1) : '';
        if (items.length > 1) {
            title = items.map(displayName).join(' / ');
        }
        // 有东西的槽位可以拖着换个位置（拖到别的格子就搬过去，那边有东西就换过来）
        if (first && opts.kind) {
            attrs.push('draggable="true"');
        }
        return '<div ' + attrs.join(' ') + ' class="' + classes.join(' ') +
            '" title="' + esc(title) + '">' + inner + '</div>';
    }

    function cellAt(kind, index) {
        if (kind === 'center') {
            return state.data.center.cell;
        }
        if (kind === 'shapeless') {
            return state.data.shapeless[index];
        }
        if (kind === 'cell') {
            return state.data.cells[index];
        }
        return null;
    }

    function setCellAt(kind, index, cell) {
        if (kind === 'center') {
            state.data.center.cell = cell;
        } else if (kind === 'shapeless') {
            state.data.shapeless[index] = cell;
        } else if (kind === 'cell') {
            state.data.cells[index] = cell;
        }
    }

    function cellFilled(kind, index) {
        if (kind === 'out') {
            var out = state.data.outputs[index];
            return !!(out && out.id);
        }
        var cell = cellAt(kind, index);
        return !!(cell && cell.items && cell.items.length);
    }

    // 这一下点击是不是“删”：按住 Shift 点
    function 要删点击(event) {
        return !!(event && event.shiftKey);
    }

    // Shift 点：直接清掉这一格/这个产物，不用先选中再点“清空”
    function clearTarget(kind, index) {
        if (kind === 'out') {
            state.data.outputs[index] = undefined;
            return;
        }
        if (kind === 'shapeless') {
            // 材料是一格一件：清掉就整格去掉，别留个空框（删一件，那排就短一格）
            state.data.shapeless.splice(index, 1);
            var sel = state.data.sel;
            if (sel && sel.kind === 'shapeless' && sel.index >= index) {
                state.data.sel = { kind: 'shapeless',
                    index: Math.max(0, Math.min(index - 1, state.data.shapeless.length - 1)) };
            }
            return;
        }
        setCellAt(kind, index, null);
    }

    // ==================== 渲染 ====================

    function renderModeSelect() {
        var select = $('mode');
        // 原版的和萃纮的分两摞，找起来不用在一长条里翻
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
            // 无形状：材料就是一排小格（跟有形状的单框一样大），摆在产物左边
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

    // 烹饪与锻造：没有网格，就是几个带名字的槽；修理台是一个目标槽 + 下面一串材料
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
                // 材料横着排一格一件，跟无形状那排一样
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

    // 修理台的几个数字：每份修多少、几级台子、每份经验、优先级
    function renderRepair() {
        var repair = state.data.repair;
        $('repairMode').value = repair.mode;
        // 比例用百分数给人看（25 就是 25%），json 里还是写 0.25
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

    // 材料格子：一格一件（修理台一份、无形状一项），一排横着摆。
    // 末尾那个空格只是画出来等你放，不存进配方；删掉一件，格子跟着少一个。
    // 无形状和修理台共用这一套，别各写一遍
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

    // 产物那一格选中时，下面多一行：数量 + nbt。
    // 数量在物品框上就看得到（格子里 ×N），nbt 只能在这儿填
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

    // 单独选中一种物品：只加个高亮，让“删的是哪一个”看得出来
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

    // 选中某一种物品（修理台目标那一排小框用得上）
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

    // 警告放在编辑区左边（紧贴格子下面）：玩家都盯着这边，右边 json 那栏平时没人往下看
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

    // ==================== 候选 ====================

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

    // 某一个位置在屏幕上的框（候选小窗贴在它旁边；点大框弹窗时也用它）
    function 找位置框(kind, index) {
        // 先找小框（格子、材料行），找不到再退回那一整块大框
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
        state.data.sel = { kind: kind, index: 号 };
        state.选中项 = null;
        renderAll();
        var pop = $('candPop');
        pop.hidden = false;
        if (typeof x !== 'number' || typeof y !== 'number') {
            var 框 = 找位置框(kind, 号);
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

    // 候选行上的 ×：只删这一种
    function 删候选(i) {
        var sel = 候选目标();
        if (!sel) {
            return;
        }
        var cell = cellAt(sel.kind, sel.index);
        if (!cell || !cell.items || !cell.items[i]) {
            return;
        }
        var 名 = displayName(cell.items[i]);
        cell.items.splice(i, 1);
        if (!cell.items.length) {
            // 材料是一格一件：这一格空了就整格去掉，别留空框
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

    // 原样模式：不认识的配方类型，界面只给 json，保存时原样写回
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

    // 左边（可视化改、清空、加格…）动了 json：右边要是开着编辑框，内容也得跟着换，
    // 不然显示的还是刚载入时那份。正在框里打字（有焦点）就别抢，别把人写了一半的盖掉
    function 同步json框() {
        var 框 = $('jsonEditBox');
        if (!状态json.在编 || !框 || document.activeElement === 框) {
            return;
        }
        框.value = $('jsonOut').textContent;
    }

    // ==================== 泛用可视化（模组自己的配方）====================
    // 只在原样模式用：按 json 里的材料 / 产物猜几格，只换物品，格子数照原文件。
    // 默认关着 —— 猜出来的界面不保证游戏认，要让玩家自己点确认才开。

    var 泛用 = { 开: false, 模型: null, 选中: -1 };

    function 泛用重置() {
        泛用.开 = false;
        泛用.模型 = null;
        泛用.选中 = -1;
        $('genericBox').hidden = true;
        $('viewEdit').classList.remove('generic-on');
    }

    // 左边说明里那颗「试试可视化改」：json 里没有材料 / 产物就藏起来，别让玩家白点
    function 刷新泛用入口() {
        var 猜 = state.raw ? core.泛用猜(state.raw.json) : { 有东西: false };
        $('genericStart').hidden = !猜.有东西;
        $('genericCannot').hidden = 猜.有东西;
        if (!猜.有东西) {
            $('genericCannot').textContent = '这段 json 里没有 ingredients / result 这类字段，猜不出格子。';
        }
        return 猜;
    }

    // 材料格 + 产物格排成一串，下标就是格子号（界面和点选都用这个）
    function 泛用格们() {
        if (!泛用.模型) {
            return [];
        }
        var 们 = 泛用.模型.材料.slice();
        if (泛用.模型.产物) {
            们.push(泛用.模型.产物);
        }
        return 们;
    }

    // 这格能不能拖（标签格也能拖，只要两格都是标签就还是对调）
    function 泛用可拖(项) {
        return !!项 && (项.可换 || 项.类型 === '标签');
    }

    function 泛用格子html(项, 号) {
        var 选中 = 泛用.选中 === 号;
        var 芯;
        var 说明 = 项.id ? 项.id.split(':').pop() : '原样';
        if (项.类型 === '标签') {
            芯 = '<div class="slot' + (选中 ? ' sel' : '') + '" title="标签：' + esc(项.id) +
                '（放别的标签直接换；放物品会先问你，硬改会换写法）"><span class="tagcell">#</span></div>';
            说明 = 项.id;
        } else if (项.id === 'minecraft:air') {
            // 原版的"空位"就是空气：画成空格子，别画个问号吓人
            芯 = '<div class="slot' + (选中 ? ' sel' : '') + ' empty" title="空气（原版的空位）"></div>';
            说明 = '空气';
        } else if (项.类型 === '看不懂' || !项.id) {
            芯 = '<div class="slot' + (选中 ? ' sel' : '') + '" title="这一格看不懂，原样留着">?</div>';
        } else {
            芯 = slotNode({ items: [项.id], count: 项.数量 || 1 }, { selected: 选中 });
        }
        // 选中的这一格整个套一个框：光给图标描边，深色背景上根本看不出来选中了谁
        return '<div class="gb-cell' + (选中 ? ' sel' : '') + '" data-gslot="' + 号 + '"' +
            (泛用可拖(项) ? ' draggable="true"' : '') + '>' + 芯 +
            '<span class="cap">' + esc(说明) + '</span></div>';
    }

    // 拖到格子缝里也算最近的那一格（跟左边格子一套做法）：不然松手偏两像素就像没反应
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

    // 拖动时把落点那格点亮，玩家能看清松手会落哪儿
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
        if (模.产物) {
            html += '<div class="gb-row"><span class="gb-label">产物</span>' +
                泛用格子html(模.产物, 模.材料.length) + '</div>';
        }
        $('genericBody').innerHTML = html;
        $('genericHead').textContent = '按 json 猜着改 · ' +
            ((state.raw.json && state.raw.json.type) || '?') +
            (泛用.选中 >= 0 ? ' · 选中第 ' + (泛用.选中 + 1) + ' 格' : '');
        // 只有 json 里真有 ingredients 列表才给「加一格」：加别的地方纯属瞎猜
        $('genericAdd').hidden = !Array.isArray(state.raw.json && state.raw.json.ingredients);
        $('genericBox').hidden = false;
        $('viewEdit').classList.add('generic-on');
    }

    // 右边物品列表点一件：换成选中的那一格（没选就是第 1 格）
    function 泛用放物品(id) {
        return 泛用放物品到(泛用.选中 >= 0 ? 泛用.选中 : 0, id);
    }

    // Shift 点物品：塞进选中的格子；没选就找第一格空的（空气），没有就第 1 格
    function 泛用快速放入(id) {
        var 们 = 泛用格们();
        var 号 = 泛用.选中;
        if (号 < 0 || 号 >= 们.length) {
            号 = -1;
            for (var i = 0; i < 们.length; i++) {
                if (们[i].id === 'minecraft:air' || !们[i].id) {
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

    // 换掉第 号 格里的物品：只写那一个位置，别的原样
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
        // 物品列表「标签」页签里的是 #minecraft:planks 这种
        var 是标签 = String(id || '').charAt(0) === '#';
        var 要变写法 = (是标签 && 项.类型 !== '标签') || (!是标签 && 项.类型 === '标签');
        if (要变写法) {
            // 硬改能给，但要先说清楚：这一格的性质变了，游戏认不认不敢保证
            var 原名 = 项.类型 === '标签' ? '标签 #' + 项.id : '物品 ' + 项.id;
            var 新名 = 是标签 ? '标签 #' + id.slice(1) : '物品 ' + id;
            问一下('把这一格硬改掉？',
                '这一格现在是「' + 原名 + '」，你要换成「' + 新名 + '」。\n' +
                '这会把 json 里的写法从 ' + (项.类型 === '标签' ? 'tag' : 'item') + ' 换成 ' +
                (是标签 ? 'tag' : 'item') + '：结构变了，游戏认不认不敢保证。\n' +
                '只是想在这两个之间换？点「取消」，改成同类型的就行。改完记得「另存为」试一份。',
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

    // 确认之后才走的"硬改"：item ↔ tag 互换写法
    function 泛用硬写(号, id, 是标签) {
        var 项 = 泛用格们()[号];
        if (!项) {
            return false;
        }
        var 写入 = core.泛用强写(state.raw.json, 项.路, 是标签 ? '标签' : '物品',
            是标签 ? id.slice(1) : id);
        if (!写入) {
            $('banner').textContent = '这一格硬改不进去，还是直接改右边 json 吧';
            return false;
        }
        泛用收尾(号, id, '硬改成了 ' + displayName(id) + '（结构变了，记得「另存为」试一份）');
        return true;
    }

    // 换完之后大家一起做的收尾：重算模型、刷新右边 json、重画
    function 泛用收尾(号, id, 话) {
        泛用.选中 = 号;
        泛用.模型 = core.泛用猜(state.raw.json);
        updateJson();
        画泛用();
        $('banner').textContent = 话;
    }

    // 两格对调：只是换位置，条数不变，所以不算改结构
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
        // 物品格和标签格混着换会把写法整个换掉：先问一句，玩家同意才硬换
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

    // 清空一格 = 改成空气（minecraft:air）。原版里"空位"就是空气，条目还在，结构不变
    function 泛用清空(号) {
        var 项 = 泛用格们()[号];
        if (!项) {
            return;
        }
        if (项.类型 === '看不懂') {
            $('banner').textContent = '这一格看不懂，清不了（要清就直接改右边 json）';
            return;
        }
        // 标签格清成空气也是换写法：玩家确认了才做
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

    // 删掉一格 / 加一格都要改 ingrdients 的条数，所以先问一句
    function 泛用删格(号) {
        var 项 = 泛用格们()[号];
        if (!项) {
            return;
        }
        if (项.路[0] !== 'ingredients') {
            $('banner').textContent = '这一格删不了（删了就没材料 / 没产物了），要删只能改右边 json';
            return;
        }
        问一下('删掉这一格？',
            '删掉以后 ingredients 就少一条：结构变了，游戏多半会当成"少一个材料"的配方，不保证还能用。\n' +
            '只想换物品的话，点这一格再点右边物品就行，不用删。', '删').then(function (行) {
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

    // 方向键挪选中的那一格（跟格子 / 掉落一样，键盘也能走）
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

    // 右键一格：复制 id / 反查 / 加一格 / 删这一格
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
        $('gMenuCopy').hidden = !项.id;
        $('gMenuSniff').hidden = !项.id || 项.类型 !== '物品';
        $('gMenuAir').hidden = 项.类型 === '看不懂' || 项.id === 'minecraft:air';
        $('gMenuAdd').hidden = !Array.isArray(state.raw.json.ingredients);
        $('gMenuDel').hidden = 项.路[0] !== 'ingredients';
        $('gMenuSep').hidden = $('gMenuAdd').hidden && $('gMenuDel').hidden;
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
        // 文件名默认跟着第一个产物走，用户自己改过就不再动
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

    // ==================== 解锁进度（advancement） ====================
    // 玩家拿到材料时，配方书里解锁这条配方。默认按配方的 rel 镜像到 advancements/recipes/ 下；
    // 想单独放一个文件夹也行（挑一次位置记住，之后 Shift 点击直接存回去）

    var 进度 = { 覆盖: false, 已有: false, 目录: {}, 显json: false };

    function 进度基准rel() {
        if (state.source && state.source.rel) {
            return state.source.rel;
        }
        // 工作区里的 rel 带不带 data/ 前缀看工作区自己（jar 带，直接选 data 文件夹的不带）
        var 前缀 = '';
        var 空间 = (state.workspaces || [])[0];
        if (空间 && 空间.rel_data) {
            前缀 = 'data/';
        }
        var def = core.MODES[state.data.mode] || {};
        var folder = (def.folder === 'workbench' || def.folder === 'repair') ? def.folder : '';
        var name = (state.data.name || '').trim() || 'new_recipe';
        return 前缀 + 'cuihom/recipes/' + (folder ? folder + '/' : '') + name + '.json';
    }

    // data/x/recipes/a/b.json → data/x/advancements/recipes/a/b.json
    function 进度rel() {
        var base = 进度基准rel();
        var at = base.indexOf('/recipes/');
        if (at < 0) {
            return '';
        }
        return base.slice(0, at) + '/advancements/recipes/' + base.slice(at + 9);
    }

    // 从配方 json 里挑第一个材料当解锁条件（原版解锁进度也只认一个代表材料）
    function 进度材料(配方json) {
        if (!配方json) {
            return [];
        }
        if (Array.isArray(配方json.ingredients) && 配方json.ingredients.length) {
            return core.ingredientIds(配方json.ingredients[0].ingredient || 配方json.ingredients[0]);
        }
        if (配方json.key && Array.isArray(配方json.pattern)) {
            for (var i = 0; i < 配方json.pattern.length; i++) {
                var 行 = String(配方json.pattern[i]);
                for (var j = 0; j < 行.length; j++) {
                    var 符 = 行.charAt(j);
                    if (符 !== ' ' && 配方json.key[符]) {
                        return core.ingredientIds(配方json.key[符].ingredient || 配方json.key[符]);
                    }
                }
            }
        }
        if (配方json.ingredient) {
            return core.ingredientIds(配方json.ingredient);
        }
        if (配方json.base) {
            return core.ingredientIds(配方json.base);
        }
        if (配方json.template) {
            return core.ingredientIds(配方json.template);
        }
        return [];
    }

    function 进度配方id() {
        if (state.source && state.source.id) {
            return state.source.id;
        }
        // 新配方按落地路径反推 id：data/<ns>/recipes/workbench/x.json → <ns>:workbench/x
        var base = 进度基准rel();
        var at = base.indexOf('/recipes/');
        if (at < 0) {
            return '';
        }
        var ns = base.slice(0, at).split('/').pop();
        var rest = base.slice(at + 9).replace(/\.json$/i, '');
        return ns && rest ? ns + ':' + rest : '';
    }

    function 进度json(配方json) {
        var 配方id = 进度配方id();
        // 带 nbt 的物品在模型里写成 "id\u0001nbt"：进度里只能写纯物品 id，不然游戏不认
        var 材料 = 进度材料(配方json).map(function (id) {
            return core.拆物品(id).id;
        });
        if (!配方id || !材料.length) {
            return null;
        }
        var 简称 = 材料[0].replace(/^#/, '').split(':').pop()
            .toLowerCase().replace(/[^a-z0-9_]/g, '_');
        var 条件名 = 'has_' + (简称 || 'item');
        if (条件名 === 'has_the_recipe') {
            条件名 = 'has_item';
        }
        var 标签 = [];
        var 物品 = [];
        材料.forEach(function (id) {
            if (id.charAt(0) === '#') {
                标签.push(id.slice(1));
            } else {
                物品.push(id);
            }
        });
        var 谓词 = 标签.map(function (tag) { return { tag: tag }; });
        if (物品.length) {
            谓词.push({ items: 物品 });
        }
        var 条件 = {};
        条件[条件名] = {
            conditions: { items: 谓词 },
            trigger: 'minecraft:inventory_changed'
        };
        条件['has_the_recipe'] = {
            conditions: { recipe: 配方id },
            trigger: 'minecraft:recipe_unlocked'
        };
        return {
            parent: 'minecraft:recipes/root',
            criteria: 条件,
            requirements: [[条件名, 'has_the_recipe']],
            rewards: { recipes: [配方id] },
            sends_telemetry_event: false
        };
    }

    // 这条配方落在哪个命名空间：挑过的文件夹按命名空间分开记，各模组各存各的
    function 进度命名空间() {
        var base = 进度基准rel();
        var at = base.indexOf('/recipes/');
        if (at < 0) {
            return 'cuihom';
        }
        var 段 = base.slice(0, at).split('/');
        return 段[段.length - 1] || 'cuihom';
    }

    // 解锁进度的文件名：跟配方同名，配方和进度一一对得上
    function 进度文件名() {
        var rel = 进度rel();
        return rel.split('/').pop() || 'unlock.json';
    }

    function 进度目录() {
        return 进度.目录[进度命名空间()] || '';
    }

    // 面板上那行"存到哪儿"：挑过文件夹就写那个文件夹，没挑过就是默认的镜像位置
    function 进度位置话() {
        var rel = 进度rel();
        if (!rel) {
            return '算不出存放位置（文件名还没填？）';
        }
        var 目录 = 进度目录();
        if (目录) {
            return '存到 ' + 目录 + '\\' + 进度文件名();
        }
        return '存到 ' + (rel.indexOf('data/') === 0 ? rel : 'data/' + rel);
    }

    // 这条配方是不是从 jar 里读的：jar 写不进去，进度得挑个别的地方存
    function 进度只读() {
        return !!(state.source && 来自jar(state.source.root));
    }

    function renderAdv(配方json) {
        var 面板 = $('advPanel');
        if (!面板) {
            return;
        }
        var 布局 = core.layoutOf(state.data.mode);
        if (isLootMode() || 布局 === 'repair') {
            面板.hidden = true;
            $('advJson').hidden = true;
            return;
        }
        面板.hidden = false;
        var json = 进度json(配方json);
        var rel = 进度rel();
        var 只读jar = 进度只读();
        var 目录 = 进度目录();
        if (只读jar) {
            $('advWhere').textContent = 目录
                ? '存到 ' + 目录 + '\\' + 进度文件名() + '（Shift 点击直接存这里）'
                : '这条配方在 jar 里：点一下按钮自己挑个文件夹存（挑过一次以后 Shift 点就直接存）';
        } else {
            $('advWhere').textContent = rel
                ? 进度位置话() + '（Shift 点击直接存这里）'
                : '算不出存放位置（文件名还没填？）';
        }
        $('advJson').textContent = json ? JSON.stringify(json, null, 2)
            : '（这条配方还没有材料，先往格子里放东西）';
        $('advJson').hidden = !进度.显json;
        $('advSave').disabled = !json || (!rel && !只读jar);
        $('advState').textContent = 只读jar
            ? (进度.已有 ? '上次挑的位置里已经有这条解锁进度了，再存会覆盖它'
                : '这条配方在 jar 里（只读）：解锁进度挑个数据包的 data/<命名空间>/advancements/recipes/… 存进去')
            : (进度.已有 ? '这条配方的解锁进度已经存在，点「使用并保存解锁进度功能」会覆盖它'
                : '玩家拿到材料后，配方书里会出现并解锁这条配方');
    }

    // 只是查一下有没有现成的解锁进度，用来提示"会覆盖"
    function 查进度() {
        var rel = 进度rel();
        进度.已有 = false;
        进度.覆盖 = false;
        if (!rel || isLootMode()) {
            return;
        }
        var 目录 = 进度目录();
        if (进度只读() && !目录) {
            return;     // jar 里的配方只能自己挑位置，没挑过就没什么可查的
        }
        var url = '/api/advancement?root=' +
            encodeURIComponent((state.source && state.source.root) || '');
        if (目录) {
            url += '&abs=' + encodeURIComponent(目录.replace(/[\\/]+$/, '') + '/' + 进度文件名());
        } else {
            url += '&rel=' + encodeURIComponent(rel);
        }
        getJson(url)
            .then(function (数据) {
                进度.已有 = !!(数据 && 数据.exists);
                renderAdv(core.build(state.data).json);
            }).catch(function () {
                renderAdv(core.build(state.data).json);
            });
    }

    // pick=true：弹「另存为」自己挑位置；pick=false：直接写（Shift 点击走这条）
    function 保存进度(pick) {
        var built = core.build(state.data);
        var json = 进度json(built.json);
        var rel = 进度rel();
        var 只读jar = 进度只读();
        if (!json || (!rel && !只读jar)) {
            $('banner').textContent = '还没法生成解锁进度：先填文件名、放材料';
            return;
        }
        var 载荷 = {
            json: json,
            rel: rel || '',
            name: 进度文件名().replace(/\.json$/i, ''),
            root: (state.source && state.source.root) || ''
        };
        if (pick) {
            载荷.pick = true;
            $('banner').textContent = '挑一个位置保存解锁进度…（取消就不写）';
        } else {
            var 目录 = 进度目录();
            if (目录) {
                载荷.abs = 目录.replace(/[\\/]+$/, '') + '/' + 进度文件名();
            } else if (只读jar) {
                // jar 里那条写不进去，还没挑过位置：直接提示，别发一个注定失败的请求
                $('banner').textContent =
                    '这条配方在 jar 里：先点一下按钮挑个保存位置（挑过一次以后 Shift 点就直接存那儿）';
                return;
            }
            载荷.overwrite = 进度.覆盖;
        }
        postJson('/api/save-advancement', 载荷).then(function (result) {
            var 数据 = (result && result.data) || {};
            if (result.status === 200 && 数据.ok) {
                进度.覆盖 = false;
                进度.已有 = true;
                if (数据.path) {
                    var 上层 = String(数据.path).replace(/[\\/][^\\/]+$/, '');
                    if (上层) {
                        进度.目录[进度命名空间()] = 上层;
                    }
                }
                var 显示位置 = 数据.rel
                    ? (数据.rel.indexOf('data/') === 0 ? 数据.rel : 'data/' + 数据.rel)
                    : (数据.path || rel);
                $('banner').textContent = '已写入解锁进度：' + 显示位置 +
                    (数据.outside ? '（这个位置不在 data/<命名空间>/advancements/… 下面，游戏读不到）' : '');
                renderAdv(built.json);
                return;
            }
            if (数据.cancel) {
                $('banner').textContent = '没挑位置，解锁进度没写';
                return;
            }
            if (result.status === 409) {
                进度.覆盖 = true;
                进度.已有 = true;
                $('banner').textContent = '解锁进度已存在：再点一次就覆盖';
                renderAdv(built.json);
                return;
            }
            $('banner').textContent = '保存解锁进度失败：' + (数据.error || result.status);
        }).catch(function (错误) {
            $('banner').textContent = '保存解锁进度失败：' + 错误.message;
        });
    }

    // ==================== 右边 json 直接编写 ====================

    // 平时只读；点「编写」换成文本框，改完点「应用」按这段 json 把界面重画一遍
    var 状态json = { 在编: false };

    // 整栏收起来：顶上那个「JSON」按钮开 / 关
    function 开json栏(开) {
        var 栏 = $('jsonCol');
        if (!栏) {
            return;
        }
        栏.classList.toggle('collapsed', !开);
        var 钮 = $('jsonShow');
        if (钮) {
            钮.classList.toggle('on', !!开);
        }
        var 页 = $('viewEdit');
        if (页) {
            页.classList.toggle('json-closed', !开);
        }
    }

    function 切json编辑(开) {
        状态json.在编 = !!开;
        开json栏(true);
        $('jsonOut').hidden = 状态json.在编;
        $('jsonEditBox').hidden = !状态json.在编;
        // 「编写」和「应用」分成两颗：编写只在只读时露，应用只在改的时候露
        $('jsonEdit').hidden = 状态json.在编;
        $('jsonApply').hidden = !状态json.在编;
        $('jsonCancel').hidden = !状态json.在编;
        if (状态json.在编) {
            $('jsonEditBox').value = $('jsonOut').textContent;
            $('jsonEditBox').focus();
        }
    }

    function 应用json() {
        var 对象;
        try {
            对象 = JSON.parse($('jsonEditBox').value);
        } catch (错误) {
            $('banner').textContent = 'json 写得不对：' + 错误.message;
            return;
        }
        if (!对象 || typeof 对象 !== 'object' || Array.isArray(对象)) {
            $('banner').textContent = '最外层得是一个 { } 对象';
            return;
        }
        if (state.raw) {
            state.raw.json = 对象;
            if (泛用.开) {
                // 可视化开着的时候换了整段 json：格子按新的重画，选中的号可能已经越界
                泛用.模型 = core.泛用猜(对象);
                if (泛用.选中 >= 泛用格们().length) {
                    泛用.选中 = -1;
                }
            }
            renderAll();
            刷新泛用入口();
            画泛用();
            切json编辑(false);
            $('banner').textContent = '原样 json 换上了（记得点保存）';
            return;
        }
        if (isLootMode()) {
            try {
                lootEdit.model = LootCore.解析(对象);
            } catch (错误) {
                $('banner').textContent = '这段 json 读不了：' + 错误.message;
                return;
            }
            state.lootSel = null;
            state.lootMode = 模式从类型(对象.type);
            renderModeSelect();
            renderAll();
        } else {
            var 新;
            try {
                新 = core.parse(对象);
            } catch (错误) {
                $('banner').textContent = '这段 json 读不了：' + 错误.message;
                return;
            }
            新.name = state.data.name;
            新.sel = state.data.sel;
            state.data = 新;
            state.选中项 = null;
            // 换了类型（比如把熔炼 json 贴进来）下拉也得跟着换，不然左边还显示原来的台子
            renderModeSelect();
            renderAll();
        }
        $('banner').textContent = '按你写的 json 重画好了（记得再点保存）';
        切json编辑(false);
    }

    // 「另存为」：弹系统框自己挑存到哪儿；存的就是面板里这段 json
    // （在编就存文本框里改过的，没在编就存现在生成的那段），跟工作区那份互不影响
    function json另存为() {
        var 对象;
        try {
            对象 = JSON.parse(状态json.在编 ? $('jsonEditBox').value
                : ($('jsonOut').textContent || '{}'));
        } catch (错误) {
            $('banner').textContent = 'json 写得不对：' + 错误.message;
            return;
        }
        if (!对象 || typeof 对象 !== 'object' || Array.isArray(对象)) {
            $('banner').textContent = '最外层得是一个 { } 对象';
            return;
        }
        var payload = savePayload('');
        payload.json = 对象;
        postJson('/api/save-as', payload).then(function (result) {
            var 数据 = result.data || {};
            if (result.status === 200 && 数据.ok) {
                $('banner').textContent = '已存到：' + (数据.path || 数据.rel);
                if (数据.inside && 数据.rel) {
                    // 存进工作区了：以后「覆盖」就对着这个文件
                    if (state.raw) {
                        state.raw.rel = 数据.rel;
                        state.raw.root = 数据.root || state.raw.root;
                    } else if (isLootMode()) {
                        lootEdit.rel = 数据.rel;
                        lootEdit.root = 数据.root || lootEdit.root;
                        var 信息 = 拆战利品路径(数据.rel);
                        lootEdit.name = 信息.name || lootEdit.name;
                        $('name').value = lootEdit.name;
                        if (信息.folder) {
                            $('lootFolder').value = 信息.folder;
                        }
                        $('lootWhere').textContent = '存到 ' + 数据.rel;
                    } else {
                        state.source = { src: 'project', rel: 数据.rel, id: 数据.id,
                            root: 数据.root || '' };
                    }
                    renderSaveButtons();
                    刷新两个库();
                }
                return;
            }
            if (数据.cancel) {
                $('banner').textContent = '没选位置，这次没存';
                return;
            }
            $('banner').textContent = '保存失败：' + (数据.error || result.status);
        }).catch(function (错误) {
            $('banner').textContent = '保存失败：' + 错误.message;
        });
    }

    // 配方库 / 战利品库：直接在预览这块改 json（不跳到编辑页）
    var 预览编 = {
        现在: '',
        表: {
            recipe: { 看: 'recipeJson', 框: 'recipeJsonBox', 编: 'recipeEdit', 应用: 'recipeApply',
                取消: 'recipeCancelEdit', 存: 'recipeSaveAs', 复制: 'copyRecipe' },
            loot: { 看: 'lootJson', 框: 'lootJsonBox', 编: 'lootEdit', 应用: 'lootApply',
                取消: 'lootCancelEdit', 存: 'lootSaveAs', 复制: 'copyLoot' }
        }
    };

    function 预览开编(区, 开) {
        var 表 = 预览编.表[区];
        if (!表) {
            return;
        }
        if (开 && 预览编.现在 && 预览编.现在 !== 区) {
            预览开编(预览编.现在, false);
        }
        预览编.现在 = 开 ? 区 : '';
        var 看 = $(表.看);
        var 框 = $(表.框);
        看.hidden = !!开;
        框.hidden = !开;
        $(表.编).hidden = !!开;
        $(表.应用).hidden = !开;
        $(表.取消).hidden = !开;
        if (开) {
            框.value = 看.textContent;
            框.focus();
        }
    }

    // 要存 / 要应用的那份：在编就是文本框里的，没在编就是预览那份
    function 预览json(区) {
        var 表 = 预览编.表[区];
        if (预览编.现在 !== 区) {
            return 区 === 'recipe' ? state.browse.json
                : (state.lootPreview && state.lootPreview.detail.json);
        }
        var 对象;
        try {
            对象 = JSON.parse($(表.框).value);
        } catch (错误) {
            $('banner').textContent = 'json 写得不对：' + 错误.message;
            return null;
        }
        if (!对象 || typeof 对象 !== 'object' || Array.isArray(对象)) {
            $('banner').textContent = '最外层得是一个 { } 对象';
            return null;
        }
        return 对象;
    }

    // 「应用」：按这段 json 重画上面的预览，不出这个页面
    function 预览应用(区) {
        var 对象 = 预览json(区);
        if (!对象) {
            return;
        }
        if (区 === 'recipe') {
            state.browse.json = 对象;
            state.browse.jsonText = JSON.stringify(对象, null, 2);
            $('recipeJson').textContent = state.browse.jsonText;
            var 画坏 = '';
            try {
                $('recipePreview').innerHTML = previewJson(对象, state.browse.id);
            } catch (错误) {
                // 画不出来就留着原来那份预览，只把原因写在下面，别把面板清空
                画坏 = '（这段 json 画不出预览：' + 错误.message + '）';
            }
            $('recipePath').textContent = '按你改的 json 画的（还没存）' + 画坏;
        } else {
            var 预 = state.lootPreview;
            if (!预) {
                return;
            }
            预.detail.json = 对象;
            $('lootJson').textContent = JSON.stringify(对象, null, 2);
            try {
                预.model = LootCore.解析(对象);
                $('lootPreview').innerHTML = lootPreviewHtml(预.model,
                    是交易表(预.row) ? 类型标签(预.row) : '');
            } catch (错误) {
                $('lootMeta').textContent = '这段 json 读不了：' + 错误.message + '（预览还是原来那份）';
            }
        }
        预览开编(区, false);
        $('banner').textContent = '按你改的 json 重画了预览（要留下就点「另存为」）';
    }

    // 配方库 / 战利品库预览里的「另存为」：把预览这段 json 存出去，不动编辑区
    function 存预览json(json, id, kind, root) {
        if (!json) {
            $('banner').textContent = '还没有内容可存';
            return;
        }
        var 号 = String(id || '');
        var 冒 = 号.indexOf(':');
        var ns = 冒 >= 0 ? 号.slice(0, 冒) : 'minecraft';
        var 名 = 冒 >= 0 ? 号.slice(冒 + 1) : 号;
        名 = 名.split('/').pop();
        postJson('/api/save-as', {
            root: root || '', kind: kind || 'recipe',
            ns: ns, folder: '', name: 名, rel: '', json: json
        }).then(function (result) {
            var 数据 = result.data || {};
            if (result.status === 200 && 数据.ok) {
                $('banner').textContent = '已存到：' + (数据.path || 数据.rel);
                if (数据.inside) {
                    刷新两个库();
                }
                return;
            }
            if (数据.cancel) {
                $('banner').textContent = '没选位置，这次没存';
                return;
            }
            $('banner').textContent = '保存失败：' + (数据.error || result.status);
        }).catch(function (错误) {
            $('banner').textContent = '保存失败：' + 错误.message;
        });
    }

    // 配方纸是闸口：不勾就是普通合成，勾了才写 formula 并要求配方纸 id 对得上
    function renderGate(built) {
        var workbench = core.isWorkbench(state.data.mode);
        $('gateBox').hidden = !workbench;
        if (!workbench) {
            return;
        }
        var node = $('gateState');
        if (built.json.formula) {
            node.textContent = '特殊 · 要配方纸';
            node.className = 'gate-state gated';
            node.title = '配方槽里放着 id 为 ' + built.json.formula + ' 的配方纸才能做；' +
                '测试用 /cuihom formula ' + built.json.formula;
        } else if (state.data.formulaOn) {
            node.textContent = '特殊 · 缺配方纸 id';
            node.className = 'gate-state bad';
            node.title = '填上配方纸 id 才会写进 json，现在这张表谁都能做';
        } else {
            node.textContent = '普通合成';
            node.className = 'gate-state plain';
            node.title = '没勾特殊合成：不要配方纸，谁都能做';
        }
    }

    // 同一个配方纸 id 被别的配方占了就提醒：一张配方纸会同时解锁好几条配方
    function gateConflicts() {
        var formula = (state.data.formula || '').trim();
        if (!core.isWorkbench(state.data.mode) || !state.data.formulaOn || !formula) {
            return [];
        }
        var folder = core.MODES[state.data.mode].folder;
        var name = (state.data.name || '').trim() || 'new_recipe';
        var self = 'cuihom:' + (folder === 'workbench' ? 'workbench/' : '') + name;
        return state.recipes.filter(function (recipe) {
            return recipe.formula === formula && recipe.id !== self;
        }).map(function (recipe) {
            return recipe.id;
        });
    }

    // ==================== 保存到工作区 ====================

    function postJson(url, body) {
        return fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        }).then(function (response) {
            return response.json().catch(function () { return {}; }).then(function (data) {
                return { status: response.status, data: data };
            });
        });
    }

    // ==================== 工作区 ====================

    // 顶部那一条：工作区列表（可以有多份）、游戏目录、扫到几条
    var 工作区收起 = true;          // 模组一多就先折起来，别把整页顶下去
    var 工作区上限 = 10;

    function 画工作区(list) {
        var box = $('wsList');
        var 更多 = $('wsMore');
        if (!list.length) {
            box.innerHTML = '<span class="ws-path">还没选</span>';
            box.classList.remove('expanded');
            更多.hidden = true;
            return;
        }
        var 要折 = 工作区收起 && list.length > 工作区上限;
        var 显示 = 要折 ? list.slice(0, 工作区上限) : list;
        box.innerHTML = 显示.map(function (ws) {
            var name = String(ws.root).split(/[\\/]/).filter(Boolean).pop() || ws.root;
            var 是jar = !!ws.jar || /\.(jar|zip)$/i.test(ws.root);
            return '<span class="ws-chip' + (是jar ? ' jar' : '') + '" title="' +
                esc(ws.root) + (是jar ? '（只读）' : '') + '">' +
                (是jar ? '<em>jar</em>' : '') +
                '<b>' + esc(name) + '</b><i>' + (ws.count || 0) + '</i>' +
                '<button data-remove="' + esc(ws.root) +
                '" title="从列表里移除（不删文件）">×</button></span>';
        }).join('');
        box.classList.toggle('expanded', !要折);
        更多.hidden = list.length <= 工作区上限;
        更多.textContent = 要折
            ? '还有 ' + (list.length - 工作区上限) + ' 个…'
            : '收起';
        更多.title = 要折 ? '展开全部工作区' : '收起来';
    }

    function applyWorkspace(info) {
        if (!info) {
            return;
        }
        var list = info.workspaces || [];
        state.workspaces = list;
        画工作区(list);
        $('ver').textContent = info.version ? ('v' + info.version) : '';
        $('ver').title = info.version
            ? ('工匠编辑器 ' + info.version + '（游戏 ' + (info.game_version || '1.20.1') + '）' +
               (info.ui_stamp ? '\n界面文件：' + info.ui_stamp : '') + '\n点一下检查更新')
            : '';
        $('uiStamp').textContent = info.ui_stamp || '－';
        $('ver').dataset.clickable = info.version ? '1' : '';
        $('checkUpdate').hidden = !info.version;
        state.installed = !!info.installed;
        $('uninstall').hidden = false;
        $('uninstall').title = state.installed
            ? '卸掉这个程序（会先确认，再按住 3 秒）'
            : '这份是免安装版：点开看怎么删掉';
        var version = info.vanilla_version || '';
        $('jarInfo').textContent = version ? ('原版 ' + version) : '未找到 jar';
        $('jarInfo').title = info.jar_path || '没找到客户端 jar，原版物品会没有贴图';
        $('jarInfo').className = version ? 'ws-path ok' : 'ws-path';
        $('jarClear').hidden = !version;
        var parts = [];
        if (list.length) {
            parts.push('扫到 ' + (info.count || 0) + ' 条配方' +
                (info.loot_count ? ' · ' + info.loot_count + ' 张战利品表' : ''));
            if (info.elapsed_ms) {
                parts.push(info.elapsed_ms + ' ms');
            }
            if (info.truncated) {
                parts.push('已截断');
            }
        }
        $('wsStats').textContent = parts.join(' · ');
        $('wsEmpty').hidden = list.length > 0;
        // 没工作区也分两种：原版还没认出来（先选目录），或者原版已经就绪（只差存哪儿）
        var 原版 = info.vanilla_version || '';
        if (!list.length && 原版) {
            $('wsEmptyTitle').textContent = '原版已经就绪（' + 原版 + '）';
            $('wsEmptyText').textContent = '原版配方和战利品表现在就能看：直接去「配方库」「战利品库」翻。';
            $('wsEmptyHint').textContent = '要改自己的配方，再选一个数据包 / 模组文件夹（也可以把文件夹或 jar 拖进来）；不选也能先浏览。';
            $('emptyPick').textContent = '选要编辑的文件夹';
        } else {
            $('wsEmptyTitle').textContent = '先选一个文件夹';
            $('wsEmptyText').textContent = '选你要编辑的数据包目录（里面应该有 data/<命名空间>/recipes/）。'
                + '编辑器只扫这一次，之后点哪条读哪条，不会在后台反复扫盘。';
            $('wsEmptyHint').textContent = '原版物品的中文名和贴图不用你管：把客户端 jar（或者整个 .minecraft / 整合包文件夹）'
                + '拖进来，编辑器自己认；认出来会把游戏目录一起记好。';
            $('emptyPick').textContent = '选工作区文件夹';
        }
        if (info.warnings && info.warnings.length) {
            $('banner').textContent = info.warnings.join(' · ');
        }
    }

    function loadWorkspace() {
        return getJson('/api/state').then(applyWorkspace);
    }

    // 选文件夹走服务端的原生对话框：网页里没有能拿到真实路径的接口
    function pickFolder(what) {
        return postJson('/api/pick-folder', { what: what }).then(function (result) {
            if (result.status !== 200) {
                $('banner').textContent = '选文件夹失败：' +
                    (result.data.error || result.status);
                return;
            }
            var 数据 = result.data || {};
            if (!数据.ok) {
                return;  // 玩家点了取消
            }
            if (数据.kind === 'choose-version') {
                开版本选择(数据.root, 数据.versions || [], 数据.state);
                return;
            }
            return 收下目录(数据);
        }).catch(function (error) {
            $('banner').textContent = '选文件夹失败：' + error.message;
        });
    }

    // 目录认完了：游戏目录 / 整合包 / 模组项目 / 数据包，各自把话说清楚
    function 收下目录(数据) {
        if (数据.state) {
            applyWorkspace(数据.state);
        }
        var 话 = '';
        if (数据.kind === 'game') {
            话 = '原版用 ' + 数据.version +
                (数据.mods ? '，顺手挂上了 ' + 数据.mods + ' 个模组' : '，这个版本里没有模组');
        } else if (数据.kind === 'modpack') {
            话 = '这是个整合包目录：挂上了 ' + (数据.mods || 0) + ' 个模组';
        } else if (数据.kind === 'workspace') {
            话 = '工作区加好了：' + (数据.path || '');
            if (数据.vanilla) {
                话 += ' · 原版 ' + 数据.vanilla;
            }
        }
        return Promise.all([loadItems(true), 刷新两个库()]).then(function () {
            renderAll();
            renderPicker();
            renderRecipeList();
            if (话) {
                $('banner').textContent = 话;
            }
        });
    }

    // 通用的"问一句"弹窗（返回 Promise<boolean>）：可视化改要玩家先点确认才开
    var 问的回调 = null;

    function 问一下(标题, 正文, 确定文字) {
        $('askTitle').textContent = 标题;
        $('askText').textContent = 正文;
        $('askOk').textContent = 确定文字 || '确定';
        $('askModal').hidden = false;
        return new Promise(function (满足) {
            问的回调 = 满足;
        });
    }

    function 关问(值) {
        $('askModal').hidden = true;
        var 回调 = 问的回调;
        问的回调 = null;
        if (回调) {
            回调(!!值);
        }
    }

    // 目录里有好几个游戏版本：让玩家挑一个再打开
    var 待选版本 = { root: '', versions: [] };

    function 开版本选择(root, versions, state) {
        待选版本 = { root: root, versions: versions };
        if (state) {
            applyWorkspace(state);
        }
        $('verHint').textContent = '这个目录里装了好几个游戏版本，选一个当原版来源：';
        $('verList').innerHTML = versions.map(function (name) {
            return '<button data-version="' + esc(name) + '">' + esc(name) + '</button>';
        }).join('') || '<div class="hint">没读到版本</div>';
        $('verModal').hidden = false;
    }

    function 关版本选择() {
        $('verModal').hidden = true;
    }

    function 选版本(version) {
        var 根 = 待选版本.root;
        关版本选择();
        $('banner').textContent = '正在打开 ' + version + '…';
        postJson('/api/open-version', { root: 根, version: version }).then(function (result) {
            if (result.status !== 200) {
                $('banner').textContent = '打开失败：' + (result.data.error || result.status);
                return;
            }
            收下目录(result.data);
        }).catch(function (error) {
            $('banner').textContent = '打开失败：' + error.message;
        });
    }

    // 重新扫描是唯一会真的去扫目录的按钮，其它时候一律用内存里的清单
    function rescan() {
        var 按钮 = $('reload');
        var 原文 = 按钮.textContent;
        按钮.disabled = true;
        按钮.textContent = '正在扫描…';
        $('wsProgress').hidden = false;
        $('wsStats').textContent = '正在扫描…';
        $('banner').textContent = '正在扫描…';
        function 收工() {
            按钮.disabled = false;
            按钮.textContent = 原文 || '重新扫描';
            $('wsProgress').hidden = true;
        }
        return postJson('/api/refresh', {}).then(function (result) {
            if (result.status !== 200) {
                $('banner').textContent = '扫描失败：' + (result.data.error || result.status);
                收工();
                return loadWorkspace().then(function () { return false; });
            }
            return loadWorkspace().then(function () {
                return 刷新两个库();
            }).then(function () {
                收工();
                return true;
            });
        }).catch(function (错误) {
            $('banner').textContent = '扫描失败：' + 错误.message;
            收工();
            return false;
        });
    }

    function savePayload(rel) {
        if (state.raw) {
            return {
                rel: rel || '',
                root: state.raw.root || '',
                ns: 'cuihom',
                folder: '',
                name: (state.raw.name || '').trim(),
                json: state.raw.json || {}
            };
        }
        if (isLootMode()) {
            var lootPayload = 战利品payload();
            if (rel) {
                lootPayload.rel = rel;
            }
            return lootPayload;
        }
        var def = core.MODES[state.data.mode];
        var folder = (def.folder === 'workbench' || def.folder === 'repair') ? def.folder : '';
        return {
            rel: rel || '',
            root: (state.source && state.source.root) || '',
            ns: 'cuihom',
            folder: folder,
            name: (state.data.name || '').trim(),
            json: core.build(state.data).json
        };
    }

    // 是不是从 jar 里打开的（只读：不能覆盖、不能删，只能另存）
    function 来自jar(root) {
        return /\.(jar|zip)$/i.test(String(root || ''));
    }

    function renderSaveButtons() {
        var rel = isLootMode() ? (lootEdit.rel || '')
            : ((state.source && state.source.rel) || '');
        var 只读 = isLootMode() ? 来自jar(lootEdit.root)
            : !!(state.source && 来自jar(state.source.root));
        var 存 = rel ? '按住 0.25 秒保存到 ' + rel.split('/').pop() : '按住 0.25 秒保存到工作区';
        $('save').title = 存 + '；按着 Shift 按住 1 秒 = 覆盖原文件';
        $('reset').title = (rel && !只读)
            ? '按住 0.25 秒清空；按着 Shift 按住 1 秒 = 连文件一起删掉'
            : '按住 0.25 秒清空';
    }

    // 删除按钮要删的是哪个文件：编辑页里当前绑定在工作区上的那个
    function 删除目标() {
        if (isLootMode()) {
            return { rel: lootEdit.rel || '', root: lootEdit.root || '', kind: 'loot' };
        }
        return {
            rel: (state.source && state.source.rel) || '',
            root: (state.source && state.source.root) || '',
            kind: 'recipe'
        };
    }

    function 执行删除(目标) {
        postJson('/api/delete', 目标).then(function (result) {
            if (result.status === 200 && result.data.ok) {
                $('banner').textContent = '已删除文件：' + result.data.rel + '（连文件一起删了）';
                if (isLootMode()) {
                    lootEdit.rel = '';
                    lootEdit.root = '';
                    lootEdit.model = LootCore.新建(lootTypeOfMode(state.lootMode), '');
                    state.lootSel = null;
                } else {
                    state.source = null;
                    state.data = core.createState(state.data.mode);
                    state.nameAuto = true;
                }
                renderAll();
                刷新两个库();
                return;
            }
            $('banner').textContent = '删除失败：' +
                ((result.data && result.data.error) || result.status);
        }).catch(function (error) {
            $('banner').textContent = '删除失败：' + error.message;
        });
    }

    // 保存 = 弹「另存为」自己挑位置（同名会由系统框问要不要替换）；
    // 覆盖 = 直接写回这条原来那个文件，不问
    function 保存现在(覆盖) {
        if (!覆盖) {
            另存为();
            return;
        }
        var 毛病 = state.warnings || [];
        if (毛病.length) {
            $('banner').textContent = '有警告，这次不覆盖：' + 毛病[0] +
                (毛病.length > 1 ? '（一共 ' + 毛病.length + ' 条，看编辑区左边）' : '');
            return;
        }
        var root = isLootMode() ? (lootEdit.root || '')
            : ((state.source && state.source.root) || '');
        var rel = isLootMode() ? (lootEdit.rel || '')
            : ((state.source && state.source.rel) || '');
        if (!rel) {
            // 刚换了类型（或本来就没存过）：没有“原文件”可盖，退回另存为
            $('banner').textContent = '这条还没存过：先「保存」挑个位置，以后才能覆盖';
            另存为();
            return;
        }
        if (来自jar(root)) {
            $('banner').textContent = 'jar 里的是只读的，盖不了；改用「保存」另存到数据包';
            另存为();
            return;
        }
        var payload = savePayload('');
        payload.rel = rel;
        payload.overwrite = true;
        doSave(payload, true, false);
    }

    function 另存为() {
        var payload = savePayload('');
        payload.rel = isLootMode() ? (lootEdit.rel || '')
            : ((state.source && state.source.rel) || '');
        postJson('/api/save-as', payload).then(function (result) {
            var 数据 = result.data || {};
            if (result.status === 200 && 数据.ok) {
                $('banner').textContent = '已保存：' + (数据.rel || 数据.path);
                if (数据.inside && 数据.rel) {
                    if (isLootMode()) {
                        lootEdit.rel = 数据.rel;
                        lootEdit.root = 数据.root || lootEdit.root;
                        var info = 拆战利品路径(数据.rel);
                        lootEdit.name = info.name || lootEdit.name;
                        $('name').value = lootEdit.name;
                        if (info.folder) {
                            $('lootFolder').value = info.folder;
                        }
                        $('lootWhere').textContent = '存到 ' + 数据.rel;
                        刷新两个库();
                    } else {
                        state.source = { src: 'project', rel: 数据.rel, id: 数据.id,
                            root: 数据.root || '' };
                        if (state.raw) {
                            state.raw.rel = 数据.rel;
                            state.raw.root = 数据.root || '';
                        }
                        刷新两个库();
                    }
                }
                renderSaveButtons();
                return;
            }
            if (数据.cancel) {
                $('banner').textContent = '没选位置，这次没存';
                return;
            }
            $('banner').textContent = '保存失败：' + (数据.error || result.status);
        }).catch(function (error) {
            $('banner').textContent = '保存失败：' + error.message;
        });
    }

    function 删除当前文件() {
        var 目标 = 删除目标();
        if (!目标.rel) {
            $('banner').textContent = '这一条还没存过文件，没有东西可删';
            return;
        }
        if (来自jar(目标.root)) {
            $('banner').textContent = 'jar 里的是只读的，删不了；想改就按「保存」另存到数据包';
            return;
        }
        执行删除(目标);
    }

    function doSave(payload, 覆盖, 换过名) {
        postJson('/api/save', payload).then(function (result) {
            if (result.status === 200 && result.data.ok) {
                $('banner').textContent = '已保存：' + result.data.rel;
                if (payload.kind === 'loot') {
                    lootEdit.rel = result.data.rel;
                    lootEdit.root = result.data.root || lootEdit.root;
                    var info = 拆战利品路径(result.data.rel);
                    lootEdit.name = info.name || lootEdit.name;
                    $('name').value = lootEdit.name;
                    if (info.folder) {
                        $('lootFolder').value = info.folder;
                    }
                    $('lootWhere').textContent = '存到 ' + result.data.rel;
                    renderSaveButtons();
                    刷新两个库();
                    return;
                }
                state.source = { src: 'project', rel: result.data.rel, id: result.data.id,
                    root: result.data.root || '' };
                renderSaveButtons();
                // 保存时服务端已经就地更新了清单，这里不用再扫一遍目录
                刷新两个库();
                return;
            }
            if (result.status === 409 && result.data.exists) {
                if (覆盖) {
                    $('banner').textContent = '覆盖失败：' + (result.data.error || '这个文件不让覆盖');
                    return;
                }
                if (!换过名) {
                    payload.auto_suffix = true;
                    doSave(payload, false, true);
                    return;
                }
            }
            $('banner').textContent = '保存失败：' + (result.data.error || result.status);
        }).catch(function (error) {
            $('banner').textContent = '保存失败：' + error.message;
        });
    }


    function renderAll() {
        var looty = isLootMode();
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
        // 修理台没有产物，右边整块收起来
        $('outputBox').hidden = core.layoutOf(state.data.mode) === 'repair';
        var 边栏 = document.querySelector('#viewEdit .stage .side');
        if (边栏) {
            // 修理台右边一个字都不剩，连那条空栏一起收掉，目标那块才能铺满
            边栏.hidden = core.layoutOf(state.data.mode) === 'repair';
        }
        renderOutputs();
        renderOutputExtra();
        renderCand();
        updateJson();
        标记选中项();
    }

    // ==================== 物品选择器 ====================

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
        var list = filteredItems();
        var html = list.slice(0, LIMIT).map(function (item) {
            var isTag = item.id.charAt(0) === '#';
            var icon = isTag ? 标签图标(item.id)
                : (iconUrl(item) ? '<img src="' + esc(iconUrl(item)) + '" alt="" loading="lazy">'
                    : '<span class="tagmark">?</span>');
            var 选中 = state.选品 === item.id ? ' on' : '';
            if (isTag) {
                return '<div class="item' + 选中 + '" draggable="true" data-id="' +
                    esc(item.id) + '">' + icon +
                    '<span class="nm">' + esc(item.label || item.id) + '</span>' +
                    (item.hint ? '<span class="taghint">' + esc(item.hint) + '</span>' : '') +
                    '<span class="id">' + esc(item.id) + '</span></div>';
            }
            return '<div class="item' + 选中 + '" draggable="true" data-id="' +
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

    // 右边列表里点一件物品：只是选上它，还没放进格子（再点格子 / 拖过去才真放）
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
        renderPicker();
        renderTools();
    }

    function 放物品(kind, index, id, 追加) {
        if (!id) {
            return false;
        }
        // 泛用格子：走它自己的写回（会处理标签 / 硬改的确认）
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
        // 修理台的目标能放好几种（“任意一种”），点物品是再加一种；
        // 材料那一行就是一份材料（json 只认第一件），点物品 = 换掉这一份
        var 修理目标 = core.layoutOf(state.data.mode) === 'repair' && kind === 'cell';
        // 候选小窗开着的那一格：放进去也是“再加一种”，不换掉原来的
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

    // 点左边的位置：手里有东西就放进去。
    // 连放的刷子放完还拿着，能接着点下一格；只是“选中”的放完就清掉。
    // 格子、中心格、材料行、产物都走这一条，别每块各写一套
    function 放置选品(kind, index, event) {
        // 按着 Shift（或 X）点 = 删：这一下别再往空格子里放东西
        if (要删点击(event)) {
            return false;
        }
        var id = 当前物品();
        if (!id) {
            return false;
        }
        // 泛用格子：不进 state.data，走 json 那边；选中的东西放完就清掉（跟正常格子一样）
        if (kind === 'g') {
            泛用放物品到(index, id);
            state.选品 = null;
            renderPicker();
            renderTools();
            return true;
        }
        var 连放中 = !!(state.brushMode && state.brush);
        // 追加只认候选小窗：窗开着那一格就是“再加一种”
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

    // Shift 点右边物品：不先选中，直接放进左边正在编的那一格
    function 快速放入(id) {
        if (!id) {
            return false;
        }
        // 泛用可视化：塞进选中的那格，没选就找第一格空的（空气）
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
        if (!sel) {
            $('banner').textContent = (core.layoutOf(state.data.mode) === 'repair' &&
                state.data.shapeless.length >= 材料上限())
                ? '修理台最多 4 份材料：先清掉一份再放'
                : '左边没有空位了：先点一个格子再 Shift 点物品';
            return false;
        }
        焦点.区 = '格子';
        state.data.sel = { kind: sel.kind, index: sel.index };
        assign(id, false);
        renderAll();
        renderTools();
        $('banner').textContent = '已放入 ' + 候选在哪(sel) + '：' + displayName(id);
        return true;
    }

    // 方向键挪选中框：网格按行列走，材料行上下走，烹饪 / 锻造 / 修理台 / 产物按一排左右走。
    // 走到网格中间那一格（工匠台的中心格）时切成“中心格”，右边那个大框跟着亮
    // 方向键和 WASD 都算“往哪边走”：上下左右统一成 up / down / left / right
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
            // 藏起来的那块（战利品页、修理台没有产物）不算
            if (!node.offsetParent) {
                return;
            }
            var kind = node.getAttribute('data-kind');
            var raw = node.getAttribute('data-index');
            var index = kind === 'center' ? 0 : parseInt(raw, 10);
            if (!kind || isNaN(index)) {
                return;
            }
            // 中心格在格子里和右边各画了一个，认第一个（格子里那个，位置对得上）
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
            // 副方向差得多的要罚：斜对门比隔两格的正对门还远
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

    // 候选栏：上下挪选中的那一种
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

    // 选中了掉落以后，把那一行滚进看得见的地方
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

    // 战利品编辑：上下挪选中的那条掉落（跨池也能走；组里选中的子条目先在本组里走）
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
        // 这一池到头了：跳上一池 / 下一池里第一个有东西的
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

    // 战利品库列表里给当前预览那一行加个选中底（列表一般不重画，只换这个 class）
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

    // 配方库 / 战利品库：上下挪选中的那一行，右边预览跟着换，跟用鼠标点一下一样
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
            // 不重画整张表（配方库「全部」可能有几千行），只把选中那一行标出来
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

    // 现在方向键该管哪一块：看得见的那一页说了算，编辑页里按最后一次点的地方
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

    // Shift 点右边物品该放哪：先看选中的那个位置。
    // 修理台选着材料就往那一份里加（以前会跳过材料、直接顶到目标格去）；
    // 无形状选中那格满了就往右接一格；其余的选中格空着就放它，满了再找空位
    function Shift放哪() {
        var 当前 = state.data.sel;
        var 布局 = core.layoutOf(state.data.mode);
        if (当前 && 当前.kind === 'out') {
            return 当前;
        }
        if (当前 && 当前.kind === 'shapeless') {
            // 修理台 / 无形状：选中那一份还空着就填它；已经有东西就放到末尾那个空格里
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

    // 材料格最多几个：修理台那边一份一份摆，最多 4 份；无形状不限
    function 材料上限() {
        return core.layoutOf(state.data.mode) === 'repair' ? 4 : 999;
    }

    // 末尾那个空格的编号（只是画出来等你放，不存进配方）；已经到上限就返回 -1
    function 下一个材料格() {
        var 料们 = state.data.shapeless || [];
        if (料们.length >= 材料上限()) {
            return -1;
        }
        return 料们.length;
    }

    // 没选格子时 Shift 点物品：自己找第一个空位（无形状就接在末尾）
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

    // 点战利品条目：有选中的物品就填进这一条（拖动时把物品 id 直接传进来）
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

    // 拖放：从右边物品拖到格子上，等同于「选中它再点这个格子」
    function 拖放(id, 命中) {
        // 搬格子里的东西：落在格子上就算"有下落"，搬不成（同一格、修理台只有一格）也别丢
        if (state.搬) {
            var 源 = state.搬;
            state.搬 = null;
            // 搬不成的情况 搬动 自己会把原因写在横幅上，这里别再盖掉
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

    // 槽位之间拖动 = 换位置：目标空就搬过去，目标有东西就两边对调。
    // 格子 / 中心格 / 材料行都是 {items, count}，随便换；产物是 {id, nbt, count}，
    // 中间转一道形状就行（一格有好几种候选时挪不进产物，产物里本来就只能放一件）。
    function 搬动(源, 命中) {
        if (!源 || !命中 || 命中.pool !== undefined) {
            $('banner').textContent = '这里放不了，东西还在原来的地方';
            return false;
        }
        if (源.kind === 命中.kind && 源.index === 命中.index) {
            $('banner').textContent = '还放在原来那一格，没动';
            return false;
        }
        // 修理台只有一格目标，搬来搬去没意义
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
                // 材料是一格一件：搬空了就整格去掉，别留空框
                state.data.shapeless.splice(位.index, 1);
            } else {
                setCellAt(位.kind, 位.index, 值);
            }
        }
        // 产物 -> 格子形状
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
        // 格子 -> 产物形状（一格有好几种就挪不进去）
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
        // 拖进产物框：只把产物设成这件，格子里的材料不动。
        // （以前是跟旧产物对调，旧产物会被塞回格子，材料和图样就跟着变了）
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
        // 从产物框拖到格子里：格子收下这件，产物框空出来（等于把产物取下来）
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
        // 格子和格子之间：有东西就对调，空的就挪过去
        var 乙 = 取(命中);
        放(源, 乙 || null);
        放(命中, 甲);
        state.data.sel = { kind: 命中.kind, index: 命中.index };
        renderAll();
        updateJson();
        $('banner').textContent = 乙 ? '两个位置对调了' : '挪过去了';
        return true;
    }

    // 战利品条目之间拖动 = 只搬"物品"：权重、数量、条件都留在原来那行不动
    // （拖到空位就是挪过去，拖到有东西的条目就是把两边的物品换一下）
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

    // 搬的是"物品"：组里的子条目也能当搬运的落点/起点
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
        // 组类条目本身没有物品，只有里面的 children 有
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

    // 落在缝里（格子之间那几像素、或者容器留白）也算落在最近的格子上：
    // 不然差一像素放"歪"一点，拖着的那个东西就被当成丢到外面了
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
        // 只有配方格子需要「缝里也认最近的格子」：战利品池子空白处拖过去本来就是"丢掉"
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
                    // effectAllowed 是 move 时这里写 copy 会被浏览器判成"不许放"，drag 白拖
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

    // 编辑区左边这一栏的位置：拖东西时用它判断"是不是真拖出去了"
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

    // 中键点左边已经放好的物品：直接拿它当连放，不用去右边列表翻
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

    // 中键拿一件物品开连放（配方格子和战利品条目共用）
    function 中键取名字(id) {
        if (!id) {
            return;
        }
        state.brush = id;
        state.brushMode = true;
        // 换成连放的那件以后，之前“选中”的那件就不算了，小条上只留一件
        state.选品 = null;
        renderTools();
        renderPicker();
        $('banner').textContent = '连放：' + displayName(id) +
            (isLootMode() ? '，点一条掉落就填它；' : '，点格子就填它；') +
            '中键点空白处取消';
    }

    // 中键点空白处（空格子、池子背景……）= 关掉连放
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
                // 组条目（其中一种 / 全都给 / 按顺序给）：扔物品进去 = 再加一条子条目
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

    // ==================== 配方库 ====================

    // 烹饪配方的经验与时间，写在原料槽旁边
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

    // 配方纸要用模组指令换：/cuihom formula <配方id>，旁边放个复制按钮省得手打
    function 配方纸指令(recipeId) {
        if (!recipeId) {
            return '';
        }
        var cmd = '/cuihom formula ' + recipeId;
        return ' <button class="cmdCopy" type="button" data-copy="' + esc(cmd) +
            '" title="复制 ' + esc(cmd) + '">复制指令</button>';
    }

    // 这条配方在哪个台子上做：原版就那么几台，模组是工匠台 / 修理台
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
        // 工匠台配方分两种：带 formula 的是特殊合成，没带的是普通合成
        if (json.type === 'cuihom:workbench') {
            html += json.formula
                ? '<div class="hint" style="margin-bottom:6px;color:var(--warn)">' +
                  '特殊合成 · 要配方纸 ' + esc(json.formula) + 配方纸指令(recipeId) + '</div>'
                : '<div class="hint" style="margin-bottom:6px">普通合成 · 不需要配方纸</div>';
        }
        if (Array.isArray(json.pattern)) {
            var rows = json.pattern.map(String);
            // 有些模组的图样右边带一串空格占位（"XXX  "）：那不算格数，按最后一个符号算宽度
            var width = rows.reduce(function (max, row) {
                return Math.max(max, row.replace(/[ ]+$/, '').length);
            }, 0);
            var size = Math.max(width, rows.length, 1);
            var key = json.key || {};
            html += '<div class="preview-grid" style="grid-template-columns:repeat(' + size +
                ',38px)">';
            // 工匠台的中心格单独写在 center 里，图样那一格是空的；预览得把它画回中心，
            // 不然看着像中间缺了一块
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
        // 熔炉/高炉/烟熏炉/营火：一格原料
        if (json.ingredient && !Array.isArray(json.ingredients)) {
            var cookIds = core.ingredientIds(json.ingredient);
            html += '<div class="hint" style="margin:6px 0 4px">原料</div>' +
                slotNode({ items: cookIds, count: 1 }, {}) + cookMeta(json);
        }
        // 锻造台：模板 / 基座 / 附加
        if (json.template || json.base || json.addition) {
            var smithSlots = [
                ['模板', json.template], ['基座', json.base], ['附加', json.addition]
            ];
            html += '<div class="slot-row" style="margin:6px 0 4px">';
            smithSlots.forEach(function (pair) {
                var ids = core.ingredientIds(pair[1]);
                html += '<div class="slot-box"><div class="slot-label">' + pair[0] +
                    '</div>' + (ids.length ? slotNode({ items: ids, count: 1 }, {}) : '') +
                    '</div>';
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
                    // 没有图样（或者图样是偶数格）时，中心格还是单独画一块
                    html += slotNode({ items: centerIds, count: json.center.count || 1 },
                        { cls: 'center' });
                }
            }
        }
        // 修理台：没有产物，画目标 + 材料 + 每份修多少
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
                html += slotNode({ items: [out.id], count: out.count }, { cls: 'out' });
            });
            html += '</div>';
        }
        return html || '<div class="hint">这条配方没有图样可画（可能是特殊配方），看下面的 json</div>';
    }

    // 配方库：跟战利品库一个折叠法——全部 / 萃纮（工匠台、修理台）/ 原版（合成、熔炼、锻造）/ 工作区
    var 配方库 = { 收起: { '工作区': false, '萃纮': false } };

    // 一条配方算哪一类：萃纮按台子分，原版按合成 / 熔炼 / 锻造分
    function 配方类型组(recipe) {
        var type = String(recipe.type || '');
        var 短 = type.indexOf(':') >= 0 ? type.slice(type.indexOf(':') + 1) : type;
        if (type === 'cuihom:workbench') {
            return '工匠台';
        }
        if (type === 'cuihom:repair') {
            return '修理台';
        }
        if (短.indexOf('crafting_') === 0) {
            return '合成';
        }
        if (短 === 'smelting' || 短 === 'blasting' ||
            短 === 'smoking' || 短 === 'campfire_cooking') {
            return '熔炼';
        }
        if (短 === 'stonecutting') {
            return '切石';
        }
        if (短.indexOf('smithing') === 0) {
            return '锻造';
        }
        return '其它';
    }

    // 行上只写产物中文名（配方 id 太长、又全是英文，放 title 里）；分组视图里类型在表头上写着，就不再占一列
    function 配方行(recipe, 显示类型) {
        var chosen = state.browse.id === recipe.id && state.browse.src === recipe.src;
        var icon = recipe.result_item ? lookup(recipe.result_item) : null;
        var iconHtml = icon && iconUrl(icon)
            ? '<img class="rico" src="' + esc(iconUrl(icon)) + '" alt="">'
            : '<span class="rico"></span>';
        var 中文 = recipe.result_item ? displayName(recipe.result_item) : '';
        var id = String(recipe.id || '');
        var 结果 = String(recipe.result || '');
        if (recipe.result_item && 结果.indexOf(recipe.result_item) === 0) {
            结果 = 中文 + 结果.slice(recipe.result_item.length);
        }
        var 标题 = (中文 || id) + (中文 && 结果.indexOf(中文) === 0 ? 结果.slice(中文.length) : '');
        return '<div class="recipe-row' + (chosen ? ' sel' : '') +
            '" data-src="' + esc(recipe.src) + '" data-id="' + esc(id) + '" title="' + esc(id) + '">' +
            iconHtml +
            '<span class="rid">' + esc(标题) + '</span>' +
            (recipe.formula ? '<span class="rgate" title="要配方纸：' + esc(recipe.formula) +
                '">纸</span>' : '') +
            (显示类型 ? '<span class="rtype">' + esc(台子名(recipe.type)) + '</span>' : '') + '</div>';
    }

    // 按类型分小堆，顺序表里没点到的接在后面
    function 分小堆(rows, 顺序) {
        var 组 = {};
        rows.forEach(function (row) {
            var 名 = 配方类型组(row);
            if (!组[名]) {
                组[名] = [];
            }
            组[名].push(row);
        });
        var 出 = [];
        顺序.forEach(function (名) {
            if (组[名]) {
                出.push({ 名: 名, 行: 组[名] });
                delete 组[名];
            }
        });
        Object.keys(组).sort().forEach(function (名) {
            出.push({ 名: 名, 行: 组[名] });
        });
        return 出;
    }

    // 模组的显示名（跟筛选片一致）；没登记过的就写命名空间
    function 模组标签(ns) {
        if (ns === 'minecraft') {
            return '原版';
        }
        var 表 = state.namespaces || [];
        for (var i = 0; i < 表.length; i++) {
            if (表[i].ns === ns) {
                return 表[i].label || ns;
            }
        }
        return ns || '其它';
    }

    // 按模组分堆：萃纮放最底下，其余按条数排
    function 分模组堆(rows) {
        var 组 = {};
        rows.forEach(function (row) {
            var ns = row.ns || 'minecraft';
            if (!组[ns]) {
                组[ns] = [];
            }
            组[ns].push(row);
        });
        var 键们 = Object.keys(组);
        键们.sort(function (甲, 乙) {
            if (甲 === 'cuihom') {
                return 1;
            }
            if (乙 === 'cuihom') {
                return -1;
            }
            return (组[乙].length - 组[甲].length) || 甲.localeCompare(乙);
        });
        return 键们.map(function (ns) {
            return { ns: ns, 名: 模组标签(ns), 行: 组[ns] };
        });
    }

    // 配方库的分组默认：搜东西时全展开；平时一律收着，玩家自己点开（记住点过的）
    function 配方收着(键) {
        if (state.browse.query.trim()) {
            return false;
        }
        if (Object.prototype.hasOwnProperty.call(配方库.收起, 键)) {
            return !!配方库.收起[键];
        }
        return true;
    }

    // 配方库的分组跟着上面的片走：
    //   全部 = 平铺不折叠；工匠台/修理台/要配方纸 = 只按模组分；
    //   工作区 = 先按类型（合成/熔炼/切石/锻造），别的模组各成一堆；
    //   原版工作台 = 只按类型分
    function renderRecipeList() {
        var text = state.browse.query.trim().toLowerCase();
        var kind = state.browse.kind;
        var list = state.recipes.filter(function (recipe) {
            if (kind === 'workbench' && recipe.type !== 'cuihom:workbench') {
                return false;
            }
            if (kind === 'repair' && recipe.type !== 'cuihom:repair') {
                return false;
            }
            if (kind === 'gated' && !recipe.formula) {
                return false;
            }
            if (kind === 'vanilla' && recipe.src !== 'vanilla') {
                return false;
            }
            if (kind === 'project' && recipe.src !== 'project') {
                return false;
            }
            if (!text) {
                return true;
            }
            return recipe.id.toLowerCase().indexOf(text) >= 0 ||
                (recipe.result || '').toLowerCase().indexOf(text) >= 0;
        });
        var 上限 = 400;
        function 行们(rows, 最多, 显示类型) {
            var 限 = 最多 || 上限;
            var 显示 = rows.slice(0, 限);
            return '<div class="loot-rows inside">' + 显示.map(function (row) {
                return 配方行(row, 显示类型);
            }).join('') +
                (rows.length > 显示.length
                    ? '<div class="more">还有 ' + (rows.length - 显示.length) + ' 条，输点字缩小范围</div>'
                    : '') + '</div>';
        }
        function 收(键) {
            return 配方收着(键);
        }
        function 组们(前缀, 小堆, 单位) {
            var html = '';
            小堆.forEach(function (堆) {
                var 键 = 前缀 + '/' + 堆.名;
                var 收起 = 收(键);
                html += 组头(键, 堆.名, 堆.行.length, '类型', 收起, 单位 || '条');
                if (!收起) {
                    html += 行们(堆.行);
                }
            });
            return html;
        }

        if (!list.length) {
            $('recipeList').innerHTML = '<div class="more">没搜到</div>';
            return;
        }
        var html = '';
        if (kind === 'all') {
            // 全部就是全部：不折叠、也不截断；平铺没有表头，类型跟着每行走
            html = 行们(list, 5000, true);
        } else if (kind === 'vanilla') {
            html = 组们('原版', 分小堆(list, ['合成', '熔炼', '切石', '锻造', '其它']));
        } else if (kind === 'project') {
            // 工作区：主模组（含 data/minecraft 这种原版命名空间）按类型分，别的模组各自一堆
            var 主 = list.some(function (row) { return row.ns === 'cuihom'; }) ? 'cuihom'
                : 最多命名空间(list);
            var 主行 = list.filter(function (row) {
                return row.ns === 主 || row.ns === 'minecraft';
            });
            var 别行 = list.filter(function (row) {
                return row.ns !== 主 && row.ns !== 'minecraft';
            });
            html += 组们('工作区', 分小堆(主行, ['合成', '熔炼', '切石', '锻造', '工匠台', '修理台', '其它']));
            html += 组们('工作区模组', 分模组堆(别行));
            if (!主行.length && !别行.length) {
                html = '<div class="more">工作区里还没有配方</div>';
            }
        } else {
            // 工匠台 / 修理台 / 要配方纸：只按模组分（萃纮最下）
            html = 组们(kind, 分模组堆(list));
        }
        $('recipeList').innerHTML = html;
    }

    // 一堆行里哪个命名空间最多：没装别的模组时就只有它
    function 最多命名空间(rows) {
        var 计数 = {};
        rows.forEach(function (row) {
            var ns = row.ns || 'minecraft';
            计数[ns] = (计数[ns] || 0) + 1;
        });
        var 最 = '';
        var 最多 = -1;
        Object.keys(计数).forEach(function (ns) {
            if (计数[ns] > 最多) {
                最多 = 计数[ns];
                最 = ns;
            }
        });
        return 最 || 'cuihom';
    }

    function openRecipe(src, id, rel, root, 不重画) {
        // 换了一条：上一条的编写状态收掉，免得文本框里还是旧的
        预览开编('recipe', false);
        state.browse.src = src;
        state.browse.id = id;
        if (!不重画) {
            renderRecipeList();
        }
        getJson('/api/recipe?src=' + encodeURIComponent(src) + '&id=' + encodeURIComponent(id) +
                (rel ? '&rel=' + encodeURIComponent(rel) : '') +
                (root ? '&root=' + encodeURIComponent(root) : ''))
            .then(function (detail) {
                state.browse.json = detail.json;
                state.browse.jsonText = JSON.stringify(detail.json, null, 2);
                state.browse.rel = detail.rel || '';
                state.browse.root = detail.root || '';
                // 接口现在给 rel + root（工作区是相对路径、原版是 jar 内路径），
                // 旧版返回的绝对路径字段 path 早就没了，这里自己拼一个给人看的
                var shownPath = detail.src === 'vanilla'
                    ? detail.rel
                    : (detail.root ? detail.root + '\\' + detail.rel : detail.rel);
                state.browse.path = shownPath;
                $('recipeTitle').textContent = id;
                $('recipePreview').innerHTML = previewJson(detail.json, detail.id || id);
                $('recipeJson').textContent = state.browse.jsonText;
                $('copyRecipe').disabled = false;
                $('recipeEdit').disabled = false;
                $('recipeSaveAs').disabled = false;
                $('recipePath').textContent = shownPath;
                var loadable = true;
                try {
                    core.parse(detail.json);
                } catch (error) {
                    // 不认识的类型也能载入：进编辑页后按原样 json 编辑
                    $('recipePath').textContent = shownPath + ' · ' + error.message +
                        '（载入后按原样 json 编辑）';
                }
                $('loadRecipe').disabled = !loadable;
            })
            .catch(function (error) {
                $('recipeTitle').textContent = '读失败：' + error.message;
            });
    }

    // ==================== 事件 ====================

    function changeMode(mode) {
        if (状态json.在编) {
            切json编辑(false);
        }
        // 从「原样 json」切回表单：那条自定义配方就不要了
        state.raw = null;
        泛用重置();
        $('viewEdit').classList.remove('raw-mode');
        // 换类型时把连放 / 候选 / 手上那件一起收掉：换过去以后格子根本对不上，
        // 还举着刷子的话一不小心就填错地方，不如清干净重新来
        关模式();
        $('mode').blur();
        if (String(mode).indexOf('loot:') === 0) {
            // 切到战利品表：只换右侧编辑面板，配方内容原封不动留着
            state.lootActive = true;
            state.lootMode = mode;
            state.lootSel = null;
            焦点.区 = '掉落';
            准备战利品模型(mode);
            $('name').value = lootEdit.name;
            $('name').dataset.loot = '1';
            renderAll();
            return;
        }
        state.lootActive = false;
        state.lootMode = '';
        // 换完类型方向键该管新的格子；原来若停在候选/掉落那边，会看着像按了没反应
        焦点.区 = '格子';
        delete $('name').dataset.loot;
        if (state.data.mode === mode) {
            $('name').value = state.data.name;
            renderAll();
            return;
        }
        state.data = core.createState(mode);
        // 换了类型就不是原来那个文件了：覆盖指向的文件也一起清掉，免得盖错
        state.source = null;
        state.nameAuto = true;
        state.选中项 = null;
        关候选();
        $('name').value = state.data.name;
        renderAll();
        $('banner').textContent = '换成了「' + core.MODES[mode].label + '」：格子清空了，重新放';
    }

    function selectTarget(kind, index) {
        // 换选别的格子时，之前单独选中的那一种物品就不算选中了
        state.选中项 = null;
        // 候选小窗只认它自己那一格：点到别处就收掉，不会一直挂着
        if (state.cand && (state.cand.kind !== kind || state.cand.index !== (index || 0))) {
            关候选();
        }
        state.data.sel = { kind: kind, index: index || 0 };
        renderAll();
    }

    function goEditTab() {
        $('viewEdit').hidden = false;
        $('viewBrowse').hidden = true;
        $('viewLoot').hidden = true;
        $('tabEdit').classList.add('primary');
        $('tabBrowse').classList.remove('primary');
        $('tabLoot').classList.remove('primary');
    }

    function bindEvents() {
        $('mode').addEventListener('change', function () {
            changeMode(this.value);
        });
        $('name').addEventListener('input', function () {
            state.nameAuto = false;
            if (state.raw) {
                state.raw.name = this.value.trim();
                updateJson();
                return;
            }
            if (isLootMode()) {
                lootEdit.name = this.value.trim();
                $('lootWhere').textContent = '存到 ' + 战利品位置();
                updateJson();
                return;
            }
            state.data.name = this.value.trim();
            updateJson();
        });
        $('formulaOn').addEventListener('change', function () {
            state.data.formulaOn = this.checked;
            if (this.checked && !(state.data.formula || '').trim()) {
                var seed = (state.data.name || 'recipe').replace(/[^a-z0-9_./-]/g, '_');
                state.data.formula = 'cuihom:' + seed;
            }
            renderAll();
            if (this.checked) {
                $('formula').focus();
                $('formula').select();
            }
        });
        $('formula').addEventListener('input', function () {
            state.data.formula = this.value.trim();
            updateJson();
        });
        $('inherit').addEventListener('change', function () {
            state.data.center.inherit = this.checked;
            updateJson();
        });
        $('consume').addEventListener('change', function () {
            state.data.center.consume = this.checked;
            updateJson();
        });
        $('centerCount').addEventListener('input', function () {
            state.data.center.count = Math.max(1, Math.min(64, parseInt(this.value, 10) || 1));
            updateJson();
        });

        // 点左边任何一处都走这一条（格子 / 材料格 / 中心格 / 产物）：
        // Shift = 清掉；手里有东西就先放进去；否则只是选中
        $('viewEdit').addEventListener('click', function (event) {
            var 命中 = 点击命中(event.target);
            if (!命中) {
                return;
            }
            var kind = 命中.kind;
            var index = 命中.index;
            焦点.区 = '格子';
            // 点的是不是“任意一种”里某一个小框（修理台目标那种一排小框）
            var 小框 = event.target.closest('.strip i[data-alt]');
            if (小框 && 小框.getAttribute('data-alt') !== 'add') {
                var 号 = parseInt(小框.getAttribute('data-alt'), 10);
                var 格 = cellAt(kind, index);
                if (要删点击(event)) {
                    if (格 && 格.items && 格.items[号]) {
                        var 删掉的 = 格.items[号];
                        格.items.splice(号, 1);
                        if (!格.items.length) {
                            clearTarget(kind, index);
                        }
                        state.选中项 = null;
                        renderAll();
                        updateJson();
                        $('banner').textContent = '已删除：' + displayName(删掉的);
                    }
                    return;
                }
                var 选中 = 选物品项(kind, index, 号);
                if (选中) {
                    $('banner').textContent = '选中：' + displayName(选中);
                }
                return;
            }
            // 右边选好了物品（或者连放举着刷子）：点哪个位置就放到哪个位置
            if (放置选品(kind, index, event)) {
                return;
            }
            if (要删点击(event)) {
                if (cellFilled(kind, index)) {
                    clearTarget(kind, index);
                    renderAll();
                    $('banner').textContent = kind === 'shapeless'
                        ? '已删掉这一份材料' : '已清空：' + 位置名(kind, index);
                } else {
                    selectTarget(kind, index);
                }
                return;
            }
            selectTarget(kind, index);
        });
        // 滚轮调数量：格子 / 中心格 / 材料格 / 产物都走这一条
        $('viewEdit').addEventListener('wheel', function (event) {
            var 命中 = 点击命中(event.target);
            if (!命中) {
                return;
            }
            // 能调才拦下滚动；调不了的（比如原版无形状的材料）让页面照常滚
            if (调数量(命中.kind, 命中.index,
                event.deltaY < 0 ? 1 : -1, event.shiftKey ? 10 : 1)) {
                event.preventDefault();
            }
        }, { passive: false });

        // 产物下面那行：数量 + nbt（只作用在选中的那个产物上）
        $('outputExtra').addEventListener('input', function (event) {
            var sel = state.data.sel;
            var out = sel.kind === 'out' ? state.data.outputs[sel.index] : null;
            if (!out) {
                return;
            }
            if (event.target.id === 'outCount') {
                out.count = Math.max(1, Math.min(64, parseInt(event.target.value, 10) || 1));
                renderOutputs();
                updateJson();
            } else if (event.target.id === 'outNbt') {
                out.nbt = event.target.value;
                updateJson();
            }
        });

        // 解锁进度：点一下弹「另存为」挑位置，按住 Shift 点就直接存（位置挑过就按上次的来）
        $('advSave').addEventListener('click', function (event) {
            保存进度(!event.shiftKey);
        });
        // 右栏下面那个开关：想看生成的解锁进度 json 才勾，平时不占地方
        $('advJsonToggle').addEventListener('change', function () {
            进度.显json = this.checked;
            renderAdv(core.build(state.data).json);
        });

        $('candList').addEventListener('pointerdown', function (event) {
            var 叉 = event.target.closest('[data-del]');
            if (!叉) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            删候选(parseInt(叉.getAttribute('data-del'), 10));
        });

        $('candList').addEventListener('click', function (event) {
            var row = event.target.closest('.cand-row');
            var sel = 候选目标();
            if (!row || !sel || !document.contains(row)) {
                return;
            }
            焦点.区 = '候选';
            var i = parseInt(row.getAttribute('data-alt'), 10);
            if (要删点击(event) || event.target.closest('[data-del]')) {
                删候选(i);
                return;
            }
            // 点在 nbt 框里：只标一下选中，别整栏重画——一重画框和刚敲的字就全弹回去了
            if (event.target.closest('.cand-nbt')) {
                state.选中项 = { kind: sel.kind, index: sel.index, alt: i };
                Array.prototype.forEach.call(
                    $('candList').querySelectorAll('.cand-row'), function (行) {
                        行.classList.toggle('sel', 行 === row);
                    });
                标记选中项();
                return;
            }
            选物品项(sel.kind, sel.index, i);
            var cell = cellAt(sel.kind, sel.index);
            if (cell && cell.items) {
                $('banner').textContent = '选中候选：' + displayName(cell.items[i]);
            }
        });

        $('candAdd').addEventListener('click', function () {
            var sel = 候选目标();
            if (!sel) {
                return;
            }
            if (!state.选品) {
                $('banner').textContent = '先在右边点一件物品，或者直接拖到这块里';
                return;
            }
            var id = state.选品;
            state.选品 = null;
            state.data.sel = { kind: sel.kind, index: sel.index };
            assign(id, true);
            renderPicker();
            renderTools();
            $('banner').textContent = '已加进候选：' + displayName(id);
        });

        // 候选行里改 nbt：只改这一项，不重画面，光标不会跳
        $('candList').addEventListener('input', function (event) {
            var 框 = event.target.closest('.cand-nbt');
            var sel = 候选目标();
            if (!框 || !sel) {
                return;
            }
            var i = parseInt(框.getAttribute('data-nbt'), 10);
            var cell = cellAt(sel.kind, sel.index);
            if (!cell || !cell.items || !cell.items[i]) {
                return;
            }
            cell.items[i] = core.拼物品(core.拆物品(cell.items[i]).id, 框.value);
            updateJson();
        });

        // 「已选」那条小叉：选中和连放一起取消
        $('pickChipClear').addEventListener('click', function (event) {
            event.stopPropagation();
            关模式();
            $('banner').textContent = '已取消';
        });

        // 候选这块也是放物品的地方：从右边直接拖进来 = 加一种
        var 候区 = $('candPop');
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
        候区.addEventListener('dragover', function (event) {
            if (!候选目标()) {
                return;
            }
            event.preventDefault();
            if (event.dataTransfer) {
                event.dataTransfer.dropEffect = 'copy';
            }
        });
        候区.addEventListener('drop', function (event) {
            event.preventDefault();
            var id = (event.dataTransfer && event.dataTransfer.getData('text/plain')) || state.拖拽;
            state.拖拽 = null;
            加进候选(id);
        });

        $('helpToggle').addEventListener('click', function () {
            var list = $('helpList');
            list.hidden = !list.hidden;
            this.textContent = list.hidden ? '▸ 怎么用？' : '▾ 怎么用？';
        });
        // 右键：浏览器菜单一律不弹；点在物品上就弹自己的菜单（弹在鼠标右边，不挡鼠标）
        document.addEventListener('contextmenu', function (event) {
            event.preventDefault();
            // 泛用可视化的格子：右键给「复制 id / 反查 / 加一格 / 删这格」
            var 泛用格 = event.target.closest('#genericBody [data-gslot]');
            if (泛用.开 && state.raw && 泛用格) {
                关闭菜单();
                关闭预览菜单();
                开泛用菜单(event, Number(泛用格.getAttribute('data-gslot')));
                return;
            }
            var 目 = 菜单目标(event.target);
            if (!目) {
                关闭菜单();
                关闭预览菜单();
                return;
            }
            if (目.来源 === '预览') {
                state.预览物品 = { id: 目.id };
                开预览菜单(event, 目);
                return;
            }
            开物品菜单(event, 目);
        });
        $('libCopyItem').addEventListener('click', 库复制物品);
        $('libPasteItem').addEventListener('click', 库粘贴物品);
        $('libSniff').addEventListener('mouseenter', 摆库反查子菜单);
        $('libMenu').addEventListener('mouseleave', function () {
            $('libSniffSub').hidden = true;
        });
        $('libSniffSub').addEventListener('click', function (event) {
            var 行 = event.target.closest('[data-libsniff]');
            if (!行) {
                return;
            }
            库反查(行.getAttribute('data-libsniff'));
        });
        $('menuDelete').addEventListener('pointerdown', 按住删除开始);
        window.addEventListener('pointerup', 按住删除结束);
        window.addEventListener('pointercancel', 按住删除结束);
        $('menuBrush').addEventListener('click', 菜单开连放);
        $('menuAlt').addEventListener('click', 菜单开候选);
        $('menuCopy').addEventListener('click', 菜单复制);
        $('menuPaste').addEventListener('click', 菜单粘贴);
        $('menuSniff').addEventListener('mouseenter', 摆反查子菜单);
        $('itemMenu').addEventListener('mouseleave', function () {
            $('sniffSub').hidden = true;
        });
        $('sniffSub').addEventListener('click', function (event) {
            var 行 = event.target.closest('[data-sniff]');
            if (!行) {
                return;
            }
            嗅探这件(行.getAttribute('data-sniff'));
        });
        $('sniffClose').addEventListener('click', 关闭嗅探);
        $('sniffHead').addEventListener('pointerdown', 反查按住);
        window.addEventListener('pointermove', 反查拖动);
        window.addEventListener('pointerup', 反查松开);
        window.addEventListener('pointercancel', 反查松开);
        $('sniffBody').addEventListener('click', function (event) {
            var row = event.target.closest('.sniff-row');
            if (row) {
                打开嗅探结果(row);
                // Shift+点一条 = 跳过去顺便把面板关了；不按 Shift 就留着，方便接着点别的
                if (event.shiftKey) {
                    关闭嗅探();
                }
            }
        });
        $('menuCount').addEventListener('input', function () {
            var 目 = 菜单.目标;
            var 数 = 当前数量(目);
            if (!数) {
                return;
            }
            数.设(Math.max(1, Math.min(64, parseInt(this.value, 10) || 1)));
            if (目.来源 === '掉落') {
                renderLootEdit();
                updateJson();
            } else {
                renderAll();
            }
        });
        // 点菜单外面 = 关菜单；反查面板要玩家自己按 ×，别一点别处就没了
        document.addEventListener('mousedown', function (event) {
            if (!event.target.closest('#itemMenu')) {
                关闭菜单();
            }
            if (!event.target.closest('#libMenu')) {
                关闭预览菜单();
            }
            if (!event.target.closest('#gMenu')) {
                关泛用菜单();
            }
        }, true);
        window.addEventListener('resize', function () {
            关闭菜单();
            关闭预览菜单();
            关泛用菜单();
        });
        window.addEventListener('scroll', function (event) {
            var 目标 = event.target;
            if (目标 && 目标.closest && 目标.closest('#sniffPanel, #itemMenu, #libMenu, #gMenu')) {
                return;
            }
            关闭菜单();
            关闭预览菜单();
            关泛用菜单();
        }, true);
        // 中键点左边已经放好的物品：直接拿它当连放，省得去右边列表里翻
        document.addEventListener('auxclick', function (event) {
            if (event.button !== 1) {
                return;
            }
            event.preventDefault();
            // 战利品编辑里：中键点某条掉落 = 拿它的物品开连放
            var 掉落行 = event.target.closest('.loot-row[data-entry]');
            if (掉落行 && isLootMode() && lootEdit.model) {
                var 池节点 = 掉落行.closest('.loot-pool');
                var 池 = 池节点 ? lootEdit.model.pools[parseInt(池节点.getAttribute('data-pool'), 10)] : null;
                var 条目 = 池 ? 池.entries[parseInt(掉落行.getAttribute('data-entry'), 10)] : null;
                if (条目 && 条目.name) {
                    中键取名字(条目.name, event);
                    return;
                }
            }
            var holder = event.target.closest('.slot[data-kind]');
            if (holder) {
                中键取物(holder, event);
                return;
            }
            // 中键点右边物品列表里的某件 = 拿它开连放，不用先放一个进格子
            var 列表物 = event.target.closest('#itemList .item');
            if (列表物) {
                中键取名字(列表物.getAttribute('data-id'));
                return;
            }
            // 中键点空白处 = 关掉连放（空池子背景、格子外面的留白都算）
            if (state.brushMode && event.target.closest(
                '#grid, #lootPools, #centerBox, #outputs, #viewEdit, #viewLoot, #itemList')) {
                关连放();
            }
        });
        // 中键默认会触发"自动滚动"，先按住就掐掉，不然中键开连放时页面乱滚
        document.addEventListener('mousedown', function (event) {
            if (event.button === 1) {
                event.preventDefault();
            }
        });
        document.addEventListener('mousedown', function (event) {
            if (!event.shiftKey || event.button !== 0) {
                return;
            }
            if (!event.target.closest || !event.target.closest(
                '.slot, .cand-row, .flat-sec, .loot-row, .loot-kid-line, ' +
                '#itemList .item, .recipe-row, .loot-pool-head')) {
                return;
            }
            event.preventDefault();
        });

        $('search').addEventListener('input', function () {
            state.filter.text = this.value;
            renderPicker();
        });
        $('chips').addEventListener('click', function (event) {
            if (event.target.closest('[data-chip-more]')) {
                模组片收起 = !模组片收起;
                renderChips();
                return;
            }
            var button = event.target.closest('button[data-ns]');
            if (!button) {
                return;
            }
            state.filter.ns = button.getAttribute('data-ns');
            renderChips();
            renderPicker();
        });
        $('itemList').addEventListener('click', function (event) {
            var row = event.target.closest('.item');
            if (!row) {
                return;
            }
            var id = row.getAttribute('data-id');
            // 泛用可视化开着：跟正常模式一样 —— 点物品只是选中，Shift 点 = 直接塞进选中的那格
            if (泛用.开 && state.raw) {
                if (event.shiftKey) {
                    泛用快速放入(id);
                } else {
                    选物品(id);
                }
                return;
            }
            // 点物品列表不改方向键管的那一块：方向键一直管左边（点完物品接着用键盘挪格子）
            if (event.shiftKey) {
                快速放入(id);
                return;
            }
            if (state.brushMode) {
                // 连放开着：点物品就是换刷子。原来选中的那件不再算数，
                // 不然小条上还写着上一件，看着像没换成
                state.brush = id;
                state.选品 = null;
                renderPicker();
                renderTools();
                $('banner').textContent = '连放：' + displayName(id) + '，点格子 / 产物 / 材料行就填它';
                return;
            }
            // 只选中，不塞进格子：再点左边的空位（或拖过去）才放进去
            选物品(id);
        });
        // 从右边物品列表往左边拖：拖到哪个格子就放到哪个格子
        $('itemList').addEventListener('dragstart', function (event) {
            var row = event.target.closest('.item');
            if (!row || !event.dataTransfer) {
                return;
            }
            var id = row.getAttribute('data-id');
            state.拖拽 = id;
            event.dataTransfer.setData('text/plain', id);
            event.dataTransfer.effectAllowed = 'copy';
        });
        $('candClose').addEventListener('click', function () {
            关候选();
        });
        $('brushMode').addEventListener('click', function () {
            state.brushMode = !state.brushMode;
            if (!state.brushMode) {
                state.brush = null;
            } else if (!state.brush && state.选品) {
                // 已经选好一件了，开连放就直接拿它当刷子，不用再去列表里点一遍
                state.brush = state.选品;
                state.选品 = null;
            }
            renderPicker();
            renderTools();
            if (state.brushMode && !state.brush) {
                $('banner').textContent = '连放：开着呢，点一件物品当刷子（中键点物品也行）';
            }
        });

        $('tabEdit').addEventListener('click', goEditTab);
        $('tabBrowse').addEventListener('click', function () {
            关候选();
            $('viewEdit').hidden = true;
            $('viewBrowse').hidden = false;
            $('viewLoot').hidden = true;
            $('tabBrowse').classList.add('primary');
            $('tabEdit').classList.remove('primary');
            $('tabLoot').classList.remove('primary');
        });
        $('tabLoot').addEventListener('click', function () {
            关候选();
            $('viewEdit').hidden = true;
            $('viewBrowse').hidden = true;
            $('viewLoot').hidden = false;
            $('tabLoot').classList.add('primary');
            $('tabEdit').classList.remove('primary');
            $('tabBrowse').classList.remove('primary');
            renderLootChips();
            if (!loot.loaded) {
                loadLoot(false);
            }
        });
        $('reload').addEventListener('click', function () {
            $('stats').textContent = '正在重新读物品表…';
            // 先扫描（会把磁盘上没了的目录摘掉），再读物品表，不然读到的还是旧命名空间
            rescan().then(function (好了) {
                var 话 = 好了 ? '扫描完成：' + ($('wsStats').textContent || '没有工作区')
                    : $('banner').textContent;
                return loadItems(true).then(function () {
                    renderAll();
                    renderPicker();
                    renderRecipeList();
                    renderChips();
                    $('banner').textContent = 话;
                });
            });
        });

        $('emptyPick').addEventListener('click', function () {
            pickFolder('auto');
        });
        // 「＋ 加文件 / jar」：直接弹目录框，选完自己认（游戏目录 / 整合包 / 模组项目 / 数据包）
        $('pickWorkspace').addEventListener('click', function () {
            pickFolder('auto');
        });
        // 工作区多了折起来，「还有 N 个…」放这儿展开
        $('wsMore').addEventListener('click', function () {
            工作区收起 = !工作区收起;
            画工作区(state.workspaces || []);
        });
        // 「换工作区」：把挂着的全摘掉（文件不动），再选新的
        $('clearWorkspaces').addEventListener('click', function () {
            postJson('/api/workspace/clear', {}).then(function (result) {
                if (result.status !== 200) {
                    $('banner').textContent = '清不掉：' + (result.data.error || result.status);
                    return;
                }
                工作区收起 = true;
                applyWorkspace(result.data.state);
                return Promise.all([loadItems(true), 刷新两个库()]).then(renderPicker);
            }).then(function () {
                $('banner').textContent = '工作区都摘掉了（文件没删），点「＋ 加文件 / jar」选新的';
            }).catch(function (error) {
                $('banner').textContent = '清不掉：' + error.message;
            });
        });
        // 版本旁边的 ×：只是不用这一版当原版来源，不删任何文件
        $('jarClear').addEventListener('click', function () {
            postJson('/api/clear-version', {}).then(function (result) {
                if (result.status !== 200) {
                    $('banner').textContent = '清不掉：' + (result.data.error || result.status);
                    return;
                }
                applyWorkspace(result.data.state);
                return Promise.all([loadItems(true), 刷新两个库()]).then(renderPicker);
            }).then(function () {
                $('banner').textContent = '已经不用这一版当原版来源了（文件没动）';
            }).catch(function (error) {
                $('banner').textContent = '清不掉：' + error.message;
            });
        });
        // 一个入口吃下所有 jar：客户端 jar 当原版来源，模组 jar 当只读工作区
        function 加jar结果(result) {
            if (result.status !== 200 || !result.data.ok) {
                if (result.data && result.data.error) {
                    $('banner').textContent = result.data.error;
                } else if (result.data && !result.data.canceled) {
                    $('banner').textContent = '加 jar 失败：' + result.status;
                }
                return;
            }
            applyWorkspace(result.data.state);
            var 话 = result.data.message || '';
            return Promise.all([loadItems(true), loadRecipes(false), loadLoot(false)]).then(function () {
                renderAll();
                renderPicker();
                renderRecipeList();
                if (话) {
                    $('banner').textContent = 话;
                }
            });
        }
        // 拖进来的 jar：服务端按内容认，是客户端 jar 就当原版来源，是模组 jar 就当工作区
        function 拖入jar(路) {
            if (!路) {
                $('banner').textContent = '读不到这个 jar 的路径，改用「＋ 加文件」选吧';
                return;
            }
            $('banner').textContent = '正在读 ' + 路.split(/[\\/]/).pop() + '…';
            postJson('/api/add-jar', { path: 路 }).then(加jar结果);
        }
        // 版本选择弹窗：点一版就打开
        $('verList').addEventListener('click', function (event) {
            var 钮 = event.target.closest('button[data-version]');
            if (钮) {
                选版本(钮.getAttribute('data-version'));
            }
        });
        $('verCancel').addEventListener('click', 关版本选择);
        // 地址栏带 #debug 时把几个内部函数挂出来，方便自己验界面（正常用不到）
        if (location.hash.indexOf('debug') >= 0) {
            window.__调试 = {
                开版本选择: 开版本选择, 选版本: 选版本, 收下目录: 收下目录,
                识别目录结果: function () { return 待选版本; }
            };
        }
        // 手动从 GitHub 下载的安装包：直接拖进窗口就能覆盖更新（省得再找“检查更新”）
        window.addEventListener('dragover', function (event) {
            var 类型 = event.dataTransfer && event.dataTransfer.types;
            if (类型 && Array.prototype.indexOf.call(类型, 'Files') >= 0) {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
            }
        });
        window.addEventListener('drop', function (event) {
            var 文件们 = event.dataTransfer && event.dataTransfer.files;
            if (!文件们 || !文件们.length) {
                return;   // 格子之间拖着玩的，不算
            }
            event.preventDefault();
            var 路 = 文件们[0].pywebviewFullPath || '';
            // jar 拖进来 = 加原版来源 / 模组工作区，按内容自己认
            if (/\.(jar|zip)$/i.test(路)) {
                拖入jar(路);
                return;
            }
            if (!/\.exe$/i.test(路)) {
                $('banner').textContent = '拖进来的要 .jar（模组 / 客户端）或者安装包 .exe' +
                    (路 ? '：' + 路.split(/[\\/]/).pop() : '');
                return;
            }
            按住确认('用这个安装包更新？',
                '会静默覆盖安装到当前目录，编辑器装完自动关掉。\n' +
                路 + '\n\n按住下面的按钮 1.5 秒才开始。',
                1500, function () { 本地安装(路); }, '按住 1.5 秒覆盖更新');
        });

        $('cookXp').addEventListener('input', function () {
            state.data.cooking.experience = Number(this.value) || 0;
            updateJson();
        });
        $('cookTime').addEventListener('input', function () {
            state.data.cooking.time = Math.max(1, Number(this.value) || 200);
            updateJson();
        });
        // 修理台：目标标签 + 每份修多少 + 台子门槛 + 经验 + 优先级
        $('repairTag').addEventListener('input', function () {
            state.data.repair.tag = this.value.trim();
            updateJson();
        });
        $('repairMode').addEventListener('change', function () {
            state.data.repair.mode = this.value;
            renderRepair();
            updateJson();
        });
        $('repairValue').addEventListener('input', function () {
            var value = Number(this.value);
            if (!isFinite(value)) {
                return;
            }
            if (state.data.repair.mode === 'batch') {
                state.data.repair.batch = Math.max(1, Math.round(value));
            } else {
                state.data.repair.ratio = Math.min(1, Math.max(0.01, value / 100));
            }
            updateJson();
        });
        $('repairTier').addEventListener('input', function () {
            state.data.repair.minTier = Math.max(1, Math.round(Number(this.value) || 1));
            updateJson();
        });
        $('repairXpKind').addEventListener('change', function () {
            state.data.repair.xpKind = this.value;
            updateJson();
        });
        $('repairXp').addEventListener('input', function () {
            state.data.repair.xp = Math.max(0, Math.round(Number(this.value) || 0));
            updateJson();
        });
        // 工作区 chip 上的 ×：只是从列表里摘掉，不动磁盘
        $('wsList').addEventListener('click', function (event) {
            var button = event.target.closest('button[data-remove]');
            if (!button) {
                return;
            }
            postJson('/api/workspace/remove', { path: button.getAttribute('data-remove') })
                .then(function (result) {
                    if (result.status !== 200) {
                        $('banner').textContent = '移除失败：' +
                            (result.data.error || result.status);
                        return;
                    }
                    applyWorkspace(result.data.state);
                    // 摘掉工作区后物品表也得重读，不然那个模组的物品还挂在筛选片里
                    return Promise.all([loadItems(true), 刷新两个库()]).then(function () {
                        renderPicker();
                    });
                });
        });

        $('rsearch').addEventListener('input', function () {
            state.browse.query = this.value;
            renderRecipeList();
        });
        $('rchips').addEventListener('click', function (event) {
            var button = event.target.closest('button[data-kind]');
            if (!button) {
                return;
            }
            state.browse.kind = button.getAttribute('data-kind');
            renderRecipeChips();
            renderRecipeList();
        });
        $('recipeList').addEventListener('click', function (event) {
            var 组 = event.target.closest('.loot-group');
            if (组) {
                var 键 = 组.getAttribute('data-group');
                配方库.收起[键] = !配方收着(键);
                renderRecipeList();
                return;
            }
            var row = event.target.closest('.recipe-row');
            if (row) {
                焦点.区 = '配方库';
                openRecipe(row.getAttribute('data-src'), row.getAttribute('data-id'));
            }
        });
        // json 那一栏的按钮：编写 / 应用 / 取消 / 另存为 / 复制
        $('jsonEdit').addEventListener('click', function () {
            切json编辑(true);
        });
        $('jsonApply').addEventListener('click', 应用json);
        $('jsonCancel').addEventListener('click', function () {
            切json编辑(false);
        });
        $('jsonSaveAs').addEventListener('click', json另存为);
        $('copy').addEventListener('click', function () {
            copyText(状态json.在编 ? $('jsonEditBox').value : $('jsonOut').textContent);
            $('banner').textContent = 'json 已复制';
        });
        // 泛用可视化：要玩家先点确认才开（猜的界面不保证游戏认）
        $('genericStart').addEventListener('click', function () {
            if (!state.raw) {
                return;
            }
            if (!刷新泛用入口().有东西) {
                return;
            }
            问一下('试试可视化改？',
                '这个配方格式编辑器不认得，格子是按 json 里的材料 / 产物猜出来的：\n' +
                '· 只换物品：不加格、不删格，结构跟原文件一模一样\n' +
                '· 别的字段（类型、分类、模组自己的参数）原样保留\n' +
                '· 猜的界面不保证游戏认：改完先「另存为」存一份试试，别直接盖原文件',
                '懂了，开吧').then(function (行) {
                if (!行 || !state.raw) {
                    return;
                }
                泛用.开 = true;
                泛用.模型 = core.泛用猜(state.raw.json);
                泛用.选中 = -1;
                画泛用();
                $('banner').textContent = '可视化改开着：点一格，再点右边物品换过去';
            });
        });
        $('genericOff').addEventListener('click', function () {
            泛用重置();
            画泛用();
            $('banner').textContent = '关掉了可视化，还是按 json 原样编辑';
        });
        $('genericAdd').addEventListener('click', 泛用加格);
        $('gMenuCopy').addEventListener('click', function () {
            var 号 = Number($('gMenu').getAttribute('data-gslot'));
            关泛用菜单();
            var 项 = 泛用格们()[号];
            if (项 && 项.id) {
                copyText(项.类型 === '标签' ? '#' + 项.id : 项.id);
                $('banner').textContent = 'id 已复制：' + (项.类型 === '标签' ? '#' : '') + 项.id;
            }
        });
        $('gMenuSniff').addEventListener('click', function () {
            var 号 = Number($('gMenu').getAttribute('data-gslot'));
            关泛用菜单();
            var 项 = 泛用格们()[号];
            if (项 && 项.id) {
                打开嗅探(core.拆物品(项.id).id, 'result', 菜单坐标());
            }
        });
        $('gMenuAdd').addEventListener('click', function () {
            关泛用菜单();
            泛用加格();
        });
        $('gMenuAir').addEventListener('click', function () {
            var 号 = Number($('gMenu').getAttribute('data-gslot'));
            关泛用菜单();
            泛用清空(号);
        });
        $('gMenuDel').addEventListener('click', function () {
            var 号 = Number($('gMenu').getAttribute('data-gslot'));
            关泛用菜单();
            泛用删格(号);
        });
        // 泛用格子也能拖：拖到别的格子 = 两格对调（条数不变，不算改结构）
        // 标签格也能拖（两格类型不一样会先问一句再硬换），"看不懂"的才拖不动
        $('genericBody').addEventListener('dragstart', function (event) {
            var 格 = event.target.closest('[data-gslot]');
            if (!格 || !event.dataTransfer) {
                return;
            }
            var 号 = Number(格.getAttribute('data-gslot'));
            var 项 = 泛用格们()[号];
            if (!泛用可拖(项)) {
                event.preventDefault();
                return;
            }
            event.dataTransfer.setData('application/x-gslot', String(号));
            event.dataTransfer.effectAllowed = 'move';
        });
        $('genericBody').addEventListener('dragover', function (event) {
            var 号 = 泛用拖到哪(event);
            if (号 < 0) {
                return;
            }
            event.preventDefault();
            泛用亮格(号);
            if (event.dataTransfer) {
                // 从右边物品列表拖过来时 effectAllowed 是 copy：这里写 move 会被浏览器判成
                // "不许放"，drop 根本不会触发（拖半天松手什么都不发生就是这来的）
                var 拖的是格子 = false;
                try {
                    拖的是格子 = Array.prototype.indexOf.call(event.dataTransfer.types || [],
                        'application/x-gslot') >= 0;
                } catch (e) {
                    拖的是格子 = false;
                }
                event.dataTransfer.dropEffect = 拖的是格子 ? 'move' : 'copy';
            }
        });
        $('genericBody').addEventListener('dragleave', function (event) {
            // 离开整块才收掉高亮，格子之间挪来挪去别闪
            if (!event.relatedTarget || !$('genericBody').contains(event.relatedTarget)) {
                泛用亮格(-1);
            }
        });
        $('genericBody').addEventListener('drop', function (event) {
            var 到 = 泛用拖到哪(event);
            泛用亮格(-1);
            if (到 < 0) {
                $('banner').textContent = '松手的地方不在格子里：拖到某个格子上面再松手';
                return;
            }
            event.preventDefault();
            var 从 = event.dataTransfer ? event.dataTransfer.getData('application/x-gslot') : '';
            var id = (event.dataTransfer && event.dataTransfer.getData('text/plain')) || state.拖拽;
            state.拖拽 = null;
            if (从 !== '' && 从 !== null && 从 !== undefined) {
                泛用换位(Number(从), 到);
                return;
            }
            if (id) {
                泛用放物品到(到, id);
                return;
            }
            $('banner').textContent = '没拿到拖的东西：从右边物品列表按住往格子上拖';
        });
        $('genericBody').addEventListener('click', function (event) {
            var 格 = event.target.closest('[data-gslot]');
            if (!格) {
                return;
            }
            var 号 = Number(格.getAttribute('data-gslot'));
            // Shift+点 = 删掉这一格（跟别的面板一致），要改结构所以先问
            if (event.shiftKey) {
                泛用删格(号);
                return;
            }
            泛用.选中 = 号;
            // 右边选着东西：这一下就是"放进这一格"（跟正常格子一样）
            if (state.选品) {
                var 要放 = state.选品;
                泛用放物品到(号, 要放);
                state.选品 = null;
                renderPicker();
                renderTools();
                return;
            }
            var 项 = 泛用格们()[号];
            if (项 && 项.类型 === '看不懂') {
                $('banner').textContent = '这一格看不懂，原样留着';
            } else if (项) {
                $('banner').textContent = '选中第 ' + (号 + 1) + ' 格（' +
                    (项.类型 === '标签' ? '标签 #' + 项.id : '物品 ' + 项.id) +
                    '）：点右边物品再点这里放进来，或者 Shift 点物品直接塞';
            }
            画泛用();
        });
        $('askOk').addEventListener('click', function () {
            关问(true);
        });
        $('askCancel').addEventListener('click', function () {
            关问(false);
        });
        $('loadRecipe').addEventListener('click', function () {
            if (!state.browse.json) {
                return;
            }
            try {
                loadIntoEditor(state.browse.json, state.browse.id, state.browse.rel,
                    state.browse.src, state.browse.root);
            } catch (error) {
                $('recipePath').textContent = error.message;
            }
        });
        $('copyRecipe').addEventListener('click', function () {
            copyText(预览编.现在 === 'recipe' ? $('recipeJsonBox').value : state.browse.jsonText);
        });
        // 预览里就地改：编写 → 应用 / 取消，不跳去编辑页（跳过去反而看不到这条预览了）
        $('recipeEdit').addEventListener('click', function () {
            if (!state.browse.json) {
                return;
            }
            预览开编('recipe', true);
        });
        $('recipeApply').addEventListener('click', function () {
            预览应用('recipe');
        });
        $('recipeCancelEdit').addEventListener('click', function () {
            预览开编('recipe', false);
        });
        $('recipeSaveAs').addEventListener('click', function () {
            var 对象 = 预览json('recipe');
            if (!对象) {
                return;
            }
            存预览json(对象, state.browse.id, 'recipe', state.browse.root);
        });
        // 预览里的「复制指令」小按钮（配方纸的 /cuihom formula …）
        document.addEventListener('click', function (event) {
            var button = event.target.closest('button[data-copy]');
            if (!button) {
                return;
            }
            var cmd = button.getAttribute('data-copy');
            copyText(cmd);
            $('banner').textContent = '已复制 ' + cmd;
        });

        // ---- 战利品表 ----
        $('lsearch').addEventListener('input', function () {
            loot.query = this.value;
            renderLootList();
        });
        $('lootHideSelf').addEventListener('change', function () {
            loot.hideSelfDrops = this.checked;
            renderLootList();
        });
        // 筛选片：和配方库一样，点一片看一类
        $('lchips').addEventListener('click', function (event) {
            var 片 = event.target.closest('button[data-kind]');
            if (!片) {
                return;
            }
            loot.kind = 片.getAttribute('data-kind');
            $('lootList').scrollTop = 0;
            renderLootList();
        });
        $('lootList').addEventListener('click', function (event) {
            // 点块头 / 类型头 = 收起 / 展开
            var 组 = event.target.closest('.loot-group');
            if (组) {
                var 键 = 组.getAttribute('data-group');
                loot.收起[键] = !库收着(loot, 键);
                renderLootList();
                return;
            }
            var row = event.target.closest('.recipe-row');
            if (row) {
                焦点.区 = '战利品库';
                var id = row.getAttribute('data-id');
                var src = row.getAttribute('data-src');
                // 用列表里那条完整数据（带 type / pools），别只拼个 id 出来
                var full = loot.list.filter(function (one) {
                    return one.id === id && one.src === src;
                })[0];
                openLootPreview(full || {
                    src: src,
                    id: id,
                    rel: row.getAttribute('data-rel'),
                    root: row.getAttribute('data-root')
                });
                标战利品行(row);
            }
        });
        $('loadLoot').addEventListener('click', loadLootIntoEditor);
        // 右面板预览里点一下物品 = 选中它（右键也有菜单）
        function 预览点选(event) {
            var 物 = event.target.closest('[data-item]');
            if (!物) {
                return;
            }
            var 件们 = String(物.getAttribute('data-item') || '').split('|')
                .filter(function (one) { return !!one; });
            var 小框 = event.target.closest('i[data-alt]');
            if (小框 && 件们.length > 1) {
                var 号 = parseInt(小框.getAttribute('data-alt'), 10);
                if (件们[号]) {
                    件们 = [件们[号]];
                }
            }
            if (!件们.length) {
                return;
            }
            state.预览物品 = { id: 件们[0] };
            $('banner').textContent = '选中：' + displayName(件们[0]) +
                '（Ctrl+C 复制，右键更多）';
        }
        $('recipePreview').addEventListener('click', 预览点选);
        $('lootPreview').addEventListener('click', 预览点选);
        $('copyLoot').addEventListener('click', function () {
            copyText(预览编.现在 === 'loot' ? $('lootJsonBox').value : $('lootJson').textContent);
        });
        // 战利品预览也是就地改，跟配方那边一套
        $('lootEdit').addEventListener('click', function () {
            if (!state.lootPreview) {
                return;
            }
            预览开编('loot', true);
        });
        $('lootApply').addEventListener('click', function () {
            预览应用('loot');
        });
        $('lootCancelEdit').addEventListener('click', function () {
            预览开编('loot', false);
        });
        $('lootSaveAs').addEventListener('click', function () {
            var 预 = state.lootPreview;
            if (!预) {
                return;
            }
            var 对象 = 预览json('loot');
            if (!对象) {
                return;
            }
            存预览json(对象, 预.row.id, 'loot', 预.row.root);
        });
        $('lootAddPool').addEventListener('click', function () {
            var model = 准备战利品模型(state.data.mode);
            model.pools.push({
                rolls: { mode: 'fixed', min: 1, max: 1 },
                bonus: { mode: 'fixed', min: 0, max: 0 },
                entries: [], raw: {}
            });
            renderLootEdit();
            updateJson();
        });
        $('lootFolder').addEventListener('input', function () {
            $('lootWhere').textContent = '存到 ' + 战利品位置();
        });
        $('lootPools').addEventListener('click', function (event) {
            if (!isLootMode() || !lootEdit.model) {
                return;
            }
            var poolNode = event.target.closest('.loot-pool');
            if (!poolNode) {
                return;
            }
            焦点.区 = '掉落';
            var poolIndex = parseInt(poolNode.getAttribute('data-pool'), 10);
            var pool = lootEdit.model.pools[poolIndex];
            if (!pool) {
                return;
            }
            // 组里的子条目：点它 = 填物品 / 选中它；Shift+点 = 删掉这一条
            var 点到的行 = event.target.closest('.loot-row');
            var 控件 = event.target.closest(
                'input, select, label, button:not([data-action="pick"], [data-action="pick-child"])');
            var 子行 = event.target.closest('.loot-kid-line');
            if (子行 && 点到的行 && !控件) {
                var 父号 = parseInt(点到的行.getAttribute('data-entry'), 10);
                var 父条 = pool.entries[父号];
                var 子号 = parseInt(子行.getAttribute('data-child'), 10);
                var 子 = 父条 && Array.isArray(父条.children) ? 父条.children[子号] : null;
                if (子) {
                    if (要删点击(event)) {
                        父条.children.splice(子号, 1);
                        state.lootSel = { pool: poolIndex, entry: 父号,
                            child: Math.max(0, 子号 - 1) };
                        renderLootEdit();
                        updateJson();
                        $('banner').textContent = '已删掉这条子条目';
                        return;
                    }
                    var 要放 = 当前物品();
                    if (要放) {
                        换物品(子, { kind: 'minecraft:item', name: 要放 });
                        if (!state.brushMode) {
                            state.选品 = null;
                        }
                        state.lootSel = { pool: poolIndex, entry: 父号, child: 子号 };
                        renderLootEdit();
                        updateJson();
                        renderPicker();
                        renderTools();
                        $('banner').textContent = '已放入：' + displayName(要放);
                        return;
                    }
                    state.lootSel = { pool: poolIndex, entry: 父号, child: 子号 };
                    renderLootEdit();
                    $('banner').textContent = 子.name
                        ? '选中：' + displayName(子.name)
                        : '选中这一条，再点右边物品填进来';
                    return;
                }
            }
            // Shift+点某条掉落 = 只把它的物品清掉，这条（权重、数量、条件）留着
            // 想整条不要就点右边的 ×；这样清空后能直接点右边物品重新填
            if (要删点击(event) && 点到的行 && !控件) {
                var 行号 = parseInt(点到的行.getAttribute('data-entry'), 10);
                var 待清 = pool.entries[行号];
                if (待清 && String(待清.name || '').trim() && 清空物品(待清)) {
                    state.lootSel = { pool: poolIndex, entry: 行号 };
                    renderLootEdit();
                    updateJson();
                    $('banner').textContent = '已清空这条的物品';
                } else if (待清) {
                    pool.entries.splice(行号, 1);
                    state.lootSel = null;
                    renderLootEdit();
                    updateJson();
                    $('banner').textContent = '已删掉这一条';
                }
                return;
            }
            // 右边选好了物品：点哪一条掉落就填进哪一条
            if (state.选品 && 点到的行 && !控件 &&
                放置到掉落(poolIndex, parseInt(点到的行.getAttribute('data-entry'), 10))) {
                return;
            }
            // 连放模式：点某条掉落就把连放的物品填进去（和配方里点格子一个手感）
            if (state.brushMode && state.brush && 点到的行 &&
                !event.target.closest('input, select, button, label')) {
                var 目标掉落 = pool.entries[parseInt(点到的行.getAttribute('data-entry'), 10)];
                if (目标掉落 && (目标掉落.kind === 'minecraft:item' ||
                    目标掉落.kind === 'minecraft:tag' || 目标掉落.kind === 'minecraft:loot_table')) {
                    目标掉落.kind = 'minecraft:item';
                    目标掉落.name = state.brush;
                    目标掉落.raw = { type: 'minecraft:item' };
                    renderLootEdit();
                    updateJson();
                    return;
                }
            }
            // 点这一条的空白处 = 选中它：条件 / 附加 / nbt 那些细项就铺开
            if (点到的行 && !控件 && !子行) {
                state.lootSel = { pool: poolIndex,
                    entry: parseInt(点到的行.getAttribute('data-entry'), 10) };
                renderLootEdit();
                return;
            }
            var action = event.target.closest('[data-action]');
            if (!action) {
                return;
            }
            var kind = action.getAttribute('data-action');
            var rowIndex = parseInt(action.getAttribute('data-entry'), 10);
            if (kind === 'add-entry') {
                pool.entries.push({
                    kind: 'minecraft:item', name: '', weight: 1,
                    countMode: 'fixed', countMin: 1, countMax: 1, raw: {}
                });
                state.lootSel = { pool: poolIndex, entry: pool.entries.length - 1 };
            } else if (kind === 'del-pool') {
                lootEdit.model.pools.splice(poolIndex, 1);
                state.lootSel = null;
            } else if (kind === 'del-entry') {
                pool.entries.splice(rowIndex, 1);
                state.lootSel = null;
            } else if (kind === 'add-child') {
                var 父条 = pool.entries[rowIndex];
                if (!父条) {
                    return;
                }
                if (!Array.isArray(父条.children)) {
                    父条.children = [];
                }
                父条.children.push(新子条目());
                state.lootSel = { pool: poolIndex, entry: rowIndex,
                    child: 父条.children.length - 1 };
            } else if (kind === 'del-child') {
                var 父二 = pool.entries[rowIndex];
                var 子号二 = parseInt(action.getAttribute('data-child'), 10);
                if (父二 && Array.isArray(父二.children)) {
                    父二.children.splice(子号二, 1);
                }
                state.lootSel = { pool: poolIndex, entry: rowIndex,
                    child: Math.max(0, 子号二 - 1) };
            } else if (kind === 'del-fn') {
                var fnIndex = parseInt(action.getAttribute('data-fn'), 10);
                var 目标条 = 附加宿主(event);
                var 函数表 = 目标条 && 目标条.raw && 目标条.raw.functions;
                if (Array.isArray(函数表) && 函数表[fnIndex]) {
                    函数表.splice(fnIndex, 1);
                }
            } else if (kind === 'del-cond') {
                var 条件号 = parseInt(action.getAttribute('data-cond'), 10);
                var 条主 = 掉落宿主(event);
                var 条件们 = 条主 && 条主.raw && 条主.raw.conditions;
                if (Array.isArray(条件们) && 条件们[条件号]) {
                    条件们.splice(条件号, 1);
                    if (!条件们.length) {
                        delete 条主.raw.conditions;
                    }
                }
            } else if (kind === 'pick') {
                // 选中这一条，然后点右边的物品填进来（和配方里点格子一个手感）
                state.lootSel = { pool: poolIndex, entry: rowIndex };
                renderLootEdit();
                return;
            } else {
                return;
            }
            renderLootEdit();
            updateJson();
        });
        $('lootPools').addEventListener('change', function (event) {
            var 加 = event.target.getAttribute('data-add-fn');
            if (加 === null || !isLootMode() || !lootEdit.model) {
                return;
            }
            var id = event.target.value;
            var entry = 附加宿主(event);
            if (!entry || !id || !可加附加[id]) {
                event.target.value = '';
                return;
            }
            entry.raw = entry.raw || {};
            if (!Array.isArray(entry.raw.functions)) {
                entry.raw.functions = [];
            }
            entry.raw.functions.push(可加附加[id]());
            renderLootEdit();
            updateJson();
        });
        // 加一个条件：随机概率 / 被炸后还在 / 精准采集…
        $('lootPools').addEventListener('change', function (event) {
            var 加 = event.target.getAttribute('data-add-cond');
            if (加 === null || !isLootMode() || !lootEdit.model) {
                return;
            }
            var id = event.target.value;
            var entry = 掉落宿主(event);
            if (!entry || !id || !可加条件[id]) {
                event.target.value = '';
                return;
            }
            entry.raw = entry.raw && typeof entry.raw === 'object' ? entry.raw : {};
            if (!Array.isArray(entry.raw.conditions)) {
                entry.raw.conditions = [];
            }
            entry.raw.conditions.push(可加条件[id]());
            renderLootEdit();
            updateJson();
            $('banner').textContent = '加了条件：' + (条件短名[id] || id);
        });
        // 换一条掉落的类型：切成「其中一种 / 全都给 / 按顺序给」就自动给一个空子条目
        $('lootPools').addEventListener('change', function (event) {
            if (event.target.getAttribute('data-field') !== 'kind' ||
                !isLootMode() || !lootEdit.model) {
                return;
            }
            var 行 = event.target.closest('.loot-row');
            var 池节点 = event.target.closest('.loot-pool');
            var 池 = 池节点 ? parseInt(池节点.getAttribute('data-pool'), 10) : NaN;
            var 条号 = 行 ? parseInt(行.getAttribute('data-entry'), 10) : NaN;
            var 池对象 = isNaN(池) ? null : lootEdit.model.pools[池];
            var 条 = 池对象 && !isNaN(条号) ? 池对象.entries[条号] : null;
            if (!条) {
                return;
            }
            var 新类型 = event.target.value;
            条.kind = 新类型;
            if (LootCore.是组(新类型)) {
                if (!Array.isArray(条.children) || !条.children.length) {
                    条.children = [新子条目()];
                }
            }
            state.lootSel = { pool: 池, entry: 条号 };
            renderLootEdit();
            updateJson();
            $('banner').textContent = '这条改成「' + (
                { 'minecraft:item': '物品', 'minecraft:tag': '标签', 'minecraft:loot_table': '引用表',
                  'minecraft:alternatives': '其中一种', 'minecraft:group': '全都给',
                  'minecraft:sequence': '按顺序给', 'minecraft:empty': '空' }[新类型] || 新类型) + '」了';
        });
        // 战利品条目也能拖：拖到别的条目上就对调（同一池子排序、或换到别的池子）
        $('lootPools').addEventListener('dragstart', function (event) {
            var 行 = event.target.closest('.loot-row[data-entry]');
            if (!行) {
                return;
            }
            // 输入框 / 下拉 / × 按钮上别把整条拖走；物品名字那块（loot-item）可以拖，
            // 玩家自然是抓着名字往外拖
            if (event.target.closest('input, select, button:not(.loot-item)')) {
                event.preventDefault();
                return;
            }
            var 池节点 = 行.closest('.loot-pool');
            var pool = 池节点 ? parseInt(池节点.getAttribute('data-pool'), 10) : NaN;
            var entry = parseInt(行.getAttribute('data-entry'), 10);
            if (isNaN(pool) || isNaN(entry)) {
                return;
            }
            state.搬掉落 = { pool: pool, entry: entry };
            // 组里的小行：只搬这一条的物品，别把整个组拖走
            var 子行 = event.target.closest('.loot-kid-line[data-child]');
            if (子行) {
                state.搬掉落.child = parseInt(子行.getAttribute('data-child'), 10);
            }
            state.搬 = null;
            state.拖拽 = null;
            state.选品 = null;
            if (event.dataTransfer) {
                event.dataTransfer.setData('text/plain', '');
                event.dataTransfer.effectAllowed = 'move';
            }
        });
        $('lootPools').addEventListener('dragend', function () {
            var 源 = state.搬掉落;
            state.搬掉落 = null;
            if (!源) {
                return;
            }
            var pools = lootEdit.model && lootEdit.model.pools;
            var 池 = pools && pools[源.pool];
            var 条 = 池 && 池.entries[源.entry];
            if (!条) {
                return;
            }
            // 拖出去的是组里的一条：整条子条目删掉（它只是个物品壳子）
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
        });
        $('lootPools').addEventListener('input', function (event) {
            var field = event.target.getAttribute('data-field');
            if (!field || !isLootMode() || !lootEdit.model) {
                return;
            }
            if (field === 'lootNbt') {
                var nbt宿主 = 附加宿主(event);
                if (nbt宿主) {
                    写nbt(nbt宿主, event.target.value);
                    updateJson();
                }
                return;
            }
            if (field === 'condChance') {
                // 条件可能挂在某条掉落上，也可能挂在池子上
                var 条件号二 = parseInt(event.target.getAttribute('data-cond'), 10);
                var 宿主二 = 掉落宿主(event);
                var 条件们二 = 宿主二 && 宿主二.raw && 宿主二.raw.conditions;
                var 条二 = Array.isArray(条件们二) ? 条件们二[条件号二] : null;
                if (条二) {
                    条二.chance = Math.max(0, Math.min(100,
                        Number(event.target.value) || 0)) / 100;
                    updateJson();
                }
                return;
            }
            var poolNode = event.target.closest('.loot-pool');
            var pool = lootEdit.model.pools[parseInt(poolNode.getAttribute('data-pool'), 10)];
            if (!pool) {
                return;
            }
            var value = Math.max(0, parseInt(event.target.value, 10) || 0);
            var rowNode = event.target.closest('.loot-row');
            if (field === 'rollsMin') {
                pool.rolls.min = value;
                pool.rolls.mode = pool.rolls.min === pool.rolls.max ? 'fixed' : 'range';
            } else if (field === 'rollsMax') {
                pool.rolls.max = Math.max(pool.rolls.min, value);
                pool.rolls.mode = pool.rolls.min === pool.rolls.max ? 'fixed' : 'range';
            } else if (field === 'bonusMin') {
                pool.bonus.min = value;
                pool.bonus.max = value;
                pool.bonus.mode = 'fixed';
            } else if (rowNode) {
                var entry = pool.entries[parseInt(rowNode.getAttribute('data-entry'), 10)];
                if (!entry) {
                    return;
                }
                if (field === 'weight') {
                    entry.weight = Math.max(1, value);
                } else if (field === 'countMin') {
                    entry.countMin = Math.max(1, value);
                    entry.countMax = Math.max(entry.countMin, entry.countMax);
                } else if (field === 'countMax') {
                    entry.countMax = Math.max(entry.countMin, Math.max(1, value));
                } else if (field === 'kidCountMin' || field === 'kidCountMax') {
                    var 子号四 = parseInt(event.target.getAttribute('data-child'), 10);
                    var 子四 = Array.isArray(entry.children) ? entry.children[子号四] : null;
                    if (!子四) {
                        return;
                    }
                    if (field === 'kidCountMin') {
                        子四.countMin = Math.max(1, value);
                        子四.countMax = Math.max(子四.countMin, 子四.countMax);
                    } else {
                        子四.countMax = Math.max(子四.countMin, Math.max(1, value));
                    }
                } else if (field === 'fnCount') {
                    var fnIndex = parseInt(event.target.getAttribute('data-fn'), 10);
                    var 宿主 = 附加宿主(event);
                    var 函数表 = 宿主 && 宿主.raw && 宿主.raw.functions;
                    var fn = Array.isArray(函数表) ? 函数表[fnIndex] : null;
                    if (fn && fn.function === 'minecraft:looting_enchant') {
                        fn.count = { type: 'minecraft:uniform', min: 0, max: value };
                    }
                }
            }
            updateJson();
        });

        $('jsonShow').addEventListener('click', function () {
            var 开着 = !$('jsonCol').classList.contains('collapsed');
            if (!开着) {
                goEditTab();
                开json栏(true);
            } else {
                开json栏(false);
            }
        });
        开json栏(false);

        var 按住Shift = false;
        function 刷按钮字() {
            $('saveLabel').textContent = 按住Shift ? '覆盖' : '保存';
            $('resetLabel').textContent = 按住Shift ? '删除' : '清空';
        }
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Shift' && !按住Shift) {
                按住Shift = true;
                刷按钮字();
            }
        }, true);
        document.addEventListener('keyup', function (event) {
            if (event.key === 'Shift' && 按住Shift) {
                按住Shift = false;
                刷按钮字();
            }
        }, true);
        window.addEventListener('blur', function () {
            if (按住Shift) {
                按住Shift = false;
                刷按钮字();
            }
        });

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
            // 键盘回车/空格点出来的没有 pointerdown，直接做
            按钮.addEventListener('click', function (event) {
                if (event.detail === 0) {
                    做(event);
                }
            });
        }

        按住才做($('save'), function (event) { return event.shiftKey ? 1000 : 250; }, function (event) {
            保存现在(!!event.shiftKey);
        });
        按住才做($('reset'), function (event) { return event.shiftKey ? 1000 : 250; }, function (event) {
            if (event.shiftKey) {
                删除当前文件();
            } else {
                清空真做();
            }
        });

        function 清空真做() {
            var mode = state.data.mode;
            if (状态json.在编) {
                切json编辑(false);
            }
            state.raw = null;
            泛用重置();
            $('viewEdit').classList.remove('raw-mode');
            state.选中项 = null;
            进度.覆盖 = false;
            进度.已有 = false;
            关模式();
            if (isLootMode()) {
                lootEdit.model = LootCore.新建(lootTypeOfMode(state.lootMode), '');
                lootEdit.rel = '';
                lootEdit.root = '';
                state.lootSel = null;
                $('name').value = '';
                $('lootFolder').value = lootFolderOfMode(state.lootMode);
                renderAll();
                $('banner').textContent = '已清空这张战利品表';
                return;
            }
            state.data = core.createState(mode);
            state.source = null;
            state.nameAuto = true;
            renderAll();
            $('banner').textContent = '已清空这条配方';
        }

        // 点版本号手动检查更新；有新版本时下面会出现提示条
        $('ver').addEventListener('click', function () {
            if ($('ver').dataset.clickable === '1') {
                checkUpdate(true);
            }
        });
        $('updateNow').addEventListener('click', runUpdate);
        $('checkUpdate').addEventListener('click', function () {
            checkUpdate(true);
        });
        $('updateLater').addEventListener('click', function () {
            $('updateBar').hidden = true;
        });
        // 卸载：确认一次 → 按住 3 秒
        $('uninstall').addEventListener('click', 打开卸载);
        $('quitYes').addEventListener('click', 进入按住);
        $('quitNo').addEventListener('click', function () {
            停表();
            $('quitModal').hidden = true;
        });
        $('holdButton').addEventListener('pointerdown', 按住开始);
        window.addEventListener('pointerup', 按住结束);
        window.addEventListener('pointercancel', 按住结束);

        // Ctrl+C / Ctrl+V：复制选中的格子（或整格候选）、粘到选中的格子/掉落上
        document.addEventListener('keydown', function (event) {
            var 键 = String(event.key || '').toLowerCase();
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
                return;
            }
            if (键 !== 'c' && 键 !== 'v') {
                return;
            }
            // 输入框里就是普通复制粘贴；选了文字也让它走原生的
            var 活 = document.activeElement;
            if (活 && 活.closest && 活.closest('input, textarea, select')) {
                return;
            }
            var 选字 = window.getSelection ? String(window.getSelection()) : '';
            if (选字) {
                return;
            }
            // 在配方库 / 战利品库里选中了右面板某件物品：Ctrl+C 复制它，Ctrl+V 贴到编辑页
            var 预览物 = 当前预览物品();
            if (预览物) {
                event.preventDefault();
                if (键 === 'c') {
                    复制预览物品(预览物);
                } else {
                    粘贴到编辑页();
                }
                return;
            }
            var 目 = 快捷键目标();
            if (!目) {
                $('banner').textContent = 键 === 'c'
                    ? '先点一个格子或一条掉落，再 Ctrl+C'
                    : '先点要粘到的格子或掉落，再 Ctrl+V';
                return;
            }
            event.preventDefault();
            if (键 === 'c') {
                复制目(目);
            } else {
                粘贴目(目);
            }
        });

        // Esc = 关掉右键菜单 / 反查 / 取消右边选中的物品
        document.addEventListener('keydown', function (event) {
            if (event.key !== 'Escape') {
                return;
            }
            if (!$('itemMenu').hidden) {
                关闭菜单();
            }
            if (!$('libMenu').hidden) {
                关闭预览菜单();
            }
            if (!$('sniffPanel').hidden) {
                关闭嗅探();
            }
            if (状态json.在编) {
                切json编辑(false);
                updateJson();
            }
            // Esc 也把连放 / 选中 / 候选小窗一起收掉，开关不会亮着不动
            if (!$('candPop').hidden) {
                关候选();
            }
            if (state.选品 || state.brushMode) {
                关模式();
            }
        });

        // 方向键 / WASD 挪选中的那一格（还有掉落、候选、物品列表、两个库的列表）
        document.addEventListener('keydown', function (event) {
            if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
                return;
            }
            var 方向 = 方向键表[event.key] || 方向键表[String(event.key || '').toLowerCase()];
            if (!方向) {
                return;
            }
            // 打字时方向键和字母还是给输入框用；菜单开着就不动后面的东西
            var 活 = document.activeElement;
            if (活 && 活.closest && 活.closest('input, textarea, select, [contenteditable]')) {
                return;
            }
            if (!$('itemMenu').hidden || !$('libMenu').hidden || !$('gMenu').hidden) {
                return;
            }
            // 弹着「文件已存在」那种框时，方向键不该去动后面的格子
            if (document.querySelector('#modal:not([hidden]), #quitModal:not([hidden]), ' +
                    '#askModal:not([hidden])')) {
                return;
            }
            // 泛用可视化开着：方向键在猜出来的那几格之间走
            if (泛用.开 && state.raw) {
                if (挪泛用(方向)) {
                    event.preventDefault();
                }
                return;
            }
            var 区 = 当前区();
            var 管了 = false;
            if (区 === '配方库') {
                管了 = 挪库列表(方向, 'recipeList', '配方');
            } else if (区 === '战利品库') {
                管了 = 挪库列表(方向, 'lootList', '战利品');
            } else if (区 === '掉落') {
                管了 = 挪掉落(方向) || 挪选中框(方向);
            } else if (区 === '候选') {
                管了 = 挪候选(方向);
            } else {
                管了 = 挪选中框(方向);
            }
            if (管了) {
                event.preventDefault();
            }
        });

        // 提示条固定一行高，长了会被省略号截掉：把整句挂 title 上，鼠标停上去能看全
        if (window.MutationObserver) {
            var 提示条 = $('banner');
            new MutationObserver(function () {
                提示条.title = 提示条.textContent;
            }).observe(提示条, {childList: true, characterData: true, subtree: true});
        }

        ['grid', 'outputs', 'centerSlot'].forEach(function (id) {
            开拖动放置(id, 点击命中);
        });
        开拖动放置('lootPools', function (el) {
            var row = el.closest('.loot-row');
            var pool = el.closest('.loot-pool');
            if (!row || !pool) {
                return null;
            }
            var entry = parseInt(row.getAttribute('data-entry'), 10);
            var poolIndex = parseInt(pool.getAttribute('data-pool'), 10);
            if (isNaN(entry) || isNaN(poolIndex)) {
                return null;
            }
            var 落点 = { pool: poolIndex, entry: entry };
            // 落在组里的某一条上：就换这一条的物品
            var kid = el.closest('.loot-kid-line[data-child]');
            if (kid) {
                落点.child = parseInt(kid.getAttribute('data-child'), 10);
            }
            return 落点;
        });

        // 槽位里的东西也能拖：拖到别的格子就是换位置（目标有东西就对调）
        function 记下搬运(event) {
            var 命中 = 点击命中(event.target);
            if (!命中 || !cellFilled(命中.kind, 命中.index)) {
                return;
            }
            state.搬 = { kind: 命中.kind, index: 命中.index, 区: 编辑栏框() };
            state.拖拽 = null;
            state.选品 = null;
            if (event.dataTransfer) {
                event.dataTransfer.setData('text/plain', '');
                event.dataTransfer.effectAllowed = 'move';
            }
        }
        ['grid', 'outputs', 'centerSlot'].forEach(function (id) {
            var node = $(id);
            if (!node) {
                return;
            }
            node.addEventListener('dragstart', 记下搬运);
            node.addEventListener('dragend', function (event) {
                var 源 = state.搬;
                state.搬 = null;
                if (!源 || !cellFilled(源.kind, 源.index)) {
                    return;
                }
                // 修理台只有一格目标，拖出去也没地方放，别让它"拖一下就没"
                if (core.layoutOf(state.data.mode) === 'repair' && 源.kind === 'cell') {
                    $('banner').textContent = '修理台的目标只有一格，拖不动';
                    return;
                }
                // 只在"真的拖出编辑区"时才算丢弃。鼠标还在编辑栏里（格子缝、留白、别的小面板）
                // 或者中途按了 Esc（坐标是 0,0）= 当成没挪动，东西留着
                if (!落在外面(event, 源.区)) {
                    $('banner').textContent = '没挪出去，东西还在';
                    return;
                }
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
            });
        });
    }

    // ==================== 战利品表 ====================

    // 类型下拉里能选到的战利品表类型；folder 是新建时的默认子目录
    var LOOT_TYPES = {
        'loot:archaeology': { label: '战利品 · 考古',
            type: 'minecraft:archaeology', folder: 'archaeology' },
        'loot:block': { label: '战利品 · 方块', type: 'minecraft:block', folder: 'blocks' },
        'loot:chest': { label: '战利品 · 箱子', type: 'minecraft:chest', folder: 'chests' },
        'loot:entity': { label: '战利品 · 实体', type: 'minecraft:entity', folder: 'entities' },
        'loot:fishing': { label: '战利品 · 钓鱼', type: 'minecraft:fishing',
            folder: 'gameplay/fishing' },
        'loot:barter': { label: '战利品 · 交易', type: 'minecraft:barter',
            folder: 'gameplay' },
        'loot:gift': { label: '战利品 · 馈赠', type: 'minecraft:gift',
            folder: 'gameplay' },
        'loot:generic': { label: '战利品 · 通用', type: 'minecraft:generic', folder: '' }
    };

    function isLootMode(mode) {
        if (mode) {
            return String(mode).indexOf('loot:') === 0;
        }
        return !!state.lootActive;
    }

    var loot = { list: [], query: '', loaded: false, hideSelfDrops: true,
        kind: 'all', 收起: {} };

    // 原版分组按这个顺序排；不认识的类型接在后面
    var 组顺序 = ['考古', '箱子', '实体', '方块', '钓鱼', '交易', '馈赠', '通用'];

    function lootKindOf(type) {
        var text = String(type || '');
        var index = text.indexOf(':');
        return index >= 0 ? text.slice(index + 1) : text;
    }

    // 交易类：猪灵以物易物（barter）、村民/猫的馈赠（gift），
    // 1.21 起村民交易也会变成数据包里的表，id 里带 trade 的一起算进来
    function 是交易表(row) {
        var type = lootKindOf(row.type);
        if (type === 'barter' || type === 'gift' || type === 'villager_trade') {
            return true;
        }
        return /(^|\/)(trade|trades|barter|bartering|gift|gifts)(\/|$)/.test(String(row.id || ''));
    }

    // 列表右边那个小标签用中文，别直接甩个 barter 出来
    var 类型中文 = {
        archaeology: '考古', block: '方块', chest: '箱子', entity: '实体',
        fishing: '钓鱼', barter: '交易', gift: '馈赠', generic: '通用',
        villager_trade: '交易'
    };

    function 类型标签(row) {
        var kind = lootKindOf(row.type);
        return 类型中文[kind] || (是交易表(row) ? '交易' : kind);
    }

    function loadLoot(refresh) {
        $('lootList').innerHTML = '<div class="more">正在读战利品表…</div>';
        return getJson('/api/recipes?kind=loot' + (refresh ? '&refresh=1' : '')).then(function (data) {
            loot.list = data.recipes || [];
            loot.loaded = true;
            renderLootList();
        }).catch(function (error) {
            $('lootList').innerHTML = '<div class="more">读不出来：' + esc(error.message) + '</div>';
        });
    }

    // 删文件 / 加摘工作区 / 重新扫描之后，两个库都重新拿一遍，不然列表还是旧的
    function 刷新两个库() {
        return Promise.all([loadRecipes(false), loadLoot(false)]).then(function () {
            renderRecipeList();
            renderLootList();
        });
    }

    // 筛选片：和配方库一样，选中哪片就看哪一类
    function 片名(kind) {
        if (kind === 'all') {
            return '全部';
        }
        if (kind === 'project') {
            return '工作区';
        }
        if (kind === 'vanilla') {
            return '原版';
        }
        return kind;
    }

    function renderLootChips() {
        var 有 = {};
        loot.list.forEach(function (row) {
            var 名 = 类型标签(row);
            有[名] = (有[名] || 0) + 1;
        });
        var chips = ['all', 'project', 'vanilla'];
        $('lchips').innerHTML = chips.map(function (kind) {
            var 数 = kind === 'all' ? loot.list.length
                : kind === 'project' ? loot.list.filter(function (row) { return row.src === 'project'; }).length
                : kind === 'vanilla' ? loot.list.filter(function (row) { return row.src !== 'project'; }).length
                : 有[kind] || 0;
            return '<button data-kind="' + esc(kind) + '"' +
                (loot.kind === kind ? ' class="on"' : '') +
                ' title="' + esc(片名(kind)) + '：' + 数 + ' 张">' +
                esc(片名(kind)) + '</button>';
        }).join('');
    }

    // 方块掉自己：1 个池子、1 条掉落、掉的物品就是方块自己（木头掉木头那种），
    // 这种表没什么可看的，默认不列出来。
    // 只认 blocks/… 这类“方块自己的表”：别的表哪怕碰巧只掉一件同名物品，也不算
    function 是自掉表(row) {
        if (row.pools !== 1 || row.entries !== 1 || !row.result_item) {
            return false;
        }
        var 表 = String(row.id || '').replace(/^[^:]+:/, '');
        if (表.indexOf('blocks/') !== 0) {
            return false;
        }
        var 物 = String(row.result_item).replace(/^[^:]+:/, '');
        return 物 === 表.slice('blocks/'.length);
    }

    // 列表行拿哪个物品当图标 / 反查目标：普通表用 result_item，组表退回 icon_item
    function 行物品(行) {
        if (!行) {
            return '';
        }
        return 行.result_item || 行.icon_item || '';
    }

    // 列表里的一行战利品表
    function 行html(row) {
        var 图标物 = 行物品(row);
        var icon = 图标物 && iconUrl(lookup(图标物))
            ? '<img class="rico" src="' + esc(iconUrl(lookup(图标物))) + '" alt="">'
            : '<span class="rico tagmark">◇</span>';
        var 交易 = 是交易表(row);
        return '<div class="recipe-row' + (交易 ? ' trade' : '') +
            '" data-id="' + esc(row.id) +
            '" data-src="' + esc(row.src) + '" data-rel="' + esc(row.rel || '') +
            '" data-root="' + esc(row.root || '') + '">' + icon +
            '<span class="rname">' + esc(row.id) + '</span>' +
            '<span class="rres">' + esc(row.result || '') + '</span>' +
            '<span class="rtag' + (交易 ? ' trade' : '') + '">' + esc(类型标签(row)) +
            '</span></div>';
    }

    // 战利品表按类型分堆（考古 / 箱子 / 方块 …），顺序照 组顺序 走，不认识的接后面
    function 分类型堆(rows) {
        var 组 = {};
        rows.forEach(function (row) {
            var 名 = 类型标签(row);
            if (!组[名]) {
                组[名] = [];
            }
            组[名].push(row);
        });
        var 出 = [];
        组顺序.forEach(function (名) {
            if (组[名]) {
                出.push({ 名: 名, 行: 组[名] });
                delete 组[名];
            }
        });
        Object.keys(组).sort().forEach(function (名) {
            出.push({ 名: 名, 行: 组[名] });
        });
        return 出;
    }

    // 一个能折叠的表头。层 = '块'（全部 / 原版 / 工作区）/ '模组' / '类型'
    var 组头样式 = { '块': 'top', '模组': 'mod', '类型': 'sub' };

    function 组头(key, 名, 数量, 层, 收, 单位) {
        var cls = 'loot-group ' + (组头样式[层] || 'sub') + (收 ? ' closed' : ' open');
        return '<div class="' + cls + '" data-group="' + esc(key) + '" data-layer="' + 层 +
            '" data-depth="' + (String(key).split('/').length - 1) +
            '" title="点一下' + (收 ? '展开' : '收起') + '">' +
            '<span class="arrow">' + (收 ? '▸' : '▾') + '</span>' +
            '<span class="gname">' + esc(名) + '</span>' +
            '<span class="num">' + 数量 + ' ' + (单位 || '张') + '</span></div>';
    }

    // 战利品库的表头默认展开：点了才收起来，点过就按玩家点的记
    // 战利品库的分组也默认收着：搜东西时全展开，玩家点过就按点过的记
    function 库收着(店, 键) {
        if (loot.query.trim()) {
            return false;
        }
        if (Object.prototype.hasOwnProperty.call(店.收起, 键)) {
            return !!店.收起[键];
        }
        return true;
    }

    function renderLootList() {
        renderLootChips();
        var text = loot.query.trim().toLowerCase();
        var 藏了 = 0;
        var list = loot.list.filter(function (row) {
            if (text &&
                row.id.toLowerCase().indexOf(text) < 0 &&
                (row.result || '').toLowerCase().indexOf(text) < 0 &&
                (row.result_item || '').toLowerCase().indexOf(text) < 0) {
                return false;
            }
            if (loot.hideSelfDrops && 是自掉表(row)) {
                藏了++;
                return false;
            }
            return true;
        });
        // 筛选片再筛一道：从全量里筛，数量不会跟着下面 800 条的上限乱变
        var 本类 = list.filter(function (row) {
            if (loot.kind === 'all') {
                return true;
            }
            if (loot.kind === 'project') {
                return row.src === 'project';
            }
            if (loot.kind === 'vanilla') {
                return row.src !== 'project';
            }
            return 类型标签(row) === loot.kind;
        });
        var 上限 = 800;
        var 已画 = 0;

        function 行们(rows) {
            var 剩 = Math.max(0, 上限 - 已画);
            var 显示 = rows.slice(0, 剩);
            已画 += 显示.length;
            return '<div class="loot-rows inside">' + 显示.map(行html).join('') +
                (rows.length > 显示.length
                    ? '<div class="more">还有 ' + (rows.length - 显示.length) + ' 条，输点字缩小范围</div>'
                    : '') + '</div>';
        }

        function 一堆(前缀, 堆) {
            var html = '';
            堆.forEach(function (组) {
                var 键 = 前缀 + '/' + 组.名;
                var 收起 = 库收着(loot, 键);
                html += 组头(键, 组.名, 组.行.length, '类型', 收起);
                if (!收起) {
                    html += 行们(组.行);
                }
            });
            return html;
        }

        var html = '';
        if (!本类.length) {
            html = '<div class="more">这一类里没有战利品表</div>';
        } else if (loot.kind === 'vanilla') {
            html = 一堆('原版', 分类型堆(本类));
        } else if (loot.kind === 'project') {
            // 工作区：先按模组分，模组里再按类型分
            分模组堆(本类).forEach(function (模) {
                var 键 = '工作区/' + 模.ns;
                var 收起 = 库收着(loot, 键);
                html += 组头(键, 模.名, 模.行.length, '模组', 收起);
                if (收起) {
                    return;
                }
                html += 一堆(键, 分类型堆(模.行));
            });
        } else {
            html = 行们(本类);
        }
        if (藏了) {
            html += '<div class="more">已藏起 ' + 藏了 + ' 张方块自掉的表（上面那个开关可以放出来）</div>';
        }
        $('lootList').innerHTML = html;
    }

    // 编辑页签里正在编的战利品表：{ model, rel, root, src, ns, name }
    var lootEdit = { model: null, rel: '', root: '', src: '', ns: 'cuihom', name: '' };

    function lootTypeOfMode(mode) {
        var def = LOOT_TYPES[mode];
        return def ? def.type : 'minecraft:chest';
    }

    function lootFolderOfMode(mode) {
        var def = LOOT_TYPES[mode];
        return def ? def.folder : '';
    }

    function openLootPreview(row) {
        预览开编('loot', false);
        var url = '/api/recipe?kind=loot&src=' + encodeURIComponent(row.src) +
            '&rel=' + encodeURIComponent(row.rel || '') +
            '&root=' + encodeURIComponent(row.root || '');
        $('lootTitle').textContent = row.id;
        $('lootMeta').textContent = '正在读…';
        return getJson(url).then(function (detail) {
            state.lootPreview = {
                row: row, detail: detail,
                model: LootCore.解析(detail.json || {})
            };
            var 交易 = 是交易表(row);
            var 用途 = 表用途[state.lootPreview.model.type] || '';
            var 只读话 = detail.readonly
                ? (detail.src === 'vanilla' ? ' · 原版只读，载入后保存会写进工作区'
                    : ' · jar 里的只读，载入后保存会写进工作区')
                : '';
            $('lootMeta').textContent = (交易 ? 类型标签(row) + ' · ' : '') +
                (用途 ? '用在：' + 用途 + ' · ' : '') +
                (state.lootPreview.model.type || '?') + 只读话;
            $('lootPreview').innerHTML = lootPreviewHtml(state.lootPreview.model,
                交易 ? 类型标签(row) : '');
            // 方块 / 实体表：光看 blocks/attached_melon_stem 这个 id，玩家猜不到是谁掉的东西
            var 表种类 = state.lootPreview.model.type;
            if (表种类 === 'minecraft:block' || 表种类 === 'minecraft:entity') {
                var 是方块 = 表种类 === 'minecraft:block';
                查方块名(row.id, function (名) {
                    if (!名 || !state.lootPreview || state.lootPreview.row !== row) {
                        return;
                    }
                    $('lootPreview').insertAdjacentHTML('afterbegin',
                        '<div class="loot-src">这是' + (是方块 ? '方块「' : '实体「') + esc(名) + '」' +
                        (是方块 ? '被打掉时' : '被击杀时') + '的掉落表，下面写的是它会掉什么</div>');
                });
            }
            $('lootJson').textContent = JSON.stringify(detail.json || {}, null, 2);
            $('lootPath').textContent = detail.rel || '';
            $('loadLoot').disabled = false;
            $('copyLoot').disabled = false;
            $('lootEdit').disabled = false;
            $('lootSaveAs').disabled = false;
        }).catch(function (error) {
            $('lootMeta').textContent = '读不出来：' + error.message;
            $('lootPreview').innerHTML = '';
        });
    }

    // 这张表“什么时候会用上”，比光看 minecraft:block 好懂
    var 表用途 = {
        'minecraft:block': '方块被打掉时',
        'minecraft:chest': '箱子/容器第一次被打开时',
        'minecraft:entity': '实体被击杀时',
        'minecraft:fishing': '钓鱼时',
        'minecraft:archaeology': '刷可疑的沙子/沙砾时',
        'minecraft:gift': '村民、猫送礼时',
        'minecraft:barter': '和猪灵换东西时',
        'minecraft:advancement_reward': '完成进度时给的奖励',
        'minecraft:command': '用指令拿东西时（/loot）',
        'minecraft:empty': '空表，还没填东西',
        'minecraft:generic': '用指令或别的表调用时'
    };

    // 掷几次：池子的 rolls / bonus_rolls，可以是固定数也可以是区间
    function 次数(box, 空) {
        if (!box) {
            return 空 || '1';
        }
        return box.min === box.max ? String(box.min) : box.min + '~' + box.max;
    }

    // 数字或区间写成 "1" / "1~3" / "20%" 这样
    function 数值(value, 单位) {
        var 尾 = 单位 || '';
        if (typeof value === 'number') {
            return value + 尾;
        }
        if (value && typeof value === 'object') {
            if (value.type === 'minecraft:uniform' || ('min' in value && 'max' in value)) {
                return (value.min) + '~' + (value.max) + 尾;
            }
            if (value.type === 'minecraft:constant') {
                return value.value + 尾;
            }
            if (typeof value.type === 'string') {
                return value.type.replace('minecraft:', '').replace(/_/g, ' ') + 尾;
            }
        }
        if (value === undefined || value === null) {
            return '?' + 尾;
        }
        return String(value) + 尾;
    }

    function 百分比(value) {
        if (typeof value !== 'number') {
            return '?%';
        }
        var pct = value * 100;
        return (Math.abs(pct - Math.round(pct)) < 0.05 ? String(Math.round(pct)) : pct.toFixed(1)) + '%';
    }

    // 方块表要知道"这是哪个方块被打掉时掉的"：id 里的 blocks/xxx 就是方块 id
    function 查方块名(表id, 回调) {
        var 表 = String(表id || '');
        var 冒号 = 表.indexOf(':');
        var ns = 冒号 >= 0 ? 表.slice(0, 冒号) : 'minecraft';
        var path = (冒号 >= 0 ? 表.slice(冒号 + 1) : 表).replace(/^blocks\//, '');
        getJson('/api/name?id=' + encodeURIComponent(ns + ':' + path)).then(function (数据) {
            回调((数据 && 数据.name) || '');
        }).catch(function () {
            回调('');
        });
    }

    // 掉落附加函数说成人话；认不出来的就把 id 写出来（去掉 minecraft:）
    var 函数说法 = {
        'minecraft:set_count': function (fn) {
            return (fn.add ? '在对数量上再加 ' : '数量 ') + 数值(fn.count);
        },
        'minecraft:set_damage': function (fn) {
            return '设置耐久 ' + 百分比(fn.damage) + (fn.add ? '（叠加）' : '');
        },
        'minecraft:set_nbt': function () { return '写入 NBT'; },
        'minecraft:set_name': function () { return '改名字'; },
        'minecraft:set_lore': function () { return '加说明文字'; },
        'minecraft:set_attributes': function () { return '改属性'; },
        'minecraft:set_enchantments': function () { return '固定附魔'; },
        'minecraft:enchant_randomly': function (fn) {
            return '随机附魔' + (Array.isArray(fn.enchantments) ? '（' + fn.enchantments.length + ' 种候选）' : '');
        },
        'minecraft:enchant_with_levels': function (fn) {
            return '按 ' + 数值(fn.levels) + ' 级附魔';
        },
        'minecraft:apply_bonus': function (fn) {
            var 基数 = fn.parameters && fn.parameters.extra;
            return '幸运加成（' + String(fn.formula || '').replace('minecraft:', '') +
                (typeof 基数 === 'number' ? '，基数 ' + 基数 : '') + '）';
        },
        'minecraft:looting_enchant': function (fn) {
            return '抢夺每级多 ' + 数值(fn.count) + ' 个';
        },
        'minecraft:furnace_smelt': function () { return '熔炼一遍再掉（生肉→熟肉、马铃薯→烤马铃薯）'; },
        'minecraft:explosion_decay': function () { return '被爆炸会衰减'; },
        'minecraft:limit_count': function (fn) {
            return '数量上限 ' + 数值(fn.limit && fn.limit.max !== undefined ? fn.limit.max : fn.limit);
        },
        'minecraft:set_stew_effect': function () { return '设置迷之炖菜效果'; },
        'minecraft:set_potion': function () { return '设置药水类型'; },
        'minecraft:set_instrument': function () { return '设置乐器'; },
        'minecraft:set_loot_table': function () { return '指向另一张战利品表'; },
        'minecraft:copy_name': function () { return '抄来源的名字'; },
        'minecraft:copy_nbt': function () { return '抄来源的 NBT'; },
        'minecraft:set_contents': function () { return '装进容器里'; },
        'minecraft:set_banner_pattern': function () { return '设置旗帜图案'; },
        'minecraft:set_fireworks': function () { return '设置烟花'; },
        'minecraft:set_firework_explosion': function () { return '设置烟花爆炸'; },
        'minecraft:set_book_cover': function () { return '设置成书封面'; },
        'minecraft:set_written_book_pages': function () { return '写成书页'; },
        'minecraft:set_custom_model_data': function () { return '自定义模型数据'; },
        'minecraft:reference': function (fn) { return '引用别的函数 ' + (fn.name || ''); }
    };

    var 条件说法 = {
        'minecraft:survives_explosion': function () { return '被炸后还在'; },
        'minecraft:match_tool': function (cond) {
            var 附魔们 = cond.predicate && cond.predicate.enchantments;
            if (Array.isArray(附魔们)) {
                for (var i = 0; i < 附魔们.length; i++) {
                    var 附 = 附魔们[i] || {};
                    if (String(附.enchantment || '') === 'minecraft:silk_touch') {
                        return '工具要带精准采集';
                    }
                }
            }
            return '手上工具要匹配';
        },
        'minecraft:random_chance': function (cond) { return '随机 ' + 百分比(cond.chance) + ' 才掉'; },
        'minecraft:random_chance_with_looting': function (cond) {
            var 每级 = cond.looting_multiplier ? Math.round(cond.looting_multiplier * 100) + '%' : '';
            return '随机 ' + 百分比(cond.chance) + (每级 ? '（掠夺每级 +' + 每级 + '）' : '（掠夺会加）');
        },
        'minecraft:killed_by_player': function () { return '玩家击杀'; },
        'minecraft:entity_properties': function (cond) {
            var pred = cond.predicate || {};
            var bits = [];
            if (pred.flags) {
                if (pred.flags.is_on_fire) {
                    bits.push('尸体着火');
                }
                if (pred.flags.is_baby) {
                    bits.push('幼年');
                }
            }
            if (pred.type) {
                bits.push(String(pred.type).replace('minecraft:', ''));
            }
            return '实体要满足' + (bits.length ? '：' + bits.join('、') : '');
        },
        'minecraft:block_state_property': function (cond) {
            return '方块状态 ' + String(cond.properties ? JSON.stringify(cond.properties) : '');
        },
        'minecraft:table_bonus': function () { return '按附魔等级查表'; },
        'minecraft:value_check': function () { return '数值判定'; },
        'minecraft:weather_check': function (cond) {
            return '天气：' + (cond.raining ? '下雨' : (cond.thundering ? '打雷' : '晴'));
        },
        'minecraft:location_check': function () { return '位置要满足'; },
        'minecraft:time_check': function () { return '时间要满足'; },
        'minecraft:inverted': function () { return '条件反过来'; },
        'minecraft:alternative': function () { return '任一条件满足'; },
        'minecraft:damage_source_properties': function () { return '伤害来源要满足'; },
        'minecraft:reference': function (cond) { return '引用条件 ' + (cond.name || ''); },
        'minecraft:tool_check': function () { return '工具要满足'; }
    };

    function 说明条(list, 说法表) {
        var out = [];
        (list || []).forEach(function (one) {
            if (!one || typeof one !== 'object') {
                return;
            }
            var id = String(one.function || one.condition || '');
            if (!id) {
                return;
            }
            var 说 = 说法表[id];
            var 文 = 说 ? 说(one) : id.replace('minecraft:', '');
            // 函数自己也可能挂条件（比如“只有尸体着火才烧熟”），跟在括号里
            var 自身条件 = 说明条(one.conditions, 条件说法);
            if (自身条件.length) {
                文 += '（' + 自身条件.join('、') + '）';
            }
            if (out.indexOf(文) < 0) {
                out.push(文);
            }
        });
        return out;
    }

    // 条件里是不是要求精准采集（丝绸之触）：原版矿石表靠它决定掉方块还是掉碎片
    function 要精准采集(raw) {
        var 条件们 = raw && Array.isArray(raw.conditions) ? raw.conditions : [];
        for (var i = 0; i < 条件们.length; i++) {
            var 条 = 条件们[i] || {};
            if (条.condition !== 'minecraft:match_tool') {
                continue;
            }
            var 附魔们 = 条.predicate && 条.predicate.enchantments;
            if (!Array.isArray(附魔们)) {
                continue;
            }
            for (var j = 0; j < 附魔们.length; j++) {
                var 附 = 附魔们[j] || {};
                if (String(附.enchantment || '') === 'minecraft:silk_touch') {
                    return true;
                }
            }
        }
        return false;
    }

    // 这条自己带的随机概率（random_chance）；没有就返回 null
    function 随机机率(raw) {
        var 条件们 = raw && Array.isArray(raw.conditions) ? raw.conditions : [];
        for (var i = 0; i < 条件们.length; i++) {
            var 条 = 条件们[i] || {};
            if (条.condition === 'minecraft:random_chance' && typeof 条.chance === 'number') {
                return 条.chance;
            }
        }
        return null;
    }

    function 概率字(pct) {
        return (pct === Math.round(pct) ? String(pct) : pct.toFixed(1)) + '%';
    }

    // 一条掉落画成一行：图标 + 名字 + 数量 + 概率；alternatives/group 里的还往下展开。
    // 父类 = 它在哪种组里：alternatives 是按顺序取第一个满足条件的，不给权重百分比
    function 掉落行(entry, total, depth, 父类) {
        var raw = entry.raw || {};
        var kind = entry.kind || 'minecraft:item';
        var 分组 = kind === 'minecraft:alternatives' || kind === 'minecraft:group' ||
            kind === 'minecraft:sequence';
        var icon = '<span class="row-icons"><i><span class="tagmark">?</span></i></span>';
        var name = kind;
        if (kind === 'minecraft:item') {
            icon = '<span class="row-icons"><i>' + iconMark(entry.name) + '</i></span>';
            name = displayName(entry.name);
        } else if (kind === 'minecraft:tag') {
            icon = '<span class="row-icons"><i>' + iconMark('#' + entry.name) + '</i></span>';
            name = displayName('#' + entry.name);
        } else if (kind === 'minecraft:loot_table') {
            icon = '<span class="row-icons"><i><span class="tagmark">表</span></i></span>';
            name = entry.name;
        } else if (kind === 'minecraft:empty') {
            icon = '';
            name = '空（这条什么都不掉）';
        } else if (kind === 'minecraft:alternatives') {
            icon = '';
            name = '其中一种（按顺序取第一个条件满足的）';
        } else if (kind === 'minecraft:group') {
            icon = '';
            name = '全都给';
        } else if (kind === 'minecraft:sequence') {
            icon = '';
            name = '按顺序给';
        }
        var 条件们 = 说明条(raw.conditions, 条件说法);
        var 精准 = 要精准采集(raw);
        if (精准) {
            name += '（方块本身）';
        }
        var 数量 = 次数({ min: entry.countMin, max: entry.countMax }, '1');
        var bits = [];
        if (数量 !== '1') {
            bits.push('×' + 数量);
        }
        // 概率那一列：组里的子条目不是按权重抽的，别摆一个假百分比出来
        var 概率html = '';
        if (父类 === 'minecraft:alternatives') {
            var 徽 = 精准 ? '精准采集' : (条件们.length ? '条件' : '兜底');
            var 提示 = 精准 ? '手上工具带精准采集（丝绸之触）时才掉这一条，否则往下轮到碎片'
                : 条件们.length ? '按顺序一条条判条件，满足才轮到它' : '前面几条都不满足时用它';
            概率html = '<span class="loot-pct pct-gate" title="' + esc(提示) + '">' +
                徽 + '</span>';
        } else if (父类) {
            概率html = '';   // 全都给 / 按顺序给里的条目，没有“概率”这回事
        } else if (分组) {
            概率html = '<span class="loot-pct pct-gate" title="这条不是按权重抽的">里面 ' +
                ((raw.children || []).length) + ' 条</span>';
        } else {
            var pct = total > 0 ? (entry.weight || 1) / total * 100 : 0;
            var 机率 = 随机机率(raw);
            if (机率 !== null) {
                var 实际 = 概率字(pct * 机率);
                概率html = '<span class="loot-pct" title="权重占 ' + 概率字(pct) +
                    '，再掷一次 ' + 百分比(机率) + ' 的随机条件，实际约 ' + 实际 + '">' +
                    概率字(pct) + '<em> → ' + 实际 + '</em></span>';
            } else {
                概率html = '<span class="loot-pct">' + 概率字(pct) + '</span>';
            }
        }
        var 条目物品 = '';
        if ((kind === 'minecraft:item' || kind === 'minecraft:tag') && entry.name) {
            条目物品 = kind === 'minecraft:tag' ? '#' + entry.name : entry.name;
        }
        var html = '<div class="loot-row" data-depth="' + (depth || 0) + '"' +
            (条目物品 ? ' data-item="' + esc(条目物品) + '"' : '') + '>' + icon +
            '<span class="loot-name">' + esc(name) + '</span>' +
            (bits.length ? '<span class="loot-bits">' + esc(bits.join(' · ')) + '</span>' : '') +
            概率html + '</div>';
        // 条件和附加函数说成人话，写在下一行小字里
        var 附加们 = 说明条(raw.functions, 函数说法).filter(function (文) {
            return 文.indexOf('数量 ') !== 0 && 文.indexOf('在对数量上') !== 0;
        });
        if (条件们.length || 附加们.length) {
            var 细节 = [];
            if (条件们.length) {
                细节.push('条件：' + 条件们.join('、'));
            }
            if (附加们.length) {
                细节.push('附加：' + 附加们.join('、'));
            }
            html += '<div class="loot-detail" data-depth="' + (depth || 0) + '">' +
                esc(细节.join('　')) + '</div>';
        }
        var children = Array.isArray(raw.children) ? raw.children : [];
        if (children.length) {
            var kids = children.map(function (child) { return LootCore.解析条目(child); });
            var kidTotal = kids.reduce(function (sum, kid) {
                return sum + Math.max(1, kid.weight || 1);
            }, 0);
            kids.forEach(function (kid) {
                html += 掉落行(kid, kidTotal, (depth || 0) + 1, kind);
            });
        }
        return html;
    }

    function lootPreviewHtml(model, label) {
        var pools = model.pools || [];
        if (!pools.length) {
            return '<div class="hint">这张表没有池子，所以什么都不掉。原版里有些表本来就这样' +
                '（比如蜜蜂的掉落表，它不掉东西，只带一个随机序列）；想让它掉东西，' +
                '点下面的「载入编辑器」，再加一个池子就行。</div>';
        }
        var html = '';
        pools.forEach(function (pool, index) {
            var extra = pool.bonus && (pool.bonus.min || pool.bonus.max)
                ? '（+ 额外 ' + 次数(pool.bonus) + '）' : '';
            html += '<div class="loot-pool' + (label ? ' trade' : '') + '"><div class="pv-title">' +
                (label ? label : '') + '池 ' + (index + 1) +
                ' · 掷 ' + 次数(pool.rolls) + ' 次' + extra + '</div>';
            // 池子自己也可能挂条件（比如“玩家击杀 + 2.5% 概率才抽”）
            var 池条件 = 说明条(pool.raw && pool.raw.conditions, 条件说法);
            if (池条件.length) {
                html += '<div class="loot-detail">池条件：' + esc(池条件.join('、')) +
                    (pool.bonus && (pool.bonus.min || pool.bonus.max) ? '' : '') + '</div>';
            }
            var total = pool.entries.reduce(function (sum, entry) {
                return sum + Math.max(1, entry.weight || 1);
            }, 0);
            if (!pool.entries.length) {
                html += '<div class="hint">这个池子是空的</div>';
            }
            pool.entries.forEach(function (entry) {
                html += 掉落行(entry, total, 0);
            });
            html += '</div>';
        });
        return html;
    }

    // 把左边选中的战利品表搬到编辑页签
    function 装入战利品(model, detail, row) {
        var info = 拆战利品路径(detail.rel || row.rel || '');
        // 原版表载入后当新建处理：写到工作区，别想着改原版 jar
        if (状态json.在编) {
            切json编辑(false);
        }
        state.选品 = null;
        state.brush = null;
        state.brushMode = false;
        lootEdit.model = model;
        lootEdit.rel = detail.src === 'project' ? (detail.rel || '') : '';
        lootEdit.root = row.root || '';
        lootEdit.src = detail.src || row.src;
        lootEdit.ns = lootEdit.rel ? info.ns : 'cuihom';
        lootEdit.name = info.name || 'loot_table';
        $('lootFolder').value = info.folder || '';
        var mode = 模式从类型(model.type);
        state.lootActive = true;
        state.lootMode = mode;
        state.lootSel = null;
        焦点.区 = '掉落';
        $('name').value = lootEdit.name;
        $('name').dataset.loot = '1';
        goEditTab();
        renderModeSelect();
        renderAll();
    }

    // 每次都重新读一遍文件再装进编辑器：同一张表再载入一次就等于把改动丢掉
    function loadLootIntoEditor() {
        var ready = state.lootPreview;
        if (!ready) {
            return;
        }
        var src = ready.detail.src || ready.row.src;
        var rel = ready.detail.rel || ready.row.rel || '';
        var url = '/api/recipe?kind=loot&src=' + encodeURIComponent(src) +
            '&rel=' + encodeURIComponent(rel) + '&root=' + encodeURIComponent(ready.row.root || '');
        getJson(url).then(function (detail) {
            装入战利品(LootCore.解析(detail.json || {}), detail, ready.row);
        }).catch(function (error) {
            $('banner').textContent = '没读回文件，先用预览里那份：' + error.message;
            装入战利品(ready.model, ready.detail, ready.row);
        });
    }

    function 模式从类型(type) {
        var want = String(type || '');
        var keys = Object.keys(LOOT_TYPES);
        for (var i = 0; i < keys.length; i++) {
            if (LOOT_TYPES[keys[i]].type === want) {
                return keys[i];
            }
        }
        return 'loot:generic';
    }

    function 拆战利品路径(rel) {
        var parts = String(rel || '').split('/');
        var ns = 'minecraft';
        var folder = '';
        var name = '';
        var index = -1;
        var start = 0;
        if (parts[0] === 'data' && parts.length > 1) {
            ns = parts[1];
            start = 2;
        } else if (parts.length > 1) {
            ns = parts[0];
            start = 1;
        }
        for (var i = start; i < parts.length; i++) {
            if (parts[i] === 'loot_tables') {
                index = i;
            }
        }
        if (index >= 0) {
            var rest = parts.slice(index + 1);
            name = rest.pop() || '';
            folder = rest.join('/');
        }
        if (name.indexOf('.json') > 0) {
            name = name.slice(0, -5);
        }
        return { ns: ns, folder: folder, name: name };
    }

    // 切到战利品表类型时，模型还没有就按类型新建一个空的
    function 准备战利品模型(mode) {
        var type = lootTypeOfMode(mode);
        if (!lootEdit.model || lootEdit.model.type !== type) {
            lootEdit.model = LootCore.新建(type, '');
            lootEdit.rel = '';
            lootEdit.root = '';
            lootEdit.ns = 'cuihom';
            if (!$('lootFolder').value) {
                $('lootFolder').value = lootFolderOfMode(mode);
            }
        }
        return lootEdit.model;
    }

    function renderLootEdit() {
        var model = lootEdit.model;
        var pools = $('lootPools');
        if (!model) {
            pools.innerHTML = '<div class="hint">点「加池子」开始</div>';
            $('lootWhere').textContent = '';
            return;
        }
        $('lootWhere').textContent = '存到 ' + 战利品位置();
        if (!model.pools.length) {
            pools.innerHTML = '<div class="hint">这张表还没有池子，点上面的「加池子」。' +
                '考古表一般只有一个池子，抽屉里的东西一条一条排在池子里。</div>';
            return;
        }
        pools.innerHTML = model.pools.map(function (pool, index) {
            var 总权重 = (pool.entries || []).reduce(function (sum, entry) {
                return sum + Math.max(1, entry.weight || 1);
            }, 0);
            var rows = pool.entries.map(function (entry, j) {
                return 战利品行(entry, index, j, 总权重);
            }).join('');
            return '<div class="loot-pool" data-pool="' + index + '">' +
                '<div class="loot-pool-head"><b>池 ' + (index + 1) + '</b>' +
                '<label>抽取 <input type="number" step="1" data-field="rollsMin" value="' +
                pool.rolls.min + '"></label>' +
                '<label class="x">~ <input type="number" step="1" data-field="rollsMax" value="' +
                pool.rolls.max + '"></label>' +
                '<label>额外 <input type="number" step="1" data-field="bonusMin" value="' +
                pool.bonus.min + '"></label>' +
                '<span class="spacer" style="flex:1"></span>' +
                '<button data-action="del-pool" class="danger">删池</button></div>' +
                池条件条(pool, index) +
                (rows || '<div class="hint">这个池子还没有掉落</div>') +
                '<button data-action="add-entry" style="margin-top:6px">加掉落</button>' +
                '</div>';
        }).join('');
    }

    // 附加函数在界面上的短名字（跟原版/数据包的函数名对齐，认不出就看括号里的 id）
    var 函数短名 = {
        'minecraft:set_count': '数量',
        'minecraft:set_damage': '设置耐久',
        'minecraft:set_nbt': '写入NBT',
        'minecraft:set_name': '改名字',
        'minecraft:set_lore': '加说明',
        'minecraft:enchant_randomly': '随机附魔',
        'minecraft:enchant_with_levels': '按等级附魔',
        'minecraft:looting_enchant': '抢夺加成',
        'minecraft:furnace_smelt': '熔炼',
        'minecraft:explosion_decay': '爆炸衰减',
        'minecraft:limit_count': '数量上限',
        'minecraft:apply_bonus': '幸运加成',
        'minecraft:set_stew_effect': '炖菜效果',
        'minecraft:set_potion': '设置药水',
        'minecraft:copy_name': '复制名字',
        'minecraft:copy_nbt': '复制NBT',
        'minecraft:set_contents': '装容器',
        'minecraft:set_loot_table': '指向别的表'
    };

    // 下拉里给一句“这玩意到底干啥”的短说明，光看名字确实猜不出来
    var 函数短说 = {
        'minecraft:furnace_smelt': '按熔炉烧一遍再掉',
        'minecraft:explosion_decay': '被炸会减少甚至炸没',
        'minecraft:looting_enchant': '按抢夺等级多掉几个',
        'minecraft:limit_count': '超过上限就压下来',
        'minecraft:set_damage': '给掉落的耐久设个比例',
        'minecraft:enchant_randomly': '随机附魔',
        'minecraft:apply_bonus': '按时运等级加数量'
    };

    // 能从下拉里加进来的附加（参数给个常见默认值，加完还能在 json 里细调）
    var 可加附加 = {
        'minecraft:furnace_smelt': function () {
            return { function: 'minecraft:furnace_smelt' };
        },
        'minecraft:explosion_decay': function () {
            return { function: 'minecraft:explosion_decay' };
        },
        'minecraft:looting_enchant': function () {
            return { function: 'minecraft:looting_enchant',
                count: { type: 'minecraft:uniform', min: 0, max: 1 } };
        },
        'minecraft:limit_count': function () {
            return { function: 'minecraft:limit_count', limit: 1 };
        },
        'minecraft:set_damage': function () {
            return { function: 'minecraft:set_damage',
                damage: { type: 'minecraft:uniform', min: 0.1, max: 0.9 } };
        },
        'minecraft:enchant_randomly': function () {
            return { function: 'minecraft:enchant_randomly' };
        },
        'minecraft:apply_bonus': function () {
            return { function: 'minecraft:apply_bonus', enchantment: 'minecraft:fortune',
                formula: 'minecraft:uniform_bonus_count', parameters: { bonusMultiplier: 1 } };
        }
    };

    function 附加下拉(rowIndex, 子号) {
        var 子属性 = 子号 === undefined || 子号 === null ? '' : ' data-child="' + 子号 + '"';
        var 选项 = Object.keys(可加附加).map(function (id) {
            var 说 = 函数短说[id] ? ' · ' + 函数短说[id] : '';
            return '<option value="' + id + '">' + esc((函数短名[id] || id) + 说) + '</option>';
        }).join('');
        return '<select class="loot-fn-add" data-add-fn="' + rowIndex + '"' + 子属性 + '>' +
            '<option value="">＋附加…</option>' + 选项 + '</select>';
    }

    // 附加（functions）那一条；组里的子条目也用它，靠 data-child 认出是哪一条
    function 附加条(entry, rowIndex, 子号) {
        var 子属性 = 子号 === undefined || 子号 === null ? '' : ' data-child="' + 子号 + '"';
        var list = entry.raw && Array.isArray(entry.raw.functions) ? entry.raw.functions : [];
        var chips = list.map(function (fn, i) {
            if (!fn || typeof fn !== 'object') {
                return '';
            }
            var id = String(fn.function || '');
            if (id === 'minecraft:set_count' && !fn.add) {
                return '';   // 数量用上面的输入框，不重复列
            }
            if (id === 'minecraft:set_nbt') {
                return '';   // nbt 有单独的输入框
            }
            var 名 = 函数短名[id] || id.replace('minecraft:', '');
            var 提示 = (函数短说[id] ? 函数短说[id] + ' · ' : '') + id.replace('minecraft:', '');
            var 数字 = '';
            if (id === 'minecraft:looting_enchant') {
                var 每级 = fn.count;
                if (每级 && typeof 每级 === 'object') {
                    每级 = 每级.max || 每级.min || 1;
                }
                数字 = '<input type="number" step="1" min="0" data-field="fnCount" data-fn="' + i +
                    '"' + 子属性 + ' value="' + (parseInt(每级, 10) || 0) +
                    '" title="每级掠夺多给几个">';
            }
            return '<span class="loot-fn" title="' + esc(提示) + '">' +
                esc(名) + 数字 +
                '<button data-action="del-fn" data-entry="' + rowIndex + '" data-fn="' + i +
                '"' + 子属性 + ' title="删掉这个附加">×</button></span>';
        }).join('');
        return '<div class="loot-fn-bar">附加：' + (chips || '<span class="hint">无</span>') +
            附加下拉(rowIndex, 子号) + '</div>';
    }

    // 最常见的那几个条件：界面上能点着加，参数也能改；少见的照旧去 json 里写
    var 可加条件 = {
        'minecraft:random_chance': function () {
            return { condition: 'minecraft:random_chance', chance: 0.1 };
        },
        'minecraft:random_chance_with_looting': function () {
            return { condition: 'minecraft:random_chance_with_looting', chance: 0.05,
                looting_multiplier: 0.01 };
        },
        'minecraft:survives_explosion': function () {
            return { condition: 'minecraft:survives_explosion' };
        },
        'minecraft:killed_by_player': function () {
            return { condition: 'minecraft:killed_by_player' };
        },
        'minecraft:match_tool': function () {
            return { condition: 'minecraft:match_tool',
                predicate: { enchantments: [{ enchantment: 'minecraft:silk_touch', levels: 1 }] } };
        }
    };

    var 条件短名 = {
        'minecraft:random_chance': '随机概率',
        'minecraft:random_chance_with_looting': '随机概率 + 掠夺',
        'minecraft:survives_explosion': '被炸后还在',
        'minecraft:killed_by_player': '玩家击杀',
        'minecraft:match_tool': '工具匹配（精准采集）'
    };

    function 子属性(子号) {
        return 子号 === undefined || 子号 === null ? '' : ' data-child="' + 子号 + '"';
    }

    // 条件那一行用的那串标记：可以是某一条掉落（entry+child），也可以是整个池子
    function 条件标记(宿主) {
        if (宿主 && 宿主.pool !== undefined) {
            return ' data-pool-cond="' + 宿主.pool + '"';
        }
        return ' data-entry="' + 宿主.row + '"' + 子属性(宿主.child);
    }

    // 条件小片 + 一个「＋条件…」下拉；标记属性决定改的是哪一条
    function 条件片(列表, 标记) {
        var chips = (Array.isArray(列表) ? 列表 : []).map(function (条, i) {
            if (!条 || typeof 条 !== 'object') {
                return '';
            }
            var id = String(条.condition || '');
            var 名 = 条件短名[id] || id.replace('minecraft:', '');
            var 数 = '';
            if (id === 'minecraft:random_chance' || id === 'minecraft:random_chance_with_looting') {
                var 百分 = Math.round((Number(条.chance) || 0) * 1000) / 10;
                数 = '<input type="number" step="0.1" min="0" max="100" data-field="condChance"' +
                    ' data-cond="' + i + '"' + 标记 + ' value="' + 百分 +
                    '" title="填 5 就是 5%">%';
            }
            return '<span class="loot-cond" title="' + esc(id) + '">' + esc(名) + 数 +
                '<button data-action="del-cond" data-cond="' + i + '"' + 标记 +
                ' title="删掉这个条件">×</button></span>';
        }).join('');
        var 选项 = Object.keys(可加条件).map(function (id) {
            return '<option value="' + id + '">' + esc(条件短名[id]) + '</option>';
        }).join('');
        return chips + '<select class="loot-cond-add" data-add-cond="1"' + 标记 + '>' +
            '<option value="">＋条件…</option>' + 选项 + '</select>';
    }

    function 条件条(entry, rowIndex, 子号) {
        var 列表 = entry.raw && Array.isArray(entry.raw.conditions) ? entry.raw.conditions : [];
        var 头 = 列表.length ? '' : '<span class="hint">无（必定抽中）</span>';
        return '<div class="loot-cond-bar">条件：' + 头 +
            条件片(列表, 条件标记({ row: rowIndex, child: 子号 })) + '</div>';
    }

    // 池子自己的条件：被炸后还在、要玩家击杀这类
    function 池条件条(pool, index) {
        var 列表 = pool.raw && Array.isArray(pool.raw.conditions) ? pool.raw.conditions : [];
        var 头 = 列表.length ? '' : '<span class="hint">无</span>';
        return '<div class="loot-cond-bar pool">池条件：' + 头 +
            条件片(列表, 条件标记({ pool: index })) + '</div>';
    }

    // 掉落物品的 nbt：写成一个 set_nbt 附加，界面里就是一个框
    function 读nbt(entry) {
        var 函数们 = entry.raw && Array.isArray(entry.raw.functions) ? entry.raw.functions : [];
        for (var i = 0; i < 函数们.length; i++) {
            var fn = 函数们[i] || {};
            if (fn.function === 'minecraft:set_nbt') {
                return String(fn.tag || '');
            }
        }
        return '';
    }

    function 写nbt(entry, 文本) {
        entry.raw = entry.raw && typeof entry.raw === 'object' ? entry.raw : {};
        var 函数们 = Array.isArray(entry.raw.functions) ? entry.raw.functions : [];
        var 剩下 = 函数们.filter(function (fn) {
            return !(fn && fn.function === 'minecraft:set_nbt');
        });
        var 值 = String(文本 || '').trim();
        if (值) {
            剩下.push({ function: 'minecraft:set_nbt', tag: 值 });
        }
        if (剩下.length) {
            entry.raw.functions = 剩下;
        } else {
            delete entry.raw.functions;
        }
    }

    function nbt条(entry, rowIndex, 子号) {
        return '<label class="loot-nbt-bar">nbt ' +
            '<input class="loot-nbt" data-field="lootNbt" data-entry="' + rowIndex + '"' +
            子属性(子号) + ' spellcheck="false" placeholder="可留空；填了就是 set_nbt，比如 {display:{Name:\'…\'}}" value="' +
            esc(读nbt(entry)) + '"></label>';
    }

    // 一条掉落的细项：条件 + 附加总是显示；nbt 输入框要点中这一条才展开
    // （一张表十几条的话，每条都摆一个 nbt 框太占地方）
    function 掉落细项(entry, rowIndex, 子号, 展开) {
        var 有nbt = !!读nbt(entry);
        var nbt块 = 展开 ? nbt条(entry, rowIndex, 子号)
            : (有nbt ? '<span class="loot-more" title="这一条带 nbt；点它展开就能改">nbt</span>' : '');
        return '<div class="loot-extra">' + 条件条(entry, rowIndex, 子号) +
            附加条(entry, rowIndex, 子号) + nbt块 + '</div>';
    }

    // 附加操作（加/删/改）作用在谁身上：整条掉落，还是组里某一子条目
    function 附加宿主(事件) {
        var 池节点 = 事件.target.closest('.loot-pool');
        var 行 = 事件.target.closest('.loot-row');
        var 池号 = 池节点 ? parseInt(池节点.getAttribute('data-pool'), 10) : NaN;
        var 条号 = 行 ? parseInt(行.getAttribute('data-entry'), 10) : NaN;
        var 池 = isNaN(池号) || !lootEdit.model ? null : lootEdit.model.pools[池号];
        var 条 = 池 && !isNaN(条号) ? 池.entries[条号] : null;
        var 子号 = 事件.target.getAttribute('data-child');
        if (条 && 子号 !== null && 子号 !== undefined && 子号 !== '') {
            var 子 = Array.isArray(条.children) ? 条.children[parseInt(子号, 10)] : null;
            return 子 || null;
        }
        return 条;
    }

    // 条件既能挂在一条掉落上，也能挂在池子上：看标记走
    function 掉落宿主(事件) {
        var 池号 = 事件.target.getAttribute('data-pool-cond');
        if (池号 !== null && 池号 !== undefined && 池号 !== '') {
            var 池 = lootEdit.model && lootEdit.model.pools[parseInt(池号, 10)];
            return 池 || null;
        }
        return 附加宿主(事件);
    }

    // 清空一条掉落的物品，条目本身留着（权重、数量、条件都不动）。
    // 只认物品 / 标签 / 引用表这三种；其中一种、全都给这种子条目别碰，它们的 children 动不得。
    function 清空物品(entry) {
        var kind = entry.kind || 'minecraft:item';
        if (kind !== 'minecraft:item' && kind !== 'minecraft:tag' && kind !== 'minecraft:loot_table') {
            return false;
        }
        entry.kind = 'minecraft:item';
        entry.name = '';
        var raw = entry.raw && typeof entry.raw === 'object' ? entry.raw : {};
        delete raw.name;
        delete raw.value;
        delete raw.children;
        delete raw.functions;
        raw.type = 'minecraft:item';
        entry.raw = raw;
        return true;
    }

    // 还没选物品的条目不用写进 json（写了游戏会报错），顺手在警告栏提一句
    function 空掉落提醒() {
        var 提醒 = [];
        var pools = (lootEdit.model && lootEdit.model.pools) || [];
        pools.forEach(function (pool, 池号) {
            (pool.entries || []).forEach(function (entry, 条号) {
                var kind = entry.kind || 'minecraft:item';
                var 位置 = '第 ' + (池号 + 1) + ' 个池子里的第 ' + (条号 + 1) + ' 条';
                if ((kind === 'minecraft:item' || kind === 'minecraft:tag' ||
                     kind === 'minecraft:loot_table') && !String(entry.name || '').trim()) {
                    提醒.push(位置 + '还没选物品，这条先不写进 json');
                }
                if (LootCore.是组(kind)) {
                    var 有 = (entry.children || []).some(function (子) {
                        return String(子.name || '').trim();
                    });
                    if (!有) {
                        提醒.push(位置 + '是「' + 条目类型名(kind) + '」，里面还没放物品，这条不写进 json');
                    }
                }
            });
        });
        return 提醒;
    }

    // 一条掉落可以是这些东西：普通物品、标签、引用别的表，或者"组"（里面还有子条目）
    var 条目类型表 = [
        ['minecraft:item', '物品'],
        ['minecraft:tag', '标签'],
        ['minecraft:loot_table', '引用表'],
        ['minecraft:alternatives', '其中一种'],
        ['minecraft:group', '全都给'],
        ['minecraft:sequence', '按顺序给'],
        ['minecraft:empty', '空']
    ];

    function 条目类型名(kind) {
        for (var i = 0; i < 条目类型表.length; i++) {
            if (条目类型表[i][0] === kind) {
                return 条目类型表[i][1];
            }
        }
        return String(kind || '').replace('minecraft:', '');
    }

    function 条目类型下拉(entry, rowIndex) {
        return '<select class="loot-kind-sel" data-field="kind" data-entry="' + rowIndex +
            '" title="这条掉落是什么类型；选「其中一种 / 全都给」里面还能再加子条目">' +
            条目类型表.map(function (pair) {
                return '<option value="' + pair[0] + '"' +
                    (entry.kind === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
            }).join('') + '</select>';
    }

    // 一条新子条目（组里那一行）
    function 新子条目() {
        return {
            kind: 'minecraft:item',
            name: '',
            weight: 1,
            countMin: 1,
            countMax: 1,
            raw: {}
        };
    }

    // 组里的子条目画成一行：图标 + 名字 + 数量 + 删
    function 子条目行(子, 父号, 子号, 池号) {
        var 选中 = state.lootSel && state.lootSel.pool === 池号 &&
            state.lootSel.entry === 父号 && state.lootSel.child === 子号;
        var 图标 = 条目图标(子);
        var 名前 = 子.name ? 条目名字(子) : '空位';
        var 提示 = 子.name ? 子.name : '这一条还是空的：右边选好物品再点这里';
        // 其中一种按条件依次取：有 random_chance 就把它换算成百分数，别的一律标「条件 / 兜底」
        var 条件们 = 子.raw && Array.isArray(子.raw.conditions) ? 子.raw.conditions : [];
        var 机率 = null;
        for (var 条号 = 0; 条号 < 条件们.length; 条号++) {
            var 条 = 条件们[条号] || {};
            if (条.condition === 'minecraft:random_chance' && typeof 条.chance === 'number') {
                机率 = Math.max(0, Math.min(100, Math.round(条.chance * 100)));
            }
        }
        var 父池 = lootEdit.model && lootEdit.model.pools[池号];
        var 父条 = 父池 && 父池.entries[父号];
        var 徽章 = '';
        if (机率 !== null) {
            徽章 = '<span class="kid-cond pct" title="这条上的 random_chance 条件命中概率约 ' +
                机率 + '%；「其中一种」是按顺序取第一个条件满足的，所以这不是整条最终概率">随机 ' +
                机率 + '%</span>';
        } else if (条件们.length) {
            徽章 = '<span class="kid-cond" title="这一条挂了条件，条件满足才会选到它">条件</span>';
        } else if (父条 && 父条.kind === 'minecraft:alternatives') {
            徽章 = '<span class="kid-cond fallback" title="前面几条的条件都不满足时用它；没有条件就是必定">兜底</span>';
        }
        var 行 = '<div class="loot-kid-line' + (选中 ? ' sel' : '') + '" data-child="' + 子号 +
            '" draggable="' + (子.name ? 'true' : 'false') + '">' +
            '<span class="kid-dash">└</span>' +
            '<button class="loot-item" data-action="pick-child" data-entry="' + 父号 +
            '" data-child="' + 子号 + '" title="' + esc(提示) + '">' + 图标 +
            '<span class="nm">' + esc(名前) + '</span></button>' + 徽章 +
            '<label class="x">数量 <input type="number" step="1" min="1" data-field="kidCountMin"' +
            ' data-entry="' + 父号 + '" data-child="' + 子号 + '" value="' + 子.countMin + '"> ~ ' +
            '<input type="number" step="1" min="1" data-field="kidCountMax" data-entry="' + 父号 +
            '" data-child="' + 子号 + '" value="' + 子.countMax + '"></label>' +
            '<button data-action="del-child" data-entry="' + 父号 + '" data-child="' + 子号 +
            '" title="删掉这一条（按住 Shift 点这一行也行）">×</button></div>';
        // 选中的那一条才展开「附加」，不然一堆子条目太占地方
        if (选中) {
            行 += '<div class="loot-kid-fn">' + 掉落细项(子, 父号, 子号, true) + '</div>';
        }
        return 行;
    }

    // 一条掉落的图标 / 名字：标签前面要补 #，不然查不到中文名
    function 条目图标(entry) {
        var 名 = entry.name || '';
        if (!名) {
            return '<span class="tagmark">·</span>';
        }
        return iconMark(entry.kind === 'minecraft:tag' ? '#' + 名 : 名);
    }

    function 条目名字(entry) {
        var 名 = entry.name || '';
        if (!名) {
            return '';
        }
        return displayName(entry.kind === 'minecraft:tag' ? '#' + 名 : 名);
    }

    function 战利品行(entry, poolIndex, rowIndex, 总权重) {
        var isItem = entry.kind === 'minecraft:item' || entry.kind === 'minecraft:tag';
        var isTable = entry.kind === 'minecraft:loot_table';
        var name = entry.name || '';
        var 分组 = LootCore.是组(entry.kind);
        var 孩子们 = Array.isArray(entry.children) ? entry.children : [];
        var 种类名 = {
            'minecraft:alternatives': '其中一种',
            'minecraft:group': '全都给',
            'minecraft:sequence': '按顺序给',
            'minecraft:empty': '空（不掉东西）'
        };
        var label = isItem && name ? 条目名字(entry)
            : (isTable ? '引用 ' + name : (种类名[entry.kind] || ''));
        var icon = isItem && name ? 条目图标(entry)
            : '<span class="tagmark">' + (isTable ? '↪' : '·') + '</span>';
        var sel = state.lootSel && state.lootSel.pool === poolIndex &&
            state.lootSel.entry === rowIndex && !state.lootSel.child;
        // id 收进提示里：名字太长时列表不会被一堆 id 挤成省略号
        var head;
        if (name) {
            head = '<button class="loot-item" title="' + esc(name) + '" data-action="pick" data-entry="' +
                rowIndex + '">' + icon + '<span class="nm">' + esc(label) + '</span></button>';
        } else if (分组) {
            // 类型左边下拉里已经写了「其中一种」，这儿只说里面有几条；点一下能选中这一组
            head = '<span class="loot-kind" title="里面几条子条目；点一下选中这一组" ' +
                'data-action="pick" data-entry="' + rowIndex + '" style="cursor:pointer">里面 ' +
                孩子们.length + ' 条</span>';
        } else if (entry.kind === 'minecraft:empty') {
            head = '<span class="loot-kind">' + esc(label) + '</span>';
        } else {
            // 文字尽量短：这行里还要放权重、概率、数量、×，长了会把它们挤到下一行
            head = '<span class="loot-empty" data-action="pick" data-entry="' + rowIndex +
                '" title="先在右边选好物品，再点这里就填进来；按住 Shift 点是清空；' +
                '这条空着不会写进 json" style="cursor:pointer">空位</span>';
        }
        // 组类条目没有数量、也不挂函数、也没有权重：都给组里那几条
        var 可改 = !分组 && entry.kind !== 'minecraft:empty';
        var 组说明 = 分组 ? ({
            'minecraft:alternatives': '按顺序取第一个条件满足的',
            'minecraft:group': '全部都给',
            'minecraft:sequence': '按顺序一个个给'
        }[entry.kind] || '') : '';
        var 数量框 = 可改
            ? '<label class="x">数量 <input type="number" step="1" min="1" data-field="countMin" value="' +
              entry.countMin + '"> ~ <input type="number" step="1" min="1" data-field="countMax" value="' +
              entry.countMax + '"></label>' : '';
        // 组里能直接加/删/改子条目，不再只让玩家去改 json
        var 子html = '';
        if (分组) {
            子html = '<div class="loot-kids-edit">' +
                孩子们.map(function (子, 子号) {
                    return 子条目行(子, rowIndex, 子号, poolIndex);
                }).join('') +
                '<button class="loot-kid-add" data-action="add-child" data-entry="' + rowIndex +
                '">＋ 加一条</button></div>';
        }
        // 没展开时用两个小标记提示“这条身上有条件 / 附加 / nbt”，点一下才铺开
        var 条件们 = entry.raw && Array.isArray(entry.raw.conditions) ? entry.raw.conditions : [];
        var 附加们 = entry.raw && Array.isArray(entry.raw.functions) ? entry.raw.functions.filter(function (fn) {
            return fn && fn.function !== 'minecraft:set_count';
        }) : [];
        var 标记 = '';
        if (!sel) {
            if (条件们.length) {
                标记 += '<span class="loot-compact" title="' +
                    esc(说明条(条件们, 条件说法).join('、')) + '">条件 ' + 条件们.length + '</span>';
            }
            if (附加们.length) {
                标记 += '<span class="loot-compact" title="' +
                    esc(说明条(附加们, 函数说法).join('、')) + '">附加 ' + 附加们.length + '</span>';
            }
        }
        return '<div class="loot-row' + (sel ? ' sel' : '') + '" data-entry="' + rowIndex +
            '" data-pool="' + poolIndex + '" draggable="true">' +
            条目类型下拉(entry, rowIndex) + head +
            (分组 ? '<span class="loot-pct-edit dim" title="这一条不是按权重抽的">' + 组说明 + '</span>'
                : '<label class="x" title="这一条在池子里的权重；单次被抽中的机会约 ' +
                  概率文本(entry, 总权重) + '">权重 <input type="number" step="1" min="1" ' +
                  'data-field="weight" value="' + entry.weight + '"></label>') +
            数量框 + 标记 +
            '<button data-action="del-entry" data-entry="' + rowIndex + '" title="删掉这条">×</button>' +
            (可改 ? (sel ? 掉落细项(entry, rowIndex, null, true) : '')
                : (sel ? '<div class="loot-extra">' + 条件条(entry, rowIndex) + '</div>' : '')) +
            子html + '</div>';
    }


    // 池子里按权重算单次抽中的概率
    function 概率文本(entry, 总权重) {
        if (!总权重) {
            return '';
        }
        var pct = Math.max(1, entry.weight || 1) / 总权重 * 100;
        return (pct === Math.round(pct) ? String(pct) : pct.toFixed(1)) + '%';
    }

    function 战利品位置() {
        var folder = String($('lootFolder').value || '').split('/').filter(Boolean).join('/');
        var name = ($('name').value || 'loot_table').trim() || 'loot_table';
        return 'data/' + lootEdit.ns + '/loot_tables/' + (folder ? folder + '/' : '') + name + '.json';
    }

    function 战利品json() {
        if (!lootEdit.model) {
            return {};
        }
        return LootCore.拼(lootEdit.model);
    }


    function 战利品payload() {
        var name = ($('name').value || '').trim() || 'loot_table';
        var folder = String($('lootFolder').value || '').trim();
        // 不自动覆盖：和配方一样先让服务端报 409，再问"覆盖还是加数字"
        return {
            kind: 'loot',
            ns: lootEdit.ns,
            folder: folder,
            name: name,
            root: lootEdit.root,
            rel: lootEdit.rel || '',
            json: 战利品json()
        };
    }

    // ==================== 右键菜单 ====================

    // 右键点一件物品：先选中它，再在鼠标右边弹出菜单（不挡住鼠标）
    var 菜单 = { 目标: null, 按住: 0, 摁着: false };

    function 掉落条目(目) {
        var pools = lootEdit.model && lootEdit.model.pools;
        var 池 = pools && 目 ? pools[目.pool] : null;
        return 池 && 池.entries ? 池.entries[目.entry] : null;
    }

    // 右键点的那一件：组里的小行就是子条目，否则就是整条掉落
    function 目标条目(目) {
        var 条 = 掉落条目(目);
        if (条 && 目 && 目.child !== undefined && 目.child !== null) {
            return Array.isArray(条.children) ? 条.children[目.child] || null : null;
        }
        return 条;
    }

    // 露出来的那个库右面板里选中的物品（Ctrl+C / Ctrl+V 用）
    function 当前预览物品() {
        var 物 = state.预览物品;
        if (!物) {
            return null;
        }
        var 在库里 = (!$('viewBrowse').hidden) || (!$('viewLoot').hidden);
        return 在库里 ? 物 : null;
    }

    // 右键点在哪儿？认格子 / 产物 / 材料行 / 战利品条目 / 右边物品列表
    // 空格子也认（只有粘贴能用）——不然复制了东西没处粘
    function 菜单目标(el) {
        // 输入框、下拉上右键是改字用的，不弹菜单
        if (el.closest('input, select, textarea')) {
            return null;
        }
        // 配方库 / 战利品库右面板里的具体物品：右键给「复制 / 反查」，左边列表不给右键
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
            // 空位也认：右键照样能「删除」这一条（整条/这一行子条目），粘贴有东西才显示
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

    // 这一件东西现在的数量；返回 null 就不显示数量那一行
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
        // 修理台的目标只放一个（有耐久的也堆不起来），数量没意义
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
        // 先把它"选中"：左边那一格跟着亮，菜单里的删除 / 数量都作用在这一件上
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
        // 空位也留「删除」：那条本来就没物品，删的就是这一条（整条或一行子条目）
        $('menuDelete').hidden = 目.来源 === '列表' || (!有物品 && 目.来源 !== '掉落');
        $('menuDeleteHint').textContent = 有物品 ? 'Shift 点删' : '点一下就删';
        $('menuDelete').classList.toggle('instant', !有物品);
        $('menuCopy').hidden = !有物品;
        $('menuPaste').hidden = !state.剪贴 || 目.来源 === '列表' || 目.来源 === '候选';
        $('menuBrush').hidden = !有物品;
        $('menuSniff').hidden = !有物品;
        $('sniffSub').hidden = true;
        // 分隔条别在空位那种"只有删除"的菜单里留一条空带
        $('menuSep1').hidden = !有物品 && !state.剪贴;
        $('menuSep2').hidden = !有物品;
        $('menuBrushMark').textContent = state.brushMode ? '✓' : '';
        $('menuAltMark').textContent = '';
        // 「候选…」只对格子 / 材料格有意义（产物只有一件）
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

    // 右键菜单摆在鼠标旁边，但不许跑出窗口：右边不够就翻到鼠标左边，底下不够就往上收，
    // 菜单比窗口还高（小窗口里）就让它自己滚，至少第一排在屏幕里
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

    // ==================== 库右面板上那件物品的右键菜单 ====================
    // 只对右面板预览里的具体物品生效（复制物品、粘贴到编辑页、反查四种），左边列表不给右键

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

    // 「反查搜索」右边的四种：鼠标停在上面才弹出来
    function 摆库反查子菜单() {
        摆子菜单($('libSniff'), $('libSniffSub'));
    }

    // 子菜单跟着那一行进屏幕里（fixed，别被菜单边缘裁掉）：右边放不下翻到左边，底下放不下往上顶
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

    // 复制预览里的那件物品，到编辑页 Ctrl+V 就能贴进格子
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

    // 把剪贴板里的物品贴到编辑页当前选中的格子 / 掉落上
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

    // 删除要按住 1 秒：松开 / 移出去就前功尽弃，省得右键一滑就删了。
    // 空位本来就没什么可丢的，点一下就删。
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
                // 这条本来就没物品（空位 / 其中一种这种组）：整条删掉，
                // 不然「清空物品」对它没东西可清，看着就像删不动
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
                // 一格里有好几种“任意一种”：只删右键点的那一种，别的留着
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
        if (state.brushMode && state.brush === 目.id) {
            state.brush = null;
            state.brushMode = false;
            $('banner').textContent = '连放关掉了';
        } else {
            state.brush = 目.id;
            state.brushMode = true;
            state.选品 = null;
            $('banner').textContent = '连放：' + displayName(目.id) +
                '，点格子/掉落就填它；再右键能关掉';
        }
        renderPicker();
        renderTools();
        关闭菜单();
    }

    // 右键 →「候选…」：弹出这一格的候选小窗（窗里再加、再删、填 nbt）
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

    // 复制：整格（含全部候选）或单个物品 + 数量一起记下来，去别处「粘贴」
    function 复制目(目) {
        if (!目) {
            return;
        }
        var 数 = 当前数量(目);
        var 剪 = { 数量: 数 ? 数.值 : 1 };
        var cell = 目.来源 === '格子' && 目.kind !== 'out' ? cellAt(目.kind, 目.index) : null;
        var items = cell && cell.items ? cell.items.slice() : [];
        // 快捷键复制战利品条目时 目 上没有 id，从条目里取
        var 目标id = 目.id;
        if (!目标id && 目.来源 === '掉落') {
            var 条 = 目标条目(目);
            目标id = 条 && 条.name;
        }
        // 右键的是某一枚小图标就只复制那一种；右键格子本体才是整格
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
        // 产物还带着 nbt，复制的时候一起记住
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

    // 当前选中哪儿：Ctrl+C / Ctrl+V 就用它（战利品里是选中的那条，配方里是选中的格子）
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

    // ==================== 反查（原来的「嗅探」） ====================

    // 右键一件物品：哪些配方拿它当结果 / 当材料、哪些战利品表会掉它、哪些修理台配方用得到它。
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

    // 「反查搜索」右边那四种：鼠标停在「反查搜索」上才出来，平时菜单只占一行
    function 摆反查子菜单() {
        摆子菜单($('menuSniff'), $('sniffSub'));
    }

    // 反查窗口能拖着走：拖过之后就别再自动摆位置了（不然一刷新内容就跳回去）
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

    // 按面板实际大小摆一次：先在「正在找…」的时候量高会量小，内容长出来就跑出屏幕了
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
        // 名字太长的时候标题会省略，鼠标停上去能看全
        var 标题 = '反查搜索 · ' + 反查名[反查.模式] + ' · ' + displayName(物品);
        $('sniffTitle').textContent = 标题;
        $('sniffTitle').title = 标题;
        $('sniffBody').innerHTML = '<div class="more">正在找…</div>';
        $('sniffBody').scrollTop = 0;
        面板.hidden = false;
        摆嗅探(点);
        var 这次 = 反查.物品;
        var 模式名 = 反查.模式;
        getJson('/api/sniff?item=' + encodeURIComponent(物品) + '&mode=' + 模式名)
            .then(function (数据) {
                // 连着反查两件时，先发的请求可能后到：不是当前这一件就别画
                if (反查.物品 !== 这次 || 反查.模式 !== 模式名 || 面板.hidden) {
                    return;
                }
                渲染嗅探(数据);
                摆嗅探(点);
            })
            .catch(function (错误) {
                if (反查.物品 !== 这次 || 面板.hidden) {
                    return;
                }
                $('sniffBody').innerHTML = '<div class="more">找不动：' + esc(错误.message) + '</div>';
                摆嗅探(点);
            });
    }

    function 关闭嗅探() {
        $('sniffPanel').hidden = true;
        反查.手动 = false;
    }

    function 嗅探行(row, 类型) {
        var 物 = 行物品(row);
        var 图 = 物 && iconUrl(lookup(物))
            ? '<img class="rico" src="' + esc(iconUrl(lookup(物))) + '" alt="">'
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

    // 点反查结果：跳到对应的页签，用列表里那条的 src/rel/root 打开预览。
    // 面板留着不关，玩家可以接着点别的、或者拖到一边对比
    function 打开嗅探结果(row) {
        var 类型 = row.getAttribute('data-kind');
        var 行 = {
            id: row.getAttribute('data-id'),
            src: row.getAttribute('data-src'),
            rel: row.getAttribute('data-rel'),
            root: row.getAttribute('data-root')
        };
        if (类型 === '配方') {
            $('tabBrowse').click();
            openRecipe(行.src || 'project', 行.id, 行.rel, 行.root);
        } else {
            $('tabLoot').click();
            openLootPreview(行);
        }
    }

    // ==================== 卸载 ====================

    // 两步：先点“继续”确认一次，再按住按钮 3 秒才算真的卸载（防手滑）
    // 删除文件也用这套：点一下弹框，按住 1 秒才动手
    var 按住 = { 按下: false, 定时: 0, 起: 0, 动作: null, 毫秒: 3000 };

    // 弹一个"按住才算数"的框；动作在按满 毫秒 后执行。按钮上的字也按秒数写，别写死了
    function 按住确认(标题, 文本, 毫秒, 动作, 按钮字) {
        停表();
        按住.动作 = 动作;
        按住.毫秒 = Math.max(200, parseInt(毫秒, 10) || 1000);
        $('quitTitle').textContent = 标题;
        $('quitText').textContent = 文本;
        $('quitYes').hidden = true;
        $('quitNo').hidden = false;
        $('quitNo').textContent = '取消';
        $('holdLabel').textContent = 按钮字 ||
            ('按住 ' + Math.round(按住.毫秒 / 100) / 10 + ' 秒删除');
        $('holdBox').hidden = false;
        $('holdFill').style.width = '0%';
        $('quitModal').hidden = false;
    }

    function 打开卸载() {
        if (!state.installed) {
            $('quitTitle').textContent = '这份是免安装版';
            $('quitText').textContent = '没有安装程序，所以没有卸载项：' +
                '关掉编辑器以后，把程序所在的整个文件夹删掉就卸干净了。\n' +
                '配置和工作区列表在 %APPDATA%\\工匠编辑器，想一起清就删那个文件夹；配方文件不动。\n' +
                '想要能卸载的版本，重新下安装包装一次。';
            $('quitYes').hidden = true;
            $('quitNo').hidden = false;
            $('quitNo').textContent = '知道了';
            $('holdBox').hidden = true;
            $('quitModal').hidden = false;
            return;
        }
        $('quitTitle').textContent = '卸载工匠编辑器';
        $('quitText').textContent = '程序文件、配置和工作区列表都会删掉，配方文件不动；' +
            '以后想用重新下安装包再装一次就行。';
        $('quitYes').hidden = false;
        $('quitYes').textContent = '继续';
        $('quitNo').hidden = false;
        $('quitNo').textContent = '取消';
        $('holdBox').hidden = true;
        $('holdFill').style.width = '0%';
        $('quitModal').hidden = false;
    }

    function 进入按住() {
        $('quitTitle').textContent = '再确认一次';
        $('quitText').textContent = '按住下面的按钮 3 秒，中途松手就取消。';
        $('quitYes').hidden = true;
        $('quitNo').textContent = '取消';
        $('holdLabel').textContent = '按住 3 秒卸载';
        $('holdBox').hidden = false;
        按住.动作 = 执行卸载;
        按住.毫秒 = 3000;
    }

    function 停表() {
        if (按住.定时) {
            clearInterval(按住.定时);
            按住.定时 = 0;
        }
        按住.按下 = false;
    }

    function 按住开始(event) {
        if (event) {
            event.preventDefault();
        }
        if (按住.按下) {
            return;
        }
        按住.按下 = true;
        按住.起 = Date.now();
        按住.定时 = setInterval(function () {
            var 比例 = Math.min(1, (Date.now() - 按住.起) / 按住.毫秒);
            $('holdFill').style.width = Math.round(比例 * 100) + '%';
            if (比例 >= 1) {
                var 动作 = 按住.动作;
                停表();
                按住.动作 = null;
                if (动作) {
                    动作();
                }
            }
        }, 40);
    }

    function 按住结束() {
        if (!按住.按下) {
            return;
        }
        停表();
        $('holdFill').style.width = '0%';
    }

    function 执行卸载() {
        $('quitText').textContent = '正在卸载…';
        $('holdBox').hidden = true;
        postJson('/api/uninstall', {}).then(function (result) {
            if (result.status === 200 && result.data.ok) {
                $('banner').textContent = result.data.message || '正在卸载，编辑器马上关掉';
                return;
            }
            $('quitText').textContent = '卸载失败：' +
                ((result.data && result.data.error) || result.status);
            $('holdFill').style.width = '0%';
            $('holdBox').hidden = false;
        }).catch(function (error) {
            $('quitText').textContent = '卸载失败：' + error.message;
        });
    }

    // ==================== 检查更新 ====================

    // 版本号按数字段比大小，避免「最新 = 当前」还提示有新版
    function 版本段(text) {
        return String(text || '').replace(/^[vV]/, '').split('.').map(function (段) {
            var 数字 = /^\d+/.exec(段);
            return 数字 ? parseInt(数字[0], 10) : 0;
        }).concat([0, 0, 0]).slice(0, 3);
    }

    function 比版本新(新, 旧) {
        var 甲 = 版本段(新), 乙 = 版本段(旧);
        for (var 序 = 0; 序 < 3; 序++) {
            if (甲[序] !== 乙[序]) {
                return 甲[序] > 乙[序];
            }
        }
        return false;
    }

    // 启动时问一次（服务端缓存 24 小时），手动点版本号则强制问
    function checkUpdate(force) {
        return getJson('/api/update' + (force ? '?force=1' : '')).then(function (info) {
            if (!info || info.停用) {
                return;
            }
            if (!info.ok) {
                if (force) {
                    $('banner').textContent = '检查更新失败：' + (info.error || '未知原因');
                }
                return;
            }
            if (info.有新版 && 比版本新(info.最新, info.当前)) {
                state.updateUrl = info.下载地址 || '';
                state.updateLatest = info.最新;
                $('updateText').textContent = '有新版本 v' + info.最新 + '，当前 v' + info.当前;
                $('updateBar').hidden = false;
            } else {
                $('updateBar').hidden = true;
                if (force) {
                    $('banner').textContent = '已经是最新版 v' + info.当前;
                }
            }
        }).catch(function () {
            // 没网就当没这回事，不打扰
        });
    }

    function runUpdate() {
        if (!state.updateUrl) {
            $('updateText').textContent = '这个版本没有给出下载地址，去 Release 页面下吧';
            return;
        }
        $('updateNow').disabled = true;
        $('updateLater').disabled = true;
        $('updateText').textContent = '正在下载安装包…';
        postJson('/api/update/download', { url: state.updateUrl }).then(function (result) {
            if (result.status !== 200 || !result.data.ok) {
                $('updateText').textContent = '下载失败：' +
                    ((result.data && result.data.error) || result.status);
                $('updateNow').disabled = false;
                $('updateLater').disabled = false;
                return null;
            }
            $('updateText').textContent = '正在安装，编辑器马上关掉，重新打开就是 v' + state.updateLatest;
            return postJson('/api/update/install', {});
        }).catch(function (error) {
            $('updateText').textContent = '更新出错：' + error.message;
            $('updateNow').disabled = false;
            $('updateLater').disabled = false;
        });
    }

    // 拖进来的安装包：服务端只认名字像本编辑器、大小像安装包的 exe，然后静默覆盖安装
    function 本地安装(路) {
        $('quitText').textContent = '正在启动安装程序…';
        $('holdBox').hidden = true;
        postJson('/api/update/install-local', { path: 路 }).then(function (result) {
            if (result.status === 200 && result.data.ok) {
                $('banner').textContent = result.data.message || '安装程序已启动，编辑器马上关掉';
                return;
            }
            $('quitModal').hidden = true;
            $('banner').textContent = '装不了：' +
                ((result.data && result.data.error) || result.status);
        }).catch(function (error) {
            $('quitModal').hidden = true;
            $('banner').textContent = '装不了：' + error.message;
        });
    }

    function 点击命中(el) {
        if (!el || !el.closest) {
            return null;
        }
        // 泛用可视化的格子也走同一套"命中"：{kind:'g', index:格子号}
        // 这样放物品 / 快速放入 / Shift 删 / 方向键这些通用操作不用各写一份
        var 泛用格 = el.closest('.gb-cell[data-gslot]');
        if (泛用格 && 泛用.开 && state.raw) {
            var 格号 = parseInt(泛用格.getAttribute('data-gslot'), 10);
            return isNaN(格号) ? null : { kind: 'g', index: 格号 };
        }
        var slot = el.closest('.slot[data-kind], .flat-sec[data-kind]');
        if (slot) {
            var kind = slot.getAttribute('data-kind');
            var raw = slot.getAttribute('data-index');
            var index = kind === 'center' ? 0 : parseInt(raw, 10);
            if (!kind || isNaN(index)) {
                return null;
            }
            return { kind: kind, index: index };
        }
        if (el.closest('.mat-sec, .shapeless-grid')) {
            var 号 = 材料落点();
            return 号 < 0 ? null : { kind: 'shapeless', index: 号 };
        }
        return null;
    }

    function 调数量(kind, index, delta, step) {
        var 布局 = core.layoutOf(state.data.mode);
        var 上限 = 64;
        var 增 = delta * step;
        // 泛用格子没有数量这回事（json 里的 count 原样留着，不在界面上改）
        if (kind === 'g') {
            return false;
        }
        // 修理台的目标只有一个（有耐久的也堆不起来），数量没意义
        if (布局 === 'repair' && kind === 'cell') {
            return false;
        }
        // 原版无形状没有数量这回事（要多个就再放一格）；工匠台和修理台的材料才有份数
        if (kind === 'shapeless' && !core.isWorkbench(state.data.mode) && 布局 !== 'repair') {
            return false;
        }
        if (kind === 'center') {
            state.data.center.count = Math.max(1, Math.min(上限,
                (state.data.center.count || 1) + 增));
            刷新数量();
            return true;
        }
        if (kind === 'out') {
            var out = state.data.outputs[index];
            if (!out || !out.id) {
                return false;
            }
            out.count = Math.max(1, Math.min(上限, (out.count || 1) + 增));
            刷新数量();
            return true;
        }
        var cell = cellAt(kind, index);
        if (!cell || !cell.items || !cell.items.length) {
            return false;
        }
        cell.count = Math.max(1, Math.min(上限, (cell.count || 1) + 增));
        刷新数量();
        return true;
    }

    // 数量变了：把显示数量的那几块重画一遍（不动文件名输入框，免得光标跳）
    function 刷新数量() {
        $('centerCount').value = state.data.center.count || 1;
        renderGrid();
        renderFlat();
        renderCenter();
        renderOutputs();
        renderOutputExtra();
        updateJson();
    }

    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(function () { fallbackCopy(text); });
        } else {
            fallbackCopy(text);
        }
    }

    function fallbackCopy(text) {
        var area = document.createElement('textarea');
        area.value = text;
        document.body.appendChild(area);
        area.select();
        try {
            document.execCommand('copy');
        } catch (error) {
            /* 浏览器不给就算了，用户还能手选 */
        }
        document.body.removeChild(area);
    }

    // 物品栏上面的模组片：模组一多就先只放前几个，剩下的折起来
    var 模组片收起 = true;

    function renderChips() {
        // 筛选片跟着实际有哪些模组走：有几个模组就几个片，名字用 mods.toml 里的显示名
        var 模组们 = state.namespaces || [];
        var 上限 = 8;
        var 要折 = 模组片收起 && 模组们.length > 上限;
        var 显示 = 要折 ? 模组们.slice(0, 上限) : 模组们;
        function 片(pair) {
            return '<button data-ns="' + esc(pair[0]) + '"' +
                (state.filter.ns === pair[0] ? ' class="on"' : '') + '>' +
                esc(pair[1]) + '</button>';
        }
        var html = 片(['all', '全部']);
        html += 显示.map(function (模组) {
            return 片([模组.ns, 模组.label || 模组.ns]);
        }).join('');
        if (模组们.length > 上限) {
            html += '<button class="more" data-chip-more="1">' +
                (要折 ? '还有 ' + (模组们.length - 上限) + ' 个…' : '收起') + '</button>';
        }
        html += 片(['minecraft', '原版']);
        html += 片(['tag', '标签']);
        $('chips').innerHTML = html;
    }

    function renderRecipeChips() {
        var chips = [
            ['all', '全部'], ['workbench', '工匠台'], ['repair', '修理台'], ['gated', '要配方纸'],
            ['project', '工作区'], ['vanilla', '原版工作台']
        ];
        $('rchips').innerHTML = chips.map(function (pair) {
            return '<button data-kind="' + pair[0] + '"' +
                (state.browse.kind === pair[0] ? ' class="on"' : '') + '>' + pair[1] + '</button>';
        }).join('');
    }

    // ==================== 载入 ====================

    // 把一条已有配方塞进编辑器（地址栏 #open=project:xxx 也走这里）
    // rel 是项目内相对路径，有它就能“覆盖原配方”
    function loadIntoEditor(json, id, rel, src, root) {
        var parsed;
        try {
            parsed = core.parse(json);
        } catch (错误) {
            载入原样(json, id, rel, src, root);
            return;
        }
        state.raw = null;
        泛用重置();
        if (状态json.在编) {
            切json编辑(false);
        }
        parsed.name = core.nameFromId(id);
        关模式();
        // 只有无形状才默认落在材料行；修理台的目标也是格子（cells[0]），别落到材料上
        parsed.sel = {
            kind: core.layoutOf(parsed.mode) === 'shapeless' ? 'shapeless' : 'cell',
            index: 0
        };
        state.data = parsed;
        state.lootActive = false;
        state.lootMode = '';
        state.lootSel = null;
        焦点.区 = '格子';
        // 原版配方只读：rel 留空，保存时会当成新建写到工作区里
        state.source = { src: src || 'project', id: id, rel: rel || '', root: root || '' };
        state.nameAuto = false;
        renderModeSelect();
        renderAll();
        查进度();
        $('viewEdit').hidden = false;
        $('viewBrowse').hidden = true;
        $('viewLoot').hidden = true;
        $('tabEdit').classList.add('primary');
        $('tabBrowse').classList.remove('primary');
        $('tabLoot').classList.remove('primary');
    }

    // 不认识的配方类型（切石、别的模组自定义）：不进表单，右边直接给 json，原样读写
    function 载入原样(json, id, rel, src, root) {
        泛用重置();
        state.raw = {
            json: JSON.parse(JSON.stringify(json || {})),
            id: id || '',
            rel: rel || '',
            src: src || 'project',
            root: root || '',
            name: core.nameFromId(id) || ''
        };
        if (状态json.在编) {
            切json编辑(false);
        }
        关模式();
        state.lootActive = false;
        state.lootMode = '';
        state.lootSel = null;
        焦点.区 = '格子';
        state.source = { src: src || 'project', id: id || '', rel: rel || '', root: root || '' };
        state.nameAuto = false;
        renderAll();
        // 不再自动展开右边 json：载入编辑器就是让人先看左边，json 想改再点「编写」
        // 左边那段说明写上真实的类型名，猜不猜得出可视化也在这里说清楚
        $('rawTitle').textContent = '这是模组自己的配方：' + ((json && json.type) || '?');
        刷新泛用入口();
        $('viewEdit').hidden = false;
        $('viewBrowse').hidden = true;
        $('viewLoot').hidden = true;
        $('tabEdit').classList.add('primary');
        $('tabBrowse').classList.remove('primary');
        $('tabLoot').classList.remove('primary');
        $('banner').textContent = '这是模组自己的配方（' + ((json && json.type) || '?') +
            '）：要改 json 点顶上「JSON」展开，或者点左边「试试可视化改」';
    }

    // 地址栏快捷入口：#browse 打开配方库，#browse=project:xxx 直接看某条，
    // #open=project:xxx 直接载入编辑器
    function applyHash() {
        var hash = decodeURIComponent(location.hash.replace(/^#/, ''));
        if (!hash) {
            return;
        }
        if (hash.indexOf('browse') === 0) {
            $('tabBrowse').click();
            var show = /^browse=(vanilla|project):(.+)$/.exec(hash);
            if (show) {
                openRecipe(show[1], show[2]);
            }
            return;
        }
        // #loot 打开战利品表页；#loot=vanilla:minecraft:archaeology/desert_pyramid 直接看某一张
        if (hash.indexOf('loot') === 0) {
            $('tabLoot').click();
            var want = /^loot=(vanilla|project):(.+)$/.exec(hash);
            if (!want) {
                return;
            }
            loadLoot(false).then(function () {
                var row = loot.list.filter(function (item) {
                    return item.src === want[1] && item.id === want[2];
                })[0];
                if (row) {
                    openLootPreview(row);
                }
            });
            return;
        }
        // #editloot=... 直接载入编辑页签（做自测和给别人发链接都方便）
        var editLoot = /^editloot=(vanilla|project):(.+)$/.exec(hash);
        if (editLoot) {
            loadLoot(false).then(function () {
                var row = loot.list.filter(function (item) {
                    return item.src === editLoot[1] && item.id === editLoot[2];
                })[0];
                if (!row) {
                    return;
                }
                return openLootPreview(row).then(loadLootIntoEditor);
            });
            return;
        }
        // #preview=... 直接跳到配方库看这条配方的预览
        var preview = /^preview=(vanilla|project):(.+)$/.exec(hash);
        if (preview) {
            $('viewEdit').hidden = true;
            $('viewBrowse').hidden = false;
            $('viewLoot').hidden = true;
            $('tabBrowse').classList.add('primary');
            $('tabEdit').classList.remove('primary');
            $('tabLoot').classList.remove('primary');
            openRecipe(preview[1], preview[2]);
            return;
        }
        var match = /^open=(vanilla|project):(.+)$/.exec(hash);
        if (!match) {
            return;
        }
        getJson('/api/recipe?src=' + encodeURIComponent(match[1]) +
            '&id=' + encodeURIComponent(match[2]))
            .then(function (detail) {
                loadIntoEditor(detail.json, detail.id, detail.rel, match[1], detail.root);
            })
            .catch(function (error) {
                $('banner').textContent = '载入失败：' + error.message;
            });
    }

    function loadItems(refresh) {
        return getJson('/api/items' + (refresh ? '?refresh=1' : '')).then(function (data) {
            state.items = data.items || [];
            state.tags = data.tags || [];
            state.namespaces = data.namespaces || [];
            // 之前选的模组被摘掉了就退回“全部”，不然列表会空着
            var 筛 = state.filter.ns;
            if (筛 !== 'all' && 筛 !== 'minecraft' && 筛 !== 'tag' && 筛 !== 'mod' &&
                !state.namespaces.some(function (模组) { return 模组.ns === 筛; })) {
                state.filter.ns = 'all';
            }
            state.itemMap = new Map();
            state.items.forEach(function (item) { state.itemMap.set(item.id, item); });
            state.tagMap = new Map();
            state.tags.forEach(function (tag) { state.tagMap.set(tag.id, tag); });
            var mod = state.items.filter(function (i) { return i.ns !== 'minecraft'; }).length;
            $('stats').textContent = '物品 ' + state.items.length + '（本模组 ' + mod + '、原版 ' +
                (state.items.length - mod) + '），标签 ' + state.tags.length;
            var banner = $('banner');
            banner.textContent = (data.warnings || []).join(' · ');
            renderChips();
            renderPicker();
        });
    }

    function loadRecipes(refresh) {
        return getJson('/api/recipes' + (refresh ? '?refresh=1' : '')).then(function (data) {
            state.recipes = data.recipes || [];
            renderRecipeList();
        });
    }

    function start() {
        renderModeSelect();
        renderChips();
        renderRecipeChips();
        renderLootChips();
        renderTools();
        bindEvents();
        renderAll();
        Promise.all([loadWorkspace(), loadItems(false), loadRecipes(false)]).then(function () {
            renderAll();
            renderPicker();
            renderRecipeList();
            renderChips();
            renderRecipeChips();
            renderTools();
            applyHash();
            checkUpdate(false);
            // 反查索引在后台先建好，第一次右键就不用等那 0.7 秒
            setTimeout(function () {
                postJson('/api/warm', {}).catch(function () { return null; });
            }, 1200);
        }).catch(function (error) {
            $('stats').textContent = '读物品表失败：' + error.message;
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();



