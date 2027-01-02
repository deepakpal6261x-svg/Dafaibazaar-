import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, RotateCcw } from 'lucide-react';
import type { Language, UserAccount } from '../types';
import { apiRequest } from '../utils/api';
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
  currentUserId?: string | null;
  onPhotoUpdated?: () => void;
}

function compressCardImage(file: File, maxSide = 720, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Image read failed'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const scale = Math.min(1, maxSide / Math.max(w, h, 1));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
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
  currentUserId,
  onPhotoUpdated,
}) => {
  const isHi = isIndicLanguage(lang);
  const [imgFailed, setImgFailed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [overridePhoto, setOverridePhoto] = useState<string | null | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const serverCustomPhoto =
    shop.shopProfile?.shopPhoto || shop.serviceProfile?.frontPhoto || shop.photo || '';

  useEffect(() => {
    setOverridePhoto(undefined);
    setImgFailed(false);
  }, [shop.id, serverCustomPhoto]);

  const effectiveCustomPhoto =
    overridePhoto === undefined ? serverCustomPhoto : overridePhoto || '';

  const isOwner = Boolean(currentUserId && currentUserId === shop.id);

  const displayName =
    shop.shopProfile?.shopName ||
    shop.serviceProfile?.serviceTitle ||
    shop.name;

  const photoSrc = (!imgFailed && (effectiveCustomPhoto || fallbackPhoto)) || '';

  const isShopRole = shop.employeeCategory === 'shopkeeper' || Boolean(shop.shopProfile);
  const isOpen = isShopRole
    ? shop.shopProfile?.isOpen !== false
    : shop.serviceProfile?.availability !== 'busy';

  const persistPhoto = async (nextPhoto: string) => {
    setUploading(true);
    setPhotoError('');
    try {
      const payload = isShopRole
        ? {
            photo: nextPhoto,
            shopProfile: {
              ...(shop.shopProfile || {}),
              shopPhoto: nextPhoto,
            },
          }
        : {
            photo: nextPhoto,
            serviceProfile: {
              ...(shop.serviceProfile || {}),
              frontPhoto: nextPhoto,
            },
          };
      await apiRequest<{ user: UserAccount }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setOverridePhoto(nextPhoto || null);
      setImgFailed(false);
      onPhotoUpdated?.();
    } catch {
      setPhotoError(isHi ? 'फ़ोटो सेव नहीं हुआ' : 'Photo save failed');
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isOwner) return;
    if (!file.type.startsWith('image/')) {
      setPhotoError(isHi ? 'केवल इमेज चुनें' : 'Select an image');
      return;
    }
    try {
      const compressed = await compressCardImage(file);
      await persistPhoto(compressed);
    } catch {
      setPhotoError(isHi ? 'फ़ोटो प्रोसेस नहीं हुआ' : 'Image error');
    }
  };

  const handleResetPhoto = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!isOwner || uploading) return;
    void persistPhoto('');
  };

  return (
    <div className="relative group w-full h-full rounded-2xl bg-white border border-slate-200 hover:border-emerald-600 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => onSelect(shop)}
        className="w-full h-full p-0 flex flex-col justify-between items-center text-center cursor-pointer"
      >
        {typeof serialNumber === 'number' && (
          <span className="absolute top-3.5 left-3.5 z-10 min-w-[24px] h-[22px] px-1.5 rounded-md bg-emerald-700 text-white text-[10px] font-bold font-mono tabular-nums inline-flex items-center justify-center shadow-xs">
            #{serialNumber}
          </span>
        )}
        <div className="relative w-full aspect-square shrink-0 p-2">
          <div
            className={`relative w-full h-full aspect-square rounded-xl overflow-hidden border-[3px] shadow-xs flex items-center justify-center ${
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
                className="w-full h-full object-cover transition-transform duration-150 group-hover:scale-[1.03]"
              />
            ) : (
              <span className="text-3xl sm:text-4xl font-bold text-emerald-800 select-none">
                {displayName.trim().slice(0, 1) || 'द'}
              </span>
            )}
          </div>

          {/* Preserves Shop ON/OFF & Availability indicator cleanly on the square photo corner */}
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
            className={`absolute bottom-3.5 right-3.5 w-4 h-4 rounded-full border-2 border-white shadow-xs ${
              isOpen ? 'bg-emerald-600' : 'bg-red-600'
            }`}
          />
        </div>

        <div className="w-full min-w-0 flex-1 px-2.5 sm:px-3 pt-1 pb-3 flex flex-col justify-between items-center gap-1">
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
            {photoError && (
              <div className="text-[10px] font-semibold text-red-600">
                {photoError}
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

      {isOwner && (
        <div className="absolute top-3.5 right-3.5 z-10 flex items-center gap-1">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
            title={
              effectiveCustomPhoto
                ? isHi
                  ? 'फ़ोटो बदलें'
                  : 'Change photo'
                : isHi
                ? 'फ़ोटो लगाएँ'
                : 'Upload photo'
            }
            aria-label={
              effectiveCustomPhoto
                ? isHi
                  ? 'फ़ोटो बदलें'
                  : 'Change photo'
                : isHi
                ? 'फ़ोटो लगाएँ'
                : 'Upload photo'
            }
            className="h-7 w-7 rounded-lg bg-white/95 hover:bg-emerald-50 border border-emerald-600/80 text-emerald-800 inline-flex items-center justify-center shadow-xs cursor-pointer disabled:opacity-60"
          >
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Camera className="w-3.5 h-3.5" />
            )}
          </button>
          {Boolean(effectiveCustomPhoto) && !uploading && (
            <button
              type="button"
              onClick={handleResetPhoto}
              title={isHi ? 'फ़ोटो हटाएँ / रीसेट करें' : 'Remove / reset photo'}
              aria-label={isHi ? 'फ़ोटो हटाएँ / रीसेट करें' : 'Remove / reset photo'}
              className="h-7 w-7 rounded-lg bg-white/95 hover:bg-red-50 border border-red-300 text-red-700 inline-flex items-center justify-center shadow-xs cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
