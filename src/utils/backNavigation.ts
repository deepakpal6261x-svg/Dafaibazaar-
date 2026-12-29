import { useEffect, useRef } from 'react';

export const BACK_PRIORITY = {
  TAB: 10,
  CATEGORY: 20,
  SUBCATEGORY: 40,
  DETAIL: 60,
  MODAL: 100,
} as const;

interface BackHandlerEntry {
  id: number;
  priority: number;
  seq: number;
  onBack: () => void;
}

declare global {
  interface Window {
    __dafaibazaarHandleBack?: () => boolean;
    __dafaibazaarCanGoBack?: () => boolean;
  }
}

const handlers = new Map<number, BackHandlerEntry>();
let nextId = 1;
let nextSeq = 1;
let initialized = false;
let sentinelPushed = false;
let ignoreNextPopstate = false;
let cleanupTimer: number | null = null;

/**
 * Returns true strictly when running inside the updated native Android APK WebView
 * (User-Agent token DafaiBazaarNativeBack/2) where MainActivity.java intercepts the
 * hardware Back button directly and calls window.__dafaibazaarHandleBack().
 * In all other environments (mobile Chrome/Safari/Firefox, PWA, TWA, in-app WebViews,
 * or older APK builds), we use window.history.pushState + popstate so pressing Back
 * always steps through open modals and sub-screens before exiting.
 */
function isManagedAndroidWebView(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const ua = window.navigator.userAgent || '';
    return /\bDafaiBazaarNativeBack\/2\b/i.test(ua);
  } catch {
    return false;
  }
}

function isOnBackGuardState(): boolean {
  try {
    return Boolean(
      typeof window !== 'undefined' &&
        window.history.state &&
        (window.history.state as { __dafaibazaarBackGuard?: boolean }).__dafaibazaarBackGuard === true
    );
  } catch {
    return false;
  }
}

function pushBackGuardIfNeeded() {
  if (typeof window === 'undefined' || isManagedAndroidWebView()) return;
  if (cleanupTimer !== null) {
    window.clearTimeout(cleanupTimer);
    cleanupTimer = null;
  }
  if (handlers.size > 0 && !sentinelPushed) {
    try {
      window.history.pushState({ __dafaibazaarBackGuard: true }, '');
      sentinelPushed = true;
    } catch {
      // ignore restricted history environments
    }
  }
}

function scheduleBackGuardCleanup() {
  if (typeof window === 'undefined' || isManagedAndroidWebView()) return;
  if (cleanupTimer !== null) {
    window.clearTimeout(cleanupTimer);
    cleanupTimer = null;
  }
  if (handlers.size === 0 && sentinelPushed) {
    cleanupTimer = window.setTimeout(() => {
      cleanupTimer = null;
      if (handlers.size === 0 && sentinelPushed) {
        sentinelPushed = false;
        if (isOnBackGuardState()) {
          try {
            ignoreNextPopstate = true;
            window.history.back();
          } catch {
            ignoreNextPopstate = false;
          }
        }
      }
    }, 60);
  }
}

function getTopBackHandler(): BackHandlerEntry | null {
  let top: BackHandlerEntry | null = null;
  for (const entry of handlers.values()) {
    if (
      !top ||
      entry.priority > top.priority ||
      (entry.priority === top.priority && entry.seq > top.seq)
    ) {
      top = entry;
    }
  }
  return top;
}

let lastUserInteraction = 0;
let lastSoundAt = 0;
let userInteractionBound = false;
let backAudioCtx: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!backAudioCtx) {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxCtor) return null;
      backAudioCtx = new AudioCtxCtor();
    }
    return backAudioCtx;
  } catch {
    return null;
  }
}

function unlockBackAudio(): void {
  try {
    const ctx = getOrCreateAudioContext();
    if (ctx && ctx.state === 'suspended') {
      const maybePromise = ctx.resume();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    }
  } catch {
    // Silent fail in restricted WebView/TWA environments
  }
}

function ensureUserInteractionTracking(): void {
  if (userInteractionBound || typeof window === 'undefined') return;
  userInteractionBound = true;
  const markInteraction = () => {
    lastUserInteraction = Date.now();
    unlockBackAudio();
  };
  try {
    window.addEventListener('pointerdown', markInteraction, { passive: true, capture: true });
    window.addEventListener('touchend', markInteraction, { passive: true, capture: true });
  } catch {
    // Ignore restricted environments
  }
}

function emitTapClick(ctx: AudioContext): void {
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.04);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.045);
  } catch {
    // Silent fail if audio output is unavailable or muted
  }
}

export function playBackClickSound(): void {
  const nowMs = Date.now();
  if (nowMs - lastSoundAt < 80) return;
  if (lastUserInteraction <= 0) return;
  lastSoundAt = nowMs;

  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;

    if (ctx.state === 'running') {
      emitTapClick(ctx);
      return;
    }

    if (ctx.state === 'suspended') {
      const maybePromise = ctx.resume();
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise
          .then(() => {
            if (ctx.state === 'running') {
              emitTapClick(ctx);
            }
          })
          .catch(() => {});
      }
    }
  } catch {
    // Silent fail in TWA/WebView or unsupported environments
  }
}

export function handleAppBackPress(): boolean {
  const top = getTopBackHandler();
  if (!top) return false;
  playBackClickSound();
  top.onBack();
  return true;
}

function ensureBackNavigationInitialized() {
  ensureUserInteractionTracking();
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.__dafaibazaarHandleBack = () => handleAppBackPress();
  window.__dafaibazaarCanGoBack = () => handlers.size > 0;

  window.addEventListener('popstate', () => {
    if (ignoreNextPopstate) {
      ignoreNextPopstate = false;
      return;
    }
    if (isManagedAndroidWebView()) return;

    sentinelPushed = false;
    playBackClickSound();
    if (handlers.size === 0) {
      return;
    }

    const remainingEstimate = handlers.size - 1;
    handleAppBackPress();

    if (remainingEstimate > 0) {
      try {
        window.history.pushState({ __dafaibazaarBackGuard: true }, '');
        sentinelPushed = true;
      } catch {
        // ignore restricted history environments
      }
    }
  });
}

/**
 * Registers a hardware/browser Back handler while `active` is true.
 * Higher `priority` closes first (e.g. MODAL > DETAIL > SUBCATEGORY > CATEGORY > TAB).
 * When no handlers are active (root Home/Welcome screen), Back behaves normally.
 */
export function useBackHandler(
  active: boolean,
  onBack: () => void,
  priority: number = BACK_PRIORITY.MODAL
): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    ensureBackNavigationInitialized();
    if (!active) return;

    const id = nextId++;
    const seq = nextSeq++;
    handlers.set(id, {
      id,
      priority,
      seq,
      onBack: () => {
        playBackClickSound();
        onBackRef.current();
      },
    });
    pushBackGuardIfNeeded();

    return () => {
      handlers.delete(id);
      if (handlers.size === 0) {
        scheduleBackGuardCleanup();
      }
    };
  }, [active, priority]);
}
