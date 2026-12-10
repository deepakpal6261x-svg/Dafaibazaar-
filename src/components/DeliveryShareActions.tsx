import React, { useState } from 'react';
import { Check, Copy, MessageCircle, Share2 } from 'lucide-react';
import {
  buildWhatsAppTextShareHref,
  copyTextSafely,
  shareTextSafely,
} from '../utils/customerContact';

interface DeliveryShareActionsProps {
  shareTitle: string;
  shareText: string;
  isHi: boolean;
}

export const DeliveryShareActions: React.FC<DeliveryShareActionsProps> = ({
  shareTitle,
  shareText,
  isHi,
}) => {
  const [feedback, setFeedback] = useState<'copied' | 'shared' | null>(null);

  const flash = (kind: 'copied' | 'shared') => {
    setFeedback(kind);
    window.setTimeout(() => {
      setFeedback((cur) => (cur === kind ? null : cur));
    }, 2500);
  };

  const handleCopy = async () => {
    const ok = await copyTextSafely(shareText);
    if (ok) flash('copied');
  };

  const handleShare = async () => {
    const result = await shareTextSafely({
      title: shareTitle,
      text: shareText,
    });
    if (result === 'shared') {
      flash('shared');
    } else if (result === 'copied') {
      flash('copied');
    }
  };

  const waShareHref = buildWhatsAppTextShareHref(shareText);

  return (
    <div className="pt-2 border-t border-emerald-200/70 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleCopy}
        className="min-h-[34px] px-3 rounded-lg bg-white hover:bg-emerald-100/70 border border-emerald-300 text-emerald-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
      >
        {feedback === 'copied' ? (
          <>
            <Check className="w-3.5 h-3.5 text-emerald-700" />
            <span>{isHi ? 'कॉपी हो गया' : 'Copied'}</span>
          </>
        ) : (
          <>
            <Copy className="w-3.5 h-3.5 text-emerald-700" />
            <span>{isHi ? 'कॉपी करें' : 'Copy Details'}</span>
          </>
        )}
      </button>

      <button
        type="button"
        onClick={handleShare}
        className="min-h-[34px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
      >
        {feedback === 'shared' ? (
          <>
            <Check className="w-3.5 h-3.5 text-emerald-300" />
            <span>{isHi ? 'शेयर हो गया' : 'Shared'}</span>
          </>
        ) : (
          <>
            <Share2 className="w-3.5 h-3.5" />
            <span>{isHi ? 'शेयर करें' : 'Share'}</span>
          </>
        )}
      </button>

      <a
        href={waShareHref}
        target="_blank"
        rel="noopener noreferrer"
        className="min-h-[34px] px-3 rounded-lg bg-green-50 hover:bg-green-100 border border-green-300 text-green-900 text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
      >
        <MessageCircle className="w-3.5 h-3.5 text-green-700" />
        <span>{isHi ? 'WhatsApp पर भेजें' : 'Share on WhatsApp'}</span>
      </a>
    </div>
  );
};
