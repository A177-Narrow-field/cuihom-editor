'use strict';
// 本文件按「// ==== 区块：名字 ====」分段：先 grep "区块：" 再只读那一段。
var LOOT_TYPES = {
    // 通用排最前：它是"不靠方块/箱子触发的表"的默认去处，最常新建的就是它
    'loot:generic': { label: '战利品 · 通用', type: 'minecraft:generic', folder: '' },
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
        folder: 'gameplay' }
};
// ==== 区块：类型判断 + 载入库 ====
function isLootMode(mode) {
    if (mode) {
        return String(mode).indexOf('loot:') === 0;
    }
    return !!state.lootActive;
}
var loot = { list: [], query: '', loaded: false, hideSelfDrops: true,
    kind: 'all', 收起: {} };
var 组顺序 = ['考古', '箱子', '实体', '方块', '钓鱼', '交易', '馈赠', '通用'];
function lootKindOf(type) {
    var text = String(type || '');
    var index = text.indexOf(':');
    return index >= 0 ? text.slice(index + 1) : text;
}
function 是交易表(row) {
    var type = lootKindOf(row.type);
    if (type === 'barter' || type === 'gift' || type === 'villager_trade') {
        return true;
    }
    return /(^|\/)(trade|trades|barter|bartering|gift|gifts)(\/|$)/.test(String(row.id || ''));
}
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
function 刷新两个库() {
    return Promise.all([loadRecipes(false), loadLoot(false)]).then(function () {
        renderRecipeList();
        renderLootList();
    });
}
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
function 行物品(行) {
    if (!行) {
        return '';
    }
    return 行.result_item || 行.icon_item || '';
}
// ==== 区块：战利品库：一行怎么画 ====
function 行html(row) {
    var 图标物 = 行物品(row);
    var icon = 图标物 && iconUrl(lookup(图标物))
        ? '<img class="rico" loading="lazy" src="' + esc(iconUrl(lookup(图标物))) + '" alt="">'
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
function 库收着(店, 键) {
    if (loot.query.trim()) {
        return false;
    }
    if (Object.prototype.hasOwnProperty.call(店.收起, 键)) {
        return !!店.收起[键];
    }
    return true;
}
// ==== 区块：战利品库：列表 / 筛选 / 分组 ====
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
var lootEdit = { model: null, rel: '', root: '', src: '', ns: 'cuihom', name: '' };
function lootTypeOfMode(mode) {
    var def = LOOT_TYPES[mode];
    return def ? def.type : 'minecraft:chest';
}
function lootFolderOfMode(mode) {
    var def = LOOT_TYPES[mode];
    return def ? def.folder : '';
}
// ==== 区块：读一张表 + 打开预览 ====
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
        var 表种类 = state.lootPreview.model.type;
        if (表种类 === 'minecraft:block' || 表种类 === 'minecraft:entity') {
            var 是方块 = 表种类 === 'minecraft:block';
            查方块名(row.id, function (名) {
                if (!名 || !state.lootPreview || state.lootPreview.row !== row) {
                    return;
                }
                // 标题上直接带中文名：从反查跳过来时一眼能对上"这是哪个方块/实体的表"
                $('lootTitle').textContent = row.id + ' · ' + 名;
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
function 次数(box, 空) {
    if (!box) {
        return 空 || '1';
    }
    return box.min === box.max ? String(box.min) : box.min + '~' + box.max;
}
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
// ==== 区块：预览：池 / 掉落行 / 概率 ====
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
// ==== 区块：载入编辑器 ====
function 装入战利品(model, detail, row) {
    var info = 拆战利品路径(detail.rel || row.rel || '');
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
// ==== 区块：编辑器渲染 ====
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
            '<button data-action="del-pool" class="danger" title="按住 0.7 秒，或按住 Shift 点，才删得掉">删池</button></div>' +
            池条件条(pool, index) +
            (rows || '<div class="hint">这个池子还没有掉落</div>') +
            '<button data-action="add-entry" style="margin-top:6px">加掉落</button>' +
            '</div>';
    }).join('');
}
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
var 函数短说 = {
    'minecraft:furnace_smelt': '按熔炉烧一遍再掉',
    'minecraft:explosion_decay': '被炸会减少甚至炸没',
    'minecraft:looting_enchant': '按抢夺等级多掉几个',
    'minecraft:limit_count': '超过上限就压下来',
    'minecraft:set_damage': '给掉落的耐久设个比例',
    'minecraft:enchant_randomly': '随机附魔',
    'minecraft:apply_bonus': '按时运等级加数量'
};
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
// ==== 区块：条件 / 附加 / nbt ====
function 附加下拉(rowIndex, 子号) {
    var 子属性 = 子号 === undefined || 子号 === null ? '' : ' data-child="' + 子号 + '"';
    var 选项 = Object.keys(可加附加).map(function (id) {
        var 说 = 函数短说[id] ? ' · ' + 函数短说[id] : '';
        return '<option value="' + id + '">' + esc((函数短名[id] || id) + 说) + '</option>';
    }).join('');
    return '<select class="loot-fn-add" data-add-fn="' + rowIndex + '"' + 子属性 + '>' +
        '<option value="">＋附加…</option>' + 选项 + '</select>';
}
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
function 条件标记(宿主) {
    if (宿主 && 宿主.pool !== undefined) {
        return ' data-pool-cond="' + 宿主.pool + '"';
    }
    return ' data-entry="' + 宿主.row + '"' + 子属性(宿主.child);
}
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
function 池条件条(pool, index) {
    var 列表 = pool.raw && Array.isArray(pool.raw.conditions) ? pool.raw.conditions : [];
    var 头 = 列表.length ? '' : '<span class="hint">无</span>';
    return '<div class="loot-cond-bar pool">池条件：' + 头 +
        条件片(列表, 条件标记({ pool: index })) + '</div>';
}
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
// ==== 区块：附魔（附魔书这类物品的 nbt 太难手写，给个下拉） ====
var 附魔缓存 = null;
function 取附魔们() {
    if (附魔缓存) {
        return Promise.resolve(附魔缓存);
    }
    return getJson('/api/enchantments').then(function (data) {
        附魔缓存 = (data && data.enchantments) || [];
        附魔版本 = (data && data.version) || '';
        return 附魔缓存;
    }).catch(function () {
        附魔缓存 = [];
        return 附魔缓存;
    });
}
var 附魔版本 = '';
var 附魔弹层 = { 层: null, 回调: null, 等级: 1 };
function 附魔弹层元素() {
    if (附魔弹层.层) {
        return 附魔弹层.层;
    }
    var 层 = document.createElement('div');
    层.id = 'enchPop';
    层.className = 'formula-pop';
    层.hidden = true;
    document.body.appendChild(层);
    层.addEventListener('click', function (event) {
        var 行 = event.target.closest('.ench-row[data-附魔]');
        if (!行 || event.target.closest('input[type="number"]')) {
            return;
        }
        var 勾 = 行.querySelector('.ench-check');
        var 级 = 行.querySelector('.ench-lvl');
        if (event.target !== 勾) {
            勾.checked = !勾.checked;   // 点一行就能勾上，不用非点小方块
        }
        if (级) {
            级.disabled = !勾.checked;
        }
        刷附魔计数(层);
    });
    层.addEventListener('input', function (event) {
        if (event.target.closest('.ench-lvl')) {
            刷附魔计数(层);
        }
    });
    层.addEventListener('change', function (event) {
        if (event.target.closest('.ench-check')) {
            var 行 = event.target.closest('.ench-row');
            var 级 = 行.querySelector('.ench-lvl');
            if (级) {
                级.disabled = !event.target.checked;
            }
            刷附魔计数(层);
        }
    });
    层.addEventListener('click', function (event) {
        if (!event.target.closest('#enchWrite')) {
            return;
        }
        var 挑 = 挑附魔(层);
        if (!挑.length) {
            $('banner').textContent = '一条都没勾：先点附魔那一行勾上，再填等级';
            return;
        }
        var 回调 = 附魔弹层.回调;
        关附魔弹层();
        if (回调) {
            回调(挑);
        }
    });
    附魔弹层.层 = 层;
    return 层;
}
// 把勾上的行收成 [{id, lvl}]
function 挑附魔(层) {
    var 出 = [];
    Array.prototype.forEach.call(层.querySelectorAll('.ench-row[data-附魔]'), function (行) {
        var 勾 = 行.querySelector('.ench-check');
        if (!勾 || !勾.checked) {
            return;
        }
        var 级框 = 行.querySelector('.ench-lvl');
        var 级 = Math.max(1, Math.min(255, parseInt(级框 && 级框.value, 10) || 1));
        出.push({ id: 行.getAttribute('data-附魔'), lvl: 级, 名: 行.getAttribute('data-名') || '' });
    });
    return 出;
}
function 刷附魔计数(层) {
    var 件 = 层.querySelector('#enchCount');
    if (!件) {
        return;
    }
    var 挑 = 挑附魔(层);
    件.textContent = 挑.length
        ? '选了 ' + 挑.length + ' 条：' + 挑.map(function (e) {
            return (e.名 || displayName(e.id)) + ' ' + e.lvl;
        }).join('、')
        : '一条都没勾：点一行勾上，右边填等级（每条可以不一样）';
}
function 关附魔弹层() {
    附魔弹层.回调 = null;
    if (附魔弹层.层) {
        附魔弹层.层.hidden = true;
    }
}
function 开附魔弹层(锚, 回调) {
    var 层 = 附魔弹层元素();
    // 等级输入放到每一行里（一件东西挂好几条附魔、每条等级还不一样）。
    // 以前等级框挤在标题里：标题 pointer-events:none（当标签用），输入框就点不动，
    // 而且一滚列表就被顶出视口 —— 别再把控件塞进 .formula-pop-head。
    层.innerHTML = '<div class="formula-pop-head">附魔' + '<span class="hint" id="enchVer"></span>' + '<span class="hint">勾一行 → 填等级 → 写入</span></div>' +
        '<div id="enchRows" class="ench-rows">正在读附魔…</div>' +
        '<div class="ench-foot"><span id="enchCount" class="hint">一条都没勾</span>' +
        '<button id="enchWrite" class="mini">写入</button></div>';
    层.hidden = false;
    附魔弹层.回调 = 回调;
    摆弹层(层, 锚);
    取附魔们().then(function (表) {
        var 行们 = document.getElementById('enchRows');
        if (!行们) {
            return;
        }
        行们.innerHTML = 表.length ? 表.map(function (附魔) {
            return '<div class="ench-row" data-附魔="' + esc(附魔.id) + '" data-名="' + esc(附魔.name) + '">' +
                '<input type="checkbox" class="ench-check">' +
                '<span class="nm">' + esc(附魔.name) + '</span>' +
                '<input type="number" class="ench-lvl" min="1" max="255" step="1" value="1" disabled>' +
                '</div>';
        }).join('') : '<div class="more">没读到附魔表（/api/enchantments）</div>';
        var 版 = document.getElementById('enchVer');
        if (版) {
            版.textContent = 附魔版本 ? 附魔版本 + ' 版' : '';
        }
        刷附魔计数(层);
        // 内容是异步填进来的：高度这会儿才定下来，重新摆一次，免得整条顶出窗口
        摆弹层(层, 锚);
    });
}
// 附魔书的 nbt 用 StoredEnchantments；剑、弓这类普通物品用 Enchantments。
function 附魔标签(物品id, 表) {
    var 键 = 物品id === 'minecraft:enchanted_book' ? 'StoredEnchantments' : 'Enchantments';
    var 条们 = (表 || []).filter(function (e) {
        return e && e.id;
    }).map(function (e) {
        var 级 = Math.max(1, Math.min(255, parseInt(e.lvl, 10) || 1));
        return '{id:"' + e.id + '",lvl:' + 级 + '}';
    });
    if (!条们.length) {
        return '';
    }
    return '{' + 键 + ':[' + 条们.join(',') + ']}';
}
// 右键 nbt 框：清空 / 附魔…（以后加「地图」这类点着写的，也挂这儿）
var nbt菜单 = { 框: null };
// 三个地方都有 nbt 框：战利品行、产物、候选行。读写各走各的，上层只认这三个方法。
function nbt宿主(框) {
    if (!框) {
        return null;
    }
    if (框.classList.contains('loot-nbt')) {
        var entry = 附加宿主({ target: 框 });
        if (!entry) {
            return null;
        }
        return {
            读: function () { return 读nbt(entry); },
            写: function (文本) { 写nbt(entry, 文本); },
            物品: function () { return entry.name || ''; },
            换物品: function (id) {
                entry.kind = 'minecraft:item';
                entry.name = id;
                if (entry.raw && typeof entry.raw === 'object') {
                    delete entry.raw.name;
                    delete entry.raw.value;
                }
                写nbt(entry, '');
            },
            // 原版宝藏图就是「minecraft:map + exploration_map 函数」，1.20.1 里没有 destination 字段
            加宝藏图: function () {
                entry.kind = 'minecraft:item';
                entry.name = 'minecraft:map';
                entry.raw = entry.raw && typeof entry.raw === 'object' ? entry.raw : {};
                delete entry.raw.name;
                delete entry.raw.value;
                var 函数们 = Array.isArray(entry.raw.functions) ? entry.raw.functions : [];
                var 剩下 = 函数们.filter(function (fn) {
                    return !(fn && fn.function === 'minecraft:exploration_map');
                });
                剩下.push({ function: 'minecraft:exploration_map', decoration: 'red_x',
                    zoom: 1, skip_existing_chunks: false });
                entry.raw.functions = 剩下;
            }
        };
    }
    if (框.id === 'outNbt') {
        var sel = state.data && state.data.sel;
        var out = sel ? state.data.outputs[sel.index] : null;
        return {
            读: function () { return 框.value; },
            写: function (文本) {
                框.value = 文本;
                框.dispatchEvent(new Event('input', { bubbles: true }));
            },
            物品: function () { return (out && out.id) || ''; },
            换物品: function (id) {
                if (out) {
                    out.id = id;
                    out.nbt = '';
                }
            }
        };
    }
    if (框.classList.contains('cand-nbt')) {
        var 行号 = parseInt(框.getAttribute('data-nbt'), 10);
        var 目标 = 候选目标();
        var 格 = 目标 ? cellAt(目标.kind, 目标.index) : null;
        var 件 = 格 && 格.items ? 格.items[行号] : null;
        return {
            读: function () { return 框.value; },
            写: function (文本) {
                框.value = 文本;
                框.dispatchEvent(new Event('input', { bubbles: true }));
            },
            物品: function () { return 件 ? core.拆物品(件).id : ''; },
            换物品: function (id) {
                if (格 && 格.items) {
                    格.items[行号] = core.拼物品(id, '');
                }
            }
        };
    }
    return null;
}
function nbt写后刷新(框) {
    if (框.classList.contains('loot-nbt')) {
        renderLootEdit();
    } else if (框.classList.contains('cand-nbt')) {
        renderCand();
    }
    updateJson();
}
function 关nbt菜单() {
    $('nbtMenu').hidden = true;
    nbt菜单.框 = null;
}
function 开nbt菜单(框, 事件) {
    var 宿主 = nbt宿主(框);
    if (!宿主) {
        return;
    }
    关闭菜单();
    关闭预览菜单();
    关闭嗅探菜单();
    nbt菜单.框 = 框;
    $('nbtMenuHead').textContent = 宿主.物品() ? displayName(宿主.物品()) : 'nbt';
    $('nbtMenu').hidden = false;
    摆菜单($('nbtMenu'), 事件.clientX, 事件.clientY);
}
function nbt清空() {
    var 框 = nbt菜单.框;
    var 宿主 = nbt宿主(框);
    关nbt菜单();
    if (!宿主) {
        return;
    }
    宿主.写('');
    nbt写后刷新(框);
    $('banner').textContent = 'nbt 清空了';
}
function nbt开附魔() {
    var 框 = nbt菜单.框;
    var 宿主 = nbt宿主(框);
    关nbt菜单();
    if (!宿主) {
        return;
    }
    var 物品 = 宿主.物品();
    开附魔弹层(框, function (表) {
        宿主.写(附魔标签(物品, 表));
        nbt写后刷新(框);
        $('banner').textContent = (物品 === 'minecraft:enchanted_book' ? '附魔书' : '这件物品') +
            '写进 ' + 表.length + ' 条附魔：' + 表.map(function (e) {
                return (e.名 || displayName(e.id)) + ' ' + e.lvl;
            }).join('、') + '（原来的 nbt 被这份替掉了）';
    });
}
// 地图：物品库里带 map 的都列出来（原版 + 模组自己加的地图物品）；
// 「宝藏图」只能往战利品表里挂，配方做不出真宝藏图，所以那样就不摆这一项。
function 地图选项们() {
    var 出 = [];
    var 见过 = {};
    (state.items || []).forEach(function (件) {
        var id = String(件 && 件.id ? 件.id : 件 || '');
        if (!id || 见过[id]) {
            return;
        }
        var 径 = id.split(':').pop();
        var 名 = displayName(id);
        if (!/(^map$|_map$|^map_|filled_map)/.test(径) && 名.indexOf('地图') < 0) {
            return;
        }
        见过[id] = 1;
        出.push({ id: id, 名: 名 });
    });
    出.sort(function (a, b) {
        return String(a.名).localeCompare(String(b.名), 'zh-Hans-CN');
    });
    return 出.slice(0, 8);
}
// 地图弹层：跟附魔同一个长相（图标 + 名字 + 副标），点一条就换
var 地图弹层 = { 层: null, 宿主: null, 框: null };
function 地图弹层元素() {
    if (地图弹层.层) {
        return 地图弹层.层;
    }
    var 层 = document.createElement('div');
    层.id = 'mapPop';
    层.className = 'formula-pop';
    层.hidden = true;
    document.body.appendChild(层);
    地图弹层.层 = 层;
    return 层;
}
function 关地图弹层() {
    if (地图弹层.层) {
        地图弹层.层.hidden = true;
    }
    地图弹层.宿主 = null;
    地图弹层.框 = null;
}
function 地图行(值, 名, 副, 图标) {
    return '<button class="formula-row" data-地图="' + esc(值) + '" title="' + esc(副 || 名) + '">' +
        (图标 || '<span class="tagmark">·</span>') +
        '<span class="nm">' + esc(名) + '</span>' +
        (副 ? '<span class="hint">' + esc(副) + '</span>' : '') + '</button>';
}
function 开地图弹层(锚, 宿主, 框) {
    var 层 = 地图弹层元素();
    var 项们 = 地图选项们();
    var html = '<div class="formula-pop-head">地图<span class="hint">滚轮滚，点外面关</span></div>';
    html += 地图行('__empty', '空地图', 'minecraft:map', iconMark('minecraft:map'));
    html += 地图行('__filled', '已填地图', '{map:0} 指到已有地图', iconMark('minecraft:filled_map'));
    // 宝藏图 = map + exploration_map 战利品函数。只有战利品表能挂函数，
    // 配方做出来的「宝藏图」是张空白地图，所以别的地方不摆这一项，但要说一声。
    if (宿主 && 宿主.加宝藏图) {
        html += 地图行('__treasure', '宝藏图', '战利品表', iconMark('minecraft:map'));
    } else {
        html += '<button class="formula-row disabled" data-地图="__treasure_no" ' +
            'title="宝藏图靠 exploration_map 战利品函数生成，配方里做不出真的；把这张纸挂到战利品表上才行">' +
            iconMark('minecraft:map') +
            '<span class="nm">宝藏图</span><span class="hint">只有战利品表能挂</span></button>';
    }
    if (项们.length) {
        html += '<div class="formula-pop-head">库里的地图物品<span class="hint">' +
            项们.length + ' 个</span></div>';
        html += 项们.map(function (项) {
            return 地图行('id:' + 项.id, 项.名, 项.id, iconMark(项.id));
        }).join('');
    }
    层.innerHTML = html;
    层.hidden = false;
    地图弹层.宿主 = 宿主;
    地图弹层.框 = 框;
    摆弹层(层, 锚);
}
function 用地图项(值) {
    var 宿主 = 地图弹层.宿主;
    var 框 = 地图弹层.框;
    关地图弹层();
    if (!宿主 || !框) {
        return;
    }
    if (值 === '__treasure_no') {
        banner.textContent = '宝藏图靠 exploration_map 这个「战利品函数」生成：' +
            '把它挂到战利品表里（或直接用宝藏图原版战利品表），配方里做出来只是张空白地图';
        return;
    }
    if (值 === '__treasure') {
        if (!宿主.加宝藏图) {
            return;
        }
        宿主.加宝藏图();
        nbt写后刷新(框);
        $('banner').textContent = '换成宝藏图：minecraft:map + exploration_map（战利品表里才认）';
        return;
    }
    var id = 值 === '__empty' ? 'minecraft:map'
        : 值 === '__filled' ? 'minecraft:filled_map'
        : 值.indexOf('id:') === 0 ? 值.slice(3) : '';
    if (!id || !宿主.换物品) {
        return;
    }
    宿主.换物品(id);
    if (id === 'minecraft:filled_map') {
        // 已填地图必须带 map 编号，不然游戏里是张没内容的纸；先给 0，要别的自己改数字
        宿主.写('{map:0}');
    }
    nbt写后刷新(框);
    $('banner').textContent = '换成：' + displayName(id) +
        (id === 'minecraft:filled_map' ? '（nbt 里先写了 {map:0}，改成你那张图的编号）' : '');
}
function nbt开地图() {
    var 框 = nbt菜单.框;
    var 宿主 = nbt宿主(框);
    关nbt菜单();
    if (!宿主) {
        return;
    }
    开地图弹层(框, 宿主, 框);
}function 要附魔(entry) {
    return !!entry && entry.name === 'minecraft:enchanted_book';
}
function 附魔按钮(entry, rowIndex, 子号) {
    return '<button class="formula-pick" data-field="enchOpen" data-entry="' + rowIndex + '"' +
        子属性(子号) + ' title="不用手写 nbt，点开选附魔和等级">附魔 <span class="caret">▾</span></button>';
}
function nbt条(entry, rowIndex, 子号) {
    var 行 = '<label class="loot-nbt-bar">nbt ' +
        '<input class="loot-nbt" data-field="lootNbt" data-entry="' + rowIndex + '"' +
        子属性(子号) + ' spellcheck="false" placeholder="可留空；填了就是 set_nbt，比如 {display:{Name:\'…\'}}" value="' +
        esc(读nbt(entry)) + '"></label>';
    // 需要点着写的小工具都排在 nbt 框右边，一样高，不另占一行
    var 钮们 = [];
    if (LootCore.是配方纸(entry)) {
        钮们.push(配方纸按钮(LootCore.读配方卡(读nbt(entry)),
            'data-field="lootFormulaPick" data-entry="' + rowIndex + '"' + 子属性(子号)));
    }
    if (要附魔(entry)) {
        钮们.push(附魔按钮(entry, rowIndex, 子号));
    }
    return 钮们.length ? '<div class="nbt-line">' + 行 + 钮们.join('') + '</div>' : 行;
}
// ==== 区块：配方纸 ====
// 配方纸要写 Formula，id 只有配方 json 里才有，让人手敲等于逼他背 id；所以这一条
// 不给 nbt 输入框，改成一个「产物名」下拉，选中就把 Formula 和 Result 快照写好。
// 要卡的配方写配方 json 里的 formula，不要卡的写配方 id（和 WorkbenchRecipes.byFormula 一致）。
function 配方纸选项们() {
    var 出 = [];
    (state.recipes || []).forEach(function (recipe) {
        var 键 = recipe.type === 'cuihom:workbench'
            ? String(recipe.formula || recipe.id || '') : '';
        if (!键) {
            return;
        }
        for (var i = 0; i < 出.length; i++) {
            if (出[i].value === 键) {
                return;
            }
        }
        var 名 = recipe.result_item ? displayName(recipe.result_item) : '';
        出.push({ value: 键, 名: 名 || 键, 产物: String(recipe.result_item || ''),
            要卡: !!recipe.formula });
    });
    出.sort(function (a, b) {
        return a.名.localeCompare(b.名, 'zh-Hans-CN');
    });
    // 同一个产物可能有好几条配方（要纸的、不要纸的），名字撞了就补上配方 id 的短名，
    // 别让人对着两个「青铜锭」猜哪个是哪个
    var 次数 = {};
    出.forEach(function (选项) {
        次数[选项.名] = (次数[选项.名] || 0) + 1;
    });
    出.forEach(function (选项) {
        选项.屏 = 次数[选项.名] > 1
            ? 选项.名 + ' · ' + 选项.value.replace(/^.*[:/]/, '')
            : 选项.名;
    });
    return 出;
}
// 当前值对应配方库里的哪一条；找不到就 null（卡上的 id 可能已经不在库里了）。
// 按钮和弹层都按它的「屏」显示，别再各自拼字符串。
function 配方卡选项(值) {
    var 命中 = null;
    配方纸选项们().forEach(function (选项) {
        if (选项.value === 值) {
            命中 = 选项;
        }
    });
    return 命中;
}
var 配方弹层 = { 层: null, 回调: null };
// 把弹层摆在按钮下面；下面放不下就翻到上面，再放不下就贴着窗口边（最多 60vh，剩下自己滚）
function 摆弹层(层, 锚) {
    var 留 = 8;
    var 框 = 锚.getBoundingClientRect();
    var 宽 = 层.offsetWidth || 300;
    var 高 = 层.offsetHeight || 240;
    var x = Math.min(框.left, window.innerWidth - 宽 - 留);
    var y = 框.bottom + 4;
    if (y + 高 > window.innerHeight - 留) {
        y = 框.top - 高 - 4;
    }
    y = Math.max(留, Math.min(y, window.innerHeight - 高 - 留));
    层.style.left = Math.max(留, Math.round(x)) + 'px';
    层.style.top = Math.round(y) + 'px';
}
function 配方弹层元素() {
    if (配方弹层.层) {
        return 配方弹层.层;
    }
    var 层 = document.createElement('div');
    层.id = 'formulaPop';
    层.className = 'formula-pop';
    层.hidden = true;
    document.body.appendChild(层);
    层.addEventListener('click', function (event) {
        var 行 = event.target.closest('[data-公式]');
        if (!行) {
            return;
        }
        var 值 = 行.getAttribute('data-公式');
        var 回调 = 配方弹层.回调;
        关配方弹层();
        if (回调) {
            回调(值);
        }
    });
    配方弹层.层 = 层;
    return 层;
}
function 关配方弹层() {
    配方弹层.回调 = null;
    if (配方弹层.层) {
        配方弹层.层.hidden = true;
    }
}
function 开配方弹层(锚, 当前, 回调) {
    var 层 = 配方弹层元素();
    var 选项们 = 配方纸选项们();
    var html = '<div class="formula-pop-head">这张纸对应哪条配方' +
        '<span class="hint">滚轮滚，点外面关</span></div>';
    if (!选项们.length) {
        html += '<div class="more">没读到配方库（/api/recipes），刷新一下再试</div>';
    } else {
        html += '<button class="formula-row' + (!当前 ? ' on' : '') + '" data-公式="">' +
            '<span class="tagmark">·</span><span class="nm">（不绑：空白配方纸）</span></button>' +
            选项们.map(function (选项) {
                return '<button class="formula-row' + (选项.value === 当前 ? ' on' : '') +
                    '" data-公式="' + esc(选项.value) + '">' + iconMark(选项.产物) +
                    '<span class="nm">' + esc(选项.屏) + '</span>' +
                    (选项.要卡 ? '<span class="rgate" title="这条合成要配方纸">纸</span>' : '') +
                    '</button>';
            }).join('');
    }
    层.innerHTML = html;
    层.hidden = false;
    配方弹层.回调 = 回调;
    摆弹层(层, 锚);
}
// 按钮本身不存值，值永远写在条目的 set_nbt 里；点开弹层才改。
// 长得跟「附魔」那个一样：一行小按钮，不加图标，别单独占一行。
function 配方纸按钮(值, 额外属性) {
    var 选中 = 配方卡选项(值);
    var 名 = 选中 ? '配方纸·' + 选中.屏 : '配方纸';
    return '<button class="formula-pick" ' + (额外属性 || '') +
        ' title="点开选这张纸对应哪条配方（当前：' + (选中 ? 选中.屏 : '没选') + '）">' +
        '<span class="nm">' + esc(名) + '</span><span class="caret">▾</span></button>';
}
function 掉落细项(entry, rowIndex, 子号, 展开) {
    var 有nbt = !!读nbt(entry);
    var nbt块 = 展开 ? nbt条(entry, rowIndex, 子号)
        : (有nbt ? '<span class="loot-more" title="这一条带 nbt（配方纸的配方也在这里改）；点它展开">nbt</span>' : '');
    return '<div class="loot-extra">' + 条件条(entry, rowIndex, 子号) +
        附加条(entry, rowIndex, 子号) + nbt块 + '</div>';
}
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
function 掉落宿主(事件) {
    var 池号 = 事件.target.getAttribute('data-pool-cond');
    if (池号 !== null && 池号 !== undefined && 池号 !== '') {
        var 池 = lootEdit.model && lootEdit.model.pools[parseInt(池号, 10)];
        return 池 || null;
    }
    return 附加宿主(事件);
}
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
function 子条目行(子, 父号, 子号, 池号) {
    var 选中 = state.lootSel && state.lootSel.pool === 池号 &&
        state.lootSel.entry === 父号 && state.lootSel.child === 子号;
    var 图标 = 条目图标(子);
    var 名前 = 子.name ? 条目名字(子) : '空位';
    var 提示 = 子.name ? 子.name : '这一条还是空的：右边选好物品再点这里';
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
        '">' +
        '<span class="kid-dash">└</span>' +
        '<button class="loot-item" data-action="pick-child" data-entry="' + 父号 +
        '" data-child="' + 子号 + '" title="' + esc(提示) + '">' + 图标 +
        '<span class="nm">' + esc(名前) + '</span></button>' + 徽章 +
        '<label class="x">数量 <input type="number" step="1" min="1" data-field="kidCountMin"' +
        ' data-entry="' + 父号 + '" data-child="' + 子号 + '" value="' + 子.countMin + '"> ~ ' +
        '<input type="number" step="1" min="1" data-field="kidCountMax" data-entry="' + 父号 +
        '" data-child="' + 子号 + '" value="' + 子.countMax + '"></label>' +
        '<button data-action="del-child" data-entry="' + 父号 + '" data-child="' + 子号 +
        '" title="按住 0.7 秒，或按住 Shift 点，才删得掉">×</button></div>';
    if (选中) {
        行 += '<div class="loot-kid-fn">' + 掉落细项(子, 父号, 子号, true) + '</div>';
    }
    return 行;
}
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
// ==== 区块：编辑器里的条目行 ====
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
    var head;
    if (name) {
        head = '<button class="loot-item" title="' + esc(name) + '" data-action="pick" data-entry="' +
            rowIndex + '">' + icon + '<span class="nm">' + esc(label) + '</span></button>';
    } else if (分组) {
        head = '<span class="loot-kind" title="里面几条子条目；点一下选中这一组" ' +
            'data-action="pick" data-entry="' + rowIndex + '" style="cursor:pointer">里面 ' +
            孩子们.length + ' 条</span>';
    } else if (entry.kind === 'minecraft:empty') {
        head = '<span class="loot-kind">' + esc(label) + '</span>';
    } else {
        head = '<span class="loot-empty" data-action="pick" data-entry="' + rowIndex +
            '" title="先在右边选好物品，再点这里就填进来；按住 Shift 点是清空；' +
            '这条空着不会写进 json" style="cursor:pointer">空位</span>';
    }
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
    var 子html = '';
    if (分组) {
        子html = '<div class="loot-kids-edit">' +
            孩子们.map(function (子, 子号) {
                return 子条目行(子, rowIndex, 子号, poolIndex);
            }).join('') +
            '<button class="loot-kid-add" data-action="add-child" data-entry="' + rowIndex +
            '">＋ 加一条</button></div>';
    }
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
        '" data-pool="' + poolIndex + '">' +
        条目类型下拉(entry, rowIndex) + head +
        (分组 ? '<span class="loot-pct-edit dim" title="这一条不是按权重抽的">' + 组说明 + '</span>'
            : '<label class="x" title="这一条在池子里的权重；单次被抽中的机会约 ' +
              概率文本(entry, 总权重) + '">权重 <input type="number" step="1" min="1" ' +
              'data-field="weight" value="' + entry.weight + '"></label>') +
        数量框 + 标记 +
        '<button data-action="del-entry" data-entry="' + rowIndex + '" title="按住 0.7 秒，或按住 Shift 点，才删得掉">×</button>' +
        (可改 ? (sel ? 掉落细项(entry, rowIndex, null, true) : '')
            : (sel ? '<div class="loot-extra">' + 条件条(entry, rowIndex) + '</div>' : '')) +
        子html + '</div>';
}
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
// ==== 区块：存盘（json / payload） ====
function 战利品json() {
    if (!lootEdit.model) {
        return {};
    }
    return LootCore.拼(lootEdit.model);
}
function 战利品payload() {
    var name = ($('name').value || '').trim() || 'loot_table';
    var folder = String($('lootFolder').value || '').trim();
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