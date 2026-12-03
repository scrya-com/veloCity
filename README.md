# Scrya veloCity

Source history as a city at night, seen from above. (Formerly *Lanternwork*.)

![Scrya veloCity: a repository's history as a night city — buildings rise as files change, contributors drive light trails between them, and an AI tripod materialises the work it helped with](docs/velocity.webp)

*26 seconds of [scrya-com/dir-diffusion](https://github.com/scrya-com/dir-diffusion): the city growing, the whole
city from above, then blackout with the Claude tripod's searchlight.*

**Folders are city blocks.** The repository is laid out as a treemap whose cuts are the streets — avenues between
top-level folders, narrowing to alleys deep inside — so the street plan *is* the folder structure. **Files are
buildings** that gain a floor each time they change, so the busiest code is the skyline; the roof rim is the file
type's colour, and windows light up where work has just happened. Added files rise from their plot, deleted ones
go dark and sink. **Contributors are cars** that drive the real streets to the files they touch, leaving light
trails; co-authors drive in convoy and split the work.

**AI help is a tripod** — a walking machine after H. G. Wells's *The War of the Worlds* (1898), one per assistant
(Claude, Copilot, Codex, Cursor, Gemini, Jules, Devin, …), wearing that assistant's GitHub avatar on its hood. It
strides over the rooftops instead of using the streets and fires a beam that *materialises* the building it is
working on. **T** (or *AI: tripods*) turns them back into cars.

**Big repositories** stay smooth (microsoft/vscode — 22k files, 155k commits — plays at 60 fps): zoom out, or
press **V**, and the city becomes a map, with each top-level folder a coloured territory labelled with its name.
**B** (*Lights*) is blackout: the sky and street lamps go out and you see only what headlamps, the tripods'
searchlights and fresh work light up.

The sky follows the commits: each one tints the city with the sky of the time of day it was made, in its author's
time zone — first light, high noon, golden hour, midnight — so daytime work is sunlit and night work is windows and
lamps (K keeps it night). Palette stops are sampled from the *Sky Gradient Palettes* set shared by @ercankeskinx.

**L** cycles the look: **City** (default), and the earlier floating-island world in two variants — **Bloom**
(glowing fungus that grows with each change, aurora and light shafts) and **Classic** (crystals and a plain sky) —
where contributors are lantern-bearing travellers.

Ported shader work, with thanks: the glass curtain-wall facades (rooms behind the glass) are adapted from
[`glsl-studies`](https://github.com/gokayfem/glsl-studies) by Gökay Aydoğan (MIT, see `src/city/facade.glsl.js`);
the island world's aurora, light shafts and noise from the MIT-licensed
[`shaders`](https://github.com/shader-effects-inc/shaders) engine by Shader Effects Inc. (`src/world/ported.glsl.js`).

```sh
npm install
npm run dev                       # http://localhost:5173 — plays samples/dir-diffusion.ndjson
```

## Load any git repository

Press **O** (or *Open…*) and paste `owner/repo`, an `https://…` URL or `git@host:owner/repo.git`, or open
`http://localhost:5173/?source=owner/repo` directly. The dev server's git helper (`GET /api/git?url=…`,
`tools/git-handler.mjs`) clones it once into `~/.cache/lanternwork/repos` with commits and trees only, refreshes
it on later loads, and streams the history as protocol NDJSON while `git log` runs. Private repositories work
with your own git credentials. Tick *every branch* (or use `git+all:URL`) to include all branches.

A hosted, static copy of the viewer needs that helper running somewhere with a `git` binary, because browsers
cannot speak the git protocol: `npm run build && npm run serve` serves both, and the handler is a plain Node
`(req, res, next)` function that deploys as-is to Cloud Run, Lambda (with a git layer), Fly and similar.

## Export a repository to a file

```sh
node tools/git-to-ndjson.mjs /path/to/repo --all -o public/samples/mine.ndjson
# open http://localhost:5173/?source=ndjson:samples/mine.ndjson
```

Or drop an `.ndjson` export (or a pipe-delimited change log) onto the page. Contributor ids are hashed from emails
by default; names and commit subjects are kept (`--no-messages` drops subjects). AI assistants (and only they)
also get their GitHub avatar URL, worked out from their commit address, for the tripods.

## Sources

| URL | |
|-----|-|
| `?source=owner/repo`, `?source=git:URL` | a git repository, through the helper |
| `?source=ndjson:URL` | protocol NDJSON file |
| `?source=ws://host:port/feed` | live feed |
| `?source=gource:URL` | pipe-delimited custom log (`unix_seconds\|user\|A/M/D\|path`) |
| `?source=demo` | synthetic ten-person project |
| `&speed=N` | start at a fixed speed (0 = 1 hour/s … 7 = 3 months/s) |

The data layer is a small versioned protocol (**[PROTOCOL.md](PROTOCOL.md)**). Replacing the backend means writing
one adapter in `src/protocol/sources/`; the scene and interface never see anything else.

## Controls

Space play/pause · `[` `]` speed · ← → skip · drag to pan · right-drag to turn · wheel to zoom · F follow ·
V city map · T AI tripods · B lights · L look · K sky · M sound · H hide interface · O open · ? keys

## Layout

```
src/protocol/   schema (normalisation), source adapters — the swappable layer — and AI-assistant detection
src/sim/        repository tree + radial layout, playback clock
src/city/       the night city: treemap streets + routing, buildings, facades, cars, tripods, map labels
src/world/      the island world (bloom / classic), plus sky, camera and sound shared with the city
src/ui/         HUD
tools/          git → protocol export (CLI + HTTP helper), static server
```

## Provenance

Written from scratch. It is inspired by the general idea of animated source-history visualisation, but uses no
code, assets or structure from any existing visualiser. The only shared surface is optional read support for a
publicly documented pipe-delimited log format.
