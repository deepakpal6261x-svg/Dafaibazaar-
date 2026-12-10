import React, { useState } from 'react';
import { Check, MessageCircle, Share2 } from 'lucide-react';
import type { UserAccount } from '../types';
import { buildShopSharePayload, shareTextSafely } from '../utils/customerContact';

interface ShopShareButtonProps {
  shop: UserAccount;
  isHi: boolean;
  compact?: boolean;
}

export const ShopShareButton: React.FC<ShopShareButtonProps> = ({
  shop,
  isHi,
  compact = false,
}) => {
  const [status, setStatus] = useState<'idle' | 'shared' | 'copied'>('idle');
  const [showWaFallback, setShowWaFallback] = useState(false);

  const payload = buildShopSharePayload(shop, isHi);

  const handleShareShop = async () => {
    const result = await shareTextSafely({
      title: payload.title,
      text: payload.text,
      url: payload.url,
    });
    if (result === 'shared') {
      setStatus('shared');
      window.setTimeout(() => setStatus('idle'), 2500);
    } else if (result === 'copied') {
      setStatus('copied');
      setShowWaFallback(true);
      window.setTimeout(() => setStatus('idle'), 3000);
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={handleShareShop}
        className={`${
          compact ? 'min-h-[38px] px-3 text-xs' : 'min-h-[40px] px-3.5 text-xs sm:text-sm'
        } rounded-xl border border-slate-200 bg-white hover:border-emerald-600 hover:bg-emerald-50/70 text-slate-800 hover:text-emerald-900 font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap`}
      >
        {status === 'shared' || status === 'copied' ? (
          <>
            <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>
              {status === 'shared'
                ? isHi
                  ? 'शेयर हो गया'
                  : 'Shared'
                : isHi
                ? 'कॉपी हो गया'
                : 'Copied'}
            </span>
          </>
        ) : (
          <>
            <Share2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>{isHi ? 'शेयर करें' : 'Share'}</span>
          </>
        )}
      </button>

      {showWaFallback && (
        <a
          href={payload.whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className={`${
            compact ? 'min-h-[38px] px-2.5 text-xs' : 'min-h-[40px] px-3 text-xs'
          } rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold inline-flex items-center gap-1 whitespace-nowrap`}
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          <span>WhatsApp</span>
        </a>
      )}
    </div>
  );
};
