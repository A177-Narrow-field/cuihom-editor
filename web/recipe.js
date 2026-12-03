/* 配方数据模型与 json 互转。这个文件不碰 DOM，浏览器和 node 都能用。 */
(function (root) {
    'use strict';

    // 编辑模式：原版合成（3×3）+ 原版烹饪 + 锻造台，然后是萃纮的工匠台（5×5）和修理台。
    // 顺序照玩家的直觉走：先原版那几种，再本模组自己的台子
    var MODES = {
        'vanilla-shaped': {
            type: 'minecraft:crafting_shaped', shaped: true, size: 3, folder: 'vanilla',
            label: '原版 · 工作台有形状'
        },
        'vanilla-shapeless': {
            type: 'minecraft:crafting_shapeless', shaped: false, size: 3, folder: 'vanilla',
            label: '原版 · 工作台无形状'
        },
        // 四种烹饪共用一个样子：一格原料 + 一个产物 + 经验 + 时间
        'vanilla-smelting': {
            type: 'minecraft:smelting', shaped: false, size: 1, folder: 'vanilla',
            layout: 'cooking', label: '原版 · 熔炉'
        },
        'vanilla-blasting': {
            type: 'minecraft:blasting', shaped: false, size: 1, folder: 'vanilla',
            layout: 'cooking', label: '原版 · 高炉'
        },
        'vanilla-smoking': {
            type: 'minecraft:smoking', shaped: false, size: 1, folder: 'vanilla',
            layout: 'cooking', label: '原版 · 烟熏炉'
        },
        'vanilla-campfire': {
            type: 'minecraft:campfire_cooking', shaped: false, size: 1, folder: 'vanilla',
            layout: 'cooking', label: '原版 · 营火'
        },
        // 锻造台：模板 + 底材 + 附加，三个有名有姓的槽
        'vanilla-smithing': {
            type: 'minecraft:smithing_transform', shaped: false, size: 1, folder: 'vanilla',
            layout: 'smithing', slots: 3, label: '原版 · 锻造台'
        },
        // 切石机：一格原料 + 一个产物 + 数量，没有经验和时间
        'vanilla-stonecutting': {
            type: 'minecraft:stonecutting', shaped: false, size: 1, folder: 'vanilla',
            layout: 'cutting', label: '原版 · 切石机'
        },
        'workbench-shaped': {
            type: 'cuihom:workbench', shaped: true, size: 5, folder: 'workbench',
            label: '工匠台 · 有形状'
        },
        'workbench-shapeless': {
            type: 'cuihom:workbench', shaped: false, size: 5, folder: 'workbench',
            label: '工匠台 · 无形状'
        },
        // 修理台：不是合成，是"这个物品拿什么修、每份修多少"，一个目标 + 一串材料
        repair: {
            type: 'cuihom:repair', shaped: false, size: 1, folder: 'repair',
            layout: 'repair', label: '修理台 · 修复规则'
        }
    };

    // 锻造台三个槽的名字，顺序就是 json 里的字段顺序
    var SMITHING_SLOTS = ['template', 'base', 'addition'];
    var SMITHING_LABELS = ['模板', '基座', '附加'];

    var LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    var ID_PATTERN = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;

    // 一个模式有几格：网格是 size²，烹饪 1 格，锻造 3 格
    function slotCount(mode) {
        var def = MODES[mode];
        if (def.slots) {
            return def.slots;
        }
        return def.size * def.size;
    }

    function layoutOf(mode) {
        var def = MODES[mode];
        return def.layout || (def.shaped ? 'grid' : 'shapeless');
    }

    function isWorkbench(mode) {
        return MODES[mode].type === 'cuihom:workbench';
    }

    function centerIndex(mode) {
        var size = MODES[mode].size;
        return Math.floor(size / 2) * size + Math.floor(size / 2);
    }

    function emptyChar(mode) {
        return isWorkbench(mode) ? '.' : ' ';
    }

    function createState(mode) {
        var count = slotCount(mode);
        var cells = [];
        for (var i = 0; i < count; i++) {
            cells.push(null);
        }
        return {
            mode: mode,
            name: 'new_recipe',
            formula: '',
            formulaOn: false,
            cells: cells,
            center: { cell: null, count: 1, consume: true, inherit: true },
            shapeless: [],
            outputs: [],
            // 烹饪的两个数字：经验、时间（tick）
            cooking: { experience: 0.35, time: 200 },
            // 修理台：每份修多少（ratio 按耐久上限百分比 / batch 固定点数）、
            // 最低台子等级、每份经验；一件物品只写一条规则
            repair: {
                mode: 'ratio', ratio: 0.25, batch: 80,
                minTier: 1, xpKind: 'points', xp: 0, tag: ''
            },
            // 网格、烹饪、锻造都是点格子；只有无形状用材料行
            sel: { kind: layoutOf(mode) === 'shapeless' ? 'shapeless' : 'cell', index: 0 },
            // 目标 json 是哪套写法（1.20.1 / 1.20.5+ / 1.21+），保存时照着写回去
            json形状: { 字段: 'item', 烹饪结果对象: false, 烹饪时间: true }
        };
    }

    function makeCell(items, count) {
        return { items: items.slice(), count: count || 1 };
    }

    function cellItems(cell) {
        return cell && cell.items ? cell.items.filter(Boolean) : [];
    }

    function isEmptyCell(cell) {
        return cellItems(cell).length === 0;
    }

    // 带 nbt 的物品在 items 里写成 "id\u0001nbt"：配料之间的 \u0001 分隔只在这层用，
    // 对外还是原来的字符串（好多地方拿 items 直接比、直接拼）
    var NBT分隔 = '\u0001';

    function 拆物品(key) {
        key = String(key || '');
        var i = key.indexOf(NBT分隔);
        return i < 0 ? { id: key, nbt: '' } : { id: key.slice(0, i), nbt: key.slice(i + 1) };
    }

    function 拼物品(id, nbt) {
        var 清 = typeof nbt === 'string' ? nbt.trim() : (nbt ? JSON.stringify(nbt) : '');
        return 清 ? id + NBT分隔 + 清 : id;
    }

    // 一格材料转成 json 片段：单物品用 {item}，带 nbt 用 forge:nbt，多物品用数组
    function 一件Json(key) {
        var 件 = 拆物品(key);
        if (件.id.charAt(0) === '#') {
            return { tag: 件.id.slice(1) };
        }
        return 件.nbt ? { type: 'forge:nbt', item: 件.id, nbt: 件.nbt } : { item: 件.id };
    }

    function ingredientJson(items, 字符串式) {
        // 1.21.2 起 Ingredient 可以写成纯字符串，模组的 json 多半也这么写；
        // 这条配方原来用哪种就照哪种写回去（带 nbt 的只能写对象）
        function 出(key) {
            if (字符串式 && !拆物品(key).nbt) {
                return 拆物品(key).id;
            }
            return 一件Json(key);
        }
        if (items.length === 1) {
            return 出(items[0]);
        }
        return items.map(出);
    }

    function entryJson(cell, mode, 字符串式) {
        var items = cellItems(cell);
        var out = {};
        if (isWorkbench(mode)) {
            if (items.length > 1) {
                out.ingredient = ingredientJson(items, 字符串式);
            } else {
                var single = ingredientJson(items, 字符串式);
                out = single;
            }
            if (cell.count > 1) {
                out.count = cell.count;
            }
            return out;
        }
        return ingredientJson(items, 字符串式);
    }

    function bbox(state) {
        var def = MODES[state.mode];
        var size = def.size;
        var minRow = size, maxRow = -1, minCol = size, maxCol = -1;
        for (var row = 0; row < size; row++) {
            for (var col = 0; col < size; col++) {
                if (isEmptyCell(state.cells[row * size + col])) {
                    continue;
                }
                if (row < minRow) { minRow = row; }
                if (row > maxRow) { maxRow = row; }
                if (col < minCol) { minCol = col; }
                if (col > maxCol) { maxCol = col; }
            }
        }
        return { minRow: minRow, maxRow: maxRow, minCol: minCol, maxCol: maxCol };
    }

    function shapedJson(state, warnings) {
        var def = MODES[state.mode];
        var size = def.size;
        var empty = emptyChar(state.mode);
        var workbench = isWorkbench(state.mode);
        var box = workbench ? { minRow: 0, maxRow: size - 1, minCol: 0, maxCol: size - 1 } : bbox(state);
        if (box.maxRow < box.minRow) {
            warnings.push('配方里还没有放任何材料');
            return { pattern: [], key: {} };
        }
        var keyBySignature = {};
        var key = {};
        var pattern = [];
        for (var row = box.minRow; row <= box.maxRow; row++) {
            var line = '';
            for (var col = box.minCol; col <= box.maxCol; col++) {
                var index = row * size + col;
                if (workbench && index === centerIndex(state.mode)) {
                    line += empty;
                    continue;
                }
                var cell = state.cells[index];
                if (isEmptyCell(cell)) {
                    line += empty;
                    continue;
                }
                var signature = cellItems(cell).slice().sort().join('|') + '#' + cell.count;
                var letter = keyBySignature[signature];
                if (!letter) {
                    if (Object.keys(key).length >= LETTERS.length) {
                        warnings.push('材料种类超过 26 种，超出的格子会被丢掉');
                        line += empty;
                        continue;
                    }
                    letter = LETTERS.charAt(Object.keys(key).length);
                    keyBySignature[signature] = letter;
                    key[letter] = entryJson(cell, state.mode, (state.json形状 || {}).材料字符串);
                }
                line += letter;
            }
            pattern.push(line);
        }
        return { pattern: pattern, key: key };
    }

    function shapelessJson(state, warnings) {
        var list = [];
        for (var i = 0; i < state.shapeless.length; i++) {
            var cell = state.shapeless[i];
            if (isEmptyCell(cell)) {
                continue;
            }
            if (isWorkbench(state.mode)) {
                list.push(entryJson(cell, state.mode, (state.json形状 || {}).材料字符串));
            } else {
                var repeats = Math.max(1, cell.count || 1);
                for (var n = 0; n < repeats; n++) {
                    list.push(entryJson(cell, state.mode, (state.json形状 || {}).材料字符串));
                }
            }
        }
        if (!list.length) {
            warnings.push('配方里还没有放任何材料');
        }
        return list;
    }

    function outputsJson(state, warnings) {
        var list = [];
        // 1.20.5 起产物里的字段从 item 改成 id；这条配方原来怎么写，就照着写回去
        var 字段 = (state.json形状 && state.json形状.字段) === 'id' ? 'id' : 'item';
        for (var i = 0; i < state.outputs.length; i++) {
            var out = state.outputs[i];
            if (!out || !out.id) {
                continue;
            }
            var entry = { count: Math.max(1, out.count || 1) };
            entry[字段] = out.id;
            if (out.nbt && out.nbt.trim()) {
                entry.nbt = out.nbt.trim();
            }
            list.push(entry);
        }
        if (!list.length) {
            warnings.push('还没有设置产物');
        }
        return list;
    }

    // 配方纸是闸口：只有勾了“特殊合成”才写 formula，写了才要求配方槽里对得上。
    // 不勾就是普通合成，不写 formula，谁都能做。
    function applyGate(state, json, warnings) {
        if (!isWorkbench(state.mode) || !state.formulaOn) {
            return;
        }
        var formula = String(state.formula || '').trim();
        if (!formula) {
            warnings.push('勾了“特殊合成”却没填配方纸 id，生成出来还是普通合成，谁都能做');
            return;
        }
        if (!ID_PATTERN.test(formula)) {
            warnings.push('配方纸 id 要写成 namespace:path，比如 cuihom:shenghu_jian');
            return;
        }
        json.formula = formula;
    }

    var COOKING_TYPES = [
        'minecraft:smelting', 'minecraft:blasting',
        'minecraft:smoking', 'minecraft:campfire_cooking'
    ];

    // 第一个有内容的产物：烹饪和锻造都只认一个产物
    function firstOutput(state) {
        for (var i = 0; i < state.outputs.length; i++) {
            var out = state.outputs[i];
            if (out && out.id) {
                return out;
            }
        }
        return null;
    }

    function cookingNumber(value, fallback) {
        var number = Number(value);
        return isFinite(number) ? number : fallback;
    }

    // 熔炉这类：一格原料 + 一个产物 + 经验 + 时间；原版的 result 是字符串不是对象
    function buildCooking(state, warnings) {
        var json = { type: MODES[state.mode].type };
        var items = cellItems(state.cells[0]);
        if (!items.length) {
            warnings.push('还没有放要烧的原料');
        } else {
            json.ingredient = ingredientJson(items, (state.json形状 || {}).材料字符串);
        }
        var out = firstOutput(state);
        var 形状 = state.json形状 || {};
        if (!out) {
            warnings.push('还没有设置产物');
        } else if (形状.烹饪结果对象) {
            // 1.21 起 result 从字符串变成对象
            json.result = { count: Math.max(1, out.count || 1) };
            json.result.id = out.id;
        } else {
            json.result = out.id;
            if ((out.count || 1) > 1) {
                json.count = Math.max(1, out.count);
            }
        }
        json.experience = cookingNumber(state.cooking && state.cooking.experience, 0);
        if (形状.烹饪时间 !== false) {
            json.cookingtime = Math.max(1, Math.round(
                cookingNumber(state.cooking && state.cooking.time, 200)));
        }
        return { json: json, warnings: warnings };
    }

    // 切石机：一格原料 + 一个产物 + 数量（没有经验、没有时间）
    function buildCutting(state, warnings) {
        var json = { type: 'minecraft:stonecutting' };
        var items = cellItems(state.cells[0]);
        if (!items.length) {
            warnings.push('还没有放要切的原料');
        } else {
            json.ingredient = ingredientJson(items, (state.json形状 || {}).材料字符串);
        }
        var out = firstOutput(state);
        if (!out) {
            warnings.push('还没有设置产物');
        } else if (state.json形状 && state.json形状.烹饪结果对象) {
            json.result = { count: Math.max(1, out.count || 1) };
            json.result.id = out.id;
        } else {
            json.result = out.id;
            if ((out.count || 1) > 1) {
                json.count = Math.max(1, out.count);
            }
        }
        return { json: json, warnings: warnings };
    }

    // 锻造台：模板 + 基座 + 附加 -> 产物
    function buildSmithing(state, warnings) {
        var json = { type: 'minecraft:smithing_transform' };
        for (var i = 0; i < SMITHING_SLOTS.length; i++) {
            var items = cellItems(state.cells[i]);
            if (!items.length) {
                warnings.push('还没有放' + SMITHING_LABELS[i]);
                continue;
            }
            json[SMITHING_SLOTS[i]] = ingredientJson(items, (state.json形状 || {}).材料字符串);
        }
        var out = firstOutput(state);
        if (!out) {
            warnings.push('还没有设置产物');
        } else {
            var 字段 = (state.json形状 && state.json形状.字段) === 'id' ? 'id' : 'item';
            json.result = { count: Math.max(1, out.count || 1) };
            json.result[字段] = out.id;
        }
        return { json: json, warnings: warnings };
    }

    // ==================== 修理台 ====================

    // 目标：格子里的物品优先；填了标签就用标签（#tag 写成字符串，模组那边两种都认）
    function repairTargets(state) {
        var tag = String((state.repair && state.repair.tag) || '').trim().replace(/^#/, '');
        if (tag) {
            return ['#' + tag];
        }
        return cellItems(state.cells[0]);
    }

    function buildRepair(state, warnings) {
        var json = { type: 'cuihom:repair' };
        var repair = state.repair || {};
        var targets = repairTargets(state);
        if (!targets.length) {
            warnings.push('还没有选要修的东西：点「目标 · 要修的东西」那块放物品，或者在下面填目标标签');
        } else{
            // 没 nbt 的还是原来的字符串写法，别把老配方写成对象
            var 目标 = targets.map(function (key) {
                return 拆物品(key).nbt ? 一件Json(key) : key;
            });
            json.target = 目标.length === 1 ? 目标[0] : 目标;
        }

        var materials = [];
        // 修理台最多认 4 份材料（台子上就那几格），多的不写进去
        var 材料上限 = 4;
        var 写了 = 0;
        var 材料总数 = 0;
        for (var i = 0; i < state.shapeless.length; i++) {
            var cell = state.shapeless[i];
            if (isEmptyCell(cell)) {
                continue;
            }
            材料总数++;
            if (写了 >= 材料上限) {
                continue;
            }
            var items = cellItems(cell);
            if (items.length > 1) {
                warnings.push('第 ' + (i + 1) + ' 份材料写了多个物品，修理台只认第一个');
            }
            var 一件 = 一件Json(items[0]);
            var count = Math.max(1, cell.count || 1);
            一件.count = count;
            materials.push(一件);
            写了++;
        }
        if (材料总数 > 材料上限) {
            warnings.push('修理台最多 4 份材料，多出来的没写进 json');
        }
        if (!materials.length) {
            warnings.push('还没有加材料：点下面「材料」那一排的末尾空格，再点右边的物品');
        }
        json.materials = materials;

        // 只有两种写法：固定点数，或者按耐久上限的百分比（json 里 0.6 就是 60%）
        if (repair.mode === 'batch') {
            json.batch = Math.max(1, Math.round(Number(repair.batch) || 80));
        } else {
            json.ratio = Math.min(1, Math.max(0.01, Number(repair.ratio) || 0.25));
        }
        var tier = Math.max(1, Math.round(Number(repair.minTier) || 1));
        if (tier > 1) {
            json.min_tier = tier;
        }
        var xp = Math.max(0, Math.round(Number(repair.xp) || 0));
        if (xp > 0) {
            if (repair.xpKind === 'levels') {
                json.experience_levels = xp;
            } else {
                json.experience = xp;
            }
        }
        return { json: json, warnings: warnings };
    }

    function parseRepair(json) {
        var state = createState('repair');
        var targets = ingredientIds(json.target);
        if (targets.length === 1 && targets[0].charAt(0) === '#') {
            state.repair.tag = targets[0].slice(1);
        } else if (targets.length) {
            state.cells[0] = makeCell(targets, 1);
        }
        var materials = Array.isArray(json.materials) ? json.materials : [];
        for (var i = 0; i < materials.length; i++) {
            var entry = materials[i];
            var items = ingredientIds(entry);
            if (!items.length) {
                continue;
            }
            var count = entry && !Array.isArray(entry) && typeof entry === 'object'
                && entry.count > 0 ? entry.count : 1;
            state.shapeless.push(makeCell(items, count));
        }
        if (json.batch > 0) {
            state.repair.mode = 'batch';
            state.repair.batch = json.batch;
        } else {
            // 老配方没写 ratio 的，按台子默认的 25% 显示；保存时会写成 ratio
            state.repair.mode = 'ratio';
            state.repair.ratio = json.ratio > 0 ? json.ratio : 0.25;
        }
        if (json.min_tier > 0) {
            state.repair.minTier = json.min_tier;
        }
        if (json.experience_levels > 0) {
            state.repair.xpKind = 'levels';
            state.repair.xp = json.experience_levels;
        } else if (json.experience > 0) {
            state.repair.xpKind = 'points';
            state.repair.xp = json.experience;
        }
        return state;
    }

    function build(state) {
        var def = MODES[state.mode];
        var warnings = [];
        if (def.layout === 'cooking') {
            return buildCooking(state, warnings);
        }
        if (def.layout === 'smithing') {
            return buildSmithing(state, warnings);
        }
        if (def.layout === 'cutting') {
            return buildCutting(state, warnings);
        }
        if (def.layout === 'repair') {
            return buildRepair(state, warnings);
        }
        var json = { type: def.type };
        applyGate(state, json, warnings);
        if (def.shaped) {
            var shaped = shapedJson(state, warnings);
            json.pattern = shaped.pattern;
            json.key = shaped.key;
        } else {
            json.ingredients = shapelessJson(state, warnings);
        }
        if (def.type === 'cuihom:workbench') {
            var center = state.center;
            if (!isEmptyCell(center.cell)) {
                var items = cellItems(center.cell);
                json.center = {
                    ingredient: ingredientJson(items, (state.json形状 || {}).材料字符串),
                    count: Math.max(1, center.count || 1),
                    consume: !!center.consume,
                    inherit: !!center.inherit
                };
            }
            var results = outputsJson(state, warnings);
            if (results.length > 3) {
                warnings.push('工匠台最多三个产物，多出来的会被丢掉');
                results = results.slice(0, 3);
            }
            json.results = results;
        } else {
            var single = outputsJson(state, warnings);
            if (single.length > 1) {
                warnings.push('原版合成只有一个产物，只保留第一个');
            }
            if (single.length) {
                json.result = single[0];
            }
            var counts = 0;
            for (var i = 0; i < state.cells.length; i++) {
                if (!isEmptyCell(state.cells[i]) && state.cells[i].count > 1) {
                    counts++;
                }
            }
            if (def.shaped && counts > 0) {
                warnings.push('原版合成不支持单格数量，格子的数量会被忽略');
            }
        }
        if (def.type === 'cuihom:workbench' && !isEmptyCell(state.center.cell) &&
            !state.center.consume && state.outputs.length === 0) {
            warnings.push('中心格不消耗又没有产物，这个配方不会扣任何材料');
        }
        return { json: json, warnings: warnings };
    }

    // 把任意配料写法摊平成物品 id 数组（标签记作 #tag）
    function ingredientIds(value) {
        if (!value) {
            return [];
        }
        if (Array.isArray(value)) {
            var out = [];
            for (var i = 0; i < value.length; i++) {
                out = out.concat(ingredientIds(value[i]));
            }
            return out;
        }
        if (typeof value === 'string') {
            return [value];
        }
        if (typeof value !== 'object') {
            return [];
        }
        if (value.item) {
            return [拼物品(value.item, value.nbt)];
        }
        if (value.tag) {
            return ['#' + value.tag];
        }
        if (value.ingredient) {
            return ingredientIds(value.ingredient);
        }
        return [];
    }

    function cellFromEntry(value) {
        // 1.21.2 起 Ingredient 可以直接写字符串："minecraft:stick" / "#minecraft:planks"
        if (typeof value === 'string') {
            var 文本 = value.trim();
            if (!文本) {
                return null;
            }
            if (文本.charAt(0) !== '#' && 文本.indexOf(':') < 0) {
                文本 = 'minecraft:' + 文本;
            }
            return { items: [文本], count: 1 };
        }
        if (!value || typeof value !== 'object') {
            return null;
        }
        var items = ingredientIds(value.ingredient || value);
        if (!items.length) {
            return null;
        }
        var count = value.count > 1 ? value.count : 1;
        return { items: items, count: count };
    }

    // 材料是不是写成纯字符串（1.21.2 起可以这样写）
    function 用字符串(json) {
        if (typeof json.ingredient === 'string') {
            return true;
        }
        var list = Array.isArray(json.ingredients) ? json.ingredients : [];
        for (var i = 0; i < list.length; i++) {
            if (typeof list[i] === 'string') {
                return true;
            }
        }
        var key = json.key;
        if (key && typeof key === 'object') {
            var 名们 = Object.keys(key);
            for (var k = 0; k < 名们.length; k++) {
                if (typeof key[名们[k]] === 'string') {
                    return true;
                }
            }
        }
        return false;
    }

    // 这条 json 用的是哪套写法：1.20.5 起产物字段 item -> id，1.21 起烹饪结果从字符串变对象
    function 形状Of(json) {        var 第一个 = Array.isArray(json.results) ? json.results[0] : json.result;
        var 字段 = 'item';
        if (第一个 && typeof 第一个 === 'object' && 第一个.id && !第一个.item) {
            字段 = 'id';
        }
        return {
            字段: 字段,
            烹饪结果对象: !!(json.result && typeof json.result === 'object'),
            烹饪时间: Object.prototype.hasOwnProperty.call(json, 'cookingtime'),
            材料字符串: 用字符串(json)
        };
    }

    function parse(json) {
        var state = parseInner(json);
        state.json形状 = 形状Of(json || {});
        return state;
    }

    function parseInner(json) {
        var type = json && json.type;
        var mode;
        var def;
        if (type === 'cuihom:repair') {
            return parseRepair(json);
        }
        if (type === 'cuihom:workbench') {
            var shaped = Array.isArray(json.pattern);
            mode = shaped ? 'workbench-shaped' : 'workbench-shapeless';
            def = MODES[mode];
            var state = createState(mode);
            if (shaped) {
                var key = json.key || {};
                for (var row = 0; row < json.pattern.length && row < def.size; row++) {
                    var line = String(json.pattern[row]);
                    for (var col = 0; col < line.length && col < def.size; col++) {
                        var symbol = line.charAt(col);
                        if (symbol === ' ' || symbol === '.' || !key[symbol]) {
                            continue;
                        }
                        state.cells[row * def.size + col] = cellFromEntry(key[symbol]);
                    }
                }
            } else {
                var ingredients = json.ingredients || [];
                for (var i = 0; i < ingredients.length; i++) {
                    var cell = cellFromEntry(ingredients[i]);
                    if (cell) {
                        state.shapeless.push(cell);
                    }
                }
            }
            if (json.center) {
                state.center.cell = cellFromEntry(json.center);
                state.center.count = json.center.count > 0 ? json.center.count : 1;
                state.center.consume = json.center.consume !== false;
                state.center.inherit = json.center.inherit === true;
                // 声明了 center 后图样正中那格就不再参与匹配，这里一并清掉
                if (shaped) {
                    state.cells[centerIndex(mode)] = null;
                }
            } else if (shaped) {
                // 没有 center 字段时，图样正中那个格子就是中心格
                var middle = centerIndex(mode);
                var centerCell = state.cells[middle];
                if (centerCell) {
                    state.cells[middle] = null;
                    state.center.cell = centerCell;
                    state.center.count = centerCell.count;
                    state.center.consume = true;
                    state.center.inherit = false;
                }
            }
            var results = json.results || [];
            for (var n = 0; n < results.length && n < 3; n++) {
                state.outputs.push({
                    id: results[n].item,
                    count: results[n].count > 0 ? results[n].count : 1,
                    nbt: results[n].nbt || ''
                });
            }
            if (json.formula) {
                state.formulaOn = true;
                state.formula = json.formula;
            }
            return state;
        }
        if (type === 'minecraft:crafting_shaped' || type === 'minecraft:crafting_shapeless') {
            mode = type === 'minecraft:crafting_shaped' ? 'vanilla-shaped' : 'vanilla-shapeless';
            def = MODES[mode];
            var vanilla = createState(mode);
            if (type === 'minecraft:crafting_shaped') {
                var keys = json.key || {};
                var rows = json.pattern || [];
                for (var r = 0; r < rows.length && r < def.size; r++) {
                    var text = String(rows[r]);
                    for (var c = 0; c < text.length && c < def.size; c++) {
                        var ch = text.charAt(c);
                        if (ch === ' ' || !keys[ch]) {
                            continue;
                        }
                        vanilla.cells[r * def.size + c] = cellFromEntry(keys[ch]);
                    }
                }
            } else {
                var list = json.ingredients || [];
                for (var k = 0; k < list.length; k++) {
                    var entry = cellFromEntry(list[k]);
                    if (!entry) {
                        continue;
                    }
                    var same = null;
                    for (var m = 0; m < vanilla.shapeless.length; m++) {
                        var each = vanilla.shapeless[m];
                        if (each.items.join('|') === entry.items.join('|')) {
                            same = each;
                            break;
                        }
                    }
                    if (same) {
                        same.count += 1;
                    } else {
                        entry.count = 1;
                        vanilla.shapeless.push(entry);
                    }
                }
            }
            var result = json.result || {};
            if (typeof result === 'string') {
                result = { item: result, count: json.count };
            }
            if (result.item || result.id) {
                vanilla.outputs.push({
                    id: result.item || result.id,
                    count: result.count > 0 ? result.count : 1,
                    nbt: result.nbt || ''
                });
            }
            return vanilla;
        }
        if (COOKING_TYPES.indexOf(type) >= 0) {
            var cookMode = type === 'minecraft:campfire_cooking'
                ? 'vanilla-campfire' : 'vanilla-' + type.split(':')[1];
            var cook = createState(cookMode);
            cook.cells[0] = cellFromEntry(json.ingredient);
            var cooked = json.result;
            if (typeof cooked === 'string') {
                cook.outputs.push({ id: cooked, count: json.count > 0 ? json.count : 1, nbt: '' });
            } else if (cooked && typeof cooked === 'object' && (cooked.item || cooked.id)) {
                cook.outputs.push({
                    id: cooked.item || cooked.id,
                    count: cooked.count > 0 ? cooked.count : 1, nbt: cooked.nbt || ''
                });
            }
            cook.cooking.experience = typeof json.experience === 'number' ? json.experience : 0;
            cook.cooking.time = json.cookingtime > 0 ? json.cookingtime : 200;
            return cook;
        }
        if (type === 'minecraft:stonecutting') {
            var cut = createState('vanilla-stonecutting');
            cut.cells[0] = cellFromEntry(json.ingredient);
            var cutResult = json.result;
            if (typeof cutResult === 'string') {
                cut.outputs.push({ id: cutResult, count: json.count > 0 ? json.count : 1, nbt: '' });
            } else if (cutResult && typeof cutResult === 'object' && (cutResult.item || cutResult.id)) {
                cut.outputs.push({
                    id: cutResult.item || cutResult.id,
                    count: cutResult.count > 0 ? cutResult.count : 1, nbt: cutResult.nbt || ''
                });
            }
            return cut;
        }
        if (type === 'minecraft:smithing_transform' || type === 'minecraft:smithing') {
            var smith = createState('vanilla-smithing');
            for (var s = 0; s < SMITHING_SLOTS.length; s++) {
                smith.cells[s] = cellFromEntry(json[SMITHING_SLOTS[s]]);
            }
            var smithResult = json.result;
            if (smithResult && (smithResult.item || smithResult.id)) {
                smith.outputs.push({
                    id: smithResult.item || smithResult.id, count: smithResult.count > 0 ? smithResult.count : 1,
                    nbt: smithResult.nbt || ''
                });
            }
            return smith;
        }
        throw new Error('只支持工匠台、原版合成、熔炉、切石机与锻造台配方，当前是 ' + (type || '空'));
    }

    // 把 results / result 统一成 [{id, count, nbt}]。
    // 熔炉这类的 result 是字符串（count 在顶层），工匠台是对象数组，锻造台是单个对象。
    function outputsOf(json) {
        var raw = Array.isArray(json && json.results) ? json.results
            : (json && json.result ? [json.result] : []);
        var out = [];
        for (var i = 0; i < raw.length; i++) {
            var entry = raw[i];
            if (typeof entry === 'string') {
                out.push({ id: entry, count: json.count > 0 ? json.count : 1, nbt: '' });
            } else if (entry && typeof entry === 'object' && (entry.item || entry.id)) {
                // 1.20.5 之后字段名从 item 改成了 id，两种都认
                out.push({
                    id: entry.item || entry.id,
                    count: entry.count > 0 ? entry.count : 1,
                    nbt: entry.nbt || ''
                });
            }
        }
        return out;
    }

    function nameFromId(id) {
        var path = String(id || '').replace(/^[^:]+:/, '');
        var parts = path.split('/');
        return (parts[parts.length - 1] || 'recipe').replace(/[^a-z0-9_.-]/g, '_');
    }

    // 文件名默认跟第一个产物走：cuihom:shenghu_jian → shenghu_jian，
    // 别的命名空间加前缀，免得和本模组重名
    function fileNameFor(json) {
        var item = null;
        // 修理台没有产物，文件名跟着目标物品走
        if (json && json.type === 'cuihom:repair') {
            var targets = ingredientIds(json.target);
            for (var t = 0; t < targets.length; t++) {
                if (targets[t].charAt(0) !== '#') {
                    return fileNameFor({ result: { item: targets[t] } });
                }
            }
            return '';
        }
        if (json && Array.isArray(json.results) && json.results.length) {
            item = json.results[0] && json.results[0].item;
        } else if (json && json.result && json.result.item) {
            item = json.result.item;
        }
        if (!item) {
            return '';
        }
        var text = String(item);
        var ns = 'minecraft';
        var path = text;
        var colon = text.indexOf(':');
        if (colon >= 0) {
            ns = text.slice(0, colon);
            path = text.slice(colon + 1);
        }
        var parts = path.split('/');
        var last = (parts[parts.length - 1] || 'recipe').replace(/[^a-z0-9_.-]/g, '_');
        if (ns !== 'cuihom' && ns !== 'minecraft') {
            return ns + '_' + last;
        }
        return last;
    }

    // 一串格子/材料行里有一项放了东西就算有内容
    function hasContent(list) {
        for (var i = 0; i < list.length; i++) {
            if (!isEmptyCell(list[i])) {
                return true;
            }
        }
        return false;
    }

    // 换类型：能带过去的都带过去，格子 ↔ 材料行互转（无形状没有格子）
    function switchMode(old, mode) {
        var next = createState(mode);
        next.name = old.name;
        next.formula = old.formula;
        next.formulaOn = old.formulaOn;
        next.center = old.center;
        next.outputs = old.outputs.slice();
        next.shapeless = old.shapeless.slice();
        next.cooking = old.cooking;
        if (old.repair) {
            next.repair = old.repair;
        }
        var oldLayout = layoutOf(old.mode);
        var newLayout = layoutOf(mode);
        var 旧中心 = isWorkbench(old.mode) ? centerIndex(old.mode) : -1;
        var 新中心 = isWorkbench(mode) ? centerIndex(mode) : -1;
        if (oldLayout === 'grid' && newLayout === 'grid') {
            var oldSize = MODES[old.mode].size;
            var size = MODES[mode].size;
            var 边 = Math.min(oldSize, size);
            for (var r = 0; r < 边; r++) {
                for (var c = 0; c < 边; c++) {
                    next.cells[r * size + c] = old.cells[r * oldSize + c] || null;
                }
            }
        } else if (oldLayout === newLayout) {
            // 烹饪之间、锻造之间切：布局一样，格子直接搬过去
            for (var i = 0; i < Math.min(old.cells.length, next.cells.length); i++) {
                next.cells[i] = old.cells[i] || null;
            }
        } else if (oldLayout === 'grid' && newLayout === 'shapeless') {
            // 有形状 → 无形状：格子里的材料摊成一行一项，中心格另存
            if (!hasContent(next.shapeless)) {
                var 行 = [];
                for (var g = 0; g < old.cells.length; g++) {
                    if (g === 旧中心) {
                        continue;
                    }
                    if (!isEmptyCell(old.cells[g])) {
                        行.push(old.cells[g]);
                    }
                }
                next.shapeless = 行;
            }
        } else if (oldLayout === 'shapeless' && newLayout === 'grid') {
            // 无形状 → 有形状：材料行按顺序摆回格子，中心格留空
            if (!hasContent(next.cells)) {
                var 位 = 0;
                for (var s = 0; s < old.shapeless.length && 位 < next.cells.length; s++) {
                    if (isEmptyCell(old.shapeless[s])) {
                        continue;
                    }
                    if (位 === 新中心) {
                        位++;
                    }
                    next.cells[位] = old.shapeless[s];
                    位++;
                }
            }
        } else if (newLayout === 'repair' && oldLayout !== 'repair') {
            // 切到修理台：把第一份材料当目标，其余材料原样留在材料行里
            var 来源 = oldLayout === 'grid' ? old.cells : old.shapeless;
            for (var q = 0; q < 来源.length; q++) {
                if (!isEmptyCell(来源[q])) {
                    next.cells[0] = 来源[q];
                    break;
                }
            }
        }
        next.sel = { kind: newLayout === 'shapeless' ? 'shapeless' : 'cell', index: 0 };
        return next;
    }

    // ==================== 泛用（不认识的模组配方）====================
    // 只认"材料 + 产物"这两块最常见的写法：别的字段一律原样留着，只换物品 id。
    // 不猜形状、不加格、不删格 —— 格子数就是原文件里的条数，改完结构还是原样。
    // 认不出来（或者条目是 1.21 的 [[...]] 多选一写法）就给 null / 不可换，宁可不改。

    function 泛用单格(值, 路) {
        if (typeof 值 === 'string') {
            return { 路: 路, 类型: '文本', id: 值, 数量: 0, 可换: true };
        }
        if (!值 || typeof 值 !== 'object' || Array.isArray(值)) {
            return null;
        }
        if (typeof 值.item === 'string') {
            return { 路: 路, 类型: '物品', id: 值.item, 数量: 值.count || 0, 可换: true };
        }
        if (typeof 值.tag === 'string') {
            return { 路: 路, 类型: '标签', id: 值.tag, 数量: 值.count || 0, 可换: false };
        }
        // 有的模组写 {"id": "..."} 当物品；带 type 的是别的意思，不动
        if (typeof 值.id === 'string' && !值.type) {
            return { 路: 路, 类型: '物品', id: 值.id, 数量: 值.count || 0, 可换: true };
        }
        return null;
    }

    function 泛用猜(json) {
        var 结果 = { 材料: [], 产物: null, 有东西: false };
        if (!json || typeof json !== 'object') {
            return 结果;
        }
        if (Array.isArray(json.ingredients)) {
            json.ingredients.forEach(function (entry, i) {
                var 格 = 泛用单格(entry, ['ingredients', i]);
                // 认不出也占一格（标成不可换），格子数必须跟原文件一样
                结果.材料.push(格 || { 路: ['ingredients', i], 类型: '看不懂', id: '', 数量: 0, 可换: false });
            });
        } else if (json.ingredient !== undefined) {
            var 单 = 泛用单格(json.ingredient, ['ingredient']);
            结果.材料.push(单 || { 路: ['ingredient'], 类型: '看不懂', id: '', 数量: 0, 可换: false });
        }
        var 产物键 = '';
        if (json.result !== undefined) {
            产物键 = 'result';
        } else if (json.output !== undefined) {
            产物键 = 'output';
        }
        if (产物键) {
            结果.产物 = 泛用单格(json[产物键], [产物键]) ||
                { 路: [产物键], 类型: '看不懂', id: '', 数量: 0, 可换: false };
        }
        结果.有东西 = 结果.材料.length > 0 || !!结果.产物;
        return 结果;
    }

    // 直接把这个位置上的字符串换掉：item / tag / id / 整条字符串都行（对调用方不做类型检查）
    // 对调、清空成空气都走它；普通换物品走下面的 泛用写（那个会挡标签格）
    function 泛用换值(json, 路, 值) {
        if (!json || typeof json !== 'object' || !Array.isArray(路)) {
            return false;
        }
        var 目标;
        if (路[0] === 'ingredients' && Array.isArray(json.ingredients)) {
            目标 = json.ingredients[路[1]];
        } else if (路.length === 1) {
            目标 = json[路[0]];
        }
        if (目标 === undefined) {
            return false;
        }
        if (typeof 目标 === 'string') {
            if (路[0] === 'ingredients') {
                json.ingredients[路[1]] = String(值);
            } else {
                json[路[0]] = String(值);
            }
            return true;
        }
        if (!目标 || typeof 目标 !== 'object' || Array.isArray(目标)) {
            return false;
        }
        if (typeof 目标.item === 'string') {
            目标.item = String(值);
            return true;
        }
        if (typeof 目标.tag === 'string') {
            目标.tag = String(值);
            return true;
        }
        if (typeof 目标.id === 'string') {
            目标.id = String(值);
            return true;
        }
        return false;
    }

    // 硬改：把这一格从"物品"改成"标签"或者反过来（会换掉 item / tag 字段，结构变了）。
    // 界面必须先警告、玩家点了确认才准走这里。
    function 泛用强写(json, 路, 类型, id) {
        if (!json || typeof json !== 'object' || !Array.isArray(路)) {
            return false;
        }
        var 目标;
        if (路[0] === 'ingredients' && Array.isArray(json.ingredients)) {
            目标 = json.ingredients[路[1]];
        } else if (路.length === 1) {
            目标 = json[路[0]];
        }
        if (目标 === undefined) {
            return false;
        }
        // 字符串写法：标签要带 #（1.21.2+ 就是这么写的）
        if (typeof 目标 === 'string') {
            var 值 = 类型 === '标签' ? '#' + id : id;
            if (路[0] === 'ingredients') {
                json.ingredients[路[1]] = 值;
            } else {
                json[路[0]] = 值;
            }
            return true;
        }
        if (!目标 || typeof 目标 !== 'object' || Array.isArray(目标)) {
            return false;
        }
        if (typeof 目标.id === 'string' && 目标.item === undefined && 目标.tag === undefined) {
            目标.id = id;
            return true;
        }
        if (类型 === '标签') {
            目标.tag = id;
            delete 目标.item;
        } else {
            目标.item = id;
            delete 目标.tag;
        }
        return true;
    }

    // 把某个格子换成 id；标签格 / 看不懂的格子不换，返回给界面提示用
    function 泛用写(json, 路, id) {
        if (!json || typeof json !== 'object' || !Array.isArray(路)) {
            return false;
        }
        var 目标;
        if (路[0] === 'ingredients' && Array.isArray(json.ingredients)) {
            目标 = json.ingredients[路[1]];
        } else if (路.length === 1) {
            目标 = json[路[0]];
        }
        if (目标 === undefined) {
            return false;
        }
        if (typeof 目标 === 'string') {
            if (路[0] === 'ingredients') {
                json.ingredients[路[1]] = id;
            } else {
                json[路[0]] = id;
            }
            return true;
        }
        if (!目标 || typeof 目标 !== 'object' || Array.isArray(目标)) {
            return false;
        }
        if (typeof 目标.item === 'string') {
            目标.item = id;
            return true;
        }
        if (typeof 目标.tag === 'string') {
            return false;
        }
        if (typeof 目标.id === 'string') {
            目标.id = id;
            return true;
        }
        return false;
    }

    // 删掉 / 加一格会改 ingredients 的条数（= 结构变了），调用方必须先警告玩家
    function 泛用删(json, 路) {
        if (!json || !Array.isArray(路)) {
            return false;
        }
        if (路[0] === 'ingredients' && Array.isArray(json.ingredients)) {
            json.ingredients.splice(路[1], 1);
            return true;
        }
        // 单个 ingredient / result 删了配方就没东西了，不给删
        return false;
    }

    // 在 ingredients 尾巴上加一条，返回新格子的下标；加不了返回 -1
    // 新格子照最后一格复制一份（物品也先抄过来），加完让玩家自己换掉
    function 泛用加(json) {
        if (!json || !Array.isArray(json.ingredients)) {
            return -1;
        }
        var 最后 = json.ingredients[json.ingredients.length - 1];
        var 新;
        if (最后 && typeof 最后 === 'object' && !Array.isArray(最后)) {
            新 = JSON.parse(JSON.stringify(最后));
        } else if (typeof 最后 === 'string') {
            新 = 最后;
        } else {
            // 空列表 / 认不出最后一条：只能给个最普通的写法，警告里已经说了不保证
            新 = { item: 'minecraft:stick' };
        }
        json.ingredients.push(新);
        return json.ingredients.length - 1;
    }

    var api = {
        MODES: MODES,
        SMITHING_LABELS: SMITHING_LABELS,
        slotCount: slotCount,
        layoutOf: layoutOf,
        LETTERS: LETTERS,
        createState: createState,
        switchMode: switchMode,
        makeCell: makeCell,
        cellItems: cellItems,
        isEmptyCell: isEmptyCell,
        centerIndex: centerIndex,
        emptyChar: emptyChar,
        isWorkbench: isWorkbench,
        build: build,
        parse: parse,
        nameFromId: nameFromId,
        outputsOf: outputsOf,
        fileNameFor: fileNameFor,
        ingredientIds: ingredientIds,
        拆物品: 拆物品,
        拼物品: 拼物品,
        泛用猜: 泛用猜,
        泛用写: 泛用写,
        泛用强写: 泛用强写,
        泛用换值: 泛用换值,
        泛用删: 泛用删,
        泛用加: 泛用加
    };

    root.RecipeCore = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
