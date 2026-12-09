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

async function downloadQrImageSafe(src: string, fileName: string): Promise<boolean> {
  if (!isSafeQrSrc(src)) return false;
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'DafaiBazaar-UPI-QR.png';

  const triggerDownload = (href: string) => {
    const link = document.createElement('a');
    link.href = href;
    link.download = safeFile;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  try {
    if (src.startsWith('data:image/')) {
      triggerDownload(src);
      return true;
    }
    const resp = await fetch(src, { mode: 'cors' });
    if (resp.ok) {
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      triggerDownload(objUrl);
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
      return true;
    }
  } catch {
    // Fallback to direct anchor download below
  }

  try {
    triggerDownload(src);
    return true;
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
  const [downloadedQr, setDownloadedQr] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);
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
      width: 480,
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
  }, [uploadedQr, upiIntentUrl]);

  const effectiveQrSrc = uploadedQr || generatedQrUrl;

  const handleCopyUpi = async () => {
    if (!cleanUpi) return;
    const ok = await copyTextSafe(cleanUpi);
    if (ok) {
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 3000);
    }
  };

  const handleDownloadQr = async () => {
    if (!effectiveQrSrc) return;
    const ok = await downloadQrImageSafe(
      effectiveQrSrc,
      `DafaiBazaar-UPI-QR-${formattedAmount || 'pay'}.png`
    );
    if (ok) {
      setDownloadedQr(true);
      setTimeout(() => setDownloadedQr(false), 4000);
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
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center text-center space-y-3">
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
                  className="block rounded-2xl bg-white p-3 border-2 border-slate-300 hover:border-emerald-600 shadow-xs transition-colors"
                >
                  <img
                    src={effectiveQrSrc}
                    alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                    referrerPolicy="no-referrer"
                    className="w-52 h-52 sm:w-60 sm:h-60 object-contain bg-white"
                  />
                </a>
              ) : (
                <div className="rounded-2xl bg-white p-3 border-2 border-slate-300 shadow-xs">
                  <img
                    src={effectiveQrSrc}
                    alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                    referrerPolicy="no-referrer"
                    className="w-52 h-52 sm:w-60 sm:h-60 object-contain bg-white"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                <button
                  type="button"
                  onClick={handleDownloadQr}
                  className="flex-1 min-w-[140px] min-h-[42px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  {downloadedQr ? (
                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {downloadedQr
                      ? isHi
                        ? 'QR डाउनलोड हो गया'
                        : 'QR Downloaded'
                      : isHi
                      ? 'QR डाउनलोड करें'
                      : 'Download QR'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setScanModalOpen(true)}
                  className="flex-1 min-w-[140px] min-h-[42px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ScanLine className="w-4 h-4 shrink-0" />
                  <span>{isHi ? 'QR स्कैन' : 'Scan QR'}</span>
                </button>
              </div>

              {downloadedQr && (
                <div className="w-full px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    {isHi
                      ? 'QR डाउनलोड हो गया — अब Paytm, PhonePe या Google Pay में "Scan from Gallery" चुनकर भुगतान करें।'
                      : 'QR downloaded — open Paytm, PhonePe, or Google Pay and choose "Scan from Gallery" to pay.'}
                  </span>
                </div>
              )}

              <p className="text-[11px] text-slate-600 leading-relaxed max-w-md">
                {isHi
                  ? `Paytm, PhonePe या Google Pay से इस बड़े QR कोड को स्कैन करें, गैलरी के लिए डाउनलोड करें, या सीधे UPI ऐप खोलने के लिए QR पर टैप करें।`
                  : `Scan this large QR with Paytm, PhonePe, or Google Pay, download it for gallery scan, or tap the QR directly to launch your UPI app.`}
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
            <div className="flex flex-col items-center gap-2.5 bg-white p-3 rounded-xl border border-amber-200">
              <img
                src={uploadedQr}
                alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                referrerPolicy="no-referrer"
                className="w-52 h-52 object-contain bg-white border border-slate-200 rounded-xl p-1.5"
              />
              <div className="flex flex-wrap gap-2 w-full">
                <button
                  type="button"
                  onClick={handleDownloadQr}
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isHi ? 'QR डाउनलोड करें' : 'Download QR'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScanModalOpen(true)}
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ScanLine className="w-3.5 h-3.5" />
                  <span>{isHi ? 'QR स्कैन' : 'Scan QR'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Full-Screen Enlarged QR Scan Modal */}
      {scanModalOpen && effectiveQrSrc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setScanModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 space-y-4 shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ScanLine className="w-4 h-4 text-emerald-700" />
                <span>{isHi ? 'QR स्कैन करके भुगतान करें' : 'Scan QR to Pay'}</span>
              </div>
              <button
                type="button"
                onClick={() => setScanModalOpen(false)}
                aria-label={isHi ? 'बंद करें' : 'Close'}
                className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col items-center text-center space-y-2.5">
              <div className="p-3 rounded-2xl bg-white border-2 border-slate-900">
                <img
                  src={effectiveQrSrc}
                  alt={isHi ? 'बड़ा UPI QR कोड' : 'Large UPI QR Code'}
                  referrerPolicy="no-referrer"
                  className="w-64 h-64 object-contain bg-white"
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
                {isHi
                  ? 'किसी अन्य फोन से इस QR कोड को Paytm, PhonePe या Google Pay से स्कैन करें, या नीचे से QR डाउनलोड करके अपने UPI ऐप में गैलरी से स्कैन करें।'
                  : 'Scan this QR with Paytm, PhonePe, or Google Pay from another phone, or download it below and scan from gallery in your UPI app.'}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              {upiIntentUrl && (
                <a
                  href={upiIntentUrl}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>
                    {isHi
                      ? `${selectedApp} / UPI ऐप खोलें · ₹${formattedAmount}`
                      : `Open ${selectedApp} / UPI App · ₹${formattedAmount}`}
                  </span>
                </a>
              )}
              <button
                type="button"
                onClick={handleDownloadQr}
                className="w-full min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>
                  {downloadedQr
                    ? isHi
                      ? 'QR डाउनलोड हो गया'
                      : 'QR Downloaded'
                    : isHi
                    ? 'QR डाउनलोड करें'
                    : 'Download QR'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};




