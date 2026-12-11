// Harness primitives for the fresh-shell verification suite:
// a manual clock, a scripted audio element, and fake backend seams.
// Everything the engine touches (time, audio, network) is fake and
// deterministic; assertions run against the play log, the emitted
// event stream, and the engine's own view.

export class FakeClock {
  constructor() {
    this.t = 0;
    this.nextId = 1;
    this.timers = new Map(); // id -> {at, fn, interval|null}
  }
  now() {
    return this.t;
  }
  setTimeout(fn, ms) {
    const id = this.nextId++;
    this.timers.set(id, { at: this.t + ms, fn, interval: null });
    return id;
  }
  setInterval(fn, ms) {
    const id = this.nextId++;
    this.timers.set(id, { at: this.t + ms, fn, interval: ms });
    return id;
  }
  clearTimeout(id) {
    this.timers.delete(id);
  }
  clearInterval(id) {
    this.timers.delete(id);
  }
  async flush() {
    for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r));
  }
  /** Advance virtual time, firing timers in order and flushing microtasks. */
  async advance(ms) {
    const target = this.t + ms;
    // Drain already-queued microtasks BEFORE the first timer fires:
    // a resolved promise (e.g. play()) always lands before any
    // timer in a real event loop, however soon that timer is due.
    await this.flush();
    let fires = 0;
    for (;;) {
      if (++fires > 500_000) {
        throw new Error(
          `FakeClock runaway: >500k timer fires advancing to ${target} (stuck at t=${this.t}, ${this.timers.size} timers pending)`,
        );
      }
      let next = null;
      for (const [id, timer] of this.timers) {
        if (timer.at <= target && (next === null || timer.at < next.timer.at)) {
          next = { id, timer };
        }
      }
      if (!next) break;
      this.t = next.timer.at;
      if (next.timer.interval !== null) {
        next.timer.at = this.t + next.timer.interval;
      } else {
        this.timers.delete(next.id);
      }
      next.timer.fn();
      await this.flush();
    }
    this.t = target;
    await this.flush();
  }
}

const namedError = name => Object.assign(new Error(name), { name });

/**
 * Scripted AudioPort. The policy receives {index, src, at} per play()
 * call and returns one of:
 *   {action:'ok', durationMs}   playback starts; 'ended' fires after durationMs
 *   {action:'reject', name}     play() rejects (default NotAllowedError)
 *   {action:'error', afterMs}   playback starts; element error fires after afterMs
 *   {action:'hang'}             play() never settles
 */
export class FakeAudio {
  constructor(clock, policy) {
    this.clock = clock;
    this.policy = policy;
    this.src = null;
    this.log = []; // {index, src, at, action}
    this.callIndex = 0;
    this.playing = null; // {src, startedAt}
    this.silentEnded = false; // element ended with no event (return-path fixtures)
    this.endedCb = null;
    this.errorCb = null;
    this.endTimer = null;
    this.errTimer = null;
    this.preempted = null; // {src, cls} of the last sounding cut by load()
    this.onPlay = null; // optional probe(src) at each play() call
  }
  classify(src) {
    if (src === null || src === undefined) return 'none';
    if (src.includes('openers/intros/') || src.includes('miles/intros/')) return 'greeting';
    if (src.includes('stall-phrases/')) return 'stall';
    if (src.includes('fillers/bridges/')) return 'bridge';
    if (src.includes('fillers/audio/')) return 'filler';
    if (src.includes('fillers/hosted/')) return 'filler';
    if (src.includes('library/')) return 'library';
    if (src.includes('openers/')) return 'opener';
    if (src.startsWith('blob:')) return blobSizes.get(src) === 3244 ? 'sample-prime' : 'synth';
    if (src.startsWith('data:')) return 'sample-prime';
    return 'other';
  }
  load(src) {
    // Element semantics: loading a new source stops the old one.
    // If something was sounding, record the preemption so probes
    // can judge whether it was legitimate (sample/stall sharing)
    // or a true overlap (one item cutting another).
    if (this.playing && this.playing.src !== src) {
      this.preempted = { src: this.playing.src, cls: this.classify(this.playing.src) };
    }
    this.src = src;
    this.stopTimers();
    this.playing = null;
    this.silentEnded = false;
  }
  /** The element's actual state, as the reconciliation reads it. */
  elementState() {
    return {
      paused: this.playing === null,
      ended: this.silentEnded,
      hasSource: this.src !== null,
    };
  }
  /**
   * Simulate the platform taking the sound while the page was
   * away (return-path fixtures, Nov 30, 2026): the element
   * stops with NO ended/error event — the divergence the
   * player cannot see until it looks. 'paused' keeps the
   * resource; 'ended' ran out unheard; 'discarded' loses the
   * resource itself.
   */
  simulateElementLoss(mode) {
    this.stopTimers();
    this.playing = null;
    if (mode === 'discarded') this.src = null;
    if (mode === 'ended') this.silentEnded = true;
  }
  play() {
    const src = this.src;
    this.silentEnded = false;
    const index = this.callIndex++;
    const behavior = this.policy({ index, src, at: this.clock.now(), cls: this.classify(src) });
    this.log.push({ index, src, at: this.clock.now(), action: behavior.action, cls: this.classify(src) });
    if (this.onPlay) this.onPlay(src, behavior);
    if (behavior.action === 'reject') {
      return Promise.reject(namedError(behavior.name ?? 'NotAllowedError'));
    }
    if (behavior.action === 'hang') {
      return new Promise(() => {});
    }
    if (behavior.action === 'delay') {
      // play() itself resolves late (a slow prime), then plays.
      return new Promise(resolve => {
        this.clock.setTimeout(() => {
          this.playing = { src, startedAt: this.clock.now() };
          this.endTimer = this.clock.setTimeout(() => {
            this.playing = null;
            if (this.endedCb) this.endedCb();
          }, behavior.durationMs ?? 5000);
          resolve();
        }, behavior.delayMs ?? 10000);
      });
    }
    this.playing = { src, startedAt: this.clock.now() };
    if (behavior.action === 'error') {
      this.errTimer = this.clock.setTimeout(() => {
        this.playing = null;
        if (this.errorCb) this.errorCb();
      }, behavior.afterMs ?? 2000);
    } else {
      this.endTimer = this.clock.setTimeout(() => {
        this.playing = null;
        if (this.endedCb) this.endedCb();
      }, behavior.durationMs ?? 5000);
    }
    return Promise.resolve();
  }
  pause() {
    this.stopTimers();
    this.playing = null;
  }
  seekBy() {}
  seekTo(sec) {
    // Offset playback (Slice 9.5): the fake's media position
    // is its playing start; a seek re-bases it.
    if (this.playing) this.playing.startedAt = this.clock.now() - sec * 1000;
  }
  setRate(rate) {
    // Tempo (Dec 7, 2026): record every rate the Player sets,
    // in call order — the LK-41 suites read this to prove the
    // plumbing carries an item's stamp to the element.
    this.rates = this.rates ?? [];
    this.rates.push(rate);
  }
  timeSec() {
    return this.playing ? (this.clock.now() - this.playing.startedAt) / 1000 : 0;
  }
  setEndedHandler(cb) {
    this.endedCb = cb;
  }
  setErrorHandler(cb) {
    this.errorCb = cb;
  }
  stopTimers() {
    if (this.endTimer !== null) this.clock.clearTimeout(this.endTimer);
    if (this.errTimer !== null) this.clock.clearTimeout(this.errTimer);
    this.endTimer = null;
    this.errTimer = null;
  }
  plays(cls) {
    return this.log.filter(e => e.cls === cls);
  }
}

// Tag blob URLs by size so the sample prime (3244-byte WAV) is
// distinguishable from synthesized speech blobs.
export const blobSizes = new Map();
const realCreate = URL.createObjectURL.bind(URL);
URL.createObjectURL = blob => {
  const url = realCreate(blob);
  blobSizes.set(url, blob.size);
  return url;
};

// In-memory localStorage so backend contract keys work under Node.
const lsStore = new Map();
globalThis.localStorage = {
  getItem: k => (lsStore.has(k) ? lsStore.get(k) : null),
  setItem: (k, v) => lsStore.set(k, String(v)),
  removeItem: k => lsStore.delete(k),
};
export function resetLocalStorage() {
  lsStore.clear();
}

let candidateSeq = 0;
export function makeCandidate(name, opts = {}) {
  candidateSeq += 1;
  return {
    name,
    lat: opts.lat ?? 32.853,
    lng: opts.lng ?? -117.18,
    source: opts.source ?? 'places',
    types: opts.types ?? ['point_of_interest'],
    rating: opts.rating ?? 4.5,
    userRatings: opts.userRatings ?? 500,
    address: opts.address ?? '1 Test Way',
    tier1: opts.tier1 ?? false,
    score: opts.score ?? 100 - candidateSeq,
    registry: null,
    distanceM: opts.distanceM ?? 100,
  };
}

const placeKeyOf = name => name.toLowerCase().trim();

// A's library-identity normalization (backend.normalizePlaceKey):
// the dialect shelf rows were written in — the fetchIntroRow fake
// normalizes the raw area name with it, exactly like production.
const normalizeKeyA = name =>
  name
    .trim()
    .toLowerCase()
    .replace(/[.'’]/g, '')
    .replace(/\s+/g, ' ');

/**
 * A "world": fake seams + fixtures + factories bound to one clock.
 * Options: candidates, library (names), fillers (titles), behaviors.
 */
export function makeWorld(Tour, opts = {}) {
  const clock = new FakeClock();
  const events = [];
  const world = {
    clock,
    events,
    candidates: opts.candidates ?? [],
    area: opts.area ?? { neighborhood: 'University City', city: 'San Diego' },
    storyTextSeq: 0,
    answerTextSeq: 0,
    genStoryBehavior: opts.genStoryBehavior ?? null, // fn(prompt) -> text | throw | 'hang'
    genAnswerBehavior: opts.genAnswerBehavior ?? null,
    synthBehavior: opts.synthBehavior ?? null, // fn(text) -> Blob | throw
    ttsQuota: false,
    storyQuota: false,
    cache: new Map(), // audio cache: key -> Blob
    introFetches: [], // area names the tour asked the shelf for an intro
    genStoryPrompts: [], // every generateStory prompt, in order
    heard: [],
    likes: [],
    cachedStories: [],
    fillerPinFails: opts.fillerPinFails ?? false,
    hostedPinFails: opts.hostedPinFails ?? false,
    // Current-events fixtures (v16.2 Slice 2): pre-built
    // EventCandidate objects the tour's pool refresh returns;
    // the layer's own gates are pinned against the real
    // functions in the CE suites, this seam fakes only the
    // network edge — exactly like discoverCandidates above.
    eventCandidates: opts.eventCandidates ?? [],
    eventCandidateCalls: [], // every pool-refresh ask, in order
    // Declared ride mode (v16.2 Slice 4): the suggestion gate's
    // input, handed to the Tour as a getter so a scenario can
    // flip it mid-tour. Null (the default) = no mode declared
    // = the channel is closed, like every pre-Slice-4 world.
    declaredMode: opts.declaredMode ?? null,
    // Drive records (v16.2 Slice 6): the place-memory
    // callback flavor's source — prior route drives' records
    // as plain RouteDriveRecord objects, handed to the Tour
    // as a getter. Empty (the default) = no callbacks, like
    // every pre-Slice-6 world.
    driveRecords: opts.driveRecords ?? [],
  };

  const libraryRows = new Map();
  const libraryIndex = [];
  for (const entry of opts.library ?? []) {
    const name = typeof entry === 'string' ? entry : entry.name;
    const lat = typeof entry === 'string' ? 32.853 : entry.lat ?? 32.853;
    const lng = typeof entry === 'string' ? -117.18 : entry.lng ?? -117.18;
    const key = placeKeyOf(name);
    // Multi-angle fixtures (Nov 4, 2026): an entry may carry
    // `angles` to bank several rows for one place, in the
    // order given — the woven twins' shape (a presence
    // original beside its '-woven-v1' twin). Angled rows key
    // their audio like the real shelf: library/<place>/<angle>.wav.
    // The default single 'story' row is unchanged.
    const angles = typeof entry === 'string' ? ['story'] : entry.angles ?? ['story'];
    for (const angle of angles) {
      libraryIndex.push({ place_key: key, place_name: name, angle, lat, lng });
      libraryRows.set(`${key}|${angle}`, {
        place_key: key,
        place_name: name,
        angle,
        // An entry may carry `text` to set the row's body
        // (Dec 8, 2026 — the drive-fixes build: a fixture
        // replaying a field case must be able to give a row
        // its field duration, and to control whether its
        // text carries a date — the same reason intro rows
        // carry `text`, below).
        story_text:
          (typeof entry === 'string' ? undefined : entry.text) ??
          (angle === 'story'
            ? `The library story of ${name}. `.repeat(40)
            : `The library story of ${name} (${angle}). `.repeat(40)),
        audio_path:
          angle === 'story'
            ? `library/${key.replace(/\s+/g, '-')}.wav`
            : `library/${key.replace(/\s+/g, '-')}/${angle}.wav`,
        lat,
        lng,
      });
    }
  }
  // Banked neighborhood intros: rows keyed (A-normalized name,
  // 'neighborhood_intro') — the fixture speaks the writer's dialect.
  // An entry may carry lat/lng to pin the row on its own ground
  // (Nov 16, 2026: the Day-12 staleness gate judges a welcome
  // against its row's pin, so a fixture that drives elsewhere
  // must say where its intro actually sits). An entry may also
  // carry `text` to set the row's body — the gate judges by
  // duration × speed, so a fixture that replays a field case
  // must be able to give its welcome the field telling's
  // duration (Nov 16, 2026, the Day-12 correction sims).
  const introRows = new Map();
  for (const entry of opts.intros ?? []) {
    const name = typeof entry === 'string' ? entry : entry.name;
    const key = normalizeKeyA(name);
    introRows.set(key, {
      place_key: key,
      place_name: name,
      angle: 'neighborhood_intro',
      story_text:
        (typeof entry === 'string' ? undefined : entry.text) ??
        `The banked intro to ${name}, its streets and its story. `.repeat(30),
      audio_path:
        typeof entry === 'string'
          ? `library/${key.replace(/\s+/g, '-')}/neighborhood_intro.wav`
          : (entry.audioPath ?? `library/${key.replace(/\s+/g, '-')}/neighborhood_intro.wav`),
      lat: typeof entry === 'string' ? 32.853 : entry.lat ?? 32.853,
      lng: typeof entry === 'string' ? -117.18 : entry.lng ?? -117.18,
    });
  }
  // Greeting-variant intros (Nov 1): sibling rows keyed (name,
  // 'neighborhood_intro_greet') — a greeting line ahead of the
  // frozen plain body, at the -greet-v1 audio key.
  const greetRows = new Map();
  for (const entry of opts.greetIntros ?? []) {
    const name = typeof entry === 'string' ? entry : entry.name;
    const key = normalizeKeyA(name);
    greetRows.set(key, {
      place_key: key,
      place_name: name,
      angle: 'neighborhood_intro_greet',
      story_text:
        `Well hello — welcome to ${name}. ` +
        `The banked intro to ${name}, its streets and its story. `.repeat(30),
      audio_path: `library/${key.replace(/\s+/g, '-')}/neighborhood_intro-greet-v1.wav`,
      lat: 32.853,
      lng: -117.18,
    });
  }
  // Entry-anchored variant intros (Nov 28, 2026 — the Half-2
  // contract): sibling rows keyed (name,
  // 'neighborhood_intro_entry'), the telling for a driver
  // already inside the place.
  const entryRows = new Map();
  for (const entry of opts.entryIntros ?? []) {
    const name = typeof entry === 'string' ? entry : entry.name;
    const key = normalizeKeyA(name);
    entryRows.set(key, {
      place_key: key,
      place_name: name,
      angle: 'neighborhood_intro_entry',
      story_text:
        (typeof entry === 'string' ? undefined : entry.text) ??
        `The entry-anchored intro to ${name}, told from inside its streets. `.repeat(30),
      audio_path: `library/${key.replace(/\s+/g, '-')}/neighborhood_intro_entry.wav`,
      lat: typeof entry === 'string' ? 32.853 : entry.lat ?? 32.853,
      lng: typeof entry === 'string' ? -117.18 : entry.lng ?? -117.18,
    });
  }
  // Production's library index carries EVERY row, intros included
  // (keyed by area name) — the fixture mirrors that reachability
  // so the tour's intro-angle guard is genuinely exercised, and
  // the row store resolves intro angles for the same reason.
  for (const row of [...introRows.values(), ...greetRows.values(), ...entryRows.values()]) {
    libraryIndex.push({
      place_key: row.place_key,
      place_name: row.place_name,
      angle: row.angle,
      lat: row.lat,
      lng: row.lng,
    });
    libraryRows.set(`${row.place_key}|${row.angle}`, row);
  }

  // An entry may be { title, text } to set the row's body
  // (Dec 10, 2026 — the filler length cap judges sounded
  // seconds from the text, so a fixture must be able to
  // give a segment its field length).
  const fillerRows = (opts.fillers ?? []).map(entry => {
    const title = typeof entry === 'string' ? entry : entry.title;
    return {
      place_key: placeKeyOf(title),
      place_name: title,
      angle: 'filler',
      story_text: (typeof entry === 'string' ? undefined : entry.text) ?? '',
      audio_path: `fillers/audio/${placeKeyOf(title).replace(/[^a-z0-9]+/g, '-')}.wav`,
      lat: 0,
      lng: 0,
    };
  });

  // Hosted tier fixtures (Nov 2): filler_hosted rows, ~270 words
  // of text each (the real batch's median) so the lane's duration
  // estimate lands in the ~2-minute band.
  const hostedRows = (opts.hostedFillers ?? []).map(entry => {
    const title = typeof entry === 'string' ? entry : entry.title;
    return {
      place_key: placeKeyOf(title),
      place_name: title,
      angle: 'filler_hosted',
      story_text:
        (typeof entry === 'string' ? undefined : entry.text) ??
        `The hosted segment about ${title}, told as one flowing piece. `.repeat(24),
      audio_path: `fillers/hosted/${placeKeyOf(title).replace(/[^a-z0-9]+/g, '-')}.wav`,
      lat: 0,
      lng: 0,
    };
  });

  const seams = {
    fetchLibraryIndex: async () => libraryIndex,
    fetchLibraryRow: async (key, angle) => libraryRows.get(`${key}|${angle}`) ?? null,
    fetchIntroRow: async areaName => {
      world.introFetches.push(areaName);
      return introRows.get(normalizeKeyA(areaName)) ?? null;
    },
    fetchIntroRows: async areaName => {
      world.introFetches.push(areaName);
      const key = normalizeKeyA(areaName);
      return {
        plain: introRows.get(key) ?? null,
        greet: greetRows.get(key) ?? null,
        entry: entryRows.get(key) ?? null,
      };
    },
    fetchFillerRows: async () => fillerRows,
    fetchHostedFillerRows: async () => hostedRows,
    findCachedStory: async () => null,
    putCachedStory: async rec => {
      world.cachedStories.push(rec);
    },
    fetchHeardTopics: async () => [],
    fetchHeardStoryTexts: async () => [],
    // The dated ledger read (Dec 7, 2026): delegates to the
    // world's legacy stubs AT CALL TIME (scenarios replace
    // those stubs after world creation), pairing topics and
    // texts by index over the longer list; every row undated
    // (toldAt null → never decays). Decay scenarios stub this
    // seam directly with dated rows.
    fetchHeardTellings: async userKey => {
      const topics = await world.seams.fetchHeardTopics(userKey);
      const texts = await world.seams.fetchHeardStoryTexts(userKey);
      const n = Math.max(topics.length, texts.length);
      return Array.from({ length: n }, (_, i) => ({
        topic: topics[i] ?? '',
        storyText: texts[i] ?? '',
        toldAt: null,
      }));
    },
    recordHeard: async (_session, _userKey, topic) => {
      world.heard.push(topic);
    },
    recordLike: async (_session, topic) => {
      world.likes.push(topic);
    },
    emitEvent: async (_session, type, payload, ctx) => {
      // Mirror backend.emitEvent: build_id + tour_id ride every event.
      events.push({ type, payload: { ...payload, build_id: 'fresh-test', tour_id: _session }, ctx, at: clock.now() });
    },
    pinBucketAudio: async path => {
      if (world.fillerPinFails && path.includes('fillers/')) return;
      if (world.hostedPinFails && path.includes('fillers/hosted/')) return;
      world.cache.set(path, new Blob(['audio']));
    },
    audioCacheGet: async key => world.cache.get(key) ?? null,
    audioCachePut: async (key, blob) => {
      world.cache.set(key, blob);
    },
    audioCacheHas: async key => world.cache.has(key),
    bucketUrl: path => `https://fake.test/storage/v1/object/public/tts-audio/${path}`,
    synthesize: async text => {
      if (world.synthBehavior) return world.synthBehavior(text);
      return new Blob([`speech:${text.length}`]);
    },
    generateStory: async prompt => {
      world.genStoryPrompts.push(prompt);
      if (world.genStoryBehavior) return world.genStoryBehavior(prompt);
      world.storyTextSeq += 1;
      return `A generated story number ${world.storyTextSeq} about the road ahead, told with care and local color. `.repeat(3);
    },
    generatePrefetch: async prompt => {
      world.storyTextSeq += 1;
      void prompt;
      return `A prefetched story number ${world.storyTextSeq} about the road ahead. `.repeat(3);
    },
    generateAnswer: async prompt => {
      if (world.genAnswerBehavior) return world.genAnswerBehavior(prompt);
      world.answerTextSeq += 1;
      return `The answer to your question, number ${world.answerTextSeq}: here is what matters about this place. `.repeat(2);
    },
    ttsQuotaTripped: () => world.ttsQuota,
    storyQuotaTripped: () => world.storyQuota,
    discoverCandidates: async () => world.candidates,
    discoverEventCandidates: async (anchors, opts) => {
      world.eventCandidateCalls.push({ anchors, opts });
      return world.eventCandidates;
    },
    // opts.areaSequence (Dec 10, 2026): successive resolutions
    // in order, the last repeating — the city-grain first fix
    // that sharpens into a neighbourhood on retry.
    reverseArea: async () => {
      if (opts.areaSequence?.length) {
        const next = opts.areaSequence[Math.min(world.areaCalls ?? 0, opts.areaSequence.length - 1)];
        world.areaCalls = (world.areaCalls ?? 0) + 1;
        return next;
      }
      return world.area;
    },
    buildFactPack: async (candidate, area) => ({
      name: candidate.name,
      lat: candidate.lat,
      lng: candidate.lng,
      types: candidate.types ?? [],
      rating: candidate.rating ?? null,
      address: candidate.address ?? null,
      neighborhood: area?.neighborhood ?? null,
      city: area?.city ?? null,
      wikipedia: `Facts about ${candidate.name}.`,
      wikidata: null,
      registryFacts: [],
      nearbyNames: [],
    }),
  };
  world.seams = seams;
  world.makeTour = audio => new Tour({
    audio, clock, seams,
    declaredMode: () => world.declaredMode,
    placeMemoryRecords: () => world.driveRecords,
  });
  world.eventsOf = type => events.filter(e => e.type === type);
  return world;
}

// Tiny assertion framework.
export const results = [];
let currentSuite = '';
export function suite(name) {
  currentSuite = name;
}
export function check(label, cond, detail = '') {
  results.push({ suite: currentSuite, label, pass: Boolean(cond), detail });
  if (!cond) console.log(`  FAIL ${currentSuite} :: ${label} ${detail}`);
}
// CHECK-COUNT FLOOR (v16.2 audit fix, Nov 17, 2026): a green
// run must EXECUTE at least this many checks. A broken suite
// throws and fails loudly, but a cleanly deleted or
// never-registered suite used to lower the denominator and
// still exit 0 — the total was an observation, not an
// assertion. The rule: adding a suite raises this floor in
// the same commit; a run that executes fewer checks than
// the floor FAILS, whatever its pass rate. run.mjs enforces
// the floor on the full run (scenarios + Monte Carlo);
// partial runs (--scenarios / --mc) skip it.
export const FRESH_VERIFY_MIN_CHECKS = 2027;
export function summarize(minChecks = 0) {
  const failed = results.filter(r => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log('FAILURES:');
    for (const f of failed) console.log(` - ${f.suite} :: ${f.label} ${f.detail}`);
  }
  if (results.length < minChecks) {
    console.log(
      `CHECK-COUNT FLOOR: only ${results.length} checks executed, floor is ${minChecks} — a suite has gone missing (see harness.mjs).`,
    );
    return false;
  }
  return failed.length === 0;
}
