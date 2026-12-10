import type { IndiaAddress } from '../types';

export interface FormattedCustomerPhone {
  display: string;
  telHref: string | null;
  hasPhone: boolean;
}

/**
 * Formats a customer's mobile number safely for display and `tel:` dialing.
 * Always returns a display label so the mobile field and call button can be rendered consistently.
 */
export function formatCustomerPhone(
  mobile: string | undefined | null,
  isHi: boolean
): FormattedCustomerPhone {
  const raw = typeof mobile === 'string' ? mobile.trim() : '';
  const digitsOnly = raw.replace(/\D/g, '');

  if (digitsOnly.length >= 7) {
    // Normalize Indian 10-digit numbers or international numbers with +
    const dialTarget = raw.startsWith('+') ? `+${digitsOnly}` : digitsOnly;
    return {
      display: raw,
      telHref: `tel:${dialTarget}`,
      hasPhone: true,
    };
  }

  return {
    display: isHi ? 'मोबाइल नंबर उपलब्ध नहीं' : 'Mobile number not available',
    telHref: null,
    hasPhone: false,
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
