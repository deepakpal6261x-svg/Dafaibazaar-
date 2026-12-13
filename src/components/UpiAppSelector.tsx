import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Camera, CheckCircle2, Download, QrCode, X } from 'lucide-react';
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

function formatScannedQrSummary(rawValue: string): { payee?: string; upiId?: string; raw: string } {
  const trimmed = rawValue.trim();
  if (/^upi:\/\/pay\?/i.test(trimmed)) {
    try {
      const queryPart = trimmed.split('?')[1] || '';
      const params = new URLSearchParams(queryPart);
      return {
        payee: params.get('pn') || undefined,
        upiId: params.get('pa') || undefined,
        raw: trimmed,
      };
    } catch {
      return { raw: trimmed };
    }
  }
  return { raw: trimmed };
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
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerStatus, setScannerStatus] = useState<'idle' | 'starting' | 'active' | 'denied' | 'unsupported'>('idle');
  const [scannedInfo, setScannedInfo] = useState<{ payee?: string; upiId?: string; raw: string } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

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

  const stopCameraScanner = () => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    return () => {
      stopCameraScanner();
    };
  }, []);

  const handleOpenScanner = async () => {
    if (scannerOpen) {
      stopCameraScanner();
      setScannerOpen(false);
      setScannerStatus('idle');
      return;
    }

    setScannerOpen(true);
    setScannedInfo(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setScannerStatus('unsupported');
      return;
    }

    setScannerStatus('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setScannerStatus('active');

      // Attach stream once the video node is rendered
      window.setTimeout(() => {
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
          void videoRef.current.play().catch(() => undefined);
        }
      }, 60);

      // Use native BarcodeDetector when available for live QR reading
      const BarcodeDetectorCtor = (window as unknown as {
        BarcodeDetector?: new (options?: { formats?: string[] }) => {
          detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
        };
      }).BarcodeDetector;

      if (BarcodeDetectorCtor) {
        try {
          const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
          scanTimerRef.current = window.setInterval(async () => {
            if (!videoRef.current || videoRef.current.readyState < 2) return;
            try {
              const codes = await detector.detect(videoRef.current);
              const firstValue = codes?.[0]?.rawValue?.trim();
              if (firstValue) {
                setScannedInfo(formatScannedQrSummary(firstValue));
                stopCameraScanner();
                setScannerStatus('idle');
              }
            } catch {
              // Ignore per-frame detection errors
            }
          }, 450);
        } catch {
          // Camera preview stays live even if BarcodeDetector init fails
        }
      }
    } catch {
      // Camera permission denied or unavailable — never block QR payment flow
      stopCameraScanner();
      setScannerStatus('denied');
    }
  };

  const handleCloseScanner = () => {
    stopCameraScanner();
    setScannerOpen(false);
    setScannerStatus('idle');
  };

  const effectiveQrSrc = uploadedQr || generatedQrUrl;
  const qrFileName = `DafaiBazaar-QR-${formattedAmount || 'pay'}.png`;

  const handleQrSave = () => {
    if (!effectiveQrSrc) return;
    void triggerDirectQrDownload(effectiveQrSrc, qrFileName);
  };

  return (
    <div className="space-y-3">
      {/* Header + Action Buttons (QR Code & QR Scanner only) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
          <QrCode className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            {isHi
              ? 'QR कोड स्कैन करें या स्क्रीनशॉट लें'
              : 'Scan QR Code or Take Screenshot'}
          </span>
        </div>

        <button
          type="button"
          onClick={handleOpenScanner}
          className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            scannerOpen
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-emerald-900 border-emerald-300 hover:bg-emerald-50'
          }`}
        >
          {scannerOpen ? <X className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
          <span>
            {scannerOpen
              ? isHi
                ? 'स्कैनर बंद करें'
                : 'Close Scanner'
              : isHi
              ? 'QR स्कैनर खोलें'
              : 'Open QR Scanner'}
          </span>
        </button>
      </div>

      {/* Non-blocking Camera QR Scanner Drawer */}
      {scannerOpen && (
        <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2.5">
          {(scannerStatus === 'starting' || scannerStatus === 'active') && (
            <div className="space-y-2">
              <div className="relative w-full max-w-[300px] mx-auto aspect-square rounded-xl overflow-hidden bg-slate-950 border-2 border-emerald-600">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover"
                />
                <div className="pointer-events-none absolute inset-6 border-2 border-emerald-400/90 rounded-xl" />
              </div>
              <p className="text-[11px] text-center text-slate-600">
                {isHi
                  ? 'कैमरे को भुगतान QR कोड के सामने रखें। भुगतान करने के बाद नीचे 12-अंक का UTR नंबर भरें।'
                  : 'Point camera at the payment QR code. After paying, enter the 12-digit UTR below.'}
              </p>
            </div>
          )}

          {(scannerStatus === 'denied' || scannerStatus === 'unsupported') && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
              <div className="font-semibold">
                {isHi
                  ? 'कैमरा एक्सेस उपलब्ध नहीं है या अस्वीकृत किया गया'
                  : 'Camera access unavailable or denied'}
              </div>
              <p className="text-[11px] leading-relaxed text-amber-900">
                {isHi
                  ? 'कोई समस्या नहीं — नीचे दिया गया QR कोड पूरी तरह साफ दिख रहा है। इसका स्क्रीनशॉट लें या QR सेव करके भुगतान करें और नीचे 12-अंक का UTR नंबर दर्ज करें।'
                  : 'No problem — the QR code below remains clearly visible. Take a screenshot or save the QR to pay, then enter your 12-digit UTR below.'}
              </p>
              <button
                type="button"
                onClick={handleCloseScanner}
                className="text-[11px] font-bold text-emerald-800 underline cursor-pointer"
              >
                {isHi ? 'ठीक है, QR कोड से आगे बढ़ें' : 'OK, continue with QR code'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Scanned QR Result Notice */}
      {scannedInfo && (
        <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="font-bold">
              {isHi ? 'QR कोड स्कैन हो गया' : 'QR Code Scanned'}
            </div>
            {scannedInfo.payee && (
              <div className="text-[11px] text-emerald-900">
                {isHi ? 'नाम: ' : 'Payee: '}
                <span className="font-semibold">{scannedInfo.payee}</span>
              </div>
            )}
            {scannedInfo.upiId && (
              <div className="text-[11px] font-mono text-emerald-900 break-all">
                UPI: {scannedInfo.upiId}
              </div>
            )}
            {!scannedInfo.upiId && (
              <div className="text-[11px] font-mono text-emerald-900 break-all">
                {scannedInfo.raw}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Always-Visible Clean QR Code Card (Optimized for Screenshot & Scanning) */}
      {effectiveQrSrc ? (
        <div className="p-3 sm:p-4 rounded-xl bg-white border border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-bold text-slate-900 truncate">{cleanPayee}</div>
            {formattedAmount > 0 && (
              <span className="font-mono tabular-nums font-bold text-emerald-800 text-sm">
                ₹{formattedAmount}
              </span>
            )}
          </div>

          <div className="w-full max-w-[280px] mx-auto rounded-2xl bg-white p-2.5 border-2 border-slate-200 shadow-xs">
            <img
              src={effectiveQrSrc}
              alt={isHi ? 'भुगतान QR कोड' : 'Payment QR Code'}
              referrerPolicy="no-referrer"
              className="w-full aspect-square block object-contain bg-white"
            />
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-1">
            <p className="text-[11px] text-slate-600 text-center sm:text-left leading-relaxed">
              {isHi
                ? 'इस QR कोड का स्क्रीनशॉट लें या स्कैन करके भुगतान करें, फिर नीचे 12-अंक का UTR नंबर सबमिट करें।'
                : 'Take a screenshot or scan this QR code to pay, then submit the 12-digit UTR below.'}
            </p>
            <button
              type="button"
              onClick={handleQrSave}
              className="min-h-[36px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isHi ? 'QR सेव करें' : 'Save QR'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
          <p className="text-xs text-amber-900 leading-relaxed">
            {isHi
              ? missingUpiHintHi ||
                'अभी प्राप्तकर्ता का QR कोड अपलोड नहीं है। आप ऊपर "QR स्कैनर खोलें" से दुकान/प्रदाता का QR स्कैन कर भुगतान करें और नीचे 12-अंक का UTR नंबर सबमिट करें।'
              : missingUpiHintEn ||
                'Payee QR code is not uploaded yet. Use "Open QR Scanner" above to scan their QR, pay, and submit the 12-digit UTR below.'}
          </p>
        </div>
      )}
    </div>
  );
};
