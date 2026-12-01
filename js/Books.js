// Section 2: books and items to start from (automatic or custom entries, cards and list, pickers, dragging).
import { MAX_COPIES, MAX_PRIOR_WORK, clampCopies, maxPriorWork, movePriority, priorWorkPenalty, roman, enchantmentList } from "./Logic.js";
import { TEXT } from "./Text.js";
import { logic, nextBookId, state } from "./Store.js";
import { $, ICON, afterAnimation, closeOnOutside, enchLine, flash, focusState, h, icon, holdRepeat, mcMark, motionOk, nameClass, plain, readStorage, restoreFocus, roving, scrollToView, scrubber, segmented, svg, svgIcon, writeStorage, scrollBehavior, showToast, stickyTop, dragActive, keepTipInView, pointerDrag } from "./Dom.js";
import { inertCopy, revealInView, animateCards, cardCopy, closeLineCopies, easeHeight, leaveInGrid, openLines, animateChips, holdPlace, barSnapshot, chipSnapshot, cardRects, changeLines, leaveBar, pillRects, revealBar, rollChipsIn, rollChipsOut, slidePills, snapshotLines, FOLD_MS, FOLD_EASING } from "./Motion.js";
import { levelBar } from "./Wanted.js";
import { stepLimit } from "./Options.js";
import { previewMerge } from "./Calc.js";
import { infoTip, open_tips } from "./Tips.js";
import { liftReorder } from "./Ranking.js";
import { addBook, clashes, commit, customizeBooks } from "./App.js";

const BOOKS_VIEW_STORAGE_KEY = "enchantment-calculator-books-view";
// Section 2: an Automatic | Custom switch, then one card per entry, drawn like the game
// (an inventory slot and a tooltip), two to a row where the section is wide enough. In
// Custom mode the cards are editable (see entryCard) and the add bar under the cards adds an entry.
// Cards slide to their new places when the list changes (animateCards).
// `scroll`: the scroll to keep; App.js `render` passes the one from before any section was emptied (WebKit has clamped it by now).
export function renderBooks(scroll = scrollY) {
    if (coverage_closing) endCoverageClose();
    const box = $("#books");
    const focus = focusState(box);
    const section_top = box.closest(".card")?.getBoundingClientRect().top; // (where the reader sees Books: kept there while the page changes above it)
    // Switching Cards/Slots/List morphs each card into its new shape (animateCards).
    const view_changed = box.dataset.view != null && box.dataset.view !== shownView();
    box.dataset.view = shownView();
    // Switching Automatic/Custom keeps the entries that are still there (matched by what they hold).
    const mode = state.auto_books ? "auto" : "custom";
    const mode_changed = box.dataset.mode != null && box.dataset.mode !== mode;
    box.dataset.mode = mode;
    // (What a redraw animates from: nothing is read or copied when nothing will animate.)
    const motion = motionOk();
    const old_rects = motion ? cardRects(box, view_changed || mode_changed) : new Map();
    const old_pills = pillRects(box);
    // The menu's tab line where it is drawn (mid-slide too), so a redraw slides it on from there instead of jumping to its end.
    const old_line = box.querySelector(".entry-tab-line");
    if (old_line && entry_popover && old_line.parentElement && old_line.parentElement.dataset.entry === String(entry_popover.id)) { // (the same entry's menu)
        const bar = old_line.parentElement.getBoundingClientRect(), drawn = old_line.getBoundingClientRect();
        if (drawn.width) entry_popover.line = { left: drawn.left - bar.left, width: drawn.width };
    }
    const old_chips = chipSnapshot(motion ? box.querySelector(":scope > .coverage") : null);
    const old_strip = barSnapshot(box.querySelector(":scope > .coverage"), mode_changed && motion); // (a copy of the strip only for a change of mode, which is when it leaves)
    const old_sigs = book_sigs;
    const old_grid = box.querySelector(".entry-grid");
    const old_keys = [...box.querySelectorAll(".entry-card[data-key]")].map(card => card.dataset.key).join();
    const old_cards = view_changed || mode_changed || !motion ? new Map() : oldTooltips(box);
    const old_height = old_grid ? old_grid.getBoundingClientRect().height : null;
    // Emptying the section shortens the page for a moment, and near its bottom the
    // browser scrolls up to fit; the scroll goes back once the cards are in again.
    box.replaceChildren();
    $("#books-alert").replaceChildren();
    // With no item the card is just its heading and one muted line, its number greyed.
    box.closest(".card").classList.toggle("idle", !state.item);
    if (!state.item) {
        box.append(h("p", { class: "idle-line" }, TEXT.page.pick_item_first));
        return;
    }

    const books = logic.currentBooks(state);
    const custom = !state.auto_books;
    const check = custom ? logic.checkBooks(state) : null;
    if (check) renderBooksAlert(check);
    const unwanted = new Set(check ? check.unwanted : []);
    if (entry_popover && !(custom && state.books.some(book => book.id === entry_popover.id))) entry_popover = null;

    book_sigs = new Map(books.map(book => [String(book.id), bookSignature(book)]));
    const grid = h("div", { class: "entry-grid" + (shownView() === "list" ? " list" : shownView() === "slots" ? " slots" : "") + (custom ? "" : " shelf") },
        books.map((book, index) => entryCard(book, index, books.length, custom, unwanted)),
        custom ? addCard() : null
    );
    box.append(...[
        h("div", { class: "toolbar" },
            modeSwitch(),
            custom ? viewSwitch() : null // the view only matters for entries you can edit
        ),
        custom ? coverageStrip() : null,
        grid
    ].filter(Boolean));
    // The shelf's slots are one tab stop (Left and Right move along them); the tooltips are kept inside the section.
    if (!custom) {
        const cells = [...grid.querySelectorAll(".slot-cell-button")];
        roving(cells, 0, { prev: ["ArrowLeft", "ArrowUp"], next: ["ArrowRight", "ArrowDown"] });
        for (const cell of cells) for (const type of ["pointerenter", "focus"]) cell.addEventListener(type, () => placeShelfTip(cell));
    }
    if (entry_popover) placePopover(grid);
    // The same entries in the same order (only their enchantments changed): the tooltips' lines
    // animate in place, as in section 1, and the layout follows them. Otherwise the cards slide.
    const new_keys = [...box.querySelectorAll(".entry-card[data-key]")].map(card => card.dataset.key).join();
    slidePills(box, old_pills);
    const strip = box.querySelector(":scope > .coverage");
    if (mode_changed) {
        if (strip && !old_strip) revealBar(strip);
        else if (!strip && old_strip) leaveBar(box.querySelector(".toolbar"), old_strip);
    } else if (coverage_roll && strip) {
        rollChipsIn(strip, old_chips.height);
    } else if (strip && old_strip && !coverage_rolled_in) {
        animateChips(strip, old_chips);
    }
    coverage_roll = false;
    coverage_rolled_in = false;
    if (mode_changed) {
        const { matched, leaving } = matchOldCards(old_rects, books, old_sigs);
        animateCards(box, matched, old_height, "mode", leaving);
    } else if (!view_changed && old_cards.size && old_keys === new_keys) animateLines(box, old_cards);
    else animateCards(box, old_rects, old_height, view_changed ? "view" : false); // holds the old height while it slides
    if (scrollY !== scroll) scrollTo(scrollX, scroll);
    // (The grid eases to its new height. Books stays where it is on screen, not the scroll: the item card above can change height with the
    // switch (its cost), and the switch just clicked was pushed off the window.)
    if ((mode_changed || view_changed) && section_top != null) holdPlace('[data-section="books"]', section_top, box);
    restoreFocus(box, focus);
    if (fresh_entry != null) {
        const id = fresh_entry;
        fresh_entry = null;
        // The grid clips what hangs below it (the picker) while it eases open, and the page's length is not yet its new one: wait for that.
        const easing = grid.getAnimations().filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime));
        if (easing.length) afterAnimation(easing, () => revealEntry(id)); else revealEntry(id);
    }
}

// The entry just added (a new book, a copy, a typed book): once the grid has slid open,
// scroll just far enough to show its card, and its picker if one opened, and flash the
// card. On a phone the add area is at the bottom, so the new card would otherwise appear
// below the fold with nothing to say where it went. Never scrolls the card off the top,
// or under the item bar that sticks there.
const REVEAL_MARGIN_PX = 12;
let fresh_entry = null;

export function markFresh(book) {
    fresh_entry = book.id;
}

function revealEntry(id) {
    const card = document.querySelector(`#books .entry-card[data-key="${id}"]`);
    if (!card) return;
    flash(card);
    revealInView(card, { bottom_el: document.querySelector("#books .entry-popover.enchant") || card, margin: REVEAL_MARGIN_PX });
}

// What each entry held at the last draw (by id), to find it again after a change of mode, when
// the ids change: its kind and enchantments.
let book_sigs = new Map();
function bookSignature(book) {
    return book.type + ":" + Object.entries(book.enchantments).map(([ns, level]) => ns + level).sort().join(",");
}

// After Automatic <-> Custom: each new entry takes the old card that held the same, in order;
// the old cards left over fade out where they were, the new ones left over fade in.
function matchOldCards(old_rects, books, old_sigs) {
    const old_entries = [...old_rects].filter(([key]) => key !== "add-card");
    const used = new Set();
    const matched = new Map();
    for (const book of books) {
        const sig = bookSignature(book);
        const found = old_entries.find(([key]) => !used.has(key) && old_sigs.get(key) === sig);
        if (!found) continue;
        used.add(found[0]);
        matched.set(String(book.id), found[1]);
    }
    if (old_rects.has("add-card")) matched.set("add-card", old_rects.get("add-card"));
    return { matched, leaving: old_entries.filter(([key]) => !used.has(key)).map(([, spec]) => spec) };
}

// Back to Automatic: the custom list is dropped.
function useAutomatic() {
    state.auto_books = true;
    state.books = [];
    entry_popover = null;
    commit();
}

// Automatic (one book per chosen enchantment) or Custom (your own list). Custom starts
// from the automatic list; going back to Automatic drops the custom one.
function modeSwitch() {
    const option = (auto, label, help) => ({
        selected: state.auto_books === auto, content: label,
        attrs: { "data-focus": "mode-" + (auto ? "auto" : "custom"), title: help },
        onclick: () => {
            if (state.auto_books === auto) return;
            if (auto) useAutomatic();
            else customizeBooks();
        }
    });
    return segmented("mode-switch", TEXT.books.mode_label, [option(true, TEXT.books.automatic, TEXT.books.automatic_help), option(false, TEXT.books.custom, TEXT.books.custom_help)]);
}

// One entry as the game draws it: a slot (with the stack count when there are several
// copies) and a tooltip (its name, then its enchantments; "!" on ones not chosen in
// section 1). The card only shows the entry: every change is made in its one menu (the
// picker: enchantments, prior work, copies, book/item, duplicate, remove), the same in
// every view and on every device. Editable cards open it from the slot, the prior work
// badge, a tooltip line (at that enchantment; dragging a line onto another card moves it
// there) or "+ Add enchantment" on an empty one; they also have the grip (drag to reorder)
// and duplicate (⧉) and remove (×) as shortcuts the menu also has.
// Read-only cards (Automatic) show a badge only when it isn't the default. In the List
// view each entry is one row: a small slot, its enchantments (tap: the picker), the
// badges and the buttons. In the Slots view an entry is only its slot (slotCell).
function entryCard(book, index, count, editable, unwanted) {
    if (shownView() === "slots") return slotCell(book, index, count, editable, unwanted);
    const key = String(book.id);
    const is_item = book.type === "item";
    const item_name = logic.itemName(state.item);
    const list = enchantmentList(book.enchantments);
    const enchanted = list.length > 0;
    const copies = book.copies || 1;
    const prior_work = book.prior_work || 0;
    const name = is_item ? item_name : enchanted ? TEXT.results.enchanted_book : TEXT.books.book;
    const open = entry_popover && entry_popover.id === book.id ? entry_popover.kind : null;
    const compact = shownView() === "list";

    const slot = h("div", { class: "mc-slot" + (enchanted ? " glint" : "") },
        icon(is_item ? state.item : "book"),
        copies > 1 ? h("span", { class: "stack-count", "aria-hidden": "true" }, copies) : null
    );
    const menu_open = open === "enchant";
    // The slot opens the entry's menu (and drags to preview a merge).
    const slot_part = editable ? h("button", {
        type: "button", class: "entry-slot popover-toggle", "data-focus": "slot-" + key, title: TEXT.books.edit_entry, "aria-label": name + " " + (index + 1) + ": " + TEXT.books.edit_entry,
        "aria-expanded": String(menu_open),
        onclick: () => togglePopover(book.id, "enchant", "slot-" + key),
        onpointerdown: event => mergeDrag(event, book)
    }, slot) : slot;
    if (!editable) slot.addEventListener("pointerdown", event => mergeDrag(event, book));

    // Copies show as the stack count on the slot; prior work, when it isn't 0, as the tooltip's last line (in the List view, after the
    // enchantments), in the game's gray. On an editable card that line opens the menu on its Details tab.
    const work_label = TEXT.books.work_line({ count: prior_work });
    const work_line = tag => !prior_work ? null : editable ? h("button", {
        type: "button", class: tag + " work-line popover-toggle", "data-focus": "work-" + key, title: TEXT.books.prior_work_help,
        onclick: () => togglePopover(book.id, "enchant", "work-" + key, null, "details")
    }, work_label) : h(tag === "mc-ench" ? "div" : "span", { class: tag + " work-line" }, work_label);
    // A click anywhere on an editable card opens (or closes) its menu, like the slot; its own buttons (the grip, ⧉, ×, and
    // the slot, badge and lines, which open it themselves) keep their clicks. A click that ends a line drag doesn't count.
    const card_attrs = editable ? {
        onclick: event => {
            if (event.target.closest("button, input, a") || Date.now() - line_drag_ended < 400) return;
            togglePopover(book.id, "enchant", "slot-" + key);
        }
    } : {};
    const tools = editable ? [
        h("button", {
            // popover-toggle: it opens the copy's picker, so its click isn't one "outside" it.
            type: "button", class: "entry-tool popover-toggle", "data-focus": "dup-" + key, title: TEXT.books.duplicate_help,
            "aria-label": TEXT.books.duplicate_label({ number: index + 1 }), onclick: () => duplicateEntry(book)
        }, ICON.copy()),
        h("button", {
            type: "button", class: "tag-remove entry-remove", "data-focus": "remove-" + key,
            "aria-label": TEXT.books.remove_entry_label({ number: index + 1 }), title: TEXT.books.remove_short,
            onclick: event => removeEntry(book, event.currentTarget.closest(".entry-card"))
        }, ICON.close())
    ] : [];

    if (compact) {
        const flagged = list.some(e => unwanted.has(e.namespace));
        const text = enchanted ? logic.summary(list) : editable ? TEXT.books.add_enchantment : "";
        // The slot already says book or item, so the row shows only the enchantments.
        const content = [
            // (An item with nothing on it yet says which item, as its card's title does.)
            text ? h("span", { class: "entry-summary-list" + (enchanted ? "" : " no-enchantments") },
                flagged ? h("span", { class: "tag-flag", "aria-label": TEXT.books.unwanted_label, title: TEXT.books.unwanted_help }, "!") : null, text) : null,
            prior_work ? h("span", { class: "entry-summary-work work-line" }, work_label) : null
        ];
        const summary = editable ? h("button", {
            type: "button", class: "entry-summary popover-toggle" + (open === "enchant" ? " open" : ""), "data-focus": "add-" + key,
            title: TEXT.books.edit_list, "aria-label": name + ": " + (text || TEXT.books.add_enchantment), "aria-expanded": String(open === "enchant"),
            onclick: () => togglePopover(book.id, "enchant", "add-" + key)
        }, content) : h("span", { class: "entry-summary" }, content);
        return h("div", { class: "entry-card compact" + (editable ? " opens-menu popover-toggle" : "") + (open ? " popover-open" : "") + (pointer_in === key ? " pointer-in" : ""), "data-index": index, "data-key": key, ...pointerIn(key), ...card_attrs },
            editable ? entryHandle(index, count) : null, slot_part, summary, tools);
    }

    const lines = logic.tooltipSort(list).map(e => {
        const flagged = unwanted.has(e.namespace);
        const content = [
            flagged ? h("span", { class: "tag-flag", "aria-label": TEXT.books.unwanted_label }, "!") : null,
            logic.displayName(e.namespace, e.level)
        ];
        const cls = "mc-ench" + (logic.isCurse(e.namespace) ? " curse" : "");
        if (!editable) return h("div", { class: cls, "data-ns": e.namespace, "data-level": e.level, title: flagged ? TEXT.books.unwanted_help : null }, content);
        const focus = "line-" + key + "-" + e.namespace;
        return h("button", {
            type: "button", class: cls + " entry-line popover-toggle", "data-focus": focus, "data-ns": e.namespace, "data-level": e.level,
            title: flagged ? TEXT.books.unwanted_help : TEXT.books.edit_line,
            onpointerdown: event => lineDragStart(event, book, e.namespace),
            onclick: () => { if (Date.now() - line_drag_ended > 400) togglePopover(book.id, "enchant", focus, e.namespace); }
        }, content);
    });
    const adding = open === "enchant";
    const add_attrs = {
        type: "button", "data-focus": "add-" + key, "aria-expanded": String(adding),
        onclick: () => togglePopover(book.id, "enchant", "add-" + key)
    };
    // An empty entry says "+ Add enchantment" (it opens the menu like the slot does).
    const plus = null;
    if (editable && !enchanted) {
        lines.push(h("button", { ...add_attrs, class: "mc-ench entry-add popover-toggle" + (adding ? " open" : "") }, TEXT.books.add_enchantment));
    }

    // The slot beside the tooltip; editable ones have a strip above the tooltip for the grip and buttons.
    const head = editable ? h("div", { class: "entry-head" },
        entryHandle(index, count),
        h("div", { class: "entry-tools" }, tools)
    ) : null;
    // The strip's buttons (grip, copy, remove) are one tab stop; Left and Right move along them (Up and Down on the grip reorder).
    if (head && editable) roving([...head.querySelectorAll("button")], 0, { prev: ["ArrowLeft"], next: ["ArrowRight"] });
    return h("div", { class: "entry-card" + (head ? "" : " bare") + (editable ? " opens-menu popover-toggle" : "") + (open ? " popover-open" : "") + (pointer_in === key ? " pointer-in" : ""), "data-index": index, "data-key": key, ...pointerIn(key), ...card_attrs },
        slot_part,
        head,
        h("div", { class: "mc-tooltip entry-tooltip" },
            h("div", { class: "entry-title" },
                h("div", { class: nameClass(logic.rarity(is_item ? state.item : "book", enchanted)) }, name),
                plus),
            lines,
            work_line("mc-ench")
        )
    );
}

// × removes the entry at once and a copy of its card fades out where it was (the cards after it slide into its place). Removing first, not
// after the fade: a redraw during the fade (another ×, a pick in Enchantments) drew the card again whole, and it then vanished with no fade.
// The focus goes to the × of the entry that takes its place (or the one before it), else to Add book, so the keyboard keeps its spot.
const LEAVE_TIMING = { duration: 270, easing: "ease-in" }; // (the copy fades over 0.6 of it, Motion.js leaveInGrid)
function removeEntry(book, card) {
    if (!state.books.includes(book)) return; // (a second Enter on the same × while it goes)
    // Only for the keyboard: after a mouse click the focus would light the next card's tools.
    const keyboard = document.activeElement && document.activeElement.matches(":focus-visible");
    const grid = card && card.closest(".entry-grid");
    let spec = null;
    if (grid && motionOk()) {
        const g = grid.getBoundingClientRect(), r = card.getBoundingClientRect();
        spec = { left: r.left - g.left - grid.clientLeft, top: r.top - g.top - grid.clientTop, width: r.width, height: r.height, solo: () => cardCopy(card, r) };
    }
    const remove = () => {
        const index = state.books.indexOf(book);
        dropBook(book);
        if (entry_popover && entry_popover.id === book.id) entry_popover = null;
        commit();
        // (Undo puts it back where it was: a second Enter on the next card's × removes that one too, so a slip can be taken back.)
        showToast(TEXT.books.removed, { label: TEXT.results.undo, run: () => {
            if (state.books.includes(book)) return;
            state.books.splice(Math.min(index, state.books.length), 0, book);
            commit();
        } });
        if (!keyboard) return;
        const next = state.books[Math.min(index, state.books.length - 1)];
        const target = (next && (document.querySelector(`#books [data-focus="remove-${next.id}"]`) || document.querySelector(`#books [data-focus="add-${next.id}"]`)))
            || document.querySelector('#books [data-focus="add-book"]');
        if (target) target.focus({ preventScroll: true });
    };
    const copy = spec && spec.solo(); // (taken before the redraw empties the grid)
    remove();
    const new_grid = document.querySelector("#books .entry-grid");
    if (copy && new_grid) leaveInGrid(new_grid, { ...spec, solo: () => copy }, LEAVE_TIMING);
}

// ⧉ adds a copy right after the entry, with its picker open, to change it from there.
function duplicateEntry(book) {
    const copy = { ...book, id: nextBookId(), enchantments: { ...book.enchantments } };
    state.books.splice(state.books.indexOf(book) + 1, 0, copy);
    openPicker(copy);
    // (Closing its menu with Escape goes back to the ⧉ that made it: the card's, or in Slots, where cards have none, the original's slot.)
    entry_popover.toggle = document.querySelector(`#books [data-focus="dup-${book.id}"]`) ? "dup-" + book.id : shownView() === "slots" ? "add-" + book.id : "slot-" + book.id;
    markFresh(copy);
    commit();
    focusPicker(null, false); // (revealEntry scrolls to it, once the grid has eased open)
}

// One of section 1's fixes (a book at the chosen level, replacing lower ones it makes
// unnecessary), from the warning badge or the coverage strip.
function applyFix(ns, wanted) {
    const adding = logic.addBook(state, ns, wanted);
    state.books = adding.books.map(book => (book.id == null ? { ...book, id: nextBookId() } : book));
    commit();
}

// Each card's tooltip before a redraw (by entry id): its height and its enchantment lines
// (text copies and boxes), for animateLines.
function oldTooltips(box) {
    const cards = new Map();
    for (const card of box.querySelectorAll(".entry-card[data-key]:not(.compact):not(.slotcell)")) {
        const tip = card.querySelector(".mc-tooltip");
        if (!tip) continue;
        const { rect, lines } = snapshotLines(tip);
        cards.set(card.dataset.key, { height: rect.height, lines });
    }
    return cards;
}

// The tooltips that changed animate like section 1's (but never slide their width): a
// swap that leaves the box the same size rolls the changed rows (rollLines), otherwise new
// lines open and removed ones fold away (openLines/closeLines), and the lines moving the
// box open or shut is what moves the cards below.
function animateLines(box, old_cards) {
    if (!motionOk()) return;
    for (const card of box.querySelectorAll(".entry-card[data-key]:not(.compact):not(.slotcell)")) {
        const old = old_cards.get(card.dataset.key);
        const tip = card.querySelector(".mc-tooltip");
        if (!old || !tip) continue;
        const lines = [...tip.querySelectorAll(".mc-ench[data-ns]")];
        const same = lines.map(line => line.dataset.ns + ":" + line.dataset.level).join() === old.lines.map(line => line.ns + ":" + line.node.dataset.level).join();
        if (same) continue;
        const before = new Set(old.lines.map(line => line.ns));
        changeLines(card, old.lines, lines.filter(line => !before.has(line.dataset.ns)), Math.abs(tip.getBoundingClientRect().height - old.height) < 1);
    }
}

// Custom mode, above the entries: each enchantment chosen in section 1 that the entries
// don't reach is an amber chip (it applies its fix); the ones they do reach are green
// with ✓, and from three of them on they fold into one "✓ All 7 reached" chip, which
// opens the list.
let coverage_open = false;
let coverage_roll = false; // the next redraw shows the chips: they roll out of the summary chip (Motion.js rollChipsIn)
let coverage_closing = false;
let coverage_rolled_in = false; // the chips have just rolled back in: the redraw that drops them must not animate them again

// Opening redraws, then the chips roll out row by row; closing rolls them back in first (last row first).
function toggleCoverage(summary) {
    if (coverage_closing) return;
    if (!coverage_open) {
        coverage_open = true;
        coverage_roll = true;
        renderBooks();
        return;
    }
    const closing = coverage_closing = {}; // (this close, so a redraw that ends it first leaves nothing for its finish to do)
    summary.setAttribute("aria-expanded", "false");
    rollChipsOut(summary.closest(".coverage"), () => {
        if (coverage_closing !== closing) return;
        endCoverageClose();
        renderBooks();
    });
}
// The chips are closed: a redraw while they still roll in (a pick in Enchantments, say) draws them closed, as the roll would have, instead of
// drawing them open again and then dropping them with no roll.
function endCoverageClose() {
    coverage_closing = false;
    coverage_open = false;
    coverage_rolled_in = true;
}

function coverageStrip() {
    const chosen = enchantmentList(state.wanted);
    if (!chosen.length) return null;
    const best = logic.bestLevels(state);
    const sorted = logic.tooltipSort(chosen);
    const reached = sorted.filter(({ namespace: ns, level }) => (best[ns] || 0) >= level);
    const short = sorted.filter(item => !reached.includes(item));
    const okChip = ({ namespace: ns, level }) => {
        const name = logic.displayName(ns, level);
        return h("span", { "data-ns": ns, class: "cover-chip ok draggable", title: TEXT.books.cover_ok({ name }) + ". " + TEXT.books.chip_drag_hint, onpointerdown: event => chipDrag(event, ns, level) }, mcMark("check"), name);
    };
    const folded = reached.length >= 3;
    const summary_text = short.length ? TEXT.books.cover_some({ count: reached.length, total: sorted.length }) : TEXT.books.cover_all({ count: reached.length });
    // A ring filled by the share of chosen enchantments the entries reach.
    const CIRCLE = 2 * Math.PI * 6;
    const ring = svgIcon("0 0 16 16", [
        ["circle", { cx: "8", cy: "8", r: "6", class: "ring-track" }],
        ["circle", { cx: "8", cy: "8", r: "6", class: "ring-fill", "stroke-dasharray": `${(reached.length / sorted.length) * CIRCLE} ${CIRCLE}`, transform: "rotate(-90 8 8)" }]
    ], { fill: "none", "stroke-width": "2.5", class: "cover-ring", "aria-hidden": "true" });
    const summary = folded ? h("button", {
        type: "button", class: "cover-chip ok summary", "data-focus": "cover-summary", "aria-expanded": String(coverage_open),
        title: TEXT.books.cover_toggle, "aria-label": summary_text + ". " + TEXT.books.cover_toggle,
        onclick: event => toggleCoverage(event.currentTarget)
    }, ring, summary_text, h("span", { class: "fold-chevron", "aria-hidden": "true" })) : null;
    return h("div", { class: "coverage", role: "group", "aria-label": TEXT.books.coverage_label },
        short.map(({ namespace: ns, level }) => {
            const name = logic.displayName(ns, level);
            const reach = best[ns] || 0;
            const fix = TEXT.books.fix_new_book({ name });
            return h("button", {
                type: "button", class: "cover-chip short draggable", "data-focus": "cover-" + ns, "data-ns": ns, title: fix + ". " + TEXT.books.chip_drag_hint, "aria-label": fix,
                onclick: () => applyFix(ns, level), onpointerdown: event => chipDrag(event, ns, level)
            }, mcMark("cross"), name, h("span", { class: "cover-best" }, reach ? TEXT.books.fix_best({ level: roman(reach) }) : TEXT.wanted.not_on_books));
        }),
        summary,
        !folded || coverage_open ? reached.map(okChip) : null
    );
}

// Cards (two to a row where there is room), Slots (only the slot) or List (one row per entry); remembered here.
const stored_view = readStorage(BOOKS_VIEW_STORAGE_KEY, "cards");
let books_view = ["list", "slots"].includes(stored_view) ? stored_view : "cards";

// The view the entries are drawn in: Automatic's list is always a shelf of slots (a row of game slots with the tooltip on hover or focus); the Cards | Slots | List
// choice is for Custom.
function shownView() {
    return state.auto_books ? "slots" : books_view;
}

// A shelf slot's tooltip hangs under it; shifted left (--tip-shift) just far enough to stay inside the section.

// Above the slot when the window's foot leaves no room under it (a slot focused at the bottom of the screen).
function placeShelfTip(cell) {
    const tip = cell.parentElement.querySelector(".slot-tip");
    if (tip) keepTipInView(tip, { within: $("#books").getBoundingClientRect(), margin: 0, anchor: cell });
}

function viewSwitch() {
    const icons = {
        cards: () => svgIcon("0 0 16 16", [["rect", { x: "2", y: "2", width: "5", height: "5", rx: "1" }], ["rect", { x: "9", y: "2", width: "5", height: "5", rx: "1" }],
            ["rect", { x: "2", y: "9", width: "5", height: "5", rx: "1" }], ["rect", { x: "9", y: "9", width: "5", height: "5", rx: "1" }]], { fill: "currentColor" }),
        slots: () => svgIcon("0 0 16 16", [2, 6, 10].flatMap(y => [2, 6, 10].map(x => ["rect", { x: String(x), y: String(y), width: "4", height: "4", rx: "0.6" }])), { fill: "currentColor" }),
        list: () => svgIcon("0 0 16 16", [["rect", { x: "2", y: "3", width: "12", height: "2", rx: "1" }], ["rect", { x: "2", y: "7", width: "12", height: "2", rx: "1" }],
            ["rect", { x: "2", y: "11", width: "12", height: "2", rx: "1" }]], { fill: "currentColor" })
    };
    const option = (view, label) => ({
        selected: books_view === view, content: icons[view](),
        attrs: { "data-focus": "view-" + view, title: label, "aria-label": label },
        onclick: () => {
            if (books_view === view) return;
            books_view = view;
            writeStorage(BOOKS_VIEW_STORAGE_KEY, view);
            renderBooks();
        }
    });
    return segmented("view-switch", TEXT.books.view_label, [option("cards", TEXT.books.view_cards), option("slots", TEXT.books.view_slots), option("list", TEXT.books.view_list)]);
}

// The grid's last cell in Custom mode, a blank card: its slot (or a click on it) adds an empty book and opens its menu; the box in its tooltip takes what to add
// ("prot 4, mending x2, pw 1"; "boots" or "item" for the item, "book" for a book; Logic.js parseBooks reads the enchantments), with a live preview under it. A dropped coverage chip
// goes into the box. What it couldn't add stays in the box, and a toast says why.
let typed_text = "";

// Prior work typed in the box: "pw 2", "prior work 2" or "work 2", on its own or after a piece ("prot 4 pw 2").
const WORK_ALONE = /^(?:prior\s*work|pw|work)\s*(\d+)$/i;
const WORK_SUFFIX = /^(.+?)\s+(?:prior\s*work|pw|work)\s*(\d+)$/i;
// The current item's name (or "item") typed as a piece makes the entry the item instead of a book.
const isItemWord = piece => { const word = plain(piece.trim()); return word === "item" || word === plain(logic.itemName(state.item)); };
const isBookWord = piece => { const word = plain(piece.trim()); return word === "book" || word === "enchanted book"; };
const clampTypedWork = value => Math.max(0, Math.min(MAX_PRIOR_WORK, maxPriorWork(stepLimit()), Number(value)));

function previewTyped(text) {
    const pieces = [];
    const taken = state.books.flatMap(book => Object.keys(book.enchantments));
    const mine = {};
    let copies = null;
    let lone = null;
    let work = null;
    let as_item = false;
    let as_book = false;
    for (const original of text.split(/[,;+]+/).map(part => part.trim()).filter(Boolean)) {
        let piece = original;
        if (isItemWord(piece)) { as_item = true; as_book = false; continue; }
        if (isBookWord(piece)) { as_book = true; as_item = false; continue; }
        const alone = piece.match(/^(?:[x×]\s*(\d+)|(\d+)\s*[x×])$/i);
        if (alone) { lone = clampCopies(alone[1] || alone[2]); continue; }
        const work_alone = piece.match(WORK_ALONE);
        if (work_alone) { work = clampTypedWork(work_alone[1]); continue; }
        let piece_work = null;
        const work_suffix = piece.match(WORK_SUFFIX);
        if (work_suffix) { piece = work_suffix[1]; piece_work = clampTypedWork(work_suffix[2]); }
        let piece_copies = null;
        const times = piece.match(/^(\d+)\s*[x×]\s*(.+)$/i) || piece.match(/^(.+?)(?:\s+|(?<=\d))[x×]\s*(\d+)$/i);
        if (times) {
            const prefix = /^\d+$/.test(times[1]);
            piece_copies = clampCopies(prefix ? times[1] : times[2]);
            piece = prefix ? times[2] : times[1];
        }
        const result = logic.parseBooks(piece, state.item);
        if (result.unknown.length || !result.books.length) { pieces.push({ bad: true, text: original }); continue; }
        if (piece_copies) copies = piece_copies;
        if (piece_work !== null) work = piece_work;
        for (const [ns, level] of Object.entries(result.books[0])) {
            const other = [...taken, ...Object.keys(mine)].find(existing => clashes(existing, ns));
            if (other) { pieces.push({ warn: true, ns, level, other }); continue; }
            mine[ns] = Math.max(mine[ns] || 0, level);
            pieces.push({ ns, level });
        }
    }
    return { pieces, copies: copies || lone || 1, work: work || 0, as_item, as_book: !as_item && text.trim().length > 0 }; // (a book unless the item is typed)
}

function syncAddCard(card, animate = false) {
    const { pieces, copies, work, as_item, as_book } = previewTyped(typed_text);
    const count = card.querySelector(".add-count");
    count.textContent = copies > 1 ? String(copies) : "";
    const enchanted = pieces.some(piece => piece.ns && !piece.warn);
    card.classList.toggle("kind-item", as_item);
    card.classList.toggle("kind-book", as_book);
    const preview = card.querySelector(".add-preview");
    const before = [...preview.children].map(line => ({ key: line.className + "|" + line.textContent, copy: inertCopy(line) }));
    preview.replaceChildren(...[...(as_item ? [{ item: true }] : as_book ? [{ book: true }] : []), ...pieces, ...(work ? [{ work }] : [])].map(piece => {
        if (piece.book) return h("div", { class: nameClass(logic.rarity("book", enchanted)) }, enchanted ? TEXT.results.enchanted_book : TEXT.books.book);
        if (piece.item) return h("div", { class: nameClass(logic.rarity(state.item, enchanted)) }, logic.itemName(state.item));
        if (piece.work) return h("div", { class: "mc-ench work-line" }, TEXT.books.work_line({ count: piece.work }));
        if (piece.bad) return h("div", { class: "mc-ench preview-bad", title: TEXT.books.type_label }, piece.text);
        const name = logic.displayName(piece.ns, piece.level);
        if (piece.warn) return h("div", { class: "mc-ench preview-warn", title: TEXT.books.type_conflict({ name: logic.enchName(piece.ns), other: logic.enchName(piece.other) }) },
            h("span", { class: "tag-flag" }, mcMark("cross")), name);
        return h("div", { class: "mc-ench" + (logic.isCurse(piece.ns) ? " curse" : "") }, name);
    }));
    card.classList.toggle("has-typed", typed_text.trim().length > 0);
    if (animate && motionOk()) animatePreview(preview, before);
}

// The preview's lines move as a card's tooltip lines do (Motion.js openLines/closeLineCopies): a new line opens from no height in its
// place and fades in; a removed one is a copy that stays where it was and folds away, so the lines below slide with the box.
function animatePreview(preview, before) {
    const now = [...preview.children];
    const kept = new Set(before.map(line => line.key));
    const stays = new Set(now.map(line => line.className + "|" + line.textContent));
    openLines(now.filter(line => !kept.has(line.className + "|" + line.textContent)));
    const at = new Map();
    before.forEach(({ key, copy }, index) => { if (!stays.has(key)) at.set(copy, index); });
    closeLineCopies([...at.keys()], copy => {
        const next = preview.children[Math.min(at.get(copy), preview.children.length)];
        next ? next.before(copy) : preview.append(copy);
    });
}

// The blank card (its slot, or a click on it): the typed book when something is typed (a dropped chip, say), else a new empty book with its menu open.
function addFromCard() {
    if (shownView() !== "slots" && typed_text.trim()) addTyped(typed_text); else addBook("book"); // (Slots has no box: a blank book first, then its menu)
}

function addCard() {
    const item_name = logic.itemName(state.item);
    const card = h("div", {
        class: "entry-add-card popover-toggle view-" + shownView(), // (the view is its own class, so the copy of the old card that fades out keeps its old look in the new grid)
        onclick: event => { if (!event.target.closest("button, input, a")) addFromCard(); }
    },
        h("button", { type: "button", class: "add-blank-slot popover-toggle", "data-focus": "add-book", title: TEXT.books.add_book, "aria-label": TEXT.books.add_book, onclick: () => addFromCard() },
            h("span", { class: "mc-slot" }, h("span", { class: "add-plus", "aria-hidden": "true" }, "+"), h("span", { class: "add-pic" }, icon(state.item)), h("span", { class: "add-pic add-pic-book" }, icon("book")), h("span", { class: "stack-count add-count", "aria-hidden": "true" }))),
        h("div", { class: "add-tip" },
            h("form", { class: "type-add", onsubmit: event => { event.preventDefault(); addTyped(typed_text); } },
                h("input", {
                    type: "text", class: "type-add-input", value: typed_text, "data-focus": "type-add", autocomplete: "off",
                    placeholder: TEXT.books.type_placeholder, "aria-label": TEXT.books.type_label, title: TEXT.books.type_label,
                    oninput: event => { typed_text = event.target.value; syncAddCard(card, true); }
                })
            ),
            h("div", { class: "add-preview", role: "status" })
        )
    );
    syncAddCard(card);
    return card;
}

// Adds one book with every typed enchantment (commas or "+" between them). One that
// can't be read, or that conflicts with an enchantment already on the anvil or typed
// before it, is left out and stays in the box. A book identical to an entry becomes
// another copy of it.
function addTyped(text) {
    const skipped = [];
    const kept = [];
    const enchantments = {};
    const taken = state.books.flatMap(book => Object.keys(book.enchantments));
    // "x3" (or "3x", "×3") beside any piece sets the copies of the whole book, once that piece is read: a count beside a piece that
    // can't be read stays in the box with it. A count on its own counts as soon as any piece is read.
    let copies = null;
    let lone_copies = null;
    let prior_work = 0;
    let as_item = false;
    let as_book = false;
    for (const original of text.split(/[,;+]+/).map(part => part.trim()).filter(Boolean)) {
        let piece = original;
        if (isItemWord(piece)) { as_item = true; as_book = false; continue; }
        if (isBookWord(piece)) { as_book = true; as_item = false; continue; }
        const alone = piece.match(/^(?:[x×]\s*(\d+)|(\d+)\s*[x×])$/i);
        if (alone) {
            lone_copies = { value: clampCopies(alone[1] || alone[2]), original };
            continue;
        }
        const work_alone = piece.match(WORK_ALONE);
        if (work_alone) { prior_work = clampTypedWork(work_alone[1]); continue; }
        const work_suffix = piece.match(WORK_SUFFIX);
        if (work_suffix) { piece = work_suffix[1]; prior_work = clampTypedWork(work_suffix[2]); }
        let piece_copies = null;
        const times = piece.match(/^(\d+)\s*[x×]\s*(.+)$/i) || piece.match(/^(.+?)(?:\s+|(?<=\d))[x×]\s*(\d+)$/i);
        if (times) {
            const prefix = /^\d+$/.test(times[1]);
            piece_copies = clampCopies(prefix ? times[1] : times[2]);
            piece = prefix ? times[2] : times[1];
        }
        const result = logic.parseBooks(piece, state.item);
        if (result.unknown.length || !result.books.length) {
            skipped.push(piece);
            kept.push(original);
            continue;
        }
        if (piece_copies) copies = piece_copies;
        for (const [ns, level] of Object.entries(result.books[0])) {
            const other = [...taken, ...Object.keys(enchantments)].find(existing => clashes(existing, ns));
            if (other) {
                skipped.push(TEXT.books.type_conflict({ name: logic.enchName(ns), other: logic.enchName(other) }));
                kept.push(original);
                continue;
            }
            enchantments[ns] = Math.max(enchantments[ns] || 0, level);
        }
    }
    const made = Object.keys(enchantments).length > 0;
    // "book" on its own: an empty book with its menu open, as the Add book button makes.
    if (as_book && !made && !skipped.length) { typed_text = ""; addBook("book"); return; }
    if (made || as_item) {
        addOrStack({ id: nextBookId(), type: as_item ? "item" : "book", enchantments, prior_work, copies: copies || (lone_copies && lone_copies.value) || 1 });
    } else if (lone_copies) {
        kept.push(lone_copies.original); // (a count with nothing to count stays, and says why)
    }
    // The box is blank after an entry is added, even with a warning (what was left out is in the toast); with nothing added, the pieces stay to be fixed.
    typed_text = made || as_item ? "" : kept.join(", ");
    // What couldn't be added is said in a floating toast (as Undo's), not a note in the card.
    const note = skipped.length ? TEXT.books.type_skipped({ names: skipped }) : !made && lone_copies ? TEXT.books.type_copies_only : "";
    commit();
    if (note) showToast(note, null, 5000);
}

// A new book joins the list, or, when an identical one is there, its copies join that one's; the entry shows.
function addOrStack(book) {
    const twin = logic.twinOf(state.books, book);
    if (twin) twin.copies = clampCopies((twin.copies || 1) + (book.copies || 1));
    else state.books.push(book);
    markFresh(twin || book);
}

// Dragging an enchantment line onto another card moves it there (keeping the higher level
// if that card has it already); a card whose enchantments conflict with it shows a red
// outline and won't take it. Mouse: drag once it has moved a few pixels. Touch: press
// and hold first, so a swipe over a card still scrolls the page. A plain tap opens the
// picker as usual.
let line_drag_ended = 0; // when the last drag ended: the click that follows it isn't a tap

function lineDragStart(event, book, ns) {
    const source = event.currentTarget.closest(".entry-card");
    let target = null;
    const canTake = other => !Object.keys(other.enchantments).some(existing => existing !== ns && clashes(existing, ns));
    const mark = card => {
        for (const other of document.querySelectorAll("#books .entry-card")) other.classList.remove("drop-ok", "drop-no");
        target = null;
        if (!card || card === source) return;
        const other = state.books.find(entry => String(entry.id) === card.dataset.key);
        if (!other) return;
        const ok = canTake(other);
        card.classList.add(ok ? "drop-ok" : "drop-no");
        if (ok) target = other;
    };
    dragGesture(event, {
        make() {
            source.classList.add("drag-source");
            return enchantGhost(ns, book.enchantments[ns]);
        },
        over: found => mark(found && found.closest("#books .entry-card[data-key]")),
        end(dropped, ghost) {
            ghost.remove();
            source.classList.remove("drag-source");
            const drop = dropped ? target : null;
            mark(null);
            if (drop) moveEnchantment(book, drop, ns);
        }
    });
}

// Takes an entry off the list.
function dropBook(book) {
    state.books = state.books.filter(other => other !== book);
}

// A book whose last enchantment moved away is a plain book, and goes (an item stays).
// From an entry of several copies only one copy gives the line up: the stack keeps the rest, and that copy, if anything is
// left on it, becomes an entry of its own beside them (so no copy is lost and the target gets one).
function moveEnchantment(from, to, ns) {
    const level = from.enchantments[ns];
    if ((from.copies || 1) > 1) {
        from.copies -= 1;
        const rest = { ...from.enchantments };
        delete rest[ns];
        if (Object.keys(rest).length || from.type === "item") {
            state.books.splice(state.books.indexOf(from) + 1, 0, { ...from, id: nextBookId(), enchantments: rest, copies: 1 });
        }
    } else {
        delete from.enchantments[ns];
        if (isPlainBook(from)) dropBook(from);
    }
    to.enchantments[ns] = Math.max(to.enchantments[ns] || 0, level);
    entry_popover = null;
    commit();
}

// The little tooltip that follows the pointer while an enchantment is dragged.
function enchantGhost(ns, level) {
    return h("div", { class: "mc-tooltip line-ghost", "aria-hidden": "true" },
        enchLine(logic.displayName(ns, level), logic.isCurse(ns)));
}

// Where a drag's ghost goes: beside the pointer (below right of it; above, or to its left, when that would cover `keep`, the title row
// of the card under the pointer), always inside the window.
function ghostSpot(ghost, x, y, keep) {
    const width = ghost.offsetWidth;
    const height = ghost.offsetHeight;
    const margin = 8;
    const clamp = (value, size, limit) => Math.max(margin, Math.min(value, limit - size - margin));
    const covered = (left, top) => {
        if (!keep) return 0;
        const across = Math.min(left + width, keep.right) - Math.max(left, keep.left);
        const down = Math.min(top + height, keep.bottom) - Math.max(top, keep.top);
        return across > 0 && down > 0 ? across * down : 0;
    };
    const spots = [[x + 14, y + 10], [x + 14, y - height - 10], [x - width - 14, y + 10], [x - width - 14, y - height - 10]]
        .map(([left, top]) => ({ left: clamp(left, width, innerWidth), top: clamp(top, height, innerHeight) }));
    let best = spots[0];
    for (const spot of spots) {
        if (covered(spot.left, spot.top) < covered(best.left, best.top)) best = spot;
    }
    return best;
}

// A drag that starts on `event`'s target (Dom.js pointerDrag): with a mouse once it has moved a few pixels, on touch after a 350ms hold (so a
// swipe still scrolls). `make()` returns the ghost that follows the pointer, `over(element)` is told what is under it (only when the card or the
// add bar under it changes: each telling took every card's classes off and put them back, on every move), and `end(dropped, ghost)` runs when
// it stops. A plain click never starts one.
const DRAG_HOLD_MS = 350;
function dragGesture(event, { make, over, end }) {
    let ghost = null, over_target;
    const place = (x, y) => {
        const under = document.elementFromPoint(x, y);
        const target = under && under.closest(".entry-card, .entry-add-card");
        if (target !== over_target) { over_target = target; over(under); } // (it may change what the ghost shows, so its size is read after)
        const card = under && under.closest(".entry-card");
        const title = card && card.querySelector(".entry-title, .entry-summary, .mc-name");
        const spot = ghostSpot(ghost, x, y, title ? title.getBoundingClientRect() : null);
        ghost.style.left = spot.left + "px";
        ghost.style.top = spot.top + "px";
    };
    const finish = dropped => {
        line_drag_ended = Date.now();
        document.body.classList.remove("dragging");
        end(dropped, ghost);
    };
    pointerDrag(event, {
        hold_ms: DRAG_HOLD_MS,
        start: at => {
            getSelection().removeAllRanges();
            ghost = make();
            document.body.append(ghost);
            document.body.classList.add("dragging");
            place(at.clientX, at.clientY);
        },
        move: moved => place(moved.clientX, moved.clientY),
        drop: () => finish(true),
        cancel: () => finish(false) // (Escape drops the drag where it is: nothing moves)
    });
}

// Drag an entry's slot onto another entry to see what putting it on that one would cost on the
// anvil (the target is the first slot, the dragged one the second): the levels, or "Too
// expensive!", or that they can't be merged, and what comes out. Nothing changes.
function mergeDrag(event, book) {
    const source = event.currentTarget.closest(".entry-card");
    const entryOf = other => [other.type === "item" ? state.item : "book", Object.entries(other.enchantments), other.prior_work || 0];
    let target = null;
    let chip = null;
    let token = 0;
    const clear = () => { for (const card of document.querySelectorAll("#books .entry-card.merge-target")) card.classList.remove("merge-target"); };
    const show = result => {
        if (!result.ok) {
            chip.className = "merge-chip bad";
            chip.replaceChildren(TEXT.books.merge_impossible);
            return;
        }
        const too_much = result.levels > stepLimit(); // the game allows 39, "Too Expensive!" from 40
        chip.className = "merge-chip " + (too_much ? "bad" : "ok");
        chip.replaceChildren(
            h("div", {}, too_much ? TEXT.books.merge_too_expensive + " " : "", TEXT.books.merge_levels({ levels: result.levels })),
            result.enchantments.length ? h("div", { class: "merge-result" }, logic.summary(result.enchantments)) : null
        );
    };
    dragGesture(event, {
        make() {
            chip = h("div", { class: "merge-chip" });
            source.classList.add("drag-source");
            return h("div", { class: "merge-ghost", "aria-hidden": "true" }, source.querySelector(".mc-slot").cloneNode(true), chip);
        },
        over(element) {
            const card = element && element.closest("#books .entry-card[data-key]");
            const next = card && card !== source ? card : null;
            if (next === target) return;
            clear();
            target = next;
            token++;
            chip.className = "merge-chip";
            chip.replaceChildren();
            const other = next && logic.currentBooks(state).find(entry => String(entry.id) === next.dataset.key);
            if (!other) return;
            next.classList.add("merge-target");
            chip.replaceChildren("…");
            // A book with no enchantments is a plain book: the anvil does nothing with it.
            if (isPlainBook(other) || isPlainBook(book)) { show({ ok: false }); return; }
            const mine = token;
            previewMerge(entryOf(other), entryOf(book)).then(result => { if (mine === token) show(result); });
        },
        end(dropped, ghost) {
            clear();
            source.classList.remove("drag-source");
            // Let go over a card: the answer stays a moment, then fades.
            if (dropped && target && chip.textContent) {
                ghost.classList.add("done");
                setTimeout(() => ghost.remove(), 1600);
            } else {
                ghost.remove();
            }
        }
    });
}

// Drag a coverage chip onto an entry to put that enchantment, at the chosen level, on it, or onto
// the add bar to make a new book of it. A conflicting enchantment on that entry is replaced (as in its menu);
// while another entry holds one, every card is outlined red and won't take it.
function chipDrag(event, ns, level) {
    let target = null;
    const clear = () => { for (const card of document.querySelectorAll("#books .drop-ok, #books .drop-no")) card.classList.remove("drop-ok", "drop-no"); };
    dragGesture(event, {
        make: () => enchantGhost(ns, level),
        over(element) {
            clear();
            target = null;
            const card = element && element.closest("#books .entry-card[data-key], #books .entry-add-card");
            if (!card) return;
            const book = card.dataset.key ? state.books.find(entry => String(entry.id) === card.dataset.key) : null;
            if (card.dataset.key && !book) return;
            const elsewhere = state.books.filter(entry => entry !== book).flatMap(entry => Object.keys(entry.enchantments));
            const blocked = elsewhere.some(other => other !== ns && clashes(other, ns));
            card.classList.add(blocked ? "drop-no" : "drop-ok");
            if (!blocked) target = { book };
        },
        end(dropped, ghost) {
            ghost.remove();
            clear();
            if (!dropped || !target) return;
            if (target.book) {
                markFresh(target.book); // (before the redraw that shows it, or the next, unrelated one would flash it)
                setEntryLevel(target.book, ns, level);
                return;
            }
            if (shownView() === "slots") { // (no box in Slots: the chip makes its book at once, as it always did)
                addOrStack({ id: nextBookId(), type: "book", enchantments: { [ns]: level }, prior_work: 0, copies: 1 });
                commit();
                return;
            }
            // A chip (amber or purple) dropped on the add card goes into the box, so the live preview shows it; the book is made on Enter or a click on the card.
            typed_text = (typed_text.trim() ? typed_text.trim().replace(/[,;+]+$/, "") + ", " : "") + logic.enchName(ns) + " " + level;
            renderBooks();
            document.querySelector("#books .type-add-input")?.focus({ preventScroll: true });
        }
    });
}

// The open menu in section 2 (an entry's one menu, the picker): { id: the entry's id, kind: "enchant",
// toggle: the data-focus of the button that opened it, ns: an enchantment to show and
// highlight in the picker (once) }, or null. `picker_all`: the picker also lists the
// enchantments not chosen in section 1.
let entry_popover = null;
let picker_all = false;
let picker_query = "";              // what is typed in the picker's search box
const picker_mods_open = new Set(); // the mods whose group is open in the picker

function togglePopover(id, kind, toggle, ns = null, tab = null) {
    const here = entry_popover && entry_popover.id === id && entry_popover.kind === kind;
    const previous = entry_popover && entry_popover.id;
    if (here && !ns) {
        entry_popover = null;
    } else {
        if (!here) { picker_all = false; picker_query = ""; }
        // (A line tapped while it is open keeps its place and its tab line's spot; a line opens the Enchantments tab, the prior work badge Details.)
        entry_popover = { id, kind, toggle, ns, place: here ? entry_popover.place : null, line: here ? entry_popover.line : null,
            tab: tab || (ns ? "ench" : here ? entry_popover.tab : "ench") };
    }
    // Leaving a book that got no enchantments drops it, as closing its picker does.
    const left = previous != null && (!entry_popover || entry_popover.id !== previous)
        ? state.books.find(other => other.id === previous) : null;
    if (left && isPlainBook(left)) {
        dropBook(left);
        commit();
    } else renderBooks();
    // The picker goes after the whole grid, so the focus moves into it (the keys then work
    // there at once); Escape brings it back to the button that opened it.
    // The page doesn't scroll to it: the popover lengthens the page, so it is there to scroll down to.
    if (entry_popover) focusPicker(entry_popover.ns, false);
    if (entry_popover && entry_popover.ns) entry_popover.ns = null; // highlighted once, not on every redraw
}

// The caller commits. A plain book whose picker was open (Add book twice) goes.
export function openPicker(book) {
    const open = entry_popover && entry_popover.id !== book.id && state.books.find(other => other.id === entry_popover.id);
    if (open && isPlainBook(open)) dropBook(open);
    picker_all = false;
    picker_query = "";
    entry_popover = { id: book.id, kind: "enchant", toggle: "add-" + book.id, ns: null, tab: "ench" };
}

// Puts the focus on a level bar of the picker (`ns`'s, or the first) and, with `reveal`, brings it into view (a new entry's: Add book, ⧉).
export function focusPicker(ns = null, reveal = true) {
    const picker = document.querySelector("#books .entry-popover.enchant");
    if (!picker) return;
    const row = ns && picker.querySelector(`.picker-row[data-ns="${ns}"]`);
    // (On the Details tab, which has no level bars, the focus goes to its tab.)
    const bar = (row || picker).querySelector(".level-bar") || picker.querySelector('.entry-tab[aria-selected="true"]');
    if (bar) bar.focus({ preventScroll: true });
    if (reveal) scrollToView(row || picker);
}

// The menu goes in the grid (so it can be as wide as the grid) just under its card.
function placePopover(grid) {
    const book = state.books.find(other => other.id === entry_popover.id);
    const card = grid.querySelector(`.entry-card[data-key="${book.id}"]`);
    const popover = enchantPicker(book);
    grid.append(popover);
    // Placed under its card when it opens; while it stays open in the same view it keeps the card's height of then: adding or taking off an
    // enchantment changes the card's height, and the menu must not move under the pointer. It does follow the card's top, though: an edit
    // above it (a chip dropped on a card higher up, a language switch) moves the card, and the menu stayed behind over another card.
    placeUnder(grid, card, popover);
}
const POPOVER_GAP_PX = 6;
function placeUnder(grid, card, popover) {
    const view = shownView();
    const cols = gridColumns(grid);
    if (!entry_popover.place || entry_popover.place.view !== view || entry_popover.place.cols !== cols) entry_popover.place = { view, cols, height: card.offsetHeight };
    popover.style.top = card.offsetTop + entry_popover.place.height + POPOVER_GAP_PX + "px";
}

const gridColumns = grid => getComputedStyle(grid).gridTemplateColumns.split(" ").length;

// A resize moves the cards (a change in how many columns the grid has, or a line wrapping): the open menu follows its card.
addEventListener("resize", () => {
    const grid = document.querySelector("#books .entry-grid");
    const popover = grid && grid.querySelector(":scope > .entry-popover");
    if (!entry_popover || !entry_popover.place || !popover) return;
    const card = grid.querySelector(`.entry-card[data-key="${entry_popover.id}"]`);
    if (card) placeUnder(grid, card, popover);
});

function setCopies(book, value) {
    book.copies = clampCopies(value);
}

// Prior work as a level bar of game slots, 0 then I, II, III… (the numerals in the same slots, size and columns as an
// enchantment's level bar, the 0 in a column of its own to their left, so in the picker they line up with the levels above), each with the extra levels it adds to every merge
// (2^n - 1) in green under its numeral. The slots up to the count are lit; 0 is lit only when there is none.
// Tap one (the lit top one again takes one off) or press and drag across them (the choice is made on release);
// one tab stop (role slider), arrows step it.
function workRow(book, key) {
    const prior_work = book.prior_work || 0;
    const max = Math.max(prior_work, Math.min(MAX_PRIOR_WORK, maxPriorWork(stepLimit())));
    const set = value => { book.prior_work = Math.max(0, Math.min(max, value)); commit(); };
    const cells = [];
    for (let uses = 0; uses <= max; uses++) cells.push(h("span", { class: "level-seg work-seg" + (uses === 0 ? " zero" : ""), "aria-hidden": "true" },
        uses === 0 ? "0" : roman(uses), uses ? h("small", { class: "work-cost" }, "+" + priorWorkPenalty(uses)) : null));
    const show = value => cells.forEach((cell, index) => cell.classList.toggle("filled", index === 0 ? value === 0 : index <= value));
    show(prior_work);
    // The slot under the pointer, or the nearest (the bar wraps past V, as a long level bar does).
    const at = (x, y) => {
        let best = 0, far = Infinity;
        cells.forEach((cell, index) => {
            const r = cell.getBoundingClientRect();
            const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
            if (d < far) { far = d; best = index; }
        });
        return best;
    };
    const track = h("div", {
        class: "work-bar", role: "slider", tabindex: "0", "data-focus": "pop-work-" + key,
        "aria-label": TEXT.books.prior_work, "aria-valuemin": "0", "aria-valuemax": String(max), "aria-valuenow": String(prior_work),
        "aria-valuetext": TEXT.books.work_badge({ count: prior_work }),
        onkeydown: event => {
            const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
            const to = step ? prior_work + step : event.key === "Home" ? 0 : event.key === "End" ? max : null;
            if (to == null) return;
            event.preventDefault();
            set(to);
        }
    }, cells[0], h("span", { class: "work-levels" }, cells.slice(1),
        // The prior work the level limit rules out shows as the level bar's faint empty track, so the row is always whole fives.
        Array.from({ length: Math.max(5, Math.ceil(max / 5) * 5) - max }, () => h("span", { class: "level-gap", "aria-hidden": "true" }))));
    // (The press's default is prevented, for the drag, so it takes the focus itself: arrows then step the prior work, not the tabs.)
    track.addEventListener("pointerdown", () => track.focus({ preventScroll: true }));
    scrubber(track, {
        at: event => at(event.clientX, event.clientY), show, prevent: true,
        done: (start, value, moved) => set(moved ? value : start > 0 && start === prior_work ? start - 1 : start),
        cancel: () => show(prior_work)
    });
    return h("div", { class: "work-row" },
        h("span", { class: "stepper-label", title: TEXT.books.prior_work_help }, TEXT.books.prior_work),
        track
    );
}

// Copies in the entry's menu.
function copiesRow(book, key) {
    const copies = book.copies || 1;
    const step = (delta, label, disabled, text) => h("button", {
        type: "button", class: "btn small copies-row-step", "aria-label": label, title: label, "data-focus": "pick-copies-" + key + (delta < 0 ? "-minus" : "-plus"), disabled,
        onpointerdown: event => {
            if (event.button !== 0) return;
            event.preventDefault();
            const row = event.currentTarget.closest(".copies-row");
            holdRepeat(event, () => {
                setCopies(book, (book.copies || 1) + delta);
                // (While held only the count and the ends change; the cards, the strip and the menu redraw once, on release.)
                row.querySelector(".copies-row-count").textContent = "×" + book.copies;
                row.querySelector('[data-focus$="-minus"]').disabled = book.copies <= 1;
                row.querySelector('[data-focus$="-plus"]').disabled = book.copies >= MAX_COPIES;
            }, { done: commit });
        },
        onclick: event => { if (event.detail === 0) { setCopies(book, copies + delta); commit(); } }
    }, text);
    return h("div", { class: "copies-row", role: "group", "aria-label": TEXT.books.copies },
        h("span", { class: "stepper-label", title: TEXT.books.copies_help }, TEXT.books.copies),
        h("span", { class: "copies-controls" },
            step(-1, TEXT.books.decrease_label({ label: TEXT.books.copies }), copies <= 1, "−"),
            h("span", { class: "copies-row-count", "aria-live": "polite" }, "×" + copies),
            step(1, TEXT.books.increase_label({ label: TEXT.books.copies }), copies >= MAX_COPIES, "+")));
}

// The card under the pointer, kept across redraws: a card drawn anew under a still pointer isn't
// :hover until the pointer moves, so − and + (and the Slots view's tooltip) would vanish after each
// click. The redrawn card gets .pointer-in, which the CSS treats like :hover.
let pointer_in = null;
function pointerIn(key) {
    return {
        onpointerenter: event => { if (event.pointerType === "mouse") pointer_in = key; },
        onpointerleave: event => { if (pointer_in === key) pointer_in = null; event.currentTarget.classList.remove("pointer-in"); }
    };
}

// The slots view: an entry is only its slot (glint, stack count); its tooltip shows on hover
// or focus and a click opens its menu (the picker), as every view's slot does.
function slotCell(book, index, count, editable, unwanted) {
    const key = String(book.id);
    const is_item = book.type === "item";
    const list = enchantmentList(book.enchantments);
    const enchanted = list.length > 0;
    const copies = book.copies || 1;
    const prior_work = book.prior_work || 0;
    const name = is_item ? logic.itemName(state.item) : enchanted ? TEXT.results.enchanted_book : TEXT.books.book;
    const open = entry_popover && entry_popover.id === book.id ? entry_popover.kind : null;
    const flagged = list.some(e => unwanted.has(e.namespace));
    const label = name + (enchanted ? ": " + logic.summary(list) : "");
    const slot = h("div", { class: "mc-slot" + (enchanted ? " glint" : "") },
        icon(is_item ? state.item : "book"),
        copies > 1 ? h("span", { class: "stack-count", "aria-hidden": "true" }, copies) : null,
        flagged ? h("span", { class: "slot-flag", "aria-hidden": "true" }, "!") : null
    );
    const tip = h("div", { class: "slot-tip mc-tooltip", "aria-hidden": "true" },
        h("div", { class: nameClass(logic.rarity(is_item ? state.item : "book", enchanted)) }, name),
        logic.tooltipSort(list).map(e => enchLine(logic.displayName(e.namespace, e.level), logic.isCurse(e.namespace))),
        prior_work ? h("div", { class: "mc-ench work-line" }, TEXT.books.work_line({ count: prior_work })) : null
    );
    const main = editable ? h("button", {
        type: "button", class: "slot-cell-button popover-toggle", "data-focus": "add-" + key, "aria-label": label,
        "aria-expanded": String(open === "enchant"),
        onclick: () => togglePopover(book.id, "enchant", "add-" + key),
        onpointerdown: event => mergeDrag(event, book)
    }, slot) : h("div", { class: "slot-cell-button", role: "img", tabindex: "0", "aria-label": label, onpointerdown: event => mergeDrag(event, book) }, slot);
    return h("div", { class: "entry-card slotcell" + (open ? " popover-open" : "") + (pointer_in === key ? " pointer-in" : ""), "data-index": index, "data-key": key, ...pointerIn(key) },
        main, tip,
        // The grip in the corner reorders (drag it onto another slot, or use the arrow keys); the slot itself drags to preview a merge.
        editable ? entryHandle(index, count) : null);
}

// The enchantments this entry can take, each with a level bar (0 takes it off): the ones
// chosen in section 1, then (after "Show all", or when nothing is chosen there) the
// rest; the rest it already has show either way. One that conflicts with an enchantment
// on this entry is dimmed and replaces it; one that conflicts with another entry can't
// be added. The row of an enchantment tapped on the card is highlighted.
function enchantPicker(book) {
    const key = book.id;
    const others = state.books.filter(other => other !== book).flatMap(other => Object.keys(other.enchantments));
    const options = logic.applicable(state.item);
    const wanted = options.filter(ns => ns in state.wanted);
    // A mod's enchantments (the ones not chosen in section 1) are with the others behind "Show all", folded under its name.
    const modded = options.filter(ns => logic.modOf(ns) && !(ns in state.wanted));
    const rest = options.filter(ns => !(ns in state.wanted) && !logic.modOf(ns));
    const query = plain(picker_query);
    const rest_shown = picker_all || !wanted.length ? rest : rest.filter(ns => book.enchantments[ns]);
    const modded_shown = picker_all || !wanted.length ? modded : modded.filter(ns => book.enchantments[ns]);
    const hidden = rest.length - rest_shown.length + modded.length - modded_shown.length;
    const spot = entry_popover && entry_popover.ns;
    const row = ns => {
        const level = book.enchantments[ns] || 0;
        const elsewhere = !level && others.find(other => clashes(other, ns));
        const here = !level && Object.keys(book.enchantments).find(other => clashes(other, ns));
        return h("div", {
            class: "picker-row" + (level ? " chosen" : "") + (elsewhere ? " blocked" : here ? " conflict" : "") +
                (logic.isCurse(ns) ? " curse" : "") + (spot === ns ? " spot" : ""),
            "data-ns": ns
        },
            h("span", { class: "picker-name" }, logic.enchName(ns),
                elsewhere ? h("span", { class: "note" }, TEXT.books.on_other_entry({ name: logic.enchName(elsewhere) })) : null),
            // What this enchantment adds to the book's cost, as in the Enchantments section's rows ("+4": level × book multiplier).
            level ? h("span", { class: "anvil-cost ench-cost", title: TEXT.wanted.cost_help({ levels: logic.bookCost(ns, level) }) }, TEXT.wanted.cost({ levels: logic.bookCost(ns, level) })) : null,
            elsewhere ? null : levelBar(ns, level, here ? [here] : [], value => setEntryLevel(book, ns, value), "pick-" + key + "-")
        );
    };
    // Show all / Show fewer: the page's fold chevron (right while folded, down while open) with the count it would add, easing the picker's height as every fold does.
    const more_label = picker_all ? TEXT.books.show_fewer : TEXT.books.show_all({ count: hidden });
    const more = wanted.length && (rest.length || modded.length) && (picker_all || hidden) ? h("button", {
        type: "button", class: "picker-more", "data-focus": "pick-more-" + key, "aria-expanded": String(picker_all),
        onclick: () => {
            const from = document.querySelector("#books .entry-popover.enchant")?.getBoundingClientRect().height;
            picker_all = !picker_all;
            renderBooks();
            const pop = document.querySelector("#books .entry-popover.enchant");
            if (pop && from != null) easeHeight(pop, from);
        }
    }, h("span", { class: "fold-chevron", "aria-hidden": "true" }), more_label) : null;
    const search = h("input", {
        type: "search", class: "picker-search", value: picker_query, "data-focus": "pick-search", placeholder: TEXT.books.picker_search,
        "aria-label": TEXT.books.picker_search,
        // Each key redraws only the rows under the box, the box itself staying as it is: redrawing the whole section replaced the box on
        // every key, which broke a word being composed (Chinese, Japanese, Korean input) and took a full redraw of every card each time.
        oninput: event => {
            picker_query = event.target.value;
            const input = event.target, panel = input.closest(".entry-tab-panel");
            const now = state.books.find(other => other.id === key);
            const fresh = panel && now && enchantPicker(now).querySelector(".entry-tab-panel");
            if (!fresh) return renderBooks();
            fresh.querySelector(".picker-search")?.remove();
            for (const child of [...panel.childNodes]) if (child !== input) child.remove();
            panel.append(...fresh.childNodes);
        }
    });
    const menu = content => h("div", { class: "entry-popover enchant", role: "dialog", "aria-label": TEXT.books.picker_label },
        entryTabs(book), content, h("div", { class: "popover-foot" }, pickerButtons(book, key)));
    if (entry_popover.tab === "details") return menu(h("div", { class: "entry-tab-panel", role: "tabpanel", id: "entry-details-" + key, "aria-labelledby": "entry-tab-details-" + key }, detailsRows(book, key)));
    if (query) {
        const found = options.filter(ns => plain(logic.enchName(ns) + " " + logic.describe(ns)).includes(query));
        return menu(h("div", { class: "entry-tab-panel", role: "tabpanel", id: "entry-ench-" + key, "aria-labelledby": "entry-tab-ench-" + key },
            search, found.length ? found.map(row) : h("p", { class: "hint" }, TEXT.books.picker_no_match)));
    }
    const mod_rows = new Map();
    for (const ns of modded_shown) {
        if (!mod_rows.has(logic.modOf(ns))) mod_rows.set(logic.modOf(ns), []);
        mod_rows.get(logic.modOf(ns)).push(ns);
    }
    return menu(h("div", { class: "entry-tab-panel", role: "tabpanel", id: "entry-ench-" + key, "aria-labelledby": "entry-tab-ench-" + key },
        search,
        wanted.length && (rest_shown.length || modded_shown.length) ? h("div", { class: "picker-head" }, TEXT.books.picker_chosen) : null,
        wanted.map(row),
        wanted.length && (rest_shown.length || modded_shown.length) ? h("div", { class: "picker-head" }, TEXT.books.picker_other) : null,
        rest_shown.map(row),
        [...mod_rows].map(([mod, list]) => h("details", {
            class: "mod-section", open: list.some(ns => book.enchantments[ns]) || picker_mods_open.has(mod),
            ontoggle: event => { if (event.target.open) picker_mods_open.add(mod); else picker_mods_open.delete(mod); }
        }, h("summary", {}, TEXT.wanted.mod_group({ name: mod, count: list.length })), list.map(row))),
        more));
}

// The menu's two tabs, Enchantments | Details (the Details label ends with a summary: kind, copies, prior work). The purple line slides
// from the old tab to the new one, and only the tab names above it are purple: a purple copy of the names lies over the plain labels,
// clipped to the line's span, and moves with it (the plain labels and the summaries never change colour).
function entryTabs(book) {
    const key = book.id;
    if (entry_popover.tab !== "details") entry_popover.tab = "ench";
    const kind = book.type === "item" ? logic.itemName(state.item) : TEXT.books.book;
    const items = [
        ["ench", TEXT.books.tab_enchantments, String(Object.keys(book.enchantments).length)],
        ["details", TEXT.books.tab_details, TEXT.books.details_summary({ kind, copies: book.copies || 1, work: TEXT.books.work_line({ count: book.prior_work || 0 }) })]
    ];
    const label = ([, name, note]) => [h("span", { class: "tab-name" }, name), h("span", { class: "tab-note" }, note)];
    const choose = tab => {
        if (entry_popover.tab === tab) return;
        entry_popover.tab = tab;
        renderBooks();
        document.querySelector(`#books [data-focus="pick-tab-${tab}"]`)?.focus({ preventScroll: true });
    };
    const buttons = items.map(item => h("button", {
        type: "button", role: "tab", class: "entry-tab", id: "entry-tab-" + item[0] + "-" + key, "data-focus": "pick-tab-" + item[0], "aria-selected": String(entry_popover.tab === item[0]),
        "aria-controls": entry_popover.tab === item[0] ? "entry-" + item[0] + "-" + key : null, tabindex: entry_popover.tab === item[0] ? "0" : "-1",
        onclick: () => choose(item[0]),
        onkeydown: event => {
            const to = { ArrowLeft: item[0] === "ench" ? "details" : "ench", ArrowRight: item[0] === "ench" ? "details" : "ench", Home: items[0][0], End: items[1][0] }[event.key];
            if (to) { event.preventDefault(); choose(to); }
        }
    }, label(item)));
    const overlay = h("div", { class: "entry-tabs-overlay", "aria-hidden": "true" }, items.map(item => h("span", { class: "entry-tab" }, label(item))));
    const line = h("div", { class: "entry-tab-line" });
    // Where the line and the purple copy's clip rest are set on them, and the slide only animates from the old place to that (no fill held for
    // good: a held one kept them at their old place after the window was resized). The clip is measured from the bar's right edge by `calc`, so
    // it holds at any width. The line starts where it was drawn (renderBooks reads it, mid-slide too), so nothing jumps before its slide begins.
    const place = p => ({ left: p.left + "px", width: p.width + "px" });
    const clip = p => ({ clipPath: `inset(0px calc(100% - ${p.left + p.width}px) 0px ${p.left}px)` });
    if (entry_popover.line) { Object.assign(line.style, place(entry_popover.line)); Object.assign(overlay.style, clip(entry_popover.line)); }
    const bar = h("div", { class: "entry-tabs", role: "tablist", "aria-label": TEXT.books.picker_label, "data-entry": key }, buttons, overlay, line);
    requestAnimationFrame(() => {
        if (!bar.isConnected || !entry_popover) return;
        const box = bar.getBoundingClientRect();
        const chosen = bar.querySelector('[aria-selected="true"]')?.getBoundingClientRect();
        if (!chosen) return;
        const to = { left: chosen.left - box.left, width: chosen.width };
        const from = entry_popover.line || to;
        Object.assign(line.style, place(to));
        Object.assign(overlay.style, clip(to));
        entry_popover.line = to;
        if (!motionOk() || (Math.abs(from.left - to.left) < 0.5 && Math.abs(from.width - to.width) < 0.5)) return;
        const timing = { duration: FOLD_MS, easing: FOLD_EASING }; // (the page's fold timing)
        line.animate([place(from), place(to)], timing);
        overlay.animate([clip(from), clip(to)], timing);
    });
    return bar;
}

// The Details tab: Kind (book or the item), Copies, Prior work.
function detailsRows(book, key) {
    const is_item = book.type === "item";
    const set = type => { if (book.type !== type) { book.type = type; commit(); } };
    const option = (type, name, icon_ns) => h("button", { type: "button", class: "kind-option", "data-focus": "pick-kind-" + type + "-" + key, "aria-pressed": String(is_item === (type === "item")), onclick: () => set(type) },
        icon(icon_ns, true), name);
    return [
        h("div", { class: "kind-row" }, h("span", { class: "stepper-label" }, TEXT.books.kind),
            h("span", { class: "kind-switch", role: "group", "aria-label": TEXT.books.kind },
                option("book", TEXT.books.book, "book"), option("item", logic.itemName(state.item), state.item))),
        copiesRow(book, key),
        workRow(book, key)
    ];
}

// The menu's foot buttons, icons with their names as labels, in two groups: duplicate, then remove and Done.
const FOOT_ICONS = { duplicate: ICON.copy, remove: ICON.close, done: ICON.done }; // (Dom.js ICON, the page's one icon set)
function footButton(label, focus, onclick, ...contents) {
    return h("button", { type: "button", class: "btn small foot-icon", "data-focus": focus, title: label, "aria-label": label, onclick }, ...contents);
}
function pickerButtons(book, key) {
    return [
        h("span", { class: "foot-actions" },
            footButton(TEXT.books.duplicate_short, "pick-dup-" + key, () => duplicateEntry(book), FOOT_ICONS.duplicate())),
        // Remove and Done, a group of their own (the gap before it is the one between groups).
        h("span", { class: "foot-actions foot-end" },
            footButton(TEXT.books.remove_short, "pick-remove-" + key,
                () => removeEntry(book, document.querySelector(`#books .entry-card[data-key="${key}"]`)), FOOT_ICONS.remove()),
            footButton(TEXT.books.done, "pick-done-" + key, () => closePopover(true), FOOT_ICONS.done()))
    ];
}

// A level for `ns` on an entry (0 takes it off). It replaces a conflicting enchantment
// on the same entry. Only when a new, empty book gets its first enchantment does it
// become one more copy of an identical entry: changing an entry later never makes it
// disappear into another.
function setEntryLevel(book, ns, level) {
    if (level) {
        const was_empty = Object.keys(book.enchantments).length === 0;
        for (const other of Object.keys(book.enchantments)) if (clashes(other, ns)) delete book.enchantments[other];
        book.enchantments[ns] = level;
        const twin = was_empty ? logic.twinOf(state.books, book) : null;
        if (twin) {
            twin.copies = clampCopies((twin.copies || 1) + (book.copies || 1));
            dropBook(book);
            entry_popover = null;
        }
    } else {
        delete book.enchantments[ns];
    }
    commit();
}

// Closes the popover; `refocus` puts the focus back on the button that opened it. A book
// left with no enchantments (Add book, then nothing picked) is a plain book that does
// nothing on the anvil, so it goes.
function closePopover(refocus) {
    const toggle = entry_popover && entry_popover.toggle;
    const book = entry_popover && state.books.find(other => other.id === entry_popover.id);
    entry_popover = null;
    if (book && isPlainBook(book)) {
        dropBook(book);
        commit();
        const add = refocus && document.querySelector('#books [data-focus="add-book"]');
        if (add) add.focus({ preventScroll: true });
        return;
    }
    renderBooks();
    const again = refocus && toggle && document.querySelector(`#books [data-focus="${CSS.escape(toggle)}"]`);
    if (again) again.focus({ preventScroll: true });
}

function isPlainBook(book) {
    return book.type === "book" && Object.keys(book.enchantments).length === 0;
}

// The popover closes on a click outside it (and the buttons that open one) or on Escape.
export function setupEntryPopover() {
    closeOnOutside({
        open: () => entry_popover,
        inside: ".entry-popover, .popover-toggle",
        close: () => closePopover(false),
        escape: () => closePopover(true)
    });
    // While a line is dragged by touch, the page must not scroll under it.
    document.addEventListener("touchmove", event => { if (dragActive()) event.preventDefault(); }, { passive: false });
}

// The amber "!" in the place of the section's number when chosen enchantments can't be reached; hovering, focusing or tapping it
// opens the fixes.
function renderBooksAlert(check) {
    const box = $("#books-alert");
    if (!check.short.length) {
        open_tips.delete("books-alert-tip");
        box.replaceChildren();
        return;
    }
    // First the way out that fixes everything at once (let Automatic make the books), then one fix per enchantment.
    const details = [h("div", { class: "fix" },
        h("div", { class: "fix-title" }, TEXT.books.automatic),
        h("button", { type: "button", class: "fix-option", onclick: useAutomatic },
            h("span", { class: "fix-action" }, TEXT.books.alert_auto),
            h("span", { class: "fix-replaces" }, TEXT.books.alert_auto_note))), ...check.short.map(fixSuggestion)];
    // The button is the section's amber "!" badge itself (CSS hides the plain badge meanwhile); its label says how many fall short.
    box.replaceChildren(infoTip("books-alert-tip", TEXT.books.alert,
        TEXT.books.alert_label({ count: check.short.length }), details, "alert"));
}

// One chosen enchantment the list can't reach, and the fix: a single book at the chosen
// level, replacing the lower books of it that are then unnecessary. The button says what
// it replaces before it is clicked.
function fixSuggestion({ ns, wanted, best }) {
    const adding = logic.addBook(state, ns, wanted);
    const replaced = adding.removed.map(book => {
        const name = logic.displayName(ns, book.enchantments[ns]);
        const entry = book.type === "item" ? TEXT.books.replaced_item({ item: logic.itemName(state.item), enchantment: name }) : name;
        return book.copies > 1 ? TEXT.books.copies_of({ count: book.copies, name: entry }) : entry;
    }).concat(adding.dropped.map(other => logic.displayName(other.ns, other.level)));
    const fix = h("button", {
        type: "button", class: "fix-option",
        onclick: event => {
            // The list redraws, so this click would look like one outside the bubble.
            event.stopPropagation();
            // Stay open for the remaining warnings, also when it was opened by hovering:
            // the redrawn bubble is new, so hover alone would not keep it up. It closes
            // by itself once nothing is short (renderBooksAlert forgets it then).
            open_tips.add("books-alert-tip");
            applyFix(ns, wanted);
        }
    },
        h("span", { class: "fix-action" }, TEXT.books.fix_new_book({ name: logic.displayName(ns, wanted) })),
        replaced.length ? h("span", { class: "fix-replaces" }, TEXT.books.fix_replaces({ names: replaced })) : null
    );
    return h("div", { class: "fix" },
        h("div", { class: "fix-title" }, logic.displayName(ns, wanted),
            h("span", { class: "fix-best" }, best ? TEXT.books.fix_best({ level: roman(best) }) : TEXT.wanted.not_on_books)),
        fix
    );
}

// Moves custom entry `from` to position `to`. The order is only for the user: the
// search tries every order anyway.
function moveEntry(from, to) {
    state.books = movePriority(state.books, from, to - from);
    commit();
}

// The grip for reordering an entry: drag it (mouse or touch), or focus it and use the
// up/down arrow keys. Only the grip takes over touch, so the page still scrolls by
// swiping on the rest of the entry.
// Reordering the entries by their grip, as a phone's browser moves its tabs (Ranking.js liftReorder): the card lifts, its place stays as a
// blank space and the others slide aside; the order is saved once, on release (moveEntry).
function liftToReorder(event, card, from_index) {
    liftReorder(event, card, from_index, {
        matches: ".entry-card[data-key]",
        onDrop: to => (to !== from_index ? moveEntry(from_index, to) : renderBooks()),
        onCancel: renderBooks
    });
}

function entryHandle(index, count) {
    return h("button", {
        type: "button",
        class: "drag-handle",
        "aria-label": TEXT.books.reorder_label({ number: index + 1 }),
        title: TEXT.books.reorder_help,
        onpointerdown: event => liftToReorder(event, event.currentTarget.closest(".entry-card"), index),
        onkeydown: event => {
            const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
            const to = index + offset;
            if (!offset || to < 0 || to >= count) return;
            event.preventDefault();
            moveEntry(index, to);
            // The list was redrawn: keep the keyboard on the entry that moved.
            const handles = document.querySelectorAll("#books .drag-handle");
            if (handles[to]) handles[to].focus();
        }
    }, ICON.grip());
}
