# Engine, worker, Logic.js, metadata

_Read when touching Engine.js, Calculator.js, Logic.js or json/metadata.json._ (Moved from CLAUDE.md unchanged.)

- `js/Engine.js` (UMD IIFE, NOT an ES module): pure, DOM-free search. Loaded by the worker via `importScripts`
  (`self.EnchantEngine`) and by Node tests via `require`. API: `createEngine(meta, { edition }) -> { solve, combine, makeLeaf }`,
  `experienceFromLevel`, `priorWorkPenalty`, `normalizePriority`, `CRITERIA`, `EDITIONS`, `MAXIMUM_MERGE_LEVELS` (Logic.js has its own copies of the parallel ones; a test keeps them equal).
  `solve(entries, { priority, max_merge_levels, rename, onProgress })` memoizes on groups of entries, keeping the best
  nodes per enchantment signature; returns the root merge-tree node (`left`/`right` children) or null.
  A node beats another in its bucket only with no more prior work and totals no worse (`dominance`; prior work is
  compared, not keyed: about 2x faster than one bucket per prior work); when `max_step` outranks a total, the bucket
  keeps a Pareto front over (max step, totals). Old `objective` option still accepted.
  Speed: an enchantment held by only one entry (and taken by every item present) never combines, so `solve` folds it
  into the entry's `bonus` (level x weight, charged by `preview` like the rest); entries alike apart from those become
  copies of one kind, and `unfold` puts the real entries back into the chosen tree, merge by merge, checking each cost
  (with one book per enchantment, 13 books: about 7s to 20ms). Identical entries are one "kind", and a group is a
  mixed-radix code of how many of each kind it holds (`groupKinds`, kinds in signature order), so repeats are not
  re-solved. Ties: kinds are searched in signature order and `unfold` hands a kind's real entries out by name, so the
  same books in any order give the same tree. Each merge is `preview`ed into scratch space and only built if it
  survives its bucket; bucket keys are numbers (`keyLayout`), with text keys past 2^53.
  No cap on different entries (the old 20 is gone): a big search just runs long, with progress and Cancel. Logic.js
  `searchSize` counts groups/splits before folding, for the page's slow warning (`SLOW_SPLITS` in Store.js).
- `js/Calculator.js`: worker, one engine per edition. Messages in: `instantiate_metadata`, `calculate_optimal`
  (with `edition`, `rename`), `merge_preview` (one merge, for section 2's drag). Out: `progress`,
  `optimal_searched`, `calculation_failed`, `merge_previewed` (all carry `request_id`).
- `js/Logic.js` (ES module): `createLogic(meta, names)` UI helpers: rarity, display names, tooltip sort, applicable
  enchantments, `maxAll`, `buildEntries(state)`, `missing`, `extra` (result enchantments not chosen), `bestLevels`/`checkBooks`/`addBook`/`twinOf` (pre-calculation warnings: the section's amber "!" number badge is the button (Books.js `renderBooksAlert`, an `.info-tip` in `#books-alert`, drawn in the badge's place while the plain badge hides; no separate triangle), and hovering, focusing or tapping it opens a bubble that offers "Switch to Automatic" (`useAutomatic`) first, then one fix per enchantment, a book at the chosen level; adding merges into an identical entry and drops books and
  items whose only enchantment is a lower level of it (any prior work; never the last item), and unless conflicts are allowed takes the enchantments
  it conflicts with off the other entries (a book left empty goes; `dropped`), and marks on section 1 rows; Tips.js `infoTip` builds the badge), `collectSteps(root)` (steps in rounds of independent steps, cheapest first; `stepRounds` splits them), `tickStep`, `serialize`/`deserialize`
  (share links: `p` (ranking) and `e` (edition) hold names, not positions, so reordering CRITERIA or EDITIONS never changes what a link says; older links with numbers are read against the frozen `LEGACY_CRITERIA`/`LEGACY_EDITIONS`; when an item or enchantment key in metadata.json is renamed, add old -> new to `LINK_RENAMES` in Logic.js so earlier links still load; old `o` objective links still load). Also exports `roman`, `maxPriorWork(step_limit)` (highest usable
  prior work, from the 2^n - 1 penalty; `NO_LIMIT_PRIOR_WORK` 10 with no limit: the Books picker's top), `MAX_STEP_LEVELS` (39),
  `CRITERIA`, `normalizePriority`, `movePriority`, `clampStepLimit`, `EDITIONS`, `editionMetadata`, `linkEdition`, `cleanName`/`MAX_NAME_LENGTH`, `MOD_IDS`/`withMods`/`modNames`/`linkMods`, `anvilBreakChance`, `searchSize`, `MAX_COPIES`, `MAX_PRIOR_WORK`, `priorWorkPenalty`, `clampCopies`, `modsInEffect(edition, mods)`, `sameLevels`, `enchantmentList` ({ns: level} -> [{namespace, level}]). App.js `logicFor(edition, mods)` builds the helpers without switching to them (`useEdition` sets them; Link.js reads links and saved setups with their own).
- `json/metadata.json`: game data only, no names (the recovery compass takes Curse of Vanishing in Bedrock only, via that curse's `bedrock.items`; the item grid (`enchantableItems`) offers every item that takes an enchantment in either edition, so both show the same items, and an item the edition in use gives nothing says so in section 1 with a switch to the other edition (`wanted.takes_none`, `wanted.use_edition`; no presets); the enchantment key `sweeping` is Java's `sweeping_edge`, kept so old share links load): keys `enchantments` ({incompatible, items, max_level, weight,
  optional `bedrock`}), `items` (list of item namespaces; each has `img/<item>.svg`), `rarity`, `tooltip_order`. It's long, so grep for the entry you need instead of reading it all.
