// Interop adapter for the publicly documented Gource "custom log" text format:
//   unix_seconds|username|A/M/D|path[|RRGGBB]
// Only the file format is shared; no Gource code is used. Lets existing exported logs play here unchanged.

import { textLineSource } from './text.js';

export function parseGourceLine(line) {
  const s = line.trim();
  if (!s || s[0] === '#') return null;
  const parts = s.split('|');
  if (parts.length < 4) return null;
  const [ts, user, type, ...rest] = parts;
  let colour = null;
  if (rest.length > 1 && /^#?[0-9a-f]{6}$/i.test(rest[rest.length - 1])) colour = rest.pop();
  const path = rest.join('|');
  const op = { A: 'add', M: 'modify', D: 'delete' }[type.trim().toUpperCase()[0]];
  if (!op) return null;
  const name = user.trim() || 'unknown';
  return {
    kind: 'change',
    t: Number(ts),
    op,
    path,
    actor: { id: name, name },
    commit: { id: `${ts}:${name}` },
    ...(colour ? { color: colour } : {}),
  };
}

export function gourceLogSource({ url, file, label }) {
  return textLineSource({ url, file, label, parseLine: parseGourceLine });
}
