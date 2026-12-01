# Motion, scroll and layering rules

_READ BEFORE adding or changing any animation, scroll hold, popup or z-index._ (Moved from CLAUDE.md unchanged.)

- Motion, scroll and layering rules (audit round 3: five audits of the animation, scroll and z-order code; follow these when adding an animation):
  - Waiting for an animation: `afterAnimation(animations, fn)` only (no timer of your own, no fallback number). Its fallback counts from when the animations really start
    (`ready`: they wait for the next frame, after a long redraw) and `finish()`es them rather than running `fn` while they still play; a paused one (a test's `scrub`) is waited
    for; a hidden page (`visibilitychange`) finishes every pending one. It returns the finish, so a second toggle can end the first at once (run once, whichever comes first).
  - Heights: `easeHeight(el, from, { duration, easing, fade, during, overhang })` is the one height ease (`growSmoothly` calls it). One owner per box (`el.ease_height`): a
    new ease ends the old one first (its animation, clip and `during` restore, synchronously), so it measures the new height free of the old ease and the old one's end
    never undoes the new one's clip; `from` is measured by the caller as drawn. `.resizing` marks a box while it eases (Style.css's `overflow-clip-margin` rules).
    `overhang` clips the bottom by a clip-path and also the layout (`overflow-y: clip` + `overflow-clip-margin`, where supported), so the page shrinks with a folding step.
    `viewSnapshot` ends the eases inside the scroller before it copies it. Folds that slide by overflow use `overflow: clip`, never `hidden` (a scroll container stops a
    sticky child sticking and its margins collapsing).
  - Folds: `foldDetails` keeps `details.wantOpen` only while a slide runs (cleared in every exit, `settle`); `foldTarget(details)` is where a box is heading; set one at
    once with `setFoldNow(details, open)` (ends its slide), never `details.open = …` while it may slide. `slideSection` reverses a second toggle from the drawn height,
    gap and fade; App.js `applyCollapsed(only)` leaves a card that is still sliding alone. The Ranked by panel's finish is `afterAnimation`'s, so it runs once.
  - Tooltip lines: Motion.js `openLines(lines)` / `closeLineCopies(copies, place)` (Books' typed preview uses them too), `LINE_TIMING` (250ms ease-out) for a line, the
    box that holds it (Wanted.js renderItem's preview `growSmoothly(preview, old, LINE_TIMING)`) and `slideWidth`, so the three move together; heights are read before
    any is written.
  - Scroll: one owner at a time in Motion.js (`takeScroll`): `holdScroll(y, root)` and `keepInPlace(selector, redraw, eased, root)` put the scroll back each frame while the
    animations in `root` run (capped), a new hold ends the last, a wheel, touch, key or press lets go (`releaseScroll()` before a scroll of your own). Both return a promise:
    true when the hold ran its course, false when the reader scrolled (a tick's `revealBelow` of the next step waits for it and is skipped then). `.steps-scroll` never
    scrolls on its own (no inner-scroll branches). Section 4 opened at the page's foot, its column sticking by its bottom, grew upward over the
    heading just clicked: App.js `pinColumn` holds the column's top (`column_pin`, read by `placeResultsColumn`) while the page glides (a quarter
    of the way a frame, at most 60px) to where the column sits there by itself, then lets go. Uncheck all and its undo hold the first step whose top shows under the bars (Results.js
    `readerStep`), not the scroll. Books' mode/view switch holds the Books card's top (`holdPlace`), not the scroll, since the item card above can
    change with it. Refocusing after Escape (`closeOnOutside`, `closeDetails`, Books' picker) uses `preventScroll`. A change of the window's width
    keeps what was under the bars at the window's top (App.js `keepPlaceOnResize`, held a few frames, not while the dock's flow height follows the scroll). `revealBelow` and `revealEntry` keep clear of the item bar (`stickyTop()`, Dom.js: `--dock-h`) and of an element's own
    `scroll-margin-top` (a step's: the step hotbar's height, `--hotbar-h` on `#results`, set by `watchHotbar`).
  - Popups: `placeFloating` takes back the popup's own translate/transform (its `pop-in` entrance moved it 4px) before correcting for a containing block. Viewport
    followers (`onViewportChange(fn)`, returns its stop) run together once per animation frame, never for a scroll inside a popup's own box; Tips.js places only the
    bubbles that show. A hotbar or ranking slot's tooltip follows its slot while it shows. The hotbar's edge fades are `.hotbar-bar::before/::after` (the bar's colour over
    the row's ends, `--fade-left/right` on the bar), never a mask: a mask clips the fixed tooltips inside it. Rule: nothing that holds a popup gets a mask or clip-path.
  - Layers: the page's own z-indexes are `--z-page-tip` 24, `--z-dock` 25, `--z-header` 40, `--z-dock-tip` 45, `--z-toast` 60, `--z-drag` 70, `--z-tour` 1000 (`:root`);
    a new popup on `<body>` takes one of them. Inside a column, card or the header, z-indexes are local and small. `.results-column` is positioned at every width.
  - Glints: the slots' (`.mc-slot`, `.tree-slot`, which clip) move by a transform of a 3.5-slot-wide strip (`glint`), composited; the hotbar's slots don't clip and keep the
    background-position loop (`glint-bar`); all three names are in Dom.js `GLINTS`. `keepGlintsInStep` ignores class changes made only of `GLINT_QUIET` classes (hovers,
    morph frames, drags), since each look costs a style flush. "Show animations" off kills animations and makes transitions take 0s but keeps their delays (hover intent),
    and leaves the glints' `::after` alone (their own switch, and their off-screen pause).
  - The item card's morph: `flowHeight` never shortens the page below the scroll but never grows the dock to reach it (that fed scroll
    anchoring into a runaway under Add book's smooth reveal); whenever the dock's flow height changes (`setFlow`), scroll anchoring is off
    that frame and looked at again the next (a `scrollTo` jumping past the range landed 100px off); part way through, one form takes clicks (`.morph-late` from half way: the bar's, before
    that the card's; the bar's row lay over the card's slot and a click meant for the item menu went back to the top).
  - Folds: `foldDetails` sets `contain: paint` on the <details> while it slides (Chrome's `overflow: clip` there cuts the painting but not the
    page's length). Collapse all folds the lanes inside a box sliding shut only once it has, and puts the scroll back after measuring the boxes shut.
  - The item card's morph (Wanted.js `setupItemDock`): each frame reads the page once (`inFrame`/`readPage`: past the sentinel, the page without the dock, the scroll)
    before writing anything; `clear` runs only when something was styled (`dirty`), classes change by `toggle(name, force)`; the ResizeObserver's `refit` reads only the
    full form's heights while it is the full card at the same width (marking `geo.stale`, measured in full when the change next starts); `resetDock()` drops a morph's
    copies before `renderItem` rebuilds the card, which then animates its preview only when the card is neither condensed nor morphing; `syncDock` keeps a glide in
    progress. Scroll anchoring is off only while the dock's flow height follows the scroll (`<html class="dock-changing">`). Only scrolling input (wheel, a moving finger,
    scroll keys outside text fields, a press on the page's scroll bar) marks a scroll as the reader's for the settle glide. While the item grid is open in the card, the card
    is `position: relative; top: auto !important` at every width and `stick` writes no top. `--morph-h` is a registered, non-inherited property.
  - Books and items: × removes the entry at once and fades a keyless copy where it was (`leaveInGrid`, `cardCopy`); the picker's search redraws only the rows under the
    box (the box stays: IME composition works); the tabs' line rests on inline styles and slides from where it was drawn (read in `renderBooks`, same entry only); an open
    menu keeps its card's height of when it opened but follows the card's top (`placeUnder`); a redraw during "All N reached" closing ends it closed
    (`endCoverageClose`); `dragGesture` tells `over` only when the card under the pointer changes, and ends a drag whose button was let go unseen or whose window lost focus.
    Snapshots for a redraw's animations are skipped with motion off. Ranking.js `liftReorder` ends an item's running slide before measuring it, and eats the release's click
    after an Escape (`swallowClick`).
  - Section 4: a same-order redraw (a rename's keystroke, Uncheck all) carries on a step's ease from the height it had reached (`was_folded[].easing`; `easeFolds(heights,
    flipped)` fades the look only for steps whose fold flipped). One ResizeObserver each for the hotbar and the toolbar rows (no new one per redraw). `placeTreeStubs`
    reads every node, then writes only the changed `--stub-y`.
  - Section 4's view switch is one transaction (Motion.js `viewMorph`, the one in progress `current_morph`, ended by `viewSnapshot` before the
    next switch): `m.add(animations)`, `m.onEnd(cleanup)` (run once, last first, when every animation it was given has ended), and one clock,
    `m.onFrame(part, phase)`: each frame the "lead" parts (`{ read, write }`: a step's result icon circling its arrow, morphStep) all read, then all
    write; then every icon copy's place is read once (`at.icon(id)`, layer coordinates); then the "follow" parts (Tree tooltips riding their icon,
    the flying words, the tree's lines) write from it. A new part of a switch registers here, never its own requestAnimationFrame loop or timer.
    The arc takes back the shift it set last frame instead of clearing it to measure (`ownShift`, Dom.js, gives a CSS translate's start). Layers
    are `VIEW_Z` (card frame -3, old copy -2 / 2, panel frame -1, caption 1, clone 2, flyer 3), and every copy laid in the layer starts from `FLYER`.
  - The item card's scroll range is derived (`dockRange`: what the card gives up between its forms, less `lead`, kept within 80-260px), so the
    dock's flow height is the same at both ends and Steps from the tall card lands where it should (tested at 375px: 91px, under the 73px bar).
  - Fixed popups that follow an anchor go through Dom.js `follow(el, anchor, { showing, lost, place, ...placeFloating options })`: one viewport
    pass a frame, every anchor read then every popup placed, letting go by itself when it stops showing or its anchor goes (`lost`). The "?"
    bubbles, the Settings panel, the hotbar and ranking tooltips, the conflict chip's tooltip, the cost breakdown and the search's progress use it.
    Tooltips that hang inside their own box (the item grid's, the Books shelf's, Compact's slots) use Dom.js `keepTipInView` (`--tip-shift`, and
    above their anchor near the window's foot).
  - Drags: Dom.js `pointerDrag(press, { threshold, hold_ms, start, move, drop, cancel })` is the one gesture (Books' `dragGesture` and Ranking.js
    `liftReorder` are built on it): threshold or touch hold, Escape / lost release / cancelled pointer / window blur cancel, the release's click
    eaten (`swallowNextClick`), one at a time (`dragActive()`).
  - A done step dims part by part (the panel's colours mixed toward the card, its slots, labels, "+" and arrow by opacity, the tooltips only where
    they are part of the row, the cost chip until open), never with an opacity on a box that holds a popup; the compact tree's hover tooltips of
    done lines are whole.
  - Shared pieces in Motion.js (review round): `styleWhile(el, styles)` sets inline styles for an animation and returns what puts the old values
    back (`easeHeight` likewise restores what the element had, never blanks it); `foldBoxes(elements, { open, timing, sides, fade, place })` is
    the one "open from nothing / close a copy where it was" (`openBox`/`closeBox`, so `openRow`/`closeRow`/`revealBar`/`leaveBar`, and
    `openLines`/`closeLineCopies`): every size read before any write, copies marked `.leaving` without `data-ns`; `ghostAt(parent, copy, rect,
    frames, timing, extra)` lays a show-only copy and removes it after its animation (rollLines, rollLevelBar); `slideBetween(el, was, now,
    timing, min)` is the FLIP every slide uses (cards, chips, round labels, the hotbar ring, the reorders); `revealInView(el, { bottom_el, margin,
    up })` is the one "scroll just enough" (`revealBelow` = up: false; Books `revealEntry`). `foldDetails` rides `easeHeight` (`done` runs only
    when a slide ends by itself; a reversed one or `setFoldNow` leaves the box to what ended it), so a `<details>` has one owner like every box.
    `slideWidth` has an owner too (`tooltip.width_slide.end()`). `wakeGlints(root)` returns the re-observe its caller runs when its slide ends.
    `holdRepeat` ends on its own pointer's release or the window's blur. Left apart on purpose: the Ranked by panel's fold (it folds margins and
    padding too, with its own reverse), `placeFloating` vs `keepTipInView` (fixed vs absolute), `scrubber`, and Section 2's `morphCard` vs
    Section 4's view switch.
  - Breakpoints: a rule that ends where another begins stops 0.02px short (`max-width: 1359.98px` / `min-width: 1360px`, `max-width: 600px` /
    `min-width: 600.02px`), so a zoomed window's fractional width always falls in one; not the range syntax (Safari before 16.4 ignores it).
