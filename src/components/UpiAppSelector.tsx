import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, QrCode, Smartphone } from 'lucide-react';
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
  webUrl: string;
  activeClass: string;
  badgeClass: string;
}[] = [
  {
    id: 'Paytm',
    label: 'Paytm',
    shortTag: 'UPI',
    webUrl: 'https://paytm.com/',
    activeClass: 'border-sky-600 bg-sky-50 text-sky-950 ring-2 ring-sky-600/20',
    badgeClass: 'bg-sky-600 text-white',
  },
  {
    id: 'PhonePe',
    label: 'PhonePe',
    shortTag: 'UPI',
    webUrl: 'https://www.phonepe.com/',
    activeClass: 'border-indigo-700 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-700/20',
    badgeClass: 'bg-indigo-700 text-white',
  },
  {
    id: 'Google Pay',
    label: 'Google Pay',
    shortTag: 'GPay',
    webUrl: 'https://pay.google.com/',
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

async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for Android WebView environments where navigator.clipboard is restricted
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
  const [guideOpen, setGuideOpen] = useState(false);

  const cleanUpi = (payeeUpiId || '').trim();
  const cleanPayee = (payeeName || 'DafaiBazaar').trim();
  const cleanNote = (transactionNote || 'DafaiBazaar Payment').trim();
  const formattedAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const selectedMeta = UPI_APPS.find((a) => a.id === selectedApp) || UPI_APPS[0];
  const safeQr = isSafeQrSrc(payeeQrImage) ? payeeQrImage.trim() : '';

  const handleCopyUpi = async () => {
    if (!cleanUpi) return;
    const ok = await copyTextSafe(cleanUpi);
    if (ok) {
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2500);
    }
    setGuideOpen(true);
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
    setGuideOpen(true);
  };

  const handleGuidedAppPay = async () => {
    if (!cleanUpi) return;
    const ok = await copyTextSafe(cleanUpi);
    if (ok) {
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 3000);
    }
    setGuideOpen(true);
  };

  return (
    <div className="space-y-3">
      <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
        <Smartphone className="w-4 h-4 text-emerald-700 shrink-0" />
        <span>
          {isHi
            ? 'अपना पसंदीदा UPI ऐप चुनें (Paytm · PhonePe · Google Pay)'
            : 'Choose your UPI App (Paytm · PhonePe · Google Pay)'}
        </span>
      </div>

      {/* 3-App Selector Grid: Paytm, PhonePe, Google Pay side-by-side */}
      <div className="grid grid-cols-3 gap-2">
        {UPI_APPS.map((app) => {
          const isSelected = selectedApp === app.id;
          return (
            <button
              key={app.id}
              type="button"
              onClick={() => onSelectApp(app.id)}
              className={`min-h-[54px] px-2.5 py-2 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 ${
                isSelected
                  ? app.activeClass
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
              }`}
            >
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide ${
                  isSelected ? app.badgeClass : 'bg-slate-100 text-slate-600'
                }`}
              >
                {app.shortTag}
              </span>
              <span className="text-xs font-bold leading-tight">{app.label}</span>
            </button>
          );
        })}
      </div>

      {/* WebView-safe Payment Details + Copy UPI + QR + Standard HTTPS Web Option (zero custom scheme redirects) */}
      {cleanUpi ? (
        <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500">
                {isHi ? 'भुगतान पाने वाले की UPI ID' : 'Payee UPI ID'} ({cleanPayee})
              </div>
              <div className="text-sm font-mono font-bold text-slate-900 break-all select-all">
                {cleanUpi}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyUpi}
              className="min-h-[36px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {copiedUpi ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUpi ? (isHi ? 'UPI कॉपी हुआ' : 'UPI Copied') : isHi ? 'UPI कॉपी करें' : 'Copy UPI'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs">
            <div>
              <div className="text-[10px] text-slate-500">{isHi ? 'राशि (Amount)' : 'Amount'}</div>
              <div className="font-bold text-emerald-800 tabular-nums">₹{formattedAmount}</div>
            </div>
            <div className="min-w-0">
              <div className="text-[10px] text-slate-500">{isHi ? 'रिफरेंस / नोट' : 'Reference Note'}</div>
              <div className="font-medium text-slate-800 truncate">{cleanNote}</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleGuidedAppPay}
              className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copiedUpi ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
              <span>
                {isHi
                  ? `${selectedApp} से भुगतान (UPI कॉपी करें) · ₹${formattedAmount}`
                  : `Pay with ${selectedApp} (Copy UPI) · ₹${formattedAmount}`}
              </span>
            </button>

            <button
              type="button"
              onClick={handleCopyFullDetails}
              className="min-h-[42px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {copiedDetails ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>
                {copiedDetails
                  ? isHi
                    ? 'विवरण कॉपी हुआ'
                    : 'Details Copied'
                  : isHi
                  ? 'पूरा विवरण कॉपी'
                  : 'Copy Details'}
              </span>
            </button>

            <a
              href={selectedMeta.webUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>{isHi ? `${selectedApp} वेबसाइट` : `${selectedApp} Web`}</span>
            </a>
          </div>

          {guideOpen && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                {isHi
                  ? `UPI ID (${cleanUpi}) कॉपी हो गई है। अब अपने फोन में ${selectedApp} (या कोई भी UPI ऐप) खोलें → 'To UPI ID / UPI नंबर' चुनें → यह UPI ID पेस्ट करके ₹${formattedAmount} भेजें और भुगतान के बाद UTR नंबर दर्ज करें।`
                  : `UPI ID (${cleanUpi}) copied. Open ${selectedApp} (or any UPI app) on your phone → choose 'Pay to UPI ID' → paste this UPI ID, pay ₹${formattedAmount}, and enter the UTR below.`}
              </div>
            </div>
          )}

          {safeQr ? (
            <div className="pt-2 border-t border-slate-100 flex items-center gap-3">
              <img
                src={safeQr}
                alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                referrerPolicy="no-referrer"
                className="w-28 h-28 rounded-xl object-contain bg-white border border-slate-200 p-1 shrink-0"
              />
              <p className="text-xs text-slate-600 leading-relaxed">
                {isHi
                  ? `आप Paytm, PhonePe या Google Pay से यह QR कोड स्कैन करके या ऊपर दी UPI ID कॉपी करके सीधे ₹${formattedAmount} का भुगतान कर सकते हैं (₹0 गेटवे शुल्क)।`
                  : `Scan this QR using Paytm, PhonePe, or Google Pay, or copy the UPI ID above to pay ₹${formattedAmount} directly (₹0 gateway fee).`}
              </p>
            </div>
          ) : (
            <div className="pt-2 border-t border-slate-100 flex items-start gap-2 text-[11px] text-slate-600">
              <QrCode className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <span>
                {isHi
                  ? `ऊपर दी UPI ID कॉपी करें और अपने फोन में ${selectedApp} ऐप खोलकर ₹${formattedAmount} का सुरक्षित भुगतान करें (₹0 अतिरिक्त शुल्क)।`
                  : `Copy the UPI ID above and open ${selectedApp} on your phone to send ₹${formattedAmount} safely (₹0 extra fee).`}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
          <p className="text-xs text-amber-900 leading-relaxed">
            {isHi
              ? missingUpiHintHi ||
                'अभी भुगतान पाने वाले की UPI ID सेव नहीं है। जैसे ही वे अपनी UPI ID / QR जोड़ेंगे, यहाँ सुरक्षित कॉपी और QR भुगतान विकल्प दिखाई देगा।'
              : missingUpiHintEn ||
                'Payee UPI ID is not saved yet. Once added, safe UPI ID copy and QR payment details will appear here.'}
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

