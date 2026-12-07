import type { EmployeeCategory } from '../types';

/**
 * Strict Aadhaar Card Photo-Only Rule:
 * ONLY Rider and Delivery Man categories allow Aadhaar Card Photo upload.
 * NO Aadhaar Card Number is ever asked or stored anywhere in DafaiBazaar.
 */
export const AADHAAR_PHOTO_ONLY_CATEGORIES: readonly EmployeeCategory[] = [
  'vehicle_driver',
  'cycle_rider',
  'cycle_rickshaw',
  'delivery_partner',
  'divyang_tricycle_delivery',
  'thela_delivery',
] as const;

export function isAadhaarPhotoAllowedCategory(cat?: EmployeeCategory | null): boolean {
  if (!cat) return false;
  return AADHAAR_PHOTO_ONLY_CATEGORIES.includes(cat);
}

export const PLATFORM_CALLING_START = '10:00';
export const PLATFORM_CALLING_END = '22:00';

function parseHHMMToMinutes(val?: string | null): number | null {
  if (!val || typeof val !== 'string') return null;
  const m = val.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

function formatMinutesToHHMM(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTimeHHMMDisplay(hhmm: string, isHi: boolean): string {
  const mins = parseHHMMToMinutes(hhmm);
  if (mins === null) return hhmm;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const mmStr = String(m).padStart(2, '0');
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  if (!isHi) {
    const suffix = h24 < 12 ? 'AM' : 'PM';
    return `${h12}:${mmStr} ${suffix}`;
  }
  const period =
    h24 < 12 ? 'सुबह' : h24 < 16 ? 'दोपहर' : h24 < 20 ? 'शाम' : 'रात';
  return `${period} ${h12}:${mmStr} बजे`;
}

/**
 * Enforces the intersection of:
 * 1) Fixed platform calling window (10:00 AM to 10:00 PM IST), AND
 * 2) Shopkeeper/employee's own set calling window (callingStartTime – callingEndTime).
 * Customers can NEVER call outside the platform 10:00–22:00 window AND can NEVER call
 * outside the shopkeeper's own set calling time.
 */
export function clampCallingTimeWindow(
  start?: string | null,
  end?: string | null
): {
  effectiveStart: string;
  effectiveEnd: string;
  wasOutsidePlatformWindow: boolean;
  isWindowEmpty: boolean;
} {
  const MIN_MINS = 10 * 60; // 10:00 AM
  const MAX_MINS = 22 * 60; // 10:00 PM
  const parsedStart = parseHHMMToMinutes(start);
  const parsedEnd = parseHHMMToMinutes(end);
  const s = parsedStart ?? MIN_MINS;
  const e = parsedEnd ?? MAX_MINS;
  const wasOutsidePlatformWindow = s < MIN_MINS || s > MAX_MINS || e < MIN_MINS || e > MAX_MINS || s >= e;
  const effectiveStartMins = Math.max(MIN_MINS, s);
  const effectiveEndMins = Math.min(MAX_MINS, e);
  if (s >= e || effectiveStartMins >= effectiveEndMins) {
    return {
      effectiveStart: formatMinutesToHHMM(Math.max(MIN_MINS, Math.min(MAX_MINS, s))),
      effectiveEnd: formatMinutesToHHMM(Math.max(MIN_MINS, Math.min(MAX_MINS, e))),
      wasOutsidePlatformWindow: true,
      isWindowEmpty: true,
    };
  }
  return {
    effectiveStart: formatMinutesToHHMM(effectiveStartMins),
    effectiveEnd: formatMinutesToHHMM(effectiveEndMins),
    wasOutsidePlatformWindow,
    isWindowEmpty: false,
  };
}

export function getCurrentISTMinutes(now: Date = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '';
    const minStr = parts.find((p) => p.type === 'minute')?.value ?? '';
    const hour = Number(hourStr);
    const minute = Number(minStr);
    if (Number.isFinite(hour) && Number.isFinite(minute)) {
      const normalizedHour = hour === 24 ? 0 : hour;
      return normalizedHour * 60 + minute;
    }
  } catch {
    // Fallback to IST offset (+05:30) from UTC
  }
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000;
  const istDate = new Date(utcMs + 5.5 * 3600 * 1000);
  return istDate.getHours() * 60 + istDate.getMinutes();
}

/**
 * Checks whether the current India Standard Time (Asia/Kolkata) is within
 * the mandatory Customer -> Employee Call & WhatsApp window: 10:00 AM to 10:00 PM IST.
 */
export function isWithinContactHoursIST(now: Date = new Date()): boolean {
  const mins = getCurrentISTMinutes(now);
  return mins >= 10 * 60 && mins < 22 * 60;
}

/**
 * Checks whether calling is currently allowed for a specific shopkeeper/employee:
 * Must satisfy BOTH:
 * 1) Current IST time is within 10:00 AM – 10:00 PM IST (platform fixed rule)
 * 2) Current IST time is within the shopkeeper's own set calling window
 */
export function checkCallingAllowedIST(
  callingStartTime?: string | null,
  callingEndTime?: string | null,
  now: Date = new Date()
): {
  allowed: boolean;
  withinPlatformHours: boolean;
  withinShopHours: boolean;
  effectiveStart: string;
  effectiveEnd: string;
  hasCustomHours: boolean;
  isWindowEmpty: boolean;
} {
  const nowMins = getCurrentISTMinutes(now);
  const withinPlatformHours = nowMins >= 10 * 60 && nowMins < 22 * 60;
  const clamped = clampCallingTimeWindow(callingStartTime, callingEndTime);
  const effStartMins = parseHHMMToMinutes(clamped.effectiveStart) ?? 10 * 60;
  const effEndMins = parseHHMMToMinutes(clamped.effectiveEnd) ?? 22 * 60;
  const withinShopHours =
    !clamped.isWindowEmpty && nowMins >= effStartMins && nowMins < effEndMins;
  const hasCustomHours =
    clamped.isWindowEmpty ||
    clamped.effectiveStart !== PLATFORM_CALLING_START ||
    clamped.effectiveEnd !== PLATFORM_CALLING_END;

  return {
    allowed: withinPlatformHours && withinShopHours,
    withinPlatformHours,
    withinShopHours,
    effectiveStart: clamped.effectiveStart,
    effectiveEnd: clamped.effectiveEnd,
    hasCustomHours,
    isWindowEmpty: clamped.isWindowEmpty,
  };
}

/**
 * Extracts a clean 10-digit Indian mobile number for safe tel: / wa.me links.
 */
export function extractIndianMobileDigits(mobile?: string | null): string | null {
  if (!mobile || typeof mobile !== 'string') return null;
  const digits = mobile.replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return null;
}

export function buildSafeCallHref(mobile?: string | null): string | null {
  const clean = extractIndianMobileDigits(mobile);
  if (!clean) return null;
  return `tel:+91${clean}`;
}

export function buildSafeWhatsAppHref(mobile?: string | null, prefillMessage?: string): string | null {
  const clean = extractIndianMobileDigits(mobile);
  if (!clean) return null;
  const base = `https://wa.me/91${clean}`;
  if (prefillMessage && prefillMessage.trim()) {
    return `${base}?text=${encodeURIComponent(prefillMessage.trim().slice(0, 200))}`;
  }
  return base;
}
