import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ExternalLink, QrCode, Smartphone } from 'lucide-react';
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
  const [generatedQrUrl, setGeneratedQrUrl] = useState<string>('');

  const cleanUpi = (payeeUpiId || '').trim();
  const cleanPayee = (payeeName || 'Mr Deepak Pal').trim();
  const cleanNote = (transactionNote || 'DafaiBazaar Payment').trim();
  const formattedAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const upiIntentUrl = buildStandardUpiIntentUrl(cleanUpi, cleanPayee, formattedAmount, cleanNote);
  const uploadedQr = isSafeQrSrc(payeeQrImage) ? payeeQrImage.trim() : '';

  useEffect(() => {
    let active = true;
    if (uploadedQr || !upiIntentUrl) {
      setGeneratedQrUrl('');
      return;
    }
    QRCode.toDataURL(upiIntentUrl, {
      width: 720,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (active) setGeneratedQrUrl(dataUrl);
      })
      .catch(() => {
        if (active) setGeneratedQrUrl('');
      });

    return () => {
      active = false;
    };
  }, [uploadedQr, upiIntentUrl]);

  const effectiveQrSrc = uploadedQr || generatedQrUrl;

  return (
    <div className="space-y-3">
      {/* 1. One-tap UPI App Redirect Options */}
      <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
        <Smartphone className="w-4 h-4 text-emerald-700 shrink-0" />
        <span>
          {isHi
            ? 'एक टैप में UPI ऐप से भुगतान करें (Paytm · PhonePe · Google Pay)'
            : 'Pay in one tap via UPI app (Paytm · PhonePe · Google Pay)'}
        </span>
      </div>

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

      {cleanUpi ? (
        <div className="p-2.5 sm:p-3.5 rounded-xl bg-white border border-slate-200 space-y-3.5">
          {upiIntentUrl && (
            <a
              href={upiIntentUrl}
              className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>
                {isHi
                  ? `${selectedApp} / UPI ऐप में भुगतान करें · ₹${formattedAmount}`
                  : `Pay in ${selectedApp} / UPI App · ₹${formattedAmount}`}
              </span>
            </a>
          )}

          {/* 2. Very Large, Clear QR Code (Scan or Screenshot to Pay — no download buttons or modals) */}
          {effectiveQrSrc && (
            <div className="p-2.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center text-center space-y-3">
              <div className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                <QrCode className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  {isHi
                    ? `QR स्कैन करें या स्क्रीनशॉट लेकर ₹${formattedAmount} भुगतान करें`
                    : `Scan QR or take a screenshot to pay ₹${formattedAmount}`}
                </span>
              </div>

              <div className="w-full max-w-[380px] mx-auto rounded-2xl bg-white p-2.5 sm:p-3 border-2 border-slate-300 shadow-xs">
                <img
                  src={effectiveQrSrc}
                  alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                  referrerPolicy="no-referrer"
                  className="w-full aspect-square block object-contain bg-white"
                />
              </div>

              <div className="space-y-0.5">
                <div className="text-sm font-bold text-emerald-800 tabular-nums">
                  ₹{formattedAmount} · {cleanPayee}
                </div>
                <div className="text-xs font-mono font-semibold text-slate-700 select-all break-all">
                  {cleanUpi}
                </div>
              </div>

              <p className="text-xs font-medium text-slate-700 leading-relaxed max-w-md">
                {isHi
                  ? 'QR स्कैन करें या स्क्रीनशॉट लेकर Paytm, PhonePe या Google Pay से भुगतान करें।'
                  : 'Scan this QR code or take a screenshot to pay with Paytm, PhonePe, or Google Pay.'}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
          <p className="text-xs text-amber-900 leading-relaxed">
            {isHi
              ? missingUpiHintHi ||
                'अभी भुगतान पाने वाले की UPI ID सेव नहीं है। जैसे ही वे अपनी UPI ID / QR जोड़ेंगे, यहाँ भुगतान का विकल्प दिखने लगेगा।'
              : missingUpiHintEn ||
                'Payee UPI ID is not saved yet. Once added, payment options will appear here.'}
          </p>
          {uploadedQr && (
            <div className="flex flex-col items-center text-center gap-2.5 bg-white p-2.5 sm:p-3.5 rounded-xl border border-amber-200">
              <div className="w-full max-w-[380px] mx-auto rounded-2xl bg-white p-2.5 sm:p-3 border-2 border-slate-300">
                <img
                  src={uploadedQr}
                  alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                  referrerPolicy="no-referrer"
                  className="w-full aspect-square block object-contain bg-white"
                />
              </div>
              <p className="text-xs font-medium text-slate-700 leading-relaxed">
                {isHi
                  ? 'QR स्कैन करें या स्क्रीनशॉट लेकर भुगतान करें।'
                  : 'Scan this QR code or take a screenshot to pay.'}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
