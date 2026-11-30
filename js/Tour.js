// The guided tour: a spotlight on each part of the real page, in turn, with a bubble that says what it is for (TEXT.tour).
// Started from the header's Tour button. The page is not usable while it runs (only scrolled; no hover tooltips), so nothing changes under the spotlight.
// Escape ends it; the arrow keys move between steps.
import { ICON, h, motionOk, scrollBehavior } from "./Dom.js";
import { openSection, tryExample } from "./App.js";
import { TEXT } from "./Text.js";
import { showStepCards } from "./Results.js";
import { expandWanted } from "./Wanted.js";

// Each step's text is TEXT.tour.<key>_title / <key>_body (and <key>_short where a short phone needs it).
const STEPS = [
    { key: "welcome", group: "start", start: true },
    { key: "item", group: "item", target: "#item" },
    { key: "pick", group: "enchantments", target: "#wanted .ench-row", section: "wanted" },
    // (Every item: the "?" beside the search box opens its legend of the group kinds for the step, and it closes again when the step is left.)
    { key: "groups", group: "enchantments", target: "#wanted .group-legend", extra: "#wanted .group-legend .info-tip-bubble", section: "wanted", short: true,
      enter: () => setLegend(true), leave: () => setLegend(false) },
    { key: "books", group: "books", target: '[data-section="books"]', section: "books" },
    { key: "cost", group: "steps", target: "#order", section: "steps", wait: true },
    { key: "hotbar", group: "steps", target: ".step-hotbar", section: "steps", wait: true },
    { key: "follow", group: "steps", target: "#results .anvil-step.current, #results .anvil-step", section: "steps", wait: true },
    { key: "views", group: "steps", target: ".result-icons", section: "steps", wait: true },
    { key: "menus", group: "menus", target: ".header-actions", header: true },
    { key: "end", group: "menus", end: true }
];
// The timeline's groups, one per part of the page (TEXT.tour.group_<key>), each holding its steps' indices in order.
const GROUPS = [...new Set(STEPS.map(step => step.group))].map(key => ({ key, steps: STEPS.map((step, i) => (step.group === key ? i : -1)).filter(i => i >= 0) }));

let tour = null;
const HOLE_MS = 320;
// The page's presses and clicks the tour stops while it runs (block).
const BLOCKED = ["pointerdown", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "dragstart"];
const easeInOut = t => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2); // (ease-in-out, quadratic)

function startTour() {
    if (tour) return;
    const hole = h("div", { class: "tour-hole", "aria-hidden": "true" });
    const title = h("h2", { class: "tour-title", id: "tour-title" });
    const body = h("p", { class: "tour-body" });
    const count = h("span", { class: "tour-count" });
    // The timeline: a segment per part of the page holding its steps' numbers; the current step filled, the current part's
    // segment outlined (and named in the count line); each number jumps to its step. A narrow card shrinks the other parts to a tick per step (CSS).
    const steps = [];
    const timeline = h("ol", { class: "tour-timeline", "aria-label": TEXT.tour.timeline }, GROUPS.map(group => h("li", { class: "tl-group", "data-group": group.key },
        h("span", { class: "tl-steps" }, group.steps.map(i => {
            const button = h("button", { type: "button", class: "tl-step", onclick: () => jump(i) }, String(i + 1));
            steps[i] = button;
            return button;
        })))));
    const back = h("button", { type: "button", class: "btn small tour-back", onclick: () => go(-1) }, TEXT.tour.back);
    const next = h("button", { type: "button", class: "btn small primary tour-next", onclick: () => go(1) }, TEXT.tour.next);
    const close = h("button", { type: "button", class: "tour-close", "aria-label": TEXT.tour.close, title: TEXT.tour.close, onclick: end }, ICON.close());
    const card = h("div", { class: "tour-card", role: "dialog", "aria-labelledby": "tour-title", "aria-describedby": "tour-body" },
        close, timeline, h("div", { class: "tour-head" }, count), title, body, h("div", { class: "tour-buttons" }, back, next));
    body.id = "tour-body";
    const root = h("div", { class: "tour" }, hole, card);
    document.body.append(root);
    // Every section opens as the tour starts (it can't be collapsed during it): a shown one by its own heading's toggle, so it slides open as
    // usual; one still hidden (no item yet) at once, ready for when it shows.
    showStepCards(); // (Section 4 in its card view, Steps not Compact, as the steps' text describes)
    for (const card of document.querySelectorAll(".card.collapsible.collapsed")) {
        const toggle = card.querySelector(".collapse-toggle");
        if (toggle && card.getClientRects().length) toggle.click(); else openSection(card.dataset.section);
    }
    expandWanted(); // and every subsection of the Enchantments
    // The page can't be used while the tour runs, so nothing changes size under the spotlight; it still scrolls. The tour's layer takes the
    // pointer, so the page's hover tooltips stay hidden (CSS), and presses and clicks outside the bubble are stopped before the page sees them
    // (capture), so they neither act nor count as a click outside an open bubble (the step's "?" legend stays open), and the focus stays in it.
    for (const type of BLOCKED) addEventListener(type, block, true);
    addEventListener("focusin", keepFocus, true);
    const returnFocus = document.activeElement;
    tour = { root, hole, card, title, body, count, timeline, steps, back, next, index: 0, target: null, frame: 0, returnFocus };
    addEventListener("keydown", keys, true);
    addEventListener("resize", resized);
    addEventListener("scroll", place, { passive: true });
    show(0);
}

function block(event) {
    if (!tour || !event.isTrusted || event.target.closest?.(".tour-card")) return; // (the tour's own scripted clicks, opening a part, go through)
    event.preventDefault();
    event.stopImmediatePropagation();
}

function keepFocus(event) {
    if (tour && !event.target.closest?.(".tour-card")) tour.next.focus({ preventScroll: true });
}

function keys(event) {
    if (!tour) return;
    if (event.key === "Tab") {
        // Tab and Shift+Tab go round the bubble's own buttons (it is the page's last element, so Tab left it for the browser).
        const stops = [...tour.card.querySelectorAll("button")].filter(b => !b.hidden && b.offsetParent && b.tabIndex >= 0 && !b.disabled);
        const at = stops.indexOf(document.activeElement);
        event.preventDefault();
        stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus({ preventScroll: true });
        return;
    }
    if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); end(); }
    else if (event.key === "ArrowRight" && !event.target.closest?.("input, textarea, [role=slider]")) { event.preventDefault(); go(1); }
    else if (event.key === "ArrowLeft" && tour.index > 0 && !event.target.closest?.("input, textarea, [role=slider]")) { event.preventDefault(); go(-1); }
}

function go(by) {
    if (!tour) return;
    const step = STEPS[tour.index];
    if (by > 0 && step.end || by < 0 && tour.index === 0) { end(); return; } // (Back on the first card leaves the tour)
    // Leaving the welcome: the example is loaded (unless an item is already chosen), so every part has something in it.
    if (by > 0 && step.start && !document.querySelector(".layout.has-item")) { tryExample(); expandWanted(); }
    let index = tour.index + by;
    tour.came_back = by < 0;
    // A step whose part isn't on the page (no order yet) is skipped; one in a section is decided in show (its part may only come once the example is in).
    while (index > 0 && index < STEPS.length - 1 && STEPS[index].target && !STEPS[index].section && !findTarget(STEPS[index]) && !STEPS[index].wait) index += by;
    show(Math.max(0, Math.min(STEPS.length - 1, index)));
}

// A timeline number: straight to that step (leaving the welcome loads the example, as Next does).
function jump(index) {
    if (!tour || index === tour.index || unreachable(STEPS[index])) return;
    if (STEPS[tour.index].start && !document.querySelector(".layout.has-item")) { tryExample(); expandWanted(); }
    tour.came_back = index < tour.index;
    show(index);
}

// A step about the order (it waits for the search) whose part isn't there once the search is over: no order to show (nothing chosen,
// nothing fits). Its timeline number is disabled, as Next and Back skip it.
function unreachable(step) {
    return Boolean(step.wait && step.target) && Boolean(document.querySelector(".layout.has-item")) && document.documentElement.dataset.search === "idle" && !findTarget(step);
}

function setLegend(open) {
    const legend = document.querySelector("#wanted .group-legend");
    if (legend && legend.classList.contains("open") !== open) legend.querySelector("button")?.click();
}

function findTarget(step) {
    return find(step.target);
}
function find(selectors) {
    for (const selector of selectors.split(/,\s*/)) {
        const el = document.querySelector(selector);
        if (el && el.getClientRects().length) return el;
    }
    return null;
}

async function show(index) {
    STEPS[tour.index]?.leave?.();
    const card_from = tour.card.getBoundingClientRect(); // (where the bubble was: it glides from there to its new place, `eased` / glideCard)
    tour.card_from = innerWidth <= 600 ? null : { left: card_from.left, top: card_from.top };
    tour.card_t0 = performance.now();
    tour.card.classList.remove("at-top");
    const step = STEPS[index];
    tour.index = index;
    tour.title.textContent = TEXT.tour[step.key + "_title"];
    tour.body.textContent = TEXT.tour[step.key + "_body"];
    tour.count.replaceChildren(h("span", { class: "tl-where" }, TEXT.tour["group_" + step.group]), " · " + TEXT.tour.count({ step: index + 1, total: STEPS.length }));
    for (const g of tour.timeline.children) g.classList.toggle("current", g.dataset.group === step.group);
    tour.steps.forEach((button, i) => {
        button.classList.toggle("on", i === index);
        if (i === index) button.setAttribute("aria-current", "step"); else button.removeAttribute("aria-current");
        button.tabIndex = i === index ? 0 : -1; // (one tab stop: the current step; the arrow keys move between steps)
        button.disabled = i !== index && unreachable(STEPS[i]);
        button.setAttribute("aria-label", TEXT.tour.step_label({ group: TEXT.tour["group_" + STEPS[i].group], step: i + 1, title: TEXT.tour[STEPS[i].key + "_title"] }));
        button.title = TEXT.tour[STEPS[i].key + "_title"];
    });
    tour.next.textContent = step.start ? TEXT.tour.start : step.end ? TEXT.tour.done : TEXT.tour.next;
    tour.card.classList.toggle("centred", !step.target);
    if (step.wait) await searchIdle();
    if (!tour || tour.index !== index) return;
    tour.target = step.target ? findTarget(step) : null;
    // (After the click that got here: the page's close-on-outside-click for its bubbles would otherwise shut what this opens at once.)
    if (step.enter) setTimeout(() => { if (tour && tour.index === index) { step.enter(); requestAnimationFrame(() => tour && tour.index === index && reveal(true)); } });
    tour.extra = step.extra || null;
    if (step.target && !tour.target) { go(tour.came_back ? -1 : 1); return; }
    reveal(false);
    if (innerWidth <= 600) glideCard(card_from); // (a phone's sheet is placed by CSS: it glides by a translate)
    tour.next.focus({ preventScroll: true });
}

// Into view, then followed for the scroll: the part (with its opened bubble, `extra`) sits under the sticky item bar and, on a phone, above the
// tour's sheet; a part too tall for the room starts at its top.
function reveal(with_extra) {
    const step = STEPS[tour.index];
    if (tour.target) {
        let r = tour.target.getBoundingClientRect();
        const more = with_extra && tour.extra && document.querySelector(tour.extra);
        if (more && more.getClientRects().length) { const m = more.getBoundingClientRect(); r = { top: Math.min(r.top, m.top), bottom: Math.max(r.bottom, m.bottom) }; r.height = r.bottom - r.top; }
        // (On a short phone a step's short text stands in when the long one leaves no room for the part.)
        if (innerWidth <= 600 && step.short && r.height + tour.card.offsetHeight + 24 > innerHeight) tour.body.textContent = TEXT.tour[step.key + "_short"];
        const sheet = innerWidth <= 600 ? tour.card.offsetHeight + 16 : 0;
        const room = innerHeight - sheet;
        // (A phone where the part and a sheet at the bottom don't both fit: the sheet goes to the top, over the item bar, and the part under it.)
        const at_top = Boolean(sheet) && !step.header && r.height + sheet + 90 > innerHeight && r.height + sheet <= innerHeight;
        tour.card.classList.toggle("at-top", at_top);
        if (at_top) { tour.scroll_goal = Math.max(0, Math.min(scrollY + r.top - sheet, document.documentElement.scrollHeight - innerHeight)); scrollTo({ top: tour.scroll_goal, behavior: scrollBehavior() }); follow(); return; }
        // (Just under the sticky item bar, the screen's top otherwise: on a short phone every pixel counts.)
        const dock = document.querySelector("#item-dock:not([hidden])")?.getBoundingClientRect();
        const below = dock && dock.top <= 20 && dock.height < innerHeight / 2 ? dock.top + Math.min(dock.height, 90) + 8 : 12;
        const top = step.header ? 0 : scrollY + r.top - Math.max(below, Math.min(room - r.height - 8, (room - r.height) / 2));
        tour.scroll_goal = Math.max(0, Math.min(top, document.documentElement.scrollHeight - innerHeight));
        scrollTo({ top: tour.scroll_goal, behavior: scrollBehavior() });
    }
    follow();
}

// The bubble glides from its last place (and size) to the new one rather than jumping there (the centred welcome to a part's side, a sheet
// at the bottom to the top): it is placed at once, then drawn from the old place by a `translate` easing to nothing, which place's per-frame
// left and top (following the part as the page scrolls) don't touch.
function glideCard(from) {
    const card = tour.card;
    card.getAnimations().forEach(a => a.id === "tour-glide" && a.cancel());
    if (!motionOk()) return;
    place();
    const to = card.getBoundingClientRect();
    const dx = from.left - to.left, dy = from.top - to.top;
    if (Math.hypot(dx, dy) < 2) return;
    const glide = card.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: 320, easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
    glide.id = "tour-glide";
}

// A resize (a phone turned on its side) moves everything: the scroll the spotlight was aiming for is no longer where the part will be, so it
// would wait for it forever. Once the page has laid itself out again, the part is brought back into view and the spotlight set on it at once.
let resize_frame = 0;
function resized() {
    if (!tour) return;
    cancelAnimationFrame(resize_frame);
    resize_frame = requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!tour) return;
        tour.scroll_goal = null;
        tour.hole_now = tour.hole_to = null;
        reveal(Boolean(tour.extra));
    }));
}

// The search runs in a worker: the results' parts exist once it is done.
function searchIdle() {
    return new Promise(resolve => {
        const check = () => (!tour || document.documentElement.dataset.search === "idle" ? resolve() : setTimeout(check, 100));
        check();
    });
}

// The spotlight and the bubble follow the part for a moment (the smooth scroll, a section opening), then on scroll and resize.
function follow() {
    cancelAnimationFrame(tour.frame);
    const until = performance.now() + 1100;
    const loop = now => { if (!tour) return; place(); if (now < until) tour.frame = requestAnimationFrame(loop); };
    tour.frame = requestAnimationFrame(loop);
}

function place() {
    if (!tour) return;
    // (A part the page drew again, a redraw under the tour, is found anew: the old one measured as nothing at the window's corner.)
    if (tour.target && !tour.target.isConnected) tour.target = findTarget(STEPS[tour.index]) || null;
    const { hole, card, target } = tour;
    const narrow = innerWidth <= 600;
    if (!target) {
        hole.style.cssText = `left: 50%; top: 50%; width: 0; height: 0;`;
        const spot = eased({ left: (innerWidth - card.offsetWidth) / 2, top: (innerHeight - card.offsetHeight) / 2 });
        card.style.cssText = `left: ${Math.round(spot.left)}px; top: ${Math.round(spot.top)}px;`;
        return;
    }
    const pad = 6;
    let r = target.getBoundingClientRect();
    const more = tour.extra && document.querySelector(tour.extra);
    if (more && more.getClientRects().length) { const m = more.getBoundingClientRect(); r = { left: Math.min(r.left, m.left), top: Math.min(r.top, m.top), right: Math.max(r.right, m.right), bottom: Math.max(r.bottom, m.bottom) }; }
    // The spotlight glides from where it was on screen to where the part will be on screen once the page's scroll to it has ended (`scroll_goal`),
    // eased over HOLE_MS, then sits on the part: a transition of its screen position chased the part as the page scrolled, and overshot.
    const end_y = tour.scroll_goal != null && Math.abs(scrollY - tour.scroll_goal) > 1 ? tour.scroll_goal : scrollY;
    const goal = { left: r.left - pad, top: r.top - pad + scrollY - end_y, right: r.right + pad, bottom: r.bottom + pad + scrollY - end_y };
    if (!tour.hole_to || ["left", "top", "right", "bottom"].some(k => Math.abs(tour.hole_to[k] - goal[k]) > 1)) {
        tour.hole_from = tour.hole_now || goal;
        tour.hole_to = goal;
        tour.hole_t0 = performance.now();
    }
    const t = motionOk() ? Math.min(1, (performance.now() - tour.hole_t0) / HOLE_MS) : 1;
    const e = easeInOut(t);
    // (Once there, it is the part's own place at this frame's scroll, so it never drifts from the part.)
    // (...but only once the page's scroll has arrived too: a scroll slower than the ease jumped it to the part mid-scroll.)
    const now = t >= 1 && end_y === scrollY ? { left: r.left - pad, top: r.top - pad, right: r.right + pad, bottom: r.bottom + pad } : t >= 1 ? goal
        : Object.fromEntries(["left", "top", "right", "bottom"].map(k => [k, tour.hole_from[k] + (tour.hole_to[k] - tour.hole_from[k]) * e]));
    tour.hole_now = now;
    const box = { left: Math.max(4, now.left), top: Math.max(4, now.top), right: Math.min(innerWidth - 4, now.right), bottom: Math.min(innerHeight - 4, now.bottom) };
    const height = narrow ? 0 : card.offsetHeight; // (read before anything is written this frame: a read after the writes laid the page out again)
    hole.style.cssText = `left: ${box.left}px; top: ${box.top}px; width: ${Math.max(0, box.right - box.left)}px; height: ${Math.max(0, box.bottom - box.top)}px;`;
    if (narrow) { if (card.style.cssText) card.style.cssText = ""; return; } // (a sheet along the bottom on phones, CSS)
    const width = Math.min(360, innerWidth - 32), gap = 14;
    let top = box.bottom + gap;
    let left = Math.max(16, Math.min(innerWidth - width - 16, box.left + (box.right - box.left) / 2 - width / 2));
    if (top + height > innerHeight - 12) top = box.top - gap - height;
    if (top < 12) {
        // Neither under nor over it: beside it when there is room (a phone on its side), else over its lower half.
        const middle = Math.max(12, Math.min(innerHeight - height - 12, box.top + (box.bottom - box.top) / 2 - height / 2));
        if (innerWidth - box.right >= width + gap + 16) { left = box.right + gap; top = middle; }
        else if (box.left >= width + gap + 16) { left = box.left - gap - width; top = middle; }
        else top = Math.min(innerHeight - height - 12, Math.max(12, box.bottom + gap));
    }
    const spot = eased({ left, top: Math.max(12, top) });
    card.style.cssText = `left: ${spot.left}px; top: ${spot.top}px; width: ${width}px;`;
}

// Where the bubble is drawn this frame on a wide window: from where it was when the step changed (`card_from`) toward where it belongs now,
// eased over HOLE_MS with the spotlight, so it glides rather than jumping (the centred welcome to a part's side).
// A goal that leaps (the bubble moving to the part's other side as the step's "?" legend opens and the spotlight grows) starts a new glide from
// where the bubble is drawn now, rather than jumping with it half way through.
function eased(goal) {
    const last = tour.card_goal, now = tour.card_now;
    tour.card_goal = goal;
    if (motionOk() && last && now && Math.hypot(goal.left - last.left, goal.top - last.top) > 24) {
        tour.card_from = { ...now };
        tour.card_t0 = performance.now();
    }
    const from = tour.card_from;
    let spot = goal;
    if (from && motionOk()) {
        const t = Math.min(1, (performance.now() - tour.card_t0) / HOLE_MS);
        const e = easeInOut(t);
        if (t >= 1) tour.card_from = null;
        else spot = { left: from.left + (goal.left - from.left) * e, top: from.top + (goal.top - from.top) * e };
    }
    tour.card_now = spot;
    return spot;
}

function end() {
    if (!tour) return;
    cancelAnimationFrame(tour.frame);
    STEPS[tour.index]?.leave?.();
    removeEventListener("keydown", keys, true);
    removeEventListener("resize", resized);
    removeEventListener("scroll", place);
    const { root, returnFocus } = tour;
    for (const type of BLOCKED) removeEventListener(type, block, true);
    removeEventListener("focusin", keepFocus, true);
    tour = null;
    if (motionOk()) root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease-in" }).finished.then(() => root.remove(), () => root.remove());
    else root.remove();
    document.querySelector(".tour-button")?.focus({ preventScroll: true });
    if (returnFocus && returnFocus.isConnected && returnFocus !== document.body) returnFocus.focus({ preventScroll: true });
}

// The header's Tour button (index.html) starts it; App.js init calls this once.
// Started from the header's Tour button (App.js imports this module on its first click).
export { startTour };
