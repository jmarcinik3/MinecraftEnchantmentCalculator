// Section 1's conflict graph (a prototype): one node per enchantment the item can take that conflicts with
// another, one line per conflict, so a large conflict pattern shows as a shape instead of a long list.
import { TEXT } from "./Text.js";
import { logic, state } from "./Store.js";
import { h, svg } from "./Dom.js";
import { foldClick } from "./Motion.js";
import { clashes, setWanted } from "./App.js";

const WIDTH = 640;
const HEIGHT = 420;
const MARGIN = 22;
const ITERATIONS = 300;
const NODE_R = 7;           // a dot's radius (viewBox units)
const NODE_GAP = 2 * NODE_R + 4; // the least distance between two dots' centres
const HIT_MAX = 22;          // the largest tap area around a dot (a phone draws the graph at about half size)
let graph_open = false;
// The last layout, kept while the same enchantments and conflicts are drawn (a pick redraws section 1 but moves nothing).
let layout = { key: "", points: new Map() };

// Fruchterman-Reingold: every node pushes the others away, every conflict pulls its two nodes together, and a
// little gravity keeps separate clusters on the page. Starts from a circle in a fixed order, so it is repeatable.
function computeLayout(nodes, edges) {
    const index = new Map(nodes.map((ns, i) => [ns, i]));
    const x = nodes.map((_, i) => Math.cos((2 * Math.PI * i) / nodes.length) * 150);
    const y = nodes.map((_, i) => Math.sin((2 * Math.PI * i) / nodes.length) * 150);
    const k = Math.sqrt((WIDTH * HEIGHT) / Math.max(1, nodes.length)) * 0.7;
    const pairs = edges.map(([a, b]) => [index.get(a), index.get(b)]);
    for (let step = 0; step < ITERATIONS; step++) {
        const temperature = (WIDTH / 8) * (1 - step / ITERATIONS) + 0.5;
        const dx = new Array(nodes.length).fill(0);
        const dy = new Array(nodes.length).fill(0);
        for (let i = 0; i < nodes.length; i++) {
            for (let j = i + 1; j < nodes.length; j++) {
                let ex = x[i] - x[j];
                let ey = y[i] - y[j];
                const distance = Math.max(0.01, Math.hypot(ex, ey));
                const push = (k * k) / distance;
                ex /= distance; ey /= distance;
                dx[i] += ex * push; dy[i] += ey * push;
                dx[j] -= ex * push; dy[j] -= ey * push;
            }
            dx[i] -= x[i] * 0.4; dy[i] -= y[i] * 0.4; // gravity
        }
        for (const [a, b] of pairs) {
            const ex = x[a] - x[b];
            const ey = y[a] - y[b];
            const distance = Math.max(0.01, Math.hypot(ex, ey));
            const pull = (distance * distance) / k;
            dx[a] -= (ex / distance) * pull; dy[a] -= (ey / distance) * pull;
            dx[b] += (ex / distance) * pull; dy[b] += (ey / distance) * pull;
        }
        for (let i = 0; i < nodes.length; i++) {
            const length = Math.max(0.01, Math.hypot(dx[i], dy[i]));
            const move = Math.min(length, temperature);
            x[i] += (dx[i] / length) * move;
            y[i] += (dy[i] / length) * move;
        }
    }
    // Fit the result into the box.
    const [minX, maxX, minY, maxY] = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)];
    const scale = Math.min((WIDTH - 2 * MARGIN) / Math.max(1, maxX - minX), (HEIGHT - 2 * MARGIN) / Math.max(1, maxY - minY));
    const px = x.map(v => WIDTH / 2 + (v - (minX + maxX) / 2) * scale);
    const py = y.map(v => HEIGHT / 2 + (v - (minY + maxY) / 2) * scale);
    // A dense graph (a sword with both mods: 68 nodes) still had nodes on top of each other, one hiding another's centre: pairs closer than
    // two dots and a gap are pushed apart, a few rounds, inside the margins.
    for (let round = 0; round < 60; round++) {
        let moved = false;
        for (let i = 0; i < px.length; i++) {
            for (let j = i + 1; j < px.length; j++) {
                const ex = px[i] - px[j], ey = py[i] - py[j];
                const distance = Math.hypot(ex, ey);
                if (distance >= NODE_GAP) continue;
                const push = (NODE_GAP - distance) / 2;
                const [ux, uy] = distance > 0.01 ? [ex / distance, ey / distance] : [Math.cos(i), Math.sin(i)];
                px[i] += ux * push; py[i] += uy * push;
                px[j] -= ux * push; py[j] -= uy * push;
                moved = true;
            }
        }
        for (let i = 0; i < px.length; i++) {
            px[i] = Math.min(WIDTH - MARGIN, Math.max(MARGIN, px[i]));
            py[i] = Math.min(HEIGHT - MARGIN, Math.max(MARGIN, py[i]));
        }
        if (!moved) break;
    }
    const points = new Map();
    nodes.forEach((ns, i) => points.set(ns, [px[i], py[i]]));
    return points;
}

// Each node's tap area: up to half the way to its nearest neighbour (so areas never overlap), at least the dot, at most HIT_MAX.
function hitRadii(points) {
    const list = [...points.values()];
    return new Map([...points.keys()].map((ns, i) => {
        let nearest = Infinity;
        list.forEach((other, j) => { if (j !== i) nearest = Math.min(nearest, Math.hypot(other[0] - list[i][0], other[1] - list[i][1])); });
        return [ns, Math.max(NODE_R, Math.min(HIT_MAX, nearest / 2))];
    }));
}

// With a search typed, the nodes that match it are ringed and the rest fade. `matches` is a function of the
// enchantment, or null with no search. Drawn at once, and again whenever the search changes.
let drawn = null;
let matcher = null;
export function markGraphSearch(matches) {
    matcher = matches;
    if (!drawn) return;
    for (const node of drawn.querySelectorAll(".graph-node")) {
        const hit = Boolean(matches) && matches(node.dataset.ns);
        node.classList.toggle("match", hit);
        node.classList.toggle("unmatched", Boolean(matches) && !hit);
    }
}

// The graph for the chosen item, in a fold-away box under the preview; null when nothing conflicts.
export function conflictGraph(matches = null) {
    matcher = matches;
    if (!state.item) return null;
    const options = logic.applicable(state.item);
    const edges = [];
    for (let i = 0; i < options.length; i++) {
        for (let j = i + 1; j < options.length; j++) if (logic.conflicts(options[i], options[j])) edges.push([options[i], options[j]]);
    }
    const nodes = options.filter(ns => edges.some(edge => edge.includes(ns)));
    if (!nodes.length) return null;
    const key = state.item + "|" + nodes.join() + "|" + edges.length;
    if (layout.key !== key) layout = { key, points: graph_open ? computeLayout(nodes, edges) : new Map() };
    const neighbours = ns => edges.filter(edge => edge.includes(ns)).map(edge => (edge[0] === ns ? edge[1] : edge[0]));

    const box = h("details", {
        class: "fold-box graph-box", open: graph_open,
        ontoggle: event => { graph_open = event.target.open; }
    }, h("summary", { onclick: foldClick(open => { graph_open = open; }) }, TEXT.wanted.graph_title));
    const hint = TEXT.wanted.graph_hint({ nodes: nodes.length, edges: edges.length });
    const caption = h("div", { class: "graph-caption", "aria-live": "polite" }, hint);
    let canvas = null;
    // The graph is laid out and drawn when the box first opens, before the slide measures it (Motion.js foldDetails), so it eases open whether its own
    // summary or Expand groups opened it, like every other fold-away box in section 1.
    box.beforeFold = open => {
        if (!open) return;
        if (!layout.points.size) layout.points = computeLayout(nodes, edges);
        if (!canvas) fill();
    };

    function fill() {
        if (canvas) canvas.remove();
        const lines = edges.map(([a, b]) => {
            const [x1, y1] = layout.points.get(a);
            const [x2, y2] = layout.points.get(b);
            return svg("line", { x1, y1, x2, y2, class: "graph-edge", "data-a": a, "data-b": b });
        });
        const hits = hitRadii(layout.points);
        const dots = nodes.map(ns => {
            const [cx, cy] = layout.points.get(ns);
            const chosen = Boolean(state.wanted[ns]);
            const blocked = !chosen && Object.keys(state.wanted).some(other => clashes(other, ns));
            const rivals = neighbours(ns);
            const text = TEXT.wanted.graph_node({ name: logic.enchName(ns), names: rivals.map(logic.enchName) });
            const toggle = () => setWanted(ns, chosen ? 0 : logic.maxLevel(ns));
            return svg("g", {
                class: "graph-node" + (chosen ? " chosen" : "") + (blocked ? " blocked" : ""),
                "data-ns": ns, tabindex: "0", role: "button", "aria-pressed": String(chosen), "aria-label": text,
                onmouseenter: () => light(ns, rivals, text), onmouseleave: () => light(null),
                onfocus: () => light(ns, rivals, text), onblur: () => light(null),
                onclick: toggle,
                // (The redraw makes the graph anew: the focus goes back to this node's new copy.)
                onkeydown: event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); document.querySelector(`#wanted .graph-node[data-ns="${CSS.escape(ns)}"]`)?.focus(); } }
            }, svg("circle", { cx, cy, r: hits.get(ns), class: "graph-hit" }), svg("circle", { cx, cy, r: NODE_R, class: "graph-dot" }), svg("title", {}, text));
        });
        canvas = svg("svg", { class: "graph-canvas", viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: "group", "aria-label": TEXT.wanted.graph_title }, lines, dots);
        box.insertBefore(canvas, caption);
        drawn = canvas;
        markGraphSearch(matcher);
    }

    // Hovering or focusing a node lights its conflicts and dims the rest.
    function light(ns, rivals = [], text = hint) {
        if (!canvas) return;
        canvas.classList.toggle("focus", ns != null);
        for (const node of canvas.querySelectorAll(".graph-node")) {
            node.classList.toggle("self", node.dataset.ns === ns);
            node.classList.toggle("near", ns != null && rivals.includes(node.dataset.ns));
        }
        for (const line of canvas.querySelectorAll(".graph-edge")) line.classList.toggle("hot", ns != null && (line.dataset.a === ns || line.dataset.b === ns));
        caption.textContent = ns == null ? hint : text;
    }

    box.append(caption);
    if (graph_open) fill();
    return box;
}
