(function (global) {
    'use strict';
    function 数(value, fallback) {
        var n = Number(value);
        return isFinite(n) ? n : fallback;
    }
    function 克隆(value) {
        return value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : {};
    }
    function 读区间(value, fallback) {
        if (typeof value === 'number') {
            return { mode: 'fixed', min: value, max: value };
        }
        if (value && typeof value === 'object') {
            var min = 数(value.min, fallback);
            return { mode: 'range', min: min, max: 数(value.max, min) };
        }
        return { mode: 'fixed', min: fallback, max: fallback };
    }
    function 写区间(box, fallback) {
        if (!box) {
            return fallback;
        }
        if (box.mode === 'range' && box.min !== box.max) {
            return { type: 'minecraft:uniform', min: box.min, max: box.max };
        }
        return box.min;
    }
    var 组类 = {
        'minecraft:alternatives': 1,
        'minecraft:group': 1,
        'minecraft:sequence': 1
    };
    function 是组(kind) {
        return !!组类[kind || ''];
    }
    // 配方纸：卡本身是空壳，认哪条配方全靠 NBT 里的 Formula；Result 只是产物快照，
    // 用来在提示里显示这张卡是干什么的。两个 id 都只有配方 json 里才有，
    // 所以拼字符串这一步放这里，界面和自测共用一份。
    var 配方纸 = 'cuihom:formula';
    function 是配方纸(entry) {
        return !!entry && entry.kind === 'minecraft:item' && entry.name === 配方纸;
    }
    function 配方卡标签(formulaId, resultItem) {
        var id = String(formulaId || '');
        if (!id) {
            return '';
        }
        var 尾 = resultItem ? ',Result:{id:"' + String(resultItem) + '",Count:1b}' : '';
        return '{Formula:"' + id + '"' + 尾 + '}';
    }
    function 读配方卡(tag) {
        var 匹配 = /Formula\s*:\s*"([^"]+)"/.exec(String(tag || ''));
        return 匹配 ? 匹配[1] : '';
    }
    function 读数量(entry) {
        var functions = Array.isArray(entry.functions) ? entry.functions : [];
        for (var i = 0; i < functions.length; i++) {
            var fn = functions[i];
            if (!fn || typeof fn !== 'object') {
                continue;
            }
            if (fn.function !== 'minecraft:set_count' || fn.add) {
                continue;
            }
            var count = fn.count;
            if (typeof count === 'number') {
                return { mode: 'fixed', min: count, max: count, has: true };
            }
            if (count && typeof count === 'object') {
                var min = 数(count.min, 1);
                return { mode: 'range', min: min, max: 数(count.max, min), has: true };
            }
        }
        return { mode: 'fixed', min: 1, max: 1, has: false };
    }
    function 无setCount(entry) {
        if (!Array.isArray(entry.functions)) {
            return [];
        }
        return entry.functions.filter(function (fn) {
            return !(fn && fn.function === 'minecraft:set_count' && !fn.add);
        });
    }
    function 解析条目(entry) {
        var raw = 克隆(entry);
        var type = String(raw.type || 'minecraft:item');
        var name = '';
        if (type === 'minecraft:item' || type === 'minecraft:tag') {
            name = String(raw.name || '');
        } else if (type === 'minecraft:loot_table') {
            name = String(raw.value || '');
        }
        var count = 读数量(raw);
        var 条 = {
            kind: type,
            name: name,
            weight: 数(raw.weight, 1),
            countMode: count.mode,
            countMin: count.min,
            countMax: count.max,
            raw: raw
        };
        if (是组(type)) {
            var 孩子们 = Array.isArray(raw.children) ? raw.children : [];
            条.children = 孩子们.map(解析条目);
        }
        return 条;
    }
    function 拼子条目(entry) {
        var out = 拼条目(entry);
        delete out.weight;
        return out;
    }
    function 拼条目(entry) {
        var out = 克隆(entry.raw);
        var type = entry.kind || 'minecraft:item';
        out.type = type;
        if (type === 'minecraft:item' || type === 'minecraft:tag') {
            out.name = entry.name || '';
        } else if (type === 'minecraft:loot_table') {
            out.value = entry.name || '';
        } else {
            delete out.name;
            delete out.value;
        }
        if (是组(type)) {
            out.children = (Array.isArray(entry.children) ? entry.children : [])
                .filter(有物品).map(拼子条目);
            delete out.weight;
        } else {
            delete out.children;
            if (entry.weight && entry.weight !== 1) {
                out.weight = entry.weight;
            } else {
                delete out.weight;
            }
        }
        var rest = 无setCount(out);
        var min = 数(entry.countMin, 1);
        var max = 数(entry.countMax, min);
        if (min !== 1 || max !== 1) {
            var count = min === max ? min : { type: 'minecraft:uniform', min: min, max: max };
            rest.push({ function: 'minecraft:set_count', count: count });
        }
        if (rest.length) {
            out.functions = rest;
        } else {
            delete out.functions;
        }
        return out;
    }
    function 解析(json) {
        var raw = 克隆(json);
        var pools = Array.isArray(raw.pools) ? raw.pools : [];
        return {
            type: String(raw.type || ''),
            randomSequence: String(raw.random_sequence || ''),
            pools: pools.map(function (pool) {
                var source = 克隆(pool);
                var entries = Array.isArray(source.entries) ? source.entries : [];
                var rolls = 读区间(source.rolls, 1);
                var bonus = 读区间(source.bonus_rolls, 0);
                return {
                    rolls: rolls,
                    bonus: bonus,
                    entries: entries.map(解析条目),
                    raw: source
                };
            }),
            raw: raw
        };
    }
    function 有物品(entry) {
        var kind = entry.kind || 'minecraft:item';
        if (kind === 'minecraft:item' || kind === 'minecraft:tag' || kind === 'minecraft:loot_table') {
            return !!String(entry.name || '').trim();
        }
        if (是组(kind)) {
            return (Array.isArray(entry.children) ? entry.children : []).some(有物品);
        }
        return true;
    }
    function 拼(model) {
        var out = 克隆(model.raw);
        out.type = model.type || 'minecraft:chest';
        if (model.randomSequence) {
            out.random_sequence = model.randomSequence;
        } else {
            delete out.random_sequence;
        }
        out.pools = (model.pools || []).map(function (pool) {
            var built = 克隆(pool.raw);
            built.rolls = 写区间(pool.rolls, 1);
            var bonus = 写区间(pool.bonus, 0);
            if (bonus === 0 && !('bonus_rolls' in pool.raw)) {
                delete built.bonus_rolls;
            } else {
                built.bonus_rolls = bonus;
            }
            built.entries = (pool.entries || []).filter(有物品).map(拼条目);
            return built;
        });
        return out;
    }
    function 新建(type, sequence) {
        return 解析({
            type: type || 'minecraft:chest',
            random_sequence: sequence || '',
            pools: []
        });
    }
    global.LootCore = {
        解析: 解析,
        拼: 拼,
        新建: 新建,
        读区间: 读区间,
        解析条目: 解析条目,
        是组: 是组,
        配方纸物品: 配方纸,
        是配方纸: 是配方纸,
        配方卡标签: 配方卡标签,
        读配方卡: 读配方卡
    };
})(window);
