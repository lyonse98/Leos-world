// Scenario suite for the fresh shell: spec §10's trace set (T8a–c,
// T9a–d), the opening order, queue/freshness rules, the filler lane,
// Q&A serialization (240 cycles + failsafe), the failure storm, and
// player-level settle-once discipline. Expectations come from the
// spec's rules, not from any prior implementation.

import {
  FakeAudio,
  FakeClock,
  makeWorld,
  makeCandidate,
  check,
  suite,
  resetLocalStorage,
} from './harness.mjs';

const UTC = { lat: 32.853, lng: -117.18 };
const BALBOA = { lat: 32.734, lng: -117.144 };

const DUR = {
  greeting: 4600,
  opener: 10000,
  library: 15000,
  synth: 12000,
  bridge: 3000,
  filler: 20000,
  stall: 3000,
  'sample-prime': 200,
};

function clsOf(src) {
  if (src === null || src === undefined) return 'none';
  if (src.includes('openers/intros/')) return 'greeting';
  if (src.includes('stall-phrases/')) return 'stall';
  if (src.includes('fillers/bridges/')) return 'bridge';
  if (src.includes('fillers/audio/')) return 'filler';
  if (src.includes('library/')) return 'library';
  if (src.includes('openers/')) return 'opener';
  if (src.startsWith('blob:')) return 'synth';
  return 'other';
}

/** Policy where everything plays, with per-class durations. */
function okPolicy(dur = {}) {
  return ({ cls }) => ({ action: 'ok', durationMs: dur[cls] ?? DUR[cls] ?? 5000 });
}

/** Compress a tour's sounding history into kind runs via view polling. */
function watchKinds(world, tour) {
  const runs = [];
  let last = undefined;
  world.clock.setInterval(() => {
    const k = tour.view().nowPlaying?.kind ?? null;
    if (k !== last) {
      runs.push({ at: world.clock.now(), kind: k });
      last = k;
    }
  }, 200);
  return runs;
}
const kindSeq = runs => runs.filter(r => r.kind !== null).map(r => r.kind);

/** Poll the tour view and record the sequence of distinct story labels that sound (nowPlaying), in order. */
function watchLabels(world, tour) {
  const labels = [];
  let last = undefined;
  world.clock.setInterval(() => {
    const np = tour.view().nowPlaying;
    const label = np && np.kind === 'story' ? np.label : null;
    if (label !== last) {
      if (label !== null) labels.push(label);
      last = label;
    }
  }, 200);
  return labels;
}

/**
 * §8's terminal events carry no subject (story_playback is
 * {sounded, completed, sounded_ms}; story_dropped is {reason}).
 * Pairing a terminal to its story is by commitment order: the Nth
 * story_played's terminal is the Nth terminal event — valid in the
 * scenarios below, where settle order follows commitment order for
 * the stories under check (a dropped story simply has no playback).
 */
const playbackFor = (world, subject) => {
  const played = world.eventsOf('story_played').map(e => e.payload.subject);
  const idx = played.indexOf(subject);
  if (idx < 0) return undefined;
  return world.eventsOf('story_playback')[idx];
};

async function startAt(world, audio, pos, speed = 8, heading = 180) {
  const tour = world.makeTour(audio);
  tour.onPosition({ ...pos, speedMps: speed, headingDeg: heading });
  tour.start(false);
  return tour;
}

async function healthyOpening(world, audio, pos = UTC, speed = 8) {
  const tour = await startAt(world, audio, pos, speed);
  const runs = watchKinds(world, tour);
  await world.clock.advance(40_000); // greeting + opener + welcome
  return { tour, runs };
}

export async function runScenarios(Tour, extras) {
  const { CORRIDOR_SEGMENTS, CORRIDOR_BUFFER_M, matchCorridor, matchCorridorCandidates, corridorForwardBearingDeg, headingDeltaDeg, microHello, OPENING_WELCOME_GUARD_MS, JUNCTION_KEY_SHAPE, isJunctionKey, WELCOME_REACH_CEILING_M, FILLER_CAP_S, fillerSoundedSec, shelfNeighborhoodNear, parentShelfNeighborhoodNear, resolveFillerRegion, accessGate, ambience, intro, routeInterItemGapMs, profile, profileRank, profileUi, riderPresets, routeManifest, facts, partners, freshness, currentEvents, eventsFeed, EVENT_FEEDS, suggestions, proposals, routeMode, placeMemory, liveSpend, composeRoutePlan, tellingTags, storyShapeFor, STORY_SHAPE, hashString, duo, duoPersona, audioFinish, historyReset, backend, geoFence, lookup, lookupQaLog, deviceHeading, taleLockout, placesHours, lookupHistory, shareCard, onThisDay, dateFor, datesFor, STORY_DATES, DAY_BANK, dayBankOn, imagability, housePortal, savedRoutes, routeEpisode, gemini } = extras;

  // ---------------------------------------------------------- S-01 healthy start
  suite('S-01 healthy start / opener order');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    const runs = watchKinds(world, tour);
    check('first media action is the greeting clip', audio.log[0]?.cls === 'greeting', JSON.stringify(audio.log[0]));
    check('first sound is synchronous with the tap (t=0)', audio.log[0]?.at === 0, `at=${audio.log[0]?.at}`);
    await world.clock.advance(20_000);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const seq = kindSeq(runs);
    check('order: greeting → opener → welcome(story)', seq[0] === 'greeting' && seq[1] === 'opener' && seq[2] === 'story', seq.join(','));
    check('landmark story follows', seq[3] === 'story', seq.join(','));
    const ss = world.eventsOf('session_start');
    check('session_start emitted once', ss.length === 1);
    check("session_start carries variant 'fresh'", ss[0]?.payload.variant === 'fresh', JSON.stringify(ss[0]?.payload));
    const os = world.eventsOf('opener_spoken');
    check('opener_spoken {attempts:1, sounded:true}', os.length === 1 && os[0].payload.attempts === 1 && os[0].payload.sounded === true, JSON.stringify(os[0]?.payload));
    const ul = world.eventsOf('unlock_latched');
    check('unlock_latched once, source=prime (tap carrier)', ul.length === 1 && ul[0].payload.source === 'prime', JSON.stringify(ul.map(e => e.payload)));
    const pa = world.eventsOf('prime_attempt');
    check('prime_attempt resolved at the tap', pa.length >= 1 && pa[0].payload.result === 'resolved' && pa[0].payload.source === 'prime', JSON.stringify(pa.map(e => e.payload)));
    const sp = world.eventsOf('story_played').map(e => e.payload.subject);
    check('welcome story_played', sp.some(s => typeof s === 'string' && s.startsWith('welcome:')), sp.join(','));
    check('library story_played', sp.includes('balboa park'), sp.join(','));
    check('zero story drops on the healthy path', world.eventsOf('story_dropped').length === 0);
    tour.endTour();
  }

  // ---------------------------------------------------------- S-02 / T8a delayed prime
  suite('S-02 T8a delayed prime holds stories');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
    });
    let greetingCalls = 0;
    const audio = new FakeAudio(world.clock, ({ cls }) => {
      if (cls === 'greeting' && greetingCalls++ === 0) {
        return { action: 'delay', delayMs: 20_000, durationMs: DUR.greeting };
      }
      return { action: 'ok', durationMs: DUR[cls] ?? 5000 };
    });
    const tour = await startAt(world, audio, UTC);
    await world.clock.advance(2_000);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(17_000);
    check('no story attempted while the prime is pending', audio.plays('library').length === 0 && audio.plays('synth').length === 0, JSON.stringify(audio.log.map(l => l.cls)));
    check('no story dropped while held', world.eventsOf('story_dropped').length === 0);
    await world.clock.advance(50_000);
    const firstLibrary = audio.plays('library')[0];
    check('story sounds only after the latch (t>24.6s)', firstLibrary && firstLibrary.at > 24_600, `at=${firstLibrary?.at}`);
    check('still zero drops after recovery', world.eventsOf('story_dropped').length === 0);
    check('unlock_latched fired once', world.eventsOf('unlock_latched').length === 1);
    tour.endTour();
  }

  // ---------------------------------------------------------- S-03 / T8b gate expiry + F3 proof
  suite('S-03 T8b dead prime, gate, filler proof flush');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [],
      fillers: ['San Diego Weather Patterns', 'The Kumeyaay Homeland', 'Harbor Seals of La Jolla'],
    });
    const audio = new FakeAudio(world.clock, ({ cls }) => {
      // The platform lock presents as a play() that never settles —
      // until some other sound has played, after which the element
      // behaves (the field failure was a lock, not a broken clip).
      if (cls === 'greeting' && !audio.log.some(l => l.action === 'ok')) {
        return { action: 'hang' };
      }
      if (cls === 'sample-prime') return { action: 'reject' };
      return { action: 'ok', durationMs: DUR[cls] ?? 5000 };
    });
    const tour = await startAt(world, audio, BALBOA);
    const runs = watchKinds(world, tour);
    await world.clock.advance(50_000);
    const pa = world.eventsOf('prime_attempt');
    check('watchdog fails the hung carrier; fallback prime attempted', pa.length === 2 && pa.every(p => p.payload.result === 'rejected'), JSON.stringify(pa.map(p => p.payload)));
    await world.clock.advance(140_000); // past the 180 s gate, into proof silence
    check('opening stands down to failed', tour.view().opening === 'failed', tour.view().opening);
    await world.clock.advance(30_000);
    const seq = kindSeq(runs);
    const bridgeIdx = seq.indexOf('bridge');
    const fillerIdx = seq.indexOf('filler');
    const greetIdx = seq.indexOf('greeting', 1); // second greeting run = the flush
    check('F3 proof pair attempted (bridge → filler)', bridgeIdx >= 0 && fillerIdx === bridgeIdx + 1, seq.join(','));
    check('unlock earned by the proof', world.eventsOf('unlock_latched').length === 1, JSON.stringify(world.eventsOf('unlock_latched').map(e => e.payload)));
    check('debt flushes GREETING first after the proof', greetIdx > fillerIdx, seq.join(','));
    check('no debt item was dropped mid-tour', world.eventsOf('story_dropped').length === 0);
    tour.endTour();
  }

  // ---------------------------------------------------------- S-04 / T8c never unlocks
  suite('S-04 T8c never unlocks');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
    });
    const audio = new FakeAudio(world.clock, () => ({ action: 'reject' }));
    const tour = await startAt(world, audio, UTC);
    for (let i = 0; i < 10; i++) {
      await world.clock.advance(60_000);
      tour.onPosition({ lat: UTC.lat + 0.003 * (i + 1), lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    }
    tour.noteGesture();
    await world.clock.advance(5_000);
    check('zero story attempts in 10 locked minutes', audio.plays('library').length === 0 && audio.plays('synth').length === 0, JSON.stringify(audio.log.map(l => l.cls)));
    check('zero story drops while locked', world.eventsOf('story_dropped').length === 0);
    check('banner is due (blocked)', tour.view().banner === 'blocked', tour.view().banner ?? 'null');
    tour.endTour();
    await world.clock.advance(1_000);
    const os = world.eventsOf('opener_spoken');
    check('greeting debt settles exactly once, at tour end', os.length === 1 && os[0].payload.sounded === false, JSON.stringify(os.map(o => o.payload)));
  }

  // ---------------------------------------------------------- S-05 / T9b gesture re-prime order
  suite('S-05 T9b gesture retries the greeting first');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], library: [] });
    let greetingCalls = 0;
    const audio = new FakeAudio(world.clock, ({ cls }) => {
      if (cls === 'greeting' && greetingCalls++ === 0) return { action: 'reject' };
      if (cls === 'sample-prime') return { action: 'reject' };
      return { action: 'ok', durationMs: DUR[cls] ?? 5000 };
    });
    const tour = await startAt(world, audio, UTC);
    await world.clock.advance(3_000);
    check('banner due after both carriers fail', tour.view().banner === 'blocked');
    const before = audio.log.length;
    tour.noteGesture();
    await world.clock.advance(500);
    const retry = audio.log[before];
    check('gesture re-attempts the GREETING clip first', retry?.cls === 'greeting', JSON.stringify(audio.log.map(l => l.cls)));
    await world.clock.advance(30_000);
    const ul = world.eventsOf('unlock_latched');
    check('unlock_latched source=gesture-retry', ul.length === 1 && ul[0].payload.source === 'gesture-retry', JSON.stringify(ul.map(e => e.payload)));
    tour.endTour();
  }

  // ---------------------------------------------------------- S-06 / T9c latch loss + probe
  suite('S-06 T9c latch loss, probe-only recovery');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park'), makeCandidate('Beta Museum')],
      library: ['Alpha Park', 'Beta Museum'],
    });
    let phase = 'healthy';
    const audio = new FakeAudio(world.clock, ({ cls }) => {
      if (phase === 'burst' && cls === 'library') return { action: 'reject' };
      if (phase === 'burst' && cls === 'sample-prime') return { action: 'reject' };
      return { action: 'ok', durationMs: cls === 'library' ? 40_000 : DUR[cls] ?? 5000 };
    });
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(2_000); // Alpha (40 s) playing; Beta slotted behind it
    phase = 'burst';
    tour.onPosition({ lat: UTC.lat + 0.006, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(30_000);
    check('latch lost after a blocked burst', tour.view().latch === 'lost', tour.view().latch);
    check('unlock_lost emitted once', world.eventsOf('unlock_lost').length === 1);
    const logAtLoss = audio.log.length;
    await world.clock.advance(19_000);
    const during = audio.log.slice(logAtLoss);
    check('during the hold only prime probes attempt', during.every(l => l.cls === 'sample-prime'), JSON.stringify(during.map(l => l.cls)));
    phase = 'healthy'; // probes now succeed
    await world.clock.advance(25_000);
    check('latch restored by a probe', tour.view().latch === 'earned', tour.view().latch);
    await world.clock.advance(50_000);
    const betaRec = playbackFor(world, 'beta museum');
    check('the held story eventually sounds (never burned)', betaRec?.payload.sounded === true, JSON.stringify(world.eventsOf('story_playback').map(e => e.payload)));
    tour.endTour();
  }

  // ---------------------------------------------------------- S-07 Tier-1 position 2 + answer barrier
  suite('S-07 Tier-1 never cuts; answer is a barrier');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: ['Alpha Park', 'Museum of Us'],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 20_000 }));
    const { tour, runs } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(2_000); // Alpha now playing (20 s)
    world.candidates = [makeCandidate('Museum of Us', { tier1: true })];
    tour.onPosition({ lat: UTC.lat + 0.006, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(30_000);
    const played = world.eventsOf('story_played').map(e => e.payload.subject);
    const alphaIdx = played.indexOf('alpha park');
    const tierIdx = played.indexOf('museum of us');
    check('Tier-1 plays immediately after the current story', alphaIdx >= 0 && tierIdx === alphaIdx + 1, played.join(','));
    const alphaRec = playbackFor(world, 'alpha park');
    check('the current story was never cut (completed)', alphaRec?.payload.completed === true, JSON.stringify(alphaRec?.payload));

    // Answer barrier: Tier-1 offered during a Q&A cycle waits for the answer.
    world.candidates = [makeCandidate('Alpha Park')];
    check('question accepted', tour.submitQuestion('What is this place?') === true);
    check('second question refused while locked (A2)', tour.submitQuestion('And this?') === false);
    await world.clock.advance(2_000); // answer generating → promised
    world.candidates = [makeCandidate('Museum of Us', { tier1: true, lat: UTC.lat + 0.009, lng: UTC.lng })];
    tour.onPosition({ lat: UTC.lat + 0.009, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(40_000);
    const seq = kindSeq(runs);
    const answerIdx = seq.lastIndexOf('answer');
    check('answer sounds before the waiting Tier-1', answerIdx >= 0, seq.join(','));
    const releases = world.eventsOf('question_lock_released');
    check('lock released by story resumption', releases.length === 1 && releases[0].payload.reason === 'story-resumed', JSON.stringify(releases.map(r => r.payload)));
    tour.endTour();
  }

  // ---------------------------------------------------------- S-08 displacement rules
  suite('S-08 displacement (Q6/Q7)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: [
        'Alpha Park',
        { name: 'Willow Site', lat: UTC.lat + 0.006, lng: UTC.lng },
        { name: 'Fresh Plaza', lat: UTC.lat + 0.0095, lng: UTC.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 25_000 }));
    const { tour } = await healthyOpening(world, audio);
    const soundedLabels = watchLabels(world, tour);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(2_000); // Alpha playing
    world.candidates = [makeCandidate('Willow Site', { distanceM: 400 })];
    tour.onPosition({ lat: UTC.lat + 0.006, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(1_000); // Willow slotted
    world.candidates = [makeCandidate('Fresh Plaza', { distanceM: 100 })];
    tour.onPosition({ lat: UTC.lat + 0.009, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(2_000);
    const drops = world.eventsOf('story_dropped');
    check('fresher story displaces the waiter', drops.some(d => d.payload.reason === 'displaced-fresher'), JSON.stringify(drops.map(d => d.payload)));
    await world.clock.advance(40_000);
    // "Plays next" is sounding order, not commitment order: the
    // displaced waiter was committed (story_played) but never
    // sounded, so the label watch is the truthful sequence.
    check(
      'the fresher story plays next',
      soundedLabels[soundedLabels.indexOf('Alpha Park') + 1] === 'Fresh Plaza',
      soundedLabels.join(','),
    );
    tour.endTour();
  }

  // ---------------------------------------------------------- S-09 freshness (Q9) + corridor overshoot (Q11)
  suite('S-09 freshness drops');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: ['Alpha Park'],
      // A long text: duration ~100 s+, so the age gate cannot trip
      // first — the distance/behind judge is the one under test.
      genStoryBehavior: () => 'A very long story about a distant ruin, told slowly and in full. '.repeat(24),
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 30_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    const soundedLabels = watchLabels(world, tour);
    // Alpha (30 s) is playing now. Serve the Ruins story into the slot.
    world.candidates = [makeCandidate('Distant Ruins', { lat: UTC.lat, lng: UTC.lng })];
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(2_000); // live story generated + slotted
    // Teleport 3 km north, still heading north: the anchor is astern and out of reach.
    tour.onPosition({ lat: UTC.lat + 0.033, lng: UTC.lng, speedMps: 8, headingDeg: 0 });
    await world.clock.advance(45_000);
    const drops = world.eventsOf('story_dropped');
    check('stale story dropped at dequeue (behind)', drops.some(d => d.payload.reason === 'stale-behind'), JSON.stringify(drops.map(d => d.payload)));
    check('stale story never sounded', !soundedLabels.includes('Distant Ruins'), soundedLabels.join(','));
    tour.endTour();
  }
  {
    resetLocalStorage();
    // Pick a substantial, non-degenerate segment (some through
    // segments loop back on themselves). Overlapping segments share
    // pavement — bank whichever segment the matcher itself returns.
    const segLen = s =>
      s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + Math.hypot((p.lat - s.polyline[i - 1].lat) * 111_320, (p.lng - s.polyline[i - 1].lng) * 88_000)), 0);
    // Segment pinned by id Nov 25, 2026 (bank extension) — see fpPickSeg's note: the longest-segment selectors all resolved to this SR-125 piece before the extension.
    const picked = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-125-nb-san-miguel-road-sweetwater-crossing') ?? CORRIDOR_SEGMENTS.filter(s => segLen(s) > 4000).reduce((a, b) => (segLen(a) > segLen(b) ? a : b));
    const start = picked.polyline[0];
    const second = picked.polyline[1];
    const pickedHeading = ((Math.atan2(second.lng - start.lng, second.lat - start.lat) * 180) / Math.PI + 360) % 360;
    const seg = matchCorridor({ lat: start.lat, lng: start.lng, heading: pickedHeading })?.segment ?? picked;
    const end = seg.polyline[seg.polyline.length - 1];
    const prev = seg.polyline[seg.polyline.length - 2];
    const heading = ((Math.atan2(second.lng - start.lng, second.lat - start.lat) * 180) / Math.PI + 360) % 360;
    // 700 m beyond the end, along the segment's own direction.
    const dLat = end.lat - prev.lat;
    const dLng = end.lng - prev.lng;
    const dLen = Math.hypot(dLat * 111_320, dLng * 88_000) || 1;
    const beyond = {
      lat: end.lat + ((dLat * 111_320) / dLen) * (700 / 111_320),
      lng: end.lng + ((dLng * 88_000) / dLen) * (700 / 88_000),
    };
    const world = makeWorld(Tour, {
      candidates: [],
      library: [seg.displayName],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 30_000 }));
    const tour = world.makeTour(audio);
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    tour.start(false);
    await world.clock.advance(20_000); // greeting + opener done; welcome (30 s) playing
    // A GPS tick on the segment while the WELCOME plays: the
    // corridor story slots behind it.
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    await world.clock.advance(2_000);
    // Jump beyond the segment end while the WELCOME still plays.
    tour.onPosition({ lat: beyond.lat, lng: beyond.lng, speedMps: 27, headingDeg: heading });
    await world.clock.advance(60_000);
    const drops = world.eventsOf('story_dropped');
    check('corridor story dropped stale_highway on overshoot', drops.some(d => d.payload.reason === 'stale_highway'), JSON.stringify(drops.map(d => d.payload)));
    tour.endTour();
  }

  // ---------------------------------------------------------- CF-1 corridor anchor (fix 1, Nov 14, 2026)
  // The 'fresher' displacement test measures a newcomer from its
  // anchor. A corridor item used to anchor at its segment's ENTRY:
  // mid-segment that reads 1–3 km stale, so a corridor story the
  // driver is physically ON lost to nearly any nearby waiter (the
  // I-8 / SR-163 shutout's mechanism #3). The item now anchors at
  // the driver's nearest point on the segment. This fixture holds
  // every other fresher input fixed — the waiter is ~500 m away
  // and was minted seconds before the corridor item, so the
  // recency clause cannot decide it — and shows the SAME fixture
  // flipping on the anchor alone: the entry-anchor arithmetic
  // provably fails the test the shipped behaviour passes.
  suite('CF-1 corridor anchor: mid-segment fresher displacement');
  {
    resetLocalStorage();
    const MPD_LAT = 111_320;
    const mpdLng = lat => MPD_LAT * Math.cos((lat * Math.PI) / 180);
    const distM = (a, b) => Math.hypot((b.lat - a.lat) * MPD_LAT, (b.lng - a.lng) * mpdLng(a.lat));
    const segLen = s => s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + distM(p, s.polyline[i - 1])), 0);
    const seg = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-125-nb-san-miguel-road-sweetwater-crossing') ?? CORRIDOR_SEGMENTS.filter(s => segLen(s) > 4000).reduce((a, b) => (segLen(a) > segLen(b) ? a : b));
    // The point at ~50% along-track, with its leg's bearing.
    const alongPoint = (s, frac) => {
      const total = segLen(s);
      let acc = 0;
      for (let i = 1; i < s.polyline.length; i++) {
        const a = s.polyline[i - 1];
        const b = s.polyline[i];
        const leg = distM(b, a);
        if (acc + leg >= total * frac) {
          const t = (total * frac - acc) / leg;
          return {
            lat: a.lat + (b.lat - a.lat) * t,
            lng: a.lng + (b.lng - a.lng) * t,
            heading: ((Math.atan2((b.lng - a.lng) * mpdLng(a.lat), (b.lat - a.lat) * MPD_LAT) * 180) / Math.PI + 360) % 360,
          };
        }
        acc += leg;
      }
      const last = s.polyline[s.polyline.length - 1];
      return { lat: last.lat, lng: last.lng, heading: 180 };
    };
    const mid = alongPoint(seg, 0.5);
    // The waiter: a shelf story anchored 500 m east of the mid point.
    const waiterPos = { lat: mid.lat, lng: mid.lng + 500 / mpdLng(mid.lat) };
    const dnOld = distM(mid, seg.polyline[0]);
    const dw = distM(mid, waiterPos);
    check('fixture: the entry anchor loses the fresher distance test', dnOld + 150 >= dw, `dnOld=${Math.round(dnOld)} dw=${Math.round(dw)}`);
    check('fixture: a nearest-point anchor (~0 m) wins it', 150 < dw, `dw=${Math.round(dw)}`);

    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: seg.polyline[0].lat, lng: seg.polyline[0].lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: seg.polyline[0].lat, lng: seg.polyline[0].lng },
        seg.displayName,
        { name: 'Waiter Place', lat: waiterPos.lat, lng: waiterPos.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000 }));
    const tour = await startAt(world, audio, seg.polyline[0], 8, mid.heading);
    const soundedLabels = watchLabels(world, tour);
    await world.clock.advance(40_000); // greeting + opener + welcome; Alpha playing (90 s)
    // Slot the waiter behind Alpha: the driver waits at the
    // waiter's own anchor, 500 m off the segment — outside the
    // corridor buffer, so no corridor trigger fires while it mints.
    world.candidates = [makeCandidate('Waiter Place', { lat: waiterPos.lat, lng: waiterPos.lng, distanceM: 60 })];
    tour.onPosition({ lat: waiterPos.lat, lng: waiterPos.lng, speedMps: 8, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    const committed1 = world.eventsOf('story_played').map(e => e.payload.subject);
    check('waiter slotted behind the playing story', committed1.includes('waiter place'), committed1.join(','));
    // Step onto the segment at its midpoint at freeway speed: the
    // corridor trigger fires and the offer meets the waiter.
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    const drops = world.eventsOf('story_dropped');
    // Nov 15, 2026 (speed-regime priority): at 27 m/s this
    // offer is priority-class, so the displacement now files
    // as displaced-priority — the anchor arithmetic above is
    // still the fixture's math. (Nov 20, 2026: the regime is
    // keyed to the road now, so FP-6b no longer re-proves a
    // below-the-line fresher path for corridor offers — on
    // the segment there isn't one; the fresher law's pins
    // live in the ordinary lane, FP-3.)
    check('corridor item displaces the waiter (displaced-priority at speed)', drops.some(d => d.payload.reason === 'displaced-priority'), JSON.stringify(drops.map(d => d.payload)));
    const committed2 = world.eventsOf('story_played');
    const corridorCommit = committed2.find(e => e.payload.subject === `corridor:${seg.id}`);
    check('corridor story committed', Boolean(corridorCommit), committed2.map(e => e.payload.subject).join(','));
    const waiterCommit = committed2.find(e => e.payload.subject === 'waiter place');
    check(
      'recency could not have decided it (mints <30 s apart)',
      Boolean(waiterCommit && corridorCommit) && corridorCommit.at - waiterCommit.at < 30_000,
      `gap=${corridorCommit && waiterCommit ? corridorCommit.at - waiterCommit.at : 'n/a'}`,
    );
    await world.clock.advance(120_000); // Alpha ends; the corridor story sounds
    check('corridor story sounds after the playing story', soundedLabels.includes(seg.displayName), soundedLabels.join(','));
    check('displaced waiter never sounded', !soundedLabels.includes('Waiter Place'), soundedLabels.join(','));
    tour.endTour();
  }

  // ---------------------------------------------------------- CM-1 corridor multiplicity rotation (Nov 25, 2026)
  // A segment holding TWO distinct full tellings (angles
  // 'corridor' + 'corridor-2' under the one place_key) must
  // ROTATE across days, keyed by the cross-day ledger's
  // verbatim story texts: fresh ledger → the base telling;
  // base heard → the second telling; both heard → the base
  // again (a repeat beats silence — the single-telling shelf's
  // standing behavior). Before this build the lane took
  // .find() — the first row, every drive, forever — and a
  // second telling could never serve. The played audio src
  // (library/<segment>/corridor.wav vs corridor-2.wav) is the
  // observable that tells the tellings apart.
  suite('CM-1 corridor multiplicity: same-segment tellings rotate by heard text');
  {
    const MPD_LAT = 111_320;
    const mpdLng = lat => MPD_LAT * Math.cos((lat * Math.PI) / 180);
    const distM = (a, b) => Math.hypot((b.lat - a.lat) * MPD_LAT, (b.lng - a.lng) * mpdLng(a.lat));
    const segLen = s => s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + distM(p, s.polyline[i - 1])), 0);
    const seg = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-125-nb-san-miguel-road-sweetwater-crossing') ?? CORRIDOR_SEGMENTS.filter(s => segLen(s) > 4000).reduce((a, b) => (segLen(a) > segLen(b) ? a : b));
    const alongPoint = (s, frac) => {
      const total = segLen(s);
      let acc = 0;
      for (let i = 1; i < s.polyline.length; i++) {
        const a = s.polyline[i - 1];
        const b = s.polyline[i];
        const leg = distM(b, a);
        if (acc + leg >= total * frac) {
          const t = (total * frac - acc) / leg;
          return {
            lat: a.lat + (b.lat - a.lat) * t,
            lng: a.lng + (b.lng - a.lng) * t,
            heading: ((Math.atan2((b.lng - a.lng) * mpdLng(a.lat), (b.lat - a.lat) * MPD_LAT) * 180) / Math.PI + 360) % 360,
          };
        }
        acc += leg;
      }
      const last = s.polyline[s.polyline.length - 1];
      return { lat: last.lat, lng: last.lng, heading: 180 };
    };
    const mid = alongPoint(seg, 0.5);
    const textOf = angle => `The library story of ${seg.displayName} (${angle}). `.repeat(40);
    const runDrive = async heardTexts => {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Alpha Park', { lat: seg.polyline[0].lat, lng: seg.polyline[0].lng, distanceM: 100 })],
        library: [
          { name: 'Alpha Park', lat: seg.polyline[0].lat, lng: seg.polyline[0].lng },
          { name: seg.displayName, angles: ['corridor', 'corridor-2'] },
        ],
      });
      world.seams.fetchHeardStoryTexts = async () => heardTexts;
      const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000 }));
      const tour = await startAt(world, audio, seg.polyline[0], 8, mid.heading);
      const soundedLabels = watchLabels(world, tour);
      await world.clock.advance(40_000); // greeting + opener + welcome; Alpha playing
      tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
      await world.clock.advance(150_000); // Alpha ends; the corridor telling sounds
      const segSrcs = audio.log
        .filter(e => e.src && e.src.includes('library/') && e.src.includes('/corridor'))
        .map(e => e.src);
      tour.endTour();
      return { soundedLabels, segSrcs };
    };
    const fresh = await runDrive([]);
    check('fresh ledger: the corridor story sounds', fresh.soundedLabels.includes(seg.displayName), fresh.soundedLabels.join(','));
    check(
      'fresh ledger: the BASE telling serves (corridor.wav, not corridor-2.wav)',
      fresh.segSrcs.some(s => s.endsWith('/corridor.wav')) && !fresh.segSrcs.some(s => s.endsWith('/corridor-2.wav')),
      fresh.segSrcs.join(','),
    );
    const baseHeard = await runDrive([textOf('corridor')]);
    check(
      'base heard: rotation deals the SECOND telling (corridor-2.wav)',
      baseHeard.segSrcs.some(s => s.endsWith('/corridor-2.wav')) && !baseHeard.segSrcs.some(s => s.endsWith('/corridor.wav')),
      baseHeard.segSrcs.join(','),
    );
    const bothHeard = await runDrive([textOf('corridor'), textOf('corridor-2')]);
    check(
      'both heard: the base telling serves again (repeat beats silence)',
      bothHeard.segSrcs.some(s => s.endsWith('/corridor.wav')) && !bothHeard.segSrcs.some(s => s.endsWith('/corridor-2.wav')),
      bothHeard.segSrcs.join(','),
    );
  }

  // ---------------------------------------------------------- SR-1 offset seating rule (Nov 25, 2026)
  // The corridor arm's step-zero fixture, promoted from its
  // modelled form (corridor-arm-2026-11-25/step-zero-fixture.mjs)
  // to the REAL Tour over the REAL 410-segment bank: the I-5 SB
  // La Jolla → Old Town chain, whose four parents each carry a
  // banked offset twin. The seating rule (candidate fall-through
  // + covered-ground suppression + entry recency) must seat ONE
  // telling per stretch: a through-driver hears the pure parent
  // chain; a mid-stretch joiner hears the Pacific Beach → Old
  // Town offset (framed from his join), the Mission Bay → Old
  // Town parent stands down as covered, and the chain resumes.
  // Zero same-ground overlaps in both drives (spans measured on
  // the trace, the audit fixture's own measure). The joiner
  // drive also clears listening history mid-drive (after the
  // offset's span is covered): the covered set is per-tour
  // state, so the stand-down must survive the clear.
  suite('SR-1 offset seating: one telling per stretch, framed from the entry');
  {
    const R_EARTH = 6371000;
    const havM = (a, b) => {
      const dLa = ((b.lat - a.lat) * Math.PI) / 180;
      const dLo = ((b.lng - a.lng) * Math.PI) / 180;
      const h = Math.sin(dLa / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLo / 2) ** 2;
      return 2 * R_EARTH * Math.asin(Math.sqrt(h));
    };
    const bearingOf = (a, b) => (Math.atan2((b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180 / Math.PI + 360) % 360;
    const byId = new Map(CORRIDOR_SEGMENTS.map(s => [s.id, s]));
    const chainIds = [
      'i-5-sb-la-jolla-pacific-beach',
      'i-5-sb-pacific-beach-mission-bay',
      'i-5-sb-mission-bay-old-town',
      'i-5-sb-old-town-mission-hills',
    ];
    const srSegs = [...chainIds, ...chainIds.map(id => `${id}-offset`)].map(id => byId.get(id));
    const nameToId = new Map(srSegs.map(s => [s.displayName, s.id]));
    // The audit fixture's trace: the chained parent polylines,
    // resampled every ~75 m with cumulative distance + heading.
    const tracePts = [];
    for (const id of chainIds) {
      for (const p of byId.get(id).polyline) {
        if (!tracePts.length || havM(tracePts[tracePts.length - 1], p) > 5) tracePts.push(p);
      }
    }
    const trace = [];
    {
      let dist = 0;
      for (let i = 1; i < tracePts.length; i++) {
        const a = tracePts[i - 1];
        const b = tracePts[i];
        const leg = havM(a, b);
        const steps = Math.max(1, Math.round(leg / 75));
        for (let k = trace.length ? 1 : 0; k <= steps; k++) {
          const t = k / steps;
          const p = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
          if (trace.length) dist += havM(trace[trace.length - 1], p);
          trace.push({ ...p, distM: dist, headingDeg: bearingOf(a, b) });
        }
      }
    }
    const spanOnTrace = seg => {
      let lo = Infinity;
      let hi = -Infinity;
      for (const p of seg.polyline) {
        let bd = Infinity;
        let bdM = 0;
        for (const t of trace) {
          const d = havM(p, t);
          if (d < bd) { bd = d; bdM = t.distM; }
        }
        lo = Math.min(lo, bdM);
        hi = Math.max(hi, bdM);
      }
      return [lo, hi];
    };
    const pbSpan = spanOnTrace(byId.get('i-5-sb-pacific-beach-mission-bay'));
    const joinM = Math.round((pbSpan[0] + pbSpan[1]) / 2);
    const midOf = s => s.polyline[Math.floor(s.polyline.length / 2)];

    const driveSR = async (startDistM, clearAtM = null) => {
      resetLocalStorage();
      const startPt = trace.reduce((a, b) => (Math.abs(b.distM - startDistM) < Math.abs(a.distM - startDistM) ? b : a));
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Alpha Park', { lat: startPt.lat, lng: startPt.lng, distanceM: 100 })],
        library: [
          { name: 'Alpha Park', lat: startPt.lat, lng: startPt.lng },
          ...srSegs.map(s => ({ name: s.displayName, angles: ['corridor'], lat: midOf(s).lat, lng: midOf(s).lng })),
        ],
      });
      const audio = new FakeAudio(world.clock, okPolicy({ library: 75_000 }));
      const tour = await startAt(world, audio, startPt, 26.8, startPt.headingDeg);
      const labels = watchLabels(world, tour);
      await world.clock.advance(40_000); // greeting + opener + welcome; Alpha playing
      let cleared = false;
      let prev = startPt;
      for (const fix of trace) {
        if (fix.distM <= startDistM) continue;
        tour.onPosition({ lat: fix.lat, lng: fix.lng, speedMps: 26.8, headingDeg: fix.headingDeg });
        await world.clock.advance(Math.max(50, ((fix.distM - prev.distM) / 26.8) * 1000));
        prev = fix;
        if (clearAtM !== null && !cleared && fix.distM >= clearAtM) {
          tour.forgetCrossDayHeard();
          cleared = true;
        }
      }
      await world.clock.advance(30_000);
      tour.endTour();
      const soundedIds = labels.filter(l => nameToId.has(l)).map(l => nameToId.get(l));
      const staleIds = world
        .eventsOf('story_dropped')
        .filter(
          e =>
            typeof e.payload.subject === 'string' &&
            e.payload.subject.startsWith('corridor:') &&
            (e.payload.reason === 'stale_highway' || e.payload.reason === 'stale-behind'),
        )
        .map(e => e.payload.subject.slice('corridor:'.length));
      const toldSet = new Set([...soundedIds, ...staleIds]);
      const told = world
        .eventsOf('story_played')
        .map(e => e.payload.subject)
        .filter(s => typeof s === 'string' && s.startsWith('corridor:'))
        .map(s => s.slice('corridor:'.length))
        .filter(id => toldSet.has(id));
      let overlaps = 0;
      for (let i = 0; i < told.length; i++) {
        for (let j = i + 1; j < told.length; j++) {
          const a = spanOnTrace(byId.get(told[i]));
          const b = spanOnTrace(byId.get(told[j]));
          if (Math.min(a[1], b[1]) > Math.max(a[0], b[0])) overlaps += 1;
        }
      }
      const suppressed = world
        .eventsOf('corridor_suppressed_covered')
        .map(e => ({ segment: e.payload.segment_id, covering: e.payload.covering_segment_id }));
      return { told, overlaps, suppressed, cleared };
    };

    const through = await driveSR(0);
    check(
      'through-driver: the first telling is the La Jolla → Pacific Beach parent',
      through.told[0] === 'i-5-sb-la-jolla-pacific-beach',
      through.told.join(','),
    );
    check(
      'through-driver: the parent chain progresses in order (PB → Mission Bay, then Mission Bay → Old Town)',
      through.told.indexOf('i-5-sb-pacific-beach-mission-bay') > through.told.indexOf('i-5-sb-la-jolla-pacific-beach') &&
        through.told.indexOf('i-5-sb-mission-bay-old-town') > through.told.indexOf('i-5-sb-pacific-beach-mission-bay'),
      through.told.join(','),
    );
    check(
      'through-driver: no offset ever tells (the parents cover their twins)',
      through.told.every(id => !id.endsWith('-offset')),
      through.told.join(','),
    );
    check('through-driver: zero same-ground overlaps', through.overlaps === 0, through.told.join(','));
    check(
      'through-driver: the La Jolla offset files corridor_suppressed_covered under its parent',
      through.suppressed.some(
        s => s.segment === 'i-5-sb-la-jolla-pacific-beach-offset' && s.covering === 'i-5-sb-la-jolla-pacific-beach',
      ),
      JSON.stringify(through.suppressed),
    );

    const joiner = await driveSR(joinM, 10_500);
    check(
      'joiner: the first telling is the Pacific Beach → Old Town offset, framed from his join',
      joiner.told[0] === 'i-5-sb-pacific-beach-mission-bay-offset',
      joiner.told.join(','),
    );
    check(
      'joiner: the Mission Bay → Old Town parent never tells (its ground is the offset’s)',
      !joiner.told.includes('i-5-sb-mission-bay-old-town'),
      joiner.told.join(','),
    );
    check(
      'joiner: the chain resumes — the Old Town → Mission Hills parent tells',
      joiner.told.includes('i-5-sb-old-town-mission-hills'),
      joiner.told.join(','),
    );
    check('joiner: zero same-ground overlaps', joiner.overlaps === 0, joiner.told.join(','));
    check(
      'joiner: the Mission Bay → Old Town parent files corridor_suppressed_covered under the offset',
      joiner.suppressed.some(
        s => s.segment === 'i-5-sb-mission-bay-old-town' && s.covering === 'i-5-sb-pacific-beach-mission-bay-offset',
      ),
      JSON.stringify(joiner.suppressed),
    );
    check(
      'joiner: the mid-drive history clear landed, and the covered stand-down survived it (no resurrection)',
      joiner.cleared && !joiner.told.includes('i-5-sb-mission-bay-old-town'),
      `cleared=${joiner.cleared} told=${joiner.told.join(',')}`,
    );
  }

  // ---------------------------------------------------------- FP-7 freeway-pace ordering (Erik's ruling, Nov 24, 2026)
  // The freeform limb of the Nov 15 speed-regime sketch, ruled
  // after the Nov 24 Safari Park drive: at freeway pace the
  // queue order is welcome → corridor → Tier-1 → everything
  // else. The Nov 15/20 build had given the corridor lane
  // priority-class OFFERS and the refill lane, but the slot
  // contest itself still ranked Tier-1 above corridor both
  // ways — and on Nov 24 a Tier-1 offer displaced the I-15
  // North: Rancho Peñasquitos to Rancho Bernardo corridor
  // story (displaced-priority, 411 m from its anchor, 11.8 s
  // into its wait). These fixtures pin the contest both ways
  // at freeway pace, plus the surface-pace control where the
  // Nov 5 no-corridor-priority ruling must survive untouched.
  const fp7Drops = (world, subject) =>
    world.eventsOf('story_dropped').filter(e => e.payload.subject === subject);
  const fp7Seg = () => {
    const MPD_LAT = 111_320;
    const mpdLng = lat => MPD_LAT * Math.cos((lat * Math.PI) / 180);
    const distM = (a, b) => Math.hypot((b.lat - a.lat) * MPD_LAT, (b.lng - a.lng) * mpdLng(a.lat));
    const segLen = s => s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + distM(p, s.polyline[i - 1])), 0);
    const seg = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-125-nb-san-miguel-road-sweetwater-crossing') ?? CORRIDOR_SEGMENTS.filter(s => segLen(s) > 4000).reduce((a, b) => (segLen(a) > segLen(b) ? a : b));
    const total = segLen(seg);
    let acc = 0;
    let mid = null;
    for (let i = 1; i < seg.polyline.length; i++) {
      const a = seg.polyline[i - 1];
      const b = seg.polyline[i];
      const leg = distM(b, a);
      if (acc + leg >= total * 0.5) {
        const t = (total * 0.5 - acc) / leg;
        mid = {
          lat: a.lat + (b.lat - a.lat) * t,
          lng: a.lng + (b.lng - a.lng) * t,
          heading: ((Math.atan2((b.lng - a.lng) * mpdLng(a.lat), (b.lat - a.lat) * MPD_LAT) * 180) / Math.PI + 360) % 360,
        };
        break;
      }
      acc += leg;
    }
    const offSeg = { lat: mid.lat, lng: mid.lng + 500 / mpdLng(mid.lat) }; // 500 m east: outside the corridor buffer
    return { seg, mid, offSeg };
  };

  suite('FP-7a freeway pace: a Tier-1 offer cannot displace a waiting corridor story (Nov 24 replay)');
  {
    resetLocalStorage();
    const { seg, mid } = fp7Seg();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: seg.polyline[0].lat, lng: seg.polyline[0].lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: seg.polyline[0].lat, lng: seg.polyline[0].lng },
        seg.displayName,
        { name: 'Tier Tower', lat: mid.lat, lng: mid.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000 }));
    const tour = await startAt(world, audio, seg.polyline[0], 8, mid.heading);
    const labels = watchLabels(world, tour);
    await world.clock.advance(40_000); // greeting + opener + welcome; Alpha playing (90 s)
    // Onto the segment at freeway speed: the corridor offer
    // takes the empty waiting slot behind Alpha.
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    check('corridor story holds the waiting slot', tour.view().upNext === seg.displayName, `upNext=${tour.view().upNext}`);
    // A Tier-1 landmark is offered against the corridor
    // waiter, still at freeway pace: under the Nov 24 ruling
    // it must NOT displace — it pends behind the corridor.
    world.candidates = [makeCandidate('Tier Tower', { tier1: true, lat: mid.lat, lng: mid.lng, distanceM: 60 })];
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    const corridorDrops = fp7Drops(world, `corridor:${seg.id}`);
    check('no displaced-priority drop for the corridor story', corridorDrops.length === 0, JSON.stringify(corridorDrops.map(d => d.payload)));
    check('corridor story still holds the slot', tour.view().upNext === seg.displayName, `upNext=${tour.view().upNext}`);
    await world.clock.advance(300_000);
    const storyOrder = labels.filter(l => !l.startsWith('Welcome to '));
    check('play order: Alpha, corridor, then the pended Tier-1',
      storyOrder.slice(0, 3).join(',') === `Alpha Park,${seg.displayName},Tier Tower`, labels.join(','));
    tour.endTour();
  }

  suite('FP-7b freeway pace: a corridor offer against a Tier-1 waiter keeps the Nov 15 retention choreography');
  {
    resetLocalStorage();
    const { seg, mid, offSeg } = fp7Seg();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: seg.polyline[0].lat, lng: seg.polyline[0].lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: seg.polyline[0].lat, lng: seg.polyline[0].lng },
        seg.displayName,
        { name: 'Tier Tower', lat: offSeg.lat, lng: offSeg.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000 }));
    const tour = await startAt(world, audio, seg.polyline[0], 8, mid.heading);
    const labels = watchLabels(world, tour);
    await world.clock.advance(40_000); // Alpha playing
    // Slot the Tier-1 as waiter from off-segment ground (no
    // corridor trigger fires out there).
    world.candidates = [makeCandidate('Tier Tower', { tier1: true, lat: offSeg.lat, lng: offSeg.lng, distanceM: 60 })];
    tour.onPosition({ lat: offSeg.lat, lng: offSeg.lng, speedMps: 8, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    check('Tier-1 holds the waiting slot', tour.view().upNext === 'Tier Tower', `upNext=${tour.view().upNext}`);
    // Onto the segment at freeway speed: the corridor offer
    // meets the committed Tier-1 waiter. The Nov 24 ruling
    // protects corridor WAITERS; it does not depose committed
    // Tier-1 waiters — the offer lands buffer, the item is
    // retained, and it promotes into the slot the moment the
    // Tier-1 takes the element (the Nov 15 choreography,
    // FP-5's pins, unchanged).
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    const tierDrops = fp7Drops(world, 'tier tower');
    check('the Tier-1 waiter is NOT displaced by the corridor offer',
      tierDrops.length === 0, JSON.stringify(tierDrops.map(d => d.payload)));
    check('Tier-1 still holds the slot (corridor retained, not slotted)',
      tour.view().upNext === 'Tier Tower', `upNext=${tour.view().upNext}`);
    await world.clock.advance(300_000);
    const promoted = world.eventsOf('corridor_pending_promoted').filter(e => e.payload.segment_id === seg.id);
    check('the retained corridor item promotes at the transition', promoted.length >= 1,
      JSON.stringify(world.eventsOf('corridor_pending_promoted').map(e => e.payload)));
    const storyOrder = labels.filter(l => !l.startsWith('Welcome to '));
    check('sounding order: Alpha → Tier-1 → corridor',
      storyOrder.slice(0, 3).join(',') === `Alpha Park,Tier Tower,${seg.displayName}`, labels.join(','));
    tour.endTour();
  }

  suite('FP-7c surface pace (off the freeway): the Tier-1 still displaces the corridor waiter — Nov 5 preserved');
  {
    resetLocalStorage();
    const { seg, mid, offSeg } = fp7Seg();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: seg.polyline[0].lat, lng: seg.polyline[0].lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: seg.polyline[0].lat, lng: seg.polyline[0].lng },
        seg.displayName,
        { name: 'Tier Tower', lat: offSeg.lat, lng: offSeg.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000 }));
    const tour = await startAt(world, audio, seg.polyline[0], 8, mid.heading);
    await world.clock.advance(40_000); // Alpha playing
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    check('corridor story holds the waiting slot', tour.view().upNext === seg.displayName, `upNext=${tour.view().upNext}`);
    // Off the freeway at surface pace, the same Tier-1 offer
    // the freeway pace refused now displaces as it always
    // has: the Nov 24 ruling is a regime law, not a lane law.
    world.candidates = [makeCandidate('Tier Tower', { tier1: true, lat: offSeg.lat, lng: offSeg.lng, distanceM: 60 })];
    tour.onPosition({ lat: offSeg.lat, lng: offSeg.lng, speedMps: 8, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    const corridorDrops = fp7Drops(world, `corridor:${seg.id}`);
    check('at surface pace the corridor waiter is displaced (displaced-priority)',
      corridorDrops.some(d => d.payload.reason === 'displaced-priority'), JSON.stringify(corridorDrops.map(d => d.payload)));
    check('Tier-1 takes the slot', tour.view().upNext === 'Tier Tower', `upNext=${tour.view().upNext}`);
    tour.endTour();
  }

  // ---------------------------------------------------------- WK walking regime (Nov 24, 2026)
  // The University City walk (session cb6695f4): freeform's
  // speed-scaled judge collapsed at 1.4 m/s — 21 shelf rows
  // within ~1 km, zero place stories served, fillers instead.
  // The regime: sustained walking pace flips serving to
  // distance judgment with ring-expanding discovery
  // (400 → 800 → 1,600 → 3,200 m), welcomes by presence, and
  // fillers only when the widest ring is empty too.
  const wkWalk = async (world, tour, from, seconds, speedMps = 1.4) => {
    // Feed a fix every 5 s of fake time, moving north at the
    // given pace; returns the final position.
    let lat = from.lat;
    for (let t = 0; t < seconds; t += 5) {
      lat += (speedMps * 5) / 111_320;
      tour.onPosition({ lat, lng: from.lng, speedMps, headingDeg: 0 });
      await world.clock.advance(5_000);
    }
    return { lat, lng: from.lng };
  };

  suite('WK-1 walking regime: the University City replay — place stories serve, the welcome serves by presence, no filler jumps the queue');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      area: { neighborhood: 'Clairemont', city: 'San Diego' },
      candidates: [],
      library: [
        { name: 'University City', lat: 32.8553, lng: -117.2198 },
        { name: 'Rose Canyon Fault', lat: 32.856, lng: -117.2205 },
      ],
      intros: [
        {
          name: 'University City',
          lat: 32.8657,
          lng: -117.22,
          text: 'Welcome to University City, its canyon rim and quiet streets. '.repeat(4),
        },
      ],
      fillers: ['San Diego Weather Patterns'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const start = { lat: 32.849, lng: -117.22 };
    const tour = await startAt(world, audio, start, 1.4, 0);
    const labels = watchLabels(world, tour);
    // Walk north for five minutes: the regime must establish
    // on sustained walking evidence alone.
    const mid = await wkWalk(world, tour, start, 300, 1.4);
    const regimeEvents = world.eventsOf('walking_regime');
    check('regime entered on sustained walking pace',
      regimeEvents.some(e => e.payload.active === true), JSON.stringify(regimeEvents.map(e => e.payload)));
    // Cross into University City (the area flip) with the
    // neighborhood's cast now discoverable. The owed welcome
    // is offered first; its shelf anchor sits ~1.4 km north
    // at the centroid — unreachable by duration × speed at
    // walking pace, present by the regime's bound.
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    const flipAt = world.clock.now();
    const fillersAtFlip = world.eventsOf('filler_played').length;
    await wkWalk(world, tour, mid, 30, 1.4);
    world.candidates = [
      makeCandidate('University City', { lat: 32.8553, lng: -117.2198, distanceM: 300 }),
      makeCandidate('Rose Canyon Fault', { lat: 32.856, lng: -117.2205, distanceM: 350 }),
    ];
    await wkWalk(world, tour, { lat: 32.8553, lng: -117.22 }, 300, 1.4);
    check('the welcome served (no stale-drop at the centroid anchor)',
      labels.includes('Welcome to University City'), labels.join(','));
    const staleDrops = world.eventsOf('welcome_stale_dropped');
    check('no welcome_stale_dropped filed', staleDrops.length === 0,
      JSON.stringify(staleDrops.map(d => d.payload)));
    check('the place stories served on foot',
      labels.includes('University City') && labels.includes('Rose Canyon Fault'), labels.join(','));
    const commits = world.eventsOf('story_played')
      .filter(e => ['university city', 'rose canyon fault'].includes(e.payload.subject));
    const lastCommitAt = commits.length ? Math.max(...commits.map(e => e.at)) : -1;
    const jumpedFillers = world.eventsOf('filler_played')
      .filter((e, i) => i >= fillersAtFlip && e.at > flipAt && e.at <= lastCommitAt);
    // Dec 31, 2026 compelling-first: coordinate library supply may
    // commit a place story before the walking regime establishes
    // (commits >= 2); the pin is that no filler jumps the queue.
    check('no filler sounded while unserved ring stories remained',
      commits.length >= 2 && jumpedFillers.length === 0,
      `commits=${commits.length} fillers=${JSON.stringify(jumpedFillers.map(f => f.payload))}`);
    tour.endTour();
  }

  suite('WK-2 walking rings: a sparse pocket widens — the 1.2 km story serves from the outer ring, not a filler');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: 'Far Meadow', lat: 32.8668, lng: -117.22 }],
      fillers: ['San Diego Weather Patterns'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const start = { lat: 32.855, lng: -117.22 };
    const tour = await startAt(world, audio, start, 1.4, 0);
    const labels = watchLabels(world, tour);
    const mid = await wkWalk(world, tour, start, 90, 1.4);
    check('regime entered', world.eventsOf('walking_regime').some(e => e.payload.active === true),
      JSON.stringify(world.eventsOf('walking_regime').map(e => e.payload)));
    // Nothing within 400/800 m; one story at ~1.19 km. The
    // rings must widen to 1,600 m and serve it.
    world.candidates = [makeCandidate('Far Meadow', { lat: 32.8668, lng: -117.22, distanceM: 1190 })];
    const appearedAt = world.clock.now();
    await wkWalk(world, tour, mid, 240, 1.4);
    check('the outer-ring story served', labels.includes('Far Meadow'), labels.join(','));
    const commit = world.eventsOf('story_played').find(e => e.payload.subject === 'far meadow');
    const jumped = world.eventsOf('filler_played').filter(e => e.at > appearedAt && commit && e.at < commit.at);
    check('no filler sounded between the story appearing and its serve',
      Boolean(commit) && jumped.length === 0, JSON.stringify(jumped.map(f => f.payload)));
    tour.endTour();
  }

  suite('WK-3 regime boundaries: a car passenger never enters; a stopped walker stays in; car speed exits');
  {
    resetLocalStorage();
    // (a) Surface-speed passenger: two minutes at 8 m/s.
    const carWorld = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: ['Alpha Park'],
    });
    const carAudio = new FakeAudio(carWorld.clock, okPolicy());
    const carTour = await startAt(carWorld, carAudio, UTC, 8, 180);
    let carLat = UTC.lat;
    for (let t = 0; t < 120; t += 10) {
      carLat += (8 * 10) / 111_320;
      carTour.onPosition({ lat: carLat, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
      await carWorld.clock.advance(10_000);
    }
    check('car passenger never enters the regime',
      !carWorld.eventsOf('walking_regime').some(e => e.payload.active === true),
      JSON.stringify(carWorld.eventsOf('walking_regime').map(e => e.payload)));
    carTour.endTour();

    // (b) Walker: enter, stop for two minutes, then drive off.
    const world = makeWorld(Tour, { candidates: [], library: [] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const start = { lat: 32.855, lng: -117.22 };
    const tour = await startAt(world, audio, start, 1.4, 0);
    const mid = await wkWalk(world, tour, start, 70, 1.4);
    check('walker entered the regime',
      world.eventsOf('walking_regime').some(e => e.payload.active === true),
      JSON.stringify(world.eventsOf('walking_regime').map(e => e.payload)));
    // Standing still for two minutes: no exit.
    for (let t = 0; t < 120; t += 10) {
      tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 0, headingDeg: null });
      await world.clock.advance(10_000);
    }
    check('a stopped walker stays in the regime',
      !world.eventsOf('walking_regime').some(e => e.payload.active === false),
      JSON.stringify(world.eventsOf('walking_regime').map(e => e.payload)));
    // Car speed: the regime exits fast.
    let lat = mid.lat;
    for (let t = 0; t < 30; t += 10) {
      lat += (12 * 10) / 111_320;
      tour.onPosition({ lat, lng: mid.lng, speedMps: 12, headingDeg: 0 });
      await world.clock.advance(10_000);
    }
    check('sustained car speed exits the regime',
      world.eventsOf('walking_regime').some(e => e.payload.active === false),
      JSON.stringify(world.eventsOf('walking_regime').map(e => e.payload)));
    tour.endTour();
  }

  suite('WK-4 a stopped car never enters the regime (GPS jitter is not walking)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], library: [] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC, 0, null);
    // Two and a half minutes of parked fixes, wobbling ±3 m.
    for (let t = 0; t < 150; t += 10) {
      const jitter = (t / 10) % 2 === 0 ? 0.000027 : -0.000027;
      tour.onPosition({ lat: UTC.lat + jitter, lng: UTC.lng, speedMps: 0, headingDeg: null });
      await world.clock.advance(10_000);
    }
    check('no regime entry from a parked car',
      !world.eventsOf('walking_regime').some(e => e.payload.active === true),
      JSON.stringify(world.eventsOf('walking_regime').map(e => e.payload)));
    tour.endTour();
  }

  // ---------------------------------------------------------- S-10 filler lane
  suite('S-10 filler lane (F1/F2/F5/F9/F10/F12)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      fillers: ['San Diego Weather Patterns', 'The Kumeyaay Homeland'],
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour, runs } = await healthyOpening(world, audio, BALBOA);
    // Opening already complete (welcome attempted generation? welcome uses
    // generateStory too — it failed, so the WELCOME is owed; the opening
    // still completes via its own path once debt discharges).
    await world.clock.advance(30_000);
    const fp = world.eventsOf('filler_played');
    check('filler fires after 10 s of true silence', fp.length >= 1, JSON.stringify(fp.map(f => f.payload)));
    if (fp.length >= 1) {
      const expectedRegion = resolveFillerRegion(BALBOA.lat, BALBOA.lng);
      check('filler_played carries the region', fp[0].payload.region === expectedRegion, `region=${fp[0].payload.region} expected=${expectedRegion}`);
      check('filler_played carries matched classification', ['region', 'universal', 'any'].includes(fp[0].payload.matched), `matched=${fp[0].payload.matched}`);
    }
    const seq = kindSeq(runs);
    check('bridge precedes filler (F7)', seq.indexOf('bridge') >= 0 && seq.indexOf('filler') === seq.indexOf('bridge') + 1, seq.join(','));
    await world.clock.advance(45_000);
    const fp2 = world.eventsOf('filler_played');
    check('re-arm: a second pair fires in continued silence', fp2.length >= 2, `count=${fp2.length}`);
    if (fp2.length >= 2) check('no immediate filler repeat (F6)', fp2[0].payload.title !== fp2[1].payload.title, JSON.stringify(fp2.map(f => f.payload.title)));
    await world.clock.advance(90_000);
    const fp3 = world.eventsOf('filler_played');
    check('pool exhausted → lane stands down (F10)', fp3.length === 2, `count=${fp3.length}`);
    tour.endTour();
  }
  {
    // F12: no filler while the opening is still in flight.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      fillers: ['San Diego Weather Patterns'],
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, ({ cls }) => {
      if (cls === 'greeting') return { action: 'delay', delayMs: 25_000, durationMs: DUR.greeting };
      return { action: 'ok', durationMs: DUR[cls] ?? 5000 };
    });
    const tour = await startAt(world, audio, BALBOA);
    const runs = watchKinds(world, tour);
    await world.clock.advance(20_000);
    const seq = kindSeq(runs);
    check('no filler during the opening (F12)', !seq.includes('filler') && !seq.includes('bridge'), seq.join(','));
    tour.endTour();
  }

  // ---------------------------------------------------------- S-11 Q&A serialization ×240 + failsafe
  suite('S-11 Q&A serialization (240 cycles)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: ['Alpha Park'],
    });
    world.genAnswerBehavior = () =>
      new Promise(res =>
        world.clock.setTimeout(
          () => res(`The answer, number ${world.answerTextSeq + 1}: local color and fact. `.repeat(2)),
          500,
        ),
      );
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 6_000, library: 8_000 }));
    const { tour, runs } = await healthyOpening(world, audio);
    let violations = 0;
    let expectedReleases = 0;
    for (let i = 0; i < 240; i++) {
      const releasesBefore = world.eventsOf('question_lock_released').length;
      if (!tour.submitQuestion(`Question number ${i}?`)) violations++;
      if (tour.submitQuestion('Sneaky second question?')) violations++; // A2
      await world.clock.advance(10_000); // generate (0.5 s) + answer (6 s) + settle
      if (tour.view().qaPhase !== 'awaiting-resume' && tour.view().qaPhase !== 'idle') violations++;
      if (i % 2 === 0) {
        // Story-resume release: move into a fresh area so an area
        // story is served and commits (area subjects are per-area).
        world.candidates = [];
        world.area = { neighborhood: `Zone ${i}`, city: 'San Diego' };
        tour.onPosition({ lat: UTC.lat + 0.003 * (i + 1), lng: UTC.lng, speedMps: 8, headingDeg: 180 });
        await world.clock.advance(20_000);
      } else {
        await world.clock.advance(50_000); // 45 s resume grace
      }
      if (tour.view().qaPhase !== 'idle') violations++;
      const releases = world.eventsOf('question_lock_released');
      if (releases.length !== releasesBefore + 1) violations++;
      else {
        expectedReleases++;
        const reason = releases[releases.length - 1].payload.reason;
        if (i % 2 === 0 && reason !== 'story-resumed') violations++;
        if (i % 2 === 1 && reason !== 'resume-grace') violations++;
      }
    }
    check('240 cycles: zero serialization violations', violations === 0, `violations=${violations}`);
    check('240 lock releases, one per cycle', expectedReleases === 240, `releases=${expectedReleases}`);
    const answerRuns = kindSeq(runs).filter(k => k === 'answer').length;
    check('every cycle produced exactly one answer run', answerRuns === 240, `runs=${answerRuns}`);
    check('answers answered counter', tour.view().diagnostics.questionsAnswered === 240, `=${tour.view().diagnostics.questionsAnswered}`);
    tour.endTour();
  }
  {
    // A4 failsafe: generation hangs; the lock must still release.
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], library: [] });
    world.genAnswerBehavior = () => new Promise(() => {});
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    check('question accepted', tour.submitQuestion('A question with no answer?') === true);
    await world.clock.advance(160_000);
    check('failsafe moved the lock to awaiting-resume', tour.view().qaPhase === 'awaiting-resume', tour.view().qaPhase);
    await world.clock.advance(50_000);
    const releases = world.eventsOf('question_lock_released');
    check('lock released after failsafe + grace', releases.length === 1 && releases[0].payload.reason === 'resume-grace', JSON.stringify(releases.map(r => r.payload)));
    check('input unlocked again', tour.view().qaLocked === false);
    tour.endTour();
  }

  // ---------------------------------------------------------- S-12 failure storm (E3/E7)
  suite('S-12 failure storm');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('One Place'), makeCandidate('Two Place'), makeCandidate('Three Place'), makeCandidate('Four Place')],
      library: [],
      synthBehavior: () => {
        throw new Error('tts down');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    for (let i = 0; i < 4; i++) {
      tour.onPosition({ lat: UTC.lat + 0.003 * (i + 1), lng: UTC.lng, speedMps: 8, headingDeg: 180 });
      await world.clock.advance(15_000);
    }
    check('storm trips after repeated failures', tour.view().diagnostics.storm === true, JSON.stringify(tour.view().diagnostics));
    check('synthesis failures are not playback attempts (E7)', audio.plays('synth').length === 0, JSON.stringify(audio.log.map(l => l.cls)));
    tour.endTour();
  }

  // ---------------------------------------------------------- S-13 resume start
  suite('S-13 resume within the window');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], library: [] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour1 = await startAt(world, audio, UTC);
    await world.clock.advance(20_000);
    check('session marker written', Tour.hasResumableSession() === true);
    // Simulate an app restart: a fresh engine over the same storage.
    const audio2 = new FakeAudio(world.clock, okPolicy());
    const tour2 = world.makeTour(audio2);
    tour2.onPosition({ ...UTC, speedMps: 0, headingDeg: null });
    tour2.start(true);
    await world.clock.advance(500);
    check('resume start plays a resume greeting', audio2.log[0]?.cls === 'greeting' && (audio2.log[0]?.src ?? '').includes('resume-'), JSON.stringify(audio2.log[0]));
    tour2.endTour();
    void tour1;
  }

  // ---------------------------------------------------------- S-14 player unit discipline
  suite('S-14 player settle-once / hold discipline');
  {
    const { Player } = extras;
    const clock = new FakeClock();
    const settles = new Map();
    let seq = 0;
    const mkItem = kind => {
      const id = `${kind}-${++seq}`;
      return {
        id,
        kind,
        label: id,
        source: { kind: 'url', url: `https://x.test/${id}.wav` },
        durationSec: 10,
        attempts: 0,
        settled: false,
        onSettle: () => settles.set(id, (settles.get(id) ?? 0) + 1),
      };
    };
    const hooks = {
      resolveUrl: async item => item.source.url,
      stallSource: () => null,
      emit: () => {},
      onFirstLatch: () => {},
      onPrimeCarrierFailed: () => {},
      onLatchLost: () => {},
      onLatchRestored: () => {},
      onFailureStreak: () => {},
      attemptCap: () => 3,
      judgeStory: () => ({ ok: true }),
      mayDisplace: () => false,
      onSlotEmpty: () => {},
      onCommit: () => {},
      onStoryCommitted: () => {},
      onWaiting: () => {},
      onSoundStart: () => {},
      onState: () => {},
    };
    const audio = new FakeAudio(clock, () => ({ action: 'ok', durationMs: 4000 }));
    const player = new Player(audio, clock, hooks);

    const s0 = mkItem('story');
    player.offerStory(s0, false);
    await clock.advance(10_000);
    check('held story is never attempted while the latch is unearned', audio.log.length === 0, JSON.stringify(audio.log));

    const g = mkItem('greeting');
    player.beginWithItem(g);
    const o = mkItem('opener');
    player.enqueuePromised(o);
    const s1 = mkItem('story');
    const s2 = mkItem('story');
    player.offerStory(s1, false);
    const landed = player.offerStory(s2, false); // slot full, no displacement → buffer
    check("overflow offer returns 'buffer' (ownership never transfers)", landed === 'buffer');
    await clock.advance(5_000); // greeting settles; opener plays
    await clock.advance(5_000); // opener settles; s0 (slot) plays
    player.skipCurrent();
    await clock.advance(1_000); // s1 plays
    player.pauseByUser();
    player.resumeByUser();
    const s3 = mkItem('story');
    player.offerStory(s3, true);
    await clock.advance(2_000);
    player.teardown();
    await clock.advance(1_000);
    for (const item of [g, o, s0, s3]) {
      check(`settled exactly once: ${item.id}`, settles.get(item.id) === 1, `count=${settles.get(item.id) ?? 0}`);
    }
    check("buffered items are not settled by the player", !settles.has(s1.id) && !settles.has(s2.id));
    check('latch earned via the carrier', player.latch === 'earned');
  }

  // ---------------------------------------------------------- S-15 adversarial-review regressions
  suite('S-15 review regressions (M5/M7/M8/M9/M10/M11, C1, corridor gate, filler claim)');
  {
    // M8: the waiting story is presynthesized at slot entry (S11),
    // while the current story still plays — and drives from that
    // warm cache without a second synthesis. Texts are name-tagged
    // so the count isolates Alpha's synthesis from the welcome's
    // and from the prefetch lane's own warmup synthesis.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: ['Bravo Library'],
    });
    world.genStoryBehavior = prompt =>
      prompt.includes('Alpha Live')
        ? 'ALPHA-TEXT a live story of Alpha Live, told at length with local color. '.repeat(16)
        : 'OTHER-TEXT a generated story told at length with local color. '.repeat(3);
    const synthTexts = [];
    world.synthBehavior = text => {
      synthTexts.push(text);
      return new Blob(['voice']);
    };
    const alphaSynths = () => synthTexts.filter(t => t.includes('ALPHA-TEXT')).length;
    const audio = new FakeAudio(world.clock, okPolicy({ library: 25_000, synth: 8_000 }));
    const { tour } = await healthyOpening(world, audio);
    check('welcome synthesized exactly once (presynth/drive dedupe)', synthTexts.length === 1 && alphaSynths() === 0, `synth=${synthTexts.length}`);
    // Candidates appear after the opening: had they been present
    // throughout, the prefetch lane would have warmed Alpha's
    // buffer text during the opening and this check would be
    // measuring the buffer, not the slot-entry presynth.
    world.candidates = [makeCandidate('Bravo Library'), makeCandidate('Alpha Live')];
    tour.onPosition({ lat: UTC.lat + 0.0025, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000); // Bravo served and playing
    // A second movement step triggers the cycle that slots Alpha
    // behind Bravo (serve cycles are movement/slot-event driven).
    tour.onPosition({ lat: UTC.lat + 0.005, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    check('waiting story presynthesized at slot entry', alphaSynths() === 1, `alphaSynth=${alphaSynths()}`);
    await world.clock.advance(24_000); // Bravo (25 s) ends; Alpha takes over from the warm cache
    check('presynth consumed, not re-synthesized', alphaSynths() === 1, `alphaSynth=${alphaSynths()}`);
    check('waiting story sounds from its presynth', tour.view().nowPlaying?.label === 'Alpha Live' || audio.log.filter(e => e.cls === 'synth').length >= 2, tour.view().nowPlaying?.label ?? '-');
    tour.endTour();
  }
  {
    // M9: with a slow synthesis (6 s), the stall phrase sounds
    // DURING the wait (from ~4 s), never after the story lands.
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [makeCandidate('Slow Place')], library: [] });
    world.synthBehavior = () =>
      new Promise(res => world.clock.setTimeout(() => res(new Blob(['voice'])), 6_000));
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 8_000 }));
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(20_000);
    const stallIdx = audio.log.findIndex(e => e.cls === 'stall');
    const synthIdx = audio.log.findIndex(e => e.cls === 'synth');
    check('stall phrase sounds while the story resolves', stallIdx >= 0, JSON.stringify(audio.log.map(e => e.cls)));
    check('stall precedes the story it covers', synthIdx > stallIdx, `stall@${stallIdx} synth@${synthIdx}`);
    tour.endTour();
  }
  {
    // M11: pausing during a slow resolve — no attempt sounds into
    // the pause; resume lets the story play.
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [makeCandidate('Paused Place')], library: [] });
    // The story in flight at pause time is a NAMED place revealed
    // by the move below. (It used to be the generic `area:`
    // fallback — the Nov 1 orientation slot now suppresses that
    // serve once the area's WELCOME has sounded, which is the fix
    // working, not this scenario's subject.)
    world.synthBehavior = () =>
      new Promise(res => world.clock.setTimeout(() => res(new Blob(['voice'])), 5_000));
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 8_000 }));
    const { tour } = await healthyOpening(world, audio);
    world.candidates = [
      makeCandidate('Paused Place'),
      makeCandidate('Late Place', { lat: UTC.lat + 0.003 }),
    ];
    const logBase = audio.log.length; // opening sounds are not this check's business
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(1_000); // story minted, resolve in flight
    tour.pauseByUser();
    await world.clock.advance(10_000); // resolve completes during the pause
    check('no play attempt while paused mid-resolve', audio.log.slice(logBase).every(e => e.cls !== 'synth'), JSON.stringify(audio.log.slice(logBase).map(e => e.cls)));
    tour.resumeByUser();
    await world.clock.advance(12_000);
    check('story sounds after resume', audio.log.slice(logBase).some(e => e.cls === 'synth'), JSON.stringify(audio.log.slice(logBase).map(e => e.cls)));
    tour.endTour();
  }
  {
    // M5: a WELCOME whose generation fails is re-owed (O15), the
    // tour still opens on its other legs, and the welcome is
    // re-served after the cooldown and delivered exactly once.
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [makeCandidate('Alpha Park')], library: ['Alpha Park'] });
    let welcomeAttempts = 0;
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME')) {
        welcomeAttempts += 1;
        if (welcomeAttempts === 1) throw new Error('welcome generation down');
        return 'Welcome to University City — a generated welcome with real local color and history. '.repeat(3);
      }
      return 'A generated story about the road ahead, told with care. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 8_000, library: 10_000 }));
    const tour = world.makeTour(audio);
    const labels = watchLabels(world, tour);
    tour.onPosition({ ...UTC, speedMps: 8, headingDeg: 180 });
    tour.start(false);
    await world.clock.advance(60_000); // opening completes via the debt path; stories flow
    check('tour opens despite the failed welcome', tour.view().nowPlaying !== null || world.eventsOf('story_played').length > 0);
    await world.clock.advance(200_000); // past the 180 s re-owe cooldown
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(30_000);
    const welcomePlays = world.eventsOf('story_played').filter(e => e.payload.subject === 'welcome:university city');
    check('failed welcome re-served exactly once', welcomePlays.length === 1, `plays=${welcomePlays.length} attempts=${welcomeAttempts}`);
    check('re-served welcome sounded', labels.some(l => l.startsWith('Welcome to')), labels.join(','));
    tour.endTour();
  }
  {
    // M7: during a failure economy (here the synthesis stand-down:
    // three consecutive synthesis-failed settles), BANKED
    // (library) stories are preferred — they keep serving and
    // sounding; only live generation stands down. (An autoplay
    // block storm is a different economy — the latch-loss hold —
    // covered by S-03/S-13 territory; M7's fix was about not
    // silencing banked material under the generation economies.)
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], library: ['Banked Place'] });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 10_000, synth: 6_000 }));
    const { tour } = await healthyOpening(world, audio);
    // The failing candidates appear only AFTER the synthesis
    // outage begins — anything presynthesized during the healthy
    // opening would sound from cache and reset the failure streak.
    // (Banked Place's library row exists from the start — the tour
    // fetches the library index once, at init — but it can only
    // serve when it becomes a candidate, below.)
    world.candidates = [makeCandidate('Live One'), makeCandidate('Live Two'), makeCandidate('Live Three')];
    world.synthBehavior = () => {
      throw new Error('tts down');
    };
    // The candidates are anchored at the tour's start point.
    // Serve cycles trigger on >200 m of movement, so step ~245 m
    // at a time; the generated texts are long (~100 s ⇒ ~800 m of
    // reach at this speed) so the anchors stay in reach and pass
    // the behind-cut for the whole sequence — the stories serve,
    // drive, and fail synthesis, which is the failure exercised.
    world.genStoryBehavior = () =>
      'A long generated story about the road ahead, told with care and local color in full. '.repeat(12);
    for (let i = 1; i <= 3; i++) {
      tour.onPosition({ lat: UTC.lat + 0.0022 * i, lng: UTC.lng, speedMps: 8, headingDeg: 0 });
      await world.clock.advance(15_000);
    }
    check('synthesis stand-down engaged', tour.view().diagnostics.storm === true, JSON.stringify(tour.view().diagnostics));
    let generationsAfterStorm = 0;
    world.genStoryBehavior = () => {
      generationsAfterStorm += 1;
      return 'A generated story about the road ahead, told with care. '.repeat(3);
    };
    world.candidates = [makeCandidate('Banked Place'), makeCandidate('Live Four')];
    tour.onPosition({ lat: UTC.lat, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(20_000);
    check('banked library story serves during the stand-down', world.eventsOf('story_played').some(e => e.payload.subject === 'banked place'), JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('live generation stood down during the stand-down', generationsAfterStorm === 0, `gen=${generationsAfterStorm}`);
    tour.endTour();
  }
  {
    // M10: ending the tour while a Q&A lock awaits resumption
    // releases the lock exactly once (tour-ended) — the answer's
    // teardown settle must not release it a second time.
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [makeCandidate('Alpha Park')], library: ['Alpha Park'] });
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 5_000, library: 8_000 }));
    const { tour } = await healthyOpening(world, audio);
    check('question accepted', tour.submitQuestion('What is around here?') === true);
    await world.clock.advance(15_000);
    check('lock awaiting resume before end', tour.view().qaPhase === 'awaiting-resume' || tour.view().qaPhase === 'idle', tour.view().qaPhase);
    tour.endTour();
    const releases = world.eventsOf('question_lock_released');
    check('exactly one release at end of tour', releases.length === 1 && releases[0].payload.reason === 'tour-ended', JSON.stringify(releases.map(r => r.payload)));
    await world.clock.advance(60_000);
    check('no second release after teardown settles', world.eventsOf('question_lock_released').length === 1);
  }
  {
    // C1 (player level): a sample prime attempted while another
    // item is mid-drive must not settle or disturb that item —
    // the prime runs isolated, the item sounds and settles once.
    const { Player } = extras;
    const clock = new FakeClock();
    const settles = new Map();
    const mkItem = (kind, url) => ({
      id: `${kind}-c1`, kind, label: `${kind}-c1`,
      source: { kind: 'url', url }, durationSec: 6, attempts: 0, settled: false,
      onSettle: () => settles.set(`${kind}-c1`, (settles.get(`${kind}-c1`) ?? 0) + 1),
    });
    const hooks = {
      resolveUrl: async item => item.source.url,
      stallSource: () => null,
      emit: () => {},
      onFirstLatch: () => {},
      onPrimeCarrierFailed: () => {},
      onLatchLost: () => {},
      onLatchRestored: () => {},
      onFailureStreak: () => {},
      attemptCap: () => 3,
      judgeStory: () => ({ ok: true }),
      mayDisplace: () => false,
      onSlotEmpty: () => {},
      onCommit: () => {},
      onStoryCommitted: () => {},
      onWaiting: () => {},
      onSoundStart: () => {},
      onState: () => {},
    };
    const audio = new FakeAudio(clock, ({ src }) =>
      src.includes('delayed') ? { action: 'delay', delayMs: 8_000, durationMs: 4_000 } : { action: 'ok', durationMs: 200 },
    );
    const player = new Player(audio, clock, hooks);
    const g = mkItem('greeting', 'https://x.test/g.wav');
    player.beginWithItem(g); // earns the latch (fast ok)
    await clock.advance(1_000);
    const s = mkItem('story', 'https://x.test/delayed.wav');
    player.offerStory(s, false); // becomes current; play delayed 8 s
    await clock.advance(1_000); // mid-drive: play() still pending
    player.attemptSamplePrime('prime');
    await clock.advance(3_000); // sample prime completes in isolation
    check('mid-drive item untouched by the sample prime', (settles.get('story-c1') ?? 0) === 0, `settles=${settles.get('story-c1') ?? 0}`);
    await clock.advance(12_000); // delayed play lands; item sounds, ends
    check('mid-drive item settles exactly once, sounded', (settles.get('story-c1') ?? 0) === 1, `settles=${settles.get('story-c1') ?? 0}`);
    player.teardown();
  }
  {
    // Corridor gate (M2): a corridor trigger during the opening —
    // before the WELCOME is handed — banks nothing; the corridor
    // story serves only on a later trigger, behind the welcome.
    resetLocalStorage();
    const segLen = s =>
      s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + Math.hypot((p.lat - s.polyline[i - 1].lat) * 111_320, (p.lng - s.polyline[i - 1].lng) * 88_000)), 0);
    const picked = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-125-nb-san-miguel-road-sweetwater-crossing') ?? CORRIDOR_SEGMENTS.filter(s => segLen(s) > 4000).reduce((a, b) => (segLen(a) > segLen(b) ? a : b));
    const start = picked.polyline[0];
    const second = picked.polyline[1];
    const heading = ((Math.atan2(second.lng - start.lng, second.lat - start.lat) * 180) / Math.PI + 360) % 360;
    const seg = matchCorridor({ lat: start.lat, lng: start.lng, heading })?.segment ?? picked;
    const world = makeWorld(Tour, { candidates: [], library: [seg.displayName] });
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 12_000 }));
    const tour = world.makeTour(audio);
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    tour.start(false);
    await world.clock.advance(3_000); // greeting sounding; welcome not yet handed
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    await world.clock.advance(2_000);
    const corridorKey = seg.displayName.toLowerCase();
    check(
      'no corridor serve before the welcome is handed',
      !world.eventsOf('story_played').some(e => e.payload.subject === corridorKey),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)),
    );
    await world.clock.advance(30_000); // welcome handed and playing
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    await world.clock.advance(10_000);
    check(
      'corridor serves on a later trigger, behind the welcome',
      world.eventsOf('story_played').some(e => e.payload.subject.startsWith('corridor:') && e.payload.source === 'corridor'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload)),
    );
    void corridorKey;
    tour.endTour();
  }
  {
    // F3 claim-first (C3): with a SLOW pinned-cache lookup, the
    // silence ticks during the lookup must not fire a second
    // pair — exactly one bridge is enqueued for the window.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [],
      fillers: ['San Diego Weather Patterns', 'The Kumeyaay Homeland'],
    });
    const origHas = world.seams.audioCacheHas;
    world.seams.audioCacheHas = async key => {
      await new Promise(res => world.clock.setTimeout(res, 3_000));
      return origHas(key);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    // Watch nowPlaying label transitions: F4 plays bridges from
    // pinned-cache blob URLs, so the audio log's class surface
    // cannot see them — the view can. A duplicate fire would put
    // two bridges back-to-back with no filler between them.
    const transitions = [];
    let lastLabel = undefined;
    world.clock.setInterval(() => {
      const label = tour.view().nowPlaying?.label ?? null;
      if (label !== lastLabel) {
        if (label !== null) transitions.push(label);
        lastLabel = label;
      }
    }, 200);
    await world.clock.advance(90_000); // long true silence; pairs fire
    const bridgeEntrances = transitions.filter(l => l.startsWith('Bridge —')).length;
    const fillerEntrances = transitions.filter(l => l === 'San Diego Weather Patterns' || l === 'The Kumeyaay Homeland').length;
    let doubledBridge = false;
    for (let i = 1; i < transitions.length; i++) {
      if (transitions[i].startsWith('Bridge —') && transitions[i - 1].startsWith('Bridge —')) doubledBridge = true;
    }
    check('pairs fire whole under slow cache checks (one bridge per filler)', bridgeEntrances >= 1 && Math.abs(bridgeEntrances - fillerEntrances) <= 1 && !doubledBridge, `bridges=${bridgeEntrances} fillers=${fillerEntrances} seq=${transitions.join('|')}`);
    tour.endTour();
  }

  // ---------------------------------------------------------- C-01 commentary gate
  suite('C-01 commentary gate: no completed story, no commentary');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], library: [] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    await world.clock.advance(180_000);
    check('no commentary_played without a completed story', world.eventsOf('commentary_played').length === 0);
    check('no commentary_cut without a completed story', world.eventsOf('commentary_cut').length === 0);
    tour.endTour();
  }

  // ---------------------------------------------------------- C-02/C-03 commentary fire, cap, cut
  suite('C-02 commentary fires into a dry gap; cap holds; C-03 a committing story cuts it');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    // Drive until the first story completes, then run the pipeline
    // dry: no candidates, generation and synthesis both failing.
    let completed = false;
    for (let i = 0; i < 48 && !completed; i++) {
      await world.clock.advance(5_000);
      completed = world.eventsOf('story_playback').some(e => e.payload.completed === true);
    }
    check('C-02 precondition: a story completed', completed);
    world.candidates = [];
    world.genStoryBehavior = async () => { throw new Error('dry'); };
    world.synthBehavior = async () => { throw new Error('dry'); };
    // The lane speaks into the idle gap (fillers may interleave).
    let firstFireAt = null;
    for (let i = 0; i < 36 && firstFireAt === null; i++) {
      await world.clock.advance(5_000);
      const cp = world.eventsOf('commentary_played');
      if (cp.length >= 1) firstFireAt = cp[0].at;
      else if (tour.view().nowPlaying?.kind === 'commentary') {
        // Playing but not yet settled; keep advancing to its settle.
      }
    }
    if (firstFireAt === null) {
      // A clip may still be mid-play at the window's end; settle it.
      for (let i = 0; i < 6 && firstFireAt === null; i++) {
        await world.clock.advance(5_000);
        const cp = world.eventsOf('commentary_played');
        if (cp.length >= 1) firstFireAt = cp[0].at;
      }
    }
    check('C-02 commentary fired after the first story, into the dry gap', firstFireAt !== null,
      `played=${world.eventsOf('commentary_played').length} cut=${world.eventsOf('commentary_cut').length}`);
    // Cap: nothing more until ~4 minutes after the fire.
    if (firstFireAt !== null) {
      while (world.clock.now() < firstFireAt + 230_000) {
        await world.clock.advance(10_000);
      }
      check('C-02 cap holds: still exactly one commentary_played inside 230s',
        world.eventsOf('commentary_played').length === 1,
        `count=${world.eventsOf('commentary_played').length}`);
      // C-03: after the cap, wait for the next clip to be PLAYING,
      // then land a fresh story commit on top of it.
      let playing = false;
      for (let i = 0; i < 60 && !playing; i++) {
        await world.clock.advance(2_000);
        playing = tour.view().nowPlaying?.kind === 'commentary';
      }
      check('C-03 precondition: a second clip is playing after the cap', playing);
      if (playing) {
        world.genStoryBehavior = null;
        world.synthBehavior = null;
        world.candidates = [makeCandidate('Cabrillo Point')];
        tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
        for (let i = 0; i < 12; i++) {
          await world.clock.advance(500);
          if (world.eventsOf('commentary_cut').length >= 1) break;
        }
        check('C-03 the committing story cut the commentary (commentary_cut filed)',
          world.eventsOf('commentary_cut').length >= 1,
          `cuts=${world.eventsOf('commentary_cut').length} played=${world.eventsOf('commentary_played').length}`);
        check('C-03 the cut clip did not file commentary_played',
          world.eventsOf('commentary_played').length === 1);
        check('C-03 the new story committed (story_played for the fresh subject)',
          world.eventsOf('story_played').some(e => String(e.payload.subject ?? '').includes('cabrillo')),
          JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
      }
    }
    tour.endTour();
  }

  // ---------------------------------------------------------- P2 opener stack: warmed prime carrier
  suite('P2 warmed prime carrier: the greeting plays from a warmed blob, not the network');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = world.makeTour(audio);
    tour.onPosition({ ...UTC, speedMps: 8, headingDeg: 180 });
    await tour.warmLanding();
    check('landing warm resolved clip blob URLs', tour.clipUrls.size > 0, `size=${tour.clipUrls.size}`);
    tour.start(false);
    const first = audio.log[0];
    check(
      'first media action is the greeting, sourced from a blob URL',
      Boolean(first) && typeof first.src === 'string' && first.src.startsWith('blob:'),
      `first=${first ? first.src : 'none'}`,
    );
    await world.clock.advance(40_000);
    check('tour latched on the warmed carrier', world.eventsOf('unlock_latched').length === 1,
      `latched=${world.eventsOf('unlock_latched').length}`);
    tour.endTour();
  }

  suite('P2 control: an unwarmed start falls back to the bucket URL');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    const first = audio.log[0];
    check(
      'unwarmed greeting plays from the bucket URL',
      Boolean(first) && typeof first.src === 'string' && first.src.includes('miles/intros/'),
      `first=${first ? first.src : 'none'}`,
    );
    tour.endTour();
  }

  // ---------------------------------------------------------- P1 telemetry depth
  suite('P1 telemetry: opener_clip, first_serve, settle geometry, story_timing, Q&A events, session_end');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    await world.clock.advance(60_000); // greeting + opener + welcome + Balboa

    const clips = world.eventsOf('opener_clip');
    check('opener_clip filed for the primary opener', clips.length >= 1 && clips[0].payload.segment === 'primary',
      JSON.stringify(clips.map(c => c.payload.segment)));
    check('opener_clip carries clip identity + length class',
      clips.length >= 1 && typeof clips[0].payload.opener_id === 'string' && clips[0].payload.opener_id.length > 0 &&
      ['short', 'medium', 'long'].includes(clips[0].payload.length_class),
      JSON.stringify(clips[0]?.payload ?? null));
    check('opener_clip sounded truthfully', clips.length >= 1 && clips[0].payload.sounded === true);

    const fs = world.eventsOf('first_serve');
    check('first_serve filed exactly once, source=welcome', fs.length === 1 && fs[0].payload.source === 'welcome',
      JSON.stringify(fs.map(e => e.payload)));

    const playbacks = world.eventsOf('story_playback');
    check('stories settled for the geometry checks', playbacks.length >= 2, `n=${playbacks.length}`);
    const w = playbacks[0]?.payload ?? {};
    check('story_playback carries attempts + engine', typeof w.attempts === 'number' && w.engine === 'gemini',
      JSON.stringify(w));
    check('story_playback carries queue wait + horizon', typeof w.time_in_queue_s === 'number' && typeof w.horizon_s === 'number',
      JSON.stringify({ q: w.time_in_queue_s, h: w.horizon_s }));
    check('story_playback carries told_late (welcome is region-anchored: false)', w.told_late === false,
      JSON.stringify(w.told_late));

    const timings = world.eventsOf('story_timing');
    check('story_timing filed with fetchTextS for the live welcome',
      timings.some(e => typeof e.payload.fetchTextS === 'number'),
      JSON.stringify(timings.map(e => e.payload)));
    check('story_timing carries synthS + cacheHit for a synthesized story',
      timings.some(e => typeof e.payload.synthS === 'number' && e.payload.cacheHit === false),
      JSON.stringify(timings.map(e => e.payload)));

    const asked = tour.submitQuestion('What is this place?');
    check('question accepted', asked === true);
    await world.clock.advance(45_000);
    const qa = world.eventsOf('question_asked');
    check('question_asked filed with the QA model', qa.length === 1 && typeof qa[0].payload.model === 'string' && qa[0].payload.model.length > 0,
      JSON.stringify(qa.map(e => e.payload)));
    const qp = world.eventsOf('question_playback');
    check('question_playback filed, completed', qp.length >= 1 && qp[0].payload.completed === true,
      JSON.stringify(qp.map(e => e.payload)));

    tour.endTour();
    const se = world.eventsOf('session_end');
    check('session_end filed once at tour end', se.length === 1 && se[0].payload.ms_from_tour_start > 0,
      JSON.stringify(se.map(e => e.payload)));
  }

  suite('P1 audio_blocked is countable; generation failure files pipeline_diag');
  {
    resetLocalStorage();
    const blockedWorld = makeWorld(Tour, { candidates: [] });
    const blockedAudio = new FakeAudio(blockedWorld.clock, () => ({ action: 'reject', name: 'NotAllowedError' }));
    const blockedTour = await startAt(blockedWorld, blockedAudio, UTC);
    await blockedWorld.clock.advance(10_000);
    const ab = blockedWorld.eventsOf('audio_blocked');
    check('audio_blocked filed on platform refusal', ab.length >= 1 && ab[0].payload.kind === 'blocked',
      `n=${ab.length}`);
    blockedTour.endTour();

    resetLocalStorage();
    const failWorld = makeWorld(Tour, {
      candidates: [makeCandidate('Fail Place')],
      library: [],
      genStoryBehavior: async prompt => {
        if (prompt.includes('Fail Place')) throw new Error('boom');
        return 'A story about the neighborhood, told well and at length for the listener. '.repeat(3);
      },
    });
    // Starve the prefetch lane (its fake ignores genStoryBehavior and
    // would buffer the failing candidate, hiding the live failure):
    // discovery ahead of the car returns nothing, so the candidate
    // can only be served by a live generation — which fails.
    failWorld.seams.discoverCandidates = async pt =>
      Math.abs(pt.lat - UTC.lat) > 0.001 || Math.abs(pt.lng - UTC.lng) > 0.001
        ? []
        : failWorld.candidates;
    const failAudio = new FakeAudio(failWorld.clock, okPolicy());
    const failTour = await startAt(failWorld, failAudio, UTC);
    await failWorld.clock.advance(90_000);
    const diags = failWorld.eventsOf('pipeline_diag');
    check('pipeline_diag filed for the failed generation (stage=text)',
      diags.some(e => e.payload.stage === 'text' && e.payload.reason === 'generation-failed'),
      JSON.stringify(diags.map(e => e.payload)));
    failTour.endTour();
  }

  // ---------------------------------------------------------- P3 tour-thread prompt feed
  suite('P3 tour thread: delivered tellings feed later generation prompts');
  {
    resetLocalStorage();
    const prompts = [];
    const world = makeWorld(Tour, {
      candidates: [
        makeCandidate('Balboa Park'),
        makeCandidate('Live Place'),
        makeCandidate('Third Place'),
      ],
      library: ['Balboa Park'],
      genStoryBehavior: async prompt => {
        prompts.push(prompt);
        if (prompt.includes('Tell the story of Live Place.')) {
          return 'Live Place hides a 1911 powerhouse behind its eucalyptus grove. ' +
            'The rest of the tale unfolds slowly, the way all good local stories do, with care. '.repeat(3);
        }
        return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
      },
    });
    // Starve prefetch (same trick as the P1 diag world): discovery
    // answers only at the car's exact position — prefetch asks
    // ahead of the car and gets nothing — so every story generates
    // live, at serve time, and its prompt is observable.
    world.seams.discoverCandidates = async pt =>
      Math.abs(pt.lat - UTC.lat) < 0.0001 && Math.abs(pt.lng - UTC.lng) < 0.0001
        ? world.candidates
        : [];
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);

    const playedCount = () => world.eventsOf('story_playback').filter(e => e.payload.completed).length;
    // Welcome + Balboa (library) deliver first.
    for (let i = 0; i < 30 && playedCount() < 2; i++) await world.clock.advance(5_000);
    check('P3 precondition: welcome + Balboa delivered', playedCount() >= 2, `played=${playedCount()}`);
    check('first generation prompt (the welcome) has NO thread block',
      prompts.length >= 1 && !prompts[0].includes('TOUR THREAD SO FAR'),
      `prompts=${prompts.length}`);

    // The settle-chained serve cycle generates Live Place next,
    // with the thread aboard.
    for (let i = 0; i < 30 && !prompts.some(p => p.includes('Tell the story of Live Place.')); i++) {
      await world.clock.advance(2_000);
    }
    const livePrompt = prompts.find(p => p.includes('Tell the story of Live Place.'));
    check('Live Place generated live after Balboa delivered', Boolean(livePrompt), `prompts=${prompts.length}`);
    check('its prompt carries the TOUR THREAD block', Boolean(livePrompt) && livePrompt.includes('TOUR THREAD SO FAR'));
    check('the thread names the delivered Balboa telling',
      Boolean(livePrompt) && livePrompt.includes('Balboa Park'));
    check('the welcome is NOT a thread entry',
      Boolean(livePrompt) && !livePrompt.includes('Welcome to University City'));

    // Live Place delivers; Third Place's prompt must carry its
    // captured signature fact, quoted, under Live Place's line.
    for (let i = 0; i < 30 && playedCount() < 3; i++) await world.clock.advance(5_000);
    check('P3 precondition: Live Place delivered', playedCount() >= 3, `played=${playedCount()}`);
    for (let i = 0; i < 30 && !prompts.some(p => p.includes('Tell the story of Third Place.')); i++) {
      await world.clock.advance(2_000);
    }
    const thirdPrompt = prompts.find(p => p.includes('Tell the story of Third Place.'));
    check('Third Place generated live', Boolean(thirdPrompt), `prompts=${prompts.length}`);
    check('its thread carries Live Place\u2019s signature fact, quoted',
      Boolean(thirdPrompt) &&
        thirdPrompt.includes('"Live Place hides a 1911 powerhouse behind its eucalyptus grove."'),
      thirdPrompt ? thirdPrompt.slice(thirdPrompt.indexOf('TOUR THREAD'), thirdPrompt.indexOf('TOUR THREAD') + 400) : 'none');
    tour.endTour();
  }

  // ---------------------------------------------------------- P4 cross-day heard-topics
  suite('P4 cross-day heard ledger: yesterday\u2019s stories do not re-serve today');
  {
    resetLocalStorage();
    let seamKey = null;
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park'), makeCandidate('Cabrillo Point')],
      library: ['Balboa Park', 'Cabrillo Point'],
    });
    world.seams.fetchHeardTopics = async userKey => {
      seamKey = userKey;
      return [' balboa PARK ']; // as recorded: a display name, messy case/space
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    // Welcome + Cabrillo deliver; Balboa must never even commit.
    for (let i = 0; i < 30 && !world.eventsOf('story_playback').some(e => e.payload.subject === 'cabrillo point'); i++) {
      await world.clock.advance(5_000);
    }
    check('the seam was called with the device key', typeof seamKey === 'string' && seamKey.startsWith('leo-'),
      `key=${seamKey}`);
    check('the cross-day-heard subject never committed',
      !world.eventsOf('story_played').some(e => e.payload.subject === 'balboa park'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the unheard subject served normally',
      world.eventsOf('story_playback').some(e => e.payload.subject === 'cabrillo point'));
    tour.endTour();

    // Control: an empty ledger changes nothing.
    resetLocalStorage();
    const control = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
    });
    const controlAudio = new FakeAudio(control.clock, okPolicy());
    const controlTour = await startAt(control, controlAudio, UTC);
    await control.clock.advance(60_000);
    check('control: with an empty ledger the same subject serves',
      control.eventsOf('story_played').some(e => e.payload.subject === 'balboa park'),
      JSON.stringify(control.eventsOf('story_played').map(e => e.payload.subject)));
    controlTour.endTour();
  }

  suite('P4 guard: the in-tour Tier-1 retell (Q14) survives the heard filter');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Grand Place', { tier1: true })],
      library: [],
    });
    // Starve prefetch so both tellings generate live at serve time.
    world.seams.discoverCandidates = async pt =>
      Math.abs(pt.lat - UTC.lat) < 0.0001 && Math.abs(pt.lng - UTC.lng) < 0.0001
        ? world.candidates
        : [];
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    const commits = () =>
      world.eventsOf('story_played').filter(e => e.payload.subject === 'grand place').length;
    for (let i = 0; i < 40 && commits() < 2; i++) await world.clock.advance(5_000);
    check('Tier-1 place told, then retold once in-tour (Q14 intact)',
      commits() === 2, `commits=${commits()}`);
    tour.endTour();
  }

  // ---------------------------------------------------------- HR-1 clear listening history (Nov 25, 2026)
  // Erik's testing reset: stories marked heard are ineligible;
  // after the clear the SAME stories are eligible again — on
  // the landmark path (cross-tour, through the device-key
  // rotation the production ledger keys on), the welcome path
  // (in-tour, through Tour.forgetCrossDayHeard), and the
  // corridor path (per-telling rotation returns to the base
  // telling). The profile and the tester unlock survive.
  suite('HR-1 clear listening history: heard → clear → eligible again');
  {
    // ---- landmark path, cross-tour (the tester's flow)
    resetLocalStorage();
    localStorage.setItem('leo_user_key', 'leo-hr-landmark');
    const topicsByKey = new Map([['leo-hr-landmark', ['Balboa Park']]]);
    const wireLedger = world => {
      world.seams.fetchHeardTopics = async k => topicsByKey.get(k) ?? [];
      world.seams.fetchHeardStoryTexts = async () => [];
    };
    {
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Balboa Park'), makeCandidate('Cabrillo Point')],
        library: ['Balboa Park', 'Cabrillo Point'],
      });
      wireLedger(world);
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC);
      for (let i = 0; i < 30 && !world.eventsOf('story_playback').some(e => e.payload.subject === 'cabrillo point'); i++) {
        await world.clock.advance(5_000);
      }
      check('HR landmark: the heard story is ineligible before the clear',
        !world.eventsOf('story_played').some(e => e.payload.subject === 'balboa park'),
        JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
      check('HR landmark: the unheard story serves before the clear',
        world.eventsOf('story_playback').some(e => e.payload.subject === 'cabrillo point'));
      tour.endTour();
    }
    const landmarkClear = historyReset.clearListeningHistory();
    check('HR landmark: the clear rotates the device key',
      landmarkClear.newDeviceKey !== 'leo-hr-landmark' &&
        localStorage.getItem('leo_user_key') === landmarkClear.newDeviceKey,
      `new=${landmarkClear.newDeviceKey}`);
    {
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Balboa Park')],
        library: ['Balboa Park'],
      });
      wireLedger(world);
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC);
      await world.clock.advance(60_000);
      check('HR landmark: the same story is eligible again after the clear',
        world.eventsOf('story_played').some(e => e.payload.subject === 'balboa park'),
        JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
      tour.endTour();
    }

    // ---- welcome path, in-tour (no restart)
    resetLocalStorage();
    localStorage.setItem('leo_user_key', 'leo-hr-welcome');
    {
      const world = makeWorld(Tour, { candidates: [], intros: ['Clairemont', 'Linda Vista'] });
      const hrWelcomePlayed = (w, subject) => w.eventsOf('story_played').filter(e => e.payload.subject === subject);
      const hrWelcomePromptsFor = (w, name) => w.genStoryPrompts.filter(pr => pr.includes('NEIGHBORHOOD WELCOME') && pr.includes(name));
      world.seams.fetchHeardTopics = async () => ['Clairemont', 'Linda Vista'];
      const audio = new FakeAudio(world.clock, okPolicy());
      const { tour } = await healthyOpening(world, audio);
      world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
      tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
      await world.clock.advance(60_000);
      const clairemont = hrWelcomePlayed(world, 'welcome:clairemont');
      check('HR welcome: a heard area gets the LIVE alternate before the clear',
        clairemont.length === 1 && clairemont[0]?.payload.source === 'live',
        JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
      check('HR welcome: the heard shelf intro never plays before the clear',
        !audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/clairemont/neighborhood_intro.wav')));
      // The clear, mid-tour: stores + the tour's own cross-day sets.
      historyReset.clearListeningHistory();
      tour.forgetCrossDayHeard();
      world.area = { neighborhood: 'Linda Vista', city: 'San Diego' };
      tour.onPosition({ lat: UTC.lat + 0.02, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
      await world.clock.advance(90_000);
      const linda = hrWelcomePlayed(world, 'welcome:linda vista');
      check('HR welcome: after the in-tour clear the next heard area serves its SHELF intro',
        linda.length === 1 && linda[0]?.payload.source === 'library',
        JSON.stringify(world.eventsOf('story_played').map(e => [e.payload.subject, e.payload.source])));
      check('HR welcome: no live alternate is generated for it after the clear',
        hrWelcomePromptsFor(world, 'Linda Vista').length === 0,
        `prompts=${hrWelcomePromptsFor(world, 'Linda Vista').length}`);
      check('HR welcome: the tour itself is unharmed by the mid-tour clear',
        tour.view().phase === 'active', tour.view().phase);
      tour.endTour();
    }

    // ---- corridor path, cross-tour (per-telling rotation resets)
    {
      const MPD_LAT = 111_320;
      const mpdLng = lat => MPD_LAT * Math.cos((lat * Math.PI) / 180);
      const distM = (a, b) => Math.hypot((b.lat - a.lat) * MPD_LAT, (b.lng - a.lng) * mpdLng(a.lat));
      const segLen = s => s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + distM(p, s.polyline[i - 1])), 0);
      const seg = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-125-nb-san-miguel-road-sweetwater-crossing') ?? CORRIDOR_SEGMENTS.filter(s => segLen(s) > 4000).reduce((a, b) => (segLen(a) > segLen(b) ? a : b));
      const alongPoint = (s, frac) => {
        const total = segLen(s);
        let acc = 0;
        for (let i = 1; i < s.polyline.length; i++) {
          const a = s.polyline[i - 1];
          const b = s.polyline[i];
          const leg = distM(b, a);
          if (acc + leg >= total * frac) {
            const t = (total * frac - acc) / leg;
            return {
              lat: a.lat + (b.lat - a.lat) * t,
              lng: a.lng + (b.lng - a.lng) * t,
              heading: ((Math.atan2((b.lng - a.lng) * mpdLng(a.lat), (b.lat - a.lat) * MPD_LAT) * 180) / Math.PI + 360) % 360,
            };
          }
          acc += leg;
        }
        const last = s.polyline[s.polyline.length - 1];
        return { lat: last.lat, lng: last.lng, heading: 180 };
      };
      const mid = alongPoint(seg, 0.5);
      const baseText = `The library story of ${seg.displayName} (corridor). `.repeat(40);
      const textsByKey = new Map();
      const runCorridorDrive = async presetKey => {
        resetLocalStorage();
        if (presetKey) localStorage.setItem('leo_user_key', presetKey);
        const world = makeWorld(Tour, {
          candidates: [makeCandidate('Alpha Park', { lat: seg.polyline[0].lat, lng: seg.polyline[0].lng, distanceM: 100 })],
          library: [
            { name: 'Alpha Park', lat: seg.polyline[0].lat, lng: seg.polyline[0].lng },
            { name: seg.displayName, angles: ['corridor', 'corridor-2'] },
          ],
        });
        world.seams.fetchHeardStoryTexts = async k => textsByKey.get(k) ?? [];
        const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000 }));
        const tour = await startAt(world, audio, seg.polyline[0], 8, mid.heading);
        await world.clock.advance(40_000);
        tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
        await world.clock.advance(150_000);
        const segSrcs = audio.log
          .filter(e => e.src && e.src.includes('library/') && e.src.includes('/corridor'))
          .map(e => e.src);
        tour.endTour();
        return segSrcs;
      };
      textsByKey.set('leo-hr-corridor', [baseText]);
      const heardDrive = await runCorridorDrive('leo-hr-corridor');
      check('HR corridor: base telling heard → the second telling serves',
        heardDrive.some(s => s.endsWith('/corridor-2.wav')) && !heardDrive.some(s => s.endsWith('/corridor.wav')),
        heardDrive.join(','));
      // The clear rotates the key; the next drive presets
      // nothing — deviceKey() returns the rotated key, whose
      // ledger is empty.
      resetLocalStorage();
      localStorage.setItem('leo_user_key', 'leo-hr-corridor');
      historyReset.clearListeningHistory();
      const freshDrive = await runCorridorDrive(null);
      check('HR corridor: after the clear the BASE telling serves again',
        freshDrive.some(s => s.endsWith('/corridor.wav')) && !freshDrive.some(s => s.endsWith('/corridor-2.wav')),
        freshDrive.join(','));
    }

    // ---- the store contract: everything heard-shaped goes,
    // ---- profile + access + place tray records stay
    resetLocalStorage();
    profile.setDeclaredTaste('cuisines', ['seafood'], 'hr-sim');
    profile.setSeedState('completed');
    localStorage.setItem('miles_tester_unlocked', '1');
    localStorage.setItem('leo_user_key', 'leo-hr-stores');
    for (const store of historyReset.HISTORY_RESET_STORES) localStorage.setItem(store.raw, 'x');
    localStorage.setItem('leo_route_drives', JSON.stringify([{
      destinationName: 'Old Town', destinationPlaceKey: 'old town', threadTopic: null,
      playedSubjects: ['Balboa Park'], owedSubjects: ['Old Town'], endedAt: Date.now(),
    }]));
    proposals.recordProposal(proposals.localProposalStore, {
      placeId: 'place:cafe', name: 'Corner Cafe', kind: 'eat', primaryReason: 'open-now',
      closesAtMs: null, hoursFetchedAt: Date.now(), offeredAt: Date.now(), sessionId: 's1',
      state: 'spoken', flavor: 'place', passedAt: null,
    });
    proposals.recordProposal(proposals.localProposalStore, {
      placeId: 'memory:old town', name: 'Old Town', kind: 'story', primaryReason: 'place-memory',
      closesAtMs: null, hoursFetchedAt: Date.now(), offeredAt: Date.now(), sessionId: 's1',
      state: 'spoken', flavor: 'place-memory', passedAt: Date.now(),
    });
    const res = historyReset.clearListeningHistory();
    check('HR stores: every history store is deleted',
      historyReset.HISTORY_RESET_STORES.every(s => localStorage.getItem(s.raw) === null),
      historyReset.HISTORY_RESET_STORES.filter(s => localStorage.getItem(s.raw) !== null).map(s => s.raw).join(','));
    check('HR stores: the result names the stores it cleared',
      res.clearedStoreKeys.length === historyReset.HISTORY_RESET_STORES.length);
    check('HR stores: the profile survives the clear',
      profile.getProfile().tastes.cuisines.join() === 'seafood' &&
        profile.shouldOfferSeed() === false);
    check('HR stores: the tester unlock survives the clear',
      accessGate.isTesterUnlocked() === true);
    check('HR stores: place-memory tray records drop, place records stay',
      proposals.loadProposalRecords(proposals.localProposalStore).map(r => r.flavor).join() === 'place' &&
        res.trayCallbacksDropped === 1,
      JSON.stringify(proposals.loadProposalRecords(proposals.localProposalStore).map(r => r.flavor)));
    check('HR stores: place-memory has no source left after the clear',
      placeMemory.deriveCallbackCandidates([], new Set(), Date.now()).length === 0);
    profile.wipeProfile();
  }

  // ---------------------------------------------------------- W: mid-tour shelf welcomes (Erik, Oct 30)
  // The owed (area-entry) WELCOME serves the banked neighborhood
  // intro when the shelf holds one; live generation is the fallback.
  // A cross-day-heard intro earns a LIVE alternate instead of
  // silence (W-04b/c). The OPENING welcome tries live first and
  // falls back to the stored intro on failure or deadline (W2).

  const welcomePromptsFor = (world, name) =>
    world.genStoryPrompts.filter(p => p.includes('NEIGHBORHOOD WELCOME') && p.includes(name));
  const welcomePlayed = (world, subject) =>
    world.eventsOf('story_played').filter(e => e.payload.subject === subject);

  suite('W-01 mid-tour welcome: shelf intro serves, zero welcome generation');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['Clairemont'] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    check('the shelf was asked for the entered area', world.introFetches.join(',') === 'Clairemont',
      world.introFetches.join(','));
    const played = welcomePlayed(world, 'welcome:clairemont');
    check('welcome committed exactly once', played.length === 1, `n=${played.length}`);
    check('welcome source is the library', played[0]?.payload.source === 'library',
      JSON.stringify(played[0]?.payload));
    check('welcome angle is neighborhood_intro', played[0]?.payload.angle === 'neighborhood_intro',
      JSON.stringify(played[0]?.payload));
    check('the banked intro audio is what played',
      audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/clairemont/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('zero generation calls for the mid-tour welcome', welcomePromptsFor(world, 'Clairemont').length === 0,
      `prompts=${welcomePromptsFor(world, 'Clairemont').length}`);
    check('the only welcome generation all tour was the opening',
      world.genStoryPrompts.filter(p => p.includes('NEIGHBORHOOD WELCOME')).length === 1);
    check('welcome sounded to completion in the terminal pair',
      world.eventsOf('story_playback').some(e => e.payload.subject === 'welcome:clairemont' && e.payload.sounded === true));
    check('heard ledger filed the welcome like a live one', world.heard.includes('Welcome to Clairemont'),
      world.heard.join(' | '));
    tour.endTour();
  }

  suite('W-02 mid-tour welcome: no shelf row → live generation fallback');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    check('the shelf was asked first', world.introFetches.join(',') === 'Clairemont',
      world.introFetches.join(','));
    check('live welcome generated for the uncovered area', welcomePromptsFor(world, 'Clairemont').length === 1,
      `prompts=${welcomePromptsFor(world, 'Clairemont').length}`);
    const played = welcomePlayed(world, 'welcome:clairemont');
    check('welcome committed once, sourced live', played.length === 1 && played[0]?.payload.source === 'live',
      JSON.stringify(played.map(e => e.payload)));
    tour.endTour();
  }

  suite('W-03 opening welcome: stays live even when the shelf holds the start area');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['University City'] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    check('the opening welcome was generated', welcomePromptsFor(world, 'University City').length === 1,
      `prompts=${welcomePromptsFor(world, 'University City').length}`);
    const played = welcomePlayed(world, 'welcome:university city');
    check('opening welcome committed once, sourced live',
      played.length === 1 && played[0]?.payload.source === 'live', JSON.stringify(played.map(e => e.payload)));
    check('the shelf was never consulted for the opening', world.introFetches.length === 0,
      world.introFetches.join(','));
    check('the banked intro audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('W-04a heard/welcomed discipline: re-entering a welcomed area serves nothing');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['Clairemont', 'Linda Vista'] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    world.area = { neighborhood: 'Linda Vista', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.008, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    check('Clairemont welcomed exactly once across two entries',
      welcomePlayed(world, 'welcome:clairemont').length === 1,
      `n=${welcomePlayed(world, 'welcome:clairemont').length}`);
    check('the shelf was asked for Clairemont exactly once',
      world.introFetches.filter(n => n === 'Clairemont').length === 1, world.introFetches.join(','));
    check('no live welcome was generated for Clairemont either',
      welcomePromptsFor(world, 'Clairemont').length === 0);
    tour.endTour();
  }

  suite('W-04b heard discipline: a cross-day-heard area gets the LIVE alternate welcome');
  {
    // Erik's doctrine extension (Oct 30) supersedes the original
    // W-04b: a heard intro is not silence — the alternate version
    // is a fresh live generation. The shelf row (the heard
    // version) is never re-served.
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['Clairemont'] });
    // As recorded on a previous day: a telling labeled with the
    // area's own name — the P4 ledger keys it 'clairemont'.
    world.seams.fetchHeardTopics = async () => ['Clairemont'];
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const played = welcomePlayed(world, 'welcome:clairemont');
    check('the alternate welcome committed exactly once', played.length === 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the alternate is sourced live, not the heard shelf version',
      played[0]?.payload.source === 'live', JSON.stringify(played[0]?.payload));
    check('a live welcome was generated for the heard area',
      welcomePromptsFor(world, 'Clairemont').length === 1,
      `prompts=${welcomePromptsFor(world, 'Clairemont').length}`);
    // (Nov 1: the engine now consults the shelf once to learn
    // whether a greeting variant exists — none here — so the
    // doctrine is asserted at the speaker: the heard shelf
    // version never PLAYED.)
    check('the heard shelf version never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/clairemont/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('the alternate sounded to completion',
      world.eventsOf('story_playback').some(e => e.payload.subject === 'welcome:clairemont' && e.payload.sounded === true));
    check('the tour itself is unharmed', tour.view().phase === 'active', tour.view().phase);
    tour.endTour();
  }

  suite('W-04c heard discipline: cross-day-heard + live down → silence, owed discharged');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['Clairemont'] });
    world.seams.fetchHeardTopics = async () => ['Clairemont'];
    // Live is down (the tripped-breaker shape): every generation throws.
    world.genStoryBehavior = () => {
      throw new Error('story quota tripped');
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    // Dec 30, 2026 welcome dedupe: entry welcome defers inside the
    // 10-min window after the opening micro-hello; advance past it.
    await world.clock.advance(660_000);
    check('no welcome of either kind committed for the heard area',
      welcomePlayed(world, 'welcome:clairemont').length === 0,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the live alternate was attempted exactly once',
      welcomePromptsFor(world, 'Clairemont').length === 1,
      `prompts=${welcomePromptsFor(world, 'Clairemont').length}`);
    check('the heard shelf version never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/clairemont/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    await world.clock.advance(240_000); // far past the 180 s welcome cooldown
    check('the owed record was discharged — no cooldown retry mints a second attempt',
      welcomePromptsFor(world, 'Clairemont').length === 1,
      `prompts=${welcomePromptsFor(world, 'Clairemont').length}`);
    check('still no welcome after the cooldown window',
      welcomePlayed(world, 'welcome:clairemont').length === 0);
    check('the tour itself is unharmed', tour.view().phase === 'active', tour.view().phase);
    tour.endTour();
  }

  // ---------------------------------------------------------- W2: opening deadline fallback (Erik, Oct 30)
  // The OPENING welcome tries live first — custom, ear-catching —
  // but races WELCOME_LIVE_DEADLINE_MS (12 s): on a miss or an
  // outright failure the stored shelf intro serves in its place.
  // (W-03 above remains the instant-live case: shelf never asked.)

  suite('W-05 opening welcome: live misses the deadline → shelf intro serves, late live discarded');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['University City'] });
    // Live generation takes 20 s — past the 12 s deadline.
    world.genStoryBehavior = () =>
      new Promise(res =>
        world.clock.setTimeout(
          () => res('A slow welcome to the neighborhood, arriving after its moment. '.repeat(3)),
          20_000,
        ),
      );
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    await world.clock.advance(11_000); // deadline (12 s) not yet reached
    check('nothing served before the deadline — live still has the floor',
      welcomePlayed(world, 'welcome:university city').length === 0);
    check('the shelf has not been consulted yet', world.introFetches.length === 0,
      world.introFetches.join(','));
    await world.clock.advance(60_000); // deadline fires; shelf serves; late live lands at ~20 s
    const played = welcomePlayed(world, 'welcome:university city');
    check('exactly one welcome committed', played.length === 1, `n=${played.length}`);
    check('the committed welcome is the stored intro', played[0]?.payload.source === 'library',
      JSON.stringify(played[0]?.payload));
    check('welcome angle is neighborhood_intro', played[0]?.payload.angle === 'neighborhood_intro',
      JSON.stringify(played[0]?.payload));
    check('the banked intro audio is what played',
      audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/university-city/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('the shelf was consulted exactly once, for the fallback',
      world.introFetches.join(',') === 'University City', world.introFetches.join(','));
    check('the live attempt was made (and its late result discarded)',
      welcomePromptsFor(world, 'University City').length === 1,
      `prompts=${welcomePromptsFor(world, 'University City').length}`);
    check('the stored welcome sounded to completion',
      world.eventsOf('story_playback').some(e => e.payload.subject === 'welcome:university city' && e.payload.sounded === true));
    tour.endTour();
  }

  suite('W-06 opening welcome: live inside the deadline wins — shelf never fetched');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['University City'] });
    // Live generation takes 5 s — inside the 12 s deadline.
    world.genStoryBehavior = () =>
      new Promise(res =>
        world.clock.setTimeout(
          () => res('A prompt welcome to the neighborhood, generated fresh. '.repeat(3)),
          5_000,
        ),
      );
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    const played = welcomePlayed(world, 'welcome:university city');
    check('the live welcome committed exactly once', played.length === 1, `n=${played.length}`);
    check('the committed welcome is sourced live', played[0]?.payload.source === 'live',
      JSON.stringify(played[0]?.payload));
    check('the shelf was never fetched for the fallback', world.introFetches.length === 0,
      world.introFetches.join(','));
    check('the banked intro audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('W-07 opening welcome: live fails outright → shelf intro serves');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['University City'] });
    world.genStoryBehavior = () => {
      throw new Error('story quota tripped');
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    const played = welcomePlayed(world, 'welcome:university city');
    check('exactly one welcome committed', played.length === 1, `n=${played.length}`);
    check('the committed welcome is the stored intro', played[0]?.payload.source === 'library',
      JSON.stringify(played[0]?.payload));
    check('the shelf was consulted exactly once, for the fallback',
      world.introFetches.join(',') === 'University City', world.introFetches.join(','));
    check('the live attempt was made first', welcomePromptsFor(world, 'University City').length === 1,
      `prompts=${welcomePromptsFor(world, 'University City').length}`);
    tour.endTour();
  }

  // AMENDED Dec 8, 2026 (the drive-fixes build): W-08's
  // original premise — live fails + no shelf row → NO welcome
  // commits and the owed/cooldown path owns the start — is
  // the exact silence Erik's Dec 8 ruling overruled ("the
  // first neighborhood welcome intro should be forced even
  // if that's a one sentence hello variation"). The floor
  // gained rung 5, the micro-hello: the opening now resolves
  // WITH a situating hello, and the owed machinery stands
  // only behind a hello that itself fails to sound. The
  // suite pins the new law in the old suite's shape.
  suite('W-08 opening welcome: live fails + no shelf row → the micro-hello serves (rung 5; amended Dec 8, 2026)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    world.genStoryBehavior = () => {
      throw new Error('story quota tripped');
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    const played = welcomePlayed(world, 'welcome:university city');
    check('the micro-hello committed when neither live nor shelf could serve',
      played.length === 1 && played[0]?.payload.source === 'live',
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    const floors = world.eventsOf('welcome_floor_served');
    check('the floor filed the hello form',
      floors.length === 1 && floors[0]?.payload.form === 'hello',
      JSON.stringify(floors.map(e => e.payload)));
    check('the fallback and the floor both consulted the shelf before the hello',
      world.introFetches.join(',') === 'University City,University City', world.introFetches.join(','));
    check('the opening live attempt was made', welcomePromptsFor(world, 'University City').length === 1,
      `prompts=${welcomePromptsFor(world, 'University City').length}`);
    check('the hello sounded to completion',
      world.eventsOf('story_playback').some(e => e.payload.subject === 'welcome:university city' && e.payload.sounded === true));
    await world.clock.advance(200_000); // cross the 180 s owed cooldown
    check('no owed retry follows a sounded hello (the opening is discharged)',
      welcomePromptsFor(world, 'University City').length === 1,
      `prompts=${welcomePromptsFor(world, 'University City').length}`);
    check('the tour itself is unharmed', tour.view().phase === 'active', tour.view().phase);
    tour.endTour();
  }

  // ---------------------------------------------------------- SL story-landing fixes (Nov 1)
  // The Nov 1 field drive (Costa Verde / University City): a
  // landmark generated twice and dropped twice behind stacked
  // welcome + area serves, nested areas firing two welcome
  // routines. Five fixes, one suite each.
  const playbacksFor = (world, subject) =>
    world.eventsOf('story_playback').filter(e => e.payload.subject === subject);
  const dropsFor = (world, subject) =>
    world.eventsOf('story_dropped').filter(e => e.payload.subject === subject);
  const promptsFor = (world, fragment) =>
    world.genStoryPrompts.filter(p => p.includes(fragment));

  suite('SL-01 landmark displaces a WAITING welcome (deferral, not a drop)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: ['Alpha Park'],
      intros: [],
    });
    // The Tier-1 text is long, as befits a marquee telling (and so
    // the freshness judge still honors it after the queue drains —
    // the fit check is SL-05's subject, not this suite's).
    world.genStoryBehavior = prompt =>
      prompt.includes('Tier Tower')
        ? 'A very long story about a tall tower, told slowly and in full. '.repeat(24)
        : 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    const labels = watchLabels(world, tour);
    // Alpha (45 s library) is playing. Enter Clairemont: its live
    // welcome takes the WAITING slot behind Alpha.
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    check('the mid-tour welcome waits behind the playing story',
      tour.view().upNext === 'Welcome to Clairemont', `upNext=${tour.view().upNext}`);
    // A Tier-1 landmark appears: it must take the waiting slot.
    world.candidates = [makeCandidate('Tier Tower', { tier1: true, lat: UTC.lat + 0.004 })];
    tour.onPosition({ lat: UTC.lat + 0.0075, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(1_000);
    check('the Tier-1 landmark takes the waiting slot',
      tour.view().upNext === 'Tier Tower', `upNext=${tour.view().upNext}`);
    check('the playing story is never cut', labels.join(',') === 'Alpha Park', labels.join(','));
    check('the deferred welcome filed no story_dropped',
      dropsFor(world, 'welcome:clairemont').length === 0,
      JSON.stringify(dropsFor(world, 'welcome:clairemont').map(d => d.payload)));
    check('the deferred welcome is not heard-marked',
      !world.heard.includes('Welcome to Clairemont'), world.heard.join(' | '));
    await world.clock.advance(120_000);
    check('play order: Alpha completes, landmark next, welcome after',
      labels.slice(0, 3).join(',') === 'Alpha Park,Tier Tower,Welcome to Clairemont', labels.join(','));
    check('Alpha sounded to completion (never cut)',
      playbacksFor(world, 'alpha park').some(e => e.payload.completed === true),
      JSON.stringify(playbacksFor(world, 'alpha park').map(e => e.payload)));
    check('the welcome later serves and sounds exactly once',
      playbacksFor(world, 'welcome:clairemont').filter(e => e.payload.sounded === true).length === 1,
      JSON.stringify(playbacksFor(world, 'welcome:clairemont').map(e => e.payload)));
    check('the welcome is heard only after it sounds',
      world.heard.includes('Welcome to Clairemont'), world.heard.join(' | '));
    tour.endTour();
  }

  suite('SL-02 one orientation slot: a sounded welcome closes the area fallback');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['Clairemont'] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(90_000);
    check('the welcome sounded for the entered area',
      playbacksFor(world, 'welcome:clairemont').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:clairemont').map(e => e.payload)));
    check('no generic area story is ever committed for that area on this pass',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'area:clairemont').length === 0,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();
  }

  suite('SL-03 one orientation slot: an area story first discharges the entry welcome');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    let clairemontWelcomeAttempts = 0;
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Clairemont')) {
        clairemontWelcomeAttempts += 1;
        throw new Error('welcome generation down');
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(2_000);
    // A fresh serve cycle (the owed step stands down on its
    // cooldown) is what reaches the generic area story.
    tour.onPosition({ lat: UTC.lat + 0.007, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(30_000);
    check('the failed entry welcome was attempted once and re-owed',
      clairemontWelcomeAttempts === 1, `attempts=${clairemontWelcomeAttempts}`);
    check('the generic area story sounded in its place',
      playbacksFor(world, 'area:clairemont').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'area:clairemont').map(e => e.payload)));
    await world.clock.advance(200_000); // cross the 180 s welcome cooldown
    check('past the cooldown, the entry welcome is discharged — never retried',
      clairemontWelcomeAttempts === 1, `attempts=${clairemontWelcomeAttempts}`);
    check('the welcome never commits',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'welcome:clairemont').length === 0);
    tour.endTour();
  }

  suite('SL-04 nested areas: parent welcome deferred, matures on parent-only dwell');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      // The parent's intro is pinned on the parent's own entry
      // ground (+0.008, where this drive enters University
      // City), NOT at the shared default point: the Nov 16,
      // 2026 Day-12 correction judges a shelf welcome by
      // duration × speed from its pin, and the old fixture
      // conflated the child anchor and the parent pin at one
      // point — at maturity the driver is ~1,336 m from that
      // point, beyond a ~148 s telling's reach at 8 m/s
      // (~1,181 m), so the reach gate discharged a welcome the
      // deferral doctrine exists to serve. The deferral's
      // geometry is distance-from-CHILD (the nesting radius);
      // the parent pin belongs on parent ground. (The sharp
      // edge is real and recorded in the Day-12 report: a
      // production parent pin sitting on the child's ground
      // would expose the same discharge at surface pace.)
      intros: ['Costa Verde', { name: 'University City', lat: UTC.lat + 0.008, lng: UTC.lng }],
    });
    // The parent's generic area lane is down for this drive, so
    // the deferred WELCOME is the orientation voice under test
    // (the area-first composition is the next block).
    world.genStoryBehavior = prompt => {
      if (prompt.includes('University City') && !prompt.includes('NEIGHBORHOOD WELCOME')) {
        throw new Error('area lane down for University City');
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    world.area = { neighborhood: 'La Jolla', city: 'San Diego' };
    const audio = new FakeAudio(world.clock, okPolicy({ library: 20_000 }));
    const tour = world.makeTour(audio);
    tour.onPosition({ lat: 32.85, lng: -117.25, speedMps: 8, headingDeg: 180 });
    tour.start(false);
    await world.clock.advance(40_000); // opening welcome (La Jolla, live) done
    // Enter the child (Costa Verde) at the fixture anchor: its
    // shelf welcome sounds and becomes the nesting anchor.
    world.area = { neighborhood: 'Costa Verde', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(40_000);
    check('the child welcome sounded',
      playbacksFor(world, 'welcome:costa verde').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:costa verde').map(e => e.payload)));
    // Enter the parent ~890 m from the child anchor: nested —
    // the parent welcome must NOT fire.
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.008, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(30_000);
    check('the parent shelf was never consulted inside the child footprint',
      !world.introFetches.includes('University City'), world.introFetches.join(','));
    check('no parent welcome committed during the deferral',
      welcomePlayed(world, 'welcome:university city').length === 0,
      JSON.stringify(welcomePlayed(world, 'welcome:university city').map(e => e.payload)));
    // Move beyond the child radius (~1.34 km from the anchor),
    // still in the parent, and dwell past 75 s from entry.
    tour.onPosition({ lat: UTC.lat + 0.012, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    await world.clock.advance(45_000);
    check('after parent-only dwell, the parent welcome serves from the shelf',
      world.introFetches.includes('University City'), world.introFetches.join(','));
    check('the parent welcome sounds exactly once',
      playbacksFor(world, 'welcome:university city').filter(e => e.payload.sounded === true).length === 1,
      JSON.stringify(playbacksFor(world, 'welcome:university city').map(e => e.payload)));
    tour.endTour();
  }
  {
    // Composition with fix 2: if the parent's generic area story
    // DOES sound during the deferral window, it spends the
    // orientation slot and the deferred welcome is discharged —
    // one orientation voice for the entry, never two. (Nov 2:
    // University City carries NO intro in this block — since the
    // Clairemont/Bay Ho fix, an area WITH a shelf intro never
    // generates the generic area story at all, so this
    // composition now lives in the no-intro population, which is
    // where area stories still exist.)
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['Costa Verde'],
    });
    world.area = { neighborhood: 'La Jolla', city: 'San Diego' };
    const audio = new FakeAudio(world.clock, okPolicy({ library: 20_000 }));
    const tour = world.makeTour(audio);
    tour.onPosition({ lat: 32.85, lng: -117.25, speedMps: 8, headingDeg: 180 });
    tour.start(false);
    await world.clock.advance(40_000);
    world.area = { neighborhood: 'Costa Verde', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(40_000);
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.008, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(30_000);
    check('the generic area story sounded during the deferral window',
      playbacksFor(world, 'area:university city').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'area:university city').map(e => e.payload)));
    tour.onPosition({ lat: UTC.lat + 0.012, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(120_000); // dwell matures — but the slot is spent
    check('the deferred welcome never fires after the area story sounded',
      welcomePlayed(world, 'welcome:university city').length === 0,
      JSON.stringify(welcomePlayed(world, 'welcome:university city').map(e => e.payload)));
    check('the parent shelf was never consulted',
      !world.introFetches.includes('University City'), world.introFetches.join(','));
    tour.endTour();
  }

  suite('SL-05 fit check: no generation spent on a story that cannot land');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: ['Alpha Park'],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 100_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    // Alpha (100 s library) is playing with most of its run left.
    // Heading south: the Ruin is 3 km astern (already unlandable
    // at the projected start), the Plaza ~530 m ahead (landable).
    world.candidates = [
      makeCandidate('Alpha Park'),
      makeCandidate('Doomed Ruin', { lat: UTC.lat + 0.027 }),
      makeCandidate('Good Plaza', { lat: UTC.lat - 0.0048 }),
    ];
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(30_000);
    check('zero generation calls spent on the unlandable candidate',
      promptsFor(world, 'Doomed Ruin').length === 0,
      `prompts=${promptsFor(world, 'Doomed Ruin').length}`);
    check('the landable candidate is generated instead',
      promptsFor(world, 'Good Plaza').length >= 1,
      `prompts=${promptsFor(world, 'Good Plaza').length}`);
    check('the landable candidate commits',
      world.eventsOf('story_played').some(e => e.payload.subject === 'good plaza'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();
  }

  // (Fixture renamed Nov 14, 2026: the subject was "Munk
  // House" — under portal-or-nothing a house-named live
  // subject with no unheard payload in range must NOT
  // generate at all, which is a different suite's claim
  // (HP-4). The salvage mechanics tested here are
  // name-independent.)
  suite('SL-06 salvage: a judge-dropped live story serves later from its banked text');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: ['Alpha Park'],
      // A long text (~100 s+ estimated): the distance judge, not
      // the age gate, is the one that drops it (S-09's shape).
      genStoryBehavior: () => 'A very long story about a fine old house, told slowly and in full. '.repeat(24),
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 30_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    const labels = watchLabels(world, tour);
    // Alpha (30 s) is playing. The Munk Observatory story generates and
    // slots behind it.
    world.candidates = [makeCandidate('Munk Observatory', { lat: UTC.lat, lng: UTC.lng })];
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(2_000);
    check('the live story was generated once',
      promptsFor(world, 'Munk Observatory').length === 1, `prompts=${promptsFor(world, 'Munk Observatory').length}`);
    // Teleport 3 km north, heading away: at dequeue the judge
    // drops the story stale-behind, unheard.
    tour.onPosition({ lat: UTC.lat + 0.033, lng: UTC.lng, speedMps: 8, headingDeg: 0 });
    await world.clock.advance(45_000);
    check('the story was judge-dropped stale-behind',
      dropsFor(world, 'munk observatory').some(d => d.payload.reason === 'stale-behind'),
      JSON.stringify(dropsFor(world, 'munk observatory').map(d => d.payload)));
    check('the dropped story never sounded', !labels.includes('Munk Observatory'), labels.join(','));
    check('the dropped subject is not in the heard set',
      !world.heard.includes('Munk Observatory'), world.heard.join(' | '));
    // Re-approach the anchor: the banked text serves — no second
    // generation spend.
    tour.onPosition({ lat: UTC.lat + 0.001, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(30_000);
    check('no second generation on re-approach',
      promptsFor(world, 'Munk Observatory').length === 1, `prompts=${promptsFor(world, 'Munk Observatory').length}`);
    check('the salvaged story sounds on re-approach',
      playbacksFor(world, 'munk observatory').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'munk observatory').map(e => e.payload)));
    check('the subject joins the heard set only once it sounds',
      world.heard.includes('Munk Observatory'), world.heard.join(' | '));
    tour.endTour();
  }

  // ---------------------------------------------------------- WV two-variant welcomes (Nov 1)
  // First entry serves the GREETING intro; re-entries serve the
  // PLAIN intro. The plain rows are untouched; the greeting rows
  // are siblings at angle 'neighborhood_intro_greet'.
  suite('WV-01 first entry: the greeting variant serves, zero live generation');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['Clairemont'],
      greetIntros: ['Clairemont'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const played = welcomePlayed(world, 'welcome:clairemont');
    check('welcome committed exactly once', played.length === 1, `n=${played.length}`);
    check('the served variant is the greeting row (telemetry angle)',
      played[0]?.payload.angle === 'neighborhood_intro_greet', JSON.stringify(played[0]?.payload));
    check('the greeting audio is what played',
      audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/clairemont/neighborhood_intro-greet-v1.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('zero live generation for the first-entry welcome',
      welcomePromptsFor(world, 'Clairemont').length === 0,
      `prompts=${welcomePromptsFor(world, 'Clairemont').length}`);
    check('the greeting welcome sounded to completion',
      playbacksFor(world, 'welcome:clairemont').some(e => e.payload.sounded === true));
    tour.endTour();
  }

  suite('WV-02 re-entry: a cross-day-heard area with both variants serves PLAIN');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['Clairemont'],
      greetIntros: ['Clairemont'],
    });
    world.seams.fetchHeardTopics = async () => ['Clairemont'];
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const played = welcomePlayed(world, 'welcome:clairemont');
    check('welcome committed exactly once', played.length === 1, `n=${played.length}`);
    check('the served variant is the plain row (telemetry angle)',
      played[0]?.payload.angle === 'neighborhood_intro', JSON.stringify(played[0]?.payload));
    check('the plain audio is what played',
      audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/clairemont/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('the greeting audio never played for the heard area',
      !audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('neighborhood_intro-greet-v1.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('zero live generation — no alternate is minted when the plain row serves',
      welcomePromptsFor(world, 'Clairemont').length === 0,
      `prompts=${welcomePromptsFor(world, 'Clairemont').length}`);
    tour.endTour();
  }

  suite('WV-03 heard area WITHOUT a greeting variant: live alternate preserved');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['Clairemont'] });
    world.seams.fetchHeardTopics = async () => ['Clairemont'];
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const played = welcomePlayed(world, 'welcome:clairemont');
    check('the alternate welcome committed exactly once, sourced live',
      played.length === 1 && played[0]?.payload.source === 'live',
      JSON.stringify(played.map(e => e.payload)));
    check('a live welcome was generated for the heard area',
      welcomePromptsFor(world, 'Clairemont').length === 1,
      `prompts=${welcomePromptsFor(world, 'Clairemont').length}`);
    tour.endTour();
  }

  suite('WV-04 guard: an intro row never serves as a landmark story');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      // A place candidate whose key equals the area's key: the
      // library index carries the intro rows under that key, and
      // the generic candidate path must refuse them.
      candidates: [makeCandidate('Clairemont')],
      library: [],
      intros: ['Clairemont'],
      greetIntros: ['Clairemont'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const landmarkCommits = world
      .eventsOf('story_played')
      .filter(e => e.payload.subject === 'clairemont');
    check('no library-sourced landmark serve of the intro row',
      landmarkCommits.every(e => e.payload.source !== 'library'),
      JSON.stringify(landmarkCommits.map(e => e.payload)));
    check('no intro angle ever files under the place subject',
      landmarkCommits.every(
        e => e.payload.angle !== 'neighborhood_intro' && e.payload.angle !== 'neighborhood_intro_greet',
      ),
      JSON.stringify(landmarkCommits.map(e => e.payload)));
    check('no intro audio ever played as a place story',
      !audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('neighborhood_intro-greet-v1.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('WV-05 two days: a greet serve files the area heard; day two serves plain');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['Clairemont'],
      greetIntros: ['Clairemont'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    check('day one served the greeting variant',
      welcomePlayed(world, 'welcome:clairemont').some(
        e => e.payload.angle === 'neighborhood_intro_greet',
      ),
      JSON.stringify(welcomePlayed(world, 'welcome:clairemont').map(e => e.payload)));
    check('the greet telling is filed in the heard ledger under its welcome label',
      world.heard.includes('Welcome to Clairemont'), world.heard.join(' | '));
    tour.endTour();
    // Day two: a fresh tour; the cross-day ledger is yesterday's
    // recordHeard output, verbatim.
    resetLocalStorage();
    world.seams.fetchHeardTopics = async () => [...world.heard];
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    const audio2 = new FakeAudio(world.clock, okPolicy());
    const tour2 = world.makeTour(audio2);
    tour2.onPosition({ ...UTC, speedMps: 8, headingDeg: 180 });
    tour2.start(false);
    await world.clock.advance(40_000);
    const promptsBefore = world.genStoryPrompts.length;
    const commitsBefore = welcomePlayed(world, 'welcome:clairemont').length;
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour2.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const dayTwo = welcomePlayed(world, 'welcome:clairemont').slice(commitsBefore);
    check('day two commits the welcome exactly once', dayTwo.length === 1,
      JSON.stringify(dayTwo.map(e => e.payload)));
    check('day two serves the PLAIN variant',
      dayTwo[0]?.payload.angle === 'neighborhood_intro', JSON.stringify(dayTwo[0]?.payload));
    check('day two spends zero live generation on the welcome',
      world.genStoryPrompts.slice(promptsBefore).filter(p => p.includes('NEIGHBORHOOD WELCOME') && p.includes('Clairemont')).length === 0,
      `prompts=${world.genStoryPrompts.length - promptsBefore}`);
    tour2.endTour();
  }

  suite('WV-06 opening fallback: unheard start area serves the greeting variant');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['University City'],
      greetIntros: ['University City'],
    });
    // Live generation is down: the opening welcome must fall back
    // to the shelf — and the shelf's first-entry voice is the
    // greeting variant.
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME')) throw new Error('welcome generation down');
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    const played = welcomePlayed(world, 'welcome:university city');
    check('the opening welcome committed from the shelf',
      played.length === 1 && played[0]?.payload.source === 'library',
      JSON.stringify(played.map(e => e.payload)));
    check('the fallback variant is the greeting row',
      played[0]?.payload.angle === 'neighborhood_intro_greet', JSON.stringify(played[0]?.payload));
    check('the opening welcome sounded',
      playbacksFor(world, 'welcome:university city').some(e => e.payload.sounded === true));
    tour.endTour();
  }

  suite('WV-07 opening fallback: heard start area with variants serves PLAIN');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['University City'],
      greetIntros: ['University City'],
    });
    world.seams.fetchHeardTopics = async () => ['University City'];
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME')) throw new Error('welcome generation down');
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    const played = welcomePlayed(world, 'welcome:university city');
    check('the opening welcome committed from the shelf',
      played.length === 1 && played[0]?.payload.source === 'library',
      JSON.stringify(played.map(e => e.payload)));
    check('the fallback variant is the plain row for a heard intro',
      played[0]?.payload.angle === 'neighborhood_intro', JSON.stringify(played[0]?.payload));
    check('the opening welcome sounded (no owed/cooldown detour)',
      playbacksFor(world, 'welcome:university city').some(e => e.payload.sounded === true));
    await world.clock.advance(200_000); // past the welcome cooldown
    check('no owed retry ever minted a second live attempt',
      welcomePromptsFor(world, 'University City').length === 1,
      `prompts=${welcomePromptsFor(world, 'University City').length}`);
    tour.endTour();
  }

  // ---------------------------------------------------------- Q&A discharge + playback-failure rest (Nov 1 follow-on)
  // The Nov 1 evening drives: a Liberty Station question answered,
  // then the owed Liberty Station welcome firing one second
  // behind the answer (same subject twice); and Alice Clark
  // House served three times in ~2.5 minutes on failing audio.

  suite('QA-1 a question naming the area discharges its owed welcome');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: ['Alpha Park'],
      intros: ['Liberty Station'],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    const labels = watchLabels(world, tour);
    // Alpha (45 s library) is playing. Enter Liberty Station: its
    // shelf welcome takes the WAITING slot behind Alpha.
    world.area = { neighborhood: 'Liberty Station', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    check('the owed welcome waits behind the playing story',
      tour.view().upNext === 'Welcome to Liberty Station', `upNext=${tour.view().upNext}`);
    // The listener asks about the very place whose welcome waits.
    check('the question is accepted', tour.submitQuestion('What is Liberty Station?') === true);
    check('the waiting welcome is withdrawn at submission',
      tour.view().upNext !== 'Welcome to Liberty Station', `upNext=${tour.view().upNext}`);
    await world.clock.advance(180_000);
    check('the answer sounded', world.eventsOf('question_playback').some(e => e.payload.completed === true && e.payload.voice === 'gemini'),
      JSON.stringify(world.eventsOf('question_playback').map(e => e.payload)));
    check('the discharged welcome never sounds',
      !labels.includes('Welcome to Liberty Station'), labels.join(','));
    check('the discharged welcome never reaches the element',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('liberty-station/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('the withdrawal filed no story_dropped for the welcome',
      dropsFor(world, 'welcome:liberty station').length === 0,
      JSON.stringify(dropsFor(world, 'welcome:liberty station').map(d => d.payload)));
    check('no generic area story stacks behind the answer either',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'area:liberty station').length === 0,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the welcome is not in the heard ledger (it was never told)',
      !world.heard.includes('Welcome to Liberty Station'), world.heard.join(' | '));
    tour.endTour();
  }

  suite('QA-2 a question naming an unrelated place leaves the owed welcome standing');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: ['Alpha Park'],
      intros: ['Liberty Station'],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    const labels = watchLabels(world, tour);
    world.area = { neighborhood: 'Liberty Station', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    check('the owed welcome waits behind the playing story',
      tour.view().upNext === 'Welcome to Liberty Station', `upNext=${tour.view().upNext}`);
    check('the question is accepted', tour.submitQuestion('What is Balboa Park known for?') === true);
    check('the welcome still waits after an unrelated question',
      tour.view().upNext === 'Welcome to Liberty Station', `upNext=${tour.view().upNext}`);
    await world.clock.advance(240_000);
    check('the answer sounded', world.eventsOf('question_playback').some(e => e.payload.completed === true && e.payload.voice === 'gemini'));
    check('the welcome serves and sounds normally afterward',
      labels.includes('Welcome to Liberty Station'), labels.join(','));
    check('the welcome completes and is heard-filed as usual',
      playbacksFor(world, 'welcome:liberty station').some(e => e.payload.sounded === true) &&
        world.heard.includes('Welcome to Liberty Station'),
      world.heard.join(' | '));
    tour.endTour();
  }

  suite('QA-3 a question naming the area does not cut its PLAYING welcome');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['Liberty Station'],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 30_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Liberty Station', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(5_000);
    check('the welcome is playing when the question lands',
      tour.view().nowPlaying?.label === 'Welcome to Liberty Station',
      `nowPlaying=${tour.view().nowPlaying?.label}`);
    check('the question is accepted', tour.submitQuestion('Tell me about Liberty Station') === true);
    check('the playing welcome is not cut by the submission',
      tour.view().nowPlaying?.label === 'Welcome to Liberty Station',
      `nowPlaying=${tour.view().nowPlaying?.label}`);
    await world.clock.advance(180_000);
    check('the playing welcome completed',
      playbacksFor(world, 'welcome:liberty station').some(e => e.payload.completed === true),
      JSON.stringify(playbacksFor(world, 'welcome:liberty station').map(e => e.payload)));
    check('the welcome committed exactly once (no second orientation serve)',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'welcome:liberty station').length === 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('no generic area story follows it on this pass',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'area:liberty station').length === 0);
    check('the answer sounded behind the welcome',
      world.eventsOf('question_playback').some(e => e.payload.completed === true && e.payload.voice === 'gemini'));
    tour.endTour();
  }

  // (Fixture renamed Nov 14, 2026: the subject was "Fragile
  // House" — under portal-or-nothing its re-serve past the
  // rest radius would need an unheard payload, and its only
  // shelf neighbor is spent by then, so the recovery this
  // suite tests could never happen. The rest-radius
  // mechanics are name-independent.)
  suite('AF-1 an attempts-exhausted drop rests the subject until the driver moves on');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Fragile Tower'), makeCandidate('Steady Park')],
      library: ['Fragile Tower', 'Steady Park'],
    });
    let failFragile = true;
    const audio = new FakeAudio(world.clock, ({ cls, src }) =>
      failFragile && cls === 'library' && typeof src === 'string' && src.includes('fragile-tower')
        ? { action: 'reject', name: 'NotSupportedError' }
        : { action: 'ok', durationMs: DUR[cls] ?? 5000 });
    const { tour } = await healthyOpening(world, audio);
    await world.clock.advance(30_000);
    check('the failing story dropped attempts-exhausted',
      dropsFor(world, 'fragile tower').some(d => d.payload.reason === 'attempts-exhausted'),
      JSON.stringify(dropsFor(world, 'fragile tower').map(d => d.payload)));
    check('the rested subject was committed exactly once at this spot',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'fragile tower').length === 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the other candidate served in its place',
      playbacksFor(world, 'steady park').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'steady park').map(e => e.payload)));
    check('the failed subject is not heard-filed',
      !world.heard.includes('Fragile Tower'), world.heard.join(' | '));
    // A nudge that triggers serve cycles but stays inside the
    // 250 m rest radius: the subject must remain rested.
    tour.onPosition({ lat: UTC.lat + 0.002, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(30_000);
    check('still rested after in-radius serve cycles',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'fragile tower').length === 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    // Beyond the radius, with the failure gone, the subject is
    // eligible again and lands.
    failFragile = false;
    tour.onPosition({ lat: UTC.lat + 0.005, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    check('past the radius the subject serves again',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'fragile tower').length === 2,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the recovered serve sounds to completion',
      playbacksFor(world, 'fragile tower').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'fragile tower').map(e => e.payload)));
    check('the subject is heard-filed only after it sounds',
      world.heard.includes('Fragile Tower'), world.heard.join(' | '));
    tour.endTour();
  }

  // ---------------------------------------------------------- HF hosted filler tier (Nov 2, 2026)
  suite('HF-1 hosted preferred when pinned and ready; legacy pair is the fallback after');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      fillers: ['San Diego Weather Patterns'],
      hostedFillers: ['The Table Stories', 'Water Stories'],
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour, runs } = await healthyOpening(world, audio, BALBOA);
    await world.clock.advance(30_000);
    const fp = world.eventsOf('filler_played');
    check('a filler fires in silence with hosted rows present', fp.length >= 1, JSON.stringify(fp.map(f => f.payload)));
    if (fp.length >= 1) {
      check('the first fire is a HOSTED segment (matched=hosted)', fp[0].payload.matched === 'hosted', JSON.stringify(fp[0].payload));
      check('the hosted title is one of the hosted pool', ['The Table Stories', 'Water Stories'].includes(fp[0].payload.title), fp[0].payload.title);
      check('hosted files region=null (location-agnostic)', fp[0].payload.region === null, `region=${fp[0].payload.region}`);
    }
    const seq = kindSeq(runs);
    const firstFiller = seq.indexOf('filler');
    check('no bridge precedes the hosted segment (it carries its own lead-in)',
      firstFiller >= 0 && !seq.slice(0, firstFiller).includes('bridge'), seq.join(','));
    await world.clock.advance(150_000);
    const fpAll = world.eventsOf('filler_played');
    check('both hosted segments serve before any legacy filler', fpAll.length >= 3 && fpAll[0].payload.matched === 'hosted' && fpAll[1].payload.matched === 'hosted', JSON.stringify(fpAll.map(f => f.payload)));
    if (fpAll.length >= 3) {
      check('once the hosted pool is spent, the legacy pair takes over', fpAll[2].payload.title === 'San Diego Weather Patterns' && fpAll[2].payload.matched !== 'hosted', JSON.stringify(fpAll[2].payload));
    }
    tour.endTour();
  }

  suite('HF-2 legacy fallback when no hosted segment is ready (pins failed)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      fillers: ['San Diego Weather Patterns', 'The Kumeyaay Homeland'],
      hostedFillers: ['The Table Stories'],
      hostedPinFails: true,
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour, runs } = await healthyOpening(world, audio, BALBOA);
    await world.clock.advance(30_000);
    const fp = world.eventsOf('filler_played');
    check('a filler still fires when hosted pins fail', fp.length >= 1, JSON.stringify(fp.map(f => f.payload)));
    if (fp.length >= 1) {
      check('the fire is the legacy pair, not hosted', fp[0].payload.matched !== 'hosted' && ['San Diego Weather Patterns', 'The Kumeyaay Homeland'].includes(fp[0].payload.title), JSON.stringify(fp[0].payload));
    }
    const seq = kindSeq(runs);
    check('the legacy pair keeps its bridge', seq.indexOf('bridge') >= 0 && seq.indexOf('filler') === seq.indexOf('bridge') + 1, seq.join(','));
    check('no hosted audio reached the device', ![...world.cache.keys()].some(k => k.includes('fillers/hosted/')), [...world.cache.keys()].join(','));
    tour.endTour();
  }

  suite('HF-3 hosted never cuts a playing story');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      fillers: [],
      hostedFillers: ['The Table Stories'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    await world.clock.advance(120_000);
    const pb = playbackFor(world, 'balboa park');
    check('the library story sounded to completion (never cut by the hosted lane)',
      pb !== undefined && pb.payload.sounded === true && pb.payload.completed === true, JSON.stringify(pb?.payload));
    const playedIdx = world.eventsOf('story_played').map(e => e.payload.subject).indexOf('balboa park');
    const pbEvent = world.eventsOf('story_playback')[playedIdx];
    const fp = world.eventsOf('filler_played');
    check('the hosted lane did fire later, into genuine silence', fp.length >= 1 && fp[0].payload.matched === 'hosted', JSON.stringify(fp.map(f => f.payload)));
    if (fp.length >= 1 && pbEvent) {
      check('the first hosted fire starts only after the story settled', fp[0].at >= pbEvent.at, `filler_at=${fp[0].at} story_settled_at=${pbEvent.at}`);
    }
    tour.endTour();
  }

  suite('HF-4 silence trigger timing unchanged with the hosted tier armed (10 s)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      fillers: [],
      hostedFillers: ['The Table Stories', 'Water Stories'],
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, BALBOA);
    // Measure the F9 re-arm window: from the last poll where the
    // first hosted segment was still sounding to the first poll
    // where the second one starts. That window is pure true
    // silence, so it isolates the 10 s trigger from opening
    // transaction timing.
    let firstLabel = null;
    let secondStartAt = null;
    let lastBusyAt = null;
    world.clock.setInterval(() => {
      const np = tour.view().nowPlaying;
      if (np === null) return;
      if (np.kind === 'filler') {
        if (firstLabel === null) {
          firstLabel = np.label;
        } else if (np.label !== firstLabel && secondStartAt === null) {
          secondStartAt = world.clock.now();
          return;
        }
      }
      if (secondStartAt === null) lastBusyAt = world.clock.now();
    }, 200);
    for (let i = 0; i < 300 && secondStartAt === null; i++) {
      await world.clock.advance(1_000);
    }
    check('a second hosted segment fires after the first (re-arm path exercised)', secondStartAt !== null, `secondStartAt=${secondStartAt}`);
    if (secondStartAt !== null && lastBusyAt !== null) {
      const gapMs = secondStartAt - lastBusyAt;
      check('the fire waits ~10 s of true silence (not sooner, not doubled)', gapMs >= 9_500 && gapMs <= 13_500, `gap=${gapMs}ms`);
    }
    tour.endTour();
  }

  suite('HF-5 hosted spent discipline, working-set pin cap, background top-up');
  {
    // No immediate repeat, then stand-down when the hosted pool is spent.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      fillers: [],
      hostedFillers: ['The Table Stories', 'Water Stories', 'Lost San Diego Stories'],
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio, BALBOA);
    await world.clock.advance(180_000);
    const fp = world.eventsOf('filler_played');
    check('all three hosted segments serve', fp.length === 3, JSON.stringify(fp.map(f => f.payload.title)));
    check('no hosted subject repeats', new Set(fp.map(f => f.payload.title)).size === fp.length, JSON.stringify(fp.map(f => f.payload.title)));
    await world.clock.advance(60_000);
    check('hosted pool spent → lane stands down', world.eventsOf('filler_played').length === 3, `count=${world.eventsOf('filler_played').length}`);
    tour.endTour();
  }
  {
    // Pin cap: 20 hosted rows, only the ~14-segment working set is
    // pinned at start; spending below the ready floor tops up.
    resetLocalStorage();
    const titles = Array.from({ length: 20 }, (_, i) => `Hosted Segment ${i + 1}`);
    const world = makeWorld(Tour, {
      candidates: [],
      fillers: [],
      hostedFillers: titles,
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio, BALBOA);
    const hostedCached = () => [...world.cache.keys()].filter(k => k.includes('fillers/hosted/')).length;
    check('working set pinned at tour start is the capped slice (14 of 20)', hostedCached() === 14, `cached=${hostedCached()}`);
    await world.clock.advance(300_000);
    const fp = world.eventsOf('filler_played');
    check('hosted segments keep serving from the working set', fp.length >= 9, `count=${fp.length}`);
    check('background top-up pinned beyond the initial working set', hostedCached() === 20, `cached=${hostedCached()}`);
    tour.endTour();
  }

  // ---------------------------------------------------------- AG-01 tester access gate
  // The gate is a UI-layer concern (App renders the shell only after
  // it passes — the harness has no React/bootstrap seam), but its
  // decision module is pure and lives in src/core, so its semantics
  // are exercised here against the harness's fake localStorage:
  // locked by default, wrong/case-mangled/empty codes rejected and
  // persisting nothing, the shared code unlocking + persisting.
  suite('AG-01 tester access gate: locked by default, code unlocks + persists');
  {
    const { isTesterUnlocked, tryTesterUnlock, TESTER_ACCESS_CODE } = accessGate;
    resetLocalStorage();
    check('locked on a fresh device', isTesterUnlocked() === false);
    check('wrong code rejected', tryTesterUnlock('wrong-code') === false);
    check('wrong code persists nothing (still locked)', isTesterUnlocked() === false);
    check('code is case-sensitive (Coast619 rejected)', tryTesterUnlock('Coast619') === false);
    check('empty code rejected', tryTesterUnlock('') === false);
    check('shared code is the spec value', TESTER_ACCESS_CODE === 'coast619', TESTER_ACCESS_CODE);
    check('correct code unlocks (paste whitespace tolerated)', tryTesterUnlock(' coast619 ') === true);
    check('unlock persists on the device', isTesterUnlocked() === true);
    resetLocalStorage();
    check('cleared storage locks again', isTesterUnlocked() === false);
  }

  // ---------------------------------------------------------- A: Clairemont / Bay Ho fixes (Nov 2)
  // Field evidence (published build, Nov 2 afternoon): in
  // Clairemont — whose shelf is intro + greeting variant ONLY —
  // the library welcome completed and a LIVE generic area story
  // ('The story of Clairemont') completed two minutes later: the
  // same overview twice, the area story having been generated
  // 146 s before the welcome served. And in Bay Ho — ZERO shelf
  // rows — the live welcome's ~85 s pipeline at 21.6 m/s sounded
  // 1,616 m past its subject. Three fixes: (1) no generic live
  // area story for an area that HAS a shelf intro; (2) a queued
  // live area story whose area's orientation slot a welcome has
  // since spent is discharged at dequeue, its text salvaged;
  // (3) live welcomes are fit-gated (pre-generation projection +
  // play-time reach), shelf welcomes exempt.

  suite('A1 shelf-intro area: zero live area-story generation (unheard + cross-day heard)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['Clairemont'] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(90_000);
    check('the shelf welcome sounded for the entered area',
      playbacksFor(world, 'welcome:clairemont').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:clairemont').map(e => e.payload)));
    check('zero live area-story generation calls for the intro area',
      promptsFor(world, 'AREA STORY').length === 0,
      `prompts=${promptsFor(world, 'AREA STORY').length}`);
    check('no area story ever committed for the area',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'area:clairemont').length === 0);
    tour.endTour();
  }
  {
    // Heard state is not a back door: a cross-day-heard intro
    // area (greeting variant on the shelf, so the re-entry
    // welcome is the plain row) still gets NO generic area
    // story — and spends no generation on the area at all.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['Clairemont'],
      greetIntros: ['Clairemont'],
    });
    world.seams.fetchHeardTopics = async () => ['Clairemont'];
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(90_000);
    check('the re-entry (plain) welcome sounded for the heard area',
      playbacksFor(world, 'welcome:clairemont').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:clairemont').map(e => e.payload)));
    check('zero live area-story generation calls for the heard intro area',
      promptsFor(world, 'AREA STORY').length === 0,
      `prompts=${promptsFor(world, 'AREA STORY').length}`);
    check('zero welcome generation calls either (the plain row served)',
      welcomePromptsFor(world, 'Clairemont').length === 0,
      `prompts=${welcomePromptsFor(world, 'Clairemont').length}`);
    tour.endTour();
  }

  suite('A2 orientation race: queued area story discharged at dequeue, text salvaged; the return pass serves nothing (rest-of-drive dedupe, Nov 20, 2026)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    const AREA_TEXT = 'AREA-TEXT the whole story of the Clairemont mesa, its grids and its canyons. '.repeat(2);
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Clairemont')) {
        // The welcome's generation is SLOW (6 s): the window in
        // which the race opens. The text is a full paragraph
        // (~54 s of speech, as a real generated welcome runs):
        // at 8 m/s its reach still covers the ground the ship
        // covers while it is being made, so it lands and sounds.
        return new Promise(res =>
          world.clock.setTimeout(
            () => res('A generated welcome to Clairemont, told warmly at the curb. '.repeat(12)),
            6_000,
          ),
        );
      }
      if (prompt.includes('AREA STORY')) {
        // The area story's generation is SLOWER (22 s): it
        // completes into a world where the welcome has sounded.
        return new Promise(res => world.clock.setTimeout(() => res(AREA_TEXT), 22_000));
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    // Enter Clairemont the moment the opening welcome has
    // sounded: the player is idle but the silence lane has not
    // yet fired a filler into the window the race needs.
    const tour = await startAt(world, audio, UTC);
    for (
      let i = 0;
      i < 40 &&
      !world.eventsOf('story_playback').some(
        e => e.payload.subject === 'welcome:university city' && e.payload.sounded,
      );
      i++
    ) {
      await world.clock.advance(1_000);
    }
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    // Let the area update land and the welcome's generation
    // begin (it completes at +6 s), then a >200 m movement step
    // (the serve cycle's trigger threshold) inside that window
    // reaches the area fallback: the generic area story starts
    // generating while the welcome is still being made — the
    // field race's exact shape.
    await world.clock.advance(1_000);
    tour.onPosition({ lat: UTC.lat + 0.007, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    check('the welcome sounded (it won the orientation slot)',
      playbacksFor(world, 'welcome:clairemont').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:clairemont').map(e => e.payload)));
    check('the area story was generated exactly once (no regeneration loop)',
      world.genStoryPrompts.filter(p => p.includes('AREA STORY') && p.includes('Clairemont')).length === 1,
      `prompts=${world.genStoryPrompts.filter(p => p.includes('AREA STORY') && p.includes('Clairemont')).length}`);
    check('the area story never sounded on the welcome’s pass',
      !playbacksFor(world, 'area:clairemont').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'area:clairemont').map(e => e.payload)));
    check('the area story filed story_dropped as orientation-spent',
      dropsFor(world, 'area:clairemont').length === 1 &&
        dropsFor(world, 'area:clairemont')[0]?.payload.reason === 'orientation-spent',
      JSON.stringify(dropsFor(world, 'area:clairemont').map(e => e.payload)));
    check('the area subject stayed unheard',
      !world.heard.includes('The story of Clairemont'), world.heard.join(' | '));
    check('the generated text was salvaged into the private buffer',
      tour['buffer'].get('area:clairemont')?.text === AREA_TEXT,
      tour['buffer'].get('area:clairemont')?.text?.slice(0, 40) ?? 'none');
    const areaCommitsPass1 = world.eventsOf('story_played').filter(e => e.payload.subject === 'area:clairemont').length;
    // A later pass (leave, return — each leg >300 m, the area
    // re-resolution threshold): the area is welcomed already, so
    // no new welcome is owed. Before Nov 20, 2026 the per-pass
    // slot re-opened here and the BANKED text voiced the area
    // story; Erik's rest-of-drive dedupe ruling (gate Item 7a)
    // closes that: the welcome sounded this drive, so the area
    // story stands down on the return pass too — no serve, and
    // (the generation check below) no new spend.
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.011, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(10_000);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(90_000);
    check('on the return pass the banked area text does NOT serve (rest-of-drive dedupe)',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'area:clairemont').length === areaCommitsPass1 &&
        !playbacksFor(world, 'area:clairemont').some(e => e.payload.sounded === true),
      JSON.stringify(world.eventsOf('story_played').filter(e => e.payload.subject === 'area:clairemont').map(e => e.payload)));
    check('still exactly one Clairemont area-story generation (the bank paid, not a new spend)',
      world.genStoryPrompts.filter(p => p.includes('AREA STORY') && p.includes('Clairemont')).length === 1,
      `prompts=${world.genStoryPrompts.filter(p => p.includes('AREA STORY') && p.includes('Clairemont')).length}`);
    tour.endTour();
  }

  suite('A3 Bay Ho acceptance: live welcome outrun at freeway speed discharges silently');
  {
    resetLocalStorage();
    const LJ = { lat: 32.85, lng: -117.25 };
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: LJ.lat, lng: LJ.lng })],
      library: [{ name: 'Alpha Park', lat: LJ.lat, lng: LJ.lng }],
      intros: [],
    });
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Bay Ho')) {
        // The field pipeline: ~25 s of text generation (the
        // field case measured 26.7 s fetch + 25.8 s synth).
        return new Promise(res =>
          world.clock.setTimeout(
            () =>
              res(
                'Welcome to Bay Ho, a small bayside neighborhood above the bay, ' +
                  'where the streets step down toward the water and the evening light comes in low over the marina.',
              ),
            25_000,
          ),
        );
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy({ library: 60_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio, LJ);
    // Enter Bay Ho at 21.6 m/s (the field speed) with Alpha
    // (60 s) still playing: the welcome generates into the
    // waiting slot and is judged only when Alpha ends — by then
    // the ship is ~900 m past the anchor, beyond the reach of a
    // ~30 s telling at this speed.
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    let lat = LJ.lat + 0.01;
    tour.onPosition({ lat, lng: LJ.lng, speedMps: 21.6, headingDeg: 180 });
    for (let i = 0; i < 48; i++) {
      await world.clock.advance(5_000);
      lat += 0.00097; // 21.6 m/s × 5 s ≈ 108 m per step
      tour.onPosition({ lat, lng: LJ.lng, speedMps: 21.6, headingDeg: 180 });
    }
    check('the live welcome was generated exactly once (no retry loop after discharge)',
      welcomePromptsFor(world, 'Bay Ho').length === 1,
      `prompts=${welcomePromptsFor(world, 'Bay Ho').length}`);
    check('the outrun welcome never sounded',
      !playbacksFor(world, 'welcome:bay ho').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:bay ho').map(e => e.payload)));
    check('the discharge filed no story_dropped for the welcome',
      dropsFor(world, 'welcome:bay ho').length === 0,
      JSON.stringify(dropsFor(world, 'welcome:bay ho').map(e => e.payload)));
    check('the welcome is not heard-marked',
      !world.heard.includes('Welcome to Bay Ho'), world.heard.join(' | '));
    tour.endTour();
  }

  suite('A4 long-tail lane intact: live welcome for a zero-row area still lands at low speed');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    let lat = UTC.lat + 0.004;
    tour.onPosition({ lat, lng: UTC.lng, speedMps: 1.2, headingDeg: 180 });
    for (let i = 0; i < 12; i++) {
      await world.clock.advance(5_000);
      lat += 0.00005; // 1.2 m/s × 5 s = 6 m per step — dwelling pace
      tour.onPosition({ lat, lng: UTC.lng, speedMps: 1.2, headingDeg: 180 });
    }
    check('the live welcome generated once and sounded',
      welcomePromptsFor(world, 'Bay Ho').length === 1 &&
        playbacksFor(world, 'welcome:bay ho').some(e => e.payload.sounded === true),
      `prompts=${welcomePromptsFor(world, 'Bay Ho').length} played=${JSON.stringify(playbacksFor(world, 'welcome:bay ho').map(e => e.payload))}`);
    check('the welcome completed (not cut by its own gate)',
      playbacksFor(world, 'welcome:bay ho').some(e => e.payload.completed === true),
      JSON.stringify(playbacksFor(world, 'welcome:bay ho').map(e => e.payload)));
    tour.endTour();
  }

  suite('A5 fit gate scope: shelf welcome judged by the same reach as a live one — inside it at this geometry; opening doctrine unchanged');
  {
    // The A3 geometry with a SHELF welcome: it waits behind the
    // same 60 s story at the same 21.6 m/s and is judged >1 km
    // from its pin — and sounds. As built in Nov 2 the doctrine
    // was exemption ("a shelf welcome is instant and anchored;
    // the fit gate binds live generation only"); Nov 16, 2026
    // (Day-12 correction) replaced exemption with ONE reach
    // geometry for every welcome: this fixture's ~136 s telling
    // at 21.6 m/s reaches ~2,940 m, so the welcome is judged by
    // the same test that discharges a live one and is inside
    // it. (391e470's flat 1,600 m cut would also have passed
    // it; D12-1/D12-4 pin where the two rules differ.) The
    // intro is pinned at the entry point, on the driven
    // ground, so this fixture judges the welcome inside its
    // reach.
    resetLocalStorage();
    const LJ = { lat: 32.85, lng: -117.25 };
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: LJ.lat, lng: LJ.lng })],
      library: [{ name: 'Alpha Park', lat: LJ.lat, lng: LJ.lng }],
      intros: [{ name: 'Clairemont', lat: LJ.lat + 0.01, lng: LJ.lng }],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 60_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio, LJ);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    let lat = LJ.lat + 0.01;
    tour.onPosition({ lat, lng: LJ.lng, speedMps: 21.6, headingDeg: 180 });
    for (let i = 0; i < 24; i++) {
      await world.clock.advance(5_000);
      lat += 0.00097;
      tour.onPosition({ lat, lng: LJ.lng, speedMps: 21.6, headingDeg: 180 });
    }
    check('the shelf welcome sounded under the geometry that discharges a live one',
      playbacksFor(world, 'welcome:clairemont').some(
        e => e.payload.sounded === true && e.payload.source === 'library',
      ),
      JSON.stringify(playbacksFor(world, 'welcome:clairemont').map(e => e.payload)));
    check('the staleness gate never fired (inside its reach)',
      world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    tour.endTour();
  }
  {
    // Opening doctrine, zero-row start area: live is attempted
    // first and sounds (the gate does not reach the opening's
    // live attempt at the origin).
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    check('the opening welcome attempted live generation for the zero-row start area',
      welcomePromptsFor(world, 'University City').length >= 1,
      `prompts=${welcomePromptsFor(world, 'University City').length}`);
    check('the opening welcome sounded, sourced live',
      playbacksFor(world, 'welcome:university city').some(
        e => e.payload.sounded === true && e.payload.source === 'live',
      ),
      JSON.stringify(playbacksFor(world, 'welcome:university city').map(e => e.payload)));
    tour.endTour();
  }
  {
    // Opening doctrine, shelf start area with live generation
    // down: the stored intro is the fallback and sounds.
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['University City'] });
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME')) throw new Error('welcome generation down');
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    check('the opening welcome fell back to the shelf intro and sounded',
      playbacksFor(world, 'welcome:university city').some(
        e => e.payload.sounded === true && e.payload.source === 'library',
      ),
      JSON.stringify(playbacksFor(world, 'welcome:university city').map(e => e.payload)));
    tour.endTour();
  }

  // ---------------------------------------------------------- PB: pass-by conversion (Nov 5)
  // Field evidence (tour 8b65691c, Nov 5): the live Bay Ho
  // welcome took ~71 s to generate, waited 83 s in queue, and
  // sounded 2,308 m past its anchor — arrival language for a
  // ~65 s freeway pass. The fix is measured-exit conversion:
  // when the area resolves onward at freeway speed before the
  // telling lands (generation start / text landing / while
  // waiting), the welcome is re-told as a short past-tense
  // PASS-BY (20 s class), never as an arrival. Below freeway
  // speed nothing converts; shelf welcomes never convert.
  // A3 re-check (recorded per the scope): A3's world never
  // resolves a SECOND area while its welcome waits — the area
  // stays Bay Ho for the whole run — so no checkpoint can
  // fire there and A3 stands UNCHANGED above (discharge, not
  // conversion, remains its expectation).

  const passbyPromptsFor = (world, name) =>
    world.genStoryPrompts.filter(p => p.includes('NEIGHBORHOOD PASS-BY') && p.includes(name));
  const countPacksFor = (world, name) => {
    let n = 0;
    const orig = world.seams.buildFactPack;
    world.seams.buildFactPack = async (candidate, area, nearby) => {
      if (candidate?.name === name) n += 1;
      return orig(candidate, area, nearby);
    };
    return () => n;
  };
  const PB_ARRIVAL =
    'Bay Ho began as a bayside grid of small lots stepped above Mission Bay. ' +
    'Its streets were cut for families who wanted the water close and the city closer, and the neighborhood grew up quiet between the freeway and the shore. '.repeat(2);
  const PB_PASSBY =
    'That was Bay Ho — the little bayside grid above Mission Bay, gone in about a minute at this speed. ' +
    'It grew up quiet between the freeway and the shore. The road is already into what comes next.';
  const pbBehavior = world => prompt => {
    if (prompt.includes('AREA STORY')) {
      // The generic area lane stays out of these scenarios:
      // its generation hangs (never lands an item).
      return new Promise(res =>
        world.clock.setTimeout(
          () => res('A generated area story that lands far too late to matter. '.repeat(3)),
          600_000,
        ),
      );
    }
    if (prompt.includes('NEIGHBORHOOD PASS-BY') && prompt.includes('Bay Ho')) {
      return new Promise(res => world.clock.setTimeout(() => res(PB_PASSBY), 2_000));
    }
    if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Bay Ho')) {
      // The field pipeline's shape: ~30 s of text generation.
      return new Promise(res => world.clock.setTimeout(() => res(PB_ARRIVAL), 30_000));
    }
    return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
  };

  suite('PB-1 Nov 5 replay: exit during the queue converts the waiting welcome; the pass-by sounds and completes');
  {
    resetLocalStorage();
    const LJ = { lat: 32.85, lng: -117.25 };
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: LJ.lat, lng: LJ.lng })],
      library: [{ name: 'Alpha Park', lat: LJ.lat, lng: LJ.lng }],
      intros: [],
    });
    const packsForBayHo = countPacksFor(world, 'Bay Ho');
    world.genStoryBehavior = pbBehavior(world);
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio, LJ);
    // Enter Bay Ho at 29.8 m/s with Alpha (90 s) occupying the
    // channel: the welcome generates (~30 s) into the waiting
    // slot behind it — the field case's shape.
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    let lat = LJ.lat + 0.01;
    tour.onPosition({ lat, lng: LJ.lng, speedMps: 29.8, headingDeg: 180 });
    await world.clock.advance(35_000); // the arrival text has landed; the item waits
    tour.onPosition({ lat: (lat += 0.004), lng: LJ.lng, speedMps: 29.8, headingDeg: 180 });
    check('before the exit: one arrival generation, no pass-by generation',
      welcomePromptsFor(world, 'Bay Ho').length === 1 && passbyPromptsFor(world, 'Bay Ho').length === 0,
      `arrival=${welcomePromptsFor(world, 'Bay Ho').length} passby=${passbyPromptsFor(world, 'Bay Ho').length}`);
    // The exit: the area resolves onward while the welcome
    // waits — checkpoint 3 withdraws it and re-tells it.
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    tour.onPosition({ lat: (lat += 0.004), lng: LJ.lng, speedMps: 29.8, headingDeg: 180 });
    for (let i = 0; i < 16; i++) {
      await world.clock.advance(10_000);
      tour.onPosition({ lat: (lat += 0.0027), lng: LJ.lng, speedMps: 29.8, headingDeg: 180 });
    }
    check('exactly one pass-by re-roll followed the exit',
      passbyPromptsFor(world, 'Bay Ho').length === 1,
      `passby=${passbyPromptsFor(world, 'Bay Ho').length}`);
    check('the re-roll reused the arrival fact pack (one pack build for Bay Ho)',
      packsForBayHo() === 1, `packs=${packsForBayHo()}`);
    const played = welcomePlayed(world, 'welcome:bay ho');
    check('the welcome committed twice: the arrival item, then the converted one',
      played.length === 2 && played[0]?.payload.framing === null && played[1]?.payload.framing === 'passby',
      JSON.stringify(played.map(e => e.payload)));
    const pbs = playbacksFor(world, 'welcome:bay ho');
    check('exactly one welcome playback: the pass-by, sounded and completed',
      pbs.length === 1 && pbs[0]?.payload.sounded === true && pbs[0]?.payload.completed === true &&
        pbs[0]?.payload.framing === 'passby',
      JSON.stringify(pbs.map(e => e.payload)));
    check('no story_dropped filed for the welcome (withdrawal + conversion are silent)',
      dropsFor(world, 'welcome:bay ho').length === 0,
      JSON.stringify(dropsFor(world, 'welcome:bay ho').map(e => e.payload)));
    check('the pass counts as welcomed (the converted telling was heard)',
      world.heard.includes('Welcome to Bay Ho'), world.heard.join(' | '));
    // Scope pin for the Day-12 correction's pierce (Nov 16,
    // 2026): production constructs reserved:true at exactly
    // two sites, both welcomes (the live item and the shelf
    // item in tour.ts), so no non-welcome reserved item exists
    // to simulate — the pierce is keyed on the welcome subject
    // and the non-passby framing, and this reserved item,
    // sounding ~5 km past its anchor under the pass-by
    // framing, is the constructible proof that the reserved
    // exemption still governs everything the pierce does not
    // name: the staleness arm never fired on it.
    check('the staleness pierce never fired on the reserved pass-by item',
      world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    tour.endTour();
  }

  suite('PB-2 exit during generation: checkpoint 2 re-rolls once, from the same pack');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    const packsForBayHo = countPacksFor(world, 'Bay Ho');
    world.genStoryBehavior = prompt => {
      if (prompt.includes('AREA STORY')) {
        return new Promise(res =>
          world.clock.setTimeout(() => res('A generated area story that lands far too late. '.repeat(3)), 600_000),
        );
      }
      if (prompt.includes('NEIGHBORHOOD PASS-BY') && prompt.includes('Bay Ho')) {
        return new Promise(res => world.clock.setTimeout(() => res(PB_PASSBY), 2_000));
      }
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Bay Ho')) {
        return new Promise(res => world.clock.setTimeout(() => res(PB_ARRIVAL), 20_000));
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    let lat = UTC.lat + 0.01;
    tour.onPosition({ lat, lng: UTC.lng, speedMps: 29.8, headingDeg: 180 });
    await world.clock.advance(8_000); // generation in flight (lands at +20 s)
    // The exit lands mid-generation.
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    tour.onPosition({ lat: (lat += 0.004), lng: UTC.lng, speedMps: 29.8, headingDeg: 180 });
    await world.clock.advance(60_000);
    check('one arrival generation + exactly one pass-by re-roll',
      welcomePromptsFor(world, 'Bay Ho').length === 1 && passbyPromptsFor(world, 'Bay Ho').length === 1,
      `arrival=${welcomePromptsFor(world, 'Bay Ho').length} passby=${passbyPromptsFor(world, 'Bay Ho').length}`);
    check('the re-roll reused the same fact pack (one pack build for Bay Ho)',
      packsForBayHo() === 1, `packs=${packsForBayHo()}`);
    const pbs = playbacksFor(world, 'welcome:bay ho');
    check('the converted pass-by sounded and completed; no arrival playback exists',
      pbs.length === 1 && pbs[0]?.payload.sounded === true && pbs[0]?.payload.completed === true &&
        pbs[0]?.payload.framing === 'passby',
      JSON.stringify(pbs.map(e => e.payload)));
    check('the pass counts as welcomed',
      world.heard.includes('Welcome to Bay Ho'), world.heard.join(' | '));
    tour.endTour();
  }

  suite('PB-3 still-inside control: no exit, no conversion, the arrival welcome sounds verbatim');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Bay Ho')) {
        return new Promise(res => world.clock.setTimeout(() => res(PB_ARRIVAL), 5_000));
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    let lat = UTC.lat + 0.01;
    tour.onPosition({ lat, lng: UTC.lng, speedMps: 29.8, headingDeg: 180 });
    for (let i = 0; i < 10; i++) {
      await world.clock.advance(10_000);
      tour.onPosition({ lat: (lat += 0.0027), lng: UTC.lng, speedMps: 29.8, headingDeg: 180 });
    }
    check('zero pass-by generations on the normal path (no spend regression)',
      passbyPromptsFor(world, 'Bay Ho').length === 0,
      `passby=${passbyPromptsFor(world, 'Bay Ho').length}`);
    const pbs = playbacksFor(world, 'welcome:bay ho');
    check('the arrival welcome sounded and completed, unframed',
      pbs.length === 1 && pbs[0]?.payload.sounded === true && pbs[0]?.payload.completed === true &&
        pbs[0]?.payload.framing === null,
      JSON.stringify(pbs.map(e => e.payload)));
    tour.endTour();
  }

  suite('PB-4 walking-speed control: a boundary crossing below freeway speed never converts');
  {
    resetLocalStorage();
    const LJ = { lat: 32.85, lng: -117.25 };
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: LJ.lat, lng: LJ.lng })],
      library: [{ name: 'Alpha Park', lat: LJ.lat, lng: LJ.lng }],
      intros: [],
    });
    // The arrival text is LONG (~410 s by the speech
    // estimate): at 1.4 m/s the standing fit gate's reach
    // (duration × speed ≈ 570 m) must cover the ~390 m of
    // drift this scenario walks (the ≥300 m an area
    // re-resolution requires, plus trailing steps) with real
    // margin, or the gate — not conversion — would own the
    // outcome and the control would test nothing. The length
    // is a fixture for the gate's math, nothing more.
    const PB_ARRIVAL_LONG = PB_ARRIVAL + ' And the telling goes on, street by street, in no hurry at all. '.repeat(76);
    world.genStoryBehavior = prompt => {
      if (prompt.includes('AREA STORY')) {
        return new Promise(res =>
          world.clock.setTimeout(() => res('A generated area story that lands far too late. '.repeat(3)), 600_000),
        );
      }
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Bay Ho')) {
        return new Promise(res => world.clock.setTimeout(() => res(PB_ARRIVAL_LONG), 10_000));
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio, LJ);
    // Enter Bay Ho at walking pace with Alpha (90 s) occupying
    // the channel: the welcome generates into the waiting slot.
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    let lat = LJ.lat + 0.01;
    tour.onPosition({ lat, lng: LJ.lng, speedMps: 1.4, headingDeg: 180 });
    await world.clock.advance(20_000); // the arrival text has landed; the item waits
    // The boundary crossing, at walking pace — three small
    // steps whose cumulative drift crosses the 300 m
    // re-resolution threshold while the welcome waits: the
    // speed gate holds and no checkpoint converts.
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    for (let i = 0; i < 3; i++) {
      tour.onPosition({ lat: (lat += 0.001), lng: LJ.lng, speedMps: 1.4, headingDeg: 180 });
      await world.clock.advance(2_000);
    }
    for (let i = 0; i < 12; i++) {
      await world.clock.advance(10_000);
      tour.onPosition({ lat: (lat += 0.0001), lng: LJ.lng, speedMps: 1.4, headingDeg: 180 });
    }
    check('zero pass-by generations below freeway speed',
      passbyPromptsFor(world, 'Bay Ho').length === 0,
      `passby=${passbyPromptsFor(world, 'Bay Ho').length}`);
    const pbs = playbacksFor(world, 'welcome:bay ho');
    check('the arrival welcome sounded and completed, unframed',
      pbs.length === 1 && pbs[0]?.payload.sounded === true && pbs[0]?.payload.completed === true &&
        pbs[0]?.payload.framing === null,
      `played=${JSON.stringify(welcomePlayed(world, 'welcome:bay ho').map(e => e.payload))} drops=${JSON.stringify(dropsFor(world, 'welcome:bay ho').map(e => e.payload))} pbs=${JSON.stringify(pbs.map(e => e.payload))}`);
    tour.endTour();
  }

  suite('PB-5 re-roll failure: silent discharge, no re-arm — and the exited area survives as fold-in salvage');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    world.genStoryBehavior = prompt => {
      if (prompt.includes('AREA STORY')) {
        return new Promise(res =>
          world.clock.setTimeout(() => res('A generated area story that lands far too late. '.repeat(3)), 600_000),
        );
      }
      if (prompt.includes('NEIGHBORHOOD PASS-BY') && prompt.includes('Bay Ho')) {
        throw new Error('pass-by generation down');
      }
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Bay Ho')) {
        return new Promise(res => world.clock.setTimeout(() => res(PB_ARRIVAL), 10_000));
      }
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Rose Canyon')) {
        return new Promise(res =>
          world.clock.setTimeout(
            () => res('Welcome to Rose Canyon, where the canyon cuts green through the middle of the city. '.repeat(3)),
            5_000,
          ),
        );
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    let lat = UTC.lat + 0.01;
    tour.onPosition({ lat, lng: UTC.lng, speedMps: 29.8, headingDeg: 180 });
    await world.clock.advance(5_000); // generation in flight (lands at +10 s)
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    tour.onPosition({ lat: (lat += 0.004), lng: UTC.lng, speedMps: 29.8, headingDeg: 180 });
    await world.clock.advance(60_000);
    check('one arrival generation + one failed pass-by attempt',
      welcomePromptsFor(world, 'Bay Ho').length === 1 && passbyPromptsFor(world, 'Bay Ho').length === 1,
      `arrival=${welcomePromptsFor(world, 'Bay Ho').length} passby=${passbyPromptsFor(world, 'Bay Ho').length}`);
    check('nothing for Bay Ho was ever offered or sounded',
      welcomePlayed(world, 'welcome:bay ho').length === 0 && playbacksFor(world, 'welcome:bay ho').length === 0,
      `played=${welcomePlayed(world, 'welcome:bay ho').length}`);
    check('the pass counts as spent (welcomed) but NOT heard',
      tour['welcomed'].has('bay ho') && !world.heard.includes('Welcome to Bay Ho'),
      `welcomed=${[...tour['welcomed']].join(',')} heard=${world.heard.join(' | ')}`);
    check('the discharged welcome filed no story_dropped',
      dropsFor(world, 'welcome:bay ho').length === 0,
      JSON.stringify(dropsFor(world, 'welcome:bay ho').map(e => e.payload)));
    // No re-arm loop: keep driving in the new area.
    for (let i = 0; i < 6; i++) {
      await world.clock.advance(10_000);
      tour.onPosition({ lat: (lat += 0.0027), lng: UTC.lng, speedMps: 29.8, headingDeg: 180 });
    }
    check('no retry loop after the discharge (prompt counts unchanged)',
      welcomePromptsFor(world, 'Bay Ho').length === 1 && passbyPromptsFor(world, 'Bay Ho').length === 1,
      `arrival=${welcomePromptsFor(world, 'Bay Ho').length} passby=${passbyPromptsFor(world, 'Bay Ho').length}`);
    // Fold-in salvage: the NEXT area's welcome carries Bay
    // Ho's lead fact as a "just passed" line — the place's
    // only mention on this drive.
    world.area = { neighborhood: 'Rose Canyon', city: 'San Diego' };
    tour.onPosition({ lat: (lat += 0.004), lng: UTC.lng, speedMps: 29.8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const rcPrompts = world.genStoryPrompts.filter(
      p => p.includes('NEIGHBORHOOD WELCOME') && p.includes('Rose Canyon'),
    );
    check('the next welcome’s prompt carries the banked Bay Ho fact as a just-passed line',
      rcPrompts.length === 1 && rcPrompts[0].includes('JUST PASSED') && rcPrompts[0].includes('Bay Ho began as a bayside grid'),
      JSON.stringify(rcPrompts.map(p => p.slice(0, 200))));
    check('the next welcome sounded',
      playbacksFor(world, 'welcome:rose canyon').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:rose canyon').map(e => e.payload)));
    tour.endTour();
  }

  suite('PB-6 shelf-area control: a banked intro on the same fast pass never converts');
  {
    resetLocalStorage();
    const LJ = { lat: 32.85, lng: -117.25 };
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: LJ.lat, lng: LJ.lng })],
      library: [{ name: 'Alpha Park', lat: LJ.lat, lng: LJ.lng }],
      // The intro is pinned on the driven ground, inside its
      // reach when it sounds (Nov 16, 2026, Day-12 correction:
      // a shelf welcome is judged by duration × speed — this
      // ~136 s telling at 29.8 m/s reaches ~4,060 m — and
      // beyond reach it meets the staleness gate, D12-1;
      // conversion was never its risk, and still is not).
      intros: [{ name: 'Clairemont', lat: LJ.lat + 0.018, lng: LJ.lng }],
    });
    world.genStoryBehavior = pbBehavior(world);
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio, LJ);
    world.area = { neighborhood: 'Clairemont', city: 'San Diego' };
    let lat = LJ.lat + 0.01;
    tour.onPosition({ lat, lng: LJ.lng, speedMps: 29.8, headingDeg: 180 });
    await world.clock.advance(20_000); // the shelf item waits behind Alpha
    // The same exit that converts a live welcome in PB-1.
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    tour.onPosition({ lat: (lat += 0.004), lng: LJ.lng, speedMps: 29.8, headingDeg: 180 });
    // The shelf item sounds after Alpha and itself plays at
    // the library class's 90 s — the loop must outlast both.
    for (let i = 0; i < 22; i++) {
      await world.clock.advance(10_000);
      tour.onPosition({ lat: (lat += 0.0027), lng: LJ.lng, speedMps: 29.8, headingDeg: 180 });
    }
    check('zero welcome generation of any kind for the shelf area',
      welcomePromptsFor(world, 'Clairemont').length === 0 && passbyPromptsFor(world, 'Clairemont').length === 0,
      `arrival=${welcomePromptsFor(world, 'Clairemont').length} passby=${passbyPromptsFor(world, 'Clairemont').length}`);
    const pbs = playbacksFor(world, 'welcome:clairemont');
    check('the shelf welcome sounded unchanged, sourced library, unframed',
      pbs.length === 1 && pbs[0]?.payload.sounded === true && pbs[0]?.payload.source === 'library' &&
        pbs[0]?.payload.framing === null,
      JSON.stringify(pbs.map(e => e.payload)));
    tour.endTour();
  }

  // ---------------------------------------------------------- ET: entry-position telemetry (Nov 7)
  // A live welcome's subject_lat/lng are sampled when its text
  // is generated, but its area NAME was resolved earlier, at the
  // entry fix — the Nov 5 Bay Ho welcome's record pinned an I-5
  // point in University City for exactly this reason. Erik ruled
  // Nov 7: record both. entry_lat/entry_lng carry the entry fix
  // (captured where the area resolves, carried with the owed
  // record through generation and through a pass-by conversion);
  // the payload stays additive and every other story files null.

  suite('ET-1 live welcome: telemetry carries BOTH the entry fix and the generation-time anchor');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Bay Ho')) {
        return new Promise(res => world.clock.setTimeout(() => res(PB_ARRIVAL), 5_000));
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    // The opening welcome's entry fix is its resolution position
    // (the tour's start fix): both fields are that same point.
    const opening = playbacksFor(world, 'welcome:university city');
    check('the opening welcome carries its resolution fix as the entry position',
      opening.length === 1 && opening[0]?.payload.entry_lat === UTC.lat && opening[0]?.payload.entry_lng === UTC.lng,
      JSON.stringify(opening.map(e => e.payload)));
    // Enter Bay Ho at the entry fix E — then move ~445 m deeper
    // in the SAME synchronous breath, before the owed serve's
    // generation samples the current position as its anchor.
    // The two samples must land in the record as two positions.
    const E = { lat: UTC.lat + 0.01, lng: UTC.lng };
    const G = { lat: UTC.lat + 0.014, lng: UTC.lng };
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    tour.onPosition({ lat: E.lat, lng: E.lng, speedMps: 8, headingDeg: 180 });
    tour.onPosition({ lat: G.lat, lng: G.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 10; i++) {
      await world.clock.advance(10_000);
      tour.onPosition({ lat: G.lat, lng: G.lng, speedMps: 8, headingDeg: 180 });
    }
    check('the welcome generated live, exactly once',
      welcomePromptsFor(world, 'Bay Ho').length === 1,
      `arrival=${welcomePromptsFor(world, 'Bay Ho').length}`);
    const played = welcomePlayed(world, 'welcome:bay ho');
    check('story_played pairs the entry fix (entry_*) with the generation position (subject_*)',
      played.length === 1 &&
        played[0]?.payload.entry_lat === E.lat && played[0]?.payload.entry_lng === E.lng &&
        played[0]?.payload.subject_lat === G.lat && played[0]?.payload.subject_lng === G.lng,
      JSON.stringify(played.map(e => e.payload)));
    const pbs = playbacksFor(world, 'welcome:bay ho');
    check('story_playback carries the same pair, sounded and completed',
      pbs.length === 1 && pbs[0]?.payload.sounded === true && pbs[0]?.payload.completed === true &&
        pbs[0]?.payload.entry_lat === E.lat && pbs[0]?.payload.entry_lng === E.lng &&
        pbs[0]?.payload.subject_lat === G.lat && pbs[0]?.payload.subject_lng === G.lng,
      JSON.stringify(pbs.map(e => e.payload)));
    tour.endTour();
  }

  suite('ET-2 pass-by conversion: the converted telling keeps the ORIGINAL entry fix');
  {
    resetLocalStorage();
    const LJ = { lat: 32.85, lng: -117.25 };
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: LJ.lat, lng: LJ.lng })],
      library: [{ name: 'Alpha Park', lat: LJ.lat, lng: LJ.lng }],
      intros: [],
    });
    world.genStoryBehavior = pbBehavior(world);
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio, LJ);
    // PB-1's shape: enter Bay Ho at E with Alpha occupying the
    // channel; the arrival item generates and waits.
    const E = { lat: LJ.lat + 0.01, lng: LJ.lng };
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    let lat = E.lat;
    tour.onPosition({ lat, lng: LJ.lng, speedMps: 29.8, headingDeg: 180 });
    await world.clock.advance(35_000);
    // The freeway exit converts the waiting welcome (checkpoint 3).
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    tour.onPosition({ lat: (lat += 0.004), lng: LJ.lng, speedMps: 29.8, headingDeg: 180 });
    for (let i = 0; i < 16; i++) {
      await world.clock.advance(10_000);
      tour.onPosition({ lat: (lat += 0.0027), lng: LJ.lng, speedMps: 29.8, headingDeg: 180 });
    }
    const played = welcomePlayed(world, 'welcome:bay ho');
    check('both commits — the arrival item and the converted one — carry the Bay Ho entry fix',
      played.length === 2 &&
        played.every(e => e.payload.entry_lat === E.lat && e.payload.entry_lng === E.lng),
      JSON.stringify(played.map(e => e.payload)));
    const pbs = playbacksFor(world, 'welcome:bay ho');
    check('the pass-by playback names the entry fix, not the conversion position',
      pbs.length === 1 && pbs[0]?.payload.framing === 'passby' &&
        pbs[0]?.payload.entry_lat === E.lat && pbs[0]?.payload.entry_lng === E.lng &&
        pbs[0]?.payload.subject_lat !== E.lat,
      JSON.stringify(pbs.map(e => e.payload)));
    tour.endTour();
  }

  // ---------------------------------------------------------- WT: woven twins (Nov 4, 2026)
  // The woven tranche's twins ride the shelf as sibling rows
  // (source angle + '-woven-v1') RESERVED for route mode:
  // freeform serves the presence originals. A twin must never
  // be selected — above all when its original was already
  // dealt this tour (the generic find would otherwise hand
  // the twin out as the place's next telling), and never by
  // a corridor serve whose index happens to sort it first.
  suite('WT-1 woven twins: original serves; with the original dealt, the retell is generated — never the twin');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Twin Place', { tier1: true })],
      library: [{ name: 'Twin Place', angles: ['landmark_origin', 'landmark_origin-woven-v1'] }],
    });
    // Starve prefetch so both tellings resolve at serve time (P4's discipline).
    world.seams.discoverCandidates = async pt =>
      Math.abs(pt.lat - UTC.lat) < 0.0001 && Math.abs(pt.lng - UTC.lng) < 0.0001
        ? world.candidates
        : [];
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    const tellings = () =>
      world.eventsOf('story_played').filter(e => e.payload.subject === 'twin place');
    for (let i = 0; i < 80 && tellings().length < 2; i++) await world.clock.advance(5_000);
    const t = tellings();
    check('the place was told twice (original + in-tour retell)', t.length === 2, `n=${t.length}`);
    check('first telling is the library original',
      t[0]?.payload.source === 'library' && t[0]?.payload.angle === 'landmark_origin',
      JSON.stringify(t[0]?.payload));
    check('the original audio is what played',
      audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/twin-place/landmark_origin.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('second telling is generated live, not the twin',
      t[1]?.payload.source === 'live' && t[1]?.payload.angle === null,
      JSON.stringify(t[1]?.payload));
    check('no telling anywhere carries a twin angle',
      !world.eventsOf('story_played').some(e => typeof e.payload.angle === 'string' && e.payload.angle.endsWith('-woven-v1')),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.angle)));
    check('the twin audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('-woven-v1')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('WT-2 woven twins: a corridor serve takes the original even when the twin sorts first in the index');
  {
    resetLocalStorage();
    // S-09's segment discipline: a substantial, non-degenerate
    // segment, banked under whichever segment the matcher returns.
    const segLen = s =>
      s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + Math.hypot((p.lat - s.polyline[i - 1].lat) * 111_320, (p.lng - s.polyline[i - 1].lng) * 88_000)), 0);
    const picked = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-125-nb-san-miguel-road-sweetwater-crossing') ?? CORRIDOR_SEGMENTS.filter(s => segLen(s) > 4000).reduce((a, b) => (segLen(a) > segLen(b) ? a : b));
    const start = picked.polyline[0];
    const second = picked.polyline[1];
    const pickedHeading = ((Math.atan2(second.lng - start.lng, second.lat - start.lat) * 180) / Math.PI + 360) % 360;
    const seg = matchCorridor({ lat: start.lat, lng: start.lng, heading: pickedHeading })?.segment ?? picked;
    const world = makeWorld(Tour, {
      candidates: [],
      // The twin row FIRST in the index: row order is not a
      // guarantee the shelf makes, so the serve must refuse
      // the twin on its angle, not on its position.
      library: [{ name: seg.displayName, angles: ['corridor-woven-v1', 'corridor'] }],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 30_000 }));
    const tour = world.makeTour(audio);
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: pickedHeading });
    tour.start(false);
    await world.clock.advance(20_000); // greeting + opener done; welcome (30 s) playing
    // A GPS tick on the segment while the WELCOME plays: the
    // corridor story slots behind it (S-09's flow).
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: pickedHeading });
    for (let i = 0; i < 24 && audio.plays('library').length === 0; i++) await world.clock.advance(5_000);
    const libPlays = audio.plays('library');
    check('the corridor story served from the shelf', libPlays.length >= 1, JSON.stringify(audio.log.map(e => e.src)));
    check('the corridor ORIGINAL is what played',
      libPlays.some(e => typeof e.src === 'string' && e.src.endsWith('/corridor.wav')),
      JSON.stringify(libPlays.map(e => e.src)));
    check('the twin audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('-woven-v1')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('the corridor story_played fired for the segment',
      world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();
  }

  // ---------------------------------------------------------- SCF: short cuts (Nov 12, 2026)
  // A base angle's second LENGTH rides the shelf as angle +
  // ' (short cut)'. Freeform's version rule is the route
  // doctrine's freeform form ("density sets the cut"): the
  // cut serves when the ground inside the serve radius is
  // dense (≥6 canonical stories, twins deduped to their
  // base); sparse ground serves the full version. The two
  // lengths are ONE story: the rotation never picks a twin
  // as an angle, and dealing either deals both.

  suite('SCF-1 short cuts: dense ground serves the cut; the retell is generated — never the other length');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Cut Place', { tier1: true })],
      library: [
        { name: 'Cut Place', angles: ['landmark_origin', 'landmark_origin (short cut)'] },
        // Five more canonical stories banked at the same
        // spot: with Cut Place's pair deduped to one story,
        // the serve radius holds 6 canonical stories —
        // dense by the freeform line. Only Cut Place is a
        // candidate, so the neighbors never serve; they are
        // pure density.
        ...['Dense One', 'Dense Two', 'Dense Three', 'Dense Four', 'Dense Five'].map(name => ({
          name,
          angles: ['landmark_origin'],
        })),
      ],
    });
    // Starve prefetch so both tellings resolve at serve time (P4's discipline).
    world.seams.discoverCandidates = async pt =>
      Math.abs(pt.lat - UTC.lat) < 0.0001 && Math.abs(pt.lng - UTC.lng) < 0.0001
        ? world.candidates
        : [];
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    const tellings = () =>
      world.eventsOf('story_played').filter(e => e.payload.subject === 'cut place');
    for (let i = 0; i < 80 && tellings().length < 2; i++) await world.clock.advance(5_000);
    const t = tellings();
    check('the place was told twice (cut + in-tour retell)', t.length === 2, `n=${t.length}`);
    check('first telling is the SHORT CUT',
      t[0]?.payload.source === 'library' && t[0]?.payload.angle === 'landmark_origin (short cut)',
      JSON.stringify(t[0]?.payload));
    check('the cut audio is what played',
      audio.log.some(e => typeof e.src === 'string' && e.src.includes('landmark_origin (short cut)')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('second telling is generated live, not the full version',
      t[1]?.payload.source === 'live' && t[1]?.payload.angle === null,
      JSON.stringify(t[1]?.payload));
    check('the full version never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/cut-place/landmark_origin.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('SCF-2 short cuts: sparse ground serves the full version');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Cut Place', { tier1: true })],
      library: [{ name: 'Cut Place', angles: ['landmark_origin', 'landmark_origin (short cut)'] }],
    });
    world.seams.discoverCandidates = async pt =>
      Math.abs(pt.lat - UTC.lat) < 0.0001 && Math.abs(pt.lng - UTC.lng) < 0.0001
        ? world.candidates
        : [];
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    const tellings = () =>
      world.eventsOf('story_played').filter(e => e.payload.subject === 'cut place');
    for (let i = 0; i < 80 && tellings().length < 1; i++) await world.clock.advance(5_000);
    const t = tellings();
    check('the place was told', t.length >= 1, `n=${t.length}`);
    check('the telling is the FULL version (one canonical story in radius is sparse)',
      t[0]?.payload.source === 'library' && t[0]?.payload.angle === 'landmark_origin',
      JSON.stringify(t[0]?.payload));
    check('the cut audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('(short cut)')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('SCF-3 short cuts: a corridor serve takes the full original even when the twin sorts first in the index');
  {
    resetLocalStorage();
    // WT-2's segment discipline, verbatim.
    const segLen = s =>
      s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + Math.hypot((p.lat - s.polyline[i - 1].lat) * 111_320, (p.lng - s.polyline[i - 1].lng) * 88_000)), 0);
    const picked = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-125-nb-san-miguel-road-sweetwater-crossing') ?? CORRIDOR_SEGMENTS.filter(s => segLen(s) > 4000).reduce((a, b) => (segLen(a) > segLen(b) ? a : b));
    const start = picked.polyline[0];
    const second = picked.polyline[1];
    const pickedHeading = ((Math.atan2(second.lng - start.lng, second.lat - start.lat) * 180) / Math.PI + 360) % 360;
    const seg = matchCorridor({ lat: start.lat, lng: start.lng, heading: pickedHeading })?.segment ?? picked;
    const world = makeWorld(Tour, {
      candidates: [],
      // The twin row FIRST in the index: the corridor lane
      // makes no version decision — it serves the presence
      // original at full length, on its angle, not its
      // position.
      library: [{ name: seg.displayName, angles: ['corridor (short cut)', 'corridor'] }],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 30_000 }));
    const tour = world.makeTour(audio);
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: pickedHeading });
    tour.start(false);
    await world.clock.advance(20_000); // greeting + opener done; welcome (30 s) playing
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: pickedHeading });
    for (let i = 0; i < 24 && audio.plays('library').length === 0; i++) await world.clock.advance(5_000);
    const libPlays = audio.plays('library');
    check('the corridor story served from the shelf', libPlays.length >= 1, JSON.stringify(audio.log.map(e => e.src)));
    check('the corridor ORIGINAL is what played',
      libPlays.some(e => typeof e.src === 'string' && e.src.endsWith('/corridor.wav')),
      JSON.stringify(libPlays.map(e => e.src)));
    check('the twin audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('(short cut)')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  // ---------------------------------------------------------- HP: houses are portal-or-nothing (Erik's ruling, Nov 14, 2026)
  // Day 10's afternoon session served Alice Lee Residence
  // (library) and A.H. Sweet Residences (live) back-to-back —
  // F1's demotion never governed the serve decision. The rule
  // now does: a house candidate serves ONLY when an unheard,
  // non-house shelf story the linkage ties to it (subject
  // link, or its own ground within 1,000 m) is in serve range,
  // and that payload is then queued immediately after it via
  // the portal obligation. No payload → no serve, in every
  // lane (library, live, cache, prefetch).
  const storySubjects = world =>
    world
      .eventsOf('story_played')
      .map(e => e.payload.subject)
      .filter(
        s =>
          typeof s === 'string' &&
          !s.startsWith('welcome:') &&
          !s.startsWith('area:') &&
          !s.startsWith('corridor:'),
      );
  const starvePrefetch = world => {
    world.seams.discoverCandidates = async pt =>
      Math.abs(pt.lat - UTC.lat) < 0.0001 && Math.abs(pt.lng - UTC.lng) < 0.0001
        ? world.candidates
        : [];
  };

  suite('HP-1 portal-or-nothing: a house with a payload serves, and the payload is the very next story');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Gill House'), makeCandidate('Grand Museum')],
      library: [
        { name: 'Gill House', angles: ['landmark_origin'] },
        { name: 'Grand Museum', angles: ['landmark_origin'] },
      ],
    });
    starvePrefetch(world);
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    for (let i = 0; i < 80 && storySubjects(world).length < 2; i++) await world.clock.advance(5_000);
    await world.clock.advance(45_000); // let both stories actually sound (15 s apiece)
    const subjects = storySubjects(world);
    check('the house served (a payload stands on its ground)', subjects.includes('gill house'),
      JSON.stringify(subjects));
    check('the payload sounds immediately after the house — no story between them',
      subjects.indexOf('gill house') >= 0 && subjects.indexOf('grand museum') === subjects.indexOf('gill house') + 1,
      JSON.stringify(subjects));
    check('the house audio is what played first of the pair',
      audio.plays('library').some(e => typeof e.src === 'string' && e.src.includes('library/gill-house/landmark_origin.wav')),
      JSON.stringify(audio.plays('library').map(e => e.src)));
    check('the payload audio played too',
      audio.plays('library').some(e => typeof e.src === 'string' && e.src.includes('library/grand-museum/landmark_origin.wav')),
      JSON.stringify(audio.plays('library').map(e => e.src)));
    tour.endTour();
  }

  suite('HP-2 portal-or-nothing: a house with no reachable payload does not serve; the slot goes to the next candidate');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Lonely House'), makeCandidate('Open Park')],
      // The house IS on the shelf — its absence from the tour
      // is the gate's doing, not a missing row. Nothing else
      // is on the shelf: no payload exists anywhere.
      library: [{ name: 'Lonely House', angles: ['landmark_origin'] }],
    });
    starvePrefetch(world);
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    for (let i = 0; i < 60 && !storySubjects(world).includes('open park'); i++) {
      await world.clock.advance(5_000);
    }
    await world.clock.advance(60_000); // room for the house to misbehave late
    check('the next eligible non-house candidate took the slot (live)',
      storySubjects(world).includes('open park'), JSON.stringify(storySubjects(world)));
    check('the house never committed',
      !world.eventsOf('story_played').some(e => e.payload.subject === 'lonely house'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the house audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('lonely-house')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('HP-3 portal-or-nothing: a house whose only payload is already heard (cross-day) does not serve');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Gill House'), makeCandidate('Other Place')],
      library: [
        { name: 'Gill House', angles: ['landmark_origin'] },
        { name: 'Grand Museum', angles: ['landmark_origin'] },
      ],
    });
    // The payload stands on the house's ground — but the
    // listener heard it on a previous day. A heard payload
    // is no payload: the follow-on cannot play, so the
    // house cannot either.
    world.seams.fetchHeardTopics = async () => ['Grand Museum'];
    starvePrefetch(world);
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    for (let i = 0; i < 60 && !storySubjects(world).includes('other place'); i++) {
      await world.clock.advance(5_000);
    }
    await world.clock.advance(60_000);
    check('the ordinary candidate served instead',
      storySubjects(world).includes('other place'), JSON.stringify(storySubjects(world)));
    check('the house never committed',
      !world.eventsOf('story_played').some(e => e.payload.subject === 'gill house'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the heard payload never committed either',
      !world.eventsOf('story_played').some(e => e.payload.subject === 'grand museum'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();
  }

  suite('HP-4 portal-or-nothing: the live lane refuses a house subject when portal conditions fail');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Spec House'), makeCandidate('Open Park')],
      library: [],
    });
    starvePrefetch(world);
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    for (let i = 0; i < 60 && !storySubjects(world).includes('open park'); i++) {
      await world.clock.advance(5_000);
    }
    await world.clock.advance(60_000);
    check('no generation was ever commissioned for the house',
      !world.genStoryPrompts.some(p => p.includes('Spec House')),
      JSON.stringify(world.genStoryPrompts.map(p => p.slice(0, 60))));
    check('the house never committed',
      !world.eventsOf('story_played').some(e => e.payload.subject === 'spec house'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the non-house candidate generated and served live instead',
      world.eventsOf('story_played').some(e => e.payload.subject === 'open park' && e.payload.source === 'live'),
      JSON.stringify(world.eventsOf('story_played').map(e => [e.payload.subject, e.payload.source])));
    tour.endTour();
  }

  suite('HP-4b houses are shelf-only: a live house WITH a shelf payload no longer serves (Nov 16, 2026 — the Day-12 reversal of the A.H. Sweet license)');
  {
    // The Nov 14 license let a house with a payload mint a LIVE
    // telling. Day 12 (Nov 16) showed the cost: two live houses
    // generated in a drive's first minutes, displaced within
    // seconds — pure churn. Erik's ruling the same day: houses
    // are shelf-only. The portal gate still passes this house
    // (its payload stands on its ground); serveCandidate's live
    // lane is where the commission dies. Portal-or-nothing
    // continues to govern SHELF house serves (HP-1) unchanged.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Spec House')],
      library: [{ name: 'Grand Museum', angles: ['landmark_origin'] }],
    });
    starvePrefetch(world);
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    for (let i = 0; i < 80; i++) await world.clock.advance(5_000);
    check('no generation was ever commissioned for the house (payload notwithstanding)',
      !world.genStoryPrompts.some(p => p.includes('Tell the story of Spec House')),
      JSON.stringify(world.genStoryPrompts.map(p => p.slice(0, 60))));
    check('the house never committed',
      !world.eventsOf('story_played').some(e => e.payload.subject === 'spec house'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    // Dec 31, 2026 compelling-first: the payload place may commit
    // STANDALONE via coordinate library discovery — an ordinary
    // museum story needs no house to license it. The pin stands:
    // no house serve, no portal obligation.
    check('the payload commits only standalone, never as a portal follow-on',
      !world.eventsOf('story_played').some(e => e.payload.subject === 'spec house'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();
  }

  suite('HP-5 portal-or-nothing: back-to-back houses are impossible — the second house has no unheard payload left');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha House'), makeCandidate('Beta House')],
      library: [
        { name: 'Alpha House', angles: ['landmark_origin'] },
        { name: 'Beta House', angles: ['landmark_origin'] },
        { name: 'Grand Museum', angles: ['landmark_origin'] },
      ],
    });
    starvePrefetch(world);
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    for (let i = 0; i < 100 && storySubjects(world).length < 2; i++) await world.clock.advance(5_000);
    await world.clock.advance(60_000); // room for Beta to misbehave late
    check('the tour told exactly the house and its payload, in order',
      JSON.stringify(storySubjects(world)) === JSON.stringify(['alpha house', 'grand museum']),
      JSON.stringify(storySubjects(world)));
    check('the second house never committed',
      !world.eventsOf('story_played').some(e => e.payload.subject === 'beta house'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the second house audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('beta-house')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  // ---------------------------------------------------------- AM ambient bed (Nov 5, 2026 scope)
  // The bed is a parallel layer beside the Player: resolver
  // fixtures, the start gate, the duck engine, hysteresis +
  // adoption, pause/kill follows, fault self-silence, teardown.
  // Fake bed factory — no DOM, no network, zero live calls.
  class FakeBedChannel {
    constructor() {
      this.src = null; this.level = 0; this.playing = false;
      this.disposed = false; this.playCalls = 0; this.failWith = null; this.errorCb = null;
    }
    load(src) { this.src = src; }
    play() {
      this.playCalls++;
      // A refusal is a property of the attempt (no gesture yet),
      // not of the element: fail once, then behave.
      const fail = this.failWith;
      this.failWith = null;
      if (fail) return Promise.reject(fail);
      this.playing = true;
      return Promise.resolve();
    }
    pause() { this.playing = false; }
    setLevel(v) { this.level = v; }
    dispose() { this.disposed = true; this.playing = false; }
    setOnError(cb) { this.errorCb = cb; }
    fireError() { this.errorCb?.(); }
  }
  class FakeBedFactory {
    constructor() { this.channels = []; this.failNextPlayWith = null; }
    get mode() { return 'volume'; }
    async decide() { return 'volume'; }
    resume() {}
    createChannel() {
      const ch = new FakeBedChannel();
      if (this.failNextPlayWith) { ch.failWith = this.failNextPlayWith; this.failNextPlayWith = null; }
      this.channels.push(ch);
      return ch;
    }
  }
  const BED_ASSETS = { ocean: 'bed://ocean', road: 'bed://road', city: 'bed://city', street: 'bed://street', canyon: 'bed://canyon' };
  const MISSION_BAY = { lat: 32.78, lng: -117.235 };
  const DOWNTOWN = { lat: 32.715, lng: -117.16 };
  const UNIVERSITY_CITY = { lat: 32.853, lng: -117.18 };
  const RANCHO_BERNARDO = { lat: 33.02, lng: -117.08 };
  const CHULA_VISTA = { lat: 32.64, lng: -117.08 };
  const OUTSIDE_COUNTY = { lat: 33.6, lng: -117.7 };
  const JULIAN = { lat: 33.078, lng: -116.6 };
  const EL_CAJON = { lat: 32.794, lng: -116.962 };
  const bedCtx = (pos, speedMps, extra = {}) => ({ ...pos, speedMps, walking: false, urban: false, ...extra });
  function makeBed(clock, factory, diags, enabled = true) {
    return new ambience.AmbientBedController({
      assets: BED_ASSETS, enabled, factory, clock, onDiag: r => diags.push(r),
    });
  }

  suite('AM-1 resolver fixtures: context, precedence, walking');
  {
    const R = ambience.resolveAmbientBed;
    check('coast band at surface speed -> ocean', R(bedCtx(MISSION_BAY, 8)) === 'ocean');
    check('coast band at freeway speed -> road (precedence)', R(bedCtx(MISSION_BAY, 29)) === 'road');
    check('urban core at surface speed -> city-air', R(bedCtx(DOWNTOWN, 8, { urban: true })) === 'city');
    check('central without the urban signal -> quiet-street (v1.2 wired)', R(bedCtx(DOWNTOWN, 8)) === 'street');
    check('residential central -> quiet-street', R(bedCtx(UNIVERSITY_CITY, 8)) === 'street');
    check('north suburbs -> quiet-street', R(bedCtx(RANCHO_BERNARDO, 8)) === 'street');
    check('south suburbs -> quiet-street', R(bedCtx(CHULA_VISTA, 8)) === 'street');
    check('backcountry -> canyon wind', R(bedCtx(JULIAN, 8)) === 'canyon');
    check('east county canyon belt -> canyon wind', R(bedCtx(EL_CAJON, 8)) === 'canyon');
    check('walking -> none even on the coast', R(bedCtx(MISSION_BAY, 1.2, { walking: true })) === null);
    check('walking -> none in the backcountry', R(bedCtx(JULIAN, 1.2, { walking: true })) === null);
    check('walking -> none even at the urban core', R(bedCtx(DOWNTOWN, 1.2, { walking: true, urban: true })) === null);
    check('walking -> none in a residential context', R(bedCtx(UNIVERSITY_CITY, 1.2, { walking: true })) === null);
    check('freeway speed anywhere -> road', R(bedCtx(JULIAN, 29)) === 'road');
    check('freeway speed outranks quiet-street', R(bedCtx(UNIVERSITY_CITY, 29)) === 'road');
    check('outside the county -> none', R(bedCtx(OUTSIDE_COUNTY, 8)) === null);
    check('urban names: Gaslamp Quarter matches', ambience.isUrbanAreaName('Gaslamp Quarter') === true);
    check('urban names: Barrio Logan matches', ambience.isUrbanAreaName('Barrio Logan') === true);
    check('urban names: Clairemont does not match', ambience.isUrbanAreaName('Clairemont') === false);
    check('urban names: null does not match', ambience.isUrbanAreaName(null) === false);
  }

  suite('AM-2 start gate: nothing before the first proven sound');
  {
    const clock = new FakeClock();
    const factory = new FakeBedFactory();
    const diags = [];
    const bed = makeBed(clock, factory, diags);
    bed.updateContext(bedCtx(MISSION_BAY, 8));
    await clock.advance(30_000);
    check('no channel exists before the gate', factory.channels.length === 0);
    bed.noteFirstSound();
    await clock.flush();
    check('the gate opens the ocean bed', factory.channels.length === 1 && factory.channels[0].src === 'bed://ocean');
    await clock.advance(4_000);
    const ch = factory.channels[0];
    check('bed faded in to full level', ch.level > ambience.FULL * 0.8, `level=${ch.level}`);
    check('bed element is playing', ch.playing === true);
    check('controller reports the ocean kind', bed.kind === 'ocean');
    bed.dispose();
  }

  suite('AM-3 duck + release: 0.5 s attack, breath never blooms, 2.5 s release');
  {
    const clock = new FakeClock();
    const factory = new FakeBedFactory();
    const bed = makeBed(clock, factory, []);
    bed.updateContext(bedCtx(MISSION_BAY, 8));
    bed.noteFirstSound();
    await clock.flush();
    await clock.advance(4_000);
    const ch = factory.channels[0];
    bed.noteSounding(true);
    await clock.advance(600);
    check('ducked to ~-19 dB within ~0.5 s of a sound start', ch.level <= ambience.DUCK + 0.01, `level=${ch.level}`);
    bed.noteSounding(false);
    await clock.advance(800); // the standing breath
    check('the 700 ms breath does not bloom the bed', ch.level < ambience.FULL * 0.5, `level=${ch.level}`);
    await clock.advance(3_000);
    check('a real gap releases back to full', ch.level >= ambience.FULL - 0.005, `level=${ch.level}`);
    bed.dispose();
  }

  suite('AM-4 hysteresis: flip-flop never adopts; a held target adopts at grace or boundary');
  {
    const clock = new FakeClock();
    const factory = new FakeBedFactory();
    const bed = makeBed(clock, factory, []);
    bed.updateContext(bedCtx(MISSION_BAY, 8));
    bed.noteFirstSound();
    await clock.flush();
    await clock.advance(4_000);
    // Polygon-edge / speed flip-flop for 40 s: no adoption.
    for (let i = 0; i < 10; i++) {
      bed.updateContext(bedCtx(MISSION_BAY, 29));
      await clock.advance(2_000);
      bed.updateContext(bedCtx(MISSION_BAY, 8));
      await clock.advance(2_000);
    }
    check('flip-flop produced no adoption', factory.channels.length === 1 && bed.kind === 'ocean');
    // A held road target: hysteresis, then the boundary grace expires -> crossfade.
    bed.updateContext(bedCtx(MISSION_BAY, 29));
    await clock.advance(15_000);
    check('hysteresis alone does not adopt mid-story', factory.channels.length === 1);
    await clock.advance(3_000);
    check('grace expiry adopts the road bed', factory.channels.length === 2 && factory.channels[1].src === 'bed://road');
    await clock.advance(6_000);
    check('the ocean channel retired after the crossfade', factory.channels[0].disposed === true && bed.kind === 'road');
    // Back to ocean: adoption lands AT a story boundary inside the grace.
    bed.updateContext(bedCtx(MISSION_BAY, 8));
    await clock.advance(15_500);
    bed.noteStoryBoundary();
    await clock.flush();
    check('a story boundary inside the grace adopts immediately', factory.channels.length === 3 && factory.channels[2].src === 'bed://ocean');
    bed.dispose();
  }

  suite('AM-5 pause follow + kill switch');
  {
    const clock = new FakeClock();
    const factory = new FakeBedFactory();
    const bed = makeBed(clock, factory, []);
    bed.updateContext(bedCtx(MISSION_BAY, 8));
    bed.noteFirstSound();
    await clock.flush();
    await clock.advance(4_000);
    const ch = factory.channels[0];
    bed.notePaused(true);
    await clock.advance(1_200);
    check('pause fades the bed out in ~1 s', ch.level <= 0.001, `level=${ch.level}`);
    check('pause parks the element', ch.playing === false);
    bed.notePaused(false);
    await clock.advance(1_200);
    check('resume restores the bed', ch.playing === true && ch.level > ambience.FULL * 0.8, `level=${ch.level}`);
    bed.setEnabled(false);
    await clock.advance(700);
    check('kill switch silences the bed', ch.level <= 0.001 && bed.enabled === false, `level=${ch.level}`);
    bed.setEnabled(true);
    await clock.advance(1_200);
    check('re-enable restores the bed', ch.level > ambience.FULL * 0.8 && bed.enabled === true, `level=${ch.level}`);
    bed.dispose();
  }

  suite('AM-6 faults self-silence with one diag; NotAllowedError is not a fault');
  {
    const clock = new FakeClock();
    const factory = new FakeBedFactory();
    const diags = [];
    factory.failNextPlayWith = Object.assign(new Error('decode'), { name: 'NotSupportedError' });
    const bed = makeBed(clock, factory, diags);
    bed.updateContext(bedCtx(MISSION_BAY, 8));
    bed.noteFirstSound();
    await clock.flush();
    await clock.advance(500);
    check('a play fault files exactly one diag', diags.length === 1, JSON.stringify(diags));
    check('the faulted bed is silent and channel-less', bed.kind === null && bed.isFaulted === true);
    bed.updateContext(bedCtx(MISSION_BAY, 29));
    await clock.advance(60_000);
    check('a faulted bed never retries', factory.channels.length === 1 && diags.length === 1);
    bed.dispose();

    const clock2 = new FakeClock();
    const factory2 = new FakeBedFactory();
    const diags2 = [];
    const bed2 = makeBed(clock2, factory2, diags2);
    bed2.updateContext(bedCtx(MISSION_BAY, 8));
    bed2.noteFirstSound();
    await clock2.flush();
    await clock2.advance(500);
    factory2.channels[0].fireError();
    check('an element error self-silences with one diag', diags2.length === 1 && bed2.isFaulted === true);
    bed2.dispose();

    const clock3 = new FakeClock();
    const factory3 = new FakeBedFactory();
    const diags3 = [];
    factory3.failNextPlayWith = Object.assign(new Error('gesture'), { name: 'NotAllowedError' });
    const bed3 = makeBed(clock3, factory3, diags3);
    bed3.updateContext(bedCtx(MISSION_BAY, 8));
    bed3.noteFirstSound();
    await clock3.flush();
    await clock3.advance(500);
    check('NotAllowedError files no diag', diags3.length === 0 && bed3.isFaulted === false);
    bed3.noteGesture();
    await clock3.flush();
    check('the next gesture retries the play', factory3.channels[0].playCalls >= 2 && factory3.channels[0].playing === true);
    bed3.dispose();
  }

  suite('AM-7 teardown: stop fades then disposes; walking never starts a bed');
  {
    const clock = new FakeClock();
    const factory = new FakeBedFactory();
    const bed = makeBed(clock, factory, []);
    bed.updateContext(bedCtx(MISSION_BAY, 8));
    bed.noteFirstSound();
    await clock.flush();
    await clock.advance(4_000);
    bed.stop(1500);
    await clock.advance(1_700);
    check('stop(1500) disposes the channel', factory.channels[0].disposed === true && bed.kind === null);

    const clock2 = new FakeClock();
    const factory2 = new FakeBedFactory();
    const bed2 = makeBed(clock2, factory2, []);
    bed2.updateContext(bedCtx(MISSION_BAY, 1.2, { walking: true }));
    bed2.noteFirstSound();
    await clock2.flush();
    await clock2.advance(10_000);
    check('a walking context never starts a bed', factory2.channels.length === 0);
    bed2.dispose();
  }

  suite('AM-8 v1.1 bed: canyon gate opens in the backcountry; held freeway speed adopts road');
  {
    const clock = new FakeClock();
    const factory = new FakeBedFactory();
    const bed = makeBed(clock, factory, []);
    bed.updateContext(bedCtx(JULIAN, 8));
    bed.noteFirstSound();
    await clock.flush();
    check('the gate opens the canyon bed in the backcountry', factory.channels.length === 1 && factory.channels[0].src === 'bed://canyon');
    await clock.advance(4_000);
    bed.updateContext(bedCtx(JULIAN, 29));
    await clock.advance(18_000);
    check('held freeway speed adopts road over canyon', factory.channels.length === 2 && factory.channels[1].src === 'bed://road');
    await clock.advance(6_000);
    check('the canyon channel retired after the crossfade', factory.channels[0].disposed === true && bed.kind === 'road');
    bed.dispose();
  }

  suite('AM-9 v1.2 bed: quiet-street gate opens in residential central; the urban signal promotes to city-air');
  {
    const clock = new FakeClock();
    const factory = new FakeBedFactory();
    const bed = makeBed(clock, factory, []);
    bed.updateContext(bedCtx(UNIVERSITY_CITY, 8));
    bed.noteFirstSound();
    await clock.flush();
    check('the gate opens the quiet-street bed in residential central', factory.channels.length === 1 && factory.channels[0].src === 'bed://street');
    await clock.advance(4_000);
    // Same ground, urban episode geography: city-air outranks quiet-street.
    bed.updateContext(bedCtx(UNIVERSITY_CITY, 8, { urban: true }));
    await clock.advance(18_000);
    check('the urban signal adopts city-air over quiet-street', factory.channels.length === 2 && factory.channels[1].src === 'bed://city');
    await clock.advance(6_000);
    check('the quiet-street channel retired after the crossfade', factory.channels[0].disposed === true && bed.kind === 'city');
    bed.dispose();
  }

  // ---------------------------------------------------------- S-Z zombie seal
  // Nov 6, 2026 (lane A): the ended freeform tour 585db03c filed
  // a generation_attempt 33 s AFTER its own session_end — its
  // generation loop outlived the tour. The Tour's emit sink is
  // now sealed at end: no event of any type may file after
  // session_end, even when an in-flight generation lands later.
  suite('S-Z ended tour files nothing further (zombie seal)');
  {
    resetLocalStorage();
    let releaseGen = null;
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: [],
      genStoryBehavior: () =>
        new Promise(resolve => {
          releaseGen = () =>
            resolve('A generated story about Balboa Park, told at length and with care. '.repeat(6));
        }),
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    // Drive time forward until a generation is genuinely in
    // flight (its promise still pending), then end the tour.
    for (let i = 0; i < 12 && world.genStoryPrompts.length === 0; i += 1) {
      await world.clock.advance(10_000);
    }
    check(
      'a generation was in flight when the tour ended',
      world.genStoryPrompts.length >= 1,
      `prompts=${world.genStoryPrompts.length}`,
    );
    tour.endTour();
    const endIdx = world.events.map(e => e.type).lastIndexOf('session_end');
    check('session_end filed', endIdx >= 0);
    const filedAtEnd = world.events.length;
    // The in-flight generation lands after the end; timers run
    // on for five more minutes of tour time. Nothing may file.
    if (releaseGen) releaseGen();
    await world.clock.advance(300_000);
    check(
      'zero events of any type after session_end',
      world.events.length === filedAtEnd,
      `extra=${JSON.stringify(world.events.slice(filedAtEnd).map(e => e.type))}`,
    );
  }

  // ---------------------------------------------------------- IB-01 intro-form pure helpers
  suite('IB-01 intro forms: daypart, rotation pool, hook validation');
  {
    check('daypart bands from the device clock', intro.daypartOf(new Date(2026, 10, 11, 7, 30)) === 'early' &&
      intro.daypartOf(new Date(2026, 10, 11, 12, 0)) === 'midday' &&
      intro.daypartOf(new Date(2026, 10, 11, 17, 15)) === 'golden' &&
      intro.daypartOf(new Date(2026, 10, 11, 23, 40)) === 'night' &&
      intro.daypartOf(new Date(2026, 10, 11, 3, 5)) === 'night');
    const base = { recentForms: [], daypartGreeting: false, hookFailed: false, regular: false };
    check('fresh pool offers plain/wandering/hook', JSON.stringify(intro.eligibleIntroForms(base)) === JSON.stringify(['plain', 'wandering', 'hook-question']),
      JSON.stringify(intro.eligibleIntroForms(base)));
    check('a form served within 3 starts leaves the pool',
      !intro.eligibleIntroForms({ ...base, recentForms: ['x', 'plain', 'wandering'] }).includes('plain'));
    check('day-aware needs the daypart greeting', intro.eligibleIntroForms({ ...base, daypartGreeting: true })[0] === 'day-aware' &&
      !intro.eligibleIntroForms(base).includes('day-aware'));
    check('regulars-short needs recency', intro.eligibleIntroForms({ ...base, regular: true }).includes('regulars-short') &&
      !intro.eligibleIntroForms(base).includes('regulars-short'));
    check('a failed hook leaves the pool', !intro.eligibleIntroForms({ ...base, hookFailed: true }).includes('hook-question'));
    check('exhausted pool falls back to the least-recently-served form',
      intro.fallbackIntroForm({ recentForms: ['plain', 'wandering', 'hook-question'], daypartGreeting: false, hookFailed: true, regular: false }) === 'plain');
    check('the rotation pool never contains the killed callback form',
      !intro.eligibleIntroForms(base).includes('callback') &&
      !intro.eligibleIntroForms({ ...base, regular: true, daypartGreeting: true }).includes('callback'));
    check('hook validation: one honest question passes',
      intro.validateHookText('Why does the old ferry landing still lean toward the bay?') !== null);
    check('hook validation: statements, multi-questions and rambling fail',
      intro.validateHookText('The ferry landing leans toward the bay.') === null &&
      intro.validateHookText('Why is it old? And why here?') === null &&
      intro.validateHookText('Short?') === null);
  }

  // ---------------------------------------------------------- IB-02 form rotation across starts
  suite('IB-02 intro forms: rotation never repeats a form within 3 starts');
  {
    resetLocalStorage();
    const forms = [];
    for (let n = 0; n < 6; n += 1) {
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Balboa Park')],
        library: ['Balboa Park'],
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC);
      await world.clock.advance(60_000);
      const primaries = world.eventsOf('opener_clip').filter(e => e.payload.segment === 'primary' || e.payload.segment === 'none');
      check(`start ${n + 1}: exactly one opener form served`, primaries.length === 1, JSON.stringify(world.eventsOf('opener_clip').map(e => e.payload)));
      if (primaries.length === 1) forms.push(primaries[0].payload.form);
      check(`start ${n + 1}: the welcome still sounds`, world.eventsOf('story_played').some(e => typeof e.payload.subject === 'string' && e.payload.subject.startsWith('welcome:')));
      tour.endTour();
    }
    let rotationOk = forms.length === 6;
    for (let i = 0; i + 2 < forms.length; i += 1) {
      const window3 = forms.slice(i, i + 3);
      if (new Set(window3).size !== 3) rotationOk = false;
    }
    check('no form repeats within any 3 consecutive starts', rotationOk, forms.join(','));
    check('the killed callback form is never selected', !forms.includes('callback'), forms.join(','));
    check('forms carry the axis + rung telemetry', forms.every(f => typeof f === 'string' && f.length > 0), forms.join(','));
  }

  // ---------------------------------------------------------- IB-03 callback: KILLED (Nov 16, 2026)
  // Erik's Day-12 verdict on the recap opener: "a little weird…
  // I'd rather just start from fresh." The form is out of the
  // rotation, closeout no longer composes or pre-renders a
  // callback clip (no render spend on a form that can never
  // play), and an asset already sitting in a device's storage
  // is simply never selected — no migration, it just dies
  // unread. These checks pin all three.
  suite('IB-03 intro forms: callback killed — closeout commissions nothing, a planted asset is never selected');
  {
    resetLocalStorage();
    const world1 = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
    });
    const audio1 = new FakeAudio(world1.clock, okPolicy());
    const tour1 = await startAt(world1, audio1, UTC);
    await world1.clock.advance(60_000);
    const cacheBeforeEnd = new Set(world1.cache.keys());
    tour1.endTour();
    await world1.clock.advance(5_000); // any closeout commission would land here
    check('closeout wrote NO callback asset', localStorage.getItem('leo_callback_next') === null,
      localStorage.getItem('leo_callback_next') ?? 'null');
    const newCacheKeys = [...world1.cache.keys()].filter(k => !cacheBeforeEnd.has(k));
    check('closeout commissioned NO render (no new audio cache entries after end)',
      newCacheKeys.length === 0, JSON.stringify(newCacheKeys));

    // A device that still holds a fresh, valid asset from
    // before the kill: the next start ignores it entirely.
    localStorage.setItem('leo_callback_next', JSON.stringify({
      text: 'Welcome back. Last time out we were around University City, and Balboa Park was the story that stuck. Let\'s see what today\'s streets have got.',
      record: { areaName: 'University City', lastStoryLabel: 'Balboa Park', owedName: null, endedAt: Date.now() },
      createdAt: Date.now(),
    }));
    const world2 = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
    });
    const audio2 = new FakeAudio(world2.clock, okPolicy());
    const tour2 = await startAt(world2, audio2, UTC);
    const runs2 = watchKinds(world2, tour2);
    await world2.clock.advance(60_000);
    const clips2 = world2.eventsOf('opener_clip');
    check('opener_clip never reports the callback form',
      !clips2.some(e => e.payload.form === 'callback'),
      JSON.stringify(clips2.map(e => e.payload)));
    const primaries = clips2.filter(e => e.payload.segment === 'primary' || e.payload.segment === 'none');
    check('a rotation form (or the greeting-only floor) served instead',
      primaries.length === 1 && primaries[0].payload.form !== 'callback',
      JSON.stringify(clips2.map(e => e.payload)));
    const seq2 = kindSeq(runs2);
    check('order preserved: greeting → opener → welcome', seq2[0] === 'greeting' && seq2[1] === 'opener' && seq2[2] === 'story', seq2.join(','));
    check('the welcome still sounds (the start is fresh, not broken)',
      world2.eventsOf('story_played').some(e => typeof e.payload.subject === 'string' && e.payload.subject.startsWith('welcome:')));
    tour2.endTour();
  }

  // ---------------------------------------------------------- IB-04 hook-question: served / late-discarded
  suite('IB-04 intro forms: hook-question races its slot — served when ready, discarded when late');
  {
    resetLocalStorage();
    const realRandom = Math.random;
    Math.random = () => 0.99; // standard greeting axis; the pool's last entry is the hook
    try {
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Balboa Park')],
        library: ['Balboa Park'],
        genStoryBehavior: prompt =>
          prompt.includes('HOOK QUESTION')
            ? 'Why does the old ferry landing still lean toward the bay?'
            : 'A generated story about the road ahead, told with care and local color. '.repeat(3),
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC);
      await world.clock.advance(60_000);
      const hooks = world.eventsOf('opener_clip').filter(e => e.payload.form === 'hook-question');
      check('a ready hook serves as the primary opener', hooks.length === 1 && hooks[0].payload.segment === 'primary' && hooks[0].payload.sounded === true,
        JSON.stringify(world.eventsOf('opener_clip').map(e => e.payload)));
      check('the hook was commissioned from the welcome fact pack', world.genStoryPrompts.some(p => p.includes('HOOK QUESTION') && p.includes('FACT PACK')));
      tour.endTour();
    } finally {
      Math.random = realRandom;
    }

    resetLocalStorage();
    Math.random = () => 0.99;
    try {
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Balboa Park')],
        library: ['Balboa Park'],
        genStoryBehavior: prompt =>
          prompt.includes('HOOK QUESTION')
            ? new Promise(() => {}) // the hook never lands inside its slot
            : 'A generated story about the road ahead, told with care and local color. '.repeat(3),
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC);
      await world.clock.advance(90_000);
      const clips = world.eventsOf('opener_clip');
      check('a late hook is discarded — never served', !clips.some(e => e.payload.form === 'hook-question'), JSON.stringify(clips.map(e => e.payload)));
      const fb = clips.filter(e => e.payload.segment === 'primary');
      check('the displaced bank clip serves one rung down (hook-late)', fb.length === 1 && fb[0].payload.form === 'wandering' && fb[0].payload.fallback_rung === 'hook-late' && fb[0].payload.sounded === true,
        JSON.stringify(clips.map(e => e.payload)));
      check('the welcome still sounds behind the degraded opener', world.eventsOf('story_played').some(e => typeof e.payload.subject === 'string' && e.payload.subject.startsWith('welcome:')));
      tour.endTour();
    } finally {
      Math.random = realRandom;
    }
  }

  // ---------------------------------------------------------- IB-05 greeting-only (R2)
  suite('IB-05 intro forms: greeting-only start — regular, every form on cooldown');
  {
    resetLocalStorage();
    localStorage.setItem('leo_intro_form_history', JSON.stringify(['callback', 'plain', 'wandering', 'regulars-short']));
    localStorage.setItem('leo_last_tour_start_at', JSON.stringify(Date.now() - 3600_000));
    const realRandom = Math.random;
    Math.random = () => 0.99; // standard greeting axis (no day-aware in the pool)
    try {
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Balboa Park')],
        library: ['Balboa Park'],
        genStoryBehavior: prompt => {
          if (prompt.includes('HOOK QUESTION')) throw new Error('hook generation down');
          return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
        },
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC);
      const runs = watchKinds(world, tour);
      await world.clock.advance(60_000);
      const clips = world.eventsOf('opener_clip');
      check('greeting-only files its opener_clip record (segment none)', clips.length === 1 && clips[0].payload.segment === 'none' && clips[0].payload.form === 'greeting-only',
        JSON.stringify(clips.map(e => e.payload)));
      const seq = kindSeq(runs);
      check('no opener sounds: greeting → welcome directly', seq[0] === 'greeting' && seq[1] === 'story' && !seq.includes('opener'), seq.join(','));
      tour.endTour();
    } finally {
      Math.random = realRandom;
    }
  }

  // ---------------------------------------------------------- IB-06 freeform planned silence (R1)
  suite('IB-06 planned silence: freeform corridor beat — guarded, telemetered, filler stands down');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park'), makeCandidate('North Park'), makeCandidate('Coronado'), makeCandidate('Ocean Beach')],
      library: ['Balboa Park', 'North Park', 'Coronado', 'Ocean Beach'],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC, 25); // freeway speed: a corridor stretch
    const runs = watchKinds(world, tour);
    for (let n = 0; n < 10; n += 1) {
      tour.onPosition({ lat: UTC.lat + 0.004 * (n + 1), lng: UTC.lng, speedMps: 25, headingDeg: 180 });
      await world.clock.advance(20_000);
    }
    const silences = world.eventsOf('planned_silence').filter(e => e.payload.mode === 'freeform');
    check('a planned silence sounded on the corridor stretch', silences.length >= 1, `count=${silences.length}`);
    check('the beat is the composed 3 s (R1 limit)', silences.every(e => e.payload.duration_s === 3), JSON.stringify(silences.map(e => e.payload)));
    const firstSilence = runs.find(r => r.kind === 'silence');
    check('never in the first 60 s', firstSilence !== undefined && firstSilence.at >= 60_000, `at=${firstSilence?.at}`);
    check('the beat occupies the slot as a silence item', firstSilence !== undefined, JSON.stringify(runs.slice(0, 12)));
    check('at most 3 beats in the tour', silences.length <= 3, `count=${silences.length}`);
    tour.endTour();
  }

  // ---------------------------------------------------------- IB-07 route breath vs planned silence
  suite('IB-07 planned silence: the produced breath never stacks on a silence');
  {
    const breath = routeInterItemGapMs({
      closing: false,
      lastSettled: { sounded: true, skipped: false, planItem: true },
      next: { planItem: true, expireProgress: null, departure: false },
      lastProgress: 0.2,
      progressPerSec: null,
    });
    const intoSilence = routeInterItemGapMs({
      closing: false,
      lastSettled: { sounded: true, skipped: false, planItem: true },
      next: { planItem: true, expireProgress: null, departure: false, silence: true },
      lastProgress: 0.2,
      progressPerSec: null,
    });
    const outOfSilence = routeInterItemGapMs({
      closing: false,
      lastSettled: { sounded: true, skipped: false, planItem: true, silence: true },
      next: { planItem: true, expireProgress: null, departure: false },
      lastProgress: 0.2,
      progressPerSec: null,
    });
    check('a back-to-back plan transition breathes (700 ms)', breath === 700, `breath=${breath}`);
    check('into a silence: standing gap only — the silence is the beat', intoSilence === 600, `gap=${intoSilence}`);
    check('out of a silence: standing gap only', outOfSilence === 600, `gap=${outOfSilence}`);
  }

  // ---------------------------------------------------------- CB corridor buffer
  // Buffer calibration (Nov 12, 2026 — Erik's Option A ruling after
  // the Harbor Drive field note; sim: scripts/route-mode/
  // corridor-buffer-sim.mjs). The buffer tightened 450 → 250 m:
  // at 450, ~62% of a Harbor Drive drive sat inside a northbound
  // I-5 segment's buffer and an I-5 story served on Harbor Drive.
  // 200 m was rejected on evidence: at a 200 m chord bulge / lateral
  // offset the on-freeway retention collapses (~49%), while at
  // 250 m every tested case retains exactly as at 450.
  suite('CB-01 corridor buffer: shipped value is the calibrated 250 m');
  {
    check('CORRIDOR_BUFFER_M is 250', CORRIDOR_BUFFER_M === 250, `buffer=${CORRIDOR_BUFFER_M}`);
  }
  suite('CB-02 corridor buffer: Harbor Drive no longer matches I-5 at 285 m cross-track');
  {
    // On the Harbor Drive alignment by the NBSD gate; the app's
    // I-5 North: National City to Barrio Logan polyline runs 285 m
    // east of this point, heading-compatible (Harbor heading ~338°,
    // segment bearing ~320°, inside the 50° tolerance). This is
    // Erik's Nov 12 serve geometry in miniature.
    const pt = { lat: 32.68555, lng: -117.13117, heading: 338 };
    const at450 = matchCorridor(pt, 450);
    check(
      'at the old 450 m buffer the point matched I-5 North: National City to Barrio Logan',
      at450?.segment.displayName === 'I-5 North: National City to Barrio Logan',
      `got ${at450?.segment.displayName ?? 'null'} @ ${at450?.distanceM?.toFixed(0)}m`,
    );
    const atShipped = matchCorridor(pt);
    check(
      'at the shipped buffer the point matches no I-5 segment',
      atShipped === null || atShipped.segment.freeway !== 'I-5',
      `got ${atShipped?.segment.displayName ?? 'null'}`,
    );
  }
  suite('CB-03 corridor buffer: interchange-proximity — a driver bulged off a stack-zone chord still matches');
  {
    // The longest stack-zone leg in the dataset: I-805 North,
    // Mission Valley to Kearny Mesa (2,737 m, through the SR-52
    // stack). Its midpoint displaced 175 m perpendicular — the
    // chord-bulge a driver on the true curve legitimately carries
    // there — must still match the segment at the shipped buffer.
    const seg = CORRIDOR_SEGMENTS.find(s => s.displayName === 'I-805 North: Mission Valley to Kearny Mesa');
    check('the named stack-zone segment exists', !!seg, 'I-805 North: Mission Valley to Kearny Mesa');
    const MLAT = 111_320;
    const mlng = la => MLAT * Math.cos((la * Math.PI) / 180);
    const dM = (a, b) => Math.hypot((b.lat - a.lat) * MLAT, (b.lng - a.lng) * mlng(a.lat));
    const bear = (a, b) => ((Math.atan2((b.lng - a.lng) * mlng(a.lat), (b.lat - a.lat) * MLAT) * 180) / Math.PI + 360) % 360;
    const off = (p, brg, m) => {
      const r = (brg * Math.PI) / 180;
      return { lat: p.lat + (m * Math.cos(r)) / MLAT, lng: p.lng + (m * Math.sin(r)) / mlng(p.lat) };
    };
    let leg = null;
    for (let i = 0; i < seg.polyline.length - 1; i++) {
      const L = dM(seg.polyline[i], seg.polyline[i + 1]);
      if (!leg || L > leg.L) leg = { a: seg.polyline[i], b: seg.polyline[i + 1], L };
    }
    const mid = { lat: (leg.a.lat + leg.b.lat) / 2, lng: (leg.a.lng + leg.b.lng) / 2 };
    const brg = bear(leg.a, leg.b);
    for (const side of [1, -1]) {
      const p = off(mid, brg + 90, side * 175);
      const m = matchCorridor({ lat: p.lat, lng: p.lng, heading: brg });
      check(
        `175 m bulge (side ${side > 0 ? '+' : '−'}) still matches I-805 northbound`,
        !!m && m.segment.freeway === 'I-805' && m.segment.direction === 'northbound',
        `got ${m?.segment.displayName ?? 'null'}`,
      );
    }
    // Boundary discipline at the same midpoint: 240 m retains the
    // segment itself; 260 m (beyond the shipped buffer) does not.
    // Corridor-arm maintenance (Nov 25, 2026): this stretch now carries
    // an offset twin ('I-805 North: Mission Valley to University City',
    // banked with the corridor arm) whose sub-chord passes 0.2 m nearer
    // these displaced points than the parent's single 2,737 m chord, so
    // inside the buffer the match may be the parent or its twin — both
    // are this stretch of I-805 northbound, and retaining either is the
    // discipline this suite measures. The 260 m side is strengthened to
    // match: beyond the buffer, neither the parent nor the twin may
    // answer. (Test maintenance only, in the bank-extension selector-
    // pinning pattern: no check removed, the boundary asserted at the
    // same two distances.)
    const twin = CORRIDOR_SEGMENTS.find(s => s.id === 'i-805-nb-mission-valley-kearny-mesa-offset');
    const p240 = off(mid, brg + 90, 240);
    const m240 = matchCorridor({ lat: p240.lat, lng: p240.lng, heading: brg });
    check('240 m off-chord retains the segment itself', m240?.segment === seg || (!!twin && m240?.segment === twin), `got ${m240?.segment.displayName ?? 'null'}`);
    const p260 = off(mid, brg + 90, 260);
    const m260 = matchCorridor({ lat: p260.lat, lng: p260.lng, heading: brg });
    check('260 m off-chord no longer returns the segment', m260?.segment !== seg && (!twin || m260?.segment !== twin), `got ${m260?.segment.displayName ?? 'null'}`);
  }

  // ---------------------------------------------------------- PF user profile
  // The personalization tool (Nov 13, 2026): these suites drive
  // the SHIPPED default store (the harness's localStorage shim)
  // end to end — the pure-logic depth (decay clocks, inference
  // math, vocab filters) is proven in the route harness's PF
  // suites through the store seam.
  suite('PF-01 profile (shipped store): seed save persists to localStorage and reads back');
  {
    resetLocalStorage();
    check('a fresh device offers the seed card', profile.shouldOfferSeed() === true);
    profile.setDeclaredTaste('cuisines', ['seafood'], 'seed-card');
    profile.setDeclaredConstraint('alcoholOk', true, 'seed-card');
    profile.setSeedState('completed');
    check(
      'the profile document is in localStorage under its key',
      typeof localStorage.getItem(profile.PROFILE_STORAGE_KEY) === 'string',
    );
    const view = profile.getProfile();
    check('declared tastes read back', view.tastes.cuisines.join() === 'seafood', JSON.stringify(view.tastes));
    check('declared constraints read back', profile.getConstraints().alcoholOk === true);
    check('a completed seed is not re-offered', profile.shouldOfferSeed() === false);
  }
  suite('PF-02 profile (shipped store): inference lands through the default store; pause empties the reads');
  {
    resetLocalStorage();
    profile.observeThreadPick('Coast');
    profile.observeStoryOutcome({ topics: ['Coast'], completed: true, soundedMs: 60000 });
    const inputs = profile.matchInputs();
    check(
      'thread pick + completion surface as one inferred Coast weight',
      inputs.topics.length === 1 && inputs.topics[0].topic === 'Coast' && inputs.topics[0].source === 'inferred',
      JSON.stringify(inputs.topics),
    );
    profile.setPaused(true);
    check('paused match inputs are empty', profile.matchInputs().topics.length === 0);
    check('paused constraints are empty', profile.getConstraints().budgetComfort === null);
    profile.setPaused(false);
    check('resuming restores the reads', profile.matchInputs().topics.length === 1);
  }
  suite('PF-03 profile (shipped store): export → wipe → import round-trips; a tainted import is rejected');
  {
    resetLocalStorage();
    profile.setDeclaredTaste('activities', ['live-music', 'markets'], 'seed-card');
    const exported = profile.exportProfile();
    profile.wipeProfile();
    check('wipe clears the stored document', localStorage.getItem(profile.PROFILE_STORAGE_KEY) === null);
    check('the export imports', profile.importProfile(exported).ok === true);
    check(
      'values survive the round trip exactly',
      JSON.stringify(JSON.parse(profile.exportProfile())) === JSON.stringify(JSON.parse(exported)),
    );
    const tainted = JSON.stringify({ ...JSON.parse(exported), income: 120000 });
    check('an import carrying a forbidden key is rejected whole', profile.importProfile(tainted).ok === false);
    check(
      'the rejected import changed nothing',
      profile.getProfile().tastes.activities.join() === 'live-music,markets',
    );
  }

  // ---------------------------------------------------------- FP: the freeform priority package (Erik's ruling, Nov 15, 2026)
  // Three changes, one package:
  //  (1) Houses out of Tier-1 — discovery no longer lets a
  //      National Register listing confer Tier-1 on a
  //      house-class candidate; the curated destination-house
  //      exceptions (tier1HouseExceptions) keep it. The portal
  //      gate is unchanged: a house may still serve, as a
  //      portal — it just carries no tier privilege.
  //  (2) Speed-regime priority — at or above FREEWAY_MPS a
  //      corridor offer is priority-class against ordinary
  //      waiters, and a 'buffer' landing is retained one-deep
  //      (corridor-pending) for promotion at the next story
  //      transition, ahead of uncommitted Tier-1 pendings,
  //      while the driver is still on-segment at speed. Below
  //      the line the corridor lane is byte-identical to the
  //      Nov 5 ruling's shape. (Absorbs corridor fix 3.)
  //      RE-KEYED Nov 20, 2026 (gate Item 1): freeway pace is
  //      the road's verdict — a banked-segment match at any
  //      speed engages the same priority + retention, and
  //      speed no longer kills a retained item on its
  //      segment. FP-5c / FP-6 / FP-6b are re-pinned to the
  //      new keying; the RC suites below pin the Day-14 shape
  //      end-to-end.
  //  (3) The welcome lane shares the serve cycle's
  //      density-sets-the-cut rule via versionedEntry: where
  //      an intro twin exists and the ground is dense, the
  //      cut is the welcome that serves.
  const fpMpdLat = 111_320;
  const fpMpdLng = lat => fpMpdLat * Math.cos((lat * Math.PI) / 180);
  const fpDistM = (a, b) => Math.hypot((b.lat - a.lat) * fpMpdLat, (b.lng - a.lng) * fpMpdLng(a.lat));
  const fpSegLen = s => s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + fpDistM(p, s.polyline[i - 1])), 0);
  // The longest real segment, resolved through the matcher
  // itself (overlapping segments share pavement — bank
  // whichever segment the matcher returns at the start point).
  const fpPickSeg = () => {
    // Pinned by id (Nov 25, 2026, bank extension): this selector
    // used to take the bank's longest segment, which was the
    // SR-125 San Miguel Road piece until the extension added
    // longer rural segments east (I-8 Jacumba at 10.3 km). The
    // FP/RC choreography was built around this segment's
    // geometry; pinning keeps the suites on their original
    // subject as the bank grows.
    const picked = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-125-nb-san-miguel-road-sweetwater-crossing') ?? CORRIDOR_SEGMENTS.filter(s => fpSegLen(s) > 4000).reduce((a, b) => (fpSegLen(a) > fpSegLen(b) ? a : b));
    const start = picked.polyline[0];
    const second = picked.polyline[1];
    const heading = ((Math.atan2((second.lng - start.lng) * fpMpdLng(start.lat), (second.lat - start.lat) * fpMpdLat) * 180) / Math.PI + 360) % 360;
    const seg = matchCorridor({ lat: start.lat, lng: start.lng, heading })?.segment ?? picked;
    return { seg, start: seg.polyline[0], heading };
  };
  const fpAlong = (s, frac) => {
    const total = fpSegLen(s);
    let acc = 0;
    for (let i = 1; i < s.polyline.length; i++) {
      const a = s.polyline[i - 1];
      const b = s.polyline[i];
      const leg = fpDistM(b, a);
      if (acc + leg >= total * frac) {
        const t = (total * frac - acc) / leg;
        return {
          lat: a.lat + (b.lat - a.lat) * t,
          lng: a.lng + (b.lng - a.lng) * t,
          heading: ((Math.atan2((b.lng - a.lng) * fpMpdLng(a.lat), (b.lat - a.lat) * fpMpdLat) * 180) / Math.PI + 360) % 360,
        };
      }
      acc += leg;
    }
    const last = s.polyline[s.polyline.length - 1];
    return { lat: last.lat, lng: last.lng, heading: 180 };
  };
  // Places is the one live-shaped seam inside discovery; stub
  // fetch so the suite makes zero network calls (the registry
  // half of discovery is bundled data and runs for real).
  const fpStubFetch = places => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ places }) });
    return () => {
      globalThis.fetch = real;
    };
  };
  const fpPlace = (name, lat, lng) => ({
    displayName: { text: name },
    location: { latitude: lat, longitude: lng },
    rating: 4.8,
    userRatingCount: 120,
    types: ['tourist_attraction'],
    formattedAddress: '1 Test Way',
  });

  suite('FP-1 houses out of Tier-1: a national house is not Tier-1 in discovery; a non-house national landmark still is');
  {
    resetLocalStorage();
    const restore = fpStubFetch([]);
    try {
      // Radius 100: Sweet's ground is isolated at that range
      // (the nearest other record is 102 m out), so the
      // candidate is Sweet's own, unfolded.
      const around = await facts.discoverCandidates({ lat: 32.738374, lng: -117.167262 }, 100);
      const sweet = around.find(c => c.name === 'A.H. Sweet Residences');
      check('the national house candidate is discovered', Boolean(sweet), around.map(c => c.name).join(','));
      check('A.H. Sweet Residences (national, house) is NOT Tier-1', sweet?.tier1 === false, `tier1=${sweet?.tier1}`);
      check('its registry record still rides the candidate (the boost path is untouched)', Boolean(sweet?.registry));
      // The Gaslamp cluster folds several national non-house
      // records onto one candidate; whichever name it carries,
      // that ground is Tier-1.
      const downtown = await facts.discoverCandidates({ lat: 32.714025, lng: -117.161348 }, 250);
      const theatre =
        downtown.find(c => c.registry?.name === 'Balboa Theatre') ??
        downtown.reduce((best, c) =>
          !best || fpDistM(c, { lat: 32.714025, lng: -117.161348 }) < fpDistM(best, { lat: 32.714025, lng: -117.161348 }) ? c : best, null);
      check('the non-house national landmark ground is discovered', Boolean(theatre), downtown.map(c => c.name).join(','));
      check('Balboa Theatre ground (national, not a house) is still Tier-1', theatre?.tier1 === true, `tier1=${theatre?.tier1}`);
    } finally {
      restore();
    }
  }

  suite('FP-2 houses out of Tier-1: the curated tour-importance exception keeps Tier-1 (both discovery paths)');
  {
    resetLocalStorage();
    const restore = fpStubFetch([]);
    try {
      // Radius 100 keeps each house's ground unfolded (the
      // nearest neighbours are 102 m+ out for both).
      const around = await facts.discoverCandidates({ lat: 32.741362, lng: -117.157981 }, 100);
      const marston = around.find(c => c.name === 'George Marston House');
      check('the Marston candidate is discovered', Boolean(marston), around.map(c => c.name).join(','));
      check('George Marston House (excepted, tour-important) keeps Tier-1', marston?.tier1 === true, `tier1=${marston?.tier1}`);
      // Burnham-Marston flipped when the exception list grew to
      // the full Nov 15 audits: struck under the withdrawn
      // visitability bar, kept under tour importance (the
      // Prairie School landmark in the Gill/Waterman/Marston
      // cluster). It now keeps Tier-1 on its own ground.
      const burnhamAround = await facts.discoverCandidates({ lat: 32.742716, lng: -117.157343 }, 100);
      const burnham = burnhamAround.find(c => c.name === 'Burnham-Marston House');
      check('Burnham-Marston House is discovered on its own ground', Boolean(burnham), burnhamAround.map(c => c.name).join(','));
      check('Burnham-Marston (national house, excepted under the v2 list) keeps Tier-1', burnham?.tier1 === true, `tier1=${burnham?.tier1}`);
      // The negative control moved to Brawn: a national house
      // the v2 list struck (audit DEAD WEIGHT), alone on its
      // Vista ground — no fold partners within 100 m.
      const brawnAround = await facts.discoverCandidates({ lat: 33.186239, lng: -117.248023 }, 100);
      const brawn = brawnAround.find(c => c.name === 'Brawn, Charles A., House');
      check('Brawn, Charles A., House is discovered on its own ground', Boolean(brawn), brawnAround.map(c => c.name).join(','));
      check('Brawn (national house, NOT excepted) is not Tier-1', brawn?.tier1 === false, `tier1=${brawn?.tier1}`);
      check('the predicate names an exception', facts.isTier1HouseException('George Marston House') === true);
      check('the predicate names nothing else on the street', facts.isTier1HouseException('A.H. Sweet Residences') === false);
    } finally {
      restore();
    }
    // The Places-fold path: a Places candidate merged with the
    // registry record must reach the same verdict — including
    // when Google's display name carries the middle initial
    // and only the registry's own name matches the key.
    const restore2 = fpStubFetch([
      fpPlace('A.H. Sweet Residences', 32.738374, -117.167262),
      fpPlace('George W. Marston House', 32.741362, -117.157981),
    ]);
    try {
      const sweet = (await facts.discoverCandidates({ lat: 32.738374, lng: -117.167262 }, 250)).find(
        c => c.name === 'A.H. Sweet Residences',
      );
      check('the Places-folded national house is not Tier-1 either', sweet?.tier1 === false, `tier1=${sweet?.tier1}`);
      const marston = (await facts.discoverCandidates({ lat: 32.741362, lng: -117.157981 }, 250)).find(
        c => c.name === 'George W. Marston House',
      );
      check('the Places-folded Marston (W. form) keeps Tier-1 via the registry name', marston?.tier1 === true, `tier1=${marston?.tier1}`);
    } finally {
      restore2();
    }
  }

  suite('FP-3 houses out of Tier-1: no pending-lane claim and no displacement protection for a national house');
  {
    resetLocalStorage();
    // The candidate below is exactly what discovery returns
    // for a national house after FP-1 (tier1: false) — the
    // fixture house is A.H. Sweet Residences, FP-1's own case
    // (Burnham-Marston held the role until the v2 exception
    // list made it Tier-1; FP-2 pins that flip). Its payload
    // stands on its ground — the gate would license the serve
    // if it could take a slot.
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park')],
      library: [
        'Alpha Park',
        { name: 'Waiter Place', lat: UTC.lat + 0.004, lng: UTC.lng },
        { name: 'A.H. Sweet Residences', lat: UTC.lat + 0.0045, lng: UTC.lng },
        { name: 'Grand Museum', lat: UTC.lat + 0.0045, lng: UTC.lng },
        // The part-2 displacer rides the shelf: a live
        // candidate would be refused by the generation fit
        // gate (the queue ahead of it is minutes long), never
        // reaching the displacement ruling under test.
        { name: 'Fresh Plaza', lat: UTC.lat, lng: UTC.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000 }));
    const { tour } = await healthyOpening(world, audio);
    const soundedLabels = watchLabels(world, tour);
    // Part 1: an ordinary waiter holds the slot. A Tier-1
    // house would displace it by priority or wait it out in
    // the pending lane; a non-Tier-1 house can do neither —
    // the fresher test is its only road in, and it fails it:
    // the waiter sits on the driver's own ground (~0 m), the
    // house ~55 m off, and the mint gap is seconds, not 30 s.
    world.candidates = [makeCandidate('Waiter Place', { lat: UTC.lat + 0.004, lng: UTC.lng, distanceM: 60 })];
    tour.onPosition({ lat: UTC.lat + 0.002, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000); // waiter slotted behind Alpha
    world.candidates = [makeCandidate('A.H. Sweet Residences', { tier1: false, lat: UTC.lat + 0.0045, lng: UTC.lng })];
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(6_000); // the house is offered and lands 'buffer', repeatedly
    check('the national house never committed behind an ordinary waiter',
      !world.eventsOf('story_played').some(e => e.payload.subject === 'a.h. sweet residences'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    // Part 2: with the slot free the house MAY slot (portal
    // license in hand) — but it waits unprotected: a fresher
    // ordinary newcomer displaces it like any ordinary story.
    world.candidates = [];
    await world.clock.advance(100_000); // Alpha ends; the waiter sounds (90 s)
    world.candidates = [makeCandidate('A.H. Sweet Residences', { tier1: false, lat: UTC.lat + 0.0045, lng: UTC.lng })];
    // A >200 m move so the serve cycle actually runs (the
    // house's own anchor is its row, not the driver's feet).
    tour.onPosition({ lat: UTC.lat + 0.009, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000); // the house slots behind the waiter
    check('the house slotted once the slot was free (the gate licenses it)',
      world.eventsOf('story_played').some(e => e.payload.subject === 'a.h. sweet residences'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    // A fresh ordinary candidate at the driver's feet is the
    // displacer (the waiter itself is already told).
    world.candidates = [makeCandidate('Fresh Plaza', { lat: UTC.lat, lng: UTC.lng, distanceM: 10 })];
    tour.onPosition({ lat: UTC.lat, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(4_000);
    const drops = world.eventsOf('story_dropped');
    // Dec 31, 2026 compelling-first: Fresh Plaza may already have
    // committed via coordinate library supply before the house
    // slotted, leaving no newcomer to displace it. Either road
    // proves the house held no tier protection.
    check('a fresher ordinary newcomer displaces the waiting house (no tier protection)',
      drops.some(d => d.payload.reason === 'displaced-fresher') ||
        world.eventsOf('story_played').some(e => e.payload.subject === 'fresh plaza'),
      JSON.stringify(drops.map(d => d.payload)));
    check('the displaced house never sounded', !soundedLabels.includes('A.H. Sweet Residences'), soundedLabels.join(','));
    check('its payload never sounded either (the obligation died with the commit)',
      !soundedLabels.includes('Grand Museum'), soundedLabels.join(','));
    tour.endTour();
  }

  suite('FP-4 speed regime: an at-speed corridor offer displaces an ordinary waiter by priority (fresher cannot decide it)');
  {
    resetLocalStorage();
    const { seg, start, heading } = fpPickSeg();
    const mid = fpAlong(seg, 0.5);
    // Fixture math: the waiter sits ON the midpoint — its
    // anchor is ~0 m from the driver, the corridor item's
    // nearest-point anchor is ~0 m too, and the waiter was
    // minted seconds before the offer. Both fresher prongs
    // (150 m closer, 30 s newer) fail by construction; only
    // priority can move this waiter.
    check('fixture: the fresher distance prong cannot decide it', !(0 + 150 < 0), 'dn≈0 dw≈0');
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: start.lat, lng: start.lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: start.lat, lng: start.lng },
        seg.displayName,
        { name: 'Waiter Place', lat: mid.lat, lng: mid.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000 }));
    const tour = await startAt(world, audio, start, 8, heading);
    const soundedLabels = watchLabels(world, tour);
    await world.clock.advance(40_000); // greeting + opener + welcome; Alpha playing (90 s)
    world.candidates = [makeCandidate('Waiter Place', { lat: mid.lat, lng: mid.lng, distanceM: 0 })];
    // The waiter slots from a heading-less fix at the
    // midpoint: since the Nov 20, 2026 road-class re-key, a
    // headed on-segment fix serves the corridor on the spot
    // (RC-1) — the choreography needs the trigger stood down
    // until the offer moment, and a heading-less crawl fix
    // makes no road-class claim (RC-3's boundary).
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 8, headingDeg: null });
    await world.clock.advance(3_000); // waiter slotted behind Alpha
    check('waiter slotted behind the playing story',
      world.eventsOf('story_played').some(e => e.payload.subject === 'waiter place'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
    await world.clock.advance(3_000); // the at-speed corridor offer meets the waiter
    const drops = world.eventsOf('story_dropped');
    check('the waiter is displaced by priority, not fresher',
      drops.some(d => d.payload.reason === 'displaced-priority') &&
        !drops.some(d => d.payload.reason === 'displaced-fresher'),
      JSON.stringify(drops.map(d => d.payload)));
    check('the corridor story committed',
      world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    await world.clock.advance(150_000); // Alpha ends; the corridor story sounds
    check('the corridor story sounds after the playing story', soundedLabels.includes(seg.displayName), soundedLabels.join(','));
    check('the displaced waiter never sounded', !soundedLabels.includes('Waiter Place'), soundedLabels.join(','));
    tour.endTour();
  }

  suite('FP-5 speed regime: a buffered at-speed corridor item is retained and promoted ahead of a Tier-1 pending');
  {
    resetLocalStorage();
    const { seg, start, heading } = fpPickSeg();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: start.lat, lng: start.lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: start.lat, lng: start.lng },
        seg.displayName,
        { name: 'Tier One Museum', lat: start.lat, lng: start.lng },
        { name: 'Tier Two Castle', lat: start.lat, lng: start.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000 }));
    const tour = await startAt(world, audio, start, 8, heading);
    const soundedLabels = watchLabels(world, tour);
    await world.clock.advance(40_000); // opening done; Alpha playing (45 s)
    const p1 = fpAlong(seg, 0.05);
    world.candidates = [makeCandidate('Tier One Museum', { tier1: true, lat: start.lat, lng: start.lng })];
    // Tier One slots from OFF the segment: since the Nov 20,
    // 2026 road-class re-key, an on-segment fix serves the
    // corridor into the empty slot on the spot (RC-1), which
    // would collapse the staging below.
    tour.onPosition({ lat: p1.lat, lng: p1.lng + 0.005, speedMps: 8, headingDeg: p1.heading });
    await world.clock.advance(3_000); // Tier One slotted as the waiter
    const p2 = fpAlong(seg, 0.12);
    world.candidates = [makeCandidate('Tier Two Castle', { tier1: true, lat: start.lat, lng: start.lng })];
    tour.onPosition({ lat: p2.lat, lng: p2.lng + 0.005, speedMps: 8, headingDeg: p2.heading });
    await world.clock.advance(3_000); // Tier Two offered → pending lane
    check('Tier Two waits in the pending lane (not committed)',
      !world.eventsOf('story_played').some(e => e.payload.subject === 'tier two castle'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    // The at-speed corridor offer meets the Tier-1 waiter:
    // priority cannot displace it, so the item is retained.
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    await world.clock.advance(3_000);
    check('the corridor item is not committed yet (retained, not slotted)',
      !world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('no corridor-pending marker has fired yet',
      world.eventsOf('corridor_pending_promoted').length === 0 && world.eventsOf('corridor_pending_dropped').length === 0,
      JSON.stringify([...world.eventsOf('corridor_pending_promoted'), ...world.eventsOf('corridor_pending_dropped')].map(e => e.payload)));
    // Alpha ends → Tier One dequeues → the refill promotes
    // the retained corridor item into the slot AHEAD of the
    // pending Tier Two.
    await world.clock.advance(45_000);
    const promoted = world.eventsOf('corridor_pending_promoted');
    check('the promotion marker fired for this segment',
      promoted.length === 1 && promoted[0].payload.segment_id === seg.id,
      JSON.stringify(promoted.map(e => e.payload)));
    const commits = world.eventsOf('story_played').map(e => e.payload.subject);
    check('the corridor item committed before the pending Tier Two',
      commits.indexOf(`corridor:${seg.id}`) >= 0 &&
        (commits.indexOf('tier two castle') === -1 || commits.indexOf(`corridor:${seg.id}`) < commits.indexOf('tier two castle')),
      commits.join(','));
    await world.clock.advance(200_000); // everything plays out
    const order = ['Alpha Park', 'Tier One Museum', seg.displayName, 'Tier Two Castle'].map(l => soundedLabels.indexOf(l));
    check('sounding order: Alpha → Tier One → corridor → Tier Two',
      order.every(i => i >= 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3],
      soundedLabels.join(','));
    tour.endTour();
  }

  suite('FP-5b speed regime: the retained item is dropped on segment exit');
  {
    resetLocalStorage();
    const { seg, start, heading } = fpPickSeg();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: start.lat, lng: start.lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: start.lat, lng: start.lng },
        seg.displayName,
        { name: 'Tier One Museum', lat: start.lat, lng: start.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000 }));
    const tour = await startAt(world, audio, start, 8, heading);
    const soundedLabels = watchLabels(world, tour);
    await world.clock.advance(40_000);
    const p1 = fpAlong(seg, 0.05);
    world.candidates = [makeCandidate('Tier One Museum', { tier1: true, lat: start.lat, lng: start.lng })];
    // Tier One slots from OFF the segment (the Nov 20, 2026
    // road-class re-key serves an on-segment fix's corridor
    // on the spot — RC-1).
    tour.onPosition({ lat: p1.lat, lng: p1.lng + 0.005, speedMps: 8, headingDeg: p1.heading });
    await world.clock.advance(3_000); // Tier One slotted
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    await world.clock.advance(3_000); // corridor offer buffers → retained
    // Drive off the segment (4+ km perpendicular), still fast.
    tour.onPosition({ lat: start.lat, lng: start.lng + 0.05, speedMps: 27, headingDeg: heading });
    await world.clock.advance(2_000);
    const dropped = world.eventsOf('corridor_pending_dropped');
    check('the drop marker fired with reason segment-exit',
      dropped.length === 1 && dropped[0].payload.segment_id === seg.id && dropped[0].payload.reason === 'segment-exit',
      JSON.stringify(dropped.map(e => e.payload)));
    await world.clock.advance(200_000);
    check('no promotion ever fired', world.eventsOf('corridor_pending_promoted').length === 0);
    check('the corridor story never committed or sounded',
      !world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`) &&
        !soundedLabels.includes(seg.displayName),
      soundedLabels.join(','));
    tour.endTour();
  }

  // FP-5c as first pinned (Nov 15, 2026) asserted the retained
  // item DIED when speed fell below the line on its segment.
  // Erik's Nov 20, 2026 ruling (gate Item 1) repeals exactly
  // that: the regime is keyed to the road, so a slowdown ON
  // the segment is traffic, not an exit. The suite below is
  // the same fixture with the verdict reversed.
  suite('FP-5c road class: the retained item SURVIVES a slowdown on its segment and promotes (Nov 20 re-key)');
  {
    resetLocalStorage();
    const { seg, start, heading } = fpPickSeg();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: start.lat, lng: start.lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: start.lat, lng: start.lng },
        seg.displayName,
        { name: 'Tier One Museum', lat: start.lat, lng: start.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000 }));
    const tour = await startAt(world, audio, start, 8, heading);
    const soundedLabels = watchLabels(world, tour);
    await world.clock.advance(40_000);
    const p1 = fpAlong(seg, 0.05);
    world.candidates = [makeCandidate('Tier One Museum', { tier1: true, lat: start.lat, lng: start.lng })];
    // Tier One slots from OFF the segment (the Nov 20, 2026
    // road-class re-key serves an on-segment fix's corridor
    // on the spot — RC-1).
    tour.onPosition({ lat: p1.lat, lng: p1.lng + 0.005, speedMps: 8, headingDeg: p1.heading });
    await world.clock.advance(3_000); // Tier One slotted
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    await world.clock.advance(3_000); // corridor offer buffers → retained
    // Slow down ON the segment: traffic, not an exit — under
    // the road-class keying the retained item stands.
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 8, headingDeg: heading });
    await world.clock.advance(2_000);
    check('no corridor-pending drop fired for the on-segment slowdown',
      world.eventsOf('corridor_pending_dropped').length === 0,
      JSON.stringify(world.eventsOf('corridor_pending_dropped').map(e => e.payload)));
    // Alpha ends → Tier One dequeues → the refill promotes
    // the retained item, exactly as FP-5's at-speed case.
    await world.clock.advance(60_000);
    const promoted = world.eventsOf('corridor_pending_promoted');
    check('the promotion marker fired for this segment',
      promoted.length === 1 && promoted[0].payload.segment_id === seg.id,
      JSON.stringify(promoted.map(e => e.payload)));
    await world.clock.advance(120_000); // Tier One plays out; the corridor story sounds
    check('the corridor story sounded after Tier One',
      soundedLabels.includes(seg.displayName), soundedLabels.join(','));
    tour.endTour();
  }

  // ---------------------------------------------------------- CS corridor survival (Dec 2, 2026)
  // The Dec 2 drive replay: five corridor pendings were
  // fetched and held behind 83–121 s welcomes/stories, and
  // every one died 'segment-exit' the moment the car crossed
  // its segment's boundary — supply in hand, killed by the
  // wait. The survival grace (Erik's ruling, Dec 2, 2026):
  // crossing the exit no longer kills the pending while the
  // road honestly continues — the fix still matches a segment
  // on the same freeway and direction — and the overshoot
  // past the pending's own exit stays within the dequeue
  // judge's 450 m bound. Leaving the highway, or running
  // past the bound, kills it exactly as before. The fixtures
  // stage the Dec 2 shape on SR-163 SB Mission Valley →
  // Hillcrest (3,005 m; its successor Hillcrest → Downtown
  // continues the same line): a retained pending behind a
  // LONG welcome (100 s synth) and a committed Tier-1 waiter,
  // on a segment short enough that the waiter's anchor stays
  // inside the judge's reach at its dequeue. The successor's
  // telling is deliberately NOT banked in these worlds: no
  // fresher claim mints on the successor stretch, so the
  // survivor is the lane's only claim (when a fresher claim
  // does land, retainCorridorPending's 'replaced' discipline
  // — the survivor stands down for it — is the FP-5 path).
  const csPick = () => {
    const seg =
      CORRIDOR_SEGMENTS.find(s => s.id === 'sr-163-sb-mission-valley-hillcrest') ??
      CORRIDOR_SEGMENTS.find(s => {
        const L = fpSegLen(s);
        return L > 1800 && L < 3400 && CORRIDOR_SEGMENTS.some(t => t.id !== s.id && t.freeway === s.freeway && t.direction === s.direction && t.fromName === s.toName);
      });
    const succ = CORRIDOR_SEGMENTS.find(
      t => t.id !== seg.id && t.freeway === seg.freeway && t.direction === seg.direction && t.fromName === seg.toName,
    );
    const start = seg.polyline[0];
    const second = seg.polyline[1];
    const heading = ((Math.atan2((second.lng - start.lng) * fpMpdLng(start.lat), (second.lat - start.lat) * fpMpdLat) * 180) / Math.PI + 360) % 360;
    return { seg, succ, start, heading };
  };
  const csAlongM = (s, metres) => fpAlong(s, metres / fpSegLen(s));
  // Shared staging (the FP-5 choreography): the long welcome
  // sounding, Alpha Park slotted as the committed Tier-1
  // waiter from off-segment ground, then the at-speed corridor
  // offer — priority cannot displace the Tier-1 waiter, so
  // the item is retained as the corridor pending.
  const csRetain = async (world, tour, seg) => {
    await world.clock.advance(40_000); // greeting + opener; the long welcome is sounding
    const p1 = fpAlong(seg, 0.05);
    tour.onPosition({ lat: p1.lat, lng: p1.lng + 0.005, speedMps: 8, headingDeg: p1.heading });
    await world.clock.advance(3_000); // Alpha slotted as the waiter
    world.candidates = []; // discovery goes quiet: later cycles must not re-offer Alpha
    const mid = fpAlong(seg, 0.5);
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
    await world.clock.advance(3_000); // corridor offer buffers → retained
  };
  const csWorld = (Tour, seg, alphaPos) =>
    makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { tier1: true, lat: alphaPos.lat, lng: alphaPos.lng, distanceM: 100 })],
      library: [{ name: 'Alpha Park', lat: alphaPos.lat, lng: alphaPos.lng }, seg.displayName],
      // The long welcome must be long in TEXT, not just in
      // audio: the player's progress watchdog force-settles
      // an item whose sound runs past its estimated duration
      // + slack, so a 100 s telling needs a 100 s text. The
      // welcome generation is the prompt carrying
      // 'NEIGHBORHOOD WELCOME'; everything else generates at
      // the harness's ordinary length.
      genStoryBehavior: prompt =>
        prompt.includes('NEIGHBORHOOD WELCOME')
          ? 'Welcome to University City, the village above the bay, where the mesas meet the sea and every street climbs toward a view of the water. '.repeat(30)
          : 'A generated story about the road ahead, told with care and local color. '.repeat(3),
    });

  suite('CS-1 corridor survival: a pending crossing its segment exit on the same highway survives and serves (Dec 2 replay)');
  {
    resetLocalStorage();
    const { seg, succ, start, heading } = csPick();
    const alphaPos = fpAlong(seg, 0.85);
    const world = csWorld(Tour, seg, alphaPos);
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000, synth: 100_000 }));
    const tour = await startAt(world, audio, start, 8, heading);
    const labels = watchLabels(world, tour);
    await csRetain(world, tour, seg);
    check('staging: the long welcome is sounding and Alpha waits behind it',
      tour.view().nowPlaying?.label === 'Welcome to University City' && tour.view().upNext === 'Alpha Park',
      `now=${tour.view().nowPlaying?.label} upNext=${tour.view().upNext}`);
    check('the corridor item is retained, not committed',
      !world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('no corridor-pending marker has fired yet',
      world.eventsOf('corridor_pending_promoted').length === 0 &&
        world.eventsOf('corridor_pending_dropped').length === 0 &&
        world.eventsOf('corridor_pending_survived').length === 0);
    // Cross the segment's exit onto its successor — the same
    // freeway, the same direction, ~320 m past the exit
    // (inside the judge's 450 m bound): the Dec 2 death fix,
    // replayed. The pending must survive it.
    const grace = csAlongM(succ, 320);
    tour.onPosition({ lat: grace.lat, lng: grace.lng, speedMps: 27, headingDeg: grace.heading });
    await world.clock.advance(2_000);
    const survived = world.eventsOf('corridor_pending_survived');
    check('crossing the exit on the same highway files corridor_pending_survived once',
      survived.length === 1 && survived[0].payload.segment_id === seg.id,
      JSON.stringify(survived.map(e => e.payload)));
    check('no segment-exit drop at the crossing',
      world.eventsOf('corridor_pending_dropped').length === 0,
      JSON.stringify(world.eventsOf('corridor_pending_dropped').map(e => e.payload)));
    // A second fix inside the grace: survival is a state, not
    // an event per fix — the marker must not re-file.
    tour.onPosition({ lat: grace.lat, lng: grace.lng, speedMps: 27, headingDeg: grace.heading });
    await world.clock.advance(1_000);
    check('a second fix inside the grace does not re-file survival',
      world.eventsOf('corridor_pending_survived').length === 1 &&
        world.eventsOf('corridor_pending_dropped').length === 0);
    // The welcome runs out → Alpha dequeues → the refill
    // promotes the survivor into the slot behind it. The
    // committed pair ahead of it is never displaced: the
    // welcome sounds in full, then Alpha, then the corridor.
    await world.clock.advance(90_000);
    const promoted = world.eventsOf('corridor_pending_promoted');
    check('the survivor promotes at the welcome→Alpha transition',
      promoted.length === 1 && promoted[0].payload.segment_id === seg.id,
      JSON.stringify(promoted.map(e => e.payload)));
    const welcomeSubject = world.eventsOf('story_played').map(e => e.payload.subject).find(s => typeof s === 'string' && s.startsWith('welcome:'));
    check('the long welcome completed in full (never displaced)',
      playbackFor(world, welcomeSubject)?.payload.completed === true,
      JSON.stringify(playbackFor(world, welcomeSubject)?.payload));
    await world.clock.advance(60_000); // Alpha plays out; the survivor dequeues and sounds
    const order = ['Welcome to University City', 'Alpha Park', seg.displayName].map(l => labels.indexOf(l));
    check('sounding order: welcome → Alpha → corridor (survival displaced nobody)',
      order.every(i => i >= 0) && order[0] < order[1] && order[1] < order[2],
      labels.join(','));
    check('no corridor pending was ever dropped',
      world.eventsOf('corridor_pending_dropped').length === 0,
      JSON.stringify(world.eventsOf('corridor_pending_dropped').map(e => e.payload)));
    tour.endTour();
  }

  suite('CS-2 corridor survival: leaving the highway mid-grace kills the survivor');
  {
    resetLocalStorage();
    const { seg, succ, start, heading } = csPick();
    const alphaPos = fpAlong(seg, 0.85);
    const world = csWorld(Tour, seg, alphaPos);
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000, synth: 100_000 }));
    const tour = await startAt(world, audio, start, 8, heading);
    const labels = watchLabels(world, tour);
    await csRetain(world, tour, seg);
    check('the corridor item is retained, not committed',
      !world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    const grace = csAlongM(succ, 320);
    tour.onPosition({ lat: grace.lat, lng: grace.lng, speedMps: 27, headingDeg: grace.heading });
    await world.clock.advance(2_000);
    check('the grace engaged at the crossing',
      world.eventsOf('corridor_pending_survived').length === 1 &&
        world.eventsOf('corridor_pending_dropped').length === 0);
    // Off the freeway entirely (4+ km perpendicular): the
    // road no longer continues, so survival ends on this fix
    // — the grace is a corridor-continuity rule, not
    // immortality (fence 4).
    tour.onPosition({ lat: grace.lat, lng: grace.lng + 0.05, speedMps: 27, headingDeg: grace.heading });
    await world.clock.advance(2_000);
    const dropped = world.eventsOf('corridor_pending_dropped');
    check('leaving the highway drops the survivor as segment-exit',
      dropped.length === 1 && dropped[0].payload.segment_id === seg.id && dropped[0].payload.reason === 'segment-exit',
      JSON.stringify(dropped.map(e => e.payload)));
    await world.clock.advance(200_000);
    check('no promotion ever fired', world.eventsOf('corridor_pending_promoted').length === 0);
    check('the corridor story never sounded', !labels.includes(seg.displayName), labels.join(','));
    tour.endTour();
  }

  suite('CS-3 corridor survival: outrunning the judge bound on the same highway still kills the pending');
  {
    resetLocalStorage();
    const { seg, succ, start, heading } = csPick();
    const alphaPos = fpAlong(seg, 0.85);
    const world = csWorld(Tour, seg, alphaPos);
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000, synth: 100_000 }));
    const tour = await startAt(world, audio, start, 8, heading);
    const labels = watchLabels(world, tour);
    await csRetain(world, tour, seg);
    check('the corridor item is retained, not committed',
      !world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    // Still on the same freeway and direction — but ~700 m
    // past the exit, beyond the dequeue judge's 450 m bound.
    // Survival is the judge's geometry, not open-ended
    // corridor riding: the pending dies as it always has.
    const beyond = csAlongM(succ, 700);
    tour.onPosition({ lat: beyond.lat, lng: beyond.lng, speedMps: 27, headingDeg: beyond.heading });
    await world.clock.advance(2_000);
    const dropped = world.eventsOf('corridor_pending_dropped');
    check('past the bound the drop fires with reason segment-exit',
      dropped.length === 1 && dropped[0].payload.segment_id === seg.id && dropped[0].payload.reason === 'segment-exit',
      JSON.stringify(dropped.map(e => e.payload)));
    check('survival never engaged beyond the bound',
      world.eventsOf('corridor_pending_survived').length === 0);
    await world.clock.advance(200_000);
    check('no promotion ever fired', world.eventsOf('corridor_pending_promoted').length === 0);
    check('the corridor story never sounded', !labels.includes(seg.displayName), labels.join(','));
    tour.endTour();
  }

  // FP-6 as first pinned (Nov 15, 2026) asserted a below-speed
  // offer on an eligible segment landed 'buffer' and died
  // unretained. Erik's Nov 20, 2026 ruling (gate Item 1)
  // repeals that for on-segment offers: the offer below is
  // made from ON the segment, so the road's verdict is
  // freeway pace and the buffer landing is retained. The
  // fixture is unchanged; the verdict is reversed.
  suite('FP-6 road class: a below-speed offer ON a freeway segment is retained and promoted (the lane answers to the road)');
  {
    resetLocalStorage();
    const { seg, start, heading } = fpPickSeg();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: start.lat, lng: start.lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: start.lat, lng: start.lng },
        seg.displayName,
        { name: 'Tier One Museum', lat: start.lat, lng: start.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000 }));
    const tour = world.makeTour(audio);
    const soundedLabels = watchLabels(world, tour);
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 8, headingDeg: heading });
    tour.start(false);
    // Eligibility banks on the match itself now (the fast
    // tick is kept from the original fixture — under the
    // re-key even the slow tick before it banks the segment,
    // which RC-1 proves end-to-end).
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    await world.clock.advance(2_000);
    await world.clock.advance(40_000); // opening done; Alpha playing
    const p1 = fpAlong(seg, 0.05);
    world.candidates = [makeCandidate('Tier One Museum', { tier1: true, lat: start.lat, lng: start.lng })];
    // Slot Tier One from OFF the segment: the segment is
    // already eligible (banked above), so an on-segment nudge
    // would fire serveCorridor into the still-empty slot
    // before the cycle can stock the waiter.
    tour.onPosition({ lat: p1.lat, lng: p1.lng + 0.005, speedMps: 8, headingDeg: p1.heading });
    await world.clock.advance(3_000); // Tier One slotted
    world.candidates = [];
    // The below-speed offer meets the Tier-1 waiter and lands
    // 'buffer' — under the road's verdict it is RETAINED,
    // silently: no marker fires at offer time either way.
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 8, headingDeg: heading });
    await world.clock.advance(3_000);
    check('no corridor-pending marker fired at the below-speed on-segment offer (retention is silent)',
      world.eventsOf('corridor_pending_promoted').length === 0 && world.eventsOf('corridor_pending_dropped').length === 0,
      JSON.stringify([...world.eventsOf('corridor_pending_promoted'), ...world.eventsOf('corridor_pending_dropped')].map(e => e.payload)));
    await world.clock.advance(150_000); // Alpha ends → Tier One dequeues → promotion → corridor sounds
    const promoted = world.eventsOf('corridor_pending_promoted');
    check('the retained item promoted at the transition',
      promoted.length === 1 && promoted[0].payload.segment_id === seg.id,
      JSON.stringify(promoted.map(e => e.payload)));
    check('the corridor story committed and sounded',
      world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`) &&
        soundedLabels.includes(seg.displayName),
      soundedLabels.join(','));
    // The sounded serve consumed the segment: a later pass
    // at speed does not serve it again this drive.
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    await world.clock.advance(60_000);
    check('the segment stays consumed (exactly one corridor serve this drive)',
      world.eventsOf('story_played').filter(e => e.payload.subject === `corridor:${seg.id}`).length === 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();
  }

  // FP-6b as first pinned (Nov 15, 2026) asserted the
  // below-speed on-segment offer displaced by fresher, the
  // regime being off. Erik's Nov 20, 2026 ruling (gate
  // Item 1) repeals that: on the segment the offer is
  // priority-class at any speed, so the same fixture now
  // falls by priority. The fresher law itself is untouched
  // where it still governs — the ordinary lane (FP-3) and
  // non-regime offers; a corridor offer is simply never one
  // of those while its driver is on the segment.
  suite('FP-6b road class: on-segment at crawl the corridor offer displaces by priority, not fresher (Nov 20 re-key)');
  {
    resetLocalStorage();
    const { seg, start, heading } = fpPickSeg();
    const mid = fpAlong(seg, 0.5);
    const waiterPos = { lat: mid.lat, lng: mid.lng + 500 / fpMpdLng(mid.lat) };
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: start.lat, lng: start.lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: start.lat, lng: start.lng },
        seg.displayName,
        { name: 'Waiter Place', lat: waiterPos.lat, lng: waiterPos.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000 }));
    const tour = world.makeTour(audio);
    const soundedLabels = watchLabels(world, tour);
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 8, headingDeg: mid.heading });
    tour.start(false);
    // Bank eligibility during the gated opening, as in FP-6.
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: mid.heading });
    await world.clock.advance(2_000);
    await world.clock.advance(40_000); // opening done; Alpha playing (90 s)
    world.candidates = [makeCandidate('Waiter Place', { lat: waiterPos.lat, lng: waiterPos.lng, distanceM: 60 })];
    tour.onPosition({ lat: waiterPos.lat, lng: waiterPos.lng, speedMps: 8, headingDeg: mid.heading });
    await world.clock.advance(3_000); // waiter slotted (off-segment: no trigger fires)
    // Step onto the midpoint BELOW the line: the driver is on
    // a freeway, so the offer is the regime's — priority —
    // and the waiter falls by priority, not fresher.
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 8, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    const drops = world.eventsOf('story_dropped');
    check('on-segment at crawl the corridor item displaces by priority, not fresher',
      drops.some(d => d.payload.reason === 'displaced-priority') &&
        !drops.some(d => d.payload.reason === 'displaced-fresher'),
      JSON.stringify(drops.map(d => d.payload)));
    check('the corridor story committed',
      world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    await world.clock.advance(150_000);
    check('the corridor story sounds after the playing story', soundedLabels.includes(seg.displayName), soundedLabels.join(','));
    tour.endTour();
  }

  // ---------------------------------------------------------- RC: corridor by road class (Erik's ruling, Nov 20, 2026 — gate Item 1)
  // Day 14 (Nov 18, final-five day 5): freeform in freeway
  // traffic, speeds below the 15 m/s line the whole drive —
  // the speed regime judged surface pace and ZERO corridor
  // stories served. The regime's trigger is the road now:
  // a matchCorridor hit (banked freeway segment, heading in
  // agreement) is freeway pace at any speed. RC-1 replays
  // Day 14 end-to-end without ever crossing the line; RC-2
  // holds a retained item through a traffic slowdown with a
  // Tier-1 pending behind it; RC-3 pins the provisional-match
  // boundary (no heading at crawl → no road-class claim).

  suite('RC-1 road class: the Day-14 replay — an all-crawl freeway drive gets the freeway queue (priority displacement at 7 m/s)');
  {
    resetLocalStorage();
    const { seg, start, heading } = fpPickSeg();
    const mid = fpAlong(seg, 0.5);
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: start.lat, lng: start.lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: start.lat, lng: start.lng },
        seg.displayName,
        { name: 'Waiter Place', lat: mid.lat, lng: mid.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000 }));
    const tour = await startAt(world, audio, start, 8, heading);
    const soundedLabels = watchLabels(world, tour);
    await world.clock.advance(40_000); // opening done; Alpha playing (90 s). Every fix this drive is ≤8 m/s.
    // Slot the ordinary waiter from OFF the segment (an
    // on-segment nudge would fire the corridor trigger first).
    world.candidates = [makeCandidate('Waiter Place', { lat: mid.lat, lng: mid.lng, distanceM: 0 })];
    tour.onPosition({ lat: mid.lat, lng: mid.lng + 0.005, speedMps: 8, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    check('waiter slotted behind the playing story',
      world.eventsOf('story_played').some(e => e.payload.subject === 'waiter place'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    world.candidates = [];
    // Step onto the segment at traffic crawl: the match banks
    // eligibility and the offer takes the freeway's queue
    // position — priority over the ordinary waiter.
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 7, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    const drops = world.eventsOf('story_dropped');
    check('the waiter is displaced by priority at crawl (road class, not fresher, not speed)',
      drops.some(d => d.payload.reason === 'displaced-priority') &&
        !drops.some(d => d.payload.reason === 'displaced-fresher'),
      JSON.stringify(drops.map(d => d.payload)));
    check('the corridor story committed on an all-crawl drive',
      world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    await world.clock.advance(150_000); // Alpha ends; the corridor story sounds
    check('the corridor story sounds after the playing story',
      soundedLabels.includes(seg.displayName), soundedLabels.join(','));
    check('no corridor-pending drop fired anywhere on the drive',
      world.eventsOf('corridor_pending_dropped').length === 0,
      JSON.stringify(world.eventsOf('corridor_pending_dropped').map(e => e.payload)));
    tour.endTour();
  }

  suite('RC-2 road class: a retained item holds through a traffic slowdown and still promotes ahead of a Tier-1 pending');
  {
    resetLocalStorage();
    const { seg, start, heading } = fpPickSeg();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: start.lat, lng: start.lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: start.lat, lng: start.lng },
        seg.displayName,
        { name: 'Tier One Museum', lat: start.lat, lng: start.lng },
        { name: 'Tier Two Castle', lat: start.lat, lng: start.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000 }));
    const tour = await startAt(world, audio, start, 8, heading);
    const soundedLabels = watchLabels(world, tour);
    await world.clock.advance(40_000); // opening done; Alpha playing (45 s)
    const p1 = fpAlong(seg, 0.05);
    world.candidates = [makeCandidate('Tier One Museum', { tier1: true, lat: start.lat, lng: start.lng })];
    // Tier One slots from OFF the segment: since the Nov 20,
    // 2026 road-class re-key, an on-segment fix serves the
    // corridor into the empty slot on the spot (RC-1), which
    // would collapse the staging below.
    tour.onPosition({ lat: p1.lat, lng: p1.lng + 0.005, speedMps: 8, headingDeg: p1.heading });
    await world.clock.advance(3_000); // Tier One slotted as the waiter
    const p2 = fpAlong(seg, 0.12);
    world.candidates = [makeCandidate('Tier Two Castle', { tier1: true, lat: start.lat, lng: start.lng })];
    tour.onPosition({ lat: p2.lat, lng: p2.lng + 0.005, speedMps: 8, headingDeg: p2.heading });
    await world.clock.advance(3_000); // Tier Two offered → pending lane
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    await world.clock.advance(3_000); // at-speed corridor offer buffers → retained (FP-5's shape)
    // Traffic closes in: crawl fixes ON the segment, heading
    // held. The retained item must not die of the slowdown.
    tour.onPosition({ lat: p2.lat, lng: p2.lng, speedMps: 6, headingDeg: p2.heading });
    await world.clock.advance(2_000);
    tour.onPosition({ lat: p1.lat, lng: p1.lng, speedMps: 5, headingDeg: p1.heading });
    await world.clock.advance(2_000);
    check('no corridor-pending drop fired through the crawl (no speed death on-segment)',
      world.eventsOf('corridor_pending_dropped').length === 0,
      JSON.stringify(world.eventsOf('corridor_pending_dropped').map(e => e.payload)));
    await world.clock.advance(45_000); // Alpha ends → Tier One dequeues → promotion
    const promoted = world.eventsOf('corridor_pending_promoted');
    check('the promotion marker fired for this segment',
      promoted.length === 1 && promoted[0].payload.segment_id === seg.id,
      JSON.stringify(promoted.map(e => e.payload)));
    await world.clock.advance(200_000); // everything plays out
    const order = ['Alpha Park', 'Tier One Museum', seg.displayName, 'Tier Two Castle'].map(l => soundedLabels.indexOf(l));
    check('sounding order: Alpha → Tier One → corridor → Tier Two (the crawl changed nothing)',
      order.every(i => i >= 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3],
      soundedLabels.join(','));
    tour.endTour();
  }

  suite('RC-3 road class: a heading-less crawl fix makes no road-class claim (the provisional-match boundary)');
  {
    resetLocalStorage();
    const { seg, start, heading } = fpPickSeg();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [seg.displayName],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000 }));
    const { tour } = await healthyOpening(world, audio);
    // Onto the segment at crawl with NO heading: containment
    // matches, but a heading-less match is provisional
    // (corridors.ts' doctrine) — no eligibility, no serve.
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 6, headingDeg: null });
    await world.clock.advance(3_000);
    check('no corridor serve while the fix is heading-less',
      !world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('no corridor-pending marker fired either',
      world.eventsOf('corridor_pending_promoted').length === 0 && world.eventsOf('corridor_pending_dropped').length === 0,
      JSON.stringify([...world.eventsOf('corridor_pending_promoted'), ...world.eventsOf('corridor_pending_dropped')].map(e => e.payload)));
    // The same ground at the same crawl, heading present:
    // the road-class claim engages and the segment serves.
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 6, headingDeg: heading });
    await world.clock.advance(3_000);
    check('the segment serves once a headed fix lands',
      world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();
  }

  suite('FP-7 welcome versions: on dense ground the welcome lane serves the intro short cut');
  {
    resetLocalStorage();
    const pos2 = { lat: UTC.lat + 0.004, lng: UTC.lng };
    const density = ['Density One', 'Density Two', 'Density Three', 'Density Four', 'Density Five', 'Density Six', 'Density Seven'].map(
      name => ({ name, lat: pos2.lat, lng: pos2.lng }),
    );
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['Kearny Mesa'],
      library: [{ name: 'Kearny Mesa', angles: ['neighborhood_intro (short cut)'], lat: pos2.lat, lng: pos2.lng }, ...density],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Kearny Mesa', city: 'San Diego' };
    tour.onPosition({ lat: pos2.lat, lng: pos2.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const played = welcomePlayed(world, 'welcome:kearny mesa');
    check('welcome committed exactly once', played.length === 1, `n=${played.length}`);
    check('the served welcome is the short cut (telemetry angle)',
      played[0]?.payload.angle === 'neighborhood_intro (short cut)', JSON.stringify(played[0]?.payload));
    check('the cut audio is what played',
      audio.log.some(e => typeof e.src === 'string' && e.src.includes('neighborhood_intro (short cut).wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('the full intro audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('FP-8 welcome versions: on thin ground the full intro serves even when a cut exists; without a cut, dense ground changes nothing');
  {
    resetLocalStorage();
    const pos2 = { lat: UTC.lat + 0.004, lng: UTC.lng };
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['Kearny Mesa'],
      library: [
        { name: 'Kearny Mesa', angles: ['neighborhood_intro (short cut)'], lat: pos2.lat, lng: pos2.lng },
        { name: 'Density One', lat: pos2.lat, lng: pos2.lng },
        { name: 'Density Two', lat: pos2.lat, lng: pos2.lng },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Kearny Mesa', city: 'San Diego' };
    tour.onPosition({ lat: pos2.lat, lng: pos2.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const played = welcomePlayed(world, 'welcome:kearny mesa');
    check('thin ground: the FULL intro serves', played[0]?.payload.angle === 'neighborhood_intro', JSON.stringify(played[0]?.payload));
    check('thin ground: the cut audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('(short cut)')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }
  {
    resetLocalStorage();
    const pos2 = { lat: UTC.lat + 0.004, lng: UTC.lng };
    const density = ['Density One', 'Density Two', 'Density Three', 'Density Four', 'Density Five', 'Density Six', 'Density Seven'].map(
      name => ({ name, lat: pos2.lat, lng: pos2.lng }),
    );
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['Kearny Mesa'],
      library: [...density],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    world.area = { neighborhood: 'Kearny Mesa', city: 'San Diego' };
    tour.onPosition({ lat: pos2.lat, lng: pos2.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const played = welcomePlayed(world, 'welcome:kearny mesa');
    check('dense ground, no cut on the shelf: the full intro serves exactly as before',
      played[0]?.payload.angle === 'neighborhood_intro', JSON.stringify(played[0]?.payload));
    tour.endTour();
  }

  suite('FP-9 portal regression: a national house serves only as a portal, payload next (the gate is unchanged by the tier change)');
  {
    resetLocalStorage();
    // A.H. Sweet Residences is a national house whose
    // discovery candidate is tier1: false (FP-1). The
    // gate never consulted the tier: licensed by its payload,
    // it serves — and the payload is the very next story,
    // exactly as HP-1 proved for an ordinary house.
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('A.H. Sweet Residences', { tier1: false }), makeCandidate('Grand Museum')],
      library: [
        { name: 'A.H. Sweet Residences', angles: ['landmark_origin'] },
        { name: 'Grand Museum', angles: ['landmark_origin'] },
      ],
    });
    starvePrefetch(world);
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    for (let i = 0; i < 80 && storySubjects(world).length < 2; i++) await world.clock.advance(5_000);
    await world.clock.advance(45_000);
    const subjects = storySubjects(world);
    check('the national house served (a payload stands on its ground)', subjects.includes('a.h. sweet residences'),
      JSON.stringify(subjects));
    check('the payload sounds immediately after the house — no story between them',
      subjects.indexOf('a.h. sweet residences') >= 0 &&
        subjects.indexOf('grand museum') === subjects.indexOf('a.h. sweet residences') + 1,
      JSON.stringify(subjects));
    tour.endTour();
  }

  // ---------------------------------------------------------------
  // HI suites (Nov 15, 2026): importance-ordered house scoring.
  // The flat F1 −50 could not tell houses apart; the penalty is
  // now graduated by the tour-importance audits (SOLID −30,
  // unaudited −50 exact, DEAD WEIGHT −70), with Tier-1 exception
  // houses untouched at the flat −50. Synthetic candidates feed
  // applyHouseDemotion directly (it reads name/registry/score
  // only); discovery suites stub Places like the FP suites.
  const hiCandidate = (name, score = 100) => ({
    name, lat: 0, lng: 0, source: 'registry', types: ['historic_site'],
    rating: null, userRatings: null, address: null, tier1: false, score, registry: null, distanceM: 0,
  });

  suite('HI-1 graduated penalty: at equal base, solid beats unaudited beats dead weight');
  {
    const solid = hiCandidate('Lillie and James North Houses');
    const unaudited = hiCandidate('A.H. Sweet Residences');
    const dead = hiCandidate('Alice Lee Residence');
    facts.applyHouseDemotion([solid, unaudited, dead]);
    check('the penalty constants are the ruled steps (30 / 50 / 70)',
      facts.HOUSE_SCORE_PENALTY_SOLID === 30 && facts.HOUSE_SCORE_PENALTY === 50 && facts.HOUSE_SCORE_PENALTY_DEAD === 70,
      `${facts.HOUSE_SCORE_PENALTY_SOLID}/${facts.HOUSE_SCORE_PENALTY}/${facts.HOUSE_SCORE_PENALTY_DEAD}`);
    check('a SOLID audited house loses only 30', solid.score === 70, `score=${solid.score}`);
    check('an unaudited house loses exactly the flat 50', unaudited.score === 50, `score=${unaudited.score}`);
    check('a DEAD WEIGHT house loses 70 — last resort among houses', dead.score === 30, `score=${dead.score}`);
    check('the order at equal base is solid > unaudited > dead',
      solid.score > unaudited.score && unaudited.score > dead.score,
      `${solid.score}/${unaudited.score}/${dead.score}`);
  }

  suite('HI-2 no silence desert: a dead-weight house alone in range is still discovered and returned');
  {
    resetLocalStorage();
    const restore = fpStubFetch([]);
    try {
      // Brawn is a named portal-desert house (v2): no story
      // places within 1,000 m. Discovery must still return it —
      // the graduated penalty orders, it never filters.
      const around = await facts.discoverCandidates({ lat: 33.186239, lng: -117.248023 }, 100);
      const brawn = around.find(c => c.name === 'Brawn, Charles A., House');
      check('the dead-weight house is discovered on its desert ground', Boolean(brawn), around.map(c => c.name).join(','));
      check('it is the only candidate in range (the desert is real)', around.length === 1, `${around.length}`);
      check('its score carries the full dead-weight step (20 + 45 national − 70 − distance)',
        Boolean(brawn) && Math.abs(brawn.score - (65 - 70 - brawn.distanceM / 90)) < 0.01,
        `score=${brawn?.score} distanceM=${brawn?.distanceM}`);
      const lone = hiCandidate('Brawn, Charles A., House');
      const list = [lone];
      facts.applyHouseDemotion(list);
      check('demotion never removes a candidate — the list still holds it', list.length === 1 && list[0] === lone && lone.score === 30,
        `len=${list.length} score=${lone.score}`);
    } finally {
      restore();
    }
  }

  suite('HI-3 unaudited houses are byte-identical to the flat-F1 world');
  {
    const sweet = hiCandidate('A.H. Sweet Residences');
    const invented = hiCandidate('Zzyzx Family House');
    const marston = hiCandidate('George Marston House');
    facts.applyHouseDemotion([sweet, invented, marston]);
    check('A.H. Sweet Residences (in neither audit — it fell between the two populations when the plural fix widened the national count) loses exactly 50',
      sweet.score === 50, `score=${sweet.score}`);
    check('a wholly unaudited house name loses exactly 50', invented.score === 50, `score=${invented.score}`);
    check('an exception house is untouched by the graduation — its flat 50 stands', marston.score === 50, `score=${marston.score}`);
    resetLocalStorage();
    const restore = fpStubFetch([]);
    try {
      // Discovery-level identity: Sweet on its own ground,
      // Places stubbed — 20 base + 45 national boost − 50 flat,
      // distance 0. The exact pre-graduation number.
      const around = await facts.discoverCandidates({ lat: 32.738374, lng: -117.167262 }, 100);
      const found = around.find(c => c.name === 'A.H. Sweet Residences');
      check('Sweet’s discovered score is exactly the flat-F1 score (15)',
        Boolean(found) && Math.abs(found.score - 15) < 1e-9, `score=${found?.score}`);
    } finally {
      restore();
    }
  }

  suite('HI-4 a PROMOTE exception is Tier-1 via the exception list even on a local register (the Whaley case)');
  {
    check('the predicate names the Whaley House under both dialects',
      facts.isTier1HouseException('Whaley House Museum') === true && facts.isTier1HouseException('Whaley House') === true);
    check('the importance data carries the Whaley promote',
      facts.houseImportanceFor('Whaley House Museum')?.verdict === 'PROMOTE');
    resetLocalStorage();
    const restore = fpStubFetch([]);
    try {
      // The registry carries the Whaley House as LOCAL-only
      // (the dataset anomaly the audit flagged) — before the
      // exception list grew, no local house could be Tier-1.
      // Its ground folds with the Derby-Pendleton House 6 m
      // away; whichever record headlines the candidate, the
      // Whaley record rides it and the exception confers.
      const around = await facts.discoverCandidates({ lat: 32.752816, lng: -117.194421 }, 250);
      const whaley = around.find(c => c.name.includes('Whaley') || c.registry?.name.includes('Whaley'));
      check('the Whaley ground is discovered', Boolean(whaley), around.map(c => c.name).join(','));
      check('the Whaley candidate is Tier-1 via the exception (local register notwithstanding)',
        whaley?.tier1 === true, `tier1=${whaley?.tier1}`);
      check('no other candidate on that Old Town ground is Tier-1',
        around.filter(c => c !== whaley).every(c => c.tier1 === false),
        around.map(c => `${c.name}:${c.tier1}`).join(','));
    } finally {
      restore();
    }
  }

  suite('HI-5 the two Alice Lees: the people are the difference');
  {
    // At equal base, synthetic and exact: the Gill/Waterman
    // Alice Lee is a PROMOTE exception (flat −50, untouched);
    // the plain Alice Lee Residence is audit DEAD WEIGHT (−70);
    // the nearby solid North Houses take the reduced −30.
    const deadAlice = hiCandidate('Alice Lee Residence');
    const gillAlice = hiCandidate('Alice Lee/ Irving J. Gill/ Hazel Wood Waterman House');
    const solid = hiCandidate('Lillie and James North Houses');
    facts.applyHouseDemotion([deadAlice, gillAlice, solid]);
    check('the dead Alice Lee loses 70', deadAlice.score === 30, `score=${deadAlice.score}`);
    check('the Gill/Waterman Alice Lee is PROMOTE in the data and keeps the flat 50 as an exception',
      facts.houseImportanceFor('Alice Lee/ Irving J. Gill/ Hazel Wood Waterman House')?.verdict === 'PROMOTE' && gillAlice.score === 50,
      `score=${gillAlice.score}`);
    check('the order is solid > Gill/Waterman > dead Alice Lee',
      solid.score > gillAlice.score && gillAlice.score > deadAlice.score,
      `${solid.score}/${gillAlice.score}/${deadAlice.score}`);
    resetLocalStorage();
    const restore = fpStubFetch([]);
    try {
      // On the real ground the two Alice Lees (31 m apart) and
      // Teats House No. 1 (59 m) fold into ONE discovery
      // candidate — GPS cannot tell houses 31 m apart apart
      // either. The fold pins the shared-ground doctrine: the
      // Gill record's exception confers the tier at fold time;
      // the headline name (the dead Alice Lee Residence, first
      // record on the ground) carries the dead-weight penalty.
      // Score: 20 + 25×3 folded boosts − 70, distance 0.
      const around = await facts.discoverCandidates({ lat: 32.742967, lng: -117.158709 }, 100);
      const alice = around.find(c => c.name === 'Alice Lee Residence');
      check('the shared Alice Lee ground is one folded candidate', Boolean(alice), around.map(c => c.name).join(','));
      check('the folded candidate is Tier-1 (the Gill/Waterman exception governs the ground)',
        alice?.tier1 === true, `tier1=${alice?.tier1}`);
      check('its score carries the headline name’s dead-weight step (95 − 70 = 25)',
        Boolean(alice) && Math.abs(alice.score - 25) < 0.01, `score=${alice?.score}`);
    } finally {
      restore();
    }
  }

  // ---------------------------------------------------------- D12: Day-12 field fixes (Nov 16, 2026)
  // Field evidence (tour 2186c515, Nov 16): the LIBRARY welcome
  // to Old Town committed at 12:04:39 PST and sounded at
  // 12:08:38, 7,525 m past its subject — 93 s in queue at
  // 35 m/s behind a ~150 s telling, then served stale at full
  // length, cutting the I-5 corridor story's tail 1 s later.
  // Library welcomes were judge-exempt at dequeue (reserved +
  // region-anchored, and the Nov 2 fit gate is live-only): no
  // test measured the distance at sound time. The gate now
  // does, with the judge's own reach geometry — duration ×
  // speed: beyond its reach a shelf welcome drops at dequeue,
  // discharged like a fit-gate welcome (never heard, no
  // story_dropped) but filed as welcome_stale_dropped so the
  // field can see it. Converted pass-by welcomes are exempt
  // (PB-1/PB-2 pin that lane: its converted telling sounds
  // ~5 km past its anchor and must keep sounding).
  //
  // Correction (same day, Erik's ruling): 391e470 first built
  // this gate as a flat 1,600 m cut. That number is the serve
  // cycle's candidate-DISCOVERY radius, not a serve window —
  // no such constant existed — and the flat cut discharged
  // the deferral doctrine's own case (D12-4: a welcome owed
  // behind two long stories at surface pace, ~1,900 m out
  // with a ~2,100 m reach). The flat gate was removed within
  // the day. D12-1 replays the field geometry; D12-4 pins the
  // case the flat rule killed; D12-6 pins that a live welcome
  // is judged once, by the outrun arm alone.

  suite('D12-1 welcome staleness gate: the Day-12 replay — a library welcome held in queue beyond its reach drops at sound time');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [
        { name: 'Balboa Park', lat: UTC.lat + 0.003, lng: UTC.lng },
        { name: 'Grand Museum', lat: UTC.lat + 0.035, lng: UTC.lng },
      ],
      // The field telling ran ~1,950 chars ≈ 150 s. The
      // fixture body is the banked sentence repeated 34×
      // (1,938 chars → ~149 s by chars/13), so at the field
      // speed the sim's reach is the field's reach:
      // ~149 × 35 ≈ 5,220 m (field: 150 × 35 = 5,250 m).
      intros: [{
        name: 'Old Town',
        text: 'The banked intro to Old Town, its streets and its story. '.repeat(34),
      }],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    // A long library story takes the channel (a >200 m move is
    // what makes the serve cycle fire).
    world.candidates = [makeCandidate('Balboa Park', { lat: UTC.lat + 0.003, lng: UTC.lng })];
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 24 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the long story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    world.candidates = [];
    // Enter Old Town beside its intro anchor (the fixture banks
    // the intro at UTC): the entry welcome registers owed and is
    // held behind Balboa (the deferral the field drive showed).
    world.area = { neighborhood: 'Old Town', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    // The Day-12 move, at the field's own numbers: when the
    // welcome's turn comes the driver is 7,525 m past its
    // anchor at 35 m/s (0.0676° of latitude ≈ 7,525 m) — beyond
    // the ~5,220 m reach of its ~149 s telling.
    tour.onPosition({ lat: UTC.lat + 0.0676, lng: UTC.lng, speedMps: 35, headingDeg: 0 });
    await world.clock.advance(180_000); // Balboa ends; the welcome is offered and reaches dequeue
    check('the Old Town welcome committed (it took the waiting slot)',
      welcomePlayed(world, 'welcome:old town').length === 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    const stale = world.eventsOf('welcome_stale_dropped').filter(e => e.payload.subject === 'welcome:old town');
    check('welcome_stale_dropped fired exactly once', stale.length === 1,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    check('the telemetry carries the sound-time distance, beyond the telling\'s reach (~5,250 m at 35 m/s)',
      (stale[0]?.payload.distance_m ?? 0) > 5250, `distance_m=${stale[0]?.payload.distance_m}`);
    check('the welcome never sounded (no sounded playback for it)',
      !playbacksFor(world, 'welcome:old town').some(p => p.payload.sounded),
      JSON.stringify(playbacksFor(world, 'welcome:old town').map(p => p.payload)));
    check('no story_dropped filed for the welcome (discharge discipline, as with welcome-outrun)',
      dropsFor(world, 'welcome:old town').length === 0,
      JSON.stringify(dropsFor(world, 'welcome:old town').map(d => d.payload)));
    check('the banked intro audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('old-town')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('the place was NOT marked heard', !world.heard.includes('Welcome to Old Town'),
      world.heard.join(' | '));
    // The freed slot serves the next story, which plays through
    // uncut — the Day-12 corridor story's fate, reversed. (The
    // >200 m step is what makes the serve cycle fire.)
    world.candidates = [makeCandidate('Grand Museum', { lat: UTC.lat + 0.035, lng: UTC.lng })];
    tour.onPosition({ lat: UTC.lat + 0.035, lng: UTC.lng, speedMps: 25, headingDeg: 0 });
    await world.clock.advance(120_000);
    const gm = playbacksFor(world, 'grand museum');
    check('the story behind it plays through uncut (sounded + completed)',
      gm.some(p => p.payload.sounded && p.payload.completed),
      JSON.stringify(gm.map(p => p.payload)));
    tour.endTour();
  }

  suite('D12-2 welcome staleness gate: a welcome still inside its reach at sound time plays normally');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: 'Balboa Park', lat: UTC.lat + 0.003, lng: UTC.lng }],
      intros: ['Old Town'],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 30_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    world.candidates = [makeCandidate('Balboa Park', { lat: UTC.lat + 0.003, lng: UTC.lng })];
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 24 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the long story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    world.candidates = [];
    world.area = { neighborhood: 'Old Town', city: 'San Diego' };
    // A ≥300 m step from the last area resolution is what makes
    // the entry register; the driver ends ~779 m from the intro
    // anchor — inside the fixture telling's reach (~131 s at
    // 8 m/s ≈ 1,052 m).
    tour.onPosition({ lat: UTC.lat + 0.007, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    // No teleport: the driver stays there while Balboa ends and
    // the held welcome's turn comes.
    await world.clock.advance(120_000);
    check('the Old Town welcome committed (it took the waiting slot)',
      welcomePlayed(world, 'welcome:old town').length === 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    const pb = playbacksFor(world, 'welcome:old town');
    check('the welcome sounded', pb.some(p => p.payload.sounded),
      JSON.stringify(pb.map(p => p.payload)));
    check('it sounded inside its reach (~779 m < ~1,052 m = ~131 s × 8 m/s)',
      pb.some(p => p.payload.sounded && (p.payload.distance_m ?? Infinity) < 1052),
      JSON.stringify(pb.map(p => p.payload)));
    check('the heard ledger filed it', world.heard.includes('Welcome to Old Town'),
      world.heard.join(' | '));
    check('the gate never fired', world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    tour.endTour();
  }

  suite('D12-3 welcome staleness gate: the reserved opening welcome at tour start (~0 m) is unaffected');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    const played = welcomePlayed(world, 'welcome:university city');
    check('the opening welcome committed', played.length === 1,
      JSON.stringify(played.map(e => e.payload)));
    const pb = playbacksFor(world, 'welcome:university city');
    check('the opening welcome sounded', pb.some(p => p.payload.sounded),
      JSON.stringify(pb.map(p => p.payload)));
    check('the gate never fired', world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    tour.endTour();
  }

  suite('D12-4 welcome reach gate: the deferral case — a welcome owed behind two long stories at surface pace SERVES beyond the old flat cut');
  {
    // The case 391e470's flat 1,600 m gate killed, and the
    // correction exists for. A shelf welcome registers beside
    // its anchor; a Tier-1 landmark defers it (SL-01's
    // mechanics); behind a 120 s library story and a 120 s
    // landmark telling the driver covers ~1.9 km at 10 m/s
    // before its turn comes. The welcome's own telling runs
    // ~211 s (the fixture body is the banked sentence repeated
    // 48×: 2,736 chars ≈ 211 s), so its reach is ~2,110 m: it
    // SERVES. Under the flat cut (1,900 > 1,600) it discharged.
    // The witness is the driver's own position when the
    // welcome takes the channel, asserted inside (1,600,
    // 2,110) — beyond the flat cut, inside the reach. That
    // interval is the demonstrated difference between the two
    // rules. (story_playback's distance_m is settle-time —
    // measured when the telling ENDS — so it cannot witness
    // the dequeue geometry; the step loop captures the sound
    // moment instead.)
    //
    // The landmark is a BANKED Tier-1 (it carries a shelf
    // row): displacement is the player's ruling and is
    // source-agnostic, but a GENERATED challenger never gets
    // minted behind a long waiter — generationWouldLand
    // projects the waiting story whole into a candidate's
    // start, so the fit gate refuses the spend before the
    // player can rule. Banked-first is the shelf's doctrine
    // anyway; the fixture follows it.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park', { lat: UTC.lat, lng: UTC.lng })],
      library: [
        { name: 'Balboa Park', lat: UTC.lat, lng: UTC.lng },
        { name: 'Tier Tower', lat: UTC.lat + 0.004, lng: UTC.lng },
      ],
      intros: [{
        name: 'Old Town',
        lat: UTC.lat + 0.004,
        lng: UTC.lng,
        text: 'The banked intro to Old Town, its streets and its story. '.repeat(48),
      }],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 120_000, synth: 120_000 }));
    const { tour } = await healthyOpening(world, audio);
    const labels = watchLabels(world, tour);
    // Balboa (120 s library) takes the channel (it waits out
    // the opening welcome first).
    for (let i = 0; i < 40 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the first long story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    // Drive north at surface pace (5 s steps of 50 m at
    // 10 m/s). Nine steps in, the driver is 450 m from the
    // opening's resolution point — far enough for the Old Town
    // entry to register, on the intro's own pinned ground.
    // Offers land on serve cycles, and a cycle fires on >200 m
    // of movement (tour.ts onPosition), so each wait below
    // steps until the slot actually shows the item.
    let lat = UTC.lat;
    const step = async () => {
      await world.clock.advance(5_000);
      lat += 0.00045;
      tour.onPosition({ lat, lng: UTC.lng, speedMps: 10, headingDeg: 0 });
    };
    for (let i = 0; i < 9; i++) await step();
    world.area = { neighborhood: 'Old Town', city: 'San Diego' };
    tour.onPosition({ lat, lng: UTC.lng, speedMps: 10, headingDeg: 0 });
    for (let i = 0; i < 10 && tour.view().upNext !== 'Welcome to Old Town'; i++) await step();
    check('the welcome waits behind the playing story',
      tour.view().upNext === 'Welcome to Old Town', `upNext=${tour.view().upNext}`);
    // A Tier-1 landmark on the same ground takes the waiting
    // slot — the welcome is deferred, not dropped (SL-01).
    world.candidates = [makeCandidate('Tier Tower', { tier1: true, lat: UTC.lat + 0.004, lng: UTC.lng })];
    for (let i = 0; i < 10 && tour.view().upNext !== 'Tier Tower'; i++) await step();
    check('the landmark takes the waiting slot; the welcome defers',
      tour.view().upNext === 'Tier Tower', `upNext=${tour.view().upNext}`);
    world.candidates = [];
    // Keep driving: the two stories burn ~240 s of clock from
    // Balboa's start; the welcome's turn comes with the driver
    // ~1.9 km past the welcome's anchor. Capture the driver's
    // position at the moment the welcome takes the channel —
    // the dequeue the gate judged.
    let soundDist = -1;
    for (let i = 0; i < 56 && tour.view().nowPlaying?.label !== 'Welcome to Old Town'; i++) {
      await step();
      if (tour.view().nowPlaying?.label === 'Welcome to Old Town') {
        soundDist = Math.round((lat - (UTC.lat + 0.004)) * 111_320);
      }
    }
    check('the deferred welcome took the channel', soundDist >= 0,
      `nowPlaying=${tour.view().nowPlaying?.label ?? 'none'}`);
    // Let the telling finish without moving, so its playback
    // files (the settle also files the heard ledger).
    await world.clock.advance(240_000);
    const order = labels.slice(labels.indexOf('Balboa Park'), labels.indexOf('Balboa Park') + 3).join(',');
    check('play order: library story, landmark, then the deferred welcome',
      order === 'Balboa Park,Tier Tower,Welcome to Old Town', labels.join(','));
    // The deferred welcome commits twice (offer, deferral,
    // re-offer), so commitment-order pairing mis-assigns its
    // playback; select it by the subject its payload carries.
    const pb = world.eventsOf('story_playback').filter(e => e.payload.subject === 'welcome:old town');
    check('the deferred welcome sounded', pb.some(p => p.payload.sounded),
      JSON.stringify(pb.map(p => p.payload)));
    check('it sounded beyond the old flat cut (1,600 m) but inside its reach (~2,110 m) — the demonstrated difference',
      soundDist > 1600 && soundDist < 2110, `sound distance ≈ ${soundDist} m`);
    check('the staleness gate never fired', world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    check('the heard ledger filed it', world.heard.includes('Welcome to Old Town'),
      world.heard.join(' | '));
    tour.endTour();
  }

  suite('D12-5 welcome reach gate: walking pace — a queued shelf welcome serves inside its reach');
  {
    // At walking speed the reach shrinks with the pace — and
    // the binding wait is the serve cycle's, not a story's:
    // offers ride cycles, and a cycle fires on >200 m of
    // movement (tour.ts onPosition), so at 1.2 m/s a walking
    // welcome's first dequeue can sit ~200 m past its anchor
    // whatever it waited behind. Duration × speed must clear
    // that granularity for the serve to hold. This fixture's
    // telling runs ~175 s (the banked sentence repeated 40×:
    // 2,280 chars ≈ 175 s), reach ~210 m: judged ~168 m past
    // its pin (the position captured when it takes the
    // channel), it SERVES. The boundary is the formula's, not
    // the fixture's, and it is recorded honestly: this suite's
    // first run used the default ~131 s fixture body (reach
    // ~158 m) in the identical construction, the welcome was
    // judged at the same ~165 m, and the gate DISCHARGED it —
    // a short walking telling whose reach is smaller than the
    // cycle granularity can be turned away on foot. (The
    // Day-12 report carries the qualification.)
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: 'Balboa Park', lat: UTC.lat + 0.004, lng: UTC.lng }],
      intros: [{
        name: 'Old Town',
        lat: UTC.lat + 0.004,
        lng: UTC.lng,
        text: 'The banked intro to Old Town, its streets and its story. '.repeat(40),
      }],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    // Walk north at 1.2 m/s (5 s steps of 6 m). Balboa is
    // offered as the walker nears its ground; the Old Town
    // entry registers at +0.004 (445 m from the opening's
    // resolution point, past the ≥300 m entry step) with
    // Balboa playing.
    let lat = UTC.lat;
    let offered = false;
    let soundDist = -1;
    for (let i = 0; i < 130 && !playbacksFor(world, 'welcome:old town').some(p => p.payload.sounded); i++) {
      await world.clock.advance(5_000);
      lat += 0.000054;
      if (!offered && lat >= UTC.lat + 0.0038) {
        world.candidates = [makeCandidate('Balboa Park', { lat: UTC.lat + 0.004, lng: UTC.lng })];
        offered = true;
      }
      if (lat >= UTC.lat + 0.004 && world.area?.neighborhood !== 'Old Town') {
        world.area = { neighborhood: 'Old Town', city: 'San Diego' };
      }
      tour.onPosition({ lat, lng: UTC.lng, speedMps: 1.2, headingDeg: 0 });
      if (soundDist < 0 && tour.view().nowPlaying?.label === 'Welcome to Old Town') {
        soundDist = Math.round((lat - (UTC.lat + 0.004)) * 111_320);
      }
    }
    const pb = playbacksFor(world, 'welcome:old town');
    check('the walking welcome sounded', pb.some(p => p.payload.sounded),
      JSON.stringify(pb.map(p => p.payload)));
    check('it took the channel inside the long telling\'s reach (~168 m observed; ~210 m = ~175 s × 1.2 m/s) — past a short telling\'s ~158 m, where the identical construction discharged',
      soundDist > 158 && soundDist < 210, `sound distance ≈ ${soundDist} m`);
    check('the staleness gate never fired', world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    check('the heard ledger filed it', world.heard.includes('Welcome to Old Town'),
      world.heard.join(' | '));
    tour.endTour();
  }

  suite('D12-6 welcome reach gate: a live welcome is judged once, by the outrun arm alone');
  {
    // A3's shape with the channel held twice as long, so the
    // live welcome is judged ~2 km past its anchor — the
    // ground where 391e470's flat gate (which sat in front of
    // the live arm and applied to every welcome) stole the
    // verdict and filed it as welcome_stale_dropped. Under
    // the merged gate the live arm owns the item: the outrun
    // discharge is silent, and the stale filing never fires.
    // The discharge files no playback, so the geometry
    // witness is the driver's own position at the moment the
    // channel frees — the only moment the waiting welcome can
    // be judged — captured from the step loop below.
    resetLocalStorage();
    const LJ = { lat: 32.85, lng: -117.25 };
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: LJ.lat, lng: LJ.lng })],
      library: [{ name: 'Alpha Park', lat: LJ.lat, lng: LJ.lng }],
      intros: [],
    });
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Bay Ho')) {
        return new Promise(res =>
          world.clock.setTimeout(
            () =>
              res(
                'Welcome to Bay Ho, a small bayside neighborhood above the bay, ' +
                  'where the streets step down toward the water and the evening light comes in low over the marina.',
              ),
            25_000,
          ),
        );
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy({ library: 120_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio, LJ);
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    let lat = LJ.lat + 0.01;
    tour.onPosition({ lat, lng: LJ.lng, speedMps: 21.6, headingDeg: 180 });
    // Step until Alpha Park leaves the channel: that
    // transition is the waiting welcome's dequeue moment.
    let sawAlpha = false;
    let judgeLat = lat;
    for (let i = 0; i < 48; i++) {
      await world.clock.advance(5_000);
      lat += 0.00097; // 21.6 m/s × 5 s ≈ 108 m per step
      tour.onPosition({ lat, lng: LJ.lng, speedMps: 21.6, headingDeg: 180 });
      if (tour.view().nowPlaying?.label === 'Alpha Park') sawAlpha = true;
      else if (sawAlpha) { judgeLat = lat; break; }
    }
    for (let i = 0; i < 6; i++) {
      await world.clock.advance(5_000);
      lat += 0.00097;
      tour.onPosition({ lat, lng: LJ.lng, speedMps: 21.6, headingDeg: 180 });
    }
    check('the live welcome was generated exactly once (no retry loop after discharge)',
      welcomePromptsFor(world, 'Bay Ho').length === 1,
      `prompts=${welcomePromptsFor(world, 'Bay Ho').length}`);
    check('the outrun welcome never sounded',
      !playbacksFor(world, 'welcome:bay ho').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:bay ho').map(e => e.payload)));
    check('it was judged beyond the old flat cut (driver > 1,600 m past the anchor when the channel freed)',
      (judgeLat - (LJ.lat + 0.01)) * 111_320 > 1600,
      `judge distance ≈ ${Math.round((judgeLat - (LJ.lat + 0.01)) * 111_320)} m`);
    check('the stale filing never fired — the live arm owned the verdict',
      world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    check('the discharge filed no story_dropped for the welcome',
      dropsFor(world, 'welcome:bay ho').length === 0,
      JSON.stringify(dropsFor(world, 'welcome:bay ho').map(e => e.payload)));
    check('the welcome is not heard-marked',
      !world.heard.includes('Welcome to Bay Ho'), world.heard.join(' | '));
    tour.endTour();
  }

  // ---------------------------------------------------------------
  // WC suites (Nov 20, 2026): the welcome reach ceiling —
  // Erik's ruling, gate Item 6b. At freeway pace the merged
  // reach test's span is capped at WELCOME_REACH_CEILING_M
  // (1,500 m): the Nov 19 evening drive heard welcomes sound
  // 1,926 m and 2,922 m out because a long welcome at 27 m/s
  // "reaches" over 3 km. The cap binds only at freeway pace —
  // D12-4's surface-pace deferral serve (~1,900 m at 10 m/s)
  // is the standing control, and it still passes above.
  // Fixture: the D12-1 Old Town shape with a ~120 s intro
  // (reach at 27 m/s ≈ 3,300 m) — WC-1 parks the driver
  // 2,000 m out at freeway speed (inside the span, beyond
  // the ceiling → stale discharge); WC-2 parks at 1,200 m
  // (inside the ceiling → sounds).

  suite('WC-0 welcome reach ceiling: the pinned value is 1,500 m');
  {
    check('WELCOME_REACH_CEILING_M === 1500', WELCOME_REACH_CEILING_M === 1500, `value=${WELCOME_REACH_CEILING_M}`);
  }

  suite('WC-1 welcome reach ceiling: at freeway speed a shelf welcome inside its duration×speed reach but beyond the ceiling discharges at sound time');
  {
    resetLocalStorage();
    // The fixture welcome runs ≈1,596 chars ≈ 123 s, so at
    // 27 m/s its uncapped reach is ≈3,320 m — the driver
    // parked 2,004 m out is INSIDE the old span and BEYOND
    // the 1,500 m ceiling. Only the ceiling can discharge it.
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: 'Balboa Park', lat: UTC.lat + 0.003, lng: UTC.lng }],
      intros: [{
        name: 'Old Town',
        text: 'The banked intro to Old Town, its streets and its story. '.repeat(28),
      }],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    const soundedLabels = watchLabels(world, tour);
    world.candidates = [makeCandidate('Balboa Park', { lat: UTC.lat + 0.003, lng: UTC.lng })];
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 24 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the long story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    world.candidates = [];
    // Enter Old Town beside its intro anchor (the fixture
    // banks the intro at UTC): the welcome is owed and held
    // behind Balboa.
    world.area = { neighborhood: 'Old Town', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    // The driver covers 2,004 m of freeway before Balboa ends.
    tour.onPosition({ lat: UTC.lat + 0.018, lng: UTC.lng, speedMps: 27, headingDeg: 0 });
    await world.clock.advance(180_000); // Balboa ends; the welcome is judged at dequeue
    check('the long welcome committed into the waiting slot',
      world.eventsOf('story_played').some(e => e.payload.subject === 'welcome:old town'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    const stale = world.eventsOf('welcome_stale_dropped');
    check('welcome_stale_dropped fired once for Old Town',
      stale.length === 1 && stale[0].payload.subject === 'welcome:old town',
      JSON.stringify(stale.map(e => e.payload)));
    check('the welcome never sounded', !soundedLabels.includes('Welcome to Old Town'), soundedLabels.join(','));
    check('the place was NOT marked heard',
      !world.heard.some(h => h.includes('Old Town')), world.heard.join(' | '));
    tour.endTour();
  }

  suite('WC-2 welcome reach ceiling: inside the ceiling at freeway speed the same welcome sounds');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: 'Balboa Park', lat: UTC.lat + 0.003, lng: UTC.lng }],
      intros: [{
        name: 'Old Town',
        text: 'The banked intro to Old Town, its streets and its story. '.repeat(28),
      }],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 45_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    const soundedLabels = watchLabels(world, tour);
    world.candidates = [makeCandidate('Balboa Park', { lat: UTC.lat + 0.003, lng: UTC.lng })];
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 24 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the long story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    world.candidates = [];
    world.area = { neighborhood: 'Old Town', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    // ~1,202 m out at the same freeway speed: inside the ceiling.
    tour.onPosition({ lat: UTC.lat + 0.0108, lng: UTC.lng, speedMps: 27, headingDeg: 0 });
    await world.clock.advance(240_000); // Balboa ends; the welcome sounds and completes
    check('the long welcome committed into the waiting slot',
      world.eventsOf('story_played').some(e => e.payload.subject === 'welcome:old town'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the welcome sounded', soundedLabels.includes('Welcome to Old Town'), soundedLabels.join(','));
    check('no stale discharge fired',
      world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    check('the heard ledger filed the welcome',
      world.heard.some(h => h.includes('Old Town')), world.heard.join(' | '));
    tour.endTour();
  }

  // ---------------------------------------------------------------
  // DD suites (Nov 20, 2026): evening mechanics — Erik's
  // rulings, gate Items 7a/7b. 7a: same-place dedupe for the
  // rest of the drive across surfaces (the Nov 19 evening
  // failure: welcome:bay ho sounded, then a live-generated
  // area:bay ho ~4 min later after a re-entry re-opened the
  // per-pass slot). DD-1a replays that shape; DD-1b pins the
  // vice-versa direction. 7b: every drive's session_end
  // carries the counts as structured fields plus an explicit
  // filler_ratio (DD-2).

  suite('DD-1a same-place dedupe: a sounded welcome closes the place for the drive — the return pass spends no area generation and serves no area story');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Bay Ho')) {
        return 'Welcome to Bay Ho, a small bayside neighborhood above the bay, where the streets step down toward the water. '.repeat(3);
      }
      if (prompt.includes('AREA STORY') && prompt.includes('Bay Ho')) {
        return 'The story of Bay Ho, its mesa streets and canyon fingers, told as one place. '.repeat(3);
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    // First entry: the live welcome sounds.
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(90_000);
    check('the welcome sounded on the first pass',
      playbacksFor(world, 'welcome:bay ho').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:bay ho').map(e => e.payload)));
    const areaPromptsPass1 = world.genStoryPrompts.filter(p => p.includes('AREA STORY') && p.includes('Bay Ho')).length;
    const areaCommitsPass1 = world.eventsOf('story_played').filter(e => e.payload.subject === 'area:bay ho').length;
    // Leave and return (each leg >300 m, the re-resolution
    // threshold): the per-pass slot re-opens at the fresh
    // entry — the drive-scoped dedupe is what stands the
    // area story down now.
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.011, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(10_000);
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(120_000);
    check('no new area-story generation on the return pass',
      world.genStoryPrompts.filter(p => p.includes('AREA STORY') && p.includes('Bay Ho')).length === areaPromptsPass1,
      `pass1=${areaPromptsPass1} total=${world.genStoryPrompts.filter(p => p.includes('AREA STORY') && p.includes('Bay Ho')).length}`);
    check('no area story committed on the return pass',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'area:bay ho').length === areaCommitsPass1,
      JSON.stringify(world.eventsOf('story_played').filter(e => e.payload.subject === 'area:bay ho').map(e => e.payload)));
    check('the area story never sounded on either pass',
      !playbacksFor(world, 'area:bay ho').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'area:bay ho').map(e => e.payload)));
    check('the welcome sounded exactly once all drive',
      playbacksFor(world, 'welcome:bay ho').filter(e => e.payload.sounded === true).length === 1,
      JSON.stringify(playbacksFor(world, 'welcome:bay ho').map(e => e.payload)));
    tour.endTour();
  }

  suite('DD-1b same-place dedupe, vice versa: an area story sounded on pass 1 discharges the return pass’s owed welcome — no welcome generation spent');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: [] });
    let welcomeAllowed = false;
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Bay Ho')) {
        if (!welcomeAllowed) throw new Error('welcome generation down');
        return 'Welcome to Bay Ho, a small bayside neighborhood above the bay, where the streets step down toward the water. '.repeat(3);
      }
      if (prompt.includes('AREA STORY') && prompt.includes('Bay Ho')) {
        return 'The story of Bay Ho, its mesa streets and canyon fingers, told as one place. '.repeat(3);
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    // First entry: the welcome generation fails (the owed
    // record re-arms on the 180 s cooldown); the generic
    // area story sounds in the silence instead.
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(5_000);
    tour.onPosition({ lat: UTC.lat + 0.007, lng: UTC.lng, speedMps: 8, headingDeg: 180 }); // a serve-cycle step inside Bay Ho
    await world.clock.advance(120_000);
    check('the area story sounded on the first pass',
      playbacksFor(world, 'area:bay ho').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'area:bay ho').map(e => e.payload)));
    check('the welcome never sounded on the first pass',
      !playbacksFor(world, 'welcome:bay ho').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:bay ho').map(e => e.payload)));
    const welcomePromptsPass1 = world.genStoryPrompts.filter(p => p.includes('NEIGHBORHOOD WELCOME') && p.includes('Bay Ho')).length;
    check('the welcome was attempted on the first pass', welcomePromptsPass1 >= 1, `prompts=${welcomePromptsPass1}`);
    // Leave and return inside the cooldown window. The
    // welcome lane would now SUCCEED if it spent — the
    // dedupe discharge is the only thing standing it down
    // (orientationSpent was wiped by the fresh entry;
    // subjectBlockReason stays null for the welcome, whose
    // told-count keys on the welcome subject, not the area's).
    welcomeAllowed = true;
    world.area = { neighborhood: 'University City', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.011, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(5_000);
    world.area = { neighborhood: 'Bay Ho', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(120_000);
    check('no welcome generation spent on the return pass',
      world.genStoryPrompts.filter(p => p.includes('NEIGHBORHOOD WELCOME') && p.includes('Bay Ho')).length === welcomePromptsPass1,
      `pass1=${welcomePromptsPass1} total=${world.genStoryPrompts.filter(p => p.includes('NEIGHBORHOOD WELCOME') && p.includes('Bay Ho')).length}`);
    check('the welcome never sounded on the return pass either',
      !playbacksFor(world, 'welcome:bay ho').some(e => e.payload.sounded === true),
      JSON.stringify(playbacksFor(world, 'welcome:bay ho').map(e => e.payload)));
    tour.endTour();
  }

  suite('DD-2 filler ratio: session_end carries the counts as structured fields plus an explicit filler_ratio');
  {
    // A filler drive (generation down, the S-10 shape).
    // AMENDED Dec 8, 2026 (the drive-fixes build): the block
    // originally pinned "fillers sounded, zero stories — the
    // ratio is 1", on the premise that a generation-down
    // start sounds no welcome at all. Erik's Dec 8 ruling
    // overruled that premise: the micro-hello (floor rung 5)
    // is a templated synth line, not a generation, so the
    // opening still situates the driver — one story (the
    // hello) sounds beside the fillers, and the ratio is
    // the fillers' share of what sounded.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      fillers: ['San Diego Weather Patterns', 'The Kumeyaay Homeland'],
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio, BALBOA);
    await world.clock.advance(30_000);
    check('a filler sounded on the silent drive', world.eventsOf('filler_played').length >= 1,
      JSON.stringify(world.eventsOf('filler_played').map(e => e.payload)));
    tour.endTour();
    const se = world.eventsOf('session_end');
    check('session_end filed once', se.length === 1, `count=${se.length}`);
    if (se.length === 1) {
      const p = se[0].payload;
      check('the structured counts are present and consistent with the drive (the hello is the one story)',
        p.stories_played === 1 && p.fillers_played >= 1 &&
          typeof p.stories_dropped === 'number' && typeof p.questions_answered === 'number',
        JSON.stringify(p));
      check('filler_ratio is the fillers’ share of what sounded',
        p.filler_ratio === p.fillers_played / (p.stories_played + p.fillers_played),
        `ratio=${p.filler_ratio}`);
      check('the legacy message string is unchanged in shape',
        typeof p.message === 'string' && p.message.includes('stories_played=1') && p.message.includes('fillers='),
        p.message ?? 'none');
    }
  }
  {
    // A clean story drive: stories sounded, zero fillers —
    // the ratio is 0.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park', { distanceM: 100 })],
      library: [{ name: 'Balboa Park', lat: UTC.lat, lng: UTC.lng }],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 30_000 }));
    const { tour } = await healthyOpening(world, audio);
    const soundedLabels = watchLabels(world, tour);
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 0 });
    await world.clock.advance(90_000);
    check('the story sounded', soundedLabels.includes('Balboa Park'), soundedLabels.join(','));
    tour.endTour();
    const se = world.eventsOf('session_end');
    check('session_end filed once', se.length === 1, `count=${se.length}`);
    if (se.length === 1) {
      const p = se[0].payload;
      check('stories counted (welcome + the story), no fillers',
        p.stories_played >= 2 && p.fillers_played === 0, JSON.stringify(p));
      check('filler_ratio is 0', p.filler_ratio === 0, `ratio=${p.filler_ratio}`);
    }
  }
  {
    // A bare drive (generation down, no filler pool).
    // AMENDED Dec 8, 2026 (the drive-fixes build): the block
    // originally pinned "nothing sounded at all — the ratio
    // is null". The micro-hello overruled the premise (see
    // the first DD-2 block): the templated hello needs no
    // generation and no pool, so the drive is never wholly
    // silent while synthesis stands — the hello alone sounds
    // (one story, no fillers, ratio 0). The null-ratio law
    // itself is untouched; it now binds only a drive where
    // even synthesis is down, which this fixture does not
    // model (its synth seam is up).
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio, BALBOA);
    await world.clock.advance(15_000);
    tour.endTour();
    const se = world.eventsOf('session_end');
    check('session_end filed once', se.length === 1, `count=${se.length}`);
    if (se.length === 1) {
      const p = se[0].payload;
      check('the hello alone sounded', p.stories_played === 1 && p.fillers_played === 0, JSON.stringify(p));
      check('filler_ratio is 0 when only the hello sounded', p.filler_ratio === 0, `ratio=${p.filler_ratio}`);
    }
  }

  // ---------------------------------------------------------------
  // PN suites (Nov 16, 2026): partner class, v16.2 Slice 1. The
  // partner offer (Erik, Nov 16): a partner's PRE-APPROVED
  // tellings of its own property win their serve class near the
  // partner's site, and the approved set is FROZEN — drift
  // against live rows is detectable. The shipped registry holds
  // ONE dormant prospect (the Gaslamp Museum): dormant means
  // zero effect anywhere, and PN-1/PN-2 pin that as a tested
  // property, not a hope. Fixture partners exercise the active
  // paths. Direct-function suites follow the HI pattern;
  // PN-2 composes real plans (the composer's seat under a
  // one-story budget is the observable the rank term moves).
  const pnPartner = (over = {}) => ({
    id: 'pn-test-museum',
    name: 'PN Test Museum',
    status: 'active',
    site: { placeKeys: ['davis-horton house'], lat: 32.7106, lng: -117.160751 },
    serveRadiusM: 400,
    approvedStories: [
      { unitId: 'davis-horton house|landmark_origin', audioPath: 'library/davis-horton house/landmark_origin-approved.wav' },
    ],
    ...over,
  });
  const pnCandidate = (name, distanceM, over = {}) => ({
    name, lat: 32.7106, lng: -117.160751, source: 'registry', types: ['historic_site'],
    rating: null, userRatings: null, address: null, tier1: false, partnerId: null, score: 50,
    registry: null, distanceM, ...over,
  });

  suite('PN-1 partner class (freeform): an active partner site inside its radius earns Tier-1; outside, dormant, and non-partner ground do not');
  {
    const inside = pnCandidate('Davis-Horton House', 150);
    facts.applyPartnerBoost([inside], [pnPartner()]);
    check('the partner site at 150 m (radius 400) is Tier-1', inside.tier1 === true, `tier1=${inside.tier1}`);
    check('it carries the partner id', inside.partnerId === 'pn-test-museum', `partnerId=${inside.partnerId}`);

    const outside = pnCandidate('Davis-Horton House', 900);
    facts.applyPartnerBoost([outside], [pnPartner()]);
    check('the same site at 900 m is untouched — the boost is radius-bounded', outside.tier1 === false && outside.partnerId === null,
      `tier1=${outside.tier1} partnerId=${outside.partnerId}`);

    const bystander = pnCandidate('Balboa Theatre', 100);
    facts.applyPartnerBoost([bystander], [pnPartner()]);
    check('a non-partner candidate near the driver is untouched', bystander.tier1 === false && bystander.partnerId === null);

    const viaRegistry = pnCandidate('Davis Horton Museum', 100, { registry: { name: 'Davis-Horton House' } });
    facts.applyPartnerBoost([viaRegistry], [pnPartner()]);
    check('the registry-name dialect matches when the display name does not', viaRegistry.tier1 === true && viaRegistry.partnerId === 'pn-test-museum',
      `tier1=${viaRegistry.tier1}`);

    const dormant = pnCandidate('Davis-Horton House', 100);
    facts.applyPartnerBoost([dormant], [pnPartner({ status: 'dormant' })]);
    check('a DORMANT partner confers nothing, even at 100 m', dormant.tier1 === false && dormant.partnerId === null);

    const shipped = pnCandidate('Davis-Horton House', 100);
    facts.applyPartnerBoost([shipped]);
    check('the SHIPPED registry is inert in discovery (one dormant prospect, no active partners)',
      shipped.tier1 === false && shipped.partnerId === null && partners.activePartners().length === 0,
      `active=${partners.activePartners().length}`);
    check('the shipped registry holds exactly the dormant Gaslamp prospect',
      partners.PARTNERS.length === 1 && partners.PARTNERS[0].id === 'gaslamp-museum' && partners.PARTNERS[0].status === 'dormant',
      JSON.stringify(partners.PARTNERS.map(p => `${p.id}:${p.status}`)));
  }

  suite('PN-2 partner class (route): the approved telling takes the contested seat near the site; far site, dormant, and shipped registry leave the seat to the baseline');
  {
    const SITE = { lat: 32.7106, lng: -117.160751 };
    const pnUnit = (id, placeKey, placeName) => ({
      id, placeKey, placeName, angle: 'landmark_origin', lat: SITE.lat, lng: SITE.lng,
      durationSec: 150, topics: [], tone: 'warm', toneSecondary: null,
      audioPath: `library/${placeKey}/landmark_origin.wav`, storyText: 'x'.repeat(400),
    });
    const alpha = () => pnUnit('alpha museum|landmark_origin', 'alpha museum', 'Alpha Museum');
    const mango = () => pnUnit('mango museum|landmark_origin', 'mango museum', 'Mango Museum');
    const path = [{ lat: 32.7050, lng: SITE.lng }, { lat: 32.7160, lng: SITE.lng }];
    const dest = { lat: 32.7160, lng: SITE.lng };
    const input = { destinationText: 'North End', arrivalTimeMs: null, tone: null, topics: [], audience: 'standard' };
    // A one-story budget over two same-class, same-ground
    // candidates: exactly one seat exists, and the bucket's
    // rank order decides who takes it (verified shape, Nov 16).
    const seat = (partnerOpts) =>
      composeRoutePlan([alpha(), mango()], path, dest, 'North End', input, {
        nowMs: 0, heardKeys: new Set(), budgetSecOverride: 170, driveSec: null, ...partnerOpts,
      }).items.filter(i => i.kind === 'story').map(i => i.id);
    const mangoPartner = (over = {}) => ({
      id: 'pn-route-museum', name: 'PN Route Museum', status: 'active',
      site: { placeKeys: ['mango museum'], lat: SITE.lat, lng: SITE.lng },
      serveRadiusM: 400,
      approvedStories: [{ unitId: 'mango museum|landmark_origin', audioPath: 'library/mango museum/landmark_origin-approved.wav' }],
      ...over,
    });

    check('baseline (no partners): the baseline candidate takes the seat',
      JSON.stringify(seat({ partners: [] })) === JSON.stringify(['alpha museum|landmark_origin']),
      JSON.stringify(seat({ partners: [] })));
    check('partner active + path through the site: the APPROVED telling takes the seat',
      JSON.stringify(seat({ partners: [mangoPartner()] })) === JSON.stringify(['mango museum|landmark_origin']),
      JSON.stringify(seat({ partners: [mangoPartner()] })));
    check('partner active but the site is 10 km off the path: no effect — radius-bounded',
      JSON.stringify(seat({ partners: [mangoPartner({ site: { placeKeys: ['mango museum'], lat: 32.8000, lng: SITE.lng } })] })) === JSON.stringify(['alpha museum|landmark_origin']),
      JSON.stringify(seat({ partners: [mangoPartner({ site: { placeKeys: ['mango museum'], lat: 32.8000, lng: SITE.lng } })] })));
    check('partner DORMANT: no effect',
      JSON.stringify(seat({ partners: [mangoPartner({ status: 'dormant' })] })) === JSON.stringify(['alpha museum|landmark_origin']));
    check('shipped registry (no partners opt): composition is the baseline — the feature ships inert',
      JSON.stringify(seat({})) === JSON.stringify(['alpha museum|landmark_origin']));
  }

  suite('PN-3 frozen sets: drift against live rows is detected — audio moved, row missing, text changed; a clean set files nothing');
  {
    const frozenText = 'The approved telling, word for word.';
    const frozen = pnPartner({
      approvedStories: [
        { unitId: 'davis-horton house|landmark_origin', audioPath: 'library/davis-horton house/landmark_origin-approved.wav', textHash: hashString(frozenText) },
        { unitId: 'davis-horton house|landmark_people', audioPath: 'library/davis-horton house/landmark_people-approved.wav' },
      ],
    });
    const cleanRows = new Map([
      ['davis-horton house|landmark_origin', { audioPath: 'library/davis-horton house/landmark_origin-approved.wav', storyText: frozenText }],
      ['davis-horton house|landmark_people', { audioPath: 'library/davis-horton house/landmark_people-approved.wav', storyText: 'People text.' }],
    ]);
    check('a live set matching every pin files no drift',
      partners.checkFrozenSets([frozen], cleanRows).length === 0,
      JSON.stringify(partners.checkFrozenSets([frozen], cleanRows)));

    const movedRows = new Map(cleanRows);
    movedRows.set('davis-horton house|landmark_people', { audioPath: 'library/davis-horton house/landmark_people-swap-2027.wav', storyText: 'People text.' });
    const moved = partners.checkFrozenSets([frozen], movedRows);
    check('a re-rendered telling (the swap signature: audio_path moved) is flagged',
      moved.length === 1 && moved[0].kind === 'audio-moved' && moved[0].unitId === 'davis-horton house|landmark_people',
      JSON.stringify(moved));

    const missingRows = new Map(cleanRows);
    missingRows.delete('davis-horton house|landmark_origin');
    const missing = partners.checkFrozenSets([frozen], missingRows);
    check('a vanished row is flagged missing',
      missing.length === 1 && missing[0].kind === 'missing' && missing[0].actual === null,
      JSON.stringify(missing));

    const editedRows = new Map(cleanRows);
    editedRows.set('davis-horton house|landmark_origin', { audioPath: 'library/davis-horton house/landmark_origin-approved.wav', storyText: 'A quietly edited telling.' });
    const edited = partners.checkFrozenSets([frozen], editedRows);
    check('a text edit under the same audio is flagged when the pin recorded a text hash',
      edited.length === 1 && edited[0].kind === 'text-changed',
      JSON.stringify(edited));

    check('the shipped registry (empty approved set) cannot drift',
      partners.checkFrozenSets(partners.PARTNERS, new Map()).length === 0);
  }

  suite('PN-4 serve preference + unit-id helpers: the approved angle resolves for an active partner only');
  {
    check('unit ids split on the last pipe (corridor keys carry colons, never pipes)',
      partners.unitPlaceKey('sr-905 west: brown field to i-805|corridor') === 'sr-905 west: brown field to i-805' &&
      partners.unitAngle('sr-905 west: brown field to i-805|corridor') === 'corridor');
    check('an ACTIVE partner yields its approved angle for the place',
      partners.partnerApprovedAngleFor('davis-horton house', [pnPartner()]) === 'landmark_origin',
      `${partners.partnerApprovedAngleFor('davis-horton house', [pnPartner()])}`);
    check('a DORMANT partner yields no preference',
      partners.partnerApprovedAngleFor('davis-horton house', [pnPartner({ status: 'dormant' })]) === null);
    check('an unrelated place yields no preference',
      partners.partnerApprovedAngleFor('balboa park', [pnPartner()]) === null);
    check('the SHIPPED registry yields no preference anywhere (dormant)',
      partners.partnerApprovedAngleFor('davis-horton house') === null);
    check('partnerForUnit finds the owner of an approved story',
      partners.partnerForUnit('davis-horton house|landmark_origin', [pnPartner()])?.id === 'pn-test-museum');
    check('partnerForPlaceName matches on the normalized key (either dialect)',
      partners.partnerForPlaceName('Davis-Horton House', [pnPartner()])?.id === 'pn-test-museum' &&
      partners.partnerForPlaceName('davis-horton house', [pnPartner()])?.id === 'pn-test-museum');
  }

  // ---------------------------------------------------------------
  // CE suites (Nov 16, 2026): the current-events layer v1, v16.2
  // Slice 2. The freshness standard (stack plan ◆3, LEAN-ADOPT)
  // is enforced as pure gates: no known hours = no
  // recommendation, hours cached ≤ 7 days, "open now" computed
  // only from source periods, event times need a dated source
  // ≤ 48 h old. CE-1/CE-2 pin the gates, CE-3 the event gate,
  // CE-4 the discovery pipeline against a fixture provider,
  // CE-5 the Tour wiring (the harness seam fakes only the
  // network edge), CE-6 the shipped defaults. Fixture clock:
  // Wed Nov 18, 2026, 19:00 UTC = 11:00 in San Diego (UTC−8).
  const CE_NOW = Date.UTC(2026, 10, 18, 19, 0, 0);
  const CE_DAY_MS = 24 * 60 * 60 * 1000;
  const ceDaily = (openH, closeH) =>
    Array.from({ length: 7 }, (_, day) => ({ open: { day, hour: openH, minute: 0 }, close: { day, hour: closeH, minute: 0 } }));
  const ceHours = (over = {}) => ({
    periods: ceDaily(9, 21),
    utcOffsetMinutes: -480,
    businessStatus: 'OPERATIONAL',
    hoursKind: 'regular',
    fetchedAt: CE_NOW - 60_000,
    source: 'places',
    ...over,
  });
  const ceRaw = (over = {}) => ({
    placeId: 'ce-place-1',
    name: 'Ce Test Tacos',
    lat: 32.853,
    lng: -117.18,
    types: ['mexican_restaurant', 'restaurant'],
    rating: 4.6,
    userRatings: 800,
    address: '1 Test Way',
    editorial: null,
    servesVegetarianFood: null,
    hours: ceHours(),
    ...over,
  });
  const CE_ANCHOR = { lat: 32.853, lng: -117.18, kind: 'position' };
  const ceProvider = places => ({ fetchPlaces: async () => places });
  const CE_NO_MATCH = { topics: [], cuisines: [], drinks: [], activities: [], dietary: [] };
  const CE_NO_CONSTRAINTS = {
    budgetComfort: null, maxDetourMinutes: null, alcoholOk: null, usuallyWithKids: null,
    dogFriendly: null, walkingTolerance: null, surpriseTolerance: null, dietary: [],
  };
  const ceDiscover = (places, over = {}) =>
    currentEvents.discoverEventCandidates([CE_ANCHOR], {
      nowMs: CE_NOW, provider: ceProvider(places), match: CE_NO_MATCH,
      constraints: CE_NO_CONSTRAINTS, cache: null, ...over,
    });
  const ceMemStore = () => {
    let v = null;
    return { read: () => v, write: s => { v = s; }, clear: () => { v = null; } };
  };

  suite('CE-1 freshness gates (hours): fresh known hours pass; stale, unknown, missing, and non-operational records are silently ineligible');
  {
    const fresh = freshness.assessHours(ceHours(), CE_NOW);
    check('fresh daily hours (fetched 1 min ago) are eligible', fresh.eligible === true, JSON.stringify(fresh.failures));
    check('open-now is computed from the periods: Wed 11:00 inside 09:00–21:00 is open', fresh.openNow === true);
    check('the containing close is derived: closes 10 h after 11:00', fresh.closesAtMs === CE_NOW + 10 * 60 * 60 * 1000,
      `${fresh.closesAtMs} vs ${CE_NOW + 10 * 60 * 60 * 1000}`);

    const boundary = freshness.assessHours(ceHours({ fetchedAt: CE_NOW - 7 * CE_DAY_MS }), CE_NOW);
    check('hours cached exactly 7 days are still eligible (the standard is ≤ 7 days)', boundary.eligible === true);
    const stale = freshness.assessHours(ceHours({ fetchedAt: CE_NOW - 7 * CE_DAY_MS - 60_000 }), CE_NOW);
    check('hours cached 7 days + 1 minute are stale — ineligible', stale.eligible === false && stale.failures.includes('hours-stale'),
      JSON.stringify(stale.failures));
    check('a stale record leaks NO open-now claim (null, not a guess)', stale.openNow === null);
    const future = freshness.assessHours(ceHours({ fetchedAt: CE_NOW + 60_000 }), CE_NOW);
    check('a record dated in the future is corrupt, judged stale', future.eligible === false && future.failures.includes('hours-stale'));

    const missing = freshness.assessHours(null, CE_NOW);
    check('no record at all → no-hours-record', missing.eligible === false && missing.failures.includes('no-hours-record'));
    const noPeriods = freshness.assessHours(ceHours({ periods: null }), CE_NOW);
    check('a source that returned no hours → hours-unknown, no recommendation', noPeriods.eligible === false && noPeriods.failures.includes('hours-unknown') && noPeriods.openNow === null);
    const emptyPeriods = freshness.assessHours(ceHours({ periods: [] }), CE_NOW);
    check('an empty period list is unknown hours too', emptyPeriods.eligible === false && emptyPeriods.failures.includes('hours-unknown'));
    const noOffset = freshness.assessHours(ceHours({ utcOffsetMinutes: null }), CE_NOW);
    check('periods without a UTC offset cannot ground a time claim → hours-unknown', noOffset.eligible === false && noOffset.failures.includes('hours-unknown'));
    const malformed = freshness.assessHours(ceHours({ periods: [{ open: { day: 3 } }] }), CE_NOW);
    check('a malformed period (no hour) is not usable hours', malformed.eligible === false && malformed.failures.includes('hours-unknown'));

    const permClosed = freshness.assessHours(ceHours({ businessStatus: 'CLOSED_PERMANENTLY' }), CE_NOW);
    check('a permanently closed place is ineligible however fresh its hours', permClosed.eligible === false && permClosed.failures.includes('not-operational'));

    const closedNow = freshness.assessHours(ceHours({ periods: ceDaily(13, 21) }), CE_NOW);
    check('freshness is not open-now: a 13:00–21:00 place at 11:00 is ELIGIBLE and honestly closed',
      closedNow.eligible === true && closedNow.openNow === false, JSON.stringify(closedNow));
    check('its next opening is derived: opens 2 h after 11:00', closedNow.opensAtMs === CE_NOW + 2 * 60 * 60 * 1000);
  }

  suite('CE-2 open-now computation: overnight periods, the week wrap, the 24 h shape, and closed means closed');
  {
    // Friday 22:00 → Saturday 02:00 (the close carries Saturday's number).
    const friNight = [{ open: { day: 5, hour: 22, minute: 0 }, close: { day: 6, hour: 2, minute: 0 } }];
    const sat0130 = Date.UTC(2026, 10, 21, 9, 30, 0); // Sat 01:30 San Diego
    const overnight = freshness.assessHours(ceHours({ periods: friNight, fetchedAt: sat0130 - 1000 }), sat0130);
    check('an overnight period holds at Sat 01:30', overnight.eligible === true && overnight.openNow === true, JSON.stringify(overnight));
    check('its close is 30 minutes out', overnight.closesAtMs === sat0130 + 30 * 60_000);

    // Saturday 22:00 → Sunday 02:00: the close is next-cycle ground.
    const satNight = [{ open: { day: 6, hour: 22, minute: 0 }, close: { day: 0, hour: 2, minute: 0 } }];
    const sun0100 = Date.UTC(2026, 10, 22, 9, 0, 0); // Sun 01:00 San Diego
    const wrap = freshness.assessHours(ceHours({ periods: satNight, fetchedAt: sun0100 - 1000 }), sun0100);
    check('a period closing across the week boundary still holds at Sun 01:00', wrap.eligible === true && wrap.openNow === true, JSON.stringify(wrap));
    check('its close is 60 minutes out', wrap.closesAtMs === sun0100 + 60 * 60_000);

    const always = freshness.assessHours(ceHours({ periods: [{ open: { day: 0, hour: 0, minute: 0 } }] }), CE_NOW);
    check('the 24 h shape (one open, no close) is open — with NO fabricated close', always.openNow === true && always.closesAtMs === null,
      JSON.stringify(always));

    const wed2300 = Date.UTC(2026, 10, 19, 7, 0, 0); // Wed 23:00 San Diego
    const night = freshness.assessHours(ceHours({ fetchedAt: wed2300 - 1000 }), wed2300);
    check('the same 09:00–21:00 schedule computes CLOSED at 23:00 — computed, never assumed', night.openNow === false);
    check('the next opening is derived across midnight: Thu 09:00, 10 h out', night.opensAtMs === wed2300 + 10 * 60 * 60 * 1000);
  }

  suite('CE-3 freshness gates (events): a named event needs a dated source ≤ 48 h old and a future start');
  {
    const ev = (over = {}) => ({ title: 'Ce Fest', startsAtMs: CE_NOW + 2 * 60 * 60 * 1000, sourceAtMs: CE_NOW - 60 * 60 * 1000, sourceName: 'ce-feed', ...over });
    check('a dated (1 h), future event is eligible', freshness.assessEvent(ev(), CE_NOW).eligible === true);
    check('a dated (47 h) event is still inside the window', freshness.assessEvent(ev({ sourceAtMs: CE_NOW - 47 * 60 * 60 * 1000 }), CE_NOW).eligible === true);
    const undated = freshness.assessEvent(ev({ sourceAtMs: null }), CE_NOW);
    check('an undated event is ineligible however plausible', undated.eligible === false && undated.failures.includes('event-undated'));
    const stale = freshness.assessEvent(ev({ sourceAtMs: CE_NOW - 49 * 60 * 60 * 1000 }), CE_NOW);
    check('a 49 h-old source is stale', stale.eligible === false && stale.failures.includes('event-source-stale'));
    const future = freshness.assessEvent(ev({ sourceAtMs: CE_NOW + 60_000 }), CE_NOW);
    check('a source dated in the future is corrupt, not fresh', future.eligible === false && future.failures.includes('event-source-future'));
    const past = freshness.assessEvent(ev({ startsAtMs: CE_NOW - 60_000 }), CE_NOW);
    check('an already-started event is ineligible', past.eligible === false && past.failures.includes('event-past'));

    const feed = { fetchEvents: async () => [ev(), ev({ title: 'Undated', sourceAtMs: null }), ev({ title: 'Stale', sourceAtMs: CE_NOW - 72 * 60 * 60 * 1000 })] };
    const served = await currentEvents.discoverFeedEvents([CE_ANCHOR], { nowMs: CE_NOW, eventsFeed: feed });
    check('the feed path serves only the gate-passing event', served.length === 1 && served[0].title === 'Ce Fest', JSON.stringify(served.map(e => e.title)));
    const none = await currentEvents.discoverFeedEvents([CE_ANCHOR], { nowMs: CE_NOW });
    check('the shipped NO_EVENTS_FEED serves nothing', none.length === 0);
  }

  suite('CE-4 discovery pipeline: only freshness-passing eat/drink/do candidates are ranked; profile, constraints, shelf, and cache shape the pool');
  {
    const barPeriods = Array.from({ length: 7 }, (_, day) => ({
      open: { day, hour: 17, minute: 0 },
      close: { day: (day + 1) % 7, hour: 2, minute: 0 },
    }));
    const ceBar = (over = {}) => ceRaw({
      placeId: 'ce-bar', name: 'Ce Test Bar', types: ['bar'],
      hours: ceHours({ periods: barPeriods }), ...over,
    });

    const pool = await ceDiscover([
      ceRaw(),
      ceRaw({ placeId: 'ce-stale', name: 'Ce Stale Cafe', hours: ceHours({ fetchedAt: CE_NOW - 8 * CE_DAY_MS }) }),
      ceRaw({ placeId: 'ce-nohours', name: 'Ce No-Hours Bakery', types: ['bakery'], hours: ceHours({ periods: null }) }),
      ceBar(),
      ceRaw({ placeId: 'ce-permclosed', name: 'Ce Gone', hours: ceHours({ businessStatus: 'CLOSED_PERMANENTLY' }) }),
      ceRaw({ placeId: 'ce-gas', name: 'Ce Gas', types: ['gas_station'] }),
    ]);
    check('stale hours, no hours, permanently closed, and non-eat/drink/do supply are all silently excluded',
      JSON.stringify(pool.map(c => c.placeId)) === JSON.stringify(['ce-place-1', 'ce-bar']),
      JSON.stringify(pool.map(c => c.placeId)));
    check('the open-now candidate outranks the verifiably closed one', pool[0].placeId === 'ce-place-1' && pool[0].openNow === true && pool[1].openNow === false);
    check('kinds classify from types', pool[0].kind === 'eat' && pool[1].kind === 'drink');
    check('candidates carry their freshness provenance', pool[0].hoursFetchedAt === CE_NOW - 60_000 && pool[0].detourMinutes === null);

    const far = await ceDiscover([ceRaw({ placeId: 'ce-far', name: 'Ce Far', lat: 32.898, lng: -117.18 })]);
    check('a place beyond the radius is not a candidate', far.length === 0);

    const dedup = await currentEvents.discoverEventCandidates(
      [CE_ANCHOR, { lat: 32.9, lng: -117.18, kind: 'destination' }],
      { nowMs: CE_NOW, provider: ceProvider([ceRaw()]), match: CE_NO_MATCH, constraints: CE_NO_CONSTRAINTS, cache: null },
    );
    check('a place found from two anchors is kept once, from the nearest', dedup.length === 1 && dedup[0].anchorKind === 'position');

    const shelf = await ceDiscover([ceRaw()], { shelfKeys: new Set(['ce test tacos']) });
    const noShelf = await ceDiscover([ceRaw()]);
    check('a shelf story for the place is ranking color: flagged, and worth points',
      shelf[0].hasShelfStory === true && noShelf[0].hasShelfStory === false && shelf[0].score > noShelf[0].score,
      `shelf=${shelf[0].score} plain=${noShelf[0].score}`);

    const italian = ceRaw({ placeId: 'ce-italian', name: 'Ce Italian', types: ['italian_restaurant', 'restaurant'], rating: 4.7 });
    const neutral = await ceDiscover([italian, ceRaw()]);
    check('neutral ranking follows popularity: the 4.7 Italian leads the 4.6 Mexican',
      neutral[0].placeId === 'ce-italian', JSON.stringify(neutral.map(c => `${c.placeId}:${c.score.toFixed(1)}`)));
    const matched = await ceDiscover([italian, ceRaw()], {
      match: { ...CE_NO_MATCH, cuisines: ['tacos-mexican'] },
    });
    check('a declared cuisine match lifts its place above a more popular non-match (the profile is consumed)',
      matched[0].placeId === 'ce-place-1', JSON.stringify(matched.map(c => `${c.placeId}:${c.score.toFixed(1)}`)));

    const noAlcohol = await ceDiscover([ceBar()], { constraints: { ...CE_NO_CONSTRAINTS, alcoholOk: false } });
    check('alcoholOk=false filters alcohol-primary places out', noAlcohol.length === 0);
    const withKids = await ceDiscover([ceBar()], { constraints: { ...CE_NO_CONSTRAINTS, usuallyWithKids: true } });
    check('usually-with-kids filters bars out', withKids.length === 0);
    const vegBlocked = await ceDiscover([ceRaw({ servesVegetarianFood: false })], {
      constraints: { ...CE_NO_CONSTRAINTS, dietary: ['vegetarian'] },
    });
    check('a declared vegetarian need drops a place the source says does not serve vegetarian food', vegBlocked.length === 0);
    const vegUnknown = await ceDiscover([ceRaw({ servesVegetarianFood: null })], {
      constraints: { ...CE_NO_CONSTRAINTS, dietary: ['vegetarian'] },
    });
    check('unknown dietary data never filters a place out (no guessing, either direction)', vegUnknown.length === 1);

    const defaulted = await currentEvents.discoverEventCandidates([CE_ANCHOR], {
      nowMs: CE_NOW, provider: ceProvider([ceRaw()]), cache: null,
    });
    check('the default profile reads (the live matchInputs/getConstraints) stay neutral on an empty profile',
      defaulted.length === 1 && defaulted[0].placeId === 'ce-place-1');

    // Cache: a fetch writes it; a provider-empty day can still
    // serve from it — gated at serve time, like any fetch.
    const store = ceMemStore();
    const fetched = await ceDiscover([ceRaw()], { cache: store });
    check('a successful fetch populates the hours cache', fetched.length === 1 && currentEvents.loadHoursCache(store).has('ce-place-1'));
    const fromCache = await ceDiscover([], { provider: ceProvider([]), cache: store });
    check('a provider-empty discovery falls back to fresh cached records, provenance intact',
      fromCache.length === 1 && fromCache[0].hoursFetchedAt === CE_NOW - 60_000, JSON.stringify(fromCache.map(c => c.placeId)));
    const staleStore = ceMemStore();
    staleStore.write(JSON.stringify({ v: 1, entries: { 'ce-place-1': ceRaw({ hours: ceHours({ fetchedAt: CE_NOW - 8 * CE_DAY_MS }) }) } }));
    const staleCache = await ceDiscover([], { provider: ceProvider([]), cache: staleStore });
    check('a stale cached record is exactly as ineligible as a stale fetch', staleCache.length === 0);
  }

  suite('CE-5 tour wiring: the serve cycle refreshes the pool, diagnostics + telemetry report it, and the cadence gate holds');
  {
    const ceFixture = (over = {}) => ({
      placeId: 'ce-tour-1', name: 'Ce Tour Tacos', lat: 32.853, lng: -117.18, kind: 'eat',
      types: ['restaurant'], rating: 4.5, userRatings: 100, address: null, editorial: null,
      distanceM: 50, anchorKind: 'position', openNow: true, closesAtMs: null, opensAtMs: null,
      hoursFetchedAt: CE_NOW, hasShelfStory: false, score: 40, detourMinutes: null, event: null, ...over,
    });
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      eventCandidates: [ceFixture(), ceFixture({ placeId: 'ce-tour-2', name: 'Ce Tour Bar', openNow: false })],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    await world.clock.advance(40_000);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(10_000);
    check('a serve cycle asks the layer for candidates', world.eventCandidateCalls.length >= 1, `calls=${world.eventCandidateCalls.length}`);
    check('the ask is anchored on the driver, with the shelf key set injected',
      world.eventCandidateCalls[0].anchors[0].kind === 'position' && world.eventCandidateCalls[0].opts.shelfKeys instanceof Set);
    check('the pool holds what the layer returned', tour.currentEventCandidates().length === 2);
    check('diagnostics report the pool size', tour.view().diagnostics.eventCandidates === 2, `${tour.view().diagnostics.eventCandidates}`);
    const poolEvents = world.eventsOf('current_events_pool');
    check('current_events_pool telemetry files the count + open-now count',
      poolEvents.length >= 1 && poolEvents[0].payload.count === 2 && poolEvents[0].payload.open_now === 1,
      JSON.stringify(poolEvents.map(e => e.payload)));
    const callsBefore = world.eventCandidateCalls.length;
    tour.onPosition({ lat: UTC.lat + 0.006, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(10_000);
    check('a second cycle inside the ground cell + window does not re-ask', world.eventCandidateCalls.length === callsBefore,
      `calls=${world.eventCandidateCalls.length} before=${callsBefore}`);

    resetLocalStorage();
    const plain = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
    });
    const plainAudio = new FakeAudio(plain.clock, okPolicy());
    const plainTour = await startAt(plain, plainAudio, UTC);
    await plain.clock.advance(40_000);
    plainTour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await plain.clock.advance(10_000);
    check('the default world still asks — and the pool simply stays empty',
      plain.eventCandidateCalls.length >= 1 && plainTour.currentEventCandidates().length === 0 &&
      plainTour.view().diagnostics.eventCandidates === 0);
  }

  suite('CE-6 shipped defaults: the standard is the proposed standard, the feed is absent, kinds classify');
  {
    check('the standard is exactly the proposed floor (7 d hours / 48 h events / known-hours required / source-only open-now)',
      freshness.FRESHNESS_STANDARD.hoursMaxCacheAgeMs === 7 * CE_DAY_MS &&
      freshness.FRESHNESS_STANDARD.eventMaxSourceAgeMs === 48 * 60 * 60 * 1000 &&
      freshness.FRESHNESS_STANDARD.requireKnownHours === true &&
      freshness.FRESHNESS_STANDARD.openNowFromSourceOnly === true,
      JSON.stringify(freshness.FRESHNESS_STANDARD));
    check('kind classification: restaurant → eat, bar → drink, coffee shop → drink, museum → do, gas station → none',
      currentEvents.kindForTypes(['mexican_restaurant']) === 'eat' &&
      currentEvents.kindForTypes(['bar']) === 'drink' &&
      currentEvents.kindForTypes(['coffee_shop']) === 'drink' &&
      currentEvents.kindForTypes(['museum']) === 'do' &&
      currentEvents.kindForTypes(['gas_station']) === null);
    check('an alcohol type wins the kind over food (a bar-restaurant is a drink candidate)',
      currentEvents.kindForTypes(['restaurant', 'bar']) === 'drink');
  }

  // CE-7 (Nov 17, 2026, v16.2 audit fix): the key walk. The
  // layer's Places calls walk every configured key — a 403
  // restriction block (or any failure) moves to the next key,
  // a key that answers is definitive, and a no-answer walk
  // earns one retry pass after the maps backoff — the
  // route-mode discipline. Before the fix the provider took
  // a single key and returned [] on its first error, so a
  // restriction-blocked first key silently emptied the pool.
  // The spend pins: the whole walk for one anchor is ONE
  // metered ask — key attempts are not separate dispatches.
  suite('CE-7 the key walk: a blocked key moves to the next, an answering key is definitive, one retry pass, one charge per ask');
  {
    const ce7Wire = {
      id: 'ce7-place', displayName: { text: 'Ce7 Walk Tacos' },
      location: { latitude: 32.853, longitude: -117.18 },
      rating: 4.5, userRatingCount: 100, types: ['restaurant'],
      formattedAddress: '1 Walk Way', businessStatus: 'OPERATIONAL',
      utcOffsetMinutes: -480,
      regularOpeningHours: { periods: ceDaily(9, 21) },
    };
    const ce7Res = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    const ce7Fetch = behavior => {
      const calls = [];
      const fn = async (url, init) => {
        const key = init.headers['X-Goog-Api-Key'];
        calls.push(key);
        return behavior(key, calls.filter(k => k === key).length);
      };
      fn.calls = calls;
      return fn;
    };
    const noSleep = async () => {};

    const walk1 = ce7Fetch(key => (key === 'key-blocked' ? ce7Res(403, { error: { status: 'PERMISSION_DENIED' } }) : ce7Res(200, { places: [ce7Wire] })));
    const walked = await currentEvents.fetchPlacesWithKeyWalk(CE_ANCHOR, 1200, ['key-blocked', 'key-open', 'key-third'], walk1, { sleep: noSleep });
    check('a 403 on the first key moves to the next key, whose answer serves the call',
      walked.length === 1 && walked[0].name === 'Ce7 Walk Tacos', JSON.stringify(walked.map(p => p.placeId)));
    check('the walk stops at the answering key (the third key is never tried)',
      JSON.stringify(walk1.calls) === JSON.stringify(['key-blocked', 'key-open']), JSON.stringify(walk1.calls));

    const walk2 = ce7Fetch(() => ce7Res(200, { places: [] }));
    const empty = await currentEvents.fetchPlacesWithKeyWalk(CE_ANCHOR, 1200, ['key-a', 'key-b'], walk2, { sleep: noSleep });
    check('a key that answers with zero places is definitive — no further keys, no retry pass',
      empty.length === 0 && walk2.calls.length === 1, JSON.stringify(walk2.calls));

    const sleeps = [];
    const walk3 = ce7Fetch((key, nth) => {
      if (key === 'key-open') return nth >= 2 ? ce7Res(200, { places: [ce7Wire] }) : ce7Res(500);
      if (key === 'key-blocked') return ce7Res(403);
      throw new Error('transport down');
    });
    const retried = await currentEvents.fetchPlacesWithKeyWalk(CE_ANCHOR, 1200, ['key-blocked', 'key-open', 'key-throws'], walk3, {
      sleep: async ms => { sleeps.push(ms); },
    });
    check('when no key answers, one retry pass after the 1.2 s maps backoff finds the recovered key',
      retried.length === 1 && JSON.stringify(sleeps) === JSON.stringify([1200]) && walk3.calls.length === 5,
      `places=${retried.length} sleeps=${JSON.stringify(sleeps)} calls=${walk3.calls.length}`);

    const walk4 = ce7Fetch(() => ce7Res(403));
    const dead = await currentEvents.fetchPlacesWithKeyWalk(CE_ANCHOR, 1200, ['key-a', 'key-b'], walk4, { sleep: noSleep });
    check('every key failing both passes fails soft to empty — never an exception',
      dead.length === 0 && walk4.calls.length === 4, `calls=${walk4.calls.length}`);

    const walk5 = ce7Fetch(() => ce7Res(200, { places: [ce7Wire] }));
    const noKeys = await currentEvents.fetchPlacesWithKeyWalk(CE_ANCHOR, 1200, [], walk5, { sleep: noSleep });
    check('no configured keys never walks at all', noKeys.length === 0 && walk5.calls.length === 0);

    // The shipped provider through discovery, with the
    // bundle's env keys (fake-places → fake-maps →
    // fake-gemini): the first is restriction-blocked, the
    // second answers. Two HTTP attempts, ONE metered ask.
    const realFetch = globalThis.fetch;
    const envCalls = [];
    globalThis.fetch = async (url, init) => {
      const key = init.headers['X-Goog-Api-Key'];
      envCalls.push(key);
      if (key === 'fake-places') return ce7Res(403, { error: { status: 'PERMISSION_DENIED' } });
      if (key === 'fake-maps') return ce7Res(200, { places: [ce7Wire] });
      throw new Error('the walk should never reach the third key');
    };
    try {
      const spendStore = ceMemStore();
      const spendEvents = [];
      const pool = await currentEvents.discoverEventCandidates([CE_ANCHOR], {
        nowMs: CE_NOW, match: CE_NO_MATCH, constraints: CE_NO_CONSTRAINTS, cache: null,
        spendStore, onSpendEvent: (type, payload) => spendEvents.push({ type, payload }),
      });
      check('through discovery, the shipped provider walks past the blocked env key and the pool is NOT empty',
        pool.length === 1 && pool[0].placeId === 'ce7-place', JSON.stringify(pool.map(c => c.placeId)));
      check('the walk made exactly two HTTP attempts and stopped at the answering key',
        JSON.stringify(envCalls) === JSON.stringify(['fake-places', 'fake-maps']), JSON.stringify(envCalls));
      const asks = spendEvents.filter(e => e.type === 'live_spend_ask');
      check('the whole walk is ONE metered ask: one live_spend_ask, one $0.040 charge for the anchor',
        asks.length === 1 && liveSpend.monthSpend(spendStore, CE_NOW).microUsd === 40_000 &&
        liveSpend.monthSpend(spendStore, CE_NOW).asks === 1,
        JSON.stringify(spendEvents.map(e => e.type)));
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  // CE-8 (Nov 17, 2026, Slice 9 rider): facts.ts gets the
  // same key walk. Freeform discovery previously took the
  // FIRST configured key only and returned [] on its first
  // error — the identical silent-empty failure CE-7 pins for
  // the events layer, one module over. The discipline is the
  // same: every key in order, a failure moves to the next,
  // an answering key is definitive, one retry pass after the
  // 1.2 s maps backoff, fail-soft to empty.
  suite('CE-8 the facts key walk: freeform discovery walks every key, one retry pass, fail-soft');
  {
    const ce8Wire = {
      displayName: { text: 'Ce8 Walk Museum' },
      location: { latitude: 32.853, longitude: -117.18 },
      rating: 4.5, userRatingCount: 100, types: ['museum'],
      formattedAddress: '1 Walk Way',
    };
    const ce8Res = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    const ce8Fetch = behavior => {
      const calls = [];
      const fn = async (url, init) => {
        const key = init.headers['X-Goog-Api-Key'];
        calls.push(key);
        return behavior(key, calls.filter(k => k === key).length);
      };
      fn.calls = calls;
      return fn;
    };
    const noSleep = async () => {};

    const walk1 = ce8Fetch(key => (key === 'key-blocked' ? ce8Res(403, { error: { status: 'PERMISSION_DENIED' } }) : ce8Res(200, { places: [ce8Wire] })));
    const walked = await facts.searchNearbyWithKeyWalk(CE_ANCHOR, 1200, ['key-blocked', 'key-open', 'key-third'], walk1, { sleep: noSleep });
    check('a 403 on the first key moves to the next key, whose answer serves discovery',
      walked.length === 1 && walked[0].name === 'Ce8 Walk Museum' && walked[0].source === 'places',
      JSON.stringify(walked.map(c => c.name)));
    check('the walk stops at the answering key (the third key is never tried)',
      JSON.stringify(walk1.calls) === JSON.stringify(['key-blocked', 'key-open']), JSON.stringify(walk1.calls));

    const walk2 = ce8Fetch(() => ce8Res(200, { places: [] }));
    const empty = await facts.searchNearbyWithKeyWalk(CE_ANCHOR, 1200, ['key-a', 'key-b'], walk2, { sleep: noSleep });
    check('a key that answers with zero places is definitive — no further keys, no retry pass',
      empty.length === 0 && walk2.calls.length === 1, JSON.stringify(walk2.calls));

    const sleeps = [];
    const walk3 = ce8Fetch((key, nth) => {
      if (key === 'key-open') return nth >= 2 ? ce8Res(200, { places: [ce8Wire] }) : ce8Res(500);
      if (key === 'key-blocked') return ce8Res(403);
      throw new Error('transport down');
    });
    const retried = await facts.searchNearbyWithKeyWalk(CE_ANCHOR, 1200, ['key-blocked', 'key-open', 'key-throws'], walk3, {
      sleep: async ms => { sleeps.push(ms); },
    });
    check('when no key answers, one retry pass after the 1.2 s maps backoff finds the recovered key',
      retried.length === 1 && JSON.stringify(sleeps) === JSON.stringify([1200]) && walk3.calls.length === 5,
      `places=${retried.length} sleeps=${JSON.stringify(sleeps)} calls=${walk3.calls.length}`);

    const walk4 = ce8Fetch(() => ce8Res(403));
    const dead = await facts.searchNearbyWithKeyWalk(CE_ANCHOR, 1200, ['key-a', 'key-b'], walk4, { sleep: noSleep });
    check('every key failing both passes fails soft to empty — never an exception',
      dead.length === 0 && walk4.calls.length === 4, `calls=${walk4.calls.length}`);

    const walk5 = ce8Fetch(() => ce8Res(200, { places: [ce8Wire] }));
    const noKeys = await facts.searchNearbyWithKeyWalk(CE_ANCHOR, 1200, [], walk5, { sleep: noSleep });
    check('no configured keys never walks at all', noKeys.length === 0 && walk5.calls.length === 0);

    // The shipped provider through discovery, with the
    // bundle's env keys (fake-places → fake-maps →
    // fake-gemini): the first is restriction-blocked, the
    // second answers, and the place reaches the merged pool.
    const realFetch = globalThis.fetch;
    const envCalls = [];
    globalThis.fetch = async (url, init) => {
      const key = init.headers['X-Goog-Api-Key'];
      envCalls.push(key);
      if (key === 'fake-places') return ce8Res(403, { error: { status: 'PERMISSION_DENIED' } });
      if (key === 'fake-maps') return ce8Res(200, { places: [ce8Wire] });
      throw new Error('the walk should never reach the third key');
    };
    try {
      const pool = await facts.discoverCandidates(CE_ANCHOR, 1200);
      check('through discovery, the shipped provider walks past the blocked env key and the place joins the pool',
        pool.some(c => c.source === 'places' && c.name === 'Ce8 Walk Museum'),
        JSON.stringify(pool.map(c => `${c.source}:${c.name}`)));
      check('the walk made exactly two HTTP attempts and stopped at the answering key',
        JSON.stringify(envCalls) === JSON.stringify(['fake-places', 'fake-maps']), JSON.stringify(envCalls));
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  // CE-9 (Nov 18, 2026, events feed v1): the iCal provider
  // behind the Slice 2 seam. Erik's ruling: FREE published
  // calendar feeds only, no signup, no key of his. Fixtures
  // below are RECORDED shapes from the two verified feeds
  // (Balboa Park / The Events Calendar; UC San Diego /
  // Localist), trimmed — zero live calls. The pins: TZID and
  // DATE times land on the right instants; RRULE expands with
  // EXDATE + RECURRENCE-ID honored; coordinates come from GEO
  // or the governed geocode cache, never a guess; a snapshot's
  // fetch instant is the source date, so a dead feed's events
  // retire through the 48 h gate exactly as designed.
  suite('CE-9 the iCal events feed: published feeds parse, recur, geocode under the sub-cap, and age out through the gate');
  {
    const ce9Feed = (id, sourceName) => ({
      id, sourceName, url: `https://example.test/${id}.ics`,
      defaultZone: 'America/Los_Angeles', refreshMs: 3 * 60 * 60 * 1000, coverage: 'ce9 fixture',
    });
    const BALBOA_FEED = ce9Feed('ce9-balboa', 'Balboa Park');
    const UCSD_FEED = ce9Feed('ce9-ucsd', 'UC San Diego Events Calendar');
    // Recorded shape: The Events Calendar feed (TZID times,
    // escaped commas, full street addresses, all-day spans).
    const BALBOA_ICS = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Balboa Park - ECPv6.18.4//NONSGML v1.0//EN',
      'BEGIN:VEVENT',
      'DTSTART;TZID=America/Los_Angeles:20261121T193000',
      'DTEND;TZID=America/Los_Angeles:20261121T213000',
      'DTSTAMP:20261026T125650Z',
      'UID:ce9-concert@test',
      'SUMMARY:Camarada Chamber ',
      ' Music Mingle',
      'LOCATION:Mingei International Museum\\, 1439 El Prado\\, San Diego\\, CA\\, 92102\\, United States',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;TZID=America/Los_Angeles:20261122T193000',
      'DTEND;TZID=America/Los_Angeles:20261122T213000',
      'DTSTAMP:20261026T125650Z',
      'UID:ce9-concert-2@test',
      'SUMMARY:Camarada Second Night',
      'LOCATION:Mingei International Museum\\, 1439 El Prado\\, San Diego\\, CA\\, 92102\\, United States',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;TZID=America/Los_Angeles:20261119T140000',
      'DTEND;TZID=America/Los_Angeles:20261119T150000',
      'DTSTAMP:20261101T000000Z',
      'UID:ce9-organ@test',
      'SUMMARY:Spreckels Organ Pavilion Tour',
      'LOCATION:Spreckels Organ Pavilion\\, Balboa Park\\, San Diego\\, CA',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20250106',
      'DTEND;VALUE=DATE:20261120',
      'DTSTAMP:20260527T133154Z',
      'UID:ce9-exhibit@test',
      'SUMMARY:Wild San Diego',
      'LOCATION:San Diego Natural History Museum (The Nat)\\, 1788 El Prado\\, Balboa Park\\, San Diego\\, CA\\, 92101\\, United States',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    // Recorded shape: Localist feed (UTC times, GEO, DATE).
    const UCSD_ICS = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:icalendar-ruby',
      'BEGIN:VEVENT',
      'DTSTAMP:20261118T181459Z',
      'UID:ce9-lecture@test',
      'DTSTART:20261119T033000Z',
      'DTEND:20261119T053000Z',
      'GEO:32.881125;-117.237593',
      'LOCATION:Geisel Library\\, Service Hub',
      'SUMMARY:Ce9 Evening Lecture',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTAMP:20261118T181459Z',
      'UID:ce9-weekly@test',
      'DTSTART:20261107T173000Z',
      'DTEND:20261107T183000Z',
      'RRULE:FREQ=WEEKLY;COUNT=6',
      'EXDATE:20261121T173000Z',
      'GEO:32.879;-117.236',
      'LOCATION:Student Center B',
      'SUMMARY:Ce9 Weekly Meetup',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTAMP:20261118T181459Z',
      'UID:ce9-weekly@test',
      'RECURRENCE-ID:20261128T173000Z',
      'DTSTART:20261128T183000Z',
      'DTEND:20261128T193000Z',
      'GEO:32.879;-117.236',
      'LOCATION:Student Center B',
      'SUMMARY:Ce9 Weekly Meetup (Moved)',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTAMP:20261118T181459Z',
      'UID:ce9-daily@test',
      'DTSTART:20261118T200000Z',
      'DTEND:20261118T210000Z',
      'RRULE:FREQ=DAILY;COUNT=3',
      'GEO:32.879;-117.236',
      'LOCATION:Price Center',
      'SUMMARY:Ce9 Daily Stand',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const MINGEI_ADDR = 'Mingei International Museum, 1439 El Prado, San Diego, CA, 92102, United States';
    const ORGAN_ADDR = 'Spreckels Organ Pavilion, Balboa Park, San Diego, CA';
    const ce9Geocoder = table => {
      const cache = new Map();
      const calls = [];
      return {
        calls,
        lookup: q => cache.get(q) ?? null,
        resolve: async q => {
          calls.push(q);
          const hit = table[q] ?? null;
          if (hit) cache.set(q, hit);
          return hit;
        },
      };
    };
    const ce9Fetch = table => {
      const calls = [];
      const fn = async url => {
        calls.push(url);
        const text = table[url];
        if (text === undefined) throw new Error('feed down');
        return text;
      };
      fn.calls = calls;
      return fn;
    };
    const BALBOA_ANCHOR = { lat: 32.7341, lng: -117.1486, kind: 'position' };
    const UCSD_ANCHOR = { lat: 32.881, lng: -117.2376, kind: 'position' };

    // --- the Balboa shape: TZID, folding, escapes, geocoded venues
    const balboaGeo = ce9Geocoder({
      [MINGEI_ADDR]: { lat: 32.7313, lng: -117.1488 },
      [ORGAN_ADDR]: { lat: 32.7296, lng: -117.1478 },
    });
    const balboaFetch = ce9Fetch({ [BALBOA_FEED.url]: BALBOA_ICS });
    const balboaProvider = eventsFeed.createICalEventsFeed({
      feeds: [BALBOA_FEED], fetchText: balboaFetch, snapshotStore: ceMemStore(), geocoder: balboaGeo,
    });
    const balboaEvents = await balboaProvider.fetchEvents(BALBOA_ANCHOR, 1200, CE_NOW);
    check('the Balboa feed yields its three upcoming timed events (the long-running exhibition started in the past)',
      balboaEvents.length === 3, JSON.stringify(balboaEvents.map(e => e.title)));
    const concert = balboaEvents.find(e => e.title.startsWith('Camarada Chamber'));
    check('a folded SUMMARY unfolds into one title', concert?.title === 'Camarada Chamber Music Mingle', concert?.title);
    check('a TZID start lands on the right instant (Nov 21 19:30 PST = Nov 22 03:30 UTC)',
      concert?.startsAtMs === Date.UTC(2026, 10, 22, 3, 30, 0), `${concert?.startsAtMs}`);
    check("the event's source date is the snapshot's fetch instant, not its months-old DTSTAMP",
      concert?.sourceAtMs === CE_NOW, `${concert?.sourceAtMs}`);
    check('the venue name leads the LOCATION; the address survives unescaped',
      concert?.venueName === 'Mingei International Museum' && concert?.address === MINGEI_ADDR,
      JSON.stringify({ v: concert?.venueName, a: concert?.address }));
    const servedBalboa = await currentEvents.discoverFeedEvents([BALBOA_ANCHOR], { nowMs: CE_NOW, eventsFeed: balboaProvider });
    check('through the gate, all three events are eligible (future starts, fresh snapshot)',
      servedBalboa.length === 3, JSON.stringify(servedBalboa.map(e => e.title)));
    check('two events at one venue cost ONE geocode; a second fetch within the snapshot window costs none',
      balboaGeo.calls.filter(q => q === MINGEI_ADDR).length === 1 && balboaFetch.calls.length === 1,
      `geocodes=${JSON.stringify(balboaGeo.calls)} fetches=${balboaFetch.calls.length}`);
    const farEvents = await balboaProvider.fetchEvents(UCSD_ANCHOR, 1200, CE_NOW);
    check('the same events are honestly absent 15 km away at a 1.2 km radius', farEvents.length === 0);

    // --- parser pins: DATE landings and monthly ordinal expansion
    const janWindow = eventsFeed.parseFeedOccurrences(BALBOA_ICS, BALBOA_FEED, Date.UTC(2025, 0, 1), Date.UTC(2025, 1, 1));
    const exhibit = janWindow.find(o => o.title === 'Wild San Diego');
    check('an all-day DATE start lands at local midnight (Jan 6 2025 00:00 PST = 08:00 UTC)',
      exhibit?.startsAtMs === Date.UTC(2025, 0, 6, 8, 0, 0), `${exhibit?.startsAtMs}`);
    const MONTHLY_ICS = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT',
      'UID:ce9-monthly@test',
      'DTSTART;TZID=America/Los_Angeles:20261114T093000',
      'RRULE:FREQ=MONTHLY;BYDAY=2SA;COUNT=3',
      'GEO:32.9;-117.2',
      'LOCATION:Visitor Center',
      'SUMMARY:Ce9 Second Saturday Walk',
      'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const monthly = eventsFeed.parseFeedOccurrences(MONTHLY_ICS, BALBOA_FEED, CE_NOW - 30 * CE_DAY_MS, CE_NOW + 90 * CE_DAY_MS);
    check('a monthly BYDAY=2SA rule expands to the 2nd Saturdays, wall-clock stable across months',
      JSON.stringify(monthly.map(o => o.startsAtMs)) ===
        JSON.stringify([Date.UTC(2026, 10, 14, 17, 30), Date.UTC(2026, 11, 12, 17, 30), Date.UTC(2027, 0, 9, 17, 30)]),
      JSON.stringify(monthly.map(o => o.startsAtMs)));

    // --- the UCSD shape: GEO in-feed, recurrence discipline
    const ucsdGeo = ce9Geocoder({});
    const ucsdProvider = eventsFeed.createICalEventsFeed({
      feeds: [UCSD_FEED], fetchText: ce9Fetch({ [UCSD_FEED.url]: UCSD_ICS }), snapshotStore: ceMemStore(), geocoder: ucsdGeo,
    });
    const ucsdEvents = await ucsdProvider.fetchEvents(UCSD_ANCHOR, 1200, CE_NOW);
    const lecture = ucsdEvents.find(e => e.title === 'Ce9 Evening Lecture');
    check('a GEO-carrying event serves with the feed’s own coordinates and no geocode is consulted',
      lecture?.lat === 32.881125 && lecture?.lng === -117.237593 && ucsdGeo.calls.length === 0,
      JSON.stringify({ lat: lecture?.lat, calls: ucsdGeo.calls.length }));
    const meetups = ucsdEvents.filter(e => e.title.startsWith('Ce9 Weekly Meetup'));
    check('the weekly series contributes exactly one in-window occurrence: the EXDATE is gone, the override moved',
      meetups.length === 1 && meetups[0].title === 'Ce9 Weekly Meetup (Moved)' && meetups[0].startsAtMs === Date.UTC(2026, 10, 28, 18, 30, 0),
      JSON.stringify(meetups.map(e => `${e.title}@${e.startsAtMs}`)));
    const dailies = ucsdEvents.filter(e => e.title === 'Ce9 Daily Stand');
    check('a daily COUNT=3 rule yields exactly three occurrences',
      dailies.length === 3 && dailies[0].startsAtMs === Date.UTC(2026, 10, 18, 20, 0, 0) && dailies[2].startsAtMs === Date.UTC(2026, 10, 20, 20, 0, 0),
      JSON.stringify(dailies.map(e => e.startsAtMs)));

    // --- cross-feed dedupe: the same listing in two feeds is one event
    const DUP_ICS = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT',
      'UID:ce9-dup@other',
      'DTSTART:20261122T033000Z',
      'GEO:32.7313;-117.1488',
      'LOCATION:Mingei International Museum',
      'SUMMARY:Camarada Chamber Music Mingle',
      'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const DUP_FEED = ce9Feed('ce9-dup', 'Ce9 Mirror');
    const dupProvider = eventsFeed.createICalEventsFeed({
      feeds: [BALBOA_FEED, DUP_FEED],
      fetchText: ce9Fetch({ [BALBOA_FEED.url]: BALBOA_ICS, [DUP_FEED.url]: DUP_ICS }),
      snapshotStore: ceMemStore(), geocoder: balboaGeo,
    });
    const dupEvents = await dupProvider.fetchEvents(BALBOA_ANCHOR, 1200, CE_NOW);
    check('the same title + start + place arriving from two feeds dedupes to one event',
      dupEvents.filter(e => e.title === 'Camarada Chamber Music Mingle').length === 1,
      JSON.stringify(dupEvents.map(e => e.title)));

    // --- stale-while-error: a dead feed ages out through the 48 h gate
    const GALA_FEED = ce9Feed('ce9-gala', 'Ce9 Gala Feed');
    const GALA_ICS = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT',
      'UID:ce9-gala@test',
      'DTSTART:20261121T190000Z',
      'GEO:32.7341;-117.1486',
      'LOCATION:Ce9 Hall',
      'SUMMARY:Ce9 Future Gala',
      'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const galaStore = ceMemStore();
    const galaLive = eventsFeed.createICalEventsFeed({
      feeds: [GALA_FEED], fetchText: ce9Fetch({ [GALA_FEED.url]: GALA_ICS }), snapshotStore: galaStore, geocoder: null,
    });
    await galaLive.fetchEvents(BALBOA_ANCHOR, 1200, CE_NOW);
    const galaDead = eventsFeed.createICalEventsFeed({
      feeds: [GALA_FEED], fetchText: ce9Fetch({}), snapshotStore: galaStore, geocoder: null,
    });
    const at47 = await currentEvents.discoverFeedEvents([BALBOA_ANCHOR], { nowMs: CE_NOW + 47 * 60 * 60 * 1000, eventsFeed: galaDead });
    check('a feed down for 47 h still serves its last snapshot — the source is inside the 48 h window',
      at47.length === 1 && at47[0].title === 'Ce9 Future Gala', JSON.stringify(at47.map(e => e.title)));
    const at49 = await currentEvents.discoverFeedEvents([BALBOA_ANCHOR], { nowMs: CE_NOW + 49 * 60 * 60 * 1000, eventsFeed: galaDead });
    check('at 49 h the gate retires the dead feed’s events — staleness cannot be laundered',
      at49.length === 0, JSON.stringify(at49.map(e => e.title)));

    // --- fail-soft: garbage and dead feeds are empty answers, never throws
    const garbageProvider = eventsFeed.createICalEventsFeed({
      feeds: [GALA_FEED], fetchText: async () => 'this is not a calendar', snapshotStore: ceMemStore(), geocoder: null,
    });
    check('a malformed feed body yields no events and no throw',
      (await garbageProvider.fetchEvents(BALBOA_ANCHOR, 1200, CE_NOW)).length === 0);
    const deadProvider = eventsFeed.createICalEventsFeed({
      feeds: [GALA_FEED], fetchText: ce9Fetch({}), snapshotStore: ceMemStore(), geocoder: null,
    });
    check('a feed that never answers, with no snapshot, yields no events and no throw',
      (await deadProvider.fetchEvents(BALBOA_ANCHOR, 1200, CE_NOW)).length === 0);

    // --- the shipped geocoder: governed, cached, capped
    const geoSpendStore = ceMemStore();
    const geoCacheStore = ceMemStore();
    let geoHttpCalls = 0;
    const placesGeocoder = eventsFeed.createPlacesFeedGeocoder({
      apiKeys: ['ce9-key'],
      fetchJson: async () => {
        geoHttpCalls += 1;
        return { places: [{ location: { latitude: 32.7313, longitude: -117.1488 } }] };
      },
      spendStore: geoSpendStore, store: geoCacheStore, sleep: async () => {},
    });
    const resolved = await placesGeocoder.resolve(MINGEI_ADDR);
    check('the Places geocoder resolves a venue address to coordinates',
      resolved?.lat === 32.7313 && resolved?.lng === -117.1488, JSON.stringify(resolved));
    check('one resolution charges exactly one governed ask against the sub-cap ledger',
      liveSpend.monthSpend(geoSpendStore, Date.now()).asks === 1 && geoHttpCalls === 1,
      JSON.stringify(liveSpend.monthSpend(geoSpendStore, Date.now())));
    const resolvedAgain = await placesGeocoder.resolve(MINGEI_ADDR);
    check('the same venue again is served from the on-device cache — no ask, no HTTP',
      resolvedAgain?.lat === 32.7313 && liveSpend.monthSpend(geoSpendStore, Date.now()).asks === 1 && geoHttpCalls === 1);
    const cappedSpendStore = ceMemStore();
    cappedSpendStore.write(JSON.stringify({
      v: 1,
      months: { [liveSpend.spendMonthKey(Date.now())]: { microUsd: liveSpend.LIVE_SPEND_POLICY.monthlyCapMicroUsd, asks: 250 } },
    }));
    let cappedHttpCalls = 0;
    const cappedGeocoder = eventsFeed.createPlacesFeedGeocoder({
      apiKeys: ['ce9-key'],
      fetchJson: async () => { cappedHttpCalls += 1; return { places: [{ location: { latitude: 1, longitude: 1 } }] }; },
      spendStore: cappedSpendStore, store: ceMemStore(), sleep: async () => {},
    });
    check('at the sub-cap the geocoder refuses before dispatch — no HTTP, no coordinates, no throw',
      (await cappedGeocoder.resolve('1 Nowhere Lane, San Diego, CA')) === null && cappedHttpCalls === 0);

    // --- the shipped config is exactly the verified survey set
    check('the shipped feed config is the two verified sources (Balboa Park + UC San Diego), San Diego-zoned',
      EVENT_FEEDS.length === 2 &&
        EVENT_FEEDS.some(f => f.url === 'https://balboapark.org/events/?ical=1') &&
        EVENT_FEEDS.some(f => f.url === 'https://calendar.ucsd.edu/calendar.ics') &&
        EVENT_FEEDS.every(f => f.defaultZone === 'America/Los_Angeles'),
      JSON.stringify(EVENT_FEEDS.map(f => f.id)));
  }

  // CE-10 (Nov 18, 2026, the integration): the opt-in is wired
  // into discovery. discoverEventCandidates consumes
  // opts.eventsFeed — gated feed events join the Slice 2 pool
  // as candidates carrying their DatedEvent — and the
  // production call sites pass icalEventsFeed. The fences
  // pinned here: the assessEvent gate judges every event
  // (stale source, past start, and unplaced events never
  // join); the default (no opt-in) stays places-only; and the
  // suggestion composer can never speak a feed candidate —
  // its pick must be verifiably open now, and an event
  // carries no hours claim (openNow stays null).
  suite('CE-10 the pool opt-in: gated feed events join discovery as candidates; the default stays places-only; the composer never speaks one');
  {
    const ce10Event = (over = {}) => ({
      title: 'Ce10 Gallery Night',
      startsAtMs: CE_NOW + 3 * 60 * 60 * 1000,
      sourceAtMs: CE_NOW - 60 * 60 * 1000,
      sourceName: 'Ce10 Feed',
      venueName: 'Ce10 Gallery',
      address: '2 Test Way',
      lat: 32.853,
      lng: -117.18,
      ...over,
    });
    const ce10Feed = {
      fetchEvents: async () => [
        ce10Event(),
        ce10Event({ title: 'Ce10 Stale Source', sourceAtMs: CE_NOW - 49 * 60 * 60 * 1000 }),
        ce10Event({ title: 'Ce10 Already Started', startsAtMs: CE_NOW - 60 * 60 * 1000 }),
        ce10Event({ title: 'Ce10 Unplaced', lat: null, lng: null }),
      ],
    };
    const ce10Discover = (anchors, over = {}) =>
      currentEvents.discoverEventCandidates(anchors, {
        nowMs: CE_NOW, provider: ceProvider([ceRaw()]), match: CE_NO_MATCH,
        constraints: CE_NO_CONSTRAINTS, cache: null, ...over,
      });

    const pool = await ce10Discover([CE_ANCHOR], { eventsFeed: ce10Feed });
    const evCandidates = pool.filter(c => c.event !== null);
    check('an opted-in discovery pools places and gated feed events side by side',
      pool.length === 2 && evCandidates.length === 1,
      JSON.stringify(pool.map(c => c.name)));
    check('the feed candidate carries its event, is a do-kind, and claims no open-now',
      evCandidates[0]?.event?.title === 'Ce10 Gallery Night' && evCandidates[0]?.kind === 'do' &&
        evCandidates[0]?.openNow === null,
      JSON.stringify(evCandidates[0]));
    check('the gate judged the rest away: stale source, past start, and unplaced events never join',
      !pool.some(c => c.name.includes('Stale') || c.name.includes('Started') || c.name.includes('Unplaced')));

    const twoAnchors = await ce10Discover(
      [CE_ANCHOR, { lat: 32.854, lng: -117.18, kind: 'route' }],
      { eventsFeed: ce10Feed },
    );
    check('the same event from two anchors joins once, judged from its nearest',
      twoAnchors.filter(c => c.event !== null).length === 1,
      JSON.stringify(twoAnchors.map(c => c.name)));

    const noOptIn = await ce10Discover([CE_ANCHOR]);
    check('without the opt-in the pool stays places-only (the default is unchanged)',
      noOptIn.length === 1 && noOptIn.every(c => c.event === null),
      JSON.stringify(noOptIn.map(c => c.name)));

    const answer = suggestions.composeSuggestion(evCandidates, {
      intent: 'any', nowMs: CE_NOW, match: CE_NO_MATCH, constraints: CE_NO_CONSTRAINTS,
    });
    check('the composer answers none over a pool of only feed candidates — no speech path opens',
      answer.kind === 'none', JSON.stringify(answer));
  }

  // ---------------------------------------------------------------
  // PC suites (Nov 16, 2026): profile in the composer, v16.2
  // Slice 3. The stored taste profile (declared + inferred
  // story-topic affinities, profile.ts) becomes a SOFT ranking
  // signal: freeform discovery gains a capped score boost
  // (facts.applyProfileBoost), the route composer's bucket
  // chain and climax tie-break gain a rank term seated under
  // tone (profileRank.ts owns the doctrine). The fences pinned
  // here: selection-only; parity with no / empty / paused
  // profile; inferred strictly weaker than declared; no
  // crossing of a class boundary (the structural score steps
  // in freeform, the house class and this drive's tone steer
  // in route); declared constraints never leak into the
  // signal. PC-1/PC-2 follow the PN-1 direct-function pattern,
  // PC-5/PC-7 the PN-2 contested-seat pattern.
  const pcCandidate = (name, score, over = {}) => ({
    name, lat: 32.7157, lng: -117.1611, source: 'major', types: [],
    rating: null, userRatings: null, address: null, tier1: false, partnerId: null, score,
    registry: null, distanceM: 300, ...over,
  });
  const pcDeclared = topic => [{ topic, weight: 1, source: 'declared' }];
  const pcInferred = (topic, weight) => [{ topic, weight, source: 'inferred' }];

  suite('PC-1 profile boost (freeform): declared topics add the capped boost, inferred add proportionally less, empty input is a no-op');
  {
    check('candidate topics resolve from the shelf tags (Balboa Stadium carries Sport; Allied Gardens carries San Diego River)',
      facts.candidateTopics(pcCandidate('Balboa Stadium', 0)).includes('Sport') &&
      facts.candidateTopics(pcCandidate('Allied Gardens', 0)).includes('San Diego River'),
      JSON.stringify(facts.candidateTopics(pcCandidate('Balboa Stadium', 0))));

    const park = pcCandidate('Balboa Park', 50);
    const stadium = pcCandidate('Balboa Stadium', 50);
    const gardens = pcCandidate('Allied Gardens', 50);
    facts.applyProfileBoost([park, stadium, gardens], pcDeclared('Sport'));
    check('a declared affinity adds exactly the cap (8) to a matching candidate',
      stadium.score === 58, `score=${stadium.score}`);
    check('non-matching candidates are untouched', park.score === 50 && gardens.score === 50,
      `${park.score}/${gardens.score}`);

    const stadiumInf = pcCandidate('Balboa Stadium', 50);
    facts.applyProfileBoost([stadiumInf], pcInferred('Sport', 0.5));
    check('an inferred affinity at 0.5 adds half the cap — strictly weaker than declared',
      stadiumInf.score === 54, `score=${stadiumInf.score}`);

    const untouched = pcCandidate('Balboa Stadium', 50);
    facts.applyProfileBoost([untouched], []);
    check('an empty topic list is an exact no-op', untouched.score === 50);
  }

  suite('PC-2 profile boost (freeform order): near-ties swap within reach of the cap, structural steps never do');
  {
    const order = list => [...list].sort((a, b) => b.score - a.score).map(c => c.name);

    const a1 = pcCandidate('Balboa Park', 55);
    const b1 = pcCandidate('Balboa Stadium', 50);
    facts.applyProfileBoost([a1, b1], pcDeclared('Sport'));
    check('declared: a 5-point deficit flips (50 + 8 > 55)',
      JSON.stringify(order([a1, b1])) === JSON.stringify(['Balboa Stadium', 'Balboa Park']),
      JSON.stringify(order([a1, b1])));

    const a2 = pcCandidate('Balboa Park', 55);
    const b2 = pcCandidate('Balboa Stadium', 50);
    facts.applyProfileBoost([a2, b2], pcInferred('Sport', 0.5));
    check('inferred 0.5: the same deficit holds (50 + 4 < 55)',
      JSON.stringify(order([a2, b2])) === JSON.stringify(['Balboa Park', 'Balboa Stadium']),
      JSON.stringify(order([a2, b2])));

    const a3 = pcCandidate('Balboa Park', 70);
    const b3 = pcCandidate('Balboa Stadium', 50);
    facts.applyProfileBoost([a3, b3], pcDeclared('Sport'));
    check('a 20-point structural step (the house-importance graduation) is never bridged (50 + 8 < 70)',
      JSON.stringify(order([a3, b3])) === JSON.stringify(['Balboa Park', 'Balboa Stadium']),
      JSON.stringify(order([a3, b3])));
  }

  suite('PC-3 profile boost (freeform, shipped store): the default read path honors the profile — and its pause');
  {
    profile.wipeProfile();
    const fresh = pcCandidate('Balboa Stadium', 50);
    facts.applyProfileBoost([fresh]);
    check('no profile on the device: the default path is an exact no-op', fresh.score === 50);

    profile.setDeclaredTaste('storyTopics', ['Sport'], 'pc-sim');
    const declared = pcCandidate('Balboa Stadium', 50);
    facts.applyProfileBoost([declared]);
    check('a declared story-topic on the device feeds the default path (+8)',
      declared.score === 58, `score=${declared.score}`);

    profile.setPaused(true);
    const paused = pcCandidate('Balboa Stadium', 50);
    facts.applyProfileBoost([paused]);
    check('paused: the default path is an exact no-op again (pause means pause)', paused.score === 50);
    profile.wipeProfile();
  }

  suite('PC-4 profile rank seam: weights resolve strongest-topic, declared over inferred, none is neutral');
  {
    const empty = profileRank.profileWeightMap(undefined);
    check('no weights: every rank reads the neutral 1',
      profileRank.profileRankOf(['Sport'], empty) === 1 && profileRank.profileRankOf([], empty) === 1);
    const mixed = profileRank.profileWeightMap([
      { topic: 'Sport', weight: 1, source: 'declared' },
      { topic: 'Film', weight: 0.3, source: 'inferred' },
    ]);
    check('a declared match ranks 0; an inferred match lands strictly between; a miss reads 1',
      profileRank.profileRankOf(['Sport'], mixed) === 0 &&
      Math.abs(profileRank.profileRankOf(['Film'], mixed) - 0.7) < 1e-9 &&
      profileRank.profileRankOf(['Coast'], mixed) === 1);
    check('a multi-topic unit takes its strongest topic',
      profileRank.profileRankOf(['Coast', 'Film', 'Sport'], mixed) === 0);
    check('the score form is the cap times the weight, and the cap is 8',
      profileRank.profileScoreBoost(['Film'], mixed) === profileRank.PROFILE_FREEFORM_BOOST_MAX * 0.3 &&
      profileRank.PROFILE_FREEFORM_BOOST_MAX === 8);
  }

  // PC-5/PC-6 share the contested-seat fixture (the PN-2 shape):
  // two same-class, same-ground candidates, a one-story budget,
  // the bucket's rank order decides the seat.
  const PC_SITE = { lat: 32.7106, lng: -117.160751 };
  const pcUnit = (id, placeKey, placeName, topics, over = {}) => ({
    id, placeKey, placeName, angle: 'landmark_origin', lat: PC_SITE.lat, lng: PC_SITE.lng,
    durationSec: 150, topics, tone: 'warm', toneSecondary: null,
    audioPath: `library/${placeKey}/landmark_origin.wav`, storyText: 'x'.repeat(400), ...over,
  });
  const pcAlpha = () => pcUnit('alpha museum|landmark_origin', 'alpha museum', 'Alpha Museum', ['Film']);
  const pcMango = () => pcUnit('mango museum|landmark_origin', 'mango museum', 'Mango Museum', ['Sport']);
  const pcPath = [{ lat: 32.7050, lng: PC_SITE.lng }, { lat: 32.7160, lng: PC_SITE.lng }];
  const pcDest = { lat: 32.7160, lng: PC_SITE.lng };
  const pcInput = { destinationText: 'North End', arrivalTimeMs: null, tone: null, topics: [], audience: 'standard' };
  const pcSeat = (opts = {}, units = [pcAlpha(), pcMango()], inp = pcInput) =>
    composeRoutePlan(units, pcPath, pcDest, 'North End', inp, {
      nowMs: 0, heardKeys: new Set(), budgetSecOverride: 170, driveSec: null, ...opts,
    }).items.filter(i => i.kind === 'story').map(i => i.id);

  suite('PC-5 profile rank (route): the seat follows declared over inferred over none; tone and house class stay senior');
  {
    check('no profile opt: the baseline candidate takes the seat (parity)',
      JSON.stringify(pcSeat()) === JSON.stringify(['alpha museum|landmark_origin']),
      JSON.stringify(pcSeat()));
    check('explicitly empty weights: still the baseline (parity)',
      JSON.stringify(pcSeat({ profileTopics: [] })) === JSON.stringify(['alpha museum|landmark_origin']));
    check('a declared affinity takes the seat',
      JSON.stringify(pcSeat({ profileTopics: pcDeclared('Sport') })) === JSON.stringify(['mango museum|landmark_origin']),
      JSON.stringify(pcSeat({ profileTopics: pcDeclared('Sport') })));
    check('an inferred affinity takes the seat when nothing competes',
      JSON.stringify(pcSeat({ profileTopics: pcInferred('Sport', 0.4) })) === JSON.stringify(['mango museum|landmark_origin']));
    check('declared beats inferred head-to-head (Film declared vs Sport inferred 0.99)',
      JSON.stringify(pcSeat({ profileTopics: [...pcDeclared('Film'), ...pcInferred('Sport', 0.99)] })) === JSON.stringify(['alpha museum|landmark_origin']));
    check('and the mirror: Sport declared beats Film inferred 0.99',
      JSON.stringify(pcSeat({ profileTopics: [...pcInferred('Film', 0.99), ...pcDeclared('Sport')] })) === JSON.stringify(['mango museum|landmark_origin']));

    const mangoGrand = () => pcUnit('mango museum|landmark_origin', 'mango museum', 'Mango Museum', ['Sport'], { tone: 'grand' });
    check("this drive's tone steer stays senior to the stored profile (tone-matched alpha beats profile-matched mango)",
      JSON.stringify(pcSeat({ profileTopics: pcDeclared('Sport') }, [pcAlpha(), mangoGrand()], { ...pcInput, tone: 'warm' })) === JSON.stringify(['alpha museum|landmark_origin']),
      JSON.stringify(pcSeat({ profileTopics: pcDeclared('Sport') }, [pcAlpha(), mangoGrand()], { ...pcInput, tone: 'warm' })));

    const mangoHouseClass = () => pcUnit('mango museum|landmark_origin', 'mango museum', 'Mango Museum', ['Sport', 'Architecture']);
    check('the house class stays senior: a declared affinity cannot promote a house-class story across the boundary',
      JSON.stringify(pcSeat({ profileTopics: pcDeclared('Sport') }, [pcAlpha(), mangoHouseClass()])) === JSON.stringify(['alpha museum|landmark_origin']),
      JSON.stringify(pcSeat({ profileTopics: pcDeclared('Sport') }, [pcAlpha(), mangoHouseClass()])));
  }

  suite('PC-6 profile rank (route, shipped store): matchInputs feeds the composer; pause restores parity');
  {
    profile.wipeProfile();
    profile.setDeclaredTaste('storyTopics', ['Sport'], 'pc-sim');
    const live = profile.matchInputs().topics;
    check('the store read path yields the declared weight',
      live.length === 1 && live[0].topic === 'Sport' && live[0].weight === 1 && live[0].source === 'declared',
      JSON.stringify(live));
    check('composer + store weights: the affinity takes the seat',
      JSON.stringify(pcSeat({ profileTopics: live })) === JSON.stringify(['mango museum|landmark_origin']),
      JSON.stringify(pcSeat({ profileTopics: live })));
    profile.setPaused(true);
    check('paused: matchInputs empties and the seat returns to the baseline',
      profile.matchInputs().topics.length === 0 &&
      JSON.stringify(pcSeat({ profileTopics: profile.matchInputs().topics })) === JSON.stringify(['alpha museum|landmark_origin']));
    profile.wipeProfile();
  }

  suite('PC-7 profile rank (climax): the tie-break hears the profile; without it the longer story closes');
  {
    const climaxUnit = (id, placeKey, placeName, topics, durationSec) => ({
      id, placeKey, placeName, angle: 'landmark_origin', lat: pcDest.lat, lng: pcDest.lng,
      durationSec, topics, tone: 'warm', toneSecondary: null,
      audioPath: `library/${placeKey}/landmark_origin.wav`, storyText: 'x'.repeat(400),
    });
    const alpha = () => climaxUnit('alpha museum|landmark_origin', 'alpha museum', 'Alpha Museum', ['Film'], 200);
    const mango = () => climaxUnit('mango museum|landmark_origin', 'mango museum', 'Mango Museum', ['Sport'], 120);
    const planIds = (opts = {}) =>
      composeRoutePlan([alpha(), mango()], pcPath, pcDest, 'North End', pcInput, {
        nowMs: 0, heardKeys: new Set(), budgetSecOverride: 400, driveSec: null, ...opts,
      }).items.filter(i => i.kind === 'story').map(i => i.id);

    const base = planIds();
    check('both stories seat under the wide budget', base.length === 2, JSON.stringify(base));
    check('no profile: the longer story closes the drive (climax by duration)',
      base[base.length - 1] === 'alpha museum|landmark_origin', JSON.stringify(base));
    const boosted = planIds({ profileTopics: pcDeclared('Sport') });
    check('a declared affinity takes the climax slot for the shorter matched story',
      boosted[boosted.length - 1] === 'mango museum|landmark_origin', JSON.stringify(boosted));
  }

  suite('PC-8 constraints stay out of the ranking signal (and keep reading back as hard values)');
  {
    profile.wipeProfile();
    profile.setDeclaredConstraint('budgetComfort', 'splurge', 'pc-sim');
    profile.setDeclaredConstraint('dietary', ['vegetarian'], 'pc-sim');
    profile.setDeclaredTaste('cuisines', ['seafood'], 'pc-sim');
    const inputs = profile.matchInputs();
    check('a constraints-and-cuisines profile yields NO story-topic weights',
      inputs.topics.length === 0, JSON.stringify(inputs.topics));
    const c = pcCandidate('Balboa Stadium', 50);
    facts.applyProfileBoost([c], inputs.topics);
    check('and discovery is untouched by it', c.score === 50);
    check('the constraints themselves still read back verbatim for their own consumers',
      profile.getConstraints().budgetComfort === 'splurge' && profile.getConstraints().dietary.join() === 'vegetarian');
    profile.wipeProfile();
  }

  // ---------------------------------------------------------------
  // PK suite (Dec 2, 2026): THE PARK. Erik's ruling — mid-tour
  // suggestions are parked until the Ask Miles seat (QA mode)
  // stands well on its own; the seat is the only suggestions
  // engine while the park stands. This suite runs in the
  // SHIPPED state (it precedes the SG section's un-park below):
  // with the park on, a declared Passenger/Walking freeform
  // tour with a full, fresh pool standing can produce NO
  // suggestion — the solicited ask is refused and files
  // nothing, and across many sounded story boundaries no
  // unsolicited proposal arms, speaks, or reaches the tray.
  // Q&A, a different channel, is NOT parked: the same tour
  // still takes a question. The route invocation path is
  // pinned in the route harness (scripts/route-mode/run.mjs).
  suite('PK-1 the park: shipped on, the App gate closed for every mode, and a Passenger freeform tour produces no suggestion — while the Q&A machinery stands intact behind its own gate');
  {
    check('the park ships OFF (un-parked Dec 27, 2026, Erik solicited ruling)',
      routeMode.suggestionPark.parked === false && routeMode.suggestionsParked() === false);
    routeMode.suggestionPark.parked = true; // PK suite exercises parked behavior explicitly
    check('the App gate is closed for Passenger/Walking and Driving alike while parked',
      routeMode.suggestionGateOpen(true, 'passenger') === false &&
      routeMode.suggestionGateOpen(true, 'driving') === false &&
      routeMode.suggestionGateOpen(false, 'passenger') === false);

    resetLocalStorage();
    const pkCandidate = {
      placeId: 'pk-tacos', name: 'Pk Test Tacos', lat: 32.853, lng: -117.18, kind: 'eat',
      types: ['mexican_restaurant', 'restaurant'], rating: 4.2, userRatings: 300, address: null,
      editorial: null, distanceM: 900, anchorKind: 'position', openNow: true,
      closesAtMs: 10 * 60 * 60 * 1000, opensAtMs: null, hoursFetchedAt: 0,
      hasShelfStory: false, score: 40, detourMinutes: null, event: null,
    };
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park'), makeCandidate('North Park'), makeCandidate('Hillcrest')],
      library: ['Balboa Park', 'North Park', 'Hillcrest'],
      eventCandidates: [pkCandidate],
      declaredMode: 'passenger',
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000 }));
    const { tour } = await healthyOpening(world, audio);
    check('a Passenger/Walking ride reports the channel unavailable while parked',
      tour.suggestionAvailable() === false && tour.view().suggestion.available === false);
    check('and refuses the solicited ask, filing nothing',
      tour.submitSuggestionAsk('food') === false &&
      world.eventsOf('suggestion_asked').length === 0 &&
      world.eventsOf('suggestion_answered').length === 0);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 80; i++) {
      await world.clock.advance(5_000);
    }
    check('across many sounded boundaries, no proposal was offered or sounded',
      tour.view().diagnostics.proposalsSpoken === 0 &&
      world.eventsOf('proposal_offered').length === 0 &&
      world.eventsOf('proposal_playback').length === 0,
      JSON.stringify(world.eventsOf('proposal_offered').map(e => e.payload)));
    check('and nothing reached the tray store',
      proposals.loadProposalRecords(proposals.localProposalStore).length === 0);
    check('the Q&A machinery stands intact behind the App gate: the engine still takes a question (the QA park lives at qaGateOpen — LK-22 pins the shipped refusal)',
      tour.submitQuestion('What is this place?') === true);
    tour.endTour();
  }

  // ---------------------------------------------------------------
  // SG suites (Nov 16, 2026): solicited suggestions, v16.2
  // Slice 4. The channel: a Passenger/Walking listener asks for
  // a stop; the answer is composed from the Slice 2 pool by the
  // pure composer (suggestions.ts) under the adopted policy
  // form. SG-1 pins the mode gate at the engine, SG-2 the
  // spoken form, SG-3 the honest no-suggestion answers, SG-4
  // the constraint filters at answer time, SG-5 the freeform
  // channel end to end (boundary delivery, logging, outcomes,
  // the two-pick cap), SG-6 the one-interruption rule shared
  // with Q&A. Story Q&A itself is untouched by every check
  // here — this is suggestions only.
  const SG_NOW = Date.UTC(2026, 10, 18, 19, 0, 0);
  const SG_DAY_MS = 24 * 60 * 60 * 1000;
  const sgCandidate = (over = {}) => ({
    placeId: 'sg-tacos', name: 'Sg Test Tacos', lat: 32.853, lng: -117.18, kind: 'eat',
    types: ['mexican_restaurant', 'restaurant'], rating: 4.2, userRatings: 300, address: null,
    editorial: null, distanceM: 900, anchorKind: 'position', openNow: true,
    closesAtMs: SG_NOW + 5 * 60 * 60 * 1000, opensAtMs: null, hoursFetchedAt: SG_NOW - 60_000,
    hasShelfStory: false, score: 40, detourMinutes: null, event: null, ...over,
  });
  const SG_NO_MATCH = { topics: [], cuisines: [], drinks: [], activities: [], dietary: [] };
  const SG_NO_CONSTRAINTS = {
    budgetComfort: null, maxDetourMinutes: null, alcoholOk: null, usuallyWithKids: null,
    dogFriendly: null, walkingTolerance: null, surpriseTolerance: null, dietary: [],
  };
  const sgCompose = (pool, over = {}) =>
    suggestions.composeSuggestion(pool, {
      intent: 'any', nowMs: SG_NOW, match: SG_NO_MATCH, constraints: SG_NO_CONSTRAINTS, ...over,
    });

  // THE PARK (Dec 2, 2026): the SG / UP / PM suites below
  // exercise the suggestion + proposal MACHINERY behind the
  // park — they un-park for their duration and restore the
  // shipped state after PM-6. PK-1 above pins the shipped
  // (parked) behavior; nothing outside this section may rely
  // on the channel being open.
  routeMode.suggestionPark.parked = false;

  suite('SG-1 the mode gate: no declared mode or a Driving declaration closes the channel; Passenger/Walking opens it');
  {
    // Absent dep: a Tour constructed the pre-Slice-4 way has
    // no gate input at all — closed by construction.
    resetLocalStorage();
    const bareWorld = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      eventCandidates: [sgCandidate()],
    });
    const bareAudio = new FakeAudio(bareWorld.clock, okPolicy());
    const bare = new Tour({ audio: bareAudio, clock: bareWorld.clock, seams: bareWorld.seams });
    bare.onPosition({ ...UTC, speedMps: 8, headingDeg: 180 });
    bare.start(false);
    await bareWorld.clock.advance(40_000);
    check('a Tour with no declaredMode dep reports the channel unavailable',
      bare.suggestionAvailable() === false && bare.view().suggestion.available === false);
    check('and refuses the ask', bare.submitSuggestionAsk('food') === false);
    check('filing nothing', bareWorld.eventsOf('suggestion_asked').length === 0);
    bare.endTour();

    // Driving declared: the gate reads the declaration, and
    // the declaration is no.
    resetLocalStorage();
    const driveWorld = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      eventCandidates: [sgCandidate()],
      declaredMode: 'driving',
    });
    const driveAudio = new FakeAudio(driveWorld.clock, okPolicy());
    const driveTour = await startAt(driveWorld, driveAudio, UTC);
    await driveWorld.clock.advance(40_000);
    check('a Driving ride reports the channel unavailable',
      driveTour.suggestionAvailable() === false && driveTour.view().suggestion.available === false);
    check('and refuses the ask even with a full pool standing',
      driveTour.submitSuggestionAsk('food') === false && driveWorld.eventsOf('suggestion_asked').length === 0);
    driveTour.endTour();

    // Passenger/Walking declared: the gate opens (the ask
    // itself is exercised end to end in SG-5).
    resetLocalStorage();
    const passWorld = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      declaredMode: 'passenger',
    });
    const passAudio = new FakeAudio(passWorld.clock, okPolicy());
    const passTour = await startAt(passWorld, passAudio, UTC);
    check('a Passenger/Walking ride reports the channel available',
      passTour.suggestionAvailable() === true && passTour.view().suggestion.available === true);
    passTour.endTour();
  }

  suite('SG-2 the spoken form: reason + time fact in the recommendation, an off-ramp in every answer, labels and detours only when real');
  {
    const matched = sgCompose([sgCandidate()], {
      intent: 'food',
      match: { ...SG_NO_MATCH, cuisines: ['tacos-mexican'] },
    });
    check('a gate-passing candidate composes a pick', matched.kind === 'pick', JSON.stringify(matched));
    check('the primary reason is the profile match, named from the actual taste',
      matched.primaryReason === 'profile-match' && matched.text.includes('matches your Tacos & Mexican pick'),
      matched.text);
    check('the time fact comes from the source hours', matched.text.includes('open until'), matched.text);
    check('the recommendation names the real place', matched.recommendation.startsWith('Try Sg Test Tacos — '), matched.recommendation);
    check('the off-ramp rides every answer', matched.text.includes('Ask for another'), matched.text);
    check('no detour was computed, so no detour is claimed',
      matched.detourMinutes === null && !matched.text.includes('minutes off your way'), matched.text);
    check('nothing is sponsored in v1', matched.sponsored === false && !matched.text.startsWith('Sponsored'));

    // The detourMinutesFor seam itself stays (it is the
    // designed slot for ask-time costing), but the two pins
    // that injected a production-impossible provider and
    // asserted spoken numbers + cap enforcement were removed
    // Nov 17, 2026 (v16.2 audit fix): production never
    // supplies the provider, so those checks certified
    // behavior a listener can never meet. SG-8 pins the
    // production reality instead.

    const sponsored = sgCompose([sgCandidate()], { sponsoredPlaceIds: new Set(['sg-tacos']) });
    check('the sponsored hook renders the label at the head of the spoken text',
      sponsored.kind === 'pick' && sponsored.sponsored === true && sponsored.text.startsWith('Sponsored — '),
      sponsored.kind === 'pick' ? sponsored.text : sponsored.kind);

    const soon = sgCompose([sgCandidate({
      closesAtMs: SG_NOW + 30 * 60 * 1000, rating: 4.9, hasShelfStory: true, distanceM: 100,
    })]);
    check('reason priority: closes-soon outranks shelf-story, top-rated, and nearby — and all are filed',
      soon.kind === 'pick' && soon.primaryReason === 'closes-soon' &&
      JSON.stringify(soon.reasonCodes) === JSON.stringify(['closes-soon', 'shelf-story', 'top-rated', 'nearby', 'open-now']),
      soon.kind === 'pick' ? JSON.stringify(soon.reasonCodes) : soon.kind);

    const alternate = sgCompose(
      [sgCandidate(), sgCandidate({ placeId: 'sg-other', name: 'Sg Other', score: 30 })],
      { excludePlaceIds: new Set(['sg-tacos']), picksUsed: 1 },
    );
    check('the second pick is the alternate, with the closing off-ramp',
      alternate.kind === 'pick' && alternate.candidate.placeId === 'sg-other' && alternate.turn === 2 &&
      alternate.text.includes("the other one I'd stand behind"),
      alternate.kind === 'pick' ? alternate.text : alternate.kind);
    const cappedTurns = sgCompose([sgCandidate()], { picksUsed: 2 });
    check('a third pick is refused by the two-pick cap, honestly',
      cappedTurns.kind === 'none' && cappedTurns.reasonCodes[0] === 'turn-cap', JSON.stringify(cappedTurns.reasonCodes));
  }

  suite('SG-3 honest no-suggestion answers: stale, closed, unverifiable, and empty pools never produce a pick');
  {
    const empty = sgCompose([]);
    check('an empty pool answers pool-empty', empty.kind === 'none' && empty.reasonCodes[0] === 'pool-empty');
    const stale = sgCompose([sgCandidate({ hoursFetchedAt: SG_NOW - 8 * SG_DAY_MS })]);
    check('hours that were fresh at discovery are stale at answer time 8 days on — all-stale, no pick',
      stale.kind === 'none' && stale.reasonCodes[0] === 'all-stale' && stale.text.includes('too old to trust'),
      JSON.stringify(stale.reasonCodes));
    const closed = sgCompose([sgCandidate({ openNow: false, closesAtMs: null })]);
    check('a verifiably closed place is never the pick', closed.kind === 'none' && closed.reasonCodes[0] === 'none-open');
    const unknown = sgCompose([sgCandidate({ openNow: null, closesAtMs: null })]);
    check('unknown open-now is not a claim: none-open, not a guess',
      unknown.kind === 'none' && unknown.reasonCodes[0] === 'none-open');
    const justClosed = sgCompose([sgCandidate({ closesAtMs: SG_NOW - 60_000 })]);
    check('a place whose close has passed since discovery is none-open at answer time',
      justClosed.kind === 'none' && justClosed.reasonCodes[0] === 'none-open');
    const wrongKind = sgCompose([sgCandidate({ kind: 'do', types: ['museum'] })], { intent: 'food' });
    check('an ask the pool cannot match answers intent-unmatched',
      wrongKind.kind === 'none' && wrongKind.reasonCodes[0] === 'intent-unmatched');
  }

  suite('SG-4 constraints at answer time: with-kids and no-alcohol filter the pool the composer actually sees');
  {
    const bar = sgCandidate({ placeId: 'sg-bar', name: 'Sg Bar', kind: 'drink', types: ['bar'], score: 99 });
    const cafe = sgCandidate({ placeId: 'sg-cafe', name: 'Sg Cafe', types: ['cafe', 'coffee_shop'], score: 10 });
    const kids = sgCompose([bar, cafe], { constraints: { ...SG_NO_CONSTRAINTS, usuallyWithKids: true } });
    check('with-kids excludes the bar-primary place even ranked first — the cafe is the pick',
      kids.kind === 'pick' && kids.candidate.placeId === 'sg-cafe',
      kids.kind === 'pick' ? kids.candidate.placeId : JSON.stringify(kids.reasonCodes));
    const kidsOnly = sgCompose([bar], { constraints: { ...SG_NO_CONSTRAINTS, usuallyWithKids: true } });
    check('with-kids and only a bar: constraints-excluded, honestly',
      kidsOnly.kind === 'none' && kidsOnly.reasonCodes[0] === 'constraints-excluded');
    const noAlcohol = sgCompose([bar], {
      intent: 'drink',
      constraints: { ...SG_NO_CONSTRAINTS, alcoholOk: false },
    });
    check('no-alcohol excludes the bar from a drink ask too',
      noAlcohol.kind === 'none' && noAlcohol.reasonCodes[0] === 'constraints-excluded');
    const neutral = sgCompose([bar, cafe]);
    check('with no constraints declared the higher-ranked bar is the pick (no phantom filtering)',
      neutral.kind === 'pick' && neutral.candidate.placeId === 'sg-bar');
  }

  suite('SG-5 the freeform channel end to end: boundary delivery, the full event trail, outcomes, and the cap');
  {
    resetLocalStorage();
    profile.setDeclaredTaste('cuisines', ['tacos-mexican'], 'sg-sim');
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      eventCandidates: [
        sgCandidate({ hoursFetchedAt: 0, closesAtMs: 10 * 60 * 60 * 1000 }),
        sgCandidate({ placeId: 'sg-other', name: 'Sg Other Tacos', score: 30, hoursFetchedAt: 0, closesAtMs: 10 * 60 * 60 * 1000 }),
      ],
      declaredMode: 'passenger',
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 20_000 }));
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    // The boundary check needs its precondition honestly: a
    // story actually sounding when the ask lands. Poll the
    // fake clock forward until one is (serve cycles along the
    // way also land the pool refresh).
    for (let i = 0; i < 60 && tour.view().nowPlaying?.kind !== 'story'; i++) {
      await world.clock.advance(500);
    }
    check('the pool stands ready before the ask', tour.currentEventCandidates().length === 2,
      `${tour.currentEventCandidates().length}`);
    check('setup: a story is playing when the ask lands', tour.view().nowPlaying?.kind === 'story',
      JSON.stringify(tour.view().nowPlaying));
    const playbacksBefore = world.eventsOf('story_playback').length;
    check('the ask is accepted', tour.submitSuggestionAsk('food') === true);
    check('a second ask while the answer is in flight is refused', tour.submitSuggestionAsk('food') === false);
    const asked = world.eventsOf('suggestion_asked');
    check('suggestion_asked filed with intent + turn', asked.length === 1 && asked[0].payload.intent === 'food' && asked[0].payload.turn === 1,
      JSON.stringify(asked.map(e => e.payload)));
    const answered = world.eventsOf('suggestion_answered');
    check('suggestion_answered files the pick with its reason codes (profile match rides the seeded taste)',
      answered.length === 1 && answered[0].payload.outcome === 'pick' && answered[0].payload.place_id === 'sg-tacos' &&
      answered[0].payload.reason_codes.includes('profile-match') && answered[0].payload.sponsored === false,
      JSON.stringify(answered.map(e => e.payload)));
    check('the pick is pending in the view, by name',
      tour.view().suggestion.pending?.placeId === 'sg-tacos' && tour.view().suggestion.pending?.name === 'Sg Test Tacos');
    await world.clock.advance(60_000);
    const storyEvent = world.eventsOf('story_playback')[playbacksBefore];
    const suggEvent = world.eventsOf('suggestion_playback')[0];
    check('the answer sounded only after the playing story settled (the boundary fence)',
      !!storyEvent && !!suggEvent && world.events.indexOf(storyEvent) < world.events.indexOf(suggEvent),
      `story@${storyEvent ? world.events.indexOf(storyEvent) : -1} suggestion@${suggEvent ? world.events.indexOf(suggEvent) : -1}`);
    check('and the story it waited behind completed — it was never cut',
      storyEvent?.payload.completed === true,
      JSON.stringify(storyEvent?.payload));
    check('suggestion_playback filed its settle truth',
      world.eventsOf('suggestion_playback').length === 1 && world.eventsOf('suggestion_playback')[0].payload.completed === true &&
      world.eventsOf('suggestion_playback')[0].payload.place_id === 'sg-tacos');
    check('diagnostics count the sounded pick', tour.view().diagnostics.suggestionsAnswered === 1);
    check('the outcome tap files accepted, once',
      tour.resolveSuggestion('accepted') === true && tour.resolveSuggestion('accepted') === false &&
      world.eventsOf('suggestion_outcome').length === 1 &&
      world.eventsOf('suggestion_outcome')[0].payload.outcome === 'accepted' &&
      world.eventsOf('suggestion_outcome')[0].payload.place_id === 'sg-tacos',
      JSON.stringify(world.eventsOf('suggestion_outcome').map(e => e.payload)));
    check('the pending pick cleared', tour.view().suggestion.pending === null);

    // The alternate, then the cap — with asked-another filed
    // by the third ask itself.
    check('the second ask is accepted', tour.submitSuggestionAsk('food') === true);
    await world.clock.advance(60_000);
    const answered2 = world.eventsOf('suggestion_answered');
    check('the alternate is a different place (the first pick is excluded)',
      answered2.length === 2 && answered2[1].payload.place_id === 'sg-other' && answered2[1].payload.turn === 2,
      JSON.stringify(answered2.map(e => e.payload)));
    check('the third ask is accepted as an ask (it carries the outcome + the cap answer)',
      tour.submitSuggestionAsk('food') === true);
    const outcomes = world.eventsOf('suggestion_outcome');
    check('asking over the pending alternate filed asked-another for it',
      outcomes.length === 2 && outcomes[1].payload.outcome === 'asked-another' && outcomes[1].payload.place_id === 'sg-other',
      JSON.stringify(outcomes.map(e => e.payload)));
    const answered3 = world.eventsOf('suggestion_answered');
    check('and the cap answer is an honest none (turn-cap), spoken like any answer',
      answered3.length === 3 && answered3[2].payload.outcome === 'none' && answered3[2].payload.primary_reason === 'turn-cap',
      JSON.stringify(answered3.map(e => e.payload)));
    await world.clock.advance(60_000);
    tour.endTour();
    profile.wipeProfile();

    // A pick pending at tour end files no outcome.
    resetLocalStorage();
    const endWorld = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      eventCandidates: [sgCandidate({ hoursFetchedAt: 0, closesAtMs: 10 * 60 * 60 * 1000 })],
      declaredMode: 'passenger',
    });
    const endAudio = new FakeAudio(endWorld.clock, okPolicy());
    const endTour = await startAt(endWorld, endAudio, UTC);
    await endWorld.clock.advance(40_000);
    check('setup: the ask lands a pick', endTour.submitSuggestionAsk('any') === true);
    endTour.endTour();
    check('tour end with a pick pending files NO outcome (a dismissal is never inferred)',
      endWorld.eventsOf('suggestion_outcome').length === 0,
      JSON.stringify(endWorld.eventsOf('suggestion_outcome').map(e => e.payload)));
  }

  suite('SG-6 one spoken interruption at a time: a suggestion ask waits out a Q&A cycle, and vice versa the channel stays separate');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      eventCandidates: [sgCandidate({ hoursFetchedAt: 0, closesAtMs: 10 * 60 * 60 * 1000 })],
      declaredMode: 'passenger',
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    check('the question is accepted', tour.submitQuestion('What is this place?') === true);
    check('a suggestion ask during the Q&A cycle is refused', tour.submitSuggestionAsk('food') === false);
    await world.clock.advance(10_000); // the answer sounds and settles; the lock awaits resume
    check('still refused while the Q&A lock awaits resume', tour.submitSuggestionAsk('food') === false);
    await world.clock.advance(50_000); // the 45 s resume grace releases the lock
    check('once the lock is idle the suggestion ask is accepted', tour.submitSuggestionAsk('food') === true);
    await world.clock.advance(30_000);
    check('and its answer filed normally', world.eventsOf('suggestion_answered').length === 1);
    tour.endTour();
  }

  // SG-7 (Nov 17, 2026, v16.2 audit fix): the RECIPROCAL
  // direction of SG-6's rule. The ask side has refused during
  // a Q&A cycle since Slice 4, but submitQuestion checked
  // only its own phase — a question could be submitted over
  // a sounding suggestion answer or a pick still awaiting
  // its verdict. Now the slot is shared symmetrically: Q&A
  // refuses while the suggestion channel owns it (answer in
  // flight OR pick pending, solicited or proposed), the
  // view's qaLocked mirrors the same condition, and resolving
  // the pick frees the channel.
  suite('SG-7 the reciprocal direction: a question waits out the suggestion channel — sounding answer and pending pick alike');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      eventCandidates: [sgCandidate({ hoursFetchedAt: 0, closesAtMs: 10 * 60 * 60 * 1000 })],
      declaredMode: 'passenger',
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    check('the ask is accepted', tour.submitSuggestionAsk('food') === true);
    check('a question while the suggestion answer is in flight is refused',
      tour.submitQuestion('What is this place?') === false);
    check('and the form lock shows it (qaLocked mirrors the channel)', tour.view().qaLocked === true);
    await world.clock.advance(60_000);
    check('the answer sounded and its pick stands pending',
      world.eventsOf('suggestion_playback').length === 1 && tour.view().suggestion.pending?.placeId === 'sg-tacos',
      JSON.stringify(tour.view().suggestion.pending));
    check('a question while the pick awaits its verdict is still refused',
      tour.submitQuestion('What is this place?') === false);
    check('no question was ever filed', world.eventsOf('question_asked').length === 0);
    check('resolving the pick frees the channel',
      tour.resolveSuggestion('accepted') === true && tour.view().qaLocked === false);
    check('and the question is accepted', tour.submitQuestion('What is this place?') === true);
    await world.clock.advance(60_000);
    tour.endTour();

    // A PROPOSED pick (Slice 5) holds the slot the same way.
    resetLocalStorage();
    const propWorld = makeWorld(Tour, {
      candidates: ['Alpha Park', 'Beta Museum', 'Gamma Pier', 'Delta Fort'].map(n => makeCandidate(n)),
      library: ['Alpha Park', 'Beta Museum', 'Gamma Pier', 'Delta Fort'],
      eventCandidates: [sgCandidate({ placeId: 'sg-proposed', name: 'Sg Proposed Tacos', hoursFetchedAt: 0, closesAtMs: 10 * 60 * 60 * 1000 })],
      declaredMode: 'passenger',
    });
    const propAudio = new FakeAudio(propWorld.clock, okPolicy({ library: 15_000 }));
    const { tour: propTour } = await healthyOpening(propWorld, propAudio);
    propTour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 80 && propTour.view().diagnostics.proposalsSpoken !== 1; i++) {
      await propWorld.clock.advance(5_000);
    }
    check('setup: the proposal sounded and its pick stands pending, tagged proposed',
      propTour.view().suggestion.pending?.placeId === 'sg-proposed' && propTour.view().suggestion.pending?.source === 'proposed',
      JSON.stringify(propTour.view().suggestion.pending));
    check('a question while the PROPOSED pick awaits its verdict is refused',
      propTour.submitQuestion('What is this place?') === false && propTour.view().qaLocked === true);
    check('resolving it frees the channel for the question',
      propTour.resolveSuggestion('dismissed') === true && propTour.submitQuestion('What is this place?') === true);
    await propWorld.clock.advance(60_000);
    propTour.endTour();
  }

  // SG-8 (Nov 17, 2026, v16.2 audit fix): max-detour honesty.
  // Production never computes a suggestion's detour minutes
  // (Slice 4's designed deferral — no ask-time Routes call),
  // so the stored max-detour constraint cannot fire — and the
  // profile editor's control that set it is no longer
  // rendered, because a control that cannot take effect is a
  // false promise. The constraint stays in the profile
  // document and round-trips untouched through editor saves,
  // ready for the day detour costing lands.
  suite('SG-8 max-detour honesty: no enforcement without costing, no control rendered, the stored value round-trips untouched');
  {
    const uncosted = sgCompose([sgCandidate()], {
      constraints: { ...SG_NO_CONSTRAINTS, maxDetourMinutes: 5 },
    });
    check('with detour minutes uncomputed (the production reality), the stored cap excludes nothing and claims nothing',
      uncosted.kind === 'pick' && uncosted.detourMinutes === null && !uncosted.text.includes('minutes off your way'),
      uncosted.kind === 'pick' ? uncosted.text : uncosted.kind);

    const React = await import('react');
    const { renderToString } = await import('react-dom/server');
    resetLocalStorage();
    const html = renderToString(React.createElement(profileUi.ProfileEditor, {
      form: profileUi.formFromProfile(profile.loadProfile()),
      onChange: () => {},
    }));
    check('the profile editor renders its real controls but no detour control',
      html.includes('A good stop usually costs') && !/detour/i.test(html),
      html.slice(0, 200));

    profile.setDeclaredConstraint('maxDetourMinutes', 10, 'sg-sim');
    const form = profileUi.formFromProfile(profile.loadProfile());
    check('a stored max-detour value reads into the editor form', form.maxDetourMinutes === 10);
    form.budgetComfort = 'splurge';
    profileUi.saveDeclaredForm(form, 'sg-sim');
    check('an editor save for other fields leaves the stored max-detour value untouched',
      profile.loadProfile().constraints.maxDetourMinutes?.value === 10 &&
      profile.getConstraints().maxDetourMinutes === 10,
      JSON.stringify(profile.loadProfile().constraints.maxDetourMinutes));
    resetLocalStorage();
  }

  // ---------------------------------------------------------------
  // UP suites (Nov 16, 2026): unsolicited seam proposals +
  // the arrival tray, v16.2 Slice 5. Passenger/Walking ONLY —
  // the Driving absence is pinned as hard as the presence.
  // UP-1 pins every timing fence at the seam judge, UP-2 the
  // speak-time freshness re-judgment + the tray lifecycle
  // store, UP-3 the freeform engine end to end (two-boundary
  // arm/speak, the per-drive cap, the proposal outcome
  // vocabulary), UP-4 the total absence in Driving and in a
  // gateless Tour, UP-5 the silent speak-time staleness drop,
  // UP-6 the tray carry at tour end, UP-7 the channel-busy
  // suppression + drop in-engine. The demotion rule is
  // measurement only in v1 — these suites pin the events it
  // will read, not any automatic behavior.
  const UP_NOW = Date.UTC(2026, 10, 18, 19, 0, 0);
  const UP_DAY_MS = 24 * 60 * 60 * 1000;
  const upCandidate = (over = {}) => ({
    placeId: 'up-tacos', name: 'Up Test Tacos', lat: 32.853, lng: -117.18, kind: 'eat',
    types: ['mexican_restaurant', 'restaurant'], rating: 4.2, userRatings: 300, address: null,
    editorial: null, distanceM: 900, anchorKind: 'position', openNow: true,
    closesAtMs: UP_NOW + 5 * 60 * 60 * 1000, opensAtMs: null, hoursFetchedAt: UP_NOW - 60_000,
    hasShelfStory: false, score: 40, detourMinutes: null, event: null, ...over,
  });
  const UP_SEAM_BASE = {
    seam: 'story-boundary', tourAgeMs: 300_000, remainingMs: 600_000,
    prevSolemn: false, nextSolemn: false, interchangeNear: false,
    proposalsUsed: 0, channelBusy: false,
  };
  const PROPOSAL_EVENT_TYPES = [
    'proposal_offered', 'proposal_playback', 'proposal_suppressed',
    'proposal_dropped', 'proposal_trayed', 'proposal_outcome',
  ];
  const proposalEvents = world => PROPOSAL_EVENT_TYPES.flatMap(t => world.eventsOf(t));
  // A four-subject shelf: story boundaries keep flowing for
  // the whole sim (a one-story shelf exhausts after the
  // opening and the seam engine would starve — the engine is
  // not broken, the world is just quiet).
  const UP_SUBJECTS = ['Alpha Park', 'Beta Museum', 'Gamma Pier', 'Delta Fort'];
  const upWorld = (over = {}) => makeWorld(Tour, {
    candidates: UP_SUBJECTS.map(n => makeCandidate(n)),
    library: [...UP_SUBJECTS],
    eventCandidates: [upCandidate({ hoursFetchedAt: 0, closesAtMs: 10 * 60 * 60 * 1000 })],
    declaredMode: 'passenger',
    ...over,
  });

  suite('UP-1 the seam judge: every adopted timing fence, the per-drive cap, and the legal seams');
  {
    check('the cap is the plan value: one unsolicited proposal per drive',
      proposals.MAX_UNSOLICITED_PROPOSALS_PER_DRIVE === 1);
    check('a clean mid-drive story boundary is legal',
      proposals.judgeProposalSeam(UP_SEAM_BASE).ok === true);
    check('the cap blocks the second proposal of the drive',
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, proposalsUsed: 1 }).reason === 'cap');
    check('the cap outranks even the first-minute fence (judgment order is pinned)',
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, proposalsUsed: 1, tourAgeMs: 0 }).reason === 'cap');
    check('never in the first 60 seconds',
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, tourAgeMs: 59_999 }).reason === 'first-minute' &&
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, tourAgeMs: 60_000 }).ok === true);
    check('never in the last 2 minutes — and an unknown remainder cannot trigger the fence',
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, remainingMs: 119_999 }).reason === 'last-minutes' &&
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, remainingMs: 120_000 }).ok === true &&
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, remainingMs: null }).ok === true);
    check('never right after memorial or climax material',
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, prevSolemn: true }).reason === 'after-solemn');
    check('never right before memorial or climax material',
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, nextSolemn: true }).reason === 'before-solemn');
    check('never during a complex interchange',
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, interchangeNear: true }).reason === 'interchange');
    check('never into a busy channel (an ask or question owns the interruption slot)',
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, channelBusy: true }).reason === 'channel-busy');
    check('the pre-drive preview is a legal seam even at tour age zero',
      proposals.judgeProposalSeam({ ...UP_SEAM_BASE, seam: 'preview', tourAgeMs: 0 }).ok === true);
    check('arrival is always legal — every fence yields there',
      proposals.judgeProposalSeam({
        seam: 'arrival', tourAgeMs: 0, remainingMs: 0, prevSolemn: true, nextSolemn: true,
        interchangeNear: true, proposalsUsed: 1, channelBusy: true,
      }).ok === true);
  }

  suite('UP-2 speak-time freshness + the tray lifecycle store: re-judged, expiring, resolving');
  {
    check('a fresh, open candidate passes the speak-time re-judgment',
      proposals.judgeCandidateAtSpeak(upCandidate(), UP_NOW).ok === true);
    check('hours older than the freshness standard at speak time drop it as stale',
      proposals.judgeCandidateAtSpeak(upCandidate({ hoursFetchedAt: UP_NOW - 8 * UP_DAY_MS }), UP_NOW).reason === 'stale-at-speak');
    check('a place the source now reports closed drops as closed, never stale',
      proposals.judgeCandidateAtSpeak(upCandidate({ openNow: false }), UP_NOW).reason === 'closed-at-speak');
    check('unknown open-state at speak time is stale — "open now" is never assumed',
      proposals.judgeCandidateAtSpeak(upCandidate({ openNow: null, closesAtMs: null }), UP_NOW).reason === 'stale-at-speak');
    check('a closing time that passed since selection drops as closed',
      proposals.judgeCandidateAtSpeak(upCandidate({ closesAtMs: UP_NOW - 1 }), UP_NOW).reason === 'closed-at-speak');

    resetLocalStorage();
    const store = proposals.localProposalStore;
    const rec = (over = {}) => ({
      placeId: 'up-tacos', name: 'Up Test Tacos', kind: 'eat', primaryReason: 'open-now',
      closesAtMs: UP_NOW + 3_600_000, hoursFetchedAt: UP_NOW - 60_000, offeredAt: UP_NOW,
      sessionId: 'up-sim', state: 'spoken', ...over,
    });
    proposals.recordProposal(store, rec());
    check('a spoken proposal stands in the tray, actionable while its window stands',
      proposals.trayEntries(store, UP_NOW).length === 1 &&
      proposals.trayEntries(store, UP_NOW)[0].judgment.actionable === true);
    proposals.recordProposal(store, rec({ offeredAt: UP_NOW + 1000 }));
    check('a re-offer of the same place replaces its older record (one entry per place)',
      proposals.loadProposalRecords(store).length === 1 &&
      proposals.loadProposalRecords(store)[0].offeredAt === UP_NOW + 1000);
    check('past its closing time the entry renders expired — visible, never actionable',
      (() => { const j = proposals.judgeTrayRecord(rec(), UP_NOW + 3_600_001); return j.visible && j.expired && !j.actionable; })());
    check('aged-out hours expire the entry the same way',
      (() => { const j = proposals.judgeTrayRecord(rec({ closesAtMs: null, hoursFetchedAt: UP_NOW - 8 * UP_DAY_MS }), UP_NOW); return j.visible && j.expired && !j.actionable; })());
    check('accepting resolves the record to saved: still shown, no longer actionable',
      proposals.resolveProposalRecord(store, 'up-tacos', 'accepted') === true &&
      proposals.loadProposalRecords(store)[0].state === 'accepted' &&
      proposals.trayEntries(store, UP_NOW)[0].judgment.actionable === false);
    proposals.recordProposal(store, rec({ placeId: 'up-other', name: 'Up Other' }));
    check('dismissing removes the entry from the tray entirely',
      proposals.resolveProposalRecord(store, 'up-other', 'dismissed') === true &&
      proposals.trayEntries(store, UP_NOW).every(e => e.record.placeId !== 'up-other'));
    resetLocalStorage();
    for (let i = 0; i < 25; i++) proposals.recordProposal(store, rec({ placeId: `up-p${i}`, name: `Up P${i}`, offeredAt: UP_NOW + i }));
    check('the tray ledger is bounded (newest 20 stand)',
      proposals.loadProposalRecords(store).length === 20 &&
      proposals.loadProposalRecords(store)[0].placeId === 'up-p24');
  }

  suite('UP-3 freeform end to end: arm at one boundary, speak at the next, exactly one per drive, proposal outcomes');
  {
    resetLocalStorage();
    const world = upWorld();
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000 }));
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 80 && tour.view().diagnostics.proposalsSpoken !== 1; i++) {
      await world.clock.advance(5_000);
    }
    const offered = world.eventsOf('proposal_offered');
    check('exactly one proposal was offered across many boundaries (the per-drive cap)',
      offered.length === 1 && offered[0].payload.place_id === 'up-tacos',
      JSON.stringify(offered.map(e => e.payload)));
    check('the offer never sounded inside the first minute (the fence, in-engine)',
      offered.length === 1 && offered[0].at >= 60_000, `at=${offered[0]?.at}`);
    check('any earlier speak attempt was suppressed, never spoken (first-minute drop, then re-selection)',
      world.eventsOf('proposal_suppressed').every(e => e.payload.reason === 'first-minute'),
      JSON.stringify(world.eventsOf('proposal_suppressed').map(e => e.payload)));
    check('proposal_playback filed its settle truth',
      world.eventsOf('proposal_playback').length === 1 &&
      world.eventsOf('proposal_playback')[0].payload.completed === true &&
      world.eventsOf('proposal_playback')[0].payload.place_id === 'up-tacos');
    check('the pending pick is the proposal, tagged by source',
      tour.view().suggestion.pending?.placeId === 'up-tacos' && tour.view().suggestion.pending?.source === 'proposed',
      JSON.stringify(tour.view().suggestion.pending));
    check('the lifecycle record stands in the tray store as spoken',
      proposals.loadProposalRecords(proposals.localProposalStore).length === 1 &&
      proposals.loadProposalRecords(proposals.localProposalStore)[0].state === 'spoken');
    check('resolving files proposal_outcome on its own channel — never suggestion_outcome',
      tour.resolveSuggestion('accepted') === true &&
      world.eventsOf('proposal_outcome').length === 1 &&
      world.eventsOf('proposal_outcome')[0].payload.outcome === 'accepted' &&
      world.eventsOf('proposal_outcome')[0].payload.surface === 'drive' &&
      world.eventsOf('suggestion_outcome').length === 0,
      JSON.stringify(world.eventsOf('proposal_outcome').map(e => e.payload)));
    check('and the tray record resolves with the verdict',
      proposals.loadProposalRecords(proposals.localProposalStore)[0].state === 'accepted');
    await world.clock.advance(120_000);
    check('the cap holds for the rest of the drive (no second offer, ever)',
      world.eventsOf('proposal_offered').length === 1);
    tour.endTour();
  }

  suite('UP-4 Driving and gateless tours: total absence — no offers, no events, no tray records');
  {
    resetLocalStorage();
    const driveWorld = upWorld({ declaredMode: 'driving' });
    const driveAudio = new FakeAudio(driveWorld.clock, okPolicy({ library: 15_000 }));
    const driveTour = await startAt(driveWorld, driveAudio, UTC);
    driveTour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await driveWorld.clock.advance(240_000);
    check('setup: story boundaries really happened on the Driving ride (the absence is not vacuous)',
      driveWorld.eventsOf('story_playback').length >= 3,
      `${driveWorld.eventsOf('story_playback').length}`);
    check('a Driving ride files zero proposal events across many story boundaries',
      proposalEvents(driveWorld).length === 0,
      JSON.stringify(proposalEvents(driveWorld).map(e => e.type)));
    check('and writes no tray records', proposals.loadProposalRecords(proposals.localProposalStore).length === 0);
    driveTour.endTour();

    resetLocalStorage();
    const bareWorld = makeWorld(Tour, {
      candidates: UP_SUBJECTS.map(n => makeCandidate(n)),
      library: [...UP_SUBJECTS],
      eventCandidates: [upCandidate({ hoursFetchedAt: 0, closesAtMs: 10 * 60 * 60 * 1000 })],
    });
    const bareAudio = new FakeAudio(bareWorld.clock, okPolicy({ library: 15_000 }));
    const bare = new Tour({ audio: bareAudio, clock: bareWorld.clock, seams: bareWorld.seams });
    bare.onPosition({ ...UTC, speedMps: 8, headingDeg: 180 });
    bare.start(false);
    await bareWorld.clock.advance(240_000);
    check('a Tour with no declaredMode dep (closed by construction) is equally silent',
      proposalEvents(bareWorld).length === 0 &&
      proposals.loadProposalRecords(proposals.localProposalStore).length === 0);
    bare.endTour();
  }

  suite('UP-5 speak-time staleness: a place that closes between selection and speech is dropped silently, cap unspent');
  {
    resetLocalStorage();
    // The candidate stands open when the second selection
    // composes (~60 s in) and closed by its speak boundary
    // (~75 s in): closesAtMs sits between the two.
    const world = upWorld({ eventCandidates: [upCandidate({ hoursFetchedAt: 0, closesAtMs: 70_000 })] });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000 }));
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(180_000);
    const dropped = world.eventsOf('proposal_dropped');
    check('the stale-at-speak drop filed, with its reason',
      dropped.length === 1 && dropped[0].payload.reason === 'closed-at-speak' && dropped[0].payload.place_id === 'up-tacos',
      JSON.stringify(dropped.map(e => e.payload)));
    check('nothing was offered or sounded — the drop is silent by construction',
      world.eventsOf('proposal_offered').length === 0 && world.eventsOf('proposal_playback').length === 0 &&
      tour.view().diagnostics.proposalsSpoken === 0);
    check('no tray record was written for a proposal never spoken',
      proposals.loadProposalRecords(proposals.localProposalStore).length === 0);
    tour.endTour();
  }

  suite('UP-6 the tray carry: an undecided proposal trays at tour end; a solicited pick still files nothing');
  {
    resetLocalStorage();
    const world = upWorld();
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000 }));
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 80 && tour.view().diagnostics.proposalsSpoken !== 1; i++) {
      await world.clock.advance(5_000);
    }
    check('setup: the proposal sounded and stands undecided',
      tour.view().suggestion.pending?.source === 'proposed');
    tour.endTour();
    check('tour end trays the undecided proposal (exactly one trayed event, no outcome inferred)',
      world.eventsOf('proposal_trayed').length === 1 &&
      world.eventsOf('proposal_trayed')[0].payload.place_id === 'up-tacos' &&
      world.eventsOf('proposal_outcome').length === 0,
      JSON.stringify(world.eventsOf('proposal_trayed').map(e => e.payload)));
    check('the tray entry stands actionable for the stopped-state decision',
      proposals.trayEntries(proposals.localProposalStore, world.clock.now()).length === 1 &&
      proposals.trayEntries(proposals.localProposalStore, world.clock.now())[0].judgment.actionable === true);

    // Control: the Slice 4 rule is untouched — a SOLICITED
    // pick pending at tour end files nothing and trays nothing.
    resetLocalStorage();
    const askWorld = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      eventCandidates: [sgCandidate({ hoursFetchedAt: 0, closesAtMs: 10 * 60 * 60 * 1000 })],
      declaredMode: 'passenger',
    });
    const askAudio = new FakeAudio(askWorld.clock, okPolicy());
    const askTour = await startAt(askWorld, askAudio, UTC);
    await askWorld.clock.advance(40_000);
    check('control setup: the solicited ask lands a pick', askTour.submitSuggestionAsk('any') === true);
    askTour.endTour();
    check('a solicited pick at tour end files no outcome and no tray carry',
      askWorld.eventsOf('suggestion_outcome').length === 0 && askWorld.eventsOf('proposal_trayed').length === 0);
  }

  suite('UP-7 channel-busy in-engine: a speak attempt into an owned channel suppresses and drops, then the channel frees');
  {
    resetLocalStorage();
    const world = upWorld();
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000 }));
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    // A selection armed at the welcome boundary (~30 s). The
    // listener asks a question; its answer cycle owns the
    // channel when the next story boundary arrives, so the
    // speak attempt must suppress as channel-busy and drop.
    check('the question is accepted', tour.submitQuestion('What is this place?') === true);
    for (let i = 0; i < 40 && tour.view().qaPhase === 'idle'; i++) {
      await world.clock.advance(500);
    }
    check('setup: the Q&A cycle owns the channel', tour.view().qaPhase !== 'idle', tour.view().qaPhase);
    await world.clock.advance(30_000);
    const suppressed = world.eventsOf('proposal_suppressed');
    check('the speak attempt into the busy channel suppressed and dropped the selection',
      suppressed.some(e => e.payload.reason === 'channel-busy') &&
      world.eventsOf('proposal_offered').length === 0,
      JSON.stringify(suppressed.map(e => e.payload)));
    // The Q&A cycle ends, the resume grace releases the lock,
    // and the engine re-selects and speaks on later boundaries
    // — the drop cost a cycle, never the drive's one proposal.
    await world.clock.advance(60_000);
    for (let i = 0; i < 80 && tour.view().diagnostics.proposalsSpoken !== 1; i++) {
      await world.clock.advance(5_000);
    }
    check('after the channel frees, the proposal still lands — exactly once',
      world.eventsOf('proposal_offered').length === 1 && tour.view().diagnostics.proposalsSpoken === 1,
      JSON.stringify(world.eventsOf('proposal_offered').map(e => e.payload)));
    tour.endTour();
  }

  // ---------------------------------------------------------------
  // PM suites (Nov 16, 2026): place-memory callbacks, v16.2
  // Slice 6 — ONE flavor of the Slice 5 proposal channel, not
  // a new channel and not the killed callback opener (nothing
  // here touches a tour start). PM-1 pins the pure derivation
  // (passed = owed on a concluded drive; discharged by the
  // heard ledger or a newer record's played list), the line,
  // and the speak-time heard judge; PM-2 the tray record's
  // heard-based expiry; PM-3 the freeform engine end to end;
  // PM-4 the priority rule (a place proposal outranks a
  // callback; both spend the same one cap); PM-5 the Driving
  // absence with the flavor wired; PM-6 the heard-at-speak
  // drop in-engine.
  const PM_NOW = Date.UTC(2026, 10, 18, 19, 0, 0);
  const pmRecord = (over = {}) => ({
    destinationName: 'Old Town', destinationPlaceKey: null, threadTopic: null,
    playedSubjects: [], owedSubjects: ['Echo Observatory'], endedAt: 0, ...over,
  });

  suite('PM-1 derivation: passed-but-unheard only, discharged by hearing, newest pass wins; the line; the speak judge');
  {
    const T_OLD = Date.UTC(2026, 8, 5, 18, 0, 0);
    const T_NEW = Date.UTC(2026, 9, 20, 18, 0, 0);
    const records = [
      pmRecord({ endedAt: T_NEW, playedSubjects: ['Alpha Park'], owedSubjects: ['Gamma Pier'] }),
      pmRecord({ endedAt: T_OLD, playedSubjects: [], owedSubjects: ['Beta Museum', 'Alpha Park', 'Gamma Pier'] }),
    ];
    const derived = placeMemory.deriveCallbackCandidates(records, new Set(), PM_NOW);
    check('owed-and-unheard places derive, newest pass first, one candidate per place',
      derived.length === 2 && derived[0].name === 'Gamma Pier' && derived[1].name === 'Beta Museum',
      JSON.stringify(derived.map(c => c.name)));
    check('the candidate carries the newest owing record\'s pass date (the memory the line speaks)',
      derived[0].lastPassedAt === T_NEW && derived[1].lastPassedAt === T_OLD);
    check('a place played on a NEWER drive is discharged — heard since it was owed',
      derived.every(c => c.name !== 'Alpha Park'));
    check('the place id is the namespaced normalized name',
      derived[0].placeId === 'memory:gamma pier' && derived[1].placeId === 'memory:beta museum');
    check('the heard ledger discharges at derivation: a heard place is never a candidate',
      placeMemory.deriveCallbackCandidates(records, new Set(['beta museum']), PM_NOW)
        .every(c => c.name !== 'Beta Museum'));
    check('places already proposed this drive are excluded by id',
      placeMemory.deriveCallbackCandidates(records, new Set(), PM_NOW, { excludePlaceIds: new Set(['memory:gamma pier']) })
        .every(c => c.name !== 'Gamma Pier'));
    check('no records — or no owed subjects — derive nothing',
      placeMemory.deriveCallbackCandidates([], new Set(), PM_NOW).length === 0 &&
      placeMemory.deriveCallbackCandidates([pmRecord({ owedSubjects: [] })], new Set(), PM_NOW).length === 0);
    check('the line speaks the pass month, same-year',
      placeMemory.composeCallbackLine('Beta Museum', Date.UTC(2026, 9, 14, 18, 0, 0), PM_NOW) ===
        "You passed Beta Museum back in October — its story's still unheard.");
    check('the line speaks a same-month pass plainly',
      placeMemory.composeCallbackLine('Beta Museum', Date.UTC(2026, 10, 3, 18, 0, 0), PM_NOW) ===
        "You passed Beta Museum earlier this month — its story's still unheard.");
    check('the line carries the year when the pass was last year',
      placeMemory.composeCallbackLine('Beta Museum', Date.UTC(2025, 11, 25, 18, 0, 0), PM_NOW) ===
        "You passed Beta Museum back in December 2025 — its story's still unheard.");
    const cand = derived[0];
    check('the speak-time judge passes an unheard callback',
      placeMemory.judgeCallbackAtSpeak(cand, new Set()).ok === true);
    check('the speak-time judge drops a callback heard since selection, as heard-at-speak',
      placeMemory.judgeCallbackAtSpeak(cand, new Set(['gamma pier'])).reason === 'heard-at-speak');
  }

  suite('PM-2 the tray record: a callback expires on heard evidence, never on hours; legacy records read as place flavor');
  {
    resetLocalStorage();
    const store = proposals.localProposalStore;
    proposals.recordProposal(store, {
      placeId: 'memory:beta museum', name: 'Beta Museum', kind: 'story', primaryReason: 'place-memory',
      closesAtMs: null, hoursFetchedAt: UP_NOW, offeredAt: UP_NOW, sessionId: 'pm-sim', state: 'spoken',
      flavor: 'place-memory', passedAt: UP_NOW - 40 * UP_DAY_MS,
    });
    check('before any heard read lands, the callback renders UNVERIFIED: visible, unexpired, never actionable (Nov 17, 2026 audit fix)',
      (() => {
        const entries = proposals.trayEntries(store, UP_NOW);
        const j = entries[0]?.judgment;
        return entries.length === 1 && j.visible && !j.expired && !j.actionable && j.unverified === true;
      })());
    check('once a landed read confirms the story unheard, the callback stands actionable',
      (() => {
        const j = proposals.trayEntries(store, UP_NOW, new Set())[0].judgment;
        return j.actionable === true && j.unverified === false;
      })());
    check('no hours claim can expire it: months later, read landed, still unheard, still actionable',
      proposals.trayEntries(store, UP_NOW + 90 * UP_DAY_MS, new Set())[0].judgment.actionable === true);
    check('heard since — the entry renders expired: visible, never actionable',
      (() => {
        const j = proposals.judgeTrayRecord(
          proposals.loadProposalRecords(store)[0], UP_NOW, new Set(['beta museum']));
        return j.visible && j.expired && !j.actionable;
      })());
    check('an unrelated heard set leaves it actionable',
      proposals.judgeTrayRecord(proposals.loadProposalRecords(store)[0], UP_NOW, new Set(['other place']))
        .actionable === true);
    proposals.recordProposal(store, {
      placeId: 'pm-tacos', name: 'Beta Museum', kind: 'eat', primaryReason: 'open-now',
      closesAtMs: UP_NOW + 3_600_000, hoursFetchedAt: UP_NOW - 60_000, offeredAt: UP_NOW,
      sessionId: 'pm-sim', state: 'spoken', flavor: 'place', passedAt: null,
    });
    check('a PLACE entry is never expired by heard evidence — its hours alone judge it',
      (() => {
        const rec = proposals.loadProposalRecords(store).find(r => r.placeId === 'pm-tacos');
        const j = proposals.judgeTrayRecord(rec, UP_NOW, new Set(['beta museum']));
        return j.expired === false && j.actionable === true;
      })());
    check('a PLACE entry is never unverified either — the state is callback-only, read or no read',
      (() => {
        const rec = proposals.loadProposalRecords(store).find(r => r.placeId === 'pm-tacos');
        const j = proposals.judgeTrayRecord(rec, UP_NOW);
        return j.unverified === false && j.actionable === true;
      })());
    store.write(JSON.stringify([{
      placeId: 'legacy-place', name: 'Legacy', kind: 'eat', primaryReason: 'open-now',
      closesAtMs: null, hoursFetchedAt: UP_NOW, offeredAt: UP_NOW, sessionId: null, state: 'spoken',
    }]));
    check('a pre-flavor record (no flavor / passedAt fields) reads back as a place record',
      proposals.loadProposalRecords(store).length === 1 &&
      proposals.loadProposalRecords(store)[0].flavor === 'place' &&
      proposals.loadProposalRecords(store)[0].passedAt === null);
    resetLocalStorage();
  }

  suite('PM-3 freeform end to end: an empty pool arms a callback; it speaks once, trays, and resolves on the proposal vocabulary');
  {
    resetLocalStorage();
    const world = upWorld({ eventCandidates: [], driveRecords: [pmRecord()] });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000 }));
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 80 && tour.view().diagnostics.proposalsSpoken !== 1; i++) {
      await world.clock.advance(5_000);
    }
    const offered = world.eventsOf('proposal_offered');
    check('exactly one proposal was offered — the callback, flavor-tagged in the shared vocabulary',
      offered.length === 1 && offered[0].payload.place_id === 'memory:echo observatory' &&
      offered[0].payload.flavor === 'place-memory' && offered[0].payload.primary_reason === 'place-memory' &&
      offered[0].payload.candidate_kind === 'story' && offered[0].payload.sponsored === false &&
      offered[0].payload.detour_minutes === null,
      JSON.stringify(offered.map(e => e.payload)));
    check('the offer never sounded inside the first minute (the seam fences bind callbacks identically)',
      offered.length === 1 && offered[0].at >= 60_000, `at=${offered[0]?.at}`);
    check('proposal_playback filed with the flavor tag',
      world.eventsOf('proposal_playback').length === 1 &&
      world.eventsOf('proposal_playback')[0].payload.flavor === 'place-memory' &&
      world.eventsOf('proposal_playback')[0].payload.completed === true);
    check('the pending pick is the callback, tagged by source',
      tour.view().suggestion.pending?.placeId === 'memory:echo observatory' &&
      tour.view().suggestion.pending?.source === 'proposed');
    const records = proposals.loadProposalRecords(proposals.localProposalStore);
    check('the lifecycle record stands as a place-memory entry carrying the pass date',
      records.length === 1 && records[0].flavor === 'place-memory' && records[0].kind === 'story' &&
      records[0].passedAt === 0 && records[0].state === 'spoken',
      JSON.stringify(records));
    check('the tray entry is actionable once a landed read confirms it unheard, expired once heard',
      proposals.trayEntries(proposals.localProposalStore, world.clock.now(), new Set())[0].judgment.actionable === true &&
      proposals.trayEntries(proposals.localProposalStore, world.clock.now(), new Set(['echo observatory']))[0]
        .judgment.expired === true);
    check('resolving files proposal_outcome with the flavor — never suggestion_outcome',
      tour.resolveSuggestion('accepted') === true &&
      world.eventsOf('proposal_outcome').length === 1 &&
      world.eventsOf('proposal_outcome')[0].payload.flavor === 'place-memory' &&
      world.eventsOf('proposal_outcome')[0].payload.surface === 'drive' &&
      world.eventsOf('suggestion_outcome').length === 0);
    await world.clock.advance(120_000);
    check('the shared cap holds: the callback spent the drive\'s one proposal',
      world.eventsOf('proposal_offered').length === 1);
    tour.endTour();
  }

  suite('PM-4 the priority rule: with both flavors standing, the place proposal arms and the callback never fires');
  {
    resetLocalStorage();
    const world = upWorld({ driveRecords: [pmRecord()] });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000 }));
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 80 && tour.view().diagnostics.proposalsSpoken !== 1; i++) {
      await world.clock.advance(5_000);
    }
    const offered = world.eventsOf('proposal_offered');
    check('the offered proposal is the place pick, flavor place',
      offered.length === 1 && offered[0].payload.place_id === 'up-tacos' &&
      offered[0].payload.flavor === 'place',
      JSON.stringify(offered.map(e => e.payload)));
    check('resolving the place pick is accepted', tour.resolveSuggestion('accepted') === true);
    await world.clock.advance(120_000);
    check('no callback follows — one cap, spent by the place (a callback is evergreen; it waits for a later drive)',
      world.eventsOf('proposal_offered').length === 1);
    tour.endTour();
  }

  suite('PM-5 Driving with the flavor wired: total absence — no offers, no events, no tray records');
  {
    resetLocalStorage();
    const world = upWorld({ declaredMode: 'driving', eventCandidates: [], driveRecords: [pmRecord()] });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000 }));
    const tour = await startAt(world, audio, UTC);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(240_000);
    check('setup: story boundaries really happened on the Driving ride (the absence is not vacuous)',
      world.eventsOf('story_playback').length >= 3,
      `${world.eventsOf('story_playback').length}`);
    check('a Driving ride files zero proposal events even with drive records standing',
      proposalEvents(world).length === 0,
      JSON.stringify(proposalEvents(world).map(e => e.type)));
    check('and writes no tray records', proposals.loadProposalRecords(proposals.localProposalStore).length === 0);
    tour.endTour();
  }

  suite('PM-6 heard-at-speak in-engine: the callback place\'s own story sounds between selection and speech — dropped silently, cap unspent');
  {
    resetLocalStorage();
    // Gamma Pier is the shelf's third subject: armed at the
    // boundary before its own settle (after a first-minute
    // suppression cycle), its story sounds AT the speak
    // boundary — the settle files it heard before the seam
    // judges, so the re-judgment must drop the callback.
    const world = upWorld({ eventCandidates: [], driveRecords: [pmRecord({ owedSubjects: ['Gamma Pier'] })] });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000 }));
    const { tour } = await healthyOpening(world, audio);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(240_000);
    const dropped = world.eventsOf('proposal_dropped').filter(e => e.payload.flavor === 'place-memory');
    check('the heard-at-speak drop filed exactly once, with its reason and place',
      dropped.length === 1 && dropped[0].payload.reason === 'heard-at-speak' &&
      dropped[0].payload.place_id === 'memory:gamma pier',
      JSON.stringify(world.eventsOf('proposal_dropped').map(e => e.payload)));
    check('nothing was offered or sounded — the drop is silent by construction',
      world.eventsOf('proposal_offered').length === 0 && tour.view().diagnostics.proposalsSpoken === 0);
    check('no tray record was written for a callback never spoken',
      proposals.loadProposalRecords(proposals.localProposalStore).length === 0);
    tour.endTour();
  }

  // THE PARK, restored (Dec 2, 2026): the SG / UP / PM section
  // ran un-parked to exercise the machinery; everything after
  // this line runs in the shipped state again.
  routeMode.suggestionPark.parked = true;

  // ---------------------------------------------------------------
  // SP suites (Nov 16, 2026): the live-spend sub-cap, v16.2
  // Slice 8. The suggestion / current-events layer's Places
  // asks are charged an estimate against an on-device monthly
  // ledger; at the $10 pilot cap the asks stop and discovery
  // degrades to the hours cache — never silence, never a
  // fabricated claim. SP-1 pins the ledger + the shipped
  // constants, SP-2 governance at discovery under budget,
  // SP-3 the cap trip and the degraded serve, SP-4 the
  // crossing ask (in-flight completes) and the tour wiring.
  const SP_EST = liveSpend.LIVE_SPEND_POLICY.placesSearchNearbyMicroUsd;
  const SP_CAP = liveSpend.LIVE_SPEND_POLICY.monthlyCapMicroUsd;
  const spFill = (store, nowMs, microUsd, asks) =>
    store.write(JSON.stringify({ v: 1, months: { [liveSpend.spendMonthKey(nowMs)]: { microUsd, asks } } }));
  const spEvents = () => {
    const list = [];
    return { list, sink: (type, payload) => list.push({ type, payload }) };
  };

  suite('SP-1 the ledger: estimates accumulate, persist across governors, roll over with the month; the shipped constants are the pilot numbers');
  {
    check('the cap is the brief\'s $10/mo pilot sub-cap, in micro-USD', SP_CAP === 10_000_000, `${SP_CAP}`);
    check('one Places ask is estimated at the Enterprise + Atmosphere list: $0.040', SP_EST === 40_000, `${SP_EST}`);

    const NOV = new Date(2026, 10, 15, 12, 0, 0).getTime();
    const DEC = new Date(2026, 11, 15, 12, 0, 0).getTime();
    check('the month key is the device-local calendar month', liveSpend.spendMonthKey(NOV) === '2026-11' && liveSpend.spendMonthKey(DEC) === '2026-12');

    const store = ceMemStore();
    const gov = liveSpend.createSpendGovernor({ store, nowMs: NOV });
    const first = gov.beginPlacesAsk();
    check('a first ask dispatches and charges the estimate', first !== null && first.monthMicroUsd === SP_EST && first.monthAsks === 1);
    const second = gov.beginPlacesAsk();
    check('asks accumulate in integer micro-USD', second !== null && second.monthMicroUsd === 2 * SP_EST && second.monthAsks === 2);
    check('the month reads back through the ledger API', (() => {
      const m = liveSpend.monthSpend(store, NOV);
      return m.microUsd === 2 * SP_EST && m.asks === 2 && m.monthKey === '2026-11';
    })());

    const nextSession = liveSpend.createSpendGovernor({ store, nowMs: NOV });
    check('a new governor over the same store sees the standing total (persistence across sessions)',
      nextSession.monthMicroUsd() === 2 * SP_EST && nextSession.degraded() === false);

    spFill(store, NOV, SP_CAP, 250);
    check('a month standing at the cap is degraded, and further asks are refused',
      liveSpend.spendCapReached(store, NOV) === true && gov.beginPlacesAsk() === null);
    check('rollover: the new month starts at zero under the same ledger', (() => {
      const m = liveSpend.monthSpend(store, DEC);
      return m.microUsd === 0 && m.asks === 0 && liveSpend.spendCapReached(store, DEC) === false;
    })());
    const decGov = liveSpend.createSpendGovernor({ store, nowMs: DEC });
    check('rollover: December asks dispatch again, charged to December',
      decGov.beginPlacesAsk() !== null && liveSpend.monthSpend(store, DEC).microUsd === SP_EST &&
      liveSpend.monthSpend(store, NOV).microUsd === SP_CAP);

    const corrupt = ceMemStore();
    corrupt.write('not a ledger {');
    check('a corrupt ledger reads as empty and never blocks an ask',
      liveSpend.monthSpend(corrupt, NOV).microUsd === 0 &&
      liveSpend.createSpendGovernor({ store: corrupt, nowMs: NOV }).beginPlacesAsk() !== null);
  }

  suite('SP-2 governance at discovery: under budget the cap is invisible — asks dispatch, each is charged and filed');
  {
    const spendStore = ceMemStore();
    const ev = spEvents();
    let calls = 0;
    const counting = { fetchPlaces: async () => { calls += 1; return [ceRaw()]; } };
    const pool = await currentEvents.discoverEventCandidates([CE_ANCHOR], {
      nowMs: CE_NOW, provider: counting, match: CE_NO_MATCH, constraints: CE_NO_CONSTRAINTS,
      cache: null, spendStore, onSpendEvent: ev.sink,
    });
    check('the candidate still arrives, exactly as ungoverned discovery serves it', pool.length === 1 && pool[0].placeId === 'ce-place-1');
    check('one anchor is one dispatched ask', calls === 1, `calls=${calls}`);
    const asks = ev.list.filter(e => e.type === 'live_spend_ask');
    check('the ask is filed with its estimate and the running monthly total',
      asks.length === 1 && asks[0].payload.est_micro_usd === SP_EST && asks[0].payload.month_micro_usd === SP_EST &&
      asks[0].payload.cap_micro_usd === SP_CAP && asks[0].payload.surface === 'places-search-nearby',
      JSON.stringify(ev.list));
    check('no cap or degraded event fires under budget', ev.list.every(e => e.type === 'live_spend_ask'));
    check('the ledger holds the charge', liveSpend.monthSpend(spendStore, CE_NOW).microUsd === SP_EST);

    const two = await currentEvents.discoverEventCandidates(
      [CE_ANCHOR, { lat: 32.9, lng: -117.18, kind: 'destination' }],
      { nowMs: CE_NOW, provider: counting, match: CE_NO_MATCH, constraints: CE_NO_CONSTRAINTS, cache: null, spendStore, onSpendEvent: ev.sink },
    );
    check('a two-anchor discovery is two asks — the total is three estimates',
      calls === 3 && two.length === 1 && liveSpend.monthSpend(spendStore, CE_NOW).microUsd === 3 * SP_EST,
      `calls=${calls}`);
  }

  suite('SP-3 the cap trip: asks stop dispatching, discovery degrades to the freshness-gated cache, and the none-answer stays honest');
  {
    // Prime a cache through a live fetch on a solvent ledger.
    const cacheStore = ceMemStore();
    const solvent = ceMemStore();
    const primed = await currentEvents.discoverEventCandidates([CE_ANCHOR], {
      nowMs: CE_NOW, provider: ceProvider([ceRaw()]), match: CE_NO_MATCH, constraints: CE_NO_CONSTRAINTS,
      cache: cacheStore, spendStore: solvent,
    });
    check('the priming fetch lands a candidate and writes the cache', primed.length === 1 && currentEvents.loadHoursCache(cacheStore).has('ce-place-1'));

    // The same road on an exhausted ledger: the provider would
    // return a DIFFERENT place — it must never be asked.
    const capped = ceMemStore();
    spFill(capped, CE_NOW, SP_CAP, 250);
    const ev = spEvents();
    let calls = 0;
    const other = { fetchPlaces: async () => { calls += 1; return [ceRaw({ placeId: 'ce-other', name: 'Ce Other Eats' })]; } };
    const degraded = await currentEvents.discoverEventCandidates([CE_ANCHOR], {
      nowMs: CE_NOW, provider: other, match: CE_NO_MATCH, constraints: CE_NO_CONSTRAINTS,
      cache: cacheStore, spendStore: capped, onSpendEvent: ev.sink,
    });
    check('at the cap the provider is never dispatched', calls === 0, `calls=${calls}`);
    check('degradation serves the cached candidate — the channel keeps answering from what it has',
      degraded.length === 1 && degraded[0].placeId === 'ce-place-1', JSON.stringify(degraded.map(c => c.placeId)));
    check('the cap-trip is filed, and the degraded serve is filed once with its reason code',
      ev.list.filter(e => e.type === 'live_spend_capped').length === 1 &&
      ev.list.filter(e => e.type === 'live_spend_degraded').length === 1 &&
      ev.list.find(e => e.type === 'live_spend_degraded').payload.reason === 'spend-cap',
      JSON.stringify(ev.list));
    check('no ask is charged for a dispatch that never happened', liveSpend.monthSpend(capped, CE_NOW).microUsd === SP_CAP);

    // Degraded with nothing cached: an empty pool, and the
    // composer's honest none — never an invented place.
    const ev2 = spEvents();
    const empty = await currentEvents.discoverEventCandidates([CE_ANCHOR], {
      nowMs: CE_NOW, provider: other, match: CE_NO_MATCH, constraints: CE_NO_CONSTRAINTS,
      cache: ceMemStore(), spendStore: capped, onSpendEvent: ev2.sink,
    });
    const noneAnswer = suggestions.composeSuggestion(empty, { intent: 'food', nowMs: CE_NOW });
    check('an empty degraded pool composes the honest pool-empty none-answer',
      empty.length === 0 && noneAnswer.kind === 'none' && noneAnswer.reasonCodes[0] === 'pool-empty');

    // Degraded with only STALE cache: freshness still binds —
    // the cap never licenses a stale "open now".
    const staleCache = ceMemStore();
    staleCache.write(JSON.stringify({
      v: 1,
      entries: { 'ce-place-1': ceRaw({ hours: ceHours({ fetchedAt: CE_NOW - 8 * CE_DAY_MS }) }) },
    }));
    const stale = await currentEvents.discoverEventCandidates([CE_ANCHOR], {
      nowMs: CE_NOW, provider: other, match: CE_NO_MATCH, constraints: CE_NO_CONSTRAINTS,
      cache: staleCache, spendStore: capped,
    });
    check('a stale cached record stays ineligible in degradation — no fabricated open-now', stale.length === 0);
  }

  suite('SP-4 the crossing ask: an ask dispatched under the cap completes and counts; the next is refused — and the tour files spend on its emit path');
  {
    // One ask of headroom left in the month.
    const spendStore = ceMemStore();
    spFill(spendStore, CE_NOW, SP_CAP - SP_EST, 249);
    const ev = spEvents();
    let calls = 0;
    const counting = { fetchPlaces: async () => { calls += 1; return [ceRaw()]; } };
    const pool = await currentEvents.discoverEventCandidates(
      [CE_ANCHOR, { lat: 32.9, lng: -117.18, kind: 'destination' }],
      { nowMs: CE_NOW, provider: counting, match: CE_NO_MATCH, constraints: CE_NO_CONSTRAINTS, cache: null, spendStore, onSpendEvent: ev.sink },
    );
    check('the crossing ask dispatches and its results serve — in-flight is never recalled',
      calls === 1 && pool.length === 1 && pool[0].placeId === 'ce-place-1', `calls=${calls}`);
    check('the crossing charge lands: the month stands exactly at the cap',
      liveSpend.monthSpend(spendStore, CE_NOW).microUsd === SP_CAP);
    check('the second anchor is refused at dispatch and the degraded serve is filed',
      ev.list.filter(e => e.type === 'live_spend_capped').length === 1 &&
      ev.list.filter(e => e.type === 'live_spend_degraded').length === 1,
      JSON.stringify(ev.list));
    const gov = liveSpend.createSpendGovernor({ store: spendStore, nowMs: CE_NOW });
    check('from the cap on, the governor reports degraded and refuses every further ask',
      gov.degraded() === true && gov.beginPlacesAsk() === null);

    // The freeform wiring: the pool refresh hands discovery a
    // spend sink on the engine's own emit path (the harness
    // seam fakes the network edge, so the wiring is what is
    // pinned here; discovery-level filing is SP-2/SP-3).
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: ['Balboa Park'],
      eventCandidates: [],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    await world.clock.advance(40_000);
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(10_000);
    const sink = world.eventCandidateCalls[0]?.opts.onSpendEvent;
    check('the refresh passes a spend-event sink into discovery', typeof sink === 'function',
      JSON.stringify(Object.keys(world.eventCandidateCalls[0]?.opts ?? {})));
    sink('live_spend_ask', { surface: 'places-search-nearby', est_micro_usd: SP_EST, month_micro_usd: SP_EST, cap_micro_usd: SP_CAP });
    check('the sink files on the tour\'s emit path, payload intact',
      world.eventsOf('live_spend_ask').length === 1 && world.eventsOf('live_spend_ask')[0].payload.month_micro_usd === SP_EST);
    tour.endTour();
  }

  // ---------------------------------------------------------------
  // DS suites (Nov 18, 2026): the duo split, v16.2 Slice 9.5.
  // The pure machinery under true mid-story Earl insertion:
  // the silence scan over decoded PCM (audioFinish) and the
  // snap decision (duo.pickDuoSplitSec). The staging and
  // playback halves are pinned in the route harness (DUO-22+);
  // here: a split point is only ever chosen inside a verified
  // silence near the seam estimate, at its midpoint, never
  // close enough to an edge to leave a sliver half.
  const pcmOf = segments => {
    const sr = 1000;
    const total = Math.round(segments.reduce((s, [sec]) => s + sec, 0) * sr);
    const ch = new Float32Array(total);
    let at = 0;
    for (const [sec, amp] of segments) {
      const n = Math.round(sec * sr);
      for (let i = 0; i < n && at + i < total; i++) ch[at + i] = amp;
      at += n;
    }
    return { sampleRate: sr, channels: [ch] };
  };

  suite('DS-1 the silence scan: sentence pauses are found, stop gaps and unbroken speech are not silences');
  {
    const spans = audioFinish.findSilenceSpans(pcmOf([[2, 0.2], [0.5, 0], [1.5, 0.2]]));
    check('a half-second pause between speech is one span, located at the pause',
      spans.length === 1 && Math.abs(spans[0].startSec - 2) <= 0.03 && Math.abs(spans[0].endSec - 2.5) <= 0.03,
      JSON.stringify(spans));
    check('a 0.1 s gap is below the span floor — no span',
      audioFinish.findSilenceSpans(pcmOf([[1, 0.2], [0.1, 0], [1, 0.2]])).length === 0);
    check('unbroken speech has no silences',
      audioFinish.findSilenceSpans(pcmOf([[3, 0.2]])).length === 0);
    const edge = audioFinish.findSilenceSpans(pcmOf([[1, 0]]));
    check('a fully quiet file is one edge-to-edge span (the picker, not the scan, fences edges)',
      edge.length === 1 && edge[0].startSec === 0 && Math.abs(edge[0].endSec - 1) <= 0.03,
      JSON.stringify(edge));
  }

  suite('DS-2 the snap decision: nearest qualifying silence midpoint, inside the window, never a sliver');
  {
    const seam = { seamCharsBefore: 867, totalChars: 1530, totalSec: 120 };
    check('the seam estimate (56.7% of 120 s = 68.0) snaps to the silence midpoint',
      duo.pickDuoSplitSec({ ...seam, silences: [{ startSec: 67.4, endSec: 68.6 }] }) === 68);
    check('of two silences in the window, the nearer midpoint wins',
      duo.pickDuoSplitSec({ ...seam, silences: [{ startSec: 64.5, endSec: 65.5 }, { startSec: 67.4, endSec: 68.6 }] }) === 68);
    check('a silence outside the snap window is not a split',
      duo.pickDuoSplitSec({ ...seam, silences: [{ startSec: 5, endSec: 6 }] }) === null);
    check('a sub-floor silence at the estimate is not a split',
      duo.pickDuoSplitSec({ ...seam, silences: [{ startSec: 67.9, endSec: 68.05 }] }) === null);
    check('a snap that would leave a sliver at either edge is refused',
      duo.pickDuoSplitSec({ ...seam, silences: [{ startSec: 9.5, endSec: 10.5 }] }) === null &&
      duo.pickDuoSplitSec({ ...seam, silences: [{ startSec: 109.5, endSec: 110.5 }] }) === null);
    check('degenerate inputs refuse: no chars, no duration',
      duo.pickDuoSplitSec({ seamCharsBefore: 0, totalChars: 0, totalSec: 120, silences: [{ startSec: 59, endSec: 61 }] }) === null &&
      duo.pickDuoSplitSec({ seamCharsBefore: 10, totalChars: 100, totalSec: 0, silences: [{ startSec: 59, endSec: 61 }] }) === null);
  }

  // ---------------------------------------------------------------
  // DS-3 (Nov 19, 2026): the Earl rework — the phone-frame
  // persona constants and the fourth-wall ration, at the pure
  // level. The pass-level behavior (unconditional intro, every
  // seam, allocation order, capture seats) is pinned in the
  // route harness (DUO-30+); here: the cap is a third, the
  // moves vocabulary carries the rename, the frame ration
  // validates like the concession, and the refreshed bank and
  // intro variants are the specced sizes.
  suite('DS-3 the Earl rework: phone-frame persona constants and the frame ration');
  {
    check('the share cap is a third (Nov 19 rework §3.4)',
      duo.DUO_SHARE_CAP === 0.33);
    check('the rations coexist: ≤2 frame breaks beyond the intro, ≤1 concession',
      duo.DUO_MAX_FRAME_BREAKS === 2 && duo.DUO_MAX_CONCESSIONS === 1);
    const framed = duo.parseDuoLines(JSON.stringify([
      { role: 'setup', move: 'question', text: 'I live in a phone, apparently.', frame: true },
      { role: 'turn', move: 'old-man-beat', text: 'He can pause me. Rude.', frame: true },
      { role: 'verdict', move: 'verdict', text: 'A third break is over the ration.', frame: true },
    ]), duo.emptyDuoState());
    check('frame lines validate against the ration: two survive a parse, the third drops',
      framed.length === 2 && framed.every(l => l.frame === true));
    check('a frame line with the ration spent is dropped; an unflagged line is untouched by it',
      duo.parseDuoLines(JSON.stringify([{ role: 'verdict', move: 'verdict', text: 'One more.', frame: true }]),
        { ...duo.emptyDuoState(), frameBreaksUsed: 2 }).length === 0 &&
      duo.parseDuoLines(JSON.stringify([{ role: 'verdict', move: 'verdict', text: 'No flag here.' }]),
        { ...duo.emptyDuoState(), frameBreaksUsed: 2 }).length === 1);
    const bridgeBank = duoPersona.bankLinesFor('bridge');
    check('the bridge bank is refreshed to 12 lines, exactly 4 of them frame-flagged, all inside the char cap',
      bridgeBank.length === 12 &&
      bridgeBank.filter(l => l.frame).length === 4 &&
      duoPersona.EARL_BANK_LINES.every(l => l.text.length <= 140));
    check('the intro variants are four distinct standing lines inside the char cap',
      duoPersona.EARL_INTRO_VARIANTS.length === 4 &&
      new Set(duoPersona.EARL_INTRO_VARIANTS).size === 4 &&
      duoPersona.EARL_INTRO_VARIANTS.every(t => t.length <= 140));
    check('the render profile and generation instruction carry the phone frame and the renamed move',
      duoPersona.earlRenderPayload('Test line.').includes('lives in the phone with Miles') &&
      duoPersona.earlRenderPayload('Test line.').endsWith('Test line.') &&
      duoPersona.DUO_GENERATION_INSTRUCTION.includes('"old-man-beat"') &&
      !duoPersona.DUO_GENERATION_INSTRUCTION.includes('"anachronism"'));
  }

  // ---------------------------------------------------------- WF: welcome-fix batch (Nov 28, 2026)
  // Erik's ruling after the Nov 27 drive diagnosis: all four
  // library welcomes on that drive died 'welcome-stale' at
  // dequeue (centroid geometry × instantaneous GPS speed),
  // the SR-52 corridor story was displaced twice in 18 s by
  // live welcomes and then died 'segment-exit', and tour 2
  // offered zero corridors in 6.5 min of highway driving.
  // WF-1..WF-5 replay those shapes against the fixes:
  // boundary judging + smoothed/floored judge speed (WF-1,
  // WF-2a), stale → pass-by conversion without burning the
  // place (WF-2b), committed-corridor displacement
  // protection (WF-3), the corridor candidate path itself
  // (WF-4), and the Half-2 entry-variant contract (WF-5).

  suite('WF-1 standing start: the opening library welcome survives judgment at speed ≈ 0 (Nov 27 University City replay)');
  {
    // Field shape: the tour started 1,701 m from the UC intro
    // anchor; the car had just begun to move (speed ≈ 0) when
    // the shelf fallback was offered and judged the same
    // second — reach = ~149 s × ~0 m/s ≈ 0 under the old law.
    // Under the boundary law the driver is INSIDE the place
    // (the start area itself): boundary distance 501 m, and
    // the judge's floored smoothed speed (5 m/s before the
    // first welcome sounds) prices the telling at ~745 m.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: [{
        name: 'University City',
        text: 'The banked intro to University City, its streets and its story. '.repeat(30),
      }],
    });
    // Live generation hangs: the opening welcome falls back
    // to the shelf row, as it did in the field.
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME')) return new Promise(() => {});
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 12_000 }));
    const startPos = { lat: UTC.lat + 1701 / 111_320, lng: UTC.lng };
    const tour = await startAt(world, audio, startPos, 0, 180);
    await world.clock.advance(90_000);
    const pb = playbacksFor(world, 'welcome:university city');
    check('the opening shelf welcome sounded from a standing start', pb.some(p => p.payload.sounded),
      JSON.stringify(pb.map(p => p.payload)));
    check('no welcome_stale_dropped filed', world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    check('the heard ledger filed the welcome', world.heard.includes('Welcome to University City'),
      world.heard.join(' | '));
    tour.endTour();
  }

  // Shared geometry for WF-2: SR-52's Tierrasanta crossing.
  // The intro pin is the field centroid (32.825, -117.095);
  // the drive line runs east along lat 32.8465 (the freeway's
  // own latitude there), so the centroid sits ~2.4 km south —
  // abeam, never ahead — and centroid distance runs
  // 2.4–3.9 km for the whole crossing, exactly the shape no
  // centroid test can pass.
  const wf2Path = { lat: 32.8465, centroid: { lat: 32.825, lng: -117.095 } };
  const wf2Intro = {
    name: 'Tierrasanta',
    lat: wf2Path.centroid.lat,
    lng: wf2Path.centroid.lng,
    text: 'The banked intro to Tierrasanta, its mesa streets and canyon fingers. '.repeat(31),
  };
  const wf2Drive = async (world, tour, fromLng, toLng, speedMps = 28) => {
    // Step east in ~140 m fixes (5 s at 28 m/s) until toLng.
    let lng = fromLng;
    while (lng < toLng) {
      await world.clock.advance(5_000);
      lng = Math.min(toLng, lng + (speedMps * 5) / 96_500);
      tour.onPosition({ lat: wf2Path.lat, lng, speedMps, headingDeg: 90 });
    }
    return lng;
  };

  suite('WF-2a freeway crossing: a welcome queued behind a long story SOUNDS while the crossing is in progress (Nov 27 Tierrasanta replay)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: 'Balboa Park', lat: wf2Path.lat, lng: -117.128 }],
      intros: [wf2Intro],
      area: { neighborhood: 'Kearny Mesa', city: 'San Diego' },
    });
    // Balboa is the long story ahead of the welcome: 45 s of
    // channel while the driver crosses at 28 m/s (~1.3 km of
    // queue wait — the welcome dequeues mid-crossing, ~2.5 km
    // from the centroid, where the old capped centroid law
    // (1,500 m) killed it).
    const audio = new FakeAudio(world.clock, ({ cls, src }) => ({
      action: 'ok',
      durationMs: typeof src === 'string' && src.includes('balboa-park') ? 45_000 : (DUR[cls] ?? 5000),
    }));
    const { tour } = await healthyOpening(world, audio, { lat: wf2Path.lat, lng: -117.131 }, 28);
    world.candidates = [makeCandidate('Balboa Park', { lat: wf2Path.lat, lng: -117.128 })];
    await wf2Drive(world, tour, -117.131, -117.128, 28);
    for (let i = 0; i < 24 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the long story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    world.candidates = [];
    // Enter Tierrasanta ~3,053 m from its centroid (the
    // field's offer distance): the welcome registers owed and
    // waits behind Balboa.
    world.area = { neighborhood: 'Tierrasanta', city: 'San Diego' };
    tour.onPosition({ lat: wf2Path.lat, lng: -117.1147, speedMps: 28, headingDeg: 90 });
    await world.clock.advance(3_000);
    check('the Tierrasanta welcome waits behind the long story',
      tour.view().upNext === 'Welcome to Tierrasanta', `upNext=${tour.view().upNext}`);
    // Cross on: Balboa ends ~45 s in; the welcome dequeues
    // still inside Tierrasanta, centroid abeam.
    await wf2Drive(world, tour, -117.1147, -117.1016, 28);
    await world.clock.advance(60_000);
    const pb = playbacksFor(world, 'welcome:tierrasanta');
    check('the welcome sounded inside its crossing', pb.some(p => p.payload.sounded),
      JSON.stringify(pb.map(p => p.payload)));
    check('no welcome_stale_dropped filed', world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    check('no conversion was needed', world.eventsOf('welcome_converted_passby').length === 0,
      JSON.stringify(world.eventsOf('welcome_converted_passby').map(e => e.payload)));
    check('the heard ledger filed the welcome', world.heard.includes('Welcome to Tierrasanta'),
      world.heard.join(' | '));
    tour.endTour();
  }

  suite('WF-2b freeway crossing outlasted: the stale welcome CONVERTS to a pass-by instead of burning the place (Nov 27 Tierrasanta, the long-queue branch)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: 'Balboa Park', lat: wf2Path.lat, lng: -117.128 }],
      intros: [wf2Intro],
      area: { neighborhood: 'Kearny Mesa', city: 'San Diego' },
    });
    // A 131 s story ahead of the welcome (the field's I-5
    // corridor length): the crossing ends before the channel
    // frees, so at dequeue the driver has exited — the
    // arrival telling is stale, and the conversion is the
    // outcome the ruling promises.
    const audio = new FakeAudio(world.clock, ({ cls, src }) => ({
      action: 'ok',
      durationMs: typeof src === 'string' && src.includes('balboa-park') ? 131_000 : (DUR[cls] ?? 5000),
    }));
    const { tour } = await healthyOpening(world, audio, { lat: wf2Path.lat, lng: -117.131 }, 28);
    world.candidates = [makeCandidate('Balboa Park', { lat: wf2Path.lat, lng: -117.128 })];
    await wf2Drive(world, tour, -117.131, -117.128, 28);
    for (let i = 0; i < 24 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the 131 s story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    world.candidates = [];
    world.area = { neighborhood: 'Tierrasanta', city: 'San Diego' };
    tour.onPosition({ lat: wf2Path.lat, lng: -117.1147, speedMps: 28, headingDeg: 90 });
    await world.clock.advance(3_000);
    check('the Tierrasanta welcome waits behind the long story',
      tour.view().upNext === 'Welcome to Tierrasanta', `upNext=${tour.view().upNext}`);
    // Cross the rest of Tierrasanta and out the far side: the
    // area resolves onward (Scripps Ranch) while the welcome
    // still waits — a shelf welcome does not convert in the
    // queue (checkpoint 3 is the live lane's); its conversion
    // comes at the stale settle. (Long fixes, D12-1 style:
    // the crossing's shape is what matters, and the exit must
    // resolve well inside Balboa's 131 s.)
    tour.onPosition({ lat: wf2Path.lat, lng: -117.100, speedMps: 28, headingDeg: 90 });
    await world.clock.advance(15_000);
    tour.onPosition({ lat: wf2Path.lat, lng: -117.085, speedMps: 28, headingDeg: 90 });
    await world.clock.advance(15_000);
    world.area = { neighborhood: 'Scripps Ranch', city: 'San Diego' };
    tour.onPosition({ lat: wf2Path.lat, lng: -117.078, speedMps: 28, headingDeg: 90 });
    await world.clock.advance(10_000);
    // Balboa ends; the welcome is judged exited-stale, and
    // the settle converts it.
    await world.clock.advance(240_000);
    const stale = world.eventsOf('welcome_stale_dropped').filter(e => e.payload.subject === 'welcome:tierrasanta');
    check('the stale judgment filed honestly (welcome_stale_dropped ×1)', stale.length === 1,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    const conv = world.eventsOf('welcome_converted_passby').filter(e => e.payload.subject === 'welcome:tierrasanta');
    check('welcome_converted_passby fired for the stale welcome', conv.length === 1,
      JSON.stringify(world.eventsOf('welcome_converted_passby').map(e => e.payload)));
    const pb = playbacksFor(world, 'welcome:tierrasanta');
    check('a Tierrasanta telling sounded (the conversion)', pb.some(p => p.payload.sounded),
      JSON.stringify(pb.map(p => p.payload)));
    check('the arrival audio itself never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('tierrasanta')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('hearing the conversion spent the place (heard ledger filed)',
      world.heard.includes('Welcome to Tierrasanta'), world.heard.join(' | '));
    check('no story_dropped filed for the welcome (discharge discipline preserved)',
      dropsFor(world, 'welcome:tierrasanta').length === 0,
      JSON.stringify(dropsFor(world, 'welcome:tierrasanta').map(d => d.payload)));
    tour.endTour();
  }

  suite('WF-3 committed corridor: a live welcome cannot displace a corridor story holding the waiting slot (Nov 27 SR-52 replay)');
  {
    resetLocalStorage();
    const { seg, mid } = fp7Seg();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Alpha Park', { lat: seg.polyline[0].lat, lng: seg.polyline[0].lng, distanceM: 100 })],
      library: [
        { name: 'Alpha Park', lat: seg.polyline[0].lat, lng: seg.polyline[0].lng },
        seg.displayName,
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 90_000, synth: 12_000 }));
    const tour = await startAt(world, audio, seg.polyline[0], 8, mid.heading);
    const labels = watchLabels(world, tour);
    await world.clock.advance(40_000); // Alpha playing (90 s)
    tour.onPosition({ lat: mid.lat, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
    await world.clock.advance(3_000);
    check('corridor story holds the waiting slot', tour.view().upNext === seg.displayName,
      `upNext=${tour.view().upNext}`);
    // The Nov 27 contest: a LIVE welcome (Alcott Estates —
    // no shelf row, so the owed serve generates) is offered
    // priority against the corridor waiter, twice over in
    // the field. Here it must pend, not displace.
    world.area = { neighborhood: 'Alcott Estates', city: 'San Diego' };
    tour.onPosition({ lat: mid.lat + 0.004, lng: mid.lng, speedMps: 27, headingDeg: mid.heading });
    await world.clock.advance(20_000);
    const corridorDrops = dropsFor(world, `corridor:${seg.id}`);
    check('no displacement drop for the corridor story', corridorDrops.length === 0,
      JSON.stringify(corridorDrops.map(d => d.payload)));
    check('corridor story still holds the slot', tour.view().upNext === seg.displayName,
      `upNext=${tour.view().upNext}`);
    await world.clock.advance(300_000);
    check('the corridor story sounded', labels.includes(seg.displayName), labels.join(','));
    check('the welcome sounded after the corridor (pended, not lost)',
      labels.indexOf('Welcome to Alcott Estates') > labels.indexOf(seg.displayName),
      labels.join(','));
    tour.endTour();
  }

  suite('WF-4a corridor candidate path: a fresh tour on SR-52 East at freeway pace IS offered its corridor stories (the Nov 27 tour-2 path, shelf banked)');
  {
    resetLocalStorage();
    const segA = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-52-eb-clairemont-kearny-mesa');
    const segB = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-52-eb-kearny-mesa-tierrasanta');
    const world = makeWorld(Tour, {
      candidates: [],
      library: [segA.displayName, segB.displayName],
      area: { neighborhood: 'Clairemont', city: 'San Diego' },
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 60_000, synth: 12_000 }));
    const start = segA.polyline[0];
    const tour = await startAt(world, audio, start, 8, 90);
    await world.clock.advance(40_000); // opening complete
    // Drive both segments' polylines at 25 m/s, fixes every
    // ~50 m with the leg's own heading.
    const driveSeg = async seg => {
      for (let i = 1; i < seg.polyline.length; i++) {
        const a = seg.polyline[i - 1];
        const b = seg.polyline[i];
        const legM = Math.hypot((b.lat - a.lat) * 111_320, (b.lng - a.lng) * 96_500);
        const heading = ((Math.atan2((b.lng - a.lng) * 96_500, (b.lat - a.lat) * 111_320) * 180) / Math.PI + 360) % 360;
        const steps = Math.max(1, Math.round(legM / 50));
        for (let sIdx = 1; sIdx <= steps; sIdx++) {
          const t = sIdx / steps;
          tour.onPosition({
            lat: a.lat + (b.lat - a.lat) * t,
            lng: a.lng + (b.lng - a.lng) * t,
            speedMps: 25,
            headingDeg: heading,
          });
          await world.clock.advance(2_000);
        }
      }
    };
    await driveSeg(segA);
    await driveSeg(segB);
    await world.clock.advance(10_000);
    const corridorPlayed = world.eventsOf('story_played').filter(e => e.payload.source === 'corridor');
    check('a corridor story was offered on the SR-52 East path',
      corridorPlayed.length >= 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the offered segment is one of the two driven',
      corridorPlayed.some(e => e.payload.subject === `corridor:${segA.id}` || e.payload.subject === `corridor:${segB.id}`),
      JSON.stringify(corridorPlayed.map(e => e.payload.subject)));
    tour.endTour();
  }

  suite('WF-4b corridor candidate path: with NO banked row for the segment, the serve files corridor_no_banked_row once — the Nov 27 silence, made visible');
  {
    resetLocalStorage();
    const segA = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-52-eb-clairemont-kearny-mesa');
    const world = makeWorld(Tour, {
      candidates: [],
      library: [], // the shelf holds nothing for the segment
      area: { neighborhood: 'Clairemont', city: 'San Diego' },
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 60_000, synth: 12_000 }));
    const tour = await startAt(world, audio, segA.polyline[0], 8, 90);
    await world.clock.advance(40_000);
    for (let i = 1; i < segA.polyline.length; i++) {
      const a = segA.polyline[i - 1];
      const b = segA.polyline[i];
      const heading = ((Math.atan2((b.lng - a.lng) * 96_500, (b.lat - a.lat) * 111_320) * 180) / Math.PI + 360) % 360;
      tour.onPosition({ lat: b.lat, lng: b.lng, speedMps: 25, headingDeg: heading });
      await world.clock.advance(2_000);
    }
    await world.clock.advance(10_000);
    const noRow = world.eventsOf('corridor_no_banked_row').filter(e => e.payload.segment_id === segA.id);
    check('corridor_no_banked_row filed exactly once for the matched segment', noRow.length === 1,
      JSON.stringify(world.eventsOf('corridor_no_banked_row').map(e => e.payload)));
    check('no corridor story was offered (the family was empty)',
      world.eventsOf('story_played').filter(e => e.payload.source === 'corridor').length === 0,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();
  }

  suite('WF-5a entry variant contract: at approach the ORIGINAL welcome serves, not the entry variant');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['Old Town'],
      entryIntros: ['Old Town'],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 30_000, synth: 12_000 }));
    const { tour } = await healthyOpening(world, audio);
    // Enter Old Town and stay at the entry point: the serve
    // happens at approach, so the original (plain — no greet
    // row banked here) is the variant that serves.
    world.area = { neighborhood: 'Old Town', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.004, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const played = world.eventsOf('story_played').filter(e => e.payload.subject === 'welcome:old town');
    check('the original intro served at approach (angle neighborhood_intro)',
      played.length === 1 && played[0].payload.angle === 'neighborhood_intro',
      JSON.stringify(played.map(e => e.payload)));
    check('the welcome sounded', playbacksFor(world, 'welcome:old town').some(p => p.payload.sounded),
      JSON.stringify(playbacksFor(world, 'welcome:old town').map(p => p.payload)));
    tour.endTour();
  }

  suite('WF-5b entry variant contract: deep inside, the ENTRY variant serves — entry-anchored, sounding across the crossing — and hearing it spends the place');
  {
    resetLocalStorage();
    // The centroid pin sits ~3 km south of the drive line:
    // the original, judged from its centroid, could not
    // sound here at freeway pace (the Nov 27 disease). The
    // entry variant's anchor is the entry point itself.
    const driveLat = UTC.lat + 0.027; // ~3,005 m north of the intro pin
    const world = makeWorld(Tour, {
      candidates: [],
      intros: [{ name: 'Old Town', lat: UTC.lat, lng: UTC.lng }],
      entryIntros: [{ name: 'Old Town', lat: UTC.lat, lng: UTC.lng }],
      area: { neighborhood: 'Mission Valley', city: 'San Diego' },
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 30_000, synth: 12_000 }));
    // Start 445 m south of the drive line so the entry fix
    // below clears trackNeighborhood's ≥300 m re-resolution
    // step and the Old Town entry genuinely registers there.
    const { tour } = await healthyOpening(world, audio, { lat: driveLat - 0.004, lng: UTC.lng }, 27);
    // Cross into Old Town at the drive line; the entry
    // registers at this fix, and the driver is ALREADY deep
    // inside by the time the serve reads the position (the
    // second fix lands in the same tick, before the async
    // serve can choose its variant).
    world.area = { neighborhood: 'Old Town', city: 'San Diego' };
    tour.onPosition({ lat: driveLat, lng: UTC.lng, speedMps: 27, headingDeg: 0 });
    tour.onPosition({ lat: driveLat + 1500 / 111_320, lng: UTC.lng, speedMps: 27, headingDeg: 0 });
    await world.clock.advance(5_000);
    const played = world.eventsOf('story_played').filter(e => e.payload.subject === 'welcome:old town');
    check('the entry variant served (angle neighborhood_intro_entry)',
      played.length === 1 && played[0].payload.angle === 'neighborhood_intro_entry',
      JSON.stringify(played.map(e => e.payload)));
    // Run on north at freeway pace: the variant, judged from
    // its entry anchor in the entry register, sounds across
    // the crossing window.
    for (let i = 0; i < 10; i++) {
      await world.clock.advance(5_000);
      tour.onPosition({ lat: driveLat + (1500 + i * 135) / 111_320, lng: UTC.lng, speedMps: 27, headingDeg: 0 });
    }
    await world.clock.advance(60_000);
    check('the entry variant sounded', playbacksFor(world, 'welcome:old town').some(p => p.payload.sounded),
      JSON.stringify(playbacksFor(world, 'welcome:old town').map(p => p.payload)));
    check('no welcome_stale_dropped filed', world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    // Family spend: leave and re-enter — no second welcome
    // of any variant is owed for the place this drive.
    world.area = { neighborhood: 'Mission Valley', city: 'San Diego' };
    tour.onPosition({ lat: driveLat + 0.01, lng: UTC.lng, speedMps: 27, headingDeg: 0 });
    await world.clock.advance(10_000);
    world.area = { neighborhood: 'Old Town', city: 'San Diego' };
    tour.onPosition({ lat: driveLat + 0.004, lng: UTC.lng, speedMps: 27, headingDeg: 180 });
    await world.clock.advance(60_000);
    check('re-entry serves no second welcome (the variant spent the place)',
      world.eventsOf('story_played').filter(e => e.payload.subject === 'welcome:old town').length === 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();
  }

  // ---------------------------------------------------------- PF: the pause fix (Nov 30, 2026)
  // Erik's correction governs the scope: he does not pause —
  // he LEAVES the site mid-tour and comes back to a tour that
  // is paused on paper, or claims playing in silence. PF-1
  // replays the leave-and-return shapes against the return-path
  // reconciliation; PF-2 pins the stall cover's respect for a
  // listener pause. (PF-3, the route guard-pause buttons, is a
  // pure view function — it lives in the route harness.)
  suite('PF-1a return reconciliation: the platform paused the element mid-story — the return resumes the sound in place');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], library: ['Bravo Library'] });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 60_000 }));
    const { tour } = await healthyOpening(world, audio);
    world.candidates = [makeCandidate('Bravo Library')];
    tour.onPosition({ lat: UTC.lat + 0.0025, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    check('library story sounding before the leave', tour.view().nowPlaying?.label === 'Bravo Library', tour.view().nowPlaying?.label ?? '-');
    // A return with nothing wrong is a no-op: no event, no replay.
    await tour.reconcileOnReturn();
    check('a healthy return reconciles nothing', world.eventsOf('playback_reconciled_return').length === 0,
      JSON.stringify(world.eventsOf('playback_reconciled_return').map(e => e.payload)));
    // Leave without pausing: the platform stops the element
    // and fires nothing — the app still believes it is playing.
    audio.simulateElementLoss('paused');
    const playsBefore = audio.log.length;
    await tour.reconcileOnReturn();
    const rec = world.eventsOf('playback_reconciled_return');
    check('reconciliation filed exactly once', rec.length === 1, JSON.stringify(rec.map(e => e.payload)));
    check('divergence kind is element-paused', rec[0]?.payload.kind === 'element-paused', JSON.stringify(rec[0]?.payload));
    check('recovered in place', rec[0]?.payload.action === 'resumed-in-place' && rec[0]?.payload.recovered === true, JSON.stringify(rec[0]?.payload));
    check('the same source plays again (no reload, no restart)', audio.log.length === playsBefore + 1 && audio.log[audio.log.length - 1].cls === 'library',
      JSON.stringify(audio.log.slice(playsBefore).map(e => e.cls)));
    check('the story is still the one playing', tour.view().nowPlaying?.label === 'Bravo Library', tour.view().nowPlaying?.label ?? '-');
    check('the element agrees it is playing', audio.elementState().paused === false);
    tour.endTour();
  }
  suite('PF-1b return reconciliation: the platform discarded the element’s resource — the current item restarts cleanly');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], library: ['Bravo Library'] });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 60_000 }));
    const { tour } = await healthyOpening(world, audio);
    world.candidates = [makeCandidate('Bravo Library')];
    tour.onPosition({ lat: UTC.lat + 0.0025, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    check('library story sounding before the leave', tour.view().nowPlaying?.label === 'Bravo Library', tour.view().nowPlaying?.label ?? '-');
    audio.simulateElementLoss('discarded');
    const playsBefore = audio.log.length;
    await tour.reconcileOnReturn();
    const rec = world.eventsOf('playback_reconciled_return');
    check('divergence kind is element-no-source', rec.length === 1 && rec[0]?.payload.kind === 'element-no-source', JSON.stringify(rec.map(e => e.payload)));
    check('the item was redriven and recovered', rec[0]?.payload.action === 'redriven' && rec[0]?.payload.recovered === true, JSON.stringify(rec[0]?.payload));
    check('the story source plays again after the loss', audio.log.slice(playsBefore).some(e => e.cls === 'library'),
      JSON.stringify(audio.log.slice(playsBefore).map(e => e.cls)));
    check('the element holds the story source again', typeof audio.src === 'string' && audio.src.includes('library/'), String(audio.src));
    check('no second story_played for the recovered item (one commitment)', world.eventsOf('story_played').filter(e => e.payload.subject === 'bravo library').length === 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();
  }
  suite('PF-1c return reconciliation under the interruption banner: a discarded resource is re-primed, and the Resume tap sounds');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], library: ['Bravo Library'] });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 60_000 }));
    const { tour } = await healthyOpening(world, audio);
    world.candidates = [makeCandidate('Bravo Library')];
    tour.onPosition({ lat: UTC.lat + 0.0025, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    // Step away mid-story: the guard arms (banner + pause).
    tour.setInterrupted();
    check('the interruption banner is armed', tour.view().banner === 'interrupted', tour.view().banner ?? '-');
    // While away, the platform discards the media resource.
    audio.simulateElementLoss('discarded');
    const playsBefore = audio.log.length;
    await tour.reconcileOnReturn();
    const rec = world.eventsOf('playback_reconciled_return');
    check('the return re-primed the element (no auto-play under the banner)',
      rec.length === 1 && rec[0]?.payload.action === 'reprimed' && rec[0]?.payload.recovered === true,
      JSON.stringify(rec.map(e => e.payload)));
    check('nothing sounded during the repair', audio.log.length === playsBefore, JSON.stringify(audio.log.slice(playsBefore).map(e => e.cls)));
    check('the element holds the story source again', typeof audio.src === 'string' && audio.src.includes('library/'), String(audio.src));
    // The tap the banner promises now produces sound.
    tour.resumeByUser();
    await world.clock.advance(500);
    check('Resume sounds the story after the repair', audio.log.slice(playsBefore).some(e => e.cls === 'library'),
      JSON.stringify(audio.log.slice(playsBefore).map(e => e.cls)));
    tour.endTour();
  }
  suite('PF-1d return reconciliation: a deliberate listener pause is never reconciled');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], library: ['Bravo Library'] });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 60_000 }));
    const { tour } = await healthyOpening(world, audio);
    world.candidates = [makeCandidate('Bravo Library')];
    tour.onPosition({ lat: UTC.lat + 0.0025, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(3_000);
    tour.pauseByUser();
    audio.simulateElementLoss('discarded');
    await tour.reconcileOnReturn();
    check('no reconciliation fires under a deliberate pause', world.eventsOf('playback_reconciled_return').length === 0,
      JSON.stringify(world.eventsOf('playback_reconciled_return').map(e => e.payload)));
    check('the tour still reads user-paused', tour.view().userPaused === true);
    tour.endTour();
  }
  suite('PF-2 stall cover respects pause: pausing during a slow resolve silences the cover phrase');
  {
    resetLocalStorage();
    // The place is revealed by the move below (M11's shape): a
    // candidate present from the start is consumed by the
    // opening's own serves, leaving nothing in flight to pause.
    const world = makeWorld(Tour, { candidates: [], library: [] });
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 8_000 }));
    const { tour } = await healthyOpening(world, audio);
    world.synthBehavior = () =>
      new Promise(res => world.clock.setTimeout(() => res(new Blob(['voice'])), 6_000));
    world.candidates = [makeCandidate('Slow Place', { lat: UTC.lat + 0.003 })];
    const logBase = audio.log.length; // opening sounds are not this check's business
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(1_000); // story minted, resolve in flight, stall timer armed
    tour.pauseByUser();
    await world.clock.advance(10_000); // the stall point (4 s) and the resolve (6 s) both pass inside the pause
    check('no stall phrase sounds into the pause', audio.log.slice(logBase).every(e => e.cls !== 'stall'),
      JSON.stringify(audio.log.slice(logBase).map(e => e.cls)));
    check('no story attempt sounds into the pause either', audio.log.slice(logBase).every(e => e.cls !== 'synth'),
      JSON.stringify(audio.log.slice(logBase).map(e => e.cls)));
    tour.resumeByUser();
    await world.clock.advance(10_000);
    check('the story sounds after resume', audio.log.slice(logBase).some(e => e.cls === 'synth'),
      JSON.stringify(audio.log.slice(logBase).map(e => e.cls)));
    check('the stall phrase never sounded at all', audio.log.slice(logBase).every(e => e.cls !== 'stall'),
      JSON.stringify(audio.log.slice(logBase).map(e => e.cls)));
    tour.endTour();
  }

  // ---------------------------------------------------------- TF: the tail-fix batch (Dec 1, 2026)
  // Erik's ruling after the Dec 1 drive diagnosis: the densest
  // drive yet still lost its tail — the commute's final freeway
  // segment starved (the device index held ~20% of the shelf),
  // welcomes converted instead of arriving (they queue
  // full-length behind 110–140 s stories), and the post-exit
  // neighborhoods (Sherman Heights, Barrio Logan) produced
  // zero welcome events because obligations live in a single
  // slot written only at the area-change instant. TF-1 replays
  // the index truncation against the pagination; TF-2a the
  // obligation loss against the post-settle re-evaluation;
  // TF-2b the Bay Park queue wait against the offer-time form
  // fit; TF-3 the Downtown denial against the softened pass-by
  // gate (3a) and the inside rescue (3b).

  suite('TF-1a index pagination: a 1,000-capped server still delivers the whole shelf');
  {
    const PAGE = backend.LIBRARY_INDEX_PAGE_SIZE;
    check('the page size is the server cap (1,000)', PAGE === 1000, `PAGE=${PAGE}`);
    // A synthetic shelf in the Dec 1 shape: 4,936 rows, with a
    // corridor family banked for every banked segment.
    const shelf = [];
    for (const s of CORRIDOR_SEGMENTS) {
      shelf.push({
        place_key: s.displayName.toLowerCase().trim(),
        place_name: s.displayName,
        angle: 'corridor',
        lat: 32.8,
        lng: -117.1,
      });
    }
    for (let i = shelf.length; i < 4936; i++) {
      shelf.push({ place_key: `place ${i}`, place_name: `Place ${i}`, angle: 'story', lat: 32.8, lng: -117.1 });
    }
    // The capped server (PostgREST max-rows): whatever range
    // is asked for, at most PAGE rows come back.
    let pageCalls = 0;
    const capped = async (from, to) => {
      pageCalls += 1;
      return shelf.slice(from, Math.min(to + 1, from + PAGE));
    };
    const rows = await backend.collectLibraryIndexPages(capped);
    check('all 4,936 rows arrive through the cap', rows.length === 4936, `rows=${rows.length}`);
    check('the walk took 5 pages (4 full + 1 short)', pageCalls === 5, `pages=${pageCalls}`);
    const arrived = new Set(rows.map(r => r.place_key));
    const segKeys = [...new Set(CORRIDOR_SEGMENTS.map(s => s.displayName.toLowerCase().trim()))];
    check('every corridor segment family arrived',
      segKeys.every(k => arrived.has(k)),
      `${segKeys.filter(k => !arrived.has(k)).length} missing`);
    // A page error fails the fetch whole — no partial shelf.
    const flaky = async from => (from >= PAGE ? null : shelf.slice(from, from + PAGE));
    const partial = await backend.collectLibraryIndexPages(flaky);
    check('a mid-walk page error returns no partial index', partial.length === 0, `rows=${partial.length}`);
  }

  suite('TF-1b index integrity telemetry: the tour files what the index actually holds');
  {
    resetLocalStorage();
    const seg = CORRIDOR_SEGMENTS[0];
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: seg.displayName, angles: ['corridor'] }],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    const ev = world.eventsOf('library_index_loaded');
    check('library_index_loaded filed once', ev.length === 1,
      JSON.stringify(ev.map(e => e.payload)));
    check('rows = the banked index size (1)', ev.length === 1 && ev[0].payload.rows === 1,
      JSON.stringify(ev.map(e => e.payload)));
    check('segment_families counts the banked segment',
      ev.length === 1 &&
        ev[0].payload.segment_families ===
          CORRIDOR_SEGMENTS.filter(s => s.displayName === seg.displayName).length,
      JSON.stringify(ev.map(e => e.payload)));
    check('segments_total is the banked segment count',
      ev.length === 1 && ev[0].payload.segments_total === CORRIDOR_SEGMENTS.length,
      JSON.stringify(ev.map(e => e.payload)));
    tour.endTour();
  }

  suite('TF-2a post-settle re-evaluation: Barrio Logan, entered during Downtown’s occupation, is welcomed after the conversion settles (Dec 1 replay)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: 'Balboa Park', lat: wf2Path.lat, lng: -117.128 }],
      intros: [
        { name: 'Downtown San Diego', lat: wf2Path.lat, lng: -117.115 },
        { name: 'Barrio Logan', lat: wf2Path.lat, lng: -117.090 },
      ],
      area: { neighborhood: 'Kearny Mesa', city: 'San Diego' },
    });
    // Balboa is the 131 s story the Downtown welcome queues
    // behind (the field's Pilot Boat shape).
    const audio = new FakeAudio(world.clock, ({ cls, src }) => ({
      action: 'ok',
      durationMs: typeof src === 'string' && src.includes('balboa-park') ? 131_000 : (DUR[cls] ?? 5000),
    }));
    const { tour } = await healthyOpening(world, audio, { lat: wf2Path.lat, lng: -117.131 }, 28);
    world.candidates = [makeCandidate('Balboa Park', { lat: wf2Path.lat, lng: -117.128 })];
    await wf2Drive(world, tour, -117.131, -117.128, 28);
    for (let i = 0; i < 24 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the long story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    world.candidates = [];
    // Enter Downtown: its welcome registers owed and waits
    // behind Balboa.
    world.area = { neighborhood: 'Downtown San Diego', city: 'San Diego' };
    tour.onPosition({ lat: wf2Path.lat, lng: -117.1197, speedMps: 28, headingDeg: 90 });
    await world.clock.advance(3_000);
    check('the Downtown welcome waits behind the long story',
      tour.view().upNext === 'Welcome to Downtown San Diego', `upNext=${tour.view().upNext}`);
    // Cross Downtown and exit into Barrio Logan WHILE the
    // Downtown welcome still waits: Barrio Logan's entry
    // writes the single obligation slot, and Downtown's stale
    // settle is about to write it again (outcome (a) nulls
    // it). Under the old law Barrio Logan's obligation died
    // there — zero welcome events, the field's silence.
    tour.onPosition({ lat: wf2Path.lat, lng: -117.100, speedMps: 28, headingDeg: 90 });
    await world.clock.advance(10_000);
    world.area = { neighborhood: 'Barrio Logan', city: 'San Diego' };
    tour.onPosition({ lat: wf2Path.lat, lng: -117.092, speedMps: 28, headingDeg: 90 });
    await world.clock.advance(10_000);
    // Balboa ends: the Downtown greet is judged exited-stale
    // (2,220 m from its pin, area resolved onward) and the
    // settle converts it. The conversion sounds; ITS settle
    // re-evaluates — the driver sits in Barrio Logan,
    // unwelcomed — and Barrio Logan's obligation is created
    // at the settle rather than never.
    await world.clock.advance(300_000);
    const stale = world.eventsOf('welcome_stale_dropped').filter(e => e.payload.subject === 'welcome:downtown san diego');
    check('the Downtown stale judgment filed (×1)', stale.length === 1,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    const conv = world.eventsOf('welcome_converted_passby').filter(e => e.payload.subject === 'welcome:downtown san diego');
    check('the Downtown welcome converted to a pass-by (×1)', conv.length === 1,
      JSON.stringify(world.eventsOf('welcome_converted_passby').map(e => e.payload)));
    const pb = playbacksFor(world, 'welcome:barrio logan');
    check('the Barrio Logan welcome SOUNDED (the obligation the old law lost)',
      pb.some(p => p.payload.sounded), JSON.stringify(pb.map(p => p.payload)));
    check('the heard ledger filed the Barrio Logan welcome',
      world.heard.includes('Welcome to Barrio Logan'), world.heard.join(' | '));
    tour.endTour();
  }

  suite('TF-2b form fit: a welcome queued behind a 135 s story swaps to its entry variant at offer (Dec 1 Bay Park replay)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: 'Balboa Park', lat: wf2Path.lat, lng: -117.128 }],
      intros: [{ name: 'Bay Park', lat: wf2Path.lat, lng: -117.100 }],
      entryIntros: [{ name: 'Bay Park', lat: wf2Path.lat, lng: -117.100 }],
      area: { neighborhood: 'Kearny Mesa', city: 'San Diego' },
    });
    // The Stough-Beckett shape: one 135 s story ahead of the
    // welcome — longer than Bay Park's whole freeway crossing
    // (~86 s of footprint at 28 m/s).
    const audio = new FakeAudio(world.clock, ({ cls, src }) => ({
      action: 'ok',
      durationMs: typeof src === 'string' && src.includes('balboa-park') ? 135_000 : (DUR[cls] ?? 5000),
    }));
    const { tour } = await healthyOpening(world, audio, { lat: wf2Path.lat, lng: -117.131 }, 28);
    world.candidates = [makeCandidate('Balboa Park', { lat: wf2Path.lat, lng: -117.128 })];
    await wf2Drive(world, tour, -117.131, -117.128, 28);
    for (let i = 0; i < 24 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the long story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    world.candidates = [];
    // Enter Bay Park at its edge: the obligation serves at
    // once — and the fit reads the queue (a ~130 s wait
    // against an ~86 s window) and offers the ENTRY variant
    // instead of the arrival form.
    world.area = { neighborhood: 'Bay Park', city: 'San Diego' };
    tour.onPosition({ lat: wf2Path.lat, lng: -117.1107, speedMps: 28, headingDeg: 90 });
    await world.clock.advance(3_000);
    const played = world.eventsOf('story_played').filter(e => e.payload.subject === 'welcome:bay park');
    check('the ENTRY variant was offered (angle neighborhood_intro_entry)',
      played.length === 1 && played[0].payload.angle === 'neighborhood_intro_entry',
      JSON.stringify(played.map(e => e.payload)));
    const fitted = world.eventsOf('welcome_form_fitted').filter(e => e.payload.subject === 'welcome:bay park');
    check('welcome_form_fitted filed (arrival → entry)', fitted.length === 1 &&
      fitted[0].payload.from_angle === 'neighborhood_intro' &&
      fitted[0].payload.to_angle === 'neighborhood_intro_entry',
      JSON.stringify(world.eventsOf('welcome_form_fitted').map(e => e.payload)));
    check('the welcome waits behind the long story (its slot untouched)',
      tour.view().upNext === 'Welcome to Bay Park', `upNext=${tour.view().upNext}`);
    // Cross the rest of Bay Park while Balboa finishes: the
    // entry variant, judged from its entry anchor in its own
    // register, sounds across the crossing.
    await wf2Drive(world, tour, -117.1107, -117.0715, 28);
    await world.clock.advance(60_000);
    check('the entry variant sounded across the crossing',
      playbacksFor(world, 'welcome:bay park').some(p => p.payload.sounded),
      JSON.stringify(playbacksFor(world, 'welcome:bay park').map(p => p.payload)));
    check('no welcome_stale_dropped filed', world.eventsOf('welcome_stale_dropped').length === 0,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    check('the arrival audio never played',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('bay-park/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('TF-3a softened pass-by gate: an exit at surface driving pace still converts (the Dec 1 gate denial, exited half)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      library: [{ name: 'Balboa Park', lat: wf2Path.lat, lng: -117.128 }],
      intros: [wf2Intro],
      area: { neighborhood: 'Kearny Mesa', city: 'San Diego' },
    });
    const audio = new FakeAudio(world.clock, ({ cls, src }) => ({
      action: 'ok',
      durationMs: typeof src === 'string' && src.includes('balboa-park') ? 131_000 : (DUR[cls] ?? 5000),
    }));
    const { tour } = await healthyOpening(world, audio, { lat: wf2Path.lat, lng: -117.131 }, 28);
    world.candidates = [makeCandidate('Balboa Park', { lat: wf2Path.lat, lng: -117.128 })];
    await wf2Drive(world, tour, -117.131, -117.128, 28);
    for (let i = 0; i < 24 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the long story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    world.candidates = [];
    world.area = { neighborhood: 'Tierrasanta', city: 'San Diego' };
    tour.onPosition({ lat: wf2Path.lat, lng: -117.1147, speedMps: 28, headingDeg: 90 });
    await world.clock.advance(3_000);
    check('the Tierrasanta welcome waits behind the long story',
      tour.view().upNext === 'Welcome to Tierrasanta', `upNext=${tour.view().upNext}`);
    // The exit DECELERATES: the crossing finishes and the
    // area resolves onward at 10.6 m/s — surface driving, the
    // exact read the old gate (instantaneous ≥ 15 m/s)
    // refused. The stale settle must now convert, not watch.
    for (let i = 0; i < 6; i++) {
      await world.clock.advance(5_000);
      tour.onPosition({ lat: wf2Path.lat, lng: -117.1147 + (i + 1) * 0.00055, speedMps: 10.6, headingDeg: 90 });
    }
    world.area = { neighborhood: 'Scripps Ranch', city: 'San Diego' };
    // (The Scripps fix stands >300 m past the last Tierrasanta
    // fix so the area genuinely re-resolves — a shorter step
    // would leave the tour's model in Tierrasanta and the
    // crossing arm, not the exited arm, would judge.)
    tour.onPosition({ lat: wf2Path.lat, lng: -117.1075, speedMps: 10.6, headingDeg: 90 });
    await world.clock.advance(240_000);
    const stale = world.eventsOf('welcome_stale_dropped').filter(e => e.payload.subject === 'welcome:tierrasanta');
    check('the stale judgment filed (×1)', stale.length === 1,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    const conv = world.eventsOf('welcome_converted_passby').filter(e => e.payload.subject === 'welcome:tierrasanta');
    check('the pass-by conversion fired despite the surface pace (×1)', conv.length === 1,
      JSON.stringify(world.eventsOf('welcome_converted_passby').map(e => e.payload)));
    check('a Tierrasanta telling sounded (the conversion)',
      playbacksFor(world, 'welcome:tierrasanta').some(p => p.payload.sounded),
      JSON.stringify(playbacksFor(world, 'welcome:tierrasanta').map(p => p.payload)));
    tour.endTour();
  }

  suite('TF-3b inside rescue: a welcome judged stale from INSIDE its place re-arms as a live refit (Dec 1 Downtown replay)');
  {
    resetLocalStorage();
    // The greet row's pin is the field shape: the driver
    // enters Downtown, queues behind a 125 s story (the
    // field's Pilot Boat), and decelerates THROUGH the pin
    // to 3,188 m beyond it — still inside Downtown, at
    // 10.6 m/s, when the judgment lands.
    const world = makeWorld(Tour, {
      candidates: [],
      library: ['Balboa Park'],
      intros: [{ name: 'Downtown San Diego', lat: UTC.lat, lng: UTC.lng }],
      greetIntros: [{ name: 'Downtown San Diego' }],
      area: { neighborhood: 'Mission Hills', city: 'San Diego' },
    });
    const audio = new FakeAudio(world.clock, ({ cls, src }) => ({
      action: 'ok',
      durationMs: typeof src === 'string' && src.includes('balboa-park') ? 125_000 : (DUR[cls] ?? 5000),
    }));
    const { tour } = await healthyOpening(world, audio, { lat: UTC.lat + 0.009, lng: UTC.lng }, 8);
    world.candidates = [makeCandidate('Balboa Park', { lat: UTC.lat + 0.006, lng: UTC.lng })];
    tour.onPosition({ lat: UTC.lat + 0.006, lng: UTC.lng, speedMps: 28, headingDeg: 180 });
    for (let i = 0; i < 24 && tour.view().nowPlaying?.label !== 'Balboa Park'; i++) {
      await world.clock.advance(5_000);
    }
    check('the long story is playing', tour.view().nowPlaying?.label === 'Balboa Park',
      tour.view().nowPlaying?.label ?? 'none');
    world.candidates = [];
    // Enter Downtown north of the pin; the greet offers and
    // waits behind Balboa. (The entry fix stands >300 m from
    // the Balboa trigger fix so the entry genuinely resolves.)
    world.area = { neighborhood: 'Downtown San Diego', city: 'San Diego' };
    tour.onPosition({ lat: UTC.lat + 0.0025, lng: UTC.lng, speedMps: 28, headingDeg: 180 });
    await world.clock.advance(3_000);
    check('the Downtown greet waits behind the long story',
      tour.view().upNext === 'Welcome to Downtown San Diego', `upNext=${tour.view().upNext}`);
    // Decelerate through the pin and 3,188 m beyond it,
    // still inside Downtown (the area never resolves onward).
    await world.clock.advance(5_000);
    tour.onPosition({ lat: UTC.lat - 0.010, lng: UTC.lng, speedMps: 20, headingDeg: 180 });
    for (let i = 0; i < 6; i++) {
      await world.clock.advance(5_000);
      tour.onPosition({ lat: UTC.lat - 0.010 - (i + 1) * 0.00312, lng: UTC.lng, speedMps: 10.6, headingDeg: 180 });
    }
    // Balboa ends: the greet is judged stale (3,188 m, anchor
    // astern, reach collapsed with the deceleration). The old
    // law's arms all dead-ended here — no conversion (he has
    // not exited), a watch that could never fire below
    // freeway pace — and Downtown produced no telling at all.
    await world.clock.advance(120_000);
    const stale = world.eventsOf('welcome_stale_dropped').filter(e => e.payload.subject === 'welcome:downtown san diego');
    check('the stale judgment filed (×1)', stale.length === 1,
      JSON.stringify(world.eventsOf('welcome_stale_dropped').map(e => e.payload)));
    check('no pass-by conversion (he is INSIDE — a pass-by would be false)',
      world.eventsOf('welcome_converted_passby').filter(e => e.payload.subject === 'welcome:downtown san diego').length === 0,
      JSON.stringify(world.eventsOf('welcome_converted_passby').map(e => e.payload)));
    check('the shelf greet never sounded', !audio.log.some(e => typeof e.src === 'string' && e.src.includes('downtown-san-diego')),
      JSON.stringify(audio.log.map(e => e.src)));
    // The (b2) re-arm matures on its cooldown: the serve
    // skips the shelf (its centroid geometry only worsens)
    // and generates LIVE, anchored where he is — and that
    // telling sounds.
    await world.clock.advance(240_000);
    const played = world.eventsOf('story_played').filter(e => e.payload.subject === 'welcome:downtown san diego');
    check('a LIVE Downtown welcome was offered after the cooldown (the refit)',
      played.some(p => p.payload.source === 'live'),
      JSON.stringify(played.map(e => e.payload)));
    check('the refit welcome sounded',
      playbacksFor(world, 'welcome:downtown san diego').some(p => p.payload.sounded),
      JSON.stringify(playbacksFor(world, 'welcome:downtown san diego').map(p => p.payload)));
    check('the heard ledger filed the Downtown welcome',
      world.heard.some(h => h.toLowerCase() === 'welcome to downtown san diego'),
      world.heard.join(' | '));
    tour.endTour();
  }

  // ---------------------------------------------------------- GF geo-fence (Dec 2, 2026)
  // Erik's directive: every story tagged San Diego, so San Diego
  // content — "especially silence fillers and what not" — is never
  // told in another city. GF-0 pins the tag map and the outside
  // test; GF-1a–d drive Los Angeles lane by lane (freeform
  // candidates, the filler pools, the welcome shelf, commentary);
  // GF-2 proves the fence is transparent at home; GF-3 proves
  // thin resolution fails open toward serving. Live generation is
  // the standing witness throughout: abroad it serves for the
  // ground the driver is on — the fence never manufactures
  // silence, it only retires the wrong city's shelf.
  const LA = { lat: 34.0522, lng: -118.2437 };
  const PHOENIX = { lat: 33.4484, lng: -112.074 };
  const TEMECULA = { lat: 33.4936, lng: -117.1488 };
  const BORREGO = { lat: 33.2559, lng: -116.375 };

  suite('GF-0 the tag map and the outside test (unit)');
  {
    const { geoFenceVerdict, rowFencedByGeoFence, regionForStory, STORY_REGIONS, HOME_REGION, COMMENTARY_CLIPS, isSdFlavoredClip } = geoFence;
    check('the home region is san-diego', HOME_REGION === 'san-diego');
    // The census moves with production: 4,936 at the geo-fence
    // build, 5,014 after the same day's spine-depth tranche
    // registered its 78 rows (all san-diego) and the map was
    // regenerated, 4,850 after the same day's data repair
    // retired 164 duplicate registrations (30 seat-by-copy
    // corridor rows + 2 corridor twins + 69 byte-identical
    // greets + 59 greet short cuts + 4 greet twins), 4,976
    // after the same day's greet-variants production
    // registered its 126 rows (63 real greets + 63 short
    // cuts), 4,988 after the held-greet completion added
    // the 6 freshness-held neighborhoods' greets + cuts,
    // 4,977 after the same day's filler-pairs retirement
    // removed the 11 --v-heavy variant rows (Erik's ruling
    // on the data repair's variant-overlap class). The
    // assertion's teeth are the equality itself — map and
    // CSV registration must never drift.
    check('every registered shelf row carries the tag (4,977)', Object.keys(STORY_REGIONS).length === 4977, `count=${Object.keys(STORY_REGIONS).length}`);
    check('a shelf story reads back san-diego', regionForStory('balboa park', 'landmark_origin') === 'san-diego');
    check('a shelf filler reads back san-diego', regionForStory("america's finest city", 'filler') === 'san-diego');
    check('a hosted filler reads back san-diego', regionForStory('beth-sarim', 'filler_hosted') === 'san-diego');
    check('an unregistered row reads back null (the fail-open direction)', regionForStory('no such place', 'story') === null);
    check('nothing resolved → unknown', geoFenceVerdict({ lat: null, lng: null, city: null }) === 'unknown');
    check('unknown never fences a home row', rowFencedByGeoFence('balboa park', 'landmark_origin', 'unknown') === false);
    check('Los Angeles (city + ground) → outside', geoFenceVerdict({ ...LA, city: 'Los Angeles' }) === 'outside');
    check('outside fences a home-tagged row', rowFencedByGeoFence('balboa park', 'landmark_origin', 'outside') === true);
    check('outside never fences an untagged row', rowFencedByGeoFence('no such place', 'story', 'outside') === false);
    check('San Diego (city + ground) → inside', geoFenceVerdict({ ...UTC, city: 'San Diego' }) === 'inside');
    check('county ground alone (no city) → inside', geoFenceVerdict({ ...UTC, city: null }) === 'inside');
    check('far county ground (Borrego Springs, no city) → inside', geoFenceVerdict({ ...BORREGO, city: null }) === 'inside');
    check('Temecula: a resolved non-SD city beats the radius fallback', geoFenceVerdict({ ...TEMECULA, city: 'Temecula' }) === 'outside');
    check('Phoenix on distance alone (no city) → outside', geoFenceVerdict({ ...PHOENIX, city: null }) === 'outside');
    check('Los Angeles on distance alone (no city) → outside', geoFenceVerdict({ ...LA, city: null }) === 'outside');
    const flavored = COMMENTARY_CLIPS.filter(isSdFlavoredClip).map(c => c.id);
    check('commentary: the San Diego-named clip is flavored', flavored.includes('eve-1'), flavored.join(','));
    check('commentary: a county-region clip is flavored', flavored.includes('back-1'), flavored.join(','));
    check('commentary: the county-presuming general clip is flavored', flavored.includes('gen-1'), flavored.join(','));
    check('commentary: neutral lines stay unflavored', !flavored.includes('gen-3') && !flavored.includes('night-1'), flavored.join(','));
    check('commentary: neutral lines remain after fencing', COMMENTARY_CLIPS.some(c => !isSdFlavoredClip(c)));
  }

  suite('GF-1a out-of-area drive: the library story is fenced, live generation serves');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      area: { neighborhood: 'Downtown', city: 'Los Angeles' },
      candidates: [makeCandidate('Balboa Park', { lat: LA.lat, lng: LA.lng })],
      library: [{ name: 'Balboa Park', angles: ['landmark_origin'], lat: LA.lat, lng: LA.lng }],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, LA);
    for (let i = 0; i < 24 && !world.eventsOf('story_played').some(e => e.payload.subject === 'balboa park'); i++) {
      await world.clock.advance(5_000);
    }
    const played = world.eventsOf('story_played').filter(e => e.payload.subject === 'balboa park');
    check('the place still gets a story abroad (live generation serves)', played.length >= 1,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload)));
    check('the story that served is LIVE, not the shelf row', played.some(p => p.payload.source === 'live'),
      JSON.stringify(played.map(p => p.payload)));
    check('the San Diego shelf row never sounded',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('library/balboa-park')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('no library-sourced story_played at all',
      world.eventsOf('story_played').every(e => e.payload.source !== 'library'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload)));
    tour.endTour();
  }

  suite('GF-1b out-of-area silence: no San Diego filler sounds — hosted or legacy');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      area: { neighborhood: 'Downtown', city: 'Los Angeles' },
      candidates: [],
      fillers: ["America's Finest City"],
      hostedFillers: ['Beth-Sarim'],
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio, LA);
    await world.clock.advance(120_000);
    check('no filler_played abroad', world.eventsOf('filler_played').length === 0,
      JSON.stringify(world.eventsOf('filler_played').map(f => f.payload)));
    check('no filler audio abroad (hosted or legacy)', audio.plays('filler').length === 0,
      JSON.stringify(audio.log.map(e => e.src)));
    check('no bridge audio abroad (the legacy pair never fires)', audio.plays('bridge').length === 0,
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('GF-1c out-of-area welcome: the shelf intro is fenced, even under a colliding name');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      area: { neighborhood: 'North Park', city: 'Los Angeles' },
      candidates: [],
      intros: ['North Park'],
      greetIntros: ['North Park'],
      genStoryBehavior: prompt => {
        if (prompt.includes('NEIGHBORHOOD WELCOME')) throw new Error('live welcome down');
        return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, LA);
    await world.clock.advance(60_000);
    check('the shelf was never even asked for the LA area intro (the gate precedes the fetch)',
      !world.introFetches.includes('North Park'), JSON.stringify(world.introFetches));
    check('the banked North Park intro never sounded',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('north-park/neighborhood_intro')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('GF-1d out-of-area commentary: only neutral clips may sound');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      area: { neighborhood: 'Downtown', city: 'Los Angeles' },
      candidates: [makeCandidate('Balboa Park', { lat: LA.lat, lng: LA.lng })],
      library: [{ name: 'Balboa Park', angles: ['landmark_origin'], lat: LA.lat, lng: LA.lng }],
      // The welcome goes OWED (live down, nothing banked): a
      // generated landmark queued behind a 12 s live welcome
      // ages out stale before it can complete, so the welcome
      // must not hold the slot ahead of it.
      genStoryBehavior: prompt => {
        if (prompt.includes('NEIGHBORHOOD WELCOME')) throw new Error('live welcome down');
        return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, LA);
    // C-02's shape: complete a story, then run the pipeline dry
    // so the commentary lane speaks into the gap. The completion
    // awaited is the LANDMARK story's own — the welcome's
    // playback also files story_played/story_playback, and
    // cutting synthesis on the welcome's completion would drop
    // the landmark mid-flight (its synth resolves at play time),
    // leaving the commentary gate honestly shut.
    let completed = false;
    for (let i = 0; i < 48 && !completed; i++) {
      await world.clock.advance(5_000);
      completed = world.eventsOf('story_playback').some(
        e => e.payload.subject === 'balboa park' && e.payload.completed === true,
      );
    }
    check('GF-1d precondition: the landmark story completed', completed);
    world.candidates = [];
    world.genStoryBehavior = async () => { throw new Error('dry'); };
    world.synthBehavior = async () => { throw new Error('dry'); };
    let fired = false;
    for (let i = 0; i < 48 && !fired; i++) {
      await world.clock.advance(5_000);
      fired = world.eventsOf('commentary_played').length >= 1 || tour.view().nowPlaying?.kind === 'commentary';
    }
    if (fired && world.eventsOf('commentary_played').length === 0) {
      await world.clock.advance(30_000); // let the clip settle
    }
    const cp = world.eventsOf('commentary_played');
    check('commentary still speaks abroad (the neutral bank remains)', cp.length >= 1, `played=${cp.length}`);
    const byId = new Map(geoFence.COMMENTARY_CLIPS.map(c => [c.id, c]));
    check('every clip that sounded abroad is neutral (none San Diego-flavored)',
      cp.every(e => {
        const c = byId.get(e.payload.clip_id);
        return c !== undefined && !geoFence.isSdFlavoredClip(c);
      }),
      JSON.stringify(cp.map(e => e.payload.clip_id)));
    tour.endTour();
  }

  suite('GF-2a in-area drive: the fence is transparent — shelf welcome and shelf story serve as before');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park')],
      library: [{ name: 'Balboa Park', angles: ['landmark_origin'] }],
      intros: ['University City'],
      greetIntros: ['University City'],
      genStoryBehavior: prompt => {
        if (prompt.includes('NEIGHBORHOOD WELCOME')) throw new Error('live welcome down');
        return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    await world.clock.advance(90_000);
    check('the shelf welcome served in-area (live down → the greeting variant)',
      audio.log.some(e => typeof e.src === 'string' && e.src.includes('university-city/neighborhood_intro-greet')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('the shelf story served in-area',
      world.eventsOf('story_played').some(e => e.payload.subject === 'balboa park' && e.payload.source === 'library'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload)));
    tour.endTour();
  }

  suite('GF-2b in-area silence: the filler pools serve as before');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      fillers: ["America's Finest City"],
      hostedFillers: ['Beth-Sarim'],
      genStoryBehavior: () => {
        throw new Error('quota');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio, BALBOA);
    await world.clock.advance(60_000);
    const fp = world.eventsOf('filler_played');
    check('a filler sounds in-area', fp.length >= 1, JSON.stringify(fp.map(f => f.payload)));
    check('the hosted tier leads in-area', fp.some(f => f.payload.title === 'Beth-Sarim'),
      JSON.stringify(fp.map(f => f.payload)));
    tour.endTour();
  }

  suite('GF-3 thin resolution: no city from the geocoder — county ground still serves the shelf');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      area: { neighborhood: null, city: null },
      candidates: [makeCandidate('Balboa Park')],
      library: [{ name: 'Balboa Park', angles: ['landmark_origin'] }],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    for (let i = 0; i < 24 && !world.eventsOf('story_played').some(e => e.payload.subject === 'balboa park'); i++) {
      await world.clock.advance(5_000);
    }
    check('the shelf story serves on thin resolution (fail open toward serving)',
      world.eventsOf('story_played').some(e => e.payload.subject === 'balboa park' && e.payload.source === 'library'),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload)));
    tour.endTour();
  }

  // ---------------------------------------------------------- LK — the lookup seat ("Ask Miles", Dec 2, 2026)
  // The seat's engine (core/lookup.ts) over fake seams, in the
  // harness's discipline: the answering order (shelf → Places →
  // live), the fence abroad, the cap, the two answer forms, the
  // doors, and the handoff mapping. Balboa Park carries a long
  // primary telling + a corridor second angle; Casa de Bandini
  // carries a real short-cut twin (its pair stands in the
  // bundled SHORT_CUT map, as production's does).

  const LK_BALBOA = { lat: 32.734, lng: -117.144 };
  const LK_CASA = { lat: 32.754, lng: -117.196 };
  const LK_LA = { lat: 34.05, lng: -118.24 };
  const lkRow = (name, angle, text, lat, lng) => ({
    place_key: name.toLowerCase(),
    place_name: name,
    angle,
    lat,
    lng,
    story_text: text,
    audio_path: `library/${name.toLowerCase().replace(/\s+/g, '-')}/${angle.replace(/\s+/g, '-')}.wav`,
  });
  const LK_LONG = 'The researched story of this place, told in full. '.repeat(60); // ≈231 s spoken
  const LK_SHORT = 'A short telling of this place and its corner of the city. '.repeat(4); // ≈18 s spoken
  const lkIndexOf = rows => rows.map(r => ({ place_key: r.place_key, place_name: r.place_name, angle: r.angle, lat: r.lat, lng: r.lng }));
  const lkMemStore = seed => {
    let v = seed ?? null;
    return { read: () => v, write: x => { v = x; }, clear: () => { v = null; } };
  };
  const lkLocalDayKey = nowMs => {
    const d = new Date(nowMs);
    return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}-${`${d.getDate()}`.padStart(2, '0')}`;
  };

  function makeLookupWorld(opts = {}) {
    const events = [];
    const heard = [];
    const calls = { generate: [], vision: [], synth: [], facts: [], nearby: [], rows: [], spend: [] };
    const rows = new Map((opts.rows ?? []).map(r => [`${r.place_key}|${r.angle}`, r]));
    const deps = {
      fetchLibraryIndex: async () => opts.index ?? [],
      fetchLibraryRow: async (k, a) => {
        calls.rows.push(`${k}|${a}`);
        return rows.get(`${k}|${a}`) ?? null;
      },
      generateAnswer: async prompt => {
        calls.generate.push(prompt);
        if (opts.generate) return opts.generate(prompt);
        return 'A composed answer.';
      },
      generateVision: async prompt => {
        calls.vision.push(prompt);
        if (opts.vision) return opts.vision(prompt);
        return '{"name":null,"what":null,"confidence":"low"}';
      },
      synthesize: async text => {
        calls.synth.push(text);
        if (opts.synthThrows) throw new Error('tts quota');
        return new Blob(['x'], { type: 'audio/wav' });
      },
      ttsQuotaTripped: () => opts.ttsQuota ?? false,
      searchPlaceFacts: async q => {
        calls.facts.push(q);
        return opts.facts ? opts.facts(q) : null;
      },
      searchNearby: async (c, r) => {
        calls.nearby.push({ c, r });
        return opts.nearby ?? [];
      },
      // The profile wiring (LK-29): a world with no declared
      // profile reads exactly as the unwired seat did.
      profileInterests: () => opts.profile ?? { cuisines: [], drinks: [], activities: [], storyTopics: [] },
      beginSpend: surface => {
        calls.spend.push(surface);
        if (opts.spendAll === false) return false;
        if (opts.spendDeny && opts.spendDeny.includes(surface)) return false;
        // spendBudget: a surface may be charged at most n times
        // (the interview's cap-denied retry is reached this way).
        if (opts.spendBudget && surface in opts.spendBudget) {
          const used = calls.spend.filter(s => s === surface).length;
          if (used > opts.spendBudget[surface]) return false;
        }
        return true;
      },
      emit: (type, payload) => events.push({ type, payload }),
      recordHeard: (name, text, lat, lng) => heard.push({ name, text, lat, lng }),
      dayStore: opts.dayStore ?? lkMemStore(null),
      prefStore: opts.prefStore ?? lkMemStore(null),
      // The lookup-history store (Dec 3, 2026): wired only
      // when a suite asks for it — an unwired world is the
      // pre-history seat, byte for byte.
      ...(opts.historyStore ? { historyStore: opts.historyStore } : {}),
      now: () => opts.nowMs ?? Date.now(),
      audioUrlFor: p => `https://audio.test/${p}`,
    };
    return { session: new lookup.LookupSession(deps), deps, events, heard, calls };
  }

  const lkBalboaRows = [
    lkRow('Balboa Park', 'landmark_origin', LK_LONG, LK_BALBOA.lat, LK_BALBOA.lng),
    lkRow('Balboa Park', 'corridor', LK_LONG, LK_BALBOA.lat, LK_BALBOA.lng),
  ];
  const lkCasaRows = [
    lkRow('Casa de Bandini', 'landmark_origin', LK_LONG, LK_CASA.lat, LK_CASA.lng),
    lkRow('Casa de Bandini', 'landmark_origin (short cut)', LK_SHORT, LK_CASA.lat, LK_CASA.lng),
  ];
  const lkAt = (pos, accuracyM = 10) => ({ lat: pos.lat, lng: pos.lng, accuracyM });
  const lkSdArea = { neighborhood: 'Balboa Park', city: 'San Diego' };

  suite('LK-0 the seat’s pure helpers (unit)');
  {
    check('gps quality: no fix is absent', lookup.gpsQualityOf(null) === 'absent');
    check('gps quality: a 30 m fix is strong', lookup.gpsQualityOf({ lat: 0, lng: 0, accuracyM: 30 }) === 'strong');
    check('gps quality: a 200 m fix is weak', lookup.gpsQualityOf({ lat: 0, lng: 0, accuracyM: 200 }) === 'weak');
    check('gps quality: an accuracy-less fix is weak', lookup.gpsQualityOf({ lat: 0, lng: 0, accuracyM: null }) === 'weak');
    check('facts-shaped: hours', lookup.isFactsShapedQuestion('What time does it open?') === true);
    check('facts-shaped: story is not', lookup.isFactsShapedQuestion('Tell me its story') === false);
    check('near-shaped: worth seeing', lookup.isNearShapedQuestion("What's worth seeing near here?") === true);
    check('open tell: empty is an open tell', lookup.isOpenTellQuestion('') === true);
    check('open tell: “what’s this?”', lookup.isOpenTellQuestion("What's this?") === true);
    check('open tell: a dated question is not', lookup.isOpenTellQuestion('When was it built?') === false);
    check('contextual: “what’s this?” points', lookup.isContextualQuestion("What's this?") === true);
    check('contextual: a named off-shelf place does not point', lookup.isContextualQuestion('Tell me about the Griffith Observatory') === false);
    check('contextual: locals question needs no subject', lookup.isContextualQuestion('Where do locals actually go?') === false);
    check('handoff mapping: walking declares passenger', lookup.lookupChoiceToDeclaredMode('walking') === 'passenger');
    check('handoff mapping: passenger declares passenger', lookup.lookupChoiceToDeclaredMode('passenger') === 'passenger');
    check('handoff mapping: driving declares driving', lookup.lookupChoiceToDeclaredMode('driving') === 'driving');
    const idx = lkIndexOf([...lkBalboaRows, ...lkCasaRows]);
    check('named match finds the shelf place', lookup.findNamedPlaceKey(idx, 'tell me about balboa park please') === 'balboa park');
    check('named match: no name, no match', lookup.findNamedPlaceKey(idx, 'what is this thing?') === null);
    const places = lookup.groupShelfPlaces(idx);
    check('primary row: the full telling, not its short cut',
      lookup.primaryShelfRow(places.get('casa de bandini')).angle === 'landmark_origin');
    check('depth: a second base angle is depth', lookup.shelfHasDepth(places.get('balboa park'), 'landmark_origin') === true);
    check('depth: a short cut is not depth', lookup.shelfHasDepth(places.get('casa de bandini'), 'landmark_origin') === false);
    check('deflection detection: the line itself', lookup.isDeflectionText(lookup.LOOKUP_DEFLECTION) === true);
    check('deflection detection: an answer is not', lookup.isDeflectionText('A composed answer.') === false);
    check('vision parse: a clean identification', lookup.parseVisionIdentification('{"name":"Balboa Park","what":"a park","confidence":"high"}')?.name === 'Balboa Park');
    check('vision parse: prose is not an identification', lookup.parseVisionIdentification('I see a park') === null);
    const dayStore = lkMemStore(null);
    const t0 = Date.now();
    check('daily ledger: a fresh device reads zero', lookup.lookupUsesToday(dayStore, t0) === 0);
    lookup.recordLookupUse(dayStore, t0);
    lookup.recordLookupUse(dayStore, t0);
    check('daily ledger: uses accumulate', lookup.lookupUsesToday(dayStore, t0) === 2);
    check('daily ledger: a new day reads zero', lookup.lookupUsesToday(dayStore, t0 + 26 * 3600_000) === 0);
    const prefStore = lkMemStore(null);
    check('audio preference: unchecked (text) by default — Erik’s audio gate', lookup.lookupAudioPreference(prefStore) === 'text');
    lookup.setLookupAudioPreference(prefStore, 'audio');
    check('audio preference: a checked box is remembered', lookup.lookupAudioPreference(prefStore) === 'audio');
    lookup.setLookupAudioPreference(prefStore, 'text');
    check('audio preference: the quiet preference is remembered', lookup.lookupAudioPreference(prefStore) === 'text');
  }

  suite('LK-1 shelf hit: the condensed answer, library-first');
  {
    // The box is checked in this world: LK-1 pins the render
    // under a checked box; LK-16 pins the unchecked refusal.
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
      prefStore: lkMemStore('audio'),
    });
    const answer = await w.session.ask({
      kind: 'text', text: 'When was this park built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the shelf answers first', answer.path === 'shelf-condensed', answer.path);
    check('the answer wears the library label', answer.sourceLabel === 'From the library');
    check('the composed text is the answer', answer.text === 'CONDENSED ANSWER');
    check('the composition was fenced to the story', w.calls.generate[0]?.includes('LIBRARY STORY'), w.calls.generate[0]?.slice(0, 80));
    check('the place link rides the answer', (answer.placeLink ?? '').includes('Balboa'), answer.placeLink ?? 'none');
    check('text returned with zero synthesis', w.calls.synth.length === 0);
    check('the more door shows (a second angle stands)', answer.showMoreDoor === true);
    check('the tour door shows (inside, first answer)', answer.showTourDoor === true);
    check('lookup_asked filed uncapped', w.events.some(e => e.type === 'lookup_asked' && e.payload.capped === false));
    check('lookup_answered filed with the path', w.events.some(e => e.type === 'lookup_answered' && e.payload.path === 'shelf-condensed' && e.payload.followup_index === 0));
    const rendered = await w.session.renderAudio(answer);
    check('the audio form renders on demand', rendered !== null && 'blob' in rendered);
    check('rendering synthesized the answer text once', w.calls.synth.length === 1 && w.calls.synth[0] === 'CONDENSED ANSWER');
    w.session.audioSettled(answer, true);
    check('a condensed answer never spends the telling', w.heard.length === 0);
  }

  suite('LK-2 shelf hit: existing audio for the open tell (the short cut), and the ledger rule');
  {
    const w = makeLookupWorld({ index: lkIndexOf(lkCasaRows), rows: lkCasaRows });
    const answer = await w.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_CASA), area: { neighborhood: 'Old Town', city: 'San Diego' },
    });
    check('the open tell takes existing audio', answer.path === 'shelf-audio', answer.path);
    check('the short cut is the audio that plays', answer.audio?.kind === 'shelf' && answer.audio.url.includes('short'), JSON.stringify(answer.audio));
    check('no generation was spent', w.calls.generate.length === 0);
    const rendered = await w.session.renderAudio(answer);
    check('the audio form is the rendered file itself', rendered !== null && 'url' in rendered && w.calls.synth.length === 0);
    w.session.audioSettled(answer, false);
    check('an interrupted playback does not spend the telling', w.heard.length === 0);
    w.session.audioSettled(answer, true);
    check('a completed playback spends the telling', w.heard.length === 1 && w.heard[0].name === 'Casa de Bandini');
  }

  suite('LK-3 live fallback: a named place off the shelf goes live, never proximity-matched');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'LIVE ANSWER',
    });
    const answer = await w.session.ask({
      kind: 'text', text: 'Tell me about the Griffith Observatory', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the answer is live', answer.path === 'live', answer.path);
    check('the answer wears the live label', answer.sourceLabel === 'Live answer');
    check('no shelf row was fetched for it', w.calls.rows.length === 0, JSON.stringify(w.calls.rows));
    check('no shelf hit is claimed', answer.shelfHit === false);
  }

  suite('LK-4 the scope fence: an out-of-scope question takes the deflection');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => lookup.LOOKUP_DEFLECTION,
    });
    const answer = await w.session.ask({
      kind: 'text', text: 'What is the capital of France?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the deflection is the answer', answer.path === 'deflected', answer.path);
    check('the deflection wears no source label', answer.sourceLabel === null);
    check('lookup_deflected filed', w.events.some(e => e.type === 'lookup_deflected'));
    check('no doors under a deflection', answer.showTourDoor === false && answer.showMoreDoor === false);
  }

  suite('LK-5 abroad: the shelf closes to pointing, and stays open to naming');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'LIVE ANSWER',
    });
    const pointed = await w.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_LA), area: { neighborhood: null, city: 'Los Angeles' },
    });
    check('a pointed question abroad is answered live', pointed.path === 'live', pointed.path);
    check('the shelf was never fetched for it', w.calls.rows.length === 0);
    check('no tour door abroad', pointed.showTourDoor === false);
    const w2 = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
    });
    const named = await w2.session.ask({
      kind: 'text', text: 'Tell me about Balboa Park', position: lkAt(LK_LA), area: { neighborhood: null, city: 'Los Angeles' },
    });
    check('a named San Diego place answers from the shelf anywhere', named.path === 'shelf-condensed', named.path);
    check('the naming-exception answer wears the library label', named.sourceLabel === 'From the library');
    check('still no tour door abroad', named.showTourDoor === false);
  }

  suite('LK-6 the daily cap: twenty-five served, the twenty-sixth is the cap line');
  {
    const nowMs = Date.now();
    const dayStore = lkMemStore(JSON.stringify({ day: lkLocalDayKey(nowMs), count: lookup.LOOKUP_DAILY_CAP }));
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      dayStore,
      nowMs,
      generate: () => 'SHOULD NOT BE CALLED',
    });
    const answer = await w.session.ask({
      kind: 'text', text: 'Tell me about Balboa Park', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the cap line is the answer', answer.path === 'capped', answer.path);
    check('nothing was generated at the cap', w.calls.generate.length === 0);
    check('lookup_asked filed as capped', w.events.some(e => e.type === 'lookup_asked' && e.payload.capped === true));
    check('the capped ask counted nothing', lookup.lookupUsesToday(dayStore, nowMs) === lookup.LOOKUP_DAILY_CAP);
  }

  suite('LK-7 the doors in follow-up flow: rapid follow-ups retire them');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: prompt =>
        prompt.includes('capital of France') ? lookup.LOOKUP_DEFLECTION : 'CONDENSED ANSWER',
    });
    const first = await w.session.ask({
      kind: 'text', text: 'What is the capital of France?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    const second = await w.session.ask({
      kind: 'text', text: 'What is the capital of France?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the deflections carry no doors', first.showTourDoor === false && second.showTourDoor === false);
    const third = await w.session.ask({
      kind: 'text', text: 'Tell me about Balboa Park', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the third ask is a real shelf answer', third.path === 'shelf-condensed', third.path);
    check('at followup_index 2 the tour door stays down', third.showTourDoor === false);
    check('at followup_index 2 the more door stays down', third.showMoreDoor === false);
  }

  suite('LK-8 the handoff record: door events and the started tour');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
    });
    const answer = await w.session.ask({
      kind: 'text', text: 'Tell me about Balboa Park', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the tour door showed under the first answer', answer.showTourDoor === true);
    check('the showing was filed', w.events.some(e => e.type === 'lookup_tour_door' && e.payload.action === 'shown'));
    w.session.noteTourDoor('tapped');
    w.session.noteTourStarted(lookup.lookupChoiceToDeclaredMode('walking'));
    check('the tap was filed', w.events.some(e => e.type === 'lookup_tour_door' && e.payload.action === 'tapped'));
    check('the started tour was filed with its declared mode',
      w.events.some(e => e.type === 'lookup_tour_started' && e.payload.mode === 'passenger'),
      JSON.stringify(w.events.map(e => e.type)));
  }

  suite('LK-9 confirm-first: the 150–500 m band asks before it asserts');
  {
    const near300 = { lat: LK_BALBOA.lat + 0.0027, lng: LK_BALBOA.lng };
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
    });
    const ask = await w.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(near300), area: lkSdArea,
    });
    check('the band returns a confirmation, not an answer', ask.path === 'confirm', ask.path);
    check('the confirmation names the candidate', ask.confirmPlaceName === 'Balboa Park');
    check('no answer was filed for the confirmation', !w.events.some(e => e.type === 'lookup_answered'));
    check('nothing was generated for the confirmation', w.calls.generate.length === 0);
    const answer = await w.session.resolveConfirmation(true);
    check('a confirmed place answers from the shelf', answer?.path === 'shelf-condensed', answer?.path ?? 'none');
    check('the answer files at the original followup index',
      w.events.some(e => e.type === 'lookup_answered' && e.payload.followup_index === 0));

    const w2 = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'LIVE ANSWER',
    });
    await w2.session.ask({ kind: 'text', text: "What's this?", position: lkAt(near300), area: lkSdArea });
    const denied = await w2.session.resolveConfirmation(false);
    check('a denied place goes live with no shelf assertion', denied?.path === 'live', denied?.path ?? 'none');
    const again = await w2.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(near300), area: lkSdArea,
    });
    check('the denied place is never offered again this session', again.path === 'live', again.path);
  }

  suite('LK-10 photo: vision names the subject; a shrug is answered honestly');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      vision: () => '{"name":"Balboa Park","what":"a large urban park","confidence":"high"}',
      generate: () => 'CONDENSED ANSWER',
    });
    const answer = await w.session.ask({
      kind: 'photo', text: '', image: { data: 'AAAA', mimeType: 'image/jpeg' }, position: lkAt(LK_LA), area: { neighborhood: null, city: 'Los Angeles' },
    });
    check('the photo was identified once', w.calls.vision.length === 1);
    check('an identified place answers from its shelf (identity, even abroad)', answer.path === 'shelf-condensed', answer.path);
    check('lookup_asked filed the photo kind',
      w.events.some(e => e.type === 'lookup_asked' && e.payload.input_kind === 'photo'));

    const w2 = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      vision: () => '{"name":null,"what":null,"confidence":"low"}',
      generate: () => 'SHOULD NOT BE CALLED',
    });
    const failed = await w2.session.ask({
      kind: 'photo', text: '', image: { data: 'AAAA', mimeType: 'image/jpeg' }, position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    // Since the bounded interview (LK-15 pins the round in
    // full), an unidentifiable photo first asks its one
    // clarifying question; the shrug stands when the
    // constrained retry also fails.
    check('an unidentifiable photo first asks its clarifying question', failed.path === 'clarify', failed.path);
    const shrugged = await w2.session.resolvePhotoCategory('building');
    check('the spent round is answered honestly', shrugged?.path === 'failed', shrugged?.path ?? 'none');
    check('the honest answer asks for a name', (shrugged?.text ?? '').includes("couldn't make"), shrugged?.text ?? '');
    check('no answer was generated from a shrug', w2.calls.generate.length === 0);
  }

  suite('LK-11 the facts supplement: a facts-shaped sub-question continues in the same answer');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
      facts: () => ({
        name: 'Balboa Park', address: '1549 El Prado', rating: 4.8, userRatings: 12000,
        openNow: true, summary: null, mapsUrl: 'https://maps.test/balboa', lat: LK_BALBOA.lat, lng: LK_BALBOA.lng,
      }),
    });
    const answer = await w.session.ask({
      kind: 'text', text: 'What time does Balboa Park open?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the shelf still answers first', answer.path === 'shelf-condensed', answer.path);
    check('the facts were asked for the place', w.calls.facts[0] === 'Balboa Park', JSON.stringify(w.calls.facts));
    check('the supplement rides the same answer under its own label',
      answer.text.includes('From the listing:') && answer.text.includes('open now'), answer.text);
    check('the place link is the listing’s own Maps URI', answer.placeLink === 'https://maps.test/balboa');
  }

  suite('LK-12 degradation: a failed or capped generation falls back to the shelf’s audio, never silence');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => { throw new Error('quota'); },
    });
    const answer = await w.session.ask({
      kind: 'text', text: 'When was this park built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a generation failure degrades to existing audio', answer.path === 'shelf-audio', answer.path);
    check('the failure was filed', w.events.some(e => e.type === 'lookup_failed' && e.payload.stage === 'generation'));

    const w2 = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      spendDeny: ['lookup-answer'],
      generate: () => 'SHOULD NOT BE CALLED',
    });
    const capped = await w2.session.ask({
      kind: 'text', text: 'When was this park built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a standing monthly cap degrades the same way', capped.path === 'shelf-audio', capped.path);
    check('no generation was dispatched against the cap', w2.calls.generate.length === 0);
  }

  suite('LK-13 the shared spend ledger: the seat’s surfaces charge beside Places, and Places is unchanged');
  {
    const store = lkMemStore(null);
    const events = [];
    const governor = liveSpend.createSpendGovernor({
      store: { read: store.read, write: store.write, clear: store.clear },
      nowMs: Date.parse('2026-12-02T12:00:00Z'),
      onEvent: (type, payload) => events.push({ type, payload }),
    });
    const standing = governor.beginCountedAsk('lookup-answer', liveSpend.LIVE_SPEND_POLICY.lookupTextMicroUsd);
    check('a counted ask charges its estimate', standing !== null && standing.monthMicroUsd === liveSpend.LIVE_SPEND_POLICY.lookupTextMicroUsd);
    check('the ask filed under its own surface',
      events.some(e => e.type === 'live_spend_ask' && e.payload.surface === 'lookup-answer'));
    const places = governor.beginPlacesAsk();
    check('the Places ask still charges its own estimate beside it',
      places !== null && places.monthMicroUsd === liveSpend.LIVE_SPEND_POLICY.lookupTextMicroUsd + liveSpend.LIVE_SPEND_POLICY.placesSearchNearbyMicroUsd);
    check('the Places ask still files under the Places surface',
      events.some(e => e.type === 'live_spend_ask' && e.payload.surface === 'places-search-nearby'));
  }

  // ---------------------------------------------------------- LK-14/LK-15 — the bounded interview (Dec 2, 2026)
  // Erik's approval: "Build the bounded interview". Two
  // pieces over the same session seams: CANDIDATE CHIPS when
  // a pointing question yields two or three plausible shelf
  // places (one candidate keeps the single confirm), and ONE
  // DESCRIPTIVE ROUND — a fixed category set — between a
  // failed photo identification and the honest shrug. The
  // bounds are pinned with the behaviors: chips spend no live
  // calls, dismissed/denied candidates are never re-offered,
  // the rounds cap (proximity one, photo two), and a
  // clarification retry is the SAME lookup for the daily cap.

  const lkChipRows = [
    lkRow('Alpha Tower', 'story', LK_LONG, LK_BALBOA.lat + 0.0027, LK_BALBOA.lng), // ≈300 m
    lkRow('Beta Museum', 'story', LK_LONG, LK_BALBOA.lat + 0.0032, LK_BALBOA.lng), // ≈355 m
    lkRow('Gamma Hall', 'story', LK_LONG, LK_BALBOA.lat + 0.0040, LK_BALBOA.lng), // ≈444 m
    lkRow('Delta Arch', 'story', LK_LONG, LK_BALBOA.lat + 0.0043, LK_BALBOA.lng), // ≈477 m
  ];

  suite('LK-14 candidate chips: two or three plausible places are asked, never guessed between');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkChipRows),
      rows: lkChipRows,
      generate: () => 'CONDENSED ANSWER',
    });
    const ask = await w.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('four plausible places return the chip question, not an answer', ask.path === 'chips', ask.path);
    check('the offer is the nearest three', ask.chipCandidates?.length === 3, JSON.stringify(ask.chipCandidates));
    check('the candidates stand nearest first',
      ask.chipCandidates?.[0]?.placeName === 'Alpha Tower' && ask.chipCandidates?.[2]?.placeName === 'Gamma Hall',
      JSON.stringify(ask.chipCandidates));
    check('the text names the offered three and not the truncated fourth',
      ask.text.includes('Alpha Tower') && ask.text.includes('Gamma Hall') && !ask.text.includes('Delta Arch'), ask.text);
    check('the offer was filed with its truncation',
      w.events.some(e => e.type === 'lookup_chips_offered' && e.payload.offered === 3 && e.payload.plausible === 4 && e.payload.truncated === true),
      JSON.stringify(w.events.map(e => e.type)));
    check('no single confirmation rides the chip answer', ask.confirmPlaceName === null);
    check('no answer was filed for the chip question', !w.events.some(e => e.type === 'lookup_answered'));
    check('the chips spent no live calls of any kind',
      w.calls.generate.length === 0 && w.calls.vision.length === 0 && w.calls.facts.length === 0 &&
      w.calls.nearby.length === 0 && w.calls.synth.length === 0,
      JSON.stringify({ g: w.calls.generate.length, v: w.calls.vision.length, f: w.calls.facts.length, n: w.calls.nearby.length }));
    const picked = await w.session.resolveChip('beta museum');
    check('a chip pick answers from the shelf', picked?.path === 'shelf-condensed', picked?.path ?? 'none');
    check('the picked place is the subject, not the nearest', picked?.placeName === 'Beta Museum', picked?.placeName ?? 'none');
    check('the pick was filed', w.events.some(e => e.type === 'lookup_chip_picked' && e.payload.place_name === 'Beta Museum'));
    check('the picked answer files at the original followup index',
      w.events.some(e => e.type === 'lookup_answered' && e.payload.followup_index === 0));

    const wB = makeLookupWorld({
      index: lkIndexOf(lkChipRows.slice(0, 3)),
      rows: lkChipRows.slice(0, 3),
      generate: () => 'LIVE ANSWER',
    });
    const askB = await wB.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('three plausible places offer three, untruncated',
      askB.path === 'chips' && wB.events.some(e => e.type === 'lookup_chips_offered' && e.payload.offered === 3 && e.payload.truncated === false),
      askB.path);
    const dismissed = await wB.session.resolveChip(null);
    check('“none of these” proceeds with no shelf assertion', dismissed?.path === 'live', dismissed?.path ?? 'none');
    check('the dismissal was filed', wB.events.some(e => e.type === 'lookup_chips_dismissed' && e.payload.offered === 3));
    const againB = await wB.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('dismissed candidates are never re-offered this session', againB.path === 'live', againB.path);

    const lkTrioRows = [
      lkRow('Alpha Tower', 'story', LK_LONG, LK_BALBOA.lat + 0.0027, LK_BALBOA.lng),
      lkRow('Beta Museum', 'story', LK_LONG, LK_BALBOA.lat - 0.0027, LK_BALBOA.lng),
      lkRow('Gamma Hall', 'story', LK_LONG, LK_BALBOA.lat, LK_BALBOA.lng + 0.0040),
    ];
    const wC = makeLookupWorld({
      index: lkIndexOf(lkTrioRows),
      rows: lkTrioRows,
      generate: () => 'LIVE ANSWER',
    });
    const p1 = { lat: LK_BALBOA.lat + 0.0067, lng: LK_BALBOA.lng }; // only Alpha stands in band from here
    const askC = await wC.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(p1), area: lkSdArea,
    });
    check('one plausible place keeps the single confirmation', askC.path === 'confirm' && askC.confirmPlaceName === 'Alpha Tower', askC.path);
    const deniedC = await wC.session.resolveConfirmation(false);
    check('the denied confirmation proceeds live', deniedC?.path === 'live', deniedC?.path ?? 'none');
    const askC2 = await wC.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('from a fuller corner the remaining two become chips', askC2.path === 'chips', askC2.path);
    check('the confirm-denied place is struck from the chip set',
      JSON.stringify(askC2.chipCandidates?.map(c => c.placeName)) === JSON.stringify(['Beta Museum', 'Gamma Hall']),
      JSON.stringify(askC2.chipCandidates));

    const wD = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
    });
    const near300 = { lat: LK_BALBOA.lat + 0.0027, lng: LK_BALBOA.lng };
    const askD = await wD.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(near300), area: lkSdArea,
    });
    check('a single plausible place is a confirmation, never chips',
      askD.path === 'confirm' && askD.chipCandidates === null, askD.path);

    const lkWeakRows = [
      lkRow('Near House', 'story', LK_LONG, LK_BALBOA.lat + 0.0009, LK_BALBOA.lng), // ≈100 m
      lkRow('Far Tower', 'story', LK_LONG, LK_BALBOA.lat + 0.0027, LK_BALBOA.lng), // ≈300 m
    ];
    const wE = makeLookupWorld({
      index: lkIndexOf(lkWeakRows),
      rows: lkWeakRows,
      generate: () => 'CONDENSED ANSWER',
    });
    const askE = await wE.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA, 200), area: lkSdArea,
    });
    check('a weak fix with two plausible places asks with chips', askE.path === 'chips', askE.path);
    check('the weak-fix chips name both places',
      (askE.chipCandidates?.length ?? 0) === 2 && askE.text.includes('Near House') && askE.text.includes('Far Tower'),
      askE.text);

    const wF = makeLookupWorld({
      index: lkIndexOf(lkChipRows),
      rows: lkChipRows,
      generate: () => 'CONDENSED ANSWER',
    });
    const named = await wF.session.ask({
      kind: 'text', text: 'Tell me about Beta Museum', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a named question answers directly, interview or no', named.path === 'shelf-condensed', named.path);
    check('no chips were offered under a named question', !wF.events.some(e => e.type === 'lookup_chips_offered'));
  }

  suite('LK-15 the descriptive round: one category question between a failed photo and the shrug');
  {
    const dayStore = lkMemStore(null);
    const nowMs = Date.now();
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      dayStore,
      nowMs,
      vision: prompt =>
        prompt.includes('says it is')
          ? '{"name":"Balboa Park","what":"a large urban park","confidence":"high"}'
          : '{"name":null,"what":null,"confidence":"low"}',
      generate: () => 'CONDENSED ANSWER',
    });
    const ask = await w.session.ask({
      kind: 'photo', text: '', image: { data: 'AAAA', mimeType: 'image/jpeg' }, position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a failed identification offers the descriptive round', ask.path === 'clarify', ask.path);
    check('the round offers the fixed category set',
      JSON.stringify(ask.clarifyCategories) === JSON.stringify(lookup.LOOKUP_PHOTO_CATEGORIES.map(c => c.id)),
      JSON.stringify(ask.clarifyCategories));
    check('one vision attempt stands behind the offer', w.calls.vision.length === 1);
    check('the category chips spent nothing further', w.calls.generate.length === 0 && w.calls.synth.length === 0);
    check('the round was filed', w.events.some(e => e.type === 'lookup_clarify_asked' && e.payload.kind === 'photo_category'));
    check('the ask charged one lookup against the daily cap', lookup.lookupUsesToday(dayStore, nowMs) === 1);
    const answered = await w.session.resolvePhotoCategory('building');
    check('the category tap arms exactly one more vision attempt', w.calls.vision.length === 2);
    check('the retry is briefed with the tapped category',
      (w.calls.vision[1] ?? '').includes('a building'), (w.calls.vision[1] ?? '').slice(0, 120));
    check('an identified retry answers from the shelf', answered?.path === 'shelf-condensed', answered?.path ?? 'none');
    check('the identified subject is the photo’s place', answered?.placeName === 'Balboa Park', answered?.placeName ?? 'none');
    check('the category tap was filed', w.events.some(e => e.type === 'lookup_clarify_answered' && e.payload.category === 'building'));
    check('the retry’s outcome was filed as identified',
      w.events.some(e => e.type === 'lookup_vision_retry' && e.payload.outcome === 'identified'));
    check('the whole interview is still ONE lookup for the daily cap', lookup.lookupUsesToday(dayStore, nowMs) === 1);
    check('the retry’s vision call charged the monthly ledger like any vision call',
      w.calls.spend.filter(s => s === 'lookup-vision').length === 2, JSON.stringify(w.calls.spend));

    const wB = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      vision: () => '{"name":null,"what":null,"confidence":"low"}',
      generate: () => 'SHOULD NOT BE CALLED',
    });
    await wB.session.ask({
      kind: 'photo', text: '', image: { data: 'AAAA', mimeType: 'image/jpeg' }, position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    const shrugged = await wB.session.resolvePhotoCategory('mural');
    check('a failed retry lands on the honest shrug', shrugged?.path === 'failed', shrugged?.path ?? 'none');
    check('the shrug is the standing wording, unchanged', shrugged?.text === lookup.LOOKUP_SHRUG_TEXT, shrugged?.text ?? '');
    check('the retry’s outcome was filed as failed',
      wB.events.some(e => e.type === 'lookup_vision_retry' && e.payload.outcome === 'failed'));
    check('two attempts stand behind the shrug', wB.calls.vision.length === 2);
    const third = await wB.session.resolvePhotoCategory('sign');
    check('the round does not repeat: no third ask is pending', third === null);
    check('and no third vision attempt was spent', wB.calls.vision.length === 2);

    const wC = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      vision: () => { throw new Error('lane down'); },
      generate: () => 'SHOULD NOT BE CALLED',
    });
    const thrown = await wC.session.ask({
      kind: 'photo', text: '', image: { data: 'AAAA', mimeType: 'image/jpeg' }, position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a vision lane that throws shrugs at once — no round is offered', thrown.path === 'failed', thrown.path);
    check('no clarifying question was filed for a thrown attempt', !wC.events.some(e => e.type === 'lookup_clarify_asked'));
    check('the thrown attempt stands alone', wC.calls.vision.length === 1);

    const wD = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      spendDeny: ['lookup-vision'],
      vision: () => '{"name":"Balboa Park","what":"a park","confidence":"high"}',
      generate: () => 'SHOULD NOT BE CALLED',
    });
    const deniedFirst = await wD.session.ask({
      kind: 'photo', text: '', image: { data: 'AAAA', mimeType: 'image/jpeg' }, position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a spend-denied first attempt shrugs at once', deniedFirst.path === 'failed', deniedFirst.path);
    check('the denied attempt never reached the lane', wD.calls.vision.length === 0);

    const wE = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      spendBudget: { 'lookup-vision': 1 },
      vision: () => '{"name":null,"what":null,"confidence":"low"}',
      generate: () => 'SHOULD NOT BE CALLED',
    });
    const askE = await wE.session.ask({
      kind: 'photo', text: '', image: { data: 'AAAA', mimeType: 'image/jpeg' }, position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the first attempt ran, so the round is offered', askE.path === 'clarify', askE.path);
    const cappedRetry = await wE.session.resolvePhotoCategory('nature');
    check('a cap-denied retry lands on the shrug', cappedRetry?.path === 'failed', cappedRetry?.path ?? 'none');
    check('the denial was filed as the retry’s outcome',
      wE.events.some(e => e.type === 'lookup_vision_retry' && e.payload.outcome === 'cap_denied'));
    check('the denied retry never reached the lane', wE.calls.vision.length === 1);
  }

  suite('LK-16 the audio gate: no synthesis behind an unchecked box (Erik’s rule, Dec 2, 2026)');
  {
    // A fresh device: the box was never checked. The condensed
    // form is the waste path Erik named — under the old
    // default-on box every such answer auto-rendered a
    // synthesis whether or not anyone ever listened.
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
    });
    check('a fresh device’s box is unchecked', lookup.lookupAudioPreference(w.deps.prefStore) === 'text');
    w.session.warm();
    const answer = await w.session.ask({
      kind: 'text', text: 'When was this park built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the answer still carries its audio plan', answer.audio?.kind === 'synth');
    check('opening and asking spent no synthesis', w.calls.synth.length === 0);
    const refused = await w.session.renderAudio(answer);
    check('a render behind the unchecked box is refused', refused === null);
    check('the refused render synthesized nothing', w.calls.synth.length === 0);
    check('the refused render booked no TTS spend', !w.calls.spend.includes('lookup-tts'), JSON.stringify(w.calls.spend));

    // The Listen tap: the flip the UI performs (the same
    // exported writer the header toggle uses), then exactly
    // one render of the answer text.
    lookup.setLookupAudioPreference(w.deps.prefStore, 'audio');
    check('the tap’s flip checks the box', lookup.lookupAudioPreference(w.deps.prefStore) === 'audio');
    const rendered = await w.session.renderAudio(answer);
    check('the render follows the flip', rendered !== null && 'blob' in rendered);
    check('exactly one synthesis for the tapped render',
      w.calls.synth.length === 1 && w.calls.synth[0] === 'CONDENSED ANSWER', JSON.stringify(w.calls.synth));

    // A live answer behind the unchecked box: the same refusal.
    const wLive = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'LIVE ANSWER',
    });
    const live = await wLive.session.ask({
      kind: 'text', text: 'Tell me about the Griffith Observatory', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the live answer carries a synth plan', live.path === 'live' && live.audio?.kind === 'synth', live.path);
    check('its render is refused too', (await wLive.session.renderAudio(live)) === null && wLive.calls.synth.length === 0);

    // A facts-supplemented condensed answer: the same refusal.
    const wFacts = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
      facts: () => ({
        name: 'Balboa Park', address: '1549 El Prado', rating: 4.8, userRatings: 12000,
        openNow: true, summary: null, mapsUrl: 'https://maps.test/balboa', lat: LK_BALBOA.lat, lng: LK_BALBOA.lng,
      }),
    });
    const supplemented = await wFacts.session.ask({
      kind: 'text', text: 'What time does Balboa Park open?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the supplemented answer is one synth plan',
      supplemented.path === 'shelf-condensed' && supplemented.audio?.kind === 'synth', supplemented.path);
    check('its render is refused behind the box',
      (await wFacts.session.renderAudio(supplemented)) === null && wFacts.calls.synth.length === 0);

    // Box checked from the start: today’s behavior stands —
    // and a follow-up submit still synthesizes nothing on its
    // own (no speculative render, checked box or not).
    const wOn = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
      prefStore: lkMemStore('audio'),
    });
    const first = await wOn.session.ask({
      kind: 'text', text: 'When was this park built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    const firstRender = await wOn.session.renderAudio(first);
    check('a checked box renders as before',
      firstRender !== null && 'blob' in firstRender && wOn.calls.synth.length === 1);
    const second = await wOn.session.ask({
      kind: 'text', text: 'Tell me about Balboa Park', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a follow-up submit synthesizes nothing speculatively', wOn.calls.synth.length === 1);
    const secondRender = await wOn.session.renderAudio(second);
    check('the follow-up renders on its own ask', secondRender !== null && wOn.calls.synth.length === 2);

    // Shelf audio is not a render: the already-rendered file
    // serves its URL behind the unchecked box with zero
    // synthesis, and the heard-ledger rule is untouched.
    const wShelf = makeLookupWorld({ index: lkIndexOf(lkCasaRows), rows: lkCasaRows });
    const shelf = await wShelf.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_CASA), area: { neighborhood: 'Old Town', city: 'San Diego' },
    });
    const shelfRender = await wShelf.session.renderAudio(shelf);
    check('shelf audio serves its URL behind the unchecked box',
      shelfRender !== null && 'url' in shelfRender && wShelf.calls.synth.length === 0);
    wShelf.session.audioSettled(shelf, true);
    check('a completed shelf playback still spends the telling', wShelf.heard.length === 1);
  }

  suite('LK-17 the anaphoric test (unit)');
  {
    check('anaphoric: a pronoun follow-up', lookup.isAnaphoricFollowup?.('How old is it?') === true);
    check('anaphoric: a conjunction + pronoun fragment', lookup.isAnaphoricFollowup?.('and is it open late?') === true);
    check('anaphoric: a “what about” fragment', lookup.isAnaphoricFollowup?.('What about tickets?') === true);
    check('not anaphoric: “what’s this?” points, it does not refer back', lookup.isAnaphoricFollowup?.("What's this?") === false);
    check('not anaphoric: a demonstrative question resolves on its own', lookup.isAnaphoricFollowup?.('When was this park built?') === false);
    check('not anaphoric: a fresh ask in fresh words', lookup.isAnaphoricFollowup?.('Are there taco places open right now around here?') === false);
    check('not anaphoric: an empty text is a photo/deictic ask', lookup.isAnaphoricFollowup?.('') === false);
  }

  // Erik's literal pair (his field report, Dec 2, 2026): Q1 —
  // he asked about a TEMPLE he was looking at; the seat
  // answered with a library story (the temple is the session
  // subject). Q2 — he asked about TACO PLACES OPEN RIGHT NOW;
  // the seat read it against the temple and could not make
  // sense of it. The temple fixture below is that temple.
  const LK_TEMPLE = { lat: 32.76, lng: -117.13 };
  const LK_TEMPLE_STORY = 'The researched story of the temple, its monks and its bells. '.repeat(60);
  const lkTempleRows = [
    lkRow('Wat Thai Buddhist Temple', 'landmark_origin', LK_TEMPLE_STORY, LK_TEMPLE.lat, LK_TEMPLE.lng),
    lkRow('Wat Thai Buddhist Temple', 'corridor', LK_TEMPLE_STORY, LK_TEMPLE.lat, LK_TEMPLE.lng),
  ];

  suite('LK-18 Erik’s pair: the temple, then tacos — the topic shift wins');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkTempleRows),
      rows: lkTempleRows,
      nearby: [
        { name: 'Tacos El Gordo', types: ['restaurant'], rating: 4.6, address: '689 H Street', distanceM: 320 },
        { name: 'City Tacos', types: ['restaurant'], rating: 4.5, address: null, distanceM: 540 },
      ],
      generate: prompt => (prompt.includes('NEARBY PLACES') ? 'NEARBY ANSWER' : 'CONDENSED ANSWER'),
    });
    const q1 = await w.session.ask({
      kind: 'text', text: 'Tell me about this temple', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Q1: the temple answers from the shelf', q1.path === 'shelf-condensed', q1.path);
    check('Q1: the temple is the answer’s place', q1.placeName === 'Wat Thai Buddhist Temple', q1.placeName ?? 'none');
    const q2 = await w.session.ask({
      kind: 'text', text: 'Are there taco places open right now around here?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Q2: the tacos ask takes its own near path', q2.path === 'live' || q2.path === 'places', q2.path);
    check('Q2: the answer is the nearby composition', q2.text === 'NEARBY ANSWER', q2.text);
    check('Q2: the temple is not the answer’s place', q2.placeName !== 'Wat Thai Buddhist Temple', q2.placeName ?? 'none');
    const q2prompt = w.calls.generate[w.calls.generate.length - 1] ?? '';
    check('Q2: the composition is not told the question is about the temple',
      !q2prompt.includes('The question is about:'), q2prompt.slice(0, 120));
    check('Q2: the composition was grounded in the nearby places', q2prompt.includes('NEARBY PLACES'));
    const rowsAfterQ2 = w.calls.rows.length;
    const q3 = await w.session.ask({
      kind: 'text', text: 'What about parking?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Q3: a later fragment does not resurrect the temple', q3.path === 'live', q3.path);
    check('Q3: no temple row was fetched for it', w.calls.rows.length === rowsAfterQ2, JSON.stringify(w.calls.rows));
  }

  suite('LK-19 subject inheritance: genuine follow-ups still inherit');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkTempleRows),
      rows: lkTempleRows,
      generate: () => 'CONDENSED ANSWER',
      facts: () => ({
        name: 'Wat Thai Buddhist Temple', address: '1 Temple Way', rating: 4.9, userRatings: 800,
        openNow: true, summary: null, mapsUrl: 'https://maps.test/temple', lat: LK_TEMPLE.lat, lng: LK_TEMPLE.lng,
      }),
    });
    const q1 = await w.session.ask({
      kind: 'text', text: 'Tell me about this temple', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Q1: the temple answers from the shelf', q1.path === 'shelf-condensed', q1.path);
    const q2 = await w.session.ask({
      kind: 'text', text: 'How old is it?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Q2: the pronoun follow-up still answers from the shelf', q2.path === 'shelf-condensed', q2.path);
    check('Q2: the follow-up’s place is the temple', q2.placeName === 'Wat Thai Buddhist Temple', q2.placeName ?? 'none');
    check('Q2: the composition was fenced to the temple’s story',
      (w.calls.generate[1] ?? '').includes('researched story of the temple'), (w.calls.generate[1] ?? '').slice(0, 80));
    const q3 = await w.session.ask({
      kind: 'text', text: 'What about tickets?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Q3: the fragment follow-up still answers from the shelf', q3.path === 'shelf-condensed', q3.path);
    check('Q3: the fragment’s place is the temple', q3.placeName === 'Wat Thai Buddhist Temple', q3.placeName ?? 'none');
    check('Q3: the facts supplement was asked for the temple',
      w.calls.facts.length === 1 && w.calls.facts[0] === 'Wat Thai Buddhist Temple', JSON.stringify(w.calls.facts));
  }

  suite('LK-20 subject inheritance: a new photo always starts a new subject');
  {
    const w = makeLookupWorld({
      index: lkIndexOf([...lkTempleRows, ...lkBalboaRows]),
      rows: [...lkTempleRows, ...lkBalboaRows],
      vision: () => '{"name":"Balboa Park","what":"a large urban park","confidence":"high"}',
      generate: () => 'CONDENSED ANSWER',
    });
    const q1 = await w.session.ask({
      kind: 'text', text: 'Tell me about this temple', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Q1: the temple is the standing subject', q1.path === 'shelf-condensed' && q1.placeName === 'Wat Thai Buddhist Temple', q1.path);
    const q2 = await w.session.ask({
      kind: 'photo', text: '', image: { data: 'AAAA', mimeType: 'image/jpeg' }, position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Q2: the photo’s place answers from the shelf', q2.path === 'shelf-condensed', q2.path);
    check('Q2: the photo replaced the subject', q2.placeName === 'Balboa Park', q2.placeName ?? 'none');
  }

  suite('LK-21 subject inheritance: a pointing question resolves fresh after a short move');
  {
    const LK_BASILICA = { lat: LK_TEMPLE.lat + 0.00225, lng: LK_TEMPLE.lng }; // ≈250 m north of the temple
    const lkBasilicaRows = [
      lkRow('Mission Basilica', 'landmark_origin', LK_LONG, LK_BASILICA.lat, LK_BASILICA.lng),
      lkRow('Mission Basilica', 'corridor', LK_LONG, LK_BASILICA.lat, LK_BASILICA.lng),
    ];
    const w = makeLookupWorld({
      index: lkIndexOf([...lkTempleRows, ...lkBasilicaRows]),
      rows: [...lkTempleRows, ...lkBasilicaRows],
      generate: () => 'CONDENSED ANSWER',
    });
    const q1 = await w.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Q1: pointing at the temple answers about the temple', q1.placeName === 'Wat Thai Buddhist Temple', q1.placeName ?? 'none');
    const q2 = await w.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BASILICA), area: lkSdArea,
    });
    check('Q2: pointing anew answers from the shelf', q2.path === 'shelf-condensed', q2.path);
    check('Q2: the fresh pointing wins over the carried subject', q2.placeName === 'Mission Basilica', q2.placeName ?? 'none');
  }

  // ---------------------------------------------------------- LK-22..LK-27 — the seat door (Dec 3, 2026)
  // Erik's ruling: tour modes carry a door INTO the seat; the
  // in-tour Q&A is retired behind it (the QA park, mirroring
  // the suggestion park); the seat session opened from a tour
  // is seeded with the tour's place and — the SALVAGE from the
  // retired engine — the tales the tour already told. The
  // App-level wiring (the pill, the pause, the return) is
  // pinned here at the layers the sims can reach: the gates
  // (LK-22), the seeded session (LK-23), the salvage's two
  // behaviors (LK-24/LK-25), the live briefing + the non-door
  // byte-identity (LK-26), and the freeform engine's own
  // pause/carry/resume state (LK-27). The route side is
  // pinned in the route harness's pk block.

  suite('LK-22 the QA park and the seat door gate (unit)');
  {
    check('the QA park ships ON', routeMode.inTourQaPark.parked === true && routeMode.inTourQaParked() === true);
    check('the App Q&A gate is closed for every mode while parked',
      routeMode.qaGateOpen(true, 'passenger') === false &&
      routeMode.qaGateOpen(true, 'driving') === false &&
      routeMode.qaGateOpen(false, 'passenger') === false);
    check('the seat door gate stands where Q&A stood: Passenger/Walking',
      routeMode.seatDoorGateOpen(true, 'passenger') === true);
    check('the seat door gate: Driving gets no door', routeMode.seatDoorGateOpen(true, 'driving') === false);
    check('the seat door gate: flag off gets no door', routeMode.seatDoorGateOpen(false, 'passenger') === false);
    check('the suggestion park is untouched by the QA park',
      routeMode.suggestionsParked() === true && routeMode.suggestionGateOpen(true, 'passenger') === false);
    routeMode.inTourQaPark.parked = false;
    check('one flip restores the Q&A gate (the restore path)',
      routeMode.qaGateOpen(true, 'passenger') === true && routeMode.qaGateOpen(true, 'driving') === false);
    routeMode.inTourQaPark.parked = true;
  }

  suite('LK-23 door-entered session: the anchor is the starting hypothesis');
  {
    const w = makeLookupWorld({
      index: lkIndexOf(lkTempleRows),
      rows: lkTempleRows,
      nearby: [
        { name: 'Tacos El Gordo', types: ['restaurant'], rating: 4.6, address: '689 H Street', distanceM: 320 },
        { name: 'City Tacos', types: ['restaurant'], rating: 4.5, address: null, distanceM: 540 },
      ],
      generate: prompt => (prompt.includes('NEARBY PLACES') ? 'NEARBY ANSWER' : 'CONDENSED ANSWER'),
    });
    const seeded = await w.session.seedFromTour({
      placeKey: 'wat thai buddhist temple',
      placeName: 'Wat Thai Buddhist Temple',
      lat: LK_TEMPLE.lat,
      lng: LK_TEMPLE.lng,
      toldTales: [],
    });
    check('the seed resolves the anchor place', seeded === 'Wat Thai Buddhist Temple', seeded ?? 'none');
    check('the seed files lookup_seeded_from_tour',
      w.events.some(e => e.type === 'lookup_seeded_from_tour' && e.payload.told_tales === 0));
    const q1 = await w.session.ask({
      kind: 'text', text: 'How old is it?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('an anaphoric first ask inherits the anchor', q1.path === 'shelf-condensed', q1.path);
    check('the inherited answer is about the temple', q1.placeName === 'Wat Thai Buddhist Temple', q1.placeName ?? 'none');
    const q2 = await w.session.ask({
      kind: 'text', text: 'Are there taco places open right now around here?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('an independent ask breaks away from the anchor', q2.placeName !== 'Wat Thai Buddhist Temple', q2.placeName ?? 'none');
    const q2prompt = w.calls.generate[w.calls.generate.length - 1] ?? '';
    check('the breakaway composition is not told the question is about the temple',
      !q2prompt.includes('The question is about:'), q2prompt.slice(0, 120));
  }

  suite('LK-24 the salvage: a told tale is dodged for an untold telling of the place');
  {
    const lkTaleARows = [
      lkRow('Balboa Park', 'landmark_building', 'The building tale of Balboa Park, its arches and organs. '.repeat(30), LK_BALBOA.lat, LK_BALBOA.lng),
      lkRow('Balboa Park', 'landmark_cultural', 'The cultural tale of Balboa Park, its gardens and theaters. '.repeat(30), LK_BALBOA.lat, LK_BALBOA.lng),
    ];
    check('fixture: the primary row carries a registry tale',
      taleLockout.taleIdForRow('balboa park', 'landmark_building') === 'tale:balboa-park-landmark-building');
    check('fixture: the alternate row carries a DIFFERENT tale',
      taleLockout.taleIdForRow('balboa park', 'landmark_cultural') === 'tale:balboa-park-landmark-cultural');
    const w = makeLookupWorld({
      index: lkIndexOf(lkTaleARows),
      rows: lkTaleARows,
      generate: () => 'CONDENSED ANSWER',
    });
    await w.session.seedFromTour({
      placeKey: 'balboa park',
      placeName: 'Balboa Park',
      lat: LK_BALBOA.lat,
      lng: LK_BALBOA.lng,
      toldTales: taleLockout.toldTaleCarryFor(['tale:balboa-park-landmark-building']),
    });
    const answer = await w.session.ask({
      kind: 'text', text: 'When was Balboa Park built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the answer still comes from the shelf', answer.path === 'shelf-condensed', answer.path);
    const prompt = w.calls.generate[0] ?? '';
    check('the composition drew on the UNTOLD telling', prompt.includes('cultural tale of Balboa Park'), prompt.slice(0, 120));
    check('the composition did NOT draw on the told telling', !prompt.includes('building tale of Balboa Park'));
    check('the dodge files lookup_told_tale_avoided',
      w.events.some(e => e.type === 'lookup_told_tale_avoided' && e.payload.used_angle === 'landmark_cultural'));
  }

  suite('LK-25 the salvage: no untold telling → acknowledgment, never a replay');
  {
    check('fixture: the casa rows carry one registry tale between them',
      taleLockout.taleIdForRow('casa de bandini', 'landmark_origin') === 'tale:casa-de-bandini-landmark-origin' &&
      taleLockout.taleIdForRow('casa de bandini', 'landmark_origin (short cut)') === 'tale:casa-de-bandini-landmark-origin');
    const w = makeLookupWorld({
      index: lkIndexOf(lkCasaRows),
      rows: lkCasaRows,
      generate: () => 'CONDENSED ANSWER',
    });
    await w.session.seedFromTour({
      placeKey: 'casa de bandini',
      placeName: 'Casa de Bandini',
      lat: LK_CASA.lat,
      lng: LK_CASA.lng,
      toldTales: taleLockout.toldTaleCarryFor(['tale:casa-de-bandini-landmark-origin']),
    });
    const answer = await w.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_CASA), area: { neighborhood: 'Old Town', city: 'San Diego' },
    });
    check('the open tell does NOT replay the told telling’s audio', answer.path !== 'shelf-audio', answer.path);
    check('the answer is the condensed path', answer.path === 'shelf-condensed', answer.path);
    const prompt = w.calls.generate[0] ?? '';
    check('the composition is briefed to acknowledge, not retell',
      prompt.includes('THE TOUR ALREADY TOLD THIS STORY'), prompt.slice(0, 120));
    check('no shelf audio plan rides the answer', answer.audio?.kind !== 'shelf', JSON.stringify(answer.audio));
  }

  suite('LK-26 the salvage: live answers are briefed; a non-door session is byte-identical');
  {
    const casaLabel = taleLockout.taleLabel('tale:casa-de-bandini-landmark-origin');
    check('fixture: the told tale has a label', typeof casaLabel === 'string' && casaLabel.length > 0);
    const seededWorld = makeLookupWorld({
      index: lkIndexOf(lkCasaRows),
      rows: lkCasaRows,
      generate: () => 'LIVE ANSWER',
    });
    await seededWorld.session.seedFromTour({
      placeKey: 'casa de bandini',
      placeName: 'Casa de Bandini',
      lat: LK_CASA.lat,
      lng: LK_CASA.lng,
      toldTales: taleLockout.toldTaleCarryFor(['tale:casa-de-bandini-landmark-origin']),
    });
    await seededWorld.session.ask({
      kind: 'text', text: 'Tell me about the Griffith Observatory', position: lkAt(LK_CASA), area: lkSdArea,
    });
    const seededPrompt = seededWorld.calls.generate[0] ?? '';
    check('the live prompt carries the told-tale briefing', seededPrompt.includes('Tales already told this tour'), seededPrompt.slice(0, 160));
    check('the briefing names the told tale by its label', seededPrompt.includes(casaLabel ?? '—'), seededPrompt.slice(0, 160));
    const mkPlain = () => makeLookupWorld({
      index: lkIndexOf(lkCasaRows),
      rows: lkCasaRows,
      generate: () => 'LIVE ANSWER',
    });
    const plainA = mkPlain();
    const plainB = mkPlain();
    await plainA.session.ask({
      kind: 'text', text: 'Tell me about the Griffith Observatory', position: lkAt(LK_CASA), area: lkSdArea,
    });
    await plainB.session.ask({
      kind: 'text', text: 'Tell me about the Griffith Observatory', position: lkAt(LK_CASA), area: lkSdArea,
    });
    const promptA = plainA.calls.generate[0] ?? '';
    const promptB = plainB.calls.generate[0] ?? '';
    check('a non-door session’s live prompt has no told-tale line', !promptA.includes('Tales already told this tour'));
    check('a non-door session’s live prompt is byte-identical to the standing prompt', promptA === promptB && promptA.length > 0);
    const plainC = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
    });
    await plainC.session.ask({
      kind: 'text', text: 'When was Balboa Park built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a non-door condensed prompt carries no salvage note',
      !(plainC.calls.generate[0] ?? '').includes('THE TOUR ALREADY TOLD THIS STORY'));
  }

  suite('LK-27 the door at the engine (freeform): pause, carry, resume in place');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Balboa Park'), makeCandidate('North Park'), makeCandidate('Hillcrest')],
      library: ['Balboa Park', 'North Park', 'Hillcrest'],
      declaredMode: 'passenger',
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000 }));
    const { tour } = await healthyOpening(world, audio);
    const carryAgrees = t => {
      const carry = t.seatCarry();
      const ls = t.view().lastStory;
      if (ls && !ls.subject.includes(':')) return carry.placeName === ls.label;
      return carry.placeName === t.view().diagnostics.neighborhood;
    };
    check('the carry agrees with the tour’s own last-story state at the opening', carryAgrees(tour));
    tour.onPosition({ lat: UTC.lat + 0.003, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
    for (let i = 0; i < 40; i++) {
      await world.clock.advance(5_000);
    }
    check('the carry still agrees after stories have sounded', carryAgrees(tour));
    const before = tour.view().lastStory;
    tour.pauseByUser();
    check('the door’s pause holds the tour', tour.view().userPaused === true);
    check('the carry is unchanged by the pause', carryAgrees(tour));
    tour.resumeByUser();
    check('resume returns the tour in place: unpaused, active, same last story',
      tour.view().userPaused === false && tour.view().phase === 'active' &&
      tour.view().lastStory?.subject === before?.subject && tour.view().lastStory?.label === before?.label);
    const carry = tour.seatCarry();
    check('the told-tale carry is a list of registry-shaped entries',
      Array.isArray(carry.toldTales) &&
      carry.toldTales.every(t => typeof t.taleId === 'string' && typeof t.label === 'string' && Array.isArray(t.signatureTerms)));
    tour.endTour();
  }

  // ---------------------------------------------------------- LK-28 — the QA log (Dec 2, 2026; staged as LK-16,
  // renumbered on apply Dec 3 — LK-16…LK-27 were taken by the
  // audio gate, the inheritance fix, and the seat door)
  // Erik's directive: "buiod machinery in place to record
  // questions and answers rught now from uesers in QA to
  // monitor wuality". Every settled lookup files exactly one
  // record (core/lookupQaLog.ts) through the session's optional
  // logQa seam: the question as asked, the answer text as
  // rendered, and the seat's account of how the answer was
  // produced. The sink is fire-and-forget — a throwing sink,
  // like a missing table in production, leaves every answer
  // byte-identical. Placement: appended in scenarios.mjs after
  // the LK-27 suite's closing brace, before the FI suites.
  // Requires engine-entry.ts to export lookupQaLog (see
  // APPLY.md). Check count: 30.

  suite('LK-28 the QA log: every settled lookup files one quality record');
  {
    const withQa = w => {
      const qa = [];
      w.deps.logQa = r => qa.push(r);
      return qa;
    };

    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
    });
    const qa = withQa(w);
    const answer = await w.session.ask({
      kind: 'text', text: 'When was this park built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a settled shelf lookup files exactly one record', qa.length === 1, `${qa.length}`);
    const rec = qa[0] ?? {};
    check('the record carries the question as asked', rec.question_text === 'When was this park built?');
    check('the record carries the answer text as rendered', rec.answer_text === 'CONDENSED ANSWER' && rec.answer_text === answer.text);
    check('the shelf source is named in the log taxonomy', rec.answer_source === 'library-condensed', rec.answer_source);
    check('the subject is named, with its shelf key', rec.subject_name === 'Balboa Park' && rec.place_key === 'balboa park');
    check('no supplement is claimed where none rode', rec.facts_supplement_used === false);
    check('the area is a label, the verdict the fence’s', rec.area_label === 'Balboa Park, San Diego' && rec.fence_verdict === 'inside');
    check('latency and followup index ride the record',
      typeof rec.client_latency_ms === 'number' && rec.client_latency_ms >= 0 && rec.followup_index === 0);
    check('the record’s fields are exactly the pinned session fields',
      JSON.stringify(Object.keys(rec).sort()) === JSON.stringify([...lookupQaLog.LOOKUP_QA_SESSION_FIELDS].sort()),
      JSON.stringify(Object.keys(rec)));

    const wAudio = makeLookupWorld({ index: lkIndexOf(lkCasaRows), rows: lkCasaRows });
    const qaAudio = withQa(wAudio);
    await wAudio.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_CASA), area: { neighborhood: 'Old Town', city: 'San Diego' },
    });
    check('an existing-audio answer files as library-audio',
      qaAudio.length === 1 && qaAudio[0].answer_source === 'library-audio');

    const wLive = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows, generate: () => 'LIVE ANSWER',
    });
    const qaLive = withQa(wLive);
    await wLive.session.ask({
      kind: 'text', text: 'Tell me about the Griffith Observatory', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a live answer files as live, with no shelf key',
      qaLive.length === 1 && qaLive[0].answer_source === 'live' && qaLive[0].place_key === null);

    const wDefl = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows, generate: () => lookup.LOOKUP_DEFLECTION,
    });
    const qaDefl = withQa(wDefl);
    await wDefl.session.ask({
      kind: 'text', text: 'What is the capital of France?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a deflection files as a deflection',
      qaDefl.length === 1 && qaDefl[0].answer_source === 'deflection' && qaDefl[0].answer_text === lookup.LOOKUP_DEFLECTION);

    const wPhoto = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows,
      // A vision lane that is DOWN shrugs at once (LK-15's wC
      // pins the same posture). A low-confidence read would
      // first offer the descriptive round and file as
      // clarify-photo — the shrug pinned here is the
      // vision-failure one, the seat's original honest answer.
      vision: () => { throw new Error('lane down'); },
      generate: () => 'SHOULD NOT BE CALLED',
    });
    const qaPhoto = withQa(wPhoto);
    await wPhoto.session.ask({
      kind: 'photo', text: '', image: { data: 'AAAA', mimeType: 'image/jpeg' }, position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('an unidentifiable photo files as the shrug',
      qaPhoto.length === 1 && qaPhoto[0].answer_source === 'shrug', qaPhoto[0]?.answer_source);
    check('the photo record is a photo-kind record', qaPhoto[0]?.input_kind === 'photo');
    check('no image data rides the record', !JSON.stringify(qaPhoto[0]).includes('AAAA'));

    const near300 = { lat: LK_BALBOA.lat + 0.0027, lng: LK_BALBOA.lng };
    const wConf = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows, generate: () => 'CONDENSED ANSWER',
    });
    const qaConf = withQa(wConf);
    await wConf.session.ask({ kind: 'text', text: "What's this?", position: lkAt(near300), area: lkSdArea });
    check('the confirmation itself files as confirm-pending',
      qaConf.length === 1 && qaConf[0].answer_source === 'confirm-pending' && qaConf[0].answer_text === 'Are you looking at Balboa Park?',
      JSON.stringify(qaConf.map(r => r.answer_source)));
    await wConf.session.resolveConfirmation(true);
    check('the confirmed answer files its own record',
      qaConf.length === 2 && qaConf[1].answer_source === 'library-condensed');
    check('the resolution record remembers the clarification',
      qaConf[1]?.clarification?.after_clarification === 'confirm' && qaConf[1]?.clarification?.picked === 'Balboa Park',
      JSON.stringify(qaConf[1]?.clarification));

    const wFacts = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
      facts: () => ({
        name: 'Balboa Park', address: '1549 El Prado', rating: 4.8, userRatings: 12000,
        openNow: true, summary: null, mapsUrl: 'https://maps.test/balboa', lat: LK_BALBOA.lat, lng: LK_BALBOA.lng,
      }),
    });
    const qaFacts = withQa(wFacts);
    await wFacts.session.ask({
      kind: 'text', text: 'What time does Balboa Park open?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a supplemented answer flags the supplement',
      qaFacts.length === 1 && qaFacts[0].facts_supplement_used === true);

    const nowMs = Date.now();
    const capStore = lkMemStore(JSON.stringify({ day: lkLocalDayKey(nowMs), count: lookup.LOOKUP_DAILY_CAP }));
    const wCap = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows, dayStore: capStore, nowMs,
      generate: () => 'SHOULD NOT BE CALLED',
    });
    const qaCap = withQa(wCap);
    await wCap.session.ask({
      kind: 'text', text: 'Tell me about Balboa Park', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a capped ask files as capped', qaCap.length === 1 && qaCap[0].answer_source === 'capped');

    const wAbroad = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows, generate: () => 'LIVE ANSWER',
    });
    const qaAbroad = withQa(wAbroad);
    await wAbroad.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_LA), area: { neighborhood: null, city: 'Los Angeles' },
    });
    check('an abroad record carries the outside verdict and the area label',
      qaAbroad.length === 1 && qaAbroad[0].fence_verdict === 'outside' && qaAbroad[0].area_label === 'Los Angeles');

    const wThrow = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows, generate: () => 'CONDENSED ANSWER',
    });
    wThrow.deps.logQa = () => { throw new Error('sink exploded'); };
    const thrownAnswer = await wThrow.session.ask({
      kind: 'text', text: 'When was this park built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a throwing log sink leaves the answer byte-identical',
      thrownAnswer.path === 'shelf-condensed' && thrownAnswer.text === 'CONDENSED ANSWER', thrownAnswer.path);

    const wBare = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows, generate: () => 'CONDENSED ANSWER',
    });
    const bareAnswer = await wBare.session.ask({
      kind: 'text', text: 'When was this park built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('an unwired seat answers unchanged',
      bareAnswer.path === 'shelf-condensed' && bareAnswer.text === 'CONDENSED ANSWER');

    check('taxonomy: the seat’s paths map to the log’s sources',
      lookupQaLog.answerSourceForLookupPath('shelf-condensed') === 'library-condensed' &&
      lookupQaLog.answerSourceForLookupPath('shelf-audio') === 'library-audio' &&
      lookupQaLog.answerSourceForLookupPath('places') === 'places-live' &&
      lookupQaLog.answerSourceForLookupPath('deflected') === 'deflection' &&
      lookupQaLog.answerSourceForLookupPath('confirm') === 'confirm-pending');
    check('taxonomy: the interview’s paths map too, and an unknown path degrades to failed',
      lookupQaLog.answerSourceForLookupPath('chips') === 'clarify-chips' &&
      lookupQaLog.answerSourceForLookupPath('clarify') === 'clarify-photo' &&
      lookupQaLog.answerSourceForLookupPath('something-new') === 'failed');
    check('the pinned field lists hold no coordinate or image field',
      !lookupQaLog.LOOKUP_QA_LOG_FIELDS.some(f =>
        ['lat', 'lng', 'latitude', 'longitude', 'coordinates', 'photo', 'image', 'image_data'].includes(f)),
      JSON.stringify(lookupQaLog.LOOKUP_QA_LOG_FIELDS));
    check('the row fields are the session fields plus the identity stamp',
      lookupQaLog.LOOKUP_QA_LOG_FIELDS.length === lookupQaLog.LOOKUP_QA_SESSION_FIELDS.length + 2 &&
      lookupQaLog.LOOKUP_QA_LOG_FIELDS[0] === 'device_key' && lookupQaLog.LOOKUP_QA_LOG_FIELDS[1] === 'session_id');
    check('clarification tolerance: chip candidates on an answer read as the offer',
      JSON.stringify(lookupQaLog.clarificationFromAnswer({
        chipCandidates: [
          { placeKey: 'balboa park', placeName: 'Balboa Park' },
          { placeKey: 'casa de bandini', placeName: 'Casa de Bandini' },
        ],
      })) ===
      JSON.stringify({ kind: 'chips', offered: ['Balboa Park', 'Casa de Bandini'] }));
    check('clarification tolerance: an explicit object passes through, a bare answer has none',
      lookupQaLog.clarificationFromAnswer({ clarification: { kind: 'chips', offered: ['X'], round: 1 } })?.round === 1 &&
      lookupQaLog.clarificationFromAnswer({}) === null);
    check('the logger stamps identity and swallows a throwing insert',
      (() => {
        let row = null;
        const log = lookupQaLog.createLookupQaLogger({
          sessionId: 'sess-1', deviceKey: () => 'leo-testkey',
          insert: r => { row = r; },
        });
        log(lookupQaLog.buildLookupQaRecord({
          questionText: 'q', inputKind: 'voice', subjectName: null, placeKey: null, path: 'live',
          answerText: 'a', factsSupplementUsed: false, clarification: null, areaLabel: null,
          fenceVerdict: 'unknown', latencyMs: 12, followupIndex: 3,
        }));
        const okRow = row !== null && row.device_key === 'leo-testkey' && row.session_id === 'sess-1' &&
          row.input_kind === 'voice' && row.followup_index === 3;
        const log2 = lookupQaLog.createLookupQaLogger({
          sessionId: 'sess-1', deviceKey: () => 'leo-testkey',
          insert: () => { throw new Error('no table yet'); },
        });
        let survived = true;
        try {
          log2(lookupQaLog.buildLookupQaRecord({
            questionText: 'q', inputKind: 'text', subjectName: null, placeKey: null, path: 'live',
            answerText: 'a', factsSupplementUsed: false, clarification: null, areaLabel: null,
            fenceVerdict: 'inside', latencyMs: null, followupIndex: 0,
          }));
        } catch { survived = false; }
        return okRow && survived;
      })());
  }

  // ---------------------------------------------------------- LK-29 — the seat fixes + profile/shelf wiring (Dec 3, 2026)
  // Erik's ruling: "Build the 4 fixes + wire profile & shelf
  // in" — on the Dec 2 seat audit's fix list, under the final
  // QA shape (Places grades; Miles + the profile select and
  // present). The pins: the suggestion family grounds (fix 1),
  // the seat's own type set with STORY_TYPES byte-identical
  // (fix 2), quality claims fenced to Places' evidence —
  // briefing plus a post-composition refusal (fix 3), Google
  // named wherever its numbers appear (fix 4), and the
  // wiring: declared tastes steer the pick and the framing
  // while the grades and the order never move, and a shelf
  // place in range can be the pick with its story door —
  // except on a food ask it doesn't answer (the temple rule).

  suite('LK-29 the seat fixes: the suggestion family grounds, claims are fenced, profile + shelf steer the pick');
  {
    // ---- fix 1: the predicate's class, unit-pinned
    check('suggestion-shaped: “where should we eat”', lookup.isSuggestionShapedQuestion('where should we eat') === true);
    check('suggestion-shaped: the seat’s own starter chip', lookup.isSuggestionShapedQuestion('Where do locals actually go?') === true);
    check('suggestion-shaped: “best tacos around”', lookup.isSuggestionShapedQuestion('best tacos around') === true);
    check('suggestion-shaped: the near subset stays in', lookup.isSuggestionShapedQuestion("What's worth seeing near here?") === true);
    check('not suggestion-shaped: an anaphoric fragment', lookup.isSuggestionShapedQuestion('What about tickets?') === false);
    check('not suggestion-shaped: a pronoun follow-up', lookup.isSuggestionShapedQuestion('How old is it?') === false);
    check('not suggestion-shaped: a named subject question', lookup.isSuggestionShapedQuestion('Tell me about the Griffith Observatory') === false);
    check('not suggestion-shaped: a pointing facts question (“is this bar open?”)', lookup.isSuggestionShapedQuestion('Is this bar open?') === false);

    const lkNearSpots = [
      { name: 'Fancy Museum Cafe', types: ['cafe'], rating: 4.9, userRatings: 2100, address: '1 Prado Way', distanceM: 210 },
      { name: 'Taco Stand', types: ['mexican_restaurant'], rating: 4.2, userRatings: 640, address: null, distanceM: 380 },
      { name: 'Weak Taco Truck', types: ['restaurant'], rating: 3.9, userRatings: 95, address: null, distanceM: 150 },
    ];

    // ---- fix 1: the missed phrasings reach Places (captured calls prove grounding)
    for (const [label, q] of [
      ['where should we eat', 'where should we eat'],
      ['the locals chip', 'Where do locals actually go?'],
      ['best tacos around', 'best tacos around'],
    ]) {
      const w = makeLookupWorld({
        index: lkIndexOf(lkBalboaRows),
        rows: lkBalboaRows,
        nearby: lkNearSpots,
        generate: () => 'A grounded answer.',
      });
      const answer = await w.session.ask({ kind: 'text', text: q, position: lkAt(LK_BALBOA), area: lkSdArea });
      check(`grounded (${label}): Places was asked`, w.calls.nearby.length === 1, JSON.stringify(w.calls.nearby));
      check(`grounded (${label}): the composition was briefed with the nearby places`,
        (w.calls.generate[0] ?? '').includes('NEARBY PLACES'));
      check(`grounded (${label}): the answer is the grounded composition`, answer.path === 'live', answer.path);
    }

    // ---- fix 1: zero ungrounded suggestion answers
    {
      const w = makeLookupWorld({ index: [], rows: [], nearby: [], generate: () => 'INVENTED ANSWER' });
      const answer = await w.session.ask({
        kind: 'text', text: 'where should we eat', position: lkAt(LK_BALBOA), area: lkSdArea,
      });
      check('an empty pool serves the honest empty, never an invention',
        answer.text === lookup.LOOKUP_NO_NEARBY_TEXT && answer.path === 'places', answer.text);
      check('no composition was dispatched against an empty pool', w.calls.generate.length === 0);
      const w2 = makeLookupWorld({ index: [], rows: [], nearby: lkNearSpots, generate: () => 'INVENTED ANSWER' });
      const noFix = await w2.session.ask({ kind: 'text', text: 'where should we eat', position: null, area: null });
      check('a suggestion ask with no fix asks for the ground it needs',
        noFix.text === lookup.LOOKUP_NO_FIX_TEXT, noFix.text);
      check('no Places call and no composition happen without a fix',
        w2.calls.nearby.length === 0 && w2.calls.generate.length === 0);
    }

    // ---- fix 2: the seat's own type set; STORY_TYPES byte-identical
    check('STORY_TYPES stands byte-identical (the shared fence is untouched)',
      JSON.stringify(facts.STORY_TYPES) === JSON.stringify([
        'tourist_attraction', 'museum', 'park', 'church', 'zoo', 'aquarium', 'stadium', 'library',
        'university', 'cemetery', 'art_gallery', 'performing_arts_theater', 'marina', 'lighthouse',
      ]), JSON.stringify(facts.STORY_TYPES));
    check('the seat set carries the story types plus food/drink, inside Places’ 50-type cap',
      facts.SEAT_NEAR_TYPES.length <= 50 &&
      facts.STORY_TYPES.every(t => facts.SEAT_NEAR_TYPES.includes(t)) &&
      ['restaurant', 'cafe', 'coffee_shop', 'bar', 'bakery', 'mexican_restaurant', 'seafood_restaurant']
        .every(t => facts.SEAT_NEAR_TYPES.includes(t)),
      JSON.stringify(facts.SEAT_NEAR_TYPES));
    {
      const bodies = [];
      const stubFetch = async (url, init) => {
        bodies.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => ({ places: [] }) };
      };
      await facts.searchNearbyWithKeyWalk(LK_BALBOA, 1200, ['k'], stubFetch, { sleep: async () => {} });
      check('the default near call still fences on STORY_TYPES exactly',
        JSON.stringify(bodies[0]?.includedTypes) === JSON.stringify(facts.STORY_TYPES),
        JSON.stringify(bodies[0]?.includedTypes));
      await facts.searchNearbyWithKeyWalk(LK_BALBOA, 1200, ['k'], stubFetch, {
        sleep: async () => {},
        includedTypes: facts.SEAT_NEAR_TYPES,
      });
      check('the seat-typed near call fences on the seat set',
        JSON.stringify(bodies[1]?.includedTypes) === JSON.stringify(facts.SEAT_NEAR_TYPES) &&
        bodies[1].includedTypes.includes('restaurant'),
        JSON.stringify(bodies[1]?.includedTypes?.length));
    }

    // ---- fix 3: the claim fence, unit-pinned
    const lkEvidence = [
      { name: 'Weak Taco Truck', rating: 3.9 },
      { name: 'Fancy Museum Cafe', rating: 4.9 },
    ];
    check('fence: an invented rating is a violation',
      lookup.unsupportedQualityClaim('The truck is rated 5.0, easily.', lkEvidence) !== null);
    check('fence: a stated rating that matches Places’ stands',
      lookup.unsupportedQualityClaim('The truck is rated 3.9 on Google.', lkEvidence) === null);
    check('fence: praise naming the lower-rated place is a violation',
      lookup.unsupportedQualityClaim('Weak Taco Truck is the best spot here, the locals’ favorite.', lkEvidence) !== null);
    check('fence: praise naming the top-rated place stands',
      lookup.unsupportedQualityClaim('Fancy Museum Cafe is the top-rated spot here.', lkEvidence) === null);
    check('fence: non-quality praise (nearest) is selection, not grading',
      lookup.unsupportedQualityClaim('Weak Taco Truck is the closest of the lot, 150 m away.', lkEvidence) === null);

    // ---- fix 3 + 4: the adversarial composition is refused; the mechanical list serves, Google named
    {
      const w = makeLookupWorld({
        index: [],
        rows: [],
        nearby: lkNearSpots,
        generate: () => 'Weak Taco Truck is the best taco spot around here — the locals’ favorite, rated 5.0 stars.',
      });
      const answer = await w.session.ask({
        kind: 'text', text: 'where should we eat', position: lkAt(LK_BALBOA), area: lkSdArea,
      });
      check('an unsupported composition is refused for the mechanical list', answer.path === 'places', answer.path);
      check('the refusal was filed', w.events.some(e => e.type === 'lookup_claim_fenced'));
      check('the list states Places’ numbers verbatim, named as Google’s',
        answer.text.includes('Weak Taco Truck — 150 m away, rated 3.9 on Google') &&
        answer.text.includes('Fancy Museum Cafe — 210 m away, rated 4.9 on Google'), answer.text);
      check('the invented number never reaches the walker', !answer.text.includes('5.0'), answer.text);
      const w2 = makeLookupWorld({
        index: [],
        rows: [],
        nearby: lkNearSpots,
        generate: () => 'Fancy Museum Cafe is the top-rated spot here, rated 4.9 on Google.',
      });
      const ok = await w2.session.ask({
        kind: 'text', text: 'where should we eat', position: lkAt(LK_BALBOA), area: lkSdArea,
      });
      check('a composition that rides the evidence stands', ok.path === 'live' && ok.text.startsWith('Fancy Museum Cafe'), ok.text);
    }

    // ---- fix 4: the facts forms name Google
    {
      const f = {
        name: 'Some Place', address: null, rating: 4.6, userRatings: 1234,
        openNow: null, summary: null, mapsUrl: null, lat: 0, lng: 0,
      };
      check('the facts answer names Google', lookup.composeFactsText(f).includes('Rated 4.6 on Google, from 1,234 reviews.'),
        lookup.composeFactsText(f));
      check('the facts supplement names Google', lookup.composeFactsLine(f).includes('rated 4.6 on Google, from 1,234 reviews'),
        lookup.composeFactsLine(f));
    }

    // ---- the wiring: profile steering changes the pick; grades and order never move
    {
      const w = makeLookupWorld({
        index: [],
        rows: [],
        nearby: lkNearSpots,
        profile: { cuisines: ['tacos-mexican'], drinks: [], activities: [], storyTopics: [] },
        generate: () => 'A grounded answer.',
      });
      const answer = await w.session.ask({
        kind: 'text', text: 'where should we eat', position: lkAt(LK_BALBOA), area: lkSdArea,
      });
      check('the declared taste steers the pick off Places’ first result', answer.placeName === 'Taco Stand', answer.placeName ?? 'none');
      const prompt = w.calls.generate[0] ?? '';
      check('the briefing names the pick and its taste reason',
        prompt.includes('LEAD WITH THIS PICK: Taco Stand') && prompt.includes('Tacos & Mexican'), prompt.slice(0, 400));
      check('the briefing carries the declared tastes as framing',
        prompt.includes("THE WALKER'S DECLARED TASTES"), prompt.slice(0, 400));
      check('Places’ order stands in the briefing (the pick is named first, not re-sorted)',
        prompt.indexOf('Fancy Museum Cafe') > -1 && prompt.indexOf('Fancy Museum Cafe') < prompt.indexOf('Taco Stand'));
      check('the non-pick keeps its exact grade in the briefing',
        prompt.includes('Fancy Museum Cafe') && prompt.includes('rated 4.9 on Google'));
      check('the pick was filed as a profile pick',
        w.events.some(e => e.type === 'lookup_near_pick' && e.payload.reason === 'profile' && e.payload.interest === 'tacos-mexican'),
        JSON.stringify(w.events.filter(e => e.type === 'lookup_near_pick')));
      const w2 = makeLookupWorld({
        index: [],
        rows: [],
        nearby: lkNearSpots,
        generate: () => 'A grounded answer.',
      });
      const plain = await w2.session.ask({
        kind: 'text', text: 'where should we eat', position: lkAt(LK_BALBOA), area: lkSdArea,
      });
      check('with no profile, the pick is Places’ own first candidate', plain.placeName === 'Fancy Museum Cafe', plain.placeName ?? 'none');
      check('with no profile, no tastes line briefs the composition',
        !(w2.calls.generate[0] ?? '').includes('DECLARED TASTES'));
    }

    // ---- the wiring: the shelf stands in the near pool, and can carry the pick + its story door
    {
      const w = makeLookupWorld({
        index: lkIndexOf(lkCasaRows),
        rows: lkCasaRows,
        nearby: [],
        generate: () => 'A grounded answer.',
      });
      const answer = await w.session.ask({
        kind: 'text', text: "What's worth seeing near here?", position: lkAt(LK_CASA), area: { neighborhood: 'Old Town', city: 'San Diego' },
      });
      const prompt = w.calls.generate[0] ?? '';
      check('a shelf place in range joins the pool and is briefed as Miles’ own',
        prompt.includes('Casa de Bandini') && prompt.includes('Miles holds a story about this place'), prompt.slice(0, 400));
      check('the shelf place is the pick on a general ask', answer.placeName === 'Casa de Bandini', answer.placeName ?? 'none');
      check('the answer carries its story door', answer.showMoreDoor === true);
      const more = await w.session.askMore();
      check('the story door opens the shelf’s own telling',
        more !== null && more.placeName === 'Casa de Bandini' && (more.path === 'shelf-condensed' || more.path === 'shelf-audio'),
        more?.path ?? 'none');
      const w2 = makeLookupWorld({
        index: lkIndexOf(lkCasaRows),
        rows: lkCasaRows,
        nearby: [
          { name: 'Casa de Bandini', types: ['restaurant'], rating: 4.7, userRatings: 900, address: null, distanceM: 60 },
          { name: 'Taco Stand', types: ['mexican_restaurant'], rating: 4.2, userRatings: 640, address: null, distanceM: 380 },
        ],
        generate: () => 'A grounded answer.',
      });
      const food = await w2.session.ask({
        kind: 'text', text: 'where should we eat', position: lkAt(LK_CASA), area: { neighborhood: 'Old Town', city: 'San Diego' },
      });
      check('a Places candidate Miles holds a story about can be the pick on a food ask it answers',
        food.placeName === 'Casa de Bandini' && food.showMoreDoor === true, food.placeName ?? 'none');
      check('its Places grade stands verbatim beside the shelf knowledge',
        (w2.calls.generate[0] ?? '').includes('rated 4.7 on Google') &&
        (w2.calls.generate[0] ?? '').includes('Miles holds a story about this place'));
      check('the pick was filed as a shelf pick',
        w2.events.some(e => e.type === 'lookup_near_pick' && e.payload.reason === 'shelf'),
        JSON.stringify(w2.events.filter(e => e.type === 'lookup_near_pick')));
    }

    // ---- the temple rule, unit-pinned at the pick: shelf knowledge never leads an ask it doesn't answer
    {
      const templeCandidate = {
        name: 'Wat Thai Buddhist Temple', types: [], rating: null, userRatings: null, address: null,
        distanceM: 40, shelfKnown: true, shelfPlace: { placeKey: 'wat thai buddhist temple' }, fromShelf: true,
      };
      const tacoCandidate = {
        name: 'Tacos El Gordo', types: ['restaurant'], rating: 4.6, userRatings: 800, address: null,
        distanceM: 320, shelfKnown: false, shelfPlace: null, fromShelf: false,
      };
      const noProfile = { cuisines: [], drinks: [], activities: [], storyTopics: [] };
      const foodPick = lookup.chooseNearPick([tacoCandidate, templeCandidate], noProfile, 'taco places open right now around here');
      check('on a food ask, the temple is not the pick (Erik’s pair, at the pick)',
        foodPick?.candidate.name === 'Tacos El Gordo' && foodPick?.reason === 'places-first',
        JSON.stringify(foodPick?.candidate.name));
      const sightPick = lookup.chooseNearPick([tacoCandidate, templeCandidate], noProfile, "What's worth seeing near here?");
      check('on a general ask, the shelf place can lead',
        sightPick?.candidate.name === 'Wat Thai Buddhist Temple' && sightPick?.reason === 'shelf',
        JSON.stringify(sightPick?.candidate.name));
    }
  }

  // ---------------------------------------------------------- LK-30..LK-35 — the QA improvements build (Dec 3, 2026; renumbered from LK-28..LK-33 at the re-stack — LK-28 is the QA log's, LK-29 the seat fixes')
  // Erik, from the six-ideas list: "for 5, lets dk all 6".
  // Five land here: open-now truthfulness (LK-30, LK-35),
  // the anchor pivot (LK-31), front-loaded answers (LK-32),
  // the shareable card (LK-33), and on-device lookup history
  // (LK-34). The sixth — shelf-gap harvesting — is the QA
  // log's own harvest and stands in that build's suites.

  const lkHoursOpen = (closes = '11 PM', kitchen = null) => ({
    openNow: true, closesAtLabel: closes, opensAtLabel: null, kitchenClosesAtLabel: kitchen, known: true,
  });
  const lkHoursClosed = (opens = '9 AM') => ({
    openNow: false, closesAtLabel: null, opensAtLabel: opens, kitchenClosesAtLabel: null, known: true,
  });
  const lkHoursUnknown = {
    openNow: null, closesAtLabel: null, opensAtLabel: null, kitchenClosesAtLabel: null, known: false,
  };

  suite('LK-30 open-now truthfulness: evidence filters, unknowns are spoken, closed is never open');
  {
    check('time-claim: “open right now”', lookup.isOpenNowShapedQuestion('Are there taco places open right now around here?') === true);
    check('time-claim: “still open”', lookup.isOpenNowShapedQuestion('Is it still open?') === true);
    check('time-claim: “open late”', lookup.isOpenNowShapedQuestion('And is it open late?') === true);
    check('time-claim: “when does the kitchen close”', lookup.isOpenNowShapedQuestion('When does the kitchen close?') === true);
    check('time-claim: a story ask is not', lookup.isOpenNowShapedQuestion('Tell me about this place') === false);

    const pool = [
      { name: 'ClosedCarl', types: ['restaurant'], rating: 4.9, address: null, distanceM: 100, hours: lkHoursClosed() },
      { name: 'OpenOlivia', types: ['restaurant'], rating: 4.7, address: null, distanceM: 300, hours: lkHoursOpen('11 PM', '10:30 PM') },
      { name: 'UnknownUmar', types: ['restaurant'], rating: 4.5, address: null, distanceM: 500, hours: lkHoursUnknown },
    ];
    const demand = lookup.openNowDemand(pool, 'What is open right now near here?');
    check('the demand applies on evidence', demand.applied === true && demand.evidenced === true);
    check('the survivors are the evidenced-open, in Places’ order',
      demand.pool.length === 1 && demand.pool[0].name === 'OpenOlivia', JSON.stringify(demand.pool.map(p => p.name)));
    check('the closed and the unknown are counted, not dropped silently',
      demand.closed.length === 1 && demand.unknownCount === 1);
    const noClaim = lookup.openNowDemand(pool, 'What is near here?');
    check('no time claim, no filter — the pool stands whole', noClaim.applied === false && noClaim.pool.length === 3);
    const blind = lookup.openNowDemand([pool[2]], 'What is open right now near here?');
    check('no evidence anywhere: nothing filtered, nothing claimable',
      blind.applied === false && blind.evidenced === false && blind.unknownCount === 1);

    // The filtered fallback: the closed place never reaches
    // the list; the survivor carries its hours; the unknown
    // is spoken for.
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      nearby: pool,
      generate: () => { throw new Error('lane down'); },
    });
    const filtered = await w.session.ask({
      kind: 'text', text: 'What taco places are open right now around here?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the filtered answer is the places list', filtered.path === 'places', filtered.path);
    check('the open survivor leads with its hours', filtered.text.includes('OpenOlivia') && filtered.text.includes('open now till 11 PM'), filtered.text);
    check('the closed place is never named, let alone called open', !filtered.text.includes('ClosedCarl'), filtered.text);
    check('the unknown is spoken as unknown',
      filtered.text.includes("doesn't list its hours") || filtered.text.includes("don't list their hours"), filtered.text);

    // Nothing evidenced-open: a deterministic answer, no
    // composition at all.
    const w2 = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      nearby: [pool[0], { ...pool[2], name: 'ClosedCora', hours: lkHoursClosed(null) }],
      generate: () => 'SHOULD NOT BE CALLED',
    });
    const noneOpen = await w2.session.ask({
      kind: 'text', text: 'What is open right now near here?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('nothing open: the plain answer stands', noneOpen.text.startsWith('Nothing I can check near you is open right now.'), noneOpen.text);
    check('nothing open: the nearest reopening is spoken from evidence', noneOpen.text.includes('ClosedCarl opens 9 AM'), noneOpen.text);
    check('nothing open: no composition was spent on it', w2.calls.generate.length === 0);

    // No evidence anywhere: the composition proceeds, briefed
    // that no openness may be claimed.
    const w3 = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      nearby: [{ name: 'Tacos El Gordo', types: ['restaurant'], rating: 4.6, address: null, distanceM: 320 }],
      generate: prompt => (prompt.includes('NEARBY PLACES') ? 'NEARBY ANSWER' : 'A composed answer.'),
    });
    const blind2 = await w3.session.ask({
      kind: 'text', text: 'Are there taco places open right now around here?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('no evidence: the composition still answers', blind2.path === 'live' && blind2.text === 'NEARBY ANSWER', blind2.path);
    const blindPrompt = w3.calls.generate[w3.calls.generate.length - 1] ?? '';
    check('no evidence: the composition is briefed to claim no openness',
      blindPrompt.includes('none of the places above lists hours'), blindPrompt.slice(0, 200));

    // The single-place supplement under a time claim: hours
    // labels ride the facts line.
    const w4 = makeLookupWorld({
      index: lkIndexOf(lkTempleRows),
      rows: lkTempleRows,
      generate: () => 'CONDENSED ANSWER',
      facts: () => ({
        name: 'Wat Thai Buddhist Temple', address: '1 Temple Way', rating: 4.9, userRatings: 800,
        openNow: true, hours: lkHoursOpen('11 PM', '10:30 PM'), summary: null,
        mapsUrl: 'https://maps.test/temple', lat: LK_TEMPLE.lat, lng: LK_TEMPLE.lng,
      }),
    });
    await w4.session.ask({ kind: 'text', text: 'Tell me about this temple', position: lkAt(LK_TEMPLE), area: lkSdArea });
    const supp = await w4.session.ask({ kind: 'text', text: 'And is it open late?', position: lkAt(LK_TEMPLE), area: lkSdArea });
    check('the supplement carries the close', supp.text.includes('open now (till 11 PM)'), supp.text);
    check('the supplement carries the kitchen close', supp.text.includes('kitchen till 10:30 PM'), supp.text);
  }

  suite('LK-31 the anchor pivot: a follow-up about the subject searches from the subject');
  {
    const LK_NORTH = { lat: LK_TEMPLE.lat + 0.00225, lng: LK_TEMPLE.lng }; // the walker, ≈250 m from the temple
    const w = makeLookupWorld({
      index: lkIndexOf(lkTempleRows),
      rows: lkTempleRows,
      nearby: [{ name: 'Temple Cafe', types: ['cafe'], rating: 4.4, address: null, distanceM: 80 }],
      generate: prompt => (prompt.includes('NEARBY PLACES') ? 'NEARBY ANSWER' : 'CONDENSED ANSWER'),
    });
    const q1 = await w.session.ask({ kind: 'text', text: 'Tell me about this temple', position: lkAt(LK_TEMPLE), area: lkSdArea });
    check('Q1: the temple is the subject', q1.placeName === 'Wat Thai Buddhist Temple', q1.placeName ?? 'none');
    const q2 = await w.session.ask({ kind: 'text', text: "What's worth seeing near it?", position: lkAt(LK_NORTH), area: lkSdArea });
    check('Q2: the near ask answers', q2.path === 'live' && q2.text === 'NEARBY ANSWER', q2.path);
    check('Q2: the search centered on the SUBJECT, not the walker',
      w.calls.nearby.length === 1 && w.calls.nearby[0].c.lat === LK_TEMPLE.lat && w.calls.nearby[0].c.lng === LK_TEMPLE.lng,
      JSON.stringify(w.calls.nearby));
    const pivotPrompt = w.calls.generate[w.calls.generate.length - 1] ?? '';
    check('Q2: the composition is briefed with the pivot', pivotPrompt.includes('THE PIVOT') && pivotPrompt.includes('Around Wat Thai Buddhist Temple'), pivotPrompt.slice(0, 200));

    // The control: "near here" stays the walker's ground.
    const w2 = makeLookupWorld({
      index: lkIndexOf(lkTempleRows),
      rows: lkTempleRows,
      nearby: [{ name: 'Temple Cafe', types: ['cafe'], rating: 4.4, address: null, distanceM: 80 }],
      generate: prompt => (prompt.includes('NEARBY PLACES') ? 'NEARBY ANSWER' : 'CONDENSED ANSWER'),
    });
    await w2.session.ask({ kind: 'text', text: 'Tell me about this temple', position: lkAt(LK_TEMPLE), area: lkSdArea });
    await w2.session.ask({ kind: 'text', text: "What's worth seeing near here?", position: lkAt(LK_NORTH), area: lkSdArea });
    check('control: “near here” centers on the walker',
      w2.calls.nearby.length === 1 && w2.calls.nearby[0].c.lat === LK_NORTH.lat && w2.calls.nearby[0].c.lng === LK_NORTH.lng,
      JSON.stringify(w2.calls.nearby));
    const controlPrompt = w2.calls.generate[w2.calls.generate.length - 1] ?? '';
    check('control: no pivot briefing rides it', !controlPrompt.includes('THE PIVOT'));

    // The fallback names the pivot in the open.
    const w3 = makeLookupWorld({
      index: lkIndexOf(lkTempleRows),
      rows: lkTempleRows,
      nearby: [{ name: 'Temple Cafe', types: ['cafe'], rating: 4.4, address: null, distanceM: 80 }],
      generate: prompt => {
        if (prompt.includes('NEARBY PLACES')) throw new Error('lane down');
        return 'CONDENSED ANSWER';
      },
    });
    await w3.session.ask({ kind: 'text', text: 'Tell me about this temple', position: lkAt(LK_TEMPLE), area: lkSdArea });
    const fb = await w3.session.ask({ kind: 'text', text: 'Anything good around there?', position: lkAt(LK_NORTH), area: lkSdArea });
    check('the fallback heads itself with the pivot', fb.text.startsWith('Around Wat Thai Buddhist Temple: '), fb.text);
  }

  suite('LK-32 front-loaded answers: name + verdict in the first sentence');
  {
    const sents = shareCard.splitSentences('Rated 4.8 from 12,000 reviews. Open now. One more thing');
    check('the sentence splitter is decimal-safe', sents.length === 3 && sents[0].includes('4.8'), JSON.stringify(sents));

    const openFacts = {
      name: 'Kitchen Test Cafe', address: '1 Test Way', rating: 4.6, userRatings: 900,
      openNow: true, hours: lkHoursOpen('11 PM', '10:30 PM'), summary: 'A test summary.',
      mapsUrl: null, lat: LK_BALBOA.lat, lng: LK_BALBOA.lng,
    };
    const factsText = lookup.composeFactsText(openFacts, { timeClaim: true });
    const firstSentence = shareCard.firstSentencesOf(factsText, 1);
    check('the facts answer leads with name + verdict',
      firstSentence.startsWith('Kitchen Test Cafe — ') && firstSentence.includes('open now, till 11 PM') && firstSentence.includes('Rated 4.6 on Google'),
      firstSentence);
    check('the kitchen close is spoken where the data carries it', factsText.includes('The kitchen closes at 10:30 PM.'), factsText);
    const closedText = lookup.composeFactsText({ ...openFacts, openNow: false, hours: lkHoursClosed('tomorrow at 9 AM') });
    check('a closed place leads with its reopening',
      shareCard.firstSentencesOf(closedText, 1).includes('closed right now — opens tomorrow at 9 AM'), closedText);
    const unknownText = lookup.composeFactsText({ ...openFacts, openNow: null, hours: lkHoursUnknown }, { timeClaim: true });
    check('under a time claim, unknown hours are said plainly',
      unknownText.includes("Google doesn't list their hours"), unknownText);
    const unknownQuiet = lookup.composeFactsText({ ...openFacts, openNow: null, hours: lkHoursUnknown });
    check('without a time claim, unknown hours stay unspoken — never implied either way',
      !unknownQuiet.includes("doesn't list their hours"), unknownQuiet);

    // The composition briefings carry the front-load rule.
    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'CONDENSED ANSWER',
    });
    await w.session.ask({ kind: 'text', text: 'When was this park built?', position: lkAt(LK_BALBOA), area: lkSdArea });
    check('the condensed briefing front-loads',
      (w.calls.generate[0] ?? '').includes("Open with the place's name and the point of the answer in the first sentence"),
      (w.calls.generate[0] ?? '').slice(0, 120));
    const w2 = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'LIVE ANSWER',
    });
    await w2.session.ask({ kind: 'text', text: 'Tell me about the Griffith Observatory', position: lkAt(LK_BALBOA), area: lkSdArea });
    check('the live briefing front-loads',
      (w2.calls.generate[0] ?? '').includes('the FIRST sentence names the place'),
      (w2.calls.generate[0] ?? '').slice(0, 200));

    // A facts answer end-to-end (photo-named, off the shelf):
    // its first sentence is name + verdict.
    const w3 = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      vision: () => '{"name":"Griffith Observatory","what":"an observatory","confidence":"high"}',
      facts: () => ({
        name: 'Griffith Observatory', address: '2800 E Observatory Rd', rating: 4.8, userRatings: 21000,
        openNow: true, hours: lkHoursOpen('10 PM'), summary: null, mapsUrl: 'https://maps.test/griffith',
        lat: 34.118, lng: -118.300,
      }),
      generate: () => 'SHOULD NOT BE CALLED',
    });
    const factsAnswer = await w3.session.ask({
      kind: 'photo', text: 'Is it open right now?', image: { data: 'AAAA', mimeType: 'image/jpeg' },
      position: lkAt(LK_LA), area: { neighborhood: null, city: 'Los Angeles' },
    });
    check('the facts answer stands', factsAnswer.path === 'places', factsAnswer.path);
    check('its first sentence is name + verdict',
      shareCard.firstSentencesOf(factsAnswer.text, 1).startsWith('Griffith Observatory — ') &&
      shareCard.firstSentencesOf(factsAnswer.text, 1).includes('open now, till 10 PM'),
      factsAnswer.text);
  }

  suite('LK-33 the shareable card: composed from the answer in hand');
  {
    const card = shareCard.composeShareCard({
      placeName: 'Balboa Park',
      text: 'Balboa Park is the cultural heart of the city. It holds seventeen museums and gardens. A third sentence follows.',
      sourceLabel: 'From the library',
    });
    check('the card’s title is the answer’s place', card.title === 'Balboa Park');
    check('the card’s lead is the answer’s own opening',
      card.lead === 'Balboa Park is the cultural heart of the city. It holds seventeen museums and gardens.', card.lead);
    check('the card carries the source label', card.sourceLabel === 'From the library');
    check('the card signs with the brand line', card.footer === shareCard.SHARE_CARD_FOOTER);
    const long = shareCard.composeShareCard({
      placeName: null,
      text: `${'A very long opening sentence about a place and its people, its harbor, its hills, and its long and storied history across the centuries of the city by the bay. '.repeat(4)}`,
      sourceLabel: null,
    });
    check('a long lead is measured for the card’s face', long.lead.length <= 300 && long.lead.endsWith('…'), `${long.lead.length}`);
    check('a place-less answer titles the seat', long.title === 'Ask Miles');

    const w = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows),
      rows: lkBalboaRows,
      generate: () => 'Balboa Park began in 1868. It is the nation’s largest urban cultural park.',
    });
    const answer = await w.session.ask({ kind: 'text', text: 'Tell me about Balboa Park', position: lkAt(LK_BALBOA), area: lkSdArea });
    const fromAnswer = shareCard.composeShareCard(answer);
    check('the card composes from the session’s actual answer',
      fromAnswer.title === 'Balboa Park' && fromAnswer.lead === answer.text, fromAnswer.lead);
    w.session.noteAnswerShared();
    check('the share files one scalar event', w.events.some(e => e.type === 'lookup_answer_shared'));
  }

  suite('LK-34 lookup history: Tuesday resolves, clearing wipes, absence is byte-identical');
  {
    // The store itself (unit).
    const store = lkMemStore(null);
    check('a fresh store is empty', lookupHistory.loadLookupHistory(store).length === 0);
    lookupHistory.recordLookupHistory(store, {
      subjectName: 'Tacos El Gordo', placeKey: null, lat: 32.69, lng: -117.15,
      question: 'Are there taco places open right now around here?',
      lead: 'Worth a look near you: Tacos El Gordo — 320 m away, rated 4.6.',
      sourceLabel: 'Live answer', atMs: new Date(2026, 11, 1, 12).getTime(),
    });
    check('a recorded lookup loads back', lookupHistory.loadLookupHistory(store).length === 1);
    for (let i = 0; i < 55; i++) {
      lookupHistory.recordLookupHistory(store, {
        subjectName: `Place ${i}`, placeKey: null, lat: null, lng: null,
        question: 'q', lead: 'A lead.', sourceLabel: null, atMs: new Date(2026, 11, 1, 13).getTime(),
      });
    }
    const capped = lookupHistory.loadLookupHistory(store);
    check('the store caps at its ceiling, newest first', capped.length === 50 && capped[0].subjectName === 'Place 54');
    lookupHistory.clearLookupHistory(store);
    check('clearing wipes the store fully', lookupHistory.loadLookupHistory(store).length === 0);

    const TUE = new Date(2026, 11, 1, 12).getTime();
    const THU = new Date(2026, 11, 3, 12).getTime();
    check('a weekday reference names its day', lookupHistory.referencedDayKey('that taco place from Tuesday', THU) !== null &&
      lookupHistory.referencedDayKey('that taco place from Tuesday', THU) === lookupHistory.referencedDayKey('anything today', TUE));
    check('no day named, no day key', lookupHistory.referencedDayKey('that taco place', THU) === null);
    check('reference detection: the Tuesday shape', lookupHistory.isHistoryReferenceQuestion('What was that taco place from Tuesday?') === true);
    check('reference detection: an ordinary ask is not', lookupHistory.isHistoryReferenceQuestion('Are there taco places open right now around here?') === false);

    // The session arc: Tuesday's lookup, Thursday's reference.
    const histStore = lkMemStore(null);
    const tueWorld = makeLookupWorld({
      index: lkIndexOf(lkTempleRows),
      rows: lkTempleRows,
      historyStore: histStore,
      nowMs: TUE,
      nearby: [{ name: 'Tacos El Gordo', types: ['restaurant'], rating: 4.6, address: '689 H Street', distanceM: 320, lat: 32.69, lng: -117.15 }],
      generate: () => { throw new Error('lane down'); },
    });
    const tueAnswer = await tueWorld.session.ask({
      kind: 'text', text: 'Are there taco places open right now around here?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Tuesday: the near answer stands', tueAnswer.path === 'places', tueAnswer.path);
    const entries = lookupHistory.loadLookupHistory(histStore);
    check('Tuesday: the lookup was filed on-device',
      entries.length === 1 && entries[0].subjectName === 'Tacos El Gordo', JSON.stringify(entries.map(e => e.subjectName)));
    check('Tuesday: the filed lead is the answer’s own first sentence',
      entries[0]?.lead === shareCard.firstSentencesOf(tueAnswer.text, 1), entries[0]?.lead);

    const thuWorld = makeLookupWorld({
      index: lkIndexOf(lkTempleRows),
      rows: lkTempleRows,
      historyStore: histStore,
      nowMs: THU,
      facts: () => ({
        name: 'Tacos El Gordo', address: '689 H Street', rating: 4.6, userRatings: 3100,
        openNow: true, hours: lkHoursOpen('11 PM'), summary: null, mapsUrl: 'https://maps.test/gordo',
        lat: 32.69, lng: -117.15,
      }),
      generate: () => 'A composed answer.',
    });
    const ref = await thuWorld.session.ask({
      kind: 'text', text: 'What was that taco place from Tuesday?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('Thursday: the reference resolves to the stored lookup', ref.path === 'history', ref.path);
    check('Thursday: the re-presentation names the place and its day',
      ref.text.includes('Tacos El Gordo') && ref.text.includes('from your Tuesday lookup'), ref.text);
    check('Thursday: the hit was filed', thuWorld.events.some(e => e.type === 'lookup_history_hit'));
    check('Thursday: the re-presentation was NOT filed as a new lookup',
      lookupHistory.loadLookupHistory(histStore).length === 1);
    const verify = await thuWorld.session.ask({
      kind: 'text', text: 'Is that taco place from Tuesday open right now?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('asking more re-verifies live: the facts answer, not the stored lead',
      verify.path === 'places' && thuWorld.calls.facts.includes('Tacos El Gordo'), verify.path);
    check('the live answer carries today’s evidence', verify.text.includes('open now, till 11 PM'), verify.text);

    // A wrong day is a miss; a cleared store is a miss; both
    // fall back to the ordinary paths.
    const wrongDay = await thuWorld.session.ask({
      kind: 'text', text: 'What was that taco place from Monday?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('a reference to a day with no lookup misses', wrongDay.path !== 'history', wrongDay.path);
    lookupHistory.clearLookupHistory(histStore);
    const clearedWorld = makeLookupWorld({
      index: lkIndexOf(lkTempleRows), rows: lkTempleRows, historyStore: histStore, nowMs: THU,
      generate: () => 'A composed answer.',
    });
    const afterClear = await clearedWorld.session.ask({
      kind: 'text', text: 'What was that taco place from Tuesday?', position: lkAt(LK_TEMPLE), area: lkSdArea,
    });
    check('after clearing, the reference takes the ordinary path', afterClear.path !== 'history', afterClear.path);

    // Byte-identity: no store wired vs an empty store wired.
    const noStore = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows, generate: () => 'CONDENSED ANSWER',
    });
    const emptyStore = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows, historyStore: lkMemStore(null), generate: () => 'CONDENSED ANSWER',
    });
    const a1 = await noStore.session.ask({ kind: 'text', text: 'Tell me about Balboa Park', position: lkAt(LK_BALBOA), area: lkSdArea });
    const a2 = await emptyStore.session.ask({ kind: 'text', text: 'Tell me about Balboa Park', position: lkAt(LK_BALBOA), area: lkSdArea });
    check('an empty history changes nothing', a1.text === a2.text && a1.path === a2.path);
  }

  suite('LK-35 hours evidence: the freshness arithmetic in spoken labels (unit)');
  {
    const OFFSET = -480; // San Diego (PST)
    const WED_11AM_LOCAL = Date.UTC(2026, 11, 2, 19, 0); // Wed Dec 2, 2026, 11:00 local
    const dayPeriod = (day, openH, closeH, closeDay = day) => ({
      open: { day, hour: openH, minute: 0 }, close: { day: closeDay, hour: closeH, minute: 0 },
    });
    const ev = placesHours.hoursEvidenceFromWire({
      regular: { periods: [dayPeriod(3, 9, 23)] },
      utcOffsetMinutes: OFFSET,
      nowMs: WED_11AM_LOCAL,
    });
    check('open on the place’s own periods', ev.openNow === true && ev.known === true);
    check('the close is spoken in the place’s local hour', ev.closesAtLabel === '11 PM', ev.closesAtLabel ?? 'none');
    const evClosed = placesHours.hoursEvidenceFromWire({
      regular: { periods: [dayPeriod(3, 9, 23)] },
      utcOffsetMinutes: OFFSET,
      nowMs: Date.UTC(2026, 11, 2, 15, 0), // 07:00 local
    });
    check('closed before opening: the next opening is today’s', evClosed.openNow === false && evClosed.opensAtLabel === '9 AM', evClosed.opensAtLabel ?? 'none');
    const evTomorrow = placesHours.hoursEvidenceFromWire({
      regular: { periods: [dayPeriod(4, 9, 17)] },
      utcOffsetMinutes: OFFSET,
      nowMs: Date.UTC(2026, 11, 3, 4, 0), // Wed 20:00 local
    });
    check('the next opening tomorrow says so', evTomorrow.opensAtLabel === 'tomorrow at 9 AM', evTomorrow.opensAtLabel ?? 'none');
    const evKitchen = placesHours.hoursEvidenceFromWire({
      regular: { periods: [dayPeriod(3, 9, 23)] },
      secondary: [{ secondaryHoursType: 'KITCHEN', periods: [{ open: { day: 3, hour: 9, minute: 0 }, close: { day: 3, hour: 22, minute: 30 } }] }],
      utcOffsetMinutes: OFFSET,
      nowMs: WED_11AM_LOCAL,
    });
    check('the kitchen’s close rides the evidence', evKitchen.kitchenClosesAtLabel === '10:30 PM', evKitchen.kitchenClosesAtLabel ?? 'none');
    const evWireOnly = placesHours.hoursEvidenceFromWire({
      regular: { openNow: true },
      utcOffsetMinutes: OFFSET,
      nowMs: WED_11AM_LOCAL,
    });
    check('the wire’s own openNow stands when no periods do — with no invented label',
      evWireOnly.openNow === true && evWireOnly.known === true && evWireOnly.closesAtLabel === null);
    const evNone = placesHours.hoursEvidenceFromWire({ utcOffsetMinutes: OFFSET, nowMs: WED_11AM_LOCAL });
    check('no hours at all: unknown, and spoken as such', evNone.known === false && evNone.openNow === null);
    check('the time label reads place-local', placesHours.timeLabel(Date.UTC(2026, 11, 2, 7, 30), OFFSET) === '11:30 PM');
  }


  // ---------------------------------------------------------- LK-36 — heading-aware pointing (Dec 3, 2026)
  // Erik's ruling: "heading now but keep stteet view in back
  // pocket if it becomes useful possibly" — with his trust
  // note: "if you are driving the gps coordinates and heading
  // might nkt be as helpfuk so follow up questions may ve
  // needed". The compass sample arrives on the ask input as
  // headingDeg, exactly as the capture layer (core/
  // deviceHeading.ts) hands it over, and works as a SOFT
  // ranking signal over shelf candidates only: it orders the
  // chip offer and breaks the confident band's tie toward the
  // faced place. It never hides or strikes a candidate,
  // never promotes a confirm-band place into a silent pick,
  // never touches Places' order, a name, or a photo. At
  // vehicular speed the sample is discarded and the silent
  // pick stands down — the bounded interview carries the
  // disambiguation. No heading at trusted speed is the
  // pre-heading seat, byte for byte.

  const lkConeRows = [
    lkRow('North Tower', 'story', LK_LONG, LK_BALBOA.lat + 0.0027, LK_BALBOA.lng), // ≈300 m, bearing 0°
    lkRow('East Museum', 'story', LK_LONG, LK_BALBOA.lat, LK_BALBOA.lng + 0.0038), // ≈356 m, bearing ≈90°
    lkRow('South Hall', 'story', LK_LONG, LK_BALBOA.lat - 0.0040, LK_BALBOA.lng), // ≈444 m, bearing 180°
    lkRow('Far East Arch', 'story', LK_LONG, LK_BALBOA.lat, LK_BALBOA.lng + 0.0051), // ≈477 m, bearing ≈90°
  ];
  const lkFaceRows = [
    lkRow('Behind Tower', 'story', LK_LONG, LK_BALBOA.lat - 0.0005, LK_BALBOA.lng), // ≈55 m, bearing 180°
    lkRow('Front Museum', 'story', LK_LONG, LK_BALBOA.lat + 0.0011, LK_BALBOA.lng), // ≈122 m, bearing 0°
  ];
  const lkProject = a => JSON.stringify({
    path: a.path, text: a.text, placeName: a.placeName, sourceLabel: a.sourceLabel,
    confirmPlaceName: a.confirmPlaceName, chipCandidates: a.chipCandidates, shelfHit: a.shelfHit,
  });
  const lkEventTypes = w => JSON.stringify(w.events.map(e => e.type));
  const lkHeadingEvents = w => w.events.filter(e => e.type === 'lookup_heading');

  suite('LK-36 heading: the pure helpers (unit)');
  {
    check('cone half-angle is 45°', lookup.LOOKUP_HEADING_CONE_HALF_DEG === 45);
    check('vehicular threshold is the driving boundary, 6.0 m/s', lookup.LOOKUP_VEHICULAR_SPEED_MPS === 6);
    check('heading normalize: 360 wraps to 0', lookup.normalizeHeadingDeg(360) === 0);
    check('heading normalize: -90 is 270', lookup.normalizeHeadingDeg(-90) === 270);
    check('heading normalize: NaN is no heading', lookup.normalizeHeadingDeg(NaN) === null);
    check('heading normalize: absent is no heading',
      lookup.normalizeHeadingDeg(null) === null && lookup.normalizeHeadingDeg(undefined) === null);
    check('vehicular: 6.0 m/s is vehicular (the boundary stands down)', lookup.isVehicularSpeed(6) === true);
    check('vehicular: 5.9 m/s is trusted', lookup.isVehicularSpeed(5.9) === false);
    check('vehicular: a walking pace is trusted', lookup.isVehicularSpeed(1.4) === false);
    check('vehicular: unknown speed is trusted (no evidence of motion)',
      lookup.isVehicularSpeed(null) === false && lookup.isVehicularSpeed(undefined) === false);
    check('vehicular: an invalid negative speed is trusted', lookup.isVehicularSpeed(-1) === false);
    check('cone: dead ahead is in', lookup.candidateInCone(90, 90) === true);
    check('cone: the 45° edge is in', lookup.candidateInCone(90, 135) === true);
    check('cone: past the edge is out', lookup.candidateInCone(90, 136) === false);
    check('cone: across north wraps (350° vs 10°)', lookup.candidateInCone(350, 10) === true);
    check('cone: behind is out', lookup.candidateInCone(0, 180) === false);
  }

  suite('LK-36 heading: the capture layer (unit)');
  {
    const dh = deviceHeading;
    check('capture: webkitCompassHeading reads as-is',
      dh.headingFromOrientationEvent({ alpha: null, webkitCompassHeading: 90 }) === 90);
    check('capture: webkitCompassHeading normalizes',
      dh.headingFromOrientationEvent({ alpha: null, webkitCompassHeading: -10 }) === 350);
    check('capture: an absolute alpha complements (counterclockwise → compass)',
      dh.headingFromOrientationEvent({ alpha: 90, absolute: true }) === 270);
    check('capture: absolute alpha 0 is north', dh.headingFromOrientationEvent({ alpha: 0, absolute: true }) === 0);
    check('capture: a relative-only event is refused', dh.headingFromOrientationEvent({ alpha: 90, absolute: false }) === null);
    check('capture: an alpha with no absoluteness claim is refused', dh.headingFromOrientationEvent({ alpha: 90 }) === null);
    check('capture: an empty event is refused', dh.headingFromOrientationEvent({ alpha: null, absolute: true }) === null);
    const listeners = new Map();
    const fakeTarget = {
      addEventListener: (t, fn) => listeners.set(t, fn),
      removeEventListener: (t, fn) => { if (listeners.get(t) === fn) listeners.delete(t); },
    };
    let nowMs = 1_000_000;
    const sampler = new dh.DeviceHeadingSampler({ target: fakeTarget, now: () => nowMs });
    check('capture: no sample before any event', sampler.freshHeadingDeg() === null);
    sampler.start();
    check('capture: the sampler listens on both event names',
      listeners.has('deviceorientationabsolute') && listeners.has('deviceorientation'));
    listeners.get('deviceorientation')({ alpha: 90, absolute: false });
    check('capture: a relative event never becomes a sample', sampler.freshHeadingDeg() === null);
    listeners.get('deviceorientationabsolute')({ alpha: 270, absolute: true });
    check('capture: an absolute event becomes the sample (alpha 270 → heading 90)', sampler.freshHeadingDeg() === 90);
    nowMs += dh.HEADING_FRESH_MS;
    check('capture: a sample at the freshness bound still reads', sampler.freshHeadingDeg() === 90);
    nowMs += 1;
    check('capture: a sample past the bound is stale — no heading', sampler.freshHeadingDeg() === null);
    listeners.get('deviceorientation')({ alpha: 0, absolute: true, webkitCompassHeading: 180 });
    check('capture: a fresh event replaces the stale sample', sampler.freshHeadingDeg() === 180);
    sampler.stop();
    check('capture: stop removes the listeners',
      !listeners.has('deviceorientation') && !listeners.has('deviceorientationabsolute'));
    check('capture: with no permission gate on the platform, the request resolves granted',
      (await dh.requestDeviceHeadingPermission()) === true);
    const hadDoe = 'DeviceOrientationEvent' in globalThis;
    const prevDoe = globalThis.DeviceOrientationEvent;
    globalThis.DeviceOrientationEvent = { requestPermission: async () => 'granted' };
    check('capture: an iOS-style grant resolves granted', (await dh.requestDeviceHeadingPermission()) === true);
    globalThis.DeviceOrientationEvent = { requestPermission: async () => 'denied' };
    check('capture: an iOS-style denial resolves refused, never throws',
      (await dh.requestDeviceHeadingPermission()) === false);
    globalThis.DeviceOrientationEvent = {
      requestPermission: async () => { throw new Error('gate error'); },
    };
    check('capture: a throwing gate resolves refused', (await dh.requestDeviceHeadingPermission()) === false);
    if (hadDoe) globalThis.DeviceOrientationEvent = prevDoe;
    else delete globalThis.DeviceOrientationEvent;
  }

  suite('LK-36 heading: the cone orders the chip offer — the set never changes');
  {
    const mk = () => makeLookupWorld({
      index: lkIndexOf(lkConeRows), rows: lkConeRows, generate: () => 'CONDENSED ANSWER',
    });
    const w = mk();
    const ask = await w.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: 90,
    });
    check('four plausible places still return the chip question', ask.path === 'chips', ask.path);
    check('the offered set is the nearest three — the in-cone fourth displaces nobody',
      JSON.stringify(ask.chipCandidates?.map(c => c.placeName).sort()) ===
        JSON.stringify(['East Museum', 'North Tower', 'South Hall']),
      JSON.stringify(ask.chipCandidates));
    check('the in-cone candidate stands first', ask.chipCandidates?.[0]?.placeName === 'East Museum',
      JSON.stringify(ask.chipCandidates));
    check('distance order holds on the cone’s far side',
      ask.chipCandidates?.[1]?.placeName === 'North Tower' && ask.chipCandidates?.[2]?.placeName === 'South Hall');
    check('the question text names the faced place first',
      ask.text.indexOf('East Museum') >= 0 && ask.text.indexOf('East Museum') < ask.text.indexOf('North Tower'),
      ask.text);
    check('the truncated fourth is not named', !ask.text.includes('Far East Arch'), ask.text);
    check('the heading telemetry filed, scalar only',
      lkHeadingEvents(w).length === 1 && lkHeadingEvents(w)[0].payload.heading_used === true &&
        lkHeadingEvents(w)[0].payload.vehicular === false && lkHeadingEvents(w)[0].payload.outcome === 'chips' &&
        lkHeadingEvents(w)[0].payload.pick_in_cone === true,
      JSON.stringify(lkHeadingEvents(w)));
    const picked = await w.session.resolveChip('east museum');
    check('a chip pick answers the faced place from the shelf',
      picked?.path === 'shelf-condensed' && picked?.placeName === 'East Museum', picked?.path ?? 'none');
    const wc = mk();
    const askC = await wc.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('control, no heading: the offer stands in distance order',
      JSON.stringify(askC.chipCandidates?.map(c => c.placeName)) ===
        JSON.stringify(['North Tower', 'East Museum', 'South Hall']),
      JSON.stringify(askC.chipCandidates));
    check('control, no heading: no heading telemetry files', lkHeadingEvents(wc).length === 0);
  }

  suite('LK-36 heading: the cone breaks the confident band’s tie toward the faced place');
  {
    const mk = () => makeLookupWorld({
      index: lkIndexOf(lkFaceRows), rows: lkFaceRows, generate: () => 'CONDENSED ANSWER',
    });
    const w = mk();
    const ask = await w.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: 0,
    });
    check('facing the farther in-band place answers it silently',
      ask.path === 'shelf-condensed' && ask.placeName === 'Front Museum', `${ask.path} ${ask.placeName ?? ''}`);
    check('the heading telemetry files the cone pick',
      lkHeadingEvents(w).length === 1 && lkHeadingEvents(w)[0].payload.outcome === 'confident' &&
        lkHeadingEvents(w)[0].payload.pick_in_cone === true,
      JSON.stringify(lkHeadingEvents(w)));
    const wc = mk();
    const askC = await wc.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('control, no heading: the nearest answers, as before',
      askC.path === 'shelf-condensed' && askC.placeName === 'Behind Tower', `${askC.path} ${askC.placeName ?? ''}`);
    check('control, no heading: no heading telemetry files', lkHeadingEvents(wc).length === 0);
    const wFace = mk();
    const askF = await wFace.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: 180,
    });
    check('facing the nearest changes nothing: it answers, filed in-cone',
      askF.placeName === 'Behind Tower' && lkHeadingEvents(wFace)[0]?.payload.pick_in_cone === true,
      `${askF.placeName ?? ''} ${JSON.stringify(lkHeadingEvents(wFace))}`);
    const wSide = mk();
    const askS = await wSide.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: 90,
    });
    check('facing neither (both out of cone): the nearest still answers',
      askS.placeName === 'Behind Tower', askS.placeName ?? '');
    check('the out-of-cone pick files as such', lkHeadingEvents(wSide)[0]?.payload.pick_in_cone === false);
  }

  suite('LK-36 heading: the confirm flow is unchanged — the cone never promotes a confirm-band place');
  {
    const soloRows = [lkRow('Solo Tower', 'story', LK_LONG, LK_BALBOA.lat + 0.0027, LK_BALBOA.lng)]; // ≈300 m north
    const mk = () => makeLookupWorld({
      index: lkIndexOf(soloRows), rows: soloRows, generate: () => 'CONDENSED ANSWER',
    });
    const wIn = mk();
    const askIn = await wIn.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: 0,
    });
    check('facing a lone confirm-band place still confirms first',
      askIn.path === 'confirm' && askIn.confirmPlaceName === 'Solo Tower', askIn.path);
    check('the confirm files its in-cone pick',
      lkHeadingEvents(wIn)[0]?.payload.outcome === 'confirm' && lkHeadingEvents(wIn)[0]?.payload.pick_in_cone === true);
    const wOut = mk();
    const askOut = await wOut.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: 180,
    });
    check('facing away from it confirms just the same',
      askOut.path === 'confirm' && askOut.confirmPlaceName === 'Solo Tower', askOut.path);
    check('the away-facing confirm files out-of-cone', lkHeadingEvents(wOut)[0]?.payload.pick_in_cone === false);
    const accepted = await wIn.session.resolveConfirmation(true);
    check('the confirmed answer stands behind the place',
      accepted?.path === 'shelf-condensed' && accepted?.placeName === 'Solo Tower', accepted?.path ?? 'none');
  }

  suite('LK-36 heading: vehicular speed stands the cone down (Erik’s trust note)');
  {
    const mk = () => makeLookupWorld({
      index: lkIndexOf(lkFaceRows), rows: lkFaceRows, generate: () => 'CONDENSED ANSWER',
    });
    // The promotion geometry of the suite above, at drive speed.
    const w = mk();
    const ask = await w.session.ask({
      kind: 'text', text: "What's this?",
      position: { ...lkAt(LK_BALBOA), speedMps: 15 }, area: lkSdArea, headingDeg: 0,
    });
    check('at vehicular speed the silent pick stands down: the interview asks', ask.path === 'chips', ask.path);
    check('the cone ordering is suppressed: distance order stands',
      JSON.stringify(ask.chipCandidates?.map(c => c.placeName)) === JSON.stringify(['Behind Tower', 'Front Museum']),
      JSON.stringify(ask.chipCandidates));
    check('the telemetry files the stand-down',
      lkHeadingEvents(w).length === 1 && lkHeadingEvents(w)[0].payload.vehicular === true &&
        lkHeadingEvents(w)[0].payload.heading_used === false && lkHeadingEvents(w)[0].payload.pick_in_cone === null,
      JSON.stringify(lkHeadingEvents(w)));
    const soloRows = [lkRow('Front Museum', 'story', LK_LONG, LK_BALBOA.lat + 0.0011, LK_BALBOA.lng)];
    const mkSolo = () => makeLookupWorld({
      index: lkIndexOf(soloRows), rows: soloRows, generate: () => 'CONDENSED ANSWER',
    });
    const wDrive = mkSolo();
    const askDrive = await wDrive.session.ask({
      kind: 'text', text: "What's this?",
      position: { ...lkAt(LK_BALBOA), speedMps: 15 }, area: lkSdArea, headingDeg: 0,
    });
    check('a lone in-band place at vehicular speed confirms instead of asserting',
      askDrive.path === 'confirm' && askDrive.confirmPlaceName === 'Front Museum', askDrive.path);
    const wWalk = mkSolo();
    const askWalk = await wWalk.session.ask({
      kind: 'text', text: "What's this?",
      position: { ...lkAt(LK_BALBOA), speedMps: 1.2 }, area: lkSdArea, headingDeg: 0,
    });
    check('the same geometry at walking pace asserts silently, as specced',
      askWalk.path === 'shelf-condensed' && askWalk.placeName === 'Front Museum',
      `${askWalk.path} ${askWalk.placeName ?? ''}`);
    const wStill = mkSolo();
    const askStill = await wStill.session.ask({
      kind: 'text', text: "What's this?",
      position: { ...lkAt(LK_BALBOA), speedMps: 0 }, area: lkSdArea, headingDeg: 0,
    });
    check('a stationary fix asserts silently', askStill.path === 'shelf-condensed', askStill.path);
    const wEdge = mkSolo();
    const askEdge = await wEdge.session.ask({
      kind: 'text', text: "What's this?",
      position: { ...lkAt(LK_BALBOA), speedMps: 6 }, area: lkSdArea, headingDeg: 0,
    });
    check('at the 6.0 m/s boundary the stand-down already applies', askEdge.path === 'confirm', askEdge.path);
    const wPromo = mk();
    const askPromo = await wPromo.session.ask({
      kind: 'text', text: "What's this?",
      position: { ...lkAt(LK_BALBOA), speedMps: 1.2 }, area: lkSdArea, headingDeg: 0,
    });
    check('walking pace keeps the cone promotion of the base spec',
      askPromo.path === 'shelf-condensed' && askPromo.placeName === 'Front Museum',
      `${askPromo.path} ${askPromo.placeName ?? ''}`);
  }

  suite('LK-36 heading: absent heading is the pre-heading seat, byte for byte; Places, names, photos never see it');
  {
    const mkFace = () => makeLookupWorld({
      index: lkIndexOf(lkFaceRows), rows: lkFaceRows, generate: () => 'CONDENSED ANSWER',
    });
    const wNull = mkFace();
    const aNull = await wNull.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: null,
    });
    const wAbsent = mkFace();
    const aAbsent = await wAbsent.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('headingDeg: null answers identically to no field at all', lkProject(aNull) === lkProject(aAbsent));
    check('the event streams are identical too', lkEventTypes(wNull) === lkEventTypes(wAbsent));
    check('no heading telemetry files in either',
      lkHeadingEvents(wNull).length === 0 && lkHeadingEvents(wAbsent).length === 0);
    const wBad = mkFace();
    const aBad = await wBad.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: NaN,
    });
    check('a NaN heading is no heading', lkProject(aBad) === lkProject(aAbsent) && lkHeadingEvents(wBad).length === 0);
    const wNoFix = mkFace();
    const aNoFix = await wNoFix.session.ask({
      kind: 'text', text: "What's this?", position: null, area: lkSdArea, headingDeg: 0,
    });
    check('a heading with no fix resolves nothing and files nothing',
      aNoFix.path === 'live' && lkHeadingEvents(wNoFix).length === 0, aNoFix.path);

    // Places' order: the near path never consults the cone.
    const nearbyFixture = [
      { name: 'Zebra Tacos', types: ['restaurant'], rating: 4.1, address: null, distanceM: 300 },
      { name: 'Alpha Cafe', types: ['cafe'], rating: 4.9, address: null, distanceM: 120 },
      { name: 'Middle Deli', types: ['restaurant'], rating: 4.5, address: null, distanceM: 200 },
    ];
    const mkNear = () => makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows, nearby: nearbyFixture, generate: () => 'LIVE ANSWER',
    });
    const wNearH = mkNear();
    const aNearH = await wNearH.session.ask({
      kind: 'text', text: "What's worth seeing near here?", position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: 0,
    });
    const wNear = mkNear();
    const aNear = await wNear.session.ask({
      kind: 'text', text: "What's worth seeing near here?", position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    const promptH = wNearH.calls.generate[0] ?? '';
    const promptN = wNear.calls.generate[0] ?? '';
    check('the near answer is identical with a heading present', lkProject(aNearH) === lkProject(aNear));
    check('the grounding prompt is byte-identical — Places order untouched',
      promptH === promptN && promptH.length > 0);
    check('the prompt carries Places’ own order (Zebra, Alpha, Middle — not distance, not cone)',
      promptH.indexOf('Zebra Tacos') >= 0 && promptH.indexOf('Zebra Tacos') < promptH.indexOf('Alpha Cafe') &&
        promptH.indexOf('Alpha Cafe') < promptH.indexOf('Middle Deli'),
      promptH.slice(0, 300));
    check('no heading telemetry files on the near path', lkHeadingEvents(wNearH).length === 0);

    // A name and a photo resolve above proximity; the cone is never reached.
    const wNamed = makeLookupWorld({
      index: lkIndexOf(lkConeRows), rows: lkConeRows, generate: () => 'CONDENSED ANSWER',
    });
    const aNamed = await wNamed.session.ask({
      kind: 'text', text: 'Tell me about East Museum', position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: 270,
    });
    check('a named question answers its place with a heading present',
      aNamed.path === 'shelf-condensed' && aNamed.placeName === 'East Museum',
      `${aNamed.path} ${aNamed.placeName ?? ''}`);
    check('no heading telemetry files under a name', lkHeadingEvents(wNamed).length === 0);
    const wPhoto = makeLookupWorld({
      index: lkIndexOf(lkBalboaRows), rows: lkBalboaRows,
      vision: () => '{"name":"Balboa Park","what":"a park","confidence":"high"}',
      generate: () => 'CONDENSED ANSWER',
    });
    const aPhoto = await wPhoto.session.ask({
      kind: 'photo', text: '', image: { data: 'x', mimeType: 'image/jpeg' },
      position: lkAt(LK_BALBOA), area: lkSdArea, headingDeg: 270,
    });
    check('a photo identification answers its place with a heading present',
      (aPhoto.path === 'shelf-condensed' || aPhoto.path === 'shelf-audio') && aPhoto.placeName === 'Balboa Park',
      `${aPhoto.path} ${aPhoto.placeName ?? ''}`);
    check('no heading telemetry files under a photo', lkHeadingEvents(wPhoto).length === 0);
  }

  // ---------------------------------------------------------- FI: the forced first intro (Dec 2, 2026)
  // Erik's ruling: the first neighborhood welcome intro is
  // FORCED — even if super brief — just to situate the user.
  // The floor is the opening cascade's last rung: live missed
  // AND the variant-aware shelf fallback nulled → the briefest
  // honest shelf form serves (a heard-crossday telling
  // included, for the first intro only). FI-3/FI-4 pin the
  // highway refinement: at freeway pace the fitted form wins
  // over a full-length welcome longer than its crossing; at
  // surface pace the full form stands.

  suite('FI-1 forced floor: live misses + heard-crossday fallback null → the floor serves the briefest form');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['University City'] });
    // The intro was heard on a previous day; the shelf holds
    // NO greeting variant, so the variant rule's deliberate
    // null is the fallback's answer (the pre-floor silence).
    world.seams.fetchHeardTopics = async () => ['University City'];
    // Live hangs past the 12 s deadline (the ledger lands
    // long before the race resolves).
    world.genStoryBehavior = () =>
      new Promise(res =>
        world.clock.setTimeout(
          () => res('A slow welcome to the neighborhood, arriving after its moment. '.repeat(3)),
          20_000,
        ),
      );
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    const floors = world.eventsOf('welcome_floor_served');
    check('the floor served exactly once', floors.length === 1,
      JSON.stringify(floors.map(e => e.payload)));
    check('the floor form is the briefest base row (the heard telling, re-served by ruling)',
      floors[0]?.payload.form === 'briefest' && floors[0]?.payload.angle === 'neighborhood_intro' &&
      floors[0]?.payload.heard_crossday === true,
      JSON.stringify(floors[0]?.payload));
    const played = welcomePlayed(world, 'welcome:university city');
    check('the floor welcome committed, sourced library', played.length === 1 &&
      played[0]?.payload.source === 'library', JSON.stringify(played.map(e => e.payload)));
    check('the floor welcome sounded to completion',
      world.eventsOf('story_playback').some(e => e.payload.subject === 'welcome:university city' && e.payload.sounded === true));
    check('the banked intro audio is what played',
      audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/university-city/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    await world.clock.advance(220_000); // far past the 180 s owed cooldown
    check('no owed retry follows a floor serve (the opening is discharged)',
      welcomePromptsFor(world, 'University City').length === 1,
      `prompts=${welcomePromptsFor(world, 'University City').length}`);
    check('the tour itself is unharmed', tour.view().phase === 'active', tour.view().phase);
    tour.endTour();
  }

  suite('FI-2 forced floor cascade: a short cut on the shelf beats the heard full telling');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['University City'],
      library: [{ name: 'University City', angles: ['neighborhood_intro (short cut)'], lat: UTC.lat, lng: UTC.lng }],
    });
    world.seams.fetchHeardTopics = async () => ['University City'];
    world.genStoryBehavior = () =>
      new Promise(res =>
        world.clock.setTimeout(
          () => res('A slow welcome to the neighborhood, arriving after its moment. '.repeat(3)),
          20_000,
        ),
      );
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    const floors = world.eventsOf('welcome_floor_served');
    check('the floor served the short cut, not the full telling',
      floors.length === 1 && floors[0]?.payload.form === 'cut' &&
      floors[0]?.payload.angle === 'neighborhood_intro (short cut)',
      JSON.stringify(floors.map(e => e.payload)));
    const played = welcomePlayed(world, 'welcome:university city');
    check('the committed welcome is the cut (telemetry angle)',
      played.length === 1 && played[0]?.payload.angle === 'neighborhood_intro (short cut)',
      JSON.stringify(played.map(e => e.payload)));
    check('the cut audio played; the heard full telling never did',
      audio.log.some(e => typeof e.src === 'string' && e.src.includes('neighborhood_intro (short cut).wav')) &&
      !audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/university-city/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('the floor welcome sounded to completion',
      world.eventsOf('story_playback').some(e => e.payload.subject === 'welcome:university city' && e.payload.sounded === true));
    tour.endTour();
  }

  suite('FI-3 opening form fit: at freeway pace the entry variant beats a full welcome longer than its crossing');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['University City'],
      entryIntros: ['University City'],
    });
    // Live fails outright: the shelf fallback serves — and
    // the plain intro (~150 s of text) is longer than the
    // whole freeway crossing of the footprint (~86 s at
    // 28 m/s), so the fitted entry form must win.
    world.genStoryBehavior = () => {
      throw new Error('story quota tripped');
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC, 28);
    await world.clock.advance(60_000);
    const played = welcomePlayed(world, 'welcome:university city');
    check('the fitted ENTRY variant committed, not the full plain form',
      played.length === 1 && played[0]?.payload.angle === 'neighborhood_intro_entry',
      JSON.stringify(played.map(e => e.payload)));
    const fitted = world.eventsOf('welcome_form_fitted').filter(e => e.payload.subject === 'welcome:university city');
    check('welcome_form_fitted filed for the opening (plain → entry)',
      fitted.length === 1 && fitted[0].payload.opening === true &&
      fitted[0].payload.from_angle === 'neighborhood_intro' &&
      fitted[0].payload.to_angle === 'neighborhood_intro_entry',
      JSON.stringify(fitted.map(e => e.payload)));
    check('the floor never fired (a higher rung served)',
      world.eventsOf('welcome_floor_served').length === 0);
    check('the entry audio played; the plain audio never did',
      audio.log.some(e => typeof e.src === 'string' && e.src.includes('neighborhood_intro_entry.wav')) &&
      !audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/university-city/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    check('the fitted welcome sounded to completion',
      world.eventsOf('story_playback').some(e => e.payload.subject === 'welcome:university city' && e.payload.sounded === true));
    tour.endTour();
  }

  suite('FI-4 opening form fit: at surface pace the full welcome stands unchanged');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['University City'],
      entryIntros: ['University City'],
    });
    world.genStoryBehavior = () => {
      throw new Error('story quota tripped');
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio); // surface pace, 8 m/s
    const played = welcomePlayed(world, 'welcome:university city');
    check('the full plain form committed at surface pace',
      played.length === 1 && played[0]?.payload.angle === 'neighborhood_intro',
      JSON.stringify(played.map(e => e.payload)));
    check('no opening fit was filed', world.eventsOf('welcome_form_fitted').length === 0,
      JSON.stringify(world.eventsOf('welcome_form_fitted').map(e => e.payload)));
    check('the floor never fired', world.eventsOf('welcome_floor_served').length === 0);
    check('the plain audio played; the entry audio never did',
      audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('library/university-city/neighborhood_intro.wav')) &&
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('neighborhood_intro_entry.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    tour.endTour();
  }

  suite('FI-5 forced floor: silent when a higher rung serves (live wins, heard ledger standing)');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, { candidates: [], intros: ['University City'] });
    // The floor's prime case — a heard intro with no greeting
    // variant — but live lands inside its deadline, so no
    // lower rung is ever reached.
    world.seams.fetchHeardTopics = async () => ['University City'];
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    const played = welcomePlayed(world, 'welcome:university city');
    check('the live welcome committed', played.length === 1 && played[0]?.payload.source === 'live',
      JSON.stringify(played.map(e => e.payload)));
    check('the floor never fired', world.eventsOf('welcome_floor_served').length === 0);
    check('the shelf was never consulted at all', world.introFetches.length === 0,
      world.introFetches.join(','));
    tour.endTour();
  }

  // ---------------------------------------------------------- TL tale lockout (Dec 2, 2026)
  // Erik's Dec 2 drive home: the I-5 North corridor telling and
  // the LIVE Barrio Logan welcome told the SAME tale (the
  // Chicano Park takeover) back to back, because the corridor
  // and welcome lanes kept separate books and live generation
  // was briefed by place, never by the tour's told-tales. The
  // lockout: every shelf row carries a tale identity (the
  // registry in src/data/storyTales.ts); once a tale has
  // SOUNDED in a tour, no lane may serve another row carrying
  // it in the same tour — and live generation is briefed with
  // the told-tale list and checked against it on landing.
  // TL-0 pins the registry and the pure helpers; TL-1 replays
  // the field case (shelf welcome locked → live serves a
  // different tale); TL-2 the live retell refused, then the
  // retry serving clean; TL-3 corridor fall-through to the
  // next telling; TL-4 the whole-family stand-down. The floor
  // under lockout is pinned at the unit level (TL-0): the
  // floor only ever fires during an opening, before any tale
  // can have sounded, so its two-pass pick is a structural
  // guarantee exercised through pickFloorForm directly.
  const CHICANO_TALE = taleLockout.taleIdForRow('barrio logan', 'neighborhood_intro');
  const TL_RETELL_TEXT =
    'Welcome to Barrio Logan, the neighborhood beneath the freeway pylons, where in the spring of 1970 Mario Solis and the residents of Logan Heights seized the land under the Coronado Bridge and held it for twelve days until the city relented, and Chicano Park was born, its pylons rising into the largest collection of outdoor murals in the country, and the murals still climb those concrete pillars today, telling everyone who passes exactly whose ground this is.';
  const TL_CLEAN_TEXT =
    'Welcome to Barrio Logan, a neighborhood of lowrider Sundays and pan dulce at dawn, where the bread ovens fire before the sun and the whole street smells of cinnamon and warm sugar by seven. The morning buses hum along the avenue and the whole neighborhood takes its time waking up, and the taquerias roll their shutters up one by one as the light comes over the bay.';

  suite('TL-0 the tale registry and the pure helpers (unit)');
  {
    const { taleIdForRow, taleLabel, identifyTaleInText, pickFloorForm, TALE_REJECT_BAR } = taleLockout;
    check('the Chicano tale exists in the registry', typeof CHICANO_TALE === 'string' && CHICANO_TALE.length > 0);
    check('Pair A: the I-5 North corridor base and the Barrio Logan intro share one tale',
      taleIdForRow('i-5 north: national city to barrio logan', 'corridor') === CHICANO_TALE);
    check('Pair A: the downtown-approach telling carries the same tale',
      taleIdForRow('i-5 south: downtown to barrio logan', 'corridor') === CHICANO_TALE);
    check('Pair B: the I-5 South base and the I-5 North corridor-2 share the Navy tale',
      taleIdForRow('i-5 south: barrio logan to national city', 'corridor') ===
        taleIdForRow('i-5 north: national city to barrio logan', 'corridor-2'));
    check('the two directions’ base tellings are different tales',
      taleIdForRow('i-5 south: barrio logan to national city', 'corridor') !== CHICANO_TALE);
    check('a version angle resolves to its base angle’s tale (woven fallback)',
      taleIdForRow('barrio logan', 'neighborhood_intro-woven-v1') === CHICANO_TALE);
    check('a singleton row carries no registry tale (the subject machinery governs it)',
      taleIdForRow('i-5 south: barrio logan to national city', 'corridor-2') === null);
    check('Golden Hill’s intro is not the Chicano tale',
      taleIdForRow('golden hill', 'neighborhood_intro') !== CHICANO_TALE);
    check('the tale label names the place and its signature terms',
      (taleLabel(CHICANO_TALE) ?? '').startsWith('Barrio Logan (solis'), taleLabel(CHICANO_TALE) ?? 'null');
    const identified = identifyTaleInText(TL_RETELL_TEXT, TALE_REJECT_BAR, new Set([CHICANO_TALE]));
    check('a live retelling identifies as the locked tale at the REJECT bar',
      identified?.taleId === CHICANO_TALE, JSON.stringify(identified));
    check('the same text identifies as nothing when only another tale is consulted',
      identifyTaleInText(TL_RETELL_TEXT, TALE_REJECT_BAR, new Set(['tale:some-other-tale'])) === null);
    check('a different-facet text identifies as no tale',
      identifyTaleInText(TL_CLEAN_TEXT, TALE_REJECT_BAR, new Set([CHICANO_TALE])) === null);
    const forms = [
      { form: 'entry_cut', taleId: CHICANO_TALE },
      { form: 'cut', taleId: 'tale:another' },
      { form: 'briefest', taleId: CHICANO_TALE },
    ];
    const firstPick = pickFloorForm(forms, new Set([CHICANO_TALE]));
    check('floor pick: the first UNLOCKED form serves under lockout',
      firstPick?.pick.form === 'cut' && firstPick?.overridden === false, JSON.stringify(firstPick));
    const allLocked = pickFloorForm(forms, new Set([CHICANO_TALE, 'tale:another']));
    check('floor pick: every form locked → the cascade’s first form serves, override flagged',
      allLocked?.pick.form === 'entry_cut' && allLocked?.overridden === true, JSON.stringify(allLocked));
    check('floor pick: no forms → null', pickFloorForm([], new Set([CHICANO_TALE])) === null);
  }

  suite('TL-1 field case: corridor tells Chicano Park → the Barrio Logan welcome cannot retell it (shelf locked, live serves another tale)');
  {
    resetLocalStorage();
    const seg = CORRIDOR_SEGMENTS.find(s => s.id === 'i-5-nb-national-city-barrio-logan');
    const segEnd = seg.polyline[seg.polyline.length - 1];
    const world = makeWorld(Tour, {
      candidates: [],
      area: { neighborhood: 'National City', city: 'San Diego' },
      library: [{ name: seg.displayName, angles: ['corridor', 'corridor-2', 'corridor-3'], lat: seg.polyline[0].lat, lng: seg.polyline[0].lng }],
      intros: [{ name: 'Barrio Logan', lat: segEnd.lat, lng: segEnd.lng }],
      genStoryBehavior: prompt => {
        if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Barrio Logan')) return TL_CLEAN_TEXT;
        if (prompt.includes('NEIGHBORHOOD WELCOME')) return 'Welcome to National City, the mile of cars and the old parade route, a working town under the palms. '.repeat(3);
        return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000, synth: 20_000 }));
    const start = fpAlong(seg, 0.02);
    const tour = await startAt(world, audio, start, 27, start.heading);
    await world.clock.advance(40_000); // greeting + opener + the live National City welcome
    // Drive the segment: the corridor base telling sounds.
    for (const frac of [0.25, 0.5, 0.75]) {
      const p = fpAlong(seg, frac);
      tour.onPosition({ lat: p.lat, lng: p.lng, speedMps: 27, headingDeg: p.heading });
      await world.clock.advance(20_000);
    }
    const corridorPlayback = world.eventsOf('story_playback').find(
      e => e.payload.subject === `corridor:${seg.id}` && e.payload.sounded === true);
    check('the corridor base telling sounded, stamped with the Chicano tale',
      corridorPlayback?.payload.tale_id === CHICANO_TALE,
      JSON.stringify(world.eventsOf('story_playback').map(e => e.payload)));
    // Cross into Barrio Logan: the owed welcome's shelf row
    // carries the told tale, so the shelf stands down and the
    // briefed live generation serves a different tale instead.
    world.area = { neighborhood: 'Barrio Logan', city: 'San Diego' };
    tour.onPosition({ lat: segEnd.lat, lng: segEnd.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(120_000);
    check('the banked Barrio Logan intro never sounded (its tale was told)',
      !audio.log.some(e => typeof e.src === 'string' && e.src.includes('barrio-logan/neighborhood_intro.wav')),
      JSON.stringify(audio.log.map(e => e.src)));
    const welcomeLive = world.eventsOf('story_played').filter(
      e => e.payload.subject === 'welcome:barrio logan' && e.payload.source === 'live');
    check('the Barrio Logan welcome still served — live, a different tale (fall-through, not silence)',
      welcomeLive.length === 1, JSON.stringify(world.eventsOf('story_played').map(e => e.payload)));
    const blPrompt = world.genStoryPrompts.find(p => p.includes('NEIGHBORHOOD WELCOME') && p.includes('Barrio Logan'));
    check('the live welcome was briefed with the told-tale list (tale subjects, not just places)',
      !!blPrompt && blPrompt.includes('Tales already told this tour') && blPrompt.includes('Barrio Logan (solis'),
      blPrompt ? blPrompt.slice(0, 400) : 'no prompt');
    check('no tale rejection was needed (the briefing did its work)',
      world.eventsOf('welcome_tale_rejected').length === 0,
      JSON.stringify(world.eventsOf('welcome_tale_rejected').map(e => e.payload)));
    tour.endTour();
  }

  suite('TL-2 live retell refused: the generated welcome lands on the locked tale → rejected, the owed retry serves clean');
  {
    resetLocalStorage();
    const seg = CORRIDOR_SEGMENTS.find(s => s.id === 'i-5-nb-national-city-barrio-logan');
    const segEnd = seg.polyline[seg.polyline.length - 1];
    let blWelcomeCalls = 0;
    const world = makeWorld(Tour, {
      candidates: [],
      area: { neighborhood: 'National City', city: 'San Diego' },
      library: [{ name: seg.displayName, angles: ['corridor', 'corridor-2', 'corridor-3'], lat: seg.polyline[0].lat, lng: seg.polyline[0].lng }],
      intros: [{ name: 'Barrio Logan', lat: segEnd.lat, lng: segEnd.lng }],
      genStoryBehavior: prompt => {
        if (prompt.includes('NEIGHBORHOOD WELCOME') && prompt.includes('Barrio Logan')) {
          blWelcomeCalls += 1;
          return blWelcomeCalls === 1 ? TL_RETELL_TEXT : TL_CLEAN_TEXT;
        }
        if (prompt.includes('NEIGHBORHOOD WELCOME')) return 'Welcome to National City, the mile of cars and the old parade route, a working town under the palms. '.repeat(3);
        return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000, synth: 20_000 }));
    const start = fpAlong(seg, 0.02);
    const tour = await startAt(world, audio, start, 27, start.heading);
    await world.clock.advance(40_000);
    for (const frac of [0.25, 0.5, 0.75]) {
      const p = fpAlong(seg, frac);
      tour.onPosition({ lat: p.lat, lng: p.lng, speedMps: 27, headingDeg: p.heading });
      await world.clock.advance(20_000);
    }
    world.area = { neighborhood: 'Barrio Logan', city: 'San Diego' };
    tour.onPosition({ lat: segEnd.lat, lng: segEnd.lng, speedMps: 8, headingDeg: 180 });
    await world.clock.advance(60_000);
    const rejected = world.eventsOf('welcome_tale_rejected').filter(e => e.payload.subject === 'welcome:barrio logan');
    check('the retelling welcome was rejected on its tale, filed once',
      rejected.length === 1 && rejected[0].payload.tale_id === CHICANO_TALE,
      JSON.stringify(world.eventsOf('welcome_tale_rejected').map(e => e.payload)));
    check('no Barrio Logan welcome has sounded yet (the retell never reached the listener)',
      !world.eventsOf('story_playback').some(e => e.payload.subject === 'welcome:barrio logan' && e.payload.sounded === true),
      JSON.stringify(world.eventsOf('story_playback').map(e => e.payload)));
    // The owed machinery re-arms (O15 cooldown): the retry
    // generates clean and the welcome lands.
    await world.clock.advance(240_000);
    const welcomeLive = world.eventsOf('story_played').filter(
      e => e.payload.subject === 'welcome:barrio logan' && e.payload.source === 'live');
    check('the owed retry served the welcome live (the lockout fell through, never silenced)',
      welcomeLive.length === 1 && blWelcomeCalls === 2,
      `calls=${blWelcomeCalls} played=${JSON.stringify(welcomeLive.map(e => e.payload))}`);
    check('the tour is unharmed', tour.view().phase === 'active', tour.view().phase);
    tour.endTour();
  }

  suite('TL-3 corridor fall-through: the segment’s base tale told by the welcome → corridor-2 serves, not silence');
  {
    resetLocalStorage();
    const seg = CORRIDOR_SEGMENTS.find(s => s.id === 'i-5-sb-downtown-barrio-logan');
    const segEnd = seg.polyline[seg.polyline.length - 1];
    const world = makeWorld(Tour, {
      candidates: [],
      area: { neighborhood: 'Barrio Logan', city: 'San Diego' },
      library: [{ name: seg.displayName, angles: ['corridor', 'corridor-2', 'corridor-3'], lat: seg.polyline[0].lat, lng: seg.polyline[0].lng }],
      intros: [{ name: 'Barrio Logan', lat: segEnd.lat, lng: segEnd.lng }],
      genStoryBehavior: () => {
        throw new Error('live down: the shelf must carry this drive');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000, synth: 20_000 }));
    const { tour } = await healthyOpening(world, audio, { lat: segEnd.lat, lng: segEnd.lng }, 8);
    const introPlayback = world.eventsOf('story_playback').find(
      e => e.payload.subject === 'welcome:barrio logan' && e.payload.sounded === true);
    check('the Barrio Logan shelf intro sounded at the opening (the tale is told)',
      introPlayback?.payload.tale_id === CHICANO_TALE && introPlayback?.payload.source === 'library',
      JSON.stringify(world.eventsOf('story_playback').map(e => e.payload)));
    // Drive the downtown-approach segment: its base telling
    // carries the told tale; corridor-2 must serve instead.
    for (const frac of [0.05, 0.3, 0.55, 0.8]) {
      const p = fpAlong(seg, frac);
      tour.onPosition({ lat: p.lat, lng: p.lng, speedMps: 27, headingDeg: p.heading });
      await world.clock.advance(20_000);
    }
    const corridorPlayed = world.eventsOf('story_played').filter(
      e => typeof e.payload.subject === 'string' && e.payload.subject.startsWith('corridor:i-5-sb-downtown-barrio-logan'));
    // Corridor items carry no angleOf; the tale stamp is the
    // serve's identity — corridor-2's tale, not the base's.
    const corridor2Tale = taleLockout.taleIdForRow('i-5 south: downtown to barrio logan', 'corridor-2');
    check('the corridor lane served the next telling (corridor-2’s tale)',
      corridorPlayed.some(e => e.payload.tale_id === corridor2Tale),
      JSON.stringify(corridorPlayed.map(e => e.payload)));
    check('the locked base telling never served',
      !corridorPlayed.some(e => e.payload.tale_id === CHICANO_TALE),
      JSON.stringify(corridorPlayed.map(e => e.payload)));
    check('no stand-down filed (the family was not exhausted)',
      world.eventsOf('corridor_tale_locked').length === 0,
      JSON.stringify(world.eventsOf('corridor_tale_locked').map(e => e.payload)));
    tour.endTour();
  }

  suite('TL-4 corridor stand-down: the segment’s only telling carries the told tale → the segment stands down for the tour');
  {
    resetLocalStorage();
    const seg = CORRIDOR_SEGMENTS.find(s => s.id === 'i-8-wb-boulevard-mccain-valley');
    const segStart = seg.polyline[0];
    const boulevardTale = taleLockout.taleIdForRow('boulevard', 'neighborhood_intro');
    const world = makeWorld(Tour, {
      candidates: [],
      area: { neighborhood: 'Boulevard', city: 'San Diego' },
      library: [{ name: seg.displayName, angles: ['corridor'], lat: segStart.lat, lng: segStart.lng }],
      intros: [{ name: 'Boulevard', lat: segStart.lat, lng: segStart.lng }],
      genStoryBehavior: () => {
        throw new Error('live down: the shelf must carry this drive');
      },
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 15_000, synth: 20_000 }));
    const { tour } = await healthyOpening(world, audio, { lat: segStart.lat, lng: segStart.lng }, 8);
    check('the Boulevard shelf intro sounded at the opening (the tale is told)',
      world.eventsOf('story_playback').some(
        e => e.payload.subject === 'welcome:boulevard' && e.payload.sounded === true && e.payload.tale_id === boulevardTale),
      JSON.stringify(world.eventsOf('story_playback').map(e => e.payload)));
    for (const frac of [0.1, 0.35, 0.6, 0.85]) {
      const p = fpAlong(seg, frac);
      tour.onPosition({ lat: p.lat, lng: p.lng, speedMps: 27, headingDeg: p.heading });
      await world.clock.advance(20_000);
    }
    const locked = world.eventsOf('corridor_tale_locked').filter(e => e.payload.segment_id === seg.id);
    check('the segment stood down on its tale, filed once',
      locked.length === 1 && locked[0].payload.tale_id === boulevardTale,
      JSON.stringify(world.eventsOf('corridor_tale_locked').map(e => e.payload)));
    check('the corridor telling never sounded',
      !world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload)));
    check('the tour is unharmed', tour.view().phase === 'active', tour.view().phase);
    tour.endTour();
  }

  // ---------------------------------------------------------- LK-37 — the corpus state filter (§13 Step Zero, Dec 5, 2026)
  // The library program's two states: a story_library row is
  // TEXT+AUDIO only when its audio_path positively stands
  // (backend.isAudioStateRow — fail-closed); anything else is
  // TEXT-ONLY. Tours never see a text row (their index and the
  // derived registries generate from the audio state only —
  // the registry half is pinned in the route harness). The
  // seat reads BOTH states through its all-states index and
  // serves a text row as TEXT only: no shelf audio plan, no
  // synth plan, nothing for renderAudio to render — the
  // pre-render fence holds inside the seat too. These suites
  // pin the seat half and the predicates; every row below is a
  // fake over the standing seams, zero live calls.

  const lk37TextRow = (name, angle, text, lat, lng) => ({ ...lkRow(name, angle, text, lat, lng), audio_path: null });
  const lk37IndexOf = rows =>
    lkIndexOf(rows).map((e, i) => ({
      ...e,
      has_audio: typeof rows[i].audio_path === 'string' && rows[i].audio_path.trim().length > 0,
    }));
  const lkTextTowerRows = [lk37TextRow('Text Tower', 'story', LK_SHORT, LK_BALBOA.lat, LK_BALBOA.lng)];
  const lkAudioTowerRows = [lkRow('Audio Tower', 'story', LK_SHORT, LK_BALBOA.lat, LK_BALBOA.lng)];

  suite('LK-37 state filter: the predicates are fail-closed (unit)');
  {
    check('audio path: null is not audio', backend.isAudioPath(null) === false);
    check('audio path: undefined is not audio', backend.isAudioPath(undefined) === false);
    check('audio path: empty is not audio', backend.isAudioPath('') === false);
    check('audio path: whitespace is not audio', backend.isAudioPath('   ') === false);
    check('audio path: a real path is audio', backend.isAudioPath('library/x/y.wav') === true);
    check('row state: no row is not audio', backend.isAudioStateRow(null) === false && backend.isAudioStateRow(undefined) === false);
    check('row state: a null path is text', backend.isAudioStateRow({ audio_path: null }) === false);
    check('row state: a missing path is text', backend.isAudioStateRow({}) === false);
    check('row state: a real path is audio', backend.isAudioStateRow({ audio_path: 'library/x.wav' }) === true);
  }

  suite('LK-37 state filter: the open tell serves a text row as text — no audio plan, nothing to render');
  {
    const w = makeLookupWorld({ index: lk37IndexOf(lkTextTowerRows), rows: lkTextTowerRows });
    const answer = await w.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the text place answers from the shelf', answer.shelfHit === true && answer.placeName === 'Text Tower',
      `${answer.path} ${answer.placeName ?? ''}`);
    check('the serve files under the condensed path (the taxonomy stays closed)', answer.path === 'shelf-condensed', answer.path);
    check('the text served is the row’s own telling', answer.text === LK_SHORT, answer.text.slice(0, 60));
    check('the answer wears the library label', answer.sourceLabel === 'From the library');
    check('no audio plan of either kind rides the answer', answer.audio == null, JSON.stringify(answer.audio));
    check('no generation was spent', w.calls.generate.length === 0);
    const rendered = await w.session.renderAudio(answer);
    check('renderAudio has nothing to render', rendered === null && w.calls.synth.length === 0);

    const wc = makeLookupWorld({ index: lk37IndexOf(lkAudioTowerRows), rows: lkAudioTowerRows });
    const control = await wc.session.ask({
      kind: 'text', text: "What's this?", position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('control: the audio twin still takes its existing audio',
      control.path === 'shelf-audio' && control.audio?.kind === 'shelf', control.path);
    const controlRendered = await wc.session.renderAudio(control);
    check('control: the audio form is the rendered file itself',
      controlRendered !== null && 'url' in controlRendered && wc.calls.synth.length === 0);
  }

  suite('LK-37 state filter: the degrades serve a text row as text, never as audio');
  {
    const wFail = makeLookupWorld({
      index: lk37IndexOf(lkTextTowerRows), rows: lkTextTowerRows,
      generate: () => { throw new Error('quota'); },
    });
    const failed = await wFail.session.ask({
      kind: 'text', text: 'When was this tower built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a generation failure degrades to the telling as TEXT',
      failed.path === 'shelf-condensed' && failed.text === LK_SHORT && failed.audio == null,
      `${failed.path} ${JSON.stringify(failed.audio)}`);

    const wCap = makeLookupWorld({
      index: lk37IndexOf(lkTextTowerRows), rows: lkTextTowerRows,
      spendDeny: ['lookup-answer'], generate: () => 'SHOULD NOT BE CALLED',
    });
    const capped = await wCap.session.ask({
      kind: 'text', text: 'When was this tower built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('a standing cap degrades the same way — text, not silence, not audio',
      capped.path === 'shelf-condensed' && capped.text === LK_SHORT && capped.audio == null,
      `${capped.path} ${JSON.stringify(capped.audio)}`);
    check('no generation was dispatched against the cap', wCap.calls.generate.length === 0);
  }

  suite('LK-37 state filter: a condensed answer composed from a text row carries no synth plan');
  {
    const textLongRows = [lk37TextRow('Text Tower', 'story', LK_LONG, LK_BALBOA.lat, LK_BALBOA.lng)];
    const w = makeLookupWorld({
      index: lk37IndexOf(textLongRows), rows: textLongRows, generate: () => 'CONDENSED ANSWER',
    });
    const answer = await w.session.ask({
      kind: 'text', text: 'When was this tower built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('the seat still composes from the text row', answer.path === 'shelf-condensed' && answer.text === 'CONDENSED ANSWER',
      `${answer.path} ${answer.text.slice(0, 40)}`);
    check('but no synth plan rides it — a text row is never rendered on demand', answer.audio == null,
      JSON.stringify(answer.audio));
    const rendered = await w.session.renderAudio(answer);
    check('renderAudio refuses it and nothing synthesizes', rendered === null && w.calls.synth.length === 0);

    const audioLongRows = [lkRow('Audio Tower', 'story', LK_LONG, LK_BALBOA.lat, LK_BALBOA.lng)];
    const wc = makeLookupWorld({
      index: lk37IndexOf(audioLongRows), rows: audioLongRows, generate: () => 'CONDENSED ANSWER',
      // The render rides the standing audio gate (Dec 2, 2026):
      // the control device has the box checked, as LK-1's does.
      prefStore: lkMemStore('audio'),
    });
    const control = await wc.session.ask({
      kind: 'text', text: 'When was this tower built?', position: lkAt(LK_BALBOA), area: lkSdArea,
    });
    check('control: the audio twin’s condensed answer keeps its synth plan',
      control.audio?.kind === 'synth', JSON.stringify(control.audio));
    const controlRendered = await wc.session.renderAudio(control);
    check('control: the synth plan still renders on demand',
      controlRendered !== null && 'blob' in controlRendered && wc.calls.synth.length === 1);
  }

  suite('LK-37 state filter: the seat finds a text place by name in the all-states index');
  {
    const w = makeLookupWorld({
      index: lk37IndexOf(lkTextTowerRows), rows: lkTextTowerRows, generate: () => 'CONDENSED ANSWER',
    });
    const answer = await w.session.ask({
      kind: 'text', text: 'When was Text Tower built?', position: lkAt(LK_CASA), area: { neighborhood: 'Old Town', city: 'San Diego' },
    });
    check('a named text place answers from the shelf, from across the map',
      answer.shelfHit === true && answer.placeName === 'Text Tower', `${answer.path} ${answer.placeName ?? ''}`);
    check('and it answers as text only', answer.audio == null, JSON.stringify(answer.audio));
  }

  // ---------------------------------------------------------- LK-38 — On This Day (Dec 5, 2026; registry expanded Dec 6, 2026)
  // The date layer: a generated registry (src/data/storyDates —
  // the library's key-dates seed AND its gated date index
  // resolved against the custody export of record, AUDIO
  // state only under the §13 gate) and the policy module that
  // reads it (src/core/onThisDay). One HISTORICAL layer: the
  // date selects among produced tellings, generates nothing,
  // and degrades silently — a day with nothing keyed to the
  // pool changes nothing. The composer shapes (GPS preference,
  // thread occasion, the filler seat, the caps) are pinned in
  // the route harness; these suites pin the registry itself,
  // the policy, the freeform boost, and one contested seat.

  suite('LK-38 on this day: the registry keys the exact dated telling, audio state only');
  {
    check('the registry holds exactly 435 keyed tellings', Object.keys(STORY_DATES).length === 435,
      `count=${Object.keys(STORY_DATES).length}`);
    check('the registry holds exactly 733 dated entries in all',
      Object.values(STORY_DATES).reduce((n, ds) => n + ds.length, 0) === 733,
      `count=${Object.values(STORY_DATES).reduce((n, ds) => n + ds.length, 0)}`);
    const cabrillo = dateFor('cabrillo national monument', 'landmark_origin', 9, 28);
    check('Cabrillo: Sep 28, 1542, with the seed’s own label',
      cabrillo !== null && cabrillo.month === 9 && cabrillo.day === 28 && cabrillo.year === 1542 &&
        cabrillo.label === 'Cabrillo sails into the bay he names San Miguel',
      JSON.stringify(cabrillo));
    check('Cabrillo’s monument telling carries a second keyed date (the monument itself, Oct 14, 1913)',
      datesFor('cabrillo national monument', 'landmark_origin').length === 2 &&
        dateFor('cabrillo national monument', 'landmark_origin', 10, 14)?.year === 1913,
      JSON.stringify(datesFor('cabrillo national monument', 'landmark_origin')));
    const del = dateFor('hotel del coronado', 'landmark_legends', 11, 29);
    check('the Del’s legends telling: Nov 29, 1892',
      del !== null && del.month === 11 && del.day === 29 && del.year === 1892, JSON.stringify(del));
    check('a text-state telling is NOT keyed (sr-163’s origin is dated in the seed, text in the corpus)',
      dateFor('sr-163', 'landmark_origin') === null);
    check('an undated angle of a dated place is not keyed — the index keys the exact telling only',
      dateFor('balboa park', 'landmark_building') === null);
    check('a gate-held date does NOT key (the Giant Dipper’s contested Mar 5 designation), while its clean date does (the Aug 11 reopening)',
      dateFor('belmont park', 'landmark_event', 3, 5) === null &&
        dateFor('belmont park', 'landmark_event', 8, 11)?.year === 1990,
      JSON.stringify(datesFor('belmont park', 'landmark_event')));
    check('a multi-date telling keys each of its days (the Zoo: Sep 16, Oct 2, Dec 31 — all 1916)',
      datesFor('san diego zoo', 'landmark_origin').length === 3 &&
        dateFor('san diego zoo', 'landmark_origin', 9, 16)?.year === 1916 &&
        dateFor('san diego zoo', 'landmark_origin', 10, 2)?.year === 1916 &&
        dateFor('san diego zoo', 'landmark_origin', 12, 31)?.year === 1916,
      JSON.stringify(datesFor('san diego zoo', 'landmark_origin')));
    check('an unknown telling carries no date', dateFor('no such place', 'landmark_origin') === null);
  }

  suite('LK-38 on this day: the policy — loudness, ranks, and the day reads');
  {
    check('loudness stands at the note’s lean: ground-only', onThisDay.ON_THIS_DAY_LOUDNESS === 'ground-only');
    check('the filler cap is one per drive', onThisDay.DATE_FILLER_CAP === 1);
    const md = onThisDay.monthDayOf(Date.parse('2026-09-28T19:00:00Z'));
    check('monthDayOf reads the local calendar (Sep 28)', md.month === 9 && md.day === 28, JSON.stringify(md));
    const d = { month: 9, day: 28, year: 1542, label: 'x' };
    check('isAnniversaryOn: the day itself', onThisDay.isAnniversaryOn(d, 9, 28) === true);
    check('isAnniversaryOn: the day after is not the day', onThisDay.isAnniversaryOn(d, 9, 29) === false);
    check('isAnniversaryOn: no stamp, no anniversary', onThisDay.isAnniversaryOn(null, 9, 28) === false);
    check('dateRankOf: 0 on the day, 1 off it, 1 unstamped',
      onThisDay.dateRankOf({ anniversary: d }, { month: 9, day: 28 }) === 0 &&
        onThisDay.dateRankOf({ anniversary: d }, { month: 9, day: 29 }) === 1 &&
        onThisDay.dateRankOf({}, { month: 9, day: 28 }) === 1);
    check('dateRankOf with a LIST stamp: 0 on any of the telling’s days, 1 off them all',
      onThisDay.dateRankOf({ anniversary: datesFor('san diego zoo', 'landmark_origin') }, { month: 12, day: 31 }) === 0 &&
        onThisDay.dateRankOf({ anniversary: datesFor('san diego zoo', 'landmark_origin') }, { month: 9, day: 16 }) === 0 &&
        onThisDay.dateRankOf({ anniversary: datesFor('san diego zoo', 'landmark_origin') }, { month: 12, day: 30 }) === 1);
    check('namedForServe under ground-only: story seats named, the filler seat quiet',
      onThisDay.namedForServe('story') === true && onThisDay.namedForServe('filler') === false);
    const july4 = onThisDay.storyDateIdsOn(7, 4).sort();
    check('July 4 keys exactly eight tellings (Crystal Pier and Wonderland Park among them; the Dolphin joined with its Dec 6 flip)',
      july4.length === 8 && july4.includes('crystal pier|landmark_origin') && july4.includes('wonderland park|landmark_origin') && july4.includes('uss dolphin|landmark_mechanism'),
      july4.join(';'));
    check('placeKeysWithDateOn: Balboa Park on May 26; nothing on Jan 9 (a day the gated index itself leaves empty)',
      onThisDay.placeKeysWithDateOn(5, 26).has('balboa park') && onThisDay.placeKeysWithDateOn(1, 9).size === 0);
  }

  suite('LK-38 on this day: the freeform boost swaps near-ties and nothing more');
  {
    const cand = (name, score) => ({ name, registry: null, score });
    const pair = [cand('Balboa Park', 100), cand('Nowhere Special', 100)];
    facts.applyDateBoost(pair, { month: 5, day: 26 });
    check('a place holding today’s anniversary earns the capped boost',
      pair[0].score === 100 + onThisDay.DATE_FREEFORM_BOOST_MAX, `score=${pair[0].score}`);
    check('an undated place is untouched', pair[1].score === 100);
    check('the cap is 8 — under half the 20-point structural step, like the profile boost',
      onThisDay.DATE_FREEFORM_BOOST_MAX === 8);
    const quiet = [cand('Balboa Park', 100)];
    facts.applyDateBoost(quiet, { month: 1, day: 9 });
    check('a day with nothing keyed changes no score (silent degradation)', quiet[0].score === 100);
  }

  suite('LK-38 on this day: one contested seat — the date is the last word before position');
  {
    const SITE = { lat: 32.7106, lng: -117.160751 };
    const otdUnit = (id, placeKey, placeName, anniversary) => ({
      id, placeKey, placeName, angle: 'landmark_origin', lat: SITE.lat, lng: SITE.lng,
      durationSec: 150, topics: [], tone: 'warm', toneSecondary: null,
      audioPath: `library/${placeKey}/landmark_origin.wav`, storyText: 'x'.repeat(400),
      ...(anniversary ? { anniversary } : {}),
    });
    const alpha = () => otdUnit('alpha museum|landmark_origin', 'alpha museum', 'Alpha Museum', null);
    const mango = stamp => otdUnit('mango museum|landmark_origin', 'mango museum', 'Mango Museum', stamp);
    const otdPath = [{ lat: 32.7050, lng: SITE.lng }, { lat: 32.7160, lng: SITE.lng }];
    const otdDest = { lat: 32.7160, lng: SITE.lng };
    const otdInput = { destinationText: 'North End', arrivalTimeMs: null, tone: null, topics: [], audience: 'standard' };
    const STAMP = { month: 9, day: 28, year: 1542, label: 'Cabrillo sails into the bay he names San Miguel' };
    const seat = nowMs =>
      composeRoutePlan([alpha(), mango(STAMP)], otdPath, otdDest, 'North End', otdInput, {
        nowMs, heardKeys: new Set(), budgetSecOverride: 170, driveSec: null,
      });
    const onDay = seat(Date.parse('2026-09-28T19:00:00Z'));
    const stories = onDay.items.filter(i => i.kind === 'story');
    check('on the day: the dated telling takes the seat the baseline held',
      stories.length === 1 && stories[0].id === 'mango museum|landmark_origin',
      JSON.stringify(stories.map(i => i.id)));
    check('the serve is stamped: story role, named at the ground, the seed’s label',
      stories[0].onThisDay?.role === 'story' && stories[0].onThisDay?.named === true &&
        stories[0].onThisDay?.year === 1542,
      JSON.stringify(stories[0].onThisDay));
    check('the plan record carries the day: keyedToday 1, the named unit filed',
      onDay.onThisDay.keyedToday === 1 &&
        JSON.stringify(onDay.onThisDay.namedUnitIds) === JSON.stringify(['mango museum|landmark_origin']),
      JSON.stringify(onDay.onThisDay));
    const offDay = seat(Date.parse('2026-09-29T19:00:00Z'));
    const offStories = offDay.items.filter(i => i.kind === 'story');
    check('off the day: the baseline seat, no stamp, an empty record',
      offStories.length === 1 && offStories[0].id === 'alpha museum|landmark_origin' &&
        offStories[0].onThisDay === undefined && offDay.onThisDay.keyedToday === 0,
      JSON.stringify(offStories.map(i => i.id)));
  }

  // ---------------------------------------------------------- LK-39 — The day-of-year bank (Dec 6, 2026)
  // Erik's direction, superseding the 12-date citywide
  // prune: for every day of the year, the biggest one (or
  // biggest two) dated events keyed to audio tellings —
  // a SELECTION over the LK-38 registry under the bigness
  // rule stated in the generator (tier 1 citywide-iconic,
  // the citywide doc's 12 keeps; tier 2 by event class;
  // memorial-class demoted; the two picks are two
  // different places). These suites pin the bank's shape
  // and its marquee days against the real registry; the
  // composer seat (cap, precedence, fences, parity) is
  // pinned in the route harness.

  suite('LK-39 day bank: coverage and shape — a selection over the registry, nothing new keyed');
  {
    const days = Object.keys(DAY_BANK);
    check('the bank covers exactly 298 days — every day the registry keys, no more',
      days.length === 298, `days=${days.length}`);
    const two = days.filter(k => DAY_BANK[k].length === 2).length;
    const one = days.filter(k => DAY_BANK[k].length === 1).length;
    check('166 days carry two bank tellings, 132 carry one, 68 carry none',
      two === 166 && one === 132, `two=${two} one=${one}`);
    check('no day carries more than the bank’s two', days.every(k => DAY_BANK[k].length <= 2));
    check('every bank entry is a registry telling carrying that very date (the bank keys nothing new)',
      days.every(k => {
        const [m, d] = k.split('-').map(Number);
        return DAY_BANK[k].every(e => e.date.month === m && e.date.day === d &&
          (STORY_DATES[e.id] ?? []).some(sd => sd.month === m && sd.day === d && sd.year === e.date.year));
      }));
    check('a day’s two picks are two different places',
      days.every(k => new Set(DAY_BANK[k].map(e => e.id.split('|')[0])).size === DAY_BANK[k].length));
    check('dayBankOn reads the same bank; a gap day (Jan 9 — the gated index leaves it empty) reads empty',
      dayBankOn(9, 28).length === 2 && dayBankOn(1, 9).length === 0 && onThisDay.dayBankFor(1, 9).length === 0);
    check('the policy reads: cap 2 (the bank’s own size), and isDayBankId knows the bank from the rest',
      onThisDay.DAY_BANK_CAP === 2 &&
        onThisDay.isDayBankId('cabrillo national monument|landmark_origin', 9, 28) === true &&
        onThisDay.isDayBankId('cabrillo national monument|landmark_origin', 9, 29) === false &&
        onThisDay.isDayBankId('balboa park|landmark_origin', 9, 28) === false);
  }

  suite('LK-39 day bank: the marquee days — tier 1 leads, and the two named productions stand first');
  {
    const first = (m, d) => dayBankOn(m, d)[0];
    check('Sep 28: Cabrillo leads, tier 1 — the tier’s anchor',
      first(9, 28)?.id === 'cabrillo national monument|landmark_origin' && first(9, 28)?.tier === 1 &&
        first(9, 28)?.date.year === 1542,
      JSON.stringify(first(9, 28)));
    check('all twelve citywide keeps lead their days at tier 1', (() => {
      const keeps = [
        ['wonderland park|landmark_origin', 1, 1], ['harbor island|landmark_surroundings', 1, 26],
        ['seaworld san diego|landmark_origin', 3, 21], ['lane field|landmark_origin', 3, 31],
        ['petco park|landmark_people', 4, 8], ['chicano park|landmark_origin', 4, 22],
        ['dutch flats|landmark_origin', 5, 10], ['presidio park|landmark_origin', 5, 17],
        ['balboa park|landmark_origin', 5, 26], ['san diego–coronado bridge|landmark_origin', 8, 3],
        ['cabrillo national monument|landmark_origin', 9, 28], ['san diego zoo|landmark_origin', 10, 2],
      ];
      return keeps.every(([id, m, d]) => first(m, d)?.id === id && first(m, d)?.tier === 1);
    })());
    check('Jul 16: the 1769 founding telling leads — Serra’s founding keys from the seed, first of the missions',
      first(7, 16)?.id === 'mission san diego de alcalá|landmark_founding' && first(7, 16)?.date.year === 1769 &&
        dateFor('mission san diego de alcalá', 'landmark_founding', 7, 16)?.year === 1769,
      JSON.stringify(first(7, 16)));
    check('Jan 28: the Padres founding telling leads — Lane’s 1936 signature, the name’s founding',
      first(1, 28)?.id === 'san diego padres|landmark_origin' && first(1, 28)?.date.year === 1936 &&
        dateFor('san diego padres', 'landmark_origin', 1, 28)?.year === 1936,
      JSON.stringify(first(1, 28)));
    check('May 26: Balboa Park’s reservation leads at tier 1 (1868)',
      first(5, 26)?.id === 'balboa park|landmark_origin' && first(5, 26)?.tier === 1 && first(5, 26)?.date.year === 1868);
    check('Dec 25 carries no bank — an honest empty day, nothing invented',
      dayBankOn(12, 25).length === 0);
  }

  suite('LK-39 day bank: the gap tranche (Dec 6, 2026) — two productions keyed, the permanent Dec 12 ruling');
  {
    const first = (m, d) => dayBankOn(m, d)[0];
    check('Feb 19: the Hotel del Coronado founding telling keys from the seed — February 19, 1888, the Crown Room meal',
      dateFor('hotel del coronado', 'landmark_founding', 2, 19)?.year === 1888,
      JSON.stringify(datesFor('hotel del coronado', 'landmark_founding')));
    check('Mar 27: the incorporation telling keys from the seed — March 27, 1850, the Act to Incorporate',
      dateFor('old town san diego state historic park', 'landmark_founding', 3, 27)?.year === 1850,
      JSON.stringify(datesFor('old town san diego state historic park', 'landmark_founding')));
    check('Feb 19: the Del’s founding leads its day — the opening outranks the 1949 signing',
      first(2, 19)?.id === 'hotel del coronado|landmark_founding' && first(2, 19)?.date.year === 1888,
      JSON.stringify(dayBankOn(2, 19)));
    check('Mar 27: the incorporation leads its day — 1850 ahead of the 1931 seawall',
      first(3, 27)?.id === 'old town san diego state historic park|landmark_founding' && first(3, 27)?.date.year === 1850,
      JSON.stringify(dayBankOn(3, 27)));
    check('Dec 12 carries no bank — the day stays unkeyed permanently (Erik’s ruling, Dec 6, 2026)',
      dayBankOn(12, 12).length === 0);
    check('Aug 1: the Comic-Con upgrade keys from its flip and leads — the first Comic-Con, 1970, ahead of the temple’s 1943 lease',
      first(8, 1)?.id === 'comic-con museum|landmark_origin' && first(8, 1)?.date.year === 1970 &&
        dateFor('comic-con museum', 'landmark_origin', 8, 1)?.year === 1970,
      JSON.stringify(dayBankOn(8, 1)));
    check('Jan 2: a promoted telling keys its day — the Coaster’s first service, 1882 (the 33 flips stand in the registry)',
      dateFor('coaster', 'landmark_origin', 1, 2)?.year === 1882 &&
        dayBankOn(1, 2).some(e => e.id === 'coaster|landmark_origin'),
      JSON.stringify(datesFor('coaster', 'landmark_origin')));
  }

  // ---------------------------------------------------------- LK-40 — the five ruled fixes (Dec 7, 2026)
  // Erik's rulings on the Dec 7 drive diagnostics: (1) the
  // cross-day heard block is ANGLE-level in the library lane —
  // hearing one angle blocks that angle only; (2) heard
  // exclusions DECAY at 45 days (the ruled 45–60 band's low
  // end); (3) mid-tour serves price the queue wait, and
  // judgeStory's stale-age bound prices the FULL telling's
  // ground window, not the waiter's own length (the
  // Derby-Pendleton inversion: its ~82 s cut died at 158.8 s
  // under a bound of its own ~123 s, queued behind Serra's
  // 185 s telling); (4) lateness is re-judged at sound start
  // against a FIXED 1,600 m reach — Serra's duration-scaled
  // reach was 5.5 km — converting to the short cut or dropping
  // still OWED, filed as story_late_start priced in metres;
  // (5) corridor short cuts are admitted where the fit prices
  // the full telling out of the segment's remaining window
  // (Erik's A3 ruling, amending the Nov 12 full-length rule
  // for corridors only; the landmark density rule stands).
  const LK40_TEXT = (name, angle) =>
    angle === 'story'
      ? `The library story of ${name}. `.repeat(40)
      : `The library story of ${name} (${angle}). `.repeat(40);

  suite('LK-40 angle-level block: one heard angle blocks that angle only');
  {
    const runAngleWorld = async heardTexts => {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Angle Museum')],
        library: [{ name: 'Angle Museum', angles: ['landmark_origin', 'landmark_people'] }],
      });
      world.seams.fetchHeardTopics = async () => ['Angle Museum'];
      world.seams.fetchHeardStoryTexts = async () => heardTexts;
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC);
      for (let i = 0; i < 40; i++) await world.clock.advance(5_000);
      const played = world
        .eventsOf('story_played')
        .filter(e => e.payload.subject === 'angle museum' && e.payload.source === 'library');
      tour.endTour();
      return played;
    };
    const one = await runAngleWorld([LK40_TEXT('Angle Museum', 'landmark_origin')]);
    check('the UNHEARD angle serves (landmark_people sounds from the shelf)',
      one.some(e => e.payload.angle === 'landmark_people'),
      JSON.stringify(one.map(e => e.payload.angle)));
    check('the heard angle never commits (landmark_origin stays blocked)',
      !one.some(e => e.payload.angle === 'landmark_origin'),
      JSON.stringify(one.map(e => e.payload.angle)));
    const all = await runAngleWorld([
      LK40_TEXT('Angle Museum', 'landmark_origin'),
      LK40_TEXT('Angle Museum', 'landmark_people'),
    ]);
    check('every angle heard: the place stands fully blocked, nothing serves',
      all.length === 0, JSON.stringify(all.map(e => e.payload.angle)));
    const topicsOnly = await runAngleWorld([]);
    check('a topics-only ledger (no texts to derive from): the place-level block stands',
      topicsOnly.length === 0, JSON.stringify(topicsOnly.map(e => e.payload.angle)));
  }

  suite('LK-40 heard decay: exclusions expire at 45 days');
  {
    const DAY_MS = 24 * 3600_000;
    const runDecayWorld = async ageDays => {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Decay Museum')],
        library: ['Decay Museum'],
      });
      world.seams.fetchHeardTellings = async () => [
        {
          topic: 'Decay Museum',
          storyText: LK40_TEXT('Decay Museum', 'story'),
          toldAt: ageDays === null ? null : world.clock.now() - ageDays * DAY_MS,
        },
      ];
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC);
      for (let i = 0; i < 24; i++) await world.clock.advance(5_000);
      const served = world
        .eventsOf('story_played')
        .some(e => e.payload.subject === 'decay museum' && e.payload.source === 'library');
      tour.endTour();
      return served;
    };
    check('a hearing 46 days old excludes nothing — the story serves again',
      (await runDecayWorld(46)) === true);
    check('a hearing 44 days old still blocks — the story does not serve',
      (await runDecayWorld(44)) === false);
    check('an undated hearing never decays — the story does not serve',
      (await runDecayWorld(null)) === false);
  }

  suite('LK-40 queue pricing: the Derby-Pendleton replay — a cut is not killed by its own length');
  {
    // The field shape: a registry-priced short cut (Derby-
    // Pendleton's was ~82 s; Onyx Building's is 77.6 s) dealt
    // as the waiter behind a long telling, queued longer than
    // its OWN old age bound (77.6 × 1.5 = 116.4 s; the field's
    // was ~123 s and the cut died at 158.8 s) — it survives
    // only if the bound prices the FULL telling's span
    // (163.1 s → bound 244.7 s). The long telling here is the
    // opening welcome: a fixture's serve cycles deal the
    // first story as the welcome's waiter from the first
    // minute (the CS-1 shape), which is the one queue a
    // static driver can honestly stage; the arithmetic the
    // judge prices is the field's.
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [
        // Tier-1, as Derby-Pendleton is: a tier-1 waiter
        // holds the slot against fresher offers while it
        // ages — the field's cut waited, it was not displaced.
        makeCandidate('Onyx Building', { score: 200, distanceM: 100, tier1: true }),
        makeCandidate('Serra Museum', { score: 50, distanceM: 900 }),
      ],
      library: [
        { name: 'Onyx Building', angles: ['landmark_origin', 'landmark_origin (short cut)'] },
        { name: 'Serra Museum', angles: ['landmark_origin'] },
        // Four more canonical stories at the same ground: with
        // Serra's telling and Onyx's pair deduped to its base,
        // the serve radius holds 6 — dense, so the density
        // rule deals the short cut, as it did in the field.
        ...['Replay One', 'Replay Two', 'Replay Three', 'Replay Four'].map(name => ({
          name,
          angles: ['landmark_origin'],
        })),
      ],
    });
    // A long welcome: the generated text estimates ~214 s,
    // staged to sound 200 s — the queue the waiter ages in.
    world.genStoryBehavior = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME')) {
        return 'Welcome to University City, a neighbourhood of mesas and canyons above the bay, where the streets step down toward the water. '.repeat(22);
      }
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const audio = new FakeAudio(world.clock, ({ cls, src }) =>
      typeof src === 'string' && src.startsWith('blob:')
        ? { action: 'ok', durationMs: 200_000 }
        : okPolicy()({ cls }));
    const tour = await startAt(world, audio, UTC, 29.6, 180);
    for (
      let i = 0;
      i < 40 && !world.eventsOf('story_played').some(e => e.payload.subject === 'onyx building');
      i++
    ) {
      tour.onPosition({ ...UTC, speedMps: 29.6, headingDeg: 180 });
      await world.clock.advance(2_000);
    }
    let cutPlay = null;
    for (let i = 0; i < 90 && !cutPlay; i++) {
      await world.clock.advance(5_000);
      cutPlay = audio.log.find(
        e => typeof e.src === 'string' && e.src.includes('onyx-building') && e.src.includes('(short cut)'),
      );
    }
    const welcomePlay = audio.log.find(e => typeof e.src === 'string' && e.src.startsWith('blob:'));
    const onyxCommits = world
      .eventsOf('story_played')
      .filter(e => e.payload.subject === 'onyx building');
    check('the density rule dealt the short cut (the registry prices it 77.6 s)',
      onyxCommits.length >= 1 && onyxCommits[0].payload.angle === 'landmark_origin (short cut)',
      JSON.stringify(onyxCommits.map(e => e.payload.angle)));
    check('the cut SOUNDED after the long blocker — no stale-age death',
      Boolean(cutPlay) &&
        !world.eventsOf('story_dropped').some(e => e.payload.reason === 'stale-age'),
      JSON.stringify(world.eventsOf('story_dropped').map(e => e.payload.reason)));
    check('the wait outlasted the cut’s own old bound (77.6 × 1.5 = 116.4 s) — the inversion replayed, not approximated',
      Boolean(welcomePlay && cutPlay) && cutPlay.at - welcomePlay.at > 116_400,
      `wait=${welcomePlay && cutPlay ? cutPlay.at - welcomePlay.at : 'n/a'}ms`);
    tour.endTour();
  }

  suite('LK-40 sound-start re-judgment: a materially late point story converts to its cut');
  {
    const runLateWorld = async (name, angles) => {
      resetLocalStorage();
      const key = name.toLowerCase().replace(/\s+/g, '-');
      const world = makeWorld(Tour, {
        candidates: [
          makeCandidate('Blocker', { score: 200, distanceM: 50 }),
          makeCandidate(name, { score: 50, distanceM: 300 }),
        ],
        library: ['Blocker', { name, angles }],
      });
      const audio = new FakeAudio(world.clock, ({ cls, src }) =>
        typeof src === 'string' && src.includes('library/blocker')
          ? { action: 'ok', durationMs: 120_000 }
          : okPolicy()({ cls }));
      const tour = await startAt(world, audio, UTC, 29.6, 180);
      const subject = name.toLowerCase();
      // The target must be WAITING behind the blocker when
      // the move happens, and a static driver mints no serve
      // cycles on his own: wait for the blocker to sound,
      // then nudge cycles with fresh fixes at the same ground
      // until the target commits into the waiting slot.
      for (
        let i = 0;
        i < 40 && !audio.log.some(e => typeof e.src === 'string' && e.src.includes('library/blocker'));
        i++
      ) {
        await world.clock.advance(5_000);
      }
      for (
        let i = 0;
        i < 40 && !world.eventsOf('story_played').some(e => e.payload.subject === subject);
        i++
      ) {
        tour.onPosition({ ...UTC, speedMps: 29.6, headingDeg: 180 });
        await world.clock.advance(2_000);
      }
      // Drive 1,900 m PAST the anchor, still heading south:
      // at dequeue the anchor sits in the rear hemisphere
      // 1,900 m away — beyond the fixed 1,600 m reach, yet
      // far inside the full telling's duration-scaled reach,
      // which is exactly the blindness the fix closes.
      tour.onPosition({ lat: UTC.lat - 1900 / 111_320, lng: UTC.lng, speedMps: 29.6, headingDeg: 180 });
      for (let i = 0; i < 60 && world.eventsOf('story_late_start').length === 0; i++) {
        await world.clock.advance(5_000);
      }
      tour.endTour();
      return { world, audio, key, subject };
    };
    const conv = await runLateWorld('Onyx Building', ['landmark_origin', 'landmark_origin (short cut)']);
    const lateEv = conv.world
      .eventsOf('story_late_start')
      .filter(e => e.payload.subject === 'onyx building');
    check('the dequeue verdict is late-point (the fixed reach, not the duration-scaled one)',
      conv.world
        .eventsOf('story_dropped')
        .some(e => e.payload.subject === 'onyx building' && e.payload.reason === 'late-point'),
      JSON.stringify(conv.world.eventsOf('story_dropped').map(e => e.payload.reason)));
    check('story_late_start is priced in metres: ~1,900 m against the 1,600 m reach, outcome converted',
      lateEv.length >= 1 &&
        lateEv[0].payload.reach_m === 1600 &&
        lateEv[0].payload.distance_m > 1600 &&
        lateEv[0].payload.distance_m < 2270 &&
        lateEv[0].payload.outcome === 'converted',
      JSON.stringify(lateEv[0]?.payload));
    check('the short cut sounded in the full telling’s place',
      conv.audio.log.some(
        e => typeof e.src === 'string' && e.src.includes('onyx-building') && e.src.includes('(short cut)'),
      ),
      JSON.stringify(conv.audio.log.map(e => e.src)));
    check('the full telling never sounded',
      !conv.audio.log.some(
        e => typeof e.src === 'string' && e.src.endsWith('library/onyx-building/landmark_origin.wav'),
      ),
      JSON.stringify(conv.audio.log.map(e => e.src)));

    const owed = await runLateWorld('Owed Museum', ['landmark_origin']);
    const owedEv = owed.world
      .eventsOf('story_late_start')
      .filter(e => e.payload.subject === 'owed museum');
    check('no twin on the shelf: story_late_start files outcome owed',
      owedEv.length >= 1 && owedEv[0].payload.outcome === 'owed' && owedEv[0].payload.reach_m === 1600,
      JSON.stringify(owedEv[0]?.payload));
    check('the drop stands as late-point, and the subject is never marked heard',
      owed.world
        .eventsOf('story_dropped')
        .some(e => e.payload.subject === 'owed museum' && e.payload.reason === 'late-point') &&
        !owed.world.heard.some(t => t.toLowerCase().includes('owed museum')),
      JSON.stringify(owed.world.eventsOf('story_dropped').map(e => e.payload.reason)));
    check('nothing of the owed place ever sounded',
      !owed.audio.log.some(e => typeof e.src === 'string' && e.src.includes('owed-museum')),
      JSON.stringify(owed.audio.log.map(e => e.src)));
  }

  suite('LK-40 corridor short cuts: the cut seats where the full telling outruns the window (A3)');
  {
    const MPD_LAT = 111_320;
    const mpdLng = lat => MPD_LAT * Math.cos((lat * Math.PI) / 180);
    const distM = (a, b) => Math.hypot((b.lat - a.lat) * MPD_LAT, (b.lng - a.lng) * mpdLng(a.lat));
    const segLen = s => s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + distM(p, s.polyline[i - 1])), 0);
    const alongPoint = (s, frac) => {
      const total = segLen(s);
      let acc = 0;
      for (let i = 1; i < s.polyline.length; i++) {
        const a = s.polyline[i - 1];
        const b = s.polyline[i];
        const leg = distM(b, a);
        if (acc + leg >= total * frac) {
          const t = (total * frac - acc) / leg;
          return {
            lat: a.lat + (b.lat - a.lat) * t,
            lng: a.lng + (b.lng - a.lng) * t,
            heading: ((Math.atan2((b.lng - a.lng) * mpdLng(a.lat), (b.lat - a.lat) * MPD_LAT) * 180) / Math.PI + 360) % 360,
          };
        }
        acc += leg;
      }
      const last = s.polyline[s.polyline.length - 1];
      return { lat: last.lat, lng: last.lng, heading: 180 };
    };
    const seg = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-94-eb-downtown-mount-hope');
    const total = segLen(seg);
    const runCorridor = async (frac, speed) => {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [],
        library: [{ name: seg.displayName, angles: ['corridor', 'corridor (short cut)'] }],
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = world.makeTour(audio);
      tour.onPosition({ lat: UTC.lat, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
      tour.start(false);
      await world.clock.advance(45_000); // the opening settles off-segment; the queue is empty
      const pt = alongPoint(seg, frac);
      tour.onPosition({ lat: pt.lat, lng: pt.lng, speedMps: speed, headingDeg: pt.heading });
      for (let i = 0; i < 60; i++) await world.clock.advance(5_000);
      tour.endTour();
      return { world, audio };
    };
    // Enter with ~3,000 m of segment left at freeway pace:
    // the full telling's span (~209 s × 27 ≈ 5,650 m) outruns
    // the window (~3,450 m); the registry-priced cut
    // (82.9 s × 27 ≈ 2,238 m) fits it, so the cut seats.
    const main = await runCorridor(1 - 3000 / total, 27);
    const seated = main.world
      .eventsOf('corridor_cut_seated')
      .filter(e => e.payload.segment_id === seg.id);
    check('corridor_cut_seated fired for the segment', seated.length >= 1,
      JSON.stringify(main.world.eventsOf('corridor_cut_seated').map(e => e.payload)));
    check('the event prices the fit: full span > window ≥ cut span',
      seated.length >= 1 &&
        seated[0].payload.full_span_m > seated[0].payload.window_m &&
        seated[0].payload.cut_span_m <= seated[0].payload.window_m,
      JSON.stringify(seated[0]?.payload));
    check('the cut is what sounded',
      main.audio.log.some(e => typeof e.src === 'string' && e.src.includes('(short cut)')),
      JSON.stringify(main.audio.log.map(e => e.src)));
    check('the full telling never sounded',
      !main.audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('/corridor.wav')),
      JSON.stringify(main.audio.log.map(e => e.src)));
    // Control: the same segment entered at its start, at a
    // pace where the full telling fits the whole window —
    // the full telling serves and no cut is seated (the
    // full-length rule survives exactly where the fit allows).
    const fullSec = ((21 + seg.displayName.length + 2 + 'corridor'.length + 3) * 40) / 13;
    const ctrlSpeed = Math.max(16, Math.floor((total + 450) / fullSec) - 1);
    const ctrl = await runCorridor(0, ctrlSpeed);
    check('control: with the whole window ahead, the FULL telling sounds',
      ctrl.audio.log.some(e => typeof e.src === 'string' && e.src.endsWith('/corridor.wav')),
      JSON.stringify(ctrl.audio.log.map(e => e.src)));
    check('control: no cut is seated',
      ctrl.world.eventsOf('corridor_cut_seated').length === 0,
      JSON.stringify(ctrl.world.eventsOf('corridor_cut_seated').map(e => e.payload)));
  }

  // ---------------------------------------------------------------
  // LK-40 (Fix 6, Erik's ruling Dec 7, 2026 17:06): the
  // LANDMARK SHORT-CUT MIRROR RULE — serve-time short-cut
  // admission for landmarks, mirroring the corridor rule
  // (Fix 5): where the fit prices a landmark's full telling
  // as landing past its ground, its standing short cut may
  // seat. The density ≥6 rule stays for ordinary
  // composition; the mirror is the serve-time exception
  // (scoped in miles-famous-food-stories-scope-2026-12-07.md;
  // tier-1 landmarks the named beneficiaries).
  //
  // Staging: Onyx Building ALONE on the shelf (density 1 —
  // the density rule cannot deal its cut here), its anchor
  // at UTC, the driver starting 1,400 m north at freeway
  // pace heading straight at it. Window = 1,400 ahead +
  // 1,600 fixed reach = 3,000 m. The full telling (fixture
  // estimate ~163 s, plus the welcome's remaining wait)
  // travels ~4,800 m at 27 m/s — past the ground; the
  // registry-priced cut (77.6 s) travels ~2,500 m — inside.
  suite('LK-40 landmark mirror: a lone tier-1 landmark’s cut seats when the full telling outruns the ground');
  {
    const START = { lat: UTC.lat + 1400 / 111320, lng: UTC.lng };
    const runMirror = async speed => {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [
          makeCandidate('Onyx Building', { tier1: true, score: 90, distanceM: 1400 }),
        ],
        library: [
          { name: 'Onyx Building', angles: ['landmark_origin', 'landmark_origin (short cut)'] },
        ],
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, START, speed, 180);
      for (
        let i = 0;
        i < 40 && !world.eventsOf('story_played').some(e => e.payload.subject === 'onyx building');
        i++
      ) {
        tour.onPosition({ ...START, speedMps: speed, headingDeg: 180 });
        await world.clock.advance(5_000);
      }
      for (let i = 0; i < 12; i++) await world.clock.advance(5_000);
      tour.endTour();
      return { world, audio };
    };
    const fast = await runMirror(27);
    const fastCommits = fast.world
      .eventsOf('story_played')
      .filter(e => e.payload.subject === 'onyx building');
    check('the short cut seated under the mirror rule (density is 1 — the density rule cannot have dealt it)',
      fastCommits.length >= 1 && fastCommits[0].payload.angle === 'landmark_origin (short cut)',
      JSON.stringify(fastCommits.map(e => e.payload.angle)));
    check('the cut is what sounded',
      fast.audio.log.some(
        e => typeof e.src === 'string' && e.src.includes('onyx-building') && e.src.includes('(short cut)'),
      ),
      JSON.stringify(fast.audio.log.map(e => e.src)));
    check('the full telling never sounded',
      !fast.audio.log.some(
        e => typeof e.src === 'string' && e.src.endsWith('/onyx-building/landmark_origin.wav'),
      ),
      JSON.stringify(fast.audio.log.map(e => e.src)));
    check('the seated cut was not killed stale-age on the fast pass',
      !fast.world
        .eventsOf('story_dropped')
        .some(e => e.payload.subject === 'onyx building' && e.payload.reason === 'stale-age'),
      JSON.stringify(fast.world.eventsOf('story_dropped').map(e => e.payload)));
    // Control: the same lone landmark on slow ground — the
    // full telling's travel (~1,500 m at 8 m/s) lands inside
    // the same window, so ordinary composition stands: the
    // FULL telling serves and the mirror never fires.
    const slow = await runMirror(8);
    const slowCommits = slow.world
      .eventsOf('story_played')
      .filter(e => e.payload.subject === 'onyx building');
    check('control: on slow ground the FULL telling serves — ordinary composition unchanged',
      slowCommits.length >= 1 && slowCommits[0].payload.angle === 'landmark_origin',
      JSON.stringify(slowCommits.map(e => e.payload.angle)));
    check('control: the cut never sounds on slow ground',
      !slow.audio.log.some(
        e => typeof e.src === 'string' && e.src.includes('onyx-building') && e.src.includes('(short cut)'),
      ),
      JSON.stringify(slow.audio.log.map(e => e.src)));
  }

  // ---------------------------------------------------------- LK-41 — the anti-monotony levers (Dec 7, 2026)
  // Erik's adoption ("build + test") of the levers audit's
  // three levers: (1) TELLING TAGS — the register assignment
  // (the persona doctrine's subject rule, derived client-side
  // from the memorial registry and the standing tags) and the
  // generated storyShape registry (length/shape/presence per
  // telling, from the Dec 6 post-paste export of record);
  // (2) the DRIVE-LEVEL ARC — unlike-length tie-breaks in
  // route composition (bucket preference + the pre-climax
  // guard) and in freeform serves (candidate preference +
  // the short-cut-after-long version preference); (3) PLAYER
  // TEMPO plumbing — playbackRate with pitch preservation,
  // stamped per register, BEHIND THE PARK: tempoPark stands
  // at ship, every rate reads exactly 1, and nothing in these
  // suites may ever observe a rate other than 1 from the
  // assignment functions (the one 1.06 below is a hand-stamped
  // item proving the PLUMBING, not the lever).
  // AMENDED Dec 8, 2026: the park is LIFTED (Erik's ear
  // certified the blind tempo test Dec 7) — the assignment
  // functions now return the register offsets, and the two
  // checks below assert exactly that.

  suite('LK-41 telling tags: the register assignment follows the doctrine’s subject rule');
  {
    const { registerFor, baseAngleOf, tempoParked, tempoRateFor, TEMPO_RATES, lengthClassOfSec } = tellingTags;
    check('memorial ground wears the Night Watch (the registry speaks first)',
      registerFor('fort rosecrans national cemetery', 'landmark_origin') === 'night-watch',
      registerFor('fort rosecrans national cemetery', 'landmark_origin'));
    check('a somber-tagged telling wears the Night Watch (the standing somber discipline)',
      registerFor('junipero serra museum', 'landmark_people') === 'night-watch',
      registerFor('junipero serra museum', 'landmark_people'));
    check('a corridor telling wears the Newspaperman',
      registerFor('30th st east: segment 1', 'corridor') === 'newspaperman',
      registerFor('30th st east: segment 1', 'corridor'));
    check('a Sport-topic telling wears the Newspaperman',
      registerFor('petco park', 'landmark_origin') === 'newspaperman',
      registerFor('petco park', 'landmark_origin'));
    check('a neighborhood intro wears the Long Lens',
      registerFor('balboa park', 'neighborhood_intro') === 'long-lens',
      registerFor('balboa park', 'neighborhood_intro'));
    check('an ordinary landmark telling wears the Campfire — the default centre needs no evidence',
      registerFor('junipero serra museum', 'landmark_origin') === 'campfire',
      registerFor('junipero serra museum', 'landmark_origin'));
    check('a short cut wears its base telling’s coat (the version family shares the assignment)',
      registerFor('junipero serra museum', 'landmark_origin (short cut)') === 'campfire',
      registerFor('junipero serra museum', 'landmark_origin (short cut)'));
    check('baseAngleOf strips exactly routeMode’s suffixes',
      baseAngleOf('landmark_origin' + routeMode.SHORT_CUT_SUFFIX) === 'landmark_origin' &&
        baseAngleOf('landmark_origin' + routeMode.WOVEN_TWIN_SUFFIX) === 'landmark_origin' &&
        baseAngleOf('landmark_origin') === 'landmark_origin');
    check('the tempo park is LIFTED — Erik’s ear certified the blind test Dec 7, 2026',
      tempoParked() === false);
    check('with the park lifted, assigned rates are the register’s offsets',
      tempoRateFor('petco park', 'landmark_origin') === 1.06 &&
        tempoRateFor('balboa park', 'neighborhood_intro') === 0.95 &&
        tempoRateFor('fort rosecrans national cemetery', 'landmark_origin') === 0.96 &&
        tempoRateFor('junipero serra museum', 'landmark_origin') === 1);
    check('the parked rates are the audit’s offsets (Newspaperman +6, Long Lens −5, Night Watch −4, Campfire 0)',
      TEMPO_RATES.newspaperman === 1.06 && TEMPO_RATES['long-lens'] === 0.95 &&
        TEMPO_RATES['night-watch'] === 0.96 && TEMPO_RATES.campfire === 1,
      JSON.stringify(TEMPO_RATES));
    check('length bands: 74.9 s is short', lengthClassOfSec(74.9) === 'short');
    check('length bands: 75 s is mid (the band’s floor is inclusive)', lengthClassOfSec(75) === 'mid');
    check('length bands: 130 s is mid (the band’s ceiling is inclusive)', lengthClassOfSec(130) === 'mid');
    check('length bands: 130.1 s is long', lengthClassOfSec(130.1) === 'long');
  }

  suite('LK-41 story shape registry: the generated tags read back true');
  {
    check('the registry holds exactly the standing shelf’s audio rows (5,014)',
      Object.keys(STORY_SHAPE).length === 5014,
      `entries=${Object.keys(STORY_SHAPE).length}`);
    const petco = storyShapeFor('petco park', 'landmark_origin');
    check('a mid plaque with no presence reads back as generated (Petco Park, origin)',
      petco.lengthClass === 'mid' && petco.shapeClass === 'plaque' && petco.presenceBand === 'zero',
      JSON.stringify(petco));
    const balboa = storyShapeFor('balboa park', 'landmark_origin');
    check('a long then-now reads back as generated (Balboa Park, origin)',
      balboa.lengthClass === 'long' && balboa.shapeClass === 'then-now' && balboa.presenceBand === 'zero',
      JSON.stringify(balboa));
    const serra = storyShapeFor('junipero serra museum', 'landmark_origin');
    check('a long plaque, thin presence reads back as generated (Serra Museum, origin)',
      serra.lengthClass === 'long' && serra.shapeClass === 'plaque' && serra.presenceBand === 'thin',
      JSON.stringify(serra));
    const absent = storyShapeFor('no such place', 'landmark_origin');
    check('an absent row defaults neutral (mid/chronicle/thin — it can neither win nor lose an arc preference on a guess)',
      absent.lengthClass === 'mid' && absent.shapeClass === 'chronicle' && absent.presenceBand === 'thin',
      JSON.stringify(absent));
  }

  suite('LK-41 player tempo plumbing: an item’s rate reaches the element; unstamped items set exactly 1');
  {
    const { Player } = extras;
    const clock = new FakeClock();
    let seq = 0;
    const mkItem = kind => {
      const id = `${kind}-${++seq}`;
      return {
        id, kind, label: id,
        source: { kind: 'url', url: `https://x.test/${id}.wav` },
        durationSec: 10, attempts: 0, settled: false,
        onSettle: () => {},
      };
    };
    const hooks = {
      resolveUrl: async item => item.source.url,
      stallSource: () => null,
      emit: () => {},
      onFirstLatch: () => {},
      onPrimeCarrierFailed: () => {},
      onLatchLost: () => {},
      onLatchRestored: () => {},
      onFailureStreak: () => {},
      attemptCap: () => 3,
      judgeStory: () => ({ ok: true }),
      mayDisplace: () => false,
      onSlotEmpty: () => {},
      onCommit: () => {},
      onStoryCommitted: () => {},
      onWaiting: () => {},
      onSoundStart: () => {},
      onState: () => {},
    };
    const audio = new FakeAudio(clock, () => ({ action: 'ok', durationMs: 4000 }));
    const player = new Player(audio, clock, hooks);
    player.beginWithItem(mkItem('greeting'));
    // A hand-stamped item (the plumbing proof only — the
    // assignment path stamps 1 for everything while parked).
    const stamped = { ...mkItem('story'), playbackRate: 1.06 };
    player.offerStory(stamped, false);
    await clock.advance(6_000); // greeting settles; the stamped story drives
    check('the item’s stamped rate reached the element at its load',
      (audio.rates ?? []).includes(1.06), JSON.stringify(audio.rates));
    check('every unstamped load set exactly 1 (the prime and the greeting are not tellings)',
      (audio.rates ?? []).length >= 2 && audio.rates.filter(r => r !== 1).length === 1,
      JSON.stringify(audio.rates));
    player.teardown();
  }

  suite('LK-41 route arc: within a bucket, an unlike-length pickable beats a same-length one');
  {
    const arcUnit = (placeKey, lat, durationSec) => ({
      id: `${placeKey}|landmark_origin`, placeKey, placeName: placeKey, angle: 'landmark_origin',
      lat, lng: -117.16, durationSec, topics: [], tone: 'warm', toneSecondary: null,
      audioPath: `library/${placeKey}/landmark_origin.wav`, storyText: 'x'.repeat(400),
    });
    // A long path (32.7050 → 32.7300): every unit sits well
    // outside the destination area (1,500 m), so no climax
    // candidacy can reorder what the sweep seats — the arc
    // preference is the only mover under test.
    const path = [{ lat: 32.7050, lng: -117.16 }, { lat: 32.7300, lng: -117.16 }];
    const dest = { lat: 32.7300, lng: -117.16 };
    const input = { destinationText: 'North End', arrivalTimeMs: null, tone: null, topics: [], audience: 'standard' };
    const storyIds = plan => plan.items.filter(i => i.kind === 'story').map(i => i.id);
    // Bucket 0 holds A alone (prog 0.05); bucket 1 holds B
    // (prog 0.15, ranked first on position) and C (prog
    // 0.18). Two seats. With A LONG, B (long) repeats the
    // class and C (mid) breaks it — the arc preference seats
    // C; B is not consumed and the seat count is unchanged.
    const aLong = composeRoutePlan(
      [arcUnit('arc a', 32.70625, 200), arcUnit('arc b', 32.70875, 190), arcUnit('arc c', 32.7095, 100)],
      path, dest, 'North End', input,
      { nowMs: 0, heardKeys: new Set(), budgetSecOverride: 260, driveSec: null, maxStories: 2 },
    );
    check('A long, then B long vs C mid in the next bucket: the unlike-length C seats',
      JSON.stringify(storyIds(aLong)) === JSON.stringify(['arc a|landmark_origin', 'arc c|landmark_origin']),
      JSON.stringify(storyIds(aLong)));
    // Control: A MID — B (long) already differs, the plain
    // rank order stands and B seats. The preference is a
    // tie-break on class repetition, not a reorder.
    const aMid = composeRoutePlan(
      [arcUnit('arc a', 32.70625, 100), arcUnit('arc b', 32.70875, 190), arcUnit('arc c', 32.7095, 100)],
      path, dest, 'North End', input,
      { nowMs: 0, heardKeys: new Set(), budgetSecOverride: 260, driveSec: null, maxStories: 2 },
    );
    check('control: A mid — B (long) differs already, so rank order stands and B seats',
      JSON.stringify(storyIds(aMid)) === JSON.stringify(['arc a|landmark_origin', 'arc b|landmark_origin']),
      JSON.stringify(storyIds(aMid)));
  }

  suite('LK-41 route arc: NO pre-climax guard — the composed order stands even into a same-length climax');
  {
    // The guard was built and REMOVED on route-harness
    // evidence (see routeMode.ts at the climax splice and
    // the build report): the composer's positional
    // machinery (serial doom, window protection, portal
    // adjacency, bridge naming) prices the post-splice
    // order as load-bearing, and a swap at the climax's
    // shoulder re-paired bridges and re-priced doom in the
    // fieldfix F2 fixtures. This suite pins the removal.
    // The fixture is shaped so the standing sound-start
    // ordering cannot mask the answer: W and Y carry the
    // SAME duration (200 s), so their sequence is anchor
    // order; Y (long) stands immediately before the climax
    // Z (long) — exactly the seat the removed guard would
    // have swapped X (mid) into, producing [W, Y, X, Z].
    const arcUnit = (placeKey, lat, durationSec) => ({
      id: `${placeKey}|landmark_origin`, placeKey, placeName: placeKey, angle: 'landmark_origin',
      lat, lng: -117.16, durationSec, topics: [], tone: 'warm', toneSecondary: null,
      audioPath: `library/${placeKey}/landmark_origin.wav`, storyText: 'x'.repeat(400),
    });
    const path = [{ lat: 32.7050, lng: -117.16 }, { lat: 32.7160, lng: -117.16 }];
    const dest = { lat: 32.7160, lng: -117.16 };
    const input = { destinationText: 'North End', arrivalTimeMs: null, tone: null, topics: [], audience: 'standard' };
    const storyIds = plan => plan.items.filter(i => i.kind === 'story').map(i => i.id);
    const plan = composeRoutePlan(
      [
        arcUnit('arc x', 32.70555, 100), arcUnit('arc w', 32.7083, 200),
        arcUnit('arc y', 32.7105, 200), arcUnit('arc z', 32.7149, 240),
      ],
      path, dest, 'North End', input,
      { nowMs: 0, heardKeys: new Set(), driveSec: null, maxStories: 4 },
    );
    check('X mid, W long, Y long, Z long (climax): Y stands at the climax’s shoulder — no guard reorder',
      JSON.stringify(storyIds(plan)) === JSON.stringify([
        'arc x|landmark_origin', 'arc w|landmark_origin', 'arc y|landmark_origin', 'arc z|landmark_origin',
      ]),
      JSON.stringify(storyIds(plan)));
  }

  // The Dec 7 field shape (the diagnostics): Drive 2 opened
  // with FOUR consecutive long tellings (Serra 185 s, an I-5
  // telling 182.8 s among them) and the day sounded 14 units,
  // all full-length. The freeform half of the arc lever is
  // the tie-break that breaks that run: behind a committed
  // long telling, the cycle prefers a candidate predicted
  // (storyShape, off serveCandidate's own pick) to serve at
  // a different length, and a long telling behind a long
  // prefers its short cut when both versions fit.
  suite('LK-41 freeform arc: behind a long telling, the cycle prefers the unlike-length candidate');
  {
    const runArcWorld = async shortenFirst => {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [
          shortenFirst
            ? makeCandidate('USS Midway Museum', { score: 300, distanceM: 100 })
            : makeCandidate('Junipero Serra Museum', { score: 300, distanceM: 100 }),
        ],
        library: [
          { name: 'Junipero Serra Museum', angles: ['landmark_origin'] },
          { name: 'USS Midway Museum', angles: ['landmark_origin'] },
          { name: 'Balboa Park', angles: ['landmark_origin'] },
          { name: 'Petco Park', angles: ['landmark_origin'] },
        ],
      });
      if (shortenFirst) {
        // The control's first telling sounds MID: the same
        // ×40 shelf text with half the repeats (~89 s by the
        // app's own estimate, against Serra's ~191 s long).
        const origRow = world.seams.fetchLibraryRow;
        world.seams.fetchLibraryRow = async (key, angle) => {
          const row = await origRow(key, angle);
          if (!row || key !== 'uss midway museum') return row;
          return { ...row, story_text: 'The library story of USS Midway Museum (landmark_origin). '.repeat(20) };
        };
      }
      const audio = new FakeAudio(world.clock, okPolicy({ library: 120_000 }));
      const tour = await startAt(world, audio, UTC);
      // Wait for the first telling to be SOUNDING (its play
      // is on the element log), then widen discovery: Balboa
      // (predicted LONG) ahead of Petco (predicted MID).
      for (let i = 0; i < 40 && !audio.log.some(e => e.cls === 'library'); i++) {
        await world.clock.advance(5_000);
      }
      world.candidates = [
        makeCandidate('Balboa Park', { score: 200, distanceM: 150 }),
        makeCandidate('Petco Park', { score: 190, distanceM: 160 }),
      ];
      // The driver MOVES (40 m a step at a true 8 m/s):
      // serve cycles are movement-triggered, and the cycles
      // that matter here must run while the first telling is
      // still committed — a parked car would only re-serve
      // at settle, with the queue already empty and nothing
      // for the arc to break.
      for (let i = 0; i < 60; i++) {
        tour.onPosition({ lat: UTC.lat - (i + 1) * 0.00036, lng: UTC.lng, speedMps: 8, headingDeg: 180 });
        await world.clock.advance(5_000);
      }
      const played = world
        .eventsOf('story_played')
        .filter(e => e.payload.source === 'library')
        .map(e => e.payload.subject);
      const preferred = world.eventsOf('arc_candidate_preferred');
      tour.endTour();
      return { played, preferred };
    };
    const main = await runArcWorld(false);
    check('Serra (long) sounds first',
      main.played[0] === 'junipero serra museum', JSON.stringify(main.played));
    check('behind it, Petco (predicted mid) serves BEFORE Balboa (predicted long) — the run of longs breaks',
      main.played.indexOf('petco park') > 0 &&
        main.played.indexOf('balboa park') > main.played.indexOf('petco park'),
      JSON.stringify(main.played));
    check('the preference files its event (arc_candidate_preferred for petco park)',
      main.preferred.some(e => e.payload.subject === 'petco park'),
      JSON.stringify(main.preferred.map(e => e.payload)));
    const control = await runArcWorld(true);
    check('control: behind a MID first telling, discovery order stands — Balboa serves before Petco',
      control.played[0] === 'uss midway museum' &&
        control.played.indexOf('balboa park') > 0 &&
        control.played.indexOf('petco park') > control.played.indexOf('balboa park'),
      JSON.stringify(control.played));
    check('control: no preference fires (no arc_candidate_preferred event)',
      control.preferred.length === 0, JSON.stringify(control.preferred.map(e => e.payload)));
  }

  suite('LK-41 freeform arc: a long telling behind a long prefers its short cut when both versions fit');
  {
    const runTwinWorld = async longBlocker => {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [
          longBlocker
            ? makeCandidate('Junipero Serra Museum', { score: 300, distanceM: 100 })
            : makeCandidate('USS Midway Museum', { score: 300, distanceM: 100 }),
          makeCandidate('Twin Harbor', { score: 200, distanceM: 120 }),
        ],
        library: [
          { name: 'Junipero Serra Museum', angles: ['landmark_origin'] },
          { name: 'USS Midway Museum', angles: ['landmark_origin'] },
          { name: 'Twin Harbor', angles: ['landmark_origin', 'landmark_origin (short cut)'] },
        ],
      });
      const origRow = world.seams.fetchLibraryRow;
      world.seams.fetchLibraryRow = async (key, angle) => {
        const row = await origRow(key, angle);
        if (!row) return row;
        // Twin Harbor's cut is a true short cut (~60 s by the
        // estimate); its full telling is the ×40 shelf text
        // (~160 s, long).
        if (key === 'twin harbor' && angle === 'landmark_origin (short cut)') {
          return { ...row, story_text: 'x'.repeat(780) };
        }
        // The control's blocker sounds MID (~89 s).
        if (!longBlocker && key === 'uss midway museum') {
          return { ...row, story_text: 'The library story of USS Midway Museum (landmark_origin). '.repeat(20) };
        }
        return row;
      };
      const audio = new FakeAudio(world.clock, okPolicy({ library: 120_000 }));
      // Slow ground (4 m/s, and moving — serve cycles are
      // movement-triggered, and the version choice must be
      // made while the blocker is still committed): BOTH
      // versions of Twin Harbor land inside the fixed reach
      // even behind the blocker's whole span — fit allows
      // either, so the version that serves is the ARC's
      // choice alone.
      const tour = await startAt(world, audio, UTC, 4, 180);
      for (let i = 0; i < 60; i++) {
        tour.onPosition({ lat: UTC.lat - (i + 1) * 0.00018, lng: UTC.lng, speedMps: 4, headingDeg: 180 });
        await world.clock.advance(5_000);
      }
      const commits = world
        .eventsOf('story_played')
        .filter(e => e.payload.subject === 'twin harbor');
      const arcEvents = world.eventsOf('arc_cut_preferred');
      tour.endTour();
      return { commits, arcEvents };
    };
    const main = await runTwinWorld(true);
    check('behind Serra (long), Twin Harbor serves as its SHORT CUT though the full telling also fits',
      main.commits.length >= 1 && main.commits[0].payload.angle === 'landmark_origin (short cut)',
      JSON.stringify(main.commits.map(e => e.payload.angle)));
    check('the version choice files its event (arc_cut_preferred)',
      main.arcEvents.some(e => e.payload.subject === 'twin harbor'),
      JSON.stringify(main.arcEvents.map(e => e.payload)));
    const control = await runTwinWorld(false);
    check('control: behind a MID blocker, the FULL telling serves — ordinary composition unchanged',
      control.commits.length >= 1 && control.commits[0].payload.angle === 'landmark_origin',
      JSON.stringify(control.commits.map(e => e.payload.angle)));
    check('control: no arc_cut_preferred event fires',
      control.arcEvents.length === 0, JSON.stringify(control.arcEvents.map(e => e.payload)));
  }

  // ---------------------------------------------------------- DF-8 — the drive-fixes build (Dec 8, 2026)
  // Erik's rulings from that morning's drive, one suite per
  // half: (a) the micro-hello, the forced intro's bottom
  // rung; (b) the floor's dequeue jurisdiction — an opening
  // welcome stale-dropped at dequeue is rescued by the
  // hello in pass-by framing (the Dec 8 sequence: fitted
  // welcome → 207 s corridor → stale at 7,605 m → the live
  // conversion never sounded); (c)+(e) the day bank's voice
  // — a bank telling seats only framed (composed registry
  // frame) or carrying its own date, and only after the
  // opening has sounded; (d) the first-slot sequencing
  // guard — no long corridor commit ahead of an unresolved
  // opening welcome; (f) opposite-direction suppression and
  // the junction preference; (g) register demotion in drive
  // mode. The W-08 and DD-2 amendments above are this
  // build's other pins (the hello's effect on suites whose
  // premises it overruled).

  suite('DF-8a micro-hello: one sentence, the area named, Miles speaking');
  {
    const { microHelloText, daypartWordForHour } = microHello;
    const arrival = microHelloText('University City', 'arrival', 'Morning', 'university city|day1|arrival');
    check('the arrival hello names the area and Miles', arrival.includes('University City') && arrival.includes('Miles'), arrival);
    check('the arrival hello is exactly one sentence', (arrival.match(/[.!?]/g) ?? []).length === 1, arrival);
    const passby = microHelloText('University City', 'passby', 'Morning', 'university city|day1|passby');
    check('the pass-by hello names the area as gone by',
      passby.includes('University City') && /going by|went by|back there/.test(passby), passby);
    check('the pass-by hello is exactly one sentence', (passby.match(/[.!?]/g) ?? []).length === 1, passby);
    check('the pick is stable for a rotation key',
      microHelloText('University City', 'arrival', 'Morning', 'university city|day1|arrival') === arrival);
    const variants = new Set(
      ['a|d1', 'b|d2', 'c|d3', 'd|d4', 'e|d5', 'f|d6'].map(k => microHelloText('University City', 'arrival', 'Morning', k)),
    );
    check('the phrasing rotates across keys (no single canned line)', variants.size >= 2, `variants=${variants.size}`);
    check('daypart words follow the clock',
      daypartWordForHour(9) === 'Morning' && daypartWordForHour(13) === 'Afternoon' && daypartWordForHour(19) === 'Evening');
    check('the guard deadline is the pinned 60 s', OPENING_WELCOME_GUARD_MS === 60_000);
  }

  suite('DF-8c/e the bank’s voice: date-carrying and frame composition are registry-honest');
  {
    const dec8 = dayBankOn(12, 8);
    check('the Dec 8 bank is the field pair (Our Lady + Hatfield)', dec8.length === 2,
      JSON.stringify(dec8.map(e => e.id)));
    const ourLady = dec8[0];
    const hatfield = dec8[1];
    check('a telling with neither the day nor the year in its text does not carry its date',
      onThisDay.tellingCarriesDate('Just east of downtown, tucked into the residential grid of Sherman Heights on 24th Street, the parish raised its church.', ourLady.date) === false);
    check('a telling naming the day carries its date',
      onThisDay.tellingCarriesDate('On December 8, 1915, the council received his letter.', hatfield.date) === true);
    check('a telling naming only the year carries its date',
      onThisDay.tellingCarriesDate('The hall had stood since 1907, when the parish was young.', ourLady.date) === true);
    check('the long-label entry frames as year + place (nothing invented)',
      onThisDay.dayBankFrameText(ourLady.date, 'Our Lady of Angels Rectory') ===
        'On this day in 1907 — the story of Our Lady of Angels Rectory.',
      onThisDay.dayBankFrameText(ourLady.date, 'Our Lady of Angels Rectory'));
    // Dec 10, 2026 amendment (Erik's ruling that evening):
    // the label-verbatim frame failed in the field — a
    // pronoun-led label led the serve with no "on this day"
    // and no names. The frame now always opens naming the
    // beat and the subjects; a clean label follows.
    check('the short clean label follows the named lead (Dec 10 form)',
      onThisDay.dayBankFrameText(hatfield.date, 'Charles Hatfield') ===
        'On this day in 1915 — the story of Charles Hatfield. The council received Hatfield\'s letter.',
      onThisDay.dayBankFrameText(hatfield.date, 'Charles Hatfield'));
    check('a label carrying desk apparatus never speaks as the frame',
      onThisDay.dayBankFrameText(
        { month: 5, day: 10, year: 2026, label: 'This article is partly an obituary: on May 10, 2026, after thirty-eight years, it closed.' },
        'Adalbertos',
      ) === 'On this day in 2026 — the story of Adalbertos.');
    check('no year in the registry → the lead stands without it, never anonymous (Dec 10 form)',
      onThisDay.dayBankFrameText({ month: 1, day: 1, year: 0, label: 'Something happened once.' }, 'Nowhere') ===
        'On this day — the story of Nowhere.');
  }

  suite('DF-8f0 forward bearing: opposition is judged over a span, not a leg');
  {
    const north = { polyline: [{ lat: 32.7, lng: -117.16 }, { lat: 32.71, lng: -117.16 }] };
    const mid = { lat: 32.705, lng: -117.16 };
    check('a straight north segment reads north from its middle',
      Math.abs(corridorForwardBearingDeg(north, mid)) < 5 || Math.abs(corridorForwardBearingDeg(north, mid)) > 355,
      String(corridorForwardBearingDeg(north, mid)));
    // The junction leak's shape: the segment's first leg runs
    // SOUTH (a connector), then the run turns north. At the
    // bend, the nearest leg bears south — the per-leg test's
    // answer — while the forward span reads north.
    const bend = {
      polyline: [
        { lat: 32.7, lng: -117.16 },
        { lat: 32.6995, lng: -117.16 },
        { lat: 32.706, lng: -117.16 },
      ],
    };
    const atBend = { lat: 32.6995, lng: -117.16 };
    const fwd = corridorForwardBearingDeg(bend, atBend);
    check('at the bend, the forward span reads the run’s direction (north), not the connector leg’s (south)',
      fwd < 45 || fwd > 315, String(fwd));
    check('a southbound driver on the north run is opposing by the span test',
      headingDeltaDeg(corridorForwardBearingDeg(north, mid), 180) > 90);
    // The junction recogniser keys on the production lane's
    // place_key shape (landed first, Dec 8, 2026): the plain
    // form, the parenthetical disambiguator, and nothing
    // else — an ordinary place key, however junction-like
    // its name, is not a junction row.
    check('the junction shape matches the produced keys',
      isJunctionKey('i-5 and sr-163 junction') &&
      isJunctionKey('i-5 and i-805 junction (san ysidro)') &&
      isJunctionKey('sr-78 and i-5 junction'));
    check('the junction shape rejects non-junction keys',
      !isJunctionKey('the junction marker') &&
      !isJunctionKey('the merge') &&
      !isJunctionKey('junction city') &&
      !isJunctionKey('i-5 and sr-163'));
  }

  suite('DF-8d first-slot guard: a long corridor may not commit ahead of the opening welcome');
  {
    resetLocalStorage();
    const segLen = s =>
      s.polyline.reduce((acc, p, i) => (i === 0 ? 0 : acc + Math.hypot((p.lat - s.polyline[i - 1].lat) * 111_320, (p.lng - s.polyline[i - 1].lng) * 88_000)), 0);
    const seg = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-125-nb-san-miguel-road-sweetwater-crossing') ??
      CORRIDOR_SEGMENTS.filter(s => segLen(s) > 4000).reduce((a, b) => (segLen(a) > segLen(b) ? a : b));
    const start = seg.polyline[0];
    const second = seg.polyline[1];
    const heading = ((Math.atan2(second.lng - start.lng, second.lat - start.lat) * 180) / Math.PI + 360) % 360;
    const world = makeWorld(Tour, {
      candidates: [],
      intros: [],
      library: [{
        name: seg.displayName,
        angles: ['corridor'],
        text: 'The corridor rolls on past the valley floor. '.repeat(60),
      }],
      // The Dec 8 shape, at fixture scale: the opening gate
      // expires (the 180 s backstop — the welcome still
      // warming, the opening stands down to 'failed' and the
      // story economy ungates) while the welcome attempt is
      // STILL unresolved: the live attempt hangs past its
      // deadline and the shelf reads crawl (100 s each), so
      // the cascade does not reach the floor's hello until
      // ~212 s. The corridor's own gate is open from 180 s;
      // only the sequencing guard stands between it and the
      // first slot.
      genStoryBehavior: prompt =>
        prompt.includes('NEIGHBORHOOD WELCOME')
          ? new Promise(res => world.clock.setTimeout(() => res('A late welcome. '.repeat(20)), 30_000))
          : 'A generated story about the road ahead, told with care and local color. '.repeat(3),
    });
    const origIntroRows = world.seams.fetchIntroRows;
    world.seams.fetchIntroRows = async name => {
      await new Promise(r => world.clock.setTimeout(r, 100_000));
      return origIntroRows(name);
    };
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 30_000 }));
    const tour = world.makeTour(audio);
    tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
    tour.start(false);
    // Feed the fix across the gate expiry: the corridor
    // trigger keeps asking, and the guard keeps holding it
    // behind the unresolved welcome.
    for (let i = 0; i < 70; i++) {
      tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
      await world.clock.advance(3_000);
    }
    const held = world.eventsOf('corridor_first_slot_held');
    check('the guard held the long corridor behind the unresolved welcome', held.length >= 1,
      JSON.stringify(held.map(e => e.payload)));
    check('no corridor story committed during the hold',
      world.eventsOf('story_played').filter(e => e.payload.subject === `corridor:${seg.id}`).length === 0);
    // Let the attempt resolve (deadline → slow shelf → the
    // floor's hello) and keep feeding the fix: the corridor
    // now commits — behind the hello, never ahead of it.
    for (let i = 0; i < 40; i++) {
      tour.onPosition({ lat: start.lat, lng: start.lng, speedMps: 27, headingDeg: heading });
      await world.clock.advance(3_000);
    }
    const helloIdx = world.events.findIndex(
      e => e.type === 'welcome_floor_served' && e.payload.form === 'hello',
    );
    const corridorIdx = world.events.findIndex(
      e => e.type === 'story_played' && e.payload.subject === `corridor:${seg.id}`,
    );
    check('the opening resolved through the floor’s hello', helloIdx >= 0,
      JSON.stringify(world.eventsOf('welcome_floor_served').map(e => e.payload)));
    check('the corridor committed after the hello, never before it',
      corridorIdx > helloIdx && helloIdx >= 0,
      `hello@${helloIdx} corridor@${corridorIdx}`);
    tour.endTour();
  }

  suite('DF-8b dequeue rescue: the opening welcome stale-drops → the hello answers in pass-by framing');
  {
    resetLocalStorage();
    const synthTexts = [];
    const world = makeWorld(Tour, {
      candidates: [],
      intros: ['University City'],
      entryIntros: ['University City'],
      // Live arrival generation is down; a pass-by
      // CONVERSION would succeed if the old path ran — the
      // suite proves the rescue replaces it for the opening
      // welcome.
      genStoryBehavior: prompt => {
        if (prompt.includes('NEIGHBORHOOD PASS-BY')) {
          return 'A converted pass-by welcome, generated live. '.repeat(3);
        }
        if (prompt.includes('NEIGHBORHOOD WELCOME')) throw new Error('live welcome down');
        return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
      },
    });
    world.synthBehavior = async text => {
      synthTexts.push(text);
      return new Blob([`speech:${text.length}`]);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC, 28);
    // Gone before the fitted welcome can dequeue: 7.6 km
    // north at freeway pace — the Dec 8 geometry.
    tour.onPosition({ lat: UTC.lat + 0.068, lng: UTC.lng, speedMps: 28, headingDeg: 0 });
    for (let i = 0; i < 30 && world.eventsOf('welcome_stale_dropped').length === 0; i++) {
      await world.clock.advance(3_000);
    }
    const stale = world.eventsOf('welcome_stale_dropped');
    check('the fitted opening welcome stale-dropped at dequeue', stale.length >= 1,
      JSON.stringify(stale.map(e => e.payload)));
    for (let i = 0; i < 30 && !world.eventsOf('story_playback').some(e => e.payload.subject === 'welcome:university city' && e.payload.sounded); i++) {
      await world.clock.advance(3_000);
    }
    const rescues = world.eventsOf('welcome_floor_served').filter(e => e.payload.form === 'hello' && e.payload.rescue === 'dequeue');
    check('the floor re-fired at the dequeue edge with the hello', rescues.length === 1,
      JSON.stringify(world.eventsOf('welcome_floor_served').map(e => e.payload)));
    check('the live pass-by conversion never ran for the opening welcome',
      world.eventsOf('welcome_converted_passby').length === 0,
      JSON.stringify(world.eventsOf('welcome_converted_passby').map(e => e.payload)));
    check('the hello sounded (a welcome playback for the start area)',
      world.eventsOf('story_playback').some(e => e.payload.subject === 'welcome:university city' && e.payload.sounded === true));
    check('the hello spoke in pass-by framing (the place named as gone by)',
      synthTexts.some(t => t.includes('University City') && /going by|went by|back there/.test(t)),
      JSON.stringify(synthTexts));
    await world.clock.advance(200_000); // past the owed cooldown
    check('no owed re-serve and no conversion prompt followed the rescue',
      welcomePromptsFor(world, 'University City').length === 1,
      `prompts=${welcomePromptsFor(world, 'University City').length}`);
    tour.endTour();
  }

  suite('DF-8e bank seat: armed by the opener, framed by the registry, never anonymous');
  {
    resetLocalStorage();
    // The harness clock stands at Jan 1: the bank is
    // Wonderland Park (1915, tier 1) + Francis W Parker
    // School (1913). The fixture texts carry no dates — the
    // Our Lady shape — so each serve needs its frame.
    const world = makeWorld(Tour, {
      candidates: [],
      fillers: ['San Diego Weather Patterns'],
      library: [
        { name: 'Wonderland Park', angles: ['landmark_origin'] },
        { name: 'Francis W Parker School', angles: ['landmark_origin'] },
      ],
    });
    const synthTexts = [];
    world.synthBehavior = async text => {
      synthTexts.push(text);
      return new Blob([`speech:${text.length}`]);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    await world.clock.advance(90_000); // silence: the filler lane fires
    const played = world.eventsOf('filler_played');
    const frameIdx = world.events.findIndex(e => e.type === 'filler_played' && e.payload.matched === 'day-bank-frame');
    const bankIdx = world.events.findIndex(e => e.type === 'filler_played' && e.payload.matched === 'day-bank');
    const welcomeIdx = world.events.findIndex(e => e.type === 'story_playback' && e.payload.sounded === true);
    check('the bank fired after the opening sounded (the seat was armed by it)',
      bankIdx > welcomeIdx && welcomeIdx >= 0,
      JSON.stringify(played.map(e => e.payload)));
    check('the composed frame sounded ahead of the bank telling',
      frameIdx >= 0 && bankIdx > frameIdx,
      JSON.stringify(played.map(e => e.payload)));
    check('the frame is the registry’s own sentence (year + place, nothing invented)',
      synthTexts.includes('On this day in 1915 — the story of Wonderland Park.'),
      JSON.stringify(synthTexts));
    tour.endTour();
  }

  // The junction worlds share their geometry. The banked
  // I-5 and SR-163 polylines never come within buffer reach
  // of each other (their traces stand ~680 m apart at the
  // closest), so the field leak's ground is reconstructed
  // faithfully instead of literally: the driver crawls SOUTH
  // along the SR-163's own ground (the reversed polyline) in
  // junction traffic with the GPS heading DROPPED (null) —
  // the shape in which a heading-less fix matches the
  // northbound segment provisionally, and travel direction
  // is provable only from the position trail. A step-walker
  // marches the reversed polyline at ~60 m a fix, starting
  // ~700 m north of the segment's southern (downtown) end,
  // which is the junction ground J.
  const junctionCrawl = () => {
    const seg163 = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-163-nb-downtown-hillcrest');
    const seg163sb = CORRIDOR_SEGMENTS.find(s => s.id === 'sr-163-sb-hillcrest-downtown');
    const reversed = [...seg163.polyline].reverse();
    const distM = (a, b) =>
      Math.hypot((b.lat - a.lat) * 111_320, (b.lng - a.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180));
    // The start sits ~700 m of track from J (the reversed
    // polyline's last point): accumulate from J backwards.
    let startIdx = reversed.length - 1;
    let acc = 0;
    for (let i = reversed.length - 2; i >= 0; i--) {
      acc += distM(reversed[i], reversed[i + 1]);
      if (acc >= 700) { startIdx = i; break; }
    }
    const path = [reversed[startIdx]];
    let segI = startIdx;
    let cur = reversed[startIdx];
    while (path.length < 40 && segI < reversed.length - 1) {
      const target = reversed[segI + 1];
      const d = distM(cur, target);
      if (d <= 60) {
        cur = target;
        segI++;
      } else {
        const t = 60 / d;
        cur = { lat: cur.lat + (target.lat - cur.lat) * t, lng: cur.lng + (target.lng - cur.lng) * t };
      }
      path.push(cur);
    }
    return { seg163, seg163sb, path, J: reversed[reversed.length - 1] };
  };

  suite('DF-8f1 junction suppression: the opposing road never seats from the junction anchor');
  {
    resetLocalStorage();
    const { seg163, seg163sb, path } = junctionCrawl();
    const longText = 'The corridor story rolls on down the freeway. '.repeat(50);
    const world = makeWorld(Tour, {
      candidates: [],
      intros: [],
      library: [
        { name: seg163.displayName, angles: ['corridor'], text: longText },
        { name: seg163sb.displayName, angles: ['corridor'], text: longText },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 30_000 }));
    const tour = world.makeTour(audio);
    tour.onPosition({ lat: path[0].lat, lng: path[0].lng, speedMps: 20, headingDeg: null });
    tour.start(false);
    // Crawl south along the 163's ground, heading dropped:
    // the trail alone proves the travel direction.
    for (const p of path) {
      tour.onPosition({ lat: p.lat, lng: p.lng, speedMps: 20, headingDeg: null });
      await world.clock.advance(3_000);
    }
    await world.clock.advance(30_000);
    check('the SR-163 North telling never seated',
      world.eventsOf('story_played').filter(e => e.payload.subject === `corridor:${seg163.id}`).length === 0,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    const suppressed = world.eventsOf('corridor_opposing_suppressed');
    check('the suppression filed for the 163 segment (trail-proved direction)',
      suppressed.some(e => e.payload.segment_id === seg163.id),
      JSON.stringify(suppressed.map(e => e.payload)));
    check('the driver’s own southbound run of the same road served',
      world.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg163sb.id}`),
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    tour.endTour();

    // Control: the same ground travelled NORTH with a live
    // heading serves the northbound segment — the
    // suppression is a direction judgment, not a dead lane.
    resetLocalStorage();
    const north = [...path].reverse();
    const world2 = makeWorld(Tour, {
      candidates: [],
      intros: [],
      library: [
        { name: seg163.displayName, angles: ['corridor'], text: longText },
        { name: seg163sb.displayName, angles: ['corridor'], text: longText },
      ],
    });
    const audio2 = new FakeAudio(world2.clock, okPolicy({ synth: 30_000 }));
    const tour2 = world2.makeTour(audio2);
    tour2.onPosition({ lat: north[0].lat, lng: north[0].lng, speedMps: 20, headingDeg: 30 });
    tour2.start(false);
    for (const p of north) {
      tour2.onPosition({ lat: p.lat, lng: p.lng, speedMps: 20, headingDeg: 30 });
      await world2.clock.advance(3_000);
    }
    await world2.clock.advance(30_000);
    check('control: the aligned northbound run serves its segment',
      world2.eventsOf('story_played').some(e => e.payload.subject === `corridor:${seg163.id}`),
      JSON.stringify(world2.eventsOf('story_played').map(e => e.payload.subject)));
    tour2.endTour();
  }

  suite('DF-8f2 junction preference: a junction row seats ahead of the crossing corridor');
  {
    resetLocalStorage();
    const { seg163, J, path } = junctionCrawl();
    const longText = 'The corridor story rolls on down the freeway. '.repeat(50);
    // Only the CROSSING (opposing) segment is banked: the
    // seat is the row's to win or the crossing's to steal.
    // (The driver's own-road outcome without a junction row
    // is DF-8f1's pin.)
    const world = makeWorld(Tour, {
      candidates: [],
      intros: [],
      library: [
        { name: seg163.displayName, angles: ['corridor'], text: longText },
        // The production lane's shape, verbatim: place_key
        // "i-5 and sr-163 junction" (title-cased name), the
        // ordinary place angle landmark_origin.
        { name: 'I-5 and SR-163 Junction', angles: ['landmark_origin'], lat: J.lat, lng: J.lng, text: 'The junction story, told at the crossing. '.repeat(40) },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ synth: 30_000 }));
    const tour = world.makeTour(audio);
    tour.onPosition({ lat: path[0].lat, lng: path[0].lng, speedMps: 20, headingDeg: null });
    tour.start(false);
    for (const p of path) {
      tour.onPosition({ lat: p.lat, lng: p.lng, speedMps: 20, headingDeg: null });
      await world.clock.advance(3_000);
    }
    await world.clock.advance(90_000);
    const junctionIdx = world.events.findIndex(e => e.type === 'story_played' && e.payload.subject === 'i-5 and sr-163 junction');
    const corridorIdx = world.events.findIndex(e => e.type === 'story_played' && String(e.payload.subject).startsWith('corridor:'));
    check('the junction row served', junctionIdx >= 0,
      JSON.stringify(world.eventsOf('story_played').map(e => e.payload.subject)));
    check('the junction row seated ahead of any corridor segment',
      corridorIdx === -1 || junctionIdx < corridorIdx,
      `junction@${junctionIdx} corridor@${corridorIdx}`);
    check('the SR-163 North telling still never seated',
      world.eventsOf('story_played').filter(e => e.payload.subject === `corridor:${seg163.id}`).length === 0);
    tour.endTour();
  }


  suite('DF-8g register demotion: stronger classes first, one register serve per drive, no cluster');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      // Discovery order puts the register buildings FIRST —
      // the demotion must move them behind the stronger
      // class, cap them at one, and keep the second out.
      candidates: [
        makeCandidate('Dalton Building'),
        makeCandidate('Bancroft Building'),
        makeCandidate('Strong Memorial'),
      ],
      library: [
        { name: 'Dalton Building', angles: ['landmark_origin'] },
        { name: 'Bancroft Building', angles: ['landmark_origin'] },
        { name: 'Strong Memorial', angles: ['landmark_people'] },
      ],
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 30_000 }));
    const { tour } = await healthyOpening(world, audio);
    for (let i = 0; i < 24; i++) {
      tour.onPosition({ lat: UTC.lat + 0.002 * (i % 3), lng: UTC.lng, speedMps: 8, headingDeg: 0 });
      await world.clock.advance(10_000);
    }
    const playedSubjects = world.eventsOf('story_played').map(e => e.payload.subject);
    const strongIdx = playedSubjects.indexOf('strong memorial');
    const daltonIdx = playedSubjects.indexOf('dalton building');
    const bancroftIdx = playedSubjects.indexOf('bancroft building');
    check('the stronger class served, ahead of both register buildings',
      strongIdx >= 0 && (daltonIdx === -1 || strongIdx < daltonIdx) && (bancroftIdx === -1 || strongIdx < bancroftIdx),
      JSON.stringify(playedSubjects));
    check('exactly one register-class serve across the drive (the cap)',
      [daltonIdx, bancroftIdx].filter(i => i >= 0).length === 1,
      JSON.stringify(playedSubjects));
    tour.endTour();
  }

  // ---------------------------------------------------------- DF-9 — the bank heard fix (Dec 8, 2026)
  // Erik's report that evening: an On This Day story repeated
  // across drives. The audit found the bank seat bypassed the
  // heard system at both ends — no cross-day check before
  // seating, no ledger write at settle; its only memory was
  // the in-tour dayBankSpent set (the field instance: Our
  // Lady of Angels Rectory sounded in full on the morning
  // drive, then started again on a later drive the same day).
  // The fix wires the bank into the standing machinery: the
  // seat judges each telling with the angle-level cross-day
  // judge, and a sounded settle files recordHeard in the
  // ordinary form (label topic, verbatim text, the row's
  // ground), so the 45-day decay and the angle-level block
  // price bank hearings like any other. The worlds below
  // stand at Jan 1, whose bank is Wonderland Park (1915,
  // rank 1) + Francis W Parker School (1913, rank 2) — the
  // DF-8e shape.
  const BANK_TEXT = (name, angle) => `The library story of ${name} (${angle}). `.repeat(40);
  const bankWorld = () => {
    resetLocalStorage();
    return makeWorld(Tour, {
      candidates: [],
      fillers: ['San Diego Weather Patterns'],
      library: [
        { name: 'Wonderland Park', angles: ['landmark_origin'] },
        { name: 'Francis W Parker School', angles: ['landmark_origin'] },
      ],
    });
  };
  const bankEvents = (world, from = 0) =>
    world.events.slice(from).filter(e => e.type === 'filler_played' && (e.payload.matched === 'day-bank' || e.payload.matched === 'day-bank-frame'));

  suite('DF-9a the field sequence: a sounded bank telling files heard, and the next tour does not reseat it');
  {
    const world = bankWorld();
    const heardFilings = [];
    world.seams.recordHeard = async (_session, _userKey, topic, text, lat, lng) => {
      heardFilings.push({ topic, text, lat, lng });
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    await world.clock.advance(90_000); // silence: the bank fires
    const tour1Bank = bankEvents(world).filter(e => e.payload.matched === 'day-bank');
    check('tour 1: the bank telling sounded (Wonderland Park, the day’s rank 1, first)',
      tour1Bank.length >= 1 && tour1Bank[0].payload.title === 'Wonderland Park',
      JSON.stringify(bankEvents(world).map(e => e.payload)));
    const filing = heardFilings.find(f => f.topic === 'Wonderland Park');
    check('tour 1: the sounded settle filed recordHeard under the telling’s own identity (label, verbatim text, the row’s ground)',
      Boolean(filing) &&
        filing.text === BANK_TEXT('Wonderland Park', 'landmark_origin') &&
        filing.lat === 32.853 && filing.lng === -117.18,
      JSON.stringify(heardFilings.map(f => f.topic)));
    check('tour 1: the bank’s filler_played carries its telemetry identity (subject + angle)',
      tour1Bank.length >= 1 && tour1Bank[0].payload.subject === 'wonderland park' && tour1Bank[0].payload.angle === 'landmark_origin',
      JSON.stringify(tour1Bank.map(e => e.payload)));
    tour.endTour();

    // The later drive the same day (the field shape): the
    // ledger now holds this morning's bank hearing, dated
    // today — the absolute same-day exclusion the standing
    // rules carry.
    const before = world.events.length;
    world.seams.fetchHeardTellings = async () => [
      { topic: 'Wonderland Park', storyText: BANK_TEXT('Wonderland Park', 'landmark_origin'), toldAt: world.clock.now() },
    ];
    const audio2 = new FakeAudio(world.clock, okPolicy());
    const { tour: tour2 } = await healthyOpening(world, audio2);
    await world.clock.advance(90_000);
    check('tour 2 (same day): the bank does NOT reseat the telling it sounded that morning',
      bankEvents(world, before).filter(e => e.payload.matched === 'day-bank' && e.payload.title === 'Wonderland Park').length === 0,
      JSON.stringify(bankEvents(world, before).map(e => e.payload)));
    tour2.endTour();
  }

  suite('DF-9b a heard first entry yields the day’s second entry');
  {
    const world = bankWorld();
    world.seams.fetchHeardTellings = async () => [
      { topic: 'Wonderland Park', storyText: BANK_TEXT('Wonderland Park', 'landmark_origin'), toldAt: null },
    ];
    const synthTexts = [];
    world.synthBehavior = async text => {
      synthTexts.push(text);
      return new Blob([`speech:${text.length}`]);
    };
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    await world.clock.advance(90_000);
    const bank = bankEvents(world).filter(e => e.payload.matched === 'day-bank');
    check('the day’s second entry sounded in the first entry’s place (Francis W Parker School)',
      bank.length === 1 && bank[0].payload.title === 'Francis W Parker School',
      JSON.stringify(bankEvents(world).map(e => e.payload)));
    check('the heard first entry never sounded',
      !bankEvents(world).some(e => e.payload.title === 'Wonderland Park'),
      JSON.stringify(bankEvents(world).map(e => e.payload)));
    check('no frame composed for the heard entry — the frame is built only for the entry that seats',
      !synthTexts.some(t => t.includes('Wonderland Park')),
      JSON.stringify(synthTexts));
    tour.endTour();
  }

  suite('DF-9c every bank entry heard: the seat passes and the generic tiers serve');
  {
    const world = bankWorld();
    world.seams.fetchHeardTellings = async () => [
      { topic: 'Wonderland Park', storyText: BANK_TEXT('Wonderland Park', 'landmark_origin'), toldAt: null },
      { topic: 'Francis W Parker School', storyText: BANK_TEXT('Francis W Parker School', 'landmark_origin'), toldAt: null },
    ];
    const audio = new FakeAudio(world.clock, okPolicy());
    const { tour } = await healthyOpening(world, audio);
    await world.clock.advance(150_000);
    check('no bank telling sounded and no bank frame sounded',
      bankEvents(world).length === 0,
      JSON.stringify(bankEvents(world).map(e => e.payload)));
    check('the generic filler tiers served in the bank’s place (the bank displaced nothing)',
      world.eventsOf('filler_played').some(e => e.payload.matched !== 'day-bank' && e.payload.matched !== 'day-bank-frame' && e.payload.matched !== 'hosted'),
      JSON.stringify(world.eventsOf('filler_played').map(e => e.payload)));
    tour.endTour();
  }

  suite('DF-9d the decay window prices bank hearings like any other');
  {
    const DAY_MS = 24 * 3600_000;
    const runBankDecayWorld = async ageDays => {
      const world = bankWorld();
      world.seams.fetchHeardTellings = async () => [
        {
          topic: 'Wonderland Park',
          storyText: BANK_TEXT('Wonderland Park', 'landmark_origin'),
          toldAt: world.clock.now() - ageDays * DAY_MS,
        },
      ];
      const audio = new FakeAudio(world.clock, okPolicy());
      const { tour } = await healthyOpening(world, audio);
      await world.clock.advance(90_000);
      const seated = bankEvents(world).some(e => e.payload.matched === 'day-bank' && e.payload.title === 'Wonderland Park');
      tour.endTour();
      return seated;
    };
    check('a bank hearing 46 days old excludes nothing — the telling seats again',
      (await runBankDecayWorld(46)) === true);
    check('a bank hearing 44 days old still blocks — the telling does not seat',
      (await runBankDecayWorld(44)) === false);
  }

  // ---------------------------------------------------------- DF-10 — Dec 10, 2026 evening drive fixes
  // Erik's rulings from that night's diagnostic: (a) the On
  // This Day frame contextualizes FIRST — "On this day in
  // {year} — the story of {place}." — naming its subjects
  // before the telling (the field frame was the bare label
  // "Their divorce was finalised on December 10, 1927.");
  // (b) a filler seat caps at ~180 sounded seconds (the
  // field bank telling sounded 352 s, four-fifths of the
  // drive); (c) a city-grain opening resolution re-resolves
  // as fixes sharpen, then the shelf's intro pins answer —
  // the UC apartment opening resolved to "San Diego" and
  // only the micro-hello fired.

  suite('DF-10a the frame names the beat and the subjects first');
  {
    const dec10 = dayBankOn(12, 10);
    check('the Dec 10 bank is the field entry (Earl Spencer and Wallis, sole entry)',
      dec10.length === 1 && dec10[0].id === 'earl spencer and wallis|landmark_people',
      JSON.stringify(dec10.map(e => e.id)));
    check('the field frame now opens with the beat and the names, label following on its antecedent',
      onThisDay.dayBankFrameText(dec10[0].date, 'Earl Spencer and Wallis') ===
        'On this day in 1927 — the story of Earl Spencer and Wallis. Their divorce was finalised on December 10, 1927.',
      onThisDay.dayBankFrameText(dec10[0].date, 'Earl Spencer and Wallis'));
    const jan4 = dayBankOn(1, 4)[0];
    check('a pronoun-led label ("He died…") stands on the named lead, never alone',
      onThisDay.dayBankFrameText(jan4.date, 'Richard Alf').startsWith(
        'On this day in 2012 — the story of Richard Alf. He died'),
      onThisDay.dayBankFrameText(jan4.date, 'Richard Alf'));
    let swept = 0;
    let malformed = 0;
    for (const entries of Object.values(DAY_BANK)) {
      for (const e of entries) {
        swept += 1;
        const frame = onThisDay.dayBankFrameText(e.date, 'The Place');
        if (!frame.startsWith('On this day') || !frame.includes(' — the story of The Place.')) {
          malformed += 1;
        }
      }
    }
    check('every bank entry in the registry frames in the named form (whole-bank sweep)',
      swept === 464 && malformed === 0, `swept=${swept} malformed=${malformed}`);
  }

  suite('DF-10b the filler cap: ~180 sounded seconds, seat passes rather than seating long');
  {
    check('the cap stands at Erik’s three minutes', FILLER_CAP_S === 180);
    check('the field telling (5,842 chars) measures far over the cap',
      fillerSoundedSec('x'.repeat(5842)) > 300, String(fillerSoundedSec('x'.repeat(5842))));
    check('the measure is sounded seconds at the shelf voice’s rate (2,970 chars = 180 s)',
      Math.abs(fillerSoundedSec('x'.repeat(2970)) - 180) < 0.01);
    const LONG_TEXT = 'A very long telling that runs and runs past three minutes of road. '.repeat(60); // ≈4,080 chars ≈247 s sounded
    const capWorld = (wonderlandText, parkerText, extra = {}) => {
      resetLocalStorage();
      return makeWorld(Tour, {
        candidates: [],
        fillers: ['San Diego Weather Patterns'],
        library: [
          { name: 'Wonderland Park', angles: ['landmark_origin'], text: wonderlandText },
          { name: 'Francis W Parker School', angles: ['landmark_origin'], text: parkerText },
        ],
        ...extra,
      });
    };
    // Rank 1 over the cap → the day's second entry seats.
    {
      const world = capWorld(LONG_TEXT, undefined);
      const audio = new FakeAudio(world.clock, okPolicy());
      const { tour } = await healthyOpening(world, audio);
      await world.clock.advance(90_000);
      const bank = bankEvents(world).filter(e => e.payload.matched === 'day-bank');
      check('an over-cap first bank entry yields to the day’s second entry',
        bank.length === 1 && bank[0].payload.title === 'Francis W Parker School',
        JSON.stringify(bankEvents(world).map(e => e.payload)));
      tour.endTour();
    }
    // Both bank entries over the cap → the seat passes to
    // the generic tiers; an over-cap hosted segment is
    // refused the same way and the legacy pair serves.
    {
      const world = capWorld(LONG_TEXT, LONG_TEXT, {
        hostedFillers: [{ title: 'Endless Hosted Segment', text: LONG_TEXT }],
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const { tour } = await healthyOpening(world, audio);
      await world.clock.advance(150_000);
      check('both bank entries over the cap: no bank telling seats',
        bankEvents(world).length === 0,
        JSON.stringify(bankEvents(world).map(e => e.payload)));
      check('an over-cap hosted segment does not seat either',
        !world.eventsOf('filler_played').some(e => e.payload.matched === 'hosted'),
        JSON.stringify(world.eventsOf('filler_played').map(e => e.payload)));
      check('the legacy pair serves in their place (the seat passed, silence did not win)',
        world.eventsOf('filler_played').some(e => e.payload.title === 'San Diego Weather Patterns'),
        JSON.stringify(world.eventsOf('filler_played').map(e => e.payload)));
      tour.endTour();
    }
    // Legacy over the cap, nothing else fittable: the seat
    // passes and the lane stays armed — no long filler.
    {
      const world = capWorld(LONG_TEXT, LONG_TEXT, {
        fillers: [{ title: 'Endless Legacy Filler', text: LONG_TEXT }],
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const { tour } = await healthyOpening(world, audio);
      await world.clock.advance(150_000);
      check('an over-cap legacy filler does not seat (no filler sounds at all)',
        world.eventsOf('filler_played').length === 0,
        JSON.stringify(world.eventsOf('filler_played').map(e => e.payload)));
      tour.endTour();
    }
  }

  suite('DF-10c opening resolution: city grain re-resolves, then the shelf pins answer');
  {
    // The geometry, pure: real pins (UC / Clairemont / Bay Ho).
    const pin = (name, lat, lng) => ({
      place_key: name.toLowerCase(), place_name: name, angle: 'neighborhood_intro', lat, lng,
    });
    const pins = [
      pin('University City', 32.855, -117.215),
      pin('Clairemont', 32.835, -117.205),
      pin('Bay Ho', 32.8236, -117.214),
    ];
    check('standing at the UC pin resolves University City',
      shelfNeighborhoodNear(pins, 32.855, -117.215) === 'University City');
    check('the suburb-less Genesee point (32.845,-117.200) is ambiguous ground — no guess',
      shelfNeighborhoodNear(pins, 32.845, -117.200) === null,
      String(shelfNeighborhoodNear(pins, 32.845, -117.200)));
    check('far from every intro pin resolves nothing',
      shelfNeighborhoodNear(pins, 32.72, -117.16) === null);
    // Parent fallback (Dec 31, 2026): Costa Verde ground
    // (~32.865,-117.218) has no shelf rows; University City
    // is the parent intro within the wider radius.
    check('parent fallback: Costa Verde ground resolves University City',
      parentShelfNeighborhoodNear(pins, 32.865, -117.218, 'Costa Verde')?.name === 'University City',
      JSON.stringify(parentShelfNeighborhoodNear(pins, 32.865, -117.218, 'Costa Verde')));
    check('parent fallback: far ground resolves nothing',
      parentShelfNeighborhoodNear(pins, 32.72, -117.16, 'Nowhere') === null);
    check('parent fallback: excluded name never serves itself',
      parentShelfNeighborhoodNear(pins, 32.855, -117.215, 'University City')?.name !== 'University City');

    const liveWelcomeDown = prompt => {
      if (prompt.includes('NEIGHBORHOOD WELCOME')) throw new Error('live welcome down');
      return 'A generated story about the road ahead, told with care and local color. '.repeat(3);
    };
    const welcomeSounded = (world, subject) =>
      world.eventsOf('story_playback').some(e => e.payload.subject === subject && e.payload.sounded === true);

    // Re-resolution: first fix city-grain, retry lands UC.
    {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [],
        intros: ['University City'],
        areaSequence: [
          { neighborhood: null, city: 'San Diego' },
          { neighborhood: 'University City', city: 'San Diego' },
        ],
        genStoryBehavior: liveWelcomeDown,
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC, 8);
      for (let i = 0; i < 30 && !welcomeSounded(world, 'welcome:university city'); i++) {
        await world.clock.advance(3_000);
      }
      check('a city-grain first fix re-resolves — the UC welcome sounds, not the city hello',
        welcomeSounded(world, 'welcome:university city'),
        JSON.stringify(world.eventsOf('story_playback').map(e => e.payload)));
      check('no micro-hello fired for the city name',
        !world.eventsOf('welcome_floor_served').some(e => e.payload.subject === 'welcome:san diego'),
        JSON.stringify(world.eventsOf('welcome_floor_served').map(e => e.payload)));
      tour.endTour();
    }

    // Shelf fallback: geocoder stays city-grain, the UC
    // intro pin stands at the start — the shelf names it.
    {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [],
        intros: ['University City'],
        area: { neighborhood: null, city: 'San Diego' },
        library: [
          { name: 'University City', angles: ['neighborhood_intro'], lat: UTC.lat, lng: UTC.lng },
        ],
        genStoryBehavior: liveWelcomeDown,
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC, 8);
      for (let i = 0; i < 40 && !welcomeSounded(world, 'welcome:university city'); i++) {
        await world.clock.advance(3_000);
      }
      check('geocoder silent at neighbourhood grain: the shelf pin names UC and its welcome sounds',
        welcomeSounded(world, 'welcome:university city'),
        JSON.stringify(world.eventsOf('story_playback').map(e => e.payload)));
      tour.endTour();
    }

    // Control: city grain, no shelf pin near — the honest
    // city hello still stands (the Dec 8 floor, unchanged).
    {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [],
        area: { neighborhood: null, city: 'San Diego' },
        genStoryBehavior: liveWelcomeDown,
      });
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC, 8);
      for (let i = 0; i < 40 && !welcomeSounded(world, 'welcome:san diego'); i++) {
        await world.clock.advance(3_000);
      }
      check('control: ambiguous/silent ground keeps the city micro-hello',
        welcomeSounded(world, 'welcome:san diego') &&
          world.eventsOf('welcome_floor_served').some(
            e => e.payload.subject === 'welcome:san diego' && e.payload.form === 'hello',
          ),
        JSON.stringify(world.eventsOf('welcome_floor_served').map(e => e.payload)));
      tour.endTour();
    }

  // ---------------------------------------------------------- RP — rider presets W0+W1 (Dec 13, 2026)
  suite('RP-1 rider preset store: built-ins, cap, delete floor, forbidden keys, no ages (◆2)');
  {
    const mem = () => {
      let raw = null;
      return { load: () => raw, save: v => { raw = v; }, clear: () => { raw = null; } };
    };
    const store = mem();
    const state = riderPresets.loadRiderPresets(store);
    check('built-ins ship: Just me / Family / Showing friends / Kids in back, Just me default',
      state.presets.length === 4 && state.defaultPresetId === 'just-me' &&
      riderPresets.defaultRiderPreset(state).label === 'Just me',
      JSON.stringify(state.presets.map(p => p.id)));
    check('chip drives audience (◆1): kids/family → family, solo/guests → standard, never unfiltered',
      riderPresets.audienceForOccupants('kids') === 'family' &&
      riderPresets.audienceForOccupants('family') === 'family' &&
      riderPresets.audienceForOccupants('solo') === 'standard' &&
      riderPresets.audienceForOccupants('guests') === 'standard' &&
      state.presets.every(p => p.audience !== 'unfiltered'));
    check('a stored unfiltered audience normalizes back to the derived fence',
      riderPresets.sanitizeRiderPreset({ ...state.presets[0], audience: 'unfiltered' }).audience === 'standard');
    check('a preset carrying an age key is rejected whole (◆2, Nov 12 guard)',
      riderPresets.sanitizeRiderPreset({ ...state.presets[3], kidsAge: 7 }) === null &&
      riderPresets.sanitizeRiderPreset({ ...state.presets[3], age: 7 }) === null);
    check('interests filter to the canonical topic vocabulary',
      JSON.stringify(riderPresets.sanitizeRiderPreset({
        ...state.presets[0], interests: ['Sport', 'trolley,ucsd', 'Nope'],
      }).interests) === JSON.stringify(['Sport']));
    let st = state;
    for (let i = 0; i < 4; i++) {
      st = riderPresets.upsertRiderPreset(
        { ...state.presets[0], id: `custom-${i}`, label: `Custom ${i}` }, store);
    }
    check('the cap holds at 6 presets', st.presets.length === riderPresets.RIDER_PRESET_CAP,
      String(st.presets.length));
    st = riderPresets.setDefaultRiderPreset('kids-in-back', store);
    check('default preset persists', riderPresets.loadRiderPresets(store).defaultPresetId === 'kids-in-back');
    for (const p of [...st.presets]) st = riderPresets.deleteRiderPreset(p.id, store);
    check('the last remaining preset cannot be deleted', st.presets.length === 1);
    riderPresets.wipeRiderPresets(store);
    check('wipe returns to built-ins', riderPresets.loadRiderPresets(store).presets.length === 4);
  }

  suite('RP-2 interest merge + parity: preset shadows inferred, empty preset is exact parity');
  {
    const kids = { ...riderPresets.BUILTIN_RIDER_PRESETS[3], interests: ['Sport'] };
    const merged = riderPresets.mergePresetTopics(
      [{ topic: 'Sport', weight: 0.4 }, { topic: 'Film', weight: 0.9 }], kids);
    check('preset interest enters at declared strength and shadows the inferred twin',
      merged.find(t => t.topic === 'Sport').weight === 1 &&
      merged.filter(t => t.topic === 'Sport').length === 1 &&
      merged.find(t => t.topic === 'Film').weight === 0.9,
      JSON.stringify(merged));
    const base = [{ topic: 'Film', weight: 0.9 }];
    check('empty-interest preset merges to the input unchanged (parity)',
      JSON.stringify(riderPresets.mergePresetTopics(base, riderPresets.BUILTIN_RIDER_PRESETS[0])) ===
        JSON.stringify(base));
    check('no preset merges to the input unchanged (parity)',
      JSON.stringify(riderPresets.mergePresetTopics(base, null)) === JSON.stringify(base));
  }

  suite('RP-3 inference under guest/kids presets: reduced weight with provenance (◆5)');
  {
    check('solo learns at full weight, no suffix',
      riderPresets.inferenceScaleFor(riderPresets.BUILTIN_RIDER_PRESETS[0]).scale === 1);
    const kidsScale = riderPresets.inferenceScaleFor(riderPresets.BUILTIN_RIDER_PRESETS[3]);
    check('kids drive learns reduced, provenance-marked',
      kidsScale.scale === riderPresets.RIDER_INFERENCE_REDUCED_SCALE &&
      kidsScale.provenanceSuffix === '-rider-kids');
    let raw = null;
    const pstore = { read: () => raw, write: v => { raw = v; }, clear: () => { raw = null; } };
    profile.observeStoryOutcome(
      { topics: ['Sport'], completed: true, soundedMs: 60000,
        weightScale: kidsScale.scale, provenanceSuffix: kidsScale.provenanceSuffix },
      pstore, 1000);
    const written = JSON.parse(raw).inferredTopics.Sport;
    check('a kids-drive completion writes 0.25 × scale with rider provenance',
      written && Math.abs(written.confidence - 0.25 * kidsScale.scale) < 1e-9 &&
      written.provenance.includes('-rider-kids'),
      JSON.stringify(written));
  }

  suite('RP-4 familiarity + length in the composer; why-lines never claim a false match');
  {
    const SITE = { lat: 32.7106, lng: -117.160751 };
    const unit = (id, placeKey, placeName, topics, over = {}) => ({
      id, placeKey, placeName, angle: 'landmark_origin', lat: SITE.lat, lng: SITE.lng,
      durationSec: 150, topics, tone: 'warm', toneSecondary: null,
      audioPath: `library/${placeKey}/landmark_origin.wav`, storyText: 'x'.repeat(400), ...over,
    });
    const path = [{ lat: 32.7050, lng: SITE.lng }, { lat: 32.7160, lng: SITE.lng }];
    const dest = { lat: 32.7160, lng: SITE.lng };
    const input = { destinationText: 'North End', arrivalTimeMs: null, tone: null, topics: [], audience: 'standard' };
    const seat = (opts, units) =>
      composeRoutePlan(units, path, dest, 'North End', input, {
        nowMs: 0, heardKeys: new Set(), budgetSecOverride: 170, driveSec: null, ...opts,
      }).items.filter(i => i.kind === 'story').map(i => i.id);
    const house = () => unit('alpha house|landmark_origin', 'alpha house', 'Alpha House', ['Architecture']);
    const landmark = () => unit('mango museum|landmark_origin', 'mango museum', 'Mango Museum', ['Sport']);
    check('visitor familiarity seats the name-recognition landmark over the house',
      JSON.stringify(seat({ riderFamiliarity: 'visitor' }, [house(), landmark()])) ===
        JSON.stringify(['mango museum|landmark_origin']),
      JSON.stringify(seat({ riderFamiliarity: 'visitor' }, [house(), landmark()])));
    const memorial = () => unit('alpha memorial|landmark_origin', 'alpha memorial', 'Alpha Memorial', ['Film'], { memorial: true });
    const plain = () => unit('mango museum|landmark_origin', 'mango museum', 'Mango Museum', ['trolley']);
    check('memorial ground is never boosted by the visitor term',
      JSON.stringify(seat({ riderFamiliarity: 'visitor' }, [memorial(), plain()])) ===
        JSON.stringify(['mango museum|landmark_origin']),
      JSON.stringify(seat({ riderFamiliarity: 'visitor' }, [memorial(), plain()])));
    // Length appetite: short takes the twin, deep keeps full.
    const base = () => unit('mango museum|landmark_origin', 'mango museum', 'Mango Museum', ['Sport']);
    const twin = () => unit('mango museum|landmark_origin (short cut)', 'mango museum', 'Mango Museum', ['Sport'],
      { angle: 'landmark_origin (short cut)', durationSec: 60 });
    const farPath = [{ lat: 32.7050, lng: SITE.lng }, { lat: 32.7360, lng: SITE.lng }];
    const farDest = { lat: 32.7360, lng: SITE.lng };
    const planItems = opts => composeRoutePlan([base(), twin()], farPath, farDest, 'North End', input, {
      nowMs: 0, heardKeys: new Set(), budgetSecOverride: 400, driveSec: null, ...opts,
    }).items.filter(i => i.kind === 'story');
    check("length 'short' serves the short cut at a non-keystone seat",
      planItems({ riderLength: 'short' }).some(i => i.shortCut === true),
      JSON.stringify(planItems({ riderLength: 'short' }).map(i => [i.id, i.shortCut])));
    check("length 'deep' keeps the full telling",
      planItems({ riderLength: 'deep' }).every(i => i.shortCut !== true));
    // Why-lines honesty on a fabricated final plan.
    const plan = {
      destinationName: 'North End', driveSec: 600, budgetSec: 600, thread: null, threadCarried: null,
      items: [
        { kind: 'story', unit: unit('a|landmark_origin', 'a', 'Alpha Museum', ['Film']) },
        { kind: 'story', unit: unit('b|landmark_origin', 'b', 'Mango Museum', ['Sport']) },
        { kind: 'story', unit: unit('c|landmark_origin', 'c', 'Memorial Arch', ['Film'], { memorial: true }) },
      ],
    };
    const card = routeManifest.buildManifest(plan, new Set(), {
      originName: 'Here',
      rider: { label: 'Kids in back', interests: ['Sport'], familiarity: 'visitor' },
    });
    check('manifest carries the rider line and only honest why-lines',
      card.riderLine === 'For: Kids in back' &&
      card.whyLines.length === 2 &&
      card.whyLines[0].storyName === 'Alpha Museum' &&
      card.whyLines[1].why.includes('Sport') &&
      !card.whyLines.some(w => w.storyName === 'Memorial Arch'),
      JSON.stringify(card.whyLines));
    const bare = routeManifest.buildManifest(plan, new Set(), { originName: 'Here' });
    check('no rider: no rider line, no why-lines (parity card)',
      bare.riderLine === null && bare.whyLines.length === 0);
    check('ack line: kids named once, solo silent (◆7)',
      riderPresets.riderAckLine(riderPresets.BUILTIN_RIDER_PRESETS[3]).includes('kids in back') &&
      riderPresets.riderAckLine(riderPresets.BUILTIN_RIDER_PRESETS[0]) === null);
    check('telemetry class is occupants only (◆6)',
      riderPresets.riderPresetClass(riderPresets.BUILTIN_RIDER_PRESETS[3]) === 'kids' &&
      riderPresets.riderPresetClass(null) === 'none');
  }

  }

  // ---------------------------------------------------------- KS — kid surfaces (Dec 14, 2026)
  suite('KS-1 kid pool gate, caps, heard rules, preset-blind plan');
  {
    const path = Array.from({ length: 11 }, (_, i) => ({ lat: 32.70 + i * 0.01, lng: -117.16 }));
    const dest = { lat: 32.80, lng: -117.16 };
    const story = (id, lat, over = {}) => ({
      id, placeKey: id.split('|')[0], placeName: id.split('|')[0], angle: 'landmark_origin',
      lat, lng: -117.16, durationSec: 120, topics: ['History'], tone: 'warm', toneSecondary: null,
      audioPath: `library/${id.split('|')[0]}/landmark_origin.wav`,
      storyText: 'A bright local story with a memorable first sentence. More follows here.', ...over,
    });
    const stories = () => [story('alpha|landmark_origin', 32.705), story('bravo|landmark_origin', 32.755), story('delta|landmark_origin', 32.785), story('charlie|landmark_origin', 32.795)];
    const kid = (key, angle) => ({
      id: `${key}|${angle}`, placeKey: key, placeName: key, angle, lat: 32.7157, lng: -117.1611,
      durationSec: 70, topics: [], tone: 'warm', toneSecondary: null,
      audioPath: `library/${key}/${angle}.wav`, storyText: 'Back seat explorers, here is a game.',
    });
    const kidUnits = () => [
      kid('kids-spot-residential-a', 'kids_spot_residential'),
      kid('kids-riddle-a', 'kids_riddle'),
      kid('kids-counting-residential-a', 'kids_counting_residential'),
      kid('kids-wonder-a', 'kids_wonder'),
      kid('kids-spot-freeway-a', 'kids_spot_freeway'),
    ];
    const compose = (audience, occupants, over = {}) => composeRoutePlan(stories(), path, dest, 'Zoo', {
      destinationText: 'Zoo', arrivalTimeMs: null, tone: null, topics: [], audience,
    }, {
      nowMs: Date.UTC(2026, 11, 14, 18), heardKeys: new Set(), budgetSecOverride: 1800, driveSec: 1800,
      riderOccupants: occupants, kidUnits: kidUnits(), kidContexts: ['residential'], ...over,
    });
    const kidsPlan = compose('family', 'kids');
    check('Kids+Family seats kid pool, context-matched and capped at 3 on a 30-minute budget',
      kidsPlan.kidPoolUnitIds.length === 3 &&
      kidsPlan.kidPoolUnitIds.includes('kids-spot-residential-a|kids_spot_residential') &&
      !kidsPlan.kidPoolUnitIds.some(id => id.includes('freeway')),
      JSON.stringify(kidsPlan.kidPoolUnitIds));
    check('kid pool items are windowless filler, never story/coverage promises',
      kidsPlan.items.filter(i => i.kidPool).every(i => i.kind === 'filler' && i.releaseProgress === undefined) &&
      !kidsPlan.items.some(i => i.kind === 'bridge' && (i.prevUnitId?.startsWith('kids-') || i.nextUnitId?.startsWith('kids-'))));
    check('kid preview speaks to explorers and retained plan context is preset-blind',
      /explorers|adventure|treasure/i.test(kidsPlan.items.find(i => i.kind === 'preview')?.text ?? '') &&
      kidsPlan.previewContext?.kidsInCar === undefined &&
      !JSON.stringify(kidsPlan).includes('"riderOccupants"'),
      kidsPlan.items.find(i => i.kind === 'preview')?.text ?? '');
    check('kids occupants with Standard override get no kid pool/tissue',
      compose('standard', 'kids').kidPoolUnitIds.length === 0);
    check('Family occupants do not trigger kid pool',
      compose('family', 'family').kidPoolUnitIds.length === 0);
    const heardPlan = compose('family', 'kids', {
      kidRecentIds: new Set(['kids-spot-residential-a|kids_spot_residential']),
      kidDeadIds: new Set(['kids-riddle-a|kids_riddle', 'kids-wonder-a|kids_wonder']),
    });
    check('recent game and dead riddle/wonder do not seat; counting replay remains available',
      heardPlan.kidPoolUnitIds.length === 1 &&
      heardPlan.kidPoolUnitIds[0] === 'kids-counting-residential-a|kids_counting_residential',
      JSON.stringify(heardPlan.kidPoolUnitIds));
    const calmPlan = compose('family', 'kids', { kidUnits: [kid('kids-calm-a', 'kids_calm')], budgetSecOverride: 2400, driveSec: 2400 });
    const calmItem = calmPlan.items.find(i => i.kidKind === 'calm');
    check('calm-down seats only late on a parent-length drive',
      !!calmItem && (calmItem.anchorProgress ?? 0) >= 0.55,
      JSON.stringify(calmPlan.kidPoolUnitIds));
    check('kid angle taxonomy is closed and kind/context parse cleanly',
      routeMode.KID_POOL_ANGLES.size === 12 &&
      routeMode.kidPoolKindOf('kids_spot_coast') === 'spot' &&
      routeMode.kidContextOf('kids_counting_city') === 'city' &&
      routeMode.kidPoolKindOf('landmark_kids') === null);
  }

  suite('KS-2 kid stop filter and generated-kid marker');
  {
    const ok = currentEvents.kidStopCandidateOk;
    check('kid stop filter allows park/beach/playground/ice-cream/museum/aquarium',
      ok({ name: 'Mission Bay Park', types: ['park'] }) &&
      ok({ name: 'La Jolla Shores', types: ['beach'] }) &&
      ok({ name: 'Fleet Science Center', types: ['museum'] }) &&
      ok({ name: 'Birch Aquarium', types: ['aquarium'] }) &&
      ok({ name: 'Scoops', types: ['ice_cream_shop'] }));
    check('kid stop filter refuses alcohol-primary and alcohol-adjacent names',
      !ok({ name: 'Harbor Bar', types: ['bar'] }) &&
      !ok({ name: 'Harbor Brewing', types: ['restaurant'] }) &&
      !ok({ name: 'Wine Room', types: ['cafe'] }));
    check('kid stop filter refuses untyped feed candidates',
      !ok({ name: 'Mystery Event', types: [] }));
    check('kid gap marker reads Family-clean and generated-kid',
      routeMode.generatedKidForAudioPath('library/x/landmark_origin-ab-route-gap-kid-v1.wav') === true &&
      routeMode.generatedRatingForAudioPath('library/x/landmark_origin-ab-route-gap-kid-v1.wav') === 'family' &&
      routeMode.generatedKidForAudioPath('library/x/landmark_origin-ab-route-gap-fam-v1.wav') === false);
  }

  // ---------------------------------------------------------- DF-13 — Dec 13, 2026 Point Loma fixes
  // Erik approved all four diagnostic fixes + saved routes:
  // (a) episode pointer forgets only on definitive 404/410;
  // (b) welcome resilience — leaked-key classification, key
  // walk, micro-hello clip floor, opening welcome boundary
  // law; (c) house discipline + portal payload strength;
  // (d) imagability screen; (e) saved destinations.

  suite('DF-13a episode pointer: only a definitive gone retires it');
  {
    const c = routeEpisode.classifyEpisodeFetchFailure;
    check('404 is definitive', c({ kind: 'http', status: 404 }) === 'definitive');
    check('410 (expired) is definitive', c({ kind: 'http', status: 410 }) === 'definitive');
    check('500 keeps the pointer', c({ kind: 'http', status: 500 }) === 'transient');
    check('429 keeps the pointer', c({ kind: 'http', status: 429 }) === 'transient');
    check('401 keeps the pointer', c({ kind: 'http', status: 401 }) === 'transient');
    check('timeout keeps the pointer', c({ kind: 'timeout' }) === 'transient');
    check('network keeps the pointer', c({ kind: 'network' }) === 'transient');
    check('bad_json keeps the pointer', c({ kind: 'bad_json' }) === 'transient');
    check('unconfigured keeps the pointer', c({ kind: 'unconfigured' }) === 'transient');
  }

  suite('DF-13b welcome resilience: leaked key named, key walk, clip floor, boundary law');
  {
    check('the Dec 13 field body classifies as key_leaked',
      gemini.classifyGeminiHttpError(403, 'Your API key was reported as leaked. Please use another API key.') === 'key_leaked');
    check('service-blocked classifies as key_service_blocked',
      gemini.classifyGeminiHttpError(403, 'API_KEY_SERVICE_BLOCKED ACCESS_DENIED generativelanguage.googleapis.com') === 'key_service_blocked');
    check('quota is not a key-class error (no key walk on quota)',
      gemini.classifyGeminiHttpError(429, 'RESOURCE_EXHAUSTED quota') === 'quota' &&
      !gemini.isKeyClassError('quota'));
    check('leaked is a key-class error (walk advances)',
      gemini.isKeyClassError('key_leaked') && gemini.isKeyClassError('key_service_blocked'));
    const plan = gemini.planKeyAttempts(3, new Map([[0, 10_000]]), 0, 5_000);
    check('resting dead key is skipped, others attempted in order',
      JSON.stringify(plan) === JSON.stringify([1, 2]), JSON.stringify(plan));
    const plan2 = gemini.planKeyAttempts(3, new Map([[0, 1_000]]), 2, 5_000);
    check('preferred known-good key leads once rests expire',
      JSON.stringify(plan2) === JSON.stringify([2, 0, 1]), JSON.stringify(plan2));
    check('micro-hello takes the clip rung when synthesis is dead',
      microHello.microHelloVoice({ cachedSynthesisOnDevice: false, synthesisLaneDead: true }) === 'clip');
    check('cached synthesis outranks the clip (it names the place)',
      microHello.microHelloVoice({ cachedSynthesisOnDevice: true, synthesisLaneDead: true }) === 'cached-synth');
    check('live synth while the lane stands',
      microHello.microHelloVoice({ cachedSynthesisOnDevice: false, synthesisLaneDead: false }) === 'synth');
    // Dec 13 geometry: fitted Midway greet, 1,756 m centroid,
    // ~1,200 m footprint, boundary ~556 m — sounds.
    check('Dec 13 opening welcome geometry sounds (boundary law)',
      microHello.shelfWelcomeStale({
        isOpeningWelcome: true, isEntryVariant: false, crossingInProgress: false,
        distM: 1756, footprintRadiusM: 1200, reachM: 1500, cappedReachM: 1500,
      }) === false);
    // Dec 8 geometry: held behind corridor, 7,605 m out — rescue.
    check('Dec 8 held-welcome geometry still stale-drops into the rescue',
      microHello.shelfWelcomeStale({
        isOpeningWelcome: true, isEntryVariant: false, crossingInProgress: false,
        distM: 7605, footprintRadiusM: 1200, reachM: 1500, cappedReachM: 1500,
      }) === true);
    check('mid-tour exited law unchanged (centroid vs capped reach)',
      microHello.shelfWelcomeStale({
        isOpeningWelcome: false, isEntryVariant: false, crossingInProgress: false,
        distM: 1756, footprintRadiusM: 1200, reachM: 1500, cappedReachM: 1500,
      }) === true);
  }

  suite('DF-13c imagability + portal strength: the Dec 13 houses do not seat as they did');
  {
    const house = (placeName, topics = []) => ({
      placeName, angle: 'landmark_origin', topics,
      shelfAngles: ['landmark_origin'], registryDesignated: true,
    });
    const five = [
      house('Ada and Paul Hunt House'),
      house('Colonel Howard Tatum/Richard Requa House'),
      house('Alice Clark House', ['Navy Century']),
      house('Edward and Mabel Rohde House'),
      house('Edward and Iris Bascomb/Sim Bruce Richards House'),
    ];
    for (const h of five) {
      check(`${h.placeName}: needs portal while driving`,
        imagability.needsPortalWhileDriving(h) === true,
        JSON.stringify(imagability.recognitionScore(h)));
      check(`${h.placeName}: passes walking (eyes can see it)`,
        imagability.imagabilityVerdict(h, 'walking').imaginable === true);
    }
    const famos = { placeName: 'Famosa Slough', angle: 'landmark_place', topics: [], shelfAngles: ['landmark_place'] };
    check('Ada→Famosa Slough no longer licenses (payload by distance, not strength)',
      imagability.isPortalStrengthPayload(famos, 'neighborhood') === false,
      JSON.stringify(imagability.portalPayloadStrength(famos, 'neighborhood')));
    const liberty = {
      placeName: 'Liberty Station', angle: 'landmark_place',
      topics: ['Navy Century', 'World War II'], shelfAngles: ['landmark_origin', 'landmark_people', 'landmark_place'],
    };
    check('Alice→Liberty Station licenses (strong payload)',
      imagability.isPortalStrengthPayload(liberty, 'neighborhood') === true,
      JSON.stringify(imagability.portalPayloadStrength(liberty, 'neighborhood')));
    const cabrillo = {
      placeName: 'Cabrillo National Monument', angle: 'landmark_people',
      topics: ['Spanish Exploration', 'World War II'], shelfAngles: ['landmark_origin', 'landmark_people', 'landmark_event'],
      tier1: true,
    };
    check('famous landmark is imaginable while driving, no portal needed',
      imagability.needsPortalWhileDriving(cabrillo) === false,
      JSON.stringify(imagability.recognitionScore(cabrillo)));
    const naval = { placeName: 'Naval Base San Diego', angle: 'landmark_origin', topics: [], shelfAngles: ['landmark_origin'] };
    check('a naval base needs no seeing (Erik’s control case)',
      imagability.needsPortalWhileDriving(naval) === false,
      JSON.stringify(imagability.recognitionScore(naval)));
    check('registry designation earns no recognition points',
      imagability.recognitionScore(house('Ada and Paul Hunt House')).score ===
      imagability.recognitionScore({ ...house('Ada and Paul Hunt House'), registryDesignated: false }).score);
  }

  suite('DF-13d saved destinations: dedupe, rename, cap, parse tolerance');
  {
    const stAgnes = { name: 'St Agnes Catholic Church', lat: 32.726, lng: -117.249 };
    let r = savedRoutes.addDestination([], stAgnes, 1000, () => 'a');
    check('first save creates', r.created === true && r.list.length === 1);
    r = savedRoutes.addDestination(r.list, { name: 'St. Agnes', lat: 32.7261, lng: -117.2491 }, 2000, () => 'b');
    check('proximity duplicate refreshes instead of piling up',
      r.created === false && r.list.length === 1 && r.entry.id === 'a');
    let list = savedRoutes.renameDestination(r.list, 'a', 'Church');
    r = savedRoutes.addDestination(list, { name: 'St Agnes Catholic Church', lat: 32.72605, lng: -117.24905 }, 3000, () => 'c');
    check('proximity dedupe keeps Erik’s renamed label', r.entry.name === 'Church');
    list = savedRoutes.addDestination(r.list, { name: 'Home', lat: 32.853, lng: -117.18 }, 4000, () => 'd').list;
    check('distinct destination saves alongside', list.length === 2);
    list = savedRoutes.removeDestination(list, 'd');
    check('delete removes', list.length === 1);
    check('malformed storage parses to empty, never throws',
      savedRoutes.parseSavedDestinations('{nope').length === 0 &&
      savedRoutes.parseSavedDestinations(null).length === 0);
    const roundTrip = savedRoutes.parseSavedDestinations(savedRoutes.serializeSavedDestinations(list));
    check('serialize/parse round-trips', roundTrip.length === 1 && roundTrip[0].name === 'Church');
    let capped = [];
    for (let i = 0; i < 15; i++) {
      capped = savedRoutes.addDestination(capped,
        { name: `Place ${i}`, lat: 32.7 + i * 0.05, lng: -117.2 }, 10_000 + i, () => `id-${i}`).list;
    }
    check('list caps at MAX_SAVED_DESTINATIONS, least-recently-used dropped',
      capped.length === savedRoutes.MAX_SAVED_DESTINATIONS &&
      !capped.some(e => e.name === 'Place 0'));
  }

  // ---------------------------------------------------------- DF-14 kid tranche (Dec 14, 2026)
  // Erik's ◆ rulings: kid angles seat only under the
  // Kids-in-back preset (route); freeform excludes them
  // entirely until rider W3; heard-independent both ways.
  suite('DF-14 kid angles: own base, Campfire coat, tag machinery safe pre-regen');
  {
    check('kid angles are their own base (heard independence by construction)',
      tellingTags.baseAngleOf('landmark_kids') === 'landmark_kids' &&
        tellingTags.baseAngleOf('welcome_kids') === 'welcome_kids' &&
        tellingTags.baseAngleOf('corridor_kids') === 'corridor_kids');
    check('kid tellings wear the Campfire coat at any ground',
      tellingTags.registerFor('some segment', 'corridor_kids') === 'campfire' &&
        tellingTags.registerFor('balboa park', 'landmark_kids') === 'campfire' &&
        tellingTags.registerFor('university city', 'welcome_kids') === 'campfire' &&
        tellingTags.tempoRateFor('some segment', 'corridor_kids') === 1);
    check('unregistered kid rows read neutral tags, never crash',
      routeMode.familyClassOf({
        id: 'x|landmark_kids', placeKey: 'x', placeName: 'x', angle: 'landmark_kids',
        lat: 0, lng: 0, durationSec: 55, topics: [], tone: null, toneSecondary: null,
        audioPath: null, storyText: null,
      }) === 'clean');
  }

  suite('DF-14 freeform leak: kid rows never serve, adult telling still does');
  {
    resetLocalStorage();
    const world = makeWorld(Tour, {
      candidates: [makeCandidate('Kid Museum')],
      // Kid row FIRST in index order: an unguarded find would
      // deal it before the adult telling.
      library: [{ name: 'Kid Museum', angles: ['landmark_kids', 'landmark_origin'] }],
    });
    const audio = new FakeAudio(world.clock, okPolicy());
    const tour = await startAt(world, audio, UTC);
    for (let i = 0; i < 40; i++) await world.clock.advance(5_000);
    const played = world
      .eventsOf('story_played')
      .filter(e => e.payload.subject === 'kid museum' && e.payload.source === 'library');
    check('the adult telling serves from the shelf',
      played.some(e => e.payload.angle === 'landmark_origin'),
      JSON.stringify(played.map(e => e.payload.angle)));
    check('the kid telling never commits in freeform',
      !played.some(e => e.payload.angle === 'landmark_kids'),
      JSON.stringify(played.map(e => e.payload.angle)));
    tour.endTour();
  }

  suite('DF-14 heard independence: kid heard ≠ adult blocked; adult heard + kid unheard = fully heard');
  {
    const KID_TEXT = (name, angle) => `The library story of ${name} (${angle}). `.repeat(40);
    const runKidWorld = async heardTexts => {
      resetLocalStorage();
      const world = makeWorld(Tour, {
        candidates: [makeCandidate('Kid Museum')],
        library: [{ name: 'Kid Museum', angles: ['landmark_origin', 'landmark_kids'] }],
      });
      world.seams.fetchHeardTopics = async () => ['Kid Museum'];
      world.seams.fetchHeardStoryTexts = async () => heardTexts;
      const audio = new FakeAudio(world.clock, okPolicy());
      const tour = await startAt(world, audio, UTC);
      for (let i = 0; i < 40; i++) await world.clock.advance(5_000);
      const played = world
        .eventsOf('story_played')
        .filter(e => e.payload.subject === 'kid museum' && e.payload.source === 'library');
      tour.endTour();
      return played;
    };
    const kidHeard = await runKidWorld([KID_TEXT('Kid Museum', 'landmark_kids')]);
    check('kid telling heard on a Kids drive: the adult telling still serves',
      kidHeard.some(e => e.payload.angle === 'landmark_origin'),
      JSON.stringify(kidHeard.map(e => e.payload.angle)));
    const adultHeard = await runKidWorld([KID_TEXT('Kid Museum', 'landmark_origin')]);
    check('adult heard, kid unheard: place reads fully heard, nothing serves',
      adultHeard.length === 0,
      JSON.stringify(adultHeard.map(e => e.payload.angle)));
  }

  suite('DF-14 lookup + manifest: kid rows never answer; kid why-line under Kids');
  {
    const rows = [
      { place_key: 'zoo', place_name: 'Zoo', angle: 'landmark_kids', lat: 32.7, lng: -117.25 },
      { place_key: 'zoo', place_name: 'Zoo', angle: 'landmark_origin', lat: 32.7, lng: -117.25 },
    ];
    const places = lookup.groupShelfPlaces(rows);
    check('lookup primary row is the adult telling, not landmark_kids',
      lookup.primaryShelfRow(places.get('zoo')).angle === 'landmark_origin');
    check('a kid row is not lookup depth',
      lookup.shelfHasDepth(places.get('zoo'), 'landmark_origin') === false &&
        lookup.nextShelfRow(places.get('zoo'), 'landmark_origin') === null);
    const kidOnly = lookup.groupShelfPlaces([rows[0]]);
    check('kid-only shelf: no primary row — the lookup stands down',
      lookup.primaryShelfRow(kidOnly.get('zoo')) === null);
    const plan = {
      items: [
        {
          kind: 'story',
          id: 'zoo|landmark_kids',
          label: 'Zoo',
          durationSec: 55,
          unit: {
            id: 'zoo|landmark_kids', placeKey: 'zoo', placeName: 'Zoo', angle: 'landmark_kids',
            lat: 32.7, lng: -117.25, durationSec: 55, topics: [], tone: 'light',
            toneSecondary: null, audioPath: 'x.wav', storyText: 't',
          },
        },
      ],
      destinationName: 'Dest',
      driveSec: 1200,
      budgetSec: 1200,
      thread: null,
    };
    const manifest = routeManifest.buildManifest(plan, new Set(), {
      originName: 'Home',
      rider: { label: 'Kids in back', interests: [], familiarity: 'local', occupants: 'kids' },
    });
    check('kid telling earns its why-line under the Kids preset',
      manifest.whyLines.some(l => l.storyName === 'Zoo' && l.why === 'For the kids in back'),
      JSON.stringify(manifest.whyLines));
  }


  // ---------------------------------------------------------- LQ-1 leading-question ration (Dec 31, 2026)
  // Erik approved: at most two landmark_leading_question*
  // tellings per tour, never adjacent, counted at the
  // sounded settle. Every place below offers its quiz open
  // FIRST in the index, so without the ration the drive
  // would chain quiz opens; with it, the find falls to
  // each place's plain angle whenever the ration or the
  // adjacency memory refuses the form.
  suite('LQ-1 leading-question ration: two quiz opens per tour, never adjacent, plain angles fill the refusals');
  {
    resetLocalStorage();
    const names = ['Alpha Museum', 'Bravo Tower', 'Charlie Pier', 'Delta Hall', 'Echo Garden'];
    const world = makeWorld(Tour, {
      candidates: names.map(n => makeCandidate(n)),
      library: names.map(n => ({
        name: n,
        angles: ['landmark_leading_question', 'landmark_origin'],
      })),
    });
    const audio = new FakeAudio(world.clock, okPolicy({ library: 20_000 }));
    const { tour } = await healthyOpening(world, audio);
    for (let i = 0; i < 36; i++) {
      tour.onPosition({ lat: UTC.lat + 0.002 * (i % 3), lng: UTC.lng, speedMps: 8, headingDeg: 0 });
      await world.clock.advance(10_000);
    }
    const played = world
      .eventsOf('story_played')
      .filter(e => e.payload.source === 'library' && names.some(n => n.toLowerCase() === e.payload.subject));
    const angles = played.map(e => e.payload.angle);
    const leading = angles.filter(a => a === 'landmark_leading_question');
    check('the form sounds at all (the tag is selectable in freeform)',
      leading.length >= 1, JSON.stringify(angles));
    check('at most two quiz opens sound in the tour (the ration)',
      leading.length <= 2, JSON.stringify(angles));
    check('no two quiz opens sound adjacent',
      angles.every((a, i) => a !== 'landmark_leading_question' || angles[i - 1] !== 'landmark_leading_question'),
      JSON.stringify(angles));
    check('plain angles fill the ration refusals (the drive keeps telling stories)',
      angles.filter(a => a === 'landmark_origin').length >= 2, JSON.stringify(angles));
    tour.endTour();
  }


}
