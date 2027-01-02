import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  Heart,
  Image as ImageIcon,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  PhoneOff,
  RefreshCw,
  Save,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tag,
  Ticket,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {
  EMPLOYEE_ROLES,
  MAX_PRODUCTS_PER_SELLER,
  ORDER_TIMELINE_STEPS,
  SERVICE_SUB_OPTIONS_MAP,
  SHOP_SUB_OPTIONS_MAP,
} from '../data/constants';
import {
  requestPushPermissionAndSync,
  triggerServerPushNotification,
} from '../services/fcmService';
import { apiRequest } from '../utils/api';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';
import { isAadhaarPhotoAllowedCategory } from '../utils/contactWindow';
import {
  buildBookingDeliveryShareText,
  buildOrderDeliveryShareText,
  formatCustomerPhone,
  formatFullCustomerAddress,
  resolveIncomingCustomerPhone,
} from '../utils/customerContact';
import { BecomeEmployeeCard } from './BecomeEmployeeCard';
import { DeliveryShareActions } from './DeliveryShareActions';
import { isValidUtr12, normalizeUtrValue, UpiAppSelector } from './UpiAppSelector';
import { sortLatestFirst } from '../utils/sortByLatest';
import type {
  EmployeeCategory,
  Language,
  Order,
  OrderStatus,
  PaymentLedgerEntry,
  Product,
  QueueToken,
  ServiceBooking,
  ShopCategory,
  SubscriptionConfig,
  SubscriptionPayeeInfo,
  UserAccount,
} from '../types';

interface EmployeeDashboardProps {
  lang: Language;
  user: UserAccount | null;
  categories: ShopCategory[];
  subscriptionConfig: SubscriptionConfig;
  subscriptionPayee?: SubscriptionPayeeInfo | null;
  myProducts: Product[];
  orders: Order[];
  bookings: ServiceBooking[];
  tokens?: QueueToken[];
  ledger: PaymentLedgerEntry[];
  onRefreshAll: () => void;
  onUserUpdated: (user: UserAccount) => void;
  onLogout: () => void;
  onOpenAuth: () => void;
  onOpenRegisterCustomer?: () => void;
  onOpenRegisterEmployee?: () => void;
  onOpenOrders?: () => void;
  onOpenFavorites?: () => void;
  favoriteCount?: number;
  paymentGatewayConfigured: boolean;
  onBackToHome?: () => void;
  loadingOrders?: boolean;
}

export const EmployeeDashboard: React.FC<EmployeeDashboardProps> = ({
  lang,
  user,
  categories,
  subscriptionConfig,
  subscriptionPayee,
  myProducts,
  orders,
  bookings,
  tokens = [],
  ledger,
  onRefreshAll,
  onUserUpdated,
  onLogout,
  onOpenAuth,
  onOpenRegisterCustomer,
  onOpenRegisterEmployee,
  onOpenOrders,
  onOpenFavorites,
  favoriteCount = 0,
  onBackToHome,
  loadingOrders = false,
}) => {
  const isHi = lang !== 'en';
  const becomeEmployeeRef = useRef<HTMLDivElement | null>(null);
  const myCustomerOrdersCount = user ? orders.filter((o) => o.customerId === user.id).length : 0;
  const myCustomerBookingsCount = user ? bookings.filter((b) => b.customerId === user.id).length : 0;
  const isShopkeeper = user?.role === 'employee' && user.employeeCategory === 'shopkeeper';
  const isDeliveryPartner =
    user?.role === 'employee' &&
    (user.employeeCategory === 'delivery_partner' ||
      user.employeeCategory === 'cycle_rider' ||
      user.employeeCategory === 'divyang_tricycle_delivery' ||
      user.employeeCategory === 'thela_delivery');
  const isEmployee = user?.role === 'employee';

  const todayIso = new Date().toISOString().slice(0, 10);
  const hasActiveSubscription = Boolean(
    subscriptionConfig.mode !== 'ON' ||
      user?.subscriptionFreeOverride ||
      (user?.subscriptionValidUntil && user.subscriptionValidUntil >= todayIso)
  );

  const [tab, setTab] = useState<'main' | 'orders' | 'bank' | 'profile'>('main');
  const [showIncomingOrdersModal, setShowIncomingOrdersModal] = useState(false);
  const ordersSectionRef = useRef<HTMLDivElement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSubPayPanel, setShowSubPayPanel] = useState<boolean>(
    () => Boolean(isEmployee && !hasActiveSubscription)
  );
  const [subUtr, setSubUtr] = useState('');
  const [subSubmitting, setSubSubmitting] = useState(false);

  // Camera-only Add/Edit Product Modal State
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<string>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useBackHandler(
    showCameraModal,
    () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
      }
      setCameraActive(false);
      setShowCameraModal(false);
    },
    BACK_PRIORITY.MODAL + 1
  );
  useBackHandler(
    showIncomingOrdersModal,
    () => setShowIncomingOrdersModal(false),
    BACK_PRIORITY.MODAL
  );
  useBackHandler(tab !== 'main', () => setTab('main'), BACK_PRIORITY.SUBCATEGORY);

  // Product Form fields
  const [prodName, setProdName] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodMrp, setProdMrp] = useState('');
  const [prodWeight, setProdWeight] = useState('1 किलो');
  const [prodDesc, setProdDesc] = useState('');
  const [prodStock, setProdStock] = useState('20');
  const [prodAvailable, setProdAvailable] = useState(true);
  const [savingProd, setSavingProd] = useState(false);

  // Quick Inline Price (₹) Edit State (for any product or service/vehicle rate)
  const [priceEditProdId, setPriceEditProdId] = useState<string | null>(null);
  const [quickPriceValue, setQuickPriceValue] = useState('');
  const [quickMrpValue, setQuickMrpValue] = useState('');
  const [savingQuickPrice, setSavingQuickPrice] = useState(false);
  const [savingQuickRate, setSavingQuickRate] = useState(false);

  // Shop / Service Profile Edit state
  const [shopName, setShopName] = useState(user?.shopProfile?.shopName || '');
  const [shopCatId, setShopCatId] = useState(user?.shopProfile?.categoryId || 'kirana');
  const [openTime, setOpenTime] = useState(user?.shopProfile?.openTime || '08:00');
  const [closeTime, setCloseTime] = useState(user?.shopProfile?.closeTime || '21:00');
  const [deliveryArea, setDeliveryArea] = useState(user?.shopProfile?.deliveryArea || '');
  const [codEnabled, setCodEnabled] = useState(user?.shopProfile?.codEnabled ?? true);
  const [shopIsOpen, setShopIsOpen] = useState(user?.shopProfile?.isOpen !== false);
  const [savingShopOpen, setSavingShopOpen] = useState(false);
  const [shopPhoto, setShopPhoto] = useState(user?.shopProfile?.shopPhoto || '');
  const [shopItemPhoto, setShopItemPhoto] = useState(user?.shopProfile?.itemPhoto || '');
  const [shopSubTypes, setShopSubTypes] = useState<string[]>(user?.shopProfile?.subTypes || []);

  // Service profile edit state
  const [serviceTitle, setServiceTitle] = useState(user?.serviceProfile?.serviceTitle || '');
  const [serviceFrontPhoto, setServiceFrontPhoto] = useState(user?.serviceProfile?.frontPhoto || '');
  const [serviceItemPhoto, setServiceItemPhoto] = useState(user?.serviceProfile?.itemPhoto || '');
  const [placeName, setPlaceName] = useState(user?.address?.village || user?.address?.city || '');
  const [rateAmount, setRateAmount] = useState(String(user?.serviceProfile?.rateAmount || 100));
  const [timings, setTimings] = useState(user?.serviceProfile?.timings || '08:00 - 20:00');
  const [availability, setAvailability] = useState<'available' | 'busy'>(
    user?.serviceProfile?.availability || 'available'
  );
  const [serviceBio, setServiceBio] = useState(user?.serviceProfile?.bio || '');
  const [serviceSubTypes, setServiceSubTypes] = useState<string[]>(user?.serviceProfile?.subTypes || []);

  // Self-only Payment QR Code state (for Customer, Employee, Shopkeeper)
  const [qrImage, setQrImage] = useState(user?.bankUpi?.qrImage || '');
  const [showAccNo, setShowAccNo] = useState(false);
  const [savingBank, setSavingBank] = useState(false);

  // Manual Ledger Entry
  const [ledDirection, setLedDirection] = useState<'received' | 'sent'>('received');
  const [ledMethod, setLedMethod] = useState<string>('QR / UTR');
  const [ledAmount, setLedAmount] = useState('');
  const [ledCounterparty, setLedCounterparty] = useState('');
  const [ledUtr, setLedUtr] = useState('');
  const [ledNote, setLedNote] = useState('');
  const [savingLedger, setSavingLedger] = useState(false);

  // PIN-Verified Change Mobile Number
  const [newMobileInput, setNewMobileInput] = useState('');
  const [mobileChangePin, setMobileChangePin] = useState('');
  const [showMobilePin, setShowMobilePin] = useState(false);
  const [savingMobile, setSavingMobile] = useState(false);

  // PIN-Verified Change Category (+ Custom Category Input)
  const [nextEmpCat, setNextEmpCat] = useState<EmployeeCategory>(user?.employeeCategory || 'shopkeeper');
  const [nextShopCatId, setNextShopCatId] = useState<string>(user?.shopProfile?.categoryId || categories[0]?.id || 'kirana');
  const [customCategoryInput, setCustomCategoryInput] = useState<string>(user?.customCategoryName || '');
  const [categoryChangePin, setCategoryChangePin] = useState('');
  const [showCatPin, setShowCatPin] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);

  // Employee Call & WhatsApp ON/OFF toggle (Default ON; toggleable anytime)
  const [contactEnabled, setContactEnabled] = useState<boolean>(user?.contactEnabled !== false);
  const [savingContactToggle, setSavingContactToggle] = useState(false);

  // Strict Aadhaar Card Photo ONLY for Rider & Delivery Man (NEVER Aadhaar number, NEVER other categories)
  const [aadhaarPhoto, setAadhaarPhoto] = useState<string>(user?.privateDocs?.aadhaarPhoto || '');
  const [savingAadhaarPhoto, setSavingAadhaarPhoto] = useState(false);

  useEffect(() => {
    if (!user) return;
    setShopName(user.shopProfile?.shopName || '');
    setShopCatId(user.shopProfile?.categoryId || 'kirana');
    setOpenTime(user.shopProfile?.openTime || '08:00');
    setCloseTime(user.shopProfile?.closeTime || '21:00');
    setDeliveryArea(user.shopProfile?.deliveryArea || '');
    setCodEnabled(user.shopProfile?.codEnabled ?? true);
    setShopIsOpen(user.shopProfile?.isOpen !== false);
    setShopPhoto(user.shopProfile?.shopPhoto || '');
    setShopItemPhoto(user.shopProfile?.itemPhoto || '');
    setShopSubTypes(user.shopProfile?.subTypes || []);

    setServiceTitle(user.serviceProfile?.serviceTitle || '');
    setServiceFrontPhoto(user.serviceProfile?.frontPhoto || '');
    setServiceItemPhoto(user.serviceProfile?.itemPhoto || '');
    setPlaceName(user.address?.village || user.address?.city || '');
    setRateAmount(String(user.serviceProfile?.rateAmount || 100));
    setTimings(user.serviceProfile?.timings || '08:00 - 20:00');
    setAvailability(user.serviceProfile?.availability || 'available');
    setServiceBio(user.serviceProfile?.bio || '');
    setServiceSubTypes(user.serviceProfile?.subTypes || []);

    setQrImage(user.bankUpi?.qrImage || '');

    setNextEmpCat(user.employeeCategory || 'shopkeeper');
    setNextShopCatId(user.shopProfile?.categoryId || categories[0]?.id || 'kirana');
    setCustomCategoryInput(user.customCategoryName || '');
    setContactEnabled(user.contactEnabled !== false);
    setAadhaarPhoto(user.privateDocs?.aadhaarPhoto || '');
  }, [user, categories]);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCameraStream();
  }, []);

  const startLiveCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        isHi
          ? 'इस डिवाइस में लाइव कैमरा उपलब्ध नहीं है — नीचे "कैमरा फ़ोटो चुनें" बटन से फ़ोटो खींचें।'
          : 'Live camera unavailable — use the "Capture / Choose Camera Photo" button below.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
        }
      }, 80);
    } catch {
      setCameraError(
        isHi
          ? 'कैमरा अनुमति नहीं मिली या कैमरा जुड़ा नहीं है। नीचे कैमरा फ़ोटो विकल्प से फ़ोटो लें।'
          : 'Camera permission denied or no camera attached. Use the camera capture button below.'
      );
    }
  };

  const captureFromVideo = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    const w = Math.min(800, video.videoWidth || 640);
    const h = Math.round((w * (video.videoHeight || 480)) / (video.videoWidth || 640));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    setCapturedPhoto(dataUrl);
    stopCameraStream();
  };

  const handleFileImageToDataUrl = (file: File, onLoaded: (url: string) => void) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 900;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            onLoaded(canvas.toDataURL('image/jpeg', 0.84));
            return;
          }
        } catch {
          // fallback to rawUrl
        }
        onLoaded(rawUrl);
      };
      img.onerror = () => onLoaded(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const openAddProductCamera = (startCameraImmediately = true) => {
    if (myProducts.length >= MAX_PRODUCTS_PER_SELLER) {
      setNotice(null);
      setError(
        isHi
          ? `अधिकतम ${MAX_PRODUCTS_PER_SELLER} सामान की सीमा पूरी हो गई है। नया सामान जोड़ने के लिए पहले नीचे से कोई आइटम हटाएँ (Delete)।`
          : `Maximum ${MAX_PRODUCTS_PER_SELLER} items allowed. Please delete an existing item first to add a new one.`
      );
      return;
    }
    setError(null);
    setEditingProduct(null);
    setCapturedPhoto('');
    setProdName('');
    setProdPrice('');
    setProdMrp('');
    setProdWeight('1 पीस');
    setProdDesc('');
    setProdStock('20');
    setProdAvailable(true);
    setCameraError(null);
    setShowCameraModal(true);
    if (startCameraImmediately) {
      startLiveCamera();
    } else {
      stopCameraStream();
    }
  };

  const openEditProduct = (prod: Product) => {
    setEditingProduct(prod);
    setCapturedPhoto(prod.photoData);
    setProdName(prod.name);
    setProdPrice(String(prod.price));
    setProdMrp(String(prod.mrp));
    setProdWeight(prod.unitWeight);
    setProdDesc(prod.description);
    setProdStock(String(prod.stock));
    setProdAvailable(prod.available);
    setCameraError(null);
    setShowCameraModal(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!capturedPhoto) {
      setError(
        isHi
          ? 'बिना फोटो के सामान नहीं जोड़ा जा सकता — कृपया कैमरे से फोटो खींचें या फ़ोन की गैलरी से चुनें।'
          : 'Photo is required — please capture with camera or choose from phone gallery.'
      );
      return;
    }
    setSavingProd(true);
    setError(null);
    try {
      if (editingProduct) {
        await apiRequest(`/api/products/${editingProduct.id}`, {
          method: 'PATCH',
          body: {
            name: prodName,
            price: Number(prodPrice),
            mrp: Number(prodMrp) || Number(prodPrice),
            unitWeight: prodWeight,
            description: prodDesc,
            stock: Number(prodStock),
            available: prodAvailable,
            photoData: capturedPhoto,
          },
        });
        setNotice(isHi ? 'सामान का विवरण अपडेट हो गया।' : 'Product updated.');
      } else {
        await apiRequest('/api/products', {
          method: 'POST',
          body: {
            name: prodName,
            price: Number(prodPrice),
            mrp: Number(prodMrp) || Number(prodPrice),
            unitWeight: prodWeight,
            description: prodDesc,
            stock: Number(prodStock),
            available: prodAvailable,
            photoData: capturedPhoto,
          },
        });
        setNotice(isHi ? 'नया सामान आपकी दुकान में जुड़ गया!' : 'New product added to your shop!');
      }
      stopCameraStream();
      setShowCameraModal(false);
      onRefreshAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingProd(false);
    }
  };

  const handleToggleAvailability = async (prod: Product) => {
    try {
      await apiRequest(`/api/products/${prod.id}`, {
        method: 'PATCH',
        body: { available: !prod.available },
      });
      onRefreshAll();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteProduct = async (prodId: string) => {
    setError(null);
    try {
      await apiRequest(`/api/products/${prodId}`, { method: 'DELETE' });
      setNotice(
        isHi
          ? 'सामान हटा दिया गया। अब आप खाली स्लॉट में नया सामान जोड़ सकते हैं।'
          : 'Product deleted. You can now add a new item in the empty slot.'
      );
      onRefreshAll();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const openQuickPriceEdit = (prod: Product) => {
    setError(null);
    setNotice(null);
    setPriceEditProdId(prod.id);
    setQuickPriceValue(String(prod.price));
    setQuickMrpValue(String(prod.mrp || prod.price));
  };

  const handleSaveQuickProductPrice = async (prod: Product) => {
    const parsedPrice = Math.round(Number(quickPriceValue));
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setError(isHi ? 'कृपया सही कीमत (₹) दर्ज करें।' : 'Please enter a valid price (₹).');
      return;
    }
    const parsedMrp = Math.round(Number(quickMrpValue));
    const finalMrp = Number.isFinite(parsedMrp) && parsedMrp >= parsedPrice ? parsedMrp : parsedPrice;

    setSavingQuickPrice(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/products/${prod.id}`, {
        method: 'PATCH',
        body: {
          price: parsedPrice,
          mrp: finalMrp,
        },
      });
      setPriceEditProdId(null);
      setNotice(
        isHi
          ? `"${prod.name}" की नई कीमत ₹${parsedPrice} सुरक्षित रूप से सेव हो गई।`
          : `New price ₹${parsedPrice} saved for "${prod.name}".`
      );
      onRefreshAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingQuickPrice(false);
    }
  };

  const handleSaveQuickServiceRate = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedRate = Math.round(Number(rateAmount));
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setError(isHi ? 'कृपया सही सेवा कीमत / दर (₹) दर्ज करें।' : 'Please enter a valid service rate (₹).');
      return;
    }
    setSavingQuickRate(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/profile', {
        method: 'PATCH',
        body: {
          serviceProfile: {
            serviceTitle: serviceTitle || user?.serviceProfile?.serviceTitle || user?.name || '',
            rateAmount: parsedRate,
            timings: timings || user?.serviceProfile?.timings || '08:00 - 20:00',
            availability,
            bio: serviceBio,
          },
        },
      });
      onUserUpdated(res.user);
      onRefreshAll();
      setNotice(
        isHi
          ? `सेवा / कार्य की नई कीमत ₹${parsedRate} सुरक्षित रूप से सेव हो गई।`
          : `New service rate ₹${parsedRate} saved successfully.`
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingQuickRate(false);
    }
  };

  const handleSaveShopOrServiceProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const nextAddress =
        user && placeName.trim()
          ? {
              address: {
                ...user.address,
                village: placeName.trim(),
              },
            }
          : {};
      const body = isShopkeeper
        ? {
            ...nextAddress,
            shopProfile: {
              shopName: shopName.trim(),
              categoryId: shopCatId,
              openTime,
              closeTime,
              deliveryArea,
              codEnabled,
              isOpen: shopIsOpen,
              shopPhoto: shopPhoto || '',
              itemPhoto: shopItemPhoto || '',
              ...(SHOP_SUB_OPTIONS_MAP[shopCatId] ? { subTypes: shopSubTypes } : {}),
            },
          }
        : {
            ...nextAddress,
            serviceProfile: {
              serviceTitle: serviceTitle.trim(),
              frontPhoto: serviceFrontPhoto || '',
              itemPhoto: serviceItemPhoto || '',
              rateAmount: Number(rateAmount) || 100,
              timings,
              availability,
              bio: serviceBio,
              ...(user?.employeeCategory && SERVICE_SUB_OPTIONS_MAP[user.employeeCategory]
                ? {
                    subTypes: serviceSubTypes,
                    ...(user.employeeCategory === 'tuition_teacher' ? { classes: serviceSubTypes } : {}),
                  }
                : {}),
            },
          };
      const res = await apiRequest<{ user: UserAccount }>('/api/profile', {
        method: 'PATCH',
        body,
      });
      onUserUpdated(res.user);
      onRefreshAll();
      setNotice(isHi ? 'प्रोफ़ाइल सफलतापूर्वक सेव हो गई।' : 'Profile saved successfully.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleToggleShopOpen = async (nextOpen: boolean) => {
    setError(null);
    setNotice(null);
    setSavingShopOpen(true);
    setShopIsOpen(nextOpen);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/profile', {
        method: 'PATCH',
        body: { shopProfile: { isOpen: nextOpen } },
      });
      onUserUpdated(res.user);
      onRefreshAll();
      setNotice(
        nextOpen
          ? isHi
            ? 'आपकी दुकान अब "चालू (On)" है — ग्राहक ऑर्डर कर सकते हैं।'
            : 'Your shop is now ON (Open) — customers can place orders.'
          : isHi
          ? 'आपकी दुकान अब "बंद (Off)" कर दी गई है — आप जब चाहें इसे दोबारा चालू कर सकते हैं।'
          : 'Your shop is now OFF (Closed) — you can turn it back ON anytime.'
      );
    } catch (err: any) {
      setShopIsOpen(!nextOpen);
      setError(err.message);
    } finally {
      setSavingShopOpen(false);
    }
  };

  const handleQuickAvailability = async (next: 'available' | 'busy') => {
    setAvailability(next);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/profile', {
        method: 'PATCH',
        body: { serviceProfile: { availability: next } },
      });
      onUserUpdated(res.user);
      onRefreshAll();
      setNotice(
        next === 'available'
          ? isHi
            ? 'आपकी सेवा अब "चालू (On) / उपलब्ध" है।'
            : 'Your service is now ON (Available).'
          : isHi
          ? 'आपकी सेवा अब "बंद (Off) / व्यस्त" कर दी गई है।'
          : 'Your service is now OFF (Busy).'
      );
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleToggleContact = async (nextEnabled: boolean) => {
    setError(null);
    setNotice(null);
    setSavingContactToggle(true);
    setContactEnabled(nextEnabled);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/profile', {
        method: 'PATCH',
        body: { contactEnabled: nextEnabled },
      });
      onUserUpdated(res.user);
      onRefreshAll();
      setNotice(
        nextEnabled
          ? isHi
            ? 'कॉल और WhatsApp संपर्क चालू (ON) कर दिया गया है — ग्राहक बिना रुकावट आपको कॉल या WhatsApp कर सकते हैं।'
            : 'Call & WhatsApp turned ON — customers can reach you without interruption.'
          : isHi
          ? 'कॉल और WhatsApp संपर्क बंद (OFF) कर दिया गया है — अब ग्राहक आपको कॉल या WhatsApp नहीं कर पाएंगे।'
          : 'Call & WhatsApp turned OFF — customers cannot call or WhatsApp you.'
      );
    } catch (err: any) {
      setContactEnabled(!nextEnabled);
      setError(err.message);
    } finally {
      setSavingContactToggle(false);
    }
  };

  const handleSaveAadhaarPhoto = async (nextPhotoValue: string) => {
    setError(null);
    setNotice(null);
    setSavingAadhaarPhoto(true);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/profile', {
        method: 'PATCH',
        body: { privateDocs: { aadhaarPhoto: nextPhotoValue } },
      });
      onUserUpdated(res.user);
      setAadhaarPhoto(res.user.privateDocs?.aadhaarPhoto || '');
      setNotice(
        nextPhotoValue
          ? isHi
            ? 'आधार कार्ड फ़ोटो सुरक्षित रूप से सेव हो गई (केवल Master Admin सत्यापन हेतु)।'
            : 'Aadhaar card photo saved securely (Master Admin verification only).'
          : isHi
          ? 'आधार कार्ड फ़ोटो हटा दी गई।'
          : 'Aadhaar card photo removed.'
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingAadhaarPhoto(false);
    }
  };

  const handleSaveBankUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const existing = user?.bankUpi;
    if (!qrImage && !existing?.accountNumber && !existing?.upiId) {
      setError(
        isHi
          ? 'कृपया पहले अपना भुगतान QR कोड इमेज अपलोड करें।'
          : 'Please upload your payment QR code image first.'
      );
      return;
    }
    setSavingBank(true);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/profile', {
        method: 'PATCH',
        body: {
          bankUpi: {
            accountHolder: existing?.accountHolder || user?.name || '',
            bankName: existing?.bankName || '',
            accountNumber: existing?.accountNumber || '',
            ifsc: existing?.ifsc || '',
            branchName: existing?.branchName || '',
            notes: existing?.notes || '',
            upiId: existing?.upiId || '',
            qrImage,
          },
        },
      });
      onUserUpdated(res.user);
      setNotice(
        isHi
          ? 'आपका भुगतान QR कोड सुरक्षित रूप से सेव हो गया है।'
          : 'Your payment QR code has been saved securely.'
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingBank(false);
    }
  };

  const handleChangeMobile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingMobile(true);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/account/change-mobile', {
        method: 'POST',
        body: {
          currentPin: mobileChangePin.trim(),
          newMobile: newMobileInput.trim(),
        },
      });
      onUserUpdated(res.user);
      onRefreshAll();
      setNewMobileInput('');
      setMobileChangePin('');
      setNotice(
        isHi
          ? `आपका मोबाइल नंबर सफलतापूर्वक बदलकर ${res.user.mobile} कर दिया गया है।`
          : `Your mobile number has been updated to ${res.user.mobile}.`
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingMobile(false);
    }
  };

  const handleChangeCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (nextEmpCat === 'shopkeeper' && nextShopCatId === '__custom__' && customCategoryInput.trim().length < 2) {
      setError(
        isHi
          ? 'कृपया अपनी नई श्रेणी का नाम नीचे दिए बॉक्स में लिखें'
          : 'Please write your custom category name in the box'
      );
      return;
    }
    setSavingCategory(true);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/account/change-category', {
        method: 'POST',
        body: {
          currentPin: categoryChangePin.trim(),
          employeeCategory: nextEmpCat,
          shopCategoryId: nextEmpCat === 'shopkeeper' ? nextShopCatId : undefined,
          customCategoryName: customCategoryInput.trim(),
        },
      });
      onUserUpdated(res.user);
      onRefreshAll();
      setCategoryChangePin('');
      setNotice(
        isHi
          ? 'आपकी श्रेणी (Category) पासवर्ड सत्यापन के साथ सफलतापूर्वक बदल दी गई है।'
          : 'Your category has been updated after PIN verification.'
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingCategory(false);
    }
  };

  const handleAdvanceOrder = async (order: Order, nextStatus: OrderStatus, confirmPayment = false) => {
    try {
      void requestPushPermissionAndSync(user, { onlyOncePrompt: true });
      await apiRequest(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus, confirmPayment },
      });
      if (nextStatus === 'delivered') {
        void triggerServerPushNotification({
          event: 'order_completed',
          orderId: order.id,
          actorId: user?.id,
        });
      }
      setNotice(isHi ? `ऑर्डर ${order.receiptNo} अपडेट हो गया।` : `Order ${order.receiptNo} updated.`);
      onRefreshAll();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSettleCod = async (orderId: string) => {
    try {
      await apiRequest(`/api/orders/${orderId}/settle`, { method: 'POST' });
      setNotice(isHi ? 'COD/UPI सेटलमेंट रसीद दर्ज हो गई।' : 'COD/UPI settlement recorded.');
      onRefreshAll();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleUpdateBooking = async (bookingId: string, status: string, confirmPayment = false) => {
    try {
      void requestPushPermissionAndSync(user, { onlyOncePrompt: true });
      await apiRequest(`/api/bookings/${bookingId}`, {
        method: 'PATCH',
        body: { status, confirmPayment },
      });
      if (status === 'completed') {
        void triggerServerPushNotification({
          event: 'booking_completed',
          bookingId,
          actorId: user?.id,
        });
      }
      onRefreshAll();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleUpdateTokenStatus = async (
    tokenId: string,
    status: 'called' | 'completed' | 'cancelled'
  ) => {
    setError(null);
    try {
      await apiRequest(`/api/tokens/${tokenId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      setNotice(
        status === 'called'
          ? isHi
            ? 'टोकन ग्राहक को बुलाया गया।'
            : 'Token called.'
          : status === 'completed'
          ? isHi
            ? 'टोकन पूर्ण चिह्नित किया गया।'
            : 'Token marked completed.'
          : isHi
          ? 'टोकन रद्द किया गया।'
          : 'Token cancelled.'
      );
      onRefreshAll();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAddLedgerEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleanedAmt = Number(String(ledAmount).replace(/[^\d.]/g, ''));
    if (!Number.isFinite(cleanedAmt) || cleanedAmt <= 0) {
      setError(isHi ? 'कृपया सही राशि (₹1 या अधिक) लिखें' : 'Enter a valid positive amount');
      return;
    }
    const cleanLedUtr = normalizeUtrValue(ledUtr);
    if (ledMethod === 'QR / UTR' && !isValidUtr12(cleanLedUtr)) {
      setError(
        isHi
          ? 'ऑनलाइन QR भुगतान के लिए कम से कम 12 अंकों/अक्षरों का मान्य UTR नंबर दर्ज करें।'
          : 'Please enter a valid 12+ character UTR number for online QR payment.'
      );
      return;
    }
    setSavingLedger(true);
    try {
      await apiRequest('/api/ledger', {
        method: 'POST',
        body: {
          direction: ledDirection,
          amount: cleanedAmt,
          method: ledMethod,
          transactionId: ledMethod === 'QR / UTR' ? cleanLedUtr : undefined,
          counterparty: ledCounterparty.trim() || (isHi ? 'स्थानीय ग्राहक/पार्टनर' : 'Local party'),
          note: ledNote.trim(),
        },
      });
      setLedAmount('');
      setLedCounterparty('');
      setLedUtr('');
      setLedNote('');
      setNotice(isHi ? `₹${cleanedAmt} का लेन-देन (${ledMethod}) सुरक्षित दर्ज हो गया।` : `₹${cleanedAmt} transaction (${ledMethod}) recorded.`);
      onRefreshAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingLedger(false);
    }
  };

  const handleRecordSubscription = async (fee: number) => {
    setError(null);
    const cleanUtr = normalizeUtrValue(subUtr);
    if (!isValidUtr12(cleanUtr, true)) {
      setError(
        isHi
          ? 'कृपया भुगतान के बाद कम से कम 12 अंकों/अक्षरों का मान्य UTR नंबर दर्ज करें (कम से कम 8 अंक आवश्यक)।'
          : 'Please enter a valid 12+ character UTR number after payment (at least 8 digits required).'
      );
      return;
    }
    setSubSubmitting(true);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/ledger', {
        method: 'POST',
        body: {
          direction: 'subscription',
          amount: fee,
          method: 'QR / UTR',
          transactionId: cleanUtr,
          counterparty: subscriptionPayee?.accountHolder || 'Mr Deepak Pal',
          note: `मासिक सदस्यता भुगतान (QR · UTR: ${cleanUtr})`,
        },
      });
      onUserUpdated(res.user);
      onRefreshAll();
      setSubUtr('');
      setShowSubPayPanel(false);
      setNotice(
        isHi
          ? `₹${fee} सदस्यता भुगतान (UTR: ${cleanUtr}) पुष्ट हो गया — अब आपकी दुकान/सेवा ग्राहकों की लिस्टिंग में लाइव दिख रही है (वैधता 30 दिन)।`
          : `₹${fee} subscription payment (UTR: ${cleanUtr}) confirmed — your shop/service is now live in customer listings (30 days validity).`
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8 space-y-4">
        <div className="rounded-3xl bg-white border border-slate-200 p-8 sm:p-10 text-center space-y-4">
          <h1 className="text-2xl font-bold text-slate-900">
            {isHi ? 'अपना अकाउंट खोलें' : 'Open Your Account'}
          </h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {isHi
              ? 'अपने 10 अंकों के मोबाइल नंबर और 4 अंकों के पासवर्ड से लॉगिन करें (स्थायी सेशन सक्रिय रहेगा)।'
              : 'Login with your 10-digit mobile number and 4-digit PIN (persistent session stays signed in).'}
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[48px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm cursor-pointer"
          >
            {isHi ? 'अकाउंट लॉग-इन करें' : 'Account Login'}
          </button>
          {(onOpenRegisterCustomer || onOpenRegisterEmployee) && (
            <div className="pt-4 border-t border-slate-100 space-y-2.5">
              <p className="text-xs font-medium text-slate-500">
                {isHi ? 'पहली बार आए हैं? नया अकाउंट बनाएँ:' : 'New here? Create an account:'}
              </p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                {onOpenRegisterCustomer && (
                  <button
                    type="button"
                    onClick={onOpenRegisterCustomer}
                    className="min-h-[44px] px-5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 font-semibold text-sm cursor-pointer"
                  >
                    {isHi ? 'ग्राहक जोड़ें (₹0 मुफ्त)' : 'Create Customer Account'}
                  </button>
                )}
                {onOpenRegisterEmployee && (
                  <button
                    type="button"
                    onClick={onOpenRegisterEmployee}
                    className="min-h-[44px] px-5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold text-sm cursor-pointer"
                  >
                    {isHi ? 'दुकान / सेवा जोड़ें' : 'Register Shop / Service'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const roleMeta = EMPLOYEE_ROLES.find((r) => r.id === user.employeeCategory);
  const myCategoryFee =
    (user.employeeCategory && subscriptionConfig.categoryFees[user.employeeCategory]) ??
    subscriptionConfig.defaultMonthlyFee;
  const effectiveMonthlyFee =
    subscriptionConfig.mode === 'FREE' || user.subscriptionFreeOverride ? 0 : myCategoryFee;

  // Incoming Orders & Service Bookings received by this employee (latest first)
  const myIncomingOrders = useMemo(
    () =>
      isEmployee && user
        ? sortLatestFirst(
            orders.filter((o) => o.shopkeeperId === user.id || o.deliveryPartnerId === user.id)
          )
        : [],
    [isEmployee, user, orders]
  );
  const myIncomingBookings = useMemo(
    () =>
      isEmployee && user
        ? sortLatestFirst(bookings.filter((b) => b.providerId === user.id))
        : [],
    [isEmployee, user, bookings]
  );
  const totalIncomingCount = myIncomingOrders.length + myIncomingBookings.length;
  const pendingIncomingCount =
    myIncomingOrders.filter((o) => o.status === 'placed').length +
    myIncomingBookings.filter((b) => b.status === 'requested').length;
  const activeIncomingCount =
    myIncomingOrders.filter((o) => ['accepted', 'preparing', 'out_for_delivery', 'on_the_way'].includes(o.status)).length +
    myIncomingBookings.filter((b) => ['accepted', 'in_progress'].includes(b.status)).length;
  const completedIncomingCount =
    myIncomingOrders.filter((o) => o.status === 'delivered').length +
    myIncomingBookings.filter((b) => b.status === 'completed').length;

  const isTokenEnabledOwner =
    isEmployee &&
    (user.employeeCategory === 'boys_salon' ||
      user.employeeCategory === 'beauty_parlour' ||
      user.employeeCategory === 'csc_operator' ||
      (user.employeeCategory === 'shopkeeper' &&
        (user.shopProfile?.categoryId === 'all_beauty_parlour_shop' ||
          user.shopProfile?.categoryId === 'all_csc_center_shop')));

  const myIncomingTokens = isTokenEnabledOwner
    ? tokens.filter((tk) => tk.targetId === user.id)
    : [];
  const activeIncomingTokens = myIncomingTokens.filter(
    (tk) => tk.status === 'waiting' || tk.status === 'called'
  );

  const pinSecurityCards = (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* PIN-Verified Change Mobile Number */}
      <form
        onSubmit={handleChangeMobile}
        className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3.5"
      >
        <div className="flex items-center gap-2">
          <Phone className="w-5 h-5 text-emerald-700" />
          <h3 className="text-base font-bold text-slate-900">
            {isHi ? 'मोबाइल नंबर बदलें (पासवर्ड डालकर)' : 'Change Mobile Number (PIN Verified)'}
          </h3>
        </div>
        <p className="text-xs text-slate-600">
          {isHi
            ? `वर्तमान नंबर: ${user.mobile} · नया 10-अंक मोबाइल नंबर और अपना वर्तमान 4-अंक पासवर्ड डालकर तुरंत बदलें।`
            : `Current mobile: ${user.mobile} · Enter a new 10-digit mobile number and your current 4-digit PIN.`}
        </p>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {isHi ? 'नया 10-अंक मोबाइल नंबर *' : 'New 10-Digit Mobile Number *'}
          </label>
          <input
            type="tel"
            inputMode="numeric"
            required
            maxLength={10}
            value={newMobileInput}
            onChange={(e) => setNewMobileInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
            placeholder={isHi ? 'नया 10 अंकों का मोबाइल नंबर लिखें' : 'Enter new 10-digit mobile'}
            className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {isHi ? 'वर्तमान 4-अंक पासवर्ड (PIN) *' : 'Current 4-Digit PIN *'}
          </label>
          <div className="relative">
            <input
              type={showMobilePin ? 'text' : 'password'}
              inputMode="numeric"
              required
              maxLength={4}
              value={mobileChangePin}
              onChange={(e) => setMobileChangePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder={isHi ? 'अपना 4-अंक पासवर्ड डालें' : 'Enter your 4-digit PIN'}
              className="w-full min-h-[44px] pl-3 pr-11 rounded-xl border border-slate-300 text-sm font-mono tracking-widest"
            />
            <button
              type="button"
              onClick={() => setShowMobilePin((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 cursor-pointer"
            >
              {showMobilePin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>
        <button
          type="submit"
          disabled={savingMobile}
          className="w-full min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
        >
          {savingMobile
            ? isHi
              ? 'बदला जा रहा है...'
              : 'Updating...'
            : isHi
            ? 'मोबाइल नंबर बदलें'
            : 'Update Mobile Number'}
        </button>
      </form>

      {/* PIN-Verified Change Category + Write Custom Category */}
      <form
        onSubmit={handleChangeCategory}
        className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3.5"
      >
        <div className="flex items-center gap-2">
          <Tag className="w-5 h-5 text-emerald-700" />
          <h3 className="text-base font-bold text-slate-900">
            {isHi ? 'अपनी श्रेणी (Category) बदलें (पासवर्ड डालकर)' : 'Change Category (PIN Verified)'}
          </h3>
        </div>
        <p className="text-xs text-slate-600">
          {isHi
            ? 'अपना 4-अंक पासवर्ड डालकर अपनी कर्मचारी या दुकान की श्रेणी बदलें। यदि आपकी श्रेणी सूची में नहीं है तो नीचे लिखें।'
            : 'Change your role or shop category using your 4-digit PIN. If not in the list, write your category below.'}
        </p>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {isHi ? 'कर्मचारी / काम की श्रेणी' : 'Employee / Service Category'}
          </label>
          <select
            value={nextEmpCat}
            onChange={(e) => setNextEmpCat(e.target.value as EmployeeCategory)}
            className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
          >
            {EMPLOYEE_ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {isHi ? r.labelHi : r.labelEn}
              </option>
            ))}
          </select>
        </div>

        {nextEmpCat === 'shopkeeper' && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {isHi ? 'दुकान की श्रेणी चुनें' : 'Shop Category'}
            </label>
            <select
              value={nextShopCatId}
              onChange={(e) => setNextShopCatId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {isHi ? c.nameHi : c.nameEn}
                </option>
              ))}
              <option value="__custom__">
                {isHi ? '+ सूची में नहीं है — अपनी श्रेणी लिखें' : '+ Not in list — Write your category'}
              </option>
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-emerald-900 mb-1">
            {isHi ? 'अपनी श्रेणी लिखें (यदि सूची में नहीं है)' : 'Write Your Category (If not in list)'}
          </label>
          <input
            type="text"
            value={customCategoryInput}
            onChange={(e) => setCustomCategoryInput(e.target.value)}
            placeholder={isHi ? 'जैसे: खाद-बीज दुकान, प्लंबर, बढ़ई, सिलाई केंद्र...' : 'e.g. Seeds Shop, Plumber, Carpenter...'}
            className="w-full min-h-[44px] px-3 rounded-xl border border-emerald-300 bg-emerald-50/40 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {isHi ? 'वर्तमान 4-अंक पासवर्ड (PIN) *' : 'Current 4-Digit PIN *'}
          </label>
          <div className="relative">
            <input
              type={showCatPin ? 'text' : 'password'}
              inputMode="numeric"
              required
              maxLength={4}
              value={categoryChangePin}
              onChange={(e) => setCategoryChangePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder={isHi ? 'अपना 4-अंक पासवर्ड डालें' : 'Enter your 4-digit PIN'}
              className="w-full min-h-[44px] pl-3 pr-11 rounded-xl border border-slate-300 text-sm font-mono tracking-widest"
            />
            <button
              type="button"
              onClick={() => setShowCatPin((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 cursor-pointer"
            >
              {showCatPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={savingCategory}
          className="w-full min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
        >
          {savingCategory
            ? isHi
              ? 'सेव हो रहा है...'
              : 'Updating...'
            : isHi
            ? 'श्रेणी बदलें / सेव करें'
            : 'Save Category Change'}
        </button>
      </form>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Top Employee / Customer Account Room Header with Explicit Logout Button */}
      <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold text-emerald-800">
            {user.role === 'customer'
              ? isHi
                ? 'ग्राहक अकाउंट · हमेशा मुफ्त (₹0) · स्थायी सेशन सक्रिय'
                : 'Customer Account · Always Free (₹0) · Persistent Session Active'
              : `${isHi ? 'कर्मचारी अकाउंट रूम' : 'Employee Account Room'} · ${isHi ? roleMeta?.labelHi : roleMeta?.labelEn}${user.customCategoryName ? ` (${user.customCategoryName})` : ''} · ${isHi ? 'स्थायी सेशन सक्रिय' : 'Persistent Session'}`}
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-0.5">
            {isShopkeeper ? user.shopProfile?.shopName || user.name : user.name}
          </h1>
          {isShopkeeper && user.shopProfile?.shopName && (
            <p className="text-xs font-medium text-slate-600 mt-0.5">
              {isHi ? 'दुकानदार / मालिक:' : 'Owner:'} <span className="font-semibold text-slate-800">{user.name}</span>
            </p>
          )}
          <div className="mt-2 space-y-1.5 text-xs text-slate-700">
            <div className="flex items-start gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
              <span>
                <span className="font-semibold text-slate-800">{isHi ? 'पूरा पता: ' : 'Full Address: '}</span>
                {formatFullCustomerAddress(user.address, isHi)}
              </span>
            </div>
            {(() => {
              const myPhone = formatCustomerPhone(user, isHi);
              return (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {myPhone.hasPhone && myPhone.telHref ? (
                    <a
                      href={myPhone.telHref}
                      className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-slate-800 hover:text-emerald-800"
                    >
                      <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>
                        {isHi ? 'मोबाइल:' : 'Mobile:'} {myPhone.display}
                      </span>
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-slate-500">
                      <Phone className="w-3.5 h-3.5 shrink-0" />
                      <span>{myPhone.display}</span>
                    </span>
                  )}
                  {myPhone.hasWhatsapp && myPhone.whatsappHref && (
                    <a
                      href={myPhone.whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-emerald-800 hover:underline"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>
                        WhatsApp: {myPhone.whatsappDisplay}
                      </span>
                    </a>
                  )}
                </div>
              );
            })()}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isEmployee && isShopkeeper && (
            <div className="inline-flex items-center rounded-xl bg-slate-100 border border-slate-200 p-1">
              <button
                type="button"
                disabled={savingShopOpen}
                onClick={() => handleToggleShopOpen(true)}
                className={`min-h-[42px] px-3.5 rounded-lg text-xs font-bold cursor-pointer transition-colors disabled:opacity-60 ${
                  shopIsOpen
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                {isHi ? 'दुकान चालू (On)' : 'Shop On'}
              </button>
              <button
                type="button"
                disabled={savingShopOpen}
                onClick={() => handleToggleShopOpen(false)}
                className={`min-h-[42px] px-3.5 rounded-lg text-xs font-bold cursor-pointer transition-colors disabled:opacity-60 ${
                  !shopIsOpen
                    ? 'bg-red-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                {isHi ? 'दुकान बंद (Off)' : 'Shop Off'}
              </button>
            </div>
          )}

          {isEmployee && !isShopkeeper && (
            <div className="inline-flex rounded-xl bg-slate-100 border border-slate-200 p-1">
              <button
                type="button"
                onClick={() => handleQuickAvailability('available')}
                className={`min-h-[42px] px-3.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  availability === 'available'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                {isHi ? 'सेवा चालू (On)' : 'Service On'}
              </button>
              <button
                type="button"
                onClick={() => handleQuickAvailability('busy')}
                className={`min-h-[42px] px-3.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  availability === 'busy'
                    ? 'bg-red-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                {isHi ? 'सेवा बंद (Off)' : 'Service Off'}
              </button>
            </div>
          )}

          {/* Explicit Logout button — only way user logs out voluntarily */}
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[44px] px-4 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{isHi ? 'लॉग-आउट' : 'Logout'}</span>
          </button>
        </div>
      </div>

      {/* Dedicated Employee Account Room: Tappable Incoming Orders & Status Counter */}
      {isEmployee && (
        <button
          type="button"
          onClick={() => {
            setTab('orders');
            setShowIncomingOrdersModal(true);
            onRefreshAll();
          }}
          className="w-full text-left rounded-2xl bg-emerald-900 hover:bg-emerald-950 text-white p-5 transition-colors cursor-pointer space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ClipboardList className="w-5 h-5 text-emerald-300" />
              <div>
                <div className="text-xs font-semibold text-emerald-200">
                  {isHi ? 'कर्मचारी अकाउंट · मेरे पास आए ऑर्डर व बुकिंग' : 'Employee Account · Incoming Orders & Bookings'}
                </div>
                <div className="text-lg font-bold">
                  {isHi
                    ? `कुल ${totalIncomingCount} ऑर्डर आए हैं — स्थिति देखने के लिए टैप करें`
                    : `${totalIncomingCount} Total Incoming Orders — Tap to inspect`}
                </div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-white/15 px-3 py-2 rounded-xl">
              <span>{isHi ? 'ऑर्डर सूची खोलें' : 'Open Orders'}</span>
              <ArrowRight className="w-4 h-4" />
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-white/10 p-3">
              <div className="text-[11px] text-emerald-200">{isHi ? 'कुल आए ऑर्डर' : 'Total Received'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">{totalIncomingCount}</div>
            </div>
            <div className="rounded-xl bg-white/10 p-3">
              <div className="text-[11px] text-amber-200">{isHi ? 'नए / लंबित' : 'New / Pending'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">{pendingIncomingCount}</div>
            </div>
            <div className="rounded-xl bg-white/10 p-3">
              <div className="text-[11px] text-sky-200">{isHi ? 'चालू / रास्ते में' : 'Active / In Progress'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">{activeIncomingCount}</div>
            </div>
            <div className="rounded-xl bg-white/10 p-3">
              <div className="text-[11px] text-emerald-200">{isHi ? 'पूर्ण / डिलीवर' : 'Completed / Delivered'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">{completedIncomingCount}</div>
            </div>
          </div>
        </button>
      )}

      {/* Salon & CSC Owner Live Token Queue Management Card */}
      {isTokenEnabledOwner && (
        <div className="rounded-2xl bg-amber-50/75 border border-amber-300 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
                <Ticket className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {user.employeeCategory === 'csc_operator' ||
                  user.shopProfile?.categoryId === 'all_csc_center_shop'
                    ? isHi
                      ? 'CSC सेंटर टोकन कतार (आए हुए टोकन)'
                      : 'CSC Center Token Queue'
                    : isHi
                    ? 'सैलून टोकन कतार (आए हुए टोकन)'
                    : 'Salon Token Queue'}
                </h2>
                <p className="text-xs text-slate-700">
                  {isHi
                    ? `प्रतीक्षा / चालू टोकन: ${activeIncomingTokens.length} · कुल टोकन: ${myIncomingTokens.length}`
                    : `Waiting / Active Tokens: ${activeIncomingTokens.length} · Total: ${myIncomingTokens.length}`}
                </p>
              </div>
            </div>
          </div>

          {myIncomingTokens.length === 0 ? (
            <div className="rounded-xl bg-white border border-amber-200 p-4 text-xs text-slate-600">
              {isHi
                ? 'अभी कोई ग्राहक टोकन नहीं आया है। जैसे ही ग्राहक टोकन लेंगे, वे क्रम से यहाँ दिखेंगे।'
                : 'No customer tokens issued yet. Incoming tokens will appear here in sequence.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {myIncomingTokens.slice(0, 15).map((tk) => (
                <div
                  key={tk.id}
                  className="rounded-xl bg-white border border-amber-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center font-black font-mono tabular-nums text-amber-900 text-lg shrink-0">
                      #{tk.tokenNumber}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {tk.customerName}
                      </div>
                      <div className="text-xs text-slate-600">
                        {tk.tokenDate}
                        {tk.serviceNote ? ` · ${tk.serviceNote}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {tk.status === 'waiting' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateTokenStatus(tk.id, 'called')}
                        className="min-h-[38px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                      >
                        {isHi ? 'बुलाएँ (Call)' : 'Call Next'}
                      </button>
                    )}
                    {(tk.status === 'waiting' || tk.status === 'called') && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleUpdateTokenStatus(tk.id, 'completed')}
                          className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                        >
                          {isHi ? 'पूर्ण करें' : 'Complete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateTokenStatus(tk.id, 'cancelled')}
                          className="min-h-[38px] px-3 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
                        >
                          {isHi ? 'रद्द' : 'Cancel'}
                        </button>
                      </>
                    )}
                    {tk.status === 'completed' && (
                      <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                        {isHi ? 'पूर्ण' : 'Completed'}
                      </span>
                    )}
                    {tk.status === 'cancelled' && (
                      <span className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg">
                        {isHi ? 'रद्द' : 'Cancelled'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Employee Instant Call & WhatsApp ON/OFF Switch + Calling Time Setting (Fixed 10 AM–10 PM IST always enforced) */}
      {isEmployee && (
        <div
          className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
            contactEnabled
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-slate-100 border-slate-300'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  contactEnabled ? 'bg-emerald-700 text-white' : 'bg-slate-400 text-white'
                }`}
              >
                {contactEnabled ? <Phone className="w-5 h-5" /> : <PhoneOff className="w-5 h-5" />}
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  {isHi
                    ? 'ग्राहक कॉल और WhatsApp संपर्क नियंत्रण (ON / OFF)'
                    : 'Customer Call & WhatsApp Control (ON / OFF)'}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {contactEnabled
                    ? isHi
                      ? 'अभी चालू (ON) है — ग्राहक सीधे कॉल (tel:) या WhatsApp से बिना रुकावट आपसे संपर्क कर सकते हैं। (ग्राहक का नंबर हमेशा गोपनीय रहता है)'
                      : 'Currently ON — customers can reach you directly via Call or WhatsApp without interruption. (Customer numbers remain private)'
                    : isHi
                    ? 'अभी बंद (OFF) है — ग्राहक को आपका कॉल व WhatsApp विकल्प नहीं दिखेगा। आप कभी भी वापस चालू कर सकते हैं।'
                    : 'Currently OFF — Call & WhatsApp are hidden from customers. Turn back ON anytime.'}
                </p>
              </div>
            </div>

            <div className="inline-flex rounded-xl bg-white border border-slate-300 p-1 shrink-0 self-start sm:self-center">
              <button
                type="button"
                disabled={savingContactToggle}
                onClick={() => handleToggleContact(true)}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  contactEnabled
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isHi ? 'चालू (ON)' : 'ON'}
              </button>
              <button
                type="button"
                disabled={savingContactToggle}
                onClick={() => handleToggleContact(false)}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  !contactEnabled
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isHi ? 'बंद (OFF)' : 'OFF'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Employee Subscription Status Strip (Controlled by Master Admin FREE / ON / OFF) */}
      {isEmployee && (
        <div className="rounded-2xl bg-slate-100 border border-slate-200 p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm">
              <span className="font-bold text-slate-900">
                {isHi ? 'कर्मचारी सदस्यता स्थिति: ' : 'Employee Subscription Status: '}
              </span>
              {subscriptionConfig.mode === 'FREE' || user.subscriptionFreeOverride ? (
                <span className="font-semibold text-emerald-800">
                  {isHi
                    ? 'मुफ्त (₹0) — Master Admin द्वारा शुल्क माफ'
                    : 'FREE (₹0) — Waived by Master Admin'}
                </span>
              ) : subscriptionConfig.mode === 'OFF' ? (
                <span className="font-semibold text-slate-700">
                  {isHi
                    ? 'शुल्क वसूली अस्थायी रूप से बंद (OFF) — आपका खाता बिना किसी रुकावट के चालू रहेगा'
                    : 'Billing temporarily paused (OFF) — your account stays fully active'}
                </span>
              ) : hasActiveSubscription ? (
                <span className="font-semibold text-emerald-800">
                  {isHi
                    ? `सदस्यता पुष्ट (दुकान लाइव है) · ₹${effectiveMonthlyFee}/माह · वैधता: ${user.subscriptionValidUntil}`
                    : `Subscription Active (Shop Live) · ₹${effectiveMonthlyFee}/month · Valid until: ${user.subscriptionValidUntil}`}
                </span>
              ) : (
                <span className="font-semibold text-amber-900">
                  {isHi
                    ? `₹${effectiveMonthlyFee}/माह · अभी UTR पुष्ट नहीं है (मान्य UTR दर्ज करने के बाद ही आपकी दुकान ग्राहकों को दिखेगी)`
                    : `₹${effectiveMonthlyFee}/month · UTR not confirmed yet (your shop will appear to customers after valid UTR confirmation)`}
                </span>
              )}
            </div>

            {subscriptionConfig.mode === 'ON' && !user.subscriptionFreeOverride && (
              <button
                type="button"
                onClick={() => setShowSubPayPanel((v) => !v)}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {showSubPayPanel
                  ? isHi
                    ? 'भुगतान विकल्प बंद करें'
                    : 'Close Payment Panel'
                  : isHi
                  ? `₹${effectiveMonthlyFee} सदस्यता भुगतान (QR कोड + 12-अंक UTR)`
                  : `Pay ₹${effectiveMonthlyFee} Subscription (QR Code + 12-Digit UTR)`}
              </button>
            )}
          </div>

          {!hasActiveSubscription && subscriptionConfig.mode === 'ON' && !user.subscriptionFreeOverride && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-medium leading-relaxed">
              {isHi
                ? `नियम: जब तक आप ₹${effectiveMonthlyFee} का भुगतान करके नीचे कम से कम 12 अंकों/अक्षरों का मान्य UTR नंबर सबमिट नहीं करते, तब तक आपकी दुकान/सेवा ग्राहकों की लिस्टिंग में नहीं दिखेगी।`
                : `Rule: Your shop/service remains hidden from customer listings until you pay ₹${effectiveMonthlyFee} and submit a valid 12+ character UTR number below.`}
            </div>
          )}

          {showSubPayPanel && subscriptionConfig.mode === 'ON' && !user.subscriptionFreeOverride && (
            <div className="rounded-xl bg-white border border-emerald-200 p-4 space-y-4">
              <UpiAppSelector
                lang={lang}
                amount={effectiveMonthlyFee}
                payeeName={subscriptionPayee?.accountHolder || 'Mr Deepak Pal'}
                payeeUpiId={subscriptionPayee?.upiId || '6261921302@ptyes'}
                payeeQrImage={subscriptionPayee?.qrImage}
                transactionNote={`DafaiBazaar Subscription ${user.mobile}`}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-3 border-t border-slate-100">
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-slate-800">
                      {isHi
                        ? 'भुगतान के बाद 12-अंक का UTR नंबर भरें *'
                        : 'Enter 12-Digit UTR Number After Payment *'}
                    </label>
                    <span
                      className={`text-[11px] font-mono font-bold ${
                        isValidUtr12(subUtr, true) ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {normalizeUtrValue(subUtr).length}/12
                    </span>
                  </div>
                  <input
                    type="text"
                    value={subUtr}
                    onChange={(e) => setSubUtr(normalizeUtrValue(e.target.value))}
                    minLength={12}
                    maxLength={24}
                    placeholder={isHi ? 'कम से कम 12 अंकों/अक्षरों का UTR लिखें' : 'Enter 12+ character UTR number'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-mono tracking-wide"
                  />
                </div>
                <button
                  type="button"
                  disabled={subSubmitting}
                  onClick={() => handleRecordSubscription(effectiveMonthlyFee)}
                  className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  {subSubmitting
                    ? isHi
                      ? 'सबमिट हो रहा है...'
                      : 'Submitting...'
                    : isHi
                    ? `UTR सबमिट करें (₹${effectiveMonthlyFee})`
                    : `Submit UTR (₹${effectiveMonthlyFee})`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
          {error}
        </div>
      )}

      {/* Customer Dashboard Summary + Self-Only Personal Bank / UPI Section */}
      {user.role === 'customer' && (
        <div className="space-y-6">
          {/* Complete Hindi Quick Account Menu (Zero Clipped Sections) */}
          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              {isHi ? 'मेरा अकाउंट मेनू' : 'My Account Menu'}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
              <button
                type="button"
                onClick={onOpenOrders}
                className="min-h-[54px] px-3 py-2.5 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-900 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 text-center cursor-pointer transition-colors"
              >
                <ShoppingBag className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>{isHi ? `मेरे ऑर्डर (${orders.length})` : `My Orders (${orders.length})`}</span>
              </button>
              <button
                type="button"
                onClick={onOpenOrders}
                className="min-h-[54px] px-3 py-2.5 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-900 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 text-center cursor-pointer transition-colors"
              >
                <ClipboardList className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>{isHi ? `मेरी बुकिंग (${bookings.length})` : `My Bookings (${bookings.length})`}</span>
              </button>
              <button
                type="button"
                onClick={onOpenFavorites}
                className="min-h-[54px] px-3 py-2.5 rounded-xl bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-900 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 text-center cursor-pointer transition-colors"
              >
                <Heart className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{isHi ? `पसंदीदा (${favoriteCount})` : `Favorites (${favoriteCount})`}</span>
              </button>
              <button
                type="button"
                onClick={() => becomeEmployeeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="min-h-[54px] px-3 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-950 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 text-center cursor-pointer transition-colors"
              >
                <Store className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>{isHi ? 'दुकान / सेवा जोड़ें' : 'Add Shop / Service'}</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="col-span-2 sm:col-span-1 min-h-[54px] px-3 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 text-center cursor-pointer transition-colors"
              >
                <LogOut className="w-4 h-4 text-red-700 shrink-0" />
                <span>{isHi ? 'लॉग-आउट' : 'Logout'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="text-xs text-slate-500">{isHi ? 'कुल ऑर्डर' : 'Total Orders'}</div>
              <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {orders.length}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="text-xs text-slate-500">{isHi ? 'सेवा / वाहन बुकिंग' : 'Service Bookings'}</div>
              <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {bookings.length}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="text-xs text-slate-500">{isHi ? 'ग्राहक सदस्यता व कमीशन' : 'Customer Fee & Commission'}</div>
              <div className="text-3xl font-bold font-mono tabular-nums text-emerald-800 mt-1">₹0</div>
            </div>
          </div>

          {/* Customer Inside-Account Upgrade: Create Shopkeeper or Employee Account */}
          <div ref={becomeEmployeeRef}>
            <BecomeEmployeeCard
              lang={lang}
              user={user}
              categories={categories}
              onUpgraded={(updated) => {
                onUserUpdated(updated);
                onRefreshAll();
                setNotice(
                  isHi
                    ? 'बधाई हो! आपका दुकानदार / कर्मचारी अकाउंट सफलतापूर्वक बन गया है।'
                    : 'Congratulations! Your Shopkeeper / Employee account is now active.'
                );
              }}
            />
          </div>

          <form
            onSubmit={handleSaveBankUpi}
            className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 max-w-3xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-emerald-700" />
                <h2 className="text-lg font-bold text-slate-900">
                  {isHi ? 'मेरा भुगतान QR कोड अपलोड / अपडेट करें' : 'Upload / Update My Payment QR Code'}
                </h2>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
                <Lock className="w-3.5 h-3.5" />
                <span>{isHi ? 'केवल आपके लिए (निजी)' : 'Self-Only Private'}</span>
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isHi
                ? 'यहाँ केवल अपना भुगतान QR कोड इमेज अपलोड व सेव करें (बैंक खाता नंबर, IFSC या UPI ID टाइप करने की आवश्यकता नहीं है)। कोई दूसरा व्यक्ति आपका QR कोड नहीं बदल सकता।'
                : 'Upload and save only your payment QR code image here (no need to type bank account number, IFSC, or UPI ID). Nobody else can modify your QR code.'}
            </p>

            {user.bankUpi?.accountNumber && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-slate-500">{isHi ? 'पहले से सेव विवरण: ' : 'Previously Saved: '}</span>
                  <span className="font-bold text-slate-900">{user.bankUpi.bankName || '—'}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {showAccNo
                      ? user.bankUpi.accountNumber
                      : `${'•'.repeat(Math.max(4, user.bankUpi.accountNumber.length - 4))}${user.bankUpi.accountNumber.slice(-4)}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAccNo((v) => !v)}
                  className="text-emerald-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {showAccNo ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showAccNo ? (isHi ? 'छिपाएँ' : 'Hide') : (isHi ? 'दिखाएँ' : 'Show')}</span>
                </button>
              </div>
            )}

            {/* QR Code Image Upload / Update for Customer */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <label className="block text-xs font-bold text-slate-800">
                {isHi
                  ? 'भुगतान QR कोड इमेज अपलोड / बदलें'
                  : 'Upload / Change Payment QR Code Image'}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileImageToDataUrl(f, setQrImage);
                  }}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:bg-emerald-700 file:text-white file:font-semibold cursor-pointer"
                />
                {qrImage && (
                  <button
                    type="button"
                    onClick={() => setQrImage('')}
                    className="min-h-[36px] px-2.5 rounded-lg border border-red-200 bg-white text-red-700 text-xs font-semibold cursor-pointer shrink-0"
                  >
                    {isHi ? 'हटाएँ' : 'Remove'}
                  </button>
                )}
              </div>
              {qrImage ? (
                <div className="pt-2 flex flex-col items-center">
                  <div className="p-2.5 bg-white rounded-2xl border-2 border-emerald-200 shadow-xs">
                    <img
                      src={qrImage}
                      alt={isHi ? 'भुगतान QR कोड' : 'Payment QR Code'}
                      className="w-48 h-48 sm:w-56 sm:h-56 object-contain rounded-xl bg-white"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  {isHi
                    ? 'अभी कोई QR कोड अपलोड नहीं है — गैलरी से साफ QR कोड फ़ोटो चुनें और सेव करें।'
                    : 'No QR code uploaded yet — pick a clear QR code image from your gallery and save.'}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={savingBank}
              className="min-h-[46px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{savingBank ? (isHi ? 'सेव हो रहा है...' : 'Saving...') : isHi ? 'भुगतान QR कोड सेव करें' : 'Save Payment QR Code'}</span>
            </button>
          </form>

          {pinSecurityCards}
        </div>
      )}

      {/* Employee Account Room Navigation Tabs */}
      {isEmployee && (
        <>
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-xl bg-slate-100 w-full">
              <button
                type="button"
                onClick={() => setTab('main')}
                className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                  tab === 'main' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                {isHi ? `मेरा सामान (${myProducts.length})` : `My Products (${myProducts.length})`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('orders');
                  window.setTimeout(() => {
                    ordersSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 40);
                }}
                className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                  tab === 'orders'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {isHi ? `आए हुए ऑर्डर (${totalIncomingCount})` : `Incoming Orders (${totalIncomingCount})`}
              </button>
              <button
                type="button"
                onClick={() => setTab('bank')}
                className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                  tab === 'bank' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                {isHi ? 'भुगतान QR व खाता बही' : 'Payment QR Code & Ledger'}
              </button>
              <button
                type="button"
                onClick={() => setTab('profile')}
                className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                  tab === 'profile' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                {isHi ? 'प्रोफ़ाइल व सेटिंग्स' : 'Profile & Settings'}
              </button>
            </div>

            {(onOpenOrders || onOpenFavorites) && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {onOpenOrders && (
                  <button
                    type="button"
                    onClick={onOpenOrders}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-900 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      {isHi
                        ? `मेरे ऑर्डर व बुकिंग (${myCustomerOrdersCount + myCustomerBookingsCount})`
                        : `My Orders & Bookings (${myCustomerOrdersCount + myCustomerBookingsCount})`}
                    </span>
                  </button>
                )}
                {onOpenFavorites && (
                  <button
                    type="button"
                    onClick={onOpenFavorites}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-900 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Heart className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{isHi ? `पसंदीदा (${favoriteCount})` : `Favorites (${favoriteCount})`}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="col-span-2 sm:col-span-1 min-h-[44px] px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-4 h-4 text-red-700 shrink-0" />
                  <span>{isHi ? 'लॉग-आउट' : 'Logout'}</span>
                </button>
              </div>
            )}
          </div>

          {/* ALL CATEGORIES MAIN TAB: UNLIMITED PRODUCTS VIA CAMERA OR PHONE GALLERY */}
          {tab === 'main' && (
            <div className="space-y-5">
              {!isShopkeeper && (
                <form
                  onSubmit={handleSaveQuickServiceRate}
                  className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3"
                >
                  <div className="flex-1 space-y-1.5">
                    <h3 className="text-sm sm:text-base font-bold text-emerald-950">
                      {isHi
                        ? 'सेवा / कार्य / वाहन की कीमत (₹) बदलें'
                        : 'Update Your Service / Work Rate (₹)'}
                    </h3>
                    <p className="text-xs text-emerald-900/80">
                      {isHi
                        ? 'नई कीमत सेव करते ही ग्राहकों को तुरंत नई दर दिखेगी और नई बुकिंग में लागू होगी।'
                        : 'Saving a new rate immediately updates your listing and future customer bookings.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-emerald-800">
                        ₹
                      </span>
                      <input
                        type="number"
                        min={1}
                        required
                        value={rateAmount}
                        onChange={(e) => setRateAmount(e.target.value)}
                        aria-label={isHi ? 'सेवा कीमत (₹)' : 'Service price (₹)'}
                        className="w-32 min-h-[44px] pl-7 pr-3 rounded-xl border border-emerald-300 bg-white text-sm font-mono font-bold text-slate-900"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingQuickRate}
                      className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Save className="w-4 h-4 shrink-0" />
                      <span>
                        {savingQuickRate
                          ? isHi
                            ? 'सेव हो रहा है...'
                            : 'Saving...'
                          : isHi
                          ? 'कीमत सेव करें'
                          : 'Save Price'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {isHi
                        ? `मेरा सामान / प्रोडक्ट (${myProducts.length}/${MAX_PRODUCTS_PER_SELLER})`
                        : `My Products (${myProducts.length}/${MAX_PRODUCTS_PER_SELLER})`}
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {isHi
                        ? `अधिकतम ${MAX_PRODUCTS_PER_SELLER} सामान एक्टिव रह सकते हैं। नया जोड़ने के लिए पहले कोई पुराना आइटम हटाएँ (Delete)।`
                        : `Up to ${MAX_PRODUCTS_PER_SELLER} active items allowed. Delete any item first to add a new one.`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openAddProductCamera(true)}
                      className={`min-h-[48px] px-5 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                        myProducts.length >= MAX_PRODUCTS_PER_SELLER
                          ? 'bg-slate-200 text-slate-600'
                          : 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      }`}
                    >
                      <Camera className="w-4 h-4" />
                      <span>{isHi ? 'कैमरे से सामान जोड़ें' : 'Add with Camera'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openAddProductCamera(false)}
                      className={`min-h-[48px] px-5 rounded-xl border-2 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                        myProducts.length >= MAX_PRODUCTS_PER_SELLER
                          ? 'bg-slate-100 border-slate-300 text-slate-600'
                          : 'bg-white border-emerald-700 hover:bg-emerald-50 text-emerald-900'
                      }`}
                    >
                      <ImageIcon className="w-4 h-4" />
                      <span>{isHi ? 'गैलरी से सामान जोड़ें' : 'Add from Gallery'}</span>
                    </button>
                  </div>
                </div>

                {myProducts.length >= MAX_PRODUCTS_PER_SELLER && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs font-semibold text-amber-950">
                    {isHi
                      ? `सीमा पूरी (${myProducts.length}/${MAX_PRODUCTS_PER_SELLER}): 5 सामान पहले से जुड़े हैं। नया सामान जोड़ने के लिए पहले नीचे से किसी आइटम को हटाएँ (Delete)।`
                      : `Limit reached (${myProducts.length}/${MAX_PRODUCTS_PER_SELLER}): Delete any existing item below first to free a slot for a new item.`}
                  </div>
                )}
              </div>

              {myProducts.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-slate-600">
                  {isHi
                    ? `अभी कोई सामान नहीं जोड़ा गया है। ऊपर से अधिकतम ${MAX_PRODUCTS_PER_SELLER} सामान जोड़ें।`
                    : `No products added yet. Tap above to add up to ${MAX_PRODUCTS_PER_SELLER} items.`}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {myProducts.map((prod) => (
                    <div
                      key={prod.id}
                      className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex flex-col"
                    >
                      <div className="aspect-4/3 bg-slate-100">
                        <img
                          src={prod.photoData}
                          alt={prod.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <div className="text-xs text-slate-500">
                            {prod.unitWeight} · {isHi ? `स्टॉक: ${prod.stock}` : `Stock: ${prod.stock}`} ·{' '}
                            <span className={prod.available ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                              {prod.available ? (isHi ? 'उपलब्ध' : 'Available') : isHi ? 'बंद' : 'Unavailable'}
                            </span>
                          </div>
                          <h3 className="text-base font-bold text-slate-900 mt-0.5">{prod.name}</h3>
                          <div className="font-mono tabular-nums text-sm font-bold text-slate-900 mt-1">
                            ₹{prod.price}{' '}
                            {prod.mrp > prod.price && (
                              <span className="text-xs text-slate-400 line-through font-normal">₹{prod.mrp}</span>
                            )}
                          </div>

                          {priceEditProdId === prod.id && (
                            <div className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5">
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[11px] font-semibold text-emerald-950 mb-1">
                                    {isHi ? 'नई कीमत (₹) *' : 'New Price (₹) *'}
                                  </label>
                                  <input
                                    type="number"
                                    min={1}
                                    value={quickPriceValue}
                                    onChange={(e) => setQuickPriceValue(e.target.value)}
                                    className="w-full min-h-[38px] px-2.5 rounded-lg border border-emerald-300 bg-white text-sm font-mono font-bold text-slate-900"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                    {isHi ? 'MRP (₹)' : 'MRP (₹)'}
                                  </label>
                                  <input
                                    type="number"
                                    min={1}
                                    value={quickMrpValue}
                                    onChange={(e) => setQuickMrpValue(e.target.value)}
                                    className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-800"
                                  />
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={savingQuickPrice}
                                  onClick={() => handleSaveQuickProductPrice(prod)}
                                  className="flex-1 min-h-[36px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  <span>
                                    {savingQuickPrice
                                      ? isHi
                                        ? 'सेव हो रहा है...'
                                        : 'Saving...'
                                      : isHi
                                      ? 'कीमत सेव करें'
                                      : 'Save Price'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPriceEditProdId(null)}
                                  className="min-h-[36px] px-3 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
                                >
                                  {isHi ? 'रद्द करें' : 'Cancel'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => openQuickPriceEdit(prod)}
                            className="min-h-[38px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Tag className="w-3.5 h-3.5" />
                            <span>{isHi ? 'कीमत बदलें (₹)' : 'Edit Price (₹)'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditProduct(prod)}
                            className="min-h-[38px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{isHi ? 'बदलें / नई फोटो' : 'Edit / Retake'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleAvailability(prod)}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-200 hover:border-emerald-700 text-xs font-semibold text-slate-700 cursor-pointer"
                          >
                            {prod.available ? (isHi ? 'अनुपलब्ध करें' : 'Mark Off') : isHi ? 'उपलब्ध करें' : 'Mark On'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(prod.id)}
                            className="min-h-[38px] px-3 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{isHi ? 'हटाएँ' : 'Delete'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* INCOMING ORDERS & BOOKINGS TAB (Always shows received orders + bookings or clear loading/empty state) */}
          {tab === 'orders' && (
            <div ref={ordersSectionRef} className="space-y-4">
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-emerald-950">
                  {isHi
                    ? `कुल आए ऑर्डर: ${totalIncomingCount}`
                    : `Total Incoming Orders: ${totalIncomingCount}`}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onRefreshAll();
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isHi ? 'ताज़ा करें' : 'Refresh'}</span>
                </button>
              </div>

              {loadingOrders && totalIncomingCount === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm font-medium text-slate-600">
                  {isHi ? 'ऑर्डर सूची लोड हो रही है...' : 'Loading incoming orders...'}
                </div>
              ) : totalIncomingCount === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-slate-500">
                  {isHi
                    ? 'अभी कोई नया ऑर्डर या बुकिंग नहीं आई है।'
                    : 'No incoming orders or bookings yet.'}
                </div>
              ) : (
                <>
                  {myIncomingOrders.map((order) => {
                    const idx = ORDER_TIMELINE_STEPS.findIndex((s) => s.status === order.status);
                    const nextStep = ORDER_TIMELINE_STEPS[idx + 1];
                    const phoneInfo = resolveIncomingCustomerPhone(order, isHi, user);
                    const fullAddress = formatFullCustomerAddress(order.deliveryAddress, isHi);
                    return (
                      <div
                        key={order.id}
                        className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1.5 flex-1 min-w-[220px]">
                            <div className="text-xs font-mono tabular-nums text-slate-500">
                              {order.receiptNo} · {order.paymentMethod.toUpperCase()} · {order.status}
                            </div>
                            <h3 className="text-base font-bold text-slate-900">
                              {order.customerName}
                            </h3>
                            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3 space-y-2 text-xs">
                              <div className="flex flex-col gap-1.5">
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-800">
                                  <div className="flex items-center gap-1.5">
                                    <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                    <span className="font-semibold text-slate-600">
                                      {isHi ? 'कस्टमर मोबाइल:' : 'Customer Mobile:'}
                                    </span>
                                    <span className="font-mono font-bold text-slate-900">
                                      {phoneInfo.display}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <MessageCircle className="w-3.5 h-3.5 text-green-700 shrink-0" />
                                    <span className="font-semibold text-slate-600">
                                      {isHi ? 'WhatsApp:' : 'WhatsApp:'}
                                    </span>
                                    <span className="font-mono font-bold text-slate-900">
                                      {phoneInfo.whatsappDisplay}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  {phoneInfo.hasPhone && phoneInfo.telHref ? (
                                    <a
                                      href={phoneInfo.telHref}
                                      className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                                    >
                                      <Phone className="w-3.5 h-3.5" />
                                      <span>{isHi ? 'सीधे कॉल करें' : 'Call Now'}</span>
                                    </a>
                                  ) : (
                                    <span className="min-h-[32px] px-2.5 rounded-lg bg-slate-200/80 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                                      <PhoneOff className="w-3.5 h-3.5" />
                                      <span>{isHi ? 'कॉल नंबर उपलब्ध नहीं' : 'Call Unavailable'}</span>
                                    </span>
                                  )}
                                  {phoneInfo.hasWhatsapp && phoneInfo.whatsappHref ? (
                                    <a
                                      href={phoneInfo.whatsappHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="min-h-[34px] px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5" />
                                      <span>{isHi ? 'WhatsApp करें' : 'WhatsApp'}</span>
                                    </a>
                                  ) : (
                                    <span className="min-h-[32px] px-2.5 rounded-lg bg-slate-200/80 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                                      <MessageCircle className="w-3.5 h-3.5" />
                                      <span>{isHi ? 'WhatsApp उपलब्ध नहीं' : 'WhatsApp Unavailable'}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-start gap-1.5 text-slate-700 leading-relaxed">
                                <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                                <div>
                                  <span className="font-semibold text-slate-700">
                                    {isHi ? 'पूरा पता: ' : 'Full Address: '}
                                  </span>
                                  <span className="text-slate-900">{fullAddress}</span>
                                </div>
                              </div>
                              <DeliveryShareActions
                                shareTitle={`${isHi ? 'ऑर्डर डिलीवरी' : 'Order Delivery'} · ${order.receiptNo}`}
                                shareText={buildOrderDeliveryShareText(order, isHi, user)}
                                isHi={isHi}
                              />
                            </div>
                            <p className="text-xs text-slate-600">
                              {order.deliveryMethod === 'shopkeeper_self'
                                ? isHi
                                  ? 'डिलीवरी: दुकानदार खुद डिलीवरी'
                                  : 'Delivery: Self-Delivery'
                                : isHi
                                ? 'डिलीवरी: डिलीवरी पार्टनर'
                                : 'Delivery: Delivery Partner'}
                            </p>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="text-lg font-bold text-slate-900">₹{order.totalAmount}</div>
                            <div className="text-xs text-emerald-700 font-semibold">
                              {isHi ? 'कमीशन: ₹0' : 'Commission: ₹0'}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 text-xs text-slate-700">
                          {order.items.map((it) => (
                            <span key={it.productId} className="inline-flex items-center gap-1">
                              <Package className="w-3.5 h-3.5 text-emerald-700" />
                              {it.name} × {it.qty}
                            </span>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                          {nextStep && (
                            <button
                              type="button"
                              onClick={() =>
                                handleAdvanceOrder(
                                  order,
                                  nextStep.status,
                                  nextStep.status === 'delivered' && order.paymentStatus === 'pending'
                                )
                              }
                              className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Truck className="w-4 h-4" />
                              <span>
                                {isHi ? `अगला चरण: ${nextStep.hi}` : `Next: ${nextStep.en}`}
                              </span>
                            </button>
                          )}

                          {order.paymentStatus === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceOrder(order, order.status, true)}
                              className="min-h-[42px] px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              {isHi ? 'COD / UPI भुगतान प्राप्त पुष्टि करें' : 'Confirm COD / UPI Received'}
                            </button>
                          )}

                          {order.settlementStatus === 'pending_settlement' && (
                            <button
                              type="button"
                              onClick={() => handleSettleCod(order.id)}
                              className="min-h-[42px] px-4 rounded-xl border border-emerald-700 text-emerald-800 hover:bg-emerald-50 text-xs font-semibold cursor-pointer"
                            >
                              {isHi ? 'दुकानदार सेटलमेंट पूर्ण करें' : 'Mark Shopkeeper Settled'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {myIncomingBookings.map((bk) => {
                    const bkPhone = resolveIncomingCustomerPhone(bk, isHi, user);
                    const bkFullAddress = formatFullCustomerAddress(bk.customerAddress, isHi);
                    return (
                      <div
                        key={bk.id}
                        className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                      >
                        <div className="space-y-1.5 flex-1 min-w-[220px]">
                          <div className="text-xs font-mono text-slate-500">
                            {bk.bookingNo} · {bk.scheduledDate} · {bk.status.toUpperCase()}
                          </div>
                          <h3 className="text-base font-bold text-slate-900">{bk.serviceSummary}</h3>
                          <p className="text-xs font-semibold text-slate-800">{bk.customerName}</p>
                          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3 space-y-2 text-xs">
                            <div className="flex flex-col gap-1.5">
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-800">
                                <div className="flex items-center gap-1.5">
                                  <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                  <span className="font-semibold text-slate-600">
                                    {isHi ? 'कस्टमर मोबाइल:' : 'Customer Mobile:'}
                                  </span>
                                  <span className="font-mono font-bold text-slate-900">
                                    {bkPhone.display}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <MessageCircle className="w-3.5 h-3.5 text-green-700 shrink-0" />
                                  <span className="font-semibold text-slate-600">
                                    {isHi ? 'WhatsApp:' : 'WhatsApp:'}
                                  </span>
                                  <span className="font-mono font-bold text-slate-900">
                                    {bkPhone.whatsappDisplay}
                                  </span>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                {bkPhone.hasPhone && bkPhone.telHref ? (
                                  <a
                                    href={bkPhone.telHref}
                                    className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                                  >
                                    <Phone className="w-3.5 h-3.5" />
                                    <span>{isHi ? 'सीधे कॉल करें' : 'Call Now'}</span>
                                  </a>
                                ) : (
                                  <span className="min-h-[32px] px-2.5 rounded-lg bg-slate-200/80 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                                    <PhoneOff className="w-3.5 h-3.5" />
                                    <span>{isHi ? 'कॉल नंबर उपलब्ध नहीं' : 'Call Unavailable'}</span>
                                  </span>
                                )}
                                {bkPhone.hasWhatsapp && bkPhone.whatsappHref ? (
                                  <a
                                    href={bkPhone.whatsappHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="min-h-[34px] px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    <span>{isHi ? 'WhatsApp करें' : 'WhatsApp'}</span>
                                  </a>
                                ) : (
                                  <span className="min-h-[32px] px-2.5 rounded-lg bg-slate-200/80 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    <span>{isHi ? 'WhatsApp उपलब्ध नहीं' : 'WhatsApp Unavailable'}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-start gap-1.5 text-slate-700 leading-relaxed">
                              <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                              <div>
                                <span className="font-semibold text-slate-700">
                                  {isHi ? 'पूरा पता: ' : 'Full Address: '}
                                </span>
                                <span className="text-slate-900">{bkFullAddress}</span>
                              </div>
                            </div>
                            <DeliveryShareActions
                              shareTitle={`${isHi ? 'बुकिंग विवरण' : 'Booking Details'} · ${bk.bookingNo}`}
                              shareText={buildBookingDeliveryShareText(bk, isHi, user)}
                              isHi={isHi}
                            />
                          </div>
                          {bk.notes && <p className="text-xs text-slate-500 mt-1">{bk.notes}</p>}
                        </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {bk.status === 'requested' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateBooking(bk.id, 'accepted')}
                            className="min-h-[40px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            {isHi ? 'स्वीकार करें' : 'Accept'}
                          </button>
                        )}
                        {bk.status !== 'completed' && bk.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateBooking(bk.id, 'completed', true)}
                            className="min-h-[40px] px-4 rounded-xl bg-orange-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            {isHi ? 'कार्य पूर्ण व भुगतान दर्ज करें' : 'Complete & Record Payment'}
                          </button>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </>
              )}
            </div>
          )}

          {/* BANK / UPI / QR & PAYMENT LEDGER TAB */}
          {tab === 'bank' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <form
                onSubmit={handleSaveBankUpi}
                className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-5 h-5 text-emerald-700" />
                    <h2 className="text-lg font-bold text-slate-900">
                      {isHi ? 'मेरा भुगतान QR कोड अपलोड / अपडेट करें' : 'My Payment QR Code'}
                    </h2>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
                    <Lock className="w-3.5 h-3.5" />
                    <span>{isHi ? 'केवल स्वयं का नियंत्रण' : 'Self-Only Edit'}</span>
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {isHi
                    ? 'यहाँ केवल अपना भुगतान QR कोड इमेज अपलोड व सेव करें (बैंक खाता नंबर, IFSC या UPI ID लिखने की आवश्यकता नहीं)। ग्राहक आपके QR कोड का स्क्रीनशॉट लेकर सीधे भुगतान करेंगे और 12-अंक का UTR दर्ज करेंगे।'
                    : 'Upload and save only your payment QR code image here (no bank account number, IFSC, or UPI ID typing needed). Customers screenshot your QR code to pay directly and submit the 12-digit UTR.'}
                </p>

                <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3">
                  <label className="block text-xs font-bold text-emerald-950">
                    {isHi
                      ? 'भुगतान QR कोड फ़ोटो अपलोड / अपडेट करें (ग्राहकों को भुगतान स्क्रीन पर बड़ा और स्पष्ट दिखेगा)'
                      : 'Upload / Update Payment QR Code Photo (Shown large & clear on payment screens)'}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFileImageToDataUrl(f, setQrImage);
                      }}
                      className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:bg-emerald-700 file:text-white file:font-semibold cursor-pointer"
                    />
                    {qrImage && (
                      <button
                        type="button"
                        onClick={() => setQrImage('')}
                        className="min-h-[36px] px-2.5 rounded-lg border border-red-200 bg-white text-red-700 text-xs font-semibold cursor-pointer shrink-0"
                      >
                        {isHi ? 'हटाएँ' : 'Remove'}
                      </button>
                    )}
                  </div>
                  {qrImage ? (
                    <div className="pt-2 flex flex-col items-center">
                      <div className="p-3 bg-white rounded-2xl border-2 border-emerald-300 shadow-xs">
                        <img
                          src={qrImage}
                          alt={isHi ? 'भुगतान QR कोड' : 'Payment QR Code'}
                          className="w-52 h-52 sm:w-60 sm:h-60 object-contain rounded-xl bg-white"
                        />
                      </div>
                      <p className="text-[11px] font-semibold text-emerald-800 mt-2">
                        {isHi ? 'QR कोड सेव करने के लिए नीचे बटन दबाएँ।' : 'Press the button below to save this QR code.'}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600">
                      {isHi
                        ? 'अभी कोई भुगतान QR कोड अपलोड नहीं है — कृपया अपने UPI ऐप (PhonePe/GPay/Paytm/BHIM) का साफ QR कोड अपलोड करें।'
                        : 'No payment QR code uploaded yet — please upload a clear QR code from your UPI app.'}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={savingBank}
                  className="w-full min-h-[46px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingBank ? (isHi ? 'सेव हो रहा है...' : 'Saving...') : isHi ? 'भुगतान QR कोड सेव करें' : 'Save Payment QR Code'}</span>
                </button>
              </form>

              {/* Money Sent / Received Record Ledger */}
              <div className="lg:col-span-6 space-y-4">
                <form
                  onSubmit={handleAddLedgerEntry}
                  className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
                >
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Wallet className="w-5 h-5 text-emerald-700" />
                    <span>{isHi ? 'पैसे भेजने / प्राप्त करने का रिकॉर्ड जोड़ें' : 'Record Payment Sent / Received'}</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      value={ledDirection}
                      onChange={(e) => setLedDirection(e.target.value as any)}
                      className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      <option value="received">{isHi ? 'प्राप्त राशि (+)' : 'Received (+)'}</option>
                      <option value="sent">{isHi ? 'भेजी गई राशि (-)' : 'Sent (-)'}</option>
                    </select>
                    <select
                      value={ledMethod}
                      onChange={(e) => setLedMethod(e.target.value)}
                      className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      <option value="QR / UTR">{isHi ? 'ऑनलाइन (QR / UTR)' : 'Online (QR / UTR)'}</option>
                      <option value="Cash">{isHi ? 'नकद (Cash)' : 'Cash'}</option>
                    </select>
                    <input
                      type="number"
                      required
                      min={1}
                      value={ledAmount}
                      onChange={(e) => setLedAmount(e.target.value)}
                      placeholder={isHi ? 'राशि (₹)' : 'Amount (₹)'}
                      className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <input
                    type="text"
                    value={ledCounterparty}
                    onChange={(e) => setLedCounterparty(e.target.value)}
                    placeholder={isHi ? 'ग्राहक / दुकानदार / व्यक्ति का नाम' : 'Customer / Party Name'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                  {ledMethod === 'QR / UTR' && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <label className="font-semibold text-slate-700">
                          {isHi ? '12-अंक का UTR नंबर *' : '12-Digit UTR Number *'}
                        </label>
                        <span
                          className={`font-mono font-bold ${
                            isValidUtr12(ledUtr) ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {normalizeUtrValue(ledUtr).length}/12
                        </span>
                      </div>
                      <input
                        type="text"
                        required
                        minLength={12}
                        maxLength={24}
                        value={ledUtr}
                        onChange={(e) => setLedUtr(normalizeUtrValue(e.target.value))}
                        placeholder={isHi ? 'कम से कम 12 अंकों/अक्षरों का UTR लिखें' : 'Enter 12+ character UTR number'}
                        className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-mono tracking-wide"
                      />
                    </div>
                  )}
                  <input
                    type="text"
                    value={ledNote}
                    onChange={(e) => setLedNote(e.target.value)}
                    placeholder={isHi ? 'विवरण / नोट (वैकल्पिक)' : 'Note / Reference (Optional)'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={savingLedger}
                    className="w-full min-h-[42px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                  >
                    {savingLedger
                      ? isHi
                        ? 'सबमिट हो रहा है...'
                        : 'Submitting...'
                      : ledMethod === 'QR / UTR'
                      ? isHi
                        ? 'UTR के साथ रिकॉर्ड सबमिट करें'
                        : 'Submit Record with UTR'
                      : isHi
                      ? 'रिकॉर्ड में जोड़ें'
                      : 'Add to Ledger'}
                  </button>
                </form>

                <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">
                    {isHi ? 'भुगतान व सेटलमेंट इतिहास' : 'Payment & Settlement History'}
                  </h3>
                  {ledger.length === 0 ? (
                    <p className="text-xs text-slate-500">{isHi ? 'अभी कोई एंट्री नहीं है।' : 'No entries yet.'}</p>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                      {ledger.map((l) => (
                        <div key={l.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                          <div>
                            <div className="font-semibold text-slate-900">{l.counterparty}</div>
                            <div className="text-slate-500">
                              {l.method} · {l.transactionId} · {l.note}
                            </div>
                          </div>
                          <div className="font-mono tabular-nums font-bold text-emerald-800 shrink-0">
                            {l.direction === 'sent' ? '-' : '+'}₹{l.amount}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* SHOP OR SERVICE PROFILE SETTINGS + PIN-VERIFIED MOBILE & CATEGORY CHANGE TAB */}
          {tab === 'profile' && (
            <div className="space-y-6">
              {/* Readable Shop / Profile Full Address, Mobile & WhatsApp Card */}
              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-5 max-w-2xl space-y-2.5">
                <h2 className="text-base font-bold text-emerald-950">
                  {isShopkeeper
                    ? isHi
                      ? 'दुकानदार का पूरा पता व संपर्क विवरण'
                      : 'Shopkeeper Full Address & Contact Details'
                    : isHi
                    ? 'प्रोफ़ाइल का पूरा पता व संपर्क विवरण'
                    : 'Profile Full Address & Contact Details'}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="sm:col-span-2 p-3 rounded-xl bg-white border border-emerald-100">
                    <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-emerald-700" />
                      <span>{isHi ? 'पूरा पता (Full Address)' : 'Full Address'}</span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5 leading-snug">
                      {formatFullCustomerAddress(user.address, isHi)}
                    </div>
                  </div>
                  {(() => {
                    const myPhone = formatCustomerPhone(user, isHi);
                    return (
                      <>
                        <div className="p-3 rounded-xl bg-white border border-emerald-100">
                          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                            <Phone className="w-3.5 h-3.5 text-emerald-700" />
                            <span>{isHi ? 'मोबाइल नंबर (Mobile)' : 'Mobile Number'}</span>
                          </div>
                          {myPhone.hasPhone && myPhone.telHref ? (
                            <a
                              href={myPhone.telHref}
                              className="text-sm font-bold font-mono tabular-nums text-slate-900 hover:text-emerald-800 mt-0.5 inline-block"
                            >
                              {myPhone.display}
                            </a>
                          ) : (
                            <div className="text-sm font-semibold text-slate-600 mt-0.5">{myPhone.display}</div>
                          )}
                        </div>
                        <div className="p-3 rounded-xl bg-white border border-emerald-100">
                          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                            <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
                            <span>{isHi ? 'WhatsApp नंबर' : 'WhatsApp Number'}</span>
                          </div>
                          {myPhone.hasWhatsapp && myPhone.whatsappHref ? (
                            <a
                              href={myPhone.whatsappHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm font-bold font-mono tabular-nums text-emerald-800 hover:underline mt-0.5 inline-block"
                            >
                              {myPhone.whatsappDisplay}
                            </a>
                          ) : (
                            <div className="text-sm font-semibold text-slate-600 mt-0.5">{myPhone.whatsappDisplay}</div>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* Strict Aadhaar Card Photo Upload/Update — ONLY for Rider & Delivery Man */}
              {isAadhaarPhotoAllowedCategory(user.employeeCategory) && (
                <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-5 space-y-3.5 max-w-2xl">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-amber-950 flex items-center gap-2">
                        <Camera className="w-5 h-5 text-amber-700 shrink-0" />
                        <span>
                          {isHi
                            ? 'आधार कार्ड फ़ोटो अपलोड / अपडेट करें (केवल राइडर व डिलीवरी मैन)'
                            : 'Upload / Update Aadhaar Card Photo (Rider & Delivery Man Only)'}
                        </span>
                      </h2>
                      <p className="text-xs text-amber-900 mt-1">
                        {isHi
                          ? 'केवल आधार कार्ड की स्पष्ट फ़ोटो अपलोड करें — कहीं भी आधार नंबर नहीं लिखना है। यह फ़ोटो ग्राहकों को कभी नहीं दिखती (केवल Master Admin सत्यापन हेतु)।'
                          : 'Upload only your Aadhaar card photo — never enter Aadhaar number anywhere. Hidden from customers (Master Admin verification only).'}
                      </p>
                    </div>
                    {aadhaarPhoto && (
                      <button
                        type="button"
                        disabled={savingAadhaarPhoto}
                        onClick={() => handleSaveAadhaarPhoto('')}
                        className="min-h-[36px] px-3 rounded-lg border border-red-200 bg-white text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isHi ? 'हटाएँ' : 'Remove'}</span>
                      </button>
                    )}
                  </div>

                  <input
                    type="file"
                    accept="image/*"
                    disabled={savingAadhaarPhoto}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        handleFileImageToDataUrl(f, (dataUrl) => {
                          setAadhaarPhoto(dataUrl);
                          handleSaveAadhaarPhoto(dataUrl);
                        });
                      }
                    }}
                    className="block w-full text-xs text-slate-700 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:bg-amber-700 file:text-white file:font-semibold cursor-pointer"
                  />

                  {aadhaarPhoto && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-emerald-800">
                        {isHi ? 'आधार कार्ड फ़ोटो सेव है ✓' : 'Aadhaar card photo saved ✓'}
                      </div>
                      <img
                        src={aadhaarPhoto}
                        alt={isHi ? 'आधार कार्ड फ़ोटो' : 'Aadhaar card photo'}
                        className="w-48 h-28 object-cover rounded-xl border border-amber-300 bg-white"
                      />
                    </div>
                  )}
                </div>
              )}

              {pinSecurityCards}

              <form
                onSubmit={handleSaveShopOrServiceProfile}
                className="max-w-2xl rounded-2xl bg-white border border-slate-200 p-6 space-y-4"
              >
                <h2 className="text-lg font-bold text-slate-900">
                  {isShopkeeper
                    ? isHi
                      ? 'दुकान का नाम, समय, क्षेत्र व COD सेटिंग'
                      : 'Shop Name, Hours, Delivery Area & COD'
                    : isHi
                    ? 'मेरी सेवा, फीस व समय अपडेट करें'
                    : 'Update Service, Rate & Hours'}
                </h2>

                {isShopkeeper ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {isHi ? 'दुकान का नाम' : 'Shop Name'}
                        </label>
                        <input
                          type="text"
                          required
                          value={shopName}
                          onChange={(e) => setShopName(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {isHi ? 'दुकान श्रेणी' : 'Category'}
                        </label>
                        <select
                          value={shopCatId}
                          onChange={(e) => setShopCatId(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {isHi ? c.nameHi : c.nameEn}
                            </option>
                          ))}
                        </select>
                      </div>
                      {SHOP_SUB_OPTIONS_MAP[shopCatId] && (
                        <div className="sm:col-span-2 space-y-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                          <label className="block text-xs font-bold text-slate-900">
                            {shopCatId === 'all_beauty_parlour_shop'
                              ? isHi
                                ? 'अपने ब्यूटी पार्लर के विकल्प चुनें'
                                : 'Select Your Beauty Parlour Options'
                              : shopCatId === 'street_food'
                              ? isHi
                                ? 'अपने स्ट्रीट फ़ूड के विकल्प चुनें'
                                : 'Select Your Street Food Options'
                              : isHi
                              ? 'अपनी दुकान के उप-विकल्प चुनें'
                              : 'Select Your Shop Sub-Options'}
                          </label>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {SHOP_SUB_OPTIONS_MAP[shopCatId].map((opt) => {
                              const active = shopSubTypes.includes(opt.labelHi);
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    setShopSubTypes((prev) =>
                                      prev.includes(opt.labelHi)
                                        ? prev.filter((x) => x !== opt.labelHi)
                                        : [...prev, opt.labelHi]
                                    )
                                  }
                                  className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                    active
                                      ? 'bg-emerald-700 text-white border-emerald-700'
                                      : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                                  }`}
                                >
                                  {isHi ? opt.labelHi : opt.labelEn}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {isHi ? 'खुलने का समय' : 'Opening Time'}
                        </label>
                        <input
                          type="time"
                          value={openTime}
                          onChange={(e) => setOpenTime(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {isHi ? 'बंद होने का समय' : 'Closing Time'}
                        </label>
                        <input
                          type="time"
                          value={closeTime}
                          onChange={(e) => setCloseTime(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {isHi ? 'गाँव / शहर / डिलीवरी क्षेत्र' : 'Village / City / Delivery Area'}
                      </label>
                      <input
                        type="text"
                        value={deliveryArea}
                        onChange={(e) => setDeliveryArea(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {isHi ? 'स्थान / गाँव / जगह का नाम' : 'Location / Village / Place Name'}
                      </label>
                      <input
                        type="text"
                        value={placeName}
                        onChange={(e) => setPlaceName(e.target.value)}
                        placeholder={isHi ? 'अपनी जगह या गाँव का नाम लिखें' : 'Enter place or village name'}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-xs font-bold text-slate-800">
                            {isHi ? 'फ़ोटो 1: दुकान / जगह का फ्रंट फ़ोटो' : 'Photo 1: Front / Shop Photo'}
                          </label>
                          {shopPhoto && (
                            <button
                              type="button"
                              onClick={() => setShopPhoto('')}
                              className="text-[11px] font-semibold text-red-700 hover:underline cursor-pointer"
                            >
                              {isHi ? 'हटाएँ' : 'Remove'}
                            </button>
                          )}
                        </div>
                        {shopPhoto && (
                          <img
                            src={shopPhoto}
                            alt={isHi ? 'दुकान का फ्रंट फ़ोटो' : 'Front shop photo'}
                            className="w-full aspect-4/3 object-cover rounded-lg border border-slate-200"
                          />
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleFileImageToDataUrl(f, setShopPhoto);
                          }}
                          className="block w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:bg-white file:border file:border-slate-300 file:font-semibold"
                        />
                      </div>
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-xs font-bold text-slate-800">
                            {isHi ? 'फ़ोटो 2: सामान / काम का फ़ोटो' : 'Photo 2: Product / Item Photo'}
                          </label>
                          {shopItemPhoto && (
                            <button
                              type="button"
                              onClick={() => setShopItemPhoto('')}
                              className="text-[11px] font-semibold text-red-700 hover:underline cursor-pointer"
                            >
                              {isHi ? 'हटाएँ' : 'Remove'}
                            </button>
                          )}
                        </div>
                        {shopItemPhoto && (
                          <img
                            src={shopItemPhoto}
                            alt={isHi ? 'सामान या काम का फ़ोटो' : 'Product or item photo'}
                            className="w-full aspect-4/3 object-cover rounded-lg border border-slate-200"
                          />
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleFileImageToDataUrl(f, setShopItemPhoto);
                          }}
                          className="block w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:bg-white file:border file:border-slate-300 file:font-semibold"
                        />
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold text-slate-900">
                          {isHi ? 'दुकान स्थिति (चालू / बंद)' : 'Shop Status (On / Off)'}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {isHi
                            ? 'दुकान डिफ़ॉल्ट रूप से चालू (On) रहती है — आप जब चाहें बंद (Off) या दोबारा चालू कर सकते हैं।'
                            : 'Shop stays On by default — turn Off or back On anytime.'}
                        </div>
                      </div>
                      <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1">
                        <button
                          type="button"
                          disabled={savingShopOpen}
                          onClick={() => handleToggleShopOpen(true)}
                          className={`min-h-[38px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                            shopIsOpen ? 'bg-emerald-700 text-white' : 'text-slate-700'
                          }`}
                        >
                          {isHi ? 'चालू (On)' : 'On'}
                        </button>
                        <button
                          type="button"
                          disabled={savingShopOpen}
                          onClick={() => handleToggleShopOpen(false)}
                          className={`min-h-[38px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                            !shopIsOpen ? 'bg-red-600 text-white' : 'text-slate-700'
                          }`}
                        >
                          {isHi ? 'बंद (Off)' : 'Off'}
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={codEnabled}
                        onChange={(e) => setCodEnabled(e.target.checked)}
                        className="w-5 h-5 accent-emerald-700"
                      />
                      <span className="text-sm font-semibold text-slate-900">
                        {isHi ? 'Cash on Delivery (COD) चालू (ON) रखें' : 'Enable Cash on Delivery (COD)'}
                      </span>
                    </label>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {isHi ? 'सेवा / केंद्र / जगह का नाम' : 'Service / Place Title'}
                        </label>
                        <input
                          type="text"
                          value={serviceTitle}
                          onChange={(e) => setServiceTitle(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {isHi ? 'स्थान / गाँव / जगह का नाम' : 'Location / Village / Place Name'}
                        </label>
                        <input
                          type="text"
                          value={placeName}
                          onChange={(e) => setPlaceName(e.target.value)}
                          placeholder={isHi ? 'अपनी जगह या गाँव का नाम लिखें' : 'Enter place or village name'}
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-xs font-bold text-slate-800">
                            {isHi ? 'फ़ोटो 1: दुकान / जगह का फ्रंट फ़ोटो' : 'Photo 1: Front / Place Photo'}
                          </label>
                          {serviceFrontPhoto && (
                            <button
                              type="button"
                              onClick={() => setServiceFrontPhoto('')}
                              className="text-[11px] font-semibold text-red-700 hover:underline cursor-pointer"
                            >
                              {isHi ? 'हटाएँ' : 'Remove'}
                            </button>
                          )}
                        </div>
                        {serviceFrontPhoto && (
                          <img
                            src={serviceFrontPhoto}
                            alt={isHi ? 'जगह का फ्रंट फ़ोटो' : 'Front place photo'}
                            className="w-full aspect-4/3 object-cover rounded-lg border border-slate-200"
                          />
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleFileImageToDataUrl(f, setServiceFrontPhoto);
                          }}
                          className="block w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:bg-white file:border file:border-slate-300 file:font-semibold"
                        />
                      </div>
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-xs font-bold text-slate-800">
                            {isHi ? 'फ़ोटो 2: सामान / काम का फ़ोटो' : 'Photo 2: Product / Work Photo'}
                          </label>
                          {serviceItemPhoto && (
                            <button
                              type="button"
                              onClick={() => setServiceItemPhoto('')}
                              className="text-[11px] font-semibold text-red-700 hover:underline cursor-pointer"
                            >
                              {isHi ? 'हटाएँ' : 'Remove'}
                            </button>
                          )}
                        </div>
                        {serviceItemPhoto && (
                          <img
                            src={serviceItemPhoto}
                            alt={isHi ? 'सामान या काम का फ़ोटो' : 'Product or work photo'}
                            className="w-full aspect-4/3 object-cover rounded-lg border border-slate-200"
                          />
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleFileImageToDataUrl(f, setServiceItemPhoto);
                          }}
                          className="block w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:bg-white file:border file:border-slate-300 file:font-semibold"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {isHi ? 'दर / मजदूरी / फीस (₹)' : 'Rate / Fee (₹)'}
                        </label>
                        <input
                          type="number"
                          value={rateAmount}
                          onChange={(e) => setRateAmount(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {isHi ? 'कार्य समय' : 'Working Hours'}
                        </label>
                        <input
                          type="text"
                          value={timings}
                          onChange={(e) => setTimings(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>
                    {user.employeeCategory && SERVICE_SUB_OPTIONS_MAP[user.employeeCategory] && (
                      <div className="space-y-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <label className="block text-xs font-bold text-slate-900">
                          {user.employeeCategory === 'mechanic'
                            ? isHi
                              ? 'अपने मैकेनिक काम के विकल्प चुनें'
                              : 'Select Your Mechanic Services'
                            : user.employeeCategory === 'labour'
                            ? isHi
                              ? 'अपने मज़दूरी काम के विकल्प चुनें'
                              : 'Select Your Labour Work Options'
                            : user.employeeCategory === 'beauty_parlour'
                            ? isHi
                              ? 'अपने ब्यूटी पार्लर काम के विकल्प चुनें'
                              : 'Select Your Beauty Parlour Services'
                            : user.employeeCategory === 'boys_salon'
                            ? isHi
                              ? 'अपने सैलून काम के विकल्प चुनें'
                              : 'Select Your Boys Salon Services'
                            : isHi
                            ? 'अपनी ट्यूशन कक्षा / परीक्षा विकल्प चुनें'
                            : 'Select Your Tuition Classes / Exam Prep'}
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {SERVICE_SUB_OPTIONS_MAP[user.employeeCategory]!.map((opt) => {
                            const active = serviceSubTypes.includes(opt.labelHi);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  setServiceSubTypes((prev) =>
                                    prev.includes(opt.labelHi)
                                      ? prev.filter((x) => x !== opt.labelHi)
                                      : [...prev, opt.labelHi]
                                  )
                                }
                                className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                  active
                                    ? 'bg-emerald-700 text-white border-emerald-700'
                                    : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                                }`}
                              >
                                {isHi ? opt.labelHi : opt.labelEn}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {isHi ? 'संक्षिप्त विवरण' : 'Short Description'}
                      </label>
                      <textarea
                        rows={3}
                        value={serviceBio}
                        onChange={(e) => setServiceBio(e.target.value)}
                        className="w-full p-3 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  className="min-h-[46px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm cursor-pointer"
                >
                  {isHi ? 'बदलाव सेव करें' : 'Save Changes'}
                </button>
              </form>
            </div>
          )}
        </>
      )}

      {/* CAMERA-ONLY ADD / EDIT PRODUCT MODAL */}
      {showCameraModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl my-auto max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Camera className="w-5 h-5 text-emerald-700" />
                <span>
                  {editingProduct
                    ? isHi
                      ? 'सामान बदलें / फ़ोटो बदलें'
                      : 'Edit Product / Change Photo'
                    : isHi
                    ? 'सामान जोड़ें (कैमरा / गैलरी)'
                    : 'Add Product (Camera / Gallery)'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setShowCameraModal(false);
                }}
                className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-5 space-y-4 overflow-y-auto">
              {/* Step 1: Camera Capture OR Phone Gallery Upload */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-slate-700">
                  {isHi
                    ? '1. सामान की फ़ोटो लें — कैमरे से तुरंत खींचें या फ़ोन की गैलरी से चुनें (अनिवार्य *)'
                    : '1. Product Photo — Capture with Camera or Choose from Phone Gallery (Required *)'}
                </div>

                {capturedPhoto ? (
                  <div className="relative rounded-2xl overflow-hidden border border-slate-200 aspect-4/3 bg-slate-100">
                    <img src={capturedPhoto} alt="Captured item" className="w-full h-full object-cover" />
                    <div className="absolute bottom-3 right-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCapturedPhoto('');
                          startLiveCamera();
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-slate-900/85 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{isHi ? 'कैमरे से बदलें' : 'Retake Camera'}</span>
                      </button>
                      <label className="min-h-[38px] px-3 rounded-xl bg-white/95 border border-slate-300 text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                        <ImageIcon className="w-3.5 h-3.5 text-emerald-700" />
                        <span>{isHi ? 'गैलरी से चुनें' : 'From Gallery'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              stopCameraStream();
                              handleFileImageToDataUrl(f, setCapturedPhoto);
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-slate-950 overflow-hidden">
                    {cameraActive ? (
                      <div className="relative">
                        <video ref={videoRef} playsInline muted className="w-full aspect-4/3 object-cover" />
                        <div className="p-3 bg-slate-900 flex flex-wrap justify-center gap-2">
                          <button
                            type="button"
                            onClick={captureFromVideo}
                            className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
                          >
                            <Camera className="w-4 h-4" />
                            <span>{isHi ? 'फ़ोटो खींचें' : 'Capture Photo'}</span>
                          </button>
                          <label className="min-h-[44px] px-4 rounded-xl bg-white text-slate-900 font-bold text-xs inline-flex items-center gap-2 cursor-pointer">
                            <ImageIcon className="w-4 h-4 text-emerald-700" />
                            <span>{isHi ? 'गैलरी से फ़ोटो चुनें' : 'Pick from Gallery'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) {
                                  stopCameraStream();
                                  handleFileImageToDataUrl(f, setCapturedPhoto);
                                }
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    ) : (
                      <div className="p-5 text-center space-y-3 bg-slate-50">
                        {cameraError && <p className="text-xs text-amber-800">{cameraError}</p>}
                        <div className="flex flex-wrap justify-center gap-2">
                          <button
                            type="button"
                            onClick={startLiveCamera}
                            className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                          >
                            <Camera className="w-4 h-4" />
                            <span>{isHi ? 'लाइव कैमरा खोलें' : 'Open Live Camera'}</span>
                          </button>
                          <label className="min-h-[44px] px-4 rounded-xl bg-white border border-slate-300 hover:border-emerald-600 text-slate-800 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                            <Camera className="w-4 h-4 text-orange-600" />
                            <span>{isHi ? 'कैमरे से तुरंत फ़ोटो खींचें' : 'Take Camera Photo'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleFileImageToDataUrl(f, setCapturedPhoto);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          <label className="min-h-[44px] px-4 rounded-xl bg-emerald-50 border border-emerald-600 hover:bg-emerald-100 text-emerald-900 text-xs font-bold inline-flex items-center gap-2 cursor-pointer">
                            <ImageIcon className="w-4 h-4 text-emerald-700" />
                            <span>{isHi ? 'फ़ोन की गैलरी से फ़ोटो चुनें' : 'Choose from Phone Gallery'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleFileImageToDataUrl(f, setCapturedPhoto);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Step 2: Product Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isHi ? 'सामान का नाम *' : 'Product Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder={isHi ? 'जैसे: चक्की आटा, लाल चूड़ी, सरसों तेल' : 'e.g. Wheat Flour, Bangles'}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isHi ? 'बिक्री कीमत (₹) *' : 'Selling Price (₹) *'}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isHi ? 'MRP (₹)' : 'MRP (₹)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={prodMrp}
                    onChange={(e) => setProdMrp(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isHi ? 'वजन / मात्रा *' : 'Weight / Quantity *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={prodWeight}
                    onChange={(e) => setProdWeight(e.target.value)}
                    placeholder="1 किलो / 500 ग्राम / 1 पैक"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isHi ? 'स्टॉक संख्या' : 'Stock Count'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={prodStock}
                    onChange={(e) => setProdStock(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isHi ? 'विवरण' : 'Description'}
                  </label>
                  <textarea
                    rows={2}
                    value={prodDesc}
                    onChange={(e) => setProdDesc(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={!capturedPhoto || savingProd}
                className="w-full min-h-[48px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {!capturedPhoto
                    ? isHi
                      ? 'पहले कैमरा या गैलरी से फ़ोटो लें (अनिवार्य)'
                      : 'Take or Pick a Photo First (Required)'
                    : editingProduct
                    ? isHi
                      ? 'बदलाव सेव करें'
                      : 'Save Product'
                    : isHi
                    ? 'जोड़ें (Add Product)'
                    : 'Add Product'}
                </span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Incoming Orders & Bookings Full Modal (opens immediately on tapping "ऑर्डर सूची खोलें →") */}
      {showIncomingOrdersModal && isEmployee && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
          onClick={() => setShowIncomingOrdersModal(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-emerald-900 text-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <ClipboardList className="w-5 h-5 text-emerald-300 shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-base font-bold truncate">
                    {isHi ? 'मेरे पास आए ऑर्डर व बुकिंग' : 'Incoming Orders & Bookings'}
                  </h2>
                  <p className="text-xs text-emerald-200">
                    {isHi
                      ? `कुल आए ऑर्डर: ${totalIncomingCount} · लंबित: ${pendingIncomingCount} · पूर्ण: ${completedIncomingCount}`
                      : `Total Received: ${totalIncomingCount} · Pending: ${pendingIncomingCount} · Completed: ${completedIncomingCount}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIncomingOrdersModal(false)}
                aria-label={isHi ? 'बंद करें' : 'Close'}
                className="min-h-[38px] min-w-[38px] rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3 bg-slate-50">
              {loadingOrders && totalIncomingCount === 0 ? (
                <div className="rounded-xl bg-white border border-slate-200 p-8 text-center text-sm font-medium text-slate-600">
                  {isHi ? 'ऑर्डर सूची लोड हो रही है...' : 'Loading incoming orders...'}
                </div>
              ) : totalIncomingCount === 0 ? (
                <div className="rounded-xl bg-white border border-slate-200 p-8 text-center space-y-2">
                  <p className="text-sm font-bold text-slate-800">
                    {isHi ? 'कुल आए ऑर्डर: 0' : 'Total Incoming Orders: 0'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {isHi
                      ? 'अभी कोई नया ग्राहक ऑर्डर या बुकिंग प्राप्त नहीं हुई है।'
                      : 'No incoming customer orders or bookings yet.'}
                  </p>
                </div>
              ) : (
                <>
                  {myIncomingOrders.map((order) => {
                    const idx = ORDER_TIMELINE_STEPS.findIndex((s) => s.status === order.status);
                    const nextStep = ORDER_TIMELINE_STEPS[idx + 1];
                    const phoneInfo = resolveIncomingCustomerPhone(order, isHi, user);
                    const fullAddress = formatFullCustomerAddress(order.deliveryAddress, isHi);
                    return (
                      <div
                        key={`modal_${order.id}`}
                        className="rounded-xl bg-white border border-slate-200 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex-1 min-w-[200px]">
                            <div className="text-xs font-mono tabular-nums text-emerald-800 font-bold">
                              {order.receiptNo} · {order.paymentMethod.toUpperCase()} · {order.status}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {new Date(order.createdAt).toLocaleString(isHi ? 'hi-IN' : 'en-IN')}
                            </div>
                            <h3 className="text-base font-bold text-slate-900 mt-1">
                              {order.customerName}
                            </h3>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="text-lg font-bold text-slate-900">₹{order.totalAmount}</div>
                            <div className="text-xs text-emerald-700 font-semibold">
                              {isHi ? 'कमीशन: ₹0' : 'Commission: ₹0'}
                            </div>
                          </div>
                        </div>

                        <div className="rounded-xl bg-emerald-50/75 border border-emerald-200/80 p-3 space-y-2 text-xs">
                          <div className="flex flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-800">
                              <div className="flex items-center gap-1.5">
                                <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                <span className="font-semibold text-slate-600">
                                  {isHi ? 'कस्टमर मोबाइल:' : 'Customer Mobile:'}
                                </span>
                                <span className="font-mono font-bold text-slate-900">
                                  {phoneInfo.display}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <MessageCircle className="w-3.5 h-3.5 text-green-700 shrink-0" />
                                <span className="font-semibold text-slate-600">
                                  {isHi ? 'WhatsApp:' : 'WhatsApp:'}
                                </span>
                                <span className="font-mono font-bold text-slate-900">
                                  {phoneInfo.whatsappDisplay}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              {phoneInfo.hasPhone && phoneInfo.telHref ? (
                                <a
                                  href={phoneInfo.telHref}
                                  className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                                >
                                  <Phone className="w-3.5 h-3.5" />
                                  <span>{isHi ? 'सीधे कॉल करें' : 'Call Now'}</span>
                                </a>
                              ) : (
                                <span className="min-h-[32px] px-2.5 rounded-lg bg-slate-200/80 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                                  <PhoneOff className="w-3.5 h-3.5" />
                                  <span>{isHi ? 'कॉल नंबर उपलब्ध नहीं' : 'Call Unavailable'}</span>
                                </span>
                              )}
                              {phoneInfo.hasWhatsapp && phoneInfo.whatsappHref ? (
                                <a
                                  href={phoneInfo.whatsappHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[34px] px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>{isHi ? 'WhatsApp करें' : 'WhatsApp'}</span>
                                </a>
                              ) : (
                                <span className="min-h-[32px] px-2.5 rounded-lg bg-slate-200/80 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>{isHi ? 'WhatsApp उपलब्ध नहीं' : 'WhatsApp Unavailable'}</span>
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-start gap-1.5 text-slate-700 leading-relaxed">
                            <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-semibold text-slate-700">
                                {isHi ? 'पूरा पता: ' : 'Full Address: '}
                              </span>
                              <span className="text-slate-900">{fullAddress}</span>
                            </div>
                          </div>
                          <DeliveryShareActions
                            shareTitle={`${isHi ? 'ऑर्डर डिलीवरी' : 'Order Delivery'} · ${order.receiptNo}`}
                            shareText={buildOrderDeliveryShareText(order, isHi, user)}
                            isHi={isHi}
                          />
                        </div>

                        <div className="flex flex-wrap gap-2 text-xs text-slate-700 bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                          {order.items.map((it) => (
                            <span key={it.productId} className="inline-flex items-center gap-1 font-medium">
                              <Package className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                              {it.name} × {it.qty} (₹{it.price * it.qty})
                            </span>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                          {nextStep && (
                            <button
                              type="button"
                              onClick={() =>
                                handleAdvanceOrder(
                                  order,
                                  nextStep.status,
                                  nextStep.status === 'delivered' && order.paymentStatus === 'pending'
                                )
                              }
                              className="min-h-[40px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Truck className="w-4 h-4" />
                              <span>
                                {isHi ? `अगला चरण: ${nextStep.hi}` : `Next: ${nextStep.en}`}
                              </span>
                            </button>
                          )}

                          {order.paymentStatus === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceOrder(order, order.status, true)}
                              className="min-h-[40px] px-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              {isHi ? 'COD / UPI भुगतान पुष्टि करें' : 'Confirm Payment'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {myIncomingBookings.map((bk) => {
                    const bkPhone = resolveIncomingCustomerPhone(bk, isHi, user);
                    const bkFullAddress = formatFullCustomerAddress(bk.customerAddress, isHi);
                    return (
                      <div
                        key={`modal_bk_${bk.id}`}
                        className="rounded-xl bg-white border border-slate-200 p-4 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="space-y-1.5 flex-1 min-w-[200px]">
                            <div className="text-xs font-mono text-emerald-800 font-bold">
                              {bk.bookingNo} · {bk.scheduledDate} · {bk.status.toUpperCase()}
                            </div>
                            <h3 className="text-base font-bold text-slate-900">{bk.serviceSummary}</h3>
                            <p className="text-xs font-semibold text-slate-800">{bk.customerName}</p>
                            <div className="rounded-xl bg-emerald-50/75 border border-emerald-200/80 p-3 space-y-2 text-xs">
                              <div className="flex flex-col gap-1.5">
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-800">
                                  <div className="flex items-center gap-1.5">
                                    <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                    <span className="font-semibold text-slate-600">
                                      {isHi ? 'कस्टमर मोबाइल:' : 'Customer Mobile:'}
                                    </span>
                                    <span className="font-mono font-bold text-slate-900">
                                      {bkPhone.display}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <MessageCircle className="w-3.5 h-3.5 text-green-700 shrink-0" />
                                    <span className="font-semibold text-slate-600">
                                      {isHi ? 'WhatsApp:' : 'WhatsApp:'}
                                    </span>
                                    <span className="font-mono font-bold text-slate-900">
                                      {bkPhone.whatsappDisplay}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  {bkPhone.hasPhone && bkPhone.telHref ? (
                                    <a
                                      href={bkPhone.telHref}
                                      className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                                    >
                                      <Phone className="w-3.5 h-3.5" />
                                      <span>{isHi ? 'सीधे कॉल करें' : 'Call Now'}</span>
                                    </a>
                                  ) : (
                                    <span className="min-h-[32px] px-2.5 rounded-lg bg-slate-200/80 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                                      <PhoneOff className="w-3.5 h-3.5" />
                                      <span>{isHi ? 'कॉल नंबर उपलब्ध नहीं' : 'Call Unavailable'}</span>
                                    </span>
                                  )}
                                  {bkPhone.hasWhatsapp && bkPhone.whatsappHref ? (
                                    <a
                                      href={bkPhone.whatsappHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="min-h-[34px] px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5" />
                                      <span>{isHi ? 'WhatsApp करें' : 'WhatsApp'}</span>
                                    </a>
                                  ) : (
                                    <span className="min-h-[32px] px-2.5 rounded-lg bg-slate-200/80 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                                      <MessageCircle className="w-3.5 h-3.5" />
                                      <span>{isHi ? 'WhatsApp उपलब्ध नहीं' : 'WhatsApp Unavailable'}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-start gap-1.5 text-slate-700 leading-relaxed">
                                <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                                <div>
                                  <span className="font-semibold text-slate-700">
                                    {isHi ? 'पूरा पता: ' : 'Full Address: '}
                                  </span>
                                  <span className="text-slate-900">{bkFullAddress}</span>
                                </div>
                              </div>
                              <DeliveryShareActions
                                shareTitle={`${isHi ? 'बुकिंग विवरण' : 'Booking Details'} · ${bk.bookingNo}`}
                                shareText={buildBookingDeliveryShareText(bk, isHi, user)}
                                isHi={isHi}
                              />
                            </div>
                            {bk.notes && <p className="text-xs text-slate-500 mt-1">{bk.notes}</p>}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {bk.status === 'requested' && (
                              <button
                                type="button"
                                onClick={() => handleUpdateBooking(bk.id, 'accepted')}
                                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                {isHi ? 'स्वीकार करें' : 'Accept'}
                              </button>
                            )}
                            {bk.status !== 'completed' && bk.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => handleUpdateBooking(bk.id, 'completed', true)}
                                className="min-h-[38px] px-3.5 rounded-xl bg-orange-600 text-white text-xs font-semibold cursor-pointer"
                              >
                                {isHi ? 'कार्य पूर्ण करें' : 'Mark Completed'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
