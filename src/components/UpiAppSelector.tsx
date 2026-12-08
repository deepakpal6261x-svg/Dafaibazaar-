import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, CheckCircle2, Copy, ExternalLink, QrCode, Smartphone } from 'lucide-react';
import type { Language } from '../types';

export type UpiAppChoice = 'Paytm' | 'PhonePe' | 'Google Pay';

interface UpiAppSelectorProps {
  lang: Language;
  amount: number;
  payeeName: string;
  payeeUpiId?: string;
  payeeMobile?: string;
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

function extractPayeeMobile(payeeMobile?: string, payeeUpiId?: string): string {
  const fromProp = (payeeMobile || '').replace(/\D/g, '');
  if (fromProp.length === 10) return fromProp;
  if (fromProp.length === 12 && fromProp.startsWith('91')) return fromProp.slice(2);
  const upiPrefix = (payeeUpiId || '').trim().split('@')[0] || '';
  if (/^[6-9]\d{9}$/.test(upiPrefix)) return upiPrefix;
  return '';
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
  payeeMobile,
  payeeQrImage,
  transactionNote,
  selectedApp,
  onSelectApp,
  missingUpiHintHi,
  missingUpiHintEn,
}) => {
  const isHi = lang !== 'en';
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [copiedMobile, setCopiedMobile] = useState(false);
  const [generatedQrUrl, setGeneratedQrUrl] = useState<string>('');

  const cleanUpi = (payeeUpiId || '').trim();
  const cleanMobile = extractPayeeMobile(payeeMobile, cleanUpi);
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
      width: 220,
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

  const handleCopyUpi = async () => {
    if (!cleanUpi) return;
    const ok = await copyTextSafe(cleanUpi);
    if (ok) {
      setCopiedUpi(true);
      setCopiedMobile(false);
      setTimeout(() => setCopiedUpi(false), 3000);
    }
  };

  const handleCopyMobile = async () => {
    if (!cleanMobile) return;
    const ok = await copyTextSafe(cleanMobile);
    if (ok) {
      setCopiedMobile(true);
      setCopiedUpi(false);
      setTimeout(() => setCopiedMobile(false), 3000);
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

      {/* Direct UPI Payment Button + Fallback (Copy UPI ID + Scannable QR + Clear Payment Details) */}
      {cleanUpi ? (
        <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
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

          {/* Fallback when UPI app shows Risk Alert / "payment mode is not allowed" or does not open */}
          <div className="pt-2.5 border-t border-slate-100 space-y-3">
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 leading-relaxed">
              {isHi
                ? 'नोट: यदि ऐप के सीधे बटन से UPI Risk Alert या "payment mode is not allowed" आए, तो नीचे से UPI ID या मोबाइल नंबर कॉपी करके अपने UPI ऐप में "To Mobile / To UPI ID" से भुगतान करें या QR कोड स्कैन करें।'
                : 'Note: If the direct app button shows a UPI Risk Alert or "payment mode is not allowed", copy the UPI ID or Mobile Number below and pay via "To Mobile / To UPI ID" in your UPI app, or scan the QR code.'}
            </div>

            {/* One-tap Copy UPI ID & Mobile Number + "कॉपी हो गया" Confirmation */}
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
                        ? 'कॉपी हो गया'
                        : 'Copied'
                      : isHi
                      ? 'UPI ID कॉपी करें'
                      : 'Copy UPI ID'}
                  </span>
                </button>
              </div>

              {cleanMobile && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      {isHi ? 'मोबाइल नंबर (To Mobile)' : 'Mobile Number (To Mobile)'}
                    </div>
                    <div className="text-sm font-mono font-bold text-slate-900 tabular-nums select-all">
                      {cleanMobile}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyMobile}
                    className="min-h-[38px] px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                  >
                    {copiedMobile ? (
                      <Check className="w-3.5 h-3.5 text-emerald-200" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedMobile
                        ? isHi
                          ? 'कॉपी हो गया'
                          : 'Copied'
                        : isHi
                        ? 'मोबाइल नंबर कॉपी करें'
                        : 'Copy Mobile'}
                    </span>
                  </button>
                </div>
              )}

              {(copiedUpi || copiedMobile) && (
                <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>
                    {copiedMobile
                      ? isHi
                        ? `कॉपी हो गया (${cleanMobile}) — अपने UPI ऐप में "To Mobile" से ₹${formattedAmount} भेजें`
                        : `Copied (${cleanMobile}) — Send ₹${formattedAmount} via "To Mobile" in your UPI app`
                      : isHi
                      ? `कॉपी हो गया (${cleanUpi}) — अपने UPI ऐप में "To UPI ID" से ₹${formattedAmount} भेजें`
                      : `Copied (${cleanUpi}) — Send ₹${formattedAmount} via "To UPI ID" in your UPI app`}
                  </span>
                </div>
              )}

              {/* Clear Payment Details: Amount, Recipient Name, UPI ID */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 text-xs">
                <div className="p-2 rounded-lg bg-white border border-slate-200/70">
                  <div className="text-[10px] text-slate-500">{isHi ? 'राशि' : 'Amount'}</div>
                  <div className="font-bold text-emerald-800 tabular-nums text-sm">
                    ₹{formattedAmount}
                  </div>
                </div>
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
              </div>
            </div>

            {/* Scannable QR Code (Uploaded QR or Auto-Generated UPI QR) */}
            {effectiveQrSrc ? (
              <div className="p-2.5 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row items-center gap-3">
                <img
                  src={effectiveQrSrc}
                  alt={isHi ? 'UPI QR कोड' : 'UPI QR Code'}
                  referrerPolicy="no-referrer"
                  className="w-32 h-32 rounded-xl object-contain bg-white border border-slate-200 p-1.5 shrink-0"
                />
                <div className="space-y-1 text-center sm:text-left">
                  <div className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>{isHi ? 'QR कोड स्कैन करके भुगतान करें' : 'Scan QR Code to Pay'}</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {isHi
                      ? `किसी भी UPI ऐप (PhonePe, Paytm, Google Pay, BHIM) से यह QR कोड स्कैन करके ${cleanPayee} (${cleanUpi}) को ₹${formattedAmount} का भुगतान करें (₹0 अतिरिक्त शुल्क)।`
                      : `Scan this QR with any UPI app (PhonePe, Paytm, Google Pay, BHIM) to pay ₹${formattedAmount} to ${cleanPayee} (${cleanUpi}) with ₹0 extra fee.`}
                  </p>
                </div>
              </div>
            ) : null}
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
          {uploadedQr && (
            <img
              src={uploadedQr}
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



