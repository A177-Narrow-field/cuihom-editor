'use strict';
var 进度 = { 覆盖: false, 已有: false, 目录: {}, 显json: false };
function 进度基准rel() {
    if (state.source && state.source.rel) {
        return state.source.rel;
    }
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
function 进度rel() {
    var base = 进度基准rel();
    var at = base.indexOf('/recipes/');
    if (at < 0) {
        return '';
    }
    return base.slice(0, at) + '/advancements/recipes/' + base.slice(at + 9);
}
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
function 进度命名空间() {
    var base = 进度基准rel();
    var at = base.indexOf('/recipes/');
    if (at < 0) {
        return 'cuihom';
    }
    var 段 = base.slice(0, at).split('/');
    return 段[段.length - 1] || 'cuihom';
}
function 进度文件名() {
    var rel = 进度rel();
    return rel.split('/').pop() || 'unlock.json';
}
function 进度目录() {
    return 进度.目录[进度命名空间()] || '';
}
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
var 状态json = { 在编: false };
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
        renderModeSelect();
        renderAll();
    }
    $('banner').textContent = '按你写的 json 重画好了（记得再点保存）';
    切json编辑(false);
}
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
