// Live feed: a WebSocket server sends protocol records, one JSON record (or array of records) per message, or
// several NDJSON lines per message. The stream never "ends"; playback follows it in near real time.

import { normalizeRecord } from '../schema.js';

export function websocketSource({ url, label }) {
  return {
    label: label ?? url,
    open(sink) {
      let ws;
      let closed = false;
      let retry = 0;
      sink.meta({ kind: 'meta', name: url, source: 'websocket', live: true });

      const handle = (raw, out) => {
        const rec = normalizeRecord(raw);
        if (!rec) return;
        if (rec.kind === 'meta') sink.meta({ ...rec, live: true });
        else out.push(rec);
      };

      const connect = () => {
        ws = new WebSocket(url);
        ws.onopen = () => {
          retry = 0;
        };
        ws.onmessage = (ev) => {
          if (typeof ev.data !== 'string') return;
          const out = [];
          for (const line of ev.data.split('\n')) {
            const s = line.trim();
            if (!s) continue;
            let parsed;
            try {
              parsed = JSON.parse(s);
            } catch {
              continue;
            }
            if (Array.isArray(parsed)) parsed.forEach((r) => handle(r, out));
            else handle(parsed, out);
          }
          if (out.length) sink.push(out);
        };
        ws.onclose = () => {
          if (!closed) setTimeout(connect, Math.min(10000, 500 * 2 ** retry++));
        };
        ws.onerror = () => {};
      };
      connect();
      return () => {
        closed = true;
        ws?.close();
      };
    },
  };
}
