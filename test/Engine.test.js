// Run with: node test/Engine.test.js
const assert = require("assert");
const path = require("path");
const { createEngine, experienceFromLevel, normalizePriority, CRITERIA } = require("../js/Engine.js");
const metadata = require(path.join(__dirname, "../json/metadata.json"));

// A small repeatable random generator: `lcg(seed)` returns rand(k), a whole number from 0 to k - 1.
function lcg(seed) {
    return k => (seed = (seed * 1103515245 + 12345) % 2147483648) % k;
}

const engine = createEngine(metadata);
let passed = 0;

function test(name, fn) {
    try {
        fn();
        passed++;
        console.log("  ok  " + name);
    } catch (error) {
        console.error("  FAIL " + name);
        console.error(error);
        process.exitCode = 1;
    }
}

function levelsOf(node) {
    return Object.fromEntries(node.enchantments.map(e => [e.namespace, e.level]));
}

test("experience formula matches the wiki", () => {
    assert.strictEqual(experienceFromLevel(0), 0);
    assert.strictEqual(experienceFromLevel(16), 352);
    assert.strictEqual(experienceFromLevel(30), 1395);
    assert.strictEqual(experienceFromLevel(39), 2727);
});

test("single book onto sword costs level x weight", () => {
    const result = engine.solve([["sword", [], 0], ["book", [["sharpness", 5]], 0]]);
    assert.strictEqual(result.cumulative_levels, 5);
    assert.strictEqual(result.prior_work, 1);
    assert.deepStrictEqual(levelsOf(result), { sharpness: 5 });
});

test("non-book sacrifice doubles the cost", () => {
    const left = engine.makeLeaf(["sword", [], 0]);
    const right = engine.makeLeaf(["sword", [["sharpness", 5]], 0]);
    assert.strictEqual(engine.combine(left, right).merge_levels, 10);
});

test("Java: an unenchanted item in the second slot gives nothing, unless renaming", () => {
    const plain = engine.makeLeaf(["helmet", [], 0]);
    const enchanted = engine.makeLeaf(["helmet", [["protection", 4]], 0]);
    assert.strictEqual(engine.combine(enchanted, plain), null);
    assert.strictEqual(engine.combine(plain, enchanted).merge_levels, 8);
    // Two helmets, one plain: the plain one has to be the first slot.
    const result = engine.solve([["helmet", [["protection", 4]], 0], ["helmet", [], 0]]);
    assert.strictEqual(result.left.enchantments.length, 0);
    assert.strictEqual(result.cumulative_levels, 8);
    // Renaming is a change of its own, so the anvil allows it.
    assert.ok(engine.solve([["helmet", [], 0], ["helmet", [], 0]], { rename: true }));
    assert.strictEqual(engine.solve([["helmet", [], 0], ["helmet", [], 0]]), null);
});

test("book cannot go in the left slot onto an item", () => {
    const book = engine.makeLeaf(["book", [["sharpness", 5]], 0]);
    const sword = engine.makeLeaf(["sword", [], 0]);
    assert.strictEqual(engine.combine(book, sword), null);
});

test("equal max-level enchantments do not exceed the cap", () => {
    const result = engine.solve([["book", [["sharpness", 5]], 0], ["book", [["sharpness", 5]], 0]]);
    assert.deepStrictEqual(levelsOf(result), { sharpness: 5 });
    assert.strictEqual(result.cumulative_levels, 5);
});

test("equal levels below the cap go up by one", () => {
    const result = engine.solve([["book", [["sharpness", 4]], 0], ["book", [["sharpness", 4]], 0]]);
    assert.deepStrictEqual(levelsOf(result), { sharpness: 5 });
});

test("the engine does not check conflicts: they merge at full cost", () => {
    const left = engine.makeLeaf(["sword", [["sharpness", 5]], 0]);
    const node = engine.combine(left, engine.makeLeaf(["book", [["smite", 5]], 0]));
    assert.deepStrictEqual(levelsOf(node), { sharpness: 5, smite: 5 });
    assert.strictEqual(node.merge_levels, 5);
    const all = engine.solve([
        ["sword", [], 0], ["book", [["sharpness", 5]], 0], ["book", [["smite", 5]], 0], ["book", [["bane_of_arthropods", 5]], 0]
    ]);
    assert.deepStrictEqual(levelsOf(all), { bane_of_arthropods: 5, sharpness: 5, smite: 5 });
});

test("order matters: II + II + III reaches IV", () => {
    const result = engine.solve([
        ["book", [["sharpness", 2]], 0],
        ["book", [["sharpness", 2]], 0],
        ["book", [["sharpness", 3]], 0]
    ]);
    assert.deepStrictEqual(levelsOf(result), { sharpness: 4 });
    assert.strictEqual(result.cumulative_levels, 3 + 4 + 1);
});

test("different item types cannot be combined", () => {
    assert.strictEqual(engine.solve([["sword", [], 0], ["pickaxe", [], 0]]), null);
});

test("too expensive merges are rejected", () => {
    const entries = [["sword", [], 5], ["book", [["sharpness", 5], ["unbreaking", 3], ["mending", 1]], 0]];
    assert.strictEqual(engine.solve(entries), null);
});

test("invalid input is rejected", () => {
    assert.throws(() => engine.solve([["sword", [["sharpness", 6]], 0]]));
    assert.throws(() => engine.solve([["sword", [["power", 1]], 0]]));
});

// Independent brute force: every binary merge tree, no memoization or pruning.
function bruteForce(entries) {
    const leaves = entries.map(engine.makeLeaf);
    function all(nodes) {
        if (nodes.length === 1) return nodes;
        const out = [];
        const n = nodes.length;
        for (let mask = 1; mask < (1 << n) - 1; mask++) {
            const left = nodes.filter((_, i) => mask & (1 << i));
            const right = nodes.filter((_, i) => !(mask & (1 << i)));
            for (const l of all(left)) for (const r of all(right)) {
                const c = engine.combine(l, r);
                if (c) out.push(c);
            }
        }
        return out;
    }
    const value = node => node.enchantments.reduce(
        (s, e) => s + e.level * metadata.enchantments[e.namespace].weight, 0);
    let best = null;
    for (const node of all(leaves)) {
        if (!best || value(node) > value(best) ||
            (value(node) === value(best) && node.cumulative_levels < best.cumulative_levels)) best = node;
    }
    return best;
}

test("memoized search matches brute force on random inputs", () => {
    const sword = ["sharpness", "smite", "unbreaking", "mending", "looting", "fire_aspect", "knockback", "sweeping"];
    const rand = lcg(12345);
    for (let trial = 0; trial < 60; trial++) {
        const count = 2 + rand(4);
        const entries = [["sword", [], rand(3)]];
        for (let i = 1; i < count; i++) {
            const picks = new Set([sword[rand(sword.length)], sword[rand(sword.length)]]);
            const list = [...picks].map(ns => [ns, 1 + rand(metadata.enchantments[ns].max_level)]);
            entries.push(["book", list, rand(2)]);
        }
        const fast = engine.solve(entries);
        const slow = bruteForce(entries);
        assert.strictEqual(fast === null, slow === null, JSON.stringify(entries));
        if (fast) {
            assert.strictEqual(fast.cumulative_levels, slow.cumulative_levels, JSON.stringify(entries));
            assert.deepStrictEqual(levelsOf(fast), levelsOf(slow), JSON.stringify(entries));
        }
    }
});

// Every complete merge tree, for checking any ranking against the memoized search.
// `rename` adds 1 level to the final step only, as renaming in the last anvil use does.
function allTrees(entries, cap, eng = engine, rename = false) {
    function all(nodes, extra) {
        if (nodes.length === 1) return nodes;
        const out = [];
        const n = nodes.length;
        for (let mask = 1; mask < (1 << n) - 1; mask++) {
            const left = nodes.filter((_, i) => mask & (1 << i));
            const right = nodes.filter((_, i) => !(mask & (1 << i)));
            for (const l of all(left, 0)) for (const r of all(right, 0)) {
                const c = eng.combine(l, r, cap, extra);
                if (c) out.push(c);
            }
        }
        return out;
    }
    return all(entries.map(eng.makeLeaf), rename ? 1 : 0);
}

// The best of `trees` by enchantments first, then by `priority`.
function bestTree(trees, priority) {
    const best_value = Math.max(...trees.map(valueOf));
    return trees.filter(t => valueOf(t) === best_value).sort((a, b) => {
        for (const c of priority) if (a[FIELDS[c]] !== b[FIELDS[c]]) return a[FIELDS[c]] - b[FIELDS[c]];
        return 0;
    })[0];
}

const FIELDS = { levels: "cumulative_levels", xp: "cumulative_xp", max_step: "max_step", prior_work: "prior_work" };
const valueOf = node => node.enchantments.reduce((s, e) => s + e.level * metadata.enchantments[e.namespace].weight, 0);

function permutations(list) {
    if (list.length <= 1) return [list];
    return list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map(rest => [x, ...rest]));
}

test("the same books in any order give the same tree", () => {
    const tree = n => !n.left ? n.item_namespace + "[" + n.enchantments.map(e => e.namespace + e.level).join(",") + "]" : "(" + tree(n.left) + " " + tree(n.right) + ")";
    const books = [["book", [["sharpness", 5]], 0], ["book", [["looting", 3]], 0], ["book", [["unbreaking", 3]], 0],
        ["book", [["mending", 1]], 0], ["book", [["sharpness", 4]], 0], ["book", [["sweeping", 3]], 0]];
    const want = tree(engine.solve([["sword", [], 0], ...books]));
    for (const order of [books.slice().reverse(), [books[3], books[0], books[5], books[1], books[4], books[2]]]) {
        assert.strictEqual(tree(engine.solve([["sword", [], 0], ...order])), want);
    }
});

test("every ranking and step limit matches brute force", () => {
    const sword = ["sharpness", "smite", "unbreaking", "mending", "looting", "fire_aspect", "knockback", "sweeping"];
    const orders = permutations(CRITERIA);
    const rand = lcg(777);
    for (let trial = 0; trial < 40; trial++) {
        const count = 3 + rand(3);
        const entries = [["sword", [], rand(3)]];
        for (let i = 1; i < count; i++) {
            const picks = new Set([sword[rand(sword.length)], sword[rand(sword.length)]]);
            const list = [...picks].map(ns => [ns, 1 + rand(metadata.enchantments[ns].max_level)]);
            entries.push([rand(4) === 0 ? "sword" : "book", list, rand(3)]);
        }
        const cap = [39, 39, 20, 12, 8, Infinity][rand(6)];
        const trees = allTrees(entries, cap);
        for (const priority of orders) {
            const fast = engine.solve(entries, { priority, max_merge_levels: cap });
            const label = JSON.stringify({ entries, priority, cap });
            assert.strictEqual(fast === null, trees.length === 0, label);
            if (!fast) continue;
            const best_value = Math.max(...trees.map(valueOf));
            const ranked = trees.filter(t => valueOf(t) === best_value).sort((a, b) => {
                for (const c of priority) if (a[FIELDS[c]] !== b[FIELDS[c]]) return a[FIELDS[c]] - b[FIELDS[c]];
                return 0;
            });
            const slow = ranked[0];
            assert.strictEqual(valueOf(fast), best_value, label);
            for (const c of priority) assert.strictEqual(fast[FIELDS[c]], slow[FIELDS[c]], label + " " + c);
            assert.ok(fast.max_step <= cap, label);
        }
    }
});

test("repeated identical entries match brute force for every ranking", () => {
    const orders = permutations(CRITERIA);
    const rand = lcg(2024);
    // A tiny pool, so most inputs repeat an entry.
    const pool = [["book", [["sharpness", 1]], 0], ["book", [["sharpness", 2]], 0], ["book", [["unbreaking", 1]], 1], ["sword", [], 0]];
    for (let trial = 0; trial < 25; trial++) {
        const entries = [["sword", [], rand(2)]];
        for (let i = 0, extra = 2 + rand(4); i < extra; i++) entries.push(pool[rand(pool.length)]);
        const cap = [39, 9, Infinity][rand(3)];
        const trees = allTrees(entries, cap);
        for (const priority of orders) {
            const fast = engine.solve(entries, { priority, max_merge_levels: cap });
            const label = JSON.stringify({ entries, priority, cap });
            assert.strictEqual(fast === null, trees.length === 0, label);
            if (!fast) continue;
            const best_value = Math.max(...trees.map(valueOf));
            const slow = trees.filter(t => valueOf(t) === best_value).sort((a, b) => {
                for (const c of priority) if (a[FIELDS[c]] !== b[FIELDS[c]]) return a[FIELDS[c]] - b[FIELDS[c]];
                return 0;
            })[0];
            for (const c of priority) assert.strictEqual(fast[FIELDS[c]], slow[FIELDS[c]], label + " " + c);
        }
    }
});

test("progress total counts each split of identical entries once", () => {
    // Kinds with 1, 3 and 1 copies.
    const entries = [["sword", [], 0], ...Array(3).fill(["book", [["sharpness", 1]], 0]), ["book", [["mending", 1]], 0]];
    let expected = 0;
    for (let a = 0; a <= 1; a++) for (let b = 0; b <= 3; b++) for (let c = 0; c <= 1; c++) {
        if (a + b + c > 0) expected += (a + 1) * (b + 1) * (c + 1) - 2;
    }
    const calls = [];
    engine.solve(entries, { onProgress: (done, total) => calls.push([done, total]) });
    assert.deepStrictEqual(calls[calls.length - 1], [expected, expected]);
});

test("many different enchantments fall back to text keys and stay exact", () => {
    // Every enchantment in the game between three books: too many for exact number keys.
    const names = Object.keys(metadata.enchantments);
    const third = Math.ceil(names.length / 3);
    const entries = [0, 1, 2].map(i => ["book", names.slice(i * third, (i + 1) * third).map(ns => [ns, 1]), 0]);
    const fast = engine.solve(entries, { max_merge_levels: Infinity });
    const slow = allTrees(entries, Infinity).sort((a, b) => a.cumulative_levels - b.cumulative_levels || a.cumulative_xp - b.cumulative_xp)[0];
    assert.strictEqual(fast.enchantments.length, names.length);
    assert.strictEqual(fast.cumulative_levels, slow.cumulative_levels);
});

test("Bedrock charges only the levels an enchantment gains", () => {
    const bedrock = createEngine(metadata, { edition: "bedrock" });
    const looting = ["sword", [["looting", 3]], 0];
    // Wiki example: an unchanged Looting III from an item adds 12 in Java and 0 in Bedrock.
    assert.strictEqual(engine.combine(engine.makeLeaf(looting), engine.makeLeaf(looting)).merge_levels, 12);
    assert.strictEqual(bedrock.combine(bedrock.makeLeaf(looting), bedrock.makeLeaf(looting)).merge_levels, 0);
    // Sharpness II + II = III: Java charges 3, Bedrock the 1 level gained.
    const sharp = edition_engine => edition_engine.combine(
        edition_engine.makeLeaf(["sword", [["sharpness", 2]], 0]), edition_engine.makeLeaf(["book", [["sharpness", 2]], 0]));
    assert.strictEqual(sharp(engine).merge_levels, 3);
    assert.strictEqual(sharp(bedrock).merge_levels, 1);
});

test("Bedrock: cheaper Impaling, no Sweeping Edge", () => {
    const bedrock = createEngine(metadata, { edition: "bedrock" });
    const impaling = e => e.combine(e.makeLeaf(["trident", [], 0]), e.makeLeaf(["book", [["impaling", 5]], 0])).merge_levels;
    assert.strictEqual(impaling(engine), 10);
    assert.strictEqual(impaling(bedrock), 5);
    assert.ok(engine.makeLeaf(["sword", [["sweeping", 3]], 0]));
    assert.throws(() => bedrock.makeLeaf(["sword", [["sweeping", 3]], 0]));
});

test("Bedrock search matches brute force", () => {
    const bedrock = createEngine(metadata, { edition: "bedrock" });
    const pool = ["sharpness", "unbreaking", "looting", "mending"];
    const rand = lcg(31);
    for (let trial = 0; trial < 25; trial++) {
        const entries = [["sword", [], rand(2)]];
        for (let i = 0, extra = 2 + rand(3); i < extra; i++) {
            const ns = pool[rand(pool.length)];
            entries.push([rand(4) === 0 ? "sword" : "book", [[ns, 1 + rand(metadata.enchantments[ns].max_level)]], rand(2)]);
        }
        for (const priority of [["levels", "xp"], ["max_step", "levels"]]) {
            const fast = bedrock.solve(entries, { priority });
            const trees = allTrees(entries, 39, bedrock);
            assert.strictEqual(fast === null, trees.length === 0);
            if (!fast) continue;
            const slow = bestTree(trees, normalizePriority(priority));
            for (const c of priority) assert.strictEqual(fast[FIELDS[c]], slow[FIELDS[c]], JSON.stringify({ entries, priority, c }));
        }
    }
});

test("renaming adds 1 level to the last step and can make it too expensive", () => {
    const entries = [["sword", [], 5], ["book", [["sharpness", 5], ["unbreaking", 3]], 0]];
    const plain = engine.solve(entries);
    assert.strictEqual(plain.merge_levels, 39); // 31 prior work + 5 + 3
    assert.strictEqual(plain.renamed, undefined);
    assert.strictEqual(engine.solve(entries, { rename: true }), null);
    const renamed = engine.solve(entries, { rename: true, max_merge_levels: Infinity });
    assert.strictEqual(renamed.merge_levels, 40);
    assert.strictEqual(renamed.renamed, true);
});

test("renaming matches brute force, including which order is best", () => {
    const rand = lcg(77);
    const pool = ["sharpness", "unbreaking", "looting", "fire_aspect"];
    for (let trial = 0; trial < 30; trial++) {
        const entries = [["sword", [], rand(3)]];
        for (let i = 0, extra = 2 + rand(3); i < extra; i++) {
            const ns = pool[rand(pool.length)];
            entries.push(["book", [[ns, 1 + rand(metadata.enchantments[ns].max_level)]], rand(3)]);
        }
        const cap = [39, 12, 9][rand(3)];
        for (const priority of [["levels", "xp"], ["max_step", "levels"], ["xp", "levels"]]) {
            const fast = engine.solve(entries, { priority, max_merge_levels: cap, rename: true });
            const trees = allTrees(entries, cap, engine, true);
            assert.strictEqual(fast === null, trees.length === 0, JSON.stringify({ entries, cap }));
            if (!fast) continue;
            const slow = bestTree(trees, normalizePriority(priority));
            for (const c of priority) assert.strictEqual(fast[FIELDS[c]], slow[FIELDS[c]], JSON.stringify({ entries, cap, priority, c }));
        }
    }
});

test("step limit lowers the most expensive step", () => {
    const entries = [
        ["sword", [], 0],
        ["book", [["sharpness", 5]], 0],
        ["book", [["unbreaking", 3]], 0],
        ["book", [["mending", 1]], 0],
        ["book", [["looting", 3]], 0],
        ["book", [["fire_aspect", 2]], 0]
    ];
    const free = engine.solve(entries);
    const flat = engine.solve(entries, { priority: ["max_step", "levels"] });
    assert.ok(flat.max_step <= free.max_step);
    assert.ok(flat.cumulative_levels >= free.cumulative_levels);
    const capped = engine.solve(entries, { max_merge_levels: flat.max_step });
    assert.strictEqual(capped.max_step <= flat.max_step, true);
    assert.strictEqual(engine.solve(entries, { max_merge_levels: flat.max_step - 1 }), null);
});

test("unknown or partial rankings are completed in default order", () => {
    assert.deepStrictEqual(normalizePriority(["max_step", "bogus", "max_step"]), ["max_step", "levels", "xp", "prior_work"]);
    assert.deepStrictEqual(normalizePriority(undefined), CRITERIA);
});

test("no step limit allows 40+ level steps", () => {
    const entries = [["sword", [], 5], ["book", [["sharpness", 5], ["unbreaking", 3], ["mending", 1]], 0]];
    const result = engine.solve(entries, { max_merge_levels: Infinity });
    assert.ok(result && result.max_step > 39);
    assert.throws(() => engine.solve(entries, { max_merge_levels: 0 }));
});

test("an infinite prior work penalty is never allowed", () => {
    const entries = [["sword", [], 1024], ["book", [["sharpness", 5]], 0]];
    assert.strictEqual(engine.solve(entries, { max_merge_levels: Infinity }), null);
});

test("the highest prior work the step limit allows can still be used", () => {
    // Prior work 5 costs 31; 6 would cost 63, more than 39.
    assert.ok(engine.solve([["sword", [], 5], ["book", [["mending", 1]], 0]]));
    assert.strictEqual(engine.solve([["sword", [], 6], ["book", [["mending", 1]], 0]]), null);
});

test("many repeated entries are allowed, and so are more than 20 different ones", () => {
    const result = engine.solve([["sword", [], 0], ...Array(24).fill(["book", [["sharpness", 1]], 0])], { max_merge_levels: Infinity });
    assert.deepStrictEqual(levelsOf(result), { sharpness: 5 });
    // 22 different books (the old limit was 20), each enchantment on one book only: quick, since they fold.
    const many = Object.keys(metadata.enchantments).slice(0, 22).map(ns => ["book", [[ns, 1]], 0]);
    assert.strictEqual(engine.solve(many, { max_merge_levels: Infinity }).enchantments.length, 22);
});

test("full god sword solves quickly", () => {
    const start = Date.now();
    const result = engine.solve([
        ["sword", [], 0],
        ["book", [["sharpness", 5]], 0],
        ["book", [["unbreaking", 3]], 0],
        ["book", [["mending", 1]], 0],
        ["book", [["looting", 3]], 0],
        ["book", [["fire_aspect", 2]], 0],
        ["book", [["knockback", 2]], 0],
        ["book", [["sweeping", 3]], 0]
    ]);
    assert.ok(result);
    assert.strictEqual(Object.keys(levelsOf(result)).length, 7);
    console.log(`       (${Date.now() - start} ms, ${result.cumulative_levels} levels total)`);
});

test("mace: Wind Burst book onto Density costs 6", () => {
    const left = engine.makeLeaf(["mace", [["density", 5]], 0]);
    const wind = engine.combine(left, engine.makeLeaf(["book", [["wind_burst", 3]], 0]));
    assert.deepStrictEqual(levelsOf(wind), { density: 5, wind_burst: 3 });
    assert.strictEqual(wind.merge_levels, 6);
});

test("spear: Lunge III book costs 3, Sweeping Edge is not allowed", () => {
    const result = engine.solve([["spear", [], 0], ["book", [["lunge", 3]], 0]]);
    assert.strictEqual(result.cumulative_levels, 3);
    assert.throws(() => engine.solve([["spear", [["sweeping", 1]], 0]]));
});

test("progress is reported, increases, and ends at 100%", () => {
    const calls = [];
    engine.solve([
        ["sword", [], 0],
        ["book", [["sharpness", 5]], 0],
        ["book", [["unbreaking", 3]], 0],
        ["book", [["mending", 1]], 0],
        ["book", [["looting", 3]], 0],
        ["book", [["fire_aspect", 2]], 0]
    ], { onProgress: (done, total) => calls.push([done, total]) });
    assert.ok(calls.length > 1);
    const total = calls[0][1];
    assert.strictEqual(total, 3 ** 6 - 2 ** 7 + 1);
    for (let i = 1; i < calls.length; i++) {
        assert.ok(calls[i][0] >= calls[i - 1][0]);
        assert.ok(calls[i][0] <= total);
    }
    assert.deepStrictEqual(calls[calls.length - 1], [total, total]);
});

test("a mod's enchantments join the search like the game's own", () => {
    const fancy = require(path.join(__dirname, "../json/mods/fancy_enchantments.json"));
    const merged = { ...metadata, enchantments: { ...metadata.enchantments, ...fancy.enchantments } };
    const modded = createEngine(merged);
    const ns = "fancyenchantments:air_attack";
    const max = fancy.enchantments[ns].max_level;
    const root = modded.solve([["sword", [], 0], ["book", [["sharpness", 5]], 0], ["book", [[ns, max]], 0]], { priority: ["levels", "xp", "max_step", "prior_work"] });
    assert.deepStrictEqual(levelsOf(root), { sharpness: 5, [ns]: max });
    assert.strictEqual(root.merge_levels + root.left.merge_levels + (root.left.left ? root.left.left.merge_levels : 0) > 0, true);
});

console.log(`${passed} passed`);
