import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Camera,
  Check,
  Heart,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  ShoppingBag,
  Ticket,
  Volume2,
  X,
} from 'lucide-react';
import {
  EMPLOYEE_ROLE_PHOTOS,
  EMPLOYEE_ROLES,
  INDIAN_BIKE_DELIVERY_PHOTO,
  INDIAN_RIDER_PILLION_PHOTO,
  SHOP_SUB_OPTIONS_MAP,
  type ShopSubOptionMeta,
  type VehicleMainGroupId,
} from '../data/constants';
import {
  formatDistanceLabel,
  formatHomeDistanceLabel,
  haversineDistanceKm,
  resolveAddressPoint,
  type GeoPoint,
} from '../utils/geo';
import { isIndicLanguage, t } from '../utils/i18n';
import { compareHomeOrderRank, getProductHomeOrderGroup } from '../utils/homeOrdering';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';
import { useIsNativeOrStandaloneApp } from '../utils/platform';
import { apiRequest } from '../utils/api';
import { formatCustomerPhone, formatFullCustomerAddress } from '../utils/customerContact';
import { type BookingPopupData } from './BookingTopBannerPopup';
import { CategoryArtwork } from './CategoryArtwork';
import { ContactActionButtons } from './ContactActionButtons';
import { FreeOsmMap, type MapMarkerItem } from './FreeOsmMap';
import { ShopShareButton } from './ShopShareButton';
import { TokenModal } from './TokenModal';
import { isValidUtr12, normalizeUtrValue, UpiAppSelector } from './UpiAppSelector';
import type {
  CartItem,
  EmployeeCategory,
  Language,
  Product,
  ShopCategory,
  UserAccount,
} from '../types';

function normalizeProductNameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function productMatchesShopSub(prod: Product, sub: ShopSubOptionMeta): boolean {
  const hay = `${prod.name} ${prod.description || ''}`.toLowerCase();
  return sub.matchKeywords.some((kw) => hay.includes(kw.toLowerCase()));
}

function shopMatchesShopSub(shop: UserAccount, shopProds: Product[], sub: ShopSubOptionMeta): boolean {
  const sp = shop.shopProfile;
  const hay = [
    sp?.shopName || '',
    sp?.description || '',
    ...(sp?.subTypes || []),
    shop.customCategoryName || '',
  ]
    .join(' ')
    .toLowerCase();
  if (sub.matchKeywords.some((kw) => hay.includes(kw.toLowerCase()))) return true;
  return shopProds.some((p) => productMatchesShopSub(p, sub));
}

// Local service categories displayed on Home Screen that are NOT already in Shop Categories (zero duplicates!)
const HOME_SERVICE_CATEGORY_IDS: EmployeeCategory[] = [
  'boys_salon',
  'goat_herder',
  'cow_herder',
  'labour',
  'mechanic',
  'tuition_teacher',
  'lawyer',
  'thela_rental',
  'wedding_tent_house',
  'wedding_cook',
  'catering_labour',
  'thela_delivery',
  'jcb_machine',
  'borewell_machine',
  'doctor',
  'other_provider',
];

interface HomeVehicleCardMeta {
  id: string;
  groupId: VehicleMainGroupId;
  subId: string | null;
  labelHi: string;
  labelEn: string;
  descHi: string;
  descEn: string;
  photo: string;
  fallbackId: string;
  countFilter: (p: UserAccount) => boolean;
}

const HOME_VEHICLE_CARDS: HomeVehicleCardMeta[] = [
  {
    id: 'home_rider',
    groupId: 'rider',
    subId: null,
    labelHi: 'राइडर',
    labelEn: 'Rider',
    descHi: 'साइकिल · साइकिल रिक्शा · बाइक · स्कूटी · ऑटो · कार · जीप · सवारी जीप · टैक्सी · बस · बोलेरो · टोटो / बैटरी वाली',
    descEn: 'Cycle · Cycle Rickshaw · Bike · Scooty · Auto · Car · Jeep · Sawari Jeep · Taxi · Bus · Bolero · Toto / Battery Rickshaw',
    photo: INDIAN_RIDER_PILLION_PHOTO,
    fallbackId: 'vehicle_driver',
    countFilter: (p) =>
      p.employeeCategory === 'vehicle_driver' ||
      p.employeeCategory === 'cycle_rider' ||
      p.employeeCategory === 'cycle_rickshaw',
  },
  {
    id: 'home_delivery_partner',
    groupId: 'delivery_partner',
    subId: null,
    labelHi: 'डिलीवरी',
    labelEn: 'Delivery',
    descHi: 'बाइक · स्कूटी · साइकिल · दिव्यांग मोटरराइज़्ड ट्राइसाइकिल · ठेले से सामान डिलीवरी · ट्रैक्टर · पिकअप · छोटा पिकअप · ट्रक · सवारी जीप',
    descEn: 'Bike · Scooty · Cycle · Divyang Motorized Tricycle · Thela Delivery · Tractor · Pickup · Chhota Pickup · Truck · Sawari Jeep',
    photo: INDIAN_BIKE_DELIVERY_PHOTO,
    fallbackId: 'delivery_partner',
    countFilter: (p) =>
      p.employeeCategory === 'delivery_partner' ||
      p.employeeCategory === 'divyang_tricycle_delivery' ||
      p.employeeCategory === 'thela_delivery',
  },
];

interface MarketplaceViewProps {
  lang: Language;
  user: UserAccount | null;
  categories: ShopCategory[];
  shops: UserAccount[];
  providers: UserAccount[];
  products: Product[];
  selectedCategoryId: string | null;
  onSelectCategory: (catId: string | null) => void;
  onOpenHomeServiceCategory: (catId: EmployeeCategory) => void;
  onOpenHomeVehicleTarget: (groupId: VehicleMainGroupId, subId?: string | null) => void;
  searchQuery: string;
  onClearSearch?: () => void;
  cart: CartItem[];
  onAddToCart: (product: Product) => void;
  onUpdateCartQty: (productId: string, delta: number) => void;
  onSpeak: (text: string) => void;
  userPoint: GeoPoint;
  favoriteShopIds: string[];
  favoriteProductIds: string[];
  onToggleFavoriteShop: (shopId: string) => void;
  onToggleFavoriteProduct: (productId: string) => void;
  deepLinkShopId?: string | null;
  deepLinkProduct?: Product | null;
  onConsumeDeepLink?: () => void;
  onRefreshData?: () => void;
  onOpenAuth?: () => void;
  onBookingCreated?: (popupData?: BookingPopupData) => void;
  categoryRegisteredShopCounts?: Record<string, number>;
  serviceRegisteredCounts?: Record<string, number>;
  vehicleGroupRegisteredCounts?: Partial<Record<VehicleMainGroupId, number>>;
}

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  lang,
  user,
  categories,
  shops,
  providers,
  products,
  selectedCategoryId,
  onSelectCategory,
  onOpenHomeServiceCategory,
  onOpenHomeVehicleTarget,
  searchQuery,
  onClearSearch,
  cart,
  onAddToCart,
  onUpdateCartQty,
  onSpeak,
  userPoint,
  favoriteShopIds,
  favoriteProductIds,
  onToggleFavoriteShop,
  onToggleFavoriteProduct,
  deepLinkShopId,
  deepLinkProduct,
  onConsumeDeepLink,
  onRefreshData,
  onOpenAuth,
  onBookingCreated,
  categoryRegisteredShopCounts = {},
  serviceRegisteredCounts = {},
  vehicleGroupRegisteredCounts = {},
}) => {
  const isHi = isIndicLanguage(lang);
  const isNativeApp = useIsNativeOrStandaloneApp();
  const [showCategoryMap, setShowCategoryMap] = useState(false);
  const [categoryViewMode, setCategoryViewMode] = useState<'shop' | 'item'>('shop');
  const [selectedShopSubId, setSelectedShopSubId] = useState<string | null>(null);
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [shopDetailsExpanded, setShopDetailsExpanded] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [failedImgIds, setFailedImgIds] = useState<Record<string, boolean>>({});
  const [tokenModalTarget, setTokenModalTarget] = useState<{
    shop: UserAccount;
    kind: 'salon' | 'csc';
  } | null>(null);

  // Shop Booking Modal State (opened from Stage 2 "बुक बटन")
  const [shopBookingTarget, setShopBookingTarget] = useState<UserAccount | null>(null);
  const [shopBookingSummary, setShopBookingSummary] = useState('');
  const [shopBookingDate, setShopBookingDate] = useState(new Date().toISOString().slice(0, 10));
  const [shopBookingNotes, setShopBookingNotes] = useState('');
  const [shopBookingPayment, setShopBookingPayment] = useState<'cod' | 'upi_on_delivery'>('cod');
  const [shopBookingUtr, setShopBookingUtr] = useState('');
  const [shopBookingSubmitting, setShopBookingSubmitting] = useState(false);
  const [shopBookingError, setShopBookingError] = useState<string | null>(null);

  const getShopTokenKind = (shop: UserAccount): 'salon' | 'csc' | null => {
    const catId = shop.shopProfile?.categoryId;
    if (
      catId === 'all_beauty_parlour_shop' ||
      shop.employeeCategory === 'beauty_parlour' ||
      shop.employeeCategory === 'boys_salon'
    ) {
      return 'salon';
    }
    if (catId === 'all_csc_center_shop' || shop.employeeCategory === 'csc_operator') {
      return 'csc';
    }
    return null;
  };

  const renderTokenModal = () =>
    tokenModalTarget ? (
      <TokenModal
        lang={lang}
        target={tokenModalTarget.shop}
        kind={tokenModalTarget.kind}
        onClose={() => setTokenModalTarget(null)}
        onTokenIssued={() => {
          onRefreshData?.();
        }}
      />
    ) : null;

  useEffect(() => {
    setSelectedShopSubId(null);
    setSelectedShopId(null);
    setShopDetailsExpanded(false);
    setSelectedProduct(null);
  }, [selectedCategoryId]);

  useEffect(() => {
    setShopDetailsExpanded(false);
  }, [selectedShopId]);

  useBackHandler(
    Boolean(shopBookingTarget),
    () => setShopBookingTarget(null),
    BACK_PRIORITY.MODAL + 5
  );
  useBackHandler(Boolean(tokenModalTarget), () => setTokenModalTarget(null), BACK_PRIORITY.MODAL);
  useBackHandler(Boolean(selectedProduct), () => setSelectedProduct(null), BACK_PRIORITY.DETAIL + 2);
  useBackHandler(
    Boolean(selectedShopId && shopDetailsExpanded),
    () => setShopDetailsExpanded(false),
    BACK_PRIORITY.DETAIL + 1
  );
  useBackHandler(Boolean(selectedShopId), () => setSelectedShopId(null), BACK_PRIORITY.DETAIL);
  useBackHandler(showCategoryMap, () => setShowCategoryMap(false), BACK_PRIORITY.DETAIL - 5);
  useBackHandler(
    Boolean(selectedShopSubId),
    () => setSelectedShopSubId(null),
    BACK_PRIORITY.SUBCATEGORY
  );
  useBackHandler(
    Boolean(selectedCategoryId),
    () => onSelectCategory(null),
    BACK_PRIORITY.CATEGORY
  );
  useBackHandler(
    Boolean(searchQuery.trim() && onClearSearch),
    () => onClearSearch?.(),
    BACK_PRIORITY.CATEGORY - 5
  );

  const openShopBookingModal = (shop: UserAccount) => {
    if (!user) {
      onOpenAuth?.();
      return;
    }
    setShopBookingTarget(shop);
    setShopBookingSummary(shop.shopProfile?.shopName || shop.name);
    setShopBookingDate(new Date().toISOString().slice(0, 10));
    setShopBookingNotes('');
    setShopBookingPayment('cod');
    setShopBookingUtr('');
    setShopBookingError(null);
  };

  const handleConfirmShopBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopBookingTarget) return;
    setShopBookingError(null);

    const cleanUtr = normalizeUtrValue(shopBookingUtr);
    if (shopBookingPayment === 'upi_on_delivery' && !isValidUtr12(cleanUtr)) {
      setShopBookingError(
        isHi
          ? 'कृपया भुगतान के बाद कम से कम 12 अंकों/अक्षरों का मान्य UTR नंबर दर्ज करें।'
          : 'Please enter a valid 12+ character UTR number after payment.'
      );
      return;
    }

    setShopBookingSubmitting(true);
    try {
      const combinedNotes =
        shopBookingPayment === 'upi_on_delivery' && cleanUtr
          ? [shopBookingNotes.trim(), `UTR: ${cleanUtr}`].filter(Boolean).join(' | ')
          : shopBookingNotes;
      const res = await apiRequest<{ booking: { bookingNo: string; quotedFee?: number; createdAt?: string } }>(
        '/api/bookings',
        {
          method: 'POST',
          body: {
            providerId: shopBookingTarget.id,
            serviceSummary: shopBookingSummary,
            scheduledDate: shopBookingDate,
            notes: combinedNotes,
            paymentMethod: shopBookingPayment,
          },
        }
      );
      const shopPhone = formatCustomerPhone(shopBookingTarget, isHi);
      const popupPayload: BookingPopupData = {
        bookingNo: res.booking.bookingNo,
        providerName: shopBookingTarget.name,
        shopOrServiceName: shopBookingTarget.shopProfile?.shopName || shopBookingTarget.name,
        serviceSummary: shopBookingSummary,
        scheduledDate: shopBookingDate,
        quotedFee: res.booking.quotedFee ?? shopBookingTarget.serviceProfile?.rateAmount ?? 0,
        paymentMethod: shopBookingPayment,
        notes: combinedNotes,
        providerMobile:
          shopBookingTarget.contactEnabled !== false && shopPhone.hasPhone
            ? shopPhone.display
            : undefined,
        providerWhatsapp:
          shopBookingTarget.contactEnabled !== false && shopPhone.hasWhatsapp
            ? shopPhone.whatsappDisplay
            : undefined,
        providerAddress: formatFullCustomerAddress(shopBookingTarget.address, isHi),
        createdAt: res.booking.createdAt,
      };
      setShopBookingTarget(null);
      onRefreshData?.();
      onBookingCreated?.(popupPayload);
    } catch (err: any) {
      setShopBookingError(err.message);
    } finally {
      setShopBookingSubmitting(false);
    }
  };

  const renderShopBookingModal = () => {
    if (!shopBookingTarget) return null;
    const shopPhone = formatCustomerPhone(shopBookingTarget, isHi);
    const shopTitle = shopBookingTarget.shopProfile?.shopName || shopBookingTarget.name;
    const feeAmt = shopBookingTarget.serviceProfile?.rateAmount || 0;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
        <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xl">
          <div className="sticky top-0 z-10 -mx-5 sm:-mx-6 -mt-5 sm:-mt-6 px-5 sm:px-6 py-3 bg-white border-b border-slate-100 flex items-center justify-between gap-2 rounded-t-2xl">
            <button
              type="button"
              onClick={() => setShopBookingTarget(null)}
              className="min-h-[38px] px-3 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-xs sm:text-sm font-bold text-emerald-900 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{isHi ? 'वापस जाएं' : 'Go Back'}</span>
            </button>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {isHi ? 'दुकान बुकिंग' : 'Shop Booking'}
            </h3>
            <button
              type="button"
              onClick={() => setShopBookingTarget(null)}
              aria-label={isHi ? 'बंद करें' : 'Close'}
              className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleConfirmShopBooking} className="space-y-4">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-slate-900">{shopTitle}</div>
                {feeAmt > 0 && (
                  <div className="font-mono font-bold text-emerald-800">₹{feeAmt}</div>
                )}
              </div>
              <div className="text-xs font-medium text-slate-700">
                {isHi ? `दुकानदार: ${shopBookingTarget.name}` : `Shopkeeper: ${shopBookingTarget.name}`}
              </div>
              <div className="flex items-start gap-1.5 text-xs text-slate-600">
                <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                <span>{formatFullCustomerAddress(shopBookingTarget.address, isHi)}</span>
              </div>
              {shopBookingTarget.contactEnabled !== false && shopPhone.hasPhone && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums font-semibold pt-0.5">
                  <span className="inline-flex items-center gap-1 text-slate-900">
                    <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>{isHi ? 'मोबाइल:' : 'Mobile:'} {shopPhone.display}</span>
                  </span>
                  {shopPhone.hasWhatsapp && (
                    <span className="inline-flex items-center gap-1 text-emerald-800">
                      <MessageCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>WhatsApp: {shopPhone.whatsappDisplay}</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {isHi ? 'काम / बुकिंग का विवरण *' : 'Booking / Order Details *'}
              </label>
              <input
                type="text"
                required
                value={shopBookingSummary}
                onChange={(e) => setShopBookingSummary(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {isHi ? 'तारीख चुनें *' : 'Preferred Date *'}
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="date"
                  required
                  value={shopBookingDate}
                  onChange={(e) => setShopBookingDate(e.target.value)}
                  className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {isHi ? 'भुगतान का तरीका' : 'Payment Mode'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShopBookingPayment('cod');
                    setShopBookingError(null);
                  }}
                  className={`min-h-[42px] rounded-xl border text-xs font-semibold cursor-pointer ${
                    shopBookingPayment === 'cod'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white border-slate-200 text-slate-700'
                  }`}
                >
                  {isHi ? 'दुकान पर नकद (Cash)' : 'Cash at Shop'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShopBookingPayment('upi_on_delivery');
                    setShopBookingError(null);
                  }}
                  className={`min-h-[42px] px-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                    shopBookingPayment === 'upi_on_delivery'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white border-slate-200 text-slate-700'
                  }`}
                >
                  {isHi ? 'ऑनलाइन (QR + 12-अंक UTR)' : 'Online (QR + 12-Digit UTR)'}
                </button>
              </div>

              {shopBookingPayment === 'upi_on_delivery' && (
                <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-emerald-200 space-y-3">
                  <UpiAppSelector
                    lang={lang}
                    amount={feeAmt || 100}
                    payeeName={shopTitle}
                    payeeUpiId={
                      shopBookingTarget.shopProfile?.publicUpiId ||
                      shopBookingTarget.serviceProfile?.publicUpiId
                    }
                    payeeQrImage={
                      shopBookingTarget.shopProfile?.publicQrImage ||
                      shopBookingTarget.serviceProfile?.publicQrImage
                    }
                    transactionNote={`DafaiBazaar Shop ${shopTitle}`}
                    missingUpiHintHi="दुकानदार का भुगतान QR कोड अभी अपलोड नहीं है — दुकानदार से संपर्क कर भुगतान करें और नीचे 12-अंक का UTR सबमिट करें।"
                    missingUpiHintEn="Shopkeeper payment QR code is not uploaded yet — contact the shopkeeper to pay and submit your 12-digit UTR below."
                  />
                  <div className="pt-2 border-t border-emerald-200/70 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-slate-800">
                        {isHi ? '12-अंक का UTR नंबर दर्ज करें *' : 'Enter 12-Digit UTR Number *'}
                      </label>
                      <span
                        className={`text-[11px] font-mono font-bold ${
                          isValidUtr12(shopBookingUtr) ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {normalizeUtrValue(shopBookingUtr).length}/12
                      </span>
                    </div>
                    <input
                      type="text"
                      value={shopBookingUtr}
                      onChange={(e) => setShopBookingUtr(normalizeUtrValue(e.target.value))}
                      minLength={12}
                      maxLength={24}
                      placeholder={
                        isHi ? 'कम से कम 12 अंकों/अक्षरों का UTR लिखें' : 'Enter 12+ character UTR number'
                      }
                      className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono tracking-wide"
                    />
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {isHi ? 'अतिरिक्त निर्देश / पता (वैकल्पिक)' : 'Notes / Address (Optional)'}
              </label>
              <textarea
                rows={2}
                value={shopBookingNotes}
                onChange={(e) => setShopBookingNotes(e.target.value)}
                placeholder={isHi ? 'समय या विशेष जानकारी लिखें...' : 'Preferred time or notes...'}
                className="w-full p-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            {shopBookingError && (
              <p className="text-sm text-red-700 font-medium">{shopBookingError}</p>
            )}

            <button
              type="submit"
              disabled={shopBookingSubmitting}
              className="w-full min-h-[48px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>
                {shopBookingSubmitting
                  ? isHi
                    ? 'बुकिंग हो रही है...'
                    : 'Booking...'
                  : isHi
                  ? 'बुकिंग कन्फर्म करें (₹0 ग्राहक शुल्क)'
                  : 'Confirm Booking (₹0 Customer Fee)'}
              </span>
            </button>
          </form>
        </div>
      </div>
    );
  };

  useEffect(() => {
    if (deepLinkProduct) {
      setSelectedProduct(deepLinkProduct);
      setSelectedShopId(null);
      onConsumeDeepLink?.();
    } else if (deepLinkShopId) {
      setSelectedShopId(deepLinkShopId);
      setSelectedProduct(null);
      onConsumeDeepLink?.();
    }
  }, [deepLinkShopId, deepLinkProduct, onConsumeDeepLink]);

  // Strictly guarantee zero duplicate categories on Home Screen (by ID or normalized name)
  const uniqueCategories = useMemo(() => {
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const list: ShopCategory[] = [];
    for (const c of categories) {
      if (!c || !c.id) continue;
      const keyHi = c.nameHi.trim().toLowerCase();
      const keyEn = c.nameEn.trim().toLowerCase();
      if (seenIds.has(c.id) || (keyHi && seenNames.has(keyHi)) || (keyEn && seenNames.has(keyEn))) {
        continue;
      }
      seenIds.add(c.id);
      if (keyHi) seenNames.add(keyHi);
      if (keyEn) seenNames.add(keyEn);
      list.push(c);
    }
    return list;
  }, [categories]);

  const selectedCategory = useMemo(
    () => uniqueCategories.find((c) => c.id === selectedCategoryId) || null,
    [uniqueCategories, selectedCategoryId]
  );

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return uniqueCategories;
    return uniqueCategories.filter(
      (c) =>
        c.nameHi.toLowerCase().includes(q) ||
        c.nameEn.toLowerCase().includes(q) ||
        c.sampleDescriptionHi.toLowerCase().includes(q) ||
        c.sampleDescriptionEn.toLowerCase().includes(q)
    );
  }, [uniqueCategories, searchQuery]);

  const homeServiceCards = useMemo(() => {
    const base = HOME_SERVICE_CATEGORY_IDS.map((id) =>
      EMPLOYEE_ROLES.find((r) => r.id === id)
    ).filter(Boolean) as typeof EMPLOYEE_ROLES;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        r.labelHi.toLowerCase().includes(q) ||
        r.labelEn.toLowerCase().includes(q) ||
        r.shortDescHi.toLowerCase().includes(q) ||
        r.shortDescEn.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const homeVehicleCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return HOME_VEHICLE_CARDS;
    return HOME_VEHICLE_CARDS.filter(
      (v) =>
        v.labelHi.toLowerCase().includes(q) ||
        v.labelEn.toLowerCase().includes(q) ||
        v.descHi.toLowerCase().includes(q) ||
        v.descEn.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  type UnifiedHomeCard =
    | { kind: 'shop'; id: string; textHi: string; textEn: string; cat: ShopCategory }
    | { kind: 'service'; id: string; textHi: string; textEn: string; role: (typeof EMPLOYEE_ROLES)[number] }
    | { kind: 'vehicle'; id: string; textHi: string; textEn: string; vc: HomeVehicleCardMeta };

  // Unified Home Page ordering strictly following sequence 1 -> 6:
  // 1) Food/Drinks/Kirana -> 2) Clothes/Footwear -> 3) Medical/Doctor
  // -> 4) Mobile/Mistri/Labour/Books -> 5) Vehicles/Delivery/Rider -> 6) All remaining
  const orderedHomeCards = useMemo<UnifiedHomeCard[]>(() => {
    const combined: UnifiedHomeCard[] = [
      ...filteredCategories.map((cat) => ({
        kind: 'shop' as const,
        id: cat.id,
        textHi: `${cat.nameHi} ${cat.sampleDescriptionHi}`,
        textEn: `${cat.nameEn} ${cat.sampleDescriptionEn}`,
        cat,
      })),
      ...homeServiceCards.map((role) => ({
        kind: 'service' as const,
        id: role.id,
        textHi: `${role.labelHi} ${role.shortDescHi}`,
        textEn: `${role.labelEn} ${role.shortDescEn}`,
        role,
      })),
      ...homeVehicleCards.map((vc) => ({
        kind: 'vehicle' as const,
        id: vc.id,
        textHi: `${vc.labelHi} ${vc.descHi}`,
        textEn: `${vc.labelEn} ${vc.descEn}`,
        vc,
      })),
    ];

    return combined.sort((a, b) => compareHomeOrderRank(a, b));
  }, [filteredCategories, homeServiceCards, homeVehicleCards]);

  const categoryByIdMap = useMemo(() => {
    const map = new Map<string, ShopCategory>();
    for (const c of uniqueCategories) map.set(c.id, c);
    return map;
  }, [uniqueCategories]);

  const openedCategoryVisualSubs = useMemo(() => {
    if (!selectedCategoryId) return null;
    return SHOP_SUB_OPTIONS_MAP[selectedCategoryId] || null;
  }, [selectedCategoryId]);

  const selectedShopSubMeta = useMemo(() => {
    if (!openedCategoryVisualSubs || !selectedShopSubId) return null;
    return openedCategoryVisualSubs.find((s) => s.id === selectedShopSubId) || null;
  }, [openedCategoryVisualSubs, selectedShopSubId]);

  const allCategoryShops = useMemo(() => {
    const base = !selectedCategoryId
      ? shops
      : shops.filter((s) => s.shopProfile?.categoryId === selectedCategoryId);
    return [...base].sort((a, b) => {
      const ptA = resolveAddressPoint(a.address);
      const ptB = resolveAddressPoint(b.address);
      const dA = ptA ? haversineDistanceKm(userPoint, ptA) : 9999;
      const dB = ptB ? haversineDistanceKm(userPoint, ptB) : 9999;
      return dA - dB;
    });
  }, [shops, selectedCategoryId, userPoint]);

  const allCategoryProducts = useMemo(() => {
    if (!selectedCategoryId) return products;
    return products.filter((p) => p.categoryId === selectedCategoryId);
  }, [products, selectedCategoryId]);

  // Inside opened category or sub-option: strictly filter real registered shopkeepers and sort nearest first via Haversine
  const categoryShops = useMemo(() => {
    if (!selectedShopSubMeta) return allCategoryShops;
    return allCategoryShops.filter((s) => {
      const sProds = allCategoryProducts.filter((p) => p.shopkeeperId === s.id);
      return shopMatchesShopSub(s, sProds, selectedShopSubMeta);
    });
  }, [allCategoryShops, allCategoryProducts, selectedShopSubMeta]);

  const categoryMapMarkers = useMemo<MapMarkerItem[]>(() => {
    return categoryShops
      .map((s) => {
        const pt = resolveAddressPoint(s.address);
        if (!pt) return null;
        const km = haversineDistanceKm(userPoint, pt);
        return {
          id: s.id,
          label: s.shopProfile?.shopName || s.name,
          sublabel: `${s.address.village} · ${formatDistanceLabel(km, lang)}`,
          lat: pt.lat,
          lng: pt.lng,
        };
      })
      .filter(Boolean) as MapMarkerItem[];
  }, [categoryShops, userPoint, lang]);

  const categoryProducts = useMemo(() => {
    if (!selectedShopSubMeta) return allCategoryProducts;
    const allowedShopIds = new Set(categoryShops.map((s) => s.id));
    return allCategoryProducts.filter((p) => {
      if (!allowedShopIds.has(p.shopkeeperId)) return false;
      if (productMatchesShopSub(p, selectedShopSubMeta)) return true;
      const ownerShop = shops.find((s) => s.id === p.shopkeeperId);
      return ownerShop ? shopMatchesShopSub(ownerShop, [], selectedShopSubMeta) : false;
    });
  }, [allCategoryProducts, selectedShopSubMeta, categoryShops, shops]);

  const shopById = useMemo(() => {
    const map = new Map<string, UserAccount>();
    for (const s of shops) map.set(s.id, s);
    return map;
  }, [shops]);

  // Group identical products sold by multiple shopkeepers so customers can compare sellers & choose freely
  const groupedCategoryItems = useMemo(() => {
    const groups = new Map<string, { displayName: string; listings: Product[] }>();
    for (const prod of categoryProducts) {
      const key = normalizeProductNameKey(prod.name);
      const existing = groups.get(key);
      if (existing) {
        existing.listings.push(prod);
      } else {
        groups.set(key, { displayName: prod.name, listings: [prod] });
      }
    }
    return Array.from(groups.values())
      .map((g) => ({
        ...g,
        listings: [...g.listings].sort((a, b) => a.price - b.price),
      }))
      .sort((a, b) => b.listings.length - a.listings.length);
  }, [categoryProducts]);

  const multiSellerCount = useMemo(
    () => groupedCategoryItems.filter((g) => g.listings.length > 1).length,
    [groupedCategoryItems]
  );

  const searchGroupedProducts = useMemo(() => {
    const groups = new Map<string, { displayName: string; listings: Product[]; orderGroup: number }>();
    for (const prod of products) {
      const key = normalizeProductNameKey(prod.name);
      const orderGroup = getProductHomeOrderGroup(prod, categoryByIdMap);
      const existing = groups.get(key);
      if (existing) {
        existing.listings.push(prod);
        if (orderGroup < existing.orderGroup) existing.orderGroup = orderGroup;
      } else {
        groups.set(key, { displayName: prod.name, listings: [prod], orderGroup });
      }
    }
    return Array.from(groups.values())
      .map((g) => ({
        ...g,
        listings: [...g.listings].sort((a, b) => a.price - b.price),
      }))
      .sort((a, b) => a.orderGroup - b.orderGroup);
  }, [products, categoryByIdMap]);

  const getCartQty = (productId: string) => cart.find((c) => c.product.id === productId)?.qty || 0;

  const selectedShop = useMemo(
    () => (selectedShopId ? shops.find((s) => s.id === selectedShopId) || null : null),
    [shops, selectedShopId]
  );

  // --- VIEW D: INSIDE A SPECIFIC PRODUCT / ITEM DETAIL ---
  if (selectedProduct) {
    const qty = getCartQty(selectedProduct.id);
    const sellerShop = shopById.get(selectedProduct.shopkeeperId);
    const sellerPt = sellerShop ? resolveAddressPoint(sellerShop.address) : null;
    const distKm = sellerPt ? haversineDistanceKm(userPoint, sellerPt) : null;
    const sameItemKey = normalizeProductNameKey(selectedProduct.name);
    const otherSellers = products
      .filter((p) => p.id !== selectedProduct.id && normalizeProductNameKey(p.name) === sameItemKey)
      .sort((a, b) => a.price - b.price);

    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setSelectedProduct(null)}
            className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>
              {selectedShop
                ? isHi
                  ? `वापस / Back (${selectedShop.shopProfile?.shopName || selectedShop.name})`
                  : `Back to ${selectedShop.shopProfile?.shopName || selectedShop.name}`
                : selectedCategory
                ? isHi
                  ? `वापस / Back (${selectedCategory.nameHi})`
                  : `Back to ${selectedCategory.nameEn}`
                : isHi
                ? 'वापस / Back'
                : 'Back'}
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleFavoriteProduct(selectedProduct.id)}
              className={`min-h-[44px] px-4 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                favoriteProductIds.includes(selectedProduct.id)
                  ? 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100'
                  : 'bg-white border-slate-200 text-slate-800 hover:border-rose-400 hover:text-rose-700'
              }`}
            >
              <Heart
                className={`w-4 h-4 shrink-0 ${
                  favoriteProductIds.includes(selectedProduct.id)
                    ? 'text-rose-600 fill-rose-600'
                    : 'text-rose-600'
                }`}
              />
              <span>
                {favoriteProductIds.includes(selectedProduct.id)
                  ? isHi
                    ? 'पसंद में सेव'
                    : 'Saved'
                  : isHi
                  ? 'पसंद करें'
                  : 'Like Item'}
              </span>
            </button>

            {!isNativeApp && (
              <button
                type="button"
                onClick={() =>
                  onSpeak(
                    isHi
                      ? `${selectedProduct.name}, मात्रा ${selectedProduct.unitWeight}, कीमत ${selectedProduct.price} रुपये। दुकान: ${selectedProduct.shopName}`
                      : `${selectedProduct.name}, ${selectedProduct.unitWeight}, price ${selectedProduct.price} rupees at ${selectedProduct.shopName}`
                  )
                }
                className="min-h-[44px] px-4 rounded-xl bg-white border border-slate-200 hover:border-emerald-700 text-sm font-semibold text-slate-800 inline-flex items-center gap-2 cursor-pointer"
              >
                <Volume2 className="w-4 h-4 text-emerald-700" />
                <span>{isHi ? 'विवरण सुनें' : 'Read Aloud'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
          <div className="md:col-span-6 aspect-4/3 rounded-xl overflow-hidden bg-slate-100 border border-slate-100">
            <img
              src={selectedProduct.photoData}
              alt={selectedProduct.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="md:col-span-6 space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-emerald-800">
                {selectedProduct.shopName}
              </div>
              <h1 className="text-2xl font-bold text-slate-900">{selectedProduct.name}</h1>
              <div className="text-sm text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{selectedProduct.unitWeight}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {selectedProduct.available && selectedProduct.stock > 0
                    ? isHi
                      ? `स्टॉक उपलब्ध: ${selectedProduct.stock}`
                      : `In stock: ${selectedProduct.stock}`
                    : isHi
                    ? 'स्टॉक समाप्त'
                    : 'Out of stock'}
                </span>
                {sellerShop && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {sellerShop.address.village}, {sellerShop.address.district}
                    </span>
                  </>
                )}
                {distKm !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums font-semibold text-emerald-800">
                      {formatDistanceLabel(distKm, lang)}
                    </span>
                  </>
                )}
              </div>
            </div>

            {selectedProduct.description && (
              <p className="text-sm text-slate-700 leading-relaxed">{selectedProduct.description}</p>
            )}

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
              <div className="font-mono tabular-nums">
                <span className="text-2xl font-bold text-slate-900">₹{selectedProduct.price}</span>
                {selectedProduct.mrp > selectedProduct.price && (
                  <span className="ml-2 text-sm text-slate-400 line-through">₹{selectedProduct.mrp}</span>
                )}
              </div>

              {user?.id === selectedProduct.shopkeeperId ? (
                <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold">
                  {isHi ? 'आपकी खुद की दुकान का सामान' : 'Your own shop item'}
                </span>
              ) : !selectedProduct.available || selectedProduct.stock <= 0 ? (
                <span className="text-sm font-semibold text-red-700">
                  {isHi ? 'स्टॉक समाप्त' : 'Unavailable'}
                </span>
              ) : qty > 0 ? (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700 bg-emerald-50 p-1">
                  <button
                    type="button"
                    onClick={() => onUpdateCartQty(selectedProduct.id, -1)}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg bg-white text-emerald-800 cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="px-3 text-base font-bold font-mono tabular-nums text-emerald-900">
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateCartQty(selectedProduct.id, 1)}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg bg-emerald-700 text-white cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddToCart(selectedProduct)}
                  className="min-h-[48px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>{t(lang, 'addToCart')}</span>
                </button>
              )}
            </div>

            {sellerShop && (() => {
              const sellerPhone = formatCustomerPhone(sellerShop, isHi);
              const showContact = sellerShop.contactEnabled !== false;
              return (
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">
                      {isHi ? `दुकानदार: ${sellerShop.name}` : `Seller: ${sellerShop.name}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedShopId(sellerShop.id);
                        setSelectedProduct(null);
                      }}
                      className="font-semibold text-emerald-800 hover:underline cursor-pointer"
                    >
                      {isHi ? 'पूरी दुकान देखें →' : 'Open Full Shop →'}
                    </button>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs text-slate-700">
                    <div className="flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                      <span>
                        <span className="font-semibold text-slate-800">{isHi ? 'पूरा पता: ' : 'Address: '}</span>
                        {formatFullCustomerAddress(sellerShop.address, isHi)}
                      </span>
                    </div>
                    {showContact && sellerPhone.hasPhone && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums font-semibold text-slate-900">
                          <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span>{isHi ? 'मोबाइल:' : 'Mobile:'} {sellerPhone.display}</span>
                        </span>
                        {sellerPhone.hasWhatsapp && (
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums font-semibold text-emerald-800">
                            <MessageCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span>WhatsApp: {sellerPhone.whatsappDisplay}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <ContactActionButtons
                    lang={lang}
                    mobile={sellerShop.mobile}
                    contactEnabled={sellerShop.contactEnabled}
                    callingStartTime={sellerShop.callingStartTime}
                    callingEndTime={sellerShop.callingEndTime}
                    recipientName={sellerShop.shopProfile?.shopName || sellerShop.name}
                    compact
                  />
                  {distKm !== null && (
                    <div className="px-3.5 py-2 rounded-xl bg-emerald-50/80 border border-emerald-200 flex items-center gap-1.5 text-xs font-bold text-emerald-900 font-mono tabular-nums">
                      <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>{formatHomeDistanceLabel(distKm, lang)}</span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>

        {otherSellers.length > 0 && (
          <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              {isHi
                ? `यही सामान बेचने वाले अन्य दुकानदार (${otherSellers.length})`
                : `Other Shopkeepers Selling This Item (${otherSellers.length})`}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {otherSellers.map((alt) => {
                const altShop = shopById.get(alt.shopkeeperId);
                const altPt = altShop ? resolveAddressPoint(altShop.address) : null;
                const altDistKm = altPt ? haversineDistanceKm(userPoint, altPt) : null;
                return (
                  <div
                    key={alt.id}
                    className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50/50 flex flex-col justify-between"
                  >
                    <div className="p-3.5 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedProduct(alt)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="text-sm font-bold text-slate-900 truncate">{alt.shopName}</div>
                        <div className="text-xs text-slate-600">{alt.unitWeight}</div>
                        <div className="text-base font-bold font-mono tabular-nums text-emerald-800 mt-0.5">
                          ₹{alt.price}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToCart(alt)}
                        className="min-h-[40px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        {t(lang, 'addToCart')}
                      </button>
                    </div>
                    {altDistKm !== null && (
                      <div className="px-3.5 py-2 bg-emerald-50/75 border-t border-emerald-100 text-xs font-bold text-emerald-900 flex items-center gap-1.5 font-mono tabular-nums">
                        <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>{formatHomeDistanceLabel(altDistKm, lang)}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {renderTokenModal()}
      </div>
    );
  }

  // --- VIEW C: INSIDE A SPECIFIC SHOP (2-Stage Progressive View) ---
  if (selectedShop) {
    const shopProds = products.filter((p) => p.shopkeeperId === selectedShop.id);
    const shopPt = resolveAddressPoint(selectedShop.address);
    const distanceKm = shopPt ? haversineDistanceKm(userPoint, shopPt) : null;
    const shopDisplayName = selectedShop.shopProfile?.shopName || selectedShop.name;
    const primaryShopPhoto = selectedShop.shopProfile?.shopPhoto || selectedShop.photo;
    const ownerPhoto =
      selectedShop.photo && selectedShop.photo !== primaryShopPhoto ? selectedShop.photo : null;
    const shopPhone = formatCustomerPhone(selectedShop, isHi);
    const tokKind = getShopTokenKind(selectedShop);

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {renderShopBookingModal()}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <button
            type="button"
            onClick={() => {
              if (shopDetailsExpanded) {
                setShopDetailsExpanded(false);
              } else {
                setSelectedShopId(null);
              }
            }}
            className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>
              {shopDetailsExpanded
                ? isHi
                  ? `वापस जाएं (${shopDisplayName})`
                  : `Go Back (${shopDisplayName})`
                : selectedShopSubMeta
                ? isHi
                  ? `वापस / Back (${selectedShopSubMeta.labelHi})`
                  : `Back to ${selectedShopSubMeta.labelEn}`
                : selectedCategory
                ? isHi
                  ? `वापस / Back (${selectedCategory.nameHi})`
                  : `Back to ${selectedCategory.nameEn}`
                : isHi
                ? 'वापस / Back (सभी श्रेणियाँ)'
                : 'Back to Categories'}
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleFavoriteShop(selectedShop.id)}
              className={`min-h-[40px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                favoriteShopIds.includes(selectedShop.id)
                  ? 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100'
                  : 'bg-white border-slate-200 text-slate-800 hover:border-rose-400 hover:text-rose-700'
              }`}
            >
              <Heart
                className={`w-4 h-4 shrink-0 ${
                  favoriteShopIds.includes(selectedShop.id)
                    ? 'text-rose-600 fill-rose-600'
                    : 'text-rose-600'
                }`}
              />
              <span>
                {favoriteShopIds.includes(selectedShop.id)
                  ? isHi
                    ? 'पसंदीदा दुकान'
                    : 'Liked Shop'
                  : isHi
                  ? 'दुकान पसंद करें'
                  : 'Like Shop'}
              </span>
            </button>

            <ShopShareButton shop={selectedShop} isHi={isHi} />

            {shopDetailsExpanded && (
              <ContactActionButtons
                lang={lang}
                mobile={selectedShop.mobile}
                contactEnabled={selectedShop.contactEnabled}
                callingStartTime={selectedShop.callingStartTime}
                callingEndTime={selectedShop.callingEndTime}
                recipientName={shopDisplayName}
                compact
              />
            )}
          </div>
        </div>

        {/* STAGE 1: Shop & Shopkeeper Photo + Tappable Shop Name */}
        {!shopDetailsExpanded ? (
          <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
            <div className="relative bg-slate-100 aspect-16/10 sm:aspect-21/9 max-h-[380px] overflow-hidden flex items-center justify-center">
              {primaryShopPhoto ? (
                <img
                  src={primaryShopPhoto}
                  alt={shopDisplayName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-emerald-50 text-emerald-800 p-6">
                  <div className="w-20 h-20 rounded-2xl bg-white border border-emerald-200 flex items-center justify-center font-bold text-4xl shadow-xs">
                    {shopDisplayName.slice(0, 1) || 'द'}
                  </div>
                  <span className="mt-2 text-xs font-semibold text-emerald-700">
                    {isHi ? 'दुकान सहित दुकानदार की फ़ोटो' : 'Shop & Shopkeeper Photo'}
                  </span>
                </div>
              )}

              {ownerPhoto && (
                <div className="absolute bottom-3 left-3 flex items-center gap-2 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl p-1.5 pr-3 shadow-md">
                  <img
                    src={ownerPhoto}
                    alt={selectedShop.name}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-lg object-cover border border-emerald-200"
                  />
                  <div className="text-xs">
                    <div className="text-[10px] font-semibold text-slate-500">
                      {isHi ? 'दुकानदार' : 'Shopkeeper'}
                    </div>
                    <div className="font-bold text-slate-900">{selectedShop.name}</div>
                  </div>
                </div>
              )}
            </div>

            <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-2 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShopDetailsExpanded(true)}
                    className="text-left group inline-flex items-center gap-2 px-3.5 py-2 -ml-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border-2 border-emerald-600/80 transition-colors cursor-pointer"
                  >
                    <h1 className="text-xl sm:text-2xl font-bold text-emerald-950 group-hover:text-emerald-800">
                      {shopDisplayName}
                    </h1>
                    <ArrowRight className="w-5 h-5 text-emerald-700 shrink-0" />
                  </button>

                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-lg border ${
                      selectedShop.shopProfile?.isOpen !== false
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-red-50 text-red-700 border-red-200'
                    }`}
                  >
                    {selectedShop.shopProfile?.isOpen !== false
                      ? isHi
                        ? '● दुकान चालू (On)'
                        : '● Shop Open (On)'
                      : isHi
                      ? '● दुकान अभी बंद (Off) है'
                      : '● Shop Closed (Off)'}
                  </span>
                </div>

                <p className="text-xs sm:text-sm font-semibold text-emerald-800">
                  {isHi
                    ? 'पूरा पता, फ़ोन नंबर, WhatsApp नंबर और बुक करने के लिए ऊपर "दुकान के नाम" पर टैप करें।'
                    : 'Tap the Shop Name above to view full address, phone, WhatsApp number, and Book button.'}
                </p>

                <div className="text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">
                    {isHi ? `दुकानदार: ${selectedShop.name}` : `Shopkeeper: ${selectedShop.name}`}
                  </span>
                  {selectedShop.shopProfile?.openTime && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>
                        {selectedShop.shopProfile.openTime} – {selectedShop.shopProfile.closeTime}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="text-xs font-semibold text-emerald-800">
                  {shopProds.length} {isHi ? 'सामान उपलब्ध' : 'items listed'}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* STAGE 2: Expanded Shop Details (Full Address, Phone, WhatsApp, Book Button) */
          <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 p-5">
              <div className="flex items-start gap-4 flex-1 min-w-0">
                {primaryShopPhoto ? (
                  <img
                    src={primaryShopPhoto}
                    alt={shopDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-800 font-bold text-2xl shrink-0">
                    {shopDisplayName.slice(0, 1) || 'द'}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                      {shopDisplayName}
                    </h1>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-lg border ${
                        selectedShop.shopProfile?.isOpen !== false
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-red-50 text-red-700 border-red-200'
                      }`}
                    >
                      {selectedShop.shopProfile?.isOpen !== false
                        ? isHi
                          ? '● दुकान चालू (On)'
                          : '● Shop Open (On)'
                        : isHi
                        ? '● दुकान अभी बंद (Off) है'
                        : '● Shop Closed (Off)'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 mt-1">
                    <span className="font-semibold text-slate-800">
                      {isHi ? `मालिक: ${selectedShop.name}` : `Owner: ${selectedShop.name}`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {selectedShop.shopProfile?.openTime} – {selectedShop.shopProfile?.closeTime}
                    </span>
                  </div>

                  {/* Full Address, Phone Number, WhatsApp Number */}
                  <div className="mt-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs sm:text-sm text-slate-800">
                    <div className="flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <span>
                        <span className="font-bold text-slate-900">
                          {isHi ? 'दुकान का पूरा पता: ' : 'Shop Full Address: '}
                        </span>
                        {formatFullCustomerAddress(selectedShop.address, isHi)}
                      </span>
                    </div>

                    {selectedShop.contactEnabled !== false && shopPhone.hasPhone && (
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-1 border-t border-slate-200/80">
                        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-bold text-slate-900">
                          <Phone className="w-4 h-4 text-emerald-700 shrink-0" />
                          <span>
                            {isHi ? 'फ़ोन नंबर:' : 'Phone:'} {shopPhone.display}
                          </span>
                        </span>
                        {shopPhone.hasWhatsapp && (
                          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-bold text-emerald-800">
                            <MessageCircle className="w-4 h-4 text-emerald-700 shrink-0" />
                            <span>
                              {isHi ? 'WhatsApp नंबर:' : 'WhatsApp:'} {shopPhone.whatsappDisplay}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {selectedShop.shopProfile?.deliveryArea && (
                    <p className="text-xs text-slate-500 mt-2">
                      {isHi ? 'डिलीवरी क्षेत्र: ' : 'Delivery area: '}
                      {selectedShop.shopProfile.deliveryArea}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap sm:flex-col items-stretch sm:items-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openShopBookingModal(selectedShop)}
                  className="min-h-[46px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer whitespace-nowrap"
                >
                  <Calendar className="w-4 h-4 shrink-0" />
                  <span>{isHi ? 'बुक करें' : 'Book Now'}</span>
                </button>

                {tokKind && (
                  <button
                    type="button"
                    onClick={() => setTokenModalTarget({ shop: selectedShop, kind: tokKind })}
                    className="min-h-[42px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Ticket className="w-4 h-4 shrink-0" />
                    <span>
                      {tokKind === 'csc'
                        ? isHi
                          ? 'CSC टोकन लें'
                          : 'Get CSC Token'
                        : isHi
                        ? 'सैलून टोकन लें'
                        : 'Get Salon Token'}
                    </span>
                  </button>
                )}

                <div className="text-xs font-semibold text-emerald-800 sm:text-right">
                  {shopProds.length} {isHi ? 'सामान उपलब्ध' : 'items listed'}
                </div>
              </div>
            </div>

            {distanceKm !== null && (
              <div className="px-5 py-2.5 bg-emerald-50/75 border-t border-emerald-100 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-900">
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>{formatHomeDistanceLabel(distanceKm, lang)}</span>
                </span>
                {selectedShop.tokenQueue && (
                  <span className="font-mono tabular-nums text-amber-800">
                    {isHi
                      ? `चालू टोकन: #${selectedShop.tokenQueue.currentTokenNumber} · प्रतीक्षा: ${selectedShop.tokenQueue.waitingCount}`
                      : `Now Serving: #${selectedShop.tokenQueue.currentTokenNumber} · Waiting: ${selectedShop.tokenQueue.waitingCount}`}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {shopProds.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-600">
            {isHi
              ? 'इस दुकानदार ने अभी सामान की फोटो अपलोड नहीं की है।'
              : 'This shopkeeper has not uploaded product photos yet.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {shopProds.map((prod) => {
              const qty = getCartQty(prod.id);
              return (
                <article
                  key={prod.id}
                  className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex flex-col"
                >
                  <div className="aspect-4/3 bg-slate-100 relative overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setSelectedProduct(prod)}
                      className="w-full h-full block cursor-pointer text-left"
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
                      onClick={() => onToggleFavoriteProduct(prod.id)}
                      aria-label={
                        favoriteProductIds.includes(prod.id)
                          ? isHi
                            ? 'पसंद लिस्ट से हटाएँ'
                            : 'Remove from favorites'
                          : isHi
                          ? 'पसंद लिस्ट में जोड़ें'
                          : 'Add to favorites'
                      }
                      className={`absolute top-2.5 right-2.5 min-h-[38px] min-w-[38px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                        favoriteProductIds.includes(prod.id)
                          ? 'bg-rose-50/95 border-rose-300 text-rose-600'
                          : 'bg-white/95 border-slate-200 text-slate-600 hover:text-rose-600'
                      }`}
                    >
                      <Heart
                        className={`w-4 h-4 ${
                          favoriteProductIds.includes(prod.id) ? 'fill-rose-600 text-rose-600' : ''
                        }`}
                      />
                    </button>
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setSelectedProduct(prod)}
                      className="text-left cursor-pointer"
                    >
                      <div className="text-xs text-slate-500">{prod.unitWeight}</div>
                      <h3 className="text-base font-bold text-slate-900 mt-0.5 hover:text-emerald-800">
                        {prod.name}
                      </h3>
                    </button>
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div className="font-mono tabular-nums">
                        <span className="text-lg font-bold text-slate-900">₹{prod.price}</span>
                        {prod.mrp > prod.price && (
                          <span className="ml-2 text-xs text-slate-400 line-through">₹{prod.mrp}</span>
                        )}
                      </div>
                      {user?.id === prod.shopkeeperId ? (
                        <span className="text-xs font-semibold text-slate-500">
                          {isHi ? 'आपकी दुकान' : 'Your shop'}
                        </span>
                      ) : selectedShop.shopProfile?.isOpen === false ? (
                        <span className="text-xs font-semibold text-red-700">
                          {isHi ? 'दुकान बंद (Off)' : 'Shop Closed'}
                        </span>
                      ) : !prod.available || prod.stock <= 0 ? (
                        <span className="text-xs font-semibold text-red-700">
                          {isHi ? 'स्टॉक समाप्त' : 'Unavailable'}
                        </span>
                      ) : qty > 0 ? (
                        <div className="inline-flex items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-50 p-1">
                          <button
                            type="button"
                            onClick={() => onUpdateCartQty(prod.id, -1)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white text-emerald-800 cursor-pointer"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="px-2.5 text-sm font-bold font-mono tabular-nums text-emerald-900">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateCartQty(prod.id, 1)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-emerald-700 text-white cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onAddToCart(prod)}
                          className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <ShoppingBag className="w-4 h-4" />
                          <span>{isHi ? 'जोड़ें' : 'Add'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                  {distanceKm !== null && (
                    <div className="px-4 py-2 bg-emerald-50/75 border-t border-emerald-100 text-xs font-bold text-emerald-900 flex items-center gap-1.5 font-mono tabular-nums">
                      <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>{formatHomeDistanceLabel(distanceKm, lang)}</span>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        {renderTokenModal()}
      </div>
    );
  }

  // --- VIEW B1: VISUAL SUB-OPTIONS INSIDE "माँसाहार" (4) OR "सब्ज़ी / फल" (2) ---
  if (selectedCategory && openedCategoryVisualSubs && !selectedShopSubMeta) {
    const isBho = lang === 'bho';
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => onSelectCategory(null)}
              className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{isHi ? 'वापस / Back (सभी श्रेणियाँ)' : 'Back to All Categories'}</span>
            </button>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
                {isHi ? selectedCategory.nameHi : selectedCategory.nameEn}
              </h1>
              {!isNativeApp && (
                <button
                  type="button"
                  onClick={() =>
                    onSpeak(
                      isBho
                        ? `${selectedCategory.nameHi} में नीचे दिहल विकल्प में से एगो चुनीं: ${openedCategoryVisualSubs.map((s) => s.labelBho).join(', ')}।`
                        : isHi
                        ? `${selectedCategory.nameHi} में नीचे दिए गए विकल्पों में से चुनें: ${openedCategoryVisualSubs.map((s) => s.labelHi).join(', ')}।`
                        : `Choose an option inside ${selectedCategory.nameEn}: ${openedCategoryVisualSubs.map((s) => s.labelEn).join(', ')}.`
                    )
                  }
                  aria-label={t(lang, 'listen')}
                  className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 hover:border-emerald-700 flex items-center justify-center text-emerald-800 cursor-pointer shrink-0"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              )}
            </div>
            <p className="text-sm text-slate-600">
              {isHi
                ? 'किसी भी फ़ोटो पर टैप करें और अंदर उपलब्ध असली दुकानें व सामान देखें'
                : 'Tap any photo to explore real registered shops and products inside'}
            </p>
          </div>
        </div>

        <section className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {openedCategoryVisualSubs.map((sub) => {
            const subLabel = isBho ? sub.labelBho : isHi ? sub.labelHi : sub.labelEn;
            const subShopCount = allCategoryShops.filter((s) => {
              const sProds = allCategoryProducts.filter((p) => p.shopkeeperId === s.id);
              return shopMatchesShopSub(s, sProds, sub);
            }).length;
            const imgKey = `shopsub_${sub.id}`;

            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => {
                  setSelectedShopSubId(sub.id);
                  setShowCategoryMap(false);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="group rounded-2xl bg-white border border-slate-200 hover:border-emerald-600 overflow-hidden text-left flex flex-col transition-all duration-150 hover:-translate-y-0.5 cursor-pointer"
              >
                {/* 100% Text-Free Authentic Indian Photo Frame */}
                <div className="aspect-4/3 w-full overflow-hidden bg-slate-100 border-b border-slate-100">
                  {sub.photo && !failedImgIds[imgKey] ? (
                    <img
                      src={sub.photo}
                      alt={subLabel}
                      referrerPolicy="no-referrer"
                      onError={() => setFailedImgIds((prev) => ({ ...prev, [imgKey]: true }))}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  ) : (
                    <CategoryArtwork
                      id={sub.id}
                      className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  )}
                </div>

                {/* Clear Hindi Name Strictly BELOW the Photo Frame */}
                <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-2">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-emerald-800 transition-colors leading-snug">
                    {subLabel}
                  </h2>
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>
                      {subShopCount > 0
                        ? isHi
                          ? `${subShopCount} दुकानें`
                          : `${subShopCount} shops`
                        : ''}
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-800">
                      <span>{t(lang, 'openInside')}</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </section>

        {/* Show all registered shops in this category right below sub-options so newly created shopkeepers are immediately visible */}
        {allCategoryShops.length > 0 && (
          <section className="space-y-4 pt-4 border-t border-slate-200">
            <h2 className="text-lg font-bold text-slate-900">
              {isHi
                ? `इस श्रेणी की पंजीकृत दुकानें (${allCategoryShops.length})`
                : `Registered Shops in This Category (${allCategoryShops.length})`}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {allCategoryShops.map((shop) => {
                const shopPt = resolveAddressPoint(shop.address);
                const distanceKm = shopPt ? haversineDistanceKm(userPoint, shopPt) : null;
                const tokKind = getShopTokenKind(shop);
                return (
                  <div
                    key={shop.id}
                    className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex flex-col justify-between"
                  >
                    <div className="p-4 flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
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
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setSelectedShopId(shop.id)}
                              className="text-left text-base font-bold text-slate-900 hover:text-emerald-800 cursor-pointer truncate block"
                            >
                              {shop.shopProfile?.shopName || shop.name}
                            </button>
                            <div className="text-xs text-slate-700 mt-1 space-y-1">
                              <div className="font-medium text-slate-800">
                                {isHi ? `दुकानदार: ${shop.name}` : `Owner: ${shop.name}`}
                              </div>
                              <div className="flex items-start gap-1 text-slate-600">
                                <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                                <span className="leading-snug">{formatFullCustomerAddress(shop.address, isHi)}</span>
                              </div>
                              {shop.contactEnabled !== false && (() => {
                                const shopPhone = formatCustomerPhone(shop, isHi);
                                if (!shopPhone.hasPhone) return null;
                                return (
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums font-semibold">
                                    <span className="inline-flex items-center gap-1 text-slate-800">
                                      <Phone className="w-3 h-3 text-emerald-700 shrink-0" />
                                      <span>{isHi ? 'मोबाइल:' : 'Mob:'} {shopPhone.display}</span>
                                    </span>
                                    {shopPhone.hasWhatsapp && (
                                      <span className="inline-flex items-center gap-1 text-emerald-800">
                                        <MessageCircle className="w-3 h-3 text-emerald-700 shrink-0" />
                                        <span>WA: {shopPhone.whatsappDisplay}</span>
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                            {shop.shopProfile?.subTypes && shop.shopProfile.subTypes.length > 0 && (
                              <div className="text-[11px] font-semibold text-emerald-800 mt-1">
                                {shop.shopProfile.subTypes.join(' · ')}
                              </div>
                            )}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border shrink-0 ${
                            shop.shopProfile?.isOpen !== false
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          {shop.shopProfile?.isOpen !== false
                            ? isHi
                              ? 'चालू'
                              : 'Open'
                            : isHi
                            ? 'बंद'
                            : 'Closed'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <div className="flex flex-wrap items-center gap-2">
                          {tokKind && (
                            <button
                              type="button"
                              onClick={() => setTokenModalTarget({ shop, kind: tokKind })}
                              className="min-h-[38px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <Ticket className="w-3.5 h-3.5 shrink-0" />
                              <span>{isHi ? 'टोकन लें' : 'Get Token'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedShopId(shop.id)}
                            className="min-h-[38px] px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-emerald-900 cursor-pointer whitespace-nowrap"
                          >
                            {isHi ? 'दुकान खोलें →' : 'Open Shop →'}
                          </button>
                          <ShopShareButton shop={shop} isHi={isHi} compact />
                        </div>
                        <ContactActionButtons
                          lang={lang}
                          mobile={shop.mobile}
                          contactEnabled={shop.contactEnabled}
                          callingStartTime={shop.callingStartTime}
                          callingEndTime={shop.callingEndTime}
                          recipientName={shop.shopProfile?.shopName || shop.name}
                          compact
                        />
                      </div>
                    </div>

                    {distanceKm !== null && (
                      <div className="px-4 py-2 bg-emerald-50/75 border-t border-emerald-100 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-900">
                        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                          <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span>{formatHomeDistanceLabel(distanceKm, lang)}</span>
                        </span>
                        {shop.tokenQueue && (
                          <span className="font-mono tabular-nums text-amber-800">
                            {isHi
                              ? `चालू टोकन: #${shop.tokenQueue.currentTokenNumber}`
                              : `Serving: #${shop.tokenQueue.currentTokenNumber}`}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {renderTokenModal()}
      </div>
    );
  }

  // --- VIEW B: INSIDE AN OPENED CATEGORY OR SHOP SUB-OPTION (STRICTLY NO OUTSIDE SAMPLE PHOTOS!) ---
  if (selectedCategory) {
    const activeTitle = selectedShopSubMeta
      ? isHi
        ? selectedShopSubMeta.labelHi
        : selectedShopSubMeta.labelEn
      : isHi
      ? selectedCategory.nameHi
      : selectedCategory.nameEn;

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                if (selectedShopSubMeta) {
                  setSelectedShopSubId(null);
                  setShowCategoryMap(false);
                } else {
                  onSelectCategory(null);
                }
              }}
              className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>
                {selectedShopSubMeta
                  ? isHi
                    ? `वापस / Back (${selectedCategory.nameHi})`
                    : `Back to ${selectedCategory.nameEn}`
                  : isHi
                  ? 'वापस / Back (सभी श्रेणियाँ)'
                  : 'Back to All Categories'}
              </span>
            </button>
            {selectedShopSubMeta && (
              <div className="text-xs font-semibold text-emerald-800">
                {isHi ? selectedCategory.nameHi : selectedCategory.nameEn}
              </div>
            )}
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">{activeTitle}</h1>
            <p className="text-sm text-slate-600">
              {isHi
                ? `इस श्रेणी के अंदर केवल पंजीकृत दुकानदार और उनके द्वारा खींची गई असली सामान/दुकान की फ़ोटो दिखाई जा रही हैं · ${categoryShops.length} दुकान · ${categoryProducts.length} सामान`
                : `Inside this category: ONLY registered shopkeepers and their captured shop/product photos · ${categoryShops.length} shops · ${categoryProducts.length} items`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {categoryMapMarkers.length > 0 && (
              <button
                type="button"
                onClick={() => setShowCategoryMap((v) => !v)}
                className={`min-h-[44px] px-4 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
                  showCategoryMap
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white border-slate-200 hover:border-emerald-700 text-slate-800'
                }`}
              >
                <MapIcon className="w-4 h-4" />
                <span>
                  {showCategoryMap
                    ? isHi
                      ? 'मैप बंद करें'
                      : 'Hide Map'
                    : isHi
                    ? 'मैप पर दुकानें देखें (मुफ्त OSM)'
                    : 'View Shops on Free Map'}
                </span>
              </button>
            )}

            {!isNativeApp && (
              <button
                type="button"
                onClick={() =>
                  onSpeak(
                    isHi
                      ? `${selectedCategory.nameHi} श्रेणी में ${categoryShops.length} दुकानें और ${categoryProducts.length} सामान उपलब्ध हैं।`
                      : `${selectedCategory.nameEn} has ${categoryShops.length} shops and ${categoryProducts.length} products available.`
                  )
                }
                className="min-h-[44px] px-4 rounded-xl bg-white border border-slate-200 hover:border-emerald-700 text-sm font-semibold text-slate-800 inline-flex items-center gap-2 cursor-pointer"
              >
                <Volume2 className="w-4 h-4 text-emerald-700" />
                <span>{isHi ? 'विवरण सुनें' : 'Read Aloud'}</span>
              </button>
            )}

            {(selectedCategory.id === 'all_beauty_parlour_shop' ||
              selectedCategory.id === 'all_csc_center_shop') && (
              <button
                type="button"
                onClick={() =>
                  onOpenHomeServiceCategory(
                    selectedCategory.id === 'all_beauty_parlour_shop'
                      ? 'beauty_parlour'
                      : 'csc_operator'
                  )
                }
                className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
              >
                {selectedCategory.id === 'all_beauty_parlour_shop'
                  ? isHi
                    ? 'ब्यूटी पार्लर सेवा व बुकिंग देखें →'
                    : 'View Parlour Services →'
                  : isHi
                  ? 'CSC सेवा व बुकिंग देखें →'
                  : 'View CSC Services →'}
              </button>
            )}
          </div>
        </div>

        {showCategoryMap && categoryMapMarkers.length > 0 && (
          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-900">
                {isHi
                  ? 'मुफ्त OpenStreetMap नक्शा — हरा पिन: आपकी लोकेशन · नारंगी पिन: पंजीकृत दुकानें'
                  : 'Free OpenStreetMap — Green pin: your location · Orange pins: registered shops'}
              </span>
              <span className="font-mono tabular-nums text-emerald-800">
                {userPoint.lat.toFixed(4)}, {userPoint.lng.toFixed(4)}
              </span>
            </div>
            <FreeOsmMap
              center={userPoint}
              selectedPoint={userPoint}
              markers={categoryMapMarkers}
              heightClass="h-64"
            />
          </div>
        )}

        {/* View Toggle: By Shop vs Compare Same Item Across Multiple Shopkeepers */}
        {categoryShops.length > 0 && categoryProducts.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 px-4 py-3">
            <div className="text-xs sm:text-sm text-emerald-950 font-medium">
              {multiSellerCount > 0
                ? isHi
                  ? `${t(lang, 'multiSellerBanner')} (${multiSellerCount} सामान कई दुकानों पर उपलब्ध हैं)`
                  : `${t(lang, 'multiSellerBanner')} (${multiSellerCount} items sold by multiple shops)`
                : t(lang, 'multiSellerBanner')}
            </div>
            <div className="inline-flex rounded-xl bg-white border border-emerald-200 p-1 shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setCategoryViewMode('shop')}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  categoryViewMode === 'shop'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                {t(lang, 'viewByShop')}
              </button>
              <button
                type="button"
                onClick={() => setCategoryViewMode('item')}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  categoryViewMode === 'item'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                {t(lang, 'viewByItem')}
              </button>
            </div>
          </div>
        )}

        {/* Registered Shopkeepers in this category */}
        {categoryShops.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-8 sm:p-12 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-100 flex items-center justify-center text-slate-500">
              <Camera className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-bold text-slate-900">
              {isHi
                ? 'अभी इस श्रेणी में किसी दुकानदार ने सामान नहीं जोड़ा है'
                : 'No shopkeepers have added products in this category yet'}
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {isHi
                ? 'यहाँ बाहरी सैंपल फोटो नहीं दिखाई जाती—केवल असली दुकानदारों की कैमरा फोटो दिखती हैं। कई दुकानदार एक ही सामान अपनी दुकान से बेच सकते हैं (0% कमीशन)।'
                : 'Outside sample photos are never shown inside categories—only real shopkeeper photos. Multiple shopkeepers can list and sell the same item here (0% commission).'}
            </p>
          </div>
        ) : categoryViewMode === 'item' && groupedCategoryItems.length > 0 ? (
          /* MULTI-SELLER ITEM COMPARISON VIEW: Same item sold by multiple shopkeepers side-by-side */
          <div className="space-y-6">
            {groupedCategoryItems.map((group) => (
              <div
                key={group.displayName}
                className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <h2 className="text-lg font-bold text-slate-900">{group.displayName}</h2>
                  <span className="text-xs font-semibold text-emerald-800 font-mono tabular-nums">
                    {group.listings.length} {t(lang, 'soldByShops')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {group.listings.map((prod) => {
                    const qty = getCartQty(prod.id);
                    const sellerShop = shopById.get(prod.shopkeeperId);
                    const sellerPt = sellerShop ? resolveAddressPoint(sellerShop.address) : null;
                    const distKm = sellerPt ? haversineDistanceKm(userPoint, sellerPt) : null;
                    return (
                      <article
                        key={prod.id}
                        className="rounded-xl border border-slate-200 overflow-hidden flex flex-col bg-slate-50/40"
                      >
                        <div className="aspect-4/3 bg-slate-100 relative overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setSelectedProduct(prod)}
                            className="w-full h-full block cursor-pointer text-left"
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
                            onClick={() => onToggleFavoriteProduct(prod.id)}
                            aria-label={
                              favoriteProductIds.includes(prod.id)
                                ? isHi
                                  ? 'पसंद लिस्ट से हटाएँ'
                                  : 'Remove from favorites'
                                : isHi
                                ? 'पसंद लिस्ट में जोड़ें'
                                : 'Add to favorites'
                            }
                            className={`absolute top-2.5 right-2.5 min-h-[38px] min-w-[38px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                              favoriteProductIds.includes(prod.id)
                                ? 'bg-rose-50/95 border-rose-300 text-rose-600'
                                : 'bg-white/95 border-slate-200 text-slate-600 hover:text-rose-600'
                            }`}
                          >
                            <Heart
                              className={`w-4 h-4 ${
                                favoriteProductIds.includes(prod.id) ? 'fill-rose-600 text-rose-600' : ''
                              }`}
                            />
                          </button>
                        </div>
                        <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                          <div className="space-y-1">
                            <button
                              type="button"
                              onClick={() => setSelectedProduct(prod)}
                              className="text-sm font-bold text-slate-900 hover:text-emerald-800 text-left cursor-pointer"
                            >
                              {prod.shopName}
                            </button>
                            <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span>{prod.unitWeight}</span>
                              {sellerShop && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{sellerShop.address.village}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between gap-2">
                            <div className="font-mono tabular-nums">
                              <span className="text-lg font-bold text-slate-900">₹{prod.price}</span>
                              {prod.mrp > prod.price && (
                                <span className="ml-1.5 text-xs text-slate-400 line-through">₹{prod.mrp}</span>
                              )}
                            </div>
                            {!prod.available || prod.stock <= 0 ? (
                              <span className="text-xs font-semibold text-red-700">
                                {isHi ? 'स्टॉक समाप्त' : 'Unavailable'}
                              </span>
                            ) : qty > 0 ? (
                              <div className="inline-flex items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-50 p-1">
                                <button
                                  type="button"
                                  onClick={() => onUpdateCartQty(prod.id, -1)}
                                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-white text-emerald-800 cursor-pointer"
                                >
                                  <Minus className="w-4 h-4" />
                                </button>
                                <span className="px-2 text-sm font-bold font-mono tabular-nums text-emerald-900">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onUpdateCartQty(prod.id, 1)}
                                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-emerald-700 text-white cursor-pointer"
                                >
                                  <Plus className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onAddToCart(prod)}
                                className="min-h-[42px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <ShoppingBag className="w-3.5 h-3.5" />
                                <span>{t(lang, 'addToCart')}</span>
                              </button>
                            )}
                          </div>
                        </div>
                        {distKm !== null && (
                          <div className="px-3.5 py-2 bg-emerald-50/75 border-t border-emerald-100 text-xs font-bold text-emerald-900 flex items-center gap-1.5 font-mono tabular-nums">
                            <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span>{formatHomeDistanceLabel(distKm, lang)}</span>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-8">
            {categoryShops.map((shop) => {
              const shopProds = categoryProducts.filter((p) => p.shopkeeperId === shop.id);
              const shopPt = resolveAddressPoint(shop.address);
              const distanceKm = shopPt ? haversineDistanceKm(userPoint, shopPt) : null;
              const tokKind = getShopTokenKind(shop);
              return (
                <div key={shop.id} className="space-y-4">
                  {/* Shopkeeper Header */}
                  <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5">
                      <div className="flex items-start gap-4">
                        {shop.shopProfile?.shopPhoto ? (
                          <img
                            src={shop.shopProfile.shopPhoto}
                            alt={shop.shopProfile.shopName}
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-800 font-bold text-xl shrink-0">
                            {shop.shopProfile?.shopName?.slice(0, 1) || 'द'}
                          </div>
                        )}
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedShopId(shop.id)}
                              className="text-left text-lg font-bold text-slate-900 hover:text-emerald-800 transition-colors cursor-pointer"
                            >
                              {shop.shopProfile?.shopName || shop.name}
                            </button>
                            <span
                              className={`text-xs font-bold px-2 py-0.5 rounded-lg border ${
                                shop.shopProfile?.isOpen !== false
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              {shop.shopProfile?.isOpen !== false
                                ? isHi
                                  ? '● चालू (On)'
                                  : '● Open'
                                : isHi
                                ? '● बंद (Off)'
                                : '● Closed'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 mt-1">
                            <span className="font-semibold text-slate-800">{isHi ? `मालिक: ${shop.name}` : `Owner: ${shop.name}`}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {shop.shopProfile?.openTime} – {shop.shopProfile?.closeTime}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-emerald-800">
                              {shop.shopProfile?.codEnabled
                                ? isHi
                                  ? 'COD व सीधा QR उपलब्ध'
                                  : 'COD & Direct QR Available'
                                : isHi
                                ? 'सीधा QR उपलब्ध'
                                : 'Direct QR Available'}
                            </span>
                          </div>
                          <div className="mt-1.5 space-y-1 text-xs text-slate-700">
                            <div className="flex items-start gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                              <span>
                                <span className="font-semibold text-slate-800">{isHi ? 'पूरा पता: ' : 'Address: '}</span>
                                {formatFullCustomerAddress(shop.address, isHi)}
                              </span>
                            </div>
                            {shop.contactEnabled !== false && (() => {
                              const shopPhone = formatCustomerPhone(shop, isHi);
                              if (!shopPhone.hasPhone) return null;
                              return (
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums font-semibold">
                                  <span className="inline-flex items-center gap-1 text-slate-900">
                                    <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                    <span>{isHi ? 'मोबाइल:' : 'Mobile:'} {shopPhone.display}</span>
                                  </span>
                                  {shopPhone.hasWhatsapp && (
                                    <span className="inline-flex items-center gap-1 text-emerald-800">
                                      <MessageCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                      <span>WhatsApp: {shopPhone.whatsappDisplay}</span>
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                          {shop.shopProfile?.deliveryArea && (
                            <p className="text-xs text-slate-500 mt-1">
                              {isHi ? 'डिलीवरी क्षेत्र: ' : 'Delivery area: '}
                              {shop.shopProfile.deliveryArea}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap sm:flex-col items-end gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {tokKind && (
                            <button
                              type="button"
                              onClick={() => setTokenModalTarget({ shop, kind: tokKind })}
                              className="min-h-[40px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <Ticket className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {tokKind === 'csc'
                                  ? isHi
                                    ? 'CSC टोकन लें'
                                    : 'Get CSC Token'
                                  : isHi
                                  ? 'सैलून टोकन लें'
                                  : 'Get Salon Token'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onToggleFavoriteShop(shop.id)}
                            className={`min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                              favoriteShopIds.includes(shop.id)
                                ? 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-rose-400 hover:text-rose-700'
                            }`}
                          >
                            <Heart
                              className={`w-3.5 h-3.5 shrink-0 ${
                                favoriteShopIds.includes(shop.id)
                                  ? 'fill-rose-600 text-rose-600'
                                  : 'text-rose-600'
                              }`}
                            />
                            <span>
                              {favoriteShopIds.includes(shop.id)
                                ? isHi
                                  ? 'पसंदीदा दुकान'
                                  : 'Liked'
                                : isHi
                                ? 'दुकान पसंद करें'
                                : 'Like Shop'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedShopId(shop.id)}
                            className="min-h-[40px] px-3.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-emerald-900 cursor-pointer whitespace-nowrap"
                          >
                            {isHi ? 'दुकान खोलें →' : 'Open Shop →'}
                          </button>
                          <ShopShareButton shop={shop} isHi={isHi} />
                        </div>
                        <ContactActionButtons
                          lang={lang}
                          mobile={shop.mobile}
                          contactEnabled={shop.contactEnabled}
                          callingStartTime={shop.callingStartTime}
                          callingEndTime={shop.callingEndTime}
                          recipientName={shop.shopProfile?.shopName || shop.name}
                          compact
                        />
                      </div>
                    </div>

                    {distanceKm !== null && (
                      <div className="px-5 py-2.5 bg-emerald-50/75 border-t border-emerald-100 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-900">
                        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                          <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span>{formatHomeDistanceLabel(distanceKm, lang)}</span>
                        </span>
                        {shop.tokenQueue && (
                          <span className="font-mono tabular-nums text-amber-800">
                            {isHi
                              ? `चालू टोकन: #${shop.tokenQueue.currentTokenNumber} · प्रतीक्षा: ${shop.tokenQueue.waitingCount}`
                              : `Now Serving: #${shop.tokenQueue.currentTokenNumber} · Waiting: ${shop.tokenQueue.waitingCount}`}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Shopkeeper's Own Captured Products Grid */}
                  {shopProds.length === 0 ? (
                    <p className="text-sm text-slate-500 px-2">
                      {isHi
                        ? 'इस दुकानदार ने अभी सामान की फोटो अपलोड नहीं की है।'
                        : 'This shopkeeper has not uploaded product photos yet.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                      {shopProds.map((prod) => {
                        const qty = getCartQty(prod.id);
                        return (
                          <article
                            key={prod.id}
                            className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex flex-col transition-transform duration-150 hover:-translate-y-0.5"
                          >
                            <div className="aspect-4/3 bg-slate-100 relative overflow-hidden">
                              <button
                                type="button"
                                onClick={() => setSelectedProduct(prod)}
                                className="w-full h-full block cursor-pointer"
                              >
                                <img
                                  src={prod.photoData}
                                  alt={prod.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                              <div className="absolute top-3 right-3 flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => onToggleFavoriteProduct(prod.id)}
                                  aria-label={
                                    favoriteProductIds.includes(prod.id)
                                      ? isHi
                                        ? 'पसंद लिस्ट से हटाएँ'
                                        : 'Remove from favorites'
                                      : isHi
                                      ? 'पसंद लिस्ट में जोड़ें'
                                      : 'Add to favorites'
                                  }
                                  className={`min-h-[40px] min-w-[40px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                                    favoriteProductIds.includes(prod.id)
                                      ? 'bg-rose-50/95 border-rose-300 text-rose-600'
                                      : 'bg-white/95 border-slate-200 text-slate-600 hover:text-rose-600'
                                  }`}
                                >
                                  <Heart
                                    className={`w-4 h-4 ${
                                      favoriteProductIds.includes(prod.id)
                                        ? 'fill-rose-600 text-rose-600'
                                        : ''
                                    }`}
                                  />
                                </button>
                                {!isNativeApp && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSpeak(
                                        isHi
                                          ? `${prod.name}, मात्रा ${prod.unitWeight}, कीमत ${prod.price} रुपये। दुकान: ${prod.shopName}`
                                          : `${prod.name}, ${prod.unitWeight}, price ${prod.price} rupees at ${prod.shopName}`
                                      )
                                    }
                                    aria-label={isHi ? 'कीमत सुनें' : 'Listen to price'}
                                    className="min-h-[40px] min-w-[40px] rounded-xl bg-white/95 border border-slate-200 flex items-center justify-center text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                                  >
                                    <Volume2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                              <div>
                                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                                  <span>{prod.unitWeight}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {prod.available && prod.stock > 0
                                      ? isHi
                                        ? `स्टॉक: ${prod.stock}`
                                        : `In stock: ${prod.stock}`
                                      : isHi
                                      ? 'अनुपलब्ध'
                                      : 'Out of stock'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setSelectedProduct(prod)}
                                  className="text-left text-base font-bold text-slate-900 hover:text-emerald-800 mt-1 cursor-pointer"
                                >
                                  {prod.name}
                                </button>
                                {prod.description && (
                                  <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                                    {prod.description}
                                  </p>
                                )}
                              </div>

                              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                                <div className="font-mono tabular-nums">
                                  <span className="text-lg font-bold text-slate-900">
                                    ₹{prod.price}
                                  </span>
                                  {prod.mrp > prod.price && (
                                    <span className="ml-2 text-xs text-slate-400 line-through">
                                      ₹{prod.mrp}
                                    </span>
                                  )}
                                </div>

                                {user?.id === prod.shopkeeperId ? (
                                  <span className="text-xs font-semibold text-slate-500">
                                    {isHi ? 'आपकी दुकान' : 'Your shop'}
                                  </span>
                                ) : shop.shopProfile?.isOpen === false ? (
                                  <span className="text-xs font-semibold text-red-700">
                                    {isHi ? 'दुकान बंद (Off)' : 'Shop Closed'}
                                  </span>
                                ) : !prod.available || prod.stock <= 0 ? (
                                  <span className="text-xs font-semibold text-red-700">
                                    {isHi ? 'स्टॉक समाप्त' : 'Unavailable'}
                                  </span>
                                ) : qty > 0 ? (
                                  <div className="inline-flex items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-50 p-1">
                                    <button
                                      type="button"
                                      onClick={() => onUpdateCartQty(prod.id, -1)}
                                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white text-emerald-800 cursor-pointer"
                                    >
                                      <Minus className="w-4 h-4" />
                                    </button>
                                    <span className="px-2.5 text-sm font-bold font-mono tabular-nums text-emerald-900">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => onUpdateCartQty(prod.id, 1)}
                                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-emerald-700 text-white cursor-pointer"
                                    >
                                      <Plus className="w-4 h-4" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onAddToCart(prod)}
                                    className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                  >
                                    <ShoppingBag className="w-4 h-4" />
                                    <span>{isHi ? 'जोड़ें' : 'Add'}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                            {distanceKm !== null && (
                              <div className="px-4 py-2 bg-emerald-50/75 border-t border-emerald-100 text-xs font-bold text-emerald-900 flex items-center gap-1.5 font-mono tabular-nums">
                                <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                <span>{formatHomeDistanceLabel(distanceKm, lang)}</span>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {renderTokenModal()}
      </div>
    );
  }

  // --- VIEW A: MAIN MARKETPLACE HOME (DIRECTLY CATEGORIES & OPTIONS — ZERO BANNERS / PROMO POSTERS) ---
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-10">

      {/* Back Button when user is viewing Search Results */}
      {searchQuery.trim() && onClearSearch && (
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <button
            type="button"
            onClick={onClearSearch}
            className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>{isHi ? 'वापस / Back (होम बाज़ार)' : 'Back to Home Market'}</span>
          </button>
          <span className="text-xs text-slate-600">
            {isHi ? `खोज परिणाम: "${searchQuery}"` : `Search results: "${searchQuery}"`}
          </span>
        </div>
      )}

      {/* Search Results for Products — Grouped so customers see ALL shopkeepers selling the same item */}
      {searchQuery.trim() && products.length > 0 && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-slate-900">
              {isHi
                ? `"${searchQuery}" से मिलते-जुलते सामान (${products.length})`
                : `Matching Products for "${searchQuery}" (${products.length})`}
            </h2>
            <span className="text-xs font-medium text-emerald-800">
              {t(lang, 'multiSellerBanner')}
            </span>
          </div>

          <div className="space-y-5">
            {searchGroupedProducts.map((group) => (
              <div
                key={group.displayName}
                className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-900">{group.displayName}</h3>
                  <span className="text-xs font-semibold text-emerald-800 font-mono tabular-nums">
                    {group.listings.length} {t(lang, 'soldByShops')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {group.listings.map((prod) => {
                    const qty = getCartQty(prod.id);
                    const sellerShop = shopById.get(prod.shopkeeperId);
                    const sellerPt = sellerShop ? resolveAddressPoint(sellerShop.address) : null;
                    const distKm = sellerPt ? haversineDistanceKm(userPoint, sellerPt) : null;
                    return (
                      <article
                        key={prod.id}
                        className="rounded-xl bg-slate-50/50 border border-slate-200 overflow-hidden flex flex-col"
                      >
                        <div className="aspect-4/3 bg-slate-100 relative overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setSelectedProduct(prod)}
                            className="w-full h-full block cursor-pointer text-left"
                          >
                            <img
                              src={prod.photoData}
                              alt={prod.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleFavoriteProduct(prod.id)}
                            aria-label={
                              favoriteProductIds.includes(prod.id)
                                ? isHi
                                  ? 'पसंद लिस्ट से हटाएँ'
                                  : 'Remove from favorites'
                                : isHi
                                ? 'पसंद लिस्ट में जोड़ें'
                                : 'Add to favorites'
                            }
                            className={`absolute top-2.5 right-2.5 min-h-[38px] min-w-[38px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                              favoriteProductIds.includes(prod.id)
                                ? 'bg-rose-50/95 border-rose-300 text-rose-600'
                                : 'bg-white/95 border-slate-200 text-slate-600 hover:text-rose-600'
                            }`}
                          >
                            <Heart
                              className={`w-4 h-4 ${
                                favoriteProductIds.includes(prod.id) ? 'fill-rose-600 text-rose-600' : ''
                              }`}
                            />
                          </button>
                        </div>
                        <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedProduct(prod)}
                            className="text-left cursor-pointer"
                          >
                            <div className="text-xs font-semibold text-emerald-800">
                              {prod.shopName}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">{prod.unitWeight}</div>
                          </button>
                          <div className="flex items-center justify-between pt-2 border-t border-slate-200/80">
                            <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
                              ₹{prod.price}
                            </span>
                            {qty > 0 ? (
                              <div className="inline-flex items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-50 p-1">
                                <button
                                  type="button"
                                  onClick={() => onUpdateCartQty(prod.id, -1)}
                                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-white text-emerald-800 cursor-pointer"
                                >
                                  <Minus className="w-4 h-4" />
                                </button>
                                <span className="px-2 text-sm font-bold font-mono tabular-nums text-emerald-900">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onUpdateCartQty(prod.id, 1)}
                                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-emerald-700 text-white cursor-pointer"
                                >
                                  <Plus className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onAddToCart(prod)}
                                className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                              >
                                {t(lang, 'addToCart')}
                              </button>
                            )}
                          </div>
                        </div>
                        {distKm !== null && (
                          <div className="px-3.5 py-2 bg-emerald-50/75 border-t border-emerald-100 text-xs font-bold text-emerald-900 flex items-center gap-1.5 font-mono tabular-nums">
                            <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span>{formatHomeDistanceLabel(distKm, lang)}</span>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Home Screen Categories, Shops, Services & Vehicles in Strict 1-to-6 Order */}
      <section id="dukan-categories-section" className="space-y-5">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{t(lang, 'browseCategories')}</h2>
          <p className="text-sm text-slate-600 mt-1">{t(lang, 'browseCategoriesSub')}</p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {orderedHomeCards.map((card) => {
            if (card.kind === 'shop') {
              const { cat } = card;
              const liveShopCount = shops.filter((s) => s.shopProfile?.categoryId === cat.id).length;
              const registeredShopCount = Math.max(
                categoryRegisteredShopCounts[cat.id] ?? 0,
                liveShopCount
              );
              return (
                <button
                  key={`shop_${cat.id}`}
                  type="button"
                  onClick={() => onSelectCategory(cat.id)}
                  className="group rounded-2xl bg-white border border-slate-200 hover:border-emerald-600 overflow-hidden text-left flex flex-col transition-all duration-150 hover:-translate-y-0.5 cursor-pointer"
                >
                  {/* Real, Unobstructed, 100% TEXT-FREE Product Photograph Frame */}
                  <div className="aspect-4/3 w-full overflow-hidden bg-slate-100 border-b border-slate-100">
                    {cat.sampleImage && !failedImgIds[cat.id] ? (
                      <img
                        src={cat.sampleImage}
                        alt={isHi ? cat.nameHi : cat.nameEn}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImgIds((prev) => ({ ...prev, [cat.id]: true }))
                        }
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    ) : (
                      <CategoryArtwork
                        id={cat.id}
                        className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    )}
                  </div>

                  {/* Category Text Strictly BELOW the Picture Frame */}
                  <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-2">
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-emerald-800 transition-colors leading-snug">
                        {isHi ? cat.nameHi : cat.nameEn}
                      </h3>
                      <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-[11px] sm:text-xs font-bold text-emerald-900 font-mono tabular-nums">
                        {isHi
                          ? `इस श्रेणी में रजिस्टर्ड दुकानें: ${registeredShopCount}`
                          : `Registered shops: ${registeredShopCount}`}
                      </div>
                      <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                        {isHi ? cat.sampleDescriptionHi : cat.sampleDescriptionEn}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                      <span>
                        {registeredShopCount > 0
                          ? isHi
                            ? `${registeredShopCount} दुकानें`
                            : `${registeredShopCount} shops`
                          : isHi
                          ? 'सभी दुकानें देखें'
                          : 'Open shops'}
                      </span>
                      <span className="font-semibold text-emerald-700">
                        {t(lang, 'explore')} →
                      </span>
                    </div>
                  </div>
                </button>
              );
            }

            if (card.kind === 'service') {
              const { role } = card;
              const liveCount = providers.filter((p) => p.employeeCategory === role.id).length;
              const registeredCount = Math.max(serviceRegisteredCounts[role.id] ?? 0, liveCount);
              const imgKey = `home_svc_${role.id}`;
              const photoUrl = EMPLOYEE_ROLE_PHOTOS[role.id];
              return (
                <button
                  key={`svc_${role.id}`}
                  type="button"
                  onClick={() => onOpenHomeServiceCategory(role.id)}
                  className="group rounded-2xl bg-white border border-slate-200 hover:border-emerald-600 overflow-hidden text-left flex flex-col transition-all duration-150 hover:-translate-y-0.5 cursor-pointer"
                >
                  <div className="aspect-4/3 w-full overflow-hidden bg-slate-100 border-b border-slate-100">
                    {photoUrl && !failedImgIds[imgKey] ? (
                      <img
                        src={photoUrl}
                        alt={isHi ? role.labelHi : role.labelEn}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImgIds((prev) => ({ ...prev, [imgKey]: true }))
                        }
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    ) : (
                      <CategoryArtwork
                        id={role.id}
                        className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    )}
                  </div>
                  <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-2">
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-emerald-800 transition-colors leading-snug">
                        {isHi ? role.labelHi : role.labelEn}
                      </h3>
                      <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-[11px] sm:text-xs font-bold text-emerald-900 font-mono tabular-nums">
                        {isHi
                          ? `जुड़े सेवा प्रदाता: ${registeredCount}`
                          : `Registered providers: ${registeredCount}`}
                      </div>
                      <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                        {isHi ? role.shortDescHi : role.shortDescEn}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                      <span>
                        {registeredCount > 0
                          ? isHi
                            ? `${registeredCount} जुड़े`
                            : `${registeredCount} joined`
                          : t(lang, 'openInside')}
                      </span>
                      <span className="font-semibold text-emerald-700">
                        {t(lang, 'explore')} →
                      </span>
                    </div>
                  </div>
                </button>
              );
            }

            const { vc } = card;
            const liveCount = providers.filter(vc.countFilter).length;
            const registeredCount = Math.max(
              vehicleGroupRegisteredCounts[vc.groupId] ?? 0,
              liveCount
            );
            return (
              <button
                key={`veh_${vc.id}`}
                type="button"
                onClick={() => onOpenHomeVehicleTarget(vc.groupId, vc.subId)}
                className="group rounded-2xl bg-white border border-slate-200 hover:border-emerald-600 overflow-hidden text-left flex flex-col transition-all duration-150 hover:-translate-y-0.5 cursor-pointer"
              >
                <div className="aspect-4/3 w-full overflow-hidden bg-slate-100 border-b border-slate-100">
                  {!failedImgIds[vc.id] ? (
                    <img
                      src={vc.photo}
                      alt={isHi ? vc.labelHi : vc.labelEn}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImgIds((prev) => ({ ...prev, [vc.id]: true }))
                      }
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  ) : (
                    <CategoryArtwork
                      id={vc.fallbackId}
                      className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  )}
                </div>
                <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-emerald-800 transition-colors leading-snug">
                      {isHi ? vc.labelHi : vc.labelEn}
                    </h3>
                    <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-[11px] sm:text-xs font-bold text-emerald-900 font-mono tabular-nums">
                      {isHi
                        ? `जुड़े वाहन: ${registeredCount}`
                        : `Registered vehicles: ${registeredCount}`}
                    </div>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                      {isHi ? vc.descHi : vc.descEn}
                    </p>
                  </div>
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>
                      {registeredCount > 0
                        ? isHi
                          ? `${registeredCount} जुड़े`
                          : `${registeredCount} joined`
                        : t(lang, 'openInside')}
                    </span>
                    <span className="font-semibold text-emerald-700">
                      {t(lang, 'explore')} →
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {renderTokenModal()}
    </div>
  );
};
