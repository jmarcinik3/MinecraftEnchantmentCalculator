# Enchantment Calculator

Static site (no build, no dependencies) that finds the cheapest Java Edition anvil
order for combining enchanted books/items. Serve over HTTP (Workers fail on `file://`):
`python -m http.server 8080`.

## File map (details in `notes/`)
- `index.html`, `css/Style.css`, `ServiceWorker.js`, `manifest.webmanifest`: shell, styles, offline worker.
- `js/`: `App.js` (state changes, render, init), `Store.js` (shared state), `Dom.js` (helpers), `Motion.js` (animations), `Wanted.js` (Enchantments + item card), `Graph.js` (conflict graph), `Books.js` (Books and items), `Results.js` (Anvil uses), `Ranking.js`, `Options.js` (Settings), `Calc.js`/`Calculator.js` (worker), `Engine.js` (pure search, UMD), `Logic.js`, `Text.js`/`Languages.js`, `Link.js`, `Tips.js`, `Tour.js`.
- `json/metadata.json` (game data), `json/mods/<id>.json`, `json/text/<code>.json` (every string and name, 145 languages), `img/*.svg`, `test/`, `docs/` (local research, gitignored).

## Notes by area (read only the one you need)
- `notes/app-shell-and-state.md`: Page shell, modules, state and rendering. Read when touching index.html, App.js, Store.js, Dom.js, Motion.js's role, state shape, recalc/search keys.
- `notes/text-and-languages.md`: Text files, languages and the loader. Read when adding UI text, a language, or touching Text.js, Languages.js or json/text.
- `notes/engine-and-logic.md`: Engine, worker, Logic.js, metadata. Read when touching Engine.js, Calculator.js, Logic.js or json/metadata.json.
- `notes/receipt-settings-mods.md`: Section 4 receipt, Settings menu, mods, option rules. Read when touching the Ranked by receipt, the Settings menu, rename, mods (json/mods) or the floating '?' bubbles.
- `notes/section-results.md`: Section 4 (Anvil uses): steps, tree, hotbar, views. Read when touching Results.js, the steps, Tree, Compact, hotbar, Share, or the no-order message.
- `notes/section-enchantments.md`: Section 1/2 Enchantments, item card and bar, groups, graph. Read when touching Wanted.js, Graph.js, the item card/dock, conflict groups, presets or the picker.
- `notes/section-books.md`: Books and items section. Read when touching Books.js, cards, the picker menu, coverage chips, drags.
- `notes/app-extras-and-assets.md`: Tabs, saved setups, links, Restart, service worker, CSS/img. Read when touching the tabs, saved setups, share links, Restart, ServiceWorker.js or assets.
- `notes/ui-look-and-accessibility.md`: Shared look, marks, badges, layout, touch, keyboard, tour. Read when touching CSS tokens, marks, badges, phone/touch layout, keyboard order, Tour.js.
- `notes/design-history-rounds.md`: Design decisions by audit round. Read when a behaviour looks odd and you need the reason it was made that way.
- `notes/motion-rules.md`: Motion, scroll and layering rules. READ BEFORE adding or changing any animation, scroll hold, popup or z-index.

## Game rules implemented (Engine.js)
Book vs. item multipliers (`weight`), prior-work penalty `2^n - 1`, level caps,
merges of 40+ levels are "Too Expensive" (the user can lower this cap or remove it). Ties break on the next-ranked criterion.
Renaming (`rename`) adds 1 level to the final step, counted during the search since it can push that step past the limit.
Java gives no result for a merge that adds nothing (an unenchanted item as the sacrifice), unless it also renames: `preview`
refuses an enchantment cost of 0 there. Bedrock is left as it was. Empty books never reach the engine (`buildEntries`), and section 2
drops a book left with no enchantments when its picker closes or its last line is dragged away (`isPlainBook`).
Editions (Minecraft Wiki, "Anvil mechanics"): Java charges each enchantment's final level x multiplier; Bedrock only the
levels it gains over the target's. A metadata enchantment's `bedrock` object overrides its fields in Bedrock
(Impaling `weight` 1; Sweeping Edge `items: []`, since Bedrock lacks it). Logic.js `editionMetadata` applies the same overrides.

## Adding an item or enchantment
Edit `metadata.json` (enchantment `items` lists, `items`, `rarity`, `tooltip_order`), add its name to
`names` in every `json/text/*.json`, add `img/<item>.svg`, then run the tests.

## Tests (run after engine/logic changes)
**Which tests:** run `python test/which_tests.py` (changed files) or `python test/which_tests.py <file>`; it prints the commands from `test/test-map.json`. Keep that map current when adding a module, test part or loaded file (`--check` verifies it). Run the whole suite before a push or after touching `App.js`, `Store.js` or the test runner.
`node test/Engine.test.js` (includes brute-force cross-check) and `node test/Logic.test.mjs`
(loads Logic.js and Text.js through data: URLs, `moduleUrl` inlining their `./X.js` imports, and reads json/text directly).
`python test/Browser.test.py` drives the page in Chromium (Playwright: `pip install playwright`, `playwright install chromium`;
skips itself when it isn't installed): results, the tabs (`part_tabs`; parts switch tabs with `on(page, tab)`), ticking/folding, link with progress, hover/keyboard links, Tree, print, phone and 320px widths.
It is split into independent `part_...` functions run by `JOBS` (6; `TEST_JOBS=n` overrides, more than 6 starts timing out under load) worker threads, each keeping one Chromium (`--serial` for one thread;
`python test/Browser.test.py part_name ...` runs just those parts; `PARTS` lists the long ones first): about 26s (was 34s), serial about 99s (was 138s) with 425 checks (33 Engine, 53 Logic; `part_shelf` covers the shelf, the phone order and the graph column). Each part's contexts come from a
`PartBrowser` that sets "Show animations" off (init script, key `enchantment-calculator-no-motion`) unless the part is in `MOTION_PARTS` (the parts that test easing, copies mid-animation, glints, settings switches);
put checks of motion there, everything else in a part without. Clicks and waits give up after 6s (`DEFAULT_TIMEOUT_MS`). Wait with `settle(page)` (search idle: `<html data-search>` "pending" | "running" | "idle", set by Calc.js;
and no finite animation running) or `frames(page)`, never `wait_for_timeout` (kept once, on purpose: rapid view clicks). Animation checks never sample frames against the clock: `scrub(page, action_js, sample_js)` runs the action,
pauses every finite animation it started, steps them through their length and reads `sample_js` at each step (`eases` is the height version), so they pass at any speed. Mouse drags use `drag_to`. Newer checks: typed books and line
drags (`part_typed_lines`), coverage chips onto cards and the add bar (`part_chip_drag`), preset compare tooltip, rename (badge, count, 50/30 cut, emoji = 2), typed level limit and the No limit switch (`part_controls`), and the
service worker saving the site and the page opening and calculating offline (`part_offline`). Logic.test.mjs also checks `missing`, `conflictsWith`, `roman` and that ServiceWorker.js `FILES` lists every js/css/json file.
`bash test/Stamp.test.sh` dry-runs `.github/stamp-version.sh` on a temp copy of the site (CI runs it in the `test` job on every push and pull request), so a renamed or missed reference fails before a deploy.

## CI and hosting
`.github/workflows/pages.yml` runs both test files on every push, pull request, and manual run (the browser test is its own job,
which doesn't gate the deploy). On `main`,
if the tests pass, it copies `index.html ServiceWorker.js manifest.webmanifest css js json img font` into `_site/` and deploys to GitHub Pages at
https://jmarcinik3.github.io/MinecraftEnchantmentCalculator/. New top-level site folders must be added to that copy step.
Deploy then runs `.github/stamp-version.sh`, which adds `?v=<commit>` to the page's references to its CSS, JS modules
(and Text.js `TEXT_VERSION` for the json/text files), worker, Engine.js and metadata, and sets ServiceWorker.js `VERSION` (in `_site` only), so cached copies (phones especially) are not reused. It fails if a
reference is missing: when renaming or adding one of those files or imports, update the script.

## Conventions
camelCase functions, PascalCase classes/filenames, snake_case variables, UPPER_CASE constants.
Keep Engine.js DOM-free and UMD. Keep UI text short, and in `json/text/*.json`.
