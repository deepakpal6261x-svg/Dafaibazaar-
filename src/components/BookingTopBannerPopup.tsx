import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Calendar,
  CheckCircle2,
  CreditCard,
  MapPin,
  MessageCircle,
  Phone,
  X,
} from 'lucide-react';
import type { Language } from '../types';
import { isIndicLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';

export interface BookingPopupData {
  bookingNo: string;
  providerName: string;
  shopOrServiceName: string;
  serviceSummary: string;
  scheduledDate: string;
  quotedFee?: number;
  paymentMethod: 'cod' | 'upi_on_delivery';
  notes?: string;
  providerMobile?: string;
  providerWhatsapp?: string;
  providerAddress?: string;
  createdAt?: string;
}

interface BookingTopBannerPopupProps {
  lang: Language;
  booking: BookingPopupData | null;
  onDismiss: () => void;
  onViewInOrders: () => void;
}

export const BookingTopBannerPopup: React.FC<BookingTopBannerPopupProps> = ({
  lang,
  booking,
  onDismiss,
  onViewInOrders,
}) => {
  const isHi = isIndicLanguage(lang);
  const [detailOpen, setDetailOpen] = useState(false);

  // Swipe-to-dismiss state (supports horizontal swipe left/right AND upward swipe like phone OTP banners)
  const [dragX, setDragX] = useState(0);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const resetDrag = () => {
    setDragX(0);
    setDragY(0);
    setIsDragging(false);
    startRef.current = null;
  };

  const handleCloseAll = () => {
    setDetailOpen(false);
    resetDrag();
    onDismiss();
  };

  // Phone Back button closes full detail modal first, or dismisses the top banner before exiting
  useBackHandler(Boolean(booking && detailOpen), () => setDetailOpen(false), BACK_PRIORITY.MODAL + 12);
  useBackHandler(
    Boolean(booking && !detailOpen),
    () => handleCloseAll(),
    BACK_PRIORITY.MODAL + 10
  );

  if (!booking) return null;

  const beginSwipe = (x: number, y: number) => {
    startRef.current = { x, y, moved: false };
    setIsDragging(true);
  };

  const moveSwipe = (x: number, y: number) => {
    if (!startRef.current) return;
    const dx = x - startRef.current.x;
    const dy = y - startRef.current.y;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      startRef.current.moved = true;
    }
    setDragX(dx);
    // Allow upward swipe freely, gently resist downward pull
    setDragY(dy < 0 ? dy : Math.min(dy * 0.25, 18));
  };

  const endSwipe = () => {
    if (!startRef.current) return;
    const wasMoved = startRef.current.moved;
    const shouldDismiss = Math.abs(dragX) > 65 || dragY < -36;
    resetDrag();
    if (shouldDismiss) {
      handleCloseAll();
      return;
    }
    if (!wasMoved) {
      setDetailOpen(true);
    }
  };

  const opacity = isDragging
    ? Math.max(0.25, 1 - Math.max(Math.abs(dragX) / 220, Math.abs(Math.min(dragY, 0)) / 110))
    : 1;

  return (
    <>
      {/* OTP-style Floating Top Notification Banner (shown ONLY when a booking is created) */}
      {!detailOpen && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-2 sm:top-3 left-1/2 z-[70] w-[calc(100%-1rem)] max-w-md select-none touch-none"
          style={{
            transform: `translate3d(calc(-50% + ${dragX}px), ${dragY}px, 0)`,
            opacity,
            transition: isDragging ? 'none' : 'transform 220ms ease-out, opacity 220ms ease-out',
          }}
          onTouchStart={(e) => {
            const touch = e.touches[0];
            if (touch) beginSwipe(touch.clientX, touch.clientY);
          }}
          onTouchMove={(e) => {
            const touch = e.touches[0];
            if (touch) moveSwipe(touch.clientX, touch.clientY);
          }}
          onTouchEnd={() => endSwipe()}
          onTouchCancel={() => resetDrag()}
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest('button[data-banner-close="true"]')) return;
            beginSwipe(e.clientX, e.clientY);
          }}
          onMouseMove={(e) => {
            if (isDragging) moveSwipe(e.clientX, e.clientY);
          }}
          onMouseUp={() => {
            if (isDragging) endSwipe();
          }}
          onMouseLeave={() => {
            if (isDragging) endSwipe();
          }}
        >
          <div className="rounded-2xl bg-white text-slate-900 shadow-2xl border-2 border-emerald-600/80 overflow-hidden cursor-pointer">
            {/* Subtle top drag handle like Android/iOS OTP banner */}
            <div className="pt-1.5 flex justify-center bg-emerald-50/70">
              <span className="w-10 h-1 rounded-full bg-emerald-300" />
            </div>

            <div className="px-3.5 pt-2 pb-3 flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
                <Bell className="w-5 h-5" />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                    {isHi ? 'दफ़ाई बाज़ार · बुकिंग सूचना' : 'DafaiBazaar · Booking Alert'}
                  </span>
                  <span className="text-[11px] font-mono font-bold text-emerald-900 bg-emerald-100 px-2 py-0.5 rounded-md">
                    {booking.bookingNo}
                  </span>
                </div>

                <div className="text-sm font-bold text-slate-900 truncate mt-0.5">
                  {booking.shopOrServiceName}
                </div>

                <div className="text-xs text-slate-700 line-clamp-2 mt-0.5 leading-snug">
                  {booking.serviceSummary} · {booking.scheduledDate}
                  {typeof booking.quotedFee === 'number' && booking.quotedFee > 0
                    ? ` · ₹${booking.quotedFee}`
                    : ''}
                </div>

                <div className="mt-1.5 text-[11px] font-semibold text-emerald-700">
                  {isHi
                    ? 'पूरा विवरण खोलने के लिए टैप करें · हटाने के लिए स्वाइप करें'
                    : 'Tap to open full details · Swipe to dismiss'}
                </div>
              </div>

              <button
                type="button"
                data-banner-close="true"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCloseAll();
                }}
                aria-label={isHi ? 'हटाएं' : 'Dismiss'}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Booking Details Modal (opens when user taps the OTP-style top banner) */}
      {detailOpen && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/65 p-4">
          <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl">
            <div className="sticky top-0 z-10 px-5 py-3.5 bg-white border-b border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                className="min-h-[38px] px-3 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-xs sm:text-sm font-bold text-emerald-900 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>{isHi ? 'वापस जाएं' : 'Go Back'}</span>
              </button>

              <h3 className="text-base font-bold text-slate-900 truncate">
                {isHi ? 'बुकिंग का पूरा विवरण' : 'Booking Details'}
              </h3>

              <button
                type="button"
                onClick={handleCloseAll}
                aria-label={isHi ? 'बंद करें' : 'Close'}
                className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-emerald-800">
                      {isHi ? 'बुकिंग सफलतापूर्वक दर्ज' : 'Booking Confirmed'}
                    </div>
                    <div className="text-base font-mono font-bold text-emerald-950">
                      {booking.bookingNo}
                    </div>
                  </div>
                </div>
                {typeof booking.quotedFee === 'number' && booking.quotedFee > 0 && (
                  <div className="font-mono font-bold text-lg text-emerald-900 shrink-0">
                    ₹{booking.quotedFee}
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-sm">
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    {isHi ? 'दुकान / सेवा प्रदाता' : 'Shop / Service Provider'}
                  </div>
                  <div className="font-bold text-slate-900">{booking.shopOrServiceName}</div>
                  {booking.providerName && booking.providerName !== booking.shopOrServiceName && (
                    <div className="text-xs text-slate-600">{booking.providerName}</div>
                  )}
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    {isHi ? 'काम / बुकिंग विवरण' : 'Service / Booking Summary'}
                  </div>
                  <div className="font-medium text-slate-800">{booking.serviceSummary}</div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Calendar className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>{booking.scheduledDate}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <CreditCard className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      {booking.paymentMethod === 'upi_on_delivery'
                        ? isHi
                          ? 'ऑनलाइन (QR / UTR)'
                          : 'Online (QR / UTR)'
                        : isHi
                        ? 'नकद (Cash)'
                        : 'Cash'}
                    </span>
                  </div>
                </div>

                {booking.providerAddress && (
                  <div className="flex items-start gap-1.5 text-xs text-slate-700 pt-1 border-t border-slate-200">
                    <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{booking.providerAddress}</span>
                  </div>
                )}

                {(booking.providerMobile || booking.providerWhatsapp) && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono font-semibold pt-1">
                    {booking.providerMobile && (
                      <span className="inline-flex items-center gap-1 text-slate-900">
                        <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>{booking.providerMobile}</span>
                      </span>
                    )}
                    {booking.providerWhatsapp && (
                      <span className="inline-flex items-center gap-1 text-emerald-800">
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>WhatsApp: {booking.providerWhatsapp}</span>
                      </span>
                    )}
                  </div>
                )}

                {booking.notes && booking.notes.trim() && (
                  <div className="pt-1.5 border-t border-slate-200 text-xs text-slate-700">
                    <span className="font-semibold text-slate-800">
                      {isHi ? 'नोट / UTR: ' : 'Notes / UTR: '}
                    </span>
                    <span>{booking.notes}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    handleCloseAll();
                    onViewInOrders();
                  }}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm cursor-pointer"
                >
                  {isHi ? 'मेरे ऑर्डर / बुकिंग देखें' : 'View in Orders / Bookings'}
                </button>
                <button
                  type="button"
                  onClick={handleCloseAll}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-sm cursor-pointer"
                >
                  {isHi ? 'बंद करें' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
