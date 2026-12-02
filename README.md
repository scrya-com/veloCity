# Lanternwork

Source contributions as lantern-bearing travellers crossing a field of rock islands adrift in a dark void.

Directories are floating islands joined by narrow stone bridges, files are crystals glowing in the colour of their
type, and each contributor is a small hooded traveller with a lantern staff who walks to the files they change.
On rock they leave dusty prints; over the void the lantern carries them and they drift, trailing embers.
Co-authors travel together and split the work. Additions grow out of the rock, deletions crack down and leave a dark
pool. The camera is orthographic, looking down at ~35°. There is almost no ambient light: lanterns, embers and
recently touched crystals carry it, the two busiest lanterns cast shadows, and fog, tilt-shift and film grain give
the depth.

The sky follows the commits: each one tints the void with the sky of the time of day it was made, in its author's
time zone — first light, high noon, golden hour, sunset fire, midnight — easing from one to the next (K toggles a
fixed night sky). Palette stops are sampled from the *Sky Gradient Palettes* set shared by @ercankeskinx.

Two looks, toggled with **L** or the *Look* button (`?look=classic` in the URL):

- **Bloom** (default): files are clumps of glowing fungus that grow taller the more their file changes, bloom
  and release spores when touched, wilt when deleted, and sway. Aurora curtains hang in the far void and light
  shafts fall from the sun or moon.
- **Classic**: crystal shards and a plain sky.

The aurora, light shafts and noise are hand-ported to GLSL from the MIT-licensed
[`shaders`](https://github.com/shader-effects-inc/shaders) engine by Shader Effects Inc. (see
`src/world/ported.glsl.js`).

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
by default; names and commit subjects are kept (`--no-messages` drops subjects).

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
L look · K sky · M sound · H hide interface · O open · ? keys

## Layout

```
src/protocol/   schema (normalisation) and source adapters — the swappable layer
src/sim/        repository tree + radial layout, playback clock
src/world/      three.js scene: travellers, crystals, camps, decals, effects, atmosphere, camera, sound
src/ui/         HUD
tools/          git → protocol export (CLI + HTTP helper), static server
```

## Provenance

Written from scratch. It is inspired by the general idea of animated source-history visualisation, but uses no
code, assets or structure from any existing visualiser. The only shared surface is optional read support for a
publicly documented pipe-delimited log format.
