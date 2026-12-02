// Speech input for the lookup seat (Dec 2, 2026): dictation
// of a written question via the platform speech-to-text (Web
// Speech API). This is NOT the hold-to-talk surface removed
// Oct 29, 2026 — that removal was an in-tour decision, and the
// seat is a parked, phone-in-hand surface: dictation fills the
// ask box as visible, editable text, and the walker taps Ask.
// Voice here never bypasses the visible question (lookup spec
// §2 — the distinction is load-bearing and kept deliberately).
//
// The wrapper is feature-detected and fail-soft: where the
// platform offers no recognition, the seat simply hides the
// microphone and the ask box stands on its own.

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function recognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** True where the platform offers speech recognition at all. */
export function dictationAvailable(): boolean {
  return recognitionCtor() !== null;
}

export interface DictationHandle {
  stop(): void;
}

/**
 * Start one dictation pass. Interim results stream into
 * onText as the walker's words land (the box shows them
 * forming); the final transcript arrives with isFinal true.
 * onEnd fires exactly once, however the pass ends.
 */
export function startDictation(opts: {
  onText: (text: string, isFinal: boolean) => void;
  onEnd: () => void;
  onError: (message: string) => void;
}): DictationHandle | null {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  let recognition: SpeechRecognitionLike;
  try {
    recognition = new Ctor();
  } catch {
    return null;
  }
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    opts.onEnd();
  };
  recognition.lang = 'en-US';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onresult = event => {
    let transcript = '';
    let isFinal = false;
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      transcript += result[0]?.transcript ?? '';
      if (result.isFinal) isFinal = true;
    }
    if (transcript) opts.onText(transcript, isFinal);
  };
  recognition.onend = end;
  recognition.onerror = event => {
    if (event.error && event.error !== 'aborted') {
      opts.onError(
        event.error === 'not-allowed'
          ? 'Microphone is off for this site — type your question instead.'
          : "I didn't catch that — try again, or type it.",
      );
    }
    end();
  };
  try {
    recognition.start();
  } catch {
    return null;
  }
  return {
    stop() {
      try {
        recognition.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}
