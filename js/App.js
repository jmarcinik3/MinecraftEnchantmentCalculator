// The page: state changes, rendering, collapsing sections, language, saved setups, theme, and start-up.
import { clampStepLimit, cleanName, createLogic, editionMetadata, EDITIONS, linkMods, modNames, modsInEffect, sameLevels, withMods, MOD_IDS, MOD_LABELS, enchantmentList } from "./Logic.js";
import { DEFAULT_LANGUAGE, LANGUAGES, RTL_LANGUAGES, TEXT, loadLanguage, localeOf } from "./Text.js";
import { setupLanguagePicker } from "./Languages.js";
import { language, logic, meta, mod_data, nextBookId, setConflictsToggled, setWantedReshaped, setItemMenuOpen, setLanguage, setLogic, setMeta, setModData, state } from "./Store.js";
import { $, closeDetails, closeOnOutside, copyText, showToast, GLINT_STORAGE_KEY, MOTION_STORAGE_KEY, h, icon, keepGlintsInStep, mcMark, motionOk, readStorage, scrollToView, stickyTop, syncGearIcons, writeStorage } from "./Dom.js";
import { slideSection } from "./Motion.js";
import { renderItem, renderPresetsMenu, renderWanted, setupConflictTips, setupItemDock, setupItemMenu } from "./Wanted.js";
import { focusPicker, openPicker, renderBooks, setupEntryPopover, markFresh } from "./Books.js";
import { renderMetrics, setupOrderPanel } from "./Ranking.js";
import { renderSettings, resultNode, setupOptionsMenu, syncRename } from "./Options.js";
import { renderResults, undoToast } from "./Results.js";
import { resetWorkers, runCalculation, scheduleCalculation, startWorker } from "./Calc.js";
import { currentLink, linkText, loadFromUrl, readLink, readSetup, saveToUrl, useLink } from "./Link.js";
import { setupInfoTip } from "./Tips.js";
import { GRAPH_LABELS_STORAGE_KEY } from "./Graph.js";

const META_URL = "json/metadata.json";
const MODS_URL = "json/mods/";
const MODS_VERSION = ""; // deploy sets it to "?v=<commit>" (like Text.js TEXT_VERSION)
const SAVED_STORAGE_KEY = "enchantment-calculator-saved";
const LANGUAGE_STORAGE_KEY = "enchantment-calculator-language";
const COLLAPSED_STORAGE_KEY = "enchantment-calculator-collapsed";
const THEME_STORAGE_KEY = "enchantment-calculator-theme"; // also read by index.html before the page draws
const MAX_SETUP_NAME = 100;

export function commit() {
    saveToUrl();
    render();
    scheduleCalculation();
}

// The "Try an example" button: a helmet with every enchantment it takes. The button is
// under the long item grid, so on a phone the page would be left halfway down the
// enchantment list: bring section 1's top back into view.
export function tryExample() {
    state.item = "boots";
    sanitizeAll();
    // Boots with Depth Strider (not Frost Walker, its rival) and the rest at max level.
    const wanted = logic.maxAll(state.item, {}, state.allow_incompatible);
    if (!state.allow_incompatible) delete wanted.frost_walker;
    state.wanted = { ...wanted, depth_strider: 3 };
    commit();
    const section = document.querySelector('[data-section="wanted"]');
    if (section.getBoundingClientRect().top < 0) scrollToView(section, "start");
}

// Switching item drops the enchantments the new one can't take.
export function selectItem(item) {
    // (The grid it was picked from goes; the focus goes on to what comes next, Section 1's search box (else the item's slot), not to the page's top.)
    const from_grid = document.activeElement?.closest?.(".item-button");
    setItemMenuOpen(false);
    if (state.item === item) renderItem();
    else {
        state.item = item;
        sanitizeAll();
        commit();
    }
    if (from_grid && !from_grid.isConnected) (document.querySelector("#wanted .wanted-search") || document.querySelector("#item .item-menu-button"))?.focus({ preventScroll: true });
}

// Re-checks every chosen enchantment against the current item and conflict setting.
function sanitizeAll() {
    state.wanted = logic.sanitizeEnchantments(state.wanted, state.item, state.allow_incompatible);
    state.books = logic.sanitizeBooks(state.books, state.item, state.allow_incompatible);
}

// Whether two enchantments may not go together under the current setting.
export function clashes(a, b) {
    return !state.allow_incompatible && logic.conflicts(a, b);
}

// Turning conflicts back off drops the later of each conflicting pair.
export function setAllowIncompatible(allowed) {
    state.allow_incompatible = allowed;
    setConflictsToggled(true);
    sanitizeAll();
    commit();
}

// Each edition offers different enchantments (Bedrock has no Sweeping Edge), so the helpers
// are rebuilt for it; callers then drop anything it does not have. Mods are Java only, and only the
// ones in `mods` are offered. Every mod loaded so far stays known, though (its enchantments take no
// item, so they are never offered): a result still on screen may name an enchantment of a mod just
// turned off or of Bedrock, and its names must still be there until the next search replaces it.
// Their names come from their own data files.
export function useEdition(edition, mods = state.mods) {
    setLogic(logicFor(edition, mods));
}

// The helpers for an edition and set of mods, without switching to them (a link or saved setup is read with its own).
export function logicFor(edition, mods = state.mods) {
    const offered = new Set(modsInEffect(edition, mods));
    const active = Object.values(mod_data).map(mod => offered.has(mod.id) ? mod : {
        ...mod,
        enchantments: Object.fromEntries(Object.entries(mod.enchantments).map(([ns, data]) => [ns, { ...data, items: [] }]))
    });
    const mod_text = modNames(active, language);
    const names = {
        ...TEXT.names,
        enchantments: { ...TEXT.names.enchantments, ...mod_text.enchantments },
        descriptions: { ...TEXT.names.descriptions, ...mod_text.descriptions }
    };
    return createLogic(editionMetadata(withMods(meta, active), edition), names);
}

// Loads the data file of each mod in `ids` not loaded yet. Resolves to the ids that are available.
async function loadMods(ids) {
    await Promise.all(ids.filter(id => !mod_data[id]).map(async id => {
        try {
            const response = await fetch(MODS_URL + id + ".json" + MODS_VERSION);
            if (!response.ok) throw new Error(response.status + " " + response.statusText);
            setModData(id, await response.json());
        } catch (error) {
            console.warn("Could not load mod " + id, error);
        }
    }));
    return ids.filter(id => mod_data[id]);
}

// The enabled mods changed: rebuild the helpers and the workers, and drop what is no longer offered.
export function applyMods() {
    useEdition(state.edition);
    if (state.item) sanitizeAll();
    resetWorkers();
}

// Turns one mod on or off. Its data loads first, so a failed load leaves things as they were (and says so). While the file is on its
// way the switch shows on and takes no clicks (`mod_pending`), so a second click can't ask for the opposite of what then happens.
export const mod_pending = new Set();
export async function setMod(id, on) {
    if (mod_pending.has(id)) return;
    if (on && !mod_data[id]) {
        mod_pending.add(id);
        renderSettings();
        const loaded = (await loadMods([id])).length > 0;
        mod_pending.delete(id);
        if (!loaded) {
            renderSettings();
            showToast(TEXT.page.mods_failed({ mods: [MOD_LABELS[id] || id] }));
            return;
        }
    }
    state.mods = MOD_IDS.filter(other => (other === id ? on : state.mods.includes(other)));
    setWantedReshaped(true);
    applyMods();
    commit();
}

// The name as typed, when a switch to Bedrock (30 characters) cut it: switching back to
// Java gives the whole name again, unless it was changed in between.
let uncut_name = null;

export function setEdition(edition) {
    if (state.edition === edition) return;
    const typed = uncut_name != null && cleanName(uncut_name, state.edition) === state.rename_to ? uncut_name : state.rename_to;
    state.edition = edition;
    state.rename_to = cleanName(typed, edition); // Bedrock names are shorter
    uncut_name = state.rename_to === typed ? null : typed;
    syncRename();
    useEdition(edition);
    if (state.item) sanitizeAll();
    commit();
}

export function setWanted(ns, level) {
    if (level) {
        for (const other of Object.keys(state.wanted)) {
            if (clashes(other, ns)) delete state.wanted[other];
        }
        state.wanted[ns] = level;
    } else {
        delete state.wanted[ns];
    }
    commit();
}

export function customizeBooks() {
    state.books = logic.currentBooks(state).map(book => ({
        id: nextBookId(),
        type: book.type,
        enchantments: { ...book.enchantments },
        prior_work: 0,
        copies: 1
    }));
    state.auto_books = false;
    commit();
}

// `type` is "book" or "item" (another copy of the item being enchanted).
// A new book opens its enchantment picker straight away (it needs some to be of use).
export function addBook(type) {
    const book = { id: nextBookId(), type: type, enchantments: {}, prior_work: 0, copies: 1 };
    state.books.push(book);
    if (type === "book") openPicker(book);
    markFresh(book);
    commit();
    if (type === "book") focusPicker(null, false); // (Books.js revealEntry scrolls to it, once the grid has eased open)
}

// ---------- Rendering ----------

function render() {
    const scroll = scrollY; // redrawn sections are emptied first, which can pull the page up
    renderSummaries();
    renderLanguage();
    renderFeedback();
    renderItem();
    renderWanted();
    renderPresetsMenu();
    renderBooks(scroll);
    renderSettings();
    renderResults();
    renderBadges();
    if (scrollY !== scroll) scrollTo(scrollX, scroll);
}

// ---------- Collapsing sections ----------
// All three sections close from their heading (the arrow, or anywhere on the heading but its
// badge), so the results are easier to reach once things are set. Closed sections are
// remembered in this browser, and their heading says what is chosen inside.

// Only a list of section names counts (anything else stored there is ignored).
const stored_collapsed = readStorage(COLLAPSED_STORAGE_KEY, []);
let collapsed = new Set(Array.isArray(stored_collapsed) ? stored_collapsed.filter(section => typeof section === "string") : []);

function setCollapsed(section, closed) {
    closed ? collapsed.add(section) : collapsed.delete(section);
    writeStorage(COLLAPSED_STORAGE_KEY, [...collapsed]);
    const card = document.querySelector(`.card.collapsible[data-section="${section}"]`);
    // The results column (900px+) sticks by its bottom once it is taller than the window: opened at the page's foot, it grew upward and took
    // the heading just clicked off the window's top. It is pinned where it is instead, while the page glides to where the column sits there
    // by itself (pinColumn).
    const column = !closed && card.closest(".results-column");
    const sticky = column && getComputedStyle(column).position === "sticky";
    const column_top = sticky ? column.getBoundingClientRect().top : 0;
    slideSection(card, closed, () => applyCollapsed(card));
    if (sticky) {
        const body = card.querySelector(":scope > .section-body");
        const grown = column.getBoundingClientRect().height - body.getBoundingClientRect().height + body.scrollHeight; // (its height once open)
        if (column_top + grown > innerHeight - COLUMN_GAP_PX) pinColumn(column_top);
    }
}

// Holds the results column's top at `top` (its sticky top) while the page scrolls up to where its place in the page puts it there (the inputs
// column beside it starts at the same height), then lets go: the column stays still, only the page beside it moves. The item bar's flow height
// changes with the scroll, so the goal is read again each frame. A wheel, touch, key or press ends it where it is.
const PIN_SHARE = 0.25, PIN_MAX_PX = 60, PIN_CAP_MS = 1500; // (a share of the way a frame, never more than PIN_MAX_PX)
let column_pin = null, unpin = null;
function pinColumn(top) {
    unpin?.();
    column_pin = top;
    placeResultsColumn();
    const start = performance.now();
    let id = 0;
    const stop = () => {
        cancelAnimationFrame(id);
        for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) removeEventListener(type, stop, true);
        unpin = null;
        column_pin = null;
        placeResultsColumn();
    };
    unpin = stop;
    for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(type, stop, { capture: true, passive: true });
    const tick = () => {
        const goal = Math.max(0, document.querySelector(".inputs").getBoundingClientRect().top + scrollY - top);
        const left = goal - scrollY;
        if (Math.abs(left) < 1 || performance.now() - start > PIN_CAP_MS) return stop();
        const before = scrollY;
        scrollBy(0, motionOk() ? (Math.abs(left) < 2 ? left : Math.sign(left) * Math.min(PIN_MAX_PX, Math.abs(left) * PIN_SHARE)) : left);
        if (Math.abs(scrollY - before) < 0.5) return stop(); // (the page's top or foot: nothing more to give)
        id = requestAnimationFrame(tick);
    };
    tick();
}

// Opens a closed section at once (no slide, so what is scrolled to next is where it will stay): the Item bar's Steps button opens Anvil uses first.
export function openSection(section) {
    if (!collapsed.has(section)) return;
    collapsed.delete(section);
    writeStorage(COLLAPSED_STORAGE_KEY, [...collapsed]);
    applyCollapsed();
}

// `only`: the one card a slide opens or closes. Otherwise every card, but one still sliding keeps its state until its slide ends (opening
// another section, or a language switch, snapped it shut mid-slide); its labels are still redrawn.
function applyCollapsed(only = null) {
    for (const card of only ? [only] : document.querySelectorAll(".card.collapsible")) {
        const section = card.dataset.section;
        const closed = collapsed.has(section);
        const sliding = !only && card.finishSlide;
        if (!sliding) card.classList.toggle("collapsed", closed);
        const button = card.querySelector(".collapse-toggle");
        const title = card.querySelector(".section-title").textContent;
        button.setAttribute("aria-expanded", String(!closed));
        button.setAttribute("aria-label", closed ? TEXT.page.expand_label({ section: title }) : TEXT.page.collapse_label({ section: title }));
        button.title = button.getAttribute("aria-label");
        if (!sliding) card.querySelector(".section-body").hidden = closed;
    }
}

function setupCollapsing() {
    for (const card of document.querySelectorAll(".card.collapsible")) {
        const toggle = () => setCollapsed(card.dataset.section, !collapsed.has(card.dataset.section));
        card.querySelector("h2").addEventListener("click", event => {
            if (event.target.closest(".info-tip")) return; // the badge and ? have their own bubbles
            toggle();
        });
    }
    applyCollapsed();
}

// What each section holds, shown in its heading while it is closed.
function renderSummaries() {
    const chosen = enchantmentList(state.wanted);
    const entries = state.books.reduce((total, book) => total + (book.copies || 1), 0);
    $("#wanted-summary").textContent = state.item
        ? TEXT.page.summary_item({ item: logic.itemName(state.item), count: chosen.length })
        : TEXT.page.summary_none;
    $("#books-summary").textContent = state.auto_books ? TEXT.page.summary_automatic : TEXT.page.summary_entries({ count: entries });
}

// Section 4's Ranked by card (above the steps, shown once there is an order; its levels and the anvil's wear are by Set level, Results.js orderCost).
export function renderStepsSummary() {
    const node = resultNode();
    const uses = node ? logic.collectSteps(node).length : 0;
    $("#steps-summary").textContent = node ? TEXT.page.summary_steps({ count: uses }) : TEXT.ranking.no_value;
    $("#order").hidden = !node;
    renderBadges();
}

// Each section heading's number badge says its stage's state (replacing the header's old stepper): a check once done (an item is picked, an enchantment
// chosen, books exist (Automatic counts), an order found), amber "!" while Books has a problem (its alert badge shows), and, for Anvil uses, a spinner
// while a search is pending or running (CSS on <html data-search>). The state is also a visually hidden word in the heading's accessible name.
function renderBadges() {
    const books_problem = $("#books-alert").childElementCount > 0;
    const stages = [
        // (An item with no enchantment chosen is a problem too: there is nothing to calculate yet.)
        { section: "wanted", number: state.item ? "2" : "1", done: state.item && Object.keys(state.wanted).length > 0, problem: Boolean(state.item) && Object.keys(state.wanted).length === 0 },
        { section: "books", number: "3", done: Boolean(state.item) && (state.auto_books || state.books.length > 0), problem: books_problem },
        { section: "steps", number: "4", done: Boolean(resultNode()) }
    ];
    for (const stage of stages) {
        const heading = document.querySelector(`[data-section="${stage.section}"] h2`);
        const badge = heading.querySelector(".step-badge");
        const word = stage.problem ? TEXT.page.badge_problem : stage.done ? TEXT.page.badge_done : "";
        badge.classList.toggle("done", Boolean(stage.done) && !stage.problem);
        badge.classList.toggle("warn", Boolean(stage.problem));
        if (stage.problem) badge.replaceChildren(mcMark("bang"));
        else if (stage.done) badge.replaceChildren(mcMark("check"));
        else badge.textContent = stage.number;
        const label = heading.querySelector(".badge-state");
        label.textContent = word;
        heading.setAttribute("aria-labelledby", heading.querySelector(".section-title").id + (word ? " " + label.id : ""));
    }
}

// ---------- Language ----------

let renderLanguagePicker = null;
// The feedback dialog (Feedback.js, about 9 KB) loads on the button's first click, as the Tour does; until then only the button's own
// label is drawn here. Once loaded, its labels follow the language.
let renderFeedbackLabels = null;
let feedback_loading = null;
let feedback_module = null;

// Opens the feedback form, loading it first if needed (Settings' "Send feedback").
export function openFeedbackForm() {
    if (feedback_module) { feedback_module.openFeedback("suggestion"); return; }
    feedback_loading ||= import("./Feedback.js").then(feedback => {
        feedback_module = feedback;
        renderFeedbackLabels = feedback.setupFeedback();
        renderFeedbackLabels();
        feedback.openFeedback("suggestion");
    }).catch(() => { feedback_loading = null; }); // (a load that failed, offline say, is tried again on the next click)
}
// (The form opens from Settings; once loaded its labels follow the language.)
function renderFeedback() {
    if (renderFeedbackLabels) renderFeedbackLabels();
}

function renderLanguage() {
    // The picker (Languages.js) is built once; later calls redraw its labels in the page's language.
    renderLanguagePicker ||= setupLanguagePicker($("#language"), {
        suggested: suggestedLanguages, current: () => language, choose: code => switchLanguage(code)
    });
    renderLanguagePicker();
}

// Listed first in the picker: the browser's languages (each as its exact locale, else the first of its language), English, Spanish and the one in use.
function suggestedLanguages() {
    const browser = (navigator.languages?.length ? navigator.languages : [navigator.language || "en"]).map(tag => {
        const code = tag.toLowerCase().replace("-", "_");
        return Object.hasOwn(LANGUAGES, code) ? code : Object.keys(LANGUAGES).find(other => other.split("_")[0] === code.split("_")[0]);
    });
    return [...browser, DEFAULT_LANGUAGE, "es_es", language].filter(Boolean);
}

// The saved choice, else the browser's language if there is text for it, else English.
function startingLanguage() {
    const saved = readStorage(LANGUAGE_STORAGE_KEY, null);
    if (typeof saved === "string" && Object.hasOwn(LANGUAGES, saved)) return saved;
    // The browser's exact locale (es-MX -> es_mx) if there is text for it, else the first of its language (es -> es_es), else English.
    const browser = (navigator.language || "en").toLowerCase().replace("-", "_");
    if (Object.hasOwn(LANGUAGES, browser)) return browser;
    return Object.keys(LANGUAGES).find(code => code.split("_")[0] === browser.split("_")[0]) || DEFAULT_LANGUAGE;
}

// Loads a language's text (json/text/<code>.json), falling back to English if it
// can't be loaded. Throws only when English can't be loaded either.
// Loads a language (English if it fails); returns whether the one asked for is the one shown.
async function applyLanguage(code) {
    let ok = true;
    try {
        setLanguage(await loadLanguage(code));
    } catch (error) {
        console.warn(error);
        ok = false;
        setLanguage(await loadLanguage(DEFAULT_LANGUAGE));
    }
    document.documentElement.lang = localeOf(language);
    document.documentElement.dir = RTL_LANGUAGES.has(language) ? "rtl" : "ltr";
    fillPageText();
    applyCollapsed(); // the toggles' labels
    return ok && language === code;
}

// A language chosen in the picker. Kept for later visits only once its file has loaded: one that failed (offline, never saved)
// shows English this time and says so, and the choice stays as it was.
async function switchLanguage(code) {
    const loaded = await applyLanguage(code);
    if (loaded) writeStorage(LANGUAGE_STORAGE_KEY, language);
    else showToast(TEXT.page.language_failed({ name: LANGUAGES[code] || code }));
    useEdition(state.edition); // item and enchantment names
    renderMetrics(true);
    render();
}

// ---------- Saved setups ----------
// Setups saved in this browser under a name, from the item card's presets row (+ Save; Wanted.js presetChips) and listed there and on the first
// screen. Each is a share link's text; loading one sets its item, enchantments and the game rules they need (edition, mods, Allow conflicts), and the item
// card says which rules changed (`setupFit`, `applySetup`).

export function readSaved() {
    const stored = readStorage(SAVED_STORAGE_KEY, null);
    const list = stored === null ? starterPresets() : stored;
    return Array.isArray(list) ? list.filter(setup => setup && typeof setup.name === "string" && typeof setup.link === "string") : [];
}

// The presets a new visitor starts with, saved once (the first time the list is read with nothing stored), so they can be renamed over or removed like any
// other and never come back: one "God" per item, every enchantment it takes at its highest level (Logic `maxAll`, the game's own only, no curses), with
// the game's own rules (Java, the level limit 39, no conflicts, no mods) and Automatic books. An item that takes nothing that way gets none.
const STARTER_NAME = "God";
function starterPresets() {
    if (!logic || !meta) return [];
    const base = { ...state, wanted: {}, auto_books: true, books: [], edition: "java", max_step: 39, no_step_limit: false, allow_incompatible: false, mods: [], rename: false, rename_to: "" };
    const java = createLogic(editionMetadata(meta, "java"), TEXT.names); // (the game's own Java helpers, whatever the page shows now)
    const list = [];
    for (const item of java.enchantableItems()) {
        const wanted = java.maxAll(item, {}, false);
        if (!Object.keys(wanted).length) continue;
        list.push({ name: STARTER_NAME, item, link: logic.serialize({ ...base, item, wanted }) });
    }
    writeStorage(SAVED_STORAGE_KEY, list);
    return list;
}

// "Boots: Protection IV, Mending" for the current setup.
export function defaultSetupName() {
    if (!state.item) return "";
    const chosen = logic.summary(enchantmentList(state.wanted));
    return [...(logic.itemName(state.item) + (chosen ? ": " + chosen : ""))].slice(0, MAX_SETUP_NAME).join("");
}
export { MAX_SETUP_NAME };

// A name is one item's: two setups may share a name if they are for different items, but one item's names are all different (ignoring case).
const setupNameTaken = (name, item) => readSaved().some(setup => setup.item === item && setup.name.toLowerCase() === name.toLowerCase());

// The saved setup that already holds what the page shows (the same item, enchantments and the game rules a preset sets: edition, mods, Allow
// conflicts), or null.
function sameSavedSetup() {
    if (!state.item) return null;
    const mods = new Set(modsInEffect(state.edition, state.mods));
    return readSaved().find(setup => {
        if (setup.item !== state.item) return false;
        const saved = readSetup(setup.link);
        return saved && saved.edition === state.edition && saved.allow_incompatible === Boolean(state.allow_incompatible)
            && [...neededMods(saved)].every(id => mods.has(id)) && sameLevels(saved.wanted, state.wanted);
    }) || null;
}

// Saves the current setup under a name, the newest first. Refused when this item already has a setup by that name ({ error: "name" }) or when one
// already holds the same setup ({ error: "exists", name: its name }); else { ok: true }.
export function saveSetup(name) {
    if (!state.item || !name) return { error: "name" };
    if (setupNameTaken(name, state.item)) return { error: "name" };
    const twin = sameSavedSetup();
    if (twin) return { error: "exists", name: twin.name };
    const list = readSaved();
    list.unshift({ name, item: state.item, link: logic.serialize(state) });
    writeStorage(SAVED_STORAGE_KEY, list);
    return { ok: true };
}

// Removing asks nothing first. A setup is its name and item together.
export function deleteSetup(name, item) {
    writeStorage(SAVED_STORAGE_KEY, readSaved().filter(setup => !(setup.name === name && setup.item === item)));
}

// The mods named by any saved setup: their files load (not switch on) so their enchantments can be named when a setup is shown or loaded
// while the mod is off. Resolves to whether any file was new.
export async function loadSavedMods() {
    const ids = [...new Set(readSaved().flatMap(setup => linkMods(setup.link)))].filter(id => !mod_data[id]);
    if (!ids.length) return false;
    await loadMods(ids);
    return true;
}

// What loading a saved setup would do: its item and enchantments, and the game rules it would change (edition, mods, Allow conflicts; its books
// and level limit are not taken), as "Edition: Bedrock" lines. Null if it can't be read; `usable` is false when its item isn't offered at all.
export function setupFit(setup) {
    const saved = readSetup(setup.link);
    if (!saved) return null;
    const changes = [];
    const rule = (name, value) => TEXT.wanted.rule_set({ rule: name, value });
    const onOff = on => (on ? TEXT.ranking.switch_on : TEXT.ranking.switch_off);
    if (saved.edition !== state.edition) changes.push(rule(TEXT.ranking.edition, TEXT.page.editions[saved.edition].label));
    // Mods change only when the setup needs one: a mod is turned on if one of its enchantments is chosen in the setup and it is off now. No mod is
    // turned off, and one the setup saved but chooses nothing from stays as it is.
    const now = new Set(state.mods || []);
    const needed = neededMods(saved);
    for (const id of MOD_IDS) if (needed.has(id) && !now.has(id)) changes.push(rule(mod_data[id] ? mod_data[id].label : id, onOff(true)));
    if (saved.allow_incompatible !== Boolean(state.allow_incompatible)) changes.push(rule(TEXT.ranking.allow_conflicts, onOff(saved.allow_incompatible)));
    return { item: saved.item, wanted: saved.wanted, changes, needed_mods: [...needed], usable: logic.enchantableItems().includes(saved.item) };
}

// The mods a read setup (Link.js readSetup) needs on: those of its chosen enchantments (none in Bedrock, which has no mods).
// (An enchantment's `mod` is its mod's label, so the ids are the mods whose label is among them.)
const neededMods = saved => {
    const labels = new Set(saved.edition === "java" ? Object.values(saved.mods) : []);
    return new Set(MOD_IDS.filter(id => labels.has(MOD_LABELS[id]) || labels.has(mod_data[id]?.label)));
};

// Loads a saved setup: its item, enchantments, edition, mods and Allow conflicts (the books are kept, and checked against the new item and rules; the level
// limit and the ranking stay). Its mods' files load first. Resolves to the fit (Wanted.js says which rules changed), or null if it can't load.
export async function applySetup(setup) {
    const fit = setupFit(setup);
    if (!fit || !fit.usable) return null;
    const seq = ++link_seq;
    const loaded_mods = await loadMods(linkMods(setup.link));
    if (seq !== link_seq) return null; // another link or setup was opened while its mods loaded: that one wins
    const loaded = readLink(setup.link);
    if (!loaded) return null;
    setItemMenuOpen(false);
    state.edition = loaded.edition;
    state.rename_to = cleanName(state.rename_to, state.edition);
    syncRename();
    // The mods stay as they are, plus the ones the setup's enchantments need.
    state.mods = MOD_IDS.filter(id => (state.mods || []).includes(id) || (fit.needed_mods.includes(id) && loaded_mods.includes(id)));
    state.allow_incompatible = loaded.allow_incompatible;
    state.item = loaded.item;
    state.wanted = loaded.wanted;
    applyMods(); // (the helpers for the edition and mods, the workers, and the books checked against them)
    commit();
    return fit;
}

// Puts a link's setup on screen in place of the current one (a saved setup, or a link pasted
// into the address bar of the open page): its mods load first, and the workers restart with
// their data. Resolves to whether the link could be read.
async function openLink(link) {
    const seq = ++link_seq;
    const wanted_mods = linkMods(link);
    const loaded_mods = await loadMods(wanted_mods);
    if (seq !== link_seq) return false; // a later link (or saved setup) was opened meanwhile: the last one asked for wins
    const loaded = readLink(link);
    if (!loaded) return false;
    keepLoadedMods(loaded, loaded_mods, link);
    useLink(loaded);
    applyMods();
    commit();
    return true;
}

// Opening links and saved setups waits for their mods' files: each takes a number, and only the newest one goes on screen.
let link_seq = 0;

// A link names mods whose files didn't load (offline, a failed request): it opens without them, and says so, with Retry
// (before an edit rewrites the address without their enchantments).
function keepLoadedMods(loaded, loaded_mods, link) {
    const missing = loaded.mods.filter(id => !loaded_mods.includes(id));
    if (!missing.length) return;
    loaded.mods = loaded.mods.filter(id => loaded_mods.includes(id));
    showToast(TEXT.page.mods_failed({ mods: missing.map(id => MOD_LABELS[id] || id) }), { label: TEXT.page.retry, run: () => openLink(link) }, 8000);
}

// A different link pasted into the address bar of the open page (the page itself only ever
// replaces the address, which fires no hashchange, but the check keeps it from reloading its own).
function setupHashChange() {
    addEventListener("hashchange", () => {
        const hash = location.hash.slice(1);
        if (!meta || (state.item && hash === linkText())) return;
        // Back to the bare address (the page before a pasted link) with a setup still on screen: put its link back, so the
        // address, Copy link and a reload all keep what is shown.
        if (!hash) { if (state.item) saveToUrl(); return; }
        openLink(hash);
    });
}

// A <details> menu (Settings, Share) closes on a click outside it or on Escape.
export function setupMenuClosing(menu) {
    closeOnOutside({
        open: () => menu.open,
        // The path, not contains(): a click on a button the menu then redraws is still inside.
        inside: event => event.composedPath().includes(menu),
        close: () => { menu.open = false; },
        escape: () => closeDetails(menu)
    });
}

// ---------- Header controls (edition, theme, reset, copy link) ----------

// Light or dark: follows the system until the sun/moon button picks one, which is then
// remembered here (index.html applies it before the page draws, so there is no flash).
// The button shows the theme it switches to: a moon in light mode, a sun in dark mode.
export function currentTheme() {
    return document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

// The theme is chosen in Settings > Display (Options.js themeControl): Light | Dark, kept in this browser.
export function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    writeStorage(THEME_STORAGE_KEY, theme);
    syncGearIcons();
    renderSettings();
}

function setupTheme() {
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { syncGearIcons(); renderSettings(); });
}

// "Start over" (the Item card's button, and the restart icon on its sticky bar): clears the setup,
// the ticks and every setting kept in this browser (view, collapsed sections, level, theme) so the
// first screen comes back, with its explainer and example. Saved setups and the language stay.
// Start over keeps what the Settings menu holds and the Dark/Light theme: the Display switches and the theme (kept in this browser) stay in storage, and
// the game rules (edition, level limit, conflicts, mods), which live in the link the reload drops, cross it in this tab's session storage (`keptRules`,
// read once by `init`).
const KEPT_SETTINGS = new Set([MOTION_STORAGE_KEY, GLINT_STORAGE_KEY, THEME_STORAGE_KEY, GRAPH_LABELS_STORAGE_KEY]);
const KEPT_RULES_KEY = "enchantment-calculator-kept-rules";
const RESET_UNDO_KEY = "enchantment-calculator-reset-undo"; // (sessionStorage: what Start over cleared, read once after its reload)
export function resetEverything() {
    const removed = {};
    try {
        for (const key of Object.keys(localStorage)) {
            if (key.startsWith("enchantment-calculator-") && key !== SAVED_STORAGE_KEY && key !== LANGUAGE_STORAGE_KEY && !KEPT_SETTINGS.has(key)) {
                removed[key] = localStorage.getItem(key);
                localStorage.removeItem(key);
            }
        }
    } catch {
        // No storage: nothing was kept.
    }
    // What it cleared, and the link, for the Undo the page offers once it has reloaded (offerResetUndo), and the game rules, kept across the
    // reload (without session storage, no Undo and the game's own rules).
    saveSession(RESET_UNDO_KEY, { hash: location.hash, storage: removed });
    const { edition, max_step, no_step_limit, allow_incompatible, mods } = state;
    saveSession(KEPT_RULES_KEY, { edition, max_step, no_step_limit, allow_incompatible, mods });
    history.replaceState(null, "", location.pathname + location.search);
    location.reload();
}

function setupCopyLink() {
    const button = $("#copy-link");
    button.addEventListener("click", () => copyText(button.querySelector(".copy-label"), currentLink(), TEXT.page.copy_link, button));
}

// After Start over's reload: a toast with Undo, which puts back what it cleared and the link, and reloads into them. Read once.
function offerResetUndo() {
    const saved = takeSession(RESET_UNDO_KEY);
    if (!saved) return;
    undoToast(TEXT.page.reset_done, () => {
        try {
            for (const [key, value] of Object.entries(saved.storage || {})) localStorage.setItem(key, value);
        } catch {
            // No storage: only the link comes back.
        }
        history.replaceState(null, "", location.pathname + location.search + (saved.hash || ""));
        location.reload();
    });
}

// The game rules Start over kept (or null), read once: a later reload starts from the game's own again.
function keptRules() {
    const kept = takeSession(KEPT_RULES_KEY);
    if (!kept || typeof kept !== "object") return null;
    return {
        edition: EDITIONS.includes(kept.edition) ? kept.edition : "java",
        max_step: clampStepLimit(kept.max_step),
        no_step_limit: Boolean(kept.no_step_limit),
        allow_incompatible: Boolean(kept.allow_incompatible),
        mods: Array.isArray(kept.mods) ? kept.mods.filter(id => MOD_IDS.includes(id)) : []
    };
}

// What crosses Start over's reload, in session storage as JSON (guarded: it can be unavailable). takeSession reads it once (null if none).
function saveSession(key, value) {
    try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* no session storage */ }
}
function takeSession(key) {
    try {
        const value = JSON.parse(sessionStorage.getItem(key) || "null");
        sessionStorage.removeItem(key);
        return value;
    } catch {
        return null;
    }
}

// ---------- Start ----------

// Fills the static text in index.html: each `data-text="section.key"` gets TEXT.section.key.
function fillPageText() {
    document.title = TEXT.page.title;
    for (const el of document.querySelectorAll("[data-text]")) {
        const [section, key] = el.dataset.text.split(".");
        el.textContent = TEXT[section][key];
    }
    // `data-text-title` sets a hover tooltip.
    for (const el of document.querySelectorAll("[data-text-title]")) {
        const [section, key] = el.dataset.textTitle.split(".");
        el.title = TEXT[section][key];
    }
    // `data-text-label` sets a screen-reader label instead of visible text.
    for (const el of document.querySelectorAll("[data-text-label]")) {
        const [section, key] = el.dataset.textLabel.split(".");
        el.setAttribute("aria-label", TEXT[section][key]);
    }
}


// The right column (900px+) scrolls with the page, one scrollbar for every section: it sticks under the top (and the Item bar) while it fits the window,
// and once taller it sticks by its bottom instead, a negative top, so reading down the steps scrolls the page. Set on the column itself, not on
// <html>: it changes every frame while Section 4 eases, and a custom property on the root restyles the whole page each time.
const COLUMN_GAP_PX = 16; // (the column's gap from the window's top and bottom; Style.css's fallback for --column-top)
let results_column = null;
export function placeResultsColumn() {
    if (!results_column) return;
    const dock = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--dock-h")) || 0;
    const value = (column_pin ?? Math.min(COLUMN_GAP_PX + dock, innerHeight - results_column.offsetHeight - COLUMN_GAP_PX)) + "px";
    if (results_column.style.getPropertyValue("--column-top") !== value) results_column.style.setProperty("--column-top", value);
}
function setupResultsColumn() {
    results_column = document.querySelector(".results-column");
    new ResizeObserver(placeResultsColumn).observe(results_column);
    addEventListener("resize", placeResultsColumn);
    placeResultsColumn();
}

// A change of the window's width (a phone turned) reflows the page: what was at the window's top (under the item bar) stays there. It is noted
// as the page scrolls (the browser's own anchoring had let the reader's card slide 200px down the turned phone).
function keepPlaceOnResize() {
    let width = innerWidth, place = null, pending = false, hold = 0;
    const note = () => {
        pending = false;
        const el = document.elementFromPoint(innerWidth / 2, stickyTop() + 8);
        place = el && el.closest(".layout") ? { el, top: el.getBoundingClientRect().top } : null;
    };
    const later = () => { if (!pending && !hold) { pending = true; requestAnimationFrame(note); } };
    addEventListener("scroll", later, { passive: true });
    // (Put back for a few frames more: the item bar is measured again a frame later at the new width, and moves what is under it.)
    const HOLD_FRAMES = 12;
    const put = () => {
        if (!place?.el.isConnected) return;
        const shift = place.el.getBoundingClientRect().top - place.top;
        if (Math.abs(shift) >= 1) scrollBy(0, shift);
    };
    // (Not while the item bar's flow height follows the scroll, part way through its change: each scroll moved what is held, and it ran away.)
    const step = () => {
        if (document.documentElement.classList.contains("dock-changing")) hold = 0; else put();
        if (--hold > 0) requestAnimationFrame(step); else { hold = 0; later(); }
    };
    addEventListener("resize", () => {
        if (innerWidth === width) return;
        width = innerWidth;
        put();
        if (!hold) requestAnimationFrame(step);
        hold = HOLD_FRAMES; // (and the scrolls it makes are not noted: what is held stays the same)
    });
    for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(type, () => { hold = 0; }, { capture: true, passive: true }); // (the reader's own scroll wins)
    later();
}

// What the page says when it can't start (no text file: English; it is the only text there can be).
const BOOT_FAILED_TEXT = "Couldn't load the page. Check your connection, then reload.";
function bootFailed(text, reload_label = "Reload") {
    const box = h("div", { class: "error boot-failed", role: "alert" },
        h("p", {}, text),
        h("button", { type: "button", class: "btn small", onclick: () => location.reload() }, reload_label));
    $(".layout").replaceChildren(box);
}

async function init() {
    keepGlintsInStep();
    // The game data is asked for at once, alongside the language (one round trip, not two in a row, before the item grid shows).
    const meta_request = fetch(META_URL).then(response => response.json());
    meta_request.catch(() => {}); // (its failure is handled below)
    try {
        await applyLanguage(startingLanguage());
    } catch (error) {
        // Without any text the page can't draw itself: say so (in English, the one text there is) with a Reload button.
        console.error(error);
        bootFailed(BOOT_FAILED_TEXT);
        return;
    }
    try {
        setMeta(await meta_request);
    } catch {
        // (Opened as a file, fetch can't work at all: that has its own advice.)
        bootFailed(location.protocol === "file:" ? TEXT.results.metadata_failed : TEXT.results.load_failed, TEXT.results.reload);
        return;
    }
    useEdition("java");
    const kept = location.hash ? null : keptRules();
    const start_mods = kept ? kept.mods : linkMods(location.hash.slice(1));
    const loaded_start_mods = await loadMods(start_mods);
    loadFromUrl(loaded => keepLoadedMods(loaded, loaded_start_mods, location.hash.slice(1)));
    if (kept) Object.assign(state, kept);
    useEdition(state.edition);
    if (state.edition !== "java" && state.item) sanitizeAll();
    startWorker();
    setupHashChange();
    setupCopyLink();
    // The guided tour loads only when it is asked for (about 22 KB the first screen never needs).
    $("#tour").addEventListener("click", () => import("./Tour.js").then(tour => tour.startTour()).catch(() => {})); // (offline and not yet saved: the next click tries again)
    setupTheme();
    setupInfoTip();
    new MutationObserver(renderBadges).observe($("#books-alert"), { childList: true }); // (Books.js draws and clears the alert badge)
    setupResultsColumn();
    keepPlaceOnResize();
    setupItemMenu();
    setupMenuClosing($("#presets-menu")); // (the header's Presets menu: Wanted.js renderPresetsMenu)
    $("#presets-menu > summary").addEventListener("click", () => { if (!$("#presets-menu").open) renderPresetsMenu(true); }); // (drawn just before it opens)
    $("#presets-menu > summary").title = TEXT.page.saved_help;
    $("#presets-menu > summary").setAttribute("aria-label", TEXT.wanted.presets); // (its label hides on narrow windows, leaving the star)
    setupItemDock();
    setupConflictTips();
    setupEntryPopover();
    setupOptionsMenu();
    setupOrderPanel();
    setupCollapsing();
    render();
    runCalculation();
    offerResetUndo();
    registerOffline();
}

// Keeps a copy of the site for use without a connection (ServiceWorker.js).
function registerOffline() {
    if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
    navigator.serviceWorker.register("ServiceWorker.js").catch(error => console.warn("Offline use is unavailable", error));
}

init();
