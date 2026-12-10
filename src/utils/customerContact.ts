import type { IndiaAddress } from '../types';

export interface FormattedCustomerPhone {
  display: string;
  telHref: string | null;
  hasPhone: boolean;
  whatsappDisplay: string;
  whatsappHref: string | null;
  hasWhatsapp: boolean;
}

function pickFirstPhoneString(candidates: unknown[]): string {
  for (const val of candidates) {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length >= 7) return trimmed;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      const str = String(Math.trunc(val));
      if (str.length >= 7) return str;
    }
  }
  return '';
}

function buildWhatsAppHref(rawNumber: string): string | null {
  const digits = rawNumber.replace(/\D/g, '');
  if (digits.length < 7) return null;
  // Normalize 10-digit Indian mobile numbers to E.164 (91XXXXXXXXXX) for wa.me
  let waDigits = digits;
  if (waDigits.length === 10) {
    waDigits = `91${waDigits}`;
  } else if (waDigits.length === 11 && waDigits.startsWith('0')) {
    waDigits = `91${waDigits.slice(1)}`;
  }
  return `https://wa.me/${waDigits}`;
}

function buildTelHref(rawNumber: string): string | null {
  const trimmed = rawNumber.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7) return null;
  const dialTarget = trimmed.startsWith('+') ? `+${digits}` : digits;
  return `tel:${dialTarget}`;
}

/**
 * Extracts and formats a customer's mobile and WhatsApp numbers from an order/booking record
 * (checking primary and alternate field names) or a raw string.
 * Only shows "unavailable" when no phone number exists in any available field.
 */
export function formatCustomerPhone(
  source: string | Record<string, any> | undefined | null,
  isHi: boolean,
  fallbackMobile?: string | null
): FormattedCustomerPhone {
  let primaryRaw = '';
  let whatsappRaw = '';

  if (typeof source === 'string') {
    primaryRaw = pickFirstPhoneString([source, fallbackMobile]);
    whatsappRaw = primaryRaw;
  } else if (source && typeof source === 'object') {
    const addr = source.deliveryAddress || source.customerAddress || source.address || {};
    const cust = source.customer || source.user || {};

    primaryRaw = pickFirstPhoneString([
      source.customerMobile,
      source.customerPhone,
      source.mobile,
      source.phone,
      source.contactNumber,
      source.phoneNumber,
      cust?.mobile,
      cust?.phone,
      addr?.mobile,
      addr?.phone,
      source.customerWhatsapp,
      source.whatsappNumber,
      source.whatsapp,
      fallbackMobile,
    ]);

    whatsappRaw = pickFirstPhoneString([
      source.customerWhatsapp,
      source.whatsappNumber,
      source.whatsapp,
      cust?.whatsapp,
      cust?.whatsappNumber,
      primaryRaw,
      fallbackMobile,
    ]);
  } else {
    primaryRaw = pickFirstPhoneString([fallbackMobile]);
    whatsappRaw = primaryRaw;
  }

  const telHref = primaryRaw ? buildTelHref(primaryRaw) : null;
  const whatsappHref = whatsappRaw ? buildWhatsAppHref(whatsappRaw) : null;
  const hasPhone = Boolean(telHref);
  const hasWhatsapp = Boolean(whatsappHref);

  return {
    display: hasPhone
      ? primaryRaw
      : isHi
      ? 'मोबाइल नंबर उपलब्ध नहीं'
      : 'Mobile number not available',
    telHref,
    hasPhone,
    whatsappDisplay: hasWhatsapp
      ? whatsappRaw
      : isHi
      ? 'WhatsApp नंबर उपलब्ध नहीं'
      : 'WhatsApp number not available',
    whatsappHref,
    hasWhatsapp,
  };
}

/**
 * Formats the complete customer delivery/service address from all available IndiaAddress fields.
 * Always returns a non-empty string with a safe fallback when address details are missing.
 */
export function formatFullCustomerAddress(
  address: Partial<IndiaAddress> | undefined | null,
  isHi: boolean
): string {
  if (!address || typeof address !== 'object') {
    return isHi
      ? 'पूरा पता उपलब्ध नहीं है (कृपया ग्राहक से संपर्क करें)'
      : 'Full address not available (please contact customer)';
  }

  const rawParts: string[] = [];
  const pushClean = (val?: string, prefix = '') => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim();
    if (!trimmed) return;
    const candidate = prefix ? `${prefix}${trimmed}` : trimmed;
    const normalized = trimmed.toLowerCase();
    const alreadyExists = rawParts.some(
      (p) => p.toLowerCase() === normalized || p.toLowerCase().endsWith(normalized)
    );
    if (!alreadyExists) {
      rawParts.push(candidate);
    }
  };

  pushClean(address.street);
  pushClean(address.street2);
  pushClean(address.landmark, isHi ? 'पास: ' : 'Near: ');
  pushClean(address.village);
  pushClean(address.city);
  pushClean(address.district);
  pushClean(address.state);

  const pin = typeof address.pincode === 'string' ? address.pincode.trim() : '';
  if (pin) {
    rawParts.push(isHi ? `पिनकोड: ${pin}` : `PIN: ${pin}`);
  }

  if (rawParts.length === 0) {
    return isHi
      ? 'पूरा पता उपलब्ध नहीं है (कृपया ग्राहक से संपर्क करें)'
      : 'Full address not available (please contact customer)';
  }

  return rawParts.join(', ');
}
