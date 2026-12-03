(function (root) {
    'use strict';
    var MODES = {
        'vanilla-shaped': {
            type: 'minecraft:crafting_shaped', shaped: true, size: 3, folder: 'vanilla',
            label: '原版 · 工作台有形状'
        },
        'vanilla-shapeless': {
            type: 'minecraft:crafting_shapeless', shaped: false, size: 3, folder: 'vanilla',
            label: '原版 · 工作台无形状'
        },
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
        'vanilla-smithing': {
            type: 'minecraft:smithing_transform', shaped: false, size: 1, folder: 'vanilla',
            layout: 'smithing', slots: 3, label: '原版 · 锻造台'
        },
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
        repair: {
            type: 'cuihom:repair', shaped: false, size: 1, folder: 'repair',
            layout: 'repair', label: '修理台 · 修复规则'
        }
    };
    var SMITHING_SLOTS = ['template', 'base', 'addition'];
    var SMITHING_LABELS = ['模板', '基座', '附加'];
    var LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    var ID_PATTERN = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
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
            cooking: { experience: 0.35, time: 200 },
            repair: {
                mode: 'ratio', ratio: 0.25, batch: 80,
                minTier: 1, xpKind: 'points', xp: 0, tag: ''
            },
            sel: { kind: layoutOf(mode) === 'shapeless' ? 'shapeless' : 'cell', index: 0 },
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
    function 一件Json(key) {
        var 件 = 拆物品(key);
        if (件.id.charAt(0) === '#') {
            return { tag: 件.id.slice(1) };
        }
        return 件.nbt ? { type: 'forge:nbt', item: 件.id, nbt: 件.nbt } : { item: 件.id };
    }
    function ingredientJson(items, 字符串式) {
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
            var 目标 = targets.map(function (key) {
                return 拆物品(key).nbt ? 一件Json(key) : key;
            });
            json.target = 目标.length === 1 ? 目标[0] : 目标;
        }
        var materials = [];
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
                if (shaped) {
                    state.cells[centerIndex(mode)] = null;
                }
            } else if (shaped) {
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
    function outputsOf(json) {
        var raw = Array.isArray(json && json.results) ? json.results
            : (json && json.result ? [json.result] : []);
        var out = [];
        for (var i = 0; i < raw.length; i++) {
            var entry = raw[i];
            if (typeof entry === 'string') {
                out.push({ id: entry, count: json.count > 0 ? json.count : 1, nbt: '' });
            } else if (entry && typeof entry === 'object' && (entry.item || entry.id)) {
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
    function fileNameFor(json) {
        var item = null;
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
    function hasContent(list) {
        for (var i = 0; i < list.length; i++) {
            if (!isEmptyCell(list[i])) {
                return true;
            }
        }
        return false;
    }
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
            for (var i = 0; i < Math.min(old.cells.length, next.cells.length); i++) {
                next.cells[i] = old.cells[i] || null;
            }
        } else if (oldLayout === 'grid' && newLayout === 'shapeless') {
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
    function 取位(json, 路) {
        var 目标 = json;
        for (var i = 0; i < 路.length; i++) {
            目标 = 目标[路[i]];
            if (目标 === undefined) {
                return undefined;
            }
        }
        return 目标;
    }
    function 设位(json, 路, 值) {
        var 父 = json;
        for (var i = 0; i < 路.length - 1; i++) {
            父 = 父[路[i]];
            if (!父) {
                return false;
            }
        }
        父[路[路.length - 1]] = 值;
        return true;
    }
    function 泛用单格(值, 路) {
        // 数组 = “其中任意一种”，算一格；里面每一件单独记一份，能单独换
        if (Array.isArray(值)) {
            var ids = [];
            var 子们 = [];
            for (var i = 0; i < 值.length; i++) {
                var 单 = 泛用单格(值[i], 路.concat([i]));
                if (!单 || !单.id) {
                    continue;
                }
                ids.push(单.类型 === '标签' ? '#' + 单.id : 单.id);
                子们.push({ 类型: 单.类型, id: 单.id, 路: 路.concat([i]) });
            }
            if (!ids.length) {
                return null;
            }
            return { 路: 路, 类型: '多选', id: ids[0], ids: ids, 子: 子们,
                数量: 0, 可换: false, 多选: true };
        }
        if (typeof 值 === 'string') {
            return { 路: 路, 类型: '文本', id: 值, 数量: 0, 可换: true };
        }
        if (!值 || typeof 值 !== 'object') {
            return null;
        }
        if (typeof 值.item === 'string') {
            return { 路: 路, 类型: '物品', id: 值.item, 数量: 值.count || 0, 可换: true };
        }
        if (typeof 值.tag === 'string') {
            return { 路: 路, 类型: '标签', id: 值.tag, 数量: 值.count || 0, 可换: false };
        }
        if (typeof 值.ingredient === 'object' && 值.ingredient) {
            return 泛用单格(值.ingredient, 路);
        }
        if (typeof 值.id === 'string' && !值.type) {
            return { 路: 路, 类型: '物品', id: 值.id, 数量: 值.count || 0, 可换: true };
        }
        return null;
    }
    function 泛用猜(json) {
        var 结果 = { 材料: [], 产物: [], 有东西: false };
        if (!json || typeof json !== 'object') {
            return 结果;
        }
        function 收(桶, 值, 路) {
            var 格 = 泛用单格(值, 路) ||
                { 路: 路, 类型: '看不懂', id: '', 数量: 0, 可换: false };
            格.可删 = 路.length > 1 && Array.isArray(取位(json, 路.slice(0, -1)));
            桶.push(格);
        }
        if (Array.isArray(json.ingredients)) {
            json.ingredients.forEach(function (entry, i) {
                收(结果.材料, entry, ['ingredients', i]);
            });
        } else if (json.ingredient !== undefined) {
            收(结果.材料, json.ingredient, ['ingredient']);
        } else if (json.key && typeof json.key === 'object' && Array.isArray(json.pattern)) {
            var 见过 = {};
            json.pattern.forEach(function (行) {
                String(行).split('').forEach(function (符) {
                    if (符 === ' ' || 符 === '.' || 见过[符] || !json.key[符]) {
                        return;
                    }
                    见过[符] = true;
                    收(结果.材料, json.key[符], ['key', 符]);
                });
            });
        } else if (json.template !== undefined || json.base !== undefined ||
                json.addition !== undefined) {
            [['template', '模板'], ['base', '基座'], ['addition', '附加']].forEach(function (对) {
                if (json[对[0]] === undefined) {
                    return;
                }
                收(结果.材料, json[对[0]], [对[0]]);
                结果.材料[结果.材料.length - 1].称号 = 对[1];
            });
        } else if (json.center && json.center.ingredient !== undefined) {
            收(结果.材料, json.center.ingredient, ['center', 'ingredient']);
        }
        if (Array.isArray(json.results)) {
            json.results.forEach(function (entry, i) {
                收(结果.产物, entry, ['results', i]);
            });
        } else if (json.result !== undefined) {
            收(结果.产物, json.result, ['result']);
        }
        结果.有东西 = 结果.材料.length > 0 || 结果.产物.length > 0;
        return 结果;
    }
    function 泛用换值(json, 路, 值) {
        if (!json || typeof json !== 'object' || !Array.isArray(路)) {
            return false;
        }
        var 目标 = 取位(json, 路);
        if (目标 === undefined) {
            return false;
        }
        if (typeof 目标 === 'string') {
            return 设位(json, 路, String(值));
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
    function 泛用强写(json, 路, 类型, id) {
        if (!json || typeof json !== 'object' || !Array.isArray(路)) {
            return false;
        }
        var 目标 = 取位(json, 路);
        if (目标 === undefined) {
            return false;
        }
        if (typeof 目标 === 'string') {
            return 设位(json, 路, 类型 === '标签' ? '#' + id : id);
        }
        if (Array.isArray(目标)) {
            // 多选格硬改：整组塌成一件（结构会变，界面已经问过了）
            return 设位(json, 路, 类型 === '标签' ? { tag: id } : { item: id });
        }
        if (!目标 || typeof 目标 !== 'object') {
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
    function 泛用写(json, 路, id) {
        if (!json || typeof json !== 'object' || !Array.isArray(路)) {
            return false;
        }
        var 目标 = 取位(json, 路);
        if (目标 === undefined) {
            return false;
        }
        if (typeof 目标 === 'string') {
            return 设位(json, 路, id);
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
    function 泛用删(json, 路) {
        if (!json || !Array.isArray(路) || 路.length < 2) {
            return false;
        }
        var 父 = 取位(json, 路.slice(0, -1));
        if (!Array.isArray(父)) {
            return false;
        }
        父.splice(路[路.length - 1], 1);
        return true;
    }
    // 多选格里再加一种：照最后一件复制（玩家随后自己换）
    function 泛用加选(json, 路) {
        var 组 = 取位(json, 路);
        if (!Array.isArray(组) || !组.length) {
            return -1;
        }
        组.push(JSON.parse(JSON.stringify(组[组.length - 1])));
        return 组.length - 1;
    }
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
        泛用加: 泛用加,
        泛用加选: 泛用加选
    };
    root.RecipeCore = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
