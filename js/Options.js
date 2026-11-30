// The Settings menu (game rules, display) and the rename box (drawn by the Item card).
import { EDITIONS, MAX_NAME_LENGTH, MAX_STEP_LEVELS, MOD_IDS, applyRename, modsInEffect, clampStepLimit, cleanName, MOD_LABELS } from "./Logic.js";
import { TEXT } from "./Text.js";
import { logic, mod_data, state } from "./Store.js";
import { $, focusState, follow, placeFloating, restoreFocus, glintsOn, h, segmented, motionIgnored, setGlintsOn, setMotionIgnored } from "./Dom.js";
import { renderResults } from "./Results.js";
import { keepResult, last_result, running, scheduleCalculation, refreshBreak } from "./Calc.js";
import { saveToUrl } from "./Link.js";
import { floatBubble, infoTip } from "./Tips.js";
import { applyMods, commit, mod_pending, openFeedbackForm, setAllowIncompatible, setEdition, setMod, setupMenuClosing, currentTheme, setTheme } from "./App.js";

// The step limit in effect, or Infinity when it is turned off.
export function stepLimit() {
    return state.no_step_limit ? Infinity : state.max_step;
}


// The Settings menu in the page header: the game rules (the level limit and Allow conflicts, the edition, the mods) and the display
// settings, redrawn whenever the setup changes (the menu stays open while they do).
export function renderSettings() {
    const panel = $("#limit-panel");
    const focused = focusState(panel);

    // The settings menu: the game rules (the level limit, whether conflicting enchantments may go together, the edition and the
    // mods: they apply everywhere) as a subsection, then the display settings. The menu stays open while they change.
    panel.replaceChildren(
        h("div", { class: "options-panel-head" }, h("div", { class: "options-panel-title" }, TEXT.ranking.settings)),
        h("section", { class: "settings-section" },
            h("div", { class: "settings-section-head" },
                h("div", { class: "settings-section-title" }, TEXT.ranking.options),
                h("button", {
                    type: "button", class: "btn small", "data-focus": "rules-reset", title: TEXT.ranking.rules_reset_help,
                    disabled: rulesAreVanilla(), onclick: resetRules
                }, TEXT.ranking.rules_reset)),
            h("div", { class: "options" },
                optionRow(TEXT.ranking.edition, editionControl()),
                // No hover titles on these labels: the "?" beside each says what it is for.
                optionRow([TEXT.ranking.level_limit, helpTip("limit-help", TEXT.ranking.level_limit_help_label, TEXT.ranking.level_limit_help)], limitControl()),
                optionRow(TEXT.ranking.no_limit, noLimitSwitch()),
                optionRow([TEXT.ranking.allow_conflicts, helpTip("conflicts-help", TEXT.ranking.allow_conflicts_help_label, TEXT.ranking.allow_conflicts_help)], conflictsSwitch()),
                optionRow([TEXT.ranking.mods, helpTip("mods-help", TEXT.ranking.mods_help_label, TEXT.ranking.mods_help)], modsControl()))),
        h("section", { class: "settings-section" },
            h("div", { class: "settings-section-head" }, h("div", { class: "settings-section-title" }, TEXT.ranking.display)),
            h("div", { class: "options" },
                optionRow([TEXT.ranking.show_motion, helpTip("motion-help", TEXT.ranking.show_motion_help_label, TEXT.ranking.show_motion_help)], motionSwitch()),
                optionRow([TEXT.ranking.glints, helpTip("glint-help", TEXT.ranking.glints_help_label, TEXT.ranking.glints_help)], glintSwitch()),
                optionRow(TEXT.ranking.theme, themeControl()))),
        // Feedback: the header's form, from here too (the menu closes and the form opens).
        h("section", { class: "settings-section" },
            h("div", { class: "settings-section-head" }, h("div", { class: "settings-section-title" }, TEXT.page.feedback_button)),
            h("div", { class: "options" },
                h("button", {
                    type: "button", class: "btn small settings-feedback", "data-focus": "settings-feedback",
                    onclick: () => { $("#options-menu").open = false; openFeedbackForm(); }
                }, TEXT.page.feedback_title + "…")))
    );
    const summary = TEXT.ranking.settings + ": " + optionsSummary();
    $("#options-summary").textContent = TEXT.ranking.settings;
    // A dot on the button says a game rule isn't the game's own (on phones the button is the gear alone);
    // its label says how they are set.
    const button = $("#options-menu > summary");
    button.classList.toggle("changed", !rulesAreVanilla());
    button.setAttribute("aria-label", summary);
    button.title = summary;

    restoreFocus(panel, focused);
}

// The mods in effect: they are Java only, so in Bedrock the ones chosen are kept for Java but count for nothing.
function modsOn() {
    return modsInEffect(state.edition, state.mods);
}

// The game's own rules: the level limit 39, no conflicting enchantments together and no mods.
function rulesAreVanilla() {
    return !state.no_step_limit && state.max_step === MAX_STEP_LEVELS && !state.allow_incompatible && !modsOn().length;
}

// Back to the game's own rules, in one step (the menu stays open).
function resetRules() {
    state.max_step = MAX_STEP_LEVELS;
    state.no_step_limit = false;
    if (modsOn().length) {
        state.mods = [];
        applyMods();
    }
    if (state.allow_incompatible) setAllowIncompatible(false);
    else commit();
}

// "Level limit 39" (or "No level limit"), plus " · Conflicts allowed" when they are and the mods that are
// on: what the game rules button says (as its hover title and label) so a rule that isn't the game's own
// is known with the menu closed.
function optionsSummary() {
    const limit = state.no_step_limit ? TEXT.ranking.options_no_limit : TEXT.ranking.options_limit({ limit: state.max_step });
    const parts = [limit];
    if (state.allow_incompatible) parts.push(TEXT.ranking.options_conflicts);
    for (const id of modsOn()) if (mod_data[id]) parts.push(mod_data[id].label);
    return TEXT.ranking.options + ": " + parts.join(" · ");
}

// What a game rule is for, in a "?" tip beside its label (tap on phones). Its bubble
// floats over the page, like the other "?" bubbles.
function helpTip(id, label, text) {
    const tip = infoTip(id, "?", label, text, "option-help");
    floatBubble(tip);
    return tip;
}

// Java or Bedrock: their anvil rules differ. Not a rule "Reset to vanilla" changes (both are the game).
function editionControl() {
    return segmented("edition-switch", TEXT.page.edition_label, EDITIONS.map(edition => ({
        selected: state.edition === edition, content: TEXT.page.editions[edition].label, onclick: () => setEdition(edition),
        attrs: { "data-focus": "edition-" + edition, title: TEXT.page.editions[edition].help }
    })));
}

// An on/off switch button: the track and thumb, then `text`. `attrs` are more attributes (class, data-focus, title, aria-label, disabled...).
function ruleSwitch(on, text, onclick, attrs = {}) {
    return h("button", {
        type: "button", role: "switch", "aria-checked": String(on), onclick, ...attrs,
        class: "rule-switch" + (attrs.class ? " " + attrs.class : "") + (on ? " on" : "")
    }, h("span", { class: "rule-switch-track", "aria-hidden": "true" }, h("span", { class: "rule-switch-thumb" })), h("span", {}, text));
}
const onOff = on => (on ? TEXT.ranking.switch_on : TEXT.ranking.switch_off);

// Show animations: an on/off switch (on by default), kept in this browser (Dom.js). Off, nothing on the page moves, fades or slides (the glints have their own switch).
function motionSwitch() {
    const on = !motionIgnored();
    return h("div", { class: "rule-control" },
        ruleSwitch(on, onOff(on), () => { setMotionIgnored(on); renderSettings(); }, { "data-focus": "motion-on", "aria-label": TEXT.ranking.show_motion }));
}

// Theme: Light | Dark (App.js setTheme; the device's own setting until one is chosen).
function themeControl() {
    const now = currentTheme();
    const choice = (value, content) => ({ selected: now === value, content, onclick: () => setTheme(value), attrs: { "data-focus": "theme-" + value } });
    return segmented("theme-switch", TEXT.ranking.theme, [choice("light", TEXT.page.theme_light_label), choice("dark", TEXT.page.theme_dark_label)]);
}

// Glints: an on/off switch, kept in this browser (Dom.js). Off, the slots' and chosen rows' sheen stops (slots keep a still band).
// With the device asking for reduced motion the glints are stopped whatever this says, so the switch shows Off, disabled, with a note.
function glintSwitch() {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const on = glintsOn() && !reduced;
    return h("div", { class: "rule-control" },
        ruleSwitch(on, onOff(on), () => { setGlintsOn(!on); renderSettings(); }, { disabled: reduced, "data-focus": "glints", "aria-label": TEXT.ranking.glints }),
        reduced ? h("span", { class: "mod-note" }, TEXT.ranking.glints_reduced) : null
    );
}

// Allow conflicts: an on/off switch.
function conflictsSwitch() {
    const on = state.allow_incompatible;
    return h("div", { class: "rule-control" },
        ruleSwitch(on, onOff(on), () => setAllowIncompatible(!on), { "data-focus": "allow-conflicts", "aria-label": TEXT.ranking.allow_conflicts }));
}

// Mods: a switch for each mod whose enchantments can be added, with where its numbers come from. Mods are
// Java only, so on Bedrock the switches are off and disabled. The data loads when first needed.
function modsControl() {
    const java = state.edition === "java";
    return h("div", { class: "mods-control" }, MOD_IDS.map(id => {
        const loading = mod_pending.has(id); // (its file is on its way: shown on, and not clickable until it arrives)
        const on = java && (loading || (state.mods.includes(id) && Boolean(mod_data[id])));
        const mod = mod_data[id];
        // Hovering the row says where the mod works and for which Minecraft version (its note), once its file has loaded.
        return h("div", { class: "mod-row", title: java ? mod?.note : null },
            ruleSwitch(on, mod ? mod.label : MOD_LABELS[id], () => setMod(id, !on), { disabled: !java || loading, "aria-busy": loading ? "true" : null, "data-focus": "mod-" + id, "aria-label": mod ? mod.label : MOD_LABELS[id] }),
            java ? null : h("span", { class: "mod-note" }, TEXT.ranking.mods_java_only));
    }));
}

// The panel is position: fixed, placed under the button whenever it opens and as the
// page or the right column scrolls: inside the right column it would count as the
// column's content, and stick out of (or add a scrollbar to) a short column. It ends at the button's right edge, kept on screen.
export function setupOptionsMenu() {
    const menu = $("#options-menu");
    const panel = $("#limit-panel");
    setupMenuClosing(menu); // its title and label come from renderSettings
    // Even margins (16px) on a phone, where the panel fills the width; else under the button's right edge. Never past the bottom of the
    // window (a phone on its side): it scrolls inside instead. It follows the button while the menu is open (Dom.js follow).
    const place = (el, rect) => {
        const { top } = placeFloating(el, rect, { align: "end", margin: 16, room: document.documentElement.clientWidth, flip: false });
        el.style.maxHeight = Math.max(120, innerHeight - top - 12) + "px";
    };
    const open = () => { if (menu.open) follow(panel, menu.querySelector("summary"), { place, showing: () => menu.open }); };
    menu.addEventListener("toggle", open);
    menu.querySelector("summary").addEventListener("click", () => requestAnimationFrame(open));
}

function optionRow(label, control) {
    return [
        h("span", { class: "option-label" }, label),
        h("div", { class: "option-control" }, control)
    ];
}

// Level limit: a slider from 1 to 39 (No limit is the switch under it, noLimitSwitch). The number on the right can be tapped to type a value.
// Dragging only redraws the number; the new limit is used when the slider is let go.
function limitControl() {
    const unlimited = state.no_step_limit;
    const shown = value => (unlimited && value === state.max_step ? TEXT.ranking.unlimited : String(value));
    const value_button = h("button", {
        type: "button", class: "limit-value" + (unlimited ? " unlimited" : ""), "data-focus": "limit-value",
        title: TEXT.ranking.level_limit_edit_label, "aria-label": TEXT.ranking.level_limit_edit_label,
        onclick: () => editLimit(value_button)
    }, shown(state.max_step));
    const slider = h("input", {
        type: "range", class: "limit-slider" + (unlimited ? " off" : ""), min: 1, max: MAX_STEP_LEVELS, step: 1,
        value: state.max_step, "data-focus": "limit-slider", "aria-label": TEXT.ranking.level_limit_label,
        oninput: event => {
            value_button.textContent = event.target.value;
            value_button.classList.remove("unlimited");
            event.target.classList.remove("off");
            paintSlider(event.target);
        },
        onchange: event => setLimit(event.target.value)
    });
    paintSlider(slider);
    return h("div", { class: "limit" },
        h("span", { class: "limit-end", "aria-hidden": "true" }, "1"),
        slider,
        value_button
    );
}

// No limit (for mods that remove "Too Expensive!"): an on/off switch like the other rules, its own row under the slider; on, the slider dims and
// the number says ∞. (It was an ∞ button squeezed between the slider and the number: three controls for one value.)
function noLimitSwitch() {
    const on = state.no_step_limit;
    return h("div", { class: "rule-control" },
        ruleSwitch(on, onOff(on), () => { state.no_step_limit = !on; commit(); }, { "data-focus": "limit-infinity", "aria-label": TEXT.ranking.no_limit, title: TEXT.ranking.no_limit_help }));
}

// The filled part of the track, up to the handle.
function paintSlider(slider) {
    const share = (slider.value - slider.min) / (slider.max - slider.min);
    slider.style.setProperty("--fill", (share * 100).toFixed(1) + "%");
}

// Moving the slider or typing a number always means "use this limit".
function setLimit(value) {
    state.max_step = clampStepLimit(value);
    state.no_step_limit = false;
    commit();
}

// Whether a mouse button or finger is down. Leaving the typed limit by pressing another
// control in the panel (∞, Allow conflicts) must not redraw the panel before that press
// becomes a click, or the click lands on a removed button and is lost.
let pointer_down = false;
addEventListener("pointerdown", () => { pointer_down = true; }, true);
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => { pointer_down = false; }, true);

// Runs `redraw` now, or once the press that is under way has become its click.
function afterPress(redraw) {
    if (!pointer_down) { redraw(); return; }
    addEventListener("pointerup", () => setTimeout(redraw), { once: true });
}

// Swaps the number for a box to type in: Enter or leaving it uses the value, Escape
// puts the number back.
function editLimit(button) {
    let done = false;
    const finish = use => {
        if (done) return;
        done = true;
        if (use && input.value.trim() !== "") {
            // The limit applies at once, so a click on ∞ that follows builds on it.
            state.max_step = clampStepLimit(input.value);
            state.no_step_limit = false;
            afterPress(commit);
        } else afterPress(renderSettings);
    };
    const input = h("input", {
        type: "number", class: "limit-edit", min: 1, max: MAX_STEP_LEVELS, inputmode: "numeric",
        value: state.max_step, "data-focus": "limit-value", "aria-label": TEXT.ranking.level_limit_label,
        onkeydown: event => {
            if (event.key === "Enter") { event.preventDefault(); finish(true); } // (else the redrawn, focused number takes this Enter as a click and opens the box again)
            if (event.key === "Escape") { event.stopPropagation(); finish(false); }
        },
        onblur: () => finish(true)
    });
    button.replaceWith(input);
    input.focus();
    input.select();
}

// The finished order, or null while there is none.
export function resultNode() {
    const node = last_result && last_result.status === "ok" ? last_result.node : null;
    return node && node.left ? node : null;
}

// Rename (in the Item card, above the item's slot as the anvil has it): one box drawn like the anvil's name field. Empty means no rename, and shows the
// item's own name in gray as a hint; any typed name (even the item's own) renames the item
// in the last step (+1 level), in white italics as the game shows renamed items. Inside:
// the name tag (lit while renaming), the name, a "+1 level" badge while renaming, and a
// count against the edition's limit.
export function nameField() {
    const limit = MAX_NAME_LENGTH[state.edition];
    const original = state.item ? logic.itemName(state.item) : "";
    const count = h("span", { class: "name-count" });
    const input = h("input", {
        type: "text", class: "anvil-name-input", value: state.rename_to, maxlength: limit, "data-focus": "rename-to",
        placeholder: original || TEXT.ranking.rename_placeholder, "aria-label": TEXT.ranking.rename_label,
        oninput: event => {
            state.rename_to = cleanName(event.target.value, state.edition);
            const renaming = syncRename();
            showState();
            saveToUrl();
            // Starting or ending a rename adds or takes off 1 level on the last step: the order found stays the best, so its costs are
            // changed in place (Logic applyRename) instead of searching again. A search runs only when that can't be done: a search in
            // flight (it has the old rename), the last step passing the limit, or no order (ending a rename may make one fit).
            // Otherwise only the name on the result changes. This box is never redrawn while typing, which would move the cursor.
            if (renaming !== was_renaming) {
                was_renaming = renaming;
                const node = last_result && last_result.status === "ok" ? last_result.node : null;
                const kept = !running && node && applyRename(node, renaming, stepLimit());
                const nothing_to_do = !running && last_result && last_result.status === "ok" && !node && renaming; // no order, and renaming only adds
                if (kept || nothing_to_do) keepResult(); // the result on screen now fits the new rename
                else scheduleCalculation();
                if (nothing_to_do) refreshBreak(); // (no order: where it breaks moves by the rename's level)
            }
            renderResults();
        }
    });
    // (The field is a thin line in its bar: a tap anywhere on the bar types in it.)
    const box = h("div", { class: "anvil-name", title: TEXT.ranking.rename_help, onclick: event => { if (event.target !== input) input.focus(); } },
        nameTagIcon(),
        input,
        h("span", { class: "rename-cost" }, TEXT.ranking.rename_cost),
        count
    );
    let was_renaming = state.rename;
    const showState = () => {
        const used = input.value.length; // UTF-16 units, as the game and maxlength count
        count.textContent = TEXT.ranking.name_count({ count: used, max: limit });
        count.title = TEXT.ranking.name_count_label({ count: used, max: limit });
        box.classList.toggle("renaming", state.rename);
    };
    showState();
    return box;
}

// The game's name tag (img/name_tag.svg).
function nameTagIcon() {
    return h("img", { class: "name-tag-icon", src: "img/name_tag.svg", alt: "", "aria-hidden": "true" });
}

// Renaming is on exactly when a name is typed. Returns whether it is.
export function syncRename() {
    state.rename = state.rename_to.trim() !== "";
    return state.rename;
}
