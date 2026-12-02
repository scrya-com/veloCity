// Source registry: the one switch point between data backends and the visualisation.
//
// A Source is `{ label, open(sink) -> close() }`. `open` starts delivering normalised protocol records to
//   sink.meta(metaRecord)      zero or more times
//   sink.push(changeRecords[]) any number of batches, in (roughly) time order
//   sink.end()                 once, when a finite source is exhausted (live sources never call it)
//   sink.error(err)            on failure
// and returns a function that stops delivery. Register a new backend with `registerSource(scheme, factory)`
// and select it with `?source=scheme:argument` — nothing else in the app changes.

import { demoSource } from './demo.js';
import { ndjsonSource } from './ndjson.js';
import { gourceLogSource } from './gource-log.js';
import { websocketSource } from './websocket.js';
import { gitSource, looksLikeGitRemote } from './git.js';

const registry = new Map([
  ['demo', (arg) => demoSource({ seed: arg })],
  ['ndjson', (arg) => ndjsonSource({ url: arg })],
  ['gource', (arg) => gourceLogSource({ url: arg })],
  ['ws', (arg) => websocketSource({ url: arg })],
  // git:URL, git+all:URL (every branch)
  ['git', (arg) => gitSource({ url: arg })],
  ['git+all', (arg) => gitSource({ url: arg, all: true })],
]);

export function registerSource(scheme, factory) {
  registry.set(scheme, factory);
}

export function listSources() {
  return [...registry.keys()];
}

/** `demo`, `demo:42`, `ndjson:/samples/x.ndjson`, `gource:/x.log`, `ws://host:port/feed`, `git:URL`, `owner/repo`,
 *  a repository URL, or a data-file URL. */
export function createSource(spec) {
  const s = String(spec || 'demo').trim();
  if (/^wss?:\/\//i.test(s)) return websocketSource({ url: s });
  const m = /^([a-z][\w+-]*):(.*)$/i.exec(s);
  if (m && registry.has(m[1].toLowerCase()) && !/^https?$/i.test(m[1])) return registry.get(m[1].toLowerCase())(m[2]);
  if (registry.has(s)) return registry.get(s)();
  if (looksLikeGitRemote(s)) return gitSource({ url: s });
  if (/\.(nd)?jsonl?(\?|$)/i.test(s)) return ndjsonSource({ url: s });
  if (/\.(log|txt)(\?|$)/i.test(s)) return gourceLogSource({ url: s });
  throw new Error(`Unknown source "${s}". Known: ${listSources().join(', ')}`);
}

/** Pick an adapter for a dropped file by sniffing its first non-empty line. */
export async function sourceFromFile(file) {
  const head = await file.slice(0, 4096).text();
  const first = head.split('\n').find((l) => l.trim()) ?? '';
  const t = first.trim();
  if (t.startsWith('{') || t.startsWith('[')) return ndjsonSource({ file });
  if (/^\d+\|/.test(t)) return gourceLogSource({ file });
  throw new Error(`${file.name}: not a Lanternwork NDJSON stream or a pipe-delimited change log`);
}
