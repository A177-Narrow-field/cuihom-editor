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
    预览物品: null,
    workspaces: [],
    filter: { text: '', ns: 'all' },
        browse: { query: '', kind: 'all', fold: false, json: null, id: '', src: '', jsonText: '', path: '', rel: '', root: '' },
    brush: null,
    cand: null,
    brushMode: false,
    刷按住: false,
    刷上一格: null,
    刷起格: null,
    刷脏: false,
    刷点过: false,
    选品: null,
    选中项: null,
    剪贴: null,
    source: null,
    raw: null,
    nameAuto: true,
    updateUrl: '',
    updateLatest: '',
    warnings: [],
    lootActive: false,
    lootMode: '',
    lootSel: null,
    lootPreview: null
};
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
function 标签图标(id) {
    var tag = state.tagMap.get(id);
    var 首 = tag && tag.first ? state.itemMap.get(tag.first) : null;
    var url = iconUrl(首);
    if (url) {
        return '<span class="tagicon" title="标签 ' + esc(id) + '"><img src="' +
            esc(url) + '" alt=""><em>#</em></span>';
    }
    // 标签里全是标签、或者借用的那件没有贴图：给个带底色的 # 徽章，比空白强
    return '<span class="tagicon tagicon-plain" title="标签 ' + esc(id) +
        '（借不到贴图）"><em>#</em></span>';
}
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
    if (items.length) {
        attrs.push('data-item="' + esc(items.join('|')) + '"');
    }
    var title = first ? displayName(first) + ' ×' + (cell.count || 1) : '';
    if (items.length > 1) {
        title = items.map(displayName).join(' / ');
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
function 要删点击(event) {
    return !!(event && event.shiftKey);
}
function clearTarget(kind, index) {
    if (kind === 'out') {
        state.data.outputs[index] = undefined;
        return;
    }
    if (kind === 'shapeless') {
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
