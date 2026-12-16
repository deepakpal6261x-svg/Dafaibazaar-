import React, { useState } from 'react';
import { Star } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { isIndicLanguage } from '../utils/i18n';
import type { Language, Product, UserAccount } from '../types';

export function computeRatingSummary(item?: {
  ratingAvg?: number;
  ratingCount?: number;
  ratingsByUser?: Record<string, number>;
}, currentUserId?: string): { avg: number; count: number; userRating: number } {
  const map = item?.ratingsByUser && typeof item.ratingsByUser === 'object' ? item.ratingsByUser : undefined;
  const mapValues = map ? Object.values(map).filter((v) => typeof v === 'number' && v >= 1 && v <= 5) : [];
  const count = typeof item?.ratingCount === 'number' && item.ratingCount > 0
    ? item.ratingCount
    : mapValues.length;
  const avg = typeof item?.ratingAvg === 'number' && item.ratingAvg > 0
    ? Number(item.ratingAvg.toFixed(1))
    : mapValues.length > 0
    ? Number((mapValues.reduce((a, b) => a + b, 0) / mapValues.length).toFixed(1))
    : 0;
  const rawUser = currentUserId && map ? Number(map[currentUserId] || 0) : 0;
  const userRating = rawUser >= 1 && rawUser <= 5 ? rawUser : 0;
  return { avg, count, userRating };
}

interface StarRatingBadgeProps {
  ratingAvg?: number;
  ratingCount?: number;
  ratingsByUser?: Record<string, number>;
  lang: Language;
  compact?: boolean;
}

export const StarRatingBadge: React.FC<StarRatingBadgeProps> = ({
  ratingAvg,
  ratingCount,
  ratingsByUser,
  lang,
  compact = false,
}) => {
  const isHi = isIndicLanguage(lang);
  const { avg, count } = computeRatingSummary({ ratingAvg, ratingCount, ratingsByUser });

  if (count <= 0) {
    if (compact) return null;
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
        <Star className="w-3.5 h-3.5 text-slate-300" />
        <span>{isHi ? 'कोई रेटिंग नहीं' : 'No ratings yet'}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 font-mono tabular-nums ${
        compact ? 'text-[11px] font-bold text-amber-700' : 'text-xs font-bold text-amber-800'
      }`}
    >
      <Star className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} fill-amber-400 text-amber-500 shrink-0`} />
      <span>{avg.toFixed(1)}</span>
      <span className="text-slate-500 font-normal">({count})</span>
    </span>
  );
};

interface StarRatingControlProps {
  targetType: 'shop' | 'product';
  targetId: string;
  ratingAvg?: number;
  ratingCount?: number;
  ratingsByUser?: Record<string, number>;
  lang: Language;
  user: UserAccount | null;
  isOwner?: boolean;
  onOpenAuth?: () => void;
  onRated?: (result: {
    ratingAvg: number;
    ratingCount: number;
    userRating: number;
    shop?: UserAccount;
    product?: Product;
  }) => void;
}

export const StarRatingControl: React.FC<StarRatingControlProps> = ({
  targetType,
  targetId,
  ratingAvg,
  ratingCount,
  ratingsByUser,
  lang,
  user,
  isOwner = false,
  onOpenAuth,
  onRated,
}) => {
  const isHi = isIndicLanguage(lang);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { avg, count, userRating } = computeRatingSummary(
    { ratingAvg, ratingCount, ratingsByUser },
    user?.id
  );

  const handleSelectStar = async (stars: number) => {
    setErrorMsg(null);
    setFeedback(null);
    if (!user) {
      onOpenAuth?.();
      return;
    }
    if (isOwner || submitting) return;

    setSubmitting(true);
    try {
      const endpoint =
        targetType === 'shop'
          ? `/api/shops/${encodeURIComponent(targetId)}/rate`
          : `/api/products/${encodeURIComponent(targetId)}/rate`;
      const res = await apiRequest<{
        ratingAvg: number;
        ratingCount: number;
        userRating: number;
        shop?: UserAccount;
        product?: Product;
      }>(endpoint, {
        method: 'POST',
        body: { rating: stars },
      });
      setFeedback(
        isHi
          ? `आपकी ${stars} स्टार रेटिंग सेव हो गई`
          : `Saved your ${stars}-star rating`
      );
      onRated?.(res);
    } catch (err: any) {
      setErrorMsg(err?.message || (isHi ? 'रेटिंग सेव नहीं हो सकी' : 'Could not save rating'));
    } finally {
      setSubmitting(false);
    }
  };

  const titleLabel =
    targetType === 'shop'
      ? isHi
        ? 'दुकान की रेटिंग'
        : 'Shop Rating'
      : isHi
      ? 'प्रोडक्ट की रेटिंग'
      : 'Product Rating';

  return (
    <div className="p-3 rounded-xl bg-amber-50/50 border border-amber-200/80 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-800">{titleLabel}</span>
        {count > 0 ? (
          <span className="inline-flex items-center gap-1 text-xs font-bold font-mono tabular-nums text-amber-900">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0" />
            <span>
              {avg.toFixed(1)} / 5 ({count} {isHi ? 'रेटिंग' : count === 1 ? 'rating' : 'ratings'})
            </span>
          </span>
        ) : (
          <span className="text-xs text-slate-500">
            {isHi ? 'अभी कोई रेटिंग नहीं' : 'No ratings yet'}
          </span>
        )}
      </div>

      {!isOwner && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1" role="group" aria-label={titleLabel}>
            {[1, 2, 3, 4, 5].map((starVal) => {
              const active = userRating >= starVal;
              return (
                <button
                  key={starVal}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSelectStar(starVal)}
                  aria-label={`${starVal} ${isHi ? 'स्टार' : 'stars'}`}
                  className={`min-h-[34px] min-w-[34px] rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60 ${
                    active
                      ? 'bg-amber-100 border-amber-400 text-amber-500'
                      : 'bg-white border-slate-200 hover:border-amber-400 text-slate-300 hover:text-amber-400'
                  }`}
                >
                  <Star
                    className={`w-4 h-4 ${
                      active ? 'fill-amber-400 text-amber-500' : 'text-current'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <span className="text-[11px] font-semibold text-slate-600">
            {userRating > 0
              ? isHi
                ? `आपकी दी गई रेटिंग: ${userRating} ★`
                : `Your rating: ${userRating} ★`
              : isHi
              ? '1 से 5 स्टार चुनें'
              : 'Tap 1–5 stars to rate'}
          </span>
        </div>
      )}

      {feedback && <p className="text-[11px] font-semibold text-emerald-800">{feedback}</p>}
      {errorMsg && <p className="text-[11px] font-semibold text-red-700">{errorMsg}</p>}
    </div>
  );
};
