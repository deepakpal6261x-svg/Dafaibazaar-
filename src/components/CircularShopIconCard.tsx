import React, { useState } from 'react';
import type { Language, UserAccount } from '../types';
import { isIndicLanguage } from '../utils/i18n';
import { StarRatingBadge } from './StarRating';

interface CircularShopIconCardProps {
  shop: UserAccount;
  lang: Language;
  onSelect: (shop: UserAccount) => void;
  fallbackPhoto?: string;
  subtitle?: string;
  serialNumber?: number;
  categoryBadge?: string;
}

/**
 * Unified Circular Shop Icon + Shop Name tile used identically on Home Screen
 * and across ALL categories (Shop, Service, and Vehicle categories).
 */
export const CircularShopIconCard: React.FC<CircularShopIconCardProps> = ({
  shop,
  lang,
  onSelect,
  fallbackPhoto,
  subtitle,
  serialNumber,
  categoryBadge,
}) => {
  const isHi = isIndicLanguage(lang);
  const [imgFailed, setImgFailed] = useState(false);

  const displayName =
    shop.shopProfile?.shopName ||
    shop.serviceProfile?.serviceTitle ||
    shop.name;

  const photoSrc =
    (!imgFailed && (shop.shopProfile?.shopPhoto || shop.photo || fallbackPhoto)) || '';

  const isShopRole = shop.employeeCategory === 'shopkeeper' || Boolean(shop.shopProfile);
  const isOpen = isShopRole
    ? shop.shopProfile?.isOpen !== false
    : shop.serviceProfile?.availability !== 'busy';

  return (
    <button
      type="button"
      onClick={() => onSelect(shop)}
      className="relative group w-full h-full rounded-2xl bg-white border border-slate-200 hover:border-emerald-600 p-3 sm:p-3.5 flex flex-col justify-between items-center text-center gap-2 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm cursor-pointer"
    >
      {typeof serialNumber === 'number' && (
        <span className="absolute top-2 left-2 min-w-[24px] h-[22px] px-1.5 rounded-md bg-emerald-700 text-white text-[10px] font-bold font-mono tabular-nums inline-flex items-center justify-center shadow-xs">
          #{serialNumber}
        </span>
      )}
      <div className="relative shrink-0 mt-1">
        <div
          className={`w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-[3px] shadow-xs transition-transform duration-150 group-hover:scale-[1.03] flex items-center justify-center ${
            isOpen
              ? 'border-emerald-600/80 bg-emerald-50'
              : 'border-red-400/90 bg-red-50'
          }`}
        >
          {photoSrc ? (
            <img
              src={photoSrc}
              alt={displayName}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-2xl sm:text-3xl font-bold text-emerald-800 select-none">
              {displayName.trim().slice(0, 1) || 'द'}
            </span>
          )}
        </div>

        {/* Preserves Shop ON/OFF & Availability indicator cleanly on the circular icon */}
        <span
          title={
            isOpen
              ? isHi
                ? 'दुकान चालू (On)'
                : 'Open (On)'
              : isHi
              ? 'दुकान बंद (Off)'
              : 'Closed (Off)'
          }
          className={`absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full border-2 border-white shadow-xs ${
            isOpen ? 'bg-emerald-600' : 'bg-red-600'
          }`}
        />
      </div>

      <div className="w-full min-w-0 flex-1 flex flex-col justify-between items-center gap-1">
        <div className="w-full min-w-0 space-y-1">
          {categoryBadge && (
            <div className="flex items-center justify-center">
              <span className="inline-block max-w-full truncate px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/80 text-[10px] sm:text-[11px] font-semibold text-emerald-900">
                {categoryBadge}
              </span>
            </div>
          )}
          <div className="text-xs sm:text-sm font-bold text-slate-900 group-hover:text-emerald-800 leading-snug line-clamp-2">
            {displayName}
          </div>
          {!isOpen && (
            <div className="text-[10px] font-bold text-red-700">
              {isHi ? 'बंद (Off)' : 'Closed (Off)'}
            </div>
          )}
        </div>
        <div className="w-full min-w-0 space-y-0.5 pt-0.5">
          <div className="flex items-center justify-center">
            <StarRatingBadge
              ratingAvg={shop.ratingAvg}
              ratingCount={shop.ratingCount}
              ratingsByUser={shop.ratingsByUser}
              lang={lang}
              compact
            />
          </div>
          {subtitle && (
            <div className="text-[10px] sm:text-[11px] text-slate-500 truncate">
              {subtitle}
            </div>
          )}
        </div>
      </div>
    </button>
  );
};
