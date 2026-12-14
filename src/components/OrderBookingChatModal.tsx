import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, MessageSquare, Send, X } from 'lucide-react';
import type { ChatMessage, Language, UserAccount } from '../types';
import { isIndicLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';
import { apiRequest } from '../utils/api';
import {
  mergeAndSortMessages,
  sendThreadMessage,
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
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Phone hardware Back button closes the chat modal first without exiting the app
  useBackHandler(Boolean(target), onClose, BACK_PRIORITY.MODAL + 8);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setMessages(mergeAndSortMessages([target.initialMessages || []]));
    setDraft('');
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

    const unsubscribe = subscribeToThreadMessages(target.kind, target.id, (liveMsgs) => {
      if (!cancelled) {
        setMessages((prev) => mergeAndSortMessages([prev, liveMsgs]));
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [target?.kind, target?.id]);

  useEffect(() => {
    if (!target) return;
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, target]);

  if (!target || !user) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await sendThreadMessage({
        kind: target.kind,
        threadId: target.id,
        sender: user,
        text: clean,
        customerId: target.customerId,
        partnerId: target.partnerId,
        counterpartyName: target.counterpartyName,
      });
      setMessages((prev) => mergeAndSortMessages([prev, res.chatMessages, [res.message]]));
      setDraft('');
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
                    <div className="whitespace-pre-wrap break-words">{msg.text}</div>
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

        {/* Message Composer */}
        <form
          onSubmit={handleSend}
          className="p-3 bg-white border-t border-slate-200 space-y-2 shrink-0"
        >
          {error && <p className="text-xs font-medium text-red-700 px-1">{error}</p>}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={600}
              placeholder={isHi ? 'अपना संदेश लिखें...' : 'Type your message...'}
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-emerald-700 focus:outline-none text-sm text-slate-900"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>{sending ? (isHi ? 'भेज...' : '...') : isHi ? 'भेजें' : 'Send'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
