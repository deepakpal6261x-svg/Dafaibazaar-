import { arrayUnion, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { ChatMessage, UserAccount } from '../types';
import { apiRequest } from '../utils/api';
import { FIRESTORE_COLLECTIONS, stripUndefinedDeep } from './firestoreService';

export type ChatThreadKind = 'order' | 'booking';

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

function getCollectionName(kind: ChatThreadKind): string {
  return kind === 'order' ? FIRESTORE_COLLECTIONS.orders : FIRESTORE_COLLECTIONS.bookings;
}

export function mergeAndSortMessages(lists: ChatMessage[][]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const msg of list) {
      if (msg && typeof msg.id === 'string' && typeof msg.text === 'string') {
        byId.set(msg.id, msg);
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  );
}

/**
 * Subscribes live to the corresponding Order or Booking document in Firebase Firestore (asia-south1)
 * so both customer and shopkeeper/service provider receive chat messages in real time.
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
 * Sends a chat message for an Order or Booking, persisting through the app API
 * AND atomically appending to Firestore (asia-south1) via arrayUnion.
 */
export async function sendThreadMessage(params: {
  kind: ChatThreadKind;
  threadId: string;
  sender: UserAccount;
  text: string;
}): Promise<{ message: ChatMessage; chatMessages: ChatMessage[] }> {
  const cleanText = params.text.trim().slice(0, 600);
  if (!cleanText) {
    throw new Error('कृपया संदेश लिखें / Please enter a message');
  }

  const res = await apiRequest<{ message: ChatMessage; chatMessages: ChatMessage[] }>(
    `/api/chat/${params.kind}/${params.threadId}`,
    {
      method: 'POST',
      body: { text: cleanText },
    }
  );

  // Also perform an atomic arrayUnion write directly to Firestore so simultaneous messages
  // from customer and shopkeeper/provider never overwrite each other.
  try {
    const ref = doc(db, getCollectionName(params.kind), params.threadId);
    await updateDoc(ref, {
      chatMessages: arrayUnion(stripUndefinedDeep(res.message)),
      updatedAt: res.message.createdAt,
    });
  } catch {
    // Primary persistence is already flushed via localAdminEngine -> Firestore batch sync
  }

  return res;
}
