# Enchantment Calculator

Finds the cheapest order to combine enchanted books and items on a Minecraft
(Java or Bedrock Edition) anvil. Pick an item, choose the enchantments you want, and it
lists the anvil steps one by one. Settings > Game rules switches between Java and Bedrock rules,
lowers or removes the level limit, allows conflicting enchantments (for mods), and, in Java, adds the
enchantments of the Fancy Enchantments or Spellbound mods (data in `json/mods/`).

## Running it

It's a static site with no build step. Serve the folder over HTTP (browsers
block Web Workers on `file://`):

```
python -m http.server 8080
```

Then open http://localhost:8080.

## How it works

- `js/Engine.js`: the search. It tries every way to split the items into
  left/right groups, memoized on the subset of items, and keeps the cheapest
  result per (prior work, resulting enchantments). Follows the anvil rules
  of both editions: book vs. item multipliers, prior-work penalty `2^n - 1`, level caps, and the
  39-level limit (adjustable). It never checks conflicts: the page keeps the chosen enchantments
  and books conflict-free unless Allow conflicts is on.
- `js/Calculator.js`: Web Worker wrapper so the page stays responsive.
- `js/Logic.js`: UI helpers (automatic books, presets, shareable links).
- `js/App.js` and the modules beside it (`Wanted.js`, `Books.js`, `Ranking.js`,
  `Options.js`, `Results.js`, ...): the page, one module per section.
- `json/metadata.json`: items, enchantments, max levels, anvil weights
  (book multipliers) and conflicts. `json/text/`: every string the page shows.

## Tests

```
node test/Engine.test.js
node test/Logic.test.mjs
python test/Browser.test.py   # drives the page in Chromium (needs Playwright)
```

The engine tests include a brute-force cross-check on random inputs.

### Which tests for which change

Running everything takes about half a minute, but most changes need only a few parts. `test/test-map.json` maps each
source file (or folder) to the Node tests and the `Browser.test.py` parts that cover it, and `test/which_tests.py` reads
the files you changed (against `HEAD`, including untracked ones) and prints the commands:

```
python test/which_tests.py              # tests for what changed
python test/which_tests.py js/Books.js  # or name files
python test/which_tests.py --check      # the map is consistent (every part exists, every js/ module is mapped)
```

A file the map does not know, or one that touches everything (`App.js`, `Store.js`, `Browser.test.py`), means run the
whole suite. Rough guide:

| Change | Run |
|---|---|
| `Engine.js`, `Calculator.js` | `Engine.test.js`, `Logic.test.mjs`, `part_rerun`, `part_anvil_uses` |
| `Logic.js`, `json/metadata.json`, `json/mods/` | `Logic.test.mjs`, `Engine.test.js`, the mod and group parts (`part_two_mods`, `part_pick_*`, `part_links`) |
| `Wanted.js`, `Graph.js` | the section 1 parts (`part_section1`, `part_quick_pick`, `part_pick_*`, `part_fold_all`, `part_shelf`) |
| `Books.js` | `part_books*`, `part_typed_lines`, `part_chip_drag`, `part_chips` |
| `Results.js`, `Ranking.js` | `part_steps`, `part_anvil_uses`, `part_narrow_results`, `part_wide_morph`, `part_ranking` |
| `Motion.js`, `Dom.js`, `Style.css` | the motion and layout parts (`part_folds_motion`, `part_phone_*`, `part_layout`, `part_motion_access`, ...) |
| `json/text/`, `Text.js` | `Logic.test.mjs`, `TextCheck.mjs` |
| `ServiceWorker.js`, `index.html`, `.github/` | `Stamp.test.sh`, `part_offline` |

When you add a module, a test part or a file the page loads, add it to `test/test-map.json`; `--check` fails if a
`js/` module is missing or a named part does not exist.

## Hosting

Every push to `main` runs the tests in GitHub Actions and, if they pass, deploys the site to
GitHub Pages: https://jmarcinik3.github.io/MinecraftEnchantmentCalculator/
