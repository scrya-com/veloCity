import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiFamily, aiAvatar } from '../src/protocol/ai.js';

test('AI families are recognised from commit names', () => {
  assert.equal(aiFamily({ name: 'Claude Opus 5.5' }), 'claude');
  assert.equal(aiFamily({ name: 'copilot-swe-agent[bot]' }), 'copilot');
  assert.equal(aiFamily({ name: 'Cursor Agent' }), 'cursor');
  assert.equal(aiFamily({ name: 'chatgpt-codex-connector[bot]' }), 'codex');
  assert.equal(aiFamily({ name: 'gemini-code-assist[bot]' }), 'gemini');
  assert.equal(aiFamily({ name: 'Ada Lovelace' }), null);
  assert.equal(aiFamily({ name: 'dependabot[bot]' }), null);
});

test('AI avatars come from GitHub; people get none', () => {
  assert.equal(aiAvatar('Claude Opus 5.5', 'noreply@anthropic.com'), 'https://avatars.githubusercontent.com/u/81847?s=256');
  assert.equal(aiAvatar('Copilot', '198982749+Copilot@users.noreply.github.com'), 'https://avatars.githubusercontent.com/u/198982749?s=256');
  assert.equal(aiAvatar('Jules', 'some-other@example.com'), 'https://avatars.githubusercontent.com/u/161369871?s=256');
  assert.equal(aiAvatar('Ada', '123+ada@users.noreply.github.com'), null);
});
