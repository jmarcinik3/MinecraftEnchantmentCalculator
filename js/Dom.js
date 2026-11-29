// Small DOM and storage helpers used everywhere: h(), $, icon, guarded localStorage, the copy button, motion check.
import { TEXT } from "./Text.js";

const COPIED_MS = 1500; // how long "Copied" shows on a copy button

// Slow motion, for watching an animation (a debugging aid): `?slow=5` in the address makes every animation five times slower, the scripts' own
// (Element.animate) and the CSS ones (by the page's playback rate), with the timers that wait for them. Leave it out for normal speed.
export const SLOW = Math.max(1, Number(new URLSearchParams(location.search).get("slow")) || 1);
if (SLOW > 1) {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
        const timing = typeof options === "number" ? { duration: options } : { ...(options || {}) };
        for (const key of ["duration", "delay", "endDelay"]) if (typeof timing[key] === "number") timing[key] *= SLOW;
        return animate.call(this, frames, timing);
    };
    // CSS animations and transitions: each one, as it starts, plays at 1/SLOW speed.
    const slowAll = () => { for (const animation of document.getAnimations()) if (animation.playbackRate === 1 && (animation instanceof CSSAnimation || animation instanceof CSSTransition) && !GLINTS.has(animation.animationName)) animation.playbackRate = 1 / SLOW; };
    // (Not the glints: they run on the page's clock, their start set to 0 (keepGlintsInStep). Slowing one changes its rate after that, which moves its start and puts it out of step with the
    // others until the next redraw, and the sheen jumped when a switch ended.)
    for (const type of ["animationstart", "transitionrun"]) document.addEventListener(type, slowAll, true);
    // And every timer, so the fallbacks that end an animation (and the waits for one) keep its pace instead of cutting it short.
    const timeout = window.setTimeout;
    window.setTimeout = (fn, ms = 0, ...rest) => timeout(fn, ms * SLOW, ...rest);
}

export function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (value == null || value === false) continue;
        if (key === "class") el.className = value;
        else if (key.startsWith("on")) el.addEventListener(key.slice(2).toLowerCase(), value);
        else el.setAttribute(key, value === true ? "" : value);
    }
    for (const child of children.flat(Infinity)) {
        if (child == null || child === false) continue;
        el.append(child instanceof Node ? child : String(child));
    }
    return el;
}

// An SVG element (`h` for the SVG namespace).
export function svg(tag, attrs = {}, ...children) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (value == null || value === false) continue;
        if (key.startsWith("on")) el.addEventListener(key.slice(2).toLowerCase(), value);
        else el.setAttribute(key, value === true ? "" : value);
    }
    for (const child of children.flat(Infinity)) if (child != null) el.append(child);
    return el;
}

// A small inline SVG icon (the page has no icon font) from [tag, attributes] shapes; it takes its color from the text.
// The page's line icons, one set: a 16px grid, 1.5px round strokes in the text colour (the grip is six dots). Every remove or close (×), copy,
// restart (Start over, Uncheck all), Done and drag grip draws from here, so the same action looks the same everywhere.
const LINE_ICON = { fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" };
export const ICON = {
    close: () => svgIcon("0 0 16 16", [["path", { d: "M4 4l8 8M12 4l-8 8" }]], { ...LINE_ICON, class: "line-icon icon-close" }),
    copy: () => svgIcon("0 0 16 16", [["rect", { x: "5.5", y: "5.5", width: "8", height: "8", rx: "1.5" }], ["path", { d: "M10.5 3.5v-.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h.5" }]], { ...LINE_ICON, class: "line-icon icon-copy" }),
    restart: () => svgIcon("0 0 16 16", [["path", { d: "M2.5 8a5.5 5.5 0 1 0 1.8-4.1" }], ["path", { d: "M2.5 2.5v3.2h3.2" }]], { ...LINE_ICON, class: "line-icon icon-restart reset-icon" }),
    done: () => svgIcon("0 0 16 16", [["path", { d: "M3 8.5l3.2 3.2L13 5" }]], { ...LINE_ICON, class: "line-icon icon-done" }),
    grip: () => svgIcon("0 0 16 16", [5.5, 10.5].flatMap(x => [3.5, 8, 12.5].map(y => ["circle", { cx: String(x), cy: String(y), r: "1.3" }])), { fill: "currentColor", "aria-hidden": "true", class: "line-icon icon-grip" })
};

export function svgIcon(view_box, shapes, attrs = {}) {
    return svg("svg", { viewBox: view_box, ...attrs }, shapes.map(([tag, shape]) => svg(tag, shape)));
}

// The class of a tooltip's name line (`mc-name`, coloured by `rarity`: "common", "uncommon"...), and a tooltip line with an
// enchantment's text (`extra`: more classes with a leading space, e.g. " changed").
export const nameClass = (rarity, extra = "") => "mc-name rarity-" + rarity + extra;
export const enchLine = (text, curse, extra = "") => h("div", { class: "mc-ench" + (curse ? " curse" : "") + extra }, text);

// Text for searching: trimmed, lower case, without accents.
export const plain = text => text.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// Restarts the "flash" highlight on `el`.
export function flash(el) {
    el.classList.remove("flash");
    void el.offsetWidth; // restart the animation
    el.classList.add("flash");
}

// Scrolls `el` into view (smoothly unless animations are off).
export function scrollToView(el, block = "nearest") {
    el.scrollIntoView({ block, behavior: scrollBehavior() });
}

export const $ = selector => document.querySelector(selector);

// The game's own marks, drawn as pixels (no smoothing) in the game's text colours with its drop shadow (CSS `.mc-mark`): a check (`.check`, the bright
// green), a cross and an exclamation (`.cross`, `.bang`, the yellow). For the section badges, the coverage chips and the done steps.
const MARK_PIXELS = {
    check: { w: 7, h: 6, rows: ["......#", ".....##", "#...##.", "##.##..", ".###...", "..#...."] },
    cross: { w: 5, h: 5, rows: ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"] },
    bang: { w: 2, h: 7, rows: ["##", "##", "##", "##", "..", "##", "##"] }
};
export function mcMark(kind) {
    const { w, h: height, rows } = MARK_PIXELS[kind];
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${w} ${height}`);
    svg.setAttribute("class", "mc-mark " + kind);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("shape-rendering", "crispEdges");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", rows.flatMap((row, y) => [...row].map((c, x) => (c === "#" ? `M${x} ${y}h1v1h-1z` : ""))).join(""));
    svg.append(path);
    return svg;
}

// The gear's pictures are diamond (img/diamond_<item>.svg) on the light theme and netherite (img/netherite_<item>.svg) on the dark one;
// every other item's is img/<item>.svg. `syncGearIcons` redraws the gear already on the page when the theme changes.
const GEAR = new Set(["sword", "pickaxe", "axe", "shovel", "hoe", "helmet", "chestplate", "leggings", "boots"]);
const darkNow = () => (document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";
const iconFile = item_ns => `img/${GEAR.has(item_ns) ? (darkNow() ? "netherite_" : "diamond_") : ""}${item_ns}.svg`;

export function syncGearIcons() {
    for (const image of document.querySelectorAll("img[data-gear]")) image.setAttribute("src", iconFile(image.dataset.gear));
}

export function icon(item_ns, small = false) {
    return h("img", {
        class: "item-icon" + (small ? " small" : ""),
        src: iconFile(item_ns),
        ...(GEAR.has(item_ns) ? { "data-gear": item_ns } : {}),
        alt: "",
        draggable: "false", // so a drag that starts on it is ours, not the browser's picture drag
        "aria-hidden": "true"
    });
}

// A group of toggle buttons where one is `selected` (a highlight pill slides between them: Motion.js pillRects). `options`:
// [{ selected, content, onclick, attrs }].
export function segmented(extra_class, label, options) {
    return h("div", { class: "segmented" + (extra_class ? " " + extra_class : ""), role: "group", "aria-label": label },
        options.map(option => h("button", {
            type: "button", class: option.selected ? "selected" : "", "aria-pressed": String(Boolean(option.selected)), onclick: option.onclick, ...option.attrs
        }, option.content)));
}

// Something open (a menu, popover or tip) closes on a click outside it and on Escape. `open()`: whether anything is open;
// `inside(event)`: whether a click belongs to it (it stays open); `close(event)` closes it (`event` is the click, or undefined for
// Escape); `escape()` can differ (to put the focus back).
// The control with focus inside `box`, by its data-focus, so a redraw can put the focus back on its new copy (restoreFocus). Keys can hold
// free text (a saved setup's name), so the lookup escapes them.
export function focusState(box) {
    const active = document.activeElement;
    return active && box.contains(active) && active.dataset.focus ? active.dataset.focus : null;
}

export function restoreFocus(box, key) {
    const again = key && box.querySelector(`[data-focus="${CSS.escape(key)}"]`);
    if (again) again.focus({ preventScroll: true });
}

// Places a fixed popup (tooltip, bubble, popover) by its anchor's rect: `gap` px under it, lined up with its left edge, centre or right edge
// (`align`), moved sideways to stay `margin` px inside the window (`room`: the window's width; the page's, clientWidth, to keep clear of the
// scrollbar), and above the anchor when it would pass `floor` (the window's foot by default) and there is room above (`flip`).
// Sizes are layout sizes (offsetWidth), so an entrance animation's transform doesn't change them. Returns the left and top it set.
export function placeFloating(el, anchor, { align = "start", gap = 6, margin = 8, room = innerWidth, floor = innerHeight - 8, flip = true } = {}) {
    const width = el.offsetWidth, height = el.offsetHeight;
    const x = align === "center" ? anchor.left + anchor.width / 2 - width / 2 : align === "end" ? anchor.right - width : anchor.left;
    const left = Math.max(margin, Math.min(x, room - width - margin));
    const below = anchor.bottom + gap, above = anchor.top - gap - height;
    const top = flip && below + height > floor && above >= 8 ? above : below;
    el.style.left = left + "px";
    el.style.top = top + "px";
    // A fixed element inside a container query or a transform is placed against that box, not the window (Section 4's steps are a size
    // container): where it really landed shows the offset, taken back once.
    const landed = el.getBoundingClientRect();
    if (landed.width && (Math.abs(landed.left - left) > 0.5 || Math.abs(landed.top - top) > 0.5)) {
        el.style.left = left - (landed.left - left) + "px";
        el.style.top = top - (landed.top - top) + "px";
    }
    return { left, top };
}

// A popup closes on a click outside it and on Escape. `inside`: a test of the click, or a selector of what counts as inside (checked along the
// event's path, not by contains(): a click on a button the popup then redraws is still inside). `refocus`: what takes the focus after Escape
// (the button that opened it; the focus was in what closed, and fell to the page's top).
export function closeOnOutside({ open, inside = () => false, close, escape = close, refocus = null }) {
    const isInside = typeof inside === "string" ? event => event.composedPath().some(el => el.matches?.(inside)) : inside;
    document.addEventListener("click", event => { if (open() && !isInside(event)) close(event); });
    document.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !open()) return;
        escape();
        refocus?.()?.focus();
    });
}

// Runs `fn` whenever anything on the page scrolls (capture: the page or any box inside it) or the window resizes, so a fixed popup can follow
// its anchor.
export function onViewportChange(fn) {
    document.addEventListener("scroll", fn, { capture: true, passive: true });
    addEventListener("resize", fn);
}

// Closes a <details> menu, handing the focus back to its summary when it was inside.
export function closeDetails(menu) {
    const inside = menu.contains(document.activeElement);
    menu.open = false;
    if (inside) menu.querySelector(":scope > summary")?.focus();
}

// Runs `fn` once when `animation` finishes or is cancelled; with `fallback_ms`, also after that long (a hidden tab never finishes animations).
export function afterAnimation(animation, fn, fallback_ms) {
    // One animation or several (once all have ended); returns the finish itself, so a caller can end it early (it still runs once).
    let done = false;
    const once = () => { if (!done) { done = true; fn(); } };
    Promise.allSettled([animation].flat().map(a => a.finished)).then(once);
    if (fallback_ms != null) setTimeout(once, fallback_ms);
    return once;
}

// Storage can be unavailable (private windows, blocked site data), so every access is
// guarded and falls back to `fallback`.
export function readStorage(key, fallback) {
    try {
        const value = JSON.parse(localStorage.getItem(key));
        return value == null ? fallback : value;
    } catch {
        return fallback;
    }
}

export function writeStorage(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // No storage: the value lasts until the page reloads.
    }
}

// Copies `text`, showing "Copied" in `target` for a moment, then `label` again.
// `button` gets the class "copied" meanwhile (an icon-only button shows its text then).
// A second copy before the first resets starts the time again.
const copy_timers = new WeakMap();
export async function copyText(target, text, label, button = target) {
    try {
        await navigator.clipboard.writeText(text);
        target.textContent = TEXT.results.copied;
    } catch {
        target.textContent = TEXT.results.copy_failed;
    }
    // (Said aloud too: a screen reader doesn't read a button's text changing under it.)
    const live = document.getElementById("live");
    if (live) { live.textContent = ""; requestAnimationFrame(() => { live.textContent = target.textContent; }); }
    button.classList.add("copied");
    clearTimeout(copy_timers.get(target));
    copy_timers.set(target, setTimeout(() => { target.textContent = label; button.classList.remove("copied"); }, COPIED_MS));
}

// Whether animations may run: not when the device asks for reduced motion, nor when "Show animations" (Settings) is off.
// That setting is kept in this browser; <html data-motion="off"> (also set early by index.html) turns the CSS ones off too.
export const MOTION_STORAGE_KEY = "enchantment-calculator-no-motion";
let motion_ignored = readStorage(MOTION_STORAGE_KEY, false) === true;
// A short notice at the foot of the window (role status), with an optional action button; it fades out after `ms`.
// One at a time: a new one replaces the last.
let shown_toast = null;
export function showToast(text, action = null, ms = 4000) {
    if (shown_toast) shown_toast.remove();
    const toast = h("div", { class: "toast", role: "status" }, h("span", {}, text));
    if (action) toast.append(h("button", { type: "button", class: "link", onclick: () => { toast.remove(); action.run(); } }, action.label));
    document.body.append(toast);
    shown_toast = toast;
    setTimeout(() => {
        if (shown_toast === toast) shown_toast = null;
        if (!toast.isConnected || !motionOk()) { toast.remove(); return; }
        const fade = toast.animate([{ opacity: 1 }, { opacity: 0, translate: "0 6px" }], { duration: 180, easing: "ease-in", fill: "forwards" });
        fade.finished.then(() => toast.remove(), () => toast.remove());
    }, ms);
    return toast;
}

export const motionOk = () => !motion_ignored && !matchMedia("(prefers-reduced-motion: reduce)").matches;
export const motionIgnored = () => motion_ignored;
// A scroll the page makes: smooth, or at once without animations.
export const scrollBehavior = () => (motionOk() ? "smooth" : "auto");
// Glints (the enchantment sheen on slots and chosen rows) are their own setting, on by default and independent of the one above.
export const GLINT_STORAGE_KEY = "enchantment-calculator-glints";
let glints_on = readStorage(GLINT_STORAGE_KEY, true) !== false;
export const glintsOn = () => glints_on;
export function setGlintsOn(on) {
    glints_on = on;
    writeStorage(GLINT_STORAGE_KEY, on);
    if (on) delete document.documentElement.dataset.glint;
    else document.documentElement.dataset.glint = "off";
}
// Section 2's enchantment descriptions: shown on hover (the default) or always, kept in this browser (`<html data-descriptions="always">`, set early by index.html).
export const DESCRIPTIONS_STORAGE_KEY = "enchantment-calculator-descriptions";
let descriptions_always = readStorage(DESCRIPTIONS_STORAGE_KEY, "hover") === "always";
export const descriptionsAlways = () => descriptions_always;
export function setDescriptionsAlways(always) {
    descriptions_always = always;
    writeStorage(DESCRIPTIONS_STORAGE_KEY, always ? "always" : "hover");
    if (always) document.documentElement.dataset.descriptions = "always";
    else delete document.documentElement.dataset.descriptions;
}
export function setMotionIgnored(ignored) {
    motion_ignored = ignored;
    writeStorage(MOTION_STORAGE_KEY, ignored);
    if (ignored) document.documentElement.dataset.motion = "off";
    else delete document.documentElement.dataset.motion;
}

// The enchantment glints (the slots' and the rows' sheen) all run on the page's clock: every one
// starts at the animation timeline's zero, so a redraw that rebuilds a slot or a row doesn't start
// its sheen over, and slots that appear later are already in step with the others.
const GLINTS = new Set(["glint", "row-glint"]);

function syncGlints() {
    for (const animation of document.getAnimations()) {
        // (one paused off screen, `.glint-paused`, is left alone; it is put in step when it comes back)
        if (GLINTS.has(animation.animationName) && animation.playState !== "paused" && animation.startTime !== 0) animation.startTime = 0;
    }
}

// A glint that is off screen (or in a folded part of the page) pauses (CSS `.glint-paused`), so it costs nothing until it is seen again.
const glint_watch = typeof IntersectionObserver === "function"
    ? new IntersectionObserver(entries => {
        for (const entry of entries) entry.target.classList.toggle("glint-paused", !entry.isIntersecting);
        syncGlints(); // (one that was paused has kept its old phase: it is put on the page's clock at once, in the frame it shows again)
    }, { rootMargin: "120px 0px" }) // (resumed a little before it is in view: a page that scrolls or moves under it, or a step opening above, shows it in step)
    : null;
const watched_glints = new WeakSet();

// A box that is opening, or growing, brings its glints out of their pause before it shows them, on the page's clock: the observer above only
// finds that a paused glint has come into view a frame or more after it has (a fold clips it until then), and it would show its old phase, then jump.
// Once the slide is over the observer looks at each again (observe anew), so one that stayed hidden is paused again.
export function wakeGlints(root) {
    const paused = [...root.querySelectorAll(".glint-paused")];
    if (root.classList.contains("glint-paused")) paused.push(root);
    if (!paused.length) return;
    for (const el of paused) el.classList.remove("glint-paused");
    syncGlints();
    setTimeout(() => { for (const el of paused) if (glint_watch && watched_glints.has(el)) { glint_watch.unobserve(el); glint_watch.observe(el); } }, 700);
}
function watchGlints() {
    if (!glint_watch) return;
    for (const el of document.querySelectorAll(".mc-slot.glint, .tree-slot.glint, .hotbar-slot.glint, .mini-slot.glint, .ench-row.chosen")) {
        if (watched_glints.has(el) || el.closest(".view-overlay, .card-ghost, .card-leaving, .bar-leaving")) continue; // (a copy for show only runs as long as it lives)
        watched_glints.add(el);
        glint_watch.observe(el);
    }
}

export function keepGlintsInStep() {
    let queued = false;
    // Before the next paint, so a rebuilt slot never shows a frame of its sheen from the start.
    new MutationObserver(() => {
        syncGlints(); // (at once, in this microtask: the animations of what was just drawn exist now, and none shows a frame from its start)
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; watchGlints(); syncGlints(); });
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] }); // a section opening starts its glints too
    watchGlints();
    syncGlints();
}

// Press and drag across a row of values (the level bar, the prior-work anvils): `at(event)` is the value under the pointer, `show(value)`
// previews it while dragging, `done(start, value, moved)` makes the choice on release (a redraw mid-drag would end it), `cancel()` undoes
// the preview. `press_class` is on `el` while pressed; `prevent` stops the browser's own drag from starting.
export function scrubber(el, { at, show, done, cancel, press_class = null, prevent = false }) {
    let drag = null;
    const end = () => { drag = null; if (press_class) el.classList.remove(press_class); };
    el.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        if (prevent) event.preventDefault();
        const value = at(event);
        drag = { id: event.pointerId, start: value, value, moved: false };
        try {
            el.setPointerCapture(event.pointerId);
        } catch {
            // Some browsers refuse capture for synthetic pointers; moves over the row still work.
        }
        if (press_class) el.classList.add(press_class);
        show(value);
    });
    el.addEventListener("pointermove", event => {
        if (!drag || event.pointerId !== drag.id) return;
        const value = at(event);
        if (value !== drag.value) { drag.value = value; drag.moved = true; show(value); }
    });
    el.addEventListener("pointerup", event => {
        if (!drag || event.pointerId !== drag.id) return;
        const { start, value, moved } = drag;
        end();
        done(start, value, moved);
    });
    el.addEventListener("pointercancel", () => { end(); cancel(); });
}

// Hold-to-repeat, from a button's pointerdown `event`: `act` runs now and again every 70ms after a short wait, until the pointer is
// let go (or, with `stop_on_leave`, leaves the button); then `done` runs (if given).
export function holdRepeat(event, act, { done, stop_on_leave = false } = {}) {
    let repeat = null;
    act();
    const delay = setTimeout(() => { repeat = setInterval(act, 70); }, 400);
    const target = event.currentTarget;
    const end = () => {
        clearTimeout(delay);
        clearInterval(repeat);
        removeEventListener("pointerup", end);
        removeEventListener("pointercancel", end);
        if (stop_on_leave) target.removeEventListener("pointerleave", end);
        if (done) done();
    };
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    if (stop_on_leave) target.addEventListener("pointerleave", end);
}

// A row of controls that is one tab stop (roving tabindex): `active` (an index) is the one Tab reaches, the arrow keys in `keys`
// ({ prev, next }, lists of key names) and Home/End move the focus along the row (wrapping), and the one with focus becomes the stop.
// Returns `items`.
export function roving(items, active = 0, keys = { prev: ["ArrowLeft", "ArrowUp"], next: ["ArrowRight", "ArrowDown"] }) {
    const set = index => items.forEach((item, at) => { item.tabIndex = at === index ? 0 : -1; });
    set(Math.max(0, active));
    items.forEach((item, index) => {
        item.addEventListener("focus", () => set(index));
        item.addEventListener("keydown", event => {
            const step = keys.next.includes(event.key) ? 1 : keys.prev.includes(event.key) ? -1 : 0;
            const to = step ? (index + step + items.length) % items.length : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
            if (to < 0) return;
            event.preventDefault();
            items[to].focus();
        });
    });
    return items;
}
