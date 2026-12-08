'use strict';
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
var 上一轮工作区数 = -1;
var 上一轮原版jar = null;
function applyWorkspace(info) {
    if (!info) {
        return;
    }
    var list = info.workspaces || [];
    // 版本（客户端 jar）换了或没了：从 jar 里看的东西都得清，不然切换版本后显示会串
    var 原版jar = info.jar_path || '';
    var 原版变了 = 上一轮原版jar !== null && 原版jar !== 上一轮原版jar;
    上一轮原版jar = 原版jar;
    // 工作区从"有"变成"没有"：编辑页和两个库的预览都别再挂着旧东西
    if (!list.length && 上一轮工作区数 > 0) {
        清掉残留界面();
    } else if (原版变了) {
        // 版本没了 / 换了一个：从版本里来的东西都得清，工作区里的配方留着
        if (编辑区来自版本()) {
            清掉残留界面();
        } else {
            清掉预览();
        }
    }
    上一轮工作区数 = list.length;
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
    var 原版 = info.vanilla_version || '';
    if (!list.length && 原版) {
        $('wsEmptyTitle').textContent = '原版已经就绪（' + 原版 + '）';
        $('wsEmptyText').textContent = '原版配方和战利品表现在就能看：直接去「配方库」「战利品库」翻。';
        $('wsEmptyHint').textContent = '要改自己的配方就选一个工作区：数据包 / 模组文件夹 / 模组 jar 都行。'
            + '也可以把文件夹、jar 直接拖进这个窗口，编辑器自己认。';
    } else {
        $('wsEmptyTitle').textContent = '先选一个工作区';
        $('wsEmptyText').textContent = '工作区就是你要改的东西：数据包目录（里面应该有 data/<命名空间>/recipes/）'
            + '或者一个模组 jar。编辑器只扫这一次，之后点哪条读哪条，不会在后台反复扫盘。';
        $('wsEmptyHint').textContent = '原版物品的中文名和贴图不用你管：把客户端 jar（或者整个 .minecraft / 整合包文件夹）'
            + '拖进来，编辑器自己认；认出来会把游戏目录一起记好。';
    }
    if (info.warnings && info.warnings.length) {
        $('banner').textContent = info.warnings.join(' · ');
    }
}
function loadWorkspace() {
    return getJson('/api/state').then(applyWorkspace);
}
// 工作区摘光 / 版本没了之后：编辑页回到空白、配方/战利品预览清掉，别让旧内容继续挂在那儿
function 清掉残留界面() {
    if (状态json.在编) {
        切json编辑(false);
    }
    预览开编('recipe', false);
    预览开编('loot', false);
    state.raw = null;
    state.source = null;
    state.选中项 = null;
    state.lootActive = false;
    state.lootMode = '';
    state.lootSel = null;
    state.lootPreview = null;
    lootEdit.model = null;
    lootEdit.rel = '';
    lootEdit.root = '';
    lootEdit.src = '';
    泛用重置();
    关模式();
    $('viewEdit').classList.remove('raw-mode');
    state.data = core.createState(state.data.mode || 'workbench-shaped');
    state.nameAuto = true;
    renderModeSelect();
    renderAll();
    清掉预览();
}
// 编辑区现在装的东西是不是从版本（客户端 jar）来的
function 编辑区来自版本() {
    if (state.lootActive && lootEdit.model) {
        return lootEdit.src === 'vanilla' || 来自jar(lootEdit.root);
    }
    if (state.raw) {
        return 来自jar(state.source && state.source.root) ||
            (state.source && state.source.src === 'vanilla');
    }
    return !!(state.source && state.source.src === 'vanilla');
}
// 只清两个库的预览（版本换了但工作区还在时用这个，别把编辑区正在改的东西抹了）
function 清掉预览() {
    预览开编('recipe', false);
    预览开编('loot', false);
    state.browse.json = null;
    state.browse.jsonText = '';
    state.browse.id = '';
    state.browse.src = '';
    state.browse.rel = '';
    state.browse.root = '';
    state.browse.path = '';
    $('recipeTitle').textContent = '选一条配方看内容';
    $('recipePreview').innerHTML = '';
    $('recipeJson').textContent = '';
    $('recipePath').textContent = '';
    $('loadRecipe').disabled = true;
    $('copyRecipe').disabled = true;
    $('recipeEdit').disabled = true;
    $('recipeSaveAs').disabled = true;
    state.lootPreview = null;
    $('lootTitle').textContent = '选一张战利品表看内容';
    $('lootMeta').textContent = '';
    $('lootPreview').innerHTML = '';
    $('lootJson').textContent = '';
    $('lootPath').textContent = '';
    $('loadLoot').disabled = true;
    $('copyLoot').disabled = true;
    $('lootEdit').disabled = true;
    $('lootSaveAs').disabled = true;
}
var 扫描中 = false;
// 扫描期间盖一层提示：不然空面板还挂着，玩家会以为没扫成功又去点选工作区
function 正在扫描(开, 话, 小字) {
    扫描中 = !!开;
    $('scanMask').hidden = !扫描中;
    if (话) {
        $('scanText').textContent = 话;
    }
    if (小字) {
        $('scanHint').textContent = 小字;
    }
}
function pickFolder(what) {
    var 选文件 = what === 'jar';
    正在扫描(true, 选文件 ? '选完会自动读这个 jar…' : '选完文件夹会自动扫描…',
        '扫完会自动刷新配方库，不用再点「重新扫描」');
    return postJson('/api/pick-folder', { what: what }).then(function (result) {
        if (result.status !== 200) {
            $('banner').textContent = (选文件 ? '选文件失败：' : '选文件夹失败：') +
                (result.data.error || result.status);
            return;
        }
        var 数据 = result.data || {};
        if (!数据.ok) {
            return;
        }
        if (数据.kind === 'choose-version') {
            开版本选择(数据.root, 数据.versions || [], 数据.state);
            return;
        }
        return 收下目录(数据);
    }).catch(function (error) {
        $('banner').textContent = (选文件 ? '选文件失败：' : '选文件夹失败：') + error.message;
    }).then(function () {
        正在扫描(false);
    });
}
function 开加文件(锚) {
    // 挂在按钮下面的一小块，不再弹整屏：位置按按钮量，贴边时回头往上翻
    var menu = $('addMenu');
    menu.hidden = false;
    var 框 = (锚 || $('pickWorkspace')).getBoundingClientRect();
    var 左 = Math.max(8, Math.min(框.left, window.innerWidth - menu.offsetWidth - 8));
    var 上 = 框.bottom + 6;
    if (上 + menu.offsetHeight > window.innerHeight - 8) {
        上 = Math.max(8, 框.top - menu.offsetHeight - 6);
    }
    menu.style.left = 左 + 'px';
    menu.style.top = 上 + 'px';
}
function 关加文件() {
    $('addMenu').hidden = true;
}
function 收下目录(数据) {
    if (数据.state) {
        applyWorkspace(数据.state);
    }
    正在扫描(true, '正在读取配方库…', '扫到的东西会直接进配方库 / 战利品库');
    var 话 = '';
    if (数据.message) {
        话 = 数据.message;      // 拖 jar / 拖文件夹时服务端给的话更准，优先用
    } else if (数据.kind === 'game') {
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
    var 扫到 = '';
    if (数据.state) {
        扫到 = ' · 扫到 ' + (数据.state.count || 0) + ' 条配方' +
            (数据.state.loot_count ? '、' + 数据.state.loot_count + ' 张战利品表' : '');
    }
    return Promise.all([loadItems(true), 刷新两个库()]).then(function () {
        renderAll();
        renderPicker();
        renderRecipeList();
        $('banner').textContent = (话 + 扫到) || '工作区已更新';
        正在扫描(false);
    }).catch(function () {
        正在扫描(false);
    });
}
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
    正在扫描(true, '正在打开 ' + version + '…', '打开后会自动扫描里面的配方');
    postJson('/api/open-version', { root: 根, version: version }).then(function (result) {
        if (result.status !== 200) {
            $('banner').textContent = '打开失败：' + (result.data.error || result.status);
            正在扫描(false);
            return;
        }
        收下目录(result.data);
    }).catch(function (error) {
        $('banner').textContent = '打开失败：' + error.message;
        正在扫描(false);
    });
}
function rescan() {
    var 按钮 = $('reload');
    var 原文 = 按钮.textContent;
    按钮.disabled = true;
    按钮.textContent = '正在扫描…';
    $('wsProgress').hidden = false;
    $('wsStats').textContent = '正在扫描…';
    $('banner').textContent = '正在扫描…';
    正在扫描(true, '正在重新扫描工作区…');
    function 收工() {
        按钮.disabled = false;
        按钮.textContent = 原文 || '重新扫描';
        $('wsProgress').hidden = true;
        正在扫描(false);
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
// 有警告时覆盖一律拒绝，一个字节都不写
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
