/**
 * Ultra-lightweight Web Audio API keyboard-touch click feedback.
 * Synthesizes a soft, crisp ~18ms tactile click using a single lazy AudioContext
 * with zero external audio files and zero main-thread lag.
 */

let sharedAudioCtx: AudioContext | null = null;
let lastTapTimeMs = 0;
let listenerInitialized = false;

const INTERACTIVE_SELECTOR = [
  'button:not(:disabled)',
  'a[href]',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  'summary',
  'label',
  'input[type="checkbox"]:not(:disabled)',
  'input[type="radio"]:not(:disabled)',
  'select:not(:disabled)',
  '.cursor-pointer',
].join(',');

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
    return sharedAudioCtx;
  }
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function playTapSound(): void {
  if (typeof window === 'undefined') return;

  const nowMs = Date.now();
  if (nowMs - lastTapTimeMs < 38) return;
  lastTapTimeMs = nowMs;

  const ctx = getAudioContext();
  if (!ctx) return;

  const triggerClick = () => {
    try {
      const now = ctx.currentTime;

      // Body transient: soft mobile keyboard touch "tick"
      const osc = ctx.createOscillator();
      const bodyGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1180, now);
      osc.frequency.exponentialRampToValueAtTime(360, now + 0.018);

      bodyGain.gain.setValueAtTime(0.0001, now);
      bodyGain.gain.linearRampToValueAtTime(0.075, now + 0.0018);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);

      osc.connect(bodyGain);
      bodyGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.022);

      // Crisp upper harmonic for clean key-click definition
      const crispOsc = ctx.createOscillator();
      const crispGain = ctx.createGain();
      crispOsc.type = 'sine';
      crispOsc.frequency.setValueAtTime(2450, now);
      crispOsc.frequency.exponentialRampToValueAtTime(1100, now + 0.007);

      crispGain.gain.setValueAtTime(0.0001, now);
      crispGain.gain.linearRampToValueAtTime(0.028, now + 0.001);
      crispGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.008);

      crispOsc.connect(crispGain);
      crispGain.connect(ctx.destination);
      crispOsc.start(now);
      crispOsc.stop(now + 0.01);
    } catch {
      // Ignore audio scheduling errors silently
    }
  };

  try {
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(triggerClick)
        .catch(() => {});
    } else {
      triggerClick();
    }
  } catch {
    // Ignore audio context resume restrictions
  }
}

export function initTapSoundListener(): void {
  if (listenerInitialized || typeof document === 'undefined') return;
  listenerInitialized = true;

  document.addEventListener(
    'click',
    (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-no-tap-sound="true"]')) return;

      const interactive = target.closest(INTERACTIVE_SELECTOR);
      if (!interactive) return;
      if ((interactive as HTMLButtonElement).disabled) return;

      playTapSound();
    },
    { capture: true, passive: true }
  );
}
