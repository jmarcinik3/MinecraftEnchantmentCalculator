// The Settings menu (game rules, display), "Your level" (the chip in Section 4's progress row and its popover) and the rename box (drawn by the Item card).
import { EDITIONS, MAX_NAME_LENGTH, MAX_STEP_LEVELS, MOD_IDS, applyRename, modsInEffect, clampStepLimit, cleanName, MOD_LABELS } from "./Logic.js";
import { TEXT } from "./Text.js";
import { logic, mod_data, state } from "./Store.js";
import { $, closeOnOutside, descriptionsAlways, focusState, onViewportChange, placeFloating, restoreFocus, glintsOn, h, holdRepeat, segmented, motionIgnored, setDescriptionsAlways, setGlintsOn, readStorage, setMotionIgnored, writeStorage } from "./Dom.js";
import { loadChecklist, orderKey, renderResults } from "./Results.js";
import { keepResult, last_result, running, scheduleCalculation, refreshBreak } from "./Calc.js";
import { saveToUrl } from "./Link.js";
import { floatBubble, infoTip } from "./Tips.js";
import { closeRow, inertCopy, openRow } from "./Motion.js";
import { applyMods, commit, mod_pending, openFeedbackForm, setAllowIncompatible, setEdition, setMod, setupMenuClosing, currentTheme, setTheme } from "./App.js";

// Kept in this browser only (not in share links): they are about the viewer, not the setup.
const LEVEL_STORAGE_KEY = "enchantment-calculator-level";
const LEVEL_ON_STORAGE_KEY = "enchantment-calculator-level-on";
const MAX_PLAYER_LEVEL = 24791; // the highest level in either edition
let player_level = cleanLevel(readStorage(LEVEL_STORAGE_KEY, null)); // "Your level", or null when blank
// Whether the steps follow "Your level". Off keeps the number for when it is turned on again.
let level_on = readStorage(LEVEL_ON_STORAGE_KEY, player_level != null) === true;
// The step limit in effect, or Infinity when it is turned off.
export function stepLimit() {
    return state.no_step_limit ? Infinity : state.max_step;
}

// A mod's name before its data file has loaded (the switch shows it, and loads the file when pressed).

const ENCHANTING_TABLE_LEVEL = 30; // the enchanting table's top offer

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
                optionRow([TEXT.ranking.descriptions, helpTip("descriptions-help", TEXT.ranking.descriptions_help_label, TEXT.ranking.descriptions_help)], descriptionsControl()),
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

// Enchantment descriptions in section 2: On hover (the default) | Always, kept in this browser (Dom.js).
// Theme: Light | Dark (App.js setTheme; the device's own setting until one is chosen).
function themeControl() {
    const now = currentTheme();
    const choice = (value, content) => ({ selected: now === value, content, onclick: () => setTheme(value), attrs: { "data-focus": "theme-" + value } });
    return segmented("theme-switch", TEXT.ranking.theme, [choice("light", TEXT.page.theme_light_label), choice("dark", TEXT.page.theme_dark_label)]);
}

function descriptionsControl() {
    const always = descriptionsAlways();
    const choice = (value, content) => ({
        selected: always === value, content, onclick: () => { setDescriptionsAlways(value); renderSettings(); },
        attrs: { "data-focus": "descriptions-" + (value ? "always" : "hover") }
    });
    // (on its own, like the Java | Bedrock switch: in a rule-control box it stretched past its two words)
    return segmented("descriptions-switch", TEXT.ranking.descriptions, [choice(false, TEXT.ranking.descriptions_hover), choice(true, TEXT.ranking.descriptions_always)]);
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
    const place = () => {
        if (!menu.open) return;
        // Even margins (16px) on a phone, where the panel fills the width; else under the button's right edge.
        const { top } = placeFloating(panel, menu.querySelector("summary").getBoundingClientRect(), { align: "end", margin: 16, room: document.documentElement.clientWidth, flip: false });
        // Never past the bottom of the window (a phone on its side): it scrolls inside instead.
        panel.style.maxHeight = Math.max(120, innerHeight - top - 12) + "px";
    };
    menu.addEventListener("toggle", place);
    menu.querySelector("summary").addEventListener("click", () => requestAnimationFrame(place));
    onViewportChange(place);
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

// Your level, in the popover under the Lv chip: a switch for following it through the steps ("Track my level"). On, it opens the
// number (− / + around a game-style green number with an XP bar under it, which fills toward the
// levels the current order needs; holding − or + repeats), a button that sets it to exactly what
// is needed, and a line saying whether it is enough or how many levels are missing. It only
// changes what the steps show, so it redraws just the results.
function levelControl() {
    const input = h("input", {
        type: "number", class: "xp-value", id: "player-level", "data-focus": "player-level",
        min: 0, max: MAX_PLAYER_LEVEL, inputmode: "numeric", value: player_level, placeholder: "–",
        "aria-label": TEXT.ranking.your_level_label,
        oninput: event => setPlayerLevel(event.target.value.trim() === "" ? null : Number(event.target.value), false),
        // (Typed -5 or 2.5 is kept as 0 or 2: the box shows that once the typing is done.)
        onchange: event => { event.target.value = player_level == null ? "" : player_level; }
    });
    const step = (delta, sign, label) => holdButton({
        class: "xp-step", "data-focus": "level-" + (delta < 0 ? "down" : "up"), "aria-label": label
    }, sign, () => setPlayerLevel((player_level == null ? 0 : player_level) + delta, true));
    const switcher = ruleSwitch(level_on, TEXT.ranking.track_level, () => setLevelOn(!level_on),
        { class: "level-toggle", "data-focus": "level-toggle", title: TEXT.ranking.use_level_help });
    const body = level_on ? h("div", { class: "level-body" },
        h("div", { class: "level-row" },
            h("div", { class: "xp-box" },
                step(-1, "−", TEXT.ranking.level_down_label),
                h("div", { class: "xp-field" }, input, h("div", { class: "xp-bar", id: "xp-bar" }, h("div", { class: "xp-fill" }))),
                step(1, "+", TEXT.ranking.level_up_label)
            ),
            // Exactly the levels the unticked steps still need (filled in by updateLevelMeter, which knows the order).
            h("button", {
                type: "button", class: "btn small level-set", id: "level-set", "data-focus": "level-set",
                title: TEXT.ranking.set_needed_help,
                onclick: () => {
                    const node = resultNode();
                    if (node) setPlayerLevel(remainingLevels(logic.collectSteps(node)).needed, true);
                }
            })
        ),
        h("p", { class: "level-status", id: "level-status", "aria-live": "polite" })
    ) : null;
    return h("div", { class: "level-control" }, switcher, body);
}

// Turning it on with no number yet starts at 30 (the enchanting table's top level).
function setLevelOn(on) {
    level_on = on;
    writeStorage(LEVEL_ON_STORAGE_KEY, level_on);
    if (on && player_level == null) {
        player_level = ENCHANTING_TABLE_LEVEL;
        writeStorage(LEVEL_STORAGE_KEY, player_level);
    }
    // The number, the button and the status open or close under the switch.
    const old_body = document.querySelector("#level-pop .level-body");
    const copy = old_body ? inertCopy(old_body) : null;
    renderLevelPop();
    const body = document.querySelector("#level-pop .level-body");
    if (body) openRow(body);
    else if (copy) closeRow(document.querySelector("#level-pop .level-control"), copy);
    renderResults();
}

// Whether the popover is open (it belongs to the chip in the progress row, so it closes when the chip is gone).
let level_pop_open = false;

// The chip beside the progress bar: "Lv 30" while tracking (lit), else "Set level". It opens the popover.
export function levelChip() {
    const level = activeLevel();
    return h("button", {
        type: "button", class: "level-chip" + (level != null ? " on" : ""), title: TEXT.ranking.your_level_help,
        "aria-haspopup": "dialog", "aria-expanded": String(level_pop_open), "aria-controls": "level-pop",
        onclick: event => {
            level_pop_open = !level_pop_open;
            event.currentTarget.setAttribute("aria-expanded", String(level_pop_open));
            placeLevelPop();
            if (level_pop_open) {
                const first = $("#level-pop").querySelector("button, input");
                if (first) first.focus({ preventScroll: true });
            }
        }
    }, level != null ? TEXT.ranking.level_chip({ level }) : TEXT.ranking.level_chip_off);
}

// The popover's contents: a title and the level controls. Redrawn when the setup or the language changes (not while typing a level).
export function renderLevelPop() {
    const pop = $("#level-pop");
    const focused = focusState(pop);
    pop.setAttribute("aria-label", TEXT.ranking.your_level);
    pop.replaceChildren(h("div", { class: "level-pop-title" }, TEXT.ranking.your_level), levelControl());
    restoreFocus(pop, focused);
    updateLevelMeter();
}

// Under the chip (above it near the window's foot), kept on screen; hidden when closed or when the chip is not on the page (no order).
export function placeLevelPop() {
    const pop = $("#level-pop");
    const chip = document.querySelector("#results .level-chip");
    if (!chip) level_pop_open = false;
    pop.hidden = !level_pop_open;
    if (!level_pop_open) return;
    placeFloating(pop, chip.getBoundingClientRect(), { margin: 16, room: document.documentElement.clientWidth });
}

// Closes on a click outside it (and its chip) and on Escape, which puts the focus back on the chip; follows the chip as the page scrolls.
export function setupLevelPop() {
    const close = () => { level_pop_open = false; placeLevelPop(); for (const chip of document.querySelectorAll("#results .level-chip")) chip.setAttribute("aria-expanded", "false"); };
    closeOnOutside({
        open: () => level_pop_open,
        inside: "#level-pop, .level-chip",
        close,
        refocus: () => $("#results .level-chip")
    });
    onViewportChange(placeLevelPop);
    $("#level-pop").addEventListener("keydown", event => {
        if (event.key !== "Tab") return;
        const stops = [...event.currentTarget.querySelectorAll("button:not(:disabled), input:not(:disabled), [tabindex='0']")].filter(el => el.getClientRects().length);
        if (!stops.length) return;
        const first = stops[0], last = stops[stops.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
}

// "Enough for this order" or "Need N more levels", for Your level against the levels an order needs.
export const levelStatusText = (level, needed) => (level >= needed ? TEXT.ranking.level_enough_now : TEXT.ranking.level_need_more({ short: needed - level }));

// The level the steps follow, or null when "Your level" is off or blank.
export function activeLevel() {
    return level_on ? player_level : null;
}

// A button that acts once when pressed and keeps acting while held. Keyboard presses
// (Enter, Space) act once through the click.
function holdButton(attrs, text, act) {
    return h("button", {
        type: "button", ...attrs,
        onpointerdown: event => { if (event.button === 0) holdRepeat(event, act, { stop_on_leave: true }); },
        onclick: event => { if (event.detail === 0) act(); }
    }, text);
}

// A level as a whole number from 0 to the game's highest, or null (blank) for anything that isn't a number.
function cleanLevel(value) {
    return typeof value !== "number" || !Number.isFinite(value) ? null : Math.min(MAX_PLAYER_LEVEL, Math.max(0, Math.floor(value)));
}

// `null` clears it. `update_input`: also show the new value in the box (not while
// typing in it, which would move the cursor).
function setPlayerLevel(value, update_input) {
    player_level = cleanLevel(value);
    writeStorage(LEVEL_STORAGE_KEY, player_level);
    if (update_input) $("#player-level").value = player_level == null ? "" : player_level;
    renderResults();
}

// A step ticked (levels > 0) or unticked (< 0) while tracking: the tracked level pays for it or gets it back. The caller redraws.
// Takes `levels` from Your level (a negative number gives them back) and returns what it really took: 0 while not tracking,
// less than asked when the level reaches 0. Results.js saveTicks keeps that per step, so unticking gives back exactly it.
export function spendLevels(levels) {
    if (!level_on || player_level == null) return 0;
    const before = player_level;
    player_level = cleanLevel(player_level - levels);
    writeStorage(LEVEL_STORAGE_KEY, player_level);
    const input = $("#player-level");
    if (input) input.value = player_level;
    return before - player_level;
}

// What is still to spend, for "Your level": ticked steps are done, so their levels are
// already gone from the player's level and count as 0 here. (The Levels tile keeps the
// whole order's total.) Returns { costs: per step in step order, needed: their sum }.
export function remainingLevels(steps) {
    const done = loadChecklist(orderKey(steps));
    const costs = steps.map(step => (done.has(step.number) ? 0 : step.node.merge_levels));
    return { costs, needed: costs.reduce((total, cost) => total + cost, 0) };
}

// The finished order, or null while there is none.
export function resultNode() {
    const node = last_result && last_result.status === "ok" ? last_result.node : null;
    return node && node.left ? node : null;
}

// The XP bar under "Your level": how far the level goes toward what the order needs.
export function updateLevelMeter() {
    const bar = $("#xp-bar");
    if (!bar) return;
    const node = resultNode();
    const levels = node ? remainingLevels(logic.collectSteps(node)) : null;
    const needed = levels ? levels.needed : 0;
    const active = activeLevel();
    const level = active == null ? 0 : active;
    const share = needed && active != null ? Math.min(1, level / needed) : 0;
    bar.firstChild.style.width = (share * 100).toFixed(1) + "%";
    bar.classList.toggle("enough", Boolean(needed) && active != null && level >= needed);
    bar.title = !needed || active == null ? ""
        : level >= needed ? TEXT.ranking.level_enough({ needed })
            : TEXT.ranking.level_short_of({ short: needed - level, needed });

    const set = $("#level-set");
    set.textContent = levels ? TEXT.ranking.set_needed({ levels: needed }) : TEXT.ranking.set_needed_none;
    set.disabled = !levels;
    // Enough, or how many levels are missing (nothing while there is no order or no number).
    const status = $("#level-status");
    const known = Boolean(needed) && active != null;
    status.textContent = known ? levelStatusText(level, needed) : "";
    status.className = "level-status" + (!known ? "" : level >= needed ? " enough" : " short");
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
