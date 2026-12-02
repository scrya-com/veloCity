// Native format: newline-delimited JSON, one protocol record per line (see PROTOCOL.md).
// A line may also hold a JSON array of records.

import { textLineSource } from './text.js';

export function parseNdjsonLine(line) {
  const s = line.trim();
  if (!s || s[0] === '#' || s.startsWith('//')) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

export function ndjsonSource({ url, file, label }) {
  return textLineSource({ url, file, label, parseLine: parseNdjsonLine });
}
