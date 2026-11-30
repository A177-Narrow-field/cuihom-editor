/* 战利品表（loot table）的读写：解析成界面能编辑的形状，再拼回 json。

   一条原则：界面上没给出来的字段（conditions、别的 functions、nbt…）原样留着，
   只在保存时改界面上真的动过的那几个。所以每个池子、每条掉落都挂着一份 raw。 */
(function (global) {
    'use strict';

    function 数(value, fallback) {
        var n = Number(value);
        return isFinite(n) ? n : fallback;
    }

    function 克隆(value) {
        return value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : {};
    }

    // rolls / bonus_rolls 可以是数字，也可以是 {"type":"minecraft:uniform","min":..,"max":..}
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

    // 组类条目：children 里是好几条子掉落
    var 组类 = {
        'minecraft:alternatives': 1,
        'minecraft:group': 1,
        'minecraft:sequence': 1
    };

    function 是组(kind) {
        return !!组类[kind || ''];
    }

    // 数量可能写在 set_count 里：数字、{min,max}、或者带 type 的区间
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

    // 去掉 set_count，别的函数留着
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
        // 其中一种 / 全都给 / 按顺序给：里面的 children 也解析成能编辑的条目
        if (是组(type)) {
            var 孩子们 = Array.isArray(raw.children) ? raw.children : [];
            条.children = 孩子们.map(解析条目);
        }
        return 条;
    }

    // 组里的子条目没有权重（也不该写进 json），数量/函数照旧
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
            // 组类条目按条件/顺序走，原版不认权重，别写一个没用的字段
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

    // 没选物品的条目跳过：写进 json 游戏会报 "name" 缺省，和配方里空格子一样不写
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
            // 原版考古表里明写着 bonus_rolls: 0.0，没别的用也不能平白删掉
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

    // 新表：照原版考古表的形状起个头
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
        // 预览要把 alternatives / group 里的 children 也展开，得能单独解析一条
        解析条目: 解析条目,
        是组: 是组
    };
})(window);
