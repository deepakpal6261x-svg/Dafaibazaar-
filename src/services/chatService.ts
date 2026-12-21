import {
  arrayUnion,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { ChatMessage, Order, ServiceBooking, UserAccount } from '../types';
import { apiRequest } from '../utils/api';
import { FIRESTORE_COLLECTIONS, stripUndefinedDeep } from './firestoreService';

const CHAT_THREAD_QUERY_LIMIT = 100;

export type ChatThreadKind = 'order' | 'booking' | 'shop';

export interface ChatThreadTarget {
  kind: ChatThreadKind;
  id: string;
  referenceNo: string;
  title: string;
  counterpartyName: string;
  customerId: string;
  partnerId: string;
  initialMessages?: ChatMessage[];
}

export interface DirectShopChatSummary {
  id: string;
  customerId: string;
  customerName: string;
  providerId: string;
  providerName: string;
  shopName?: string;
  chatMessages: ChatMessage[];
  updatedAt: string;
}

export interface LiveChatThreadSnapshot {
  key: string;
  kind: ChatThreadKind;
  id: string;
  referenceNo: string;
  title: string;
  counterpartyName: string;
  customerId: string;
  partnerId: string;
  chatMessages: ChatMessage[];
  updatedAt: string;
  serverReadAt?: string;
}

export function makeChatThreadKey(kind: ChatThreadKind, threadId: string): string {
  return `${kind}:${threadId}`;
}

export function makeDirectShopChatId(customerId: string, partnerId: string): string {
  const safeCustomer = String(customerId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safePartner = String(partnerId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `shopchat_${safeCustomer}_${safePartner}`;
}

// --- Read-state & currently-open thread tracking for live chat notifications ---
const READ_STORAGE_PREFIX = 'dafaibazaar_chat_read_v1_';
const readChangeListeners = new Set<() => void>();
let activeOpenChatKey: string | null = null;

export function setActiveOpenChatKey(key: string | null): void {
  activeOpenChatKey = key;
  readChangeListeners.forEach((fn) => fn());
}

export function getActiveOpenChatKey(): string | null {
  return activeOpenChatKey;
}

export function loadChatReadMap(userId: string): Record<string, string> {
  if (!userId) return {};
  try {
    const raw = localStorage.getItem(`${READ_STORAGE_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function syncLocalChatReadAt(
  userId: string,
  kind: ChatThreadKind,
  threadId: string,
  readAtIso?: string
): void {
  if (!userId || !threadId || !readAtIso) return;
  try {
    const key = makeChatThreadKey(kind, threadId);
    const map = loadChatReadMap(userId);
    if (!map[key] || readAtIso > map[key]) {
      map[key] = readAtIso;
      localStorage.setItem(`${READ_STORAGE_PREFIX}${userId}`, JSON.stringify(map));
    }
  } catch {
    // Non-fatal
  }
}

export function markChatThreadRead(
  userId: string,
  kind: ChatThreadKind,
  threadId: string,
  readAtIso?: string
): void {
  if (!userId || !threadId) return;
  const nextIso = readAtIso || new Date().toISOString();
  try {
    const key = makeChatThreadKey(kind, threadId);
    const map = loadChatReadMap(userId);
    if (!map[key] || nextIso > map[key]) {
      map[key] = nextIso;
      localStorage.setItem(`${READ_STORAGE_PREFIX}${userId}`, JSON.stringify(map));
    }
    readChangeListeners.forEach((fn) => fn());
  } catch {
    // Non-fatal
  }

  // Sync read/notification status to Firestore (asia-south1) so unread badges clear across all devices
  try {
    const ref = doc(db, getCollectionName(kind), threadId);
    void setDoc(
      ref,
      {
        chatReadBy: {
          [userId]: nextIso,
        },
      },
      { merge: true }
    ).catch(() => {
      // Non-fatal if offline or document not yet materialized in Firestore
    });
  } catch {
    // Non-fatal
  }
}

export function subscribeChatReadState(listener: () => void): () => void {
  readChangeListeners.add(listener);
  return () => {
    readChangeListeners.delete(listener);
  };
}

/**
 * Triggers a WhatsApp-style Web / ServiceWorker / Android WebView bridge notification
 * when browser/device notification permission is granted.
 */
const RECENT_CHAT_POPUPS = new Map<string, number>();
const CHAT_POPUP_THROTTLE_MS = 30_000;

function shouldThrottleChatPopup(threadKey: string): boolean {
  const now = Date.now();
  if (RECENT_CHAT_POPUPS.size > 100) {
    for (const [k, expiresAt] of RECENT_CHAT_POPUPS.entries()) {
      if (expiresAt <= now) RECENT_CHAT_POPUPS.delete(k);
    }
  }
  const prev = RECENT_CHAT_POPUPS.get(threadKey);
  if (prev && prev > now) {
    return true;
  }
  RECENT_CHAT_POPUPS.set(threadKey, now + CHAT_POPUP_THROTTLE_MS);
  return false;
}

export async function triggerBrowserChatNotification(params: {
  title: string;
  body: string;
  threadKey: string;
  onOpen?: () => void;
}): Promise<boolean> {
  const { title, body, threadKey, onOpen } = params;

  // Broadcast window event for external listeners / native WebView wrappers
  try {
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('dafaibazaar:new-chat-notification', {
          detail: { title, body, threadKey },
        })
      );
    }
  } catch {
    // Non-fatal
  }

  if (shouldThrottleChatPopup(threadKey)) {
    return false;
  }

  // 1. Optional Native Android WebView bridge hook if app wrapper exposes one
  try {
    const w = window as unknown as Record<string, any>;
    if (typeof w.DafaiBazaarPush?.showNotification === 'function') {
      w.DafaiBazaarPush.showNotification(title, body, threadKey);
      return true;
    }
    if (typeof w.AndroidNotification?.showNotification === 'function') {
      w.AndroidNotification.showNotification(title, body, threadKey);
      return true;
    }
  } catch {
    // Fall through to Web Notification API
  }

  // 2. Standard Web Notification API / ServiceWorker showNotification (required on Android Chrome / PWA)
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        const options: NotificationOptions & { renotify?: boolean } = {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: `chat-${threadKey}`,
          renotify: false,
          requireInteraction: false,
          data: { threadKey },
        };
        await reg.showNotification(title, options);
        return true;
      }
    }
  } catch {
    // Fallback to direct Notification constructor below
  }

  try {
    const notif = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: `chat-${threadKey}`,
    });
    if (onOpen) {
      notif.onclick = () => {
        try {
          window.focus();
          notif.close();
        } catch {
          // ignore
        }
        onOpen();
      };
    }
    return true;
  } catch {
    return false;
  }
}

function getCollectionName(kind: ChatThreadKind): string {
  if (kind === 'order') return FIRESTORE_COLLECTIONS.orders;
  // Both 'booking' and direct 'shop' chats live in Firestore 'bookings' collection
  // so existing asia-south1 Firestore security rules allow live read/write immediately.
  return FIRESTORE_COLLECTIONS.bookings;
}

export function mergeAndSortMessages(lists: ChatMessage[][]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const msg of list) {
      if (
        msg &&
        typeof msg.id === 'string' &&
        (typeof msg.text === 'string' || typeof msg.imageData === 'string')
      ) {
        byId.set(msg.id, msg);
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  );
}

/**
 * Subscribes live to the corresponding Order, Booking, or Direct Shop Chat document
 * in Firebase Firestore (asia-south1) so both sides receive messages in real time.
 */
export function subscribeToThreadMessages(
  kind: ChatThreadKind,
  threadId: string,
  onMessages: (messages: ChatMessage[]) => void
): () => void {
  try {
    const ref = doc(db, getCollectionName(kind), threadId);
    return onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as { chatMessages?: ChatMessage[] } | undefined;
        if (Array.isArray(data?.chatMessages)) {
          onMessages(mergeAndSortMessages([data.chatMessages]));
        }
      },
      () => {
        // Non-fatal: local cache / manual refresh continues working if offline
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Subscribes live to ALL of the signed-in user's chat threads (orders, bookings, and direct shop chats)
 * in Firebase Firestore (asia-south1) to power real-time Facebook-style chat alerts and unread indicators.
 */
export function subscribeToUserChatThreads(
  user: UserAccount,
  onThreads: (threads: LiveChatThreadSnapshot[]) => void
): () => void {
  const buckets = new Map<string, Map<string, LiveChatThreadSnapshot>>();
  const unsubs: Unsubscribe[] = [];

  const emitCombined = () => {
    const merged = new Map<string, LiveChatThreadSnapshot>();
    for (const map of buckets.values()) {
      for (const [k, v] of map.entries()) {
        const existing = merged.get(k);
        if (!existing || v.chatMessages.length >= existing.chatMessages.length) {
          merged.set(k, v);
        }
      }
    }
    onThreads(Array.from(merged.values()));
  };

  const attachOrderQuery = (bucketKey: string, field: 'customerId' | 'shopkeeperId' | 'deliveryPartnerId') => {
    try {
      const q = query(
        collection(db, FIRESTORE_COLLECTIONS.orders),
        where(field, '==', user.id),
        limit(CHAT_THREAD_QUERY_LIMIT)
      );
      const unsub = onSnapshot(
        q,
        (snap) => {
          const map = new Map<string, LiveChatThreadSnapshot>();
          snap.forEach((docSnap) => {
            const ord = docSnap.data() as Order;
            const id = ord.id || docSnap.id;
            const msgs = mergeAndSortMessages([Array.isArray(ord.chatMessages) ? ord.chatMessages : []]);
            if (msgs.length === 0) return;
            const counterpartyName =
              ord.customerId === user.id
                ? ord.shopName || 'दुकानदार'
                : ord.customerName || 'ग्राहक';
            const key = makeChatThreadKey('order', id);
            const serverReadAt =
              ord.chatReadBy && typeof ord.chatReadBy[user.id] === 'string'
                ? ord.chatReadBy[user.id]
                : undefined;
            if (serverReadAt) {
              syncLocalChatReadAt(user.id, 'order', id, serverReadAt);
            }
            map.set(key, {
              key,
              kind: 'order',
              id,
              referenceNo: ord.receiptNo || 'ऑर्डर चैट',
              title: ord.shopName || 'ऑर्डर',
              counterpartyName,
              customerId: ord.customerId || '',
              partnerId: ord.shopkeeperId || '',
              chatMessages: msgs,
              updatedAt: ord.updatedAt || msgs[msgs.length - 1]?.createdAt || '',
              serverReadAt,
            });
          });
          buckets.set(bucketKey, map);
          emitCombined();
        },
        () => {
          // Non-fatal
        }
      );
      unsubs.push(unsub);
    } catch {
      // Non-fatal
    }
  };

  const attachBookingQuery = (bucketKey: string, field: 'customerId' | 'providerId') => {
    try {
      const q = query(
        collection(db, FIRESTORE_COLLECTIONS.bookings),
        where(field, '==', user.id),
        limit(CHAT_THREAD_QUERY_LIMIT)
      );
      const unsub = onSnapshot(
        q,
        (snap) => {
          const map = new Map<string, LiveChatThreadSnapshot>();
          snap.forEach((docSnap) => {
            const bk = docSnap.data() as ServiceBooking;
            const id = bk.id || docSnap.id;
            const msgs = mergeAndSortMessages([Array.isArray(bk.chatMessages) ? bk.chatMessages : []]);
            if (msgs.length === 0) return;
            const kind: ChatThreadKind = bk.isDirectChat ? 'shop' : 'booking';
            const latestOther = [...msgs].reverse().find((m) => m.senderId !== user.id);
            const counterpartyName =
              bk.customerId === user.id
                ? bk.shopName || bk.providerName || latestOther?.senderName || 'दुकानदार'
                : bk.customerName || latestOther?.senderName || 'ग्राहक';
            const key = makeChatThreadKey(kind, id);
            const serverReadAt =
              bk.chatReadBy && typeof bk.chatReadBy[user.id] === 'string'
                ? bk.chatReadBy[user.id]
                : undefined;
            if (serverReadAt) {
              syncLocalChatReadAt(user.id, kind, id, serverReadAt);
            }
            map.set(key, {
              key,
              kind,
              id,
              referenceNo: bk.isDirectChat ? 'सीधी चैट' : bk.bookingNo || 'बुकिंग चैट',
              title: bk.shopName || bk.serviceSummary || bk.providerName || 'चैट',
              counterpartyName,
              customerId: bk.customerId || '',
              partnerId: bk.providerId || '',
              chatMessages: msgs,
              updatedAt: bk.updatedAt || msgs[msgs.length - 1]?.createdAt || '',
              serverReadAt,
            });
          });
          buckets.set(bucketKey, map);
          emitCombined();
        },
        () => {
          // Non-fatal
        }
      );
      unsubs.push(unsub);
    } catch {
      // Non-fatal
    }
  };

  attachOrderQuery('orders_customer', 'customerId');
  attachOrderQuery('orders_shopkeeper', 'shopkeeperId');
  attachOrderQuery('orders_delivery', 'deliveryPartnerId');
  attachBookingQuery('bookings_customer', 'customerId');
  attachBookingQuery('bookings_provider', 'providerId');

  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore
      }
    });
  };
}

/**
 * Sends a chat message for an Order, Booking, or Direct Shop Inquiry, persisting through
 * the app API AND atomically appending to Firestore (asia-south1) via arrayUnion.
 */
export async function sendThreadMessage(params: {
  kind: ChatThreadKind;
  threadId: string;
  sender: UserAccount;
  text: string;
  imageData?: string;
  customerId?: string;
  partnerId?: string;
  counterpartyName?: string;
}): Promise<{ message: ChatMessage; chatMessages: ChatMessage[] }> {
  const cleanText = params.text.trim().slice(0, 600);
  const cleanImage =
    typeof params.imageData === 'string' && params.imageData.startsWith('data:image/')
      ? params.imageData
      : '';
  if (!cleanText && !cleanImage) {
    throw new Error('कृपया संदेश लिखें या गैलरी से फ़ोटो चुनें / Please enter a message or pick a photo');
  }

  const res = await apiRequest<{ message: ChatMessage; chatMessages: ChatMessage[] }>(
    `/api/chat/${params.kind}/${params.threadId}`,
    {
      method: 'POST',
      body: {
        text: cleanText,
        ...(cleanImage ? { imageData: cleanImage } : {}),
        customerId: params.customerId,
        partnerId: params.partnerId,
        counterpartyName: params.counterpartyName,
      },
    }
  );

  // Atomic Firestore write (asia-south1) so simultaneous messages & notification metadata sync in real time
  try {
    const ref = doc(db, getCollectionName(params.kind), params.threadId);
    const preview = cleanImage
      ? cleanText
        ? `📷 ${cleanText.slice(0, 120)}`
        : '📷 फ़ोटो'
      : cleanText.slice(0, 140);
    const baseSyncPayload = {
      chatMessages: arrayUnion(stripUndefinedDeep(res.message)),
      updatedAt: res.message.createdAt,
      lastChatMessageAt: res.message.createdAt,
      lastChatSenderId: params.sender.id,
      lastChatSenderName: res.message.senderName,
      lastChatPreview: preview,
      chatReadBy: {
        [params.sender.id]: res.message.createdAt,
      },
    };
    if (params.kind === 'shop') {
      await setDoc(
        ref,
        stripUndefinedDeep({
          id: params.threadId,
          customerId: params.customerId || params.sender.id,
          providerId: params.partnerId || '',
          isDirectChat: true,
          ...(params.sender.id === (params.customerId || params.sender.id)
            ? {
                customerName: params.sender.name,
                ...(params.counterpartyName ? { shopName: params.counterpartyName } : {}),
              }
            : {
                providerName: params.sender.name,
              }),
          ...baseSyncPayload,
        }),
        { merge: true }
      );
    } else {
      await setDoc(ref, stripUndefinedDeep(baseSyncPayload), { merge: true });
    }
  } catch {
    // Primary persistence is already flushed via localAdminEngine -> Firestore batch sync
  }

  // Mark sender's own thread as read up to this message
  markChatThreadRead(params.sender.id, params.kind, params.threadId, res.message.createdAt);

  return res;
}
