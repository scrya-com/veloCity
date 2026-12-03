# Lanternwork contribution protocol — v1

The visualisation consumes one thing: a stream of **records** describing changes to files over time. Every data
backend (git, a code host's API, a CI event bus, a live editor feed, a replacement for the current exporter) only
has to produce these records. Nothing in `src/world/` or `src/ui/` knows where they came from.

```
 your backend ──► adapter (src/protocol/sources/*.js) ──► normalised records ──► Player ──► World / HUD
```

## Transport

- **NDJSON**: one JSON record per line (UTF-8). Lines starting with `#` or `//` and blank lines are ignored.
  A line may also hold a JSON array of records.
- **WebSocket**: each message holds one record, an array of records, or several NDJSON lines.
  A live stream never ends; playback follows it.
- Records should arrive in time order. Late records are still placed by time, but never before what has
  already played.

## Records

### `meta` (optional, any number, usually first)

```json
{ "v": 1, "kind": "meta", "name": "my-repo", "source": "git", "url": "https://…", "live": false }
```

| field    | type    | meaning                                          |
|----------|---------|--------------------------------------------------|
| `v`      | number  | protocol version (1)                             |
| `name`   | string  | shown as the title                               |
| `source` | string  | free text: `git`, `websocket`, …                 |
| `live`   | boolean | play at real time and wait for more              |

### `change`

```json
{
  "v": 1, "kind": "change",
  "t": 1791837151000,
  "op": "rename", "from": "src/old.py", "path": "src/new.py",
  "actor":    { "id": "ddb025953efe", "name": "Ada", "color": "#e07a5f" },
  "coActors": [{ "id": "cd29c5ac348a", "name": "Claude" }],
  "commit":   { "id": "3596da5913", "message": "Move the loader" }
}
```

| field      | required | type | meaning |
|------------|----------|------|---------|
| `t`        | yes | number or ISO string | when; ms since epoch (numbers below 1e11 are read as seconds) |
| `op`       | no (default `modify`) | `add` `modify` `delete` `rename` | what happened to the file. `A/M/D/R` accepted |
| `path`     | yes | string | `/`-separated path from the repository root |
| `from`     | for `rename` | string | previous path; a rename without it is read as `modify` |
| `actor`    | no | `{id, name, color?, avatar?}` or string | who; `id` is the identity key, `name` is shown; `avatar` an https image URL (the git exporter fills it for AI assistants with their GitHub avatar) |
| `coActors` | no | array of actors (max 4 used) | co-authors; they walk with the actor and split the work |
| `commit`   | no | `{id?, message?}` | groups changes into one visit; message's first line is shown |
| `color`    | no | `#rrggbb` | override the file's colour (otherwise from its extension) |
| `tz`       | no | number | the author's UTC offset in minutes (e.g. `660`); the sky shows the commit's local time of day |

Consecutive changes with the same `commit.id` and actor are one commit. Without a commit id, changes with the same
`t` and actor are grouped.

### Forward compatibility

Unknown `kind`s and unknown fields are ignored, so producers can add data (`kind: "review"`, `kind: "build"`,
line counts, …) before the viewer uses it.

## Writing a new adapter

```js
// src/protocol/sources/my-backend.js
import { normalizeRecord } from '../schema.js';
export function myBackendSource({ url }) {
  return {
    label: url,
    open(sink) {
      // sink.meta(record) · sink.push(records[]) · sink.end() · sink.error(err)
      // records must go through normalizeRecord()
      return () => { /* stop */ };
    },
  };
}
```

Register it in `src/protocol/sources/index.js` with `registerSource('mine', (arg) => myBackendSource({ url: arg }))`
and open it with `?source=mine:ARG`.

## Included adapters

| scheme | adapter | notes |
|--------|---------|-------|
| `ndjson:URL` | `ndjson.js` | this protocol |
| `ws://…`, `wss://…` | `websocket.js` | live, reconnects with back-off |
| `gource:URL` | `gource-log.js` | interop with the public pipe-delimited custom log format `unix_seconds\|user\|A/M/D\|path[\|RRGGBB]` |
| `demo[:seed]` | `demo.js` | synthetic multi-contributor history |

Files dropped on the page are sniffed: JSON goes to NDJSON, `digits|…` lines go to the pipe-delimited adapter.
