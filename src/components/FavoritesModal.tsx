import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Heart,
  MapPin,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { formatHomeDistanceLabel, haversineDistanceKm, resolveAddressPoint, type GeoPoint } from '../utils/geo';
import { isIndicLanguage, t } from '../utils/i18n';
import type { CartItem, Language, Product, UserAccount } from '../types';

interface FavoritesModalProps {
  lang: Language;
  user: UserAccount | null;
  favoriteShopIds: string[];
  favoriteProductIds: string[];
  shops: UserAccount[];
  products: Product[];
  cart: CartItem[];
  userPoint: GeoPoint;
  onClose: () => void;
  onRemoveShop: (shopId: string) => void;
  onRemoveProduct: (productId: string) => void;
  onOpenShop: (shopId: string) => void;
  onOpenProduct: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onUpdateCartQty: (productId: string, delta: number) => void;
}

export const FavoritesModal: React.FC<FavoritesModalProps> = ({
  lang,
  user,
  favoriteShopIds,
  favoriteProductIds,
  shops,
  products,
  cart,
  userPoint,
  onClose,
  onRemoveShop,
  onRemoveProduct,
  onOpenShop,
  onOpenProduct,
  onAddToCart,
  onUpdateCartQty,
}) => {
  const isHi = isIndicLanguage(lang);
  const [filterTab, setFilterTab] = useState<'all' | 'shops' | 'products'>('all');

  const savedShops = favoriteShopIds
    .map((id) => shops.find((s) => s.id === id))
    .filter((s): s is UserAccount => Boolean(s));

  const savedProducts = favoriteProductIds
    .map((id) => products.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));

  const totalCount = savedShops.length + savedProducts.length;
  const getCartQty = (productId: string) =>
    cart.find((c) => c.product.id === productId)?.qty || 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={isHi ? 'मेरी पसंद / लाइक लिस्ट' : 'My Favorites / Like List'}
    >
      <div className="w-full max-w-4xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-white shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-3 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-xs sm:text-sm font-bold text-emerald-900 inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{isHi ? 'वापस / Back' : 'Back'}</span>
            </button>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2 truncate">
                <Heart className="w-5 h-5 text-rose-600 fill-rose-600 shrink-0" />
                <span className="truncate">
                  {isHi ? 'मेरी पसंद / लाइक लिस्ट' : 'My Favorites / Like List'}
                </span>
                <span className="text-sm font-mono tabular-nums text-slate-500">
                  ({totalCount})
                </span>
              </h2>
              <p className="text-xs text-slate-500 hidden sm:block">
                {isHi
                  ? 'आपकी सेव की गई पसंदीदा दुकानें और सामान — कभी भी देखें या हटाएँ'
                  : 'Your saved favorite shops and items — view or remove anytime'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isHi ? 'बंद करें' : 'Close'}
            className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented Filter Tabs */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 gap-1">
            <button
              type="button"
              onClick={() => setFilterTab('all')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                filterTab === 'all'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              {isHi ? `सभी (${totalCount})` : `All (${totalCount})`}
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('shops')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                filterTab === 'shops'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <Store className="w-3.5 h-3.5 shrink-0" />
              <span>{isHi ? `दुकानें (${savedShops.length})` : `Shops (${savedShops.length})`}</span>
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('products')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                filterTab === 'products'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <Package className="w-3.5 h-3.5 shrink-0" />
              <span>{isHi ? `सामान (${savedProducts.length})` : `Items (${savedProducts.length})`}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-7 flex-1 bg-slate-50/40">
          {totalCount === 0 ? (
            <div className="rounded-2xl bg-white border border-dashed border-slate-300 py-14 px-6 text-center space-y-3">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
                <Heart className="w-7 h-7" />
              </div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                {isHi ? 'आपकी पसंद / लाइक लिस्ट अभी खाली है' : 'Your Favorites / Like List is empty'}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
                {isHi
                  ? 'किसी भी दुकान या सामान पर दिल (♥) बटन दबाकर उसे अपनी पसंद लिस्ट में सेव करें। सेव करने के बाद वे यहाँ तुरंत दिखेंगे।'
                  : 'Tap the Heart (♥) button on any shop or product to save it here for quick access.'}
              </p>
            </div>
          ) : (
            <>
              {/* Saved Shops Section */}
              {(filterTab === 'all' || filterTab === 'shops') && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                      <Store className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>
                        {isHi
                          ? `पसंदीदा दुकानें (${savedShops.length})`
                          : `Saved Shops (${savedShops.length})`}
                      </span>
                    </h3>
                  </div>

                  {savedShops.length === 0 ? (
                    <div className="rounded-xl bg-white border border-slate-200 p-5 text-center text-xs sm:text-sm text-slate-500">
                      {isHi
                        ? 'अभी कोई दुकान पसंद लिस्ट में सेव नहीं है।'
                        : 'No shops saved in your like list yet.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {savedShops.map((shop) => {
                        const pt = resolveAddressPoint(shop.address);
                        const distKm = pt ? haversineDistanceKm(userPoint, pt) : null;
                        const shopOpen = shop.shopProfile?.isOpen !== false;
                        return (
                          <div
                            key={shop.id}
                            className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3"
                          >
                            <div className="flex items-start gap-3">
                              {shop.shopProfile?.shopPhoto ? (
                                <img
                                  src={shop.shopProfile.shopPhoto}
                                  alt={shop.shopProfile.shopName}
                                  referrerPolicy="no-referrer"
                                  className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-14 h-14 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-800 font-bold text-lg shrink-0">
                                  {shop.shopProfile?.shopName?.slice(0, 1) || 'द'}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenShop(shop.id);
                                    onClose();
                                  }}
                                  className="text-left text-sm sm:text-base font-bold text-slate-900 hover:text-emerald-800 line-clamp-1 cursor-pointer"
                                >
                                  {shop.shopProfile?.shopName || shop.name}
                                </button>
                                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                                  <span className={shopOpen ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>
                                    {shopOpen
                                      ? isHi
                                        ? 'चालू (On)'
                                        : 'Open'
                                      : isHi
                                      ? 'बंद (Off)'
                                      : 'Closed'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-0.5">
                                    <MapPin className="w-3 h-3 text-emerald-700 shrink-0" />
                                    {shop.address.village}, {shop.address.district}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onRemoveShop(shop.id)}
                                className="min-h-[38px] px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>{isHi ? 'लिस्ट से हटाएँ' : 'Remove'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenShop(shop.id);
                                  onClose();
                                }}
                                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <span>{isHi ? 'दुकान खोलें' : 'Open Shop'}</span>
                                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                              </button>
                            </div>
                            {distKm !== null && (
                              <div className="-mx-4 -mb-4 px-4 py-2 bg-emerald-50/75 border-t border-emerald-100 rounded-b-2xl text-xs font-bold text-emerald-900 flex items-center gap-1.5 font-mono tabular-nums">
                                <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                <span>{formatHomeDistanceLabel(distKm, lang)}</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Saved Products Section */}
              {(filterTab === 'all' || filterTab === 'products') && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                      <Package className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>
                        {isHi
                          ? `पसंदीदा सामान (${savedProducts.length})`
                          : `Saved Items (${savedProducts.length})`}
                      </span>
                    </h3>
                  </div>

                  {savedProducts.length === 0 ? (
                    <div className="rounded-xl bg-white border border-slate-200 p-5 text-center text-xs sm:text-sm text-slate-500">
                      {isHi
                        ? 'अभी कोई सामान पसंद लिस्ट में सेव नहीं है।'
                        : 'No items saved in your like list yet.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {savedProducts.map((prod) => {
                        const qty = getCartQty(prod.id);
                        const ownerShop = shops.find((s) => s.id === prod.shopkeeperId);
                        const shopClosed = ownerShop?.shopProfile?.isOpen === false;
                        return (
                          <article
                            key={prod.id}
                            className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex flex-col"
                          >
                            <div className="aspect-4/3 bg-slate-100 relative overflow-hidden">
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenProduct(prod);
                                  onClose();
                                }}
                                className="w-full h-full block cursor-pointer"
                              >
                                <img
                                  src={prod.photoData}
                                  alt={prod.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover hover:scale-[1.02] transition-transform"
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => onRemoveProduct(prod.id)}
                                aria-label={isHi ? 'पसंद लिस्ट से हटाएँ' : 'Remove from favorites'}
                                className="absolute top-2.5 right-2.5 min-h-[38px] min-w-[38px] rounded-xl bg-white/95 border border-rose-200 text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                              >
                                <Heart className="w-4 h-4 fill-rose-600" />
                              </button>
                            </div>

                            <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                              <div>
                                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                                  <span>{prod.unitWeight}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{prod.shopName}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenProduct(prod);
                                    onClose();
                                  }}
                                  className="text-left text-sm sm:text-base font-bold text-slate-900 hover:text-emerald-800 mt-0.5 line-clamp-1 cursor-pointer"
                                >
                                  {prod.name}
                                </button>
                                <div className="font-mono tabular-nums mt-1">
                                  <span className="text-base font-bold text-slate-900">₹{prod.price}</span>
                                  {prod.mrp > prod.price && (
                                    <span className="ml-1.5 text-xs text-slate-400 line-through">
                                      ₹{prod.mrp}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => onRemoveProduct(prod.id)}
                                  className="min-h-[36px] px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>{isHi ? 'हटाएँ' : 'Remove'}</span>
                                </button>

                                {user?.id === prod.shopkeeperId ? (
                                  <span className="text-xs font-semibold text-slate-500">
                                    {isHi ? 'आपकी दुकान' : 'Your shop'}
                                  </span>
                                ) : shopClosed ? (
                                  <span className="text-xs font-semibold text-red-700">
                                    {isHi ? 'दुकान बंद' : 'Closed'}
                                  </span>
                                ) : !prod.available || prod.stock <= 0 ? (
                                  <span className="text-xs font-semibold text-red-700">
                                    {isHi ? 'स्टॉक समाप्त' : 'Unavailable'}
                                  </span>
                                ) : qty > 0 ? (
                                  <div className="inline-flex items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-50 p-0.5">
                                    <button
                                      type="button"
                                      onClick={() => onUpdateCartQty(prod.id, -1)}
                                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg bg-white text-emerald-800 cursor-pointer"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="px-2 text-xs font-bold font-mono tabular-nums text-emerald-900">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => onUpdateCartQty(prod.id, 1)}
                                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg bg-emerald-700 text-white cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onAddToCart(prod)}
                                    className="min-h-[36px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                                    <span>{t(lang, 'addToCart')}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
