// Offline tests for the C8 brief wiring in lib.mjs buildPrompt /
// buildStoryPrompt (Production Standard §8-C8, §5 Gate 0; Vertex
// Phase 2 Step 0, Nov 10, 2026). Zero network, zero spend: the app
// surface is a stub carrying only what buildPrompt touches.
//
// Run: node --test scripts/library/lib-prompt.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, buildStoryPrompt } from './lib.mjs';

const app = {
  LANDMARK_ANGLES: ['landmark_origin', 'landmark_people'],
  describeAngle: a => `ANGLE(${a})`,
};
const seed = { name: 'Balboa Park', area: 'Balboa Park' };
const coords = { lat: 32.7341, lng: -117.1446 };
const facts = { wikiContext: 'WIKI', osmContext: '', wikidataContext: '', registryContext: '' };
const BRIEF = 'THE 8-TO-1 VOTE. On March 25, 1941, voters approved the freeway right-of-way 8 to 1.';

test('C8: the brief text reaches the prompt verbatim as the assignment directive', () => {
  const p = buildPrompt(app, seed, coords, facts, 'landmark_origin', [], BRIEF);
  assert.ok(p.includes(BRIEF), 'brief must appear verbatim in the prompt');
  assert.ok(p.includes('THIS STORY (the specific assignment'), 'brief must ride as the specific-story directive');
  assert.ok(p.includes('Do not invent dates, names, votes, or figures beyond them.'));
  assert.ok(!p.includes('Tell the best story about what is here now'), 'generic fallback line must not compete with the brief');
});

test('C8: buildPrompt without a brief keeps the legacy generic shape', () => {
  const p = buildPrompt(app, seed, coords, facts, 'landmark_origin', []);
  assert.ok(p.includes('THIS STORY: Tell the best story about what is here now.'));
  assert.ok(p.includes('TELL THE STORY OF: "Balboa Park"'));
});

test('Gate 0: buildStoryPrompt REQUIRES the brief — empty brief throws', () => {
  assert.throws(() => buildStoryPrompt(app, seed, coords, facts, 'landmark_origin', [], ''), /REQUIRED/);
  assert.throws(() => buildStoryPrompt(app, seed, coords, facts, 'landmark_origin', [], '   '), /REQUIRED/);
  assert.throws(() => buildStoryPrompt(app, seed, coords, facts, 'landmark_origin', [], null), /REQUIRED/);
  assert.throws(() => buildStoryPrompt(app, seed, coords, facts, 'landmark_origin', []), /REQUIRED/);
});

test('Gate 0: buildStoryPrompt with a brief delegates to the wired prompt', () => {
  const p = buildStoryPrompt(app, seed, coords, facts, 'landmark_origin', [], BRIEF);
  assert.ok(p.includes(BRIEF));
});
