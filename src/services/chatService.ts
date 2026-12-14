import { arrayUnion, doc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { ChatMessage, UserAccount } from '../types';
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

export function makeDirectShopChatId(customerId: string, partnerId: string): string {
  const safeCustomer = String(customerId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safePartner = String(partnerId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `shopchat_${safeCustomer}_${safePartner}`;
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

  return res;
}
