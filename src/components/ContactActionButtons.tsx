import React from 'react';
import { MessageCircle, Phone, PhoneOff } from 'lucide-react';
import { buildSafeCallHref, buildSafeWhatsAppHref } from '../utils/contactWindow';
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
 * - Always uses standard `tel:` for Call and `https://wa.me/` for WhatsApp.
 * - No calling time display or time restriction.
 * - Respects explicit employee OFF toggle (`contactEnabled === false`).
 */
export const ContactActionButtons: React.FC<ContactActionButtonsProps> = ({
  lang,
  mobile,
  contactEnabled,
  recipientName,
  compact = false,
}) => {
  const isHi = lang !== 'en';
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

  // Case 1: Employee explicitly switched Call & WhatsApp OFF or has no valid phone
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

  // Case 2: Active standard `tel:` and `https://wa.me/` links without any calling time display
  return (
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
  );
};


