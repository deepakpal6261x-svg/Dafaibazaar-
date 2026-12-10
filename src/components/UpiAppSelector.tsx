import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ExternalLink, Smartphone } from 'lucide-react';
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

function isAndroidWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /\bwv\b|; wv\)/i.test(ua);
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
    if (!match) return null;
    const mimeType = match[1];
    const base64 = match[2].replace(/\s+/g, '');
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  } catch {
    return null;
  }
}

async function toPngDataUrl(src: string): Promise<string | null> {
  if (!isSafeQrSrc(src)) return null;
  const trimmed = src.trim();
  if (/^data:image\/png;base64,/i.test(trimmed)) return trimmed;
  return new Promise<string | null>((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || 720;
          canvas.height = img.naturalHeight || 720;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = trimmed;
    } catch {
      resolve(null);
    }
  });
}

async function triggerDirectQrDownload(src: string, fileName: string): Promise<void> {
  if (!isSafeQrSrc(src)) return;
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'DafaiBazaar-UPI-QR.png';
  const webView = isAndroidWebView();

  const pngDataUrl = (await toPngDataUrl(src)) || src.trim();

  // In strict Android WebView, avoid blob: URLs (which can crash DownloadManager);
  // prefer Web Share file save if available, else trigger safe direct link download.
  if (webView) {
    try {
      const blob = pngDataUrl.startsWith('data:image/') ? dataUrlToBlob(pngDataUrl) : null;
      if (
        blob &&
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        typeof File !== 'undefined'
      ) {
        const file = new File([blob], safeFile, { type: blob.type || 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: safeFile });
          return;
        }
      }
    } catch {
      // Fallback to direct link download below
    }
  }

  try {
    const link = document.createElement('a');
    link.href = pngDataUrl;
    link.download = safeFile;
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch {
    // Ignore if environment blocks programmatic download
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
  const qrFileName = `DafaiBazaar-UPI-QR-${formattedAmount || 'pay'}.png`;

  const handleQrOneTapDownload = () => {
    if (!effectiveQrSrc) return;
    void triggerDirectQrDownload(effectiveQrSrc, qrFileName);
  };

  return (
    <div className="space-y-3">
      {/* One-tap UPI App Redirect Options */}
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
        <div className="p-2.5 sm:p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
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

          {/* Clean QR Scanner Only — fills the entire space with zero surrounding text; one tap downloads directly */}
          {effectiveQrSrc && (
            <button
              type="button"
              onClick={handleQrOneTapDownload}
              aria-label={isHi ? 'QR डाउनलोड करें' : 'Download QR'}
              className="w-full max-w-[400px] mx-auto rounded-2xl bg-white p-2 sm:p-2.5 border-2 border-slate-200 hover:border-emerald-600 shadow-xs transition-colors cursor-pointer block"
            >
              <img
                src={effectiveQrSrc}
                alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                referrerPolicy="no-referrer"
                className="w-full aspect-square block object-contain bg-white"
              />
            </button>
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
            <button
              type="button"
              onClick={handleQrOneTapDownload}
              aria-label={isHi ? 'QR डाउनलोड करें' : 'Download QR'}
              className="w-full max-w-[400px] mx-auto rounded-2xl bg-white p-2 sm:p-2.5 border-2 border-slate-200 hover:border-emerald-600 shadow-xs transition-colors cursor-pointer block"
            >
              <img
                src={uploadedQr}
                alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                referrerPolicy="no-referrer"
                className="w-full aspect-square block object-contain bg-white"
              />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
