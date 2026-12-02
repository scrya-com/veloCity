import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRecord, parseTime } from '../src/protocol/schema.js';
import { parseGourceLine } from '../src/protocol/sources/gource-log.js';
import { parseNdjsonLine } from '../src/protocol/sources/ndjson.js';
import { RepoTree } from '../src/sim/tree.js';

test('times: ms, seconds and ISO all land in ms', () => {
  assert.equal(parseTime(1700000000000), 1700000000000);
  assert.equal(parseTime(1700000000), 1700000000000);
  assert.equal(parseTime('2024-01-02T00:00:00Z'), Date.UTC(2024, 0, 2));
});

test('change records are normalised', () => {
  const r = normalizeRecord({ kind: 'change', t: 1700000000, op: 'M', path: './src//a.js', actor: 'ann', coActors: [{ id: 'bot', name: 'Bot' }, 'ann'] });
  assert.deepEqual(r, { kind: 'change', t: 1700000000000, op: 'modify', path: 'src/a.js', actor: { id: 'ann', name: 'ann' }, coActors: [{ id: 'bot', name: 'Bot' }] });
});

test('rename without from becomes modify; unknown kinds are ignored', () => {
  assert.equal(normalizeRecord({ t: 1, op: 'rename', path: 'a' }).op, 'modify');
  assert.equal(normalizeRecord({ kind: 'telemetry', t: 1 }), null);
  assert.equal(normalizeRecord({ kind: 'change', t: 'nope', path: 'a' }), null);
});

test('pipe-delimited change log adapter', () => {
  const r = normalizeRecord(parseGourceLine('1700000000|Ann Lee|A|/src/main.c|FF8800'));
  assert.equal(r.op, 'add');
  assert.equal(r.path, 'src/main.c');
  assert.equal(r.color, '#FF8800');
  assert.equal(r.actor.name, 'Ann Lee');
  assert.equal(parseGourceLine('# comment'), null);
});

test('ndjson lines', () => {
  assert.equal(parseNdjsonLine('  '), null);
  assert.deepEqual(parseNdjsonLine('{"a":1}'), { a: 1 });
  assert.equal(parseNdjsonLine('{broken'), null);
});

test('tree applies adds, renames and deletes, pruning empty dirs', () => {
  const t = new RepoTree();
  t.apply({ op: 'add', path: 'a/b/c.js' });
  t.apply({ op: 'add', path: 'a/d.md' });
  assert.equal(t.files.size, 2);
  assert.ok(t.dirs.has('a/b'));
  const r = t.apply({ op: 'rename', from: 'a/b/c.js', path: 'a/e/c.js' });
  assert.equal(r.op, 'rename');
  assert.ok(!t.dirs.has('a/b'), 'empty dir pruned');
  assert.equal(t.apply({ op: 'delete', path: 'missing' }), null);
  t.apply({ op: 'delete', path: 'a/d.md' });
  t.layout();
  assert.equal(t.files.size, 1);
});
