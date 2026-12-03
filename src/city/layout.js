// The repository as a street plan. A binary-split treemap: each directory's rectangle is cut, in name order,
// into a lot for its own files and one rectangle per subdirectory. Every cut is a street, wide between top-level
// folders and narrowing to alleys deep inside, so the street network *is* the folder structure. Files are
// buildings on a grid inside their directory's lot, each reached from the nearest street.
//
// Pure data: reads a RepoTree, writes `target` (and `foot`, `access`) onto its nodes, and returns the streets.

const AREA_PER_FILE = 2.1; // world units² per file, streets included
const streetWidth = (depth) => [2.4, 1.5, 0.95, 0.62][Math.min(depth, 3)];

// Lots grow in steps of about 1.5x and never shrink, so a new file usually takes a free plot instead of
// re-planning the city; the spare plots are open ground.
const CAPS = [2];
while (CAPS.length < 60) CAPS.push(Math.ceil(CAPS[CAPS.length - 1] * 1.5));
const capacity = (n) => (n <= 0 ? 0 : CAPS.find((c) => c >= n));

/** Give every file of a directory a persistent plot index; returns the lot capacity needed. */
function assignPlots(d) {
  const plots = (d.cityPlots ??= []);
  for (let i = 0; i < plots.length; i++) {
    const f = plots[i];
    if (f && (f.parent !== d || d.files.get(f.name) !== f)) plots[i] = null;
  }
  for (const f of [...d.files.values()].sort((a, b) => a.order - b.order)) {
    if (plots[f.cityPlot] === f) continue;
    let i = plots.indexOf(null);
    if (i < 0) i = plots.length;
    plots[i] = f;
    f.cityPlot = i;
  }
  while (plots.length && plots[plots.length - 1] == null) plots.pop();
  d.cityCap = Math.max(d.cityCap ?? 0, capacity(Math.max(plots.length, d.files.size)));
  return d.cityCap;
}

/** Put a file on its plot in its directory's current lot (after layoutCity has run). */
export function placeFile(f, moved) {
  const L = f.parent.lot;
  const i = f.cityPlot;
  const x = L.x0 + L.cw * ((i % L.cols) + 0.5);
  const z = L.z0 + L.ch * (Math.floor(i / L.cols) + 0.5);
  if (moved && (!f.target || f.target.x !== x || f.target.z !== z || f.foot !== L.foot)) moved.push(f);
  f.target = { x, z };
  f.foot = L.foot;
  // a new building appears on its plot; a renamed one (which starts where its old self stood) drives over
  if (!f.placed && !f.carried) {
    f.pos.x = x;
    f.pos.z = z;
  }
  f.placed = true;
  f.unplaced = false;
  // the street side nearest this building
  const opts = [
    { s: L.sides.l, d: x - L.x0 },
    { s: L.sides.r, d: L.x1 - x },
    { s: L.sides.b, d: z - L.z0 },
    { s: L.sides.t, d: L.z1 - z },
  ].sort((a, b) => a.d - b.d);
  const S = L.segs[opts[0].s];
  f.access = { seg: S.id, at: S.vertical ? z : x, plan: L.plan };
}

/** Place a new file without re-planning, if its directory's lot has room. */
export function tryPlace(f) {
  const d = f.parent;
  if (!d?.lot || d.lot.plan !== d.cityPlan) return false;
  const plots = (d.cityPlots ??= []);
  if (plots[f.cityPlot] !== f) {
    let i = plots.indexOf(null);
    if (i < 0) i = plots.length;
    if (i >= d.lot.cap) return false;
    plots[i] = f;
    f.cityPlot = i;
  }
  placeFile(f);
  return true;
}

export function layoutCity(tree) {
  const weigh = (d) => {
    let w = assignPlots(d);
    for (const c of d.dirs.values()) w += weigh(c);
    d.cityWeight = Math.max(1, w);
    return d.cityWeight;
  };
  const total = weigh(tree.root);
  const side = Math.sqrt(total * AREA_PER_FILE) + 4;
  const W = side * 1.18;
  const H = side / 1.18;

  const segs = [];
  const seg = (s) => {
    s.id = segs.length;
    s.points = [];
    segs.push(s);
    return s.id;
  };
  // the ring road
  const w0 = streetWidth(0);
  const b = seg({ vertical: false, c: -H / 2, a0: -W / 2, a1: W / 2, w: w0, depth: 0 });
  const t = seg({ vertical: false, c: H / 2, a0: -W / 2, a1: W / 2, w: w0, depth: 0 });
  const l = seg({ vertical: true, c: -W / 2, a0: -H / 2, a1: H / 2, w: w0, depth: 0 });
  const r = seg({ vertical: true, c: W / 2, a0: -H / 2, a1: H / 2, w: w0, depth: 0 });
  for (const [s, x, z] of [[b, -W / 2, -H / 2], [b, W / 2, -H / 2], [t, -W / 2, H / 2], [t, W / 2, H / 2], [l, -W / 2, -H / 2], [l, -W / 2, H / 2], [r, W / 2, -H / 2], [r, W / 2, H / 2]])
    segs[s].points.push(segs[s].vertical ? z : x);

  // content rectangle between the centre lines of the four bounding streets
  const rectOf = (sd) => ({
    x0: segs[sd.l].c + segs[sd.l].w / 2,
    x1: segs[sd.r].c - segs[sd.r].w / 2,
    z0: segs[sd.b].c + segs[sd.b].w / 2,
    z1: segs[sd.t].c - segs[sd.t].w / 2,
  });

  const lots = [];

  const placeItems = (items, sd, depth) => {
    if (!items.length) return;
    if (items.length === 1) {
      const it = items[0];
      if (it.lot) placeLot(it.dir, sd);
      else placeDir(it.dir, sd, depth + 1);
      return;
    }
    const sum = items.reduce((s, i) => s + i.w, 0);
    // the first k items (in name order) that come closest to half the weight
    let acc = items[0].w;
    let k = 1;
    while (k < items.length - 1 && Math.abs(acc + items[k].w - sum / 2) < Math.abs(acc - sum / 2)) acc += items[k++].w;
    const left = items.slice(0, k);
    const right = items.slice(k);
    const frac = left.reduce((s, i) => s + i.w, 0) / sum;
    const R = rectOf(sd);
    const w = streetWidth(depth);
    const vertical = R.x1 - R.x0 >= R.z1 - R.z0;
    if (vertical) {
      const avail = Math.max(0, R.x1 - R.x0 - w);
      const c = R.x0 + avail * frac + w / 2;
      const id = seg({ vertical: true, c, a0: segs[sd.b].c, a1: segs[sd.t].c, w, depth });
      segs[id].points.push(segs[sd.b].c, segs[sd.t].c);
      segs[sd.b].points.push(c);
      segs[sd.t].points.push(c);
      placeItems(left, { ...sd, r: id }, depth);
      placeItems(right, { ...sd, l: id }, depth);
    } else {
      const avail = Math.max(0, R.z1 - R.z0 - w);
      const c = R.z0 + avail * frac + w / 2;
      const id = seg({ vertical: false, c, a0: segs[sd.l].c, a1: segs[sd.r].c, w, depth });
      segs[id].points.push(segs[sd.l].c, segs[sd.r].c);
      segs[sd.l].points.push(c);
      segs[sd.r].points.push(c);
      placeItems(left, { ...sd, t: id }, depth);
      placeItems(right, { ...sd, b: id }, depth);
    }
  };

  const placeDir = (d, sd, depth) => {
    const R = rectOf(sd);
    d.target = { x: (R.x0 + R.x1) / 2, z: (R.z0 + R.z1) / 2 };
    d.rect = R;
    const items = [];
    if (d.cityCap) items.push({ lot: true, dir: d, w: d.cityCap });
    for (const c of [...d.dirs.values()].sort((a, b) => (a.name < b.name ? -1 : 1))) items.push({ dir: c, w: c.cityWeight });
    placeItems(items, sd, depth);
  };

  // buildings whose plot moved or resized in this plan
  const moved = [];
  const plan = { segs, lots, W, H, moved };
  const placeLot = (d, sd) => {
    const R = rectOf(sd);
    const w = Math.max(0.2, R.x1 - R.x0);
    const h = Math.max(0.2, R.z1 - R.z0);
    lots.push({ dir: d, ...R });
    const n = d.cityCap;
    const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * w) / h))));
    const rows = Math.ceil(n / cols);
    const cw = w / cols;
    const ch = h / rows;
    d.lot = { ...R, cols, rows, cw, ch, cap: cols * rows, foot: Math.min(cw, ch) * 0.72, sides: sd, segs, plan };
    d.cityPlan = plan;
    for (const f of d.files.values()) placeFile(f, moved);
  };

  placeDir(tree.root, { l, r, b, t }, 0);
  // round every coordinate the same way, so a junction is one point seen from both of its streets
  for (const s of segs) {
    s.c = +s.c.toFixed(4);
    s.points = [...new Set(s.points.map((p) => +p.toFixed(4)))].sort((a, b) => a - b);
  }
  plan.signature = segs.map((s) => `${s.c.toFixed(2)}:${s.a0.toFixed(2)}:${s.a1.toFixed(2)}`).join('|');
  return plan;
}

/** World position of a point along a street's centre line. */
export const segPoint = (s, at) => (s.vertical ? { x: s.c, z: at } : { x: at, z: s.c });

/** The street network as a graph, for routing cars between buildings. Junctions are integer nodes; routes are
 *  found with A* (straight-line distance is a true lower bound on a street grid), and snapping to the nearest
 *  street uses a coarse grid of segments, so both stay quick on a city of tens of thousands of buildings. */
export class StreetGraph {
  constructor(plan) {
    this.plan = plan;
    const ids = new Map(); // "x,z" -> node index (built once, here only)
    const xs = [];
    const zs = [];
    const adj = [];
    const node = (x, z) => {
      const k = `${x.toFixed(3)},${z.toFixed(3)}`;
      let n = ids.get(k);
      if (n == null) {
        n = xs.length;
        ids.set(k, n);
        xs.push(x);
        zs.push(z);
        adj.push([]);
      }
      return n;
    };
    // per segment: the node index of each point
    this.segNodes = plan.segs.map((s) => {
      const out = [];
      let prev = -1;
      let prevAt = 0;
      for (const at of s.points) {
        const p = segPoint(s, at);
        const n = node(p.x, p.z);
        if (prev >= 0 && prev !== n) {
          const d = Math.abs(at - prevAt);
          adj[prev].push(n, d);
          adj[n].push(prev, d);
        }
        out.push(n);
        prev = n;
        prevAt = at;
      }
      return out;
    });
    this.xs = Float64Array.from(xs);
    this.zs = Float64Array.from(zs);
    this.adj = adj; // flat [neighbour, distance, neighbour, distance, ...]
    const N = xs.length;
    this.dist = new Float64Array(N);
    this.prev = new Int32Array(N);
    this.stamp = new Uint32Array(N);
    this.closed = new Uint32Array(N);
    this.goalD = new Float64Array(N);
    this.goalStamp = new Uint32Array(N);
    this.run = 0;

    // a grid of segments for snapping
    const cell = (this.cell = Math.max(4, Math.sqrt((plan.W * plan.H) / Math.max(1, plan.segs.length)) * 1.5));
    this.gx0 = -plan.W / 2 - cell;
    this.gz0 = -plan.H / 2 - cell;
    this.gw = Math.ceil((plan.W + 2 * cell) / cell) + 1;
    this.gh = Math.ceil((plan.H + 2 * cell) / cell) + 1;
    this.grid = Array.from({ length: this.gw * this.gh }, () => []);
    for (const sg of plan.segs) {
      const lo = Math.min(sg.a0, sg.a1);
      const hi = Math.max(sg.a0, sg.a1);
      const [x0, x1, z0, z1] = sg.vertical ? [sg.c, sg.c, lo, hi] : [lo, hi, sg.c, sg.c];
      for (let gx = this.gi(x0, this.gx0, this.gw); gx <= this.gi(x1, this.gx0, this.gw); gx++)
        for (let gz = this.gi(z0, this.gz0, this.gh); gz <= this.gi(z1, this.gz0, this.gh); gz++) this.grid[gz * this.gw + gx].push(sg);
    }
  }

  gi(v, v0, n) {
    return Math.max(0, Math.min(n - 1, Math.floor((v - v0) / this.cell)));
  }

  /** A node's street access, if it belongs to this street plan; else the nearest street to it. */
  access(node) {
    const a = node.access;
    if (a && (a.plan === this.plan || a.plan?.signature === this.plan.signature) && this.plan.segs[a.seg]) return a;
    const p = node.target ?? node.pos;
    return p ? this.snap(p.x, p.z) : null;
  }

  /** A street position is usable on this plan. */
  valid(pos) {
    return !!(pos && this.plan.segs[pos.seg]);
  }

  /** Node indices either side of a position on a street, with distances: [n, d, n, d]. */
  bracket(segId, at) {
    const pts = this.plan.segs[segId].points;
    const ns = this.segNodes[segId];
    let i = 0;
    while (i < pts.length - 1 && pts[i + 1] < at) i++;
    const out = [];
    for (const j of [i, i + 1]) if (j >= 0 && j < pts.length) out.push(ns[j], Math.abs(pts[j] - at));
    return out;
  }

  /** Nearest position on any street to a world point. */
  snap(x, z) {
    let best = null;
    let bd = Infinity;
    const test = (sg) => {
      const lo = Math.min(sg.a0, sg.a1);
      const hi = Math.max(sg.a0, sg.a1);
      const at = Math.max(lo, Math.min(hi, sg.vertical ? z : x));
      const px = sg.vertical ? sg.c : at;
      const pz = sg.vertical ? at : sg.c;
      const d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < bd) {
        bd = d;
        best = { seg: sg.id, at };
      }
    };
    // search rings of grid cells outward until nothing closer can exist
    const cx = this.gi(x, this.gx0, this.gw);
    const cz = this.gi(z, this.gz0, this.gh);
    const maxR = Math.max(this.gw, this.gh);
    for (let r = 0; r <= maxR; r++) {
      for (let gx = cx - r; gx <= cx + r; gx++)
        for (let gz = cz - r; gz <= cz + r; gz++) {
          if (Math.max(Math.abs(gx - cx), Math.abs(gz - cz)) !== r) continue;
          if (gx < 0 || gz < 0 || gx >= this.gw || gz >= this.gh) continue;
          for (const sg of this.grid[gz * this.gw + gx]) test(sg);
        }
      if (best && Math.sqrt(bd) < r * this.cell) break;
    }
    if (!best) for (const sg of this.plan.segs) test(sg);
    return best;
  }

  /** Polyline of world points from one street position to another, along the streets. */
  route(from, to) {
    const a = segPoint(this.plan.segs[from.seg], from.at);
    const b = segPoint(this.plan.segs[to.seg], to.at);
    if (from.seg === to.seg) return [a, b];
    const run = ++this.run;
    const { xs, zs, adj, dist, prev, stamp, closed, goalD, goalStamp } = this;
    const g = this.bracket(to.seg, to.at);
    for (let i = 0; i < g.length; i += 2) {
      goalD[g[i]] = goalStamp[g[i]] === run ? Math.min(goalD[g[i]], g[i + 1]) : g[i + 1];
      goalStamp[g[i]] = run;
    }
    const h = (n) => Math.hypot(xs[n] - b.x, zs[n] - b.z);
    // binary heap of [f, node]
    const heapF = [];
    const heapN = [];
    const push = (n, f) => {
      let i = heapF.length;
      heapF.push(f);
      heapN.push(n);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= f) break;
        heapF[i] = heapF[p];
        heapN[i] = heapN[p];
        i = p;
      }
      heapF[i] = f;
      heapN[i] = n;
    };
    const pop = () => {
      const top = heapN[0];
      const lf = heapF.pop();
      const ln = heapN.pop();
      if (heapF.length) {
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = -1;
          let mf = lf;
          if (l < heapF.length && heapF[l] < mf) {
            m = l;
            mf = heapF[l];
          }
          if (r < heapF.length && heapF[r] < mf) m = r;
          if (m < 0) break;
          heapF[i] = heapF[m];
          heapN[i] = heapN[m];
          i = m;
        }
        heapF[i] = lf;
        heapN[i] = ln;
      }
      return top;
    };
    const s = this.bracket(from.seg, from.at);
    for (let i = 0; i < s.length; i += 2) {
      const n = s[i];
      if (stamp[n] === run && dist[n] <= s[i + 1]) continue;
      stamp[n] = run;
      dist[n] = s[i + 1];
      prev[n] = -1;
      push(n, s[i + 1] + h(n));
    }
    let bestGoal = -1;
    let bestD = Infinity;
    while (heapF.length) {
      const f = heapF[0];
      if (f >= bestD) break;
      const k = pop();
      if (closed[k] === run) continue;
      closed[k] = run;
      const d = dist[k];
      if (goalStamp[k] === run && d + goalD[k] < bestD) {
        bestD = d + goalD[k];
        bestGoal = k;
      }
      const e = adj[k];
      for (let i = 0; i < e.length; i += 2) {
        const n = e[i];
        const nd = d + e[i + 1];
        if (stamp[n] !== run || nd < dist[n]) {
          stamp[n] = run;
          dist[n] = nd;
          prev[n] = k;
          push(n, nd + h(n));
        }
      }
    }
    if (bestGoal < 0) return [a, b];
    const path = [];
    for (let k = bestGoal; k >= 0; k = prev[k]) path.push({ x: xs[k], z: zs[k] });
    path.reverse();
    return [a, ...path, b];
  }
}
