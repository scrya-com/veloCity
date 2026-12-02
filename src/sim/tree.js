// The repository as a living tree: directories are camps joined by trails, files are crystals clustered around
// their camp. Holds structure and layout targets only; rendering reads `pos` (smoothed) from each node.

let seedCounter = 1;
const nextSeed = () => {
  seedCounter = (seedCounter * 16807) % 2147483647;
  return seedCounter / 2147483647;
};

function makeDir(path, name, parent) {
  const p = parent ? { ...parent.pos } : { x: 0, z: 0 };
  return {
    isDir: true, path, name, parent, depth: parent ? parent.depth + 1 : 0,
    dirs: new Map(), files: new Map(), fileOrder: 0,
    pos: p, target: { ...p }, weight: 1, seed: nextSeed(), slot: -1, lastTouched: -Infinity,
  };
}

function makeFile(path, name, parent) {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const seed = nextSeed();
  const a = seed * Math.PI * 2;
  const pos = { x: parent.pos.x + Math.cos(a) * 0.4, z: parent.pos.z + Math.sin(a) * 0.4 };
  return {
    isDir: false, path, name, ext, parent, order: parent.fileOrder++,
    pos, target: { ...pos }, seed, slot: -1, dying: false, color: null,
    // visual state, owned by the crystal field
    scale: 0, glow: 0, lastTouched: -Infinity,
  };
}

export const clusterRadius = (d) => (d.files.size ? 0.62 * Math.sqrt(d.files.size) + 0.45 : 0.35);

export class RepoTree {
  constructor(hooks = {}) {
    this.hooks = hooks; // onFileAdded, onFileRemoved, onDirAdded, onDirRemoved
    this.reset();
  }

  reset() {
    this.root = makeDir('', '', null);
    this.dirs = new Map([['', this.root]]);
    this.files = new Map();
    this.dirty = true;
  }

  ensureDir(path) {
    let d = this.dirs.get(path);
    if (d) return d;
    const i = path.lastIndexOf('/');
    const parent = this.ensureDir(i < 0 ? '' : path.slice(0, i));
    d = makeDir(path, i < 0 ? path : path.slice(i + 1), parent);
    parent.dirs.set(d.name, d);
    this.dirs.set(path, d);
    this.dirty = true;
    this.hooks.onDirAdded?.(d);
    return d;
  }

  addFile(path) {
    let f = this.files.get(path);
    if (f) return { node: f, created: false };
    const i = path.lastIndexOf('/');
    const parent = this.ensureDir(i < 0 ? '' : path.slice(0, i));
    f = makeFile(path, i < 0 ? path : path.slice(i + 1), parent);
    parent.files.set(f.name, f);
    this.files.set(path, f);
    this.dirty = true;
    this.hooks.onFileAdded?.(f);
    return { node: f, created: true };
  }

  removeFile(path) {
    const f = this.files.get(path);
    if (!f) return null;
    this.files.delete(path);
    f.parent.files.delete(f.name);
    f.dying = true;
    this.dirty = true;
    this.hooks.onFileRemoved?.(f);
    let d = f.parent;
    while (d && d !== this.root && d.files.size === 0 && d.dirs.size === 0) {
      const parent = d.parent;
      parent.dirs.delete(d.name);
      this.dirs.delete(d.path);
      this.hooks.onDirRemoved?.(d);
      d = parent;
    }
    return f;
  }

  /** Apply one protocol change. Returns { node, op, from? } describing what happened, or null. */
  apply(change) {
    switch (change.op) {
      case 'add':
      case 'modify': {
        const { node, created } = this.addFile(change.path);
        if (change.color) node.color = change.color;
        return { node, op: created ? 'add' : 'modify' };
      }
      case 'delete': {
        const node = this.removeFile(change.path);
        return node ? { node, op: 'delete' } : null;
      }
      case 'rename': {
        const old = this.removeFile(change.from);
        const { node } = this.addFile(change.path);
        if (old) {
          // the crystal is carried from its old camp, so start it where it was
          node.pos = { ...old.pos };
          node.color = old.color;
        }
        return { node, op: 'rename', from: old };
      }
      default:
        return null;
    }
  }

  /** Radial layout: each directory gets an angular wedge proportional to its subtree size. */
  layout() {
    if (!this.dirty) return;
    this.dirty = false;
    const weigh = (d) => {
      let w = Math.max(1, d.files.size);
      for (const c of d.dirs.values()) w += weigh(c);
      d.weight = w;
      return w;
    };
    weigh(this.root);
    this.root.target = { x: 0, z: 0 };

    const place = (d, r, a0, a1) => {
      const files = [...d.files.values()].sort((a, b) => a.order - b.order);
      const spin = d.seed * Math.PI * 2;
      files.forEach((f, i) => {
        const rr = 0.62 * Math.sqrt(i + 0.6);
        const ang = i * 2.39996323 + spin;
        f.target = { x: d.target.x + Math.cos(ang) * rr, z: d.target.z + Math.sin(ang) * rr };
      });
      const kids = [...d.dirs.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
      if (!kids.length) return;
      let span = a1 - a0;
      // Keep deep branches from fanning back on themselves.
      if (d !== this.root && span > Math.PI * 0.9) {
        const mid = (a0 + a1) / 2;
        span = Math.PI * 0.9;
        a0 = mid - span / 2;
      }
      const total = kids.reduce((s, k) => s + k.weight, 0);
      const maxKid = Math.max(...kids.map(clusterRadius));
      // leave open void between islands, wide enough to see the cliffs drop away
      const sumDiam = kids.reduce((s, k) => s + 2 * clusterRadius(k) + 3.6, 0);
      const rc = Math.max(r + clusterRadius(d) + maxKid + 4.8, sumDiam / span);
      let a = a0;
      for (const k of kids) {
        const w = (span * k.weight) / total;
        const mid = a + w / 2;
        k.target = { x: Math.cos(mid) * rc, z: Math.sin(mid) * rc };
        place(k, rc, a, a + w);
        a += w;
      }
    };
    place(this.root, 0, -Math.PI, Math.PI);
  }

  /** Ease every node toward its layout target. */
  relax(dt, snap = false) {
    const k = snap ? 1 : 1 - Math.exp(-dt * 2.2);
    for (const d of this.dirs.values()) {
      d.pos.x += (d.target.x - d.pos.x) * k;
      d.pos.z += (d.target.z - d.pos.z) * k;
    }
    for (const f of this.files.values()) {
      f.pos.x += (f.target.x - f.pos.x) * k;
      f.pos.z += (f.target.z - f.pos.z) * k;
    }
  }
}
