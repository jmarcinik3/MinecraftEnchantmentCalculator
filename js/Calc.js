// The search: the worker, requests and results.
import { MAX_GROUPS, searchSize } from "./Logic.js";
import { TEXT, localeOf } from "./Text.js";
import { engineMeta, language, logic, state } from "./Store.js";
import { stepLimit } from "./Options.js";
import { renderResults } from "./Results.js";
import { applyCarriedProgress } from "./Link.js";
import { follow } from "./Dom.js";

const WORKER_URL = "js/Calculator.js";
const CALC_DELAY_MS = 250;      // wait for the user to stop clicking
const PROGRESS_DELAY_MS = 300;  // only show the progress bar for slow runs
let worker = null;
let worker_failed = false; // the worker hit an error of its own: the next search starts a new one
let request_id = 0;
export let running = false;
export let show_progress = false;
let calc_timer = null;
let progress_timer = null;
// A long search: how far it is, and since when, so the bar can say how long is left.
let started_at = 0;
let progress_share = 0;
let progress_clock = null;
const ESTIMATE_AFTER_S = 5;      // say the time once a search has run this long
const ESTIMATE_FROM_SHARE = 0.005; // and guess what is left once this much is done
export let last_result = null; // { status: "ok" | "empty" | "cancelled" | "error", node?, error? }
// What the search was given for the result on screen (searchKey), and for the search on its way. A setup change that gives the search the same
// inputs (Automatic -> Custom, which turns the same books into editable cards; reordering cards; a change undone) keeps the result instead of searching again.
let result_key = null;
let running_key = null;
// When the search found no order within the level limit: a second search with no limit, for the order
// whose biggest step is smallest, to show which step breaks the limit. { status: "running" | "done" | "failed", node? }
export let last_break = null;
let break_worker = null;
let break_id = 0;

// A search worker given the game data (with the mods in use) and its handlers; every worker starts this way.
function newWorker(onmessage, onerror = null) {
    const created = new Worker(WORKER_URL);
    created.onmessage = onmessage;
    if (onerror) created.onerror = event => { event.preventDefault(); onerror(); };
    created.postMessage({ message: "instantiate_metadata", metadata: engineMeta() });
    return created;
}

export function startWorker() {
    worker_ready = false;
    worker = newWorker(handleWorkerMessage, workerFailed);
}

function workerFailed() {
    worker_failed = true;
    clearTimeout(ready_timer);
    stopRunning();
    last_result = { status: "error", error: TEXT.results.worker_failed };
    renderResults();
}

// A worker that never answers (its script never arrived, a stalled request) would leave the search running for ever: one that hasn't said
// it is ready a while after a search was given to it counts as failed. (Once ready, a long search is fine: it reports its progress.)
const WORKER_READY_MS = 15000;
let worker_ready = false;
let ready_timer = 0;

function restartWorker() {
    worker.terminate();
    worker_failed = false;
    startWorker();
}

// The game data changed (a mod was turned on or off): every worker starts again with the new data.
export function resetWorkers() {
    stopBreakSearch();
    stopRunning();
    if (preview_worker) preview_worker.terminate();
    preview_worker = null;
    restartWorker();
}

// What the search is doing, on <html data-search>: "pending" (waiting out the debounce), "running" or "idle".
// Nothing in the page reads it: the browser tests wait on it instead of sleeping.
function markSearch(status) {
    document.documentElement.dataset.search = status;
    if (status === "pending") { progress_share = 0; shareToBadge(); } // (the ring starts empty, not where the last search ended)
}

function stopRunning() {
    markSearch("idle");
    running = false;
    show_progress = false;
    syncXpBar();
    clearTimeout(progress_timer);
    clearInterval(progress_clock);
    if (badge_tip) badge_tip.hidden = true;
}

// "37%", then "2% · 40 seconds so far", then "4% · about 12 minutes left". The time ticks
// on its own, so a slow start doesn't look stuck.
function progressLabel() {
    // Under 10%, one decimal, so a slow search still moves ("0.4%").
    const share = Math.min(100, progress_share * 100);
    const shown = share < 10 ? Math.floor(share * 10) / 10 : Math.floor(share);
    const percent = shown.toLocaleString(localeOf(language), { maximumFractionDigits: 1 });
    const elapsed = (performance.now() - started_at) / 1000;
    if (elapsed < ESTIMATE_AFTER_S) return TEXT.results.search_percent({ percent });
    if (progress_share < ESTIMATE_FROM_SHARE) return TEXT.results.search_elapsed({ percent, time: duration(elapsed) });
    return TEXT.results.search_left({ percent, time: duration(elapsed * (1 - progress_share) / progress_share) });
}

function duration(seconds) {
    const [value, unit] = seconds >= 5400 ? [Math.round(seconds / 3600), "hour"]
        : seconds >= 90 ? [Math.round(seconds / 60), "minute"]
            : [Math.max(1, Math.round(seconds)), "second"];
    return new Intl.NumberFormat(localeOf(language), { style: "unit", unit, unitDisplay: "long" }).format(value);
}

// Section 4's number badge is the search's progress: its ring fills with how far the search has got (CSS `--search-share`, 0 to 1, on the
// badge itself: on <html> it restyled the whole page on every message) and hovering it says the percent and the time left.
const stepsBadge = () => document.querySelector('[data-section="steps"] .step-badge');
function shareToBadge() {
    const share = Math.min(1, progress_share).toFixed(3);
    for (const el of [stepsBadge(), xpBar()]) if (el && el.style.getPropertyValue("--search-share") !== share) el.style.setProperty("--search-share", share);
}

// The sticky item bar's XP bar (Wanted.js itemMini): the same share, shown (`.on`) while a slow search runs (from PROGRESS_DELAY_MS, as the Cancel
// button), so a quick one never flashes it. The bar is drawn again with every redraw of the item card, which reads these.
const xpBar = () => document.querySelector("#item .mini-xp");
export const searchShare = () => Math.min(1, progress_share);
export const searchShown = () => running && show_progress;
function syncXpBar() {
    const bar = xpBar();
    if (bar) bar.classList.toggle("on", searchShown());
}

// Hovering the badge (or the item bar's XP bar) while a search runs shows a small tooltip under it with the percent and the time (a `title`
// would not change while it shows): one fixed element, its text refreshed by every progress message and every second.
let badge_hovered = false;
let progress_frame = 0; // a progress redraw waiting for the next frame
let tip_anchor = null; // the element hovered: the badge or the XP bar
export function hoverProgress(el, on) {
    tip_anchor = on ? el : null;
    badge_hovered = on;
    searchTip();
    showProgress();
}
let badge_tip = null;
function searchTip() {
    if (!badge_tip) {
        badge_tip = document.createElement("div");
        badge_tip.className = "search-tip";
        badge_tip.setAttribute("role", "status");
        document.body.append(badge_tip);
        const badge = stepsBadge();
        badge.addEventListener("mouseenter", () => hoverProgress(badge, true));
        badge.addEventListener("mouseleave", () => hoverProgress(badge, false));
    }
    return badge_tip;
}

function showProgress() {
    shareToBadge();
    const badge = stepsBadge();
    if (!badge) return;
    const tip = searchTip();
    tip.hidden = !(running && badge_hovered);
    if (tip.hidden) return;
    tip.textContent = progressLabel();
    // (Under what is hovered, the badge or the item bar's XP bar, following it while the search runs and it is hovered: Dom.js follow.)
    follow(tip, () => (tip_anchor && tip_anchor.isConnected ? tip_anchor : stepsBadge())?.getBoundingClientRect() ?? null,
        { align: "center", gap: 8, flip: false, showing: () => !tip.hidden });
}

// Everything a search depends on, as one string: the entries (sorted: their order changes nothing but which of two equal orders is shown), the ranking,
// the level limit, the edition, the rename and the mods (their data changes the costs).
function searchKey() {
    const entries = logic.buildEntries(state).map(entry => JSON.stringify(entry)).sort();
    return JSON.stringify([entries, state.priority, stepLimit(), state.edition, state.rename, [...(state.mods || [])].sort()]);
}

// The result on screen was changed to fit the setup as it is now (Options.js: a rename added in place), so it counts as this setup's result.
export function keepResult() {
    if (last_result && last_result.status === "ok") result_key = searchKey();
}

export function scheduleCalculation() {
    clearTimeout(calc_timer);
    // The same inputs as the result on screen: keep it (and stop a search for another setup that is on its way).
    if (result_key !== null && last_result && last_result.status === "ok" && searchKey() === result_key) {
        const was_running = running;
        if (running) { restartWorker(); stopRunning(); }
        request_id++;
        markSearch("idle");
        if (was_running) renderResults(); // no longer waiting on a search
        return;
    }
    // The setup changed: a result still on its way is for the old one, so it must not be shown.
    request_id++;
    markSearch("pending");
    calc_timer = setTimeout(runCalculation, CALC_DELAY_MS);
}

// Where the limit breaks: the cheapest biggest step with no limit (its own worker, so the main search and
// the drag previews are not held up). Only the biggest step matters, so that is what it ranks first.
function findBreak() {
    const id = ++break_id;
    last_break = { status: "running" };
    break_worker = newWorker(event => {
        const data = event.data;
        if (data.request_id !== id || data.message === "progress") return;
        last_break = data.message === "optimal_searched" ? { status: "done", node: data.result } : { status: "failed" };
        stopBreakSearch(false);
        renderResults();
    }, () => {
        if (id !== break_id) return;
        last_break = { status: "failed" };
        stopBreakSearch(false);
        renderResults();
    });
    break_worker.postMessage({
        message: "calculate_optimal", request_id: id, item_entries: logic.buildEntries(state),
        priority: ["max_step", "levels", "xp", "prior_work"], max_merge_levels: Infinity, edition: state.edition, rename: state.rename
    });
}

// The "where it breaks" search, stopped by the user (its Stop button): it can be as slow as a search with no limit.
export function cancelBreak() {
    stopBreakSearch();
    renderResults();
}

// A rename started or ended while no order fits: the breaking step's cost changes with it, so the hint is found again.
export function refreshBreak() {
    if (!last_result || last_result.status !== "ok" || last_result.node || state.no_step_limit) return;
    stopBreakSearch();
    findBreak();
    renderResults();
}

function stopBreakSearch(forget = true) {
    if (break_worker) break_worker.terminate();
    break_worker = null;
    if (forget) last_break = null;
}

export function runCalculation() {
    clearTimeout(calc_timer);
    stopBreakSearch();
    // The search is one synchronous call, so a newer request has to replace the worker.
    if (running || worker_failed) restartWorker();
    stopRunning();

    const entries = logic.buildEntries(state);
    if (entries.length < 2) {
        last_result = { status: "empty" };
        renderResults();
        return;
    }
    if (searchSize(entries).groups > MAX_GROUPS) {
        last_result = { status: "error", error: TEXT.results.too_many_different };
        renderResults();
        return;
    }

    request_id++;
    running = true;
    running_key = searchKey();
    markSearch("running");
    started_at = performance.now();
    progress_share = 0;
    showProgress();
    // "Cancelled. Run again" goes as soon as a search runs (it would start yet another one); the Cancel button comes with the progress.
    if (last_result && last_result.status === "cancelled") {
        last_result = null;
        renderResults();
    }
    progress_timer = setTimeout(() => {
        show_progress = true;
        syncXpBar();
        renderResults();
        progress_clock = setInterval(showProgress, 1000);
    }, PROGRESS_DELAY_MS);
    worker.postMessage({
        message: "calculate_optimal",
        request_id: request_id,
        item_entries: entries,
        priority: state.priority,
        max_merge_levels: stepLimit(),
        edition: state.edition,
        rename: state.rename
    });
    clearTimeout(ready_timer);
    if (!worker_ready) ready_timer = setTimeout(() => { if (running && !worker_ready) workerFailed(); }, WORKER_READY_MS);
    renderResults();
}

// What merging two entries would cost, from a second worker so a running search isn't
// disturbed (section 2's drag preview). `left` is the first slot, `right` the second; both
// are [item or "book", [[enchantment, level], ...], prior work]. Resolves { ok, levels, enchantments }.
let preview_worker = null;
let preview_id = 0;
const preview_waiting = new Map();

export function previewMerge(left, right) {
    if (!preview_worker) {
        preview_worker = newWorker(event => {
            const resolve = preview_waiting.get(event.data.request_id);
            preview_waiting.delete(event.data.request_id);
            if (resolve) resolve(event.data);
        }, () => {
            // (A preview worker that fails answers every waiting preview "can't merge", and the next drag starts a new one.)
            for (const resolve of preview_waiting.values()) resolve({ ok: false, levels: 0, enchantments: [] });
            preview_waiting.clear();
            preview_worker = null;
        });
    }
    return new Promise(resolve => {
        const id = ++preview_id;
        preview_waiting.set(id, resolve);
        preview_worker.postMessage({ message: "merge_preview", request_id: id, edition: state.edition, left, right });
    });
}

export function cancelCalculation() {
    // (A change made just before still waits out the debounce: it would start a new search after the Cancel, so it goes too.)
    clearTimeout(calc_timer);
    if (!running) return;
    restartWorker();
    stopRunning();
    last_result = { status: "cancelled" };
    renderResults();
}

function handleWorkerMessage(event) {
    const data = event.data;
    if (data.message === "ready") { worker_ready = true; clearTimeout(ready_timer); return; }
    if (data.request_id !== request_id) return;

    if (data.message === "progress") {
        progress_share = data.total ? data.done / data.total : 0;
        // Drawn at most once a frame: messages come many times a frame, and redrawing (and measuring, while the tooltip shows) for each restarted the
        // XP bar's ease so often that it never moved while hovered.
        if (!progress_frame) progress_frame = requestAnimationFrame(() => { progress_frame = 0; showProgress(); });
    } else if (data.message === "optimal_searched") {
        progress_share = 1; // (full as it goes: the XP bar shows it done while it fades)
        shareToBadge();
        stopRunning();
        last_result = { status: "ok", node: data.result };
        result_key = running_key;
        if (!data.result && !state.no_step_limit) findBreak();
        applyCarriedProgress(data.result);
        renderResults();
    } else if (data.message === "calculation_failed") {
        stopRunning();
        last_result = { status: "error", error: data.error };
        renderResults();
    }
}
