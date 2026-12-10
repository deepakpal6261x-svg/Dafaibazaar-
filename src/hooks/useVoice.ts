import { useCallback, useEffect, useRef, useState } from 'react';
import { getSpeechLocale, isIndicLanguage } from '../utils/i18n';
import type { Language } from '../types';

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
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
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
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

  const startListening = useCallback(
    async (onTranscript: (text: string) => void) => {
      setVoiceError(null);

      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((tr) => tr.stop());
        } catch {
          setVoiceError(
            lang === 'bho'
              ? 'माइक के अनुमति नइखे मिलल। कृपया ब्राउज़र में अनुमति दीं भा नीचे टाइप करीं।'
              : isIndic
              ? 'माइक्रोफोन की अनुमति नहीं मिली। कृपया ब्राउज़र में माइक्रोफोन अनुमति दें या नीचे टाइप करें।'
              : 'Microphone permission denied. Allow microphone access or type directly.'
          );
          return;
        }
      }

      const SpeechRec = (
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      ) as SpeechRecognitionCtor | undefined;

      if (!SpeechRec) {
        setVoiceError(
          lang === 'bho'
            ? 'ई ब्राउज़र में बोल के खोजे के सुविधा नइखे। आप सीधे टाइप कर के खोज सकीले।'
            : isIndic
            ? 'इस ब्राउज़र में वॉइस सर्च उपलब्ध नहीं है। आप सीधे टाइप करके और बटन से पूरा ऐप चला सकते हैं।'
            : 'Voice search is unavailable in this browser. You can type and use buttons immediately.'
        );
        return;
      }

      try {
        const rec = new SpeechRec();
        rec.lang = getSpeechLocale(lang);
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        rec.continuous = false;

        rec.onresult = (event: any) => {
          const transcript = event?.results?.[0]?.[0]?.transcript || '';
          if (transcript) {
            onTranscript(transcript);
          }
        };
        rec.onerror = (event: any) => {
          setIsListening(false);
          if (event?.error === 'not-allowed') {
            setVoiceError(
              lang === 'bho'
                ? 'माइक के अनुमति जरूरी बा। आप सीधे टाइप कर सकीले।'
                : isIndic
                ? 'माइक्रोफोन की अनुमति आवश्यक है। आप सीधे टाइप कर सकते हैं।'
                : 'Microphone permission required. You can type directly.'
            );
          } else {
            setVoiceError(
              lang === 'bho'
                ? 'आवाज़ साफ़ नइखे सुनाइल। दुबारा बोलीं भा टाइप करीं।'
                : isIndic
                ? 'आवाज़ साफ़ नहीं सुनी जा सकी या इंटरनेट धीमा है। कृपया दोबारा बोलें या टाइप करें।'
                : 'Could not capture speech or network is offline. Try again or type.'
            );
          }
        };
        rec.onend = () => {
          setIsListening(false);
        };

        recognitionRef.current = rec;
        setIsListening(true);
        rec.start();
      } catch {
        setIsListening(false);
        setVoiceError(
          lang === 'bho'
            ? 'वॉइस सेवा अभी उपलब्ध नइखे। कृपया टाइप कर के खोजीं।'
            : isIndic
            ? 'वॉइस सेवा अभी उपलब्ध नहीं है। कृपया टाइप करके खोजें।'
            : 'Voice service currently unavailable. Please type to search.'
        );
      }
    },
    [lang, isIndic]
  );

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setIsListening(false);
  }, []);

  return {
    isListening,
    isSpeaking,
    voiceError,
    setVoiceError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
