import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localHour, skyAt } from '../src/world/sky.js';

test('local hour uses the commit time zone', () => {
  const t = Date.UTC(2026, 10, 20, 7, 30); // 07:30 UTC
  assert.equal(localHour(t, 0), 7.5);
  assert.equal(localHour(t, 660), 18.5); // Sydney summer: 18:30
  assert.equal(localHour(t, -480), 23.5); // Pacific: 23:30 the day before
});

test('sky keyframes and wrap-around', () => {
  assert.equal(skyAt(12 + 4 / 60).name, 'High Noon');
  assert.equal(skyAt(18 + 22 / 60).name, 'Sunset Fire');
  assert.equal(skyAt(2).name, 'Midnight'); // between midnight and dawn
  const late = skyAt(23.9).colors[1];
  const noon = skyAt(12).colors[1];
  assert.ok(late.r + late.g + late.b < noon.r + noon.g + noon.b, 'nights are darker than noon');
});
