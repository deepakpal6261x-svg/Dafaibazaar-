import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, QrCode } from 'lucide-react';
import type { Language } from '../types';

export type UpiAppChoice = 'QR / UTR';

interface UpiAppSelectorProps {
  lang: Language;
  amount: number;
  payeeName: string;
  payeeUpiId?: string;
  payeeQrImage?: string;
  transactionNote: string;
  selectedApp?: UpiAppChoice;
  onSelectApp?: (app: UpiAppChoice) => void;
  missingUpiHintHi?: string;
  missingUpiHintEn?: string;
}

/**
 * Strips whitespace and non-alphanumeric characters for a clean UTR value.
 */
export function normalizeUtrValue(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 24);
}

/**
 * Validates that a UTR / Transaction Reference has at least 12 alphanumeric characters (max 24).
 */
export function isValidUtr12(raw: string, requireMinEightDigits = false): boolean {
  const clean = normalizeUtrValue(raw);
  if (!/^[A-Za-z0-9]{12,24}$/.test(clean)) return false;
  if (requireMinEightDigits) {
    const digitCount = (clean.match(/\d/g) || []).length;
    return digitCount >= 8;
  }
  return true;
}

function isSafeQrSrc(src?: string): src is string {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  return (
    /^https:\/\//i.test(trimmed) ||
    /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(trimmed)
  );
}

function buildStandardUpiPayload(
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
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'DafaiBazaar-QR.png';
  const webView = isAndroidWebView();
  const pngDataUrl = (await toPngDataUrl(src)) || src.trim();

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
      // Fall back to direct anchor download below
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
  missingUpiHintHi,
  missingUpiHintEn,
}) => {
  const isHi = lang !== 'en';
  const [generatedQrUrl, setGeneratedQrUrl] = useState<string>('');

  const cleanUpi = (payeeUpiId || '').trim();
  const cleanPayee = (payeeName || 'Mr Deepak Pal').trim();
  const cleanNote = (transactionNote || 'DafaiBazaar Payment').trim();
  const formattedAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const upiPayload = buildStandardUpiPayload(cleanUpi, cleanPayee, formattedAmount, cleanNote);
  const uploadedQr = isSafeQrSrc(payeeQrImage) ? payeeQrImage.trim() : '';

  useEffect(() => {
    let active = true;
    if (uploadedQr || !upiPayload) {
      setGeneratedQrUrl('');
      return;
    }
    QRCode.toDataURL(upiPayload, {
      width: 720,
      margin: 2,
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
  }, [uploadedQr, upiPayload]);

  const effectiveQrSrc = uploadedQr || generatedQrUrl;
  const qrFileName = `DafaiBazaar-QR-${formattedAmount || 'pay'}.png`;

  const handleQrSave = () => {
    if (!effectiveQrSrc) return;
    void triggerDirectQrDownload(effectiveQrSrc, qrFileName);
  };

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
        <QrCode className="w-4 h-4 text-emerald-700 shrink-0" />
        <span>
          {isHi
            ? 'भुगतान QR कोड — स्क्रीनशॉट लेकर भुगतान करें'
            : 'Payment QR Code — Take Screenshot & Pay'}
        </span>
      </div>

      {effectiveQrSrc ? (
        <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-emerald-200 shadow-xs space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div className="text-sm font-bold text-slate-900 truncate">{cleanPayee}</div>
            {formattedAmount > 0 && (
              <span className="font-mono tabular-nums font-extrabold text-emerald-800 text-base sm:text-lg">
                ₹{formattedAmount}
              </span>
            )}
          </div>

          {/* Large, High-Contrast QR Code Optimized for Easy Screenshot */}
          <div className="w-full max-w-[360px] mx-auto rounded-2xl bg-white p-3 sm:p-4 border-2 border-slate-200">
            <img
              src={effectiveQrSrc}
              alt={isHi ? 'भुगतान QR कोड' : 'Payment QR Code'}
              referrerPolicy="no-referrer"
              className="w-full aspect-square block object-contain bg-white"
            />
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pt-1">
            <p className="text-xs text-slate-700 text-center sm:text-left leading-relaxed font-medium">
              {isHi
                ? 'इस बड़े QR कोड का स्क्रीनशॉट लें या सेव करके भुगतान करें, फिर नीचे 12-अंक का UTR नंबर सबमिट करें।'
                : 'Take a screenshot or save this QR code to pay, then submit the 12-digit UTR number below.'}
            </p>
            <button
              type="button"
              onClick={handleQrSave}
              className="min-h-[40px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{isHi ? 'QR सेव करें' : 'Save QR'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
          <p className="text-xs text-amber-900 leading-relaxed">
            {isHi
              ? missingUpiHintHi ||
                'अभी प्राप्तकर्ता का QR कोड अपलोड नहीं है। कृपया दुकानदार/प्रदाता से सीधे संपर्क करें या नकद भुगतान चुनें।'
              : missingUpiHintEn ||
                'Payee QR code is not uploaded yet. Please contact the shopkeeper/provider directly or choose cash payment.'}
          </p>
        </div>
      )}
    </div>
  );
};
