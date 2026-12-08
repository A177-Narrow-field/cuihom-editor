'use strict';
var 按住 = { 按下: false, 定时: 0, 起: 0, 动作: null, 毫秒: 3000 };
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
// 泛用格子的命中返回 {kind:'g'}，放物品/删除/方向键都靠它走通用那套
function 点击命中(el) {
    if (!el || !el.closest) {
        return null;
    }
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
    if (kind === 'g') {
        return false;
    }
    if (布局 === 'repair' && kind === 'cell') {
        return false;
    }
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
    }
    document.body.removeChild(area);
}
var 模组片收起 = true;
function renderChips() {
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
    var kind = state.browse.kind;
    var 种 = 粹纮种(kind);
    var html = '<button data-kind="all"' + (kind === 'all' ? ' class="on"' : '') + '>全部</button>';
    html += '<span class="chip-fold' + (state.browse.fold ? ' open' : '') + '">' +
        '<button class="fold' + (种 ? ' on' : '') + '" data-fold="1" title="粹纮自己的配方种类">' +
        '粹纮' + (种 && !state.browse.fold ? ' · ' + 种.label : '') +
        '<span class="fold-mark">' + (state.browse.fold ? '▾' : '▸') + '</span></button>';
    if (state.browse.fold) {
        html += '<span class="fold-body">' + 粹纮种类.map(function (item) {
            return '<button data-kind="' + item.kind + '"' +
                (item.tip ? ' title="' + item.tip + '"' : '') +
                (kind === item.kind ? ' class="on"' : '') + '>' + item.label + '</button>';
        }).join('') + '</span>';
    }
    html += '</span>';
    html += '<button data-kind="project"' + (kind === 'project' ? ' class="on"' : '') + '>工作区</button>';
    html += '<button data-kind="vanilla"' + (kind === 'vanilla' ? ' class="on"' : '') + '>原版工作台</button>';
    $('rchips').innerHTML = html;
}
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
    parsed.sel = {
        kind: core.layoutOf(parsed.mode) === 'shapeless' ? 'shapeless' : 'cell',
        index: 0
    };
    state.data = parsed;
    state.lootActive = false;
    state.lootMode = '';
    state.lootSel = null;
    焦点.区 = '格子';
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
