import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Crosshair,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MapPin,
  Phone,
  QrCode,
  ShieldAlert,
  Store,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import {
  BOYS_SALON_SUB_OPTIONS,
  EMPLOYEE_ROLES,
  INDIA_STATES_DISTRICTS,
  INITIAL_SHOP_CATEGORIES,
  LABOUR_SUB_OPTIONS,
  MECHANIC_SUB_OPTIONS,
  SHOP_SUB_OPTIONS_MAP,
  TUITION_SUB_OPTIONS,
  VEHICLE_MAIN_GROUPS,
} from '../data/constants';
import { apiRequest, setInMemoryToken } from '../utils/api';
import { isAadhaarPhotoAllowedCategory } from '../utils/contactWindow';
import {
  cleanDistrictLabel,
  matchIndianStateKey,
  reverseGeocodeFree,
} from '../utils/geo';
import { compareHomeOrderRank, type HomeOrderableInput } from '../utils/homeOrdering';
import { isIndicLanguage } from '../utils/i18n';
import type { EmployeeCategory, Language, ShopCategory, UserAccount } from '../types';

const RIDER_SUB_OPTIONS = VEHICLE_MAIN_GROUPS.find((g) => g.id === 'rider')?.vehicles || [];
const DELIVERY_SUB_OPTIONS = VEHICLE_MAIN_GROUPS.find((g) => g.id === 'delivery_partner')?.vehicles || [];

interface AuthModalProps {
  lang: Language;
  categories?: ShopCategory[];
  initialMode?: 'login' | 'register';
  initialRole?: 'customer' | 'employee';
  loginOnly?: boolean;
  customerOnly?: boolean;
  onClose: () => void;
  onSuccess: (user: UserAccount) => void;
  onSwitchToRegister?: () => void;
  intentNotice?: string | null;
}

// 7 non-duplicate local services + single Rider + single Delivery = 9 non-shop entries (+ 24 shops = 33 exact categories!)
const NON_SHOP_33_ENTRIES: {
  key: string;
  empCat: EmployeeCategory;
  labelHi: string;
  labelEn: string;
  group: 'service' | 'vehicle';
}[] = [
  { key: 'svc_boys_salon', empCat: 'boys_salon', labelHi: 'लड़कों का सैलून', labelEn: 'Boys Salon', group: 'service' },
  { key: 'svc_goat_herder', empCat: 'goat_herder', labelHi: 'बकरी चरवाहा', labelEn: 'Goat Herder', group: 'service' },
  { key: 'svc_cow_herder', empCat: 'cow_herder', labelHi: 'गाय चरवाहा', labelEn: 'Cow Herder', group: 'service' },
  { key: 'svc_labour', empCat: 'labour', labelHi: 'मज़दूर', labelEn: 'Daily Labour', group: 'service' },
  { key: 'svc_mechanic', empCat: 'mechanic', labelHi: 'मैकेनिक', labelEn: 'Mechanic', group: 'service' },
  { key: 'svc_tuition', empCat: 'tuition_teacher', labelHi: 'ट्यूशन टीचर', labelEn: 'Tuition Teacher', group: 'service' },
  { key: 'svc_lawyer', empCat: 'lawyer', labelHi: 'वकील', labelEn: 'Lawyer / Advocate', group: 'service' },
  { key: 'svc_thela_rental', empCat: 'thela_rental', labelHi: 'ठेला किराए पर देने वाला', labelEn: 'Thela / Handcart Rental', group: 'service' },
  { key: 'svc_wedding_tent_house', empCat: 'wedding_tent_house', labelHi: 'शादी में टेंट हाउस लगाने वाला', labelEn: 'Wedding Tent House Setup', group: 'service' },
  { key: 'svc_wedding_cook', empCat: 'wedding_cook', labelHi: 'शादी में खाना बनाने वाला', labelEn: 'Wedding Cook / Halwai', group: 'service' },
  { key: 'svc_catering_labour', empCat: 'catering_labour', labelHi: 'कैटरिंग मज़दूर', labelEn: 'Catering Worker / Staff', group: 'service' },
  { key: 'svc_thela_delivery', empCat: 'thela_delivery', labelHi: 'ठेले से सामान डिलीवरी करने वाला', labelEn: 'Thela Goods Delivery', group: 'service' },
  { key: 'svc_jcb_machine', empCat: 'jcb_machine', labelHi: 'जेसीबी मशीन बुलवाना', labelEn: 'JCB Machine Service', group: 'service' },
  { key: 'svc_borewell_machine', empCat: 'borewell_machine', labelHi: 'बोरवेल मशीन', labelEn: 'Borewell Drilling Machine', group: 'service' },
  { key: 'svc_doctor', empCat: 'doctor', labelHi: 'डॉक्टर', labelEn: 'Doctor / Clinic', group: 'service' },
  { key: 'svc_other', empCat: 'other_provider', labelHi: 'अन्य सेवा प्रदाता', labelEn: 'Other Service Provider', group: 'service' },
  { key: 'veh_rider', empCat: 'vehicle_driver', labelHi: 'राइडर', labelEn: 'Rider', group: 'vehicle' },
  { key: 'veh_delivery', empCat: 'delivery_partner', labelHi: 'डिलीवरी', labelEn: 'Delivery', group: 'vehicle' },
];

function compressImageFile(file: File, maxDim = 900): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('फ़ोटो पढ़ने में समस्या आई'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(String(reader.result || ''));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const AuthModal: React.FC<AuthModalProps> = ({
  lang,
  categories,
  initialMode = 'login',
  initialRole = 'customer',
  loginOnly = false,
  customerOnly = false,
  onClose,
  onSuccess,
  onSwitchToRegister,
  intentNotice,
}) => {
  const isHi = isIndicLanguage(lang);
  const [mode, setMode] = useState<'login' | 'register'>(loginOnly ? 'login' : initialMode);
  const [role, setRole] = useState<'customer' | 'employee'>(customerOnly ? 'customer' : initialRole);
  const effectiveRole: 'customer' | 'employee' = customerOnly ? 'customer' : role;

  useEffect(() => {
    setMode(loginOnly ? 'login' : initialMode);
    setRole(customerOnly ? 'customer' : initialRole);
    setError(null);
  }, [loginOnly, initialMode, initialRole, customerOnly]);

  // Shared credentials
  const [mobile, setMobile] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [showForgotInfo, setShowForgotInfo] = useState(false);

  // Registration basic profile & simplified address
  const [name, setName] = useState('');
  const [stateName, setStateName] = useState(Object.keys(INDIA_STATES_DISTRICTS)[0]);
  const [district, setDistrict] = useState('');
  const [village, setVillage] = useState('');
  const [wardHouseNo, setWardHouseNo] = useState('');
  const [landmark, setLandmark] = useState('');
  const [pincode, setPincode] = useState('');
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);

  // Employee 33-category selection
  const shopCats = useMemo(() => {
    const src = categories && categories.length > 0 ? categories : INITIAL_SHOP_CATEGORIES;
    const seen = new Set<string>();
    return src.filter((c) => {
      if (!c?.id || seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
  }, [categories]);

  // Unified option list sorted in the EXACT same 1 -> 6 sequence as Home Screen
  const all33Options = useMemo(() => {
    const shopItems = shopCats.map((c) => ({
      key: `shop:${c.id}`,
      empCat: 'shopkeeper' as EmployeeCategory,
      shopCatId: c.id,
      labelHi: c.nameHi,
      labelEn: c.nameEn,
      group: 'shop' as const,
      homeOrderInput: {
        kind: 'shop' as const,
        id: c.id,
        textHi: `${c.nameHi} ${c.sampleDescriptionHi || ''}`,
        textEn: `${c.nameEn} ${c.sampleDescriptionEn || ''}`,
      } as HomeOrderableInput,
    }));
    const otherItems = NON_SHOP_33_ENTRIES.map((n) => ({
      key: n.key,
      empCat: n.empCat,
      shopCatId: '',
      labelHi: n.labelHi,
      labelEn: n.labelEn,
      group: n.group,
      homeOrderInput: {
        kind: n.group === 'vehicle' ? ('vehicle' as const) : ('service' as const),
        id:
          n.group === 'vehicle'
            ? n.key === 'veh_rider'
              ? 'home_rider'
              : 'home_delivery_partner'
            : n.empCat,
        textHi: n.labelHi,
        textEn: n.labelEn,
      } as HomeOrderableInput,
    }));
    return [...shopItems, ...otherItems].sort((a, b) =>
      compareHomeOrderRank(a.homeOrderInput, b.homeOrderInput)
    );
  }, [shopCats]);

  const [selectedChoiceKey, setSelectedChoiceKey] = useState<string>('shop:kirana');
  const [customCategoryName, setCustomCategoryName] = useState('');
  const [shopName, setShopName] = useState('');
  const [rateAmount, setRateAmount] = useState('150');
  const [riderVehicleId, setRiderVehicleId] = useState<string>(RIDER_SUB_OPTIONS[0]?.id || 'rider_bike');
  const [deliveryVehicleId, setDeliveryVehicleId] = useState<string>(DELIVERY_SUB_OPTIONS[0]?.id || 'delivery_bike');
  const [mechanicSubLabels, setMechanicSubLabels] = useState<string[]>([MECHANIC_SUB_OPTIONS[0].labelHi]);
  const [tuitionSubLabels, setTuitionSubLabels] = useState<string[]>([TUITION_SUB_OPTIONS[0].labelHi]);
  const [labourSubLabels, setLabourSubLabels] = useState<string[]>([LABOUR_SUB_OPTIONS[0].labelHi]);
  const [boysSalonSubLabels, setBoysSalonSubLabels] = useState<string[]>([BOYS_SALON_SUB_OPTIONS[0].labelHi]);
  const [shopSubLabels, setShopSubLabels] = useState<string[]>([]);

  // Strict Aadhaar Card Photo ONLY for Rider & Delivery Man (NEVER Aadhaar Number!)
  const [aadhaarPhoto, setAadhaarPhoto] = useState('');

  // Optional Payment QR Code Photo during employee registration
  const [qrImage, setQrImage] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedOption = useMemo(
    () => all33Options.find((o) => o.key === selectedChoiceKey) || all33Options[0],
    [all33Options, selectedChoiceKey]
  );

  const isCustomMode = selectedChoiceKey === '__custom__';
  const isShopSelected = !isCustomMode && selectedOption?.group === 'shop';
  const activeShopSubOptions = isShopSelected && selectedOption?.shopCatId
    ? SHOP_SUB_OPTIONS_MAP[selectedOption.shopCatId] || null
    : null;
  const isRiderSelected = !isCustomMode && selectedChoiceKey === 'veh_rider';
  const isDeliverySelected = !isCustomMode && selectedChoiceKey === 'veh_delivery';
  const isLabourSelected = !isCustomMode && selectedChoiceKey === 'svc_labour';
  const isBoysSalonSelected = !isCustomMode && selectedChoiceKey === 'svc_boys_salon';
  const isMechanicSelected = !isCustomMode && selectedChoiceKey === 'svc_mechanic';
  const isTuitionSelected = !isCustomMode && selectedChoiceKey === 'svc_tuition';

  // Resolve exact backend EmployeeCategory
  const resolvedEmployeeCategory: EmployeeCategory = useMemo(() => {
    if (isCustomMode) return 'other_provider';
    if (isRiderSelected) {
      const opt = RIDER_SUB_OPTIONS.find((v) => v.id === riderVehicleId);
      return opt?.registerCategory || 'vehicle_driver';
    }
    if (isDeliverySelected) {
      const opt = DELIVERY_SUB_OPTIONS.find((v) => v.id === deliveryVehicleId);
      return opt?.registerCategory || 'delivery_partner';
    }
    return selectedOption?.empCat || 'shopkeeper';
  }, [isCustomMode, isRiderSelected, isDeliverySelected, riderVehicleId, deliveryVehicleId, selectedOption]);

  const showAadhaarPhotoField =
    effectiveRole === 'employee' && isAadhaarPhotoAllowedCategory(resolvedEmployeeCategory);

  const handleStateChange = (nextState: string) => {
    setStateName(nextState);
  };

  const handleFillAddressFromGPS = () => {
    if (!navigator.geolocation) {
      setGpsStatus({
        type: 'error',
        text: isHi
          ? 'आपके फ़ोन/ब्राउज़र में GPS उपलब्ध नहीं है — कृपया नीचे राज्य और ज़िला चुनें।'
          : 'GPS is not available on this device — please select state and district below.',
      });
      return;
    }

    setGpsLoading(true);
    setGpsStatus({
      type: 'info',
      text: isHi
        ? 'फ़ोन की मुफ़्त GPS लोकेशन से पता निकाला जा रहा है...'
        : 'Fetching your address from free phone GPS...',
    });

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setGpsCoords({ lat, lng });

        const detected = await reverseGeocodeFree(lat, lng);
        setGpsLoading(false);

        if (!detected) {
          setGpsStatus({
            type: 'info',
            text: isHi
              ? 'GPS लोकेशन सेव हो गई है — कृपया नीचे राज्य, ज़िला और गाँव/शहर चुन लें।'
              : 'GPS coordinates saved — please pick your state, district & village/city below.',
          });
          return;
        }

        const allStateKeys = Object.keys(INDIA_STATES_DISTRICTS);
        const matchedState = detected.state ? matchIndianStateKey(detected.state, allStateKeys) : null;
        if (matchedState) {
          setStateName(matchedState);
        }

        if (detected.district) {
          setDistrict(cleanDistrictLabel(detected.district) || detected.district);
        }

        if (detected.village) {
          setVillage(detected.village);
        }
        if (detected.pincode) {
          setPincode(detected.pincode);
        }
        if (detected.landmark && !landmark.trim()) {
          setLandmark(detected.landmark);
        }

        setGpsStatus({
          type: 'success',
          text: isHi
            ? 'आपकी वर्तमान लोकेशन से पता अपने आप भर गया है — ज़रूरत हो तो आप नीचे बदलाव कर सकते हैं।'
            : 'Address auto-filled from your current location — you can edit any field below.',
        });
      },
      (err) => {
        setGpsLoading(false);
        const denied = err?.code === 1;
        setGpsStatus({
          type: 'error',
          text: denied
            ? isHi
              ? 'लोकेशन अनुमति नहीं मिली — कृपया फ़ोन की लोकेशन चालू करें या नीचे राज्य व ज़िला चुनें।'
              : 'Location permission denied — allow location or pick state & district below.'
            : isHi
            ? 'अभी लोकेशन नहीं मिल पाई — कृपया नीचे राज्य, ज़िला, गाँव और पिनकोड आसानी से भरें।'
            : 'Could not detect location right now — please fill state, district & village below.',
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiRequest<{ user: UserAccount; token?: string }>('/api/auth/login', {
          method: 'POST',
          body: { mobile: mobile.trim(), pin: pin.trim() },
        });
        if (res.token) setInMemoryToken(res.token);
        onSuccess(res.user);
        return;
      }

      // Registration flow
      if (name.trim().length < 2) {
        setError(isHi ? 'कृपया अपना पूरा नाम लिखें' : 'Please enter your full name');
        setLoading(false);
        return;
      }
      if (!district.trim()) {
        setError(isHi ? 'कृपया अपना ज़िला लिखें' : 'Please write your district');
        setLoading(false);
        return;
      }
      if (effectiveRole === 'employee' && isCustomMode && customCategoryName.trim().length < 2) {
        setError(isHi ? 'कृपया अपनी श्रेणी का नाम लिखें' : 'Please write your category name');
        setLoading(false);
        return;
      }

      const cleanDistrict = district.trim();
      const payload: Record<string, any> = {
        name: name.trim(),
        mobile: mobile.trim(),
        pin: pin.trim(),
        role: effectiveRole,
        address: {
          state: stateName,
          district: cleanDistrict,
          city: village.trim() || cleanDistrict,
          village: village.trim() || cleanDistrict || stateName,
          street: wardHouseNo.trim() || undefined,
          landmark: landmark.trim() || undefined,
          pincode: pincode.trim() || undefined,
          lat: gpsCoords?.lat,
          lng: gpsCoords?.lng,
          gpsCoords: gpsCoords ? `${gpsCoords.lat}, ${gpsCoords.lng}` : undefined,
        },
      };

      if (effectiveRole === 'employee') {
        payload.employeeCategory = resolvedEmployeeCategory;
        if (customCategoryName.trim().length >= 2) {
          payload.customCategoryName = customCategoryName.trim();
        }

        if (isShopSelected) {
          const validShopSubSet = activeShopSubOptions
            ? activeShopSubOptions
                .map((s) => s.labelHi)
                .filter((lbl) => shopSubLabels.includes(lbl))
            : [];
          const finalShopSubs =
            activeShopSubOptions && validShopSubSet.length === 0
              ? [activeShopSubOptions[0].labelHi]
              : validShopSubSet;
          payload.shopProfile = {
            shopName: shopName.trim() || `${name.trim()} स्टोर`,
            categoryId: selectedOption?.shopCatId || 'kirana',
            openTime: '08:00',
            closeTime: '21:00',
            deliveryArea: village.trim() || district || 'आसपास का क्षेत्र',
            codEnabled: true,
            subTypes: finalShopSubs.length > 0 ? finalShopSubs : undefined,
          };
        } else {
          const riderMeta = RIDER_SUB_OPTIONS.find((v) => v.id === riderVehicleId);
          const delMeta = DELIVERY_SUB_OPTIONS.find((v) => v.id === deliveryVehicleId);
          const roleMeta = EMPLOYEE_ROLES.find((r) => r.id === resolvedEmployeeCategory);
          const vehicleLabel = isRiderSelected
            ? riderMeta?.labelHi
            : isDeliverySelected
            ? delMeta?.labelHi
            : undefined;
          const chosenSubTypes = vehicleLabel
            ? [vehicleLabel]
            : isBoysSalonSelected
            ? boysSalonSubLabels
            : isLabourSelected
            ? labourSubLabels
            : isMechanicSelected
            ? mechanicSubLabels
            : isTuitionSelected
            ? tuitionSubLabels
            : [];
          const primarySubLabel = chosenSubTypes[0];
          payload.serviceProfile = {
            serviceTitle:
              customCategoryName.trim() ||
              (vehicleLabel
                ? `${vehicleLabel} (${name.trim()})`
                : primarySubLabel
                ? `${primarySubLabel} (${name.trim()})`
                : roleMeta?.labelHi || name.trim()),
            subTypes: chosenSubTypes,
            classes: isTuitionSelected ? tuitionSubLabels : undefined,
            vehicleType: vehicleLabel,
            rateAmount: Math.max(0, Number(rateAmount) || 100),
            rateUnit: isRiderSelected || isDeliverySelected ? 'per_trip' : isTuitionSelected ? 'per_month' : isLabourSelected ? 'per_day' : 'per_visit',
            timings: '08:00 - 20:00',
          };
        }

        if (showAadhaarPhotoField && aadhaarPhoto) {
          payload.privateDocs = { aadhaarPhoto };
        }

        if (qrImage) {
          payload.bankUpi = {
            accountHolder: name.trim(),
            qrImage,
          };
        }
      }

      const res = await apiRequest<{ user: UserAccount; token?: string }>('/api/auth/register', {
        method: 'POST',
        body: payload,
      });
      if (res.token) setInMemoryToken(res.token);
      onSuccess(res.user);
    } catch (err: any) {
      setError(err.message || (isHi ? 'प्रक्रिया में समस्या आई' : 'Request failed'));
    } finally {
      setLoading(false);
    }
  };

  const screenTitle = customerOnly
    ? mode === 'login'
      ? isHi
        ? 'ग्राहक अकाउंट लॉग-इन'
        : 'Customer Account Login'
      : isHi
      ? 'नया ग्राहक अकाउंट बनाएँ'
      : 'Create Customer Account'
    : mode === 'login'
    ? isHi
      ? 'पहले से जुड़े हैं — लॉगिन करें'
      : 'Already Joined — Login'
    : effectiveRole === 'customer'
    ? isHi
      ? 'ग्राहक जोड़ें'
      : 'Add Customer'
    : isHi
    ? 'दुकान जोड़ें'
    : 'Add Shop';

  return (
    <div className="fixed inset-0 z-50 w-full h-[100dvh] bg-white flex flex-col overflow-hidden">
      {/* Full-Width Sticky Top Bar with Prominent ← वापस / Back Button */}
      <header className="w-full bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>{isHi ? 'वापस / Back' : 'Back'}</span>
          </button>
          <div className="min-w-0">
            <h2 className="text-base sm:text-xl font-bold text-slate-900 truncate">{screenTitle}</h2>
            <p className="text-xs text-slate-500 truncate">
              {isHi
                ? 'दफाई बाज़ार · 10 अंकों का मोबाइल नंबर और 4 अंकों का पासवर्ड'
                : 'DafaiBazaar · 10-digit mobile + 4-digit PIN'}
            </p>
          </div>
        </div>
      </header>

      {/* 100% Full-Width & Full-Height Scrollable Form Area */}
      <div className="flex-1 w-full overflow-y-auto bg-white">
        <form
          onSubmit={handleSubmit}
          className="w-full min-h-full px-4 sm:px-8 lg:px-12 py-6 sm:py-8 space-y-5"
        >
          {intentNotice && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 font-medium">
              {intentNotice}
            </div>
          )}

          {customerOnly && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`min-h-[44px] px-3 rounded-lg text-sm font-bold transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isHi ? 'ग्राहक लॉग-इन' : 'Customer Login'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`min-h-[44px] px-3 rounded-lg text-sm font-bold transition-colors cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isHi ? 'नया ग्राहक अकाउंट' : 'New Customer Account'}
              </button>
            </div>
          )}

          {mode === 'register' && (
            <>
              {/* Name */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isHi ? 'पूरा नाम *' : 'Full Name *'}
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={isHi ? 'अपना पूरा नाम लिखें' : 'Enter your full name'}
                    className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
            </>
          )}

          {/* Mobile & 4-Digit PIN */}
          <div className={mode === 'register' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-4'}>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isHi ? '10 अंकों का मोबाइल नंबर *' : '10-Digit Mobile Number *'}
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder={isHi ? '10 अंकों का मोबाइल नंबर' : '10-digit mobile number'}
                  className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 font-mono tabular-nums text-base"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isHi ? '4 अंकों का पासवर्ड (PIN) *' : '4-Digit PIN *'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder={isHi ? '4 अंकों का PIN' : '4-digit PIN'}
                  className="w-full min-h-[44px] pl-10 pr-11 rounded-xl border border-slate-300 font-mono tabular-nums text-base tracking-widest"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((s) => !s)}
                  aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  className="absolute right-2 top-1 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {mode === 'register' && (
            <>
              {/* Easy Low-Typing Address Form: One-Tap Free GPS + 5 Simple Boxes */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5 space-y-4">
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleFillAddressFromGPS}
                    disabled={gpsLoading}
                    className="w-full min-h-[50px] px-4 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-70 text-white font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
                  >
                    {gpsLoading ? (
                      <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                    ) : (
                      <Crosshair className="w-5 h-5 shrink-0" />
                    )}
                    <span>
                      {gpsLoading
                        ? isHi
                          ? 'लोकेशन से पता भरा जा रहा है...'
                          : 'Detecting address from GPS...'
                        : isHi
                        ? '📍 अपनी वर्तमान लोकेशन से पता भरें'
                        : '📍 Fill Address from My Current Location'}
                    </span>
                  </button>

                  {gpsStatus && (
                    <p
                      className={`text-xs font-medium px-3 py-2 rounded-lg border ${
                        gpsStatus.type === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : gpsStatus.type === 'error'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {gpsStatus.text}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* 1. राज्य (Dropdown) */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      {isHi ? 'राज्य *' : 'State *'}
                    </label>
                    <select
                      value={stateName}
                      onChange={(e) => handleStateChange(e.target.value)}
                      className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900"
                    >
                      {Object.keys(INDIA_STATES_DISTRICTS).map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 2. ज़िला (केवल खुद लिखने का विकल्प + 1-District Clarity Note) */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      {isHi ? 'ज़िला *' : 'District *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      placeholder={isHi ? 'अपना ज़िला लिखें' : 'Write your district'}
                      className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
                    />
                    <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                      {isHi
                        ? 'ज़िला एक ही होगा — जहाँ आप, आपकी दुकान या सेवा वास्तव में स्थित है, वही वास्तविक ज़िला लिखें।'
                        : 'Enter only the single actual district where you, your shop, or service is located.'}
                    </p>
                  </div>

                  {/* 3. गाँव / शहर */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      {isHi ? 'गाँव / शहर *' : 'Village / City *'}
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                      <input
                        type="text"
                        required
                        value={village}
                        onChange={(e) => setVillage(e.target.value)}
                        placeholder={isHi ? 'अपने गाँव या शहर का नाम' : 'Enter village or city'}
                        className="w-full min-h-[46px] pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-sm"
                      />
                    </div>
                  </div>

                  {/* 4. पिनकोड */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      {isHi ? 'पिनकोड' : 'Pincode'}
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={6}
                      value={pincode}
                      onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder={isHi ? '6 अंकों का पिनकोड' : '6-digit pincode'}
                      className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums"
                    />
                  </div>

                  {/* 5. वार्ड नंबर / मकान नंबर */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      {isHi ? 'वार्ड नंबर / मकान नंबर' : 'Ward Number / House Number'}
                    </label>
                    <input
                      type="text"
                      value={wardHouseNo}
                      onChange={(e) => setWardHouseNo(e.target.value)}
                      placeholder={isHi ? 'जैसे: वार्ड नं. 4, मकान नं. 12' : 'e.g. Ward No. 4, House No. 12'}
                      className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                    />
                  </div>

                  {/* 6. पहचान की जगह */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      {isHi ? 'पहचान की जगह' : 'Landmark'}
                    </label>
                    <input
                      type="text"
                      value={landmark}
                      onChange={(e) => setLandmark(e.target.value)}
                      placeholder={isHi ? 'जैसे: शिव मंदिर के पास, मुख्य चौक' : 'e.g. Near Shiv Temple, Main Chowk'}
                      className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Employee All 33 Categories Selection + Write Custom Category */}
              {effectiveRole === 'employee' && (
                <div className="space-y-4 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <label className="text-xs font-bold text-slate-900">
                        {isHi
                          ? `अपनी श्रेणी चुनें (पूरी ${all33Options.length} श्रेणियाँ उपलब्ध हैं) *`
                          : `Select Your Category (All ${all33Options.length} Categories) *`}
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto p-1 bg-white rounded-xl border border-slate-200">
                      {all33Options.map((opt, idx) => {
                        const active = selectedChoiceKey === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setSelectedChoiceKey(opt.key)}
                            className={`min-h-[40px] px-3 py-1.5 rounded-lg text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              active
                                ? 'bg-emerald-700 text-white'
                                : 'bg-slate-50 hover:bg-emerald-50 text-slate-800'
                            }`}
                          >
                            <span className="truncate">
                              {idx + 1}. {isHi ? opt.labelHi : opt.labelEn}
                            </span>
                            {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setSelectedChoiceKey('__custom__')}
                        className={`sm:col-span-2 min-h-[40px] px-3 py-1.5 rounded-lg text-left text-xs font-bold border border-dashed cursor-pointer ${
                          isCustomMode
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-emerald-50/70 text-emerald-900 border-emerald-400 hover:bg-emerald-100'
                        }`}
                      >
                        + {isHi ? 'सूची में नहीं है — अपनी श्रेणी लिखें' : 'Not in list — Write your own category'}
                      </button>
                    </div>
                  </div>

                  {/* Always-available "श्रेणी लिखें" box */}
                  <div>
                    <label className="block text-xs font-semibold text-emerald-900 mb-1">
                      {isHi
                        ? 'श्रेणी लिखें (यदि आपकी श्रेणी ऊपर सूची में न हो)'
                        : 'Write Category (if not in list above)'}
                    </label>
                    <input
                      type="text"
                      required={isCustomMode}
                      value={customCategoryName}
                      onChange={(e) => setCustomCategoryName(e.target.value)}
                      placeholder={
                        isHi ? 'जैसे: खाद-बीज दुकान, प्लंबर, बढ़ई, सिलाई केंद्र...' : 'e.g. Seeds Shop, Plumber, Tailor...'
                      }
                      className="w-full min-h-[42px] px-3 rounded-xl border border-emerald-300 bg-white text-sm"
                    />
                  </div>

                  {/* Shop Name when a Shop Category is picked */}
                  {isShopSelected && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {isHi ? 'दुकान का नाम *' : 'Shop Name *'}
                        </label>
                        <div className="relative">
                          <Store className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                          <input
                            type="text"
                            required
                            value={shopName}
                            onChange={(e) => setShopName(e.target.value)}
                            placeholder={isHi ? 'अपनी दुकान का नाम लिखें' : 'Enter your shop name'}
                            className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-sm"
                          />
                        </div>
                      </div>

                      {activeShopSubOptions && (
                        <div className="space-y-2 p-3.5 rounded-xl bg-white border border-emerald-200">
                          <label className="block text-xs font-bold text-emerald-950">
                            {selectedOption?.shopCatId === 'all_beauty_parlour_shop'
                              ? isHi
                                ? 'ब्यूटी पार्लर में कौन-से काम होते हैं? (एक या अधिक चुनें) *'
                                : 'Which Beauty Parlour services do you offer? (Pick one or more) *'
                              : selectedOption?.shopCatId === 'street_food'
                              ? isHi
                                ? 'स्ट्रीट फ़ूड में क्या-क्या मिलता है? (एक या अधिक चुनें) *'
                                : 'Which Street Food items do you serve? (Pick one or more) *'
                              : isHi
                              ? 'आपकी दुकान में क्या मिलता है? (एक या अधिक चुनें) *'
                              : 'What does your shop sell? (Pick one or more) *'}
                          </label>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {activeShopSubOptions.map((opt) => {
                              const active = shopSubLabels.includes(opt.labelHi);
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    setShopSubLabels((prev) =>
                                      prev.includes(opt.labelHi)
                                        ? prev.filter((x) => x !== opt.labelHi)
                                        : [...prev, opt.labelHi]
                                    )
                                  }
                                  className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                    active
                                      ? 'bg-emerald-700 text-white border-emerald-700'
                                      : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-emerald-600'
                                  }`}
                                >
                                  {isHi ? opt.labelHi : opt.labelEn}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Boys Salon -> Exact 2 Sub-Options */}
                  {isBoysSalonSelected && (
                    <div className="space-y-2 p-3.5 rounded-xl bg-white border border-emerald-200">
                      <label className="block text-xs font-bold text-emerald-950">
                        {isHi
                          ? 'लड़कों के सैलून में कौन-से काम होते हैं? (एक या अधिक चुनें) *'
                          : 'Select Boys Salon Services (Pick one or more) *'}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {BOYS_SALON_SUB_OPTIONS.map((opt) => {
                          const active = boysSalonSubLabels.includes(opt.labelHi);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setBoysSalonSubLabels((prev) =>
                                  prev.includes(opt.labelHi)
                                    ? prev.length > 1
                                      ? prev.filter((x) => x !== opt.labelHi)
                                      : prev
                                    : [...prev, opt.labelHi]
                                )
                              }
                              className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                active
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-emerald-600'
                              }`}
                            >
                              {isHi ? opt.labelHi : opt.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Labour -> Exact 5 Sub-Options */}
                  {isLabourSelected && (
                    <div className="space-y-2 p-3.5 rounded-xl bg-white border border-emerald-200">
                      <label className="block text-xs font-bold text-emerald-950">
                        {isHi
                          ? 'आप किस प्रकार के मज़दूर हैं? (एक या अधिक चुनें) *'
                          : 'Select Your Labour Work Type (Pick one or more) *'}
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {LABOUR_SUB_OPTIONS.map((opt) => {
                          const active = labourSubLabels.includes(opt.labelHi);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setLabourSubLabels((prev) =>
                                  prev.includes(opt.labelHi)
                                    ? prev.length > 1
                                      ? prev.filter((x) => x !== opt.labelHi)
                                      : prev
                                    : [...prev, opt.labelHi]
                                )
                              }
                              className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-semibold text-left cursor-pointer ${
                                active
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-emerald-600'
                              }`}
                            >
                              {isHi ? opt.labelHi : opt.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Mechanic -> Exact 5 Sub-Options */}
                  {isMechanicSelected && (
                    <div className="space-y-2 p-3.5 rounded-xl bg-white border border-emerald-200">
                      <label className="block text-xs font-bold text-emerald-950">
                        {isHi
                          ? 'आप कौन-से मिस्त्री / मैकेनिक हैं? (एक या अधिक चुनें) *'
                          : 'Select Your Mechanic Work (Pick one or more) *'}
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {MECHANIC_SUB_OPTIONS.map((opt) => {
                          const active = mechanicSubLabels.includes(opt.labelHi);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setMechanicSubLabels((prev) =>
                                  prev.includes(opt.labelHi)
                                    ? prev.length > 1
                                      ? prev.filter((x) => x !== opt.labelHi)
                                      : prev
                                    : [...prev, opt.labelHi]
                                )
                              }
                              className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                active
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-emerald-600'
                              }`}
                            >
                              {isHi ? opt.labelHi : opt.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Tuition Teacher -> Exact 4 Sub-Options */}
                  {isTuitionSelected && (
                    <div className="space-y-2 p-3.5 rounded-xl bg-white border border-emerald-200">
                      <label className="block text-xs font-bold text-emerald-950">
                        {isHi
                          ? 'आप किस कक्षा / परीक्षा की ट्यूशन पढ़ाते हैं? (एक या अधिक चुनें) *'
                          : 'Which classes / exam prep do you teach? *'}
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {TUITION_SUB_OPTIONS.map((opt) => {
                          const active = tuitionSubLabels.includes(opt.labelHi);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setTuitionSubLabels((prev) =>
                                  prev.includes(opt.labelHi)
                                    ? prev.length > 1
                                      ? prev.filter((x) => x !== opt.labelHi)
                                      : prev
                                    : [...prev, opt.labelHi]
                                )
                              }
                              className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-semibold text-left cursor-pointer ${
                                active
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-emerald-600'
                              }`}
                            >
                              {isHi ? opt.labelHi : opt.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Single "राइडर" -> All Rider Vehicle Options */}
                  {isRiderSelected && (
                    <div className="space-y-2 p-3.5 rounded-xl bg-white border border-emerald-200">
                      <label className="block text-xs font-bold text-emerald-950">
                        {isHi
                          ? `राइडर के लिए अपनी गाड़ी चुनें (सभी ${RIDER_SUB_OPTIONS.length} विकल्प) *`
                          : `Choose Rider Vehicle (All ${RIDER_SUB_OPTIONS.length} Options) *`}
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {RIDER_SUB_OPTIONS.map((v) => {
                          const active = riderVehicleId === v.id;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => setRiderVehicleId(v.id)}
                              className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                active
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-emerald-600'
                              }`}
                            >
                              {isHi ? v.labelHi : v.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Single "डिलीवरी" -> "किससे डिलीवरी करेगा?" All Delivery Options */}
                  {isDeliverySelected && (
                    <div className="space-y-2 p-3.5 rounded-xl bg-white border border-emerald-200">
                      <label className="block text-xs font-bold text-emerald-950">
                        {isHi
                          ? `किससे डिलीवरी करेगा? (सभी ${DELIVERY_SUB_OPTIONS.length} विकल्प चुनें) *`
                          : `Which vehicle will you deliver with? (All ${DELIVERY_SUB_OPTIONS.length} Options) *`}
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {DELIVERY_SUB_OPTIONS.map((v) => {
                          const active = deliveryVehicleId === v.id;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => setDeliveryVehicleId(v.id)}
                              className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                active
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-emerald-600'
                              }`}
                            >
                              {isHi ? v.labelHi : v.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Rate input for non-shop services/vehicles */}
                  {!isShopSelected && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isHi ? 'अनुमानित शुल्क / किराया (₹)' : 'Estimated Rate / Fare (₹)'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={rateAmount}
                        onChange={(e) => setRateAmount(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono"
                      />
                    </div>
                  )}

                  {/* STRICT AADHAAR RULE: Photo ONLY for Rider & Delivery Man, NEVER Aadhaar Number! */}
                  {showAadhaarPhotoField && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-amber-950 inline-flex items-center gap-1.5">
                          <Camera className="w-4 h-4 text-amber-700" />
                          <span>
                            {isHi
                              ? 'आधार कार्ड फ़ोटो अपलोड करें (केवल राइडर व डिलीवरी मैन — आधार नंबर नहीं)'
                              : 'Upload Aadhaar Card Photo (Rider & Delivery Only — No Aadhaar Number)'}
                          </span>
                        </label>
                        {aadhaarPhoto && (
                          <button
                            type="button"
                            onClick={() => setAadhaarPhoto('')}
                            className="text-xs text-red-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{isHi ? 'हटाएँ' : 'Remove'}</span>
                          </button>
                        )}
                      </div>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            const url = await compressImageFile(f);
                            setAadhaarPhoto(url);
                          }
                        }}
                        className="block w-full text-xs text-slate-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-amber-700 file:text-white file:font-semibold"
                      />
                      {aadhaarPhoto && (
                        <img
                          src={aadhaarPhoto}
                          alt={isHi ? 'आधार कार्ड फ़ोटो' : 'Aadhaar Photo'}
                          className="w-36 h-22 object-cover rounded-lg border border-amber-300 bg-white"
                        />
                      )}
                    </div>
                  )}

                  {/* Optional Payment QR Code Photo Only */}
                  <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2.5">
                    <div className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 text-emerald-700" />
                      <span>
                        {isHi
                          ? 'भुगतान के लिए QR कोड फ़ोटो अपलोड करें (वैकल्पिक — बाद में भी बदल सकते हैं)'
                          : 'Upload Payment QR Code Photo (Optional — Editable anytime)'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            const url = await compressImageFile(f, 700);
                            setQrImage(url);
                          }
                        }}
                        className="block w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-800 file:font-semibold"
                      />
                      {qrImage && (
                        <button
                          type="button"
                          onClick={() => setQrImage('')}
                          className="text-xs text-red-700 font-semibold cursor-pointer shrink-0"
                        >
                          {isHi ? 'हटाएँ' : 'Clear'}
                        </button>
                      )}
                    </div>
                    {qrImage && (
                      <img
                        src={qrImage}
                        alt="Payment QR"
                        className="w-36 h-36 object-contain rounded-xl border border-slate-200 p-1.5 bg-white"
                      />
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-base transition-colors cursor-pointer"
          >
            {loading
              ? isHi
                ? 'कृपया प्रतीक्षा करें...'
                : 'Please wait...'
              : mode === 'login'
              ? isHi
                ? 'लॉगिन करें'
                : 'Login'
              : effectiveRole === 'customer'
              ? isHi
                ? 'ग्राहक अकाउंट बनाएँ (₹0 मुफ्त)'
                : 'Create Customer Account (₹0 Free)'
              : isHi
              ? 'दुकान जोड़ें'
              : 'Add Shop'}
          </button>

          {mode === 'login' && (
            <div className="pt-1 text-center space-y-3">
              <button
                type="button"
                onClick={() => setShowForgotInfo((s) => !s)}
                className="text-sm font-medium text-emerald-800 hover:underline cursor-pointer"
              >
                {isHi ? '4-अंक पासवर्ड भूल गए?' : 'Forgot 4-digit PIN?'}
              </button>
              {showForgotInfo && (
                <div className="mt-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-left text-xs text-slate-700 flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    {isHi
                      ? 'यदि आप अपना 4 अंकों का पासवर्ड भूल गए हैं, तो Master Admin के माध्यम से अपने मोबाइल नंबर पर नया 4-अंक पासवर्ड सेट करा सकते हैं।'
                      : 'If you forgot your 4-digit PIN, contact Master Admin to reset a new 4-digit PIN for your mobile number.'}
                  </p>
                </div>
              )}
              {(customerOnly || onSwitchToRegister) && (
                <div className="pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      if (customerOnly) {
                        setMode('register');
                        setError(null);
                      } else if (onSwitchToRegister) {
                        onSwitchToRegister();
                      }
                    }}
                    className="text-sm font-semibold text-emerald-700 hover:text-emerald-900 hover:underline cursor-pointer"
                  >
                    {isHi ? 'नया ग्राहक अकाउंट बनाएँ (₹0 मुफ्त)' : 'Create a New Customer Account (₹0 Free)'}
                  </button>
                </div>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
