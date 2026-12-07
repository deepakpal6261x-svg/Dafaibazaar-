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
  scheme: string;
  activeClass: string;
  badgeClass: string;
}[] = [
  {
    id: 'Paytm',
    label: 'Paytm',
    shortTag: 'UPI',
    scheme: 'paytmmp://pay',
    activeClass: 'border-sky-600 bg-sky-50 text-sky-950 ring-2 ring-sky-600/20',
    badgeClass: 'bg-sky-600 text-white',
  },
  {
    id: 'PhonePe',
    label: 'PhonePe',
    shortTag: 'UPI',
    scheme: 'phonepe://pay',
    activeClass: 'border-indigo-700 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-700/20',
    badgeClass: 'bg-indigo-700 text-white',
  },
  {
    id: 'Google Pay',
    label: 'Google Pay',
    shortTag: 'GPay',
    scheme: 'tez://upi/pay',
    activeClass: 'border-emerald-700 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-700/20',
    badgeClass: 'bg-emerald-700 text-white',
  },
];

function buildUpiQuery(payeeUpiId: string, payeeName: string, amount: number, note: string): string {
  const params = new URLSearchParams({
    pa: payeeUpiId.trim(),
    pn: (payeeName || 'DafaiBazaar').trim().slice(0, 60),
    cu: 'INR',
    tn: note.trim().slice(0, 60),
  });
  if (Number.isFinite(amount) && amount > 0) {
    params.set('am', amount.toFixed(2));
  }
  return params.toString();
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
  const [copied, setCopied] = useState(false);

  const cleanUpi = (payeeUpiId || '').trim();
  const query = cleanUpi ? buildUpiQuery(cleanUpi, payeeName, amount, transactionNote) : '';
  const selectedMeta = UPI_APPS.find((a) => a.id === selectedApp) || UPI_APPS[0];
  const selectedDeepLink = query ? `${selectedMeta.scheme}?${query}` : '';
  const universalUpiLink = query ? `upi://pay?${query}` : '';

  const handleCopyUpi = async () => {
    if (!cleanUpi) return;
    try {
      await navigator.clipboard.writeText(cleanUpi);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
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

      {/* Payee UPI ID + Direct Redirect Links + QR */}
      {cleanUpi ? (
        <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500">
                {isHi ? 'भुगतान पाने वाले की UPI ID' : 'Payee UPI ID'} ({payeeName})
              </div>
              <div className="text-sm font-mono font-bold text-slate-900 truncate">{cleanUpi}</div>
            </div>
            <button
              type="button"
              onClick={handleCopyUpi}
              className="min-h-[34px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? (isHi ? 'कॉपी हुआ' : 'Copied') : isHi ? 'UPI कॉपी करें' : 'Copy UPI'}</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href={selectedDeepLink}
              className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>
                {isHi
                  ? `${selectedApp} खोलें · ₹${amount}`
                  : `Open ${selectedApp} · ₹${amount}`}
              </span>
            </a>
            <a
              href={universalUpiLink}
              className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{isHi ? 'कोई भी UPI ऐप' : 'Any UPI App'}</span>
            </a>
          </div>

          {payeeQrImage && (
            <div className="pt-2 border-t border-slate-100 flex items-center gap-3">
              <img
                src={payeeQrImage}
                alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                referrerPolicy="no-referrer"
                className="w-28 h-28 rounded-xl object-contain bg-white border border-slate-200 p-1 shrink-0"
              />
              <p className="text-xs text-slate-600 leading-relaxed">
                {isHi
                  ? `आप Paytm, PhonePe या Google Pay से यह QR कोड स्कैन करके सीधे ₹${amount} का भुगतान कर सकते हैं (₹0 गेटवे शुल्क)।`
                  : `Scan this QR using Paytm, PhonePe, or Google Pay to pay ₹${amount} directly (₹0 gateway fee).`}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
          <p className="text-xs text-amber-900 leading-relaxed">
            {isHi
              ? missingUpiHintHi ||
                'अभी भुगतान पाने वाले की UPI ID सेव नहीं है। जैसे ही वे अपनी UPI ID / QR जोड़ेंगे, ऊपर दिए Paytm, PhonePe और Google Pay बटन सीधे भुगतान ऐप खोल देंगे।'
              : missingUpiHintEn ||
                'Payee UPI ID is not saved yet. Once added, the Paytm, PhonePe, and Google Pay buttons will launch the app directly with pre-filled details.'}
          </p>
          {payeeQrImage && (
            <img
              src={payeeQrImage}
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
