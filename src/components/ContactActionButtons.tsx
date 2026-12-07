import React, { useEffect, useState } from 'react';
import { Clock, MessageCircle, Phone, PhoneOff } from 'lucide-react';
import {
  buildSafeCallHref,
  buildSafeWhatsAppHref,
  checkCallingAllowedIST,
  formatTimeHHMMDisplay,
} from '../utils/contactWindow';
import type { Language } from '../types';

interface ContactActionButtonsProps {
  lang: Language;
  mobile?: string | null;
  contactEnabled?: boolean;
  callingStartTime?: string | null;
  callingEndTime?: string | null;
  recipientName?: string;
  compact?: boolean;
}

/**
 * Customer -> Employee / Shopkeeper Call & WhatsApp control:
 * - Active ONLY when BOTH:
 *   1) Current IST time is within 10:00 AM – 10:00 PM IST (platform fixed hours), AND
 *   2) Current IST time is within the shopkeeper/employee's own set calling time.
 * - Immediately hidden/disabled if the employee has switched Call & WhatsApp OFF.
 * - Never exposes raw phone number or active links when OFF or outside allowed calling hours.
 */
export const ContactActionButtons: React.FC<ContactActionButtonsProps> = ({
  lang,
  mobile,
  contactEnabled,
  callingStartTime,
  callingEndTime,
  recipientName,
  compact = false,
}) => {
  const isHi = lang !== 'en';
  const [windowStatus, setWindowStatus] = useState(() =>
    checkCallingAllowedIST(callingStartTime, callingEndTime)
  );

  useEffect(() => {
    setWindowStatus(checkCallingAllowedIST(callingStartTime, callingEndTime));
    const timer = window.setInterval(() => {
      setWindowStatus(checkCallingAllowedIST(callingStartTime, callingEndTime));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [callingStartTime, callingEndTime]);

  const isEnabledByEmployee = contactEnabled !== false;
  const callHref = isEnabledByEmployee ? buildSafeCallHref(mobile) : null;
  const waHref = isEnabledByEmployee
    ? buildSafeWhatsAppHref(
        mobile,
        isHi
          ? `नमस्ते${recipientName ? ` ${recipientName}` : ''}, मैंने दफ़ाई बाज़ार · DafaiBazaar पर आपकी सेवा/दुकान देखी है।`
          : `Hello${recipientName ? ` ${recipientName}` : ''}, I found your shop/service on दफ़ाई बाज़ार · DafaiBazaar.`
      )
    : null;

  const startLabel = formatTimeHHMMDisplay(windowStatus.effectiveStart, isHi);
  const endLabel = formatTimeHHMMDisplay(windowStatus.effectiveEnd, isHi);

  // Case 1: Employee switched Call & WhatsApp OFF
  if (!isEnabledByEmployee || !callHref || !waHref) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'
        } font-medium`}
      >
        <PhoneOff className="w-3.5 h-3.5 shrink-0 text-slate-500" />
        <span>
          {isHi
            ? 'कर्मचारी ने अभी कॉल और WhatsApp बंद रखा है'
            : 'Call & WhatsApp currently turned OFF by provider'}
        </span>
      </div>
    );
  }

  // Case 2: Outside platform 10:00 AM–10:00 PM IST OR outside shopkeeper's set calling hours
  if (!windowStatus.allowed) {
    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled
            aria-disabled="true"
            className={`${
              compact ? 'min-h-[36px] px-3 text-xs' : 'min-h-[44px] px-4 text-sm'
            } rounded-xl bg-slate-100 border border-slate-200 text-slate-400 font-semibold inline-flex items-center gap-1.5 cursor-not-allowed`}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>{isHi ? 'कॉल (बंद)' : 'Call (Closed)'}</span>
          </button>
          <button
            type="button"
            disabled
            aria-disabled="true"
            className={`${
              compact ? 'min-h-[36px] px-3 text-xs' : 'min-h-[44px] px-4 text-sm'
            } rounded-xl bg-slate-100 border border-slate-200 text-slate-400 font-semibold inline-flex items-center gap-1.5 cursor-not-allowed`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>{isHi ? 'WhatsApp (बंद)' : 'WhatsApp (Closed)'}</span>
          </button>
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-800">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>
            {windowStatus.isWindowEmpty
              ? isHi
                ? 'कॉलिंग समय निर्धारित समय (सुबह 10:00 से रात 10:00 बजे तक) के बाहर सेट है — अभी कॉल बंद है।'
                : 'Calling hours are set outside platform hours (10:00 AM – 10:00 PM IST) — calls disabled.'
              : windowStatus.hasCustomHours
              ? isHi
                ? `कॉलिंग समय: ${startLabel} से ${endLabel} तक (इस समय के बाहर कॉल नहीं जाएगी)।`
                : `Calling hours: ${startLabel} – ${endLabel} IST (calls blocked outside this time).`
              : isHi
              ? 'कॉल और WhatsApp सुविधा केवल सुबह 10:00 बजे से रात 10:00 बजे तक उपलब्ध है।'
              : 'Call & WhatsApp available only between 10:00 AM and 10:00 PM IST.'}
          </span>
        </div>
      </div>
    );
  }

  // Case 3: Active within BOTH 10:00 AM–10:00 PM IST AND shopkeeper's set calling hours
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={callHref}
          onClick={(e) => e.stopPropagation()}
          className={`${
            compact ? 'min-h-[38px] px-3 text-xs' : 'min-h-[44px] px-4 text-sm'
          } rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap`}
        >
          <Phone className="w-3.5 h-3.5 shrink-0" />
          <span>{isHi ? 'कॉल करें' : 'Call'}</span>
        </a>
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className={`${
            compact ? 'min-h-[38px] px-3 text-xs' : 'min-h-[44px] px-4 text-sm'
          } rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap`}
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          <span>WhatsApp</span>
        </a>
      </div>
      {(!compact || windowStatus.hasCustomHours) && (
        <div className="inline-flex items-center gap-1 text-[11px] text-slate-500">
          <Clock className="w-3 h-3 shrink-0" />
          <span>
            {isHi
              ? `कॉलिंग समय: ${startLabel} से ${endLabel} तक`
              : `Calling hours: ${startLabel} – ${endLabel} IST`}
          </span>
        </div>
      )}
    </div>
  );
};
