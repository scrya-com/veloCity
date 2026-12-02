// A source that reads a text file or URL line by line and turns each line into protocol records.
// NDJSON and Gource-format logs are both built on it.

import { normalizeRecord, readLines } from '../schema.js';

const BATCH = 2000;

/**
 * @param {{url?: string, file?: Blob & {name?: string}, label?: string,
 *          parseLine: (line: string) => (object | object[] | null)}} opts
 */
export function textLineSource({ url, file, label, parseLine }) {
  return {
    label: label ?? file?.name ?? url,
    open(sink) {
      let cancelled = false;
      const ctrl = new AbortController();
      (async () => {
        try {
          let stream;
          if (file) stream = file.stream();
          else {
            const res = await fetch(url, { signal: ctrl.signal });
            if (!res.ok) {
              const detail = (await res.text().catch(() => '')).trim().slice(0, 300);
              throw new Error(detail || `${url}: HTTP ${res.status}`);
            }
            stream = res.body;
          }
          let batch = [];
          let failed = null;
          const take = (raw) => {
            // a producer can report a failure in-band, after the stream has started
            if (raw && raw.kind === 'error') {
              failed = new Error(String(raw.message ?? 'source reported an error'));
              return;
            }
            const rec = normalizeRecord(raw);
            if (!rec) return;
            if (rec.kind === 'meta') sink.meta(rec);
            else batch.push(rec);
          };
          await readLines(
            stream,
            (line) => {
              const out = parseLine(line);
              if (Array.isArray(out)) out.forEach(take);
              else if (out) take(out);
              if (batch.length >= BATCH) {
                sink.push(batch);
                batch = [];
              }
            },
            () => cancelled,
          );
          if (cancelled) return;
          if (batch.length) sink.push(batch);
          if (failed) sink.error(failed);
          else sink.end();
        } catch (e) {
          if (!cancelled) sink.error(e);
        }
      })();
      return () => {
        cancelled = true;
        ctrl.abort();
      };
    },
  };
}
