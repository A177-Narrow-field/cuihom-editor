/* recipe.js 的自测：node 规则和脚本等文件/配方编辑器/test_recipe.js
   只读项目里的配方 json，不写任何文件。 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const core = require('../web/recipe.js');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const RECIPES = path.join(ROOT, 'Cuihom', 'src', 'main', 'resources', 'data', 'cuihom', 'recipes');

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

let passed = 0;

function roundTrip(label, json) {
    const first = core.parse(json);
    const built = core.build(first);
    const second = core.parse(built.json);
    const again = core.build(second).json;
    assert.deepStrictEqual(again, built.json, label + ' 二次生成不一致');
    if (built.warnings.length) {
        console.log('  警告：' + label + ' -> ' + built.warnings.join('；'));
    }
    passed++;
    return built.json;
}

// 1. 模组里已有的四条工匠台配方，读进来再原样生成
const files = ['workbench/demo_bulk_bronze.json', 'workbench/demo_shapeless_bronze.json',
    'workbench/shenghu_jian.json', 'workbench/demo_formula_greatsword.json'];
// 要配方纸的特殊合成：json 里的 formula 必须原样留住，其余三条不该有这个字段
const GATES = {
    'workbench/shenghu_jian.json': 'cuihom:shenghu_jian',
    'workbench/demo_formula_greatsword.json': 'cuihom:demo_formula_greatsword'
};
let 读到 = 0;
for (const name of files) {
    const full = path.join(RECIPES, name);
    // 这几条是模组仓库里的真实配方：单独 clone 编辑器时目录不存在，跳过就好
    if (!fs.existsSync(full)) {
        console.log('  skip ' + name + '（本机没有模组配方目录）');
        continue;
    }
    读到++;
    const original = readJson(full);
    const built = roundTrip(name, original);
    console.log(name + ' -> 模式 ' + core.parse(original).mode);
    if (GATES[name]) {
        assert.strictEqual(built.formula, GATES[name], name + ' 要保留 formula');
    } else {
        assert.ok(!('formula' in built), name + ' 是普通合成，不该写 formula');
    }
    if (name.endsWith('shenghu_jian.json')) {
        assert.strictEqual(built.pattern.length, 5, '工匠台图样应该是 5 行');
        assert.strictEqual(built.pattern[0].length, 5, '工匠台图样应该是 5 列');
        assert.strictEqual(built.center.ingredient.item, 'minecraft:golden_sword');
        assert.strictEqual(built.center.inherit, true);
        const ironEntry = Object.keys(built.key).map((k) => built.key[k])
            .filter((entry) => entry.item === 'minecraft:iron_ingot')[0];
        assert.strictEqual(ironEntry.count, 5, '铁锭每格 5 个');
        assert.strictEqual(built.pattern[2].charAt(2), '.', '中心格在图样里留空');
    }
}

// 2. 原版有形状：3×3，自动裁掉空行空列
const vanillaShaped = {
    type: 'minecraft:crafting_shaped',
    pattern: ['   ', ' DD', ' DD'],
    key: {D: {item: 'minecraft:gold_ingot'}},
    result: {item: 'minecraft:gold_block', count: 1}
};
const shapedOut = roundTrip('原版有形状', vanillaShaped);
assert.deepStrictEqual(shapedOut.pattern, ['AA', 'AA'], '应该裁成 2×2');
assert.deepStrictEqual(shapedOut.key.A, {item: 'minecraft:gold_ingot'});

// 3. 原版无形状：重复材料合并成数量，再展开回去
const vanillaShapeless = {
    type: 'minecraft:crafting_shapeless',
    ingredients: [{item: 'minecraft:iron_ingot'}, {item: 'minecraft:iron_ingot'},
        {item: 'minecraft:iron_ingot'}, {item: 'minecraft:coal'}],
    result: {item: 'minecraft:iron_block', count: 1}
};
const shapelessState = core.parse(vanillaShapeless);
assert.strictEqual(shapelessState.shapeless.length, 2, '相同材料应合并');
assert.strictEqual(shapelessState.shapeless[0].count, 3);
const shapelessOut = roundTrip('原版无形状', vanillaShapeless);
assert.strictEqual(shapelessOut.ingredients.length, 4, '生成时要展开成 4 项');

// 4. 标签与多选一
const tagState = core.createState('workbench-shaped');
tagState.cells[0] = core.makeCell(['#minecraft:planks'], 2);
tagState.cells[1] = core.makeCell(['minecraft:iron_ingot', 'minecraft:gold_ingot'], 1);
tagState.center.cell = core.makeCell(['minecraft:golden_sword'], 1);
tagState.outputs.push({id: 'cuihom:shenghu_jian', count: 1, nbt: '{Damage:0}'});
const tagOut = core.build(tagState);
assert.deepStrictEqual(tagOut.json.key.A, {tag: 'minecraft:planks', count: 2});
assert.deepStrictEqual(tagOut.json.key.B,
    {ingredient: [{item: 'minecraft:iron_ingot'}, {item: 'minecraft:gold_ingot'}]});
assert.strictEqual(tagOut.json.center.ingredient.item, 'minecraft:golden_sword');
assert.strictEqual(tagOut.json.results[0].nbt, '{Damage:0}');
assert.strictEqual(tagOut.warnings.length, 0, '不该有警告：' + tagOut.warnings.join('；'));

// 5. 空配方要出警告而不是崩
const empty = core.createState('workbench-shaped');
const emptyOut = core.build(empty);
assert.ok(emptyOut.warnings.length > 0, '空配方应该有警告');

// 6. 不认识的类型要报错（熔炉/锻造台已经支持了，换成切石机）
assert.throws(function () {
    core.parse({type: 'minecraft:stonecutting'});
}, /只支持/);

// 6.1 熔炉：result 是字符串，经验与时间要能来回转
const smeltJson = {
    type: 'minecraft:smelting',
    ingredient: {item: 'minecraft:iron_ore'},
    result: 'minecraft:iron_ingot',
    experience: 0.7,
    cookingtime: 200
};
const smelt = core.parse(smeltJson);
assert.strictEqual(smelt.mode, 'vanilla-smelting');
assert.deepStrictEqual(core.build(smelt).json, smeltJson);

// 6.2 锻造台：模板 + 基座 + 附加
const smithJson = {
    type: 'minecraft:smithing_transform',
    template: {item: 'minecraft:netherite_upgrade_smithing_template'},
    base: {item: 'minecraft:diamond_sword'},
    addition: {item: 'minecraft:netherite_ingot'},
    result: {item: 'minecraft:netherite_sword', count: 1}
};
const smith = core.parse(smithJson);
assert.strictEqual(smith.mode, 'vanilla-smithing');
assert.deepStrictEqual(core.build(smith).json, smithJson);

// 6.3 产物统一：熔炉的字符串 result 也要能变成 {id, count}
assert.deepStrictEqual(core.outputsOf(smeltJson),
    [{id: 'minecraft:iron_ingot', count: 1, nbt: ''}]);
assert.deepStrictEqual(core.outputsOf({type: 'minecraft:smelting',
        result: 'minecraft:charcoal', count: 3}),
    [{id: 'minecraft:charcoal', count: 3, nbt: ''}]);
assert.deepStrictEqual(core.outputsOf({results: [{item: 'minecraft:apple', count: 2}]}),
    [{id: 'minecraft:apple', count: 2, nbt: ''}]);
assert.deepStrictEqual(core.outputsOf({}), []);
// 1.20.5 之后 result 的字段名是 id（方块/物品都用它），也要认
assert.deepStrictEqual(core.outputsOf({result: {id: 'minecraft:iron_ingot', count: 2}}),
    [{id: 'minecraft:iron_ingot', count: 2, nbt: ''}]);
const newSmelt = core.parse({type: 'minecraft:smelting',
    ingredient: {item: 'minecraft:iron_ore'}, result: {id: 'minecraft:iron_ingot'}});
assert.strictEqual(core.outputsOf(core.build(newSmelt).json)[0].id, 'minecraft:iron_ingot');

// 7. 配方纸是闸口：不勾不写 formula，勾了才写，填错要提醒
function gateState(formula, on) {
    const state = core.createState('workbench-shaped');
    state.cells[0] = core.makeCell(['minecraft:iron_ingot'], 1);
    state.outputs.push({id: 'minecraft:iron_block', count: 1, nbt: ''});
    state.formulaOn = on;
    state.formula = formula;
    return state;
}

const plain = core.build(gateState('cuihom:whatever', false));
assert.ok(!('formula' in plain.json), '普通合成不该写 formula');

const gated = core.build(gateState('cuihom:special_gate', true));
assert.strictEqual(gated.json.formula, 'cuihom:special_gate', '特殊合成要写 formula');
assert.strictEqual(gated.warnings.length, 0, '特殊合成不该有警告：' + gated.warnings.join('；'));
const gatedOut = roundTrip('特殊合成', gated.json);
assert.strictEqual(gatedOut.formula, 'cuihom:special_gate');
assert.strictEqual(core.parse(gated.json).formulaOn, true, '读回来要知道这是特殊合成');

const blank = core.build(gateState('   ', true));
assert.ok(!('formula' in blank.json), '没填配方纸 id 就不该写 formula');
assert.ok(blank.warnings.some((text) => text.indexOf('没填配方纸 id') >= 0), '缺配方纸 id 要提醒');

const bad = core.build(gateState('shenghu_jian', true));
assert.ok(!('formula' in bad.json), '配方纸 id 格式不对就不该写 formula');
assert.ok(bad.warnings.some((text) => text.indexOf('namespace:path') >= 0), '格式不对要提醒');

// 8. 文件名默认跟第一个产物走
assert.strictEqual(core.fileNameFor({results: [{item: 'cuihom:shenghu_jian'}]}),
    'shenghu_jian', '本模组去命名空间');
assert.strictEqual(core.fileNameFor({result: {item: 'minecraft:gold_block'}}),
    'gold_block', '原版去命名空间');
assert.strictEqual(core.fileNameFor({results: [{item: 'othermod:gear'}]}), 'othermod_gear',
    '别的命名空间带前缀');
assert.strictEqual(core.fileNameFor({}), '', '没产物就没默认名');

console.log('通过 ' + passed + ' 组来回转换，其余断言全部通过');

