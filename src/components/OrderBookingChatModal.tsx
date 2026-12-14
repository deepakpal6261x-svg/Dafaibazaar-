import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ImagePlus, MessageSquare, Send, X } from 'lucide-react';
import type { ChatMessage, Language, UserAccount } from '../types';
import { isIndicLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';
import { apiRequest } from '../utils/api';
import {
  makeChatThreadKey,
  markChatThreadRead,
  mergeAndSortMessages,
  sendThreadMessage,
  setActiveOpenChatKey,
  subscribeToThreadMessages,
  type ChatThreadTarget,
} from '../services/chatService';

interface OrderBookingChatModalProps {
  lang: Language;
  user: UserAccount | null;
  target: ChatThreadTarget | null;
  onClose: () => void;
  onMessagesUpdated?: () => void;
}

const IGNORED_SOUND_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'Tab',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

function compressGalleryImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('फ़ोटो पढ़ी नहीं जा सकी / Could not read image'));
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('फ़ोटो पढ़ी नहीं जा सकी / Could not read image'));
        return;
      }
      const rawUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 720;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawUrl);
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          let out = canvas.toDataURL('image/jpeg', 0.72);
          if (out.length > 260_000) {
            out = canvas.toDataURL('image/jpeg', 0.56);
          }
          resolve(out);
        } catch {
          resolve(rawUrl);
        }
      };
      img.onerror = () => reject(new Error('यह इमेज फ़ाइल समर्थित नहीं है / Unsupported image file'));
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const OrderBookingChatModal: React.FC<OrderBookingChatModalProps> = ({
  lang,
  user,
  target,
  onClose,
  onMessagesUpdated,
}) => {
  const isHi = isIndicLanguage(lang);
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    mergeAndSortMessages([target?.initialMessages || []])
  );
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<string>('');
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastTapAtRef = useRef<number>(0);

  // Close full-screen photo preview first on hardware Back, then close chat modal
  useBackHandler(Boolean(previewPhoto), () => setPreviewPhoto(null), BACK_PRIORITY.MODAL + 10);
  useBackHandler(Boolean(target), onClose, BACK_PRIORITY.MODAL + 8);

  const ensureAudioContext = (): AudioContext | null => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => undefined);
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const playKeyTapSound = () => {
    try {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - lastTapAtRef.current < 22) return;
      lastTapAtRef.current = nowMs;

      const ctx = ensureAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.022);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.045, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.026);
    } catch {
      // Non-fatal if device audio is restricted
    }
  };

  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, []);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setMessages(mergeAndSortMessages([target.initialMessages || []]));
    setDraft('');
    setPendingImage('');
    setPreviewPhoto(null);
    setError(null);

    if (target.kind === 'shop') {
      apiRequest<{ chatMessages: ChatMessage[] }>(`/api/chat/shop/${target.id}`)
        .then((res) => {
          if (!cancelled && Array.isArray(res?.chatMessages) && res.chatMessages.length > 0) {
            setMessages((prev) => mergeAndSortMessages([prev, res.chatMessages]));
          }
        })
        .catch(() => {
          // ignore if thread not created yet
        });
    }

    if (user) {
      setActiveOpenChatKey(makeChatThreadKey(target.kind, target.id));
      const initialLatest = target.initialMessages?.[target.initialMessages.length - 1]?.createdAt;
      markChatThreadRead(user.id, target.kind, target.id, initialLatest);
    }

    const unsubscribe = subscribeToThreadMessages(target.kind, target.id, (liveMsgs) => {
      if (!cancelled) {
        setMessages((prev) => mergeAndSortMessages([prev, liveMsgs]));
        if (user) {
          const latestAt = liveMsgs[liveMsgs.length - 1]?.createdAt;
          markChatThreadRead(user.id, target.kind, target.id, latestAt);
        }
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
      setActiveOpenChatKey(null);
    };
  }, [target?.kind, target?.id, user?.id]);

  useEffect(() => {
    if (!target) return;
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, target]);

  if (!target || !user) return null;

  const handleGalleryFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError(isHi ? 'कृपया केवल फ़ोटो (इमेज) चुनें।' : 'Please choose an image file only.');
      return;
    }
    setError(null);
    try {
      const compressed = await compressGalleryImage(file);
      if (compressed.length > 440_000) {
        setError(
          isHi
            ? 'फ़ोटो का आकार बहुत बड़ा है, कृपया दूसरी फ़ोटो चुनें।'
            : 'Selected photo is too large. Please pick another photo.'
        );
        return;
      }
      setPendingImage(compressed);
    } catch (err: any) {
      setError(
        err?.message || (isHi ? 'गैलरी से फ़ोटो नहीं ली जा सकी।' : 'Could not load gallery photo.')
      );
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if ((!clean && !pendingImage) || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await sendThreadMessage({
        kind: target.kind,
        threadId: target.id,
        sender: user,
        text: clean,
        imageData: pendingImage || undefined,
        customerId: target.customerId,
        partnerId: target.partnerId,
        counterpartyName: target.counterpartyName,
      });
      setMessages((prev) => mergeAndSortMessages([prev, res.chatMessages, [res.message]]));
      setDraft('');
      setPendingImage('');
      onMessagesUpdated?.();
    } catch (err: any) {
      setError(
        err?.message ||
          (isHi ? 'संदेश नहीं भेजा जा सका, कृपया पुनः प्रयास करें।' : 'Could not send message. Try again.')
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-900/65 p-3 sm:p-4">
      <div className="w-full max-w-lg h-[86vh] max-h-[680px] rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Header with "वापस जाएं" button */}
        <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-3 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-xs sm:text-sm font-bold text-emerald-900 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>{isHi ? 'वापस जाएं' : 'Go Back'}</span>
          </button>

          <div className="min-w-0 flex-1 text-center">
            <div className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {target.counterpartyName}
            </div>
            <div className="text-[11px] font-mono text-emerald-800 truncate">
              {target.referenceNo} · {target.title}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isHi ? 'चैट बंद करें' : 'Close chat'}
            className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 text-slate-500 space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                <MessageSquare className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-slate-700">
                {isHi ? 'अभी कोई चैट संदेश नहीं है' : 'No messages yet'}
              </p>
              <p className="text-xs text-slate-500 max-w-xs">
                {isHi
                  ? `${target.counterpartyName} के साथ ऑर्डर/बुकिंग के बारे में नीचे से सीधा संदेश भेजें।`
                  : `Send a direct message to ${target.counterpartyName} about this order or booking below.`}
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isMine = msg.senderId === user.id;
              const timeText = (() => {
                try {
                  return new Date(msg.createdAt).toLocaleTimeString(isHi ? 'hi-IN' : 'en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                } catch {
                  return '';
                }
              })();

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-xs ${
                      isMine
                        ? 'bg-emerald-700 text-white rounded-br-sm'
                        : 'bg-white border border-slate-200 text-slate-900 rounded-bl-sm'
                    }`}
                  >
                    {!isMine && (
                      <div className="text-[11px] font-bold text-emerald-800 mb-0.5">
                        {msg.senderName}
                      </div>
                    )}
                    {msg.imageData && (
                      <button
                        type="button"
                        onClick={() => setPreviewPhoto(msg.imageData || null)}
                        className="block mb-1.5 rounded-xl overflow-hidden cursor-pointer focus:outline-none"
                      >
                        <img
                          src={msg.imageData}
                          alt={isHi ? 'चैट फ़ोटो' : 'Chat photo'}
                          className="max-h-60 w-auto max-w-full rounded-xl object-cover border border-black/10"
                        />
                      </button>
                    )}
                    {msg.text && <div className="whitespace-pre-wrap break-words">{msg.text}</div>}
                    {timeText && (
                      <div
                        className={`text-[10px] mt-1 text-right font-mono ${
                          isMine ? 'text-emerald-100' : 'text-slate-400'
                        }`}
                      >
                        {timeText}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Message Composer with Gallery Photo Picker & Key Tap Sound */}
        <form
          onSubmit={handleSend}
          className="p-3 bg-white border-t border-slate-200 space-y-2 shrink-0"
        >
          {error && <p className="text-xs font-medium text-red-700 px-1">{error}</p>}

          {pendingImage && (
            <div className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={pendingImage}
                  alt={isHi ? 'चुनी गई फ़ोटो' : 'Selected photo'}
                  className="w-12 h-12 rounded-lg object-cover border border-emerald-300 shrink-0"
                />
                <span className="text-xs font-semibold text-emerald-900 truncate">
                  {isHi ? 'गैलरी फ़ोटो भेजने के लिए तैयार' : 'Gallery photo ready to send'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPendingImage('')}
                aria-label={isHi ? 'फ़ोटो हटाएँ' : 'Remove photo'}
                className="min-h-[32px] min-w-[32px] rounded-lg hover:bg-emerald-100 text-emerald-800 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              onChange={handleGalleryFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              disabled={sending}
              title={isHi ? 'गैलरी से फ़ोटो चुनें' : 'Pick photo from gallery'}
              aria-label={isHi ? 'गैलरी से फ़ोटो चुनें' : 'Pick photo from gallery'}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 hover:bg-emerald-50 border border-slate-300 hover:border-emerald-600 text-emerald-800 flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            >
              <ImagePlus className="w-5 h-5" />
            </button>

            <input
              type="text"
              value={draft}
              onFocus={() => {
                ensureAudioContext();
              }}
              onPointerDown={() => {
                ensureAudioContext();
              }}
              onKeyDown={(e) => {
                if (!IGNORED_SOUND_KEYS.has(e.key)) {
                  playKeyTapSound();
                }
              }}
              onChange={(e) => {
                if (e.target.value !== draft) {
                  playKeyTapSound();
                }
                setDraft(e.target.value);
              }}
              maxLength={600}
              placeholder={isHi ? 'अपना संदेश लिखें...' : 'Type your message...'}
              className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-emerald-700 focus:outline-none text-sm text-slate-900"
            />
            <button
              type="submit"
              disabled={sending || (!draft.trim() && !pendingImage)}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>{sending ? (isHi ? 'भेज...' : '...') : isHi ? 'भेजें' : 'Send'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Full-size Photo Preview Lightbox */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-[70] bg-slate-950/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewPhoto(null)}
            aria-label={isHi ? 'फ़ोटो बंद करें' : 'Close photo'}
            className="absolute top-4 right-4 min-h-[42px] min-w-[42px] rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewPhoto}
            alt={isHi ? 'चैट फ़ोटो' : 'Chat photo'}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] max-w-full rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};
