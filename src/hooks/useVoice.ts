import { useCallback, useEffect, useRef, useState } from 'react';
import { getSpeechLocale, isIndicLanguage } from '../utils/i18n';
import type { Language } from '../types';

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onnomatch?: (() => void) | null;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
};

const DEVANAGARI_RE = /[\u0900-\u097F]/;

const DEVANAGARI_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  'ा': 'aa',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  '्': '',
};

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'ny',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  क़: 'q',
  ख़: 'kh',
  ग़: 'g',
  ज़: 'z',
  ड़: 'r',
  ढ़: 'rh',
  फ़: 'f',
};

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

/**
 * Lightweight Devanagari -> phonetic Hinglish/Roman transliterator.
 * Used ONLY when a device lacks an Indic/Hindi TTS voice and falls back to an English/Indian-English voice,
 * so Hindi & Bhojpuri text is still spoken audibly and clearly within 1-2 seconds instead of staying silent.
 */
function devanagariToPhonetic(input: string): string {
  if (!DEVANAGARI_RE.test(input)) return input;
  const chars = Array.from(input);
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (DEVANAGARI_DIGITS[ch]) {
      out += DEVANAGARI_DIGITS[ch];
      continue;
    }
    if (ch === '।') {
      out += '. ';
      continue;
    }
    if (ch === 'ं' || ch === 'ँ') {
      out += 'n';
      continue;
    }
    if (ch === 'ः') {
      out += 'h';
      continue;
    }
    if (ch === '़') {
      continue;
    }
    if (DEVANAGARI_VOWELS[ch]) {
      out += DEVANAGARI_VOWELS[ch];
      continue;
    }
    if (DEVANAGARI_CONSONANTS[ch]) {
      let base = DEVANAGARI_CONSONANTS[ch];
      let next = chars[i + 1];
      // Handle nukta combinations (क़, ख़, ग़, ज़, ड़, ढ़, फ़)
      if (next === '़') {
        if (ch === 'ज') base = 'z';
        else if (ch === 'फ') base = 'f';
        else if (ch === 'ड') base = 'r';
        else if (ch === 'ढ') base = 'rh';
        i++;
        next = chars[i + 1];
      }
      if (next && next in DEVANAGARI_MATRAS) {
        out += base + DEVANAGARI_MATRAS[next];
        i++;
      } else {
        // Add inherent 'a' unless at word end
        const isWordEnd = !next || /[\s.,!?;:\-–—·()[\]/।]/.test(next);
        out += isWordEnd ? base : `${base}a`;
      }
      continue;
    }
    out += ch;
  }

  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Splits long text into fast-starting spoken chunks so the first phrase begins speaking in <500ms.
 */
function splitIntoFastChunks(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= 110) return [cleaned];

  const rawParts = cleaned
    .split(/(?<=[।.!?\n—·])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const part of rawParts) {
    if (part.length <= 120) {
      chunks.push(part);
    } else {
      const subParts = part.split(/,\s*/).filter(Boolean);
      let buf = '';
      for (const s of subParts) {
        if (!buf) {
          buf = s;
        } else if (buf.length + s.length + 2 <= 115) {
          buf = `${buf}, ${s}`;
        } else {
          chunks.push(buf);
          buf = s;
        }
      }
      if (buf) chunks.push(buf);
    }
  }
  return chunks.length ? chunks : [cleaned];
}

function isIndicVoice(voice: SpeechSynthesisVoice | null): boolean {
  if (!voice) return false;
  const vl = voice.lang.toLowerCase().replace('_', '-');
  const prefix = vl.split('-')[0];
  return [
    'hi',
    'mr',
    'bn',
    'ta',
    'te',
    'kn',
    'ml',
    'gu',
    'pa',
    'or',
    'as',
    'ur',
    'ne',
    'bho',
    'mai',
  ].includes(prefix);
}

function isHindiVoice(voice: SpeechSynthesisVoice): boolean {
  const normLang = (voice.lang || '').toLowerCase().replace('_', '-');
  const name = (voice.name || '').toLowerCase();
  return (
    normLang === 'hi-in' ||
    normLang === 'hi' ||
    normLang.startsWith('hi-') ||
    name.includes('hindi') ||
    name.includes('हिन्दी') ||
    name.includes('हिंदी')
  );
}

/**
 * Picks primary & fallback voices:
 * - Prioritizes hi-IN / Hindi voice (exact hi-IN first, then any Hindi voice, preferring on-device localService).
 * - If no Hindi voice is found, falls back to the browser's default available voice (v.default), then first available voice.
 */
function pickVoiceCandidates(
  voices: SpeechSynthesisVoice[],
  lang: Language
): { primary: SpeechSynthesisVoice | null; localFallback: SpeechSynthesisVoice | null } {
  if (!voices.length) return { primary: null, localFallback: null };

  const targetLocale = getSpeechLocale(lang).toLowerCase().replace('_', '-');
  const targetPrefix = targetLocale.split('-')[0];
  const norm = (v: SpeechSynthesisVoice) => (v.lang || '').toLowerCase().replace('_', '-');
  const localOnly = voices.filter((v) => v.localService);

  const findHindiIn = (pool: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null => {
    const exactHiIn = pool.find((v) => norm(v) === 'hi-in');
    if (exactHiIn) return exactHiIn;
    const anyHi = pool.find((v) => isHindiVoice(v));
    if (anyHi) return anyHi;
    return null;
  };

  const findExactLangIn = (pool: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null => {
    const exact = pool.find((v) => norm(v) === targetLocale);
    if (exact) return exact;
    const prefix = pool.find((v) => norm(v) === targetPrefix || norm(v).startsWith(`${targetPrefix}-`));
    if (prefix) return prefix;
    return null;
  };

  const defaultAvailable =
    voices.find((v) => v.default) ||
    localOnly.find((v) => v.default) ||
    localOnly[0] ||
    voices[0] ||
    null;

  // Priority 1: hi-IN / Hindi voice (or exact selected regional/English voice when not hi/bho/mai, with hi-IN priority for Hindi/Indic)
  const hindiLocal = findHindiIn(localOnly);
  const hindiAny = hindiLocal || findHindiIn(voices);

  let primary: SpeechSynthesisVoice | null = null;
  if (lang === 'en') {
    primary =
      findExactLangIn(localOnly) ||
      findExactLangIn(voices) ||
      hindiAny ||
      defaultAvailable;
  } else if (targetPrefix === 'hi') {
    // Hindi / Bhojpuri / Maithili: strictly prioritize hi-IN / Hindi first, then default available voice
    primary = hindiAny || defaultAvailable;
  } else {
    // Other Indian languages: match exact language if present, else hi-IN / Hindi, else default available voice
    primary =
      findExactLangIn(localOnly) ||
      findExactLangIn(voices) ||
      hindiAny ||
      defaultAvailable;
  }

  const localFallback =
    hindiLocal ||
    localOnly.find((v) => v.default) ||
    defaultAvailable ||
    localOnly[0] ||
    voices[0] ||
    null;

  return { primary, localFallback };
}

function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    Boolean(window.speechSynthesis) &&
    typeof window.speechSynthesis.speak === 'function' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

function loadAvailableVoices(
  synth: SpeechSynthesis,
  cached: SpeechSynthesisVoice[],
  timeoutMs = 350
): Promise<SpeechSynthesisVoice[]> {
  try {
    const immediate = synth.getVoices();
    if (immediate && immediate.length > 0) {
      return Promise.resolve(immediate);
    }
  } catch {
    // ignore
  }
  if (cached.length > 0) {
    return Promise.resolve(cached);
  }

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    let pollTimer: number | null = null;
    let maxTimer: number | null = null;

    const finish = (list: SpeechSynthesisVoice[]) => {
      if (settled) return;
      settled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (maxTimer !== null) window.clearTimeout(maxTimer);
      try {
        synth.removeEventListener?.('voiceschanged', handleVoicesChanged);
      } catch {
        // ignore
      }
      resolve(list);
    };

    const tryRead = () => {
      try {
        const list = synth.getVoices();
        if (list && list.length > 0) {
          finish(list);
        }
      } catch {
        // ignore
      }
    };

    const handleVoicesChanged = () => {
      tryRead();
    };

    try {
      synth.addEventListener?.('voiceschanged', handleVoicesChanged);
    } catch {
      // ignore
    }

    pollTimer = window.setInterval(tryRead, 50);
    maxTimer = window.setTimeout(() => {
      try {
        finish(synth.getVoices() || []);
      } catch {
        finish([]);
      }
    }, timeoutMs);
  });
}

export function useVoice(lang: Language) {
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const stoppedByUserRef = useRef(false);
  const gotFinalResultRef = useRef(false);
  const lastTranscriptRef = useRef('');
  const listenTimeoutRef = useRef<number | null>(null);
  const startWatchdogRef = useRef<number | null>(null);
  const recognitionStartedRef = useRef(false);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const activeUtteranceIdRef = useRef(0);
  // Keep strong ref to active utterance so Chromium GC never silently drops onstart/onend callbacks
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const resumeIntervalRef = useRef<number | null>(null);
  const watchdogTimerRef = useRef<number | null>(null);
  const deferTimerRef = useRef<number | null>(null);
  const isIndic = isIndicLanguage(lang);

  const clearTimers = useCallback(() => {
    if (resumeIntervalRef.current !== null) {
      window.clearInterval(resumeIntervalRef.current);
      resumeIntervalRef.current = null;
    }
    if (watchdogTimerRef.current !== null) {
      window.clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
    if (deferTimerRef.current !== null) {
      window.clearTimeout(deferTimerRef.current);
      deferTimerRef.current = null;
    }
  }, []);

  // Pre-load & cache device TTS voices on mount and on first user interaction for <1s instant playback
  useEffect(() => {
    if (!isSpeechSynthesisSupported()) return;
    const synth = window.speechSynthesis;

    const loadVoices = () => {
      try {
        const list = synth.getVoices();
        if (list && list.length > 0) {
          voicesRef.current = list;
        }
      } catch {
        // ignore
      }
    };

    loadVoices();
    try {
      synth.addEventListener?.('voiceschanged', loadVoices);
    } catch {
      // ignore
    }
    const prevOnVoicesChanged = synth.onvoiceschanged;
    synth.onvoiceschanged = (ev) => {
      loadVoices();
      if (typeof prevOnVoicesChanged === 'function') {
        prevOnVoicesChanged.call(synth, ev);
      }
    };

    // Warm up voice list after first pointer/touch gesture (helps Android WebView & iOS Safari)
    const warmUpOnce = () => {
      loadVoices();
      window.removeEventListener('pointerdown', warmUpOnce);
      window.removeEventListener('touchstart', warmUpOnce);
    };
    window.addEventListener('pointerdown', warmUpOnce, { passive: true });
    window.addEventListener('touchstart', warmUpOnce, { passive: true });

    return () => {
      try {
        synth.removeEventListener?.('voiceschanged', loadVoices);
      } catch {
        // ignore
      }
      if (synth.onvoiceschanged) {
        synth.onvoiceschanged = prevOnVoicesChanged ?? null;
      }
      window.removeEventListener('pointerdown', warmUpOnce);
      window.removeEventListener('touchstart', warmUpOnce);
      clearTimers();
      if (listenTimeoutRef.current !== null) {
        window.clearTimeout(listenTimeoutRef.current);
        listenTimeoutRef.current = null;
      }
      if (startWatchdogRef.current !== null) {
        window.clearTimeout(startWatchdogRef.current);
        startWatchdogRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort?.();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, [clearTimers]);

  const speak = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      if (!isSpeechSynthesisSupported()) {
        setVoiceError(
          isIndic
            ? 'इस ब्राउज़र में बोलकर सुनाने (TTS) की सुविधा उपलब्ध नहीं है।'
            : 'Text-to-Speech is not available in this browser.'
        );
        return;
      }

      const synth = window.speechSynthesis;
      clearTimers();
      setVoiceError(null);
      setIsSpeaking(true);

      const myId = ++activeUtteranceIdRef.current;

      const startWithVoices = (voicesList: SpeechSynthesisVoice[]) => {
        if (activeUtteranceIdRef.current !== myId) return;
        try {
          if (voicesList.length > 0) {
            voicesRef.current = voicesList;
          }

          const { primary, localFallback } = pickVoiceCandidates(voicesRef.current, lang);
          const targetLocale = getSpeechLocale(lang);
          const chunks = splitIntoFastChunks(text);

          /**
           * stage 0: hi-IN / Hindi priority voice (or default available voice if Hindi not available)
           * stage 1: fast local / default fallback voice (if stage 0 stalls > 800ms)
           * stage 2: unpinned browser default utterance with hi-IN / target lang
           */
          const speakChunkAt = (chunkIdx: number, stage: 0 | 1 | 2) => {
            if (activeUtteranceIdRef.current !== myId) return;
            if (chunkIdx >= chunks.length) {
              clearTimers();
              activeUtteranceRef.current = null;
              setIsSpeaking(false);
              return;
            }

            const rawChunk = chunks[chunkIdx];
            let chosenVoice: SpeechSynthesisVoice | null = null;
            let chosenLang = targetLocale;

            if (stage === 0 && primary) {
              chosenVoice = primary;
              chosenLang = primary.lang || targetLocale;
            } else if (stage === 1 && localFallback) {
              chosenVoice = localFallback;
              chosenLang = localFallback.lang || 'hi-IN';
            } else {
              chosenVoice = null;
              chosenLang = lang === 'en' ? 'en-IN' : 'hi-IN';
            }

            // If the chosen fallback voice does not support Devanagari/Indic script,
            // transliterate Devanagari to clean phonetic Roman so the default voice still speaks audibly.
            const needsPhonetic =
              DEVANAGARI_RE.test(rawChunk) &&
              Boolean(chosenVoice && !isIndicVoice(chosenVoice) && !isHindiVoice(chosenVoice));

            const spokenText = needsPhonetic ? devanagariToPhonetic(rawChunk) : rawChunk;
            const utterance = new SpeechSynthesisUtterance(spokenText);
            if (chosenVoice) {
              utterance.voice = chosenVoice;
              utterance.lang = chosenVoice.lang || chosenLang;
            } else {
              utterance.lang = chosenLang;
            }
            utterance.rate = 1.0;
            utterance.pitch = 1.0;
            utterance.volume = 1.0;

            activeUtteranceRef.current = utterance;
            let started = false;

            utterance.onstart = () => {
              started = true;
              if (watchdogTimerRef.current !== null) {
                window.clearTimeout(watchdogTimerRef.current);
                watchdogTimerRef.current = null;
              }
              if (activeUtteranceIdRef.current === myId) {
                setIsSpeaking(true);
              }
            };

            utterance.onend = () => {
              if (activeUtteranceIdRef.current !== myId) return;
              if (watchdogTimerRef.current !== null) {
                window.clearTimeout(watchdogTimerRef.current);
                watchdogTimerRef.current = null;
              }
              if (chunkIdx + 1 < chunks.length) {
                speakChunkAt(chunkIdx + 1, stage);
              } else {
                clearTimers();
                activeUtteranceRef.current = null;
                setIsSpeaking(false);
              }
            };

            utterance.onerror = () => {
              if (activeUtteranceIdRef.current !== myId) return;
              if (!started && stage < 2) {
                if (watchdogTimerRef.current !== null) {
                  window.clearTimeout(watchdogTimerRef.current);
                  watchdogTimerRef.current = null;
                }
                try {
                  synth.cancel();
                } catch {
                  // ignore
                }
                deferTimerRef.current = window.setTimeout(() => {
                  speakChunkAt(chunkIdx, (stage + 1) as 1 | 2);
                }, 30);
                return;
              }
              clearTimers();
              activeUtteranceRef.current = null;
              setIsSpeaking(false);
            };

            if (synth.paused) {
              synth.resume();
            }
            synth.speak(utterance);

            if (chunkIdx === 0 && stage < 2) {
              watchdogTimerRef.current = window.setTimeout(() => {
                if (!started && activeUtteranceIdRef.current === myId) {
                  try {
                    synth.cancel();
                  } catch {
                    // ignore
                  }
                  deferTimerRef.current = window.setTimeout(() => {
                    speakChunkAt(0, (stage + 1) as 1 | 2);
                  }, 25);
                }
              }, 800);
            }

            // Guard against Chromium silently pausing speech after ~14 seconds
            if (resumeIntervalRef.current === null) {
              resumeIntervalRef.current = window.setInterval(() => {
                if (activeUtteranceIdRef.current !== myId) {
                  clearTimers();
                  return;
                }
                if (synth.paused) {
                  synth.resume();
                } else if (!synth.speaking && !synth.pending && started) {
                  clearTimers();
                  activeUtteranceRef.current = null;
                  setIsSpeaking(false);
                }
              }, 4000);
            }
          };

          if (synth.speaking || synth.pending) {
            synth.cancel();
            deferTimerRef.current = window.setTimeout(() => speakChunkAt(0, 0), 35);
          } else {
            speakChunkAt(0, 0);
          }
        } catch {
          clearTimers();
          activeUtteranceRef.current = null;
          setIsSpeaking(false);
        }
      };

      // Check voices immediately first (keeps synchronous user-gesture playback when voices are ready)
      let immediateVoices: SpeechSynthesisVoice[] = [];
      try {
        immediateVoices = synth.getVoices() || [];
      } catch {
        immediateVoices = [];
      }

      if (immediateVoices.length > 0) {
        startWithVoices(immediateVoices);
      } else if (voicesRef.current.length > 0) {
        startWithVoices(voicesRef.current);
      } else {
        void loadAvailableVoices(synth, voicesRef.current, 350).then((loaded) => {
          startWithVoices(loaded);
        });
      }
    },
    [lang, isIndic, clearTimers]
  );

  const stopSpeaking = useCallback(() => {
    activeUtteranceIdRef.current += 1;
    clearTimers();
    activeUtteranceRef.current = null;
    if (isSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setIsSpeaking(false);
  }, [clearTimers]);

  const clearListenTimer = useCallback(() => {
    if (listenTimeoutRef.current !== null) {
      window.clearTimeout(listenTimeoutRef.current);
      listenTimeoutRef.current = null;
    }
    if (startWatchdogRef.current !== null) {
      window.clearTimeout(startWatchdogRef.current);
      startWatchdogRef.current = null;
    }
  }, []);

  const startListening = useCallback(
    (onTranscript: (text: string) => void) => {
      setVoiceError(null);
      setInterimTranscript('');
      stoppedByUserRef.current = false;
      gotFinalResultRef.current = false;
      recognitionStartedRef.current = false;
      lastTranscriptRef.current = '';
      clearListenTimer();

      // Stop any active speech playback first so speaker audio doesn't conflict with the mic
      stopSpeaking();

      // Cleanly close any stale recognition instance before starting a new one
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onstart = null;
          recognitionRef.current.onresult = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.onend = null;
          recognitionRef.current.abort?.();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }

      const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
      const isAndroidWebView =
        /\bAndroid\b/i.test(ua) && (/\bwv\b|; wv\)/i.test(ua) || /Version\/\d+\.\d+/i.test(ua));

      // Optional native Android APK / WebView voice search bridge if wrapper exposes one
      try {
        const w = window as unknown as Record<string, any>;
        const nativeBridge = w.DafaiBazaarVoice || w.AndroidVoice;
        if (nativeBridge && typeof nativeBridge.startVoiceSearch === 'function') {
          w.__onDafaiBazaarVoiceResult = (spoken: string) => {
            const clean = String(spoken || '').trim();
            setIsListening(false);
            if (clean) onTranscript(clean);
          };
          setIsListening(true);
          nativeBridge.startVoiceSearch(getSpeechLocale(lang) || 'hi-IN');
          return;
        }
      } catch {
        // Fall through to Web Speech API
      }

      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        setVoiceError(
          lang === 'bho'
            ? 'माइक खाली सुरक्षित (HTTPS) लिंक पर काम करेला। कृपया नीचे "टाइप करें" से खोजीं।'
            : isIndic
            ? 'माइक्रोफ़ोन केवल सुरक्षित (HTTPS) ब्राउज़र लिंक पर काम करता है। कृपया "टाइप करें" बटन दबाकर सीधे खोजें।'
            : 'Microphone requires a secure (HTTPS) connection. Tap "Type Instead" to search directly.'
        );
        return;
      }

      const SpeechRec = (
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      ) as SpeechRecognitionCtor | undefined;

      if (!SpeechRec) {
        setVoiceError(
          isAndroidWebView
            ? lang === 'bho'
              ? 'ई Android ऐप (WebView) में बोलकर खोज उपलब्ध नइखे। आप Chrome ब्राउज़र में खोलीं भा नीचे "टाइप करें" से तुरंत खोजीं।'
              : isIndic
              ? 'इस Android APK/WebView में बोलकर खोज समर्थित नहीं है। कृपया Chrome ब्राउज़र में खोलें या नीचे "टाइप करें" से तुरंत खोजें।'
              : 'Voice search is not supported inside this Android WebView/APK. Open in Chrome or tap "Type Instead" below.'
            : lang === 'bho'
            ? 'ई ब्राउज़र में बोल के खोजे के सुविधा नइखे। आप Chrome में खोलीं भा नीचे "टाइप करें" से खोजीं।'
            : isIndic
            ? 'इस ब्राउज़र में वॉइस सर्च समर्थित नहीं है। कृपया Google Chrome में खोलें या नीचे "टाइप करें" से सीधे खोजें।'
            : 'Voice search is not supported in this browser. Open in Chrome or tap "Type Instead" to search.'
        );
        return;
      }

      const launchRecognition = (locale: string, isFallbackAttempt: boolean) => {
        try {
          const rec = new SpeechRec();
          rec.lang = locale;
          rec.interimResults = true;
          rec.maxAlternatives = 3;
          rec.continuous = false;

          rec.onstart = () => {
            recognitionStartedRef.current = true;
            if (startWatchdogRef.current !== null) {
              window.clearTimeout(startWatchdogRef.current);
              startWatchdogRef.current = null;
            }
            setIsListening(true);
            setVoiceError(null);
          };

          rec.onresult = (event: any) => {
            recognitionStartedRef.current = true;
            clearListenTimer();
            let finalText = '';
            let interimText = '';
            const results = event?.results;
            if (results && typeof results.length === 'number') {
              for (let i = 0; i < results.length; i++) {
                const res = results[i];
                const chunk = String(res?.[0]?.transcript || '').trim();
                if (!chunk) continue;
                if (res.isFinal) {
                  finalText = finalText ? `${finalText} ${chunk}` : chunk;
                } else {
                  interimText = interimText ? `${interimText} ${chunk}` : chunk;
                }
              }
            }
            const combined = (finalText || interimText).trim();
            if (combined) {
              lastTranscriptRef.current = combined;
              setInterimTranscript(combined);
            }
            if (finalText) {
              gotFinalResultRef.current = true;
              onTranscript(finalText);
            }
          };

          rec.onnomatch = () => {
            setVoiceError(
              lang === 'bho'
                ? 'शब्द साफ़ नइखे पहचानाइल। दुबारा साफ़ बोलीं भा "टाइप करें" पर टैप करीं।'
                : isIndic
                ? 'शब्द साफ़ पहचाने नहीं जा सके। कृपया दोबारा साफ़ बोलें या "टाइप करें" से खोजें।'
                : 'Speech could not be recognized clearly. Try speaking again or tap "Type Instead".'
            );
          };

          rec.onerror = (event: any) => {
            clearListenTimer();
            const code = String(event?.error || '');

            // If user manually clicked "Stop", do not display an error banner
            if (code === 'aborted' && stoppedByUserRef.current) {
              setIsListening(false);
              return;
            }

            // Retry once with hi-IN if regional locale (e.g. bho-IN) isn't supported by browser engine
            if (code === 'language-not-supported' && !isFallbackAttempt && locale !== 'hi-IN') {
              launchRecognition('hi-IN', true);
              return;
            }

            setIsListening(false);
            setInterimTranscript('');

            if (code === 'not-allowed' || code === 'service-not-allowed') {
              setVoiceError(
                isAndroidWebView
                  ? lang === 'bho'
                    ? 'Android ऐप/WebView में माइक के अनुमति बंद बा। फ़ोन सेटिंग्स → Apps → Permissions → Microphone चालू करीं, भा "टाइप करें" से तुरंत खोजीं।'
                    : isIndic
                    ? 'Android ऐप/WebView में माइक्रोफ़ोन अनुमति बंद है। फ़ोन सेटिंग्स → Apps → Permissions → Microphone चालू करें (या Chrome में खोलें), अथवा नीचे "टाइप करें" से तुरंत खोजें।'
                    : 'Microphone permission is blocked in this Android APK/WebView. Allow Microphone in Phone Settings → Apps → Permissions (or open in Chrome), or tap "Type Instead".'
                  : lang === 'bho'
                  ? 'माइक के अनुमति बंद बा। ब्राउज़र के ऊपर लॉक आइकन / सेटिंग्स में Microphone अनुमति दीं, भा "टाइप करें" से खोजीं।'
                  : isIndic
                  ? 'माइक्रोफ़ोन की अनुमति नहीं मिली। ब्राउज़र सेटिंग्स (ऊपर लॉक आइकन) में इस साइट के लिए Microphone को Allow करें, या "टाइप करें" से सीधे खोजें।'
                  : 'Microphone permission was denied. Allow Microphone in your browser site settings, or tap "Type Instead".'
              );
            } else if (code === 'audio-capture') {
              setVoiceError(
                lang === 'bho'
                  ? 'माइक्रोफ़ोन नइखे मिलल भा दोसर ऐप माइक चला रहल बा। दुबारा कोशिश करीं भा "टाइप करें" से खोजीं।'
                  : isIndic
                  ? 'माइक्रोफ़ोन उपलब्ध नहीं है या किसी अन्य ऐप में उपयोग हो रहा है। अन्य ऐप बंद करके दोबारा कोशिश करें या "टाइप करें" चुनें।'
                  : 'Microphone not detected or busy in another app. Close other apps and retry, or tap "Type Instead".'
              );
            } else if (code === 'no-speech') {
              setVoiceError(
                lang === 'bho'
                  ? 'कवनो आवाज़ नइखे सुनाइल। माइक के नजदीक साफ़ बोलीं भा "टाइप करें" से खोजीं।'
                  : isIndic
                  ? 'कोई आवाज़ सुनाई नहीं दी। कृपया माइक्रोफ़ोन के पास साफ़ बोलें और "दोबारा कोशिश करें", या "टाइप करें" चुनें।'
                  : 'No speech detected. Speak clearly closer to the mic and retry, or tap "Type Instead".'
              );
            } else if (code === 'network') {
              setVoiceError(
                lang === 'bho'
                  ? 'इंटरनेट कमजोर बा। बोलकर खोजे खातिर इंटरनेट जरूरी बा — आप "टाइप करें" से सीधे खोज सकीले।'
                  : isIndic
                  ? 'इंटरनेट कनेक्शन कमजोर या बंद है। वॉइस सर्च के लिए इंटरनेट ज़रूरी है — आप "टाइप करें" से सीधे खोज सकते हैं।'
                  : 'Network issue during voice search. Check your internet connection or tap "Type Instead".'
              );
            } else {
              setVoiceError(
                isAndroidWebView
                  ? lang === 'bho'
                    ? 'Android ऐप/WebView में वॉइस सर्च शुरू नइखे हो सकल। कृपया Chrome में खोलीं भा नीचे "टाइप करें" से खोजीं।'
                    : isIndic
                    ? 'Android APK/WebView में वॉइस सेवा उपलब्ध नहीं है या अनुमति रुकी हुई है। कृपया Chrome में खोलें या नीचे "टाइप करें" से तुरंत खोजें।'
                    : 'Voice recognition could not run in this Android WebView/APK. Open in Chrome or tap "Type Instead".'
                  : lang === 'bho'
                  ? 'बोलकर खोज पूरा नइखे हो सकल। कृपया माइक अनुमति जाँचीं, दुबारा बोलीं भा "टाइप करें" चुनीं।'
                  : isIndic
                  ? 'वॉइस सर्च पूरा नहीं हो सका। कृपया ब्राउज़र/Android माइक्रोफ़ोन अनुमति जाँचें, दोबारा कोशिश करें या "टाइप करें" चुनें।'
                  : 'Voice search could not complete. Check browser/Android microphone permission, retry, or tap "Type Instead".'
              );
            }
          };

          rec.onend = () => {
            clearListenTimer();
            setIsListening(false);
            // Android Chrome sometimes ends without marking isFinal=true; still apply heard speech!
            if (!gotFinalResultRef.current && lastTranscriptRef.current) {
              const recovered = lastTranscriptRef.current;
              gotFinalResultRef.current = true;
              onTranscript(recovered);
            }
            setInterimTranscript('');
            recognitionRef.current = null;
          };

          recognitionRef.current = rec;
          setIsListening(true);

          // Startup watchdog: if Android WebView/APK silently blocks start() without firing onstart/onerror, fail gracefully in 3.8s
          startWatchdogRef.current = window.setTimeout(() => {
            if (!recognitionStartedRef.current && !gotFinalResultRef.current && !stoppedByUserRef.current) {
              try {
                rec.abort?.();
              } catch {
                // ignore
              }
              recognitionRef.current = null;
              setIsListening(false);
              setInterimTranscript('');
              setVoiceError(
                isAndroidWebView
                  ? isIndic
                    ? 'Android ऐप/WebView में माइक्रोफ़ोन अनुमति या Google वॉइस सेवा सक्रिय नहीं है। कृपया App Permissions में Microphone चालू करें या "टाइप करें" से तुरंत खोजें।'
                    : 'Microphone permission or Google Speech service is unavailable in this Android APK/WebView. Enable Microphone in App Permissions or tap "Type Instead".'
                  : isIndic
                  ? 'माइक्रोफ़ोन शुरू होने में देरी हुई। कृपया ब्राउज़र/फ़ोन की माइक्रोफ़ोन अनुमति जाँचें, दोबारा कोशिश करें या "टाइप करें" से खोजें।'
                  : 'Microphone did not start in time. Please check browser/device microphone permission, retry, or tap "Type Instead".'
              );
            }
          }, 3800);

          // Overall safety timeout so mobile browsers never get stuck in listening state
          listenTimeoutRef.current = window.setTimeout(() => {
            try {
              rec.stop();
            } catch {
              setIsListening(false);
            }
          }, 12000);

          // Invoke synchronously inside user click/tap gesture so Android & iOS prompt cleanly!
          rec.start();
        } catch {
          clearListenTimer();
          setIsListening(false);
          setInterimTranscript('');
          setVoiceError(
            isAndroidWebView
              ? isIndic
                ? 'इस Android APK/WebView में वॉइस सर्च शुरू नहीं हो सका। कृपया App Permissions में Microphone अनुमति दें या "टाइप करें" से खोजें।'
                : 'Could not start voice search in this Android WebView/APK. Allow Microphone in App Permissions or tap "Type Instead".'
              : lang === 'bho'
              ? 'वॉइस सेवा अभी शुरू नइखे हो सकल। कृपया ब्राउज़र/Android माइक अनुमति जाँचीं भा "टाइप करें" से खोजीं।'
              : isIndic
              ? 'वॉइस सर्च अभी शुरू नहीं हो सका। कृपया ब्राउज़र/Android माइक्रोफ़ोन अनुमति जाँचें या "टाइप करें" से सीधे खोजें।'
              : 'Could not start voice search. Please check browser/Android microphone permission or tap "Type Instead".'
          );
        }
      };

      const initialLocale = getSpeechLocale(lang) || 'hi-IN';
      launchRecognition(initialLocale, false);
    },
    [lang, isIndic, stopSpeaking, clearListenTimer]
  );

  const stopListening = useCallback(() => {
    stoppedByUserRef.current = true;
    clearListenTimer();
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setIsListening(false);
    setInterimTranscript('');
  }, [clearListenTimer]);

  return {
    isListening,
    interimTranscript,
    isSpeaking,
    voiceError,
    setVoiceError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
