import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  QrCode,
  ScanLine,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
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

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
    if (!match) return null;
    const mimeType = match[1];
    const base64 = match[2].replace(/\s+/g, '');
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  } catch {
    return null;
  }
}

async function imageSrcToPngBlob(src: string): Promise<Blob | null> {
  if (!isSafeQrSrc(src)) return null;
  const trimmed = src.trim();
  if (/^data:image\//i.test(trimmed)) {
    const directBlob = dataUrlToBlob(trimmed);
    if (directBlob) return directBlob;
  }
  try {
    const resp = await fetch(trimmed, { mode: 'cors' });
    if (resp.ok) {
      return await resp.blob();
    }
  } catch {
    // Fallback to canvas conversion below
  }
  return new Promise<Blob | null>((resolve) => {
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
          canvas.toBlob((blob) => resolve(blob), 'image/png');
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

function triggerBlobDownload(blob: Blob, fileName: string): boolean {
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'DafaiBazaar-UPI-QR.png';
  try {
    const objUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objUrl;
    link.download = safeFile;
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objUrl), 15000);
    return true;
  } catch {
    return false;
  }
}

async function downloadPngQrSafe(src: string, fileName: string): Promise<boolean> {
  if (!isSafeQrSrc(src)) return false;
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'DafaiBazaar-UPI-QR.png';
  const blob = await imageSrcToPngBlob(src);
  if (blob && triggerBlobDownload(blob, safeFile)) {
    return true;
  }
  try {
    const link = document.createElement('a');
    link.href = src;
    link.download = safeFile;
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    return false;
  }
}

function downloadSvgQrSafe(svgMarkup: string, fileName: string): boolean {
  if (!svgMarkup || !svgMarkup.trim().startsWith('<svg')) return false;
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  return triggerBlobDownload(blob, fileName);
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
  const [downloadedFormat, setDownloadedFormat] = useState<'png' | 'svg' | 'share' | null>(null);
  const [qrModalMode, setQrModalMode] = useState<'scan' | 'download' | null>(null);
  const [generatedQrUrl, setGeneratedQrUrl] = useState<string>('');
  const [generatedQrSvg, setGeneratedQrSvg] = useState<string>('');
  const [canShareFile, setCanShareFile] = useState(false);

  const cleanUpi = (payeeUpiId || '').trim();
  const cleanPayee = (payeeName || 'Mr Deepak Pal').trim();
  const cleanNote = (transactionNote || 'DafaiBazaar Payment').trim();
  const formattedAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const upiIntentUrl = buildStandardUpiIntentUrl(cleanUpi, cleanPayee, formattedAmount, cleanNote);
  const uploadedQr = isSafeQrSrc(payeeQrImage) ? payeeQrImage.trim() : '';

  useEffect(() => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && typeof File !== 'undefined') {
        const probe = new File([new Uint8Array([1])], 'qr.png', { type: 'image/png' });
        setCanShareFile(navigator.canShare({ files: [probe] }));
      }
    } catch {
      setCanShareFile(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (uploadedQr || !upiIntentUrl) {
      setGeneratedQrUrl('');
      setGeneratedQrSvg('');
      return;
    }
    QRCode.toDataURL(upiIntentUrl, {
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

    QRCode.toString(upiIntentUrl, {
      type: 'svg',
      width: 720,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((svgStr) => {
        if (active) setGeneratedQrSvg(svgStr);
      })
      .catch(() => {
        if (active) setGeneratedQrSvg('');
      });

    return () => {
      active = false;
    };
  }, [uploadedQr, upiIntentUrl]);

  const effectiveQrSrc = uploadedQr || generatedQrUrl;
  const qrBaseName = `DafaiBazaar-UPI-QR-${formattedAmount || 'pay'}`;

  const handleCopyUpi = async () => {
    if (!cleanUpi) return;
    const ok = await copyTextSafe(cleanUpi);
    if (ok) {
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 3000);
    }
  };

  const handleDownloadPng = async (openPreview = true) => {
    if (!effectiveQrSrc) return;
    const ok = await downloadPngQrSafe(effectiveQrSrc, `${qrBaseName}.png`);
    if (ok) {
      setDownloadedFormat('png');
    }
    if (openPreview) {
      setQrModalMode('download');
    }
  };

  const handleDownloadSvg = () => {
    if (!generatedQrSvg) return;
    const ok = downloadSvgQrSafe(generatedQrSvg, `${qrBaseName}.svg`);
    if (ok) {
      setDownloadedFormat('svg');
    }
  };

  const handleShareSaveQr = async () => {
    if (!effectiveQrSrc || !canShareFile) return;
    try {
      const blob = await imageSrcToPngBlob(effectiveQrSrc);
      if (!blob) return;
      const file = new File([blob], `${qrBaseName}.png`, { type: blob.type || 'image/png' });
      await navigator.share({
        title: isHi ? 'DafaiBazaar पेमेंट QR कोड' : 'DafaiBazaar Payment QR Code',
        text: isHi
          ? `${cleanPayee} को ₹${formattedAmount} भुगतान करने का UPI QR कोड`
          : `UPI QR code to pay ₹${formattedAmount} to ${cleanPayee}`,
        files: [file],
      });
      setDownloadedFormat('share');
    } catch {
      // User cancelled share or WebView blocked share — large preview remains open for long-press save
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

      {/* Direct UPI Payment Button + Large Prominent QR Code (Download + Scan) + Copy UPI Fallback */}
      {cleanUpi ? (
        <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3.5">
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

          {/* Large Clear QR Code Card with "QR डाउनलोड करें" & "QR स्कैन" */}
          {effectiveQrSrc && (
            <div className="p-2.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center text-center space-y-3">
              <div className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                <QrCode className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  {isHi
                    ? `QR कोड स्कैन या डाउनलोड करके ₹${formattedAmount} भुगतान करें`
                    : `Scan or Download QR Code to Pay ₹${formattedAmount}`}
                </span>
              </div>

              {upiIntentUrl ? (
                <a
                  href={upiIntentUrl}
                  title={isHi ? 'UPI ऐप खोलने के लिए QR पर टैप करें' : 'Tap QR to open UPI app'}
                  className="block w-full max-w-[304px] mx-auto rounded-2xl bg-white p-2.5 sm:p-3.5 border-2 border-slate-300 hover:border-emerald-600 shadow-xs transition-colors"
                >
                  <img
                    src={effectiveQrSrc}
                    alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                    referrerPolicy="no-referrer"
                    className="w-full max-w-[280px] aspect-square mx-auto block object-contain bg-white"
                  />
                </a>
              ) : (
                <div className="w-full max-w-[304px] mx-auto rounded-2xl bg-white p-2.5 sm:p-3.5 border-2 border-slate-300 shadow-xs">
                  <img
                    src={effectiveQrSrc}
                    alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                    referrerPolicy="no-referrer"
                    className="w-full max-w-[280px] aspect-square mx-auto block object-contain bg-white"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                <button
                  type="button"
                  onClick={() => handleDownloadPng(true)}
                  className="flex-1 min-w-[140px] min-h-[42px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  {downloadedFormat ? (
                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>{isHi ? 'QR डाउनलोड करें' : 'Download QR'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setQrModalMode('scan')}
                  className="flex-1 min-w-[140px] min-h-[42px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ScanLine className="w-4 h-4 shrink-0" />
                  <span>{isHi ? 'QR स्कैन' : 'Scan QR'}</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-600 leading-relaxed max-w-md">
                {isHi
                  ? 'Paytm, PhonePe या Google Pay से इस बड़े QR कोड को स्कैन करें, "QR डाउनलोड करें" से सेव करें, या सीधे UPI ऐप खोलने के लिए QR पर टैप करें।'
                  : 'Scan this large QR with Paytm, PhonePe, or Google Pay, tap "Download QR" to save it, or tap the QR directly to launch your UPI app.'}
              </p>
            </div>
          )}

          {/* One-tap Copy UPI ID + Clear Payment Details */}
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  UPI ID
                </div>
                <div className="text-sm font-mono font-bold text-slate-900 break-all select-all">
                  {cleanUpi}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyUpi}
                className="min-h-[38px] px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
              >
                {copiedUpi ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>
                  {copiedUpi
                    ? isHi
                      ? 'UPI ID कॉपी हो गई'
                      : 'UPI ID Copied'
                    : isHi
                    ? 'UPI ID कॉपी करें'
                    : 'Copy UPI ID'}
                </span>
              </button>
            </div>

            {copiedUpi && (
              <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>
                  {isHi
                    ? `UPI ID कॉपी हो गई (${cleanUpi}) — अब अपने UPI ऐप में पेस्ट करके या QR स्कैन करके ₹${formattedAmount} भेजें`
                    : `UPI ID copied (${cleanUpi}) — paste it in your UPI app or scan the QR to pay ₹${formattedAmount}`}
                </span>
              </div>
            )}

            {/* Clear Payment Details: Recipient Name, UPI ID, Amount */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 text-xs">
              <div className="p-2 rounded-lg bg-white border border-slate-200/70 min-w-0">
                <div className="text-[10px] text-slate-500">
                  {isHi ? 'प्राप्तकर्ता' : 'Recipient'}
                </div>
                <div className="font-bold text-slate-900 truncate">{cleanPayee}</div>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200/70 min-w-0">
                <div className="text-[10px] text-slate-500">UPI ID</div>
                <div className="font-mono font-semibold text-slate-900 truncate">{cleanUpi}</div>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200/70">
                <div className="text-[10px] text-slate-500">{isHi ? 'राशि' : 'Amount'}</div>
                <div className="font-bold text-emerald-800 tabular-nums text-sm">
                  ₹{formattedAmount}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
          <p className="text-xs text-amber-900 leading-relaxed">
            {isHi
              ? missingUpiHintHi ||
                'अभी भुगतान पाने वाले की UPI ID सेव नहीं है। जैसे ही वे अपनी UPI ID / QR जोड़ेंगे, ऊपर दिए Paytm, PhonePe और Google Pay बटन सीधे UPI पेमेंट ऐप खोल देंगे।'
              : missingUpiHintEn ||
                'Payee UPI ID is not saved yet. Once added, tapping Paytm, PhonePe, or Google Pay will directly launch the UPI payment app.'}
          </p>
          {uploadedQr && (
            <div className="flex flex-col items-center gap-3 bg-white p-2.5 sm:p-3.5 rounded-xl border border-amber-200">
              <div className="w-full max-w-[304px] mx-auto rounded-2xl bg-white p-2.5 sm:p-3 border-2 border-slate-300">
                <img
                  src={uploadedQr}
                  alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                  referrerPolicy="no-referrer"
                  className="w-full max-w-[280px] aspect-square mx-auto block object-contain bg-white"
                />
              </div>
              <div className="flex flex-wrap gap-2 w-full">
                <button
                  type="button"
                  onClick={() => handleDownloadPng(true)}
                  className="flex-1 min-w-[130px] min-h-[42px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isHi ? 'QR डाउनलोड करें' : 'Download QR'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQrModalMode('scan')}
                  className="flex-1 min-w-[130px] min-h-[42px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ScanLine className="w-3.5 h-3.5" />
                  <span>{isHi ? 'QR स्कैन' : 'Scan QR'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Full-Screen Enlarged QR Download & Scan Preview Modal (WebView-safe Long-Press + PNG/SVG Download) */}
      {qrModalMode && effectiveQrSrc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setQrModalMode(null)}
        >
          <div
            className="w-full max-w-md max-h-[94vh] overflow-y-auto rounded-2xl bg-white p-4 sm:p-5 space-y-4 shadow-2xl border border-slate-200 my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                {qrModalMode === 'download' ? (
                  <Download className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <ScanLine className="w-4 h-4 text-emerald-700 shrink-0" />
                )}
                <span>
                  {qrModalMode === 'download'
                    ? isHi
                      ? 'QR सेव / डाउनलोड प्रीव्यू'
                      : 'Save / Download QR Preview'
                    : isHi
                    ? 'QR स्कैन करके भुगतान करें'
                    : 'Scan QR to Pay'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setQrModalMode(null)}
                aria-label={isHi ? 'बंद करें' : 'Close'}
                className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {qrModalMode === 'download' && (
              <div className="px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 leading-relaxed flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  {isHi
                    ? 'QR इमेज डाउनलोड का प्रयास किया गया है। यदि ऐप/WebView में फ़ाइल अपने आप सेव न हुई हो, तो नीचे दिए बड़े QR कोड पर उंगली दबाकर रखें (Long Press) और "Download image" / "Save image" चुनकर गैलरी में सेव करें।'
                    : 'QR download was triggered. If your app/WebView did not save the file automatically, press and hold (Long Press) the large QR image below and choose "Download image" / "Save image" to save it to your gallery.'}
                </span>
              </div>
            )}

            {/* Unwrapped large QR image so WebView/browser long-press natively opens "Download image" / "Save image" */}
            <div className="flex flex-col items-center text-center space-y-2.5">
              <div className="w-full max-w-[320px] mx-auto p-3 rounded-2xl bg-white border-2 border-slate-900 shadow-xs">
                <img
                  src={effectiveQrSrc}
                  alt={isHi ? 'बड़ा UPI QR कोड' : 'Large UPI QR Code'}
                  referrerPolicy="no-referrer"
                  className="w-full max-w-[292px] aspect-square mx-auto block object-contain bg-white"
                />
              </div>

              <div className="text-base font-bold text-emerald-800 tabular-nums">
                ₹{formattedAmount} · {cleanPayee}
              </div>
              {cleanUpi && (
                <div className="text-xs font-mono font-semibold text-slate-700 select-all">
                  {cleanUpi}
                </div>
              )}

              <p className="text-[11px] text-slate-600 leading-relaxed">
                {qrModalMode === 'download'
                  ? isHi
                    ? 'गैलरी में सेव करने के बाद Paytm, PhonePe या Google Pay खोलें और "Scan from Gallery" चुनकर भुगतान पूरा करें।'
                    : 'After saving to gallery, open Paytm, PhonePe, or Google Pay and choose "Scan from Gallery" to complete payment.'
                  : isHi
                  ? 'किसी अन्य फोन से इस बड़े QR कोड को स्कैन करें, या QR पर लॉन्ग-प्रेस करके / नीचे के बटन से सेव करके अपने UPI ऐप में गैलरी से स्कैन करें।'
                  : 'Scan this large QR from another phone, or long-press the QR / use the buttons below to save and scan from gallery in your UPI app.'}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadPng(false)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {downloadedFormat === 'png' ? (
                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>{isHi ? 'PNG डाउनलोड करें' : 'Download PNG'}</span>
                </button>

                {generatedQrSvg && (
                  <button
                    type="button"
                    onClick={handleDownloadSvg}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {downloadedFormat === 'svg' ? (
                      <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <Download className="w-4 h-4 shrink-0" />
                    )}
                    <span>{isHi ? 'SVG डाउनलोड करें' : 'Download SVG'}</span>
                  </button>
                )}
              </div>

              {canShareFile && (
                <button
                  type="button"
                  onClick={handleShareSaveQr}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-4 h-4 shrink-0" />
                  <span>{isHi ? 'गैलरी / शेयर से सेव करें' : 'Save / Share QR Image'}</span>
                </button>
              )}

              {upiIntentUrl && (
                <a
                  href={upiIntentUrl}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>
                    {isHi
                      ? `${selectedApp} / UPI ऐप खोलें · ₹${formattedAmount}`
                      : `Open ${selectedApp} / UPI App · ₹${formattedAmount}`}
                  </span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};




