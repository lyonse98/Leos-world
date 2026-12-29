// The lookup seat's face — "Ask Miles" (Dec 2, 2026).
//
// A third surface beside the tours, opened from the landing's
// mode step (a peer of the Driving and Passenger/Walking
// doors) while no tour runs — and, since Dec 3, 2026, from
// inside a tour through the seat door: the tour pauses behind
// it, the session is seeded with the tour's context carry
// (its current place + the tales it already told), and the
// header's back door reads "Back to tour" and resumes the
// paused tour in place. The engine is core/lookup.ts; this
// component is its rendering: the ask
// box, the camera and dictation inputs, the answer thread,
// and the two funnel doors. Erik's Amendment 1 is the card's
// shape: the TEXT renders the moment it exists; the link and
// the audio ride beside it, and the audio renders only when
// asked (or automatically under the remembered preference) —
// a quick search never waits on a synthesis. Erik's audio
// gate (Dec 2, 2026) governs the asking: the preference box
// ("Hear answers") is unchecked by default, and behind an
// unchecked box nothing renders — a Listen tap IS the user
// checking the box, so the tap flips the toggle (visibly)
// before the render it asked for.
//
// Photos are looked at, not kept (spec §7): the picker hands
// the image to a canvas re-encode (which strips EXIF as a side
// effect) and then to the session in memory; nothing here
// writes an image anywhere, and closing the seat drops it.
//
// Pointing asks also carry the walker's facing (Dec 3, 2026):
// a compass sample from core/deviceHeading.ts, taken at the
// moment of the ask, plus the fix's speed — the engine's
// trust modulation decides what either may assert, and a
// missing sample is the seat exactly as it was before.

import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ExternalLink,
  Mic,
  Play,
  Send,
  Share2,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { composeShareCard, type ShareCardData } from './core/shareCard';
import {
  LookupSession,
  LOOKUP_PHOTO_CATEGORIES,
  lookupAudioPreference,
  setLookupAudioPreference,
  localLookupPrefStore,
  lookupChoiceToDeclaredMode,
  productionLookupDeps,
  type LookupAnswer,
  type LookupAskInput,
  type LookupAudioPreference,
  type LookupImage,
  type LookupInputKind,
  type LookupModeChoice,
  type LookupPhotoCategory,
} from './core/lookup';
import { emitEvent } from './core/backend';
import { DeviceHeadingSampler, requestDeviceHeadingPermission } from './core/deviceHeading';
import type { SeatContextCarry, TourMode } from './core/routeMode';
import { reverseArea } from './core/facts';
import { findNamedArea } from './services/namedAreas';
import { dictationAvailable, startDictation, type DictationHandle } from './core/speechInput';
import { makePrimeUrl } from './core/player';

interface ThreadEntry {
  id: number;
  questionLabel: string;
  answer: LookupAnswer;
}

const STARTER_CHIPS = [
  'What am I looking at?',
  "What's worth seeing near here?",
  'Where do locals actually go?',
];

const PHOTO_NOTE_KEY = 'leo_lookup_photo_note_seen';

export function LookupSeat(props: {
  /**
   * The live fix. speedMps rides along for the seat's trust
   * modulation (Dec 3, 2026); the fix's own headingDeg is
   * deliberately NOT read here — a GPS course is a direction
   * of travel, not a gaze, and the cone's heading comes from
   * the compass sampler below or not at all.
   */
  position: { lat: number; lng: number; speedMps?: number | null } | null;
  accuracyM: number | null;
  onClose: () => void;
  onStartTour: (mode: TourMode) => void;
  /**
   * The seat door's context carry (Dec 3, 2026): present only
   * when the seat was opened from inside a tour. Applied once
   * on mount through session.seedFromTour; absent (the
   * landing's door) the session is exactly the seat it has
   * always been.
   */
  seedCarry?: SeatContextCarry | null;
  /** True when a tour is paused behind this seat: the back door reads "Back to tour". */
  fromTour?: boolean;
}) {
  const { position, accuracyM } = props;
  const sessionIdRef = useRef<string>(`lookup-${Date.now()}`);
  const positionRef = useRef(props.position);
  positionRef.current = props.position;
  const sessionRef = useRef<LookupSession | null>(null);
  if (sessionRef.current === null) {
    const sessionId = sessionIdRef.current;
    sessionRef.current = new LookupSession(
      productionLookupDeps((type, payload) => {
        const pos = positionRef.current;
        void emitEvent(sessionId, type, payload, {
          lat: pos?.lat ?? null,
          lng: pos?.lng ?? null,
          movementMode: null,
        });
      }, sessionId),
    );
    sessionRef.current.warm();
  }
  const session = sessionRef.current;

  // The seat door's seed (Dec 3, 2026): a tour-entered session
  // opens anchored to the tour's place, briefed with its told
  // tales. Applied exactly once, before the first ask can
  // land; the landing's seat passes no carry and never seeds.
  const seededRef = useRef(false);
  useEffect(() => {
    if (seededRef.current) return;
    seededRef.current = true;
    if (props.seedCarry) void session.seedFromTour(props.seedCarry);
  }, [session, props.seedCarry]);

  // The compass sampler (Dec 3, 2026): listens while the seat
  // is open so a fresh sample stands at ask time. Listening
  // costs nothing before iOS grants permission (no events
  // fire); the permission itself is requested lazily inside
  // the ask submission — a user gesture — and never blocks
  // the ask (see submitAsk). The sampler is the cone's only
  // heading source; it keeps one sample, in memory, and the
  // seat reads it only through freshHeadingDeg().
  const headingSamplerRef = useRef<DeviceHeadingSampler | null>(null);
  if (headingSamplerRef.current === null) {
    headingSamplerRef.current = new DeviceHeadingSampler();
  }
  useEffect(() => {
    const sampler = headingSamplerRef.current;
    sampler?.start();
    return () => sampler?.stop();
  }, []);

  const [area, setArea] = useState<{ neighborhood: string | null; city: string | null } | null>(null);
  const [placeLine, setPlaceLine] = useState<string>('Finding where you are…');
  const [thread, setThread] = useState<ThreadEntry[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [attached, setAttached] = useState<(LookupImage & { preview: string }) | null>(null);
  const [photoNote, setPhotoNote] = useState(false);
  const [audioPref, setAudioPref] = useState<LookupAudioPreference>(() =>
    lookupAudioPreference(localLookupPrefStore),
  );
  const [dictating, setDictating] = useState(false);
  const [dictationError, setDictationError] = useState<string | null>(null);
  const [modeAskFor, setModeAskFor] = useState<number | null>(null);
  const [goneDoors, setGoneDoors] = useState<ReadonlySet<number>>(new Set());
  const [audioState, setAudioState] = useState<{
    answerId: number;
    phase: 'loading' | 'playing';
  } | null>(null);
  const [audioFailedFor, setAudioFailedFor] = useState<number | null>(null);

  const dictationRef = useRef<DictationHandle | null>(null);
  const dictatedRef = useRef(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const playingAnswerRef = useRef<LookupAnswer | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  // The resolved-place line (spec §1): the walker can always
  // see what Miles thinks they're looking at. Recomputed when
  // the fix moves materially, not on every GPS tick.
  const areaAnchorRef = useRef<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (!position) return;
    const anchor = areaAnchorRef.current;
    if (
      anchor &&
      Math.abs(anchor.lat - position.lat) < 0.001 &&
      Math.abs(anchor.lng - position.lng) < 0.001
    ) {
      return;
    }
    areaAnchorRef.current = { lat: position.lat, lng: position.lng };
    let cancelled = false;
    void (async () => {
      const named = findNamedArea(position.lat, position.lng);
      const resolved = await reverseArea(position.lat, position.lng).catch(() => null);
      if (cancelled) return;
      const next = {
        neighborhood: named?.name ?? resolved?.neighborhood ?? null,
        city: resolved?.city ?? null,
      };
      setArea(next);
      const label = next.neighborhood ?? next.city;
      setPlaceLine(label ? `You're in ${label}` : 'Out walking');
    })();
    return () => {
      cancelled = true;
    };
  }, [position]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [thread, pending]);

  // Leaving the seat stops every sound and every dictation.
  useEffect(() => {
    return () => {
      dictationRef.current?.stop();
      const el = audioElRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
      }
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, []);

  // ---------------------------------------------------------- audio (Amendment 1's second form)

  /** Earn the seat's audio element inside the Ask gesture (the app's prime discipline). */
  const primeAudio = () => {
    if (typeof window === 'undefined') return;
    if (!audioElRef.current) {
      const el = new Audio();
      el.preload = 'auto';
      audioElRef.current = el;
    }
    const el = audioElRef.current;
    if (!el.src) {
      el.src = makePrimeUrl();
      void el.play().catch(() => {
        /* the prime is an unlock attempt, never a failure */
      });
    }
  };

  const stopAudio = (completed: boolean) => {
    const el = audioElRef.current;
    const answer = playingAnswerRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (answer && completed) session.audioSettled(answer, true);
    playingAnswerRef.current = null;
    setAudioState(null);
  };

  const playAnswer = async (answer: LookupAnswer) => {
    // A tap on the sounding answer stops it — and a stopped-
    // early playback is not a hearing: audioSettled files the
    // telling heard only on a completed play (spec §3).
    if (audioState?.answerId === answer.id) {
      stopAudio(false);
      return;
    }
    stopAudio(false);
    // Erik's audio gate (Dec 2, 2026): a Listen tap behind an
    // unchecked box IS the user checking the box — flip the
    // preference on (the header toggle shows it) and only then
    // render. Behind an unchecked box nothing synthesizes:
    // renderAudio refuses synth plans outright, so this flip
    // is the one door into a render.
    if (audioPref === 'text') {
      setAudioPref('audio');
      setLookupAudioPreference(localLookupPrefStore, 'audio');
    }
    setAudioFailedFor(null);
    setAudioState({ answerId: answer.id, phase: 'loading' });
    const rendered = await session.renderAudio(answer);
    if (!rendered) {
      setAudioState(null);
      setAudioFailedFor(answer.id);
      return;
    }
    if (!audioElRef.current) audioElRef.current = new Audio();
    const el = audioElRef.current;
    if ('blob' in rendered) {
      audioUrlRef.current = URL.createObjectURL(rendered.blob);
      el.src = audioUrlRef.current;
    } else {
      el.src = rendered.url;
    }
    playingAnswerRef.current = answer;
    el.onended = () => stopAudio(true);
    el.onerror = () => {
      stopAudio(false);
      setAudioFailedFor(answer.id);
    };
    try {
      await el.play();
      setAudioState({ answerId: answer.id, phase: 'playing' });
    } catch {
      setAudioState(null);
      setAudioFailedFor(answer.id);
    }
  };

  const maybeAutoPlay = (answer: LookupAnswer) => {
    const real =
      answer.path === 'shelf-audio' || answer.path === 'shelf-condensed' || answer.path === 'places' || answer.path === 'live' || answer.path === 'history';
    if (audioPref !== 'audio' || !real || !answer.audio) return;
    void playAnswer(answer);
  };

  // ---------------------------------------------------------- asking

  const buildInput = (text: string, kind: LookupInputKind): LookupAskInput => ({
    kind: attached ? 'photo' : kind,
    text,
    image: attached ? { data: attached.data, mimeType: attached.mimeType } : null,
    position: position
      ? { lat: position.lat, lng: position.lng, accuracyM, speedMps: position.speedMps ?? null }
      : null,
    // The compass sample at this moment, or null — stale,
    // denied, and sensor-less all read as null, and null is
    // the pre-heading behavior exactly (core/lookup.ts).
    headingDeg: headingSamplerRef.current?.freshHeadingDeg() ?? null,
    area,
  });

  const submitAsk = async (textOverride?: string, kind: LookupInputKind = 'text') => {
    const text = (textOverride ?? draft).trim();
    if (pending) return;
    if (!text && !attached) return;
    // The iOS orientation-permission request, fired inside
    // the submission gesture and never awaited: this ask
    // proceeds with whatever sample already stands (often
    // none, on the first ask), and a grant simply means later
    // asks carry a heading. Denial changes nothing.
    void requestDeviceHeadingPermission().then(() => headingSamplerRef.current?.start());
    primeAudio();
    setPending(true);
    const questionLabel = text || 'Photo — what is this?';
    try {
      const answer = await session.ask(buildInput(text, kind));
      setThread(t => [...t, { id: answer.id, questionLabel, answer }]);
      setDraft('');
      dictatedRef.current = false;
      setAttached(null);
      maybeAutoPlay(answer);
    } finally {
      setPending(false);
    }
  };

  const resolveConfirm = async (entry: ThreadEntry, accepted: boolean) => {
    if (pending) return;
    setPending(true);
    try {
      const answer = await session.resolveConfirmation(accepted);
      if (answer) {
        setThread(t => [...t, { id: answer.id, questionLabel: entry.questionLabel, answer }]);
        maybeAutoPlay(answer);
      }
    } finally {
      setPending(false);
    }
  };

  // The bounded interview's taps: a chip pick (or "none of
  // these") and a category pick each resolve the pending ask
  // the same way the confirmation's buttons do — the answer
  // lands in the thread under the original question.
  const resolveChipTap = async (entry: ThreadEntry, placeKey: string | null) => {
    if (pending) return;
    setPending(true);
    try {
      const answer = await session.resolveChip(placeKey);
      if (answer) {
        setThread(t => [...t, { id: answer.id, questionLabel: entry.questionLabel, answer }]);
        maybeAutoPlay(answer);
      }
    } finally {
      setPending(false);
    }
  };

  const resolveCategoryTap = async (entry: ThreadEntry, category: LookupPhotoCategory) => {
    if (pending) return;
    setPending(true);
    try {
      const answer = await session.resolvePhotoCategory(category);
      if (answer) {
        setThread(t => [...t, { id: answer.id, questionLabel: entry.questionLabel, answer }]);
        maybeAutoPlay(answer);
      }
    } finally {
      setPending(false);
    }
  };

  const tapMoreDoor = async (entry: ThreadEntry) => {
    if (pending) return;
    session.noteMoreDoorTapped();
    setGoneDoors(prev => new Set(prev).add(entry.answer.id));
    setPending(true);
    try {
      const answer = await session.askMore();
      if (answer) {
        setThread(t => [
          ...t,
          { id: answer.id, questionLabel: `Tell me more about ${entry.answer.placeName ?? 'this place'}`, answer },
        ]);
        maybeAutoPlay(answer);
      }
    } finally {
      setPending(false);
    }
  };

  const chooseTourMode = (choice: LookupModeChoice) => {
    const mode = lookupChoiceToDeclaredMode(choice);
    session.noteTourStarted(mode);
    setModeAskFor(null);
    props.onStartTour(mode);
  };

  // ---------------------------------------------------------- the share card (Dec 3, 2026, idea #5)

  /**
   * Share one answer as an image: the card is composed from
   * the answer in hand (shareCard.ts) and drawn on a canvas
   * here — on-device, at the tap, nothing uploaded and
   * nothing pre-rendered — then handed to the system share
   * sheet. Where file sharing isn't offered, the same image
   * downloads; where sharing isn't offered at all, the text
   * rides the sheet instead. A dismissed sheet is not a
   * failure and says so nowhere.
   */
  const shareAnswer = async (answer: LookupAnswer) => {
    session.noteAnswerShared();
    const card = composeShareCard(answer);
    try {
      const blob = await drawShareCardBlob(card);
      if (blob) {
        const file = new File([blob], 'ask-miles.png', { type: 'image/png' });
        const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
        if (typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
          await nav.share({ files: [file], title: card.title });
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'ask-miles.png';
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      throw new Error('no canvas');
    } catch {
      try {
        await navigator.share({ title: card.title, text: `${card.title} — ${card.lead}` });
      } catch {
        /* no share surface at all — the answer stands on screen */
      }
    }
  };

  // ---------------------------------------------------------- photo + dictation inputs

  const onPhotoPicked = async (file: File) => {
    try {
      const dataUrl = await reencodePhoto(file);
      const comma = dataUrl.indexOf(',');
      if (comma < 0) return;
      setAttached({
        data: dataUrl.slice(comma + 1),
        mimeType: 'image/jpeg',
        preview: dataUrl,
      });
    } catch {
      /* an unreadable photo simply doesn't attach */
    }
  };

  const tapCamera = () => {
    let seen = false;
    try {
      seen = localStorage.getItem(PHOTO_NOTE_KEY) === '1';
    } catch {
      seen = true;
    }
    if (!seen) {
      setPhotoNote(true);
      try {
        localStorage.setItem(PHOTO_NOTE_KEY, '1');
      } catch {
        /* ignore */
      }
    }
    fileRef.current?.click();
  };

  const toggleDictation = () => {
    if (dictating) {
      dictationRef.current?.stop();
      setDictating(false);
      return;
    }
    setDictationError(null);
    const base = draft;
    const handle = startDictation({
      onText: (text, _isFinal) => {
        dictatedRef.current = true;
        setDraft(base ? `${base.replace(/\s+$/, '')} ${text}` : text);
      },
      onEnd: () => setDictating(false),
      onError: message => setDictationError(message),
    });
    if (handle) {
      dictationRef.current = handle;
      setDictating(true);
    }
  };

  const toggleAudioPref = () => {
    const next: LookupAudioPreference = audioPref === 'audio' ? 'text' : 'audio';
    setAudioPref(next);
    setLookupAudioPreference(localLookupPrefStore, next);
    if (next === 'text') stopAudio(false);
  };

  // ---------------------------------------------------------- render

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={props.onClose}
          className="flex items-center gap-1 rounded-full bg-cream2 px-3 py-2 text-xs font-bold text-ink transition hover:bg-sage/25"
        >
          <ChevronLeft className="h-4 w-4" /> {props.fromTour ? 'Back to tour' : 'Landing'}
        </button>
        <p className="text-base font-extrabold text-ink">Ask Miles</p>
        <div className="flex-1" />
        <button
          type="button"
          onClick={toggleAudioPref}
          aria-pressed={audioPref === 'audio'}
          className="flex items-center gap-1.5 rounded-full bg-cream2 px-3 py-2 text-xs font-bold text-ink transition hover:bg-sage/25"
        >
          {audioPref === 'audio' ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          {audioPref === 'audio' ? 'Hear answers' : 'Read only'}
        </button>
      </div>
      <p className="mt-2 text-center text-xs font-semibold text-inksoft">{placeLine}</p>

      <div className="miles-scroll mt-3 min-h-0 flex-1 pb-2">
        {thread.length === 0 && (
          <div className="mt-6 px-1 text-center">
            <p className="text-sm font-bold text-ink">See something interesting?</p>
            <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-inksoft">
              Ask about anything around you — what it is, its story, where the locals go. Show Miles a
              photo, dictate, or type.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              {STARTER_CHIPS.map(chip => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void submitAsk(chip)}
                  className="rounded-full bg-white/70 px-4 py-2.5 text-sm font-bold text-ink shadow-md shadow-ink/5 transition hover:bg-white"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        )}

        {thread.map(entry => (
          <AnswerCard
            key={entry.id}
            entry={entry}
            audioPhase={audioState?.answerId === entry.answer.id ? audioState.phase : null}
            audioFailed={audioFailedFor === entry.answer.id}
            doorsGone={goneDoors.has(entry.answer.id)}
            modeAskOpen={modeAskFor === entry.answer.id}
            busy={pending}
            onPlay={() => void playAnswer(entry.answer)}
            onConfirm={accepted => void resolveConfirm(entry, accepted)}
            onChip={placeKey => void resolveChipTap(entry, placeKey)}
            onCategory={category => void resolveCategoryTap(entry, category)}
            onMore={() => void tapMoreDoor(entry)}
            onShare={() => void shareAnswer(entry.answer)}
            onTourDoor={() => {
              session.noteTourDoor('tapped');
              setModeAskFor(entry.answer.id);
            }}
            onDismissDoor={() => {
              session.noteTourDoor('dismissed');
              setGoneDoors(prev => new Set(prev).add(entry.answer.id));
            }}
            onModeChoice={choice => chooseTourMode(choice)}
            onModeBack={() => setModeAskFor(null)}
          />
        ))}
        {pending && (
          <p className="mt-3 text-center text-xs font-semibold text-inksoft">Miles is thinking…</p>
        )}
        <div ref={threadEndRef} />
      </div>

      {photoNote && (
        <p className="mb-2 rounded-full bg-sage/20 px-4 py-2 text-center text-[11px] font-bold text-ink">
          Photos are looked at, not kept.
          <button type="button" onClick={() => setPhotoNote(false)} className="ml-2 underline">
            OK
          </button>
        </p>
      )}
      {dictationError && (
        <p className="mb-2 text-center text-[11px] font-semibold text-inksoft">{dictationError}</p>
      )}
      {attached && (
        <div className="mb-2 flex items-center gap-3 rounded-[1.25rem] bg-white/70 p-2 pr-3 shadow-md shadow-ink/5">
          <img src={attached.preview} alt="Attached" className="h-10 w-10 rounded-xl object-cover" />
          <p className="flex-1 text-xs font-semibold text-inksoft">Photo attached — ask about it, or just tap Ask.</p>
          <button
            type="button"
            onClick={() => setAttached(null)}
            aria-label="Remove photo"
            className="rounded-full bg-cream2 p-1.5 text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <form
        onSubmit={e => {
          e.preventDefault();
          void submitAsk(undefined, dictatedRef.current ? 'voice' : 'text');
        }}
        className="w-full"
      >
        <div className="flex items-center gap-2 rounded-full border-2 border-sage/30 bg-white py-1.5 pr-1.5 pl-2">
          <button
            type="button"
            onClick={tapCamera}
            aria-label="Show Miles a photo"
            className="rounded-full bg-cream2 p-2.5 text-ink transition hover:bg-sage/25"
          >
            <Camera className="h-4 w-4" />
          </button>
          {dictationAvailable() && (
            <button
              type="button"
              onClick={toggleDictation}
              aria-label={dictating ? 'Stop dictating' : 'Dictate your question'}
              className={`rounded-full p-2.5 transition ${
                dictating ? 'bg-ink text-cream' : 'bg-cream2 text-ink hover:bg-sage/25'
              }`}
            >
              <Mic className="h-4 w-4" />
            </button>
          )}
          <input
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder={dictating ? 'Listening…' : 'Ask Miles about a place…'}
            className="min-h-[44px] w-full bg-transparent py-2.5 text-sm text-ink placeholder:text-inksoft/50 focus:outline-none"
            maxLength={300}
          />
          <button
            type="submit"
            disabled={pending || (draft.trim().length === 0 && !attached)}
            aria-label="Ask"
            className="rounded-full bg-ink p-2.5 text-cream shadow-md shadow-ink/20 transition enabled:hover:bg-sagedeep disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1.5 text-center text-[11px] text-inksoft">
          Miles does places — the library answers first, live answers say so.
        </p>
      </form>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void onPhotoPicked(file);
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------ one answer

function AnswerCard(props: {
  entry: ThreadEntry;
  audioPhase: 'loading' | 'playing' | null;
  audioFailed: boolean;
  doorsGone: boolean;
  modeAskOpen: boolean;
  busy: boolean;
  onPlay: () => void;
  onConfirm: (accepted: boolean) => void;
  onChip: (placeKey: string | null) => void;
  onCategory: (category: LookupPhotoCategory) => void;
  onMore: () => void;
  onShare: () => void;
  onTourDoor: () => void;
  onDismissDoor: () => void;
  onModeChoice: (choice: LookupModeChoice) => void;
  onModeBack: () => void;
}) {
  const { entry } = props;
  const answer = entry.answer;
  return (
    <div className="mt-3">
      <p className="px-2 text-right text-xs font-bold text-inksoft">{entry.questionLabel}</p>
      <div className="mt-1 rounded-[1.5rem] bg-white/75 p-4 shadow-lg shadow-ink/5">
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{answer.text}</p>

        {answer.path === 'confirm' && (
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={props.busy}
              onClick={() => props.onConfirm(true)}
              className="flex-1 rounded-full bg-ink px-4 py-2.5 text-sm font-bold text-cream transition hover:bg-sagedeep disabled:opacity-40"
            >
              That&rsquo;s the one
            </button>
            <button
              type="button"
              disabled={props.busy}
              onClick={() => props.onConfirm(false)}
              className="flex-1 rounded-full bg-cream2 px-4 py-2.5 text-sm font-bold text-ink transition hover:bg-sage/25 disabled:opacity-40"
            >
              No, something else
            </button>
          </div>
        )}

        {answer.path === 'chips' && answer.chipCandidates && (
          <div className="mt-3 flex flex-col gap-2">
            {answer.chipCandidates.map(candidate => (
              <button
                key={candidate.placeKey}
                type="button"
                disabled={props.busy}
                onClick={() => props.onChip(candidate.placeKey)}
                className="w-full rounded-full bg-ink px-4 py-2.5 text-sm font-bold text-cream transition hover:bg-sagedeep disabled:opacity-40"
              >
                {candidate.placeName}
              </button>
            ))}
            <button
              type="button"
              disabled={props.busy}
              onClick={() => props.onChip(null)}
              className="w-full rounded-full bg-cream2 px-4 py-2.5 text-sm font-bold text-ink transition hover:bg-sage/25 disabled:opacity-40"
            >
              None of these
            </button>
          </div>
        )}

        {answer.path === 'clarify' && answer.clarifyCategories && (
          <div className="mt-3 flex flex-wrap gap-2">
            {answer.clarifyCategories.map(id => {
              const category = LOOKUP_PHOTO_CATEGORIES.find(c => c.id === id);
              return (
                <button
                  key={id}
                  type="button"
                  disabled={props.busy}
                  onClick={() => props.onCategory(id)}
                  className="rounded-full bg-ink px-3.5 py-2 text-sm font-bold text-cream transition hover:bg-sagedeep disabled:opacity-40"
                >
                  {category?.label ?? id}
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {answer.sourceLabel && (
            <span className="rounded-full bg-sage/20 px-2.5 py-1 text-[10px] font-extrabold tracking-wide text-ink uppercase">
              {answer.sourceLabel}
            </span>
          )}
          {answer.placeLink && (
            <a
              href={answer.placeLink}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 rounded-full bg-cream2 px-2.5 py-1 text-[11px] font-bold text-ink transition hover:bg-sage/25"
            >
              <ExternalLink className="h-3 w-3" /> {answer.placeName ?? 'See it on Maps'}
            </a>
          )}
          {answer.audio && (
            <button
              type="button"
              onClick={props.onPlay}
              className="flex items-center gap-1 rounded-full bg-ink px-2.5 py-1 text-[11px] font-bold text-cream transition hover:bg-sagedeep"
            >
              {props.audioPhase === 'playing' ? (
                <Square className="h-3 w-3" />
              ) : (
                <Play className="h-3 w-3" />
              )}
              {props.audioPhase === 'loading'
                ? 'Rendering…'
                : props.audioPhase === 'playing'
                  ? 'Stop'
                  : 'Listen'}
            </button>
          )}
          {(answer.path === 'shelf-audio' ||
            answer.path === 'shelf-condensed' ||
            answer.path === 'places' ||
            answer.path === 'live' ||
            answer.path === 'history') && (
            <button
              type="button"
              onClick={props.onShare}
              className="flex items-center gap-1 rounded-full bg-cream2 px-2.5 py-1 text-[11px] font-bold text-ink transition hover:bg-sage/25"
            >
              <Share2 className="h-3 w-3" /> Share
            </button>
          )}
          {props.audioFailed && (
            <span className="text-[11px] font-semibold text-inksoft">Audio unavailable — the text stands.</span>
          )}
        </div>

        {!props.doorsGone && answer.showMoreDoor && (
          <button
            type="button"
            disabled={props.busy}
            onClick={props.onMore}
            className="mt-3 w-full rounded-full bg-cream2 px-4 py-2.5 text-sm font-bold text-ink transition hover:bg-sage/25 disabled:opacity-40"
          >
            More about this place
          </button>
        )}

        {!props.doorsGone && answer.showTourDoor && !props.modeAskOpen && (
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={props.onTourDoor}
              className="flex-1 rounded-full bg-ink px-4 py-2.5 text-sm font-bold text-cream shadow-md shadow-ink/15 transition hover:bg-sagedeep"
            >
              Want the tour from here?
            </button>
            <button
              type="button"
              onClick={props.onDismissDoor}
              aria-label="Not now"
              className="rounded-full bg-cream2 p-2 text-ink transition hover:bg-sage/25"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {props.modeAskOpen && (
          <div className="mt-3 rounded-[1.25rem] bg-cream2/70 p-3">
            <p className="text-center text-xs font-bold text-ink">How are you riding?</p>
            <div className="mt-2 flex gap-2">
              {(
                [
                  ['walking', 'Walking'],
                  ['passenger', 'Passenger'],
                  ['driving', 'Driving'],
                ] as [LookupModeChoice, string][]
              ).map(([choice, label]) => (
                <button
                  key={choice}
                  type="button"
                  onClick={() => props.onModeChoice(choice)}
                  className="flex-1 rounded-full bg-ink px-2 py-2.5 text-sm font-bold text-cream transition hover:bg-sagedeep"
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={props.onModeBack}
              className="mt-2 w-full py-1 text-center text-[11px] font-bold text-inksoft underline underline-offset-2"
            >
              Not now
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ the share card's drawing

/**
 * Draw the share card (1200×630) on a canvas and return it
 * as a PNG blob. Pure drawing: the card's text comes from
 * shareCard.ts's composition of the actual answer; the
 * palette is the app's own (cream ground, ink text, sage
 * band). No image assets, no network — the brand is type.
 */
async function drawShareCardBlob(card: ShareCardData): Promise<Blob | null> {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#f3ede1';
    ctx.fillRect(0, 0, 1200, 630);
    ctx.fillStyle = '#6d8a63';
    ctx.fillRect(0, 0, 1200, 14);
    ctx.fillStyle = '#15222d';
    ctx.textBaseline = 'top';

    const wrap = (text: string, maxWidth: number): string[] => {
      const words = text.split(/\s+/);
      const lines: string[] = [];
      let line = '';
      for (const word of words) {
        const trial = line ? `${line} ${word}` : word;
        if (ctx.measureText(trial).width > maxWidth && line) {
          lines.push(line);
          line = word;
        } else {
          line = trial;
        }
      }
      if (line) lines.push(line);
      return lines;
    };

    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillStyle = '#4f6b47';
    ctx.fillText('MILES', 72, 56);

    ctx.font = '800 68px system-ui, sans-serif';
    ctx.fillStyle = '#15222d';
    const titleLines = wrap(card.title, 1056).slice(0, 2);
    titleLines.forEach((line, i) => ctx.fillText(line, 72, 110 + i * 80));

    ctx.font = '400 37px system-ui, sans-serif';
    ctx.fillStyle = '#3d4c59';
    const leadStart = 110 + titleLines.length * 80 + 26;
    wrap(card.lead, 1056)
      .slice(0, 5)
      .forEach((line, i) => ctx.fillText(line, 72, leadStart + i * 52));

    if (card.sourceLabel) {
      ctx.font = '700 26px system-ui, sans-serif';
      ctx.fillStyle = '#4f6b47';
      ctx.fillText(card.sourceLabel.toUpperCase(), 72, 520);
    }
    ctx.font = '600 26px system-ui, sans-serif';
    ctx.fillStyle = '#3d4c59';
    ctx.fillText(card.footer, 72, 562);

    return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ photo handling

/**
 * Re-encode a picked photo through a canvas (max 1024 px,
 * JPEG): the payload the vision call carries, with EXIF left
 * behind as a side effect. Falls back to the raw file read —
 * either way the image lives only in this session's memory
 * (spec §7: the promise is that the app keeps no copy).
 */
async function reencodePhoto(file: File): Promise<string> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('photo read failed'));
      reader.readAsDataURL(file);
    });
  }
}
