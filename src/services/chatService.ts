import {
  arrayUnion,
  collection,
  doc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { ChatMessage, Order, ServiceBooking, UserAccount } from '../types';
import { apiRequest } from '../utils/api';
import { FIRESTORE_COLLECTIONS, stripUndefinedDeep } from './firestoreService';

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

export function markChatThreadRead(
  userId: string,
  kind: ChatThreadKind,
  threadId: string,
  readAtIso?: string
): void {
  if (!userId || !threadId) return;
  try {
    const key = makeChatThreadKey(kind, threadId);
    const map = loadChatReadMap(userId);
    const nextIso = readAtIso || new Date().toISOString();
    if (!map[key] || nextIso > map[key]) {
      map[key] = nextIso;
      localStorage.setItem(`${READ_STORAGE_PREFIX}${userId}`, JSON.stringify(map));
    }
    readChangeListeners.forEach((fn) => fn());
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
      const q = query(collection(db, FIRESTORE_COLLECTIONS.orders), where(field, '==', user.id));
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
      const q = query(collection(db, FIRESTORE_COLLECTIONS.bookings), where(field, '==', user.id));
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

  // Atomic Firestore write so simultaneous messages from customer & shopkeeper never overwrite
  try {
    const ref = doc(db, getCollectionName(params.kind), params.threadId);
    if (params.kind === 'shop') {
      await setDoc(
        ref,
        stripUndefinedDeep({
          id: params.threadId,
          customerId: params.customerId || params.sender.id,
          providerId: params.partnerId || '',
          isDirectChat: true,
          chatMessages: arrayUnion(stripUndefinedDeep(res.message)),
          updatedAt: res.message.createdAt,
        }),
        { merge: true }
      );
    } else {
      await updateDoc(ref, {
        chatMessages: arrayUnion(stripUndefinedDeep(res.message)),
        updatedAt: res.message.createdAt,
      });
    }
  } catch {
    // Primary persistence is already flushed via localAdminEngine -> Firestore batch sync
  }

  // Mark sender's own thread as read up to this message
  markChatThreadRead(params.sender.id, params.kind, params.threadId, res.message.createdAt);

  return res;
}
