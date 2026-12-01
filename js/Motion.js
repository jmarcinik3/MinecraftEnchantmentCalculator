// Animations: slide a box to its new height or width, open and close tooltip lines, slide cards (FLIP), keep an element in place while the page redraws.
import { afterAnimation, h, motionOk, ownShift, scrollBehavior, SLOW, stickyTop, wakeGlints } from "./Dom.js";
import { meta } from "./Store.js";

// How long Section 2's view and mode switches, coverage bars, chips and highlights take, and how they ease.
const MORPH_MS = 360;
const MORPH_EASING = "cubic-bezier(0.25, 0.8, 0.25, 1)";
// Every fold (a section, a step, a group in section 1) takes this long and eases this way.
export const FOLD_MS = MORPH_MS;
// A level bar's levels to a row (Wanted.js levelBar, Books.js's prior work bar, rollLevelBar).
export const LEVELS_PER_ROW = 5;
// How far a Section 4 step draws outside its box on the left and top (its circle on the rail, the badge): kept unclipped while it folds or morphs.
export const STEP_OVERHANG = 40;
export const FOLD_EASING = MORPH_EASING;

// How every view switch hides what goes (Section 2's Cards / Slots / List, Section 4's Steps / Slots / Tree). What comes is never faded in over
// what goes: two partly see-through layers add up to less than one, so the screen dips ("fades out, then appears"). What comes is drawn whole and
// is uncovered as its box grows; what goes is a copy laid over it, and the copy is the only thing that fades. (A new part with nothing going
// away from its place may still fade in.)
const COVER_FADE = 0.5; // how much of a morph the covering copy takes to fade
function fadeOutCover(copy, duration) {
    return copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: duration * COVER_FADE, easing: "ease-in-out", fill: "forwards" });
}

// One owner of the page's scroll at a time. `holdScroll` and `keepInPlace` each put the scroll back where it belongs, frame by frame, while
// boxes ease: a new hold ends the one before it (two of them fought every frame), and the reader takes it back at once (a wheel, a touch, a
// key, a press on the scrollbar). A hold lasts while the animations in its `root` run (never past `cap` ms, never less than `min` ms), so
// no number has to guess how long they take. Returns a promise of whether it ran its course (false: the reader or a newer hold ended it).
let scroll_hold = null;
const RELEASE_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"];
const easingIn = root => root.getAnimations({ subtree: true }).some(a => a.playState !== "finished" && a.playState !== "idle" && Number.isFinite(a.effect?.getComputedTiming().endTime));
function takeScroll(frame, { root = document.body, min = 0, cap = MORPH_MS * 3 } = {}) {
    releaseScroll();
    return new Promise(resolve => {
        const start = performance.now();
        let id = 0;
        const stop = natural => {
            cancelAnimationFrame(id);
            for (const type of RELEASE_EVENTS) removeEventListener(type, release, true);
            if (scroll_hold === release) scroll_hold = null;
            resolve(natural);
        };
        const release = () => stop(false);
        for (const type of RELEASE_EVENTS) addEventListener(type, release, { capture: true, passive: true });
        scroll_hold = release;
        const tick = () => {
            if (frame() === false) return stop(true);
            const ran = (performance.now() - start) / SLOW; // (a clock, not a timer: slowed by hand)
            if (ran >= cap || (ran >= min && ran > 0 && !easingIn(root))) return stop(true);
            id = requestAnimationFrame(tick);
        };
        tick();
    });
}
// Lets go of the scroll (before a scroll of its own: a hold would undo it).
export const releaseScroll = () => scroll_hold?.();

// Holds the page's scroll at `y` (or at the page's new foot, when the page got shorter than that) while the boxes in `root` ease: while a
// box eases smaller, iPhone Safari (WebKit) let the scroll fall well past the foot (to the very top at the page's end).
export function holdScroll(y, root = document.body) {
    if (!motionOk()) return Promise.resolve(true);
    return takeScroll(() => {
        const want = Math.max(0, Math.min(y, document.documentElement.scrollHeight - innerHeight));
        if (Math.abs(scrollY - want) > 1) scrollTo(scrollX, want);
    }, { root });
}

// `timing` (optional): { duration, easing } to slide with instead of a fold's. The same ease as easeHeight (one owner per box).
export function growSmoothly(element, from, timing = null) {
    easeHeight(element, from, timing || {});
}

// A tooltip line (or a typed preview's) opening or closing, the box that holds it easing with it (Wanted.js renderItem's preview), and the
// tooltip's width sliding (slideWidth): one timing, so the three move together; a line fades in a little longer than it opens.
export const LINE_TIMING = { duration: 250, easing: "ease-out" };
const LINE_FADE = { duration: 350, easing: "ease-out" };

// Inline styles set for the time of an animation and then put back as they were (not blanked: a value the element or another caller had
// stays). Returns what puts them back (runs once). Every helper here that clips or fixes a box while it moves goes through it.
export function styleWhile(el, styles) {
    const had = {};
    for (const name of Object.keys(styles)) had[name] = el.style[name];
    Object.assign(el.style, styles);
    let done = false;
    return () => { if (done) return; done = true; Object.assign(el.style, had); };
}

// A copy laid where something was, for show only (absolute at `rect`, in `parent`'s coordinates, no pointer), playing `animate(copy)` (or the
// keyframes `frames`, held at their end) and removed once it has. `extra`: more styles for it (a clip, a transform origin).
export function ghostAt(parent, copy, rect, frames, timing, extra = {}) {
    copy.setAttribute("aria-hidden", "true");
    Object.assign(copy.style, { position: "absolute", left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px", margin: "0", pointerEvents: "none", ...extra });
    parent.append(copy);
    const animation = typeof frames === "function" ? frames(copy) : copy.animate(frames, { ...timing, fill: "forwards" });
    afterAnimation(animation, () => copy.remove());
    return animation;
}

// Boxes opening from nothing in their own place (and fading in), or copies of boxes that went closing to nothing where they were (and fading,
// then removed), so what is below slides with them instead of jumping. Every size is read before anything is written (a read after a write
// laid the page out again, per box). `sides`: the margins, paddings and borders fold too (BOX_SIDES), so nothing is left to vanish at the end;
// false, the height alone (a tooltip line). `fade`: the opacity's own timing, longer than the height's (a line); else it fades with the height.
// Closing: `place(copy)` lays each copy back where it was first; it is marked `.leaving` and loses `data-ns` (the next redraw's snapshot,
// taken while it still closes, never takes it for a row that is there) and takes no pointer. Each clips (`overflow: clip`) while it moves.
function foldBoxes(elements, { open, timing, sides = true, fade = null, place = null }) {
    if (!motionOk()) return;
    elements = [...elements].filter(Boolean);
    if (!elements.length) return;
    if (!open) for (const copy of elements) {
        copy.classList.add("leaving");
        copy.removeAttribute("data-ns");
        copy.style.pointerEvents = "none";
        if (place) place(copy);
    }
    const sizes = elements.map(el => (sides ? boxOf(el) : { height: el.getBoundingClientRect().height + "px" }));
    const none = sides ? FOLDED : { height: "0px" };
    elements.forEach((el, index) => {
        const restore = styleWhile(el, { overflow: "clip" }); // (never over what is beside it while it moves)
        // (The opacity in the same keyframes as the height, or, with its own timing, an animation of its own.)
        const shut = fade ? none : { ...none, opacity: 0 }, shown = fade ? sizes[index] : { ...sizes[index], opacity: 1 };
        if (open) {
            afterAnimation(el.animate([shut, shown], timing), restore);
            if (fade) el.animate([{ opacity: 0 }, { opacity: 1 }], fade);
        } else {
            afterAnimation(el.animate([shown, shut], { ...timing, fill: "forwards" }), () => el.remove());
            if (fade) el.animate([{ opacity: 1 }, { opacity: 0 }], { ...fade, fill: "forwards" });
        }
    });
}

// New tooltip lines open from no height in their own place (and fade in, a little longer), so the lines below them slide down with the box,
// wherever in the list they were added.
export function openLines(lines) {
    foldBoxes(lines, { open: true, timing: LINE_TIMING, sides: false, fade: LINE_FADE });
}

// Copies of lines that went, each laid back where it was by `place(copy)`, then all fold away together (shrinking and fading).
export function closeLineCopies(copies, place) {
    foldBoxes(copies, { open: false, timing: LINE_TIMING, sides: false, place });
}

// A copy of a tooltip line that is going (rolling or folding away): for show only.
function retireLine(node) {
    node.classList.remove("fresh");
    node.setAttribute("aria-hidden", "true");
    node.removeAttribute("data-ns");
    return node;
}

// A swap that leaves the tooltip the same size (Best for Frost Walker, Protection for
// Projectile Protection): every row whose text changes rolls at once, like a counter, all in
// one direction. The old text leaves through one edge of its row (a copy laid over where it
// was; `old_lines` holds each line's text and box) while the new text comes in from the
// other, so within a row they fill it between them and never overlap. Rows are matched by
// position; unchanged rows stay still.
// The direction follows the way the text moves. First, the enchantments that stay: if they
// end up lower in the list (a line was added above them, Best for Frost Walker) the rows roll
// down; if higher (a line above them went, Sharpness for None) they roll up. Else, when one
// enchantment replaces another, up if the new one sits lower in the tooltip's fixed order
// (Frost Walker for Depth Strider: the new text rises from below, towards where it will
// live), down if higher. A change of level alone rolls up for a higher level and down for a
// lower one; anything else rolls up.
function rollLines(preview, old_lines) {
    if (!motionOk()) return;
    const tooltip = preview.querySelector(".mc-tooltip");
    if (!tooltip) return;
    const now = [...tooltip.querySelectorAll(".mc-ench[data-ns]")];
    const old_ns = new Set(old_lines.map(line => line.ns));
    const now_ns = new Set(now.map(line => line.dataset.ns));
    const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length;
    // Where an enchantment sits in the tooltip (the game's fixed order).
    const rank = ns => meta.tooltip_order.indexOf(ns);
    const coming = now.filter(line => !old_ns.has(line.dataset.ns)).map(line => rank(line.dataset.ns));
    const going = old_lines.filter(line => !now_ns.has(line.ns)).map(line => rank(line.ns));
    // How far each enchantment that stays moves in the list: old row minus new row, so a
    // positive number means it moves up.
    const moves = now.map((line, index) => old_lines.findIndex(old => old.ns === line.dataset.ns) - index)
        .filter((move, index) => old_ns.has(now[index].dataset.ns));
    const stay = moves.length ? mean(moves) : 0;
    let up = true;
    if (stay !== 0) {
        up = stay > 0;
    } else if (coming.length && going.length && mean(coming) !== mean(going)) {
        up = mean(coming) > mean(going);
    } else if (!coming.length && !going.length) {
        // The same enchantments, only levels differ.
        const changes = now.map((line, index) => Number(line.dataset.level) - Number(old_lines[index] && old_lines[index].node.dataset.level)).filter(Number.isFinite);
        up = changes.length ? mean(changes) >= 0 : true;
    }
    for (let index = 0; index < Math.max(now.length, old_lines.length); index++) {
        const line = now[index];
        const old = old_lines[index];
        if (line && old && line.textContent === old.node.textContent) continue;
        if (line) {
            // Clipped to its own row while it rolls, so it never draws over the rows beside it.
            line.style.overflow = "clip";
            afterAnimation(rollIn(line, up), () => { line.style.overflow = ""; });
        }
        if (old && old.box) ghostAt(tooltip, retireLine(old.node), old.box, ghost => rollOut(ghost, up), null, { overflow: "clip" });
    }
}

// FLIP: `el` slides from `dx`, `dy` px away (where it was drawn before a redraw) to where it is now.
// `slideBetween(el, was, now, timing)`: the same, from two rects in one coordinate space (`left`/`top`), or nothing (null) when it moved less
// than `min` px: every FLIP of the page (cards, chips, labels, the hotbar's ring, the reorders) goes through these.
export function slideBetween(el, was, now, timing, min = 1) {
    const dx = was.left - now.left, dy = was.top - now.top;
    return Math.abs(dx) < min && Math.abs(dy) < min ? null : slideFrom(el, dx, dy, timing);
}
export function slideFrom(el, dx, dy, timing) {
    return el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], timing);
}

// A counter's roll (rollLines, the cost line's words): the new text comes in from one edge of its row and the old one's copy leaves by the other,
// each clipped to the row as it goes; `up` = the new one rises from below.
const ROLL = { duration: 240, easing: "ease-in-out" };
export function rollIn(el, up) {
    return el.animate([{ transform: `translateY(${up ? 100 : -100}%)`, clipPath: up ? "inset(0 0 100% 0)" : "inset(100% 0 0 0)" }, { transform: "translateY(0)", clipPath: "inset(0 0 0 0)" }],
        { ...ROLL, fill: "backwards" });
}
export function rollOut(ghost, up) {
    return ghost.animate([{ transform: "translateY(0)", clipPath: "inset(0 0 0 0)" }, { transform: `translateY(${up ? -100 : 100}%)`, clipPath: up ? "inset(100% 0 0 0)" : "inset(0 0 100% 0)" }],
        { ...ROLL, fill: "forwards" });
}

// The tooltip is as wide as its longest line; when that changes, its width slides from the
// old one (lines stay on one line meanwhile, so the height doesn't jump).
// One slide per tooltip: a new one ends the one running first (its hold and styles, at once), so it measures the new width free of it (`from`
// is the caller's, as drawn); a rename typed fast measured the held width, did nothing, and the old slide snapped at its end.
export function slideWidth(tooltip, from, from_height = null) {
    if (!tooltip || from == null || !motionOk()) return;
    tooltip.width_slide?.end();
    const rect = tooltip.getBoundingClientRect();
    const frames = [{}, {}];
    if (Math.abs(rect.width - from) >= 1) { frames[0].width = from + "px"; frames[1].width = rect.width + "px"; }
    // `from_height`: in a swap that rolls rows (rollLines) the lines don't push the box open
    // or shut as they go, so the box's own height slides too.
    if (from_height != null && Math.abs(rect.height - from_height) >= 1) { frames[0].height = from_height + "px"; frames[1].height = rect.height + "px"; }
    if (!Object.keys(frames[0]).length) return;
    const style = tooltip.style;
    style.boxSizing = "border-box";
    style.overflow = "clip";
    style.whiteSpace = "nowrap";
    // Held at the end size until the lines closing in it (closeLines, rollLines) are gone,
    // which happens just after, so the box never flashes larger.
    const slide = tooltip.animate(frames, { ...LINE_TIMING, fill: "forwards" });
    const owner = tooltip.width_slide = {
        end: () => {
            if (tooltip.width_slide !== owner) return;
            tooltip.width_slide = null;
            slide.cancel();
            style.boxSizing = style.overflow = style.whiteSpace = "";
        }
    };
    afterAnimation(slide, () => setTimeout(owner.end, 0)); // (a task later: after the closing lines' copies, which end with it, are gone)
}

// A tooltip's enchantment lines before a redraw: `{ rect, lines: [{ ns, node, box }] }`, each line a copy (inert: nothing in it may take
// focus or be found by data-focus) and its box inside the tooltip's padding box, for `changeLines`.
export function snapshotLines(tip) {
    const rect = tip.getBoundingClientRect();
    const lines = [...tip.querySelectorAll(".mc-ench[data-ns]")].map(line => {
        const line_rect = line.getBoundingClientRect();
        const copy = inertCopy(line);
        copy.classList.remove("popover-toggle");
        return { ns: line.dataset.ns, node: copy, box: { left: line_rect.left - rect.left - tip.clientLeft, top: line_rect.top - rect.top - tip.clientTop, width: line_rect.width, height: line_rect.height } };
    });
    return { rect, lines };
}

// A redraw's change to a tooltip's lines: a swap that leaves the box the same size rolls the changed rows together (`rollLines`),
// otherwise the `fresh` lines open and the removed ones fold away (`openLines`/`closeLines`). `container` holds the tooltip.
export function changeLines(container, old_lines, fresh, same_size) {
    if (same_size) {
        rollLines(container, old_lines);
    } else {
        openLines(fresh);
        closeLines(container, old_lines);
    }
}

// Removed tooltip lines close the way new ones open: a copy stays in its place and folds away.
function closeLines(preview, old_lines) {
    if (!motionOk()) return;
    const tooltip = preview.querySelector(".mc-tooltip");
    if (!tooltip) return;
    const kept = new Set([...tooltip.querySelectorAll(".mc-ench[data-ns]")].map(line => line.dataset.ns));
    const at = new Map();
    old_lines.forEach(({ ns, node }, index) => { if (!kept.has(ns)) at.set(retireLine(node), index); });
    closeLineCopies([...at.keys()], ghost => {
        const lines = tooltip.querySelectorAll(".mc-ench");
        const before = lines[Math.min(at.get(ghost), lines.length)];
        before ? before.before(ghost) : tooltip.append(ghost);
    });
}

// What moves with a card's slot between views: the slot's wrapper (or button), a direct child of the card.
function slotUnit(card) {
    let unit = card.querySelector(".mc-slot");
    while (unit && unit.parentElement !== card) unit = unit.parentElement;
    return unit;
}

// A part of a card, by its first class (the tooltip, the head strip, the summary...).
function partName(part) {
    return part.classList[0] || part.tagName;
}

// A copy for show only: nothing in it may take focus, be found by data-focus, or be read out.
export function inertCopy(node) {
    const copy = node.cloneNode(true);
    // A copy's glints run (on the page's clock, see Dom.js keepGlintsInStep) like the original's: a clone of one paused off screen would stand still.
    for (const part of [copy, ...copy.querySelectorAll(".glint-paused")]) part.classList.remove("glint-paused");
    for (const part of copy.querySelectorAll("[data-focus], [id]")) {
        part.removeAttribute("data-focus");
        part.removeAttribute("id");
    }
    for (const part of copy.querySelectorAll("button, input, a, [tabindex]")) part.tabIndex = -1;
    copy.removeAttribute("data-focus");
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    return copy;
}

// A look-alike of the card laid out as it was (`box`: its size then), for the old contents to
// fade out in place while the real card is already drawn in its new shape. `hide_slot`: the
// slot keeps its room but is not drawn (the real slot travels on its own).
// A copy of a card for show (no key, so no lookup of the grid's cards finds it), `box` its size.
export const cardCopy = (card, box) => cardGhost(card, null, box, false);
function cardGhost(card, unit, box, hide_slot) {
    const clone = inertCopy(card);
    const index = [...card.children].indexOf(unit);
    if (hide_slot && index >= 0) clone.children[index].style.visibility = "hidden"; // its room stays, so the rest is laid out as it was
    clone.querySelectorAll(":scope > .slot-tip, :scope > .card-frame, :scope > .card-ghost").forEach(part => part.remove());
    clone.classList.remove("fresh", "flash", "highlight", "popover-open", "dragging", "drop-target", "merge-target", "drag-source", "morphing");
    for (const name of ["data-key", "data-index"]) clone.removeAttribute(name);
    clone.style.width = box.width + "px";
    clone.style.height = box.height + "px";
    return clone;
}

// A button's outline and fill, for a flyer to fade between its old look and its new (the grip has an outline in Cards and Slots, none in List).
function buttonLook(button) {
    const style = getComputedStyle(button);
    return { borderColor: parseFloat(style.borderTopWidth) > 0 ? style.borderTopColor : "rgba(0, 0, 0, 0)", backgroundColor: style.backgroundColor };
}

// A card's copy and remove buttons (by class).
const TOOLS = ["entry-tool", "entry-remove", "drag-handle"]; // (the grip too: it flies between its places like the slot, never fading; a grip hidden at rest, a mouse's, is left alone)

// Where each card was before a redraw (by entry id), for animateCards: relative to the
// grid, so only moves inside it animate (not the whole section moving with the page).
// Each also has where its slot and its other parts were and how its box looked (`slot`,
// `parts`, `chrome`), and with `ghosts` (a change of view or mode) a copy of its contents
// (`ghost`, no slot) and a way to make a whole copy (`solo`). The add bar is "add-card".
export function cardRects(box, ghosts = false) {
    const rects = new Map();
    const grid = box.querySelector(".entry-grid");
    if (!grid) return rects;
    const base = grid.getBoundingClientRect();
    const relative = rect => ({ left: rect.left - base.left, top: rect.top - base.top, width: rect.width, height: rect.height });
    const record = card => {
        // Caught mid-switch, the box is the frame still growing or shrinking, not the card.
        const frame = card.querySelector(":scope > .card-frame");
        const outline = (frame || card).getBoundingClientRect();
        const style = getComputedStyle(frame || card);
        const unit = slotUnit(card);
        return {
            ...relative(outline),
            slot: unit ? relative((card.querySelector(".mc-slot") || unit).getBoundingClientRect()) : null, // the slot itself: its wrapper can be wider (the slots view's button)
            // The copy and remove buttons (⧉ and ×), where they were: they travel to their new places on a view change (morphCard).
            tools: Object.fromEntries(TOOLS.map(name => { const b = card.querySelector("." + name); const r = b && b.getBoundingClientRect(); return [name, r && r.width >= 1 && getComputedStyle(b).visibility !== "hidden" && getComputedStyle(b).opacity !== "0" ? Object.assign(relative(r), { look: buttonLook(b) }) : null]; })),
            parts: new Map([...card.children].filter(part => part !== unit).map(part => [partName(part), relative(part.getBoundingClientRect())])),
            chrome: { background: style.backgroundColor, border: parseFloat(style.borderTopWidth) > 0 ? style.borderTopColor : "rgba(0, 0, 0, 0)", radius: style.borderTopLeftRadius, width: parseFloat(getComputedStyle(card).borderTopWidth) || 0 },
            ghost: ghosts && !frame ? cardGhost(card, unit, outline, true) : null,
            solo: ghosts ? () => cardGhost(card, unit, outline, false) : null
        };
    };
    for (const card of grid.querySelectorAll(".entry-card[data-key]")) rects.set(card.dataset.key, record(card));
    // The add card is recorded like a card (its slot, parts and look), so a view switch can morph it as the others are.
    const add = grid.querySelector(":scope > .entry-add-card");
    if (add) {
        const outline = add.getBoundingClientRect();
        rects.set("add-card", { ...record(add), solo: ghosts ? () => { const copy = inertCopy(add); copy.style.width = outline.width + "px"; copy.style.height = outline.height + "px"; return copy; } : null });
    }
    return rects;
}

// A copy of something that is gone, left where it was and fading out (then removed). `spec`: its place in the grid and `solo()`, its copy.
export function leaveInGrid(grid, spec, timing) {
    if (!spec.solo) return;
    const leaving = h("div", { class: "card-leaving", "aria-hidden": "true" }, spec.solo());
    Object.assign(leaving.style, { left: spec.left + "px", top: spec.top + "px", width: spec.width + "px", height: spec.height + "px" });
    grid.append(leaving);
    const remove = () => leaving.remove();
    afterAnimation(leaving.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.96)" }], { duration: timing.duration * 0.6, easing: "ease-in", fill: "forwards" }), remove);
}

// After a redraw, each card slides from where it was to where it is now (reordering,
// or the cards after an added or removed one), new cards fade in, and the grid's height
// slides too (growSmoothly), so nothing jumps.
// `morph`: "view" (a switch between Cards, Slots and List) or "mode" (Automatic and
// Custom: the same entries gain or lose their tools; `leaving` are old cards with no new one): see morphCard.
export function animateCards(box, old_rects, old_height, morph = false, leaving = []) {
    if (!motionOk() || !old_rects.size && !leaving.length) return;
    const grid = box.querySelector(".entry-grid");
    if (!grid) return;
    const timing = morph ? { duration: MORPH_MS, easing: MORPH_EASING } : { duration: 250, easing: "ease-out" };
    if (old_height != null) growSmoothly(grid, old_height, morph ? timing : null);
    const now_rects = cardRects(box);
    for (const card of grid.querySelectorAll(".entry-card[data-key]")) {
        const old = old_rects.get(card.dataset.key);
        if (!old) {
            card.animate([{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "none" }], { duration: 250, easing: "ease-out", delay: morph === "mode" ? MORPH_MS * 0.25 : 0, fill: "backwards" });
            continue;
        }
        const now = now_rects.get(card.dataset.key);
        if (morph) {
            morphCard(card, old, now, timing, morph);
            continue;
        }
        slideBetween(card, old, now, timing);
    }
    for (const spec of leaving) leaveInGrid(grid, spec, timing);
    const add = grid.querySelector(":scope > .entry-add-card");
    const was = old_rects.get("add-card");
    if (add && was && morph && was.chrome) {
        morphCard(add, was, now_rects.get("add-card"), timing, morph); // (its "+" slot travels and scales like every other card's)
    } else if (add && was) {
        const dy = was.top - now_rects.get("add-card").top;
        if (Math.abs(dy) >= 1) add.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], timing);
    } else if (add && morph === "mode") {
        add.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: "ease-out", delay: MORPH_MS * 0.3, fill: "backwards" });
    } else if (!add && was && morph === "mode") {
        leaveInGrid(grid, was, timing);
    }
}

// One card changing views or modes, as the game would move it: the card travels to its new
// place while its frame (an empty box, so nothing is stretched) grows or shrinks to its new
// size and look, and the slot travels and resizes on its own (it never fades).
// A change of view: the old contents fade out in place (a copy) and the new ones fade in.
// A change of mode: the parts it already had travel to their new places and only the new
// ones (the head strip, the buttons) fade in. Nothing that rests hidden (a tooltip shown
// on hover, the grip) is animated, or it would flash.
function morphCard(card, old, now, timing, how) {
    const keep = how === "mode";
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    const unit = slotUnit(card);
    // The slot scales about its own corner, wherever it sits in its wrapper.
    let origin = "0 0";
    if (unit) {
        const slot = unit.querySelector(".mc-slot") || unit;
        const inner = slot.getBoundingClientRect();
        const outer = unit.getBoundingClientRect();
        origin = `${inner.left - outer.left}px ${inner.top - outer.top}px`;
    }
    // (Where the old contents are a copy laid over the card, the new ones are simply there under it: only what has nothing going away over it fades in.)
    // (Always, even with the old contents' copy over it: the new tooltip fades in while the old one fades out, so every switch both shows it going
    // and coming; it was skipped where a copy lay over it, and then whether a tooltip faded depended on which view it came from.)
    // (A part with no box of its own, display: contents, as the add card's tooltip is in the List view, fades through its children.)
    const fading = [...card.children].flatMap(child => getComputedStyle(child).display === "contents" ? [...child.children] : [child]).filter(child => child !== unit && !TOOLS.some(name => child.classList.contains(name)) && !child.matches(".slot-tip") && getComputedStyle(child).opacity === "1" && !(keep && old.parts.has(partName(child))));
    const looks = (box, chrome) => ({ width: box.width + "px", height: box.height + "px", backgroundColor: chrome.background, borderColor: chrome.border, borderRadius: chrome.radius });
    const frame = h("div", { class: "card-frame", "aria-hidden": "true" });
    frame.style.left = frame.style.top = -now.chrome.width + "px";
    card.prepend(frame);
    card.classList.add("morphing");
    const reobserve = wakeGlints(card); // (its slot's glint keeps its place on the page's clock while the card's clip and the slot's travel move it in and out of view)
    // The card is laid out at its new size, so the new contents are uncovered as the box grows
    // (clipped to it, like the frame) and can start to fade in early instead of waiting for it.
    // (-12px at the top and left: the drag grip hangs 9px and 6px outside the card's corner, and must not be cut off meanwhile.)
    const cut = box => `inset(-12px ${now.width - box.width}px ${now.height - box.height}px -12px)`;
    const animations = [
        card.animate([{ transform: `translate(${dx}px, ${dy}px)`, clipPath: cut(old) }, { transform: "none", clipPath: cut(now) }], timing),
        frame.animate([looks(old, old.chrome), looks(now, now.chrome)], { ...timing, fill: "forwards" }) // holds its last look until the plain card replaces it
    ];
    let ghost = null;
    if (!keep && old.ghost) {
        // In the grid beside the card, not in it: inside a List or Slots card its rules (a smaller slot...) would reach the copy.
        ghost = h("div", { class: "card-ghost", "aria-hidden": "true" }, old.ghost);
        ghost.style.left = now.left + "px";
        ghost.style.top = now.top + "px";
        card.parentElement.append(ghost);
        animations.push(slideFrom(ghost, dx, dy, timing));
        // (Exactly the card's box, so the card's edge is what cuts it.)
        animations.push(ghost.animate([{ width: old.width + "px", height: old.height + "px" }, { width: now.width + "px", height: now.height + "px" }], timing));
        // Its tooltip fades from the first frame (ease-out: most of the fade early, while the card's box is still closing over it), so it is seen
        // fading as the card's edge cuts it, even into a Slots card, whose box closes most of the way in the first frames.
        animations.push(ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: timing.duration * 0.5, easing: "ease-out", fill: "forwards" }));
    }
    if (keep) {
        for (const child of card.children) {
            const was = old.parts.get(partName(child));
            const is = now.parts.get(partName(child));
            if (!was || !is || child === unit) continue;
            animations.push(slideFrom(child, was.left - is.left - dx, was.top - is.top - dy, timing));
        }
    }
    // A change of view: the copy and remove buttons travel from where they were to where they are (in the grid beside the card, in a bare card so the
    // card's button rules reach them, unfaded: the old ones are hidden in the copy of the old contents, the real new ones until the end).
    const tool_flyers = [];
    if (!keep) {
        for (const name of TOOLS) {
            const button = card.querySelector("." + name), was = old.tools?.[name], is = now.tools?.[name];
            if (!button || !was || !is) continue;
            const fly = inertCopy(button);
            const wrap = h("div", { class: "entry-card tool-fly", "aria-hidden": "true" }, fly);
            wrap.inert = true;
            wrap.style.left = is.left + "px";
            wrap.style.top = is.top + "px";
            card.parentElement.append(wrap);
            const size = box => ({ width: box.width + "px", height: box.height + "px" });
            fly.style.boxSizing = "border-box";
            animations.push(slideFrom(wrap, was.left - is.left, was.top - is.top, timing));
            animations.push(fly.animate([size(was), size(is)], timing));
            if (was.look && is.look) {
                // The flyer always has an outline (transparent where the view has none), so it can fade in or out on the way.
                fly.style.borderStyle = "solid";
                fly.style.borderWidth = "1px";
                animations.push(fly.animate([was.look, is.look], { ...timing, fill: "forwards" })); // (held: the flyer's own style is the Cards look, which would show for a moment at the end)
            }
            const in_copy = old.ghost?.querySelector("." + name);
            if (in_copy) in_copy.style.visibility = "hidden";
            button.style.visibility = "hidden";
            tool_flyers.push({ wrap, button });
        }
    }
    if (unit && old.slot && now.slot) {
        unit.style.zIndex = "2";
        const move = `translate(${old.slot.left - now.slot.left - dx}px, ${old.slot.top - now.slot.top - dy}px) scale(${old.slot.width / now.slot.width}, ${old.slot.height / now.slot.height})`;
        animations.push(unit.animate([{ transform: move, transformOrigin: origin }, { transform: "none", transformOrigin: origin }], timing));
    }
    for (const child of fading) {
        animations.push(child.animate([{ opacity: 0 }, { opacity: 1 }], { duration: timing.duration * 0.55, delay: timing.duration * 0.15, easing: "ease-out", fill: "backwards" }));
    }
    // Back to the plain card once everything has played; the timer covers a hidden tab.
    afterAnimation(animations, () => {
        reobserve();
        frame.remove();
        if (ghost) ghost.remove();
        for (const { wrap, button } of tool_flyers) { wrap.remove(); button.style.visibility = ""; }
        card.classList.remove("morphing");
        if (unit) unit.style.zIndex = "";
    });
}

// An element's box as keyframe values (its height, margins, paddings and borders), and the same all
// at zero. A box that folds away must shrink all of these, not only its height: padding and borders
// keep an element tall, and it would end its animation still that tall and then vanish with a jump.
const BOX_SIDES = ["marginTop", "marginBottom", "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"];
// (`minHeight` folds too: a phone's Enchantments row has `min-height: 44px`, which held its height at 44px while it closed or opened, so it only faded.)
const FOLDED = { height: "0px", minHeight: "0px", ...Object.fromEntries(BOX_SIDES.map(side => [side, "0px"])) };

function boxOf(element) {
    const style = getComputedStyle(element);
    return { height: element.getBoundingClientRect().height + "px", minHeight: style.minHeight === "auto" ? "0px" : style.minHeight, ...Object.fromEntries(BOX_SIDES.map(side => [side, style[side]])) };
}

// A section opening or closing: its body, and the gap under its heading, slide to or from no
// height. Opening applies the new state first (`apply` shows the body), then slides it open; closing
// slides first and applies at the end (`apply` hides the body), with the arrow already turned
// (`.closing`). Both sizes are fixed while it slides, since on a wide screen section 4's card and body
// stretch to fill the column. A second toggle mid-slide finishes the first at once.
export function slideSection(card, closing, apply) {
    const body = card.querySelector(":scope > .section-body");
    const head = card.querySelector(":scope > h2, :scope > .section-head");
    const gapOf = () => parseFloat(getComputedStyle(head).marginBottom) || 0;
    // A second toggle mid-slide turns it back from where it is drawn (its height, gap and fade), as a <details> fold does, instead of
    // jumping to the first slide's end and starting the other way from there.
    const drawn = card.finishSlide && body && head && motionOk()
        ? { height: body.getBoundingClientRect().height, gap: gapOf(), opacity: Number(getComputedStyle(body).opacity) }
        : null;
    if (card.finishSlide) card.finishSlide();
    if (!motionOk() || !body || !head) return apply();
    let from = { height: body.getBoundingClientRect().height, gap: gapOf(), opacity: 1 };
    let to = { height: 0, gap: 0, opacity: 0 }, reobserve_body = () => {};
    if (closing) {
        card.classList.add("closing");
    } else {
        apply();
        reobserve_body = wakeGlints(body);
        to = { height: body.getBoundingClientRect().height, gap: gapOf(), opacity: 1 };
        from = { height: 0, gap: 0, opacity: 0 };
    }
    if (drawn) from = drawn;
    const fixed = [card, body];
    for (const element of fixed) element.style.flex = "none";
    body.style.overflow = "clip";
    const animations = [
        body.animate([{ height: from.height + "px", opacity: from.opacity }, { height: to.height + "px", opacity: to.opacity }], { duration: FOLD_MS, easing: FOLD_EASING }),
        head.animate([{ marginBottom: from.gap + "px" }, { marginBottom: to.gap + "px" }], { duration: FOLD_MS, easing: FOLD_EASING })
    ];
    card.finishSlide = afterAnimation(animations, () => {
        card.finishSlide = null;
        for (const animation of animations) animation.cancel();
        for (const element of fixed) element.style.flex = "";
        body.style.overflow = "";
        card.classList.remove("closing");
        reobserve_body();
        if (closing) apply();
    });
}

// A box that has just appeared opens from no height and fades in; one that has gone (a copy of it,
// laid where it was) closes the same way, so what follows slides with it.
// A whole box opening from nothing, or a copy of one closing where it was (foldBoxes, with its margins, paddings and borders).
const openBox = (element, duration, easing) => foldBoxes([element], { open: true, timing: { duration, easing } });
const closeBox = (copy, duration, easing) => foldBoxes([copy], { open: false, timing: { duration, easing } });

// Custom's coverage chips (revealBar) appear and (leaveBar: `old` is { box, clone }, from barSnapshot, and
// the copy goes under `anchor`) go this way.
export function revealBar(bar) {
    openBox(bar, MORPH_MS, MORPH_EASING);
}

// `copy`: false when only whether there was a bar matters (its copy is needed only when it leaves).
export function barSnapshot(bar, copy_it = true) {
    if (!bar) return null;
    if (!copy_it) return { box: null, clone: null };
    const copy = inertCopy(bar);
    copy.style.margin = "0";
    return { box: boxOf(bar), clone: copy };
}

export function leaveBar(anchor, old) {
    if (!motionOk() || !old || !anchor) return;
    const wrap = h("div", { class: "bar-leaving", "aria-hidden": "true" }, old.clone);
    anchor.after(wrap);
    // The wrapper takes the old box's size (its clone has none of its own margins), and closes.
    Object.assign(wrap.style, old.box);
    closeBox(wrap, MORPH_MS, MORPH_EASING);
}

// The coverage chips of a folded "All n reached" menu roll out of its chip (rollChipsIn, after the redraw that shows them; `old_height` is the
// strip's height before) and back into it (rollChipsOut, then `done` redraws), all at once.
function chipRows(strip) {
    const summary = strip.querySelector(".cover-chip.summary");
    const chips = [...strip.querySelectorAll(".cover-chip.ok:not(.summary)")].map(chip => ({ chip }));
    return { summary, chips };
}

// How far a chip sits from the summary chip: the ones on its row slide out from under it,
// the rows below drop from its row.
const CHIP_ROLL_MS = FOLD_MS; // "All N reached" opening or closing: the same timing as every fold and view switch
function fromSummary(summary, chip) {
    const from = summary.getBoundingClientRect();
    const box = chip.getBoundingClientRect();
    // (Straight from the summary's centre to the chip's: every chip comes out of, or goes back into, the summary on a line of its own.)
    return { dx: from.left + from.width / 2 - (box.left + box.width / 2), dy: from.top + from.height / 2 - (box.top + box.height / 2) };
}

export function rollChipsIn(strip, old_height) {
    if (!motionOk()) return;
    const { summary, chips } = chipRows(strip);
    if (!summary || !chips.length) return;
    // All at once, eased like a fold: each chip travels in a straight line out of the summary while the strip grows with them.
    growSmoothly(strip, old_height, { duration: CHIP_ROLL_MS, easing: MORPH_EASING });
    for (const { chip } of chips) {
        const { dx, dy } = fromSummary(summary, chip);
        chip.animate([{ opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(0.8)` }, { opacity: 1, transform: "none" }], { duration: CHIP_ROLL_MS, easing: MORPH_EASING });
    }
}

export function rollChipsOut(strip, done) {
    const { summary, chips } = chipRows(strip);
    if (!motionOk() || !summary || !chips.length) return done();
    const open = strip.getBoundingClientRect().height; // (as drawn: mid-way through the opening roll too)
    strip.ease_height?.end(); // (that roll's ease ends first: it held the height, and its end cleared this one's clip)
    for (const { chip } of chips) chip.style.display = "none";
    const closed = strip.getBoundingClientRect().height;
    for (const { chip } of chips) chip.style.display = "";
    strip.style.overflow = "clip";
    strip.style.pointerEvents = "none";
    // All at once, the reverse of opening: each chip goes back into the summary in a straight line while the strip shrinks.
    const animations = [strip.animate([{ height: open + "px" }, { height: closed + "px" }], { duration: CHIP_ROLL_MS, easing: MORPH_EASING, fill: "forwards" })];
    for (const { chip } of chips) {
        const { dx, dy } = fromSummary(summary, chip);
        animations.push(chip.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(0.8)` }], { duration: CHIP_ROLL_MS, easing: MORPH_EASING, fill: "forwards" }));
    }
    afterAnimation(animations, done); // (the redraw then replaces the strip, and its held look with it)
}

// A "Pick one" group's chosen row when it appears (None to an enchantment) opens from no height
// and fades in; when it goes (an enchantment to None) a copy of it (`copy`, from inertCopy)
// closes the same way where it was, so the group and what follows slide with it.
export function openRow(row) {
    openBox(row, 300, "ease-out");
}

export function closeRow(parent, copy) {
    if (!motionOk()) return;
    parent.append(copy);
    closeBox(copy, 300, "ease-out");
}

// The coverage chips (Custom mode) when what they say changes: a chip that goes from amber to green
// (or back) crosses over from a copy of its old self, the others slide to their new places, new
// ones fade in, gone ones (folded away, or removed) fade out where they were, the ring fills or
// empties, and the strip grows or shrinks. chipSnapshot before the redraw, animateChips after it.
// Each enchantment's chip, and the summary ("All 7 reached"), which slides like them (its text changes in place).
const CHIPS = ".cover-chip[data-ns], .cover-chip.summary";
const chipKey = chip => chip.dataset.ns || "summary";
export function chipSnapshot(strip) {
    const snap = { height: 0, chips: new Map(), ring: null };
    if (!strip) return snap;
    const base = strip.getBoundingClientRect();
    snap.height = base.height;
    for (const chip of strip.querySelectorAll(CHIPS)) {
        const box = chip.getBoundingClientRect();
        snap.chips.set(chipKey(chip), {
            short: chip.classList.contains("short"), left: box.left - base.left, top: box.top - base.top, width: box.width, height: box.height, copy: inertCopy(chip)
        });
    }
    const fill = strip.querySelector(".ring-fill");
    if (fill) snap.ring = fill.getAttribute("stroke-dasharray");
    return snap;
}

// A copy of a chip as it was, laid over where it was (in the strip, which is positioned) for the animation to move or fade.
function leavingChip(strip, was) {
    const ghost = h("span", { class: "chip-leaving", "aria-hidden": "true" }, was.copy);
    Object.assign(ghost.style, { left: was.left + "px", top: was.top + "px", width: was.width + "px", height: was.height + "px" });
    was.copy.style.margin = "0";
    strip.append(ghost);
    return ghost;
}

export function animateChips(strip, old) {
    if (!motionOk() || !old.chips.size && old.ring == null) return;
    const timing = { duration: 320, easing: MORPH_EASING };
    if (old.height) growSmoothly(strip, old.height, timing);
    const base = strip.getBoundingClientRect();
    const seen = new Set();
    for (const chip of strip.querySelectorAll(CHIPS)) {
        const was = old.chips.get(chipKey(chip));
        seen.add(chipKey(chip));
        if (!was) {
            chip.animate([{ opacity: 0, transform: "scale(0.85)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "ease-out", fill: "backwards", delay: 60 });
            continue;
        }
        const box = chip.getBoundingClientRect();
        const dx = was.left - (box.left - base.left);
        const dy = was.top - (box.top - base.top);
        const changed = was.short !== chip.classList.contains("short");
        if (!changed) {
            slideBetween(chip, was, { left: box.left - base.left, top: box.top - base.top }, timing);
            continue;
        }
        // A chip that changed state crosses over: a copy of the old one travels to the new place and fades
        // out while the new one travels and fades in. Its width is never animated: that would move every
        // chip after it, and the slides above would end up somewhere else.
        chip.animate([{ transform: `translate(${dx}px, ${dy}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], timing);
        const ghost = leavingChip(strip, was);
        const remove = () => ghost.remove();
        afterAnimation(ghost.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${-dx}px, ${-dy}px)`, opacity: 0 }], timing), remove);
    }
    // Chips that are no longer there fade out where they were.
    for (const [ns, was] of old.chips) {
        if (seen.has(ns)) continue;
        const ghost = leavingChip(strip, was);
        const remove = () => ghost.remove();
        afterAnimation(ghost.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.85)" }], { duration: 220, easing: "ease-in", fill: "forwards" }), remove);
    }
    const fill = strip.querySelector(".ring-fill");
    if (fill && old.ring != null && old.ring !== fill.getAttribute("stroke-dasharray")) {
        fill.animate([{ strokeDasharray: old.ring }, { strokeDasharray: fill.getAttribute("stroke-dasharray") }], { duration: 420, easing: MORPH_EASING });
    }
}

// The highlight of a segmented switch (Automatic | Custom, Cards | Slots | List) slides
// to the button just chosen: pillRects before the redraw, slidePills after it.
export function pillRects(box) {
    const rects = new Map();
    for (const switcher of box.querySelectorAll(".segmented")) {
        const chosen = switcher.querySelector("button.selected");
        if (!chosen) continue;
        const outer = switcher.getBoundingClientRect();
        const inner = chosen.getBoundingClientRect();
        rects.set(switcher.classList[1], { left: inner.left - outer.left - switcher.clientLeft, width: inner.width });
    }
    return rects;
}

export function slidePills(box, old) {
    if (!motionOk()) return;
    for (const switcher of box.querySelectorAll(".segmented")) {
        const was = old.get(switcher.classList[1]);
        const chosen = switcher.querySelector("button.selected");
        if (!was || !chosen) continue;
        const outer = switcher.getBoundingClientRect();
        const inner = chosen.getBoundingClientRect();
        const now = { left: inner.left - outer.left - switcher.clientLeft, width: inner.width };
        if (Math.abs(was.left - now.left) < 1 && Math.abs(was.width - now.width) < 1) continue;
        const pill = h("span", { class: "seg-pill", "aria-hidden": "true" });
        pill.style.left = now.left + "px";
        pill.style.width = now.width + "px";
        switcher.prepend(pill);
        switcher.classList.add("sliding");
        const finish = () => { pill.remove(); switcher.classList.remove("sliding"); };
        afterAnimation(pill.animate([{ left: was.left + "px", width: was.width + "px" }, { left: now.left + "px", width: now.width + "px" }], { duration: MORPH_MS, easing: MORPH_EASING }), finish);
    }
}

// Scrolls just far enough to show `el` (down to `bottom_el`'s foot: a card and the menu under it), never its top under what sticks over it (the
// item bar, and the element's own scroll margin: a step's is the step hotbar's height), `margin` px clear of the edges. `up`: false, it only
// ever scrolls down (ticking a step reveals the next one below, never an earlier one). Lets go of any scroll hold first.
export function revealInView(el, { bottom_el = el, margin = 0, up = true } = {}) {
    const top = el.getBoundingClientRect().top, bottom = bottom_el.getBoundingClientRect().bottom;
    const ceiling = stickyTop() + (parseFloat(getComputedStyle(el).scrollMarginTop) || 0) + margin;
    let move = 0;
    if (top < ceiling) move = up ? top - ceiling : 0;
    else if (bottom > innerHeight - margin) move = Math.min(bottom - innerHeight + margin, top - ceiling);
    if (Math.abs(move) <= 1) return;
    releaseScroll();
    scrollBy({ top: move, behavior: scrollBehavior() });
}
export const revealBelow = card => revealInView(card, { up: false });

// Runs `redraw` (which rebuilds the steps), then scrolls so the element matching `selector` is where it was on screen. Ticking or folding a
// step folds or unfolds others too (ticking one ticks the steps it needs), which moves everything below them; without this the list would
// jump, and the old scroll position would land somewhere else. `eased`: the boxes in `root` ease to their new heights, so the element is held
// there frame by frame until they end. Returns the hold's promise (true once it has run its course; false when the reader scrolled).
export function keepInPlace(selector, redraw, eased = false, root = document.body) {
    releaseScroll();
    const before = document.querySelector(selector);
    const top = before ? before.getBoundingClientRect().top : null;
    redraw();
    if (top == null) return Promise.resolve(true);
    // Moves the scroll so the element is back at `top`; false when it is gone.
    const follow = () => {
        const after = document.querySelector(selector);
        if (!after) return false;
        const shift = after.getBoundingClientRect().top - top;
        if (Math.abs(shift) >= 1) scrollBy(0, shift);
        return true;
    };
    if (!follow() || !eased || !motionOk()) return Promise.resolve(true);
    return takeScroll(follow, { root });
}

// Keeps the element matching `selector` where it is on screen (`top`, read before a redraw) for as long as the boxes in `root` ease, and a few frames
// more (a layout that settles a frame later, such as the item bar's height). The item card above the sections grows and shrinks with its tooltip, and
// would push everything below it: the reader's place is what stays. Lets go when the reader scrolls (takeScroll).
export function holdPlace(selector, top, root = document.body) {
    return takeScroll(() => {
        const el = document.querySelector(selector);
        if (!el) return false;
        const shift = el.getBoundingClientRect().top - top;
        if (Math.abs(shift) >= 1) scrollBy(0, shift);
    }, { root, min: 50 });
}

// A level bar that changes length (switching Depth Strider, III, for Frost Walker, II, in a
// "Pick one" group) rolls: segments it gains unroll from the left, one after another, and
// segments it loses (`old_segments`, copies of the old bar's) roll up from the right end
// and are removed. `old_levels` is how many the old bar had.
export function rollLevelBar(bar, old_levels, old_segments) {
    if (!motionOk()) return;
    const segments = [...bar.querySelectorAll(".level-seg[data-level]")]; // (not the copies of the old bar's still rolling away)
    const levels = segments.length;
    if (!levels || levels === old_levels) return;
    const options = { duration: 260, easing: "ease-out", fill: "backwards" };
    const roll = [{ transform: "scaleX(0)", opacity: 0 }, { transform: "scaleX(1)", opacity: 1 }];
    const animations = [];
    // Five levels to a row. A bar that gains or loses a row (Sharpness V to Dullness X) grows or shrinks
    // smoothly, so the row, the card and everything below follow it instead of jumping. Every level that
    // comes or goes does so at the same moment (not one after another), and the bar clips while any moves.
    const old_rows = Math.ceil(old_levels / LEVELS_PER_ROW);
    const rows = Math.ceil(levels / LEVELS_PER_ROW);
    const { width, height } = segments[0].getBoundingClientRect();
    const cellAt = index => ({ left: (index % LEVELS_PER_ROW) * width, top: Math.floor(index / LEVELS_PER_ROW) * height, width, height }); // (a level's cell in the bar)
    let unclip = () => {};
    if (rows !== old_rows) {
        unclip = styleWhile(bar, { overflow: "clip" });
        animations.push(bar.animate([{ height: old_rows * height + "px" }, { height: rows * height + "px" }], { duration: 260, easing: "ease-out" }));
    }
    for (let index = old_levels; index < levels; index++) {
        segments[index].style.transformOrigin = "left center";
        animations.push(segments[index].animate(roll, options));
    }
    for (let index = levels; index < old_levels; index++) {
        const ghost = old_segments[index];
        if (!ghost) continue;
        ghost.removeAttribute("data-level");
        animations.push(ghostAt(bar, ghost, cellAt(index), [...roll].reverse(), { duration: 260, easing: "ease-in" }, { transformOrigin: "left center" }));
    }
    // The empty track after the last level fades with it: cells that were track fade out (a copy), and cells
    // that are track now fade in (cells that stay track do not move).
    // (Section 1's bar of an enchantment whose max is I is one slot with no track: Silk Touch for Fortune had laid track copies over the new segments.)
    const one_level = n => n === 1 && Boolean(bar.closest("#wanted"));
    const old_track = one_level(old_levels) ? old_levels : old_rows * LEVELS_PER_ROW;
    const new_track = one_level(levels) ? levels : rows * LEVELS_PER_ROW;
    const track = [...bar.querySelectorAll(".level-gap")];
    for (let index = levels; index < new_track; index++) {
        if (index >= old_levels && index < old_track) continue;
        const cell = track[index - levels];
        if (cell) animations.push(cell.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out", fill: "backwards" }));
    }
    for (let index = old_levels; index < old_track; index++) {
        if (index >= levels) continue;
        animations.push(ghostAt(bar, h("span", { class: "level-gap" }), cellAt(index), [{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: "ease-in" }));
    }
    afterAnimation(animations, unclip);
}

// Eases `element` from the height it had (`from`) to its new one, like a section folding (FOLD_MS, FOLD_EASING); it clips while it
// does (a folding step hides what is inside). Options: `duration`/`easing` (a fold's by default), `fade` (opacity follows a box that
// opens from or closes to nothing), `during` (runs when it starts and returns what to run when it ends).
// `overhang`: what the element draws outside its box on the sides and top, in px (a step's circle on the rail, its ring): then only the bottom edge, the
// one that moves, clips (a clip-path), instead of every edge (overflow: clip), so those parts stay on show while it eases.
// A WAAPI animation, not a CSS transition: a transition is cancelled when an ancestor is hidden for a moment (the item bar's `measure` switches
// the card to its condensed form and back), an animation is not. One ease per box: a new one ends the one before it first (its animation
// and its styles, at once), so its new height is measured free of the old ease, and the old ease's end can never undo the new one's clip
// or run its `during` restore while the new one plays. `from` is measured by the caller under the old ease, where the box is drawn, so
// nothing jumps. `.resizing` marks the box meanwhile (Style.css: what may draw past its edge, `overflow-clip-margin`).
const CLIP_MARGIN = CSS.supports("overflow-clip-margin", "1px");
// `done`: runs when it ends by itself (not when a newer ease or `end()` ends it first). Returns whether it eases at all (false: no change of
// height, or no motion).
export function easeHeight(element, from, { duration = FOLD_MS, easing = FOLD_EASING, fade = false, during, overhang = 0, done = null } = {}) {
    element.ease_height?.end();
    const to = element.getBoundingClientRect().height;
    if (Math.abs(to - from) < 1 || !motionOk()) return false;
    const reobserve = wakeGlints(element);
    element.classList.add("resizing");
    // (What the element had inline before is put back at the end, not blanked: a caller's own clip, the view switch's, stays.)
    const had = { overflow: element.style.overflow, overflowY: element.style.overflowY, overflowClipMargin: element.style.overflowClipMargin, clipPath: element.style.clipPath };
    if (overhang) {
        element.style.clipPath = `inset(-${overhang}px -${overhang}px 0 -${overhang}px)`;
        // A clip-path cuts only the painting: what is inside still hung below the shrinking box in the layout, so the page kept its old
        // length to the end and then shrank at once (a 456px jump folding a step at the page's foot). Clipping the height in the layout as
        // well, with the overhang as its margin, lets the page shrink with it. (Where the margin isn't known (Safari) that would cut the parts
        // that hang over the top, so there it stays as it was.)
        if (CLIP_MARGIN) { element.style.overflowY = "clip"; element.style.overflowClipMargin = overhang + "px"; }
    } else element.style.overflow = "clip"; // (clip, not hidden: a hidden box can be scrolled, and focusing inside it scrolled it)
    const restore = during && during();
    const frame = height => ({ height: height + "px", ...(fade ? { opacity: height ? 1 : 0 } : {}) });
    const animation = element.animate([frame(from), frame(to)], { duration, easing });
    const owner = {
        end: (natural = false) => {
            if (element.ease_height !== owner) return;
            element.ease_height = null;
            animation.cancel();
            element.classList.remove("resizing");
            Object.assign(element.style, had);
            if (restore) restore();
            reobserve();
            if (natural && done) done();
        }
    };
    element.ease_height = owner;
    afterAnimation(animation, () => owner.end(animation.playState === "finished"));
    return true;
}

// A summary's click: fold its `<details>` with the shared slide (foldDetails) instead of the browser's own jump. `remember(open)` saves the new state at
// once (a closing slide only sets `open` at its end). Every fold-away box in section 1 takes its clicks from here.
export function foldClick(remember) {
    return event => {
        event.preventDefault();
        const details = event.currentTarget.parentElement;
        const open = !foldTarget(details);
        remember(open);
        foldDetails(details, open);
    };
}

// Whether a `<details>` is open or, while it slides, where it is heading (a click mid-slide reverses it).
export const foldTarget = details => (details.wantOpen === undefined ? details.open : details.wantOpen);

// A `<details>` opening or closing the way a section does: its box slides between the closed and the open height. Closing
// keeps the content shown until the end; `inside` (details nested in it) close then too, out of sight. Returns nothing; with no motion it
// just sets `open`. A box whose content is made only when it opens (the conflict graph) sets `details.beforeFold(open)`: it runs first, so the content
// is there when the slide measures the box, however the fold was asked for (a click on its summary, Expand groups).
// iPhone browsers (WebKit) can keep a closed <details> inside another at the height it had open, an empty space, once the outer one opens again:
// taking each closed one out of the layout for a moment makes it measure itself anew.
function relayoutClosed(details) {
    for (const nested of details.querySelectorAll("details:not([open])")) {
        const display = nested.style.display;
        nested.style.display = "none";
        void nested.offsetHeight;
        nested.style.display = display;
    }
}

// Opens or closes a `<details>` at once, ending any slide it is in (the boxes inside one that folds, which just follow it).
export function setFoldNow(details, open) {
    details.ease_height?.end();
    details.wantOpen = undefined;
    details.open = open;
}

// The slide is `easeHeight`'s (one owner per box, its clip, `.resizing`, the glints woken): a second click mid-slide ends it where it is drawn and
// eases back from there (nothing snaps), a click the same way changes nothing, and only a slide that ends by itself settles (`done`): one turned
// back, or ended by setFoldNow, leaves the box to what ended it.
export function foldDetails(details, open, inside = []) {
    if (foldTarget(details) === open) return;
    const from = details.getBoundingClientRect().height; // (as drawn: mid-slide too)
    details.ease_height?.end();
    if (details.beforeFold) details.beforeFold(open);
    details.wantOpen = open; // where it is heading, for a second click mid-slide (foldTarget)
    // The boxes inside close first, while this one is still drawn: iPhone browsers (WebKit) don't lay out a <details> closed while it is hidden in a closed
    // one, so it kept its open height and reopened as an empty space.
    // (Every way out ends here, so `wantOpen` lives only while a slide runs: a stale one outlived a fold with no motion, and a box later opened
    // or closed by a script answered foldTarget with the old state.)
    const settle = () => { details.wantOpen = undefined; if (!open) for (const nested of inside) setFoldNow(nested, false); details.open = open; if (open) relayoutClosed(details); };
    if (!motionOk()) return settle();
    // Measured at its new height (a closing box measured closed, then shown again while it slides: its content stays drawn until the end).
    details.open = open;
    if (open) relayoutClosed(details);
    // (`contain: paint` while it slides: Chrome's `overflow: clip` on a <details> cuts the painting but not the page's length, so a box sliding
    // shut kept the page long to the end, and the scroll then fell all at once: thousands of pixels at Collapse all.)
    const during = () => {
        const restore = styleWhile(details, { contain: "paint" });
        if (!open) details.open = true;
        return restore;
    };
    const easing = easeHeight(details, from, { done: settle, during });
    if (!easing) settle();
}

// Section 4 switching between Steps, Slots and Tree (or Compact): each step travels from where it was to where it is
// now, as Section 2's cards do between Cards, Slots and List. The step's box (an empty frame, so nothing is stretched)
// grows or shrinks to its new size and look while the slots glide and scale to their new places, the old contents (a
// copy) fade out and the new ones fade in; the rail, the round labels and the tree's branches fade in on their own.
// A Steps card, a Compact Steps card and a Tree line are the same step (`data-step-card`).

// What travels with a step by name: the "+", the arrow, the cost, the rail's node and the head (Steps, Slots share all of these). The item icons are
// not here: each is its own flyer (morphView), matched by item (`data-node`) across all three views.
const STEP_BITS = { node: ".step-node", head: ".step-head", op: ".anvil-op", arrow: ".arrow-glyph", cost: ".anvil-cost" };
function stepSlots(box) {
    const found = new Map();
    if (!box.classList.contains("tree-line")) {
        for (const [name, selector] of Object.entries(STEP_BITS)) {
            const bit = box.querySelector(selector);
            if (bit) found.set(name, bit);
        }
    }
    return found;
}

const chromeOf = style => ({
    background: style.backgroundColor, border: parseFloat(style.borderTopWidth) > 0 ? style.borderColor : "rgba(0, 0, 0, 0)",
    radius: style.borderTopLeftRadius, width: parseFloat(style.borderTopWidth) || 0
});

// The steps as they are before the view changes: a copy of the whole box to fade out, where it was, and each step's box
// and slots (by step number) with the matching parts of the copy. Nothing in the copy may be found as a step, a tick box
// or a link to a card (the real ones are what the page and the tests look up).
// Everything a switch lays over the scroller (the old view's copies, the frames, the flyers) borrows the classes and attributes of the parts it copies
// (`.tree-caption`, `[data-node]`...). Every lookup of what is really in the view goes through here, which leaves the overlay out, so the switch can never
// take its own flyers for the new view's parts (and fly a flyer). The overlay is marked `.view-overlay`.
const real = (scroller, selector) => [...scroller.querySelectorAll(selector)].filter(el => !el.closest(".view-overlay"));

// Where a thing that a view hides (inside a folded step, or under a folded Tree line) goes to or comes from: a point in the card or line that holds it
// (a little in from its left, a line down), relative to `origin`; or null if even that is not shown.
function hostPoint(el, origin) {
    let host = el.closest(".tree-line, [data-step-card]");
    while (host) {
        const r = host.getBoundingClientRect();
        if (r.width >= 1 && r.height >= 1) return { left: r.left - origin.left + 16, top: r.top - origin.top + Math.min(r.height / 2, 20) };
        const list = host.closest("ul.tree-children");
        host = list ? list.parentElement.querySelector(":scope > .tree-line") : null;
    }
    return null;
}

// Where the Tree's lines are, relative to `base`: per shown branch list (`ul.tree-children`, its upright drawn by its left border), the upright's x, top and
// bottom (the last child's stub, below which the line is masked), and each child's stub's y (Style.css: 18px down each child, 12px left of it).
// A Tree line's words, where each is drawn and how it looks, in its tooltip and in its compact caption (`data-word`: an enchantment, or "name"), each part
// null where it is not shown. A word's place is its glyphs' (a Range), not its box, whose line spacing differs between the two.
const WORD_PAD = 40; // (room left of a flying word for its "+")
function treeWords(line, base) {
    const rel = r => ({ left: r.left - base.left, top: r.top - base.top, width: r.width, height: r.height });
    const part = holder => {
        if (!holder) return null;
        const box = holder.getBoundingClientRect();
        if (box.width < 1 || box.height < 1) return null;
        const words = new Map();
        for (const el of holder.querySelectorAll("[data-word]")) {
            const range = document.createRange();
            range.selectNodeContents(el);
            const r = range.getClientRects()[0];
            if (!r || r.width < 1) continue;
            const look = getComputedStyle(el), before = getComputedStyle(el, "::before");
            // (The comma after it, the caption's or the tooltip's where it shows (a narrow window's Tree hides them): part of the word as it flies.)
            const next = el.nextElementSibling;
            const sep = next && (next.classList.contains("cap-sep") || next.classList.contains("ench-sep")) && getComputedStyle(next).display !== "none" ? next.textContent : "";
            const plus = el.classList.contains("changed") && before.content && before.content !== "none" ? { text: before.content.slice(1, -1), color: before.color, shadow: before.textShadow } : null;
            words.set(el.dataset.word, { rect: rel(r), text: el.textContent, sep, size: parseFloat(look.fontSize), family: look.fontFamily, color: look.color, shadow: look.textShadow, plus });
        }
        return { rect: rel(box), words };
    };
    return { tip: part(line.querySelector(":scope > .tree-tooltip")), cap: part(line.querySelector(":scope > .tree-caption")) };
}
// Each Tree child's stub (and the last child's end of the upright) goes at the middle of its own item icon: `--stub-y` on the node, from its top. (A
// line is as tall as its tooltip, and the icon is centred on it, so a fixed place was off by up to the tooltip's half height on a phone.)
// All are read first, then only the ones that changed are written: a write between two reads made the browser lay the tree out again for each node.
export function placeTreeStubs(root) {
    const places = [];
    for (const node of root.querySelectorAll(".tree-children > .tree-node")) {
        const slot = node.querySelector(":scope > .tree-line > .tree-slot");
        if (!slot) continue;
        if (slot.offsetHeight < 1) continue;
        // (By offsets, not boxes: a view switch moves the lines with transforms meanwhile, and the stub is for where they rest.)
        let y = slot.offsetHeight / 2;
        for (let el = slot; el && el !== node; el = el.offsetParent) y += el.offsetTop;
        places.push([node, Math.round(y - 0.5) + "px"]);
    }
    for (const [node, value] of places) if (node.style.getPropertyValue("--stub-y") !== value) node.style.setProperty("--stub-y", value);
}
function treeLines(scroller, base) {
    placeTreeStubs(scroller);
    return real(scroller, "ul.tree-children").filter(ul => ul.getClientRects().length && ul.getBoundingClientRect().height >= 1).map(ul => {
        const r = ul.getBoundingClientRect();
        const kids = [...ul.children].filter(li => li.matches(".tree-node"));
        const stubs = kids.map(li => li.getBoundingClientRect().top - base.top + (parseFloat(getComputedStyle(li, "::before").top) || 18));
        const stub = kids[0] ? getComputedStyle(kids[0], "::before") : null; // (narrower on a phone)
        // Each stub's own item icon (the icon on its child's line) and where the stub is from it; and the upright's top from its parent's icon.
        const iconOf = li => li && li.querySelector(":scope > .tree-line [data-node]");
        const offset = (icon, x, y) => { if (!icon) return null; const q = icon.getBoundingClientRect(); return { id: icon.dataset.node, dx: x - (q.left - base.left), dy: y - (q.top - base.top) }; };
        const x = r.left - base.left;
        return {
            x, top: r.top - base.top, bottom: stubs.length ? stubs[stubs.length - 1] + 1 : r.bottom - base.top, stubs, stub_width: stub ? parseFloat(stub.width) || 10 : 10,
            by_icon: kids.map((li, k) => offset(iconOf(li), x, stubs[k])), parent: offset(iconOf(ul.closest(".tree-node")), x, r.top - base.top)
        };
    });
}

// The layers of a Section 4 view switch, in the scroller's own stacking order: the cards' frames, then (between Steps and Slots) the old copy, then
// the anvil panels' frames, so a panel covers the old text it passes over; the captions under the tooltips that cover them; the copies of boxes;
// the flyers (icons, chevrons, words, the result's riders) over all. Between other views the old copy is over the new view and fades.
const VIEW_Z = { card_frame: "-3", copy_under: "-2", panel_frame: "-1", caption: "1", clone: "2", copy_over: "2", flyer: "3" };
// What every copy laid in the switch's layer is given: placed by its own box (`left`/`top`/size set by the caller), never laid out by the layer.
// (Its size is the one given, whatever its container: no limit of the page's own layout, a max-width or a flex share, is left on a clone.)
const FLYER = { position: "absolute", margin: "0", pointerEvents: "none", visibility: "visible", maxWidth: "none", maxHeight: "none", minWidth: "0", minHeight: "0", flex: "none" };

// A view switch in progress (`current_morph`): what it laid over the page, every animation it started and what undoes each, and one clock for
// all that is placed frame by frame. Each frame the "lead" parts (a step's result icon circling its arrow) read, then write; then where every
// icon's copy is drawn is read once (`at.icon(id)`, in the layer's coordinates); then the "follow" parts (tooltips riding their icon, flying words,
// the tree's lines) write from that. (Each part had its own frame loop, reading the layout after the others' writes: a layout of the page per part
// per frame.) It ends once all its animations have (or at once, `end()`, when the next switch begins), running its cleanups once, last first.
let current_morph = null;
function viewMorph(scroller, layer) {
    const m = {
        layer, animations: [], cleanups: [], lead: [], follow: [], ended: false, frame: 0,
        add(...animations) { for (const animation of animations.flat()) if (animation) m.animations.push(animation); return animations[0]; },
        onEnd(fn) { m.cleanups.push(fn); },
        // `part`: for "lead", { read() -> what it measured or null (done), write(measured) }; for "follow", a function of `at`.
        onFrame(part, phase = "follow") { m[phase].push(part); },
        tick() {
            if (m.ended) return;
            const reads = m.lead.map(part => part.read());
            m.lead.forEach((part, index) => { if (reads[index]) part.write(reads[index]); });
            if (!m.follow.length || !layer.isConnected) return;
            const base = layer.getBoundingClientRect(), icons = new Map();
            for (const el of layer.querySelectorAll("[data-fly-icon]")) {
                if (icons.has(el.dataset.flyIcon)) continue;
                const q = el.getBoundingClientRect();
                icons.set(el.dataset.flyIcon, { left: q.left - base.left, top: q.top - base.top, width: q.width, height: q.height });
            }
            const at = { icon: id => (id == null ? null : icons.get(String(id)) || null) };
            for (const part of m.follow) part(at);
        },
        start() {
            queueMicrotask(() => m.tick()); // (placed before the first paint, once the redraw that called the switch has finished its own work)
            const loop = () => { if (m.ended) return; m.tick(); m.frame = requestAnimationFrame(loop); };
            m.frame = requestAnimationFrame(loop);
            afterAnimation(m.animations, () => m.end());
        },
        end() {
            if (m.ended) return;
            m.ended = true;
            cancelAnimationFrame(m.frame);
            for (const animation of m.animations) if (animation.playState !== "finished") animation.cancel();
            for (const fn of m.cleanups.reverse()) fn();
            if (current_morph === m) current_morph = null;
        }
    };
    current_morph = m;
    return m;
}

export function viewSnapshot(scroller) {
    // A switch while the last one is still running starts from where that one ends (not from a copy of its frames and its old copy).
    current_morph?.end();
    // So does one that folds a step (its contents stay on show while it shrinks): it ends first, or they would be copied as if they stayed.
    // (Their cleanups run now, not a moment later as a cancelled animation's would: the copy below is taken at once.)
    for (const details of scroller.querySelectorAll("details")) if (details.wantOpen !== undefined) setFoldNow(details, details.wantOpen); // ("In words" folding: copied as it ends)
    for (const eased of [scroller, ...scroller.querySelectorAll(".resizing")]) eased.ease_height?.end();
    for (const animation of scroller.getAnimations({ subtree: true })) if (Number.isFinite(animation.effect.getComputedTiming().endTime)) animation.cancel();
    for (const folding of scroller.querySelectorAll(".folding")) { folding.classList.remove("folding"); folding.style.overflow = ""; }
    const base = scroller.getBoundingClientRect();
    const rel = element => { const r = element.getBoundingClientRect(); return { left: r.left - base.left, top: r.top - base.top, width: r.width, height: r.height }; };
    const copy = inertCopy(scroller);
    // A second copy, all hidden but the parts the panel holds, goes above the panel's frame (the first is under it), so those show only inside it.
    const held_copy = inertCopy(scroller);
    copy.classList.add("view-overlay");
    held_copy.classList.add("view-overlay");
    held_copy.style.visibility = "hidden";
    const twins = [...copy.querySelectorAll("[data-step-card]")];
    // Every item icon (`data-node`) with where it is, and its twin in the copy.
    const twin_icons = [...copy.querySelectorAll("[data-node]")];
    const all_icons = real(scroller, "[data-node]");
    const slot_list = all_icons.map((el, i) => {
        const rect = rel(el);
        const shown = rect.width >= 1 && rect.height >= 1;
        const line = el.closest(".tree-line");
        return { id: el.dataset.node, index: i, rect, shown, point: shown ? null : hostPoint(el, base), twin: twin_icons[i], words: shown && line ? treeWords(line, base) : null };
    });
    // The tooltips and step badges (`data-fly`) the same way: where each is (`shown`: not hidden), and its twin in the copy.
    const twin_fly = [...copy.querySelectorAll("[data-fly]")];
    const fly_list = real(scroller, "[data-fly]").map((el, i) => {
        const rect = rel(el);
        const shown = rect.width >= 1 && rect.height >= 1;
        // (A Tree tooltip's own item icon, by its place in the icon list: in a Compact <-> full Tree switch it goes with that icon.)
        const icon = el.dataset.fly.startsWith("tip:") && el.closest(".tree-line") ? all_icons.indexOf(el.closest(".tree-line").querySelector("[data-node]")) : -1;
        // (And how each of its parts is displayed as it rests: a copy laid outside the Tree loses the Tree's rules, the narrow window's hidden commas.)
        const displays = icon >= 0 ? [...el.querySelectorAll("*")].map(part => getComputedStyle(part).display) : null;
        return { id: el.dataset.fly, rect, shown, point: shown ? null : hostPoint(el, base), twin: twin_fly[i], icon, displays };
    });
    // Each step's fold chevron, by step, with its twin in the copy: it moves to its new place (morphView), it doesn't fade.
    const twin_folds = [...copy.querySelectorAll(".step-fold")];
    const fold_list = real(scroller, ".step-fold").map((el, i) => ({ step: el.closest("[data-step-card]")?.dataset.stepCard, rect: rel(el), twin: twin_folds[i] }))
        .filter(fold => fold.step && fold.rect.width >= 1 && fold.rect.height >= 1);
    // Compact Tree's captions (the one-line text beside each icon), each with the icon it sits beside.
    const twin_captions = [...copy.querySelectorAll(".tree-caption")];
    const caption_list = real(scroller, ".tree-caption").map((el, i) => ({
        rect: rel(el), twin: twin_captions[i], icon: all_icons.indexOf(el.parentElement.querySelector("[data-node]"))
    })).filter(caption => caption.rect.width >= 1 && caption.rect.height >= 1);
    const items = new Map();
    real(scroller, "[data-step-card]").forEach((box, index) => {
        const outline = rel(box);
        if (outline.width < 1 || outline.height < 1) return; // folded away
        const slots = new Map();
        for (const [role, slot] of stepSlots(box)) {
            const where = rel(slot);
            if (where.width >= 1) slots.set(role, where);
        }
        const twin = twins[index];
        // The frame draws the box while it travels; the copy keeps only what was inside.
        Object.assign(twin.style, { background: "transparent", borderColor: "transparent", boxShadow: "none" });
        // The parts that travel (the head, the node...) are hidden in the copy; one with nothing to travel to is shown again by morphStep and goes with the copy.
        const twin_bits = stepSlots(twin);
        for (const bit of twin_bits.values()) bit.style.visibility = "hidden";
        // The anvil panel (the embossed rectangle under the slots) is a shape of its own, so it morphs between Steps and Slots.
        const row = box.querySelector(":scope > .anvil-row");
        const panel = row ? rel(row) : null;
        const twin_row = twin.querySelector(":scope > .anvil-row");
        if (twin_row) Object.assign(twin_row.style, { background: "transparent", borderColor: "transparent", outlineColor: "transparent" });
        // What the panel holds that only this view has (the slot labels, the tooltips, the prior-work line), as the copy's parts with where they were.
        const held = ".anvil-row .cell-label, .anvil-row .mc-tooltip, .anvil-row .cell-meta";
        const twin_held = [...twin.querySelectorAll(held)];
        const kept = [...held_copy.querySelectorAll(held)];
        const all_held = real(scroller, held);
        const parts = [...box.querySelectorAll(held)].map((part, i) => ({ el: kept[all_held.indexOf(part)], rect: rel(part), under: twin_held[i], icon: all_icons.indexOf((part.closest(".anvil-cell") || document.body).querySelector("[data-node]")) })).filter(part => part.rect.width >= 1 && part.rect.height >= 1);
        for (const part of parts) { part.under.style.visibility = "hidden"; part.el.style.visibility = "visible"; }
        items.set(box.dataset.stepCard, { ...outline, parts, twin_bits, restoreRow: () => { if (twin_row) Object.assign(twin_row.style, { background: "", borderColor: "", outlineColor: "" }); }, chrome: chromeOf(getComputedStyle(box)), slots, twin, panel: panel && panel.width >= 1 ? { ...panel, chrome: chromeOf(getComputedStyle(row)) } : null });
    });
    for (const part of [...copy.querySelectorAll("[data-step], [data-step-card], [data-entry-link], [data-view]"), ...held_copy.querySelectorAll("[data-step], [data-step-card], [data-entry-link], [data-view]")]) {
        for (const name of ["data-step", "data-step-card", "data-entry-link", "data-view"]) part.removeAttribute(name);
    }
    for (const tip of copy.querySelectorAll(".info-tip")) tip.classList.remove("floating");
    const shared = real(scroller, ".round-label").map(rel); // the parts both timeline views have, in order
    const tree_lines = treeLines(scroller, base);
    return { copy, held_copy, slot_list, fly_list, fold_list, caption_list, tree_lines, rect: base, top: scroller.scrollTop, client: [scroller.clientWidth, scroller.clientHeight], padding: getComputedStyle(scroller).padding, items, shared, timeline: Boolean(scroller.querySelector(".rounds.timeline")) };
}

// One step's box, from where it was (`was`) to where it is (`now`), both relative to the scroller's visible box.
// `same`: between Steps and Slots (the old copy is under the panels, and each part of it goes by itself); else the old copy lies over everything and fades.
function morphStep(box, was, now, origin, timing, same, follow, m) {
    const layer = m.layer;
    const dx = was.left - now.left;
    const dy = was.top - now.top;
    // The box (and the anvil panel's) is a frame in the overlay layer, not in the card: the card's transform and clip make a layer of their own, and
    // the old copy has to sit between the frames (layers -3 and -1) to be covered by the panel and not the card. Positions are in the scroller's visible box.
    const frameOf = z => { const el = h("div", { class: "card-frame view-overlay", "aria-hidden": "true" }); el.style.cssText = `z-index: ${z}; left: 0; top: 0; width: 0; height: 0`; layer.append(el); return el; };
    const frame = frameOf(VIEW_Z.card_frame);
    const looks = (rect, chrome) => ({
        left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px",
        backgroundColor: chrome.background, borderColor: chrome.border, borderRadius: chrome.radius, borderWidth: chrome.width + "px"
    });
    // The slots that were in the old step glide and scale to their new places (about their own corner), and never fade.
    const moving = new Map();
    const matched = new Set();
    for (const [role, slot] of stepSlots(box)) {
        const before = was.slots.get(role);
        if (!before) continue;
        const after = slot.getBoundingClientRect();
        matched.add(role);
        moving.set(slot, { before, left: after.left - origin.left, top: after.top - origin.top, width: after.width, height: after.height, centred: role === "op" || role === "arrow" });
        slot.style.zIndex = slot.matches(".arrow-glyph") ? VIEW_Z.flyer : VIEW_Z.clone; // (the arrow over the cost circling it)
    }
    for (const [role, bit] of was.twin_bits) if (!matched.has(role)) bit.style.visibility = "";
    const row = box.querySelector(":scope > .anvil-row");
    const panel_rect = row && was.panel ? row.getBoundingClientRect() : null;
    const now_panel = panel_rect && panel_rect.width >= 1
        ? { left: panel_rect.left - origin.left, top: panel_rect.top - origin.top, width: panel_rect.width, height: panel_rect.height, chrome: chromeOf(getComputedStyle(row)) } : null;
    // What the new view adds beside the panel (In words, the one-line caption) is drawn above the frames (the card is a layer of its own), so it is clipped
    // to the part the panel has left uncovered, a clip that follows the panel's edge facing it; the panel seems to uncover it.
    // What only the new view has inside the panel (tooltips, slot labels, the prior-work line) appears as the panel grows, the reverse of what the old view's
    // lose: shown only where the panel has got to, and fading in.
    const arrivals = [];
    if (same && now_panel && was.panel) {
        for (const el of box.querySelectorAll(".anvil-row .cell-label, .anvil-row .mc-tooltip, .anvil-row .cell-meta")) {
            const r = el.getBoundingClientRect();
            const icon = (el.closest(".anvil-cell") || document.body).querySelector("[data-node]");
            // (A part goes with its item's icon: it starts where the icon starts, shifted by the icon's own journey.)
            if (r.width >= 1 && r.height >= 1) arrivals.push({ el, follows: follow.new.get(icon) || { dx: 0, dy: 0 }, rect: { left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height } });
        }
    }
    const reveals = [];
    if (same && now_panel) {
        for (const el of box.querySelectorAll(":scope > .step-caption, :scope > .step-words")) {
            const r = el.getBoundingClientRect();
            if (r.width >= 1 && r.height >= 1) reveals.push({ el, top: r.top - origin.top, height: r.height });
        }
    }
    box.classList.add("morphing");
    // Laid out at its new size and uncovered as the box grows (clipped to it, like the frame). The clip leaves room on
    // the left and above for the rail's node and the badge, which sit outside the box.
    const cut = size => `inset(-14px ${now.width - size.width}px ${now.height - size.height}px -${STEP_OVERHANG}px)`;
    const animations = [
        box.animate([{ transform: `translate(${dx}px, ${dy}px)`, clipPath: cut(was) }, { transform: "none", clipPath: cut(now) }], timing),
        frame.animate([looks(was, was.chrome), looks(now, now.chrome)], { ...timing, fill: "forwards" })
    ];
    for (const [slot, here] of moving) {
        // (The "+" and the arrow go by their centres: their boxes differ between the views, a 14px "+" in Compact and a whole row with the "+" centred
        // in it in a phone-width Steps card, and going by the box's corner started the sign 100px from where it was.)
        const cx = here.centred ? (here.before.width - here.width) / 2 : 0, cy = here.centred ? (here.before.height - here.height) / 2 : 0;
        const move = `translate(${here.before.left - here.left - dx + cx}px, ${here.before.top - here.top - dy + cy}px)`;
        animations.push(slot.animate([{ transform: move }, { transform: "none" }], timing));
    }
    // The arrow points at the result's icon all the way (right in Compact, down in a narrow Steps card): each frame it turns toward where that icon
    // is (its flyer while it travels). Its glide replaces its CSS turn meanwhile, so the angle is from the plain "→".
    const arrow = box.querySelector(".arrow-glyph");
    // The result's icon travels on an arc about the arrow (a circle whose centre is the arrow, wherever the arrow is on its own glide): its distance and
    // angle from the arrow ease from the old ones to the new, and the arrow turns with the angle, so it always points at the icon.
    const fly = arrow && moving.has(arrow) ? layer.querySelector(`[data-fly-result="${CSS.escape(box.dataset.stepCard)}"]`) : null;
    const clock = fly && fly.arc && fly.getAnimations()[0];
    if (clock) {
        const here = moving.get(arrow), size = arrow.getBoundingClientRect();
        const centre = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
        // The arrow's centre before and after, in the layer's coordinates (its box keeps its size: it only glides).
        const a0 = { x: here.before.left + size.width / 2, y: here.before.top + size.height / 2 }, a1 = { x: here.left + size.width / 2, y: here.top + size.height / 2 };
        const i0 = centre(fly.arc.from), i1 = centre(fly.arc.to);
        const r0 = Math.hypot(i0.x - a0.x, i0.y - a0.y), r1 = Math.hypot(i1.x - a1.x, i1.y - a1.y);
        const t0 = Math.atan2(i0.y - a0.y, i0.x - a0.x);
        let turn = Math.atan2(i1.y - a1.y, i1.x - a1.x) - t0;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn)); // the short way round
        // The arrow rests pointing right in Compact and down in Steps. Where the icon is not in that direction from it at either end (a phone-width
        // card stacks Left, Right and Result, so the result is not under the arrow), aiming at the icon would end off the resting angle and snap:
        // there the arrow turns evenly from one resting angle to the other instead.
        // (Steps turns it down only in a card 540px wide or less, the `steps` container query; Compact never does.)
        const list = box.closest(".anvil-steps");
        const steps_rest = list && list.clientWidth <= 540 ? Math.PI / 2 : 0;
        const compact_now = Boolean(box.closest(".slots-mode"));
        const rest_now = compact_now ? 0 : steps_rest, rest_was = compact_now ? steps_rest : 0;
        const off_rest = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) > 0.17; // (more than 10°)
        const by_rest = off_rest(t0, rest_was) || off_rest(t0 + turn, rest_now);
        const natural = fly.arc.to;
        const riders = [
            ...box.querySelectorAll(".anvil-cell.result .cell-label, .anvil-cell.result .mc-tooltip, .anvil-cell.result .cell-meta"),
            ...(was.parts || []).filter(part => part.icon === fly.arc.index && part.el).map(part => part.el)
        ];
        clock.effect.setKeyframes([{ opacity: 1 }, { opacity: 1 }]); // (only its clock is kept: the place is set below, frame by frame)
        // The result's label, tooltip and prior-work line pass over the cost as its icon does (the icon flies above the page): drawn over it too.
        for (const part of riders) { if (getComputedStyle(part).position === "static") part.style.position = "relative"; part.style.zIndex = VIEW_Z.flyer; }
        // The arrow's own glide is set here too, on the same line (its glide was not where the arc's centre is reckoned).
        for (const glide of arrow.getAnimations()) glide.effect.setKeyframes([{ opacity: 1 }, { opacity: 1 }]);
        // The cost goes in a straight line from its old place to its new one, eased like the rest of the switch (in step with the arrow and the icons).
        const cost = box.querySelector(".anvil-row .anvil-cost");
        const orbit = cost && moving.has(cost) ? (() => {
            const there = moving.get(cost), c = cost.getBoundingClientRect();
            const c0 = { x: there.before.left + there.before.width / 2, y: there.before.top + there.before.height / 2 }, c1 = { x: there.left + c.width / 2, y: there.top + c.height / 2 };
            for (const glide of cost.getAnimations()) glide.effect.setKeyframes([{ opacity: 1 }, { opacity: 1 }]);
            return { c0, c1 };
        })() : null;
        arrow.style.transform = "none"; // (the narrow card's own quarter turn waits for the end: meanwhile `rotate` alone turns the plain "→")
        fly.style.transformOrigin = "0 0";
        // The icon's place at a point q (0 to 1) of its path round the arrow.
        const iconAt = q => {
            const ax = a0.x + (a1.x - a0.x) * q, ay = a0.y + (a1.y - a0.y) * q;
            const angle = t0 + turn * q, r = r0 + (r1 - r0) * q;
            const w = fly.arc.from.width + (natural.width - fly.arc.from.width) * q, h = fly.arc.from.height + (natural.height - fly.arc.from.height) * q;
            return { x: ax + r * Math.cos(angle) - w / 2, y: ay + r * Math.sin(angle) - h / 2, w, h };
        };
        // Where the arrow can't follow it (a phone-width card), the icon leaves the arc for the line through the two inputs' icons (as they are drawn
        // this frame): beyond the right one, at a distance from it that changes evenly from the old to the new, so the three are always in a row and
        // it never strays further from them than at either end (it stays in the panel).
        const input = side => layer.querySelector(`[data-fly-input="${CSS.escape(box.dataset.stepCard + ":" + side)}"]`);
        const pace = by_rest && input("left") && input("right") ? { q: 0 } : null;
        const aimed = { reached: false }; // (the arrow has reached its last resting direction: it stays there)
        // The shifts set last frame on the arrow, the cost and the riders (the arrow's and the cost's start as their CSS has them: the wide card
        // centres the cost by a translate of its own): each is measured as drawn and the shift taken back, instead of clearing it to measure, which
        // made the page lay itself out again for each, every frame.
        const shiftOf = el => ownShift(el, el.getBoundingClientRect());
        let arrow_shift = shiftOf(arrow), cost_shift = orbit ? shiftOf(cost) : null, rider_shift = { x: 0, y: 0 };
        const centreOf = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2 - origin.left, y: r.top + r.height / 2 - origin.top }; };
        // Read: how far its clock has run, and where the inputs, the arrow, the cost and the riders are drawn (before anything is written this frame).
        // Null once its clock has run out or its icon is gone: the arrow is then left as the page draws it.
        const read = () => {
            if (!fly.isConnected || !arrow.isConnected || clock.playState === "finished" || clock.playState === "idle") return null;
            return {
                p: clock.effect.getComputedTiming().progress ?? 1, // eased, as the arrow's glide is
                inputs: pace ? { l: centreOf(input("left")), r: centreOf(input("right")) } : null,
                arrow: arrow.getBoundingClientRect(),
                cost: orbit ? cost.getBoundingClientRect() : null,
                riders: was.panel && now_panel ? riders.map(part => part.getBoundingClientRect()) : null
            };
        };
        const write = ({ p, inputs, arrow: arrow_at, cost: cost_at, riders: rider_at }) => {
            const ax = a0.x + (a1.x - a0.x) * p, ay = a0.y + (a1.y - a0.y) * p;
            const angle = t0 + turn * p;
            let { x, y, w, h } = iconAt(p);
            if (pace) {
                const { l, r: rgt } = inputs;
                const length = Math.hypot(rgt.x - l.x, rgt.y - l.y);
                if (pace.d0 == null) {
                    // Its distance from the right input at the start and at the end (where both icons rest in the old and the new view).
                    const start = iconAt(0), end = iconAt(1), right_end = input("right").arc?.to;
                    pace.d0 = Math.hypot(start.x + start.w / 2 - rgt.x, start.y + start.h / 2 - rgt.y);
                    pace.d1 = right_end ? Math.hypot(end.x + end.w / 2 - (right_end.left + right_end.width / 2), end.y + end.h / 2 - (right_end.top + right_end.height / 2)) : pace.d0;
                }
                if (length > 1 && p < 1) {
                    // (Eased like the inputs: at an even pace it lagged their quick start and, with the line already turned, went past its end and came
                    // back, or fell short of it until the very end.)
                    let d = pace.d0 + (pace.d1 - pace.d0) * p;
                    const ux = (rgt.x - l.x) / length, uy = (rgt.y - l.y) / length;
                    // Never below the panel's inside (the panel eases as its frame does): nearer the right input along the same line instead.
                    if (was.panel && now_panel && uy > 0.01) {
                        const bw = now_panel.chrome ? now_panel.chrome.width : 0;
                        const floor = was.panel.top + was.panel.height + (now_panel.top + now_panel.height - was.panel.top - was.panel.height) * p - bw - 2;
                        d = Math.max(0, Math.min(d, (floor - h / 2 - rgt.y) / uy));
                    }
                    x = rgt.x + ux * d - w / 2;
                    y = rgt.y + uy * d - h / 2;
                }
            }
            fly.style.transform = `translate(${x - natural.left}px, ${y - natural.top}px) scale(${w / natural.width}, ${h / natural.height})`;
            // Its label, tooltip and prior-work line (the new view's, and the old copy's) follow the icon's straight path on their own: they are
            // shifted by how far the arc is from that path, so they keep their place beside the icon.
            const lx = fly.arc.from.left + (natural.left - fly.arc.from.left) * p, ly = fly.arc.from.top + (natural.top - fly.arc.from.top) * p; // (their own straight path goes at p)
            const shift = { x: x - lx, y: y - ly };
            for (const part of riders) part.style.translate = `${shift.x}px ${shift.y}px`;
            // ...and, since their own clips moved with them, each is cut here to where the panel's inside is now (eased as the panel's frame is),
            // from where it is drawn this frame moved by the change of its shift.
            if (rider_at) {
                const bw = now_panel.chrome ? now_panel.chrome.width : 0;
                const lerp = key => was.panel[key] + (now_panel[key] - was.panel[key]) * p;
                const inside = { left: origin.left + lerp("left") + bw, top: origin.top + lerp("top") + bw, right: origin.left + lerp("left") + lerp("width") - bw, bottom: origin.top + lerp("top") + lerp("height") - bw };
                const mx = shift.x - rider_shift.x, my = shift.y - rider_shift.y;
                riders.forEach((part, index) => {
                    for (const own of part.getAnimations()) if (own.effect.getKeyframes().some(key => key.clipPath)) own.effect.setKeyframes([{}, {}]);
                    const was_at = rider_at[index], r = { left: was_at.left + mx, top: was_at.top + my, right: was_at.right + mx, bottom: was_at.bottom + my };
                    part.style.clipPath = `inset(${inside.top - r.top}px ${r.right - inside.right}px ${r.bottom - inside.bottom}px ${inside.left - r.left}px)`;
                });
            }
            rider_shift = shift;
            // The arrow: from where its box is now (the card's own glide moves it), to the point on its line.
            const arrow_now = { x: arrow_at.left + arrow_at.width / 2 - origin.left - arrow_shift.x, y: arrow_at.top + arrow_at.height / 2 - origin.top - arrow_shift.y };
            arrow_shift = { x: ax - arrow_now.x, y: ay - arrow_now.y };
            arrow.style.translate = `${arrow_shift.x}px ${arrow_shift.y}px`;
            if (by_rest) {
                // It points at the icon, but only between its two resting directions (right and down), and once it has reached the one it ends at
                // it stays there (the icon may still swing past it, as it does in a phone-width card).
                const lo = Math.min(rest_was, rest_now), hi = Math.max(rest_was, rest_now);
                const aim = Math.atan2(y + h / 2 - ay, x + w / 2 - ax);
                let turned = Math.min(hi, Math.max(lo, aim));
                if (aimed.reached || Math.abs(turned - rest_now) < 1e-3 || p >= 1) { aimed.reached = true; turned = rest_now; }
                arrow.style.rotate = turned + "rad";
            } else arrow.style.rotate = angle + "rad";
            if (orbit) {
                const target = { x: orbit.c0.x + (orbit.c1.x - orbit.c0.x) * p, y: orbit.c0.y + (orbit.c1.y - orbit.c0.y) * p };
                const cost_now = { x: cost_at.left + cost_at.width / 2 - origin.left - cost_shift.x, y: cost_at.top + cost_at.height / 2 - origin.top - cost_shift.y };
                cost_shift = { x: target.x - cost_now.x, y: target.y - cost_now.y };
                cost.style.translate = `${cost_shift.x}px ${cost_shift.y}px`;
            }
        };
        m.onFrame({ read, write }, "lead");
        m.onEnd(() => { arrow.style.rotate = arrow.style.translate = arrow.style.transform = ""; if (orbit) cost.style.translate = ""; for (const part of riders) part.style.translate = part.style.clipPath = part.style.zIndex = part.style.position = ""; });
    }
    // (Clipped to the panel's inside, within its embossed border, not its outer edge.)
    const inner = panel => { const w = panel.chrome ? panel.chrome.width : 0; return { left: panel.left + w, top: panel.top + w, width: panel.width - 2 * w, height: panel.height - 2 * w }; };
    const insetAround = (outer, r) => { const panel = inner(outer); return `inset(${panel.top - r.top}px ${r.left + r.width - panel.left - panel.width}px ${r.top + r.height - panel.top - panel.height}px ${panel.left - r.left}px)`; };
    for (const { el, rect, follows } of arrivals) {
        // (At the start the card is still at its old place, so the part is too: shifted by the card's move, and by the icon's.)
        const start = { ...rect, left: rect.left + dx + follows.dx, top: rect.top + dy + follows.dy };
        animations.push(el.animate([{ clipPath: insetAround(was.panel, start) }, { clipPath: insetAround(now_panel, rect) }], timing));
        animations.push(slideFrom(el, follows.dx, follows.dy, timing));
        animations.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { ...timing, easing: "ease-out" }));
    }
    for (const { el, top, height } of reveals) {
        const below = top >= now_panel.top + now_panel.height / 2;
        const edge = panel => below ? panel.top + panel.height : panel.top;
        // (Not clamped to the text's box: a clip that passes its far edge keeps going, so the reveal follows the panel's edge all the way.)
        const clip = at => below ? `inset(${at}px 0 0 0)` : `inset(0 0 ${height - at}px 0)`;
        animations.push(el.animate([{ clipPath: clip(edge(was.panel) - (top + dy)) }, { clipPath: clip(edge(now_panel) - top) }], timing));
    }
    // Between Steps and Slots the old copy (morphView) is whole and under the panel: what the panel will not cover fades at once; the text it will
    // cover (In words, the one-line caption) stays until it has, and fades at the end if some is left.
    if (!now_panel) was.restoreRow(); // an anvil panel with no new one to become goes with the rest of the old card (fading in the copy)
    if (same) {
        // What only the old view has inside the panel is not faded: it is shown only where the panel still is, so it goes as the panel shrinks past it.
        if (!now_panel) for (const { el } of was.parts) animations.push(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: timing.duration * 0.35, easing: "ease-out", fill: "forwards" }));
        if (now_panel) {
            const inset = insetAround;
            for (const { el, rect, icon } of was.parts) {
                // Each goes with its item's icon (the clip goes with it), and is cut by the panel's edges as the panel shrinks past it.
                const follows = follow.old.get(icon) || { dx: 0, dy: 0 };
                const end = { ...rect, left: rect.left + follows.dx, top: rect.top + follows.dy };
                animations.push(el.animate([{ transform: "none" }, { transform: `translate(${follows.dx}px, ${follows.dy}px)` }], { ...timing, fill: "forwards" }));
                animations.push(el.animate([{ clipPath: inset(was.panel, rect) }, { clipPath: inset(now_panel, end) }], { ...timing, fill: "forwards" }));
                // ...and they fade as they go, slowly at first so they are whole while the panel still holds them.
                animations.push(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: timing.duration, easing: "ease-in", fill: "forwards" }));
            }
        }
        for (const part of was.twin.children) {
            if (now_panel && part.matches(".anvil-row")) continue;
            const late = now_panel && part.matches(".step-words, .step-caption");
            animations.push(late
                ? part.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: timing.duration, easing: "linear", fill: "forwards" })
                : part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: timing.duration * 0.35, easing: "ease-out", fill: "forwards" }));
        }
    }
    // The anvil panel grows, shrinks and moves to its new place as a frame of its own (the row itself is drawn clear meanwhile).
    let panel_frame = null;
    if (now_panel) {
        panel_frame = frameOf(VIEW_Z.panel_frame);
        // The current step's ring (an outline on the panel) is drawn by the frame, so it grows with it instead of standing at the new size from the start.
        const ring = getComputedStyle(row);
        if (ring.outlineStyle !== "none" && parseFloat(ring.outlineWidth) > 0) Object.assign(panel_frame.style, { outline: `${ring.outlineWidth} ${ring.outlineStyle} ${ring.outlineColor}`, outlineOffset: ring.outlineOffset });
        row.classList.add("morphing");
        animations.push(panel_frame.animate([looks(was.panel, was.panel.chrome), looks(now_panel, now_panel.chrome)], { ...timing, fill: "forwards" }));
    }
    // The old contents (the copy) stay exactly where they were while they fade out.
    m.add(animations);
    m.onEnd(() => {
        frame.remove();
        box.classList.remove("morphing");
        if (panel_frame) { panel_frame.remove(); row.classList.remove("morphing"); }
        for (const slot of moving.keys()) slot.style.zIndex = "";
    });
}

// Called after the redraw with what viewSnapshot took. `container` holds the copy (position: relative).
export function morphView(scroller, container, old) {
    if (!motionOk()) return;
    const { copy, rect, top, items } = old;
    // Steps and Slots share the rail, the round labels, the cards and the finished item: those stay as they are (no fading out and in);
    // only what one view has and the other lacks fades.
    const same = old.timeline && Boolean(scroller.querySelector(".rounds.timeline"));
    // The steps scroll with the page (they have no scroll bar of their own): while the height eases below, what overflows is clipped, never given a bar
    // (one that came and went narrowed and widened every card).
    scroller.style.overflowY = "clip";
    // The scroller is made the container of everything laid over it before anything is: an absolute child of a scroller that is not positioned belongs
    // to something above it, and a flyer put there can lengthen the page and bring a scroll bar, narrowing everything by its width while the rest is measured.
    scroller.classList.add("morphing-view");
    const timing = { duration: MORPH_MS, easing: MORPH_EASING };
    if (same) {
        for (const part of copy.querySelectorAll(".round-label")) part.style.visibility = "hidden";
        copy.querySelector(".rounds.timeline").classList.add("no-rail");
    }
    growSmoothly(scroller, rect.height, timing); // first, so the boxes below are measured in the layout they are animated in
    const origin = scroller.getBoundingClientRect();
    // One layer holds every flyer (and nothing else is put among the page's own parts).
    const layer = h("div", { class: "view-overlay", "aria-hidden": "true" });
    // (The layer is the scroller's visible box, clipped, and positions in it are the scroller's own, a `rect` relative to its box: it is as big as the scroller, so a clone
    // laid in it takes the percentages and max-widths of a real container, and what is laid in it can never add to the scroller's length or width or to the page's, so putting
    // the overlay up changes nothing the rest of the switch measures.)
    // (Its size is a percentage of the scroller's, not a number taken now: the scroller's height eases during the switch, and a layer fixed at the height it had when the
    // overlay went up would cut off, for the whole flight, everything below that: the tooltips at the bottom of a taller tree.)
    layer.style.cssText = `position: absolute; left: 0; top: ${scroller.scrollTop}px; width: 100%; height: 100%; overflow: hidden; pointer-events: none`;
    scroller.append(layer);
    const m = viewMorph(scroller, layer);
    // (Its first cleanup, so the last to run: the scroller is itself again once everything laid over it has gone.)
    m.onEnd(() => { layer.remove(); scroller.classList.remove("morphing-view"); scroller.style.overflowY = ""; });
    const follow = { old: new Map(), new: new Map() }; // how far each icon travels, by the old icon's index and by the new icon: what sits beside it goes with it
    // Each item icon flies from where it was to where it is, in a layer above everything: a clone of the new icon, so it is never faded, only moved
    // (and scaled to the new icon's size). An item shown twice in one view (an input made by an earlier step) flies from both places to its one place
    // (and back); the real icons wait, hidden, and the old ones in the copy are hidden, until they land.
    {
        const news = real(scroller, "[data-node]").map(el => {
            const r = el.getBoundingClientRect();
            const rect = { left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height };
            const shown = rect.width >= 1 && rect.height >= 1;
            return { el, id: el.dataset.node, rect, shown, point: shown ? null : hostPoint(el, origin) };
        });
        const group = list => { const by = new Map(); for (const icon of list) by.set(icon.id, [...(by.get(icon.id) || []), icon]); return by; };
        const olds_by = group(old.slot_list);
        const flyers = [];
        const hidden = new Set();
        const animations = [];
        const centre = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
        for (const [id, here] of group(news)) {
            const olds = olds_by.get(id);
            if (!olds) continue;
            const pairs = here.map((n, k) => [olds[Math.min(k, olds.length - 1)], n]);
            for (let k = here.length; k < olds.length; k++) pairs.push([olds[k], here[0]]);
            for (const [o, n] of pairs) {
                // An icon a view hides (inside a folded step) goes into, or comes out of, the card that holds it, small, and is not faded: it only moves.
                if (!o.shown && !n.shown) continue;
                if (o.shown && !n.shown && !n.point) continue;
                if (!o.shown && n.shown && !o.point) continue;
                const natural = n.shown ? n.rect : o.rect;
                const fly = n.el.cloneNode(true);
                fly.removeAttribute("data-node");
                fly.dataset.flyIcon = id;
                // (A step's result icon: what its arrow aims at while it travels, morphStep. The same item is also the next step's input, so by step.)
                if (n.el.closest(".anvil-cell.result")) fly.dataset.flyResult = n.el.closest("[data-step-card]")?.dataset.stepCard || "";
                // (And the inputs, by step and side: on a phone the result keeps in line with them, morphStep.)
                for (const side of ["left", "right"]) if (n.el.closest(".anvil-cell." + side)) fly.dataset.flyInput = (n.el.closest("[data-step-card]")?.dataset.stepCard || "") + ":" + side;
                fly.setAttribute("aria-hidden", "true");
                Object.assign(fly.style, FLYER, {
                    left: natural.left + "px", top: natural.top + "px", width: natural.width + "px", height: natural.height + "px",
                    zIndex: VIEW_Z.flyer, transformOrigin: o.shown && n.shown ? "0 0" : "50% 50%"
                });
                layer.append(fly);
                flyers.push(fly);
                if (o.shown && n.shown) {
                    animations.push(fly.animate([{ transform: `translate(${o.rect.left - n.rect.left}px, ${o.rect.top - n.rect.top}px) scale(${o.rect.width / n.rect.width}, ${o.rect.height / n.rect.height})` }, { transform: "none" }], timing));
                    fly.arc = { from: o.rect, to: n.rect, index: o.index }; // (a step's result icon may instead circle its arrow: morphStep)
                    follow.old.set(o.index, { dx: n.rect.left - o.rect.left, dy: n.rect.top - o.rect.top });
                    follow.new.set(n.el, { dx: o.rect.left - n.rect.left, dy: o.rect.top - n.rect.top });
                } else if (o.shown) {
                    const c = centre(o.rect);
                    animations.push(fly.animate([{ transform: "none" }, { transform: `translate(${n.point.left - c.x}px, ${n.point.top - c.y}px) scale(0.3)` }], { ...timing, fill: "forwards" }));
                    follow.old.set(o.index, { dx: n.point.left - c.x, dy: n.point.top - c.y });
                } else {
                    const c = centre(n.rect);
                    animations.push(fly.animate([{ transform: `translate(${o.point.left - c.x}px, ${o.point.top - c.y}px) scale(0.3)` }, { transform: "none" }], timing));
                    follow.new.set(n.el, { dx: o.point.left - c.x, dy: o.point.top - c.y });
                }
                if (o.shown && o.twin) o.twin.style.visibility = "hidden";
                if (n.shown) hidden.add(n.el);
            }
        }
        // Each step's fold chevron moves from its old place to its new one (a copy, unfaded), the real one and the old copy's hidden meanwhile, so no
        // chevron fades in or out and none is shown twice. (Only where its step had one before; a new one is there under the old copy.)
        if (old.fold_list) {
            const unused = [...old.fold_list];
            for (const el of real(scroller, ".step-fold")) {
                const r = el.getBoundingClientRect();
                if (r.width < 1 || r.height < 1) continue;
                const step = el.closest("[data-step-card]")?.dataset.stepCard;
                const k = unused.findIndex(fold => fold.step === step);
                if (k < 0) continue;
                const [o] = unused.splice(k, 1);
                const to = { left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height };
                const fly = inertCopy(el);
                fly.removeAttribute("id");
                fly.dataset.flyFold = step;
                Object.assign(fly.style, FLYER, { left: to.left + "px", top: to.top + "px", width: to.width + "px", height: to.height + "px", zIndex: VIEW_Z.flyer, maxWidth: "", maxHeight: "", minWidth: "", minHeight: "" });
                layer.append(fly);
                flyers.push(fly);
                animations.push(slideFrom(fly, o.rect.left - to.left, o.rect.top - to.top, timing));
                hidden.add(el);
                if (o.twin) o.twin.style.visibility = "hidden";
            }
            // (An old chevron with nowhere to go stays in the old copy and fades with it.)
        }
        // Between the Tree and the other views the tooltips and step badges travel too: each box goes from its old place and size to its new one while the
        // text in it stays as it is (the old text over the new, the old fading, so nothing dips), a tooltip a view hides (Slots) grows out of its icon or is
        // taken into it, and a badge becomes the step's tick label and back. (Between Steps and Slots the panel clips them, above.)
        if (!same) {
            const strip = el => {
                const clone = inertCopy(el);
                for (const node of [clone, ...clone.querySelectorAll("*")]) for (const name of ["data-step", "data-step-card", "data-entry-link", "data-view", "data-node", "data-fly"]) node.removeAttribute(name);
                return clone;
            };
            const place = (clone, rect) => {
                Object.assign(clone.style, FLYER, {
                    left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px",
                    boxSizing: "border-box", zIndex: VIEW_Z.clone, overflow: "hidden"
                });
                layer.append(clone);
                flyers.push(clone);
            };
            const icons_new = group(news.filter(icon => icon.shown));
            const icons_old = group(old.slot_list.filter(icon => icon.shown));
            // A tooltip a view hides collapses to its icon, or, if that is hidden too (a folded step), to the card that holds it.
            const collapsed = (entry, icons, id, k) => {
                const list = id.startsWith("step:") ? null : icons.get(id.split(":")[1]);
                if (list) {
                    const rect = list[Math.min(k, list.length - 1)].rect;
                    return { left: rect.left + rect.width / 2, top: rect.top + rect.height / 2, width: 0, height: 0 };
                }
                return entry.point ? { left: entry.point.left, top: entry.point.top, width: 0, height: 0 } : null;
            };
            const boxes_new = real(scroller, "[data-fly]").map(el => {
                const r = el.getBoundingClientRect();
                const rect = { left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height };
                const shown = rect.width >= 1 && rect.height >= 1;
                return { el, id: el.dataset.fly, rect, shown, point: shown ? null : hostPoint(el, origin) };
            });
            const boxes_old = group(old.fly_list);
            const tip_riders = []; // Tree tooltips that ride their icon, centred on it (placed each frame below)
            for (const [key, here] of group(boxes_new)) {
                const olds = boxes_old.get(key);
                if (!olds) continue;
                const pairs = here.map((n, k) => [olds[Math.min(k, olds.length - 1)], n, k]);
                for (let k = here.length; k < olds.length; k++) pairs.push([olds[k], here[0], 0]);
                for (const [o, n, k] of pairs) {
                    if (!o.shown && !n.shown) continue;
                    let from = o.shown ? o.rect : collapsed(o, icons_old, key, k);
                    let to = n.shown ? n.rect : collapsed(n, icons_new, key, k);
                    if (!from || !to) continue;
                    // A Tree tooltip coming out of its icon (or going back into it) stays centred on its icon, beside it, as the icon flies (put there each
                    // frame), and is revealed from the icon's side outward and from its middle up and down (or hidden back the same way).
                    if (key.startsWith("tip:") && o.shown !== n.shown) {
                        const coming = n.shown;
                        const el = coming ? n.el : o.twin;
                        const icon_el = coming ? n.el.closest(".tree-line")?.querySelector("[data-node]") : null;
                        const icon_rect = coming ? (icon_el && (() => { const q = icon_el.getBoundingClientRect(); return { left: q.left - origin.left, top: q.top - origin.top, width: q.width, height: q.height }; })()) : old.slot_list[o.icon]?.rect;
                        const id = coming ? icon_el?.dataset.node : old.slot_list[o.icon]?.id;
                        const rect = coming ? n.rect : o.rect;
                        if (el && icon_rect && id != null) {
                            const fly = strip(el);
                            // (Laid in the layer, outside the Tree, the Tree's own rules no longer reach it: on a narrow window or a touch screen they hide the
                            // commas and put each enchantment on a line of its own. Each part takes its original's display, so it reads exactly as it rests.)
                            const copies = [...fly.querySelectorAll("*")];
                            const displays = coming ? [...el.querySelectorAll("*")].map(part => getComputedStyle(part).display) : o.displays || [];
                            displays.forEach((display, i) => { if (copies[i]) copies[i].style.display = display; });
                            place(fly, rect);
                            const off = { dx: rect.left - icon_rect.left, dy: rect.top + rect.height / 2 - (icon_rect.top + icon_rect.height / 2) };
                            // (It opens from the icon's side outward and from its middle line up and down: it grows and shrinks in both directions.)
                            const shut = `inset(${rect.height / 2}px ${rect.width}px ${rect.height / 2}px 0)`, open = "inset(0 0 0 0)";
                            animations.push(fly.animate(coming ? [{ clipPath: shut }, { clipPath: open }] : [{ clipPath: open }, { clipPath: shut }], { ...timing, fill: "forwards" }));
                            fly.dataset.rideFor = String(id);
                            fly.style.zIndex = VIEW_Z.clone; // (over the compact captions)
                            tip_riders.push({ fly, id: String(id), off, rect });
                            if (coming) hidden.add(n.el); else o.twin.style.visibility = "hidden";
                            continue;
                        }
                    }
                    if (n.shown) {
                        const fly = strip(n.el);
                        place(fly, to);
                        animations.push(fly.animate([
                            { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)`, clipPath: `inset(0 ${to.width - from.width}px ${to.height - from.height}px 0)` },
                            { transform: "none", clipPath: "inset(0 0 0 0)" }], timing));
                        hidden.add(n.el);
                    }
                    if (o.shown && o.twin) {
                        const gone = strip(o.twin);
                        place(gone, from);
                        animations.push(gone.animate([
                            { transform: "none", clipPath: "inset(0 0 0 0)" },
                            { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px)`, clipPath: `inset(0 ${from.width - to.width}px ${from.height - to.height}px 0)` }], { ...timing, fill: "forwards" }));
                        animations.push(fadeOutCover(gone, timing.duration));
                        o.twin.style.visibility = "hidden";
                    }
                }
            }
            // (Each frame, by its icon's copy as drawn: the switch's clock, viewMorph.)
            if (tip_riders.length) m.onFrame(at => {
                for (const { fly, id, off, rect } of tip_riders) {
                    const q = at.icon(id);
                    if (q) fly.style.translate = `${q.left + off.dx - rect.left}px ${q.top + q.height / 2 + off.dy - rect.height / 2 - rect.top}px`;
                }
            });
            // Compact Tree's captions (the text beside each icon) follow their icon: an old one travels with it as far as the icon goes, and fades; a new
            // one starts where its icon starts and fades in.
            // (A caption is only drawn inside the compact Tree, by a rule of the tree's, so its clone, laid in the overlay, gets that look itself.)
            // (Between the compact and full Tree the tooltips cover or uncover the captions, so they don't fade; between the Tree and Steps they do.)
            const to_other_view = old.timeline !== Boolean(scroller.querySelector(".rounds.timeline"));
            // (On a phone-width tree the full tooltips go on lines of their own and never cover the captions: there a caption is wiped away from its
            // right going to the full Tree, and wiped in from its left coming back.)
            const narrow_tree = scroller.clientWidth <= 480;
            // Between the compact and full Tree each word of a line flies between its tooltip and its caption, as the item card's do into the item bar:
            // a copy of the word goes from its place in one to its place in the other (its left edge and middle line), scaled by the ratio of the two fonts,
            // its colour mixing from one to the other, a comma riding with the word before it and fading in or out, a "+" fading; each frame it is put
            // relative to its icon's copy (which flies too), and clipped to a box easing from the tooltip's to the caption's, so words the caption cuts off
            // slide out of sight under its edge. The tooltip's own words are hidden in its copy, whose box still opens or closes round the icon.
            const flown = new Set();
            if (!to_other_view) {
                const lines_new = new Map();
                for (const n of news) if (n.shown && n.el.closest(".tree-line")) lines_new.set(n.id, { icon: n, words: treeWords(n.el.closest(".tree-line"), origin) });
                const word_flights = [];
                for (const o of old.slot_list) {
                    const n = lines_new.get(o.id);
                    if (!o.words || !n || flown.has(o.id)) continue;
                    const from_tip = Boolean(o.words.tip && !o.words.cap && n.words.cap && !n.words.tip);
                    const from_cap = Boolean(o.words.cap && !o.words.tip && n.words.tip && !n.words.cap);
                    if (!from_tip && !from_cap) continue;
                    flown.add(o.id);
                    const src = from_tip ? o.words.tip : o.words.cap, dst = from_tip ? n.words.cap : n.words.tip;
                    const tip_side = from_tip ? src : dst, cap_side = from_tip ? dst : src;
                    const off = (r, icon) => ({ left: r.left - icon.left, top: r.top - icon.top, width: r.width, height: r.height });
                    const box_from = off(src.rect, o.rect), box_to = off(dst.rect, n.icon.rect);
                    for (const [key, t] of tip_side.words) {
                        const c = cap_side.words.get(key);
                        if (!c) continue;
                        const a = from_tip ? t : c, b = from_tip ? c : t;
                        const fly = h("span", { class: "view-overlay", "aria-hidden": "true" }, t.text);
                        fly.dataset.flyWord = o.id + ":" + key;
                        // (Room on its left, WORD_PAD, for the "+": inside its box, so the fade's mask doesn't cut it away.)
                        Object.assign(fly.style, { position: "absolute", left: "0", top: "0", margin: "0", paddingLeft: WORD_PAD + "px", whiteSpace: "pre", pointerEvents: "none", zIndex: VIEW_Z.flyer, transformOrigin: "0 0", lineHeight: t.rect.height + "px", fontFamily: t.family, fontSize: t.size + "px" });
                        // (Its comma rides with it, as part of it: kept where both views show one, faded in or out where only one does.)
                        if (a.sep || b.sep) {
                            const sep = h("span", {}, a.sep || b.sep);
                            fly.append(sep);
                            if (!a.sep || !b.sep) animations.push(sep.animate(b.sep ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { ...timing, fill: "forwards" }));
                        }
                        if (t.plus) {
                            const plus = h("span", {}, t.plus.text);
                            Object.assign(plus.style, { position: "absolute", right: `calc(100% - ${WORD_PAD}px)`, top: "0", color: t.plus.color, textShadow: t.plus.shadow });
                            fly.append(plus);
                            animations.push(plus.animate(from_tip ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }], { ...timing, fill: "forwards" }));
                        }
                        layer.append(fly);
                        flyers.push(fly);
                        const clock = fly.animate([{ color: a.color, textShadow: a.shadow }, { color: b.color, textShadow: b.shadow }], { ...timing, fill: "forwards" });
                        animations.push(clock);
                        // (A word on the caption's last line fades out at its right edge as the caption does, the fade growing in from none toward it.)
                        const last = c.rect.top + c.rect.height / 2 > cap_side.rect.top + cap_side.rect.height - c.rect.height;
                        word_flights.push({ fly, clock, id: o.id, from: off(a.rect, o.rect), to: off(b.rect, n.icon.rect), scale: [a.size / t.size, b.size / t.size], box_from, box_to, end: n.icon.rect, h0: t.rect.height, last, to_cap: from_tip });
                    }
                }
                // The tooltip copies' own words are hidden: the flying ones draw them; going to the caption the box (and the name above an enchanted item's
                // words) fades out over the first half as it shrinks, as the rest of the item card does into the item bar; coming from it, it grows from
                // the icon whole, unfaded.
                for (const { fly, id } of tip_riders) {
                    if (!flown.has(id)) continue;
                    for (const part of fly.querySelectorAll("[data-word], .ench-sep")) part.style.visibility = "hidden";
                    if (!lines_new.get(id)?.words.tip) animations.push(fly.animate([{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], { duration: timing.duration, easing: "linear", fill: "forwards" }));
                }
                if (word_flights.length) {
                    const lerp = (x, y, p) => x + (y - x) * p;
                    for (const w of word_flights) w.width = w.fly.offsetWidth; // (its width never changes: read once, all together, not each frame after a write)
                    m.onFrame(at => {
                        for (const w of word_flights) {
                            const p = w.clock.effect.getComputedTiming().progress;
                            if (p == null) continue;
                            const q = at.icon(w.id);
                            const ix = q ? q.left : w.end.left, iy = q ? q.top : w.end.top;
                            const s = lerp(w.scale[0], w.scale[1], p);
                            const x = ix + lerp(w.from.left, w.to.left, p);
                            const y = iy + lerp(w.from.top + w.from.height / 2, w.to.top + w.to.height / 2, p) - w.h0 * s / 2;
                            w.fly.style.transform = `translate(${x - WORD_PAD * s}px, ${y}px) scale(${s})`;
                            // (Clipped to the box easing from the tooltip's to the caption's, in the word's own, scaled, coordinates; the left is left open for the "+".)
                            const bt = iy + lerp(w.box_from.top, w.box_to.top, p);
                            const br = ix + lerp(w.box_from.left + w.box_from.width, w.box_to.left + w.box_to.width, p);
                            const bb = bt + lerp(w.box_from.height, w.box_to.height, p);
                            w.fly.style.clipPath = `inset(${(bt - y) / s - 2}px ${Math.max(-4, (x - WORD_PAD * s + w.width * s - br) / s)}px ${(y + w.h0 * s - bb) / s - 2}px 0)`;
                            if (w.last) {
                                const fade = 24 * (w.to_cap ? p : 1 - p) / s, edge = (br - x) / s + WORD_PAD;
                                w.fly.style.maskImage = w.fly.style.webkitMaskImage = `linear-gradient(to right, #000 ${edge - fade}px, transparent ${edge}px)`;
                            }
                        }
                    });
                }
            }
            const captionLook = clone => Object.assign(clone.style, { display: "block", fontFamily: '"Minecraft", system-ui, sans-serif', fontSize: "11px", color: "var(--text-secondary)", whiteSpace: "nowrap", textOverflow: "ellipsis" });
            for (const caption of old.caption_list) {
                const moved = follow.old.get(caption.icon);
                if (!moved || !caption.twin) continue;
                if (flown.has(old.slot_list[caption.icon]?.id)) { caption.twin.style.visibility = "hidden"; continue; } // (its words fly, above)
                const gone = strip(caption.twin);
                captionLook(gone);
                place(gone, caption.rect);
                gone.dataset.flyCaption = old.slot_list[caption.icon]?.id || "";
                gone.style.zIndex = VIEW_Z.caption; // (under the full Tree's tooltips, which cover it as they open)
                animations.push(gone.animate([{ transform: "none" }, { transform: `translate(${moved.dx}px, ${moved.dy}px)` }], { ...timing, fill: "forwards" }));
                if (to_other_view) animations.push(fadeOutCover(gone, timing.duration)); // (into Steps no tooltip covers it: it fades)
                else if (narrow_tree) animations.push(gone.animate([{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(0 100% 0 0)" }], { ...timing, easing: "linear", fill: "forwards" })); // (wiped away from the right, at an even pace)
                caption.twin.style.visibility = "hidden";
            }
            for (const el of real(scroller, ".tree-caption")) {
                const r = el.getBoundingClientRect();
                const rect = { left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height };
                const moved = follow.new.get(el.parentElement.querySelector("[data-node]"));
                if (!moved || rect.width < 1 || rect.height < 1) continue;
                if (flown.has(el.parentElement.querySelector("[data-node]")?.dataset.node)) { hidden.add(el); continue; } // (its words fly, above)
                const fly = strip(el);
                captionLook(fly);
                place(fly, rect);
                fly.dataset.flyCaption = el.parentElement.querySelector("[data-node]")?.dataset.node || "";
                fly.style.zIndex = VIEW_Z.caption; // (under the full Tree's tooltips: they uncover it as they close)
                // (Moving at the icon's own pace, so it keeps its place by the icon all the way; not faded: the tooltips cover or uncover it.)
                animations.push(slideFrom(fly, moved.dx, moved.dy, timing));
                if (to_other_view) animations.push(fly.animate([{ opacity: 0 }, { opacity: 1 }], { ...timing, easing: "ease-out" })); // (out of Steps: it fades in)
                else if (narrow_tree) animations.push(fly.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { ...timing, easing: "linear" })); // (wiped in from the left, at an even pace)
                hidden.add(el);
            }
        }
        // The Tree's lines (each branch's upright and every child's stub) move evenly from where they were to where they go, instead of the old ones
        // fading and the new ones just being there: copies in the layer, while the real ones (and the old copy's) are hidden.
        const lines_now = old.tree_lines && treeLines(scroller, origin);
        const lines_match = lines_now && lines_now.length && lines_now.length === old.tree_lines.length && lines_now.every((line, i) => line.stubs.length === old.tree_lines[i].stubs.length);
        if (lines_match) {
            scroller.classList.add("lines-flying");
            const even = { ...timing, easing: "linear" };
            const bar = (style) => { const el = h("div", { class: "tree-line-flyer view-overlay", "aria-hidden": "true" }); Object.assign(el.style, { position: "absolute", left: "0", top: "0", pointerEvents: "none", background: "var(--border-strong)", ...style }); layer.append(el); return el; };
            // Each stub keeps its place by its own item icon as that icon flies (moved by as much as the icon's copy is from where it lands), and each
            // upright runs from beside its parent's icon (moved the same way) down to its last stub, frame by frame.
            const parts = lines_now.map((line, i) => {
                const was = old.tree_lines[i];
                return { line, was, upright: bar({ width: "1px" }), stubs: line.stubs.map((_, k) => { const stub = bar({ width: line.stub_width + "px", height: "1px" }); stub.dataset.forIcon = line.by_icon[k]?.id || ""; return stub; }) };
            });
            // (Where an icon's copy is drawn this frame, in the layer: the switch's clock reads them all once, viewMorph.)
            m.onFrame(at => {
                const iconAt = id => { const q = id ? at.icon(id) : null; return q && { x: q.left, y: q.top }; };
                for (const { line, upright, stubs } of parts) {
                    let last = null;
                    stubs.forEach((stub, k) => {
                        const mine = line.by_icon[k], icon = iconAt(mine?.id);
                        last = icon ? { x: icon.x + mine.dx, y: icon.y + mine.dy } : { x: line.x, y: line.stubs[k] };
                        stub.style.transform = `translate(${last.x}px, ${last.y}px)`;
                    });
                    const head = line.parent && iconAt(line.parent.id);
                    const top = head ? head.y + line.parent.dy : line.top, x = last ? last.x : head ? head.x + line.parent.dx : line.x, bottom = last ? last.y + 1 : top;
                    upright.style.transform = `translate(${x}px, ${top}px)`;
                    upright.style.height = Math.max(0, bottom - top) + "px";
                }
            });
        }
        for (const el of hidden) el.style.visibility = "hidden";
        m.add(animations);
        m.onEnd(() => {
            for (const el of hidden) el.style.visibility = "";
            scroller.classList.remove("lines-flying");
        });
    }
    for (const box of real(scroller, "[data-step-card]")) {
        const r = box.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const was = items.get(box.dataset.stepCard);
        if (was) morphStep(box, was, { left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height, chrome: chromeOf(getComputedStyle(box)) }, origin, timing, same, follow, m);
    }
    // Nothing new is faded in over the old copy (see COVER_FADE): the rail, the labels and the tree's branches and starting items are simply there under it.
    const labels = real(scroller, ".round-label");
    // Between Steps and Slots the round labels and the finished item move to their new places (the old copy's are hidden).
    if (same) labels.forEach((label, index) => {
        const was = old.shared[index];
        const now = label.getBoundingClientRect();
        if (was) m.add(slideBetween(label, was, { left: now.left - origin.left, top: now.top - origin.top }, timing));
    });
    // The old view's copy goes inside the scroller. Between Steps and Slots it is on the layer between the cards' boxes (-3) and the anvil panels (-1), so a
    // panel covers the old text it passes over, and it lays out as the old view did (the old width, bar excluded); between other views it is above
    // the new view and fades out.
    Object.assign(copy.style, {
        position: "absolute", top: scroller.scrollTop + "px", left: "0", width: old.client[0] + "px", height: old.client[1] + "px",
        // (The scroller's own padding comes from a rule for a direct child of the results box, so the copy, inside it, is given it.)
        boxSizing: "border-box", padding: old.padding, overflow: "hidden", margin: "0", pointerEvents: "none", zIndex: same ? VIEW_Z.copy_under : VIEW_Z.copy_over
    });
    scroller.append(copy);
    copy.scrollTop = top;
    // Between Steps and Slots the second copy goes first in the scroller, above the panels' frames and under the cards' own contents.
    if (same) {
        Object.assign(old.held_copy.style, { position: "absolute", top: scroller.scrollTop + "px", left: "0", width: old.client[0] + "px", height: old.client[1] + "px", boxSizing: "border-box", padding: old.padding, overflow: "hidden", margin: "0", pointerEvents: "none" });
        scroller.prepend(old.held_copy);
        old.held_copy.scrollTop = top;
    }
    // (Between Steps and Slots each part of the copy fades by itself, in morphStep, and the copy goes at the end; between other views it fades, and
    // goes as soon as it has.)
    const leave = () => { copy.remove(); old.held_copy.remove(); };
    afterAnimation(m.add(same ? copy.animate([{ opacity: 1 }, { opacity: 1 }], { duration: MORPH_MS, fill: "forwards" }) : fadeOutCover(copy, MORPH_MS)), leave);
    m.onEnd(leave);
    m.start();
}

