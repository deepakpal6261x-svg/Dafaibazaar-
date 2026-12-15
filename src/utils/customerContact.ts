import type { IndiaAddress, Order, ServiceBooking, UserAccount } from '../types';

export interface FormattedCustomerPhone {
  display: string;
  telHref: string | null;
  hasPhone: boolean;
  whatsappDisplay: string;
  whatsappHref: string | null;
  hasWhatsapp: boolean;
  isSelfPlaced?: boolean;
  matchesProviderMobile?: boolean;
}

function last10Digits(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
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
 * Strictly extracts the ordering/booking CUSTOMER's mobile & WhatsApp number for incoming
 * orders/bookings shown to a provider/shopkeeper.
 * - Reads ONLY customer-scoped fields (never provider/shop fields).
 * - Clearly flags self-orders/self-bookings or collisions with the provider's own mobile number
 *   so the provider never mistakes their own number for a customer's number.
 */
export function resolveIncomingCustomerPhone(
  record: Record<string, any> | undefined | null,
  isHi: boolean,
  providerUser?: { id?: string; mobile?: string } | null
): FormattedCustomerPhone {
  if (!record || typeof record !== 'object') {
    return {
      display: isHi
        ? 'ग्राहक का नंबर अलग से उपलब्ध नहीं'
        : 'Customer mobile not separately available',
      telHref: null,
      hasPhone: false,
      whatsappDisplay: isHi
        ? 'WhatsApp नंबर अलग से उपलब्ध नहीं'
        : 'WhatsApp not separately available',
      whatsappHref: null,
      hasWhatsapp: false,
    };
  }

  const addr = record.deliveryAddress || record.customerAddress || {};
  const cust = record.customer || {};

  const primaryRaw = pickFirstPhoneString([
    record.customerMobile,
    record.customerPhone,
    cust?.mobile,
    cust?.phone,
    addr?.mobile,
    addr?.phone,
    record.customerWhatsapp,
  ]);

  const whatsappRaw = pickFirstPhoneString([
    record.customerWhatsapp,
    cust?.whatsapp,
    cust?.whatsappNumber,
    primaryRaw,
  ]);

  const isSelfPlaced = Boolean(
    providerUser?.id && record.customerId && record.customerId === providerUser.id
  );
  const provDigits = last10Digits(providerUser?.mobile);
  const custDigits = last10Digits(primaryRaw);
  const waDigits = last10Digits(whatsappRaw);
  const matchesProviderMobile = Boolean(
    provDigits && ((custDigits && custDigits === provDigits) || (waDigits && waDigits === provDigits))
  );

  if (isSelfPlaced) {
    return {
      display: isHi
        ? 'अलग ग्राहक नंबर नहीं (आपकी ही आईडी से ऑर्डर/बुकिंग)'
        : 'No separate customer number (placed from your own account)',
      telHref: null,
      hasPhone: false,
      whatsappDisplay: isHi
        ? 'अलग WhatsApp नंबर उपलब्ध नहीं'
        : 'Separate WhatsApp not available',
      whatsappHref: null,
      hasWhatsapp: false,
      isSelfPlaced: true,
      matchesProviderMobile,
    };
  }

  if (matchesProviderMobile) {
    return {
      display: isHi
        ? 'ग्राहक का अलग नंबर उपलब्ध नहीं (प्रदाता नंबर से मेल खाता है)'
        : 'Separate customer number unavailable (matches provider number)',
      telHref: null,
      hasPhone: false,
      whatsappDisplay: isHi
        ? 'अलग WhatsApp नंबर उपलब्ध नहीं'
        : 'Separate WhatsApp not available',
      whatsappHref: null,
      hasWhatsapp: false,
      isSelfPlaced: false,
      matchesProviderMobile: true,
    };
  }

  const telHref = primaryRaw ? buildTelHref(primaryRaw) : null;
  const whatsappHref = whatsappRaw ? buildWhatsAppHref(whatsappRaw) : null;
  const hasPhone = Boolean(telHref);
  const hasWhatsapp = Boolean(whatsappHref);

  return {
    display: hasPhone
      ? primaryRaw
      : isHi
      ? 'ग्राहक का नंबर अलग से उपलब्ध नहीं'
      : 'Customer mobile not separately available',
    telHref,
    hasPhone,
    whatsappDisplay: hasWhatsapp
      ? whatsappRaw
      : isHi
      ? 'WhatsApp नंबर अलग से उपलब्ध नहीं'
      : 'WhatsApp not separately available',
    whatsappHref,
    hasWhatsapp,
    isSelfPlaced: false,
    matchesProviderMobile: false,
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

/**
 * Copies text to clipboard using Clipboard API with a safe textarea fallback for WebView/older browsers.
 */
export async function copyTextSafely(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    if (typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.pointerEvents = 'none';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(ta);
      return copied;
    }
  } catch {
    return false;
  }
  return false;
}

export function buildWhatsAppTextShareHref(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Shares text using Web Share API (`navigator.share`) when available,
 * falling back cleanly to copying the text to clipboard so it never fails in WebView/desktop.
 */
export async function shareTextSafely(params: {
  title: string;
  text: string;
  url?: string;
}): Promise<'shared' | 'copied' | 'cancelled'> {
  const { title, text, url } = params;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share(url ? { title, text, url } : { title, text });
      return 'shared';
    }
  } catch (err: any) {
    if (err && err.name === 'AbortError') {
      return 'cancelled';
    }
    // Fall through to clipboard copy fallback
  }

  const combined = url && !text.includes(url) ? `${text}\n${url}` : text;
  await copyTextSafely(combined);
  return 'copied';
}

/**
 * Builds a complete, ready-to-forward delivery summary for an incoming Order.
 */
export function buildOrderDeliveryShareText(
  order: Order,
  isHi: boolean,
  providerUser?: { id?: string; mobile?: string } | null
): string {
  const phone = providerUser
    ? resolveIncomingCustomerPhone(order, isHi, providerUser)
    : formatCustomerPhone(order, isHi);
  const fullAddress = formatFullCustomerAddress(order.deliveryAddress, isHi);
  const itemsText = Array.isArray(order.items)
    ? order.items.map((it) => `${it.name} × ${it.qty}`).join(', ')
    : '';

  if (isHi) {
    const lines = [
      `DafaiBazaar डिलीवरी विवरण`,
      `ऑर्डर नंबर: ${order.receiptNo || order.id}`,
      `कस्टमर: ${order.customerName}`,
      `मोबाइल नंबर: ${phone.display}`,
      `WhatsApp नंबर: ${phone.whatsappDisplay}`,
      `पूरा पता: ${fullAddress}`,
    ];
    if (itemsText) lines.push(`सामान: ${itemsText}`);
    lines.push(`कुल राशि: ₹${order.totalAmount} (${order.paymentMethod.toUpperCase()})`);
    return lines.join('\n');
  }

  const lines = [
    `DafaiBazaar Delivery Details`,
    `Order No: ${order.receiptNo || order.id}`,
    `Customer: ${order.customerName}`,
    `Mobile: ${phone.display}`,
    `WhatsApp: ${phone.whatsappDisplay}`,
    `Full Address: ${fullAddress}`,
  ];
  if (itemsText) lines.push(`Items: ${itemsText}`);
  lines.push(`Total: ₹${order.totalAmount} (${order.paymentMethod.toUpperCase()})`);
  return lines.join('\n');
}

/**
 * Builds a complete, ready-to-forward customer contact & address summary for an incoming Booking.
 */
export function buildBookingDeliveryShareText(
  bk: ServiceBooking,
  isHi: boolean,
  providerUser?: { id?: string; mobile?: string } | null
): string {
  const phone = providerUser
    ? resolveIncomingCustomerPhone(bk, isHi, providerUser)
    : formatCustomerPhone(bk, isHi);
  const fullAddress = formatFullCustomerAddress(bk.customerAddress, isHi);

  if (isHi) {
    const lines = [
      `DafaiBazaar बुकिंग विवरण`,
      `बुकिंग नंबर: ${bk.bookingNo || bk.id}`,
      `सेवा: ${bk.serviceSummary}`,
      `तारीख: ${bk.scheduledDate}`,
      `कस्टमर: ${bk.customerName}`,
      `मोबाइल नंबर: ${phone.display}`,
      `WhatsApp नंबर: ${phone.whatsappDisplay}`,
      `पूरा पता: ${fullAddress}`,
    ];
    if (bk.notes) lines.push(`नोट: ${bk.notes}`);
    return lines.join('\n');
  }

  const lines = [
    `DafaiBazaar Booking Details`,
    `Booking No: ${bk.bookingNo || bk.id}`,
    `Service: ${bk.serviceSummary}`,
    `Date: ${bk.scheduledDate}`,
    `Customer: ${bk.customerName}`,
    `Mobile: ${phone.display}`,
    `WhatsApp: ${phone.whatsappDisplay}`,
    `Full Address: ${fullAddress}`,
  ];
  if (bk.notes) lines.push(`Notes: ${bk.notes}`);
  return lines.join('\n');
}

/**
 * Builds a clean shareable payload (title, text, link, WhatsApp href) for any Shop.
 */
export function buildShopSharePayload(
  shop: UserAccount,
  isHi: boolean
): { title: string; text: string; url: string; whatsappHref: string } {
  const shopName = shop.shopProfile?.shopName || shop.name;
  const fullAddress = formatFullCustomerAddress(shop.address, isHi);
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://dafaibazaarhai.vercel.app';
  const url = `${origin}/?shop=${encodeURIComponent(shop.id)}`;

  const lines = isHi
    ? [
        `दफ़ाई बाज़ार (DafaiBazaar) — दुकान विवरण`,
        `दुकान का नाम: ${shopName}`,
        `मालिक: ${shop.name}`,
        `पता: ${fullAddress}`,
      ]
    : [
        `DafaiBazaar — Shop Details`,
        `Shop Name: ${shopName}`,
        `Owner: ${shop.name}`,
        `Address: ${fullAddress}`,
      ];

  if (shop.shopProfile?.openTime && shop.shopProfile?.closeTime) {
    lines.push(
      isHi
        ? `समय: ${shop.shopProfile.openTime} – ${shop.shopProfile.closeTime}`
        : `Hours: ${shop.shopProfile.openTime} – ${shop.shopProfile.closeTime}`
    );
  }
  if (shop.shopProfile?.deliveryArea) {
    lines.push(
      isHi
        ? `डिलीवरी क्षेत्र: ${shop.shopProfile.deliveryArea}`
        : `Delivery Area: ${shop.shopProfile.deliveryArea}`
    );
  }
  lines.push(isHi ? `दुकान लिंक: ${url}` : `Shop Link: ${url}`);

  const text = lines.join('\n');
  return {
    title: `${shopName} · DafaiBazaar`,
    text,
    url,
    whatsappHref: buildWhatsAppTextShareHref(text),
  };
}
