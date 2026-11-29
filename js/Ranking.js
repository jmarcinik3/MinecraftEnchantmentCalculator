// The order's tiles: the results and the ranking (drag to reorder), in the panel under Section 4's receipt (setupOrderPanel).
import { movePriority } from "./Logic.js";
import { TEXT, localeOf } from "./Text.js";
import { language, state } from "./Store.js";
import { $, afterAnimation, h, motionOk, readStorage, roving, writeStorage } from "./Dom.js";
import { FOLD_EASING, FOLD_MS } from "./Motion.js";
import { running } from "./Calc.js";
import { resultNode, stepLimit } from "./Options.js";
import { commit } from "./App.js";
import { placeHotbarTip } from "./Results.js";

function setPriority(priority) {
    state.priority = priority;
    commit();
}


// Whether the panel of tiles under the receipt is open (kept in this browser; closed until opened).
const ORDER_OPEN_STORAGE_KEY = "enchantment-calculator-order-open";
let order_open = readStorage(ORDER_OPEN_STORAGE_KEY, false) === true;

// The receipt strip is the button for the panel of tiles under it: they are the ranking, so they stay out of the way until wanted.
export function setupOrderPanel() {
    $("#order-toggle").addEventListener("click", () => {
        const panel = $("#order-panel");
        order_open = !order_open;
        writeStorage(ORDER_OPEN_STORAGE_KEY, order_open);
        if (!motionOk()) return showOrderPanel();
        // The panel's whole box folds, its margin, padding and border with its height, so nothing is left to jump away at the end.
        const BOX = ["marginTop", "marginBottom", "paddingTop", "paddingBottom"];
        const folded = { marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px", height: "0px", opacity: 0 };
        // Toggled again mid-fold: the new fold starts from where the panel is (its height, box and opacity as drawn this frame).
        let now = null;
        if (panel.finishFold) {
            const drawn = getComputedStyle(panel);
            now = { ...BOX.reduce((frame, key) => ({ ...frame, [key]: drawn[key] }), {}), height: panel.getBoundingClientRect().height + "px", opacity: Number(drawn.opacity) };
            panel.finishFold();
        }
        panel.hidden = false; // (shown while it folds, either way; showOrderPanel sets it at the end)
        const style = getComputedStyle(panel);
        const shown = BOX.reduce((frame, key) => ({ ...frame, [key]: style[key] }), {});
        let frames;
        if (order_open) {
            showOrderPanel();
            frames = [now || folded, { ...shown, height: panel.getBoundingClientRect().height + "px", opacity: 1 }];
        } else {
            $("#order-toggle").setAttribute("aria-expanded", "false");
            frames = [now || { ...shown, height: panel.getBoundingClientRect().height + "px", opacity: 1 }, folded];
        }
        panel.style.overflow = "hidden";
        const animation = panel.animate(frames, { duration: FOLD_MS, easing: FOLD_EASING });
        const done = () => { panel.finishFold = null; panel.style.overflow = ""; showOrderPanel(); };
        panel.finishFold = () => { animation.cancel(); done(); };
        afterAnimation(animation, done, FOLD_MS + 150);
    });
    $("#order .order-receipt").addEventListener("click", event => {
        if (!event.target.closest(".info-tip, #order-toggle")) $("#order-toggle").click();
    });
    showOrderPanel();
}

function showOrderPanel() {
    $("#order-panel").hidden = !order_open;
    $("#order-toggle").setAttribute("aria-expanded", String(order_open));
    $("#order").classList.toggle("open", order_open);
}


// Drag to reorder, as a phone's browser moves its tabs: once the pointer has moved a few pixels the item lifts (a copy follows the
// pointer, `.lift-ghost`), its place stays as a blank space (`.drag-space`), and as it passes the others (its siblings matching `matches`)
// they slide aside (FLIP) so the space is always where it will land. Let go and the copy settles into the space and `onDrop(to)` runs
// (to: the new index); Escape or a cancelled pointer runs `onCancel()`. The container (the item's parent) must be positioned: the copy is
// placed in it by offsets (a section that is a size container would place a fixed copy against itself, not the window). Listened for on
// the window, not captured: moving the item in the page releases a pointer capture.
const LIFT_PX = 5;
const SLIDE_MS = 200;
export function liftReorder(event, item, from_index, { matches, onDrop, onCancel }) {
    if (!event.isPrimary || event.button > 0 || !item) return;
    event.preventDefault();
    const pointer = event.pointerId;
    const box = item.parentElement;
    const x0 = event.clientX, y0 = event.clientY;
    let ghost = null, start = null, last = null;
    const items = () => [...box.children].filter(child => child.matches(matches) && !child.classList.contains("lift-ghost"));
    const slide = change => {
        const others = items().filter(other => other !== item);
        const before = new Map(others.map(other => [other, other.getBoundingClientRect()]));
        change();
        if (!motionOk()) return;
        for (const other of others) {
            const was = before.get(other), now = other.getBoundingClientRect();
            const dx = was.left - now.left, dy = was.top - now.top;
            if (dx || dy) other.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: SLIDE_MS, easing: FOLD_EASING });
        }
    };
    // The item under the pointer: the blank space takes its place (before it going back, after it going on). One still sliding is left
    // alone until it settles, or the two would trade places back and forth; on release (`force`) it counts as it is.
    const makeRoom = (at_point, force) => {
        const over = document.elementFromPoint(at_point.clientX, at_point.clientY)?.closest(matches);
        if (!over || over === item || over.parentElement !== box || over.classList.contains("lift-ghost") || (!force && over.getAnimations().length)) return;
        const list = items();
        const to = list.indexOf(over), at = list.indexOf(item);
        slide(() => box.insertBefore(item, to > at ? over.nextSibling : over));
    };
    const onMove = move => {
        if (move.pointerId !== pointer) return;
        if (!ghost) {
            if (Math.hypot(move.clientX - x0, move.clientY - y0) < LIFT_PX) return;
            start = { left: item.offsetLeft, top: item.offsetTop, width: item.offsetWidth, height: item.offsetHeight };
            ghost = item.cloneNode(true);
            ghost.classList.add("lift-ghost");
            ghost.removeAttribute("data-key");
            for (const el of [ghost, ...ghost.querySelectorAll("[data-focus], [id], [tabindex]")]) { el.removeAttribute("data-focus"); el.removeAttribute("id"); el.removeAttribute("tabindex"); }
            ghost.setAttribute("aria-hidden", "true");
            Object.assign(ghost.style, { left: start.left + "px", top: start.top + "px", width: start.width + "px", height: start.height + "px" });
            box.append(ghost); // (in the same box, so its rules still draw the copy)
            item.classList.add("drag-space");
            document.addEventListener("keydown", onKey, true);
        }
        ghost.style.transform = `translate(${move.clientX - x0}px, ${move.clientY - y0}px) scale(1.03)`;
        last = move;
        makeRoom(move, false);
    };
    const end = () => {
        removeEventListener("pointermove", onMove);
        removeEventListener("pointerup", onUp);
        removeEventListener("pointercancel", onCancel_);
        document.removeEventListener("keydown", onKey, true);
    };
    const onUp = () => {
        end();
        if (!ghost) return; // a tap, not a drag
        // (The click that ends the drag isn't a click on what is under the pointer.)
        const swallow = click => { click.stopPropagation(); click.preventDefault(); };
        addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => removeEventListener("click", swallow, { capture: true }), 0);
        if (last) makeRoom(last, true);
        const to = items().indexOf(item);
        const settle = () => { ghost.remove(); item.classList.remove("drag-space"); onDrop(to); };
        if (!motionOk()) return settle();
        afterAnimation(ghost.animate([{ transform: ghost.style.transform }, { transform: `translate(${item.offsetLeft - start.left}px, ${item.offsetTop - start.top}px)` }],
            { duration: 160, easing: "ease-out", fill: "forwards" }), settle, 300);
    };
    const onCancel_ = () => { end(); if (ghost) { ghost.remove(); item.classList.remove("drag-space"); onCancel(); } };
    const onKey = key => { if (key.key === "Escape") { key.preventDefault(); key.stopPropagation(); onCancel_(); } };
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", onCancel_);
}


// The ranking is a hotbar: one game slot per criterion, most important first (a number in its corner, 1 to 4, as the game's hotbar
// numbers its slots, and rank 1 in the hotbar's selection frame), each with its picture and, in the slot's bottom-right corner where
// the game puts a stack's count, the order's value (Levels in the level green, XP in the XP bar's amber); its name under it. Hovering or
// focusing a slot shows the game's tooltip: the name, the value with its unit and its note ("in one step (limit 39)"). Drag a slot onto
// another (liftReorder: the others slide aside) or, focused, Shift with Left or Right; Left and Right alone move along (one tab stop).
// While the order is unchanged the values are updated in place, so a result arriving mid-drag doesn't redraw the slots under the pointer.
const RANK_PICTURES = { levels: "rank_levels", xp: "experience_orb", max_step: "rank_max_step", prior_work: "anvil" };
export function renderMetrics(rebuild = false) {
    const box = $("#metrics");
    const order = state.priority.join(",");
    if (rebuild || box.dataset.order !== order) {
        const focused = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.criterion : null;
        box.dataset.order = order;
        const bar = h("ol", { class: "rank-bar", "aria-label": TEXT.ranking.order_title, title: TEXT.ranking.rank_keys_help }, state.priority.map(rankSlot));
        box.replaceChildren(bar);
        roving([...bar.querySelectorAll(".rank-slot")], 0, { prev: ["ArrowLeft"], next: ["ArrowRight"] });
        if (focused) bar.querySelector(`.rank-slot[data-criterion="${focused}"]`)?.focus({ preventScroll: true });
    }

    const node = resultNode(); // nothing to show without a step
    const values = node && {
        levels: node.cumulative_levels,
        xp: Math.round(node.cumulative_xp).toLocaleString(localeOf(language)),
        max_step: node.max_step,
        prior_work: node.prior_work
    };
    const limit = stepLimit();
    for (const slot of box.querySelectorAll(".rank-slot")) {
        const criterion = slot.dataset.criterion;
        const copy = TEXT.ranking.criteria[criterion];
        const value = values ? node[criterion === "xp" ? "cumulative_xp" : criterion === "levels" ? "cumulative_levels" : criterion] : null;
        const shown = values ? String(values[criterion]) : TEXT.ranking.no_value;
        // (The corner has room for a short number: a long XP total drops its separators there; the tooltip keeps them.)
        slot.querySelector(".rank-value").textContent = values ? (criterion === "xp" ? String(Math.round(node.cumulative_xp)) : shown) : "";
        const finite = criterion === "max_step" && limit !== Infinity;
        const note = finite ? TEXT.ranking.max_step_limited({ limit }) : copy.note;
        const full = values ? shown + " " + copy.unit({ value }) : TEXT.ranking.no_value;
        slot.querySelector(".rank-tip-value").textContent = full;
        slot.querySelector(".rank-tip-note").textContent = note;
        slot.setAttribute("aria-label", TEXT.ranking.rank_slot_label({ rank: Number(slot.dataset.index) + 1, label: copy.label, value: full + ", " + note }));
        // The biggest step also says how close it is to the limit: amber within 5 levels of it, red at it.
        slot.classList.toggle("near", Boolean(values) && finite && value >= limit - 5 && value < limit);
        slot.classList.toggle("at", Boolean(values) && finite && value >= limit);
    }
    // A new result is on its way: fade the old numbers.
    box.classList.toggle("updating", running);
}

function rankSlot(criterion, index) {
    const copy = TEXT.ranking.criteria[criterion];
    const move = by => {
        const to = index + by;
        if (to < 0 || to >= state.priority.length) return;
        setPriority(movePriority(state.priority, index, by));
        document.querySelector(`#metrics .rank-slot[data-criterion="${criterion}"]`)?.focus({ preventScroll: true });
    };
    return h("li", { class: "rank-item", "data-criterion": criterion },
        h("button", {
            type: "button", class: "rank-slot" + (index === 0 ? " primary" : ""), "data-index": index, "data-criterion": criterion,
            onpointerdown: event => liftReorder(event, event.currentTarget.closest(".rank-item"), index, {
                matches: ".rank-item",
                onDrop: to => (to !== index ? setPriority(movePriority(state.priority, index, to - index)) : renderMetrics(true)),
                onCancel: () => renderMetrics(true)
            }),
            // (The game tooltip, as the step hotbar's slots show theirs: Results.js placeHotbarTip, fixed under the slot and kept in the window.)
            onpointerenter: event => placeHotbarTip(event.currentTarget, true), onfocus: event => placeHotbarTip(event.currentTarget, true), // (flush with the slot's edge)
            onkeydown: event => {
                if (!event.shiftKey) return;
                const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                if (!by) return;
                event.preventDefault();
                event.stopPropagation(); // (before roving moves the focus)
                move(by);
            }
        },
            h("span", { class: "rank-number", "aria-hidden": "true" }, index + 1),
            h("img", { class: "rank-picture", src: "img/" + RANK_PICTURES[criterion] + ".svg", alt: "", draggable: "false" }),
            h("span", { class: "rank-value " + criterion, "aria-hidden": "true" }),
            index === 0 ? h("span", { class: "rank-ring", "aria-hidden": "true" }) : null,
            h("div", { class: "hotbar-tip mc-tooltip rank-tip", "aria-hidden": "true" },
                h("div", { class: "rank-tip-name" }, (index + 1) + ". " + copy.label),
                h("div", { class: "mc-ench rank-tip-value" }),
                h("div", { class: "mc-ench rank-tip-note" }))
        ),
        h("span", { class: "rank-name", "aria-hidden": "true" }, copy.label)
    );
}


