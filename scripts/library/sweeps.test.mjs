// Offline tests for sweeps.mjs — the Gate 1 scriptable sweeps added
// at Vertex Phase 2 Step 0 (Nov 10, 2026): §Q quote-span sweep,
// P9 spoken-form sweep, I3-T digit load + initial runs.
// Run: node --test scripts/library/sweeps.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractQuoteSpans, quoteSpanSweep, spokenFormSweep, digitLoad, initialRuns } from './sweeps.mjs';

test('quote spans: straight and curly pairs are extracted', () => {
  const spans = extractQuoteSpans('He wrote "please rescue me" in pencil, and the log “kept through the night” survives.');
  assert.equal(spans.length, 2);
  assert.equal(spans[0].span, 'please rescue me');
  assert.equal(spans[1].span, 'kept through the night');
});

test('quote sweep: a span mapping to a brief quotable element passes', () => {
  const r = quoteSpanSweep('The note read: "Can you move the helicopter to the other side, I can land on your runway."', {
    quotable: ['Can you move the helicopter to the other side, I can land on your runway. I can fly one hour more.'],
  });
  assert.equal(r.unmapped.length, 0);
  assert.equal(r.mapped.length, 1);
});

test('quote sweep: an unmapped span flags for FALSE-VERBATIM review', () => {
  const r = quoteSpanSweep('The captain supposedly said "clear the deck at once and damn the paperwork" before acting.', { quotable: [] });
  assert.equal(r.unmapped.length, 1);
  assert.match(r.unmapped[0].span, /clear the deck/);
});

test('quote sweep: term/nickname class passes without a brief element', () => {
  const r = quoteSpanSweep('Locals called it "Fightertown, USA" and the "Kook" watched over the beach.', { quotable: [] });
  assert.equal(r.unmapped.length, 0);
});

test('spoken form: raw route labels flag — the Balboa defect class', () => {
  const hits = spokenFormSweep('It opened in 1948 as the Cabrillo Freeway, carrying US 395 through the canyon, later SR-163, and I-5 beyond.');
  const labels = hits.map(h => h.match);
  assert.ok(labels.includes('US 395'));
  assert.ok(labels.includes('SR-163'));
  assert.ok(labels.includes('I-5'));
});

test('spoken form: speakable forms pass clean', () => {
  const hits = spokenFormSweep('It opened carrying U.S. 395, later State Route 163, meeting Interstate 5 by the P C F tower.');
  assert.equal(hits.length, 0);
});

test('digit load counts digit-bearing tokens', () => {
  const dl = digitLoad('In 1941 the 200-foot road carried 8 lanes past 12 palms, all spelled twenty in prose.');
  assert.equal(dl.count, 4);
});

test('initial runs find consecutive same-word openings', () => {
  const r = initialRuns(['The bay was calm.', 'The fleet slept.', 'The keeper climbed.', 'Dawn came slowly.']);
  assert.equal(r.word, 'the');
  assert.equal(r.run, 3);
  const ok = initialRuns(['The bay was calm.', 'Dawn came slowly.', 'A bell rang once.']);
  assert.ok(ok.run <= 1);
});
