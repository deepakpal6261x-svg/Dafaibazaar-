import type { CartItem, DeliveryMethod, PaymentMethod } from '../types';

export type PendingOrderIntent =
  | {
      type: 'cart_checkout';
      deliveryMethod: DeliveryMethod;
      paymentMethod: PaymentMethod;
      upiReference: string;
      createdAt: number;
    }
  | {
      type: 'shop_booking';
      shopId: string;
      itemId?: string;
      createdAt: number;
    }
  | {
      type: 'service_booking';
      mode: 'services' | 'vehicles';
      providerId: string;
      defaultSubOption?: string | null;
      overrideFee?: number | null;
      createdAt: number;
    }
  | {
      type: 'token';
      mode: 'services' | 'vehicles';
      providerId: string;
      kind: 'salon' | 'csc';
      createdAt: number;
    }
  | {
      type: 'shop_token';
      shopId: string;
      kind: 'salon' | 'csc';
      createdAt: number;
    }
  | {
      type: 'cart_add';
      productId: string;
      createdAt: number;
    };

const PENDING_INTENT_KEY = 'dafaibazaar_pending_order_intent_v1';
const SAVED_CART_KEY = 'dafaibazaar_cart_v1';
const INTENT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function savePendingOrderIntent(intent: PendingOrderIntent): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PENDING_INTENT_KEY, JSON.stringify(intent));
  } catch {
    // ignore storage quota errors
  }
}

export function loadPendingOrderIntent(): PendingOrderIntent | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PENDING_INTENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingOrderIntent> | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') return null;
    if (typeof parsed.createdAt !== 'number' || Date.now() - parsed.createdAt > INTENT_MAX_AGE_MS) {
      window.localStorage.removeItem(PENDING_INTENT_KEY);
      return null;
    }
    if (
      parsed.type === 'cart_checkout' ||
      parsed.type === 'shop_booking' ||
      parsed.type === 'service_booking' ||
      parsed.type === 'token' ||
      parsed.type === 'shop_token' ||
      parsed.type === 'cart_add'
    ) {
      return parsed as PendingOrderIntent;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPendingOrderIntent(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PENDING_INTENT_KEY);
  } catch {
    // ignore
  }
}

export function loadSavedCart(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CartItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        Boolean(item.product) &&
        typeof item.product.id === 'string' &&
        typeof item.qty === 'number' &&
        item.qty > 0
    );
  } catch {
    return [];
  }
}

export function saveCartToStorage(cart: CartItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (cart.length === 0) {
      window.localStorage.removeItem(SAVED_CART_KEY);
    } else {
      window.localStorage.setItem(SAVED_CART_KEY, JSON.stringify(cart));
    }
  } catch {
    // ignore storage quota errors
  }
}
