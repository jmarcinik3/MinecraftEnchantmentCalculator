// Section 1: the item and the enchantments it should end up with.
import { EDITIONS, roman, sameLevels } from "./Logic.js";
import { TEXT, localeOf } from "./Text.js";
import { conflicts_toggled, language, logic, setConflictsToggled, setWantedReshaped, state, wanted_reshaped } from "./Store.js";
import { $, ICON, afterAnimation, showToast, closeDetails, closeOnOutside, focusState, follow, keepTipInView, restoreFocus, h, icon, mcMark, motionOk, nameClass, plain, readStorage, roving, scrollToView, scrubber, svgIcon, writeStorage, scrollBehavior, segmented } from "./Dom.js";
import { closeRow, easeHeight, LINE_TIMING, FOLD_EASING, FOLD_MS, foldClick, foldDetails, foldTarget, setFoldNow, growSmoothly, holdScroll, inertCopy, openRow, rollLevelBar, pillRects, slidePills } from "./Motion.js";
import { foldIcon } from "./Results.js";
import { nameField } from "./Options.js";
import { floatBubble, infoTip } from "./Tips.js";
import { conflictGraph, markGraphSearch } from "./Graph.js";
import { applySetup, clashes, commit, currentTab, defaultSetupName, deleteSetup, loadSavedMods, MAX_SETUP_NAME, readSaved, resetEverything, saveSetup, selectItem, setEdition, setupFit, setWanted } from "./App.js";

// Keeps an item button's tooltip inside the window: it sits centred under the button, shifted
// (--tip-shift) just far enough when that would pass the window's edge.
function placeTip(button) {
    const tip = button.querySelector(".item-tip");
    if (tip) keepTipInView(tip); // (Dom.js: measured while shown; CSS shows it on hover or focus too)
}

// Every item that can be enchanted, as a grid of buttons.
function itemGrid() {
    // Arrow keys move between the items as laid out (Left/Right one, Up/Down a row: the nearest in the row above or below), Home/End to the ends.
    const arrows = event => {
        const keys = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: "up", ArrowDown: "down", Home: "home", End: "end" };
        const move = keys[event.key];
        const from = event.target.closest(".item-button");
        if (move == null || !from) return;
        const buttons = [...event.currentTarget.querySelectorAll(".item-button")];
        const at = buttons.indexOf(from);
        let to = null;
        if (typeof move === "number") to = buttons[at + move];
        else if (move === "home") to = buttons[0];
        else if (move === "end") to = buttons[buttons.length - 1];
        else {
            const r = from.getBoundingClientRect(), x = r.left + r.width / 2;
            const rows = buttons.filter(b => move === "up" ? b.getBoundingClientRect().bottom <= r.top + 1 : b.getBoundingClientRect().top >= r.bottom - 1);
            const edge = move === "up" ? Math.max(...rows.map(b => b.getBoundingClientRect().top)) : Math.min(...rows.map(b => b.getBoundingClientRect().top));
            const row = rows.filter(b => Math.abs(b.getBoundingClientRect().top - edge) < 2);
            to = row.sort((p, q) => Math.abs(p.getBoundingClientRect().left + p.offsetWidth / 2 - x) - Math.abs(q.getBoundingClientRect().left + q.offsetWidth / 2 - x))[0];
        }
        if (!to) return;
        event.preventDefault();
        to.focus();
    };
    return h("div", { class: "item-grid", id: "items", onkeydown: arrows }, logic.enchantableItems().map(item => h("button", {
        type: "button",
        class: "item-button" + (state.item === item ? " selected" : ""),
        "aria-pressed": String(state.item === item),
        "data-focus": "item-" + item,
        onclick: () => selectItem(item),
        onpointerenter: event => placeTip(event.currentTarget),
        onfocus: event => placeTip(event.currentTarget)
    },
        h("span", { class: "mc-slot item-slot" }, icon(item)),
        logic.itemName(item),
        // The game's tooltip on hover or focus: the item and how many enchantments it takes.
        h("span", { class: "item-tip mc-tooltip", "aria-hidden": "true" },
            h("span", { class: nameClass("common") }, logic.itemName(item)),
            h("span", { class: "mc-ench" }, TEXT.wanted.item_takes({ count: logic.applicable(item).length }))
        )
    )));
}

// The item (not a section): the Pick an item card, under the tabs on the Item tab only (App.js applyTab hides it elsewhere): the item grid (always
// open: every item, the picked one marked) and the rename box. Hidden until an item is picked, and the item grid is section 1's until then.
// The Item tab shows the item's own picture.
export function renderItem() {
    const dock = $("#item-dock");
    const box = $("#item");
    document.querySelector(".layout").classList.toggle("has-item", Boolean(state.item));
    dock.hidden = !state.item || currentTab() !== "item";
    const focus = focusState(box);
    $("#tab-item-icon").replaceChildren(state.item ? icon(state.item) : "");
    box.replaceChildren();
    syncPresetsStar();
    if (!state.item) return;
    // Section 1, with its number like the others (it has no collapse arrow).
    box.append(h("h2", { class: "item-heading", "aria-labelledby": "item-title item-state" }, h("span", { class: "step-badge done", "aria-hidden": "true" }, mcMark("check")), h("span", { class: "sr-only", id: "item-state" }, TEXT.page.badge_done), h("span", { class: "section-title", id: "item-title" }, TEXT.page.item_heading)),
        nameField(),
        h("div", { class: "item-menu", id: "item-menu" }, itemGrid()));
    const warning = savedWarning();
    if (warning) box.querySelector(".item-heading").after(warning);
    restoreFocus(box, focus);
}

// Until an item is picked this section is the item picker, so it is "1 Item"; then the item has its own card (1) and this is
// "2 Enchantments". The heading's data-text changes too, so a language switch fills in the right title.
function sectionHeading() {
    const card = document.querySelector('[data-section="wanted"]');
    const key = state.item ? "enchantments_heading" : "item_heading";
    const title = card.querySelector("#wanted-title");
    title.dataset.text = "page." + key;
    title.textContent = TEXT.page[key];
}

// Restart (the header's button) clears almost everything, so it asks once: the first click arms the button ("Click again to restart", in the warning colours)
// for a few seconds; a second click within them restarts. (Undo is offered after the reload too.)
const RESET_ARM_MS = 3000;
export function confirmReset(button) {
    if (button.classList.contains("armed")) { resetEverything(); return; }
    button.classList.add("armed");
    const label = button.querySelector(".reset-label");
    const before = { text: label ? label.textContent : null, title: button.title, aria: button.getAttribute("aria-label") };
    if (label) label.textContent = TEXT.page.reset_confirm;
    button.title = TEXT.page.reset_confirm;
    button.setAttribute("aria-label", TEXT.page.reset_confirm);
    setTimeout(() => {
        if (!button.isConnected) return;
        button.classList.remove("armed");
        if (label) label.textContent = before.text;
        button.title = before.title;
        if (before.aria == null) button.removeAttribute("aria-label"); else button.setAttribute("aria-label", before.aria);
    }, RESET_ARM_MS);
}

// Section 1: the item grid until an item is picked; then a search box and one box
// of enchantments (conflict groups together), a box for each mod, and the conflict graph.
export function renderWanted() {
    const box = $("#wanted");
    const focus = focusState(box);
    // "Allow conflicts" turns each conflict group from a switch into plain rows (and
    // back): their old heights, so the new ones can slide from them.
    const old_groups = new Map();
    if (conflicts_toggled) {
        for (const group of box.querySelectorAll(".ench-group[data-group]")) old_groups.set(group.dataset.group, group.getBoundingClientRect().height);
    }
    // A redraw that changes the whole layout ("Allow conflicts" turns the groups into one list, a mod adds its boxes): the section eases from
    // its old height and its lists fade in (the groups that are in both still slide on their own, below).
    const reshaped = (conflicts_toggled || wanted_reshaped) && state.item ? box.getBoundingClientRect().height : null;
    const old_pills = pillRects(box); // (the view switch's highlight slides to the new view)
    setConflictsToggled(false);
    setWantedReshaped(false);
    // Each "Pick a side" section: its chosen rows (a copy, height and level bar each), selected options and border.
    const old_each = captureEach(box);
    // Each row's height, to ease a row that gets taller or shorter (a "not on your books" note appearing, say) instead of jumping.
    const old_rows = new Map([...box.querySelectorAll(ROWS)].map(row => [row.dataset.ns, row.getBoundingClientRect().height]));
    // Each "Pick one" group before: which option was chosen, how its box looked, and a copy of its row,
    // so None <-> an enchantment can animate (the row opens or closes, the options and the border fade), and its level bar
    // (rolled if the next pick has a different number of levels).
    const old_picks = new Map();
    for (const group of box.querySelectorAll(".ench-group.exclusive[data-group]")) {
        const row = group.querySelector(":scope > .ench-row:not(.leaving)"); // (not the copy of one still closing)
        const bar = [...group.querySelectorAll(".level-bar")].find(bar => !bar.closest(".leaving"));
        old_picks.set(group.dataset.group, {
            bar: bar && { levels: bar.querySelectorAll(".level-seg[data-level]").length, segments: [...bar.querySelectorAll(".level-seg[data-level]")].map(seg => seg.cloneNode(true)) },
            selected: group.querySelector(".switch-option.selected")?.dataset.focus || null,
            border: getComputedStyle(group).borderColor,
            row: row ? inertCopy(row) : null,
            ns: row ? row.dataset.ns : null,
            height: row ? row.getBoundingClientRect().height : null
        });
    }
    // The section keeps its height while it is rebuilt: the build reads the layout, and with the box empty the page was short enough that the browser pulled the scroll up
    // (the filter button, near the middle or foot of a long list, threw the page hundreds of pixels up). Let go once the new contents are in.
    if (state.item) {
        box.style.minHeight = box.getBoundingClientRect().height + "px";
        queueMicrotask(() => { box.style.minHeight = ""; });
    }
    box.replaceChildren();
    sectionHeading();
    if (!state.item) {
        box.append(
            h("p", { class: "hint intro" }, TEXT.wanted.intro),
            h("p", { class: "hint" }, TEXT.wanted.pick_item_first),
            itemGrid()
        ); // (no "Try an example" here: the header's Tour loads the example itself, App.js tryExample)
        // Your saved setups, under the grid: one click loads one's item and enchantments.
        const saved = readSaved();
        if (saved.length) {
            askSavedMods();
            box.append(h("div", { class: "saved-first", "data-presets-fold": "first" }, ...presetsFold("first", TEXT.wanted.saved_first, savedList(saved))));
        }
        restoreFocus(box, focus);
        restoreConflicts();
        return;
    }

    // An item this edition gives nothing (a recovery compass takes Curse of Vanishing in Bedrock only): it says so, with the way to the edition that does.
    if (!logic.applicable(state.item).length) {
        const other = EDITIONS.find(edition => edition !== state.edition);
        box.append(h("p", { class: "hint takes-none" }, TEXT.wanted.takes_none({ item: logic.itemName(state.item), edition: TEXT.page.editions[state.edition].label }), " ",
            h("button", { type: "button", class: "btn small", "data-focus": "takes-none-switch", onclick: () => setEdition(other) }, TEXT.wanted.use_edition({ edition: TEXT.page.editions[other].label }))));
        restoreFocus(box, focus);
        syncFoldToggle();
        return;
    }
    const { list } = wantedList();
    box.append(...[wantedSearch(), list].filter(Boolean)); // append(null) would print "null"
    if (enchant_view === "graph") {
        const graph = conflictGraph(searchMatcher());
        if (graph) box.append(graph);
    }
    if (reshaped != null && motionOk()) {
        // (Let go of the height held for the rebuild first, or a section that got shorter measured its old height and never eased; the
        // scroll goes back if the moment without it pulled it up.)
        const y = scrollY;
        box.style.minHeight = "";
        growSmoothly(box, reshaped, { duration: FOLD_MS, easing: FOLD_EASING });
        if (scrollY !== y) scrollTo(scrollX, y);
        for (const part of box.querySelectorAll(":scope > .wanted-list, :scope > .graph-box")) {
            part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, delay: 60, easing: "ease-out", fill: "backwards" });
        }
    }
    for (const group of box.querySelectorAll(".ench-group[data-group]")) {
        if (!old_groups.has(group.dataset.group)) continue;
        growSmoothly(group, old_groups.get(group.dataset.group));
        if (motionOk()) group.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" });
    }
    for (const group of box.querySelectorAll(".ench-group.exclusive[data-group]")) {
        const old = old_picks.get(group.dataset.group);
        const bar = group.querySelector(".level-bar");
        if (old && old.bar && bar) rollLevelBar(bar, old.bar.levels, old.bar.segments);
        animatePick(group, old);
    }
    for (const section of box.querySelectorAll(".pick-side[data-side]")) animateEach(section, old_each.get(section.dataset.side));
    if (motionOk() && !old_groups.size) {
        for (const row of box.querySelectorAll(ROWS)) {
            const was = old_rows.get(row.dataset.ns);
            if (was == null || row.getAnimations().length) continue;
            easeRowHeight(row, was);
        }
    }
    restoreFocus(box, focus);
    restoreConflicts();
    syncFoldToggle();
    slidePills(box, old_pills);
}

const FOLDS = "#wanted details"; // every fold-away box of section 2
// The section's rows as drawn (not the search's preview rows under the box, nor the copies of rows still closing).
const ROWS = ".ench-row[data-ns]:not(.preview-row, .leaving)";

// Eases a row's height from `from` to its new one (the box clips while it does). A row laid out as one grid row has that row
// follow the box meanwhile, so what is in it (the level bar) moves with the box both ways: left to itself, a growing box would
// lay its content out at the final size and the bar would jump there at once.
function easeRowHeight(row, from) {
    easeHeight(row, from, {
        ...LINE_TIMING,
        during() {
            if (getComputedStyle(row).gridTemplateRows.trim().split(/\s+/).length === 1) row.style.gridTemplateRows = "minmax(0, 1fr)";
            return () => { row.style.gridTemplateRows = ""; };
        }
    });
}

// A "Pick one" group after a redraw: its chosen row opens or closes when the pick goes from or to
// None, the level bar rolls (rollLevelBar) and the row eases to its new height when a switch from one
// enchantment to another changes it (a longer description, a second row of levels), the option that was
// chosen fades out of its highlight and the new one fades in, and the border changes color smoothly.
// A Pick option's look as the selected one (colours), and as a quiet one (nothing): the option that becomes or stops being selected
// fades between them.
const QUIET_OPTION = { backgroundColor: "rgba(0, 0, 0, 0)", boxShadow: "inset 0 0 0 1px rgba(0, 0, 0, 0), 0 1px 3px rgba(0, 0, 0, 0)" };
const selectedLook = look => ({ backgroundColor: look.backgroundColor, boxShadow: look.boxShadow, color: look.color });
const fadeOption = (button, from) => button.animate([from, {}], { duration: 260, easing: "ease-out" });

function animatePick(group, old) {
    if (!old || !motionOk()) return;
    const row = group.querySelector(":scope > .ench-row");
    if (row && !old.row) openRow(row);
    else if (!row && old.row) closeRow(group, old.row);
    else if (row && old.row && row.dataset.ns !== old.ns) easeRowHeight(row, old.height);
    const now = group.querySelector(".switch-option.selected"); // None is an option too, so there always is one
    if (now && now.dataset.focus !== old.selected) {
        const look = getComputedStyle(now);
        const was = old.selected && group.querySelector(`[data-focus="${CSS.escape(old.selected)}"]`);
        if (was) fadeOption(was, selectedLook(look));
        fadeOption(now, QUIET_OPTION);
    }
    if (getComputedStyle(group).borderColor !== old.border) group.animate([{ borderColor: old.border }, {}], { duration: 300, easing: "ease-out" });
}

// What a whole group is, by the first level of its conflict tree: "one" (every pair conflicts), "side" (the first level is a Pick a tree: its
// lanes are parts that all conflict with each other, whatever is nested inside them) or "any" (the first level is parts that never conflict:
// pick from any of them; a connected bracket never has this at the top, so it is only here for completeness).
function groupKind(tree) {
    if (tree.kind === "each") return "any";
    return tree.children.every(child => child.kind === "leaf") ? "one" : "side";
}

// The rows: single enchantments, "Pick one" switches, and brackets around enchantments
// that only partly conflict; curses last.
function wantedList() {
    // Chosen enchantments the custom books can't reach (none in automatic mode).
    const short = new Map(logic.checkBooks(state).short.map(s => [s.ns, s]));
    // The search box: only enchantments whose name or description has the typed text. A "Pick one" or "Pick a
    // side" card stays whole when any of its options match, a bracket keeps just the matching rows, and a mod's section opens.
    const query = plain(wanted_query);
    const matches = searchMatcher() || (() => true);
    // The graph view: the graph takes the lists' place (renderWanted draws it).
    if (enchant_view === "graph") return { list: null };
    // The funnel button: just the chosen enchantments, in one plain list (no sections, no "Conflicts with" badge), by name.
    if (chosen_only) {
        const picked = Object.keys(state.wanted).filter(ns => logic.applicable(state.item).includes(ns) && matches(ns))
            .sort((a, b) => logic.enchName(a).localeCompare(logic.enchName(b), localeOf(language)));
        return { list: h("div", { class: "wanted-list chosen-list" }, picked.length ? picked.map(ns => wantedRow(ns, short.get(ns))) : h("p", { class: "hint" }, query ? TEXT.wanted.search_none : TEXT.wanted.nothing_chosen)) };
    }
    // Group by source: every applicable enchantment as a plain row, one fold per source (Minecraft first, then each mod by name), the curses with
    // the rest of their source; no conflict groups.
    if (enchant_view === "source") {
        const all = logic.applicable(state.item).filter(matches);
        const sorted = list => list.sort((a, b) => logic.enchName(a).localeCompare(logic.enchName(b), localeOf(language)));
        const source_of = ns => logic.modOf(ns) || "";
        const sources = [...new Set(all.map(source_of))].sort((a, b) => (a !== "") - (b !== "") || a.localeCompare(b, localeOf(language)));
        const fold = (label, key, list) => groupFold(TEXT.wanted.group_titled({ label, count: list.length }), key, h("div", { class: "by-mod-rows" }, list.map(ns => wantedRow(ns, short.get(ns), true))));
        const folds = sources.map(source => fold(source || TEXT.wanted.source_minecraft, "by-mod|" + source, sorted(all.filter(ns => source_of(ns) === source))));
        return { list: h("div", { class: "wanted-list by-mod-list" }, folds.length ? folds : h("p", { class: "hint" }, TEXT.wanted.search_none)) };
    }
    const shown = group => {
        if (!query) return group;
        const hits = group.members.filter(matches);
        if (!hits.length) return null;
        if (!state.allow_incompatible && (group.exclusive || logic.conflictTree(group.members))) return group;
        return { ...group, members: hits, exclusive: false, reduced: true };
    };
    // Any other bracket that splits again and again (Logic conflictTree, a few strays set apart if it takes them) is drawn as nested sections:
    // Pick one, Pick a side, Pick any (not a bracket the search cut down: it may not be that shape).
    const severalOf = group => (state.allow_incompatible || group.reduced || group.exclusive ? null : logic.conflictTree(group.members));
    // Each Pick one / nested group is a fold-away subsection named by its type and how many enchantments it holds: "Pick a side (25)".
    // What a Pick one or Pick any group is, so several in a row can share one subsection: its label, size, key and content (null for the rest).
    const runPart = group => {
        const members = group.members;
        if (group.exclusive && !state.allow_incompatible) {
            return { label: TEXT.wanted.group_pick_one, count: members.length, key: members[0], make: () => groupSwitch(members, short, TEXT.wanted.group_pick_one) };
        }
        const several = severalOf(group);
        if (!several) return null;
        const kind = groupKind(several.tree);
        const label = { one: TEXT.wanted.group_pick_one, side: TEXT.wanted[splitWords(splitHeight(several.tree))[0]], any: TEXT.wanted[splitWords(laneHeight(several.tree) + 1)[2]] }[kind];
        return { label, count: members.length, key: members[0], make: () => pickGroupsSection(members, several, short, label) };
    };
    const groupRow = (group, bare = false) => {
        const fold = (title, key, content) => (bare ? content : groupFold(title, key, content)); // bare: the section has this one group only
        const members = group.members;
        if (group.exclusive && !state.allow_incompatible) {
            return fold(TEXT.wanted.group_titled({ label: TEXT.wanted.group_pick_one, count: members.length }), members[0], groupSwitch(members, short, TEXT.wanted.group_pick_one));
        }
        const several = severalOf(group);
        if (several) {
            const kind = groupKind(several.tree);
            const label = { one: TEXT.wanted.group_pick_one, side: TEXT.wanted[splitWords(splitHeight(several.tree))[0]], any: TEXT.wanted[splitWords(laneHeight(several.tree) + 1)[2]] }[kind];
            // (A Pick any forest always has a fold of its own, in line with Curses, even as its section's only group.)
            if (kind === "any") return groupFold(TEXT.wanted.group_titled({ label, count: members.length }), members[0], pickGroupsSection(members, several, short, label));
            return fold(TEXT.wanted.group_titled({ label, count: members.length }), members[0], pickGroupsSection(members, several, short, label));
        }
        if (members.length === 1) return wantedRow(members[0], short.get(members[0]));
        // The label folds the bracket: the chosen rows stay, the rest hide (kept in `folded_groups` across redraws).
        const key = members[0];
        const folded = folded_groups.has(key) && !query;
        return h("div", { class: "ench-group" + (members.some(ns => state.wanted[ns]) ? " has-chosen" : "") + (folded ? " folded" : ""), "data-group": key },
            h("button", {
                type: "button", class: "ench-group-label group-toggle", "data-focus": "group-" + key, "aria-expanded": String(!folded),
                onclick: event => {
                    const group = event.currentTarget.parentElement;
                    const from = group.getBoundingClientRect().height;
                    setBracket(group, !folded_groups.has(key));
                    easeHeight(group, from);
                }
            }, TEXT.wanted.group_some_conflict + " (" + members.length + ")"),
            members.map(ns => wantedRow(ns, short.get(ns), true))
        );
    };
    // Sorted by depth (a lone enchantment 0; a Pick one or a Pick any 1; a section made of such sections 2, and so on; a plain bracket last),
    // then by type (Pick any, Pick one, then the rest), then by how many enchantments the section holds (fewer first), then by its
    // alphabetically first name.
    const treeDepth = node => (node.kind === "leaf" ? 0 : 1 + Math.max(...node.children.map(treeDepth)));
    const sectionOf = group => (group.members.length === 1 || state.allow_incompatible || group.reduced ? null : group.exclusive ? { tree: { kind: "side", children: group.members.map(ns => ({ kind: "leaf", ns })) } } : logic.conflictTree(group.members));
    const depth = group => (group.members.length === 1 ? 0 : sectionOf(group) ? treeDepth(sectionOf(group).tree) : Infinity);
    const type = group => {
        const tree = sectionOf(group)?.tree;
        if (!tree) return 4;
        return { one: 1, side: 2, any: 3 }[groupKind(tree)];
    };
    const firstName = group => group.members.map(ns => logic.enchName(ns)).sort((x, y) => x.localeCompare(y))[0];
    const byKind = groups => [...groups].sort((a, b) => (depth(a) === depth(b) ? 0 : depth(a) < depth(b) ? -1 : 1) || type(a) - type(b) || a.members.length - b.members.length || firstName(a).localeCompare(firstName(b)));
    const rows = [];
    const own = []; // every group, a mod's and a curse's too (the sources have their own view)
    // With Allow conflicts every enchantment can go with every other, so none is shown as conflicting: each is a group of its own, and they all
    // end up in the one "No conflicts (N)" subsection, alphabetical.
    const all_groups = state.allow_incompatible
        ? logic.enchantmentGroups(state.item).flatMap(group => group.members.map(ns => ({ members: [ns], exclusive: false })))
        : logic.enchantmentGroups(state.item);
    for (const whole of all_groups) {
        const group = shown(whole);
        if (group) own.push(group);
    }
    // The enchantments with no conflicts go in one fold-away "Pick any (N)" subsection, ahead of the groups.
    // With only one group (Flint & Steel in the game's own list) it is shown without a subsection around it.
    const withPickAny = (groups, key) => {
        const sorted = byKind(groups);
        const alone = sorted.filter(group => group.members.length === 1);
        const others = sorted.filter(group => group.members.length !== 1);
        const single = (alone.length ? 1 : 0) + others.length === 1;
        if (single && !alone.length) return [groupRow(others[0], true)];
        // Pick ones (or Pick anys of one name) side by side share one subsection, as the same subsections inside a Pick any forest do.
        const rest = [];
        for (let from = 0; from < others.length;) {
            const part = runPart(others[from]);
            let to = from + 1;
            while (part && to < others.length && runPart(others[to])?.label === part.label) to++;
            if (to - from > 1) {
                const parts = others.slice(from, to).map(runPart);
                const total = parts.reduce((sum, p) => sum + p.count, 0);
                rest.push(groupFold(TEXT.wanted.group_titled({ label: part.label, count: total }), part.key, h("div", { class: "group-run" }, parts.map(p => p.make()))));
            } else rest.push(groupRow(others[from]));
            from = to;
        }
        if (!alone.length) return rest;
        const lone = alone.map(group => groupRow(group));
        if (single && !state.allow_incompatible) return lone; // (with conflicts allowed they are still the one "No conflicts (N)" group)
        const title = TEXT.wanted.group_titled({ label: TEXT.wanted.group_no_conflicts, count: alone.length });
        return [groupFold(title, key, h("div", { class: "pick-any-list", role: "group", "aria-label": TEXT.wanted.group_no_conflicts }, lone)), ...rest];
    };
    rows.push(...withPickAny(own, "pick-any"));
    if (query && !rows.length) rows.push(h("p", { class: "hint" }, TEXT.wanted.search_none));
    return { list: h("div", { class: "wanted-list" }, rows) };
}

// What is typed in section 1's search box (kept across redraws and items), and the text without case or accents.
let wanted_query = "";

// The funnel button's state: only the chosen enchantments (kept in this browser).
const CHOSEN_ONLY_STORAGE_KEY = "enchantment-calculator-chosen-only";
let chosen_only = readStorage(CHOSEN_ONLY_STORAGE_KEY, false) === true;
// How section 2 lists the enchantments: "conflicts" (the groups), "source" (every one by its source, no conflict groups) or "graph" (the conflict graph
// instead of the lists). Kept in this browser; the old layers button's key ("by-mod") still reads as "source".
const ENCHANT_VIEW_STORAGE_KEY = "enchantment-calculator-enchant-view";
const ENCHANT_VIEWS = ["conflicts", "source", "graph"];
let enchant_view = (() => {
    const saved = readStorage(ENCHANT_VIEW_STORAGE_KEY, null);
    return ENCHANT_VIEWS.includes(saved) ? saved : readStorage("enchantment-calculator-by-mod", false) === true ? "source" : "conflicts";
})();

// A tap and hold on a touch screen: `fn` after 450ms, unless the finger moves or lifts first (`el.long_press` stamps it, so the click that follows is ignored).
function longPress(el, fn) {
    let timer = 0;
    const stop = () => clearTimeout(timer);
    el.addEventListener("pointerdown", event => {
        if (event.pointerType !== "touch") return;
        stop();
        timer = setTimeout(() => { el.long_press = Date.now(); fn(); }, 450);
    });
    for (const type of ["pointerup", "pointercancel", "pointermove", "pointerleave"]) el.addEventListener(type, stop);
}
const justHeld = el => el.long_press && Date.now() - el.long_press < 800;

// The test the search applies to an enchantment (its name or description has the typed text), or null with no search.
function searchMatcher() {
    const query = plain(wanted_query);
    return query ? ns => plain(logic.enchName(ns) + " " + logic.describe(ns)).includes(query) : null;
}

// The search box above the list. Typing redraws only the list (and marks the graph), so the box keeps its focus.
// Folds or unfolds a plain conflict bracket (no animation: the caller eases its height).
function setBracket(group, folded) {
    const key = group.dataset.group;
    if (folded) folded_groups.add(key); else folded_groups.delete(key);
    group.classList.toggle("folded", folded);
    group.querySelector(":scope > .group-toggle").setAttribute("aria-expanded", String(!folded));
    syncFoldToggle();
}

// Expand all / Collapse all is one icon that shows what it would do: fold while anything in the section is open (a box, a group, a plain
// bracket; a box mid-slide counts where it is heading), and unfold once everything is folded. So it starts as Collapse, as the list opens open.
// It follows each fold by hand too (a `toggle` of any box, setBracket).
// Like section 4's: Expand while most of the boxes, subsections and brackets are folded, else Collapse.
// Only what shows counts: a group inside a closed box (a mod's) is hidden with it, and the box counts once, as closed.
const showsNow = node => { for (let up = node.parentElement.closest("details"); up; up = up.parentElement.closest("details")) if (!foldTarget(up)) return false; return true; };
function mostFolded() {
    const states = [...[...document.querySelectorAll(FOLDS)].filter(showsNow).map(details => foldTarget(details)),
        ...[...document.querySelectorAll("#wanted .ench-group[data-group]")].filter(group => group.querySelector(":scope > .group-toggle") && showsNow(group)).map(group => !group.classList.contains("folded")),
        // (The lanes of the splits, Forest 1 to Leaf 2, count too.)
        ...[...document.querySelectorAll("#wanted .side-lane")].filter(showsNow).map(lane => !lane.classList.contains("lane-folded"))];
    const open = states.filter(Boolean).length;
    return open < states.length - open;
}
function syncFoldToggle() {
    const button = document.querySelector("#wanted .fold-toggle");
    if (!button) return;
    const expand = mostFolded();
    const label = expand ? TEXT.wanted.expand_groups_label : TEXT.wanted.collapse_groups_label;
    button.dataset.action = expand ? "expand" : "collapse";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.replaceChildren(foldIcon(expand));
}
let fold_sync_ready = false;
function watchFolds() {
    if (fold_sync_ready) return;
    fold_sync_ready = true;
    // `toggle` doesn't bubble, so the listener captures it on its way to each box.
    document.querySelector("#wanted").addEventListener("toggle", syncFoldToggle, true);
}

// Expand all / Collapse all for section 1: every fold-away box and group subsection, and the folds of the plain conflict brackets.
// Each box that changes eases like a section does (foldDetails, easeHeight); ones inside another that changes just follow it.
function foldWanted(open) {
    const y = scrollY; // (measuring a box shut shortens the page for a moment, and the scroll was pulled up with it: put back below)
    const changing = new Set([...document.querySelectorAll(FOLDS)].filter(details => foldTarget(details) !== open)); // (where each is heading: one mid-slide is still `open`)
    const outer = node => { let up = node.parentElement.closest("details"); while (up && !changing.has(up)) up = up.parentElement.closest("details"); return up; };
    const tops = [...changing].filter(details => !outer(details));
    const brackets = [...document.querySelectorAll("#wanted .ench-group[data-group]")].filter(group => group.classList.contains("folded") === open && group.querySelector(":scope > .group-toggle"));
    const free = brackets.filter(group => !outer(group)).map(group => [group, group.getBoundingClientRect().height]);
    const run = () => { for (const [group, from] of free) easeHeight(group, from); };
    // Every lane of the splits (forests to leaves) opens or folds with them, and stays so across redraws (`folded_lanes`).
    // (Closing, a lane inside a box that slides shut folds once the box has: folded first, the box's height was measured without them, and
    // thousands of pixels of the page went at once, the scroll with them.)
    const lanes = [...document.querySelectorAll("#wanted .side-lane")];
    const shutting = lane => !open && tops.find(details => details.contains(lane));
    const foldLane = lane => {
        const title = lane.querySelector(":scope > .lane-title");
        lane.classList.toggle("lane-folded", !open);
        title?.setAttribute("aria-expanded", String(open));
    };
    for (const lane of lanes) {
        const key = lane.querySelector(":scope > .lane-title")?.dataset.focus?.slice("lane-".length);
        if (key) { if (open) folded_lanes.delete(key); else folded_lanes.add(key); }
        if (!shutting(lane)) foldLane(lane);
    }
    if (open) {
        for (const details of changing) if (outer(details)) setFoldNow(details, true);
        for (const group of brackets) setBracket(group, false);
        for (const details of tops) foldDetails(details, true);
        run();
    } else {
        for (const details of tops) foldDetails(details, false, [...changing].filter(nested => nested !== details && details.contains(nested)));
        for (const group of brackets) setBracket(group, true);
        run();
        for (const details of tops) {
            const inside = lanes.filter(lane => shutting(lane) === details);
            if (!inside.length) continue;
            const slide = details.getAnimations();
            const later = () => { if (!foldTarget(details)) inside.forEach(foldLane); }; // (not if Expand all turned it back meanwhile)
            if (slide.length) afterAnimation(slide, later); else later();
        }
    }
    if (Math.abs(scrollY - y) > 1) scrollTo(scrollX, y); // (the boxes now hold their old heights while they ease: the page follows them down)
    syncFoldToggle();
}

// Opens every box, group subsection and bracket in section 1 (the guided tour shows them all).
export function expandWanted() { if (document.querySelector("#wanted .fold-toggle")) foldWanted(true); }

// The "?" beside the fold buttons: what each kind of group means (a bubble that floats over the page, like the other tips).
function groupLegend() {
    const item = (term, text) => h("span", { class: "legend-item" }, h("strong", {}, term), " ", text);
    const tip = infoTip("groups-legend", "?", TEXT.wanted.legend_label, [
        item(TEXT.wanted.group_pick_one, TEXT.wanted.legend_one),
        item(TEXT.wanted.group_pick_tree + ", " + TEXT.wanted.group_pick_branch + ", " + TEXT.wanted.group_pick_twig + ", " + TEXT.wanted.group_pick_leaf, TEXT.wanted.legend_side),
        item(TEXT.wanted.group_pick_forest, TEXT.wanted.legend_part),
        item(TEXT.wanted.group_pick_any, TEXT.wanted.legend_any),
        item("⇄", TEXT.wanted.legend_stray),
        item(TEXT.wanted.group_forest_n({ n: 2 }) + " › " + TEXT.wanted.group_tree_n({ n: 1 }) + " › " + TEXT.wanted.group_leaf_n({ n: 1 }), TEXT.wanted.legend_badges)
    ], "group-legend");
    tip.querySelector(".info-tip-bubble").setAttribute("role", "tooltip");
    floatBubble(tip);
    return tip;
}

// The search box with the fold toggle and the groups "?" beside it (below it when the card is too narrow for both).
function wantedSearch() {
    watchFolds();
    const toggle = h("button", { type: "button", class: "icon-btn fold-toggle", "data-focus": "wanted-fold", onclick: () => foldWanted(mostFolded()) });
    // Remove all: clears every chosen enchantment (the plain item), disabled while nothing is chosen.
    const none = Object.keys(state.wanted).length === 0;
    const clear = h("button", {
        type: "button", class: "icon-btn clear-all", "data-focus": "wanted-clear-all", disabled: none,
        title: TEXT.wanted.clear_all, "aria-label": TEXT.wanted.clear_all,
        // (Disabled once it has cleared everything, so the focus goes to the search box beside it, not the page's top.)
        onclick: () => { const had = document.activeElement?.classList.contains("clear-all"); state.wanted = {}; commit(); if (had) document.querySelector("#wanted .wanted-search")?.focus(); }
    }, clearIcon());
    // The filter funnel: hollow while the list shows everything, solid while it shows only the chosen enchantments.
    const filter = h("button", {
        type: "button", class: "icon-btn chosen-filter" + (chosen_only ? " on" : ""), "data-focus": "chosen-filter", "aria-pressed": String(chosen_only),
        title: chosen_only ? TEXT.wanted.filter_chosen_on : TEXT.wanted.filter_chosen, "aria-label": TEXT.wanted.filter_chosen,
        onclick: () => {
            // The list grows or shrinks by hundreds of pixels (its height eases): the scroll stays where it was, or at the page's new foot, since iPhone Safari let it fall to the top meanwhile.
            const y = scrollY;
            chosen_only = !chosen_only;
            writeStorage(CHOSEN_ONLY_STORAGE_KEY, chosen_only);
            renderWanted();
            holdScroll(y, document.querySelector("#wanted"));
        }
    }, svgIcon("0 0 16 16", [["path", { d: "M2 3h12l-4.6 5.6V13l-2.8 1.4V8.6z" }]],
        chosen_only ? { fill: "currentColor", stroke: "currentColor", "stroke-width": "1.5", "stroke-linejoin": "round", "aria-hidden": "true" } : { fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linejoin": "round", "aria-hidden": "true" }));
    // How the enchantments are organized: by conflicts (the groups), by source (Minecraft, each mod, the curses apart) or as the conflict graph.
    const graph_view = enchant_view === "graph";
    const view_icons = {
        conflicts: () => svgIcon("0 0 16 16", [["path", { d: "M2.5 3h4v10h-4zM9.5 3h4v4h-4zM9.5 9h4v4h-4z" }]], { fill: "none", stroke: "currentColor", "stroke-width": "1.3", "stroke-linejoin": "round", "aria-hidden": "true" }),
        source: () => svgIcon("0 0 16 16", [["path", { d: "M8 2 1.5 5.2 8 8.4l6.5-3.2z" }], ["path", { d: "m1.5 8 6.5 3.2L14.5 8" }], ["path", { d: "m1.5 10.8 6.5 3.2 6.5-3.2" }]], { fill: "none", stroke: "currentColor", "stroke-width": "1.3", "stroke-linejoin": "round", "aria-hidden": "true" }),
        graph: () => svgIcon("0 0 16 16", [["path", { d: "M4 4.5 12 3.5M4 4.5 8 12.5M12 3.5 8 12.5" }], ["circle", { cx: "4", cy: "4.5", r: "1.8" }], ["circle", { cx: "12", cy: "3.5", r: "1.8" }], ["circle", { cx: "8", cy: "12.5", r: "1.8" }]], { fill: "currentColor", stroke: "currentColor", "stroke-width": "1.2", "stroke-linecap": "round", "aria-hidden": "true" })
    };
    const view_switch = segmented("enchant-view", TEXT.wanted.view_label, ENCHANT_VIEWS.map(view => ({
        selected: enchant_view === view, content: view_icons[view](),
        attrs: { "data-focus": "view-" + view, title: TEXT.wanted["view_" + view], "aria-label": TEXT.wanted["view_" + view] },
        onclick: () => {
            if (enchant_view === view) return;
            const y = scrollY;
            enchant_view = view;
            writeStorage(ENCHANT_VIEW_STORAGE_KEY, view);
            renderWanted();
            holdScroll(y, document.querySelector("#wanted"));
        }
    })));
    // (The graph shows every conflict at once: the funnel and Expand/Collapse have nothing to act on there.)
    if (graph_view) { filter.disabled = true; toggle.disabled = true; }
    // What Enter would add, as cards, under the box.
    const preview = h("div", { class: "search-preview", role: "status", "aria-live": "polite" });
    fillTypedPreview(preview);
    return h("div", { class: "search-row" }, searchInput(), h("span", { class: "fold-buttons" }, view_switch, filter, clear, toggle, groupLegend()), preview);
}

// A small × in a circle: Remove all.
function clearIcon() {
    return svgIcon("0 0 16 16", ["M8 1.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13", "M5.5 5.5l5 5M10.5 5.5l-5 5"].map(d => ["path", { d }]), { class: "clear-icon", "aria-hidden": "true" });
}

// The box's text fades out at an end where more of it lies out of sight (a long text, or the caret in the middle of one), as the item bar's list and the Tree's captions do.
function fadeSearchEnds(input) {
    const update = () => {
        const more_right = input.scrollLeft + input.clientWidth < input.scrollWidth - 1;
        input.style.setProperty("--fade-left", input.scrollLeft > 0 ? "22px" : "0px");
        input.style.setProperty("--fade-right", more_right ? "22px" : "0px");
    };
    for (const type of ["input", "scroll", "focus", "blur", "keyup", "click"]) input.addEventListener(type, update);
    if (typeof ResizeObserver === "function") new ResizeObserver(update).observe(input);
    requestAnimationFrame(update);
    return input;
}

function searchInput() {
    return fadeSearchEnds(h("input", {
        type: "search", class: "wanted-search", value: wanted_query, placeholder: TEXT.wanted.search, "aria-label": TEXT.wanted.search, "data-focus": "wanted-search",
        // Enter adds what is typed ("prot 4, mending", "thorns III": each piece through parseBooks, the max level when none is typed) and clears the box. Incompatible
        // enchantments typed together are not added at all: the cards involved shake, a toast says why, and the text stays.
        onkeydown: event => {
            if (event.key !== "Enter" || !event.target.value.trim()) return;
            event.preventDefault();
            const { next, picks } = typedPicks(event.target.value);
            const refused = picks.filter(pick => pick.refused);
            if (refused.length) {
                const involved = new Set(refused.flatMap(pick => [pick.ns, ...pick.refused]));
                for (const row of document.querySelectorAll("#wanted .preview-row")) {
                    if (!involved.has(row.dataset.ns)) continue;
                    row.classList.remove("shake");
                    void row.offsetWidth; // (restarts the shake)
                    row.classList.add("shake");
                    setTimeout(() => row.classList.remove("shake"), 600);
                }
                showToast(TEXT.wanted.add_refused_toast({ pairs: refused.map(pick => TEXT.wanted.add_conflict_pair({ name: logic.enchName(pick.ns), others: pick.refused.map(logic.enchName) })) }), null, 6000);
                return;
            }
            if (!picks.length) return;
            wanted_query = "";
            state.wanted = next;
            commit();
            document.querySelector("#wanted .wanted-search")?.focus();
        },
        oninput: event => {
            wanted_query = event.target.value;
            fillTypedPreview(document.querySelector("#wanted .search-preview"));
            if (enchant_view === "graph") { markGraphSearch(searchMatcher()); return; } // (the graph rings what matches; there is no list to filter)
            const section = document.querySelector("#wanted");
            const before = section.getBoundingClientRect().height; // (the list filters, and the section eases to its new height)
            const { list } = wantedList();
            document.querySelector("#wanted .wanted-list").replaceWith(list);
            markGraphSearch(searchMatcher());
            restoreConflicts();
            growSmoothly(section, before, { duration: 200, easing: "ease-out" });
        }
    }));
}

// "Conflicts with N" chips on the rows of a conflict bracket. Hovering (or keyboard-focusing) a chip lights the rows it
// conflicts with and shows their names in a game tooltip (the first TIP_CAP, then "+N more"); clicking or tapping it keeps
// both until a click elsewhere, Escape, or a click on the chip again, as the page's other tooltips close.
const TIP_CAP = 8;
let conflict_tip = null;   // the tooltip on screen
let conflict_pin = null;   // the enchantment whose chip was clicked to keep its tooltip and highlights
let conflict_shown = null; // the enchantment whose tooltip is on screen

function conflictChip(ns, count) {
    return h("button", {
        type: "button", class: "conflict-chip" + (conflict_pin === ns ? " pinned" : ""), "data-conflicts": ns, "data-focus": "conflicts-" + ns,
        "aria-pressed": String(conflict_pin === ns),
        // Not by hover on touch, where a tap would leave it lit; the click pins it there.
        onmouseenter: event => { if (matchMedia("(hover: hover)").matches) showConflicts(event.currentTarget, ns); },
        onmouseleave: restoreConflicts,
        onfocus: event => { if (event.currentTarget.matches(":focus-visible")) showConflicts(event.currentTarget, ns); },
        onblur: restoreConflicts,
        onclick: event => {
            event.stopPropagation();
            conflict_pin = conflict_pin === ns ? null : ns;
            if (conflict_pin) showConflicts(event.currentTarget, ns); else hideConflicts();
            for (const chip of document.querySelectorAll("#wanted .conflict-chip")) {
                chip.classList.toggle("pinned", chip.dataset.conflicts === conflict_pin);
                chip.setAttribute("aria-pressed", String(chip.dataset.conflicts === conflict_pin));
            }
        }
    }, TEXT.wanted.conflicts_with({ count }));
}

function chipOf(ns) {
    return document.querySelector(`#wanted .conflict-chip[data-conflicts="${ns}"]`);
}

function showConflicts(chip, ns) {
    hideConflicts();
    const names = logic.conflictsWith(ns, state.item).map(logic.enchName);
    if (!names.length) return;
    conflict_shown = ns;
    chip.closest(".ench-row").classList.add("rival-self");
    for (const row of document.querySelectorAll("#wanted .ench-row[data-ns]")) if (logic.conflicts(ns, row.dataset.ns)) row.classList.add("rival");
    const shown = names.slice(0, TIP_CAP);
    if (names.length > TIP_CAP) shown.push(TEXT.wanted.conflicts_more({ count: names.length - TIP_CAP }));
    conflict_tip = h("div", { class: "mc-tooltip conflict-tip", role: "tooltip" }, TEXT.wanted.conflicts_title({ names: shown }));
    document.body.append(conflict_tip);
    placeConflictTip(chip);
}

// Under the chip, kept on screen (above it near the window's foot), following the chip as the page scrolls (Dom.js follow); gone with it.
function placeConflictTip(chip) {
    const tip = conflict_tip, ns = conflict_shown;
    follow(tip, () => { const now = ns === conflict_shown && chipOf(ns); return now ? now.getBoundingClientRect() : null; },
        { showing: () => conflict_tip === tip, lost: () => { if (conflict_tip === tip) hideConflicts(); } });
}

function hideConflicts() {
    if (conflict_tip) conflict_tip.remove();
    conflict_tip = null;
    conflict_shown = null;
    for (const row of document.querySelectorAll("#wanted .rival, #wanted .rival-self")) row.classList.remove("rival", "rival-self");
}

// Back to what is kept (the pinned chip's tooltip and highlights, if its row is still there), after a pointer leaves a chip or a redraw.
function restoreConflicts() {
    hideConflicts();
    if (!conflict_pin) return;
    const chip = chipOf(conflict_pin);
    if (chip) showConflicts(chip, conflict_pin); else conflict_pin = null;
}

// A click elsewhere or Escape lets go of the pinned chip, like the "?" bubbles; the tooltip follows its chip on scroll.
export function setupConflictTips() {
    const release = () => {
        conflict_pin = null;
        hideConflicts();
        for (const chip of document.querySelectorAll("#wanted .conflict-chip")) { chip.classList.remove("pinned"); chip.setAttribute("aria-pressed", "false"); }
    };
    closeOnOutside({
        open: () => conflict_pin || conflict_shown,
        inside: event => !conflict_pin || event.target.closest(".conflict-chip"), // a click only lets go of a pinned chip
        close: release
    });
}

// The conflict brackets the user folded (by their first enchantment), in this visit.
const folded_groups = new Set();
// A Pick one or nested group is a subsection under its section (Enchantments, a mod's), folded away by its header (kept across redraws).
const closed_groups = new Set();
function groupFold(title, key, content) {
    const remember = open => {
        if (wanted_query.trim()) return; // opened by the search, not by the user
        if (open) closed_groups.delete(key); else closed_groups.add(key);
    };
    // (The toggle event comes late, and while a box slides shut it is still open: its target, foldTarget, is what the user asked for.
    // Reading `open` there undid a close when the section redrew mid-slide.)
    return h("details", { class: "group-fold", "data-fold": key, open: !closed_groups.has(key) || Boolean(wanted_query.trim()), ontoggle: event => remember(foldTarget(event.target)) },
        h("summary", { onclick: foldClick(remember) }, title), content);
}

// The header's Presets star is solid while one of the saved setups for this item is the setup on screen, outlined otherwise.
function syncPresetsStar() {
    const button = $("#presets-menu > summary");
    if (!button) return;
    const saved = readSaved();
    if (saved.length) askSavedMods();
    const mine = state.item ? saved.filter(setup => setup.item === state.item).map(setup => setupFit(setup)).filter(fit => fit) : [];
    button.classList.toggle("active", mine.some(fit => Object.keys(fit.wanted).length > 0 && sameLevels(fit.wanted, state.wanted)));
}

// Your saved setups (first screen) fold away from their label, a button with the page's fold chevron; which are
// closed is kept in this browser. The box eases to its new height (Motion.js easeHeight).
const PRESETS_FOLD_KEY = "enchantment-calculator-presets-closed";
const closed_presets = new Set((() => { const list = readStorage(PRESETS_FOLD_KEY, []); return Array.isArray(list) ? list : []; })());
function presetsFold(key, label, body) {
    const open = !closed_presets.has(key);
    return [
        h("button", {
            type: "button", class: "presets-label presets-toggle", "aria-expanded": String(open), "data-focus": "presets-fold-" + key,
            onclick: () => {
                const box = document.querySelector(`[data-presets-fold="${key}"]`);
                const from = box ? box.getBoundingClientRect().height : null;
                if (open) closed_presets.add(key); else closed_presets.delete(key);
                writeStorage(PRESETS_FOLD_KEY, [...closed_presets]);
                renderWanted();
                const again = document.querySelector(`[data-presets-fold="${key}"]`);
                if (again && from != null && motionOk()) easeHeight(again, from);
            }
        }, h("span", { class: "fold-chevron", "aria-hidden": "true" }), label),
        open ? h("div", { class: "presets-body" }, body) : null
    ];
}

// Which game rules the last saved setup loaded changed (edition, mods, Allow conflicts), until dismissed or another preset is chosen; only for its item.
function savedWarning() {
    if (!saved_warning || saved_warning.item !== state.item) return null;
    return h("div", { class: "saved-warning", role: "status" },
        h("span", {}, TEXT.wanted.saved_rules({ name: saved_warning.name, list: saved_warning.changes })),
        h("button", { type: "button", class: "saved-warning-x", title: TEXT.wanted.dismiss, "aria-label": TEXT.wanted.dismiss, onclick: () => { saved_warning = null; renderItem(); } }, ICON.close()));
}

// The header's Presets menu (`#presets-menu`, a <details>): every preset in one list:
// saved setup, for any item (`savedList`), and "Save current…" (the name box). Choosing one closes the menu.
export function renderPresetsMenu(opening = false) {
    const panel = $("#presets-panel");
    if (!panel) return;
    // Drawn only while the menu is open (every redraw of the page drew all its groups, unseen); a click on its button draws it just before it opens (App.js init).
    if (!opening && !$("#presets-menu")?.open) { panel.dataset.stale = "1"; return; }
    delete panel.dataset.stale;
    // A redraw (a group opening or closing, a preset removed) keeps the list where it was scrolled and the focus on the control that had it.
    const old_list = panel.querySelector(".presets-menu-groups");
    const scroll = old_list ? old_list.scrollTop : 0;
    const focused = focusState(panel);
    const saved = readSaved();
    if (saved.length) askSavedMods();
    panel.replaceChildren(...h("div", {},
        h("div", { class: "presets-menu-title" }, TEXT.page.saved),
        saved.length ? savedGroups(saved) : h("p", { class: "hint" }, TEXT.page.saved_empty),
        state.item ? (menu_saving ? saveForm(() => { menu_saving = false; renderPresetsMenu(); }) : h("button", {
            type: "button", class: "btn small", "data-focus": "menu-save", onclick: () => { menu_saving = true; renderPresetsMenu(); const box = $("#presets-panel .saved-form input"); if (box) box.focus(); }
        }, TEXT.wanted.save_current)) : null
    ).childNodes);
    const list = panel.querySelector(".presets-menu-groups");
    if (list) list.scrollTop = scroll;
    restoreFocus(panel, focused);
}
let menu_saving = false; // the Presets menu's name box is open

// A group just opened that runs past the bottom of the menu's list: the list scrolls down just far enough to show its last preset, or, when the group is
// taller than the list, brings its heading to the top.
// A group of the Presets menu opens or closes with the page's fold: it eases from its old height (a closing one keeps a copy of its list until the end).
function toggleMenuGroup(item, open, old_group) {
    const from = old_group ? old_group.getBoundingClientRect().height : 0;
    const copy = open && old_group?.querySelector(".saved-list") ? inertCopy(old_group.querySelector(".saved-list")) : null;
    if (open) open_menu_items.delete(item); else open_menu_items.add(item);
    renderPresetsMenu();
    if (!open) revealMenuGroup(item); // (first: it measures the group at its open size, and its scroll runs with the fold)
    const head = document.querySelector(`#presets-panel [data-focus="menu-item-${CSS.escape(item)}"]`);
    const group = head && head.closest(".presets-menu-group");
    if (!group || !motionOk()) return;
    // Opening, a copy of the old list stays in it while it grows (laid in after the new height is measured).
    easeHeight(group, from, copy ? { during: () => { group.append(copy); return () => copy.remove(); } } : {});
}

function revealMenuGroup(item) {
    const list = document.querySelector("#presets-panel .presets-menu-groups");
    const head = list && list.querySelector(`[data-focus="menu-item-${CSS.escape(item)}"]`);
    if (!head) return;
    const group = head.closest(".presets-menu-group");
    const box = list.getBoundingClientRect(), at = group.getBoundingClientRect();
    if (at.bottom <= box.bottom + 0.5) return; // (all of it shows already)
    const top = list.scrollTop + (at.height > list.clientHeight ? at.top - box.top : at.bottom - box.bottom);
    list.scrollTo({ top, behavior: scrollBehavior() });
}

// The menu's saved presets, one group per item under its icon and name, the items in alphabetical order (in the page's language). Each group folds from its
// heading (the page's fold chevron, and how many presets it holds); all start folded, and the ones opened stay open while the page is open.
const open_menu_items = new Set();
function savedGroups(saved) {
    const items = [...new Set(saved.map(setup => setup.item))]
        .sort((a, b) => logic.itemName(a).localeCompare(logic.itemName(b), localeOf(language)));
    return h("div", { class: "presets-menu-groups" }, items.map(item => {
        const open = open_menu_items.has(item);
        const list = saved.filter(setup => setup.item === item);
        return h("div", { class: "presets-menu-group" },
            h("button", {
                type: "button", class: "presets-menu-item", "aria-expanded": String(open), "data-focus": "menu-item-" + item,
                onclick: event => toggleMenuGroup(item, open, event.currentTarget.closest(".presets-menu-group"))
            }, h("span", { class: "fold-chevron", "aria-hidden": "true" }), logic.isItem(item) ? icon(item, true) : null, logic.itemName(item),
                h("span", { class: "saved-count" }, String(list.length))),
            open ? savedList(list, "grouped") : null);
    }));
}

// ---------- Saved setups (the header's Presets menu and the first screen) ----------
let saved_warning = null;     // { item, name, changes }: the game rules the last loaded setup changed, shown in the Pick an item card until dismissed or another preset
let saved_mods_asked = false;

// Loads a saved setup (its item, enchantments and the game rules they need); the item card says which rules changed.
async function loadSaved(setup) {
    const fit = setupFit(setup);
    if (!fit || !fit.usable) return;
    const menu = $("#presets-menu");
    // (Chosen from the header's menu, which closes: the focus goes back to its button, not the page's top.)
    if (menu && menu.open) closeDetails(menu);
    saved_warning = fit.changes.length ? { item: fit.item, name: setup.name, changes: fit.changes } : null;
    if (!(await applySetup(setup))) { saved_warning = null; renderItem(); }
}

// The name box: Enter (or Save) saves the current setup under the name typed (or the item and its enchantments), Escape closes it. Refused, with the
// box staying open and saying why: a name this item already has a setup under (another item's may share it), or a setup already saved (same item,
// enchantments and rules) under any name.
function saveForm(done) {
    const error = h("p", { class: "saved-form-error", role: "alert", hidden: true });
    const input = h("input", {
        type: "text", class: "rename-input", maxlength: MAX_SETUP_NAME, placeholder: defaultSetupName(), "aria-label": TEXT.page.save_name_label,
        onkeydown: event => { if (event.key === "Escape") { event.stopPropagation(); done(); } },
        oninput: () => { error.hidden = true; input.removeAttribute("aria-invalid"); }
    });
    return h("div", { class: "saved-form-box" },
        h("form", {
            class: "saved-form",
            onsubmit: event => {
                event.preventDefault();
                const name = input.value.trim() || defaultSetupName();
                const saved = saveSetup(name);
                if (!saved.ok) {
                    error.textContent = saved.error === "exists" ? TEXT.wanted.saved_exists({ name: saved.name })
                        : TEXT.wanted.saved_name_taken({ name, item: logic.itemName(state.item) });
                    error.hidden = false;
                    input.setAttribute("aria-invalid", "true");
                    input.focus();
                    return;
                }
                done(); renderItem(); renderPresetsMenu();
                document.querySelector(`#item [data-focus="${CSS.escape("saved-" + name)}"]`)?.focus(); // (the new chip, not the page's top)
            }
        }, input, h("button", { type: "submit", class: "btn small primary" }, TEXT.page.save)),
        error);
}

// A list of saved setups (all of them, in the header's Presets menu and on the first screen): its item, name, how many enchantments, and × to
// remove it. A setup whose item isn't offered here can't be chosen and says why.
function savedList(list, extra_class = "") {
    return h("ul", { class: "saved-list " + extra_class }, list.map(setup => {
        const fit = setupFit(setup);
        const usable = Boolean(fit && fit.usable);
        return h("li", {},
            h("button", {
                type: "button", class: "saved-load", disabled: !usable, "data-focus": "saved-load-" + setup.item + "-" + setup.name, // (names repeat across items)
                title: usable ? TEXT.wanted.saved_load_help({ name: setup.name }) : TEXT.wanted.saved_unusable({ name: setup.name }),
                onclick: () => loadSaved(setup)
            },
                logic.isItem(setup.item) ? icon(setup.item, true) : null,
                h("span", { class: "saved-name" }, setup.name),
                // (The first screen's list says each one's item, as its name may repeat across items; the Presets menu groups them under it.)
                usable ? h("span", { class: "saved-count" }, (extra_class === "grouped" || !logic.isItem(setup.item) ? "" : logic.itemName(setup.item) + " · ") + TEXT.wanted.saved_count({ count: Object.keys(fit.wanted).length })) : null),
            h("button", {
                type: "button", class: "saved-delete", title: TEXT.page.delete_saved, "aria-label": TEXT.page.delete_saved_label({ name: setup.name }),
                onclick: () => { deleteSetup(setup.name, setup.item); renderItem(); renderWanted(); renderPresetsMenu(); }
            }, ICON.close()));
    }));
}

// The files of mods a saved setup names load once (not switched on), so its enchantments can be named; the lists redraw when they arrive.
function askSavedMods() {
    if (saved_mods_asked) return;
    saved_mods_asked = true;
    loadSavedMods().then(any => { if (any) { renderItem(); renderWanted(); renderPresetsMenu(); } });
}

// The words of a split by how deep it sits: Pick a tree (Tree 1, Tree 2), inside a tree Pick a branch (Branch 1...), then Pick a twig, deeper Pick a leaf (Leaf 1...).
// (A group whose first level is parts that never conflict is a Pick any forest: its parts are lanes Forest 1, Forest 2..., holding trees.)
// The level words, named from the bottom up: the lowest split of a group is a Leaf, the one above it a Twig, then Branch, Tree and Forest
// (anything higher stays Forest). [Pick a X, X N, Pick any X] for each.
const SPLIT_WORDS = [["group_pick_leaf", "group_leaf_n", "group_pick_any_leaf"], ["group_pick_twig", "group_twig_n", "group_pick_any_twig"],
    ["group_pick_branch", "group_branch_n", "group_pick_any_branch"], ["group_pick_tree", "group_tree_n", "group_pick_any_tree"],
    ["group_pick_a_forest", "group_forest_n", "group_pick_forest"]];
const splitWords = height => SPLIT_WORDS[Math.max(0, Math.min(height, SPLIT_WORDS.length) - 1)];
// How many levels of lanes a section draws, counted as pickGroupsSection draws them: a lone enchantment or a Pick one 0; any other section
// is a split, 1 more than the tallest of its lanes; a lane holding parts that never conflict ("each") draws each part as a section.
const isPickOneNode = node => node.kind === "side" && node.children.every(child => child.kind === "leaf");
const splitHeight = node => (node.kind === "leaf" || isPickOneNode(node) ? 0 : 1 + Math.max(0, ...node.children.map(laneHeight)));
const laneHeight = node => (node.kind === "each" ? Math.max(0, ...node.children.map(splitHeight)) : splitHeight(node));
// The lanes (Tree 1, Tree 2 > Branch 1...) folded by the user: each is kept by its path and first enchantment, across redraws.
const folded_lanes = new Set();

// The conflict tree of a bracket (Logic conflictTree) drawn as nested sections: one code for Pick a tree, Pick any and their mixtures, nested or not. A "side" node is a Pick one
// (all leaves) or a split (a lane for each part, holding that part's own subsections; Pick a tree, inside it Pick a branch, then Pick a leaf);
// an "each" node is its loose enchantments in one subsection (Pick any, or Pick one when it is a single enchantment) beside its other parts
// (Pick any first, then the Pick ones, then the splits). A stray (set apart so the rest splits) shows in every lane holding something it conflicts with,
// marked with an arrow pair; its tooltip names everything it conflicts with, the lane's own first. Then the chosen rows once.
// A lane's title is its badge with the whole path ("Tree 2 › Branch 2 › Leaf 1") and folds it. Subsections of one kind in a row share one header
// (and Pick ones and Pick anys one box); a lane holding only subsections of one kind shows that label beside its badge.
function pickGroupsSection(members, found, short, label) {
    const { tree, strays } = found;
    const chosen = ns => Boolean(state.wanted[ns]);
    const names = list => list.map(ns => logic.enchName(ns));
    const leavesOf = node => (node.kind === "leaf" ? [node.ns] : node.children.flatMap(leavesOf));
    const chip = (ns, lane_ids = null, radio = false) => {
        const rivals = chosen(ns) ? [] : members.filter(other => chosen(other) && logic.conflicts(ns, other));
        const stray = lane_ids !== null;
        const all = members.filter(other => logic.conflicts(ns, other));
        const here = stray ? lane_ids.filter(other => logic.conflicts(ns, other)) : [];
        const also = stray ? TEXT.wanted.group_stray_conflicts({ name: names([...here, ...all.filter(other => !here.includes(other))]) }) : null;
        // The tooltip is what the enchantment does; a stray adds everything it conflicts with. (No "Replaces ..." note.)
        const title = [logic.describe(ns), also].filter(Boolean).join("\n\n") || null;
        // An option fades while something it conflicts with is chosen (the reverse is shown by that pick's own chip).
        const faded = rivals.length > 0;
        return h("button", {
            type: "button", class: "switch-option" + (stray ? " bridge" : "") + (chosen(ns) ? " selected" : "") + (faded ? " blocked" : ""),
            // A lane where exactly one can be taken is a set of radios; several (Pick any, a stray) are toggles.
            ...(radio ? { role: "radio", "aria-checked": String(chosen(ns)) } : { "aria-pressed": String(chosen(ns)) }),
            "data-opt": ns, "data-focus": "group-" + (stray ? "stray-" : "") + ns + (stray ? "-" + lane_ids[0] : ""),
            title,
            onclick: () => setWanted(ns, chosen(ns) ? 0 : logic.maxLevel(ns)) // (a pick that conflicts drops the ones it replaces)
        }, logic.enchName(ns), stray ? [h("span", { class: "bridge-mark", "aria-hidden": "true" }, "⇄"), h("span", { class: "sr-only" }, " (" + TEXT.wanted.group_stray_also + ")")] : null);
    };
    // The chips of a lane, then the strays that conflict with something in it.
    // `one`: exactly one of them can be taken (a Pick one), so they are radios; the strays beside them are toggles.
    const chips = (ids, title, one = false) => {
        const radios = one && ids.length > 1;
        const stray_chips = strays.filter(ns => !ids.includes(ns) && ids.some(other => logic.conflicts(ns, other))).map(ns => chip(ns, ids));
        // Radios alone are the radiogroup; with strays beside them, the radios are one inside the group.
        const radio_chips = () => roving(ids.map(ns => chip(ns, null, true)), ids.findIndex(chosen)); // one tab stop: the chosen one
        if (radios && !stray_chips.length) return h("div", { class: "group-switch", role: "radiogroup", "aria-label": title }, radio_chips());
        return h("div", { class: "group-switch", role: "group", "aria-label": title },
            radios ? h("div", { class: "radios", role: "radiogroup", "aria-label": title }, radio_chips()) : ids.map(ns => chip(ns)),
            stray_chips);
    };
    // One enchantment alone is a Pick one too; shown with strays it is a Pick one unless its one shown stray goes with it (a Pick any).
    const looseLabel = loose => {
        if (loose.length !== 1) return TEXT.wanted.group_pick_any;
        const shown = strays.filter(ns => !loose.includes(ns) && logic.conflicts(ns, loose[0]));
        return shown.length === 1 && !logic.conflicts(shown[0], loose[0]) ? TEXT.wanted.group_pick_any : TEXT.wanted.group_pick_one;
    };
    // A subsection is { label, boxed, make(with_label) }: `make` draws its `.cluster`, with the label above it or without. `boxed` ones (Pick one,
    // Pick any) can share a box with the ones beside them.
    const pickCard = (children, text) => h("div", { class: "cluster" }, h("div", { class: "each-card" }, text ? h("div", { class: "each-card-title label-title" }, text) : null, children));
    const pickOne = ids => ({ ids, label: TEXT.wanted.group_pick_one, boxed: true, make: show => pickCard(chips(ids, TEXT.wanted.group_pick_one, true), show && TEXT.wanted.group_pick_one) });
    const pickAny = loose => {
        const text = looseLabel(loose);
        return { ids: loose, label: text, boxed: true, make: show => pickCard(chips(loose, text), show && text) };
    };
    const isPickOne = node => node.kind === "side" && node.children.every(child => child.kind === "leaf");
    // A run of subsections: the first of a kind keeps its header, the next ones of that kind drop theirs (`same-kind`), and a run of Pick ones or
    // Pick anys sits in one box. `bare`: no header at all (the lane's title already says it).
    const clusters = (items, bare = false) => {
        const out = [];
        for (let from = 0; from < items.length;) {
            let to = from + 1;
            while (to < items.length && items[to].label === items[from].label) to++;
            const run = items.slice(from, to).map((item, i) => {
                const cluster = item.make(i === 0 && !bare);
                if (i) cluster.classList.add("same-kind");
                return cluster;
            });
            out.push(items[from].boxed && run.length > 1 ? h("div", { class: "kind-run" }, run) : run);
            from = to;
        }
        return out.flat();
    };
    // The subsections inside a node: a "side" is one (a Pick one, or a split); an "each" is its loose enchantments' (Pick any), the Pick ones, then
    // the splits, each kind in the tree's order. `path`: the lane titles above, `depth`: how many splits.
    const sectionOf = (node, depth, path, level) => (isPickOne(node) ? pickOne(leavesOf(node)) : split(node, depth, path, level));
    // (As thunks: a part is drawn once the path of the lane that holds it is known.)
    // `level`: the split's height by its place (a split sits one level below the one that holds it, even when its own tree is shorter than its neighbour's).
    const partsOf = (node, depth, level) => {
        if (node.kind !== "each") return [{ ids: leavesOf(node), of: path => sectionOf(node, depth, path, level) }];
        const loose = node.children.filter(child => child.kind === "leaf").map(child => child.ns);
        const others = node.children.filter(child => child.kind !== "leaf").map((part, index) => ({ part, index, rank: isPickOne(part) ? 0 : 1 }))
            .sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ part }) => ({ ids: leavesOf(part), of: path => sectionOf(part, depth, path, level) }));
        return [...(loose.length ? [{ ids: loose, of: () => pickAny(loose) }] : []), ...others];
    };
    const sectionsOf = (node, depth, path, level) => partsOf(node, depth, level).map(part => part.of(path));
    // A lane: a button-like title (the chevron, its badge with the whole path, and the label of what it holds when that is all of one kind)
    // that folds it, then its content. `content(here)`: { chips, label } (one enchantment) or { items, wrap } (subsections), given the lane's path.
    const lane = (name, path, total, ids, content) => {
        const here = [...path, name];
        const { items = [], wrap = false, ...own } = content(here);
        const lifted = items.length && items.every(item => item.label === items[0].label) ? items[0].label : own.label || null;
        const list = clusters(items, Boolean(lifted));
        const body = own.chips || (wrap ? h("div", { class: "cluster-list" }, list) : list);
        const key = here.join(" › ") + "|" + ids[0];
        const flip = () => {
            const now = !card.classList.contains("lane-folded");
            card.classList.toggle("lane-folded", now);
            title.setAttribute("aria-expanded", String(!now));
            if (now) folded_lanes.add(key); else folded_lanes.delete(key);
            syncFoldToggle();
        };
        const title = h("div", {
            class: "each-card-title lane-title", role: "button", tabindex: "0", "aria-expanded": String(!folded_lanes.has(key)), "data-focus": "lane-" + key,
            onclick: flip, onkeydown: event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); flip(); } }
        }, h("span", { class: "fold-chevron", "aria-hidden": "true" }), h("span", { class: "side-badge" }, here.join(" › ")), lifted ? h("span", { class: "lane-label" }, lifted) : null);
        const card = h("div", {
            class: "each-card side-lane" + (ids.some(chosen) ? " active" : "") + (folded_lanes.has(key) ? " lane-folded" : ""), "data-depth": here.length,
            role: "group", "aria-label": TEXT.wanted.group_lane_of({ name, total })
        }, title, body);
        return card;
    };
    // A split: a lane for each part (the lone enchantments of a side are a lane of their own, first).
    function split(node, depth, path, level = splitHeight(node)) {
        const [pick_key, n_key] = splitWords(level);
        const lone = node.children.filter(child => child.kind === "leaf").map(child => child.ns);
        const rest = node.children.filter(child => child.kind !== "leaf");
        const total = (lone.length ? 1 : 0) + rest.length;
        let number = 0;
        const next = () => TEXT.wanted[n_key]({ n: ++number });
        const lanes = [];
        if (lone.length === 1) lanes.push(lane(next(), path, total, lone, () => ({ chips: chips(lone, logic.enchName(lone[0])), label: looseLabel(lone) === TEXT.wanted.group_pick_one ? TEXT.wanted.group_pick_one : null })));
        else if (lone.length) lanes.push(lane(next(), path, total, lone, () => ({ items: [pickOne(lone)] })));
        for (const child of rest) lanes.push(lane(next(), path, total, leavesOf(child), here => ({ items: sectionsOf(child, depth + 1, here, level - 1), wrap: child.kind === "each" })));
        return {
            ids: leavesOf(node), label: TEXT.wanted[pick_key], boxed: false,
            make: show => h("div", { class: "cluster" }, show ? h("div", { class: "cluster-label" }, TEXT.wanted[pick_key]) : null, h("div", { class: "each-cards" }, lanes))
        };
    }
    // The group's first level: a Pick one or a split (whose header is the group's own, "Pick a tree (50)"), or parts that never conflict, each marked "Part N".
    let top;
    if (tree.kind === "each") {
        // Parts that never conflict: a Pick any forest, each part a lane Forest N (its trees inside).
        const parts = partsOf(tree, 0, laneHeight(tree));
        // (Named from the bottom up too: one level above the tallest part's splits.)
        const [, part_n] = splitWords(laneHeight(tree) + 1);
        const forests = parts.map((part, index) => lane(TEXT.wanted[part_n]({ n: index + 1 }), [], parts.length, part.ids, here => ({ items: [part.of(here)] })));
        top = h("div", { class: "cluster-list" }, h("div", { class: "cluster" }, h("div", { class: "each-cards" }, forests)));
    } else top = h("div", { class: "cluster-list" }, sectionOf(tree, 0, [], splitHeight(tree)).make(false));
    return h("div", { class: "ench-group exclusive pick-side pick-groups" + (members.some(chosen) ? " has-chosen" : ""), "data-side": members[0], role: "group", "aria-label": label },
        top,
        h("div", { class: "each-rows" }, members.filter(chosen).map(ns => wantedRow(ns, short.get(ns)))));
}

// What a section of nested groups looks like before a redraw, by its first member: its chosen rows in order (a copy to fold
// away, the height, the level bar), the options selected, and the border colour.
function captureEach(box) {
    const old = new Map();
    for (const section of box.querySelectorAll(".pick-side[data-side]")) {
        old.set(section.dataset.side, {
            rows: [...section.querySelectorAll(".each-rows > .ench-row:not(.leaving)")].map(row => ({
                ns: row.dataset.ns, copy: inertCopy(row), height: row.getBoundingClientRect().height,
                levels: row.querySelectorAll(".level-seg[data-level]").length, segments: [...row.querySelectorAll(".level-seg[data-level]")].map(seg => seg.cloneNode(true))
            })),
            options: new Set([...section.querySelectorAll(".switch-option.selected")].map(button => button.dataset.opt)),
            blocked: new Set([...section.querySelectorAll(".switch-option.blocked")].map(button => button.dataset.opt)),
            border: getComputedStyle(section).borderColor
        });
    }
    return old;
}

// The same animations as a "Pick one" group, for each case. When the number of chosen enchantments stays the same and nothing
// moves (each new row sits where the one it replaces was): the level bar rolls and the row eases to its height. Otherwise a new
// row opens in its place and a row that goes folds away as a copy where it was. The option that was selected fades out of its
// highlight while the new one fades in, and the border changes colour smoothly.
function animateEach(section, old) {
    if (!old || !motionOk()) return;
    const rows_box = section.querySelector(".each-rows");
    const rows = [...rows_box.children];
    const names = rows.map(row => row.dataset.ns);
    const before = old.rows.map(row => row.ns);
    const added = names.filter(ns => !before.includes(ns));
    const gone = old.rows.filter(row => !names.includes(row.ns));
    const source_of = new Map();
    for (const ns of added) {
        const source = gone.find(row => ![...source_of.values()].includes(row) && logic.conflicts(ns, row.ns));
        if (source) source_of.set(ns, source);
    }
    const replaced = new Map([...source_of].map(([ns, source]) => [source.ns, ns]));
    const in_place = added.length === gone.length && source_of.size === added.length && before.map(ns => replaced.get(ns) || ns).join() === names.join();
    for (const ns of added) {
        const row = rows_box.querySelector(`[data-ns="${ns}"]`);
        const source = source_of.get(ns);
        if (source && in_place) {
            rollLevelBar(row.querySelector(".level-bar"), source.levels, source.segments);
            easeRowHeight(row, source.height);
        } else {
            openRow(row);
        }
    }
    for (const row of gone) {
        if (in_place && replaced.has(row.ns)) continue;
        closeRow(rows_box, row.copy); // (it appends the copy)
        // ...but it folds where it was: before the first row that stays and came after it, or the rows below would jump up.
        const after = rows.find(other => before.includes(other.dataset.ns) && before.indexOf(other.dataset.ns) > before.indexOf(row.ns));
        if (after) rows_box.insertBefore(row.copy, after);
    }
    // A stray conflict (Fire Aspect with Advanced Fire Aspect) that begins or stops fades down or back up.
    for (const button of section.querySelectorAll(".switch-option[data-opt]")) {
        const blocked = button.classList.contains("blocked");
        if (blocked !== old.blocked.has(button.dataset.opt) && old.options && !(old.options.has(button.dataset.opt) || button.classList.contains("selected"))) {
            button.animate([{ opacity: blocked ? 1 : 0.55 }, {}], { duration: 260, easing: "ease-out" });
        }
    }
    const selected = [...section.querySelectorAll(".switch-option.selected")];
    const keys = new Set(selected.map(button => button.dataset.opt));
    const look = selected[0] && getComputedStyle(selected[0]);
    for (const button of selected) if (!old.options.has(button.dataset.opt)) fadeOption(button, QUIET_OPTION);
    if (look) {
        for (const key of old.options) {
            const was = keys.has(key) ? null : section.querySelector(`[data-opt="${key}"]`);
            if (was) fadeOption(was, selectedLook(look));
        }
    }
    if (getComputedStyle(section).borderColor !== old.border) section.animate([{ borderColor: old.border }, {}], { duration: 300, easing: "ease-out" });
}

// A "Pick one" group (every pair conflicts): a switch for which one, or none, then the
// chosen one's row with its level bar. Switching picks the new one at its max level.
function groupSwitch(members, short, label) {
    const chosen = members.find(ns => state.wanted[ns]) || null;
    const option = (ns, label) => h("button", {
        type: "button", role: "radio", class: "switch-option" + (chosen === ns ? " selected" : ""),
        "aria-checked": String(chosen === ns), "data-focus": "switch-" + members[0] + "-" + (ns || "none"),
        title: ns ? logic.describe(ns) || null : null,
        onclick: () => {
            if (chosen === ns) return;
            if (ns) setWanted(ns, logic.maxLevel(ns)); // drops the one it replaces
            else setWanted(chosen, 0);
        }
    }, label);
    return h("div", { class: "ench-group exclusive" + (chosen ? " has-chosen" : ""), "data-group": members[0] },
        h("div", { class: "group-switch", role: "radiogroup", "aria-label": label },
            roving([option(null, TEXT.wanted.none), ...members.map(ns => option(ns, logic.enchName(ns)))], chosen ? members.indexOf(chosen) + 1 : 0) // one tab stop: the chosen one
        ),
        chosen ? wantedRow(chosen, short.get(chosen)) : null
    );
}

// One enchantment: its name (tap or hover for what it does), the rough cost once chosen,
// and its level bar. One that conflicts with a chosen enchantment is dimmed, and choosing
// it replaces that one.
// `short`: { best } when the custom books can't reach this chosen level.
function wantedRow(ns, short = null, chip = false) {
    const chosen = state.wanted[ns] || 0;
    // Choosing it replaces every chosen enchantment it conflicts with (the note names them all).
    const blockers = chosen ? [] : Object.keys(state.wanted).filter(other => clashes(other, ns));
    const blocker = blockers[0];
    const name = logic.enchName(ns);
    const help = logic.describe(ns);
    const cost = chosen ? logic.bookCost(ns, chosen) : 0;
    const replaces = blocker ? TEXT.wanted.replaces({ name: blockers.map(logic.enchName) }) : null;

    // In a conflict bracket: a chip with how many it conflicts with (hover it for which).
    const rivals = chip ? logic.conflictsWith(ns, state.item).length : 0;
    const max = logic.maxLevel(ns);
    const row = h("div", { "data-ns": ns, class: "ench-row" + (blocker ? " conflict" : "") + (chosen ? " chosen" : "") + (logic.isCurse(ns) ? " curse" : "") },
        // Columns (CSS grid, so every row lines up): the name with what it does under it,
        // the cost once chosen, the level bar, and a × that clears it.
        // A tap on the name or the book sets the max level, and a second tap clears it (the level bar still sets the others).
        h("div", { class: "ench-name", onclick: event => { if (event.target.closest("button, a") || justHeld(row)) return; setWanted(ns, chosen ? 0 : max); } },
            // A small enchanted book that glints once the enchantment is chosen.
            h("span", { class: "ench-book" + (chosen ? " lit" : ""), "aria-hidden": "true" }, h("img", { src: "img/book.svg", alt: "" })),
            h("span", { class: "ench-title" },
                name,
                blocker ? h("span", { class: "replaces-mark", title: replaces }, replaces) : null,
                short ? h("span", { class: "short-mark", title: TEXT.wanted.short_help },
                    short.best ? TEXT.wanted.books_reach({ level: roman(short.best) }) : TEXT.wanted.not_on_books) : null,
                rivals ? conflictChip(ns, rivals) : null
            ),
            help ? h("span", { class: "ench-desc", title: help }, help) : null
        ),
        h("span", { class: "ench-cost-col" },
            chosen ? h("span", { class: "anvil-cost ench-cost", title: TEXT.wanted.cost_help({ levels: cost }) }, TEXT.wanted.cost({ levels: cost })) : null),
        levelBar(ns, chosen, blockers),
        chosen ? h("button", {
            type: "button", class: "ench-clear", "data-focus": "clear-" + ns,
            title: TEXT.wanted.clear_one({ name }), "aria-label": TEXT.wanted.clear_one({ name }),
            onclick: () => {
                // (The × goes with the choice: the focus stays in the row, on its level bar, so the keyboard keeps its place.)
                setWanted(ns, 0);
                document.querySelector(`#wanted [data-focus="bar-${CSS.escape(ns)}"]`)?.focus({ preventScroll: true });
            }
        }, ICON.close()) : h("span", { class: "ench-clear-slot" })
    );
    // On a phone the description (one line of rows) stays behind a long press on the name.
    longPress(row.querySelector(".ench-name"), () => { for (const other of document.querySelectorAll("#wanted .ench-row.show-desc")) other.classList.remove("show-desc"); row.classList.add("show-desc"); });
    return row;
}

// The levels as one bar of joined segments (I up to the max) that fill up to the chosen
// level: tap a segment to choose it (the chosen one again clears it), drag across them
// (off the left end clears), or use the arrow keys, Home/End and digits. Every bar is as
// wide as five segments with its own from the left, so the I segments share a column.
// `onChoose(level)` defaults to section 1's choice; `focus` is the data-focus prefix.
export function levelBar(ns, chosen, blockers, onChoose = level => setWanted(ns, level), focus = "bar-") {
    const max = logic.maxLevel(ns);
    const segments = [];
    // Section 1's rows only (the entry menu's bars keep their shape): an enchantment whose max is I (Mending, the curses, Silk Touch) is one slot, lit while it is on.
    const one = focus === "bar-" && max === 1;
    for (let level = 1; level <= max; level++) segments.push(h("span", { class: "level-seg", "data-level": level }, roman(level)));
    const bar = h("div", {
        class: "level-bar" + (one ? " one-level short" : ""), role: "slider", tabindex: "0", "data-focus": focus + ns,
        "aria-label": TEXT.wanted.level_label({ name: logic.enchName(ns) }),
        "aria-valuemin": "0", "aria-valuemax": String(max),
        title: blockers.length ? TEXT.wanted.replaces({ name: blockers.map(logic.enchName) }) : null,
        // Five levels to a row: a longer bar (Dullness goes to X) wraps onto more rows.
        style: `--rows: ${Math.ceil(max / 5)}; --cols: ${Math.min(5, max)}`
    }, segments,
    // The levels this enchantment doesn't have in its last row: a faint empty track, so every bar is the same width.
    Array.from({ length: one ? 0 : Math.ceil(max / 5) * 5 - max }, () => h("span", { class: "level-gap", "aria-hidden": "true" })));

    const show = level => {
        bar.setAttribute("aria-valuenow", String(level));
        bar.setAttribute("aria-valuetext", level ? logic.displayName(ns, level) : TEXT.wanted.level_none);
        for (const seg of segments) seg.classList.toggle("filled", Number(seg.dataset.level) <= level);
    };
    show(chosen);
    const choose = level => { if (level !== chosen) onChoose(level); };

    bar.addEventListener("keydown", event => {
        // Up and down pick another enchantment (the neighbouring bar); left and right change the level.
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            // Only bars that show: not those in a folded group, a closed box or a hidden row.
            const shown = other => other === bar || (other.checkVisibility ? other.checkVisibility({ visibilityProperty: true }) : other.offsetParent !== null);
            const bars = [...(bar.closest(".entry-popover, #wanted") || document).querySelectorAll(".level-bar")].filter(shown);
            const next = bars[bars.indexOf(bar) + (event.key === "ArrowUp" ? -1 : 1)];
            event.preventDefault();
            if (next) {
                next.focus({ preventScroll: true });
                scrollToView(next);
            }
            return;
        }
        const keys = { ArrowRight: chosen + 1, ArrowLeft: chosen - 1, Home: 0, End: max, Delete: 0, Backspace: 0 };
        let level = keys[event.key];
        if (level == null && /^[0-9]$/.test(event.key)) level = Number(event.key);
        if (level == null) return;
        event.preventDefault();
        choose(Math.max(0, Math.min(max, level)));
    });

    // The level under the pointer, by position, so a drag also works over the gaps. The row is picked by height,
    // then the last level in it that starts at or before the pointer.
    const levelAt = (x, y) => {
        const rects = segments.map(seg => seg.getBoundingClientRect());
        if (x < rects[0].left - 8) return 0;
        const rows = Math.ceil(max / 5);
        const top = bar.getBoundingClientRect().top;
        const row = Math.max(0, Math.min(rows - 1, Math.floor((y - top) / rects[0].height)));
        let level = row * 5 + 1;
        for (let index = row * 5; index < Math.min(max, row * 5 + 5); index++) if (x >= rects[index].left) level = index + 1;
        return level;
    };
    // The bar fills as the pointer moves and the choice is made on release (a redraw
    // mid-drag would end it). Vertical swipes still scroll the page (touch-action: pan-y).
    scrubber(bar, {
        at: event => levelAt(event.clientX, event.clientY), show, press_class: "dragging",
        done: (start, level, moved) => choose(!moved && start === chosen ? 0 : level),
        cancel: () => show(chosen)
    });
    return bar;
}


// What Enter in the search box would add: each piece of the typed text ("prot 4, mending", "thorns III") through parseBooks (a name's start, then an optional level, Arabic or
// Roman; the max when left out, cut to the max). `picks` are the enchantments in order (`was`: the level already chosen, `took`: the chosen enchantments it replaces; `refused`: the earlier
// typed ones it conflicts with, so it can't be added with them, unless Allow conflicts is on), `bad` the pieces it can't read, `next` the choice as it would stand.
function typedPicks(text) {
    const next = { ...state.wanted };
    const picks = [];
    const bad = [];
    for (const piece of text.split(/[,;+]+/).map(part => part.trim()).filter(Boolean)) {
        const found = logic.parseBooks(piece, state.item);
        if (found.unknown.length || !found.books.length) { bad.push(piece); continue; }
        for (const [ns, level] of Object.entries(found.books[0])) {
            const first = picks.filter(pick => !pick.refused && pick.ns !== ns && clashes(pick.ns, ns));
            if (first.length) { picks.push({ ns, level, was: state.wanted[ns] || 0, took: [], refused: first.map(pick => pick.ns) }); continue; }
            const took = [];
            for (const other of Object.keys(next)) {
                if (!clashes(other, ns)) continue;
                if (other in state.wanted) took.push(other);
                delete next[other];
            }
            next[ns] = level;
            picks.push({ ns, level, was: state.wanted[ns] || 0, took });
        }
    }
    return { next, picks, bad };
}

// One enchantment to be added, as its card: the same row as the list's (book, name, "+N", level bar, here not clickable), with a badge for what Enter does to it:
// "New" (not chosen now), "II -> IV" (chosen at another level), "Already chosen" (the same level), "Replaces X" (an incompatible chosen one goes) or "Not added" (it conflicts with an earlier typed one).
function previewRow({ ns, level, was, took, refused }) {
    const status = refused ? "refused" : took.length ? "replace" : !was ? "new" : was === level ? "same" : "change";
    const label = {
        refused: TEXT.wanted.add_refused({ names: (refused || []).map(logic.enchName) }), replace: TEXT.wanted.replaces({ name: took.map(logic.enchName) }),
        new: TEXT.wanted.add_new, same: TEXT.wanted.add_same, change: roman(was) + " \u2192 " + roman(level)
    }[status];
    const bar = levelBar(ns, level, [], () => {}, "preview-bar-");
    bar.tabIndex = -1;
    return h("div", { class: "ench-row chosen preview-row" + (refused ? " refused" : "") + (logic.isCurse(ns) ? " curse" : ""), "data-ns": ns, "data-status": status },
        h("div", { class: "ench-name" },
            h("span", { class: "ench-book lit", "aria-hidden": "true" }, h("img", { src: "img/book.svg", alt: "" })),
            h("span", { class: "ench-title" }, logic.enchName(ns), h("span", { class: "pv-badge pv-" + status }, label)),
            logic.describe(ns) ? h("span", { class: "ench-desc", title: logic.describe(ns) }, logic.describe(ns)) : null),
        h("span", { class: "ench-cost-col" }, h("span", { class: "anvil-cost ench-cost" }, TEXT.wanted.cost({ levels: logic.bookCost(ns, level) }))),
        bar,
        h("span", { class: "ench-clear-slot" }));
}

// Under the search box while what is typed would add something: those enchantments as cards, what can't be read, and the Enter hint (or why it won't add).
function fillTypedPreview(box) {
    if (!box) return;
    const text = wanted_query.trim();
    const { picks, bad } = text ? typedPicks(text) : { picks: [], bad: [] };
    box.hidden = !picks.length && !bad.length;
    if (box.hidden) { box.replaceChildren(); return; }
    box.replaceChildren(
        picks.length ? h("div", { class: "preview-rows" }, picks.map(previewRow)) : null,
        h("div", { class: "preview-foot" },
            ...bad.map(piece => h("span", { class: "preview-bad" }, "\u201c" + piece + "\u201d?")),
            picks.some(pick => pick.refused)
                ? h("span", { class: "preview-hint error" }, TEXT.wanted.add_conflict_hint)
                : picks.length ? h("span", { class: "preview-hint" }, h("kbd", {}, "\u21b5 Enter"), " " + TEXT.wanted.add_enter_hint) : null));
}
