// Section 1's conflict graph: one node per enchantment the item can take that conflicts with another, one line per conflict, so a large
// conflict pattern shows as a shape instead of a long list. Each group of conflicts is laid out on its own (a clique as a polygon, a fan
// as two columns, the rest by springs) and the groups are packed in columns as tall as the tallest one, scrolling sideways.
import { TEXT } from "./Text.js";
import { logic, state } from "./Store.js";
import { h, svg, motionOk, pointerDrag, readStorage, writeStorage } from "./Dom.js";
import { clashes, setWanted } from "./App.js";
import { renderWanted } from "./Wanted.js";
import { roman } from "./Logic.js";

export const GRAPH_LABELS_STORAGE_KEY = "enchantment-calculator-graph-labels";
const MARGIN = 22;
const ITERATIONS = 300;
const HIT_MAX = 22;          // the largest tap area around a dot (a phone draws the graph at about half size)
const FONT_PX = 11;          // the labels' size (viewBox units)
const NODE_R = 10;           // a dot's radius (viewBox units), room for the book on it
const ZOOM_MAX = 4;
const GLIDE = { duration: 450, easing: "cubic-bezier(.2,.7,.2,1)" }; // a node moving to its new place when the layout changes
let show_labels = readStorage(GRAPH_LABELS_STORAGE_KEY, true) !== false;
let graph_zoom = 1;
// The last layout, kept while the same enchantments, conflicts and labels are drawn (choosing a level redraws section 1 but moves nothing).
let layout = { key: "", points: new Map(), width: 0, height: 0, tallest: 0, prefer: new Map() };
let last_drawn = { key: "", points: new Map() };

// ---------- layouts ----------

// Fruchterman-Reingold in free units (k = the ideal edge length), from a circle of radius r0 in a fixed order, so it is repeatable: every node
// pushes the others away, every conflict pulls its two nodes together, and a little gravity keeps them together.
function springs(nodes, edges, k, r0) {
    const n = nodes.length;
    const index = new Map(nodes.map((ns, i) => [ns, i]));
    const x = nodes.map((_, i) => Math.cos((2 * Math.PI * i) / n) * r0);
    const y = nodes.map((_, i) => Math.sin((2 * Math.PI * i) / n) * r0);
    const pairs = edges.map(([a, b]) => [index.get(a), index.get(b)]);
    for (let step = 0; step < ITERATIONS; step++) {
        const temperature = r0 * 0.5 * (1 - step / ITERATIONS) + 0.5;
        const dx = new Array(n).fill(0), dy = new Array(n).fill(0);
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                let ex = x[i] - x[j], ey = y[i] - y[j];
                const d = Math.max(0.01, Math.hypot(ex, ey));
                const push = (k * k) / d;
                ex /= d; ey /= d;
                dx[i] += ex * push; dy[i] += ey * push; dx[j] -= ex * push; dy[j] -= ey * push;
            }
            dx[i] -= x[i] * 0.4; dy[i] -= y[i] * 0.4;
        }
        for (const [a, b] of pairs) {
            const ex = x[a] - x[b], ey = y[a] - y[b];
            const d = Math.max(0.01, Math.hypot(ex, ey));
            const pull = (d * d) / k;
            dx[a] -= (ex / d) * pull; dy[a] -= (ey / d) * pull; dx[b] += (ex / d) * pull; dy[b] += (ey / d) * pull;
        }
        for (let i = 0; i < n; i++) {
            const len = Math.max(0.01, Math.hypot(dx[i], dy[i]));
            const move = Math.min(len, temperature);
            x[i] += (dx[i] / len) * move; y[i] += (dy[i] / len) * move;
        }
    }
    return nodes.map((_, i) => [x[i], y[i]]);
}

// Points closer than `gap` are pushed apart, a few rounds (a dense group had dots on top of each other).
function separate(pts, gap) {
    for (let round = 0; round < 60; round++) {
        let moved = false;
        for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
            const ex = pts[i][0] - pts[j][0], ey = pts[i][1] - pts[j][1];
            const d = Math.hypot(ex, ey);
            if (d >= gap) continue;
            const push = (gap - d) / 2;
            const [ux, uy] = d > 0.01 ? [ex / d, ey / d] : [Math.cos(i), Math.sin(i)];
            pts[i][0] += ux * push; pts[i][1] += uy * push; pts[j][0] -= ux * push; pts[j][1] -= uy * push;
            moved = true;
        }
        if (!moved) break;
    }
}

// The graph's connected groups, each with its nodes and lines.
function components(nodes, edges) {
    const adj = new Map(nodes.map(ns => [ns, []]));
    for (const [a, b] of edges) { adj.get(a).push(b); adj.get(b).push(a); }
    const seen = new Set(), out = [];
    for (const start of nodes) {
        if (seen.has(start)) continue;
        const list = [start]; seen.add(start);
        for (let i = 0; i < list.length; i++) for (const next of adj.get(list[i])) if (!seen.has(next)) { seen.add(next); list.push(next); }
        const set = new Set(list);
        out.push({ nodes: list, edges: edges.filter(([a]) => set.has(a)), adj });
    }
    return out;
}

// The two sides of a group whose lines only ever go from one side to the other (a fan), or null.
function twoColour(comp) {
    const side = new Map([[comp.nodes[0], 0]]);
    const queue = [comp.nodes[0]];
    while (queue.length) {
        const ns = queue.shift();
        for (const next of comp.adj.get(ns)) {
            if (!side.has(next)) { side.set(next, 1 - side.get(ns)); queue.push(next); }
            else if (side.get(next) === side.get(ns)) return null;
        }
    }
    return side;
}

let measure_ctx = null;
let measure_font = "";
function textWidth(text) {
    measure_ctx ??= document.createElement("canvas").getContext("2d");
    measure_font ||= `${FONT_PX}px ${getComputedStyle(document.documentElement).getPropertyValue("--font-mc") || "monospace"}`;
    measure_ctx.font = measure_font;
    return measure_ctx.measureText(text).width;
}
// The room a label takes in the layout: its widest form (the name with its widest level), so choosing a level never moves a dot or a label.
function roomWidth(ns) {
    const name = logic.enchName(ns), max = logic.maxLevel(ns);
    let width = textWidth(name);
    for (let level = 1; max > 1 && level <= max; level++) width = Math.max(width, textWidth(name + " " + roman(level)));
    return width;
}
const labelText = ns => logic.enchName(ns) + (state.wanted[ns] && logic.maxLevel(ns) > 1 ? " " + roman(state.wanted[ns]) : "");
const nodeGap = () => (show_labels ? 34 : 2 * NODE_R + 6);

// One group's own layout (local units), with its shape: "pair", "bipartite" (two columns), "polygon" (cliques and fans as units) or "free".
function layoutComponent(comp) {
    const n = comp.nodes.length;
    const spacing = show_labels ? 30 : 26;
    if (n === 2) return { shape: "pair", pts: [[0, 0], [show_labels ? 0 : 50, show_labels ? spacing : 0]] };
    const sides = n >= 4 ? twoColour(comp) : null;
    if (sides) {
        const cols = [[], []];
        comp.nodes.forEach(ns => cols[sides.get(ns)].push(ns));
        // Each side's nodes stand on one vertical line, the two lines facing each other (a fan's rays are the lines between them).
        const { local } = columnsLocal(cols);
        return { shape: "bipartite", sides, pts: comp.nodes.map(ns => local.get(ns)) };
    }
    const cliques = disjointCliques(comp);
    const fans = findFans(comp, new Set(cliques.flat()));
    if (cliques.length || fans.length) return { shape: "polygon", pts: polygonLayout(comp, cliques, allCliques(comp), fans), fans };
    const k = show_labels ? 85 : 45;
    const pts = springs(comp.nodes, comp.edges, k, Math.max(20, k * Math.sqrt(n) / 2));
    separate(pts, nodeGap());
    return { shape: "free", pts };
}

// Complete subgraphs: every maximal clique of 3+ nodes (Bron-Kerbosch with a pivot), biggest first.
function allCliques(comp) {
    const found = [];
    const adj = new Map(comp.nodes.map(ns => [ns, new Set(comp.adj.get(ns))]));
    const grow = (r, p, x) => {
        if (!p.size && !x.size) { if (r.length >= 3) found.push(r); return; }
        const pivot = [...p, ...x].reduce((a, b) => (adj.get(a).size >= adj.get(b).size ? a : b));
        for (const v of [...p].filter(v => !adj.get(pivot).has(v))) {
            grow([...r, v], new Set([...p].filter(u => adj.get(v).has(u))), new Set([...x].filter(u => adj.get(v).has(u))));
            p.delete(v); x.add(v);
        }
    };
    grow([], new Set(comp.nodes), new Set());
    return found.sort((a, b) => b.length - a.length);
}
// The biggest cliques that share no node, greedily.
function disjointCliques(comp) {
    const used = new Set(), out = [];
    for (const c of allCliques(comp)) if (!c.some(ns => used.has(ns))) { out.push(c); c.forEach(ns => used.add(ns)); }
    return out;
}

// Each complete subgraph is a regular polygon, one node at each corner (the lines between them are its sides and diagonals); each fan is its
// two columns; every other node stays alone. The polygons, fans and lone nodes are laid out as units (springs between the units, then spread
// apart by their radii); more cliques that touch the placed polygons at one node share that corner; the lone nodes then move to cut crossings.
const polygonRadius = n => Math.max(18, (show_labels ? 40 : 30) / (2 * Math.sin(Math.PI / n)));
function polygonLayout(comp, cliques, all, fans) {
    const group_of = new Map();
    const in_unit = new Set([...cliques.flat(), ...fans.flatMap(fan => fan.nodes)]);
    const groups = [...cliques.map(c => ({ nodes: c, r: polygonRadius(c.length) })), ...fans, ...comp.nodes.filter(ns => !in_unit.has(ns)).map(ns => ({ nodes: [ns], r: 0 }))];
    groups.forEach((g, i) => g.nodes.forEach(ns => group_of.set(ns, i)));
    const links = new Set(), pairs = [];
    for (const [a, b] of comp.edges) {
        const i = group_of.get(a), j = group_of.get(b);
        if (i === j) continue;
        const key = Math.min(i, j) + "|" + Math.max(i, j);
        if (!links.has(key)) { links.add(key); pairs.push([i, j]); }
    }
    const centres = new Map();
    if (groups.length === 1) centres.set(0, [0, 0]);
    else {
        const mean_r = groups.reduce((sum, g) => sum + g.r, 0) / groups.length;
        const pts = springs(groups.map((_, i) => i), pairs, 60 + 2 * mean_r, Math.max(40, 30 * Math.sqrt(groups.length)));
        for (let round = 0; round < 80; round++) {
            let moved = false;
            for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
                const ex = pts[i][0] - pts[j][0], ey = pts[i][1] - pts[j][1], d = Math.hypot(ex, ey);
                const gap = groups[i].r + groups[j].r + (show_labels ? 70 : 26);
                if (d >= gap) continue;
                const [ux, uy] = d > 0.01 ? [ex / d, ey / d] : [Math.cos(i), Math.sin(i)], push = (gap - d) / 2;
                pts[i][0] += ux * push; pts[i][1] += uy * push; pts[j][0] -= ux * push; pts[j][1] -= uy * push;
                moved = true;
            }
            if (!moved) break;
        }
        pts.forEach((pt, i) => centres.set(i, pt));
    }
    // Every polygon and fan stands upright (its two farthest corners one above the other; a fan's columns standing), and the group as a whole
    // turns so its two farthest nodes are one above the other: only the units' places turn, never a unit itself.
    const at = new Map();
    const place = () => groups.forEach((g, i) => {
        const [cx, cy] = centres.get(i), n = g.nodes.length;
        if (g.local) { g.nodes.forEach(ns => { const [lx, ly] = g.local.get(ns); at.set(ns, [cx + lx, cy + ly]); }); return; }
        const start = n % 2 ? -Math.PI * ((n - 1) / 2) / n : -Math.PI / 2;
        g.nodes.forEach((ns, k) => {
            const angle = start + (2 * Math.PI * k) / n;
            at.set(ns, n === 1 ? [cx, cy] : [cx + g.r * Math.cos(angle), cy + g.r * Math.sin(angle)]);
        });
    });
    place();
    if (groups.length > 1) {
        const turn = uprightTurn([...at.values()]);
        if (turn) {
            const [c, s, mx, my] = turn;
            for (const pt of centres.values()) { const x = pt[0] - mx, y = pt[1] - my; pt[0] = mx + x * c - y * s; pt[1] = my + x * s + y * c; }
            place();
        }
    }
    // Shared corners: a clique with exactly one node in a placed polygon (and its other nodes alone) becomes a polygon of its own on that corner,
    // facing away from the polygon's centre.
    const centre_of = new Map();
    groups.forEach((g, i) => { if (g.nodes.length > 1) g.nodes.forEach(ns => centre_of.set(ns, centres.get(i))); });
    const middle = [...at.values()].reduce((m, q) => [m[0] + q[0] / at.size, m[1] + q[1] / at.size], [0, 0]);
    for (const c of all) {
        const placed = c.filter(ns => centre_of.has(ns));
        if (placed.length !== 1) continue;
        if (c.some(ns => !centre_of.has(ns) && groups[group_of.get(ns)].nodes.length > 1)) continue;
        const shared = placed[0], [vx, vy] = at.get(shared), [cx, cy] = centre_of.get(shared) || middle;
        const d = Math.hypot(vx - cx, vy - cy) || 1, ux = (vx - cx) / d, uy = (vy - cy) / d, r = polygonRadius(c.length);
        const centre = [vx + r * ux, vy + r * uy], back = Math.atan2(-uy, -ux);
        const order = [shared, ...c.filter(ns => ns !== shared)];
        order.forEach((ns, k) => {
            const a = back + (2 * Math.PI * k) / order.length;
            at.set(ns, [centre[0] + r * Math.cos(a), centre[1] + r * Math.sin(a)]);
            if (!centre_of.has(ns)) centre_of.set(ns, centre);
        });
    }
    const strays = groups.filter(g => g.nodes.length === 1 && !g.local).map(g => g.nodes[0]);
    if (strays.length) untangleStrays(comp, at, strays);
    return comp.nodes.map(ns => at.get(ns));
}

// Whether two segments cross (touching ends don't count).
function crosses(p1, p2, p3, p4) {
    const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
    return (d1 > 0) !== (d2 > 0) && (d3 > 0) !== (d4 > 0) && d1 && d2 && d3 && d4;
}
// A stray (a node in no polygon or fan) moves, where it can, to a spot where its lines cross fewer of the others: rings round its neighbours,
// kept clear of every node; it moves only when that crosses fewer lines, the nearest such spot first.
function untangleStrays(comp, at, strays) {
    const gap = nodeGap();
    const crossingsAt = (ns, pt) => {
        let count = 0;
        for (const other of comp.adj.get(ns)) for (const [a, b] of comp.edges) {
            if (a === ns || b === ns || a === other || b === other) continue;
            if (crosses(pt, at.get(other), at.get(a), at.get(b))) count++;
        }
        return count;
    };
    for (let round = 0; round < 2; round++) for (const ns of strays) {
        const now = at.get(ns), best = { pt: now, cost: crossingsAt(ns, now), dist: 0 };
        if (!best.cost) continue;
        const near = comp.adj.get(ns).map(other => at.get(other));
        const cx = near.reduce((s, p) => s + p[0], 0) / near.length, cy = near.reduce((s, p) => s + p[1], 0) / near.length;
        for (const radius of [40, 60, 90, 130, 180]) for (let k = 0; k < 24; k++) {
            const a = (2 * Math.PI * k) / 24, pt = [cx + radius * Math.cos(a), cy + radius * Math.sin(a)];
            if ([...at].some(([other, p]) => other !== ns && Math.hypot(p[0] - pt[0], p[1] - pt[1]) < gap)) continue;
            const cost = crossingsAt(ns, pt), dist = Math.hypot(pt[0] - now[0], pt[1] - now[1]);
            if (cost < best.cost || (cost === best.cost && best.pt !== now && dist < best.dist)) Object.assign(best, { pt, cost, dist });
        }
        if (best.pt !== now) { now[0] = best.pt[0]; now[1] = best.pt[1]; }
    }
}

// Two columns facing each other (local units, centred), and the radius of the unit they make.
function columnsLocal(cols) {
    const spacing = show_labels ? 30 : 26, gap_x = show_labels ? 90 + Math.max(...cols.flat().map(roomWidth), 0) : 130;
    const local = new Map();
    cols.forEach((col, c) => col.forEach((ns, i) => local.set(ns, [(c - 0.5) * gap_x, (i - (col.length - 1) / 2) * spacing])));
    const r = Math.hypot(gap_x / 2, (Math.max(cols[0].length, cols[1].length) - 1) * spacing / 2) + (show_labels ? 30 : 10);
    return { local, r };
}
// Fans inside a bigger group (a Pick a side: every node of one side conflicts with every node of the other, none within a side), drawn as two
// columns and laid out as one unit. Greedy, on the nodes no polygon took: a hub's free neighbours that don't conflict with each other are one
// side, every free node conflicting with all of them (and not with each other) the other; 4+ nodes.
function findFans(comp, taken) {
    const free = new Set(comp.nodes.filter(ns => !taken.has(ns)));
    const adj = ns => new Set(comp.adj.get(ns).filter(v => free.has(v)));
    const independent = list => { const out = []; for (const v of list) if (!out.some(u => comp.adj.get(u).includes(v))) out.push(v); return out; };
    const fans = [];
    for (;;) {
        let best = null;
        for (const hub of [...free].sort((a, b) => adj(b).size - adj(a).size)) {
            const side_b = independent([...adj(hub)].sort((a, b) => adj(b).size - adj(a).size));
            if (!side_b.length) continue;
            const side_a = independent([hub, ...[...free].filter(v => v !== hub && !side_b.includes(v) && side_b.every(u => adj(v).has(u)))]);
            if (side_a.length + side_b.length >= 4 && (!best || side_a.length + side_b.length > best[0].length + best[1].length)) best = [side_a, side_b];
        }
        if (!best) break;
        const cols = best[0].length <= best[1].length ? best : [best[1], best[0]];
        const { local, r } = columnsLocal(cols);
        fans.push({ nodes: cols.flat(), r, local });
        cols.flat().forEach(ns => free.delete(ns));
    }
    return fans;
}

// Labels beside their dots: the first of a few spots that overlaps no label or dot (else the least overlapping one), inside `bounds` if given.
function placeLabels(nodes, points, prefer = new Map(), bounds = null) {
    const placed = [], out = new Map();
    const dots = nodes.map(ns => { const [x, y] = points.get(ns); return [x - NODE_R, y - NODE_R, x + NODE_R, y + NODE_R]; });
    const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    for (const ns of nodes) {
        const [x, y] = points.get(ns);
        const w = roomWidth(ns), hh = FONT_PX + 2, g = NODE_R + 3;
        const spots = [["start", g, 4], ["end", -g, 4], ["middle", 0, -g - 2], ["middle", 0, g + hh - 2], ["start", g * 0.7, -g], ["start", g * 0.7, g + 8], ["end", -g * 0.7, -g], ["end", -g * 0.7, g + 8]];
        if (prefer.get(ns) === "left") spots.unshift(spots.splice(1, 1)[0]);
        let best = null;
        for (const [anchor, dx, dy] of spots) {
            const left = anchor === "start" ? x + dx : anchor === "end" ? x + dx - w : x + dx - w / 2;
            const rect = [left, y + dy - hh + 2, left + w, y + dy + 2];
            const cost = placed.reduce((s, p) => s + overlap(rect, p), 0) + dots.reduce((s, d) => s + overlap(rect, d), 0)
                + (bounds && (rect[0] < 0 || rect[1] < 0 || rect[2] > bounds[0] || rect[3] > bounds[1]) ? 1e6 : 0);
            if (!best || cost < best.cost - 0.5) best = { cost, anchor, dx, dy, rect };
            if (cost === 0) break;
        }
        placed.push(best.rect);
        out.set(ns, best);
    }
    return out;
}

// The turn (cos, sin, and its centre) that puts the two farthest points one above the other, the second below.
function uprightTurn(pts) {
    if (pts.length < 2) return null;
    let best = [0, 1], far = -1;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const d = (pts[i][0] - pts[j][0]) ** 2 + (pts[i][1] - pts[j][1]) ** 2;
        if (d > far + 1e-6) { far = d; best = [i, j]; }
    }
    const [p, q] = best.map(i => pts[i]);
    const turn = Math.PI / 2 - Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(turn), s = Math.sin(turn);
    return [c, s, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
}
// Turns a group about its middle so its two farthest nodes are one above the other.
function standUp(pts) {
    const turn = uprightTurn(pts);
    if (!turn) return;
    const [c, s, mx, my] = turn;
    for (const pt of pts) { const x = pt[0] - mx, y = pt[1] - my; pt[0] = mx + x * c - y * s; pt[1] = my + x * s + y * c; }
}

// Every group laid out on its own, then packed: columns as tall as the tallest group, side by side (the area scrolls sideways); each group goes
// in the first column it fits under the ones already there (tallest groups first), and each column's stack is centred on the area's middle.
// No line may run through another node, or it would hide the line from that node to one end (three in a row: the long edge covers the short one).
// A node closer than EDGE_CLEAR to a line it is not on is moved sideways off it, a few rounds, since a move can bring it near another line.
const EDGE_CLEAR = 9;
function clearEdges(comp, local) {
    for (let round = 0; round < 12; round++) {
        let moved = false;
        for (const [a, b] of comp.edges) {
            const [x1, y1] = local.get(a), [x2, y2] = local.get(b), dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
            if (len2 < 1e-6) continue;
            for (const ns of comp.nodes) {
                if (ns === a || ns === b) continue;
                const pt = local.get(ns), t = ((pt[0] - x1) * dx + (pt[1] - y1) * dy) / len2;
                if (t <= 0 || t >= 1) continue;
                const px = x1 + t * dx, py = y1 + t * dy, d = Math.hypot(pt[0] - px, pt[1] - py);
                if (d >= EDGE_CLEAR) continue;
                const len = Math.sqrt(len2);
                let nx = -dy / len, ny = dx / len; // (the side it is already on; either when exactly on the line)
                if ((pt[0] - px) * nx + (pt[1] - py) * ny < 0) { nx = -nx; ny = -ny; }
                const push = EDGE_CLEAR + 3 - d;
                pt[0] += nx * push; pt[1] += ny * push;
                moved = true;
            }
        }
        if (!moved) break;
    }
}

function packedLayout(nodes, edges) {
    const points = new Map(), prefer = new Map(), placed = [];
    for (const comp of components(nodes, edges).sort((a, b) => b.nodes.length - a.nodes.length)) {
        const lay = layoutComponent(comp);
        const local = new Map(comp.nodes.map((ns, i) => [ns, lay.pts[i]]));
        if (lay.shape !== "bipartite" && lay.shape !== "polygon") standUp([...local.values()]);
        for (const fan of lay.fans || []) { // (a fan inside keeps its columns standing: only its place turns)
            const c = fan.nodes.reduce((m, ns) => [m[0] + local.get(ns)[0] / fan.nodes.length, m[1] + local.get(ns)[1] / fan.nodes.length], [0, 0]);
            for (const ns of fan.nodes) { const [lx, ly] = fan.local.get(ns), pt = local.get(ns); pt[0] = c[0] + lx; pt[1] = c[1] + ly; }
        }
        clearEdges(comp, local);
        if (lay.shape === "bipartite") comp.nodes.forEach(ns => { if (lay.sides.get(ns) === 0) prefer.set(ns, "left"); });
        // Its bounding box, labels included.
        const labels = show_labels ? placeLabels(comp.nodes, local, prefer) : new Map();
        let b = [Infinity, Infinity, -Infinity, -Infinity];
        for (const ns of comp.nodes) {
            const [px, py] = local.get(ns);
            b = [Math.min(b[0], px - NODE_R), Math.min(b[1], py - NODE_R), Math.max(b[2], px + NODE_R), Math.max(b[3], py + NODE_R)];
            const label = labels.get(ns);
            if (label) b = [Math.min(b[0], label.rect[0]), Math.min(b[1], label.rect[1]), Math.max(b[2], label.rect[2]), Math.max(b[3], label.rect[3])];
        }
        const w = b[2] - b[0], hh = b[3] - b[1];
        // (Laid at its own origin; placed below, once the tallest is known.)
        for (const ns of comp.nodes) { const [px, py] = local.get(ns); points.set(ns, [px - b[0], py - b[1]]); }
        placed.push({ nodes: comp.nodes, w, hh });
    }
    const GAP_Y = 18, GAP_X = 24, SINGLE_ROWS = 8, columns = [];
    const groups = placed.filter(p => p.nodes.length > 1), singles = placed.filter(p => p.nodes.length === 1);
    let tallest = Math.max(0, ...groups.map(p => p.hh));
    for (const p of [...groups].sort((p, q) => q.hh - p.hh)) {
        const col = columns.find(c => c.used + GAP_Y + p.hh <= tallest + 0.5);
        if (col) { col.items.push(p); col.used += GAP_Y + p.hh; col.w = Math.max(col.w, p.w); }
        else columns.push({ items: [p], used: p.hh, w: p.w });
    }
    // The enchantments with no conflict are single dots: one column of their own, alphabetical, as tall as the groups beside it (at least SINGLE_ROWS
    // high), and more columns when there are more of them than that.
    if (singles.length) {
        singles.sort((p, q) => logic.enchName(p.nodes[0]).localeCompare(logic.enchName(q.nodes[0])));
        const cap = Math.max(tallest, SINGLE_ROWS * (Math.max(...singles.map(p => p.hh)) + GAP_Y) - GAP_Y);
        let col = null;
        for (const p of singles) {
            if (!col || col.used + GAP_Y + p.hh > cap + 0.5) columns.push(col = { items: [], used: -GAP_Y, w: 0 });
            col.items.push(p); col.used += GAP_Y + p.hh; col.w = Math.max(col.w, p.w);
        }
        tallest = Math.max(tallest, ...columns.map(c => c.used));
    }
    let x = MARGIN, right = 0;
    for (const col of columns) {
        let top = MARGIN + (tallest - col.used) / 2;
        for (const p of col.items) {
            const left = p.nodes.length === 1 ? x : x + (col.w - p.w) / 2; // (single dots stand on one line: their names are all to the right)
            for (const ns of p.nodes) { const pt = points.get(ns); pt[0] += left; pt[1] += top; }
            top += p.hh + GAP_Y;
        }
        right = x + col.w; x += col.w + GAP_X;
    }
    // (Exactly the drawing and its margins: the pan stops at its corners.)
    return { points, prefer, tallest, width: Math.ceil(right + MARGIN), height: MARGIN + tallest + MARGIN };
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

// ---------- the view: pan and zoom ----------

// The drawing moves by a transform inside an area that never scrolls itself (an iPhone ignored setting the scroll of a box that takes every
// touch, so a pan did nothing). `left`/`top` are what the scroll would be: how far the drawing's top left corner is past the area's, kept so its
// corners (its margins included) never come inside the area's; a drawing smaller than the area sits in its middle.
// (A redraw, such as choosing an enchantment from a node, builds a new area: the view it had, for the same layout, is carried over, or it would jump back to the left.)
let kept_view = { key: "", left: 0, top: 0 };
function viewOf(area) { return area.view ||= kept_view.key === layout.key ? { left: kept_view.left, top: kept_view.top } : { left: 0, top: 0 }; }
function panTo(area, left, top) {
    const canvas = area.querySelector(".graph-canvas"), view = viewOf(area);
    if (!canvas) return;
    const box = canvas.getBoundingClientRect(), w = box.width, hgt = box.height, W = area.clientWidth, H = area.clientHeight;
    view.left = w <= W ? (w - W) / 2 : Math.min(w - W, Math.max(0, left));
    view.top = hgt <= H ? (hgt - H) / 2 : Math.min(hgt - H, Math.max(0, top));
    canvas.style.transform = `translate(${-view.left}px, ${-view.top}px)`;
    kept_view = { key: layout.key, left: view.left, top: view.top };
}
function panBy(area, dx, dy) { const view = viewOf(area); panTo(area, view.left + dx, view.top + dy); }

// The farthest out is the whole graph in view, its margins included; the farthest in ZOOM_MAX.
const zoomMin = area => Math.min(1, area.clientWidth / (layout.width * (area.fit_k || 1)));
const clampZoom = (area, zoom) => Math.min(ZOOM_MAX, Math.max(zoomMin(area), zoom));
// Draws the graph at `zoom`, keeping the point at (cx, cy) on screen (the area's middle by default) where it was.
function zoomTo(area, zoom, cx, cy) {
    const canvas = area.querySelector(".graph-canvas");
    zoom = clampZoom(area, zoom);
    if (!canvas || zoom === graph_zoom) return;
    const r = area.getBoundingClientRect();
    cx ??= r.left + r.width / 2; cy ??= r.top + r.height / 2;
    const old = canvas.getBoundingClientRect(), fx = (cx - old.left) / old.width, fy = (cy - old.top) / old.height;
    graph_zoom = zoom;
    canvas.style.width = layout.width * (area.fit_k || 1) * zoom + "px";
    const now = canvas.getBoundingClientRect();
    panBy(area, now.left + fx * now.width - cx, now.top + fy * now.height - cy);
    area.dispatchEvent(new Event("graphzoom"));
}

// The graph on screen (its area and its fit), for the window's listeners below.
let current_area = null;
let pointer_over = false;
// Ctrl/⌘ + = / - / 0 zoom while the pointer is over the graph or the focus is in it.
addEventListener("keydown", event => {
    const area = current_area;
    if (!area?.isConnected || !(event.ctrlKey || event.metaKey) || !(pointer_over || area.contains(document.activeElement))) return;
    const step = { "=": 1.25, "+": 1.25, "-": 0.8, "_": 0.8 }[event.key];
    if (step) zoomTo(area, graph_zoom * step); else if (event.key === "0") zoomTo(area, 1); else return;
    event.preventDefault();
}, true);
// The box is fitted again when the window's height changes, or the area's size does.
addEventListener("resize", () => current_area?.fit?.());
const area_observer = new ResizeObserver(() => current_area?.fit?.());

// A mouse or pen: a press and drag pans (past 4px it is not a click; Escape puts it back), Ctrl/⌘ + drag zooms about the point pressed (up in,
// down out). The wheel and a trackpad pan while the drawing can move that way; at its edge they scroll the page. A node the keyboard reaches
// off view is brought into it.
function mouseView(area) {
    area.addEventListener("pointerdown", press => {
        if (press.pointerType === "touch") return;
        if (press.ctrlKey || press.metaKey) {
            press.preventDefault();
            const from = graph_zoom;
            pointerDrag(press, {
                threshold: 3,
                start: () => area.classList.add("zooming"),
                move: event => zoomTo(area, from * Math.exp((press.clientY - event.clientY) * 0.01), press.clientX, press.clientY),
                drop: () => area.classList.remove("zooming"),
                cancel: () => { area.classList.remove("zooming"); zoomTo(area, from, press.clientX, press.clientY); }
            });
            return;
        }
        const { left, top } = viewOf(area);
        pointerDrag(press, {
            threshold: 4,
            start: () => area.classList.add("dragging"),
            move: event => { panTo(area, left - (event.clientX - press.clientX), top - (event.clientY - press.clientY)); event.preventDefault(); },
            drop: () => area.classList.remove("dragging"),
            cancel: () => { area.classList.remove("dragging"); panTo(area, left, top); }
        });
    });
    area.addEventListener("wheel", event => {
        if (event.ctrlKey || event.metaKey) return;
        const view = viewOf(area), was = [view.left, view.top];
        const sideways = event.shiftKey && !event.deltaX;
        panBy(area, sideways ? event.deltaY : event.deltaX, sideways ? 0 : event.deltaY);
        if (view.left !== was[0] || view.top !== was[1]) event.preventDefault();
    }, { passive: false });
    area.addEventListener("focusin", event => {
        const r = event.target.getBoundingClientRect?.(), a = area.getBoundingClientRect();
        if (!r) return;
        const pad = 24, dx = r.left < a.left + pad ? r.left - a.left - pad : r.right > a.right - pad ? r.right - a.right + pad : 0;
        const dy = r.top < a.top + pad ? r.top - a.top - pad : r.bottom > a.bottom - pad ? r.bottom - a.bottom + pad : 0;
        if (dx || dy) panBy(area, dx, dy);
    });
    area.addEventListener("pointerenter", () => { pointer_over = true; });
    area.addEventListener("pointerleave", () => { pointer_over = false; });
}

// Touch (the area takes every touch: touch-action none): one finger pans; two zoom by the ratio of their distance to the distance they started at,
// the point first between them staying between them as they move (so a pinch also pans), drawn once a frame. (Touch events, not pointer events:
// a phone's pointer stream for a finger on an SVG child could stop part way through a pan.)
function touchView(area) {
    const touches = new Map();
    let gesture = null, frame = 0, moved = false;
    const start = () => {
        const list = [...touches.values()], c = area.querySelector(".graph-canvas").getBoundingClientRect();
        if (list.length === 1) gesture = { kind: "pan", x: list[0].x, y: list[0].y, ...viewOf(area) };
        else if (list.length === 2) {
            const [p, q] = list, mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
            gesture = { kind: "pinch", d: Math.hypot(p.x - q.x, p.y - q.y) || 1, zoom: graph_zoom, fx: (mx - c.left) / c.width, fy: (my - c.top) / c.height };
        } else gesture = null;
    };
    const draw = () => {
        frame = 0;
        const list = [...touches.values()];
        if (!gesture || !area.isConnected) return;
        if (gesture.kind === "pan" && list.length === 1) {
            const dx = list[0].x - gesture.x, dy = list[0].y - gesture.y;
            if (!moved && Math.hypot(dx, dy) < 4) return;
            moved = true;
            panTo(area, gesture.left - dx, gesture.top - dy);
        } else if (gesture.kind === "pinch" && list.length === 2) {
            moved = true;
            const [p, q] = list, mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
            graph_zoom = clampZoom(area, gesture.zoom * Math.hypot(p.x - q.x, p.y - q.y) / gesture.d);
            const canvas = area.querySelector(".graph-canvas");
            canvas.style.width = layout.width * (area.fit_k || 1) * graph_zoom + "px";
            const c = canvas.getBoundingClientRect();
            panBy(area, c.left + gesture.fx * c.width - mx, c.top + gesture.fy * c.height - my);
            area.dispatchEvent(new Event("graphzoom"));
        }
    };
    const sync = event => { touches.clear(); for (const p of event.touches) touches.set(p.identifier, { x: p.clientX, y: p.clientY }); };
    area.addEventListener("touchstart", event => {
        if (event.touches.length === 1) moved = false;
        sync(event); start();
    }, { passive: true });
    area.addEventListener("touchmove", event => {
        event.preventDefault();
        sync(event);
        frame ||= requestAnimationFrame(draw);
    }, { passive: false });
    const lift = event => {
        sync(event); start(); // (a finger lifted mid-pinch: the other pans on from where it is)
        if (!touches.size && moved) { // (a pan or pinch is not a tap: the click a touch makes comes up to 350ms later)
            const eat = click => { click.stopPropagation(); click.preventDefault(); };
            addEventListener("click", eat, { capture: true, once: true });
            setTimeout(() => removeEventListener("click", eat, { capture: true }), 350);
        }
    };
    area.addEventListener("touchend", lift);
    area.addEventListener("touchcancel", lift);
}

// ---------- drawing ----------

// With a search typed, the nodes that match it are ringed and the rest fade. `matches` is a function of the enchantment, or null with no search.
// Drawn at once, and again whenever the search changes.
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

// The tools' icons (16px grid, 1.5px strokes, as Dom.js ICON): a magnifier with + or -, and a tag, solid while the labels show.
const magnifier = plus => svg("svg", { viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": "true", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round" },
    svg("circle", { cx: 6.75, cy: 6.75, r: 4.75 }), svg("path", { d: "M10.25 10.25L14 14" }), svg("path", { d: plus ? "M4.5 6.75h4.5M6.75 4.5v4.5" : "M4.5 6.75h4.5" }));
const tag = filled => svg("svg", { viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": "true", fill: filled ? "currentColor" : "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linejoin": "round" },
    svg("path", { d: "M2.25 2.25h6l5.5 5.5-6 6-5.5-5.5z" }), svg("circle", { cx: 5.5, cy: 5.5, r: 1.1, fill: filled ? "var(--surface)" : "currentColor", stroke: "none" }));

// The graph for the chosen item: what section 2 shows in its Conflict graph view, in place of the lists; a dot for every enchantment, lines for the conflicts.
export function conflictGraph(matches = null) {
    matcher = matches;
    if (!state.item) return null;
    const options = logic.applicable(state.item);
    const edges = [];
    // (With conflicts allowed nothing conflicts: every enchantment is a node of its own, with no lines.)
    if (!state.allow_incompatible) for (let i = 0; i < options.length; i++) for (let j = i + 1; j < options.length; j++) if (logic.conflicts(options[i], options[j])) edges.push([options[i], options[j]]);
    const nodes = options; // (the enchantments with no conflict are single dots)
    if (!nodes.length) return null;
    const neighbours = ns => edges.filter(edge => edge.includes(ns)).map(edge => (edge[0] === ns ? edge[1] : edge[0]));

    const box = h("div", { class: "graph-box" });
    const hint = TEXT.wanted.graph_hint({ nodes: nodes.length, edges: edges.length });
    const caption = h("div", { class: "graph-caption", "aria-live": "polite" }, hint);
    let canvas = null;

    function ensureLayout() {
        const key = state.item + "|" + nodes.join() + "|" + edges.length + "|" + show_labels;
        if (layout.key === key) return;
        measure_font = "";
        layout = { key, ...packedLayout(nodes, edges) };
    }

    function fill() {
        ensureLayout();
        const points = layout.points;
        const chosen_list = Object.keys(state.wanted);
        const lines = edges.map(([a, b]) => {
            const [x1, y1] = points.get(a), [x2, y2] = points.get(b);
            return svg("line", { x1, y1, x2, y2, class: "graph-edge", "data-a": a, "data-b": b });
        });
        const hits = hitRadii(points);
        const labels = show_labels ? placeLabels(nodes, points, layout.prefer, [layout.width, layout.height]) : new Map();
        const dots = nodes.map(ns => {
            const [cx, cy] = points.get(ns);
            const chosen = Boolean(state.wanted[ns]);
            const blockers = chosen ? [] : chosen_list.filter(other => clashes(other, ns));
            // A line whose end would replace a pick glows (the line itself: a hover recolours the one line).
            for (const other of blockers) for (const line of lines) if ((line.dataset.a === ns && line.dataset.b === other) || (line.dataset.a === other && line.dataset.b === ns)) line.classList.add("replace");
            const text = TEXT.wanted.graph_node({ name: logic.enchName(ns), names: neighbours(ns).map(logic.enchName) });
            const toggle = () => setWanted(ns, chosen ? 0 : logic.maxLevel(ns));
            const label = labels.get(ns);
            return svg("g", {
                class: "graph-node" + (chosen ? " chosen" : "") + (blockers.length ? " blocked" : "") + (logic.isCurse(ns) ? " curse" : ""),
                transform: `translate(${cx} ${cy})`, "data-ns": ns, tabindex: "0", role: "button", "aria-pressed": String(chosen), "aria-label": text,
                onmouseenter: () => light(ns), onmouseleave: () => light(null),
                onfocus: () => light(ns), onblur: () => light(null),
                onclick: toggle,
                // (The redraw makes the graph anew: the focus goes back to this node's new copy.)
                onkeydown: event => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    toggle();
                    document.querySelector(`#wanted .graph-node[data-ns="${CSS.escape(ns)}"]`)?.focus({ preventScroll: true });
                }
            }, svg("circle", { r: hits.get(ns), class: "graph-hit" }),
            svg("circle", { r: NODE_R, class: "graph-dot" }),
            svg("image", { href: "img/book.svg", x: -7, y: -7, width: 14, height: 14, class: "graph-book" }),
            label ? svg("text", { x: label.dx, y: label.dy, "text-anchor": label.anchor, class: "graph-label" }, labelText(ns)) : null,
            svg("title", {}, text));
        });
        box.querySelector(".graph-tools")?.remove();
        box.querySelector(".graph-scroll")?.remove();
        box.querySelector(".graph-legend")?.remove();
        canvas = svg("svg", { class: "graph-canvas", viewBox: `0 0 ${layout.width} ${layout.height}`, role: "group", "aria-label": TEXT.wanted.graph_title }, lines, dots);
        canvas.style.width = layout.width + "px"; // (drawn at its own size and fitted below: wider than the box, it pans)
        const area = h("div", { class: "graph-scroll" }, canvas);

        const zoomButton = plus => h("button", {
            type: "button", class: "icon-btn graph-zoom", "data-focus": plus ? "graph-zoom-in" : "graph-zoom-out",
            "aria-label": plus ? TEXT.wanted.graph_zoom_in : TEXT.wanted.graph_zoom_out, title: plus ? TEXT.wanted.graph_zoom_in : TEXT.wanted.graph_zoom_out,
            onclick: () => zoomTo(area, graph_zoom * (plus ? 1.25 : 0.8))
        }, magnifier(plus));
        const zoom_out = zoomButton(false), zoom_in = zoomButton(true);
        // The names beside the dots, on or off (kept in this browser).
        const labels_button = h("button", {
            type: "button", class: "icon-btn graph-zoom graph-labels-toggle", "data-focus": "graph-labels", "aria-pressed": String(show_labels),
            "aria-label": TEXT.wanted.graph_labels, title: show_labels ? TEXT.wanted.graph_labels_hide : TEXT.wanted.graph_labels_show,
            onclick: () => {
                show_labels = !show_labels;
                writeStorage(GRAPH_LABELS_STORAGE_KEY, show_labels);
                renderWanted();
                document.querySelector('#wanted [data-focus="graph-labels"]')?.focus();
            }
        }, tag(show_labels));
        const syncZoom = () => { zoom_in.disabled = graph_zoom >= ZOOM_MAX - 1e-6; zoom_out.disabled = graph_zoom <= zoomMin(area) + 1e-6; };
        area.addEventListener("graphzoom", syncZoom);
        box.insertBefore(h("div", { class: "graph-tools" }, zoom_out, zoom_in, labels_button), caption);
        box.insertBefore(area, caption);
        caption.after(legend());

        // The graph's area fills what is left of the window, so the section (Pick enchantments) ends at the window's foot once scrolled to: it is
        // as tall as the window less what sticks over it (the tabs, wide) and the gaps the section keeps. Wide: the gap under the tabs, above and
        // below it (the layout's gap). Phone: the tabs are at the foot, and the section keeps the space the header's buttons have above it. A
        // graph taller than the area is drawn smaller (never below 30%) and pans; a shorter one is centred.
        area.fit = () => {
            if (!area.isConnected) return;
            const card = box.closest(".card");
            const tabs = document.querySelector("#tabs").getBoundingClientRect().height;
            const phone = matchMedia("(max-width: 600px)").matches;
            // The header, the tabs (in the flow, wide) and the section all fit the window: the room is what is under the section's top (at scroll 0).
            const top = card.getBoundingClientRect().top + scrollY;
            let room;
            if (phone) {
                const buttons = document.querySelector(".header-actions").getBoundingClientRect();
                room = innerHeight - tabs - top - (card.getBoundingClientRect().top - buttons.bottom);
            } else {
                room = innerHeight - top - (parseFloat(getComputedStyle(document.querySelector(".layout")).rowGap) || 0);
            }
            const rest = card.getBoundingClientRect().height - area.clientHeight; // (the heading, search row, tools, caption, legend, the card's padding and the area's borders)
            const height = Math.round(Math.max(120, room - rest)); // (whole pixels, so a scrollbar appearing cannot tip it back and forth)
            const k = Math.min(1, Math.max(0.3, height / layout.height));
            area.fit_k = k;
            graph_zoom = clampZoom(area, graph_zoom);
            canvas.style.width = layout.width * k * graph_zoom + "px";
            area.style.height = height + "px";
            panBy(area, 0, 0); // (kept inside the drawing's corners at the new size)
            syncZoom();
        };
        current_area = area;
        area_observer.disconnect();
        area_observer.observe(area);
        // (what sits above the section moving it: the tabs appearing, the header wrapping. Not the area or the layout: fitting resizes those, and watching them made the area shake)
        area_observer.observe(document.querySelector("#tabs"));
        area_observer.observe(document.querySelector(".site-header"));
        requestAnimationFrame(() => area.fit()); // (the box is on the page by the next frame: the observer alone left the first fit undone)
        mouseView(area);
        touchView(area);
        drawn = canvas;
        glideFrom();
        markGraphSearch(matcher);
    }

    // When the layout changes (another item, the labels shown or hidden), the nodes glide from where they were drawn last time and the lines fade in.
    function glideFrom() {
        const old = last_drawn;
        last_drawn = { key: layout.key, points: new Map([...layout.points].map(([ns, pt]) => [ns, [...pt]])) };
        if (!motionOk() || old.key === layout.key || !old.points.size) return;
        for (const node of canvas.querySelectorAll(".graph-node")) {
            const [nx, ny] = layout.points.get(node.dataset.ns);
            const from = old.points.get(node.dataset.ns);
            if (from) node.animate([{ transform: `translate(${from[0]}px, ${from[1]}px)` }, { transform: `translate(${nx}px, ${ny}px)` }], GLIDE);
            else node.animate([{ opacity: 0 }, { opacity: 1 }], GLIDE);
        }
        for (const line of canvas.querySelectorAll(".graph-edge")) line.animate([{ opacity: 0 }, { opacity: getComputedStyle(line).opacity }], { ...GLIDE, delay: 200, fill: "backwards" });
    }

    // Hovering or focusing a node lights its conflicts and dims the rest; the caption names it, says what it does and what it conflicts with.
    function light(ns) {
        if (!canvas || !canvas.isConnected) return;
        const rivals = ns ? neighbours(ns) : [];
        canvas.classList.toggle("focus", ns != null);
        for (const node of canvas.querySelectorAll(".graph-node")) {
            node.classList.toggle("self", node.dataset.ns === ns);
            node.classList.toggle("near", ns != null && rivals.includes(node.dataset.ns));
        }
        for (const line of canvas.querySelectorAll(".graph-edge")) line.classList.toggle("hot", ns != null && (line.dataset.a === ns || line.dataset.b === ns));
        if (ns == null) { caption.textContent = hint; return; }
        caption.replaceChildren(h("strong", { class: "graph-cap-name" }, logic.enchName(ns)), " ", h("span", { class: "graph-cap-desc" }, logic.describe(ns)),
            h("br"), h("span", {}, TEXT.wanted.graph_conflicts({ names: rivals.map(logic.enchName) })));
    }

    function legend() {
        const item = (kind, text) => h("span", { class: "graph-legend-item" }, h("span", { class: "graph-swatch " + kind }), text);
        return h("div", { class: "graph-legend" },
            item("chosen", TEXT.wanted.graph_legend_chosen), item("blocked", TEXT.wanted.graph_legend_replace),
            item("curse", TEXT.wanted.graph_legend_curse), item("edge", TEXT.wanted.graph_legend_line));
    }

    box.append(caption);
    fill();
    return box;
}
