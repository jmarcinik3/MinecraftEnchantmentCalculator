// The "?" bubbles.
import { $, closeOnOutside, h, onViewportChange, placeFloating } from "./Dom.js";

// The "?" in the ranking panel under Section 4's receipt: shows how the tiles rank on hover or keyboard focus (CSS),
// and on tap for touch screens, where hover tooltips never appear. Tapping elsewhere or
// pressing Escape closes it.
export function setupInfoTip() {
    const button = $("#rank-help");
    button.addEventListener("click", event => toggleTip(event, button.closest(".info-tip")));
    floatBubble(button.closest(".info-tip"));
    // Any open tip closes on a click elsewhere or on Escape.
    closeOnOutside({
        open: () => document.querySelector(".info-tip.open"),
        close(event) { for (const tip of document.querySelectorAll(".info-tip.open")) if (!event || !tip.contains(event.target)) setTipOpen(tip, false); }
    });
    // A bubble shown by keyboard focus (CSS) closes on Escape too, until the focus or pointer leaves its "?" (`.dismissed`). Escape on a "?" closes
    // only its bubble (capture, stopped): inside the Settings menu it had closed the whole menu too.
    document.addEventListener("keydown", event => {
        const tip = event.key === "Escape" && document.activeElement?.closest?.(".info-tip");
        if (!tip || tip.classList.contains("dismissed")) return;
        event.stopPropagation();
        if (tip.classList.contains("open")) { setTipOpen(tip, false); return; }
        tip.classList.add("dismissed");
        const clear = () => tip.classList.remove("dismissed");
        tip.addEventListener("focusout", clear, { once: true });
        tip.addEventListener("mouseleave", clear, { once: true });
    }, true);
}

// The "?" sits in the right column, which scrolls when its contents are too tall, so a
// bubble positioned inside it would count as content and add a scrollbar. This places the
// bubble against the window instead (position: fixed): under the "?", kept on screen, and
// following the "?" when the page or the column scrolls.
export function floatBubble(tip) {
    const bubble = tip.querySelector(".info-tip-bubble");
    // Only while it shows: a hidden bubble has no width to keep on screen.
    const place = () => {
        if (!bubble.offsetWidth) return;
        // Under the "?"; above it when it would run off the bottom of the window and there is room above.
        placeFloating(bubble, tip.querySelector("button").getBoundingClientRect());
    };
    tip.classList.add("floating");
    tip.place = place; // setTipOpen calls it once the bubble is open
    for (const type of ["mouseenter", "focusin"]) tip.addEventListener(type, () => requestAnimationFrame(place));
    if (!floating_listeners) {
        // Once for all of them, since tips in redrawn panels are new each time.
        floating_listeners = true;
        // (a copy of a tip, laid over the page for a fade-out, has no place())
        const placeAll = () => { for (const other of document.querySelectorAll(".info-tip.floating")) if (other.place) other.place(); };
        onViewportChange(placeAll);
    }
}
let floating_listeners = false;

// Tips redrawn while open (the books badge, on every edit) stay open: remembered by id.
export const open_tips = new Set();

function setTipOpen(tip, open) {
    tip.classList.toggle("open", open);
    if (open && tip.place) tip.place();
    tip.querySelector("button").setAttribute("aria-expanded", String(open));
    if (tip.id) open ? open_tips.add(tip.id) : open_tips.delete(tip.id);
}

function toggleTip(event, tip) {
    event.stopPropagation(); // (the outside-click listener would close it again)
    const opening = !tip.classList.contains("open");
    // One bubble at a time: opening one closes any other.
    if (opening) for (const other of document.querySelectorAll(".info-tip.open")) if (other !== tip) setTipOpen(other, false);
    setTipOpen(tip, opening);
}

// A small button that shows `text` in a bubble on hover, focus or tap.
export function infoTip(id, button_text, label, text, extra_class = "") {
    const tip = h("span", { class: "info-tip " + extra_class, id },
        h("button", {
            type: "button", class: "info-tip-button", "aria-label": label, "aria-expanded": "false",
            onclick: event => toggleTip(event, tip)
        }, button_text),
        h("span", { class: "info-tip-bubble", role: typeof text === "string" ? "tooltip" : "group" }, text)
    );
    if (open_tips.has(id)) {
        setTipOpen(tip, true);
        // (Placed once it is in the page and floatBubble has given it its place().)
        requestAnimationFrame(() => { if (tip.isConnected && tip.place) tip.place(); });
    }
    return tip;
}
