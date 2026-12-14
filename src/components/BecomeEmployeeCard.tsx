import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  Camera,
  Check,
  Eye,
  EyeOff,
  QrCode,
  Store,
  Trash2,
} from 'lucide-react';
import {
  BOYS_SALON_SUB_OPTIONS,
  EMPLOYEE_ROLES,
  INITIAL_SHOP_CATEGORIES,
  LABOUR_SUB_OPTIONS,
  MECHANIC_SUB_OPTIONS,
  SHOP_SUB_OPTIONS_MAP,
  TUITION_SUB_OPTIONS,
  VEHICLE_MAIN_GROUPS,
} from '../data/constants';
import { apiRequest } from '../utils/api';
import { isAadhaarPhotoAllowedCategory } from '../utils/contactWindow';
import { compareHomeOrderRank, type HomeOrderableInput } from '../utils/homeOrdering';
import { isIndicLanguage } from '../utils/i18n';
import type { EmployeeCategory, Language, ShopCategory, UserAccount } from '../types';

const RIDER_SUB_OPTIONS = VEHICLE_MAIN_GROUPS.find((g) => g.id === 'rider')?.vehicles || [];
const DELIVERY_SUB_OPTIONS = VEHICLE_MAIN_GROUPS.find((g) => g.id === 'delivery_partner')?.vehicles || [];

interface BecomeEmployeeCardProps {
  lang: Language;
  user: UserAccount;
  categories: ShopCategory[];
  onUpgraded: (updatedUser: UserAccount) => void;
}

const NON_SHOP_ENTRIES: {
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

function compressImage(file: File, maxDim = 800): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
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

export const BecomeEmployeeCard: React.FC<BecomeEmployeeCardProps> = ({
  lang,
  user,
  categories,
  onUpgraded,
}) => {
  const isHi = isIndicLanguage(lang);
  const [expanded, setExpanded] = useState(false);

  const shopCats = useMemo(() => {
    const src = categories.length > 0 ? categories : INITIAL_SHOP_CATEGORIES;
    const seen = new Set<string>();
    return src.filter((c) => {
      if (!c?.id || seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
  }, [categories]);

  const all33Options = useMemo(() => {
    const shopsList = shopCats.map((c) => ({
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
    const otherList = NON_SHOP_ENTRIES.map((n) => ({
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
    return [...shopsList, ...otherList].sort((a, b) =>
      compareHomeOrderRank(a.homeOrderInput, b.homeOrderInput)
    );
  }, [shopCats]);

  const [selectedKey, setSelectedKey] = useState('shop:kirana');
  const [customCategoryName, setCustomCategoryName] = useState('');
  const [shopName, setShopName] = useState(`${user.name} स्टोर`);
  const [rateAmount, setRateAmount] = useState('150');
  const [riderVehicleId, setRiderVehicleId] = useState(RIDER_SUB_OPTIONS[0]?.id || 'rider_bike');
  const [deliveryVehicleId, setDeliveryVehicleId] = useState(DELIVERY_SUB_OPTIONS[0]?.id || 'delivery_bike');
  const [mechanicSubLabels, setMechanicSubLabels] = useState<string[]>([MECHANIC_SUB_OPTIONS[0].labelHi]);
  const [tuitionSubLabels, setTuitionSubLabels] = useState<string[]>([TUITION_SUB_OPTIONS[0].labelHi]);
  const [labourSubLabels, setLabourSubLabels] = useState<string[]>([LABOUR_SUB_OPTIONS[0].labelHi]);
  const [boysSalonSubLabels, setBoysSalonSubLabels] = useState<string[]>([BOYS_SALON_SUB_OPTIONS[0].labelHi]);
  const [shopSubLabels, setShopSubLabels] = useState<string[]>([]);
  const [aadhaarPhoto, setAadhaarPhoto] = useState('');
  const [qrImage, setQrImage] = useState(user.bankUpi?.qrImage || '');
  const [currentPin, setCurrentPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedOption = useMemo(
    () => all33Options.find((o) => o.key === selectedKey) || all33Options[0],
    [all33Options, selectedKey]
  );
  const isCustom = selectedKey === '__custom__';
  const isShop = !isCustom && selectedOption?.group === 'shop';
  const activeShopSubOptions = isShop && selectedOption?.shopCatId
    ? SHOP_SUB_OPTIONS_MAP[selectedOption.shopCatId] || null
    : null;
  const isRider = !isCustom && selectedKey === 'veh_rider';
  const isDelivery = !isCustom && selectedKey === 'veh_delivery';
  const isLabour = !isCustom && selectedKey === 'svc_labour';
  const isBoysSalon = !isCustom && selectedKey === 'svc_boys_salon';
  const isMechanic = !isCustom && selectedKey === 'svc_mechanic';
  const isTuition = !isCustom && selectedKey === 'svc_tuition';

  const resolvedEmpCat: EmployeeCategory = useMemo(() => {
    if (isCustom) return 'other_provider';
    if (isRider) {
      return RIDER_SUB_OPTIONS.find((v) => v.id === riderVehicleId)?.registerCategory || 'vehicle_driver';
    }
    if (isDelivery) {
      return DELIVERY_SUB_OPTIONS.find((v) => v.id === deliveryVehicleId)?.registerCategory || 'delivery_partner';
    }
    return selectedOption?.empCat || 'shopkeeper';
  }, [isCustom, isRider, isDelivery, riderVehicleId, deliveryVehicleId, selectedOption]);

  const allowAadhaarPhoto = isAadhaarPhotoAllowedCategory(resolvedEmpCat);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isCustom && customCategoryName.trim().length < 2) {
      setError(isHi ? 'कृपया अपनी श्रेणी का नाम लिखें' : 'Please write your category name');
      return;
    }
    setSubmitting(true);
    try {
      const riderMeta = RIDER_SUB_OPTIONS.find((v) => v.id === riderVehicleId);
      const delMeta = DELIVERY_SUB_OPTIONS.find((v) => v.id === deliveryVehicleId);
      const roleMeta = EMPLOYEE_ROLES.find((r) => r.id === resolvedEmpCat);
      const vehicleLabel = isRider ? riderMeta?.labelHi : isDelivery ? delMeta?.labelHi : undefined;
      const chosenSubTypes = vehicleLabel
        ? [vehicleLabel]
        : isBoysSalon
        ? boysSalonSubLabels
        : isLabour
        ? labourSubLabels
        : isMechanic
        ? mechanicSubLabels
        : isTuition
        ? tuitionSubLabels
        : [];
      const primarySub = chosenSubTypes[0];
      const validShopSubs = activeShopSubOptions
        ? activeShopSubOptions.map((s) => s.labelHi).filter((lbl) => shopSubLabels.includes(lbl))
        : [];
      const finalShopSubs =
        activeShopSubOptions && validShopSubs.length === 0
          ? [activeShopSubOptions[0].labelHi]
          : validShopSubs;

      const res = await apiRequest<{ user: UserAccount }>('/api/account/become-employee', {
        method: 'POST',
        body: {
          currentPin: currentPin.trim(),
          employeeCategory: resolvedEmpCat,
          customCategoryName: customCategoryName.trim() || undefined,
          shopProfile: isShop
            ? {
                shopName: shopName.trim() || `${user.name} स्टोर`,
                categoryId: selectedOption?.shopCatId || 'kirana',
                openTime: '08:00',
                closeTime: '21:00',
                deliveryArea: user.address.village || user.address.district || 'आसपास का क्षेत्र',
                codEnabled: true,
                subTypes: finalShopSubs.length > 0 ? finalShopSubs : undefined,
              }
            : undefined,
          serviceProfile: !isShop
            ? {
                serviceTitle:
                  customCategoryName.trim() ||
                  (vehicleLabel
                    ? `${vehicleLabel} (${user.name})`
                    : primarySub
                    ? `${primarySub} (${user.name})`
                    : roleMeta?.labelHi || user.name),
                subTypes: chosenSubTypes,
                classes: isTuition ? tuitionSubLabels : undefined,
                vehicleType: vehicleLabel,
                rateAmount: Math.max(0, Number(rateAmount) || 100),
                rateUnit: isRider || isDelivery ? 'per_trip' : isTuition ? 'per_month' : isLabour ? 'per_day' : 'per_visit',
                timings: '08:00 - 20:00',
              }
            : undefined,
          privateDocs: allowAadhaarPhoto && aadhaarPhoto ? { aadhaarPhoto } : undefined,
          bankUpi:
            qrImage || user.bankUpi?.upiId || user.bankUpi?.accountNumber
              ? {
                  accountHolder: user.bankUpi?.accountHolder || user.name,
                  bankName: user.bankUpi?.bankName,
                  accountNumber: user.bankUpi?.accountNumber,
                  ifsc: user.bankUpi?.ifsc,
                  branchName: user.bankUpi?.branchName,
                  notes: user.bankUpi?.notes,
                  upiId: user.bankUpi?.upiId,
                  qrImage: qrImage || undefined,
                }
              : undefined,
        },
      });
      onUpgraded(res.user);
    } catch (err: any) {
      setError(err.message || (isHi ? 'अकाउंट बनाने में समस्या आई' : 'Failed to create employee account'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-2xl bg-emerald-50/70 border-2 border-emerald-200 p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
            <Briefcase className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {isHi ? 'दुकान जोड़ें' : 'Add Shop'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              {isHi
                ? 'आप अपने इसी ग्राहक Account के अंदर से सीधे अपनी दुकान (0% कमीशन) या किसी भी सेवा/राइडर/डिलीवरी का कर्मचारी खाता शुरू कर सकते हैं — और दूसरे दुकानदारों से खरीदारी भी जारी रख सकते हैं।'
                : 'Start your own shop (0% commission) or local service / Rider / Delivery account directly from your Customer Account — while continuing to shop from other shopkeepers.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold cursor-pointer whitespace-nowrap self-start sm:self-center"
        >
          {expanded
            ? isHi
              ? 'बंद करें'
              : 'Close Form'
            : isHi
            ? 'दुकान जोड़ें'
            : 'Add Shop'}
        </button>
      </div>

      {expanded && (
        <form onSubmit={handleSubmit} className="space-y-4 pt-4 border-t border-emerald-200">
          {/* All 33 Categories Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-900 mb-2">
              {isHi
                ? `अपनी श्रेणी चुनें (पूरी ${all33Options.length} श्रेणियाँ उपलब्ध हैं) *`
                : `Select Your Category (All ${all33Options.length} Categories) *`}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-60 overflow-y-auto p-2 rounded-xl bg-white border border-slate-200">
              {all33Options.map((opt, idx) => {
                const active = selectedKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setSelectedKey(opt.key)}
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
                onClick={() => setSelectedKey('__custom__')}
                className={`sm:col-span-2 lg:col-span-3 min-h-[40px] px-3 py-1.5 rounded-lg text-left text-xs font-bold border border-dashed cursor-pointer ${
                  isCustom
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-emerald-50/70 text-emerald-900 border-emerald-400 hover:bg-emerald-100'
                }`}
              >
                + {isHi ? 'सूची में नहीं है — अपनी श्रेणी लिखें' : 'Not in list — Write your own category'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-emerald-950 mb-1">
              {isHi ? 'श्रेणी लिखें (यदि सूची में न हो)' : 'Write Category (if not in list)'}
            </label>
            <input
              type="text"
              required={isCustom}
              value={customCategoryName}
              onChange={(e) => setCustomCategoryName(e.target.value)}
              placeholder={isHi ? 'जैसे: खाद-बीज दुकान, प्लंबर, बढ़ई...' : 'e.g. Seeds Shop, Plumber...'}
              className="w-full min-h-[42px] px-3 rounded-xl border border-emerald-300 bg-white text-sm"
            />
          </div>

          {isShop && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isHi ? 'आपकी दुकान का नाम *' : 'Your Shop Name *'}
                </label>
                <div className="relative">
                  <Store className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
              </div>

              {activeShopSubOptions && (
                <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-2">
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

          {isBoysSalon && (
            <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-2">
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

          {isLabour && (
            <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-2">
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

          {isMechanic && (
            <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-2">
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

          {isTuition && (
            <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-2">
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

          {isRider && (
            <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-2">
              <label className="block text-xs font-bold text-emerald-950">
                {isHi
                  ? `राइडर के लिए गाड़ी चुनें (सभी ${RIDER_SUB_OPTIONS.length} विकल्प) *`
                  : `Select Rider Vehicle (All ${RIDER_SUB_OPTIONS.length} Options) *`}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {RIDER_SUB_OPTIONS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setRiderVehicleId(v.id)}
                    className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      riderVehicleId === v.id
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-emerald-600'
                    }`}
                  >
                    {isHi ? v.labelHi : v.labelEn}
                  </button>
                ))}
              </div>
            </div>
          )}

          {isDelivery && (
            <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-2">
              <label className="block text-xs font-bold text-emerald-950">
                {isHi
                  ? `किससे डिलीवरी करेगा? (सभी ${DELIVERY_SUB_OPTIONS.length} विकल्प) *`
                  : `Delivery Vehicle (All ${DELIVERY_SUB_OPTIONS.length} Options) *`}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {DELIVERY_SUB_OPTIONS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setDeliveryVehicleId(v.id)}
                    className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      deliveryVehicleId === v.id
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-emerald-600'
                    }`}
                  >
                    {isHi ? v.labelHi : v.labelEn}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!isShop && (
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
          {allowAadhaarPhoto && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-950 inline-flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-amber-700" />
                  <span>
                    {isHi
                      ? 'आधार कार्ड फ़ोटो अपलोड करें (केवल राइडर व डिलीवरी मैन — आधार नंबर नहीं)'
                      : 'Upload Aadhaar Card Photo (Rider & Delivery Only — No Aadhaar Number)'}
                  </span>
                </span>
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
                  if (f) setAadhaarPhoto(await compressImage(f));
                }}
                className="block w-full text-xs text-slate-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-amber-700 file:text-white file:font-semibold"
              />
              {aadhaarPhoto && (
                <img
                  src={aadhaarPhoto}
                  alt={isHi ? 'आधार कार्ड फ़ोटो' : 'Aadhaar Photo'}
                  className="w-40 h-24 object-cover rounded-lg border border-amber-300 bg-white"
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
                  ? 'भुगतान के लिए QR कोड फ़ोटो अपलोड / अपडेट करें'
                  : 'Upload / Update Payment QR Code Photo'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setQrImage(await compressImage(f, 700));
                }}
                className="block w-full text-xs text-slate-600 file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-800 file:font-semibold"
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
                alt="Payment QR Code"
                className="w-36 h-36 object-contain rounded-xl border border-slate-200 p-1.5 bg-white"
              />
            )}
          </div>

          {/* 4-Digit PIN Verification */}
          <div className="max-w-xs">
            <label className="block text-xs font-semibold text-slate-800 mb-1">
              {isHi ? 'पुष्टि के लिए अपना वर्तमान 4-अंक पासवर्ड (PIN) डालें *' : 'Enter Current 4-Digit PIN to Confirm *'}
            </label>
            <div className="relative">
              <input
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                required
                maxLength={4}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder={isHi ? '4-अंक पासवर्ड' : '4-digit PIN'}
                className="w-full min-h-[44px] pl-3 pr-11 rounded-xl border border-slate-300 bg-white text-sm font-mono tracking-widest"
              />
              <button
                type="button"
                onClick={() => setShowPin((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 cursor-pointer"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[48px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-sm cursor-pointer"
          >
            {submitting
              ? isHi
                ? 'अकाउंट बनाया जा रहा है...'
                : 'Creating Account...'
              : isShop
              ? isHi
                ? 'दुकानदार अकाउंट चालू करें'
                : 'Activate Shopkeeper Account'
              : isHi
              ? 'कर्मचारी अकाउंट चालू करें'
              : 'Activate Employee Account'}
          </button>
        </form>
      )}
    </div>
  );
};
