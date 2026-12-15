import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import type { ChatMessage, Language, Order, ServiceBooking, UserAccount } from '../types';
import { isIndicLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';
import {
  getNotificationPermissionState,
  requestBrowserNotificationPermission,
} from '../utils/orderNotifications';
import {
  getActiveOpenChatKey,
  loadChatReadMap,
  makeChatThreadKey,
  markChatThreadRead,
  mergeAndSortMessages,
  subscribeChatReadState,
  subscribeToUserChatThreads,
  triggerBrowserChatNotification,
  type ChatThreadTarget,
  type LiveChatThreadSnapshot,
} from '../services/chatService';
import { OrderBookingChatModal } from './OrderBookingChatModal';

interface ChatNotificationManagerProps {
  lang: Language;
  user: UserAccount | null;
  orders: Order[];
  bookings: ServiceBooking[];
  onRefreshAll?: () => void;
}

interface IncomingBannerAlert {
  thread: LiveChatThreadSnapshot;
  message: ChatMessage;
}

function playWhatsAppChatAlertSound(): void {
  try {
    // Gentle Android/mobile vibration pulse when supported
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([100, 50, 100]);
    }
  } catch {
    // ignore
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;

    // Crisp WhatsApp-style double-tone incoming message alert chime
    const playTone = (freqStart: number, freqEnd: number, startOffset: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqStart, now + startOffset);
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + startOffset + dur);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(0.08, now + startOffset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.01);
    };

    playTone(698.46, 783.99, 0, 0.09);
    playTone(1046.5, 1174.66, 0.1, 0.14);

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 380);
  } catch {
    // Non-fatal if browser blocks autoplay sound before first tap
  }
}

function formatMessagePreview(msg: ChatMessage, isHi: boolean): string {
  const clean = (msg.text || '').trim();
  if (msg.imageData && clean) {
    return isHi ? `📷 फ़ोटो · ${clean}` : `📷 Photo · ${clean}`;
  }
  if (msg.imageData) {
    return isHi ? '📷 गैलरी से फ़ोटो भेजी है' : '📷 Sent a photo';
  }
  return clean;
}

function formatShortTime(iso: string, isHi: boolean): string {
  try {
    return new Date(iso).toLocaleTimeString(isHi ? 'hi-IN' : 'en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * WhatsApp-Style Live Chat Notification System:
 * - Listens in real time to Firebase Firestore (asia-south1) across all orders, bookings, and direct shop chats.
 * - Shows a WhatsApp-style floating live notification banner + chime + unread badge whenever a new message arrives.
 * - Syncs chat read & notification status with Firestore (asia-south1) across devices/tabs.
 * - Triggers Web/Browser/ServiceWorker/Android notifications when permission is granted.
 */
export const ChatNotificationManager: React.FC<ChatNotificationManagerProps> = ({
  lang,
  user,
  orders,
  bookings,
  onRefreshAll,
}) => {
  const isHi = isIndicLanguage(lang);
  const [liveThreads, setLiveThreads] = useState<LiveChatThreadSnapshot[]>([]);
  const [readVersion, setReadVersion] = useState(0);
  const [bannerAlert, setBannerAlert] = useState<IncomingBannerAlert | null>(null);
  const [showUnreadDrawer, setShowUnreadDrawer] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ChatThreadTarget | null>(null);
  const [browserNotifPerm, setBrowserNotifPerm] = useState<NotificationPermission | 'unsupported'>(
    () => getNotificationPermissionState()
  );

  const hydratedRef = useRef(false);
  const knownMsgIdsRef = useRef<Set<string>>(new Set());
  const bannerTimerRef = useRef<number | null>(null);
  const allThreadsRef = useRef<LiveChatThreadSnapshot[]>([]);

  useBackHandler(showUnreadDrawer, () => setShowUnreadDrawer(false), BACK_PRIORITY.MODAL + 6);

  // Subscribe to per-thread read-state updates (when any chat modal opens/reads)
  useEffect(() => {
    return subscribeChatReadState(() => {
      setReadVersion((v) => v + 1);
    });
  }, []);

  // Reset tracking when signed-in user changes
  useEffect(() => {
    hydratedRef.current = false;
    knownMsgIdsRef.current = new Set();
    setLiveThreads([]);
    setBannerAlert(null);
    setShowUnreadDrawer(false);
    setReplyTarget(null);
  }, [user?.id]);

  // Live Firestore listener for ALL chat threads belonging to this user
  useEffect(() => {
    if (!user) return;
    const unsub = subscribeToUserChatThreads(user, (threads) => {
      setLiveThreads(threads);
    });
    return unsub;
  }, [user]);

  // Merge Firestore live threads with locally fetched orders/bookings so offline/local state never lags
  const allThreads = useMemo<LiveChatThreadSnapshot[]>(() => {
    if (!user) return [];
    const byKey = new Map<string, LiveChatThreadSnapshot>();

    for (const ord of orders) {
      if (
        ord.customerId !== user.id &&
        ord.shopkeeperId !== user.id &&
        ord.deliveryPartnerId !== user.id
      ) {
        continue;
      }
      const msgs = mergeAndSortMessages([Array.isArray(ord.chatMessages) ? ord.chatMessages : []]);
      if (msgs.length === 0) continue;
      const key = makeChatThreadKey('order', ord.id);
      byKey.set(key, {
        key,
        kind: 'order',
        id: ord.id,
        referenceNo: ord.receiptNo || 'ऑर्डर चैट',
        title: ord.shopName || 'ऑर्डर',
        counterpartyName:
          ord.customerId === user.id ? ord.shopName || 'दुकानदार' : ord.customerName || 'ग्राहक',
        customerId: ord.customerId || '',
        partnerId: ord.shopkeeperId || '',
        chatMessages: msgs,
        updatedAt: ord.updatedAt || msgs[msgs.length - 1]?.createdAt || '',
        serverReadAt:
          ord.chatReadBy && typeof ord.chatReadBy[user.id] === 'string'
            ? ord.chatReadBy[user.id]
            : undefined,
      });
    }

    for (const bk of bookings) {
      if (bk.customerId !== user.id && bk.providerId !== user.id) continue;
      const msgs = mergeAndSortMessages([Array.isArray(bk.chatMessages) ? bk.chatMessages : []]);
      if (msgs.length === 0) continue;
      const kind = bk.isDirectChat ? 'shop' : 'booking';
      const key = makeChatThreadKey(kind, bk.id);
      byKey.set(key, {
        key,
        kind,
        id: bk.id,
        referenceNo: bk.isDirectChat ? 'सीधी चैट' : bk.bookingNo || 'बुकिंग चैट',
        title: bk.shopName || bk.serviceSummary || bk.providerName || 'चैट',
        counterpartyName:
          bk.customerId === user.id
            ? bk.shopName || bk.providerName || 'दुकानदार'
            : bk.customerName || 'ग्राहक',
        customerId: bk.customerId || '',
        partnerId: bk.providerId || '',
        chatMessages: msgs,
        updatedAt: bk.updatedAt || msgs[msgs.length - 1]?.createdAt || '',
        serverReadAt:
          bk.chatReadBy && typeof bk.chatReadBy[user.id] === 'string'
            ? bk.chatReadBy[user.id]
            : undefined,
      });
    }

    // Firestore live threads take priority and merge messages & serverReadAt cleanly
    for (const t of liveThreads) {
      const existing = byKey.get(t.key);
      if (existing) {
        const mergedServerReadAt =
          t.serverReadAt && existing.serverReadAt
            ? t.serverReadAt > existing.serverReadAt
              ? t.serverReadAt
              : existing.serverReadAt
            : t.serverReadAt || existing.serverReadAt;
        byKey.set(t.key, {
          ...existing,
          ...t,
          chatMessages: mergeAndSortMessages([existing.chatMessages, t.chatMessages]),
          serverReadAt: mergedServerReadAt,
        });
      } else {
        byKey.set(t.key, t);
      }
    }

    return Array.from(byKey.values());
  }, [user, orders, bookings, liveThreads]);

  allThreadsRef.current = allThreads;

  const openChatForThread = useCallback(
    (thread: LiveChatThreadSnapshot) => {
      if (!user) return;
      const latestAt = thread.chatMessages[thread.chatMessages.length - 1]?.createdAt;
      markChatThreadRead(user.id, thread.kind, thread.id, latestAt);
      setBannerAlert(null);
      setShowUnreadDrawer(false);
      setReplyTarget({
        kind: thread.kind,
        id: thread.id,
        referenceNo: thread.referenceNo,
        title: thread.title,
        counterpartyName: thread.counterpartyName,
        customerId: thread.customerId,
        partnerId: thread.partnerId,
        initialMessages: thread.chatMessages,
      });
    },
    [user]
  );

  // Listen for ServiceWorker notification click events to jump directly into the clicked chat thread
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event?.data;
      if (data?.type === 'OPEN_CHAT_THREAD' && typeof data.threadKey === 'string') {
        const matched = allThreadsRef.current.find((t) => t.key === data.threadKey);
        if (matched) {
          openChatForThread(matched);
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [openChatForThread]);

  // Detect brand-new incoming messages and trigger Facebook-style top notification banner + chime
  useEffect(() => {
    if (!user) return;

    if (!hydratedRef.current) {
      // Initial hydration: remember existing message IDs so old history doesn't spam popups on page open
      for (const thread of allThreads) {
        for (const msg of thread.chatMessages) {
          knownMsgIdsRef.current.add(msg.id);
        }
      }
      if (allThreads.length > 0 || liveThreads.length > 0) {
        hydratedRef.current = true;
      } else {
        // After a short settle window, mark hydrated even if user starts with 0 threads
        const timer = window.setTimeout(() => {
          hydratedRef.current = true;
        }, 1200);
        return () => window.clearTimeout(timer);
      }
      return;
    }

    const activeKey = getActiveOpenChatKey();
    let newestIncoming: IncomingBannerAlert | null = null;

    for (const thread of allThreads) {
      for (const msg of thread.chatMessages) {
        if (knownMsgIdsRef.current.has(msg.id)) continue;
        knownMsgIdsRef.current.add(msg.id);

        if (msg.senderId === user.id) continue;
        if (activeKey === thread.key) {
          markChatThreadRead(user.id, thread.kind, thread.id, msg.createdAt);
          continue;
        }
        if (
          !newestIncoming ||
          String(msg.createdAt || '').localeCompare(String(newestIncoming.message.createdAt || '')) >= 0
        ) {
          newestIncoming = { thread, message: msg };
        }
      }
    }

    if (newestIncoming) {
      const incoming = newestIncoming;
      setBannerAlert(incoming);
      playWhatsAppChatAlertSound();

      if (bannerTimerRef.current) {
        window.clearTimeout(bannerTimerRef.current);
      }
      bannerTimerRef.current = window.setTimeout(() => {
        setBannerAlert(null);
      }, 10000);

      // Trigger Web / ServiceWorker / Android bridge notification when permitted
      const senderTitle =
        incoming.message.senderName || incoming.thread.counterpartyName || 'DafaiBazaar';
      void triggerBrowserChatNotification({
        title: `${senderTitle} · ${isHi ? 'नया चैट संदेश' : 'New Chat Message'}`,
        body: formatMessagePreview(incoming.message, isHi),
        threadKey: incoming.thread.key,
        onOpen: () => openChatForThread(incoming.thread),
      });
    }
  }, [allThreads, liveThreads.length, user, isHi, openChatForThread]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    };
  }, []);

  // Compute unread incoming threads & total unread count
  const { unreadThreads, totalUnreadCount } = useMemo(() => {
    if (!user) return { unreadThreads: [], totalUnreadCount: 0 };
    const readMap = loadChatReadMap(user.id);
    const activeKey = getActiveOpenChatKey();
    const list: {
      thread: LiveChatThreadSnapshot;
      unreadCount: number;
      lastIncoming: ChatMessage;
    }[] = [];
    let total = 0;

    for (const thread of allThreads) {
      if (activeKey === thread.key) continue;
      const localReadIso = readMap[thread.key] || '';
      const serverReadIso = thread.serverReadAt || '';
      const lastReadIso =
        serverReadIso && localReadIso
          ? serverReadIso > localReadIso
            ? serverReadIso
            : localReadIso
          : serverReadIso || localReadIso;
      const unreadMsgs = thread.chatMessages.filter(
        (m) => m.senderId !== user.id && (!lastReadIso || String(m.createdAt || '') > lastReadIso)
      );
      if (unreadMsgs.length > 0) {
        total += unreadMsgs.length;
        list.push({
          thread,
          unreadCount: unreadMsgs.length,
          lastIncoming: unreadMsgs[unreadMsgs.length - 1],
        });
      }
    }

    list.sort((a, b) =>
      String(b.lastIncoming.createdAt || '').localeCompare(String(a.lastIncoming.createdAt || ''))
    );

    return { unreadThreads: list, totalUnreadCount: total };
  }, [allThreads, user, readVersion]);

  if (!user) return null;

  const handleEnableBrowserAlerts = async () => {
    const perm = await requestBrowserNotificationPermission();
    setBrowserNotifPerm(perm);
  };

  const handleMarkAllChatsRead = () => {
    for (const item of unreadThreads) {
      const latestAt = item.thread.chatMessages[item.thread.chatMessages.length - 1]?.createdAt;
      markChatThreadRead(user.id, item.thread.kind, item.thread.id, latestAt);
    }
    setBannerAlert(null);
    setShowUnreadDrawer(false);
  };

  const activeChatOpen = Boolean(getActiveOpenChatKey() || replyTarget);

  return (
    <>
      {/* 1. WhatsApp-Style Top Floating Chat Notification Banner */}
      {bannerAlert && !replyTarget && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[62] w-[calc(100%-1.5rem)] max-w-md rounded-2xl bg-white text-slate-900 shadow-2xl border-2 border-[#25D366]/45 ring-4 ring-[#25D366]/15 overflow-hidden"
        >
          <div className="h-1.5 w-full bg-gradient-to-r from-[#075E54] via-[#128C7E] to-[#25D366]" />
          <div className="p-3 flex items-start gap-3">
            <button
              type="button"
              onClick={() => openChatForThread(bannerAlert.thread)}
              className="flex-1 min-w-0 text-left flex items-start gap-3 cursor-pointer"
            >
              <div className="relative shrink-0">
                <div className="w-11 h-11 rounded-full bg-[#128C7E] text-white font-bold text-base flex items-center justify-center shadow-xs">
                  {(bannerAlert.message.senderName || bannerAlert.thread.counterpartyName || 'च')
                    .trim()
                    .slice(0, 1)
                    .toUpperCase()}
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#25D366] border-2 border-white" />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm font-bold text-slate-900 truncate">
                      {bannerAlert.message.senderName || bannerAlert.thread.counterpartyName}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full bg-[#25D366]/15 text-[#075E54] text-[10px] font-bold shrink-0">
                      {isHi ? 'नया संदेश' : 'New Message'}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    {formatShortTime(bannerAlert.message.createdAt, isHi)}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-700 line-clamp-2 mt-0.5 leading-snug">
                  {formatMessagePreview(bannerAlert.message, isHi)}
                </p>
                <div className="mt-1.5 flex items-center gap-2 text-[11px] font-bold text-[#075E54]">
                  <span>{isHi ? 'जवाब देने के लिए टैप करें' : 'Tap to reply'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500 font-normal truncate">
                    {bannerAlert.thread.referenceNo}
                  </span>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setBannerAlert(null)}
              aria-label={isHi ? 'सूचना बंद करें' : 'Dismiss chat alert'}
              className="w-7 h-7 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {browserNotifPerm === 'default' && (
            <div className="px-3 py-2 bg-[#E7F8EE] border-t border-[#25D366]/25 flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#075E54] font-medium">
                {isHi
                  ? 'ब्राउज़र/फ़ोन पर WhatsApp जैसी चैट सूचना चालू करें'
                  : 'Enable WhatsApp-style browser/device chat alerts'}
              </span>
              <button
                type="button"
                onClick={() => void handleEnableBrowserAlerts()}
                className="px-2.5 py-1 rounded-lg bg-[#075E54] hover:bg-[#128C7E] text-white font-bold shrink-0 cursor-pointer"
              >
                {isHi ? 'चालू करें' : 'Enable'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 2. WhatsApp-Style Floating Unread Chat Badge & Quick Drawer (ONLY visible when unread > 0) */}
      {totalUnreadCount > 0 && !activeChatOpen && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-[55] flex flex-col items-end gap-2.5">
          {showUnreadDrawer && (
            <div className="w-[calc(100vw-2rem)] max-w-sm rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
              <div className="px-4 py-3 bg-[#075E54] text-white flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span className="text-sm font-bold truncate">
                    {isHi
                      ? `अनरीड चैट संदेश (${totalUnreadCount})`
                      : `Unread Chat Messages (${totalUnreadCount})`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleMarkAllChatsRead}
                    className="text-[11px] font-semibold px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
                  >
                    {isHi ? 'सभी पढ़ें' : 'Mark read'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowUnreadDrawer(false)}
                    aria-label={isHi ? 'बंद करें' : 'Close'}
                    className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {browserNotifPerm === 'default' && (
                <div className="px-3.5 py-2 bg-[#E7F8EE] border-b border-[#25D366]/25 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#075E54] font-medium">
                    {isHi
                      ? 'डिवाइस नोटिफ़िकेशन चालू रखें'
                      : 'Enable device chat notifications'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleEnableBrowserAlerts()}
                    className="px-2.5 py-1 rounded-lg bg-[#128C7E] hover:bg-[#075E54] text-white font-bold shrink-0 cursor-pointer"
                  >
                    {isHi ? 'चालू करें' : 'Enable'}
                  </button>
                </div>
              )}

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                {unreadThreads.map(({ thread, unreadCount, lastIncoming }) => (
                  <button
                    key={thread.key}
                    type="button"
                    onClick={() => openChatForThread(thread)}
                    className="w-full px-3.5 py-3 hover:bg-emerald-50/70 text-left flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    <div className="relative shrink-0">
                      <div className="w-10 h-10 rounded-full bg-[#25D366]/20 text-[#075E54] font-bold text-sm flex items-center justify-center">
                        {(lastIncoming.senderName || thread.counterpartyName || 'च')
                          .trim()
                          .slice(0, 1)
                          .toUpperCase()}
                      </div>
                      <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-[#25D366] text-white text-[10px] font-bold font-mono flex items-center justify-center border-2 border-white">
                        {unreadCount > 9 ? '9+' : unreadCount}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {lastIncoming.senderName || thread.counterpartyName}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {formatShortTime(lastIncoming.createdAt, isHi)}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-700 truncate mt-0.5">
                        {formatMessagePreview(lastIncoming, isHi)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (unreadThreads.length === 1) {
                openChatForThread(unreadThreads[0].thread);
              } else {
                setShowUnreadDrawer((prev) => !prev);
              }
            }}
            aria-label={
              isHi
                ? `${totalUnreadCount} नए अनरीड चैट संदेश देखें`
                : `View ${totalUnreadCount} unread chat messages`
            }
            className="relative w-14 h-14 rounded-full bg-[#25D366] hover:bg-[#1EBE5D] text-white shadow-xl ring-4 ring-[#25D366]/25 flex items-center justify-center transition-transform hover:scale-105 cursor-pointer"
          >
            <MessageCircle className="w-6 h-6" />
            <span className="absolute -top-1 -right-1 min-w-[24px] h-6 px-1.5 rounded-full bg-red-600 text-white text-xs font-bold font-mono tabular-nums flex items-center justify-center border-2 border-white shadow-sm">
              {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
            </span>
          </button>
        </div>
      )}

      {/* 3. Direct Chat Reply Modal opened from Banner or Unread Indicator */}
      <OrderBookingChatModal
        lang={lang}
        user={user}
        target={replyTarget}
        onClose={() => setReplyTarget(null)}
        onMessagesUpdated={() => onRefreshAll?.()}
      />
    </>
  );
};
