import './styles.css';
import { createSource, sourceFromFile } from './protocol/sources/index.js';
import { Player } from './sim/player.js';
import { World } from './world/world.js';
import { CityWorld } from './city/world.js';
import { Hud } from './ui/hud.js';

const params = new URLSearchParams(location.search);
// The city is the default; ?world=lantern (or ?look=bloom|classic) opens the floating-island world.
const lantern = params.get('world') === 'lantern' || ['bloom', 'classic'].includes(params.get('look'));
const world = lantern ? new World(document.getElementById('stage')) : new CityWorld(document.getElementById('stage'));
const player = new Player(world);
const hud = new Hud(document.body, player, world);

let close = null;
function load(source) {
  close?.();
  player.reset();
  hud.setLoading(source.loadingText ?? `Reading ${source.label}…`);
  let first = true;
  close = source.open({
    meta: (m) => player.setMeta(m),
    push: (changes) => {
      player.push(changes);
      if (first) {
        first = false;
        hud.setLoading(null);
      }
    },
    end: () => {
      hud.setLoading(null);
      player.endOfStream();
    },
    error: (e) => hud.showError(e?.message ?? String(e)),
  });
}

try {
  load(createSource(params.get('source') ?? 'ndjson:samples/dir-diffusion.ndjson'));
} catch (e) {
  hud.showError(e.message);
}
// Loading by address keeps the address in the page URL, so a view can be shared or reloaded.
hud.onSource = (spec) => {
  try {
    load(createSource(spec));
    const u = new URL(location.href);
    u.searchParams.set('source', spec);
    history.replaceState(null, '', u);
  } catch (e) {
    hud.showError(e.message);
  }
};
hud.onFile = async (file) => {
  try {
    load(await sourceFromFile(file));
  } catch (e) {
    hud.showError(e.message);
  }
};
if (params.has('speed')) player.setSpeedIndex(Number(params.get('speed')));
if (params.get('sky') === 'night') hud.toggleSky('night');
if (lantern && params.get('look') === 'classic') hud.toggleLook('classic');

// At high playback speeds the travellers hurry so their walks keep up with the history.
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  world.rushFactor = Math.max(1, Math.log2(1 + player.speed.dps));
  player.update(dt);
  world.update(dt);
  hud.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// for console poking and automated screenshots
Object.assign(window, { lanternwork: { world, player, hud, load, createSource } });
