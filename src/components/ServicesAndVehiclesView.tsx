import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Briefcase,
  Calendar,
  Check,
  Clock,
  Map,
  MapPin,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  ShoppingBag,
  Ticket,
  Truck,
  Volume2,
  X,
} from 'lucide-react';
import {
  EMPLOYEE_ROLE_PHOTOS,
  EMPLOYEE_ROLES,
  INDIAN_BIKE_DELIVERY_PHOTO,
  INDIAN_DIVYANG_TRICYCLE_PHOTO,
  INDIAN_RIDER_PILLION_PHOTO,
  RATE_UNIT_LABELS,
  SERVICE_SUB_OPTIONS_MAP,
  VEHICLE_MAIN_GROUPS,
  VEHICLE_SUB_PHOTOS,
  type ServiceSubOptionMeta,
  type VehicleMainGroupId,
  type VehicleSubOptionMeta,
} from '../data/constants';
import { apiRequest } from '../utils/api';
import {
  formatDistanceLabel,
  formatHomeDistanceLabel,
  haversineDistanceKm,
  resolveAddressPoint,
  type GeoPoint,
} from '../utils/geo';
import { FreeOsmMap, type MapMarkerItem } from './FreeOsmMap';
import { CategoryArtwork } from './CategoryArtwork';
import { CircularShopIconCard } from './CircularShopIconCard';
import { ContactActionButtons } from './ContactActionButtons';
import { StarRatingBadge, StarRatingControl } from './StarRating';
import { TokenModal } from './TokenModal';
import { isValidUtr12, normalizeUtrValue, UpiAppSelector } from './UpiAppSelector';
import {
  formatCustomerPhone,
  formatFullCustomerAddress,
  isValidCustomerMobile,
} from '../utils/customerContact';
import { isIndicLanguage, t } from '../utils/i18n';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';
import { useIsNativeOrStandaloneApp } from '../utils/platform';
import { type BookingPopupData } from './BookingTopBannerPopup';
import { isBookingServiceItem } from '../utils/itemActionMode';
import type { CartItem, EmployeeCategory, Language, Product, UserAccount } from '../types';

interface ServicesAndVehiclesViewProps {
  mode: 'services' | 'vehicles';
  lang: Language;
  user: UserAccount | null;
  providers: UserAccount[];
  providerProducts?: Product[];
  cart?: CartItem[];
  onAddToCart?: (product: Product) => void;
  onUpdateCartQty?: (productId: string, delta: number) => void;
  userPoint: GeoPoint;
  initialServiceCat?: EmployeeCategory | null;
  initialVehicleGroup?: VehicleMainGroupId | null;
  initialVehicleSubId?: string | null;
  cameFromHome?: boolean;
  searchQuery?: string;
  searchSubmitNonce?: number;
  onOpenAuth: () => void;
  onRequireAuthForIntent?: (intent: import('../utils/pendingIntent').PendingOrderIntent) => void;
  restoredProviderIntent?: Extract<
    import('../utils/pendingIntent').PendingOrderIntent,
    { type: 'service_booking' | 'token' }
  > | null;
  onConsumeRestoredProviderIntent?: () => void;
  onBookingCreated: (popupData?: BookingPopupData) => void;
  onSpeak: (text: string) => void;
  onBackToHome?: () => void;
  serviceRegisteredCounts?: Record<string, number>;
  serviceSubRegisteredCounts?: Record<string, number>;
  vehicleGroupRegisteredCounts?: Partial<Record<VehicleMainGroupId, number>>;
  vehicleSubRegisteredCounts?: Record<string, number>;
}

const SERVICE_CATS: EmployeeCategory[] = [
  'beauty_parlour',
  'csc_operator',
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

const VEHICLE_CATS: EmployeeCategory[] = [
  'divyang_tricycle_delivery',
  'thela_delivery',
  'cycle_rider',
  'cycle_rickshaw',
  'delivery_partner',
  'vehicle_driver',
];

const DELIVERY_CARGO_KEYWORDS = [
  'पिकअप',
  'छोटा पिकअप',
  'ट्रक',
  'ट्रैक्टर',
  'ट्रॉली',
  'मालवाहक',
  'ढुलाई',
  'pickup',
  'truck',
  'tractor',
  'trolley',
  'cargo',
  'delivery',
  'डिलीवरी',
];

function buildProviderSearchText(p: UserAccount): string {
  const sp = p.serviceProfile;
  return [
    sp?.vehicleType || '',
    sp?.serviceTitle || '',
    sp?.bio || '',
    ...(sp?.subTypes || []),
    p.customCategoryName || '',
  ]
    .join(' ')
    .toLowerCase();
}

function providerBelongsToVehicleGroup(p: UserAccount, groupId: VehicleMainGroupId): boolean {
  const cat = p.employeeCategory;
  if (!cat) return false;
  const text = buildProviderSearchText(p);

  if (groupId === 'delivery_partner') {
    if (
      cat === 'delivery_partner' ||
      cat === 'divyang_tricycle_delivery' ||
      cat === 'thela_delivery'
    ) {
      return true;
    }
    if (cat === 'vehicle_driver' && DELIVERY_CARGO_KEYWORDS.some((kw) => text.includes(kw.toLowerCase()))) {
      return true;
    }
    return false;
  }

  // 'rider'
  if (cat === 'cycle_rider' || cat === 'cycle_rickshaw') return true;
  if (cat === 'vehicle_driver') {
    // Keep pure cargo trucks/pickups/tractors under delivery_partner unless they also list a rider vehicle
    const isPureCargo =
      (text.includes('ट्रक') ||
        text.includes('truck') ||
        text.includes('पिकअप') ||
        text.includes('pickup') ||
        text.includes('ट्रैक्टर') ||
        text.includes('tractor')) &&
      !(
        text.includes('बाइक') ||
        text.includes('स्कूटी') ||
        text.includes('ऑटो') ||
        text.includes('कार') ||
        text.includes('जीप') ||
        text.includes('jeep') ||
        text.includes('सवारी जीप') ||
        text.includes('टैक्सी') ||
        text.includes('taxi') ||
        text.includes('बस') ||
        text.includes('bus') ||
        text.includes('बोलेरो') ||
        text.includes('टोटो') ||
        text.includes('toto') ||
        text.includes('बैटरी') ||
        text.includes('battery')
      );
    return !isPureCargo;
  }
  return false;
}

function providerMatchesVehicleSub(p: UserAccount, sub: VehicleSubOptionMeta): boolean {
  if (!providerBelongsToVehicleGroup(p, sub.groupId)) return false;
  const cat = p.employeeCategory;
  if (sub.id === 'rider_cycle') return cat === 'cycle_rider';
  if (sub.id === 'rider_cycle_rickshaw') {
    if (cat === 'cycle_rickshaw') return true;
    const tText = buildProviderSearchText(p);
    return tText.includes('साइकिल रिक्शा') || tText.includes('cycle rickshaw');
  }
  if (sub.id === 'delivery_divyang_tricycle') return cat === 'divyang_tricycle_delivery';
  if (sub.id === 'delivery_thela') return cat === 'thela_delivery';

  const text = buildProviderSearchText(p);
  if (sub.id === 'delivery_cycle') {
    return (
      cat === 'delivery_partner' &&
      (text.includes('साइकिल') || text.includes('cycle')) &&
      !(text.includes('ट्राइसाइकिल') || text.includes('tricycle') || text.includes('दिव्यांग'))
    );
  }
  if (sub.excludeKeywords && sub.excludeKeywords.some((kw) => text.includes(kw.toLowerCase()))) {
    return false;
  }
  return sub.matchKeywords.some((kw) => text.includes(kw.toLowerCase()));
}

function providerMatchesServiceSub(p: UserAccount, sub: ServiceSubOptionMeta): boolean {
  if (p.employeeCategory !== sub.parentCategory) return false;
  const sp = p.serviceProfile;
  const text = [
    sp?.serviceTitle || '',
    sp?.bio || '',
    ...(sp?.subTypes || []),
    ...(sp?.classes || []),
    ...(sp?.subjects || []),
    p.customCategoryName || '',
  ]
    .join(' ')
    .toLowerCase();
  return sub.matchKeywords.some((kw) => text.includes(kw.toLowerCase()));
}

/**
 * Picks the clearest 100% Indian real work photograph for a registered employee
 * matching their exact Rider, Delivery, Mechanic, or Tuition sub-option.
 */
function resolveProviderWorkPhoto(prov: UserAccount): string {
  const cat = prov.employeeCategory;
  const text = buildProviderSearchText(prov);

  if (cat && SERVICE_SUB_OPTIONS_MAP[cat]) {
    const matchedSub = SERVICE_SUB_OPTIONS_MAP[cat]!.find((sub) => providerMatchesServiceSub(prov, sub));
    if (matchedSub) return matchedSub.photo;
  }

  if (cat === 'divyang_tricycle_delivery') return VEHICLE_SUB_PHOTOS.delivery_divyang_tricycle;
  if (cat === 'thela_delivery') return VEHICLE_SUB_PHOTOS.delivery_thela;
  if (cat === 'cycle_rider') return VEHICLE_SUB_PHOTOS.rider_cycle;
  if (cat === 'cycle_rickshaw') return VEHICLE_SUB_PHOTOS.rider_cycle_rickshaw;

  if (cat === 'delivery_partner') {
    if (text.includes('सवारी जीप') || text.includes('sawari jeep') || text.includes('passenger jeep')) {
      return VEHICLE_SUB_PHOTOS.delivery_sawari_jeep;
    }
    if (text.includes('साइकिल') || text.includes('cycle')) {
      return VEHICLE_SUB_PHOTOS.delivery_cycle;
    }
    if (text.includes('ट्रैक्टर') || text.includes('tractor') || text.includes('ट्रॉली') || text.includes('trolley')) {
      return VEHICLE_SUB_PHOTOS.delivery_tractor;
    }
    if (text.includes('छोटा पिकअप') || text.includes('chhota pickup') || text.includes('छोटा हाथी')) {
      return VEHICLE_SUB_PHOTOS.delivery_chhota_pickup;
    }
    if (text.includes('ट्रक') || text.includes('truck')) return VEHICLE_SUB_PHOTOS.delivery_truck;
    if (text.includes('पिकअप') || text.includes('pickup')) return VEHICLE_SUB_PHOTOS.delivery_pickup;
    if (text.includes('स्कूटी') || text.includes('scooty') || text.includes('scooter')) {
      return VEHICLE_SUB_PHOTOS.delivery_scooty;
    }
    return INDIAN_BIKE_DELIVERY_PHOTO;
  }

  if (cat === 'vehicle_driver') {
    if (text.includes('साइकिल रिक्शा') || text.includes('cycle rickshaw')) {
      return VEHICLE_SUB_PHOTOS.rider_cycle_rickshaw;
    }
    if (text.includes('सवारी जीप') || text.includes('sawari jeep') || text.includes('passenger jeep')) {
      return VEHICLE_SUB_PHOTOS.rider_sawari_jeep;
    }
    if (text.includes('जीप') || text.includes('jeep')) {
      return VEHICLE_SUB_PHOTOS.rider_jeep;
    }
    if (text.includes('बस') || text.includes('bus')) {
      return VEHICLE_SUB_PHOTOS.rider_bus;
    }
    if (text.includes('ट्रैक्टर') || text.includes('tractor') || text.includes('ट्रॉली') || text.includes('trolley')) {
      return VEHICLE_SUB_PHOTOS.delivery_tractor;
    }
    if (text.includes('छोटा पिकअप') || text.includes('chhota pickup')) {
      return VEHICLE_SUB_PHOTOS.delivery_chhota_pickup;
    }
    if (text.includes('ट्रक') || text.includes('truck')) return VEHICLE_SUB_PHOTOS.delivery_truck;
    if (text.includes('पिकअप') || text.includes('pickup')) return VEHICLE_SUB_PHOTOS.delivery_pickup;
    if (text.includes('टोटो') || text.includes('toto') || text.includes('बैटरी') || text.includes('battery') || text.includes('ई-रिक्शा')) {
      return VEHICLE_SUB_PHOTOS.rider_toto;
    }
    if (text.includes('टैक्सी') || text.includes('taxi') || text.includes('cab')) {
      return VEHICLE_SUB_PHOTOS.rider_taxi;
    }
    if (text.includes('बोलेरो') || text.includes('bolero')) return VEHICLE_SUB_PHOTOS.rider_bolero;
    if (text.includes('कार') || text.includes('car') || text.includes('sedan')) {
      return VEHICLE_SUB_PHOTOS.rider_car;
    }
    if (text.includes('स्कूटी') || text.includes('scooty') || text.includes('scooter')) {
      return VEHICLE_SUB_PHOTOS.rider_scooty;
    }
    if (text.includes('बाइक') || text.includes('bike') || text.includes('motorcycle')) {
      return INDIAN_RIDER_PILLION_PHOTO;
    }
    return VEHICLE_SUB_PHOTOS.rider_auto;
  }

  if (cat && EMPLOYEE_ROLE_PHOTOS[cat]) return EMPLOYEE_ROLE_PHOTOS[cat];
  return EMPLOYEE_ROLE_PHOTOS.other_provider;
}

export const ServicesAndVehiclesView: React.FC<ServicesAndVehiclesViewProps> = ({
  mode,
  lang,
  user,
  providers,
  providerProducts = [],
  cart = [],
  onAddToCart,
  onUpdateCartQty,
  userPoint,
  initialServiceCat = null,
  initialVehicleGroup = null,
  initialVehicleSubId = null,
  cameFromHome = false,
  searchQuery = '',
  searchSubmitNonce = 0,
  onOpenAuth,
  onRequireAuthForIntent,
  restoredProviderIntent = null,
  onConsumeRestoredProviderIntent,
  onBookingCreated,
  onSpeak,
  onBackToHome,
  serviceRegisteredCounts = {},
  serviceSubRegisteredCounts = {},
  vehicleGroupRegisteredCounts = {},
  vehicleSubRegisteredCounts = {},
}) => {
  const isHi = isIndicLanguage(lang);
  const isBho = lang === 'bho';
  const isNativeApp = useIsNativeOrStandaloneApp();
  const allowedCats = mode === 'services' ? SERVICE_CATS : VEHICLE_CATS;

  const [openedServiceCat, setOpenedServiceCat] = useState<EmployeeCategory | null>(
    mode === 'services' ? initialServiceCat : null
  );
  const [openedVehicleGroup, setOpenedVehicleGroup] = useState<VehicleMainGroupId | null>(
    mode === 'vehicles' ? initialVehicleGroup : null
  );
  const [openedVehicleSubId, setOpenedVehicleSubId] = useState<string | null>(
    mode === 'vehicles' ? initialVehicleSubId : null
  );
  const [openedServiceSubId, setOpenedServiceSubId] = useState<string | null>(null);
  const [selectedSubOption, setSelectedSubOption] = useState<string | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<UserAccount | null>(null);
  const [selectedProviderProduct, setSelectedProviderProduct] = useState<Product | null>(null);
  const [showModeLiveView, setShowModeLiveView] = useState(false);
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});
  const [showMap, setShowMap] = useState(false);

  const [bookingProvider, setBookingProvider] = useState<UserAccount | null>(null);
  const [serviceSummary, setServiceSummary] = useState('');
  const [bookingQuotedFee, setBookingQuotedFee] = useState<number | null>(null);
  const [scheduledDate, setScheduledDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'upi_on_delivery'>('cod');
  const [bookingUtr, setBookingUtr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [bookingDone, setBookingDone] = useState<string | null>(null);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [tokenModalTarget, setTokenModalTarget] = useState<{
    provider: UserAccount;
    kind: 'salon' | 'csc';
  } | null>(null);

  const getProviderTokenKind = (prov: UserAccount): 'salon' | 'csc' | null => {
    if (
      prov.employeeCategory === 'boys_salon' ||
      prov.employeeCategory === 'beauty_parlour' ||
      prov.shopProfile?.categoryId === 'all_beauty_parlour_shop'
    ) {
      return 'salon';
    }
    if (
      prov.employeeCategory === 'csc_operator' ||
      prov.shopProfile?.categoryId === 'all_csc_center_shop'
    ) {
      return 'csc';
    }
    return null;
  };

  useEffect(() => {
    setOpenedServiceCat(mode === 'services' ? initialServiceCat : null);
    setOpenedServiceSubId(null);
    setOpenedVehicleGroup(mode === 'vehicles' ? initialVehicleGroup : null);
    setOpenedVehicleSubId(mode === 'vehicles' ? initialVehicleSubId : null);
    setSelectedSubOption(null);
    setSelectedProvider(null);
    setSelectedProviderProduct(null);
    setShowModeLiveView(false);
    setShowMap(false);
  }, [mode, initialServiceCat, initialVehicleGroup, initialVehicleSubId]);

  useEffect(() => {
    if (!searchSubmitNonce) return;
    setOpenedServiceCat(null);
    setOpenedServiceSubId(null);
    setOpenedVehicleGroup(null);
    setOpenedVehicleSubId(null);
    setSelectedSubOption(null);
    setSelectedProvider(null);
    setSelectedProviderProduct(null);
    setShowModeLiveView(false);
    setShowMap(false);
  }, [searchSubmitNonce]);

  useBackHandler(Boolean(bookingProvider), () => setBookingProvider(null), BACK_PRIORITY.MODAL + 5);
  useBackHandler(Boolean(tokenModalTarget), () => setTokenModalTarget(null), BACK_PRIORITY.MODAL);
  useBackHandler(
    Boolean(selectedProviderProduct),
    () => setSelectedProviderProduct(null),
    BACK_PRIORITY.DETAIL + 2
  );
  useBackHandler(
    Boolean(selectedProvider),
    () => {
      setSelectedProviderProduct(null);
      setSelectedProvider(null);
    },
    BACK_PRIORITY.DETAIL
  );
  useBackHandler(showMap, () => setShowMap(false), BACK_PRIORITY.DETAIL - 5);
  useBackHandler(
    Boolean(openedVehicleSubId),
    () => setOpenedVehicleSubId(null),
    BACK_PRIORITY.SUBCATEGORY
  );
  useBackHandler(
    Boolean(openedServiceSubId),
    () => setOpenedServiceSubId(null),
    BACK_PRIORITY.SUBCATEGORY
  );
  useBackHandler(
    Boolean(openedVehicleGroup),
    () => {
      if (cameFromHome && onBackToHome) {
        onBackToHome();
      } else {
        setOpenedVehicleGroup(null);
      }
    },
    BACK_PRIORITY.CATEGORY
  );
  useBackHandler(
    Boolean(openedServiceCat),
    () => {
      if (cameFromHome && onBackToHome) {
        onBackToHome();
      } else {
        setOpenedServiceCat(null);
      }
    },
    BACK_PRIORITY.CATEGORY
  );
  useBackHandler(
    showModeLiveView,
    () => setShowModeLiveView(false),
    BACK_PRIORITY.CATEGORY
  );

  const sortByDistance = (list: UserAccount[]) =>
    [...list].sort((a, b) => {
      const ptA = resolveAddressPoint(a.address);
      const ptB = resolveAddressPoint(b.address);
      const dA = ptA ? haversineDistanceKm(userPoint, ptA) : 9999;
      const dB = ptB ? haversineDistanceKm(userPoint, ptB) : 9999;
      return dA - dB;
    });

  const modeProviders = useMemo(() => {
    const filtered = providers.filter(
      (p) =>
        p.status !== 'blocked' &&
        p.status !== 'suspended' &&
        p.employeeCategory &&
        allowedCats.includes(p.employeeCategory)
    );
    return sortByDistance(filtered);
  }, [providers, allowedCats, userPoint]);

  // Ordered live-only directory for Services or Vehicles (strictly joined/live items, zero empty categories)
  const modeLiveDirectory = useMemo(() => {
    type LiveItem = {
      provider: UserAccount;
      serialNumber: number;
      fallbackPhoto?: string;
    };
    type LiveSection = {
      key: string;
      sectionOrder: number;
      titleHi: string;
      titleEn: string;
      items: LiveItem[];
    };

    const seenIds = new Set<string>();
    const sections: LiveSection[] = [];
    const previewAccounts: { provider: UserAccount; fallbackPhoto?: string }[] = [];
    let serialCounter = 0;

    const pushSection = (
      key: string,
      titleHi: string,
      titleEn: string,
      matched: UserAccount[],
      fallbackPhoto?: string
    ) => {
      const uniqueMatched = matched.filter((p) => {
        if (seenIds.has(p.id)) return false;
        seenIds.add(p.id);
        return true;
      });
      if (uniqueMatched.length === 0) return;

      const items: LiveItem[] = uniqueMatched.map((provider) => {
        serialCounter += 1;
        const resolvedPhoto = fallbackPhoto || resolveProviderWorkPhoto(provider);
        if (previewAccounts.length < 4) {
          previewAccounts.push({ provider, fallbackPhoto: resolvedPhoto });
        }
        return { provider, serialNumber: serialCounter, fallbackPhoto: resolvedPhoto };
      });

      sections.push({
        key,
        sectionOrder: sections.length + 1,
        titleHi,
        titleEn,
        items,
      });
    };

    if (mode === 'services') {
      for (const catId of SERVICE_CATS) {
        const meta = EMPLOYEE_ROLES.find((r) => r.id === catId);
        if (!meta) continue;
        const matched = modeProviders.filter((p) => p.employeeCategory === catId);
        pushSection(
          `svc_live_${catId}`,
          meta.labelHi,
          meta.labelEn,
          matched,
          EMPLOYEE_ROLE_PHOTOS[catId]
        );
      }
    } else {
      for (const group of VEHICLE_MAIN_GROUPS) {
        for (const sub of group.vehicles) {
          const matched = modeProviders.filter((p) => providerMatchesVehicleSub(p, sub));
          pushSection(
            `veh_live_${sub.id}`,
            `${group.labelHi} — ${sub.labelHi}`,
            `${group.labelEn} — ${sub.labelEn}`,
            matched,
            sub.photo
          );
        }
        const remainingInGroup = modeProviders.filter(
          (p) => !seenIds.has(p.id) && providerBelongsToVehicleGroup(p, group.id)
        );
        if (remainingInGroup.length > 0) {
          pushSection(
            `veh_live_group_${group.id}`,
            group.labelHi,
            group.labelEn,
            remainingInGroup,
            group.photo
          );
        }
      }
    }

    const remaining = modeProviders.filter((p) => !seenIds.has(p.id));
    if (remaining.length > 0) {
      pushSection(
        `mode_live_other_${mode}`,
        mode === 'services' ? 'अन्य जुड़ी सेवाएं' : 'अन्य जुड़े वाहन',
        mode === 'services' ? 'Other Live Services' : 'Other Live Vehicles',
        remaining
      );
    }

    return {
      sections,
      totalLiveCount: serialCounter,
      previewAccounts,
    };
  }, [mode, modeProviders]);

  const matchesTextFilter = (p: UserAccount, needle: string) => {
    const lower = needle.toLowerCase();
    const sp = p.serviceProfile;
    const roleMeta = EMPLOYEE_ROLES.find((r) => r.id === p.employeeCategory);
    const haystack = [
      sp?.serviceTitle || '',
      sp?.bio || '',
      roleMeta?.labelHi || '',
      roleMeta?.labelEn || '',
      ...(sp?.subTypes || []),
      ...(sp?.subjects || []),
      ...(sp?.cscServices?.map((c) => c.name) || []),
      p.customCategoryName || '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(lower);
  };

  const openedServiceVisualSubs = useMemo(() => {
    if (!openedServiceCat) return null;
    return SERVICE_SUB_OPTIONS_MAP[openedServiceCat] || null;
  }, [openedServiceCat]);

  const openedServiceSubMeta = useMemo(() => {
    if (!openedServiceVisualSubs || !openedServiceSubId) return null;
    return openedServiceVisualSubs.find((s) => s.id === openedServiceSubId) || null;
  }, [openedServiceVisualSubs, openedServiceSubId]);

  const openedServiceProviders = useMemo(() => {
    if (!openedServiceCat) return [];
    const inCat = modeProviders.filter((p) => p.employeeCategory === openedServiceCat);
    if (openedServiceSubMeta) {
      return inCat.filter((p) => providerMatchesServiceSub(p, openedServiceSubMeta));
    }
    if (!selectedSubOption) return inCat;
    return inCat.filter((p) => matchesTextFilter(p, selectedSubOption));
  }, [modeProviders, openedServiceCat, openedServiceSubMeta, selectedSubOption]);

  const openedVehicleGroupMeta = useMemo(() => {
    if (!openedVehicleGroup) return null;
    return VEHICLE_MAIN_GROUPS.find((g) => g.id === openedVehicleGroup) || null;
  }, [openedVehicleGroup]);

  const openedVehicleSubMeta = useMemo(() => {
    if (!openedVehicleGroupMeta || !openedVehicleSubId) return null;
    return openedVehicleGroupMeta.vehicles.find((v) => v.id === openedVehicleSubId) || null;
  }, [openedVehicleGroupMeta, openedVehicleSubId]);

  const openedVehicleGroupAllProviders = useMemo(() => {
    if (!openedVehicleGroup) return [];
    return modeProviders.filter((p) => providerBelongsToVehicleGroup(p, openedVehicleGroup));
  }, [modeProviders, openedVehicleGroup]);

  const openedVehicleSubProviders = useMemo(() => {
    if (!openedVehicleSubMeta) return [];
    return modeProviders.filter((p) => providerMatchesVehicleSub(p, openedVehicleSubMeta));
  }, [modeProviders, openedVehicleSubMeta]);

  const activeMapProviders = openedVehicleSubMeta
    ? openedVehicleSubProviders
    : openedVehicleGroup
    ? openedVehicleGroupAllProviders
    : openedServiceCat
    ? openedServiceProviders
    : modeProviders;

  const filteredServiceCatIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SERVICE_CATS;
    return SERVICE_CATS.filter((catId) => {
      const meta = EMPLOYEE_ROLES.find((r) => r.id === catId);
      if (!meta) return false;
      return (
        meta.labelHi.toLowerCase().includes(q) ||
        meta.labelEn.toLowerCase().includes(q) ||
        meta.shortDescHi.toLowerCase().includes(q) ||
        meta.shortDescEn.toLowerCase().includes(q) ||
        meta.subOptionsHi.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [searchQuery]);

  const filteredVehicleGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return VEHICLE_MAIN_GROUPS;
    return VEHICLE_MAIN_GROUPS.filter(
      (g) =>
        g.labelHi.toLowerCase().includes(q) ||
        g.labelEn.toLowerCase().includes(q) ||
        g.shortDescHi.toLowerCase().includes(q) ||
        g.shortDescEn.toLowerCase().includes(q) ||
        g.vehicles.some(
          (v) => v.labelHi.toLowerCase().includes(q) || v.labelEn.toLowerCase().includes(q)
        )
    );
  }, [searchQuery]);

  const matchedSearchModeProviders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return modeProviders.filter((p) => {
      const roleMeta = p.employeeCategory
        ? EMPLOYEE_ROLES.find((r) => r.id === p.employeeCategory)
        : undefined;
      const hay = [
        p.name,
        p.serviceProfile?.serviceTitle || '',
        p.shopProfile?.shopName || '',
        p.serviceProfile?.bio || '',
        p.serviceProfile?.vehicleType || '',
        ...(p.serviceProfile?.subTypes || []),
        ...(p.serviceProfile?.subjects || []),
        p.customCategoryName || '',
        roleMeta?.labelHi || '',
        roleMeta?.labelEn || '',
        p.address.village,
        p.address.city,
        p.address.district,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [searchQuery, modeProviders]);

  const providerMapMarkers = useMemo<MapMarkerItem[]>(() => {
    return activeMapProviders
      .map((p) => {
        const pt = resolveAddressPoint(p.address);
        if (!pt) return null;
        const km = haversineDistanceKm(userPoint, pt);
        return {
          id: p.id,
          label: p.serviceProfile?.serviceTitle || p.name,
          sublabel: `${p.address.village} · ${formatDistanceLabel(km, lang)}`,
          lat: pt.lat,
          lng: pt.lng,
        };
      })
      .filter(Boolean) as MapMarkerItem[];
  }, [activeMapProviders, userPoint, lang]);

  const getCategoryCardLabel = (catId: EmployeeCategory, fallbackHi: string, fallbackEn: string) => {
    if (catId === 'divyang_tricycle_delivery') return t(lang, 'divyangTricycleTitle');
    if (catId === 'cycle_rider') return t(lang, 'cycleRiderTitle');
    if (catId === 'delivery_partner') return t(lang, 'deliveryPartnerTitle');
    if (catId === 'vehicle_driver') return t(lang, 'vehicleDriverTitle');
    if (catId === 'beauty_parlour') return t(lang, 'allBeautyParlourTitle');
    if (catId === 'csc_operator') return t(lang, 'allCscCenterTitle');
    if (catId === 'boys_salon') return t(lang, 'boysSalonTitle');
    if (catId === 'goat_herder') return t(lang, 'goatHerderTitle');
    if (catId === 'cow_herder') return t(lang, 'cowHerderTitle');
    if (catId === 'lawyer') return t(lang, 'lawyerTitle');
    return isHi ? fallbackHi : fallbackEn;
  };

  const getVehicleGroupLabel = (groupId: VehicleMainGroupId) => {
    if (groupId === 'delivery_partner') return t(lang, 'deliveryPartnerTitle');
    return t(lang, 'riderTitle');
  };

  const getVehicleSubLabel = (sub: VehicleSubOptionMeta) => {
    if (isBho) return sub.labelBho;
    return isHi ? sub.labelHi : sub.labelEn;
  };

  const renderPhoto = (
    photoKey: string,
    photoUrl: string | undefined,
    fallbackArtworkId: EmployeeCategory,
    alt: string,
    imgClassName: string
  ) => {
    if (!photoUrl || failedPhotos[photoKey]) {
      return <CategoryArtwork id={fallbackArtworkId} className={imgClassName} />;
    }
    return (
      <img
        src={photoUrl}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailedPhotos((prev) => ({ ...prev, [photoKey]: true }))}
        className={imgClassName}
      />
    );
  };

  const renderRolePhoto = (catId: EmployeeCategory, alt: string, imgClassName: string) =>
    renderPhoto(`role_${catId}`, EMPLOYEE_ROLE_PHOTOS[catId], catId, alt, imgClassName);

  const openServiceCategory = (catId: EmployeeCategory) => {
    setOpenedServiceCat(catId);
    setOpenedServiceSubId(null);
    setSelectedSubOption(null);
    setSelectedProvider(null);
    setShowMap(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openVehicleGroup = (groupId: VehicleMainGroupId) => {
    setOpenedVehicleGroup(groupId);
    setOpenedVehicleSubId(null);
    setSelectedSubOption(null);
    setSelectedProvider(null);
    setShowMap(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openVehicleSub = (subId: string) => {
    setOpenedVehicleSubId(subId);
    setSelectedProvider(null);
    setShowMap(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openProviderDetail = (prov: UserAccount) => {
    if (!showModeLiveView) {
      if (prov.employeeCategory && VEHICLE_CATS.includes(prov.employeeCategory)) {
        if (!openedVehicleGroup) {
          setOpenedVehicleGroup(
            providerBelongsToVehicleGroup(prov, 'delivery_partner') ? 'delivery_partner' : 'rider'
          );
        }
      } else if (prov.employeeCategory && SERVICE_CATS.includes(prov.employeeCategory)) {
        setOpenedServiceCat(prov.employeeCategory);
      }
    }
    setSelectedProviderProduct(null);
    setSelectedProvider(prov);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openBookModal = (
    provider: UserAccount,
    defaultSubOption?: string | null,
    overrideFee?: number | null
  ) => {
    if (!user) {
      if (onRequireAuthForIntent) {
        onRequireAuthForIntent({
          type: 'service_booking',
          mode,
          providerId: provider.id,
          defaultSubOption,
          overrideFee,
          createdAt: Date.now(),
        });
      } else {
        onOpenAuth();
      }
      return;
    }
    setBookingProvider(provider);
    setServiceSummary(
      defaultSubOption
        ? `${provider.serviceProfile?.serviceTitle || provider.name} — ${defaultSubOption}`
        : provider.serviceProfile?.serviceTitle || provider.name
    );
    setBookingQuotedFee(
      typeof overrideFee === 'number'
        ? overrideFee
        : provider.serviceProfile?.rateAmount ?? 100
    );
    setNotes('');
    setBookingUtr('');
    setBookingDone(null);
    setBookingError(null);
  };

  useEffect(() => {
    if (!user || !restoredProviderIntent || restoredProviderIntent.mode !== mode) return;
    const provider = providers.find((p) => p.id === restoredProviderIntent.providerId);
    if (!provider) return;
    setSelectedProvider(provider);
    if (restoredProviderIntent.type === 'service_booking') {
      const subOpt = restoredProviderIntent.defaultSubOption;
      setBookingProvider(provider);
      setServiceSummary(
        subOpt
          ? `${provider.serviceProfile?.serviceTitle || provider.name} — ${subOpt}`
          : provider.serviceProfile?.serviceTitle || provider.name
      );
      setBookingQuotedFee(
        typeof restoredProviderIntent.overrideFee === 'number'
          ? restoredProviderIntent.overrideFee
          : provider.serviceProfile?.rateAmount ?? 100
      );
      setNotes('');
      setBookingUtr('');
      setBookingDone(null);
      setBookingError(null);
    } else if (restoredProviderIntent.type === 'token') {
      setTokenModalTarget({ provider, kind: restoredProviderIntent.kind });
    }
    onConsumeRestoredProviderIntent?.();
  }, [user, restoredProviderIntent, mode, providers, onConsumeRestoredProviderIntent]);

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingProvider) return;
    setBookingError(null);

    if (!isValidCustomerMobile(user?.mobile)) {
      setBookingError(
        isBho
          ? 'बुकिंग खातिर आपके खाता में 10 अंक के मान्य मोबाइल नंबर दर्ज होखल जरूरी बा। बिना मोबाइल नंबर वाला खाता से बुकिंग नइखे हो सकत।'
          : isHi
          ? 'बुकिंग करने के लिए आपके खाते में 10 अंकों का मान्य मोबाइल नंबर दर्ज होना अनिवार्य है। बिना मोबाइल नंबर वाले खाते से बुकिंग नहीं हो सकती।'
          : 'Your account must have a valid 10-digit mobile number to make a booking. Cannot proceed without a mobile number.'
      );
      return;
    }

    const cleanBookingUtr = normalizeUtrValue(bookingUtr);
    if (paymentMethod === 'upi_on_delivery' && !isValidUtr12(cleanBookingUtr)) {
      setBookingError(
        isHi
          ? 'कृपया भुगतान के बाद कम से कम 12 अंकों/अक्षरों का मान्य UTR नंबर दर्ज करें।'
          : 'Please enter a valid UTR number (at least 12 characters/digits) after payment.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const combinedNotes =
        paymentMethod === 'upi_on_delivery' && cleanBookingUtr
          ? [notes.trim(), `UTR: ${cleanBookingUtr}`].filter(Boolean).join(' | ')
          : notes;
      const res = await apiRequest<{
        booking: { bookingNo: string; quotedFee?: number; createdAt?: string };
      }>('/api/bookings', {
        method: 'POST',
        body: {
          providerId: bookingProvider.id,
          serviceSummary,
          scheduledDate,
          notes: combinedNotes,
          paymentMethod,
          quotedFee: bookingQuotedFee ?? undefined,
        },
      });
      const provPhone = formatCustomerPhone(bookingProvider, isHi);
      const popupPayload: BookingPopupData = {
        bookingNo: res.booking.bookingNo,
        providerName: bookingProvider.name,
        shopOrServiceName:
          bookingProvider.serviceProfile?.serviceTitle ||
          bookingProvider.shopProfile?.shopName ||
          bookingProvider.name,
        serviceSummary,
        scheduledDate,
        quotedFee:
          res.booking.quotedFee ??
          bookingQuotedFee ??
          bookingProvider.serviceProfile?.rateAmount ??
          100,
        paymentMethod,
        notes: combinedNotes,
        providerMobile:
          bookingProvider.contactEnabled !== false && provPhone.hasPhone
            ? provPhone.display
            : undefined,
        providerWhatsapp:
          bookingProvider.contactEnabled !== false && provPhone.hasWhatsapp
            ? provPhone.whatsappDisplay
            : undefined,
        providerAddress: formatFullCustomerAddress(bookingProvider.address, isHi),
        createdAt: res.booking.createdAt,
      };
      setBookingDone(
        isBho
          ? `बुकिंग हो गइल! बुकिंग नंबर: ${res.booking.bookingNo} — "ऑर्डर" में स्थिति देखीं।`
          : isHi
          ? `बुकिंग सफल! बुकिंग नंबर: ${res.booking.bookingNo} — आप "ऑर्डर" टैब में स्थिति देख सकते हैं।`
          : `Booking confirmed! Ref: ${res.booking.bookingNo} — Track status in Orders tab.`
      );
      setBookingProvider(null);
      onBookingCreated(popupPayload);
    } catch (err: any) {
      setBookingError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const renderProviderCard = (prov: UserAccount, serialNumber?: number) => {
    const workPhoto = resolveProviderWorkPhoto(prov);
    return (
      <CircularShopIconCard
        key={prov.id}
        shop={prov}
        lang={lang}
        serialNumber={serialNumber}
        fallbackPhoto={workPhoto}
        onSelect={openProviderDetail}
      />
    );
  };

  const renderBookingModal = () => {
    const tokenOverlay = (
      <>
        {tokenModalTarget ? (
          <TokenModal
            lang={lang}
            target={tokenModalTarget.provider}
            kind={tokenModalTarget.kind}
            onClose={() => setTokenModalTarget(null)}
            onTokenIssued={() => {
              onBookingCreated();
            }}
          />
        ) : null}
      </>
    );

    if (!bookingProvider) return tokenOverlay;
    const effectiveBookingFee =
      bookingQuotedFee ?? bookingProvider.serviceProfile?.rateAmount ?? 100;
    return (
      <>
      {tokenOverlay}
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
        <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xl">
          <div className="sticky top-0 z-10 -mx-5 sm:-mx-6 -mt-5 sm:-mt-6 px-5 sm:px-6 py-3 bg-white border-b border-slate-100 flex items-center justify-between gap-2 rounded-t-2xl">
            <button
              type="button"
              onClick={() => setBookingProvider(null)}
              className="min-h-[38px] px-3 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-xs sm:text-sm font-bold text-emerald-900 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{isHi ? 'वापस जाएं' : 'Go Back'}</span>
            </button>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {isHi ? 'सेवा / वाहन बुकिंग' : 'Book Service / Vehicle'}
            </h3>
            <button
              type="button"
              onClick={() => setBookingProvider(null)}
              aria-label={isHi ? 'बंद करें' : 'Close'}
              className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {bookingDone ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-2.5">
                <Check className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <span>{bookingDone}</span>
              </div>
              <button
                type="button"
                onClick={() => setBookingProvider(null)}
                className="w-full min-h-[44px] rounded-xl bg-emerald-700 text-white font-semibold text-sm cursor-pointer"
              >
                {isHi ? 'ठीक है' : 'Done'}
              </button>
            </div>
          ) : (
            <form onSubmit={handleConfirmBooking} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-slate-900">
                    {bookingProvider.serviceProfile?.serviceTitle || bookingProvider.name}
                  </div>
                  <div className="font-mono font-bold text-emerald-800">
                    ₹{effectiveBookingFee}
                  </div>
                </div>
                <div className="text-xs font-medium text-slate-700">
                  {isHi ? `सेवा प्रदाता: ${bookingProvider.name}` : `Provider: ${bookingProvider.name}`}
                </div>
                <div className="flex items-start gap-1.5 text-xs text-slate-600">
                  <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{formatFullCustomerAddress(bookingProvider.address, isHi)}</span>
                </div>
                {bookingProvider.contactEnabled !== false && (() => {
                  const provPhone = formatCustomerPhone(bookingProvider, isHi);
                  if (!provPhone.hasPhone) return null;
                  return (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums font-semibold pt-0.5">
                      <span className="inline-flex items-center gap-1 text-slate-900">
                        <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>{isHi ? 'मोबाइल:' : 'Mobile:'} {provPhone.display}</span>
                      </span>
                      {provPhone.hasWhatsapp && (
                        <span className="inline-flex items-center gap-1 text-emerald-800">
                          <MessageCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span>WhatsApp: {provPhone.whatsappDisplay}</span>
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isBho ? 'काम / सेवा के विवरण *' : isHi ? 'काम / सेवा का विवरण *' : 'Service / Trip Details *'}
                </label>
                <input
                  type="text"
                  required
                  value={serviceSummary}
                  onChange={(e) => setServiceSummary(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isBho ? 'तारीख चुनीं *' : isHi ? 'तारीख चुनें *' : 'Preferred Date *'}
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="date"
                    required
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isBho ? 'भुगतान के तरीका' : isHi ? 'भुगतान का तरीका' : 'Payment Mode'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('cod');
                      setBookingError(null);
                    }}
                    className={`min-h-[42px] rounded-xl border text-xs font-semibold cursor-pointer ${
                      paymentMethod === 'cod'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {isHi ? 'काम पर नकद (Cash)' : 'Cash on Service'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('upi_on_delivery');
                      setBookingError(null);
                    }}
                    className={`min-h-[42px] px-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                      paymentMethod === 'upi_on_delivery'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {isHi ? 'ऑनलाइन (QR + 12-अंक UTR)' : 'Online (QR + 12-Digit UTR)'}
                  </button>
                </div>

                {paymentMethod === 'upi_on_delivery' && (
                  <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-emerald-200 space-y-3">
                    <UpiAppSelector
                      lang={lang}
                      amount={effectiveBookingFee}
                      payeeName={bookingProvider.name}
                      payeeUpiId={bookingProvider.serviceProfile?.publicUpiId}
                      payeeQrImage={bookingProvider.serviceProfile?.publicQrImage}
                      transactionNote={`DafaiBazaar Service ${bookingProvider.name}`}
                      missingUpiHintHi="सेवा प्रदाता का भुगतान QR कोड अभी अपलोड नहीं है — प्रदाता से संपर्क कर भुगतान करें और नीचे 12-अंक का UTR सबमिट करें।"
                      missingUpiHintEn="Provider payment QR code is not uploaded yet — contact the provider to pay and submit your 12-digit UTR below."
                    />
                    <div className="pt-2 border-t border-emerald-200/70 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-semibold text-slate-800">
                          {isHi
                            ? '12-अंक का UTR नंबर दर्ज करें *'
                            : 'Enter 12-Digit UTR Number *'}
                        </label>
                        <span
                          className={`text-[11px] font-mono font-bold ${
                            isValidUtr12(bookingUtr) ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {normalizeUtrValue(bookingUtr).length}/12
                        </span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={bookingUtr}
                          onChange={(e) => setBookingUtr(normalizeUtrValue(e.target.value))}
                          minLength={12}
                          maxLength={24}
                          placeholder={isHi ? 'कम से कम 12 अंकों/अक्षरों का UTR लिखें' : 'Enter 12+ character UTR number'}
                          className="flex-1 min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono tracking-wide"
                        />
                        <button
                          type="submit"
                          disabled={submitting}
                          className="min-h-[40px] px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                        >
                          {submitting
                            ? isHi
                              ? 'सबमिट हो रहा है...'
                              : 'Submitting...'
                            : isHi
                            ? 'UTR सबमिट करें'
                            : 'Submit UTR'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isBho ? 'पता भा जरूरी बात (वैकल्पिक)' : isHi ? 'अतिरिक्त निर्देश / पता (वैकल्पिक)' : 'Notes / Pickup Address (Optional)'}
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={isBho ? 'समय भा पता लिखीं...' : isHi ? 'समय या विशेष जानकारी लिखें...' : 'Preferred time or location notes...'}
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              {bookingError && <p className="text-sm text-red-700 font-medium">{bookingError}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm cursor-pointer"
              >
                {submitting
                  ? isBho
                    ? 'बुकिंग हो रहल बा...'
                    : isHi
                    ? 'बुकिंग हो रही है...'
                    : 'Booking...'
                  : isBho
                  ? 'बुकिंग पक्का करीं (₹0 ग्राहक शुल्क)'
                  : isHi
                  ? 'बुकिंग कन्फर्म करें (₹0 ग्राहक शुल्क)'
                  : 'Confirm Booking (₹0 Customer Fee)'}
              </button>
            </form>
          )}
        </div>
      </div>
      </>
    );
  };

  /* ============================================================================
     LEVEL 3: INDIVIDUAL PROVIDER DETAIL SCREEN (Prominent Top Back Button)
  ============================================================================ */
  if (selectedProvider) {
    const sp = selectedProvider.serviceProfile;
    const catId = selectedProvider.employeeCategory || openedServiceCat || allowedCats[0];
    const roleMeta = EMPLOYEE_ROLES.find((r) => r.id === catId);
    const roleLabel = roleMeta
      ? getCategoryCardLabel(catId, roleMeta.labelHi, roleMeta.labelEn)
      : '';
    const backTargetLabel = showModeLiveView
      ? mode === 'services'
        ? isHi
          ? 'लाइव सेवाएं'
          : 'Live Services'
        : isHi
        ? 'लाइव वाहन'
        : 'Live Vehicles'
      : mode === 'vehicles' && openedVehicleSubMeta
      ? getVehicleSubLabel(openedVehicleSubMeta)
      : mode === 'vehicles' && openedVehicleGroup
      ? getVehicleGroupLabel(openedVehicleGroup)
      : mode === 'services' && openedServiceSubMeta
      ? isBho
        ? openedServiceSubMeta.labelBho
        : isHi
        ? openedServiceSubMeta.labelHi
        : openedServiceSubMeta.labelEn
      : roleLabel || (isHi ? 'श्रेणी' : 'Category');
    const unitLabel = RATE_UNIT_LABELS[sp?.rateUnit || 'per_visit'];
    const isAvailable = sp?.availability !== 'busy';
    const provPt = resolveAddressPoint(selectedProvider.address);
    const distanceKm = provPt ? haversineDistanceKm(userPoint, provPt) : null;
    const workPhoto = selectedProvider.photo || resolveProviderWorkPhoto(selectedProvider);

    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedProvider(null)}
            className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>
              {isHi ? `वापस / Back (${backTargetLabel})` : `Back to ${backTargetLabel}`}
            </span>
          </button>

          {!isNativeApp && (
            <button
              type="button"
              onClick={() =>
                onSpeak(
                  isBho
                    ? `${selectedProvider.name}, ${roleLabel}, स्थान ${selectedProvider.address.village}, शुल्क ${sp?.rateAmount || 100} रुपया ${unitLabel.hi}।`
                    : isHi
                    ? `${selectedProvider.name}, ${roleLabel}, स्थान ${selectedProvider.address.village}, शुल्क ${sp?.rateAmount || 100} रुपये ${unitLabel.hi}।`
                    : `${selectedProvider.name}, ${roleLabel} in ${selectedProvider.address.village}, fee ${sp?.rateAmount || 100} rupees ${unitLabel.en}`
                )
              }
              className="min-h-[44px] px-4 rounded-xl bg-white border border-slate-300 hover:border-emerald-700 text-sm font-semibold text-emerald-900 inline-flex items-center gap-2 cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>{t(lang, 'listen')}</span>
            </button>
          )}
        </div>

        <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-12">
            <div className="md:col-span-5 aspect-4/3 md:aspect-auto bg-slate-100 overflow-hidden border-b md:border-b-0 md:border-r border-slate-200">
              {renderPhoto(
                `detail_${selectedProvider.id}`,
                workPhoto,
                catId,
                `${roleLabel} — ${selectedProvider.name}`,
                'w-full h-full object-cover'
              )}
            </div>

            <div className="md:col-span-7 p-6 space-y-4">
              <div className="flex items-start gap-3">
                {mode === 'vehicles' && (
                  <div className="relative shrink-0 mt-0.5">
                    <div className="w-11 h-11 rounded-full overflow-hidden border-2 border-emerald-600/80 bg-emerald-50 shadow-xs flex items-center justify-center">
                      {renderPhoto(
                        `detail_badge_${selectedProvider.id}`,
                        workPhoto,
                        catId,
                        selectedProvider.name,
                        'w-full h-full object-cover'
                      )}
                    </div>
                    <span
                      className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white ${
                        isAvailable ? 'bg-emerald-600' : 'bg-amber-500'
                      }`}
                    />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-emerald-800">{roleLabel}</span>
                  </div>
                  <h1 className="text-2xl font-bold text-slate-900 mt-0.5">
                    {selectedProvider.name}
                  </h1>
                  {sp?.serviceTitle && sp.serviceTitle !== selectedProvider.name && (
                    <p className="text-sm text-slate-600 mt-1">{sp.serviceTitle}</p>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-sm text-slate-700">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="inline-flex items-start gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>
                      <span className="font-semibold text-slate-800">{isHi ? 'पूरा पता: ' : 'Full Address: '}</span>
                      {formatFullCustomerAddress(selectedProvider.address, isHi)}
                    </span>
                  </span>
                  {distanceKm !== null && (
                    <span className="font-mono tabular-nums font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg text-xs shrink-0">
                      {formatHomeDistanceLabel(distanceKm, lang)}
                    </span>
                  )}
                </div>
                {selectedProvider.contactEnabled !== false && (() => {
                  const provPhone = formatCustomerPhone(selectedProvider, isHi);
                  if (!provPhone.hasPhone) return null;
                  return (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums font-semibold">
                      <span className="inline-flex items-center gap-1.5 text-slate-900">
                        <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>{isHi ? 'मोबाइल नंबर:' : 'Mobile:'} {provPhone.display}</span>
                      </span>
                      {provPhone.hasWhatsapp && (
                        <span className="inline-flex items-center gap-1.5 text-emerald-800">
                          <MessageCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span>{isHi ? 'WhatsApp नंबर:' : 'WhatsApp:'} {provPhone.whatsappDisplay}</span>
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>

              {(sp?.frontPhoto || sp?.itemPhoto) && (
                <div className="grid grid-cols-2 gap-3">
                  {sp?.frontPhoto && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500">
                        {isHi ? 'जगह / दुकान का फ्रंट फ़ोटो' : 'Front / Place Photo'}
                      </div>
                      <img
                        src={sp.frontPhoto}
                        alt={isHi ? 'जगह का फ्रंट फ़ोटो' : 'Front place photo'}
                        referrerPolicy="no-referrer"
                        className="w-full aspect-4/3 object-cover rounded-xl border border-slate-200"
                      />
                    </div>
                  )}
                  {sp?.itemPhoto && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500">
                        {isHi ? 'सामान / काम का फ़ोटो' : 'Product / Work Photo'}
                      </div>
                      <img
                        src={sp.itemPhoto}
                        alt={isHi ? 'सामान या काम का फ़ोटो' : 'Product or work photo'}
                        referrerPolicy="no-referrer"
                        className="w-full aspect-4/3 object-cover rounded-xl border border-slate-200"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-4 text-sm">
                <span className={isAvailable ? 'font-bold text-emerald-700' : 'font-bold text-amber-700'}>
                  {isAvailable
                    ? isBho
                      ? 'स्थिति: अभी उपलब्ध बाड़ें'
                      : isHi
                      ? 'स्थिति: अभी उपलब्ध'
                      : 'Status: Available Now'
                    : isBho
                    ? 'स्थिति: अभी व्यस्त बाड़ें'
                    : isHi
                    ? 'स्थिति: अभी व्यस्त'
                    : 'Status: Currently Busy'}
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <Clock className="w-4 h-4" />
                  {sp?.timings || '08:00 - 20:00'}
                </span>
              </div>

              {/* Call / WhatsApp Contact Actions */}
              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <ContactActionButtons
                  lang={lang}
                  mobile={selectedProvider.mobile}
                  contactEnabled={selectedProvider.contactEnabled}
                  callingStartTime={selectedProvider.callingStartTime}
                  callingEndTime={selectedProvider.callingEndTime}
                  recipientName={selectedProvider.name}
                />
              </div>

              {sp?.bio && (
                <p className="text-sm text-slate-700 leading-relaxed pt-2 border-t border-slate-100">
                  {sp.bio}
                </p>
              )}

              {sp?.subTypes && sp.subTypes.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <div className="text-xs font-bold text-slate-900">
                    {isBho ? 'उपलब्ध काम / सेवा:' : isHi ? 'उपलब्ध सेवाएँ / कार्य:' : 'Services / Work Offered:'}
                  </div>
                  <div className="text-sm text-slate-700">{sp.subTypes.join(' · ')}</div>
                </div>
              )}

              {selectedProvider.employeeCategory === 'csc_operator' &&
                sp?.cscServices &&
                sp.cscServices.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="text-xs font-bold text-slate-900">
                      {isHi ? 'CSC सेवाएँ व निर्धारित शुल्क:' : 'CSC Services & Fees:'}
                    </div>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {sp.cscServices.map((item, idx) => (
                        <div
                          key={idx}
                          className="px-3 py-2 flex items-center justify-between text-xs sm:text-sm bg-slate-50/50"
                        >
                          <span className="text-slate-800">{item.name}</span>
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            ₹{item.fee}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              {selectedProvider.employeeCategory === 'tuition_teacher' && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5 text-sm text-slate-700">
                  {sp?.subjects && sp.subjects.length > 0 && (
                    <div className="flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>
                        <strong className="text-slate-900">{isHi ? 'विषय: ' : 'Subjects: '}</strong>
                        {sp.subjects.join(', ')}
                      </span>
                    </div>
                  )}
                  {sp?.teachingModes && sp.teachingModes.length > 0 && (
                    <div>
                      <strong className="text-slate-900">
                        {isHi ? 'पढ़ाने का माध्यम: ' : 'Teaching Mode: '}
                      </strong>
                      {sp.teachingModes
                        .map((m) =>
                          m === 'student_home'
                            ? isHi
                              ? 'विद्यार्थी के घर'
                              : 'Student Home'
                            : m === 'teacher_home'
                            ? isHi
                              ? 'टीचर के घर'
                              : 'Teacher Home'
                            : isHi
                            ? 'ऑनलाइन'
                            : 'Online'
                        )
                        .join(' / ')}
                    </div>
                  )}
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                    ₹{sp?.rateAmount || 100}
                  </div>
                  <div className="text-xs text-slate-500">
                    {isHi ? unitLabel.hi : unitLabel.en} · {isHi ? '₹0 ग्राहक शुल्क' : '₹0 customer fee'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {getProviderTokenKind(selectedProvider) && (
                    <button
                      type="button"
                      onClick={() => {
                        const tk = getProviderTokenKind(selectedProvider);
                        if (!tk) return;
                        if (!user) {
                          if (onRequireAuthForIntent) {
                            onRequireAuthForIntent({
                              type: 'token',
                              mode,
                              providerId: selectedProvider.id,
                              kind: tk,
                              createdAt: Date.now(),
                            });
                          } else {
                            onOpenAuth();
                          }
                          return;
                        }
                        setTokenModalTarget({ provider: selectedProvider, kind: tk });
                      }}
                      className="min-h-[48px] px-5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <Ticket className="w-4 h-4" />
                      <span>{isHi ? 'टोकन लें (₹0)' : 'Get Token (₹0)'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openBookModal(selectedProvider, selectedSubOption)}
                    className="min-h-[48px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold cursor-pointer whitespace-nowrap"
                  >
                    {t(lang, 'bookNow')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Provider's Listed Products (Unlimited Products Added via Camera or Gallery) */}
        {(() => {
          const items = providerProducts.filter((p) => p.shopkeeperId === selectedProvider.id);
          if (items.length === 0) return null;
          return (
            <section className="space-y-4">
              <h2 className="text-lg font-bold text-slate-900">
                {isHi
                  ? `उपलब्ध सामान / प्रोडक्ट (${items.length})`
                  : `Available Products (${items.length})`}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {items.map((prod) => {
                  const qty = cart.find((c) => c.product.id === prod.id)?.qty || 0;
                  return (
                    <article
                      key={prod.id}
                      className="rounded-2xl bg-white border border-slate-200 hover:border-emerald-500/80 transition-colors overflow-hidden flex flex-col justify-between"
                    >
                      <div>
                        <button
                          type="button"
                          onClick={() => setSelectedProviderProduct(prod)}
                          className="w-full text-left block cursor-pointer group"
                        >
                          <div className="aspect-4/3 bg-slate-100 overflow-hidden">
                            <img
                              src={prod.photoData}
                              alt={prod.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-150"
                            />
                          </div>
                          <div className="p-4 space-y-1">
                            <div className="text-xs text-slate-500">
                              {prod.unitWeight} ·{' '}
                              {prod.available && prod.stock > 0
                                ? isHi
                                  ? `स्टॉक: ${prod.stock}`
                                  : `In stock: ${prod.stock}`
                                : isHi
                                ? 'अनुपलब्ध'
                                : 'Unavailable'}
                            </div>
                            <h3 className="text-base font-bold text-slate-900 group-hover:text-emerald-800 transition-colors">
                              {prod.name}
                            </h3>
                            <StarRatingBadge
                              ratingAvg={prod.ratingAvg}
                              ratingCount={prod.ratingCount}
                              ratingsByUser={prod.ratingsByUser}
                              lang={lang}
                              compact
                            />
                            {prod.description && (
                              <p className="text-xs text-slate-600 line-clamp-2">{prod.description}</p>
                            )}
                          </div>
                        </button>
                      </div>
                      <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between gap-2">
                        <div className="font-mono tabular-nums">
                          <span className="text-lg font-bold text-slate-900">₹{prod.price}</span>
                          {prod.mrp > prod.price && (
                            <span className="ml-2 text-xs text-slate-400 line-through">₹{prod.mrp}</span>
                          )}
                        </div>
                        {user?.id === prod.shopkeeperId ? (
                          <span className="text-xs font-semibold text-slate-500">
                            {isHi ? 'आपका सामान' : 'Your item'}
                          </span>
                        ) : !prod.available || prod.stock <= 0 ? (
                          <span className="text-xs font-semibold text-red-700">
                            {isHi ? 'स्टॉक समाप्त' : 'Unavailable'}
                          </span>
                        ) : isBookingServiceItem(prod, selectedProvider) ? (
                          <button
                            type="button"
                            onClick={() =>
                              openBookModal(
                                selectedProvider,
                                `${prod.name}${prod.unitWeight ? ` (${prod.unitWeight})` : ''}`,
                                prod.price
                              )
                            }
                            className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Calendar className="w-4 h-4" />
                            <span>{isHi ? 'बुक करें' : 'Book Now'}</span>
                          </button>
                        ) : qty > 0 && onUpdateCartQty ? (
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
                        ) : onAddToCart ? (
                          <button
                            type="button"
                            onClick={() => onAddToCart(prod)}
                            className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <ShoppingBag className="w-4 h-4" />
                            <span>{isHi ? 'खरीदें' : 'Buy'}</span>
                          </button>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* Item Detail Modal (Services & Vehicles) with Always-Active In-App Chat */}
        {selectedProviderProduct && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
            <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl">
              <div className="sticky top-0 z-10 px-4 sm:px-5 py-3 bg-white border-b border-slate-100 flex items-center justify-between gap-2 rounded-t-2xl">
                <button
                  type="button"
                  onClick={() => setSelectedProviderProduct(null)}
                  className="min-h-[38px] px-3 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-xs sm:text-sm font-bold text-emerald-900 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  <span>{isHi ? 'वापस जाएं' : 'Go Back'}</span>
                </button>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {isHi ? 'आइटम विवरण' : 'Item Details'}
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedProviderProduct(null)}
                  aria-label={isHi ? 'बंद करें' : 'Close'}
                  className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="aspect-4/3 w-full bg-slate-100 overflow-hidden border-b border-slate-100">
                <img
                  src={selectedProviderProduct.photoData}
                  alt={selectedProviderProduct.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="p-5 space-y-4">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-emerald-800">
                    {selectedProvider.serviceProfile?.serviceTitle || selectedProvider.name} ·{' '}
                    {selectedProviderProduct.unitWeight}
                  </div>
                  <h4 className="text-xl font-bold text-slate-900">
                    {selectedProviderProduct.name}
                  </h4>
                  <div className="text-xs text-slate-500">
                    {selectedProviderProduct.available && selectedProviderProduct.stock > 0
                      ? isHi
                        ? `स्टॉक उपलब्ध: ${selectedProviderProduct.stock}`
                        : `In stock: ${selectedProviderProduct.stock}`
                      : isHi
                      ? 'अभी अनुपलब्ध'
                      : 'Unavailable'}
                  </div>
                </div>

                {selectedProviderProduct.description && (
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {selectedProviderProduct.description}
                  </p>
                )}

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>{formatFullCustomerAddress(selectedProvider.address, isHi)}</span>
                  </span>
                  {distanceKm !== null && (
                    <span className="font-mono tabular-nums font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg">
                      {formatHomeDistanceLabel(distanceKm, lang)}
                    </span>
                  )}
                </div>

                {/* Product 1-5 Star Rating */}
                {(() => {
                  const activeProd =
                    providerProducts.find((p) => p.id === selectedProviderProduct.id) ||
                    selectedProviderProduct;
                  return (
                    <StarRatingControl
                      targetType="product"
                      targetId={activeProd.id}
                      ratingAvg={activeProd.ratingAvg}
                      ratingCount={activeProd.ratingCount}
                      ratingsByUser={activeProd.ratingsByUser}
                      lang={lang}
                      user={user}
                      isOwner={user?.id === activeProd.shopkeeperId}
                      onOpenAuth={onOpenAuth}
                      onRated={(res) => {
                        if (res.product) setSelectedProviderProduct(res.product);
                        onBookingCreated();
                      }}
                    />
                  );
                })()}

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
                  <div className="font-mono tabular-nums">
                    <span className="text-2xl font-bold text-slate-900">
                      ₹{selectedProviderProduct.price}
                    </span>
                    {selectedProviderProduct.mrp > selectedProviderProduct.price && (
                      <span className="ml-2 text-sm text-slate-400 line-through">
                        ₹{selectedProviderProduct.mrp}
                      </span>
                    )}
                  </div>

                  {(() => {
                    const prod = selectedProviderProduct;
                    const qty = cart.find((c) => c.product.id === prod.id)?.qty || 0;
                    if (user?.id === prod.shopkeeperId) {
                      return (
                        <span className="text-xs font-semibold text-slate-500">
                          {isHi ? 'आपका सामान' : 'Your item'}
                        </span>
                      );
                    }
                    if (!prod.available || prod.stock <= 0) {
                      return (
                        <span className="text-xs font-semibold text-red-700">
                          {isHi ? 'स्टॉक समाप्त' : 'Unavailable'}
                        </span>
                      );
                    }
                    if (isBookingServiceItem(prod, selectedProvider)) {
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProviderProduct(null);
                            openBookModal(
                              selectedProvider,
                              `${prod.name}${prod.unitWeight ? ` (${prod.unitWeight})` : ''}`,
                              prod.price
                            );
                          }}
                          className="min-h-[44px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Calendar className="w-4 h-4" />
                          <span>{isHi ? 'बुक करें' : 'Book Now'}</span>
                        </button>
                      );
                    }
                    if (qty > 0 && onUpdateCartQty) {
                      return (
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
                      );
                    }
                    if (onAddToCart) {
                      return (
                        <button
                          type="button"
                          onClick={() => onAddToCart(prod)}
                          className="min-h-[44px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <ShoppingBag className="w-4 h-4" />
                          <span>{isHi ? 'खरीदें' : 'Buy'}</span>
                        </button>
                      );
                    }
                    return null;
                  })()}
                </div>
              </div>
            </div>
          </div>
        )}

        {renderBookingModal()}
      </div>
    );
  }

  /* ============================================================================
     VEHICLES MODE — LEVEL 3: INSIDE A SPECIFIC VEHICLE (e.g., राइडर → बोलेरो
     OR डिलीवरी पार्टनर → दिव्यांग मोटरराइज़्ड ट्राइसाइकिल / छोटा पिकअप)
     - Shows ONLY REAL joined employees for this vehicle (cleanly EMPTY if 0)
     - Prominent top "← वापस / Back" button back to Rider / Delivery Partner
  ============================================================================ */
  if (openedVehicleGroupMeta && openedVehicleSubMeta) {
    const groupLabel = getVehicleGroupLabel(openedVehicleGroupMeta.id);
    const subLabel = getVehicleSubLabel(openedVehicleSubMeta);
    const count = openedVehicleSubProviders.length;

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                if (cameFromHome && initialVehicleSubId && openedVehicleSubId === initialVehicleSubId && onBackToHome) {
                  onBackToHome();
                  return;
                }
                setOpenedVehicleSubId(null);
                setShowMap(false);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>
                {cameFromHome && initialVehicleSubId && openedVehicleSubId === initialVehicleSubId
                  ? t(lang, 'backHomeLabel')
                  : isHi
                  ? `वापस / Back (${groupLabel})`
                  : `Back to ${groupLabel}`}
              </span>
            </button>

            <div className="flex items-center gap-3">
              <div>
                <div className="text-xs font-semibold text-emerald-800">{groupLabel}</div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{subLabel}</h1>
              </div>
              {!isNativeApp && (
                <button
                  type="button"
                  onClick={() =>
                    onSpeak(
                      count > 0
                        ? isBho
                          ? `${groupLabel} के ${subLabel} में अभी ${count} कर्मचारी जुड़ल बाड़ें।`
                          : isHi
                          ? `${groupLabel} के ${subLabel} में अभी ${count} कर्मचारी जुड़े हैं।`
                          : `${count} providers available in ${groupLabel} — ${subLabel}.`
                        : isBho
                        ? `${groupLabel} के ${subLabel} में अभी कौनो कर्मचारी जुड़ल नइखे।`
                        : isHi
                        ? `${groupLabel} के ${subLabel} में अभी कोई कर्मचारी जुड़ा नहीं है।`
                        : `No provider has joined in ${groupLabel} — ${subLabel} yet.`
                    )
                  }
                  aria-label={t(lang, 'listen')}
                  className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 hover:border-emerald-700 flex items-center justify-center text-emerald-800 cursor-pointer shrink-0"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {providerMapMarkers.length > 0 && (
              <button
                type="button"
                onClick={() => setShowMap((v) => !v)}
                className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  showMap
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-emerald-700'
                }`}
              >
                <Map className="w-4 h-4" />
                <span>
                  {showMap
                    ? isHi
                      ? 'मैप बंद करें'
                      : 'Hide Map'
                    : isHi
                    ? 'मैप पर देखें'
                    : 'View on Map'}
                </span>
              </button>
            )}
          </div>
        </div>

        {showMap && providerMapMarkers.length > 0 && (
          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-900">
                {isHi
                  ? 'मुफ्त OpenStreetMap नक्शा — हरा पिन: आपकी लोकेशन · नारंगी पिन: कर्मचारी'
                  : 'Free OpenStreetMap — Green pin: your location · Orange pins: workers'}
              </span>
              <span className="font-mono tabular-nums text-emerald-800">
                {userPoint.lat.toFixed(4)}, {userPoint.lng.toFixed(4)}
              </span>
            </div>
            <FreeOsmMap
              center={userPoint}
              selectedPoint={userPoint}
              markers={providerMapMarkers}
              heightClass="h-60"
            />
          </div>
        )}

        {/* STRICT EMPTY vs REAL JOINED EMPLOYEES ONLY */}
        {openedVehicleSubProviders.length === 0 ? (
          <div className="rounded-2xl bg-white border border-dashed border-slate-300 py-14 px-6 text-center space-y-3">
            <p className="text-base sm:text-lg font-semibold text-slate-800">
              {t(lang, 'noWorkerJoined')}
            </p>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
              {isBho
                ? `जब ${subLabel} के असली कर्मचारी जुड़ीहें, त उनकर काम के असली फोटो इहाँ दिखी।`
                : isHi
                ? `जब ${subLabel} के असली कर्मचारी जुड़ेंगे, तो उनकी फ़ोटो व विवरण यहाँ दिखाई देगा।`
                : `When real ${subLabel} workers join, their photo and details will appear here.`}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
            {openedVehicleSubProviders.map((prov, idx) => renderProviderCard(prov, idx + 1))}
          </div>
        )}

        {renderBookingModal()}
      </div>
    );
  }

  /* ============================================================================
     VEHICLES MODE — LEVEL 2: INSIDE "राइडर (Rider)" OR "डिलीवरी पार्टनर"
     - Rider: 8 Indian vehicles (साइकिल, बाइक, स्कूटी, ऑटो, कार, जीप, बस, बोलेरो)
     - Delivery Partner: 6 Indian vehicles (बाइक, स्कूटी, दिव्यांग मोटरराइज़्ड ट्राइसाइकिल, पिकअप, ट्रक, छोटा पिकअप)
     - Zero text inside photos; clear Hindi names strictly below each photo
     - Prominent top "← वापस / Back (वाहन)" button
  ============================================================================ */
  if (openedVehicleGroupMeta) {
    const groupLabel = getVehicleGroupLabel(openedVehicleGroupMeta.id);
    const totalInGroup = openedVehicleGroupAllProviders.length;

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                if (cameFromHome && !initialVehicleSubId && onBackToHome) {
                  onBackToHome();
                  return;
                }
                setOpenedVehicleGroup(null);
                setOpenedVehicleSubId(null);
                setShowMap(false);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>
                {cameFromHome && !initialVehicleSubId
                  ? t(lang, 'backHomeLabel')
                  : mode === 'services'
                  ? t(lang, 'backServicesLabel')
                  : t(lang, 'backVehiclesLabel')}
              </span>
            </button>

            <div className="flex items-center gap-3">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{groupLabel}</h1>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  {isBho
                    ? 'गाड़ी के फोटो प टैप कर के भीतर उपलब्ध कर्मचारी देखीं'
                    : isHi
                    ? 'अपनी ज़रूरत की गाड़ी के फ़ोटो पर टैप करें और अंदर उपलब्ध विकल्प देखें'
                    : 'Tap any vehicle photo to see available registered workers inside'}
                </p>
              </div>
              {!isNativeApp && (
                <button
                  type="button"
                  onClick={() =>
                    onSpeak(
                      isBho
                        ? `${groupLabel} में ${openedVehicleGroupMeta.vehicles.map((v) => v.labelBho).join(', ')} उपलब्ध बा।`
                        : isHi
                        ? `${groupLabel} में ${openedVehicleGroupMeta.vehicles.map((v) => v.labelHi).join(', ')} विकल्प उपलब्ध हैं।`
                        : `${groupLabel} includes ${openedVehicleGroupMeta.vehicles.map((v) => v.labelEn).join(', ')}.`
                    )
                  }
                  aria-label={t(lang, 'listen')}
                  className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 hover:border-emerald-700 flex items-center justify-center text-emerald-800 cursor-pointer shrink-0"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {providerMapMarkers.length > 0 && (
              <button
                type="button"
                onClick={() => setShowMap((v) => !v)}
                className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  showMap
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-emerald-700'
                }`}
              >
                <Map className="w-4 h-4" />
                <span>
                  {showMap
                    ? isHi
                      ? 'मैप बंद करें'
                      : 'Hide Map'
                    : isHi
                    ? 'मैप पर देखें'
                    : 'View on Map'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* All Vehicles Grid inside Rider (8) or Delivery Partner (6) — Clean Indian Photos, Hindi Name Strictly Below */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
          {openedVehicleGroupMeta.vehicles.map((veh) => {
            const label = getVehicleSubLabel(veh);
            const vehLiveCount = modeProviders.filter((p) => providerMatchesVehicleSub(p, veh)).length;
            const vehCount = Math.max(vehicleSubRegisteredCounts[veh.id] ?? 0, vehLiveCount);
            return (
              <button
                key={veh.id}
                type="button"
                onClick={() => openVehicleSub(veh.id)}
                className="group rounded-2xl overflow-hidden text-left flex flex-col border border-slate-200 hover:border-emerald-700 transition-all cursor-pointer bg-white shadow-xs hover:shadow-md"
              >
                {/* Clean Authentic Indian Vehicle Photo — Zero Text Inside Photo */}
                <div className="aspect-4/3 w-full overflow-hidden bg-slate-100 border-b border-slate-100">
                  {renderPhoto(
                    `veh_${veh.id}`,
                    veh.photo,
                    veh.registerCategory,
                    label,
                    'w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200'
                  )}
                </div>

                {/* Clear Hindi Vehicle Name & Small Circular Icon Badge Strictly Below Photo */}
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="relative shrink-0">
                        <span className="w-8 h-8 rounded-full overflow-hidden border-2 border-emerald-600/80 bg-emerald-50 shadow-xs flex items-center justify-center">
                          {renderPhoto(
                            `veh_badge_${veh.id}`,
                            veh.photo,
                            veh.registerCategory,
                            label,
                            'w-full h-full object-cover'
                          )}
                        </span>
                        {vehCount > 0 && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-600 border-[1.5px] border-white" />
                        )}
                      </span>
                      <div className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-emerald-800 leading-snug min-w-0">
                        {label}
                      </div>
                    </div>
                    <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-[11px] sm:text-xs font-bold text-emerald-900 font-mono tabular-nums">
                      {isHi ? `जुड़े वाहन: ${vehCount}` : `Registered vehicles: ${vehCount}`}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                    <span className="font-semibold text-emerald-800">
                      {vehCount > 0
                        ? isBho
                          ? `${vehCount} जुड़ल बाड़ें`
                          : isHi
                          ? `${vehCount} जुड़े हैं`
                          : `${vehCount} joined`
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

        {showMap && providerMapMarkers.length > 0 && (
          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-900">
                {isHi
                  ? 'मुफ्त OpenStreetMap नक्शा — हरा पिन: आपकी लोकेशन · नारंगी पिन: कर्मचारी'
                  : 'Free OpenStreetMap — Green pin: your location · Orange pins: workers'}
              </span>
              <span className="font-mono tabular-nums text-emerald-800">
                {userPoint.lat.toFixed(4)}, {userPoint.lng.toFixed(4)}
              </span>
            </div>
            <FreeOsmMap
              center={userPoint}
              selectedPoint={userPoint}
              markers={providerMapMarkers}
              heightClass="h-60"
            />
          </div>
        )}

        {/* Show real joined employees in this group ONLY when >= 1 exists */}
        {totalInGroup > 0 && (
          <section className="space-y-4 pt-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {isBho
                ? `${groupLabel} में जुड़ल कर्मचारी (${totalInGroup})`
                : isHi
                ? `${groupLabel} में जुड़े कर्मचारी (${totalInGroup})`
                : `Registered in ${groupLabel} (${totalInGroup})`}
            </h2>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
              {openedVehicleGroupAllProviders.map((prov, idx) => renderProviderCard(prov, idx + 1))}
            </div>
          </section>
        )}

        {renderBookingModal()}
      </div>
    );
  }

  /* ============================================================================
     SERVICES MODE — LEVEL 2B: INSIDE A VISUAL SERVICE SUB-OPTION
     (e.g., मैकेनिक -> कूलर मिस्त्री / कार मिस्त्री / साइकिल मिस्त्री / बाइक मिस्त्री / पाइप मिस्त्री
      OR ट्यूशन टीचर -> 1 से 5 तक / 6 से 8 तक / 9 से 12 तक / सरकारी नौकरी की तैयारी कराना)
     - Shows ONLY real joined workers/teachers (cleanly EMPTY if 0 — zero fake data!)
     - Prominent top "← वापस / Back" button back to parent category
  ============================================================================ */
  if (mode === 'services' && openedServiceCat && openedServiceSubMeta) {
    const meta = EMPLOYEE_ROLES.find((r) => r.id === openedServiceCat);
    const parentLabel = meta ? getCategoryCardLabel(openedServiceCat, meta.labelHi, meta.labelEn) : '';
    const subLabel = isBho
      ? openedServiceSubMeta.labelBho
      : isHi
      ? openedServiceSubMeta.labelHi
      : openedServiceSubMeta.labelEn;
    const count = openedServiceProviders.length;

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                setOpenedServiceSubId(null);
                setShowMap(false);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>
                {isHi ? `वापस / Back (${parentLabel})` : `Back to ${parentLabel}`}
              </span>
            </button>

            <div className="flex items-center gap-3">
              <div>
                <div className="text-xs font-semibold text-emerald-800">{parentLabel}</div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{subLabel}</h1>
              </div>
              {!isNativeApp && (
                <button
                  type="button"
                  onClick={() =>
                    onSpeak(
                      count > 0
                        ? isBho
                          ? `${parentLabel} के ${subLabel} में अभी ${count} लोग जुड़ल बाड़ें।`
                          : isHi
                          ? `${parentLabel} के ${subLabel} में अभी ${count} सेवा प्रदाता जुड़े हैं।`
                          : `${count} providers available in ${parentLabel} — ${subLabel}.`
                        : isBho
                        ? `${parentLabel} के ${subLabel} में अभी कौनो कर्मचारी जुड़ल नइखे।`
                        : isHi
                        ? `${parentLabel} के ${subLabel} में अभी कोई कर्मचारी या शिक्षक जुड़ा नहीं है।`
                        : `No provider has joined in ${parentLabel} — ${subLabel} yet.`
                    )
                  }
                  aria-label={t(lang, 'listen')}
                  className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 hover:border-emerald-700 flex items-center justify-center text-emerald-800 cursor-pointer shrink-0"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {providerMapMarkers.length > 0 && (
            <button
              type="button"
              onClick={() => setShowMap((v) => !v)}
              className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                showMap
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:border-emerald-700'
              }`}
            >
              <Map className="w-4 h-4" />
              <span>
                {showMap
                  ? isHi
                    ? 'मैप बंद करें'
                    : 'Hide Map'
                  : isHi
                  ? 'मैप पर देखें'
                  : 'View on Map'}
              </span>
            </button>
          )}
        </div>

        {showMap && providerMapMarkers.length > 0 && (
          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-900">
                {isHi
                  ? 'मुफ्त OpenStreetMap नक्शा — हरा पिन: आपकी लोकेशन · नारंगी पिन: सेवा प्रदाता'
                  : 'Free OpenStreetMap — Green pin: your location · Orange pins: providers'}
              </span>
              <span className="font-mono tabular-nums text-emerald-800">
                {userPoint.lat.toFixed(4)}, {userPoint.lng.toFixed(4)}
              </span>
            </div>
            <FreeOsmMap
              center={userPoint}
              selectedPoint={userPoint}
              markers={providerMapMarkers}
              heightClass="h-60"
            />
          </div>
        )}

        {openedServiceProviders.length === 0 ? (
          <div className="rounded-2xl bg-white border border-dashed border-slate-300 py-14 px-6 text-center space-y-2">
            <p className="text-base sm:text-lg font-semibold text-slate-800">
              {openedServiceCat === 'tuition_teacher'
                ? isBho
                  ? 'अभी ई श्रेणी में कौनो शिक्षक जुड़ल नइखें।'
                  : isHi
                  ? 'अभी इस श्रेणी में कोई शिक्षक जुड़ा नहीं है।'
                  : 'No teacher has joined in this option yet.'
                : t(lang, 'noWorkerJoined')}
            </p>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
              {isHi
                ? 'जैसे ही कोई असली कर्मचारी या शिक्षक जुड़ेंगे, उनका विवरण यहाँ अपने-आप दिखने लगेगा।'
                : 'As soon as a real registered provider joins, their profile will appear here automatically.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
            {openedServiceProviders.map((prov, idx) => renderProviderCard(prov, idx + 1))}
          </div>
        )}

        {renderBookingModal()}
      </div>
    );
  }

  /* ============================================================================
     SERVICES MODE — LEVEL 2: INSIDE AN OPENED SERVICE CATEGORY (Prominent Back)
     - For Mechanic & Tuition Teacher: Authentic text-free Indian sub-option photo cards
       with Hindi names strictly BELOW each photo!
  ============================================================================ */
  if (mode === 'services' && openedServiceCat) {
    const meta = EMPLOYEE_ROLES.find((r) => r.id === openedServiceCat);
    const catLabel = meta ? getCategoryCardLabel(openedServiceCat, meta.labelHi, meta.labelEn) : '';
    const allInCatCount = modeProviders.filter((p) => p.employeeCategory === openedServiceCat).length;

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                if (cameFromHome && onBackToHome) {
                  onBackToHome();
                  return;
                }
                setOpenedServiceCat(null);
                setOpenedServiceSubId(null);
                setSelectedSubOption(null);
                setShowMap(false);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{cameFromHome ? t(lang, 'backHomeLabel') : t(lang, 'backServicesLabel')}</span>
            </button>

            <div className="flex items-center gap-3">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{catLabel}</h1>
              {!isNativeApp && (
                <button
                  type="button"
                  onClick={() =>
                    onSpeak(
                      openedServiceVisualSubs
                        ? isBho
                          ? `${catLabel} में नीचे दिहल विकल्प में से एगो चुनीं: ${openedServiceVisualSubs.map((s) => s.labelBho).join(', ')}।`
                          : isHi
                          ? `${catLabel} में नीचे दिए गए विकल्पों में से चुनें: ${openedServiceVisualSubs.map((s) => s.labelHi).join(', ')}।`
                          : `Choose an option inside ${catLabel}: ${openedServiceVisualSubs.map((s) => s.labelEn).join(', ')}.`
                        : allInCatCount > 0
                        ? isBho
                          ? `${catLabel} में अभी ${allInCatCount} कर्मचारी जुड़ल बाड़ें।`
                          : isHi
                          ? `${catLabel} में अभी ${allInCatCount} सेवा प्रदाता जुड़े हैं।`
                          : `${allInCatCount} providers available in ${catLabel}.`
                        : isBho
                        ? `${catLabel} में अभी कौनो कर्मचारी जुड़ल नइखे।`
                        : isHi
                        ? `${catLabel} में अभी कोई सेवा प्रदाता जुड़ा नहीं है।`
                        : `No provider has joined in ${catLabel} yet.`
                    )
                  }
                  aria-label={t(lang, 'listen')}
                  className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 hover:border-emerald-700 flex items-center justify-center text-emerald-800 cursor-pointer shrink-0"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {providerMapMarkers.length > 0 && (
              <button
                type="button"
                onClick={() => setShowMap((v) => !v)}
                className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  showMap
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-emerald-700'
                }`}
              >
                <Map className="w-4 h-4" />
                <span>
                  {showMap
                    ? isHi
                      ? 'मैप बंद करें'
                      : 'Hide Map'
                    : isHi
                    ? 'मैप पर देखें'
                    : 'View on Map'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Visual Sub-Option Photo Cards for Mechanic (5) & Tuition Teacher (4) — ZERO text inside photos, Hindi names strictly below! */}
        {openedServiceVisualSubs && openedServiceVisualSubs.length > 0 ? (
          <>
            <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
              {openedServiceVisualSubs.map((sub) => {
                const subLabel = isBho ? sub.labelBho : isHi ? sub.labelHi : sub.labelEn;
                const subLiveCount = modeProviders.filter((p) => providerMatchesServiceSub(p, sub)).length;
                const subCount = Math.max(serviceSubRegisteredCounts[sub.id] ?? 0, subLiveCount);
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setOpenedServiceSubId(sub.id);
                      setShowMap(false);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="group rounded-2xl bg-white border border-slate-200 hover:border-emerald-600 overflow-hidden text-left flex flex-col transition-all duration-150 hover:-translate-y-0.5 cursor-pointer"
                  >
                    {/* 100% Text-Free Authentic Indian Photo Frame */}
                    <div className="aspect-4/3 w-full overflow-hidden bg-slate-100 border-b border-slate-100">
                      {renderPhoto(
                        `svcsub_${sub.id}`,
                        sub.photo,
                        openedServiceCat,
                        subLabel,
                        'w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200'
                      )}
                    </div>

                    {/* Hindi Name Strictly BELOW the Photo Frame */}
                    <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-2">
                      <div>
                        <h2 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-emerald-800 transition-colors leading-snug">
                          {subLabel}
                        </h2>
                        <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-[11px] sm:text-xs font-bold text-emerald-900 font-mono tabular-nums">
                          {isHi ? `जुड़े सेवा प्रदाता: ${subCount}` : `Registered providers: ${subCount}`}
                        </div>
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                        <span>
                          {subCount > 0
                            ? isBho
                              ? `${subCount} जुड़ल`
                              : isHi
                              ? `${subCount} जुड़े हैं`
                              : `${subCount} joined`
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

            {showMap && providerMapMarkers.length > 0 && (
              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="font-semibold text-slate-900">
                    {isHi
                      ? 'मुफ्त OpenStreetMap नक्शा — हरा पिन: आपकी लोकेशन · नारंगी पिन: सेवा प्रदाता'
                      : 'Free OpenStreetMap — Green pin: your location · Orange pins: providers'}
                  </span>
                  <span className="font-mono tabular-nums text-emerald-800">
                    {userPoint.lat.toFixed(4)}, {userPoint.lng.toFixed(4)}
                  </span>
                </div>
                <FreeOsmMap
                  center={userPoint}
                  selectedPoint={userPoint}
                  markers={providerMapMarkers}
                  heightClass="h-60"
                />
              </div>
            )}

            {/* Show real joined employees in this category ONLY when >= 1 exists */}
            {allInCatCount > 0 && (
              <section className="space-y-4 pt-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  {isBho
                    ? `${catLabel} में जुड़ल लोग (${allInCatCount})`
                    : isHi
                    ? `${catLabel} में जुड़े लोग (${allInCatCount})`
                    : `Registered in ${catLabel} (${allInCatCount})`}
                </h2>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
                  {openedServiceProviders.map((prov, idx) => renderProviderCard(prov, idx + 1))}
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            {/* Sub-option filter shown when real providers exist */}
            {allInCatCount > 0 && meta && meta.subOptionsHi.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedSubOption(null)}
                  className={`min-h-[40px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    selectedSubOption === null
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                  }`}
                >
                  {t(lang, 'showAll')} ({allInCatCount})
                </button>
                {meta.subOptionsHi.map((opt) => {
                  const isSelected = selectedSubOption === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setSelectedSubOption(isSelected ? null : opt)}
                      className={`min-h-[40px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            )}

            {showMap && providerMapMarkers.length > 0 && (
              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="font-semibold text-slate-900">
                    {isHi
                      ? 'मुफ्त OpenStreetMap नक्शा — हरा पिन: आपकी लोकेशन · नारंगी पिन: सेवा प्रदाता'
                      : 'Free OpenStreetMap — Green pin: your location · Orange pins: providers'}
                  </span>
                  <span className="font-mono tabular-nums text-emerald-800">
                    {userPoint.lat.toFixed(4)}, {userPoint.lng.toFixed(4)}
                  </span>
                </div>
                <FreeOsmMap
                  center={userPoint}
                  selectedPoint={userPoint}
                  markers={providerMapMarkers}
                  heightClass="h-60"
                />
              </div>
            )}

            {openedServiceProviders.length === 0 ? (
              <div className="rounded-2xl bg-white border border-dashed border-slate-300 py-14 px-6 text-center space-y-3">
                <p className="text-base sm:text-lg font-semibold text-slate-800">
                  {t(lang, 'noWorkerJoined')}
                </p>
                {selectedSubOption && (
                  <button
                    type="button"
                    onClick={() => setSelectedSubOption(null)}
                    className="min-h-[42px] px-4 rounded-xl bg-white border border-slate-300 hover:border-emerald-700 text-slate-800 text-sm font-semibold cursor-pointer"
                  >
                    {t(lang, 'showAll')}
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
                {openedServiceProviders.map((prov, idx) => renderProviderCard(prov, idx + 1))}
              </div>
            )}
          </>
        )}

        {renderBookingModal()}
      </div>
    );
  }

  /* ============================================================================
     LEVEL LIVE: ORDERED LIVE-ONLY SERVICES OR VEHICLES DIRECTORY
     (Identical to Home Screen's "आपके गाँव के सभी जुड़े सेवा लाइव हैं" view)
  ============================================================================ */
  if (showModeLiveView) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setShowModeLiveView(false)}
              className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>
                {mode === 'services' ? t(lang, 'backServicesLabel') : t(lang, 'backVehiclesLabel')}
              </span>
            </button>

            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              {mode === 'services'
                ? isHi
                  ? 'आपके गाँव की सभी जुड़ी सेवाएं लाइव हैं'
                  : 'All Joined Village Services Are Live'
                : isHi
                ? 'आपके गाँव के सभी जुड़े वाहन लाइव हैं'
                : 'All Joined Village Vehicles Are Live'}
            </h1>

            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-700 text-white font-bold font-mono tabular-nums">
                <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse" />
                <span>
                  {isHi
                    ? `कुल लाइव: ${modeLiveDirectory.totalLiveCount}`
                    : `Total Live: ${modeLiveDirectory.totalLiveCount}`}
                </span>
              </span>
              {modeLiveDirectory.sections.length > 0 && (
                <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-semibold font-mono tabular-nums">
                  {isHi
                    ? `लाइव श्रेणियाँ: ${modeLiveDirectory.sections.length}`
                    : `Live Categories: ${modeLiveDirectory.sections.length}`}
                </span>
              )}
            </div>
          </div>
        </div>

        {modeLiveDirectory.sections.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-2">
            <p className="text-base font-bold text-slate-800">
              {mode === 'services'
                ? isHi
                  ? 'अभी कोई सेवा लाइव नहीं जुड़ी है।'
                  : 'No services are live yet.'
                : isHi
                ? 'अभी कोई वाहन लाइव नहीं जुड़ा है।'
                : 'No vehicles are live yet.'}
            </p>
            <p className="text-xs text-slate-500">
              {mode === 'services'
                ? isHi
                  ? 'जैसे ही कोई सेवा प्रदाता जुड़ेंगे, वे यहाँ क्रम से लाइव दिखेंगे।'
                  : 'As soon as service providers join, they will appear live here in order.'
                : isHi
                ? 'जैसे ही कोई वाहन चालक या डिलीवरी पार्टनर जुड़ेंगे, वे यहाँ क्रम से लाइव दिखेंगे।'
                : 'As soon as vehicle drivers or delivery partners join, they will appear live here in order.'}
            </p>
          </div>
        ) : (
          <div className="space-y-7">
            {modeLiveDirectory.sections.map((section) => (
              <section key={section.key} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-lg bg-emerald-700 text-white text-xs font-bold font-mono tabular-nums shrink-0">
                      {isHi ? `क्रम #${section.sectionOrder}` : `#${section.sectionOrder}`}
                    </span>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                      {isHi ? section.titleHi : section.titleEn}
                    </h2>
                  </div>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 font-mono tabular-nums shrink-0">
                    {isHi ? `${section.items.length} लाइव` : `${section.items.length} live`}
                  </span>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
                  {section.items.map(({ provider, serialNumber, fallbackPhoto }) => (
                    <CircularShopIconCard
                      key={provider.id}
                      shop={provider}
                      lang={lang}
                      serialNumber={serialNumber}
                      fallbackPhoto={fallbackPhoto}
                      onSelect={openProviderDetail}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {renderBookingModal()}
      </div>
    );
  }

  /* ============================================================================
     LEVEL 1: MAIN CATEGORY GRID
     - Vehicles Mode: Live Vehicles Card + "राइडर (Rider)" & "डिलीवरी पार्टनर (Delivery Partner)"
     - Services Mode: Live Services Card + Local Service Categories (100% Indian real photos)
  ============================================================================ */
  const renderModeLiveCategoryCard = () => (
    <button
      type="button"
      onClick={() => {
        setShowModeLiveView(true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
      className="group rounded-2xl bg-white border-2 border-emerald-600/80 hover:border-emerald-700 overflow-hidden text-left flex flex-col transition-all duration-150 hover:-translate-y-0.5 shadow-xs cursor-pointer"
    >
      <div className="aspect-4/3 w-full overflow-hidden bg-gradient-to-br from-emerald-50 via-white to-emerald-100/70 border-b border-emerald-100 p-3 flex flex-col items-center justify-center gap-2.5">
        {modeLiveDirectory.previewAccounts.length > 0 ? (
          <div className="flex items-center justify-center -space-x-2">
            {modeLiveDirectory.previewAccounts.map(({ provider, fallbackPhoto }) => {
              const thumb = provider.photo || fallbackPhoto;
              const label = provider.serviceProfile?.serviceTitle || provider.name;
              return (
                <div
                  key={provider.id}
                  className="w-10 h-10 sm:w-12 sm:h-12 rounded-full overflow-hidden border-2 border-white bg-emerald-100 ring-2 ring-emerald-600/40 flex items-center justify-center shrink-0"
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={label}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-sm sm:text-base font-bold text-emerald-800">
                      {label.slice(0, 1) || 'स'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-emerald-100 border-2 border-emerald-600/60 flex items-center justify-center">
            {mode === 'vehicles' ? (
              <Truck className="w-6 h-6 sm:w-7 sm:h-7 text-emerald-700" />
            ) : (
              <Briefcase className="w-6 h-6 sm:w-7 sm:h-7 text-emerald-700" />
            )}
          </div>
        )}

        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-700 text-white text-xs sm:text-sm font-bold font-mono tabular-nums shadow-xs">
          <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse" />
          <span>
            {isHi
              ? `कुल ${modeLiveDirectory.totalLiveCount} लाइव`
              : `${modeLiveDirectory.totalLiveCount} Live`}
          </span>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-2">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-emerald-950 group-hover:text-emerald-800 transition-colors leading-snug">
            {mode === 'services'
              ? isHi
                ? 'आपके गाँव की सभी जुड़ी सेवाएं लाइव हैं'
                : 'All Joined Village Services Are Live'
              : isHi
              ? 'आपके गाँव के सभी जुड़े वाहन लाइव हैं'
              : 'All Joined Village Vehicles Are Live'}
          </h3>
          <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-[11px] sm:text-xs font-bold text-emerald-900 font-mono tabular-nums">
            {mode === 'services'
              ? isHi
                ? `कुल लाइव सेवाएं: ${modeLiveDirectory.totalLiveCount}`
                : `Total live services: ${modeLiveDirectory.totalLiveCount}`
              : isHi
              ? `कुल लाइव वाहन: ${modeLiveDirectory.totalLiveCount}`
              : `Total live vehicles: ${modeLiveDirectory.totalLiveCount}`}
          </div>
          <p className="text-xs text-slate-600 mt-1 line-clamp-2">
            {mode === 'services'
              ? isHi
                ? 'क्रम से केवल जुड़ी व लाइव सेवाएं देखें'
                : 'View only joined & live services in order'
              : isHi
              ? 'क्रम से केवल जुड़े व लाइव वाहन देखें'
              : 'View only joined & live vehicles in order'}
          </p>
        </div>
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span className="font-mono tabular-nums">
            {isHi
              ? `${modeLiveDirectory.sections.length} श्रेणियाँ लाइव`
              : `${modeLiveDirectory.sections.length} categories live`}
          </span>
          <span className="inline-flex items-center gap-1 font-bold text-emerald-800">
            <span>{t(lang, 'openInside')}</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
          </span>
        </div>
      </div>
    </button>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header with Prominent Top Back Button */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="space-y-2.5">
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{t(lang, 'backHomeLabel')}</span>
            </button>
          )}
          <div className="flex items-start gap-3">
            {mode === 'vehicles' && (
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-emerald-50 border-2 border-emerald-600/80 shadow-xs flex items-center justify-center shrink-0 mt-0.5">
                <Truck className="w-5 h-5 text-emerald-700" />
              </div>
            )}
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
                {mode === 'services' ? t(lang, 'servicesHeading') : t(lang, 'vehiclesHeading')}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                {mode === 'services' ? t(lang, 'servicesSub') : t(lang, 'vehiclesSub')}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Category Cards Section */}
      <section className="space-y-5">
        {providerMapMarkers.length > 0 && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowMap((v) => !v)}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                showMap
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-600'
              }`}
            >
              <Map className="w-4 h-4" />
              <span>
                {showMap
                  ? isHi
                    ? 'मैप बंद करें'
                    : 'Hide Map'
                  : isHi
                  ? 'मैप पर देखें'
                  : 'View on Map'}
              </span>
            </button>
          </div>
        )}

        {searchQuery.trim() && matchedSearchModeProviders.length > 0 && (
          <div className="space-y-3 pb-4 border-b border-slate-200">
            <h2 className="text-lg font-bold text-slate-900">
              {isHi
                ? `"${searchQuery}" से जुड़े सेवा प्रदाता (${matchedSearchModeProviders.length})`
                : `Matching Providers for "${searchQuery}" (${matchedSearchModeProviders.length})`}
            </h2>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
              {matchedSearchModeProviders.map((prov, idx) => renderProviderCard(prov, idx + 1))}
            </div>
          </div>
        )}

        {mode === 'vehicles' ? (
          /* Live Vehicles Card + "राइडर (Rider)" & "डिलीवरी पार्टनर (Delivery Partner)" — Home-Screen Style Grid & Circular Icon Small Badges */
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-5">
            {!searchQuery.trim() && renderModeLiveCategoryCard()}
            {VEHICLE_MAIN_GROUPS.map((group) => {
              const label = getVehicleGroupLabel(group.id);
              const desc = isBho ? group.shortDescBho : isHi ? group.shortDescHi : group.shortDescEn;
              const liveGroupCount = modeProviders.filter((p) =>
                providerBelongsToVehicleGroup(p, group.id)
              ).length;
              const groupCount = Math.max(
                vehicleGroupRegisteredCounts[group.id] ?? 0,
                liveGroupCount
              );
              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => openVehicleGroup(group.id)}
                  className="group rounded-2xl overflow-hidden text-left flex flex-col border border-slate-200 hover:border-emerald-700 transition-all cursor-pointer bg-white shadow-xs hover:shadow-md"
                >
                  {/* Clean Authentic Indian Real Photograph — Strictly ZERO Text Inside Photo */}
                  <div className="aspect-4/3 w-full overflow-hidden bg-slate-100 border-b border-slate-100">
                    {renderPhoto(
                      `main_${group.id}`,
                      group.photo,
                      group.defaultRegisterCategory,
                      label,
                      'w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200'
                    )}
                  </div>

                  {/* Clear Hindi Name + Home-Screen Style Small Circular Icon Badge Strictly Below Photo */}
                  <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-2.5">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="relative shrink-0">
                          <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-full overflow-hidden border-2 border-emerald-600/80 bg-emerald-50 shadow-xs flex items-center justify-center">
                            {renderPhoto(
                              `main_badge_${group.id}`,
                              group.photo,
                              group.defaultRegisterCategory,
                              label,
                              'w-full h-full object-cover'
                            )}
                          </span>
                          {groupCount > 0 && (
                            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-600 border-[1.5px] border-white" />
                          )}
                        </span>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-emerald-800 leading-snug min-w-0">
                          {label}
                        </h3>
                      </div>
                      <div className="inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-[11px] sm:text-xs font-bold text-emerald-900 font-mono tabular-nums">
                        {isHi
                          ? `जुड़े वाहन: ${groupCount}`
                          : `Registered vehicles: ${groupCount}`}
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                        {desc}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span className="text-[11px] sm:text-xs font-semibold text-emerald-800 truncate">
                        {groupCount > 0
                          ? isBho
                            ? `${groupCount} जुड़ल बाड़ें`
                            : isHi
                            ? `${groupCount} जुड़े हैं`
                            : `${groupCount} joined`
                          : isBho
                          ? `${group.vehicles.length} विकल्प`
                          : isHi
                          ? `${group.vehicles.length} गाड़ियाँ`
                          : `${group.vehicles.length} options`}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-emerald-800 shrink-0">
                        <span>{t(lang, 'openInside')}</span>
                        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          /* Services Mode: Clean Local Services Grid (Zero Duplicates — Rider & Delivery live in वाहन tab) */
          <div className="space-y-6">
            {filteredServiceCatIds.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {!searchQuery.trim() && renderModeLiveCategoryCard()}
                {filteredServiceCatIds.map((catId) => {
                  const meta = EMPLOYEE_ROLES.find((r) => r.id === catId);
                  if (!meta) return null;
                  const liveCatCount = modeProviders.filter((p) => p.employeeCategory === catId).length;
                  const catCount = Math.max(serviceRegisteredCounts[catId] ?? 0, liveCatCount);
                  const label = getCategoryCardLabel(catId, meta.labelHi, meta.labelEn);
                  return (
                    <button
                      key={catId}
                      type="button"
                      onClick={() => openServiceCategory(catId)}
                      className="group rounded-2xl overflow-hidden text-left flex flex-col border border-slate-200 hover:border-emerald-700 transition-all cursor-pointer bg-white shadow-xs hover:shadow-md"
                    >
                      <div className="aspect-4/3 w-full overflow-hidden bg-slate-100 border-b border-slate-100">
                        {renderRolePhoto(
                          catId,
                          label,
                          'w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200'
                        )}
                      </div>

                      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <div className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-emerald-800 leading-snug">
                            {label}
                          </div>
                          <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-[11px] sm:text-xs font-bold text-emerald-900 font-mono tabular-nums">
                            {isHi
                              ? `जुड़े सेवा प्रदाता: ${catCount}`
                              : `Registered providers: ${catCount}`}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                          <span className="font-semibold text-slate-600">
                            {catCount > 0
                              ? isBho
                                ? `${catCount} जुड़ल बाड़ें`
                                : isHi
                                ? `${catCount} जुड़े हैं`
                                : `${catCount} joined`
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
              </div>
            )}
          </div>
        )}
      </section>

      {showMap && providerMapMarkers.length > 0 && (
        <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-900">
              {isHi
                ? 'मुफ्त OpenStreetMap नक्शा — हरा पिन: आपकी लोकेशन · नारंगी पिन: सेवा प्रदाता / वाहन'
                : 'Free OpenStreetMap — Green pin: your location · Orange pins: providers / vehicles'}
            </span>
            <span className="font-mono tabular-nums text-emerald-800">
              {userPoint.lat.toFixed(4)}, {userPoint.lng.toFixed(4)}
            </span>
          </div>
          <FreeOsmMap
            center={userPoint}
            selectedPoint={userPoint}
            markers={providerMapMarkers}
            heightClass="h-60"
          />
        </div>
      )}

      {renderBookingModal()}
    </div>
  );
};
