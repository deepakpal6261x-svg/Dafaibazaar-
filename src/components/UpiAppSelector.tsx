import React, { useState } from 'react';
import { Check, Copy, ExternalLink, QrCode, Smartphone } from 'lucide-react';
import type { Language } from '../types';

export type UpiAppChoice = 'Paytm' | 'PhonePe' | 'Google Pay';

interface UpiAppSelectorProps {
  lang: Language;
  amount: number;
  payeeName: string;
  payeeUpiId?: string;
  payeeQrImage?: string;
  transactionNote: string;
  selectedApp: UpiAppChoice;
  onSelectApp: (app: UpiAppChoice) => void;
  missingUpiHintHi?: string;
  missingUpiHintEn?: string;
}

const UPI_APPS: {
  id: UpiAppChoice;
  label: string;
  shortTag: string;
  activeClass: string;
  badgeClass: string;
}[] = [
  {
    id: 'Paytm',
    label: 'Paytm',
    shortTag: 'UPI',
    activeClass: 'border-sky-600 bg-sky-50 text-sky-950 ring-2 ring-sky-600/20',
    badgeClass: 'bg-sky-600 text-white',
  },
  {
    id: 'PhonePe',
    label: 'PhonePe',
    shortTag: 'UPI',
    activeClass: 'border-indigo-700 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-700/20',
    badgeClass: 'bg-indigo-700 text-white',
  },
  {
    id: 'Google Pay',
    label: 'Google Pay',
    shortTag: 'GPay',
    activeClass: 'border-emerald-700 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-700/20',
    badgeClass: 'bg-emerald-700 text-white',
  },
];

function isSafeQrSrc(src?: string): src is string {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  return (
    /^https:\/\//i.test(trimmed) ||
    /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(trimmed)
  );
}

function buildStandardUpiIntentUrl(
  payeeUpiId: string,
  payeeName: string,
  amount: number,
  note: string
): string {
  const cleanUpi = payeeUpiId.trim();
  if (!cleanUpi || !/^[a-zA-Z0-9._-]{2,80}@[a-zA-Z0-9.-]{2,40}$/.test(cleanUpi)) {
    return '';
  }
  const params = new URLSearchParams();
  params.set('pa', cleanUpi);
  params.set('pn', (payeeName || 'DafaiBazaar').trim().slice(0, 60));
  if (Number.isFinite(amount) && amount > 0) {
    params.set('am', Number.isInteger(amount) ? String(amount) : amount.toFixed(2));
  }
  params.set('cu', 'INR');
  const cleanNote = (note || '').trim().slice(0, 60);
  if (cleanNote) {
    params.set('tn', cleanNote);
  }
  return `upi://pay?${params.toString()}`;
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for environments where navigator.clipboard is restricted
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const UpiAppSelector: React.FC<UpiAppSelectorProps> = ({
  lang,
  amount,
  payeeName,
  payeeUpiId,
  payeeQrImage,
  transactionNote,
  selectedApp,
  onSelectApp,
  missingUpiHintHi,
  missingUpiHintEn,
}) => {
  const isHi = lang !== 'en';
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [copiedDetails, setCopiedDetails] = useState(false);

  const cleanUpi = (payeeUpiId || '').trim();
  const cleanPayee = (payeeName || 'DafaiBazaar').trim();
  const cleanNote = (transactionNote || 'DafaiBazaar Payment').trim();
  const formattedAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const upiIntentUrl = buildStandardUpiIntentUrl(cleanUpi, cleanPayee, formattedAmount, cleanNote);
  const safeQr = isSafeQrSrc(payeeQrImage) ? payeeQrImage.trim() : '';

  const handleCopyUpi = async () => {
    if (!cleanUpi) return;
    const ok = await copyTextSafe(cleanUpi);
    if (ok) {
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2500);
    }
  };

  const handleCopyFullDetails = async () => {
    if (!cleanUpi) return;
    const summary = isHi
      ? `दफ़ाई बाज़ार · DafaiBazaar पेमेंट विवरण\nनाम: ${cleanPayee}\nUPI ID: ${cleanUpi}\nराशि: ₹${formattedAmount}\nविवरण: ${cleanNote}`
      : `DafaiBazaar Payment Details\nPayee: ${cleanPayee}\nUPI ID: ${cleanUpi}\nAmount: ₹${formattedAmount}\nNote: ${cleanNote}`;
    const ok = await copyTextSafe(summary);
    if (ok) {
      setCopiedDetails(true);
      setTimeout(() => setCopiedDetails(false), 2500);
    }
  };

  return (
    <div className="space-y-3">
      <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
        <Smartphone className="w-4 h-4 text-emerald-700 shrink-0" />
        <span>
          {isHi
            ? 'UPI ऐप पर टैप करके सीधे भुगतान करें (Paytm · PhonePe · Google Pay)'
            : 'Tap a UPI App to pay directly (Paytm · PhonePe · Google Pay)'}
        </span>
      </div>

      {/* 3-App Direct UPI Intent Grid: tapping Paytm, PhonePe, or Google Pay triggers standard upi://pay intent */}
      <div className="grid grid-cols-3 gap-2">
        {UPI_APPS.map((app) => {
          const isSelected = selectedApp === app.id;
          const cardClass = `min-h-[54px] px-2.5 py-2 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 ${
            isSelected
              ? app.activeClass
              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
          }`;
          const content = (
            <>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide ${
                  isSelected ? app.badgeClass : 'bg-slate-100 text-slate-600'
                }`}
              >
                {app.shortTag}
              </span>
              <span className="text-xs font-bold leading-tight">{app.label}</span>
            </>
          );

          if (upiIntentUrl) {
            return (
              <a
                key={app.id}
                href={upiIntentUrl}
                onClick={() => onSelectApp(app.id)}
                className={cardClass}
              >
                {content}
              </a>
            );
          }

          return (
            <button
              key={app.id}
              type="button"
              onClick={() => onSelectApp(app.id)}
              className={cardClass}
            >
              {content}
            </button>
          );
        })}
      </div>

      {/* Direct UPI Payment Button + Simple Copy / QR Fallback */}
      {cleanUpi ? (
        <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-3">
          {upiIntentUrl && (
            <a
              href={upiIntentUrl}
              className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>
                {isHi
                  ? `${selectedApp} / UPI ऐप खोलें · ₹${formattedAmount}`
                  : `Open ${selectedApp} / UPI App · ₹${formattedAmount}`}
              </span>
            </a>
          )}

          {/* Simple fallback if UPI app does not open or user is in browser */}
          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <div className="text-[11px] text-slate-500">
              {isHi
                ? 'यदि UPI ऐप अपने आप न खुले (या ब्राउज़र में हों), तो नीचे से UPI ID कॉपी करें या QR स्कैन करें:'
                : 'If the UPI app does not open automatically (or in browser), copy the UPI ID or scan QR below:'}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-500">
                  {isHi ? 'UPI ID' : 'UPI ID'} ({cleanPayee})
                </div>
                <div className="text-sm font-mono font-bold text-slate-900 break-all select-all">
                  {cleanUpi}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyUpi}
                  className="min-h-[36px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedUpi ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedUpi ? (isHi ? 'कॉपी हुआ' : 'Copied') : isHi ? 'UPI कॉपी करें' : 'Copy UPI'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyFullDetails}
                  className="min-h-[36px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedDetails ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedDetails
                      ? isHi
                        ? 'विवरण कॉपी'
                        : 'Copied'
                      : isHi
                      ? 'विवरण कॉपी'
                      : 'Copy Details'}
                  </span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs">
              <div>
                <div className="text-[10px] text-slate-500">{isHi ? 'राशि (Amount)' : 'Amount'}</div>
                <div className="font-bold text-emerald-800 tabular-nums">₹{formattedAmount}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500">{isHi ? 'विवरण (Note)' : 'Note'}</div>
                <div className="font-medium text-slate-800 truncate">{cleanNote}</div>
              </div>
            </div>

            {safeQr ? (
              <div className="pt-1 flex items-center gap-3">
                <img
                  src={safeQr}
                  alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                  referrerPolicy="no-referrer"
                  className="w-28 h-28 rounded-xl object-contain bg-white border border-slate-200 p-1 shrink-0"
                />
                <p className="text-xs text-slate-600 leading-relaxed">
                  {isHi
                    ? `Paytm, PhonePe या Google Pay से यह QR कोड स्कैन करके सीधे ₹${formattedAmount} का भुगतान करें (₹0 गेटवे शुल्क)।`
                    : `Scan this QR with Paytm, PhonePe, or Google Pay to pay ₹${formattedAmount} directly (₹0 gateway fee).`}
                </p>
              </div>
            ) : (
              <div className="flex items-start gap-2 text-[11px] text-slate-500">
                <QrCode className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>
                  {isHi
                    ? `भुगतान के बाद नीचे UTR / ट्रांज़ैक्शन नंबर दर्ज कर सकते हैं (₹0 अतिरिक्त शुल्क)।`
                    : `After paying, you can enter the UTR / Transaction ID below (₹0 extra fee).`}
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
          <p className="text-xs text-amber-900 leading-relaxed">
            {isHi
              ? missingUpiHintHi ||
                'अभी भुगतान पाने वाले की UPI ID सेव नहीं है। जैसे ही वे अपनी UPI ID / QR जोड़ेंगे, ऊपर दिए Paytm, PhonePe और Google Pay बटन सीधे UPI पेमेंट ऐप खोल देंगे।'
              : missingUpiHintEn ||
                'Payee UPI ID is not saved yet. Once added, tapping Paytm, PhonePe, or Google Pay will directly launch the UPI payment app.'}
          </p>
          {safeQr && (
            <img
              src={safeQr}
              alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
              referrerPolicy="no-referrer"
              className="w-28 h-28 rounded-xl object-contain bg-white border border-slate-200 p-1"
            />
          )}
        </div>
      )}
    </div>
  );
};


