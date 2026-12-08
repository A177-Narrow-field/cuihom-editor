'use strict';
var 配方库 = { 收起: { '工作区': false, '萃纮': false } };
// 「粹纮」那一折里列的种类：以后加新种类只往这张表加一行，
// 折里的按钮、筛选逻辑（认）和折叠起来时按钮上的小字都会跟着走。
var 粹纮种类 = [
    { kind: 'workbench', label: '工匠台', tip: '工匠台 · 5×5，有形状 / 无形状',
        认: function (recipe) { return recipe.type === 'cuihom:workbench'; } },
    { kind: 'repair', label: '修理台', tip: '修理台 · 修复规则',
        认: function (recipe) { return recipe.type === 'cuihom:repair'; } },
    { kind: 'gated', label: '配方纸', tip: '要配方纸的特殊合成',
        认: function (recipe) { return !!recipe.formula; } }
];
function 粹纮种(kind) {
    for (var i = 0; i < 粹纮种类.length; i++) {
        if (粹纮种类[i].kind === kind) {
            return 粹纮种类[i];
        }
    }
    return null;
}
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
function 配方行(recipe, 显示类型) {
    var chosen = state.browse.id === recipe.id && state.browse.src === recipe.src;
    var icon = recipe.result_item ? lookup(recipe.result_item) : null;
    var iconHtml = icon && iconUrl(icon)
        ? '<img class="rico" loading="lazy" src="' + esc(iconUrl(icon)) + '" alt="">'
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
function 配方收着(键) {
    if (state.browse.query.trim()) {
        return false;
    }
    if (Object.prototype.hasOwnProperty.call(配方库.收起, 键)) {
        return !!配方库.收起[键];
    }
    return true;
}
function renderRecipeList() {
    var text = state.browse.query.trim().toLowerCase();
    var kind = state.browse.kind;
    var 种 = 粹纮种(kind);
    var list = state.recipes.filter(function (recipe) {
        if (种 && !种.认(recipe)) {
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
        html = 行们(list, 5000, true);
    } else if (kind === 'vanilla') {
        html = 组们('原版', 分小堆(list, ['合成', '熔炼', '切石', '锻造', '其它']));
    } else if (kind === 'project') {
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
        html = 组们(kind, 分模组堆(list));
    }
    $('recipeList').innerHTML = html;
    var 选中 = $('recipeList').querySelector('.recipe-row.sel');
    if (选中 && 选中.scrollIntoView) {
        // 从反查点过来时，这条配方可能在列表很下面，不滚过去就像"没切过来"
        选中.scrollIntoView({ block: 'nearest' });
    }
}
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
var 配方选中行 = null;
function 刷配方选中() {
    // 只挪选中框：重画整份列表（几千行、每行一张贴图）光这一步就一两百毫秒。
    // 也不能挨个 getAttribute 比对——一千多行也要几十毫秒，直接一次性查出来。
    if (配方选中行) {
        配方选中行.classList.remove('sel');
        配方选中行 = null;
    }
    var id = String(state.browse.id || '');
    var src = String(state.browse.src || '');
    var 行 = id && id.indexOf('"') < 0 && src.indexOf('"') < 0
        ? document.querySelector('#recipeList .recipe-row[data-id="' + id +
            '"][data-src="' + src + '"]')
        : null;
    if (!行) {
        return;
    }
    配方选中行 = 行;
    行.classList.add('sel');
    if (行.scrollIntoView) {
        行.scrollIntoView({ block: 'nearest' });
    }
}
function openRecipe(src, id, rel, root, 不重画) {
    预览开编('recipe', false);
    if ($('viewBrowse').hidden) {
        // 从反查/其它页点过来：列表在底下，不切过去玩家看不到选中了哪一条
        $('tabBrowse').click();
    }
    state.browse.src = src;
    state.browse.id = id;
    if (!不重画) {
        刷配方选中();
    }
    getJson('/api/recipe?src=' + encodeURIComponent(src) + '&id=' + encodeURIComponent(id) +
            (rel ? '&rel=' + encodeURIComponent(rel) : '') +
            (root ? '&root=' + encodeURIComponent(root) : ''))
        .then(function (detail) {
            state.browse.json = detail.json;
            state.browse.jsonText = JSON.stringify(detail.json, null, 2);
            state.browse.rel = detail.rel || '';
            state.browse.root = detail.root || '';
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
                $('recipePath').textContent = shownPath + ' · ' + error.message +
                    '（载入后按原样 json 编辑）';
            }
            $('loadRecipe').disabled = !loadable;
        })
        .catch(function (error) {
            $('recipeTitle').textContent = '读失败：' + error.message;
        });
}
function changeMode(mode) {
    if (状态json.在编) {
        切json编辑(false);
    }
    state.raw = null;
    泛用重置();
    $('viewEdit').classList.remove('raw-mode');
    关模式();
    $('mode').blur();
    if (String(mode).indexOf('loot:') === 0) {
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
    焦点.区 = '格子';
    delete $('name').dataset.loot;
    if (state.data.mode === mode) {
        $('name').value = state.data.name;
        renderAll();
        return;
    }
    state.data = core.createState(mode);
    state.source = null;
    state.nameAuto = true;
    state.选中项 = null;
    关候选();
    $('name').value = state.data.name;
    renderAll();
    $('banner').textContent = '换成了「' + core.MODES[mode].label + '」：格子清空了，重新放';
}
function selectTarget(kind, index) {
    state.选中项 = null;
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
