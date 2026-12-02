import { normalizeRecord } from '../schema.js';

// Synthetic source: a deterministic, plausible project history so the viewer has something to show with no
// data at all. Fictional contributors; each has home areas of the tree, the project grows early, then settles
// into maintenance with refactors, renames and clean-ups.

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PEOPLE = [
  'Ada Lindqvist', 'Tomás Reyes', 'Mei Hoshino', 'Kofi Mensah',
  'Inês Duarte', 'Ravi Patel', 'Sasha Volkova', 'Noor Haddad', 'Jonah Whitfield', 'Lena Okafor',
];

const AREAS = {
  'src/core': ['js', 'js', 'ts'],
  'src/core/scheduler': ['ts'],
  'src/render': ['ts', 'ts', 'glsl'],
  'src/render/shaders': ['glsl', 'glsl', 'wgsl'],
  'src/render/passes': ['ts'],
  'src/ui': ['tsx', 'tsx', 'css'],
  'src/ui/widgets': ['tsx', 'css'],
  'src/net': ['ts', 'rs'],
  'src/audio': ['ts', 'rs'],
  'native/engine': ['rs', 'rs', 'toml'],
  'native/engine/ffi': ['rs', 'h'],
  'tests/unit': ['ts', 'ts'],
  'tests/e2e': ['ts'],
  docs: ['md', 'md'],
  'docs/guides': ['md', 'png'],
  'assets/textures': ['png', 'jpg'],
  'assets/models': ['glb'],
  'assets/audio': ['ogg'],
  tools: ['py', 'sh'],
  '.github/workflows': ['yml'],
};

const STEMS = [
  'index', 'main', 'world', 'camera', 'light', 'mesh', 'layout', 'tree', 'path', 'node', 'store', 'queue',
  'buffer', 'stream', 'parser', 'loader', 'cache', 'timeline', 'player', 'input', 'panel', 'button', 'slider',
  'theme', 'fog', 'snow', 'ember', 'trail', 'lantern', 'traveller', 'ripple', 'footstep', 'bloom', 'tonemap',
  'socket', 'session', 'auth', 'mixer', 'voice', 'filter', 'decoder', 'shader', 'noise', 'atlas', 'export',
];

export function generateDemoHistory(seed = 7) {
  const rnd = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const areas = Object.keys(AREAS);

  const people = PEOPLE.map((name, i) => ({
    actor: { id: `demo-${i}`, name },
    homes: [pick(areas), pick(areas), pick(areas)],
    joins: i < 3 ? 0 : Math.floor(rnd() * 380),
    leaves: i < 2 || rnd() < 0.6 ? 9999 : 200 + Math.floor(rnd() * 400),
    energy: 0.25 + rnd() * 0.75,
  }));

  const files = new Map(); // path -> area
  const byArea = new Map(areas.map((a) => [a, []]));
  const out = [];
  const start = Date.UTC(2024, 0, 8, 9, 0, 0);
  const DAYS = 560;
  let commitNo = 0;

  const newPath = (area) => {
    for (let k = 0; k < 20; k++) {
      const ext = pick(AREAS[area]);
      const stem = pick(STEMS) + (rnd() < 0.25 ? '-' + pick(STEMS) : '');
      const p = `${area}/${stem}.${ext}`;
      if (!files.has(p)) return p;
    }
    return null;
  };
  const addFile = (p, area) => {
    files.set(p, area);
    byArea.get(area).push(p);
  };
  const dropFile = (p) => {
    const area = files.get(p);
    files.delete(p);
    const list = byArea.get(area);
    list.splice(list.indexOf(p), 1);
  };

  for (const p of ['README.md', 'LICENSE', 'package.json', '.gitignore']) files.set(p, '');

  out.push(
    ...['README.md', 'LICENSE', 'package.json', '.gitignore'].map((path) => ({
      kind: 'change', t: start, op: 'add', path, actor: people[0].actor, commit: { id: 'c0', message: 'Initial commit' },
    })),
  );

  for (let day = 1; day < DAYS; day++) {
    const weekend = [0, 6].includes(new Date(start + day * 864e5).getUTCDay());
    const growth = Math.max(0.15, 1 - day / 300); // early days add more files
    for (const person of people) {
      if (day < person.joins || day > person.leaves) continue;
      const chance = person.energy * (weekend ? 0.18 : 0.55);
      if (rnd() > chance) continue;
      const commits = 1 + Math.floor(rnd() * 3);
      let hour = 9 + rnd() * 6;
      for (let c = 0; c < commits; c++) {
        hour += 0.3 + rnd() * 3;
        const t = start + day * 864e5 + Math.min(hour, 23.9) * 36e5;
        const area = rnd() < 0.8 ? pick(person.homes) : pick(areas);
        const id = `c${++commitNo}`;
        const changes = [];
        const n = 1 + Math.floor(rnd() ** 2 * 9);
        let verb = 'Update';
        for (let k = 0; k < n; k++) {
          const existing = byArea.get(area);
          const roll = rnd();
          if (existing.length < 3 || roll < 0.22 * growth + 0.06) {
            const p = newPath(area);
            if (p) {
              addFile(p, area);
              changes.push({ op: 'add', path: p });
              verb = 'Add';
            }
          } else if (roll > 0.985 && existing.length > 4) {
            const p = pick(existing);
            dropFile(p);
            changes.push({ op: 'delete', path: p });
            verb = 'Remove';
          } else if (roll > 0.97 && existing.length > 2) {
            const from = pick(existing);
            const to = newPath(area);
            if (to) {
              dropFile(from);
              addFile(to, area);
              changes.push({ op: 'rename', from, path: to });
              verb = 'Rename';
            }
          } else {
            changes.push({ op: 'modify', path: pick(existing) });
          }
        }
        if (rnd() < 0.08) changes.push({ op: 'modify', path: pick(['README.md', 'package.json']) });
        const seen = new Set();
        const subject = `${verb} ${area.split('/').pop()}: ${pick(['tidy', 'handle edge case in', 'speed up', 'document', 'refactor', 'fix', 'polish', 'test'])} ${pick(STEMS)}`;
        for (const ch of changes) {
          if (seen.has(ch.path)) continue;
          seen.add(ch.path);
          out.push({ kind: 'change', t, actor: person.actor, commit: { id, message: subject }, ...ch });
        }
      }
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

export function demoSource({ seed } = {}) {
  return {
    label: 'demo',
    open(sink) {
      let cancelled = false;
      sink.meta({ kind: 'meta', name: 'Hollowmere (synthetic demo)', source: 'demo' });
      const all = generateDemoHistory(Number(seed) || 7);
      let i = 0;
      // Stream it in chunks to exercise the same incremental path a network source takes.
      const step = () => {
        if (cancelled) return;
        sink.push(all.slice(i, i + 1500).map(normalizeRecord).filter(Boolean));
        i += 1500;
        if (i < all.length) setTimeout(step, 0);
        else sink.end();
      };
      setTimeout(step, 0);
      return () => {
        cancelled = true;
      };
    },
  };
}
