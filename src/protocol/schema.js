// Lanternwork contribution protocol, version 1.
//
// Everything the visualisation knows about a repository arrives as records in this shape. Sources (git export,
// NDJSON files, WebSocket feeds, Gource-format logs, the synthetic demo) translate their own formats into these
// records; the renderer never sees anything else. Swapping the data backend means writing one adapter that
// produces these records. See PROTOCOL.md for the full specification.

export const PROTOCOL_VERSION = 1;

const OP_ALIASES = {
  add: 'add', a: 'add', A: 'add', create: 'add',
  modify: 'modify', m: 'modify', M: 'modify', change: 'modify', update: 'modify',
  delete: 'delete', d: 'delete', D: 'delete', remove: 'delete',
  rename: 'rename', r: 'rename', R: 'rename', move: 'rename',
};

export function normalizePath(p) {
  return String(p ?? '')
    .replace(/\\/g, '/')
    .replace(/^\.?\/+/, '')
    .replace(/\/{2,}/g, '/')
    .replace(/\/$/, '')
    .trim();
}

/** Milliseconds since the epoch. Numbers below 1e11 are taken as seconds; ISO strings are parsed. */
export function parseTime(t) {
  if (typeof t === 'number') return t < 1e11 ? t * 1000 : t;
  if (typeof t === 'string') {
    if (/^\d+(\.\d+)?$/.test(t)) return parseTime(Number(t));
    const ms = Date.parse(t);
    if (!Number.isNaN(ms)) return ms;
  }
  return NaN;
}

function normalizeActor(a) {
  if (a == null) return { id: 'unknown', name: 'unknown' };
  if (typeof a === 'string') return { id: a, name: a };
  const id = String(a.id ?? a.name ?? 'unknown');
  const actor = { id, name: String(a.name ?? id) };
  if (typeof a.color === 'string' && /^#?[0-9a-f]{6}$/i.test(a.color)) actor.color = a.color.replace(/^#?/, '#');
  // only https images (the viewer draws AI avatars on the tripods)
  if (typeof a.avatar === 'string' && /^https:\/\//i.test(a.avatar)) actor.avatar = a.avatar;
  return actor;
}

/**
 * Validate and normalise one raw record. Returns a `meta` record, a `change` record, or null for anything that
 * is not understood (unknown kinds are ignored so newer producers stay readable by older viewers).
 *
 * change: { kind:'change', t, op:'add'|'modify'|'delete'|'rename', path, from?, actor:{id,name,color?},
 *           coActors?:[actor], commit?:{id?, message?}, color?, tz? }   tz: author's UTC offset in minutes
 * meta:   { kind:'meta', name?, source?, live?, url? }
 */
export function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind ?? (raw.path != null ? 'change' : null);

  if (kind === 'meta') {
    return {
      kind: 'meta',
      v: Number(raw.v ?? PROTOCOL_VERSION),
      name: raw.name != null ? String(raw.name) : null,
      source: raw.source != null ? String(raw.source) : null,
      url: raw.url != null ? String(raw.url) : null,
      live: Boolean(raw.live),
    };
  }
  if (kind !== 'change') return null;

  let op = OP_ALIASES[raw.op ?? 'modify'];
  if (!op) return null;
  const path = normalizePath(raw.path);
  if (!path) return null;
  const t = parseTime(raw.t);
  if (!Number.isFinite(t)) return null;

  const out = { kind: 'change', t, op, path, actor: normalizeActor(raw.actor) };
  if (Array.isArray(raw.coActors) && raw.coActors.length) {
    const co = raw.coActors.map(normalizeActor).filter((a) => a.id !== out.actor.id);
    if (co.length) out.coActors = co.slice(0, 4);
  }
  if (op === 'rename') {
    const from = normalizePath(raw.from);
    if (from && from !== path) out.from = from;
    else out.op = 'modify';
  }
  if (raw.commit && typeof raw.commit === 'object') {
    out.commit = {};
    if (raw.commit.id != null) out.commit.id = String(raw.commit.id);
    if (raw.commit.message != null) out.commit.message = String(raw.commit.message).split('\n')[0].slice(0, 240);
  }
  if (typeof raw.color === 'string' && /^#?[0-9a-f]{6}$/i.test(raw.color)) out.color = raw.color.replace(/^#?/, '#');
  const tz = Number(raw.tz);
  if (raw.tz != null && Number.isFinite(tz) && Math.abs(tz) <= 14 * 60) out.tz = Math.round(tz);
  return out;
}

/** Read a byte stream line by line. */
export async function readLines(stream, onLine, isCancelled = () => false) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done || isCancelled()) break;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      onLine(buf.slice(0, i));
      buf = buf.slice(i + 1);
    }
    // Let the page breathe between network chunks.
    await new Promise((r) => setTimeout(r, 0));
  }
  if (buf && !isCancelled()) onLine(buf);
}
