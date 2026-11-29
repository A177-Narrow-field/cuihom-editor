/* loot.js 的自测：json → 界面状态 → json，来回一致，认不出的字段不许丢。

   node test_loot.js */
const assert = require('assert');
const path = require('path');

// 把浏览器里的 IIFE 塞进一个假 window 里跑
const fs = require('fs');
const code = fs.readFileSync(path.join(__dirname, '..', 'web', 'loot.js'), 'utf8');
const sandbox = {};
new Function('window', code)(sandbox);
const core = sandbox.LootCore;

let passed = 0;

function roundTrip(label, json) {
    const first = core.解析(json);
    const built = core.拼(first);
    const again = core.拼(core.解析(built));
    assert.deepStrictEqual(again, built, label + ' 二次生成不一致');
    passed++;
    return built;
}

// 1. 原版考古表：一模一样地转回去（不能平白多出 weight / functions）
const desert = {
    type: 'minecraft:archaeology',
    pools: [{
        bonus_rolls: 0.0,
        entries: [
            { type: 'minecraft:item', name: 'minecraft:archer_pottery_sherd' },
            { type: 'minecraft:item', name: 'minecraft:miner_pottery_sherd' }
        ],
        rolls: 1.0
    }],
    random_sequence: 'minecraft:archaeology/desert_pyramid'
};
const built = roundTrip('考古表', desert);
assert.deepStrictEqual(built, desert, '原样进、原样出');
assert.strictEqual(built.pools[0].entries[0].weight, undefined, '默认权重不该写进去');

// 2. 带权重、带数量区间、带别的函数：只改认识的字段，其它保留
const chest = {
    type: 'minecraft:chest',
    pools: [{
        rolls: { type: 'minecraft:uniform', min: 2, max: 4 },
        bonus_rolls: 0.0,
        entries: [{
            type: 'minecraft:item',
            name: 'minecraft:iron_ingot',
            weight: 5,
            functions: [
                { function: 'minecraft:set_count', count: { type: 'minecraft:uniform', min: 1, max: 3 } },
                { function: 'minecraft:set_nbt', tag: '{x:1}' }
            ],
            conditions: [{ condition: 'minecraft:survives_explosion' }]
        }]
    }]
};
const parsed = core.解析(chest);
const entry = parsed.pools[0].entries[0];
assert.strictEqual(entry.weight, 5, '权重读出来');
assert.strictEqual(entry.countMin, 1, '数量下限');
assert.strictEqual(entry.countMax, 3, '数量上限');
const back = roundTrip('箱子', chest);
assert.deepStrictEqual(back.pools[0].entries[0].conditions,
    [{ condition: 'minecraft:survives_explosion' }], 'conditions 要留着');
assert.ok(back.pools[0].entries[0].functions.some((fn) => fn.function === 'minecraft:set_nbt'),
    '别的函数要留着');
assert.deepStrictEqual(back.pools[0].rolls, { type: 'minecraft:uniform', min: 2, max: 4 },
    '区间抽取要保留');

// 3. 改数量：1~8 会写成 set_count，改回 1 就不该再带函数
const eight = core.解析(chest);
eight.pools[0].entries[0].countMin = 1;
eight.pools[0].entries[0].countMax = 8;
const withCount = core.拼(eight);
const fn = withCount.pools[0].entries[0].functions
    .filter((item) => item.function === 'minecraft:set_count')[0];
assert.deepStrictEqual(fn.count, { type: 'minecraft:uniform', min: 1, max: 8 }, '区间数量');
eight.pools[0].entries[0].countMin = 1;
eight.pools[0].entries[0].countMax = 1;
const plain = core.拼(eight);
assert.ok(!plain.pools[0].entries[0].functions
    .some((item) => item.function === 'minecraft:set_count'), '1 个就不写 set_count');

// 4. 空条目、引用别的表、标签
const mixed = {
    type: 'minecraft:generic',
    pools: [{
        rolls: 1,
        entries: [
            { type: 'minecraft:empty', weight: 3 },
            { type: 'minecraft:loot_table', value: 'minecraft:empty' },
            { type: 'minecraft:tag', name: 'minecraft:planks', expand: true }
        ]
    }]
};
const mixedParsed = core.解析(mixed);
assert.strictEqual(mixedParsed.pools[0].entries[0].kind, 'minecraft:empty', '空条目');
assert.strictEqual(mixedParsed.pools[0].entries[1].name, 'minecraft:empty', '引用表用 value');
assert.strictEqual(mixedParsed.pools[0].entries[2].name, 'minecraft:planks', '标签用 name');
roundTrip('混合条目', mixed);

// 5. 新建：没有 pools 的空表也能拼起来
const blank = core.新建('minecraft:archaeology', 'cuihom:test');
assert.deepStrictEqual(core.拼(blank), { type: 'minecraft:archaeology', random_sequence: 'cuihom:test', pools: [] },
    '新表结构');

// 6. 加池子 + 加条目
blank.pools.push({ rolls: { mode: 'fixed', min: 1, max: 1 }, bonus: { mode: 'fixed', min: 0, max: 0 }, entries: [], raw: {} });
blank.pools[0].entries.push({ kind: 'minecraft:item', name: 'cuihom:jade', weight: 2, countMode: 'fixed', countMin: 2, countMax: 2, raw: {} });
const made = core.拼(blank);
assert.deepStrictEqual(made.pools[0].entries[0],
    { type: 'minecraft:item', name: 'cuihom:jade', weight: 2, functions: [{ function: 'minecraft:set_count', count: 2 }] },
    '新加的条目');

console.log('全部通过（' + passed + ' 次往返）');

