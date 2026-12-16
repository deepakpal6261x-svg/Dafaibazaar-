import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  MapPin,
  MessageCircle,
  MessageSquare,
  Minus,
  Package,
  Phone,
  PhoneOff,
  Plus,
  QrCode,
  Receipt,
  ShoppingCart,
  Ticket,
  Trash2,
  Truck,
  Volume2,
} from 'lucide-react';
import { ORDER_TIMELINE_STEPS, PAYMENT_METHOD_LABELS } from '../data/constants';
import { apiRequest } from '../utils/api';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';
import {
  buildBookingDeliveryShareText,
  buildOrderDeliveryShareText,
  formatCustomerPhone,
  formatFullCustomerAddress,
  isValidCustomerMobile,
  resolveIncomingCustomerPhone,
} from '../utils/customerContact';
import { DeliveryShareActions } from './DeliveryShareActions';
import { ContactActionButtons } from './ContactActionButtons';
import { OrderBookingChatModal } from './OrderBookingChatModal';
import { type ChatThreadTarget } from '../services/chatService';
import { isValidUtr12, normalizeUtrValue, UpiAppSelector } from './UpiAppSelector';
import { useIsNativeOrStandaloneApp } from '../utils/platform';
import type {
  CartItem,
  Complaint,
  DeliveryMethod,
  Language,
  Order,
  PaymentMethod,
  QueueToken,
  ServiceBooking,
  UserAccount,
} from '../types';

interface CartAndOrdersViewProps {
  lang: Language;
  user: UserAccount | null;
  shops: UserAccount[];
  cart: CartItem[];
  onUpdateCartQty: (productId: string, delta: number) => void;
  onClearCart: () => void;
  orders: Order[];
  bookings: ServiceBooking[];
  tokens?: QueueToken[];
  complaints: Complaint[];
  onRefreshData: () => void;
  onOpenAuth: () => void;
  onSpeak: (text: string) => void;
  paymentGatewayConfigured: boolean;
  onBackToHome?: () => void;
  onOrderPlaced?: (newOrders: Order[]) => void;
  loadingOrders?: boolean;
}

export const CartAndOrdersView: React.FC<CartAndOrdersViewProps> = ({
  lang,
  user,
  shops,
  cart,
  onUpdateCartQty,
  onClearCart,
  orders,
  bookings,
  tokens = [],
  complaints,
  onRefreshData,
  onOpenAuth,
  onSpeak,
  paymentGatewayConfigured: _paymentGatewayConfigured,
  onBackToHome,
  onOrderPlaced,
  loadingOrders = false,
}) => {
  const isHi = lang !== 'en';
  const isNativeApp = useIsNativeOrStandaloneApp();
  const defaultSubTab = cart.length > 0 && user?.role !== 'employee' ? 'cart' : 'orders';
  const [subTab, setSubTab] = useState<'cart' | 'orders' | 'bookings' | 'tokens' | 'complaints'>(
    defaultSubTab
  );
  useBackHandler(subTab !== defaultSubTab, () => setSubTab(defaultSubTab), BACK_PRIORITY.SUBCATEGORY);
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('delivery_partner');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [upiReference, setUpiReference] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [orderMessage, setOrderMessage] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [chatTarget, setChatTarget] = useState<ChatThreadTarget | null>(null);

  // Fast lookup map for shopkeepers & service/vehicle providers (zero extra Firestore calls)
  const shopOrProviderById = useMemo(() => {
    const map = new Map<string, UserAccount>();
    for (const s of shops) map.set(s.id, s);
    return map;
  }, [shops]);

  // Unique shopkeepers represented in the current cart (for direct shopkeeper UPI/QR display)
  const cartShops = useMemo(() => {
    const ids = new Set(cart.map((c) => c.product.shopkeeperId));
    return shops.filter((s) => ids.has(s.id));
  }, [cart, shops]);

  // Orders placed BY this user as a buyer (works for customers AND shopkeepers/employees buying from other shopkeepers)
  const myPlacedOrders = useMemo(() => {
    if (!user) return [];
    if (user.role === 'master_admin' || user.role === 'sub_admin') return orders;
    return orders.filter((o) => o.customerId === user.id);
  }, [orders, user]);

  // Incoming Orders & Bookings RECEIVED BY this employee/shopkeeper/delivery partner
  const myIncomingOrders = useMemo(() => {
    if (!user || user.role !== 'employee') return [];
    return orders.filter((o) => o.shopkeeperId === user.id || o.deliveryPartnerId === user.id);
  }, [orders, user]);

  const myIncomingBookings = useMemo(() => {
    if (!user || user.role !== 'employee') return [];
    return bookings.filter((b) => b.providerId === user.id);
  }, [bookings, user]);

  const totalIncomingCount = myIncomingOrders.length + myIncomingBookings.length;
  const totalOrdersTabCount = totalIncomingCount + myPlacedOrders.length;

  const myPlacedBookings = useMemo(() => {
    if (!user) return [];
    if (user.role === 'master_admin' || user.role === 'sub_admin') return bookings;
    return bookings.filter((b) => b.customerId === user.id);
  }, [bookings, user]);

  const myTokens = useMemo(() => {
    if (!user) return [];
    if (user.role === 'master_admin' || user.role === 'sub_admin') return tokens;
    return tokens.filter((tk) => tk.customerId === user.id);
  }, [tokens, user]);

  const handleAdvanceIncomingOrder = async (
    order: Order,
    nextStatus: Order['status'],
    confirmPayment = false
  ) => {
    setOrderError(null);
    try {
      await apiRequest(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus, confirmPayment },
      });
      setOrderMessage(
        isHi
          ? `ऑर्डर ${order.receiptNo} की स्थिति अपडेट हो गई।`
          : `Order ${order.receiptNo} status updated.`
      );
      onRefreshData();
    } catch (err: any) {
      setOrderError(err.message);
    }
  };

  const handleUpdateIncomingBooking = async (
    bookingId: string,
    status: 'accepted' | 'completed',
    confirmPayment = false
  ) => {
    setOrderError(null);
    try {
      await apiRequest(`/api/bookings/${bookingId}/status`, {
        method: 'PATCH',
        body: { status, confirmPayment },
      });
      setOrderMessage(isHi ? 'बुकिंग की स्थिति अपडेट हो गई।' : 'Booking status updated.');
      onRefreshData();
    } catch (err: any) {
      setOrderError(err.message);
    }
  };

  const handleCancelToken = async (tokenId: string) => {
    try {
      await apiRequest(`/api/tokens/${tokenId}/status`, {
        method: 'PATCH',
        body: { status: 'cancelled' },
      });
      onRefreshData();
    } catch {
      // ignore
    }
  };

  // Complaint state
  const [cmpSubject, setCmpSubject] = useState('');
  const [cmpRef, setCmpRef] = useState('');
  const [cmpDetails, setCmpDetails] = useState('');
  const [cmpSubmitting, setCmpSubmitting] = useState(false);
  const [cmpDone, setCmpDone] = useState<string | null>(null);

  const subtotal = cart.reduce((acc, item) => acc + item.product.price * item.qty, 0);
  const deliveryFee = cart.length === 0 ? 0 : deliveryMethod === 'shopkeeper_self' ? 0 : 20;
  const total = subtotal + deliveryFee;

  const handlePlaceOrder = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setOrderError(null);
    setOrderMessage(null);

    if (!isValidCustomerMobile(user.mobile)) {
      setOrderError(
        isHi
          ? 'ऑर्डर करने के लिए आपके खाते में 10 अंकों का मान्य मोबाइल नंबर दर्ज होना अनिवार्य है। बिना मोबाइल नंबर वाले खाते से ऑर्डर नहीं किया जा सकता।'
          : 'Your account must have a valid 10-digit mobile number to place an order. Cannot proceed without a mobile number.'
      );
      return;
    }

    const cleanUtr = normalizeUtrValue(upiReference);
    if (paymentMethod === 'upi_direct' && !isValidUtr12(cleanUtr)) {
      setOrderError(
        isHi
          ? 'कृपया भुगतान के बाद कम से कम 12 अंकों/अक्षरों का मान्य UTR नंबर दर्ज करें।'
          : 'Please enter a valid UTR number (at least 12 characters/digits) after payment.'
      );
      return;
    }

    setPlacingOrder(true);
    try {
      const res = await apiRequest<{ orders: Order[] }>('/api/orders', {
        method: 'POST',
        body: {
          items: cart.map((c) => ({ productId: c.product.id, qty: c.qty })),
          deliveryMethod,
          paymentMethod,
          upiReference: paymentMethod === 'upi_direct' ? cleanUtr : undefined,
          deliveryAddress: user.address,
        },
      });
      onClearCart();
      setUpiReference('');
      if (Array.isArray(res.orders) && res.orders.length > 0) {
        onOrderPlaced?.(res.orders);
      }
      onRefreshData();
      const first = res.orders[0];
      const msg = isHi
        ? `ऑर्डर सफल! रसीद नंबर ${first?.receiptNo} — कुल ₹${first?.totalAmount} (0% कमीशन)।`
        : `Order placed! Receipt ${first?.receiptNo} — Total ₹${first?.totalAmount} (0% commission).`;
      setOrderMessage(msg);
      setSubTab('orders');
      onSpeak(msg);
    } catch (err: any) {
      setOrderError(err.message);
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setCmpSubmitting(true);
    setCmpDone(null);
    try {
      await apiRequest('/api/complaints', {
        method: 'POST',
        body: {
          subject: cmpSubject,
          orderOrBookingId: cmpRef,
          details: cmpDetails,
        },
      });
      setCmpSubject('');
      setCmpRef('');
      setCmpDetails('');
      setCmpDone(
        isHi
          ? 'आपकी शिकायत दर्ज हो गई है। Master Admin इसकी जाँच करेंगे।'
          : 'Your complaint has been recorded for Master Admin review.'
      );
      onRefreshData();
    } catch (err: any) {
      setCmpDone(err.message);
    } finally {
      setCmpSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="space-y-2">
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              className="min-h-[42px] px-4 rounded-xl bg-white border-2 border-emerald-700 hover:bg-emerald-50 text-sm font-bold text-emerald-900 inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{isHi ? 'वापस / Back (होम बाज़ार)' : 'Back to Home Market'}</span>
            </button>
          )}
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              {isHi ? 'कार्ट, ऑर्डर ट्रैकिंग, बुकिंग और शिकायत' : 'Cart, Order Tracking, Bookings & Support'}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              {isHi
                ? 'ग्राहक खरीदारी मुफ्त (₹0) · ऑर्डर पर 0% कमीशन · COD व UPI ऑन डिलीवरी रसीद सहित'
                : 'Free customer shopping (₹0) · 0% order commission · COD & UPI on Delivery receipts'}
            </p>
          </div>
        </div>

        {/* Clean segmented tabs */}
        <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 self-start">
          {([
            ['cart', `${isHi ? 'कार्ट' : 'Cart'} (${cart.reduce((s, c) => s + c.qty, 0)})`],
            ['orders', `${isHi ? 'ऑर्डर सूची' : 'Orders'} (${totalOrdersTabCount})`],
            ['bookings', `${isHi ? 'सेवा बुकिंग' : 'Bookings'} (${myPlacedBookings.length})`],
            ['tokens', `${isHi ? 'टोकन (सैलून / CSC)' : 'Tokens (Salon / CSC)'} (${myTokens.length})`],
            ['complaints', `${isHi ? 'शिकायत' : 'Complaints'} (${complaints.length})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                subTab === key ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {orderMessage && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-medium flex items-center gap-2.5">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
          <span>{orderMessage}</span>
        </div>
      )}

      {/* TAB 1: SHOPPING CART */}
      {subTab === 'cart' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            {cart.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-2">
                <ShoppingCart className="w-10 h-10 text-slate-400 mx-auto" />
                <h2 className="text-lg font-bold text-slate-900">
                  {isHi ? 'आपका कार्ट खाली है' : 'Your cart is empty'}
                </h2>
                <p className="text-sm text-slate-600">
                  {isHi ? 'बाजार टैब से किसी दुकान की श्रेणी खोलकर सामान जोड़ें।' : 'Browse the Market tab to add products from local shops.'}
                </p>
              </div>
            ) : (
              cart.map(({ product, qty }) => (
                <div
                  key={product.id}
                  className="rounded-2xl bg-white border border-slate-200 p-4 flex items-center gap-4"
                >
                  <img
                    src={product.photoData}
                    alt={product.name}
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-slate-500 truncate">{product.shopName}</div>
                    <h3 className="text-base font-bold text-slate-900 truncate">{product.name}</h3>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {product.unitWeight} · <span className="font-mono tabular-nums font-semibold text-slate-900">₹{product.price}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateCartQty(product.id, -1)}
                      className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                    >
                      {qty === 1 ? <Trash2 className="w-4 h-4 text-red-600" /> : <Minus className="w-4 h-4" />}
                    </button>
                    <span className="w-7 text-center font-mono tabular-nums font-bold">{qty}</span>
                    <button
                      type="button"
                      onClick={() => onUpdateCartQty(product.id, 1)}
                      className="min-h-[40px] min-w-[40px] rounded-xl bg-emerald-700 text-white flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Checkout Summary */}
          <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-6 space-y-5">
            <h2 className="text-lg font-bold text-slate-900">
              {isHi ? 'डिलीवरी और भुगतान चुनें' : 'Choose Delivery & Payment'}
            </h2>

            {/* Delivery Options (2 Choices) */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-emerald-700" />
                <span>{isHi ? 'डिलीवरी विकल्प' : 'Delivery Method'}</span>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => setDeliveryMethod('shopkeeper_self')}
                  className={`p-3.5 rounded-xl border text-left cursor-pointer ${
                    deliveryMethod === 'shopkeeper_self'
                      ? 'border-emerald-700 bg-emerald-50/70'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="font-semibold text-sm text-slate-900">
                    {isHi ? '1. दुकानदार खुद पहुँचाए (₹0)' : '1. Shopkeeper Self-Delivery (₹0)'}
                  </div>
                  <div className="text-xs text-slate-600">
                    {isHi ? 'सीधे स्थानीय दुकान से बिना अतिरिक्त शुल्क' : 'Delivered directly by local shop'}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryMethod('delivery_partner')}
                  className={`p-3.5 rounded-xl border text-left cursor-pointer ${
                    deliveryMethod === 'delivery_partner'
                      ? 'border-emerald-700 bg-emerald-50/70'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="font-semibold text-sm text-slate-900">
                    {isHi ? '2. डिलीवरी पार्टनर से भिजवाए (₹20)' : '2. Delivery Partner (₹20)'}
                  </div>
                  <div className="text-xs text-slate-600">
                    {isHi ? 'तेज़ होम डिलीवरी व COD/UPI सेटलमेंट रसीद सहित' : 'Fast home delivery with COD/UPI settlement receipt'}
                  </div>
                </button>
              </div>
            </div>

            {/* Payment Options: Cash on Delivery or Online QR + 12-Digit UTR Only */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-emerald-700" />
                <span>{isHi ? 'भुगतान का तरीका (0% कमीशन)' : 'Payment Method (0% Commission)'}</span>
              </div>
              <div className="space-y-2">
                {(['cod', 'upi_direct'] as const).map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(pm);
                      setOrderError(null);
                    }}
                    className={`w-full p-3 rounded-xl border text-left cursor-pointer ${
                      paymentMethod === pm
                        ? 'border-emerald-700 bg-emerald-50/70'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="text-sm font-semibold text-slate-900">
                      {pm === 'cod'
                        ? isHi
                          ? PAYMENT_METHOD_LABELS.cod.hi
                          : PAYMENT_METHOD_LABELS.cod.en
                        : isHi
                        ? 'ऑनलाइन भुगतान (QR कोड + 12-अंक UTR)'
                        : 'Online Payment (QR Code + 12-Digit UTR)'}
                    </div>
                    {pm === 'upi_direct' && (
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {isHi
                          ? 'नीचे दिख रहे QR कोड का स्क्रीनशॉट लेकर भुगतान करें और 12-अंक का UTR नंबर सबमिट करें'
                          : 'Take a screenshot of the QR code below to pay, then submit your 12-digit UTR'}
                      </div>
                    )}
                  </button>
                ))}
              </div>

              {/* Online Payment Panel: Large Clear QR Code + Shopkeeper Contact + 12-Digit UTR Input & Submit */}
              {paymentMethod === 'upi_direct' && cart.length > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-emerald-200 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                    <QrCode className="w-4 h-4 text-emerald-700" />
                    <span>
                      {isHi
                        ? 'दुकानदार का भुगतान QR कोड व संपर्क विवरण'
                        : 'Shopkeeper Payment QR Code & Contact Details'}
                    </span>
                  </div>

                  {cartShops.length > 0 ? (
                    cartShops.map((shop) => {
                      const shopSubtotal = cart
                        .filter((c) => c.product.shopkeeperId === shop.id)
                        .reduce((acc, item) => acc + item.product.price * item.qty, 0);
                      const shopPayable = shopSubtotal + (deliveryMethod === 'shopkeeper_self' ? 0 : 20);
                      const shopPhone = formatCustomerPhone(shop, isHi);
                      const showShopContact = shop.contactEnabled !== false;
                      return (
                        <div key={shop.id} className="space-y-2.5">
                          <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5 text-xs text-slate-700">
                            <div className="font-bold text-slate-900 text-sm">
                              {shop.shopProfile?.shopName || shop.name}
                              {shop.shopProfile?.shopName && (
                                <span className="font-normal text-slate-500 text-xs"> · {shop.name}</span>
                              )}
                            </div>
                            <div className="flex items-start gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                              <span>
                                <span className="font-semibold text-slate-800">{isHi ? 'पूरा पता: ' : 'Full Address: '}</span>
                                {formatFullCustomerAddress(shop.address, isHi)}
                              </span>
                            </div>
                            {showShopContact && shopPhone.hasPhone && (
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums font-semibold pt-0.5">
                                {shopPhone.telHref && (
                                  <a
                                    href={shopPhone.telHref}
                                    className="inline-flex items-center gap-1 text-slate-900 hover:text-emerald-800"
                                  >
                                    <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                    <span>{isHi ? 'मोबाइल:' : 'Mobile:'} {shopPhone.display}</span>
                                  </a>
                                )}
                                {shopPhone.hasWhatsapp && shopPhone.whatsappHref && (
                                  <a
                                    href={shopPhone.whatsappHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-emerald-800 hover:underline"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                    <span>WhatsApp: {shopPhone.whatsappDisplay}</span>
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                          <UpiAppSelector
                            lang={lang}
                            amount={shopPayable}
                            payeeName={shop.shopProfile?.shopName || shop.name}
                            payeeUpiId={shop.shopProfile?.publicUpiId}
                            payeeQrImage={shop.shopProfile?.publicQrImage}
                            transactionNote={`DafaiBazaar Order ${shop.shopProfile?.shopName || shop.name}`}
                            missingUpiHintHi="दुकानदार का भुगतान QR कोड अभी अपलोड नहीं है — ऊपर दिए मोबाइल/WhatsApp पर संपर्क कर भुगतान करें और नीचे 12-अंक का UTR दर्ज करें।"
                            missingUpiHintEn="Shopkeeper payment QR code is not uploaded yet — contact the shopkeeper above to pay and enter your 12-digit UTR below."
                          />
                        </div>
                      );
                    })
                  ) : (
                    <UpiAppSelector
                      lang={lang}
                      amount={total}
                      payeeName="DafaiBazaar Shop"
                      transactionNote="DafaiBazaar Order"
                    />
                  )}

                  <div className="pt-2.5 border-t border-emerald-200/70 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-slate-800">
                        {isHi
                          ? '12-अंक का UTR नंबर दर्ज करें *'
                          : 'Enter 12-Digit UTR Number *'}
                      </label>
                      <span
                        className={`text-[11px] font-mono font-bold ${
                          isValidUtr12(upiReference) ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {normalizeUtrValue(upiReference).length}/12
                      </span>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={upiReference}
                        onChange={(e) => setUpiReference(normalizeUtrValue(e.target.value))}
                        minLength={12}
                        maxLength={24}
                        placeholder={isHi ? 'कम से कम 12 अंकों/अक्षरों का UTR लिखें' : 'Enter 12+ character UTR number'}
                        className="flex-1 min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono tracking-wide"
                      />
                      <button
                        type="button"
                        disabled={cart.length === 0 || placingOrder}
                        onClick={handlePlaceOrder}
                        className="min-h-[42px] px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        {placingOrder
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

            {user && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
                <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-800">
                    {isHi ? 'डिलीवरी पता: ' : 'Delivery Address: '}
                  </span>
                  {user.address.village}
                  {user.address.city ? `, ${user.address.city}` : ''}, {user.address.district}
                  {user.address.pincode ? ` - ${user.address.pincode}` : ''}
                </div>
              </div>
            )}

            {/* Bill Breakdown */}
            <div className="pt-3 border-t border-slate-200 space-y-2 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>{isHi ? 'सामान का कुल मूल्य' : 'Items Subtotal'}</span>
                <span className="font-mono tabular-nums font-semibold">₹{subtotal}</span>
              </div>
              <div className="flex justify-between text-emerald-800">
                <span>{isHi ? 'दफाई बाज़ार (DafaiBazaar) कमीशन' : 'DafaiBazaar Commission'}</span>
                <span className="font-mono tabular-nums font-semibold">₹0 (0%)</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>{isHi ? 'डिलीवरी शुल्क' : 'Delivery Fee'}</span>
                <span className="font-mono tabular-nums font-semibold">₹{deliveryFee}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-100">
                <span>{isHi ? 'कुल देय राशि' : 'Total Payable'}</span>
                <span className="font-mono tabular-nums">₹{total}</span>
              </div>
            </div>

            {orderError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
                {orderError}
              </div>
            )}

            <button
              type="button"
              disabled={cart.length === 0 || placingOrder}
              onClick={handlePlaceOrder}
              className="w-full min-h-[50px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold text-base cursor-pointer"
            >
              {placingOrder
                ? isHi
                  ? 'ऑर्डर दर्ज हो रहा है...'
                  : 'Placing Order...'
                : !user
                ? isHi
                  ? 'ऑर्डर के लिए लॉगिन करें (मुफ्त ₹0)'
                  : 'Login to Place Order (Free ₹0)'
                : isHi
                ? `ऑर्डर कन्फर्म करें · ₹${total}`
                : `Confirm Order · ₹${total}`}
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: ORDERS & 6-STEP LIVE TIMELINE (Shows Incoming Employee Orders + Placed Customer Orders) */}
      {subTab === 'orders' && (
        <div className="space-y-4">
          {!user ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-3">
              <p className="text-slate-700 font-medium">
                {isHi ? 'अपने ऑर्डर और रसीद देखने के लिए लॉगिन करें।' : 'Please login to view your orders and receipts.'}
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
              >
                {isHi ? 'लॉगिन करें' : 'Login'}
              </button>
            </div>
          ) : loadingOrders && totalOrdersTabCount === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm font-medium text-slate-600">
              {isHi ? 'ऑर्डर सूची लोड हो रही है...' : 'Loading orders...'}
            </div>
          ) : (
            <>
              {/* Incoming Orders & Bookings for Employee / Shopkeeper / Delivery Partner */}
              {(user.role === 'employee' || totalIncomingCount > 0) && (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-emerald-900 text-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-emerald-200">
                        {isHi ? 'मेरे पास आए ऑर्डर व बुकिंग' : 'Incoming Orders & Bookings'}
                      </div>
                      <div className="text-base font-bold">
                        {isHi
                          ? `कुल आए ऑर्डर: ${totalIncomingCount}`
                          : `Total Incoming Orders: ${totalIncomingCount}`}
                      </div>
                    </div>
                  </div>

                  {totalIncomingCount === 0 ? (
                    <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-sm text-slate-600">
                      {isHi
                        ? 'अभी आपके पास कोई नया ऑर्डर या बुकिंग नहीं आई है।'
                        : 'No incoming orders or bookings received yet.'}
                    </div>
                  ) : (
                    <>
                      {myIncomingOrders.map((order) => {
                        const idx = ORDER_TIMELINE_STEPS.findIndex((s) => s.status === order.status);
                        const nextStep = ORDER_TIMELINE_STEPS[idx + 1];
                        const phoneInfo = resolveIncomingCustomerPhone(order, isHi, user);
                        const fullAddress = formatFullCustomerAddress(order.deliveryAddress, isHi);
                        return (
                          <article
                            key={`incoming_${order.id}`}
                            className="rounded-2xl bg-white border-2 border-emerald-200 p-5 space-y-4"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                              <div className="flex-1 min-w-[220px]">
                                <div className="text-xs font-mono tabular-nums text-emerald-800 font-bold">
                                  {order.receiptNo} · {order.paymentMethod.toUpperCase()} · {order.status}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {new Date(order.createdAt).toLocaleString(isHi ? 'hi-IN' : 'en-IN')}
                                </div>
                                <h3 className="text-base font-bold text-slate-900 mt-1">
                                  {order.customerName}
                                </h3>
                                <p className="text-xs text-slate-600 mt-0.5">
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
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setChatTarget({
                                        kind: 'order',
                                        id: order.id,
                                        referenceNo: order.receiptNo,
                                        title: order.shopName,
                                        counterpartyName: order.customerName,
                                        customerId: order.customerId,
                                        partnerId: order.shopkeeperId,
                                        initialMessages: order.chatMessages,
                                      })
                                    }
                                    className="min-h-[34px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                    <span>
                                      {isHi ? 'चैट करें' : 'Chat'}
                                      {order.chatMessages && order.chatMessages.length > 0
                                        ? ` (${order.chatMessages.length})`
                                        : ''}
                                    </span>
                                  </button>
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

                            <div className="flex flex-wrap gap-2 text-xs text-slate-700">
                              {order.items.map((it) => (
                                <span
                                  key={it.productId}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200"
                                >
                                  <Package className="w-3.5 h-3.5 text-emerald-700" />
                                  {it.name} × {it.qty} (₹{it.price * it.qty})
                                </span>
                              ))}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                              {nextStep && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleAdvanceIncomingOrder(
                                      order,
                                      nextStep.status,
                                      nextStep.status === 'delivered' && order.paymentStatus === 'pending'
                                    )
                                  }
                                  className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
                                  onClick={() => handleAdvanceIncomingOrder(order, order.status, true)}
                                  className="min-h-[40px] px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                  {isHi ? 'COD / UPI भुगतान प्राप्त पुष्टि करें' : 'Confirm Payment Received'}
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}

                      {myIncomingBookings.map((bk) => {
                        const bkPhone = resolveIncomingCustomerPhone(bk, isHi, user);
                        const bkFullAddress = formatFullCustomerAddress(bk.customerAddress, isHi);
                        return (
                          <article
                            key={`incoming_bk_${bk.id}`}
                            className="rounded-2xl bg-white border-2 border-emerald-200 p-5 space-y-3"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div className="space-y-1.5 flex-1 min-w-[220px]">
                                <div className="text-xs font-mono text-emerald-800 font-bold">
                                  {bk.bookingNo} · {bk.scheduledDate} · {bk.status.toUpperCase()}
                                </div>
                                <h3 className="text-base font-bold text-slate-900">
                                  {bk.serviceSummary}
                                </h3>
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
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setChatTarget({
                                            kind: 'booking',
                                            id: bk.id,
                                            referenceNo: bk.bookingNo,
                                            title: bk.serviceSummary,
                                            counterpartyName: bk.customerName,
                                            customerId: bk.customerId,
                                            partnerId: bk.providerId,
                                            initialMessages: bk.chatMessages,
                                          })
                                        }
                                        className="min-h-[34px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                                      >
                                        <MessageSquare className="w-3.5 h-3.5" />
                                        <span>
                                          {isHi ? 'चैट करें' : 'Chat'}
                                          {bk.chatMessages && bk.chatMessages.length > 0
                                            ? ` (${bk.chatMessages.length})`
                                            : ''}
                                        </span>
                                      </button>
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
                                    onClick={() => handleUpdateIncomingBooking(bk.id, 'accepted')}
                                    className="min-h-[38px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                                  >
                                    {isHi ? 'स्वीकार करें' : 'Accept'}
                                  </button>
                                )}
                                {bk.status !== 'completed' && bk.status !== 'cancelled' && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateIncomingBooking(bk.id, 'completed', true)}
                                    className="min-h-[38px] px-4 rounded-xl bg-orange-600 text-white text-xs font-semibold cursor-pointer"
                                  >
                                    {isHi ? 'कार्य पूर्ण करें' : 'Mark Completed'}
                                  </button>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </>
                  )}
                </div>
              )}

              {/* Customer Placed Orders Section */}
              {(user.role !== 'employee' || myPlacedOrders.length > 0) && (
                <div className="space-y-4">
                  {user.role === 'employee' && (
                    <h2 className="text-sm font-bold text-slate-700 pt-2">
                      {isHi ? 'मेरी खरीदारी / किए गए ऑर्डर' : 'Orders Placed by Me'}
                    </h2>
                  )}
                  {myPlacedOrders.length === 0 ? (
                    <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-slate-600">
                      {isHi ? 'अभी तक कोई ऑर्डर नहीं किया गया है।' : 'No orders placed yet.'}
                    </div>
                  ) : (
                    myPlacedOrders.map((order) => {
              const currentStepIdx = ORDER_TIMELINE_STEPS.findIndex((s) => s.status === order.status);
              const activeStepObj = ORDER_TIMELINE_STEPS[Math.max(0, currentStepIdx)];
              const placedPhoneInfo = formatCustomerPhone(
                order,
                isHi,
                order.customerId === user.id ? user.mobile : undefined
              );
              const placedFullAddress = formatFullCustomerAddress(order.deliveryAddress, isHi);
              const orderedShop = shopOrProviderById.get(order.shopkeeperId);
              const orderedShopPhone = orderedShop ? formatCustomerPhone(orderedShop, isHi) : null;
              return (
                <article
                  key={order.id}
                  className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                    <div className="space-y-1.5 flex-1 min-w-[220px]">
                      <div className="text-xs font-mono tabular-nums text-slate-500 flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-800">{order.receiptNo}</span>
                        <span>·</span>
                        <span>{new Date(order.createdAt).toLocaleString('hi-IN')}</span>
                        {order.transactionId && (
                          <>
                            <span>·</span>
                            <span>Txn: {order.transactionId}</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-lg font-bold text-slate-900">{order.shopName}</h3>
                      {orderedShop && (
                        <div className="space-y-2.5 pt-1">
                          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs sm:text-sm text-slate-800">
                            <div className="flex items-start gap-2">
                              <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                              <span>
                                <span className="font-bold text-slate-900">
                                  {isHi ? 'पूरा पता: ' : 'Full Address: '}
                                </span>
                                {formatFullCustomerAddress(orderedShop.address, isHi)}
                              </span>
                            </div>
                            {orderedShop.contactEnabled !== false && orderedShopPhone?.hasPhone && (
                              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-1.5 border-t border-slate-200/80">
                                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-bold text-slate-900">
                                  <Phone className="w-4 h-4 text-emerald-700 shrink-0" />
                                  <span>
                                    {isHi ? 'मोबाइल नंबर:' : 'Mobile:'} {orderedShopPhone.display}
                                  </span>
                                </span>
                                {orderedShopPhone.hasWhatsapp && (
                                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-bold text-emerald-800">
                                    <MessageCircle className="w-4 h-4 text-emerald-700 shrink-0" />
                                    <span>
                                      {isHi ? 'WhatsApp नंबर:' : 'WhatsApp:'}{' '}
                                      {orderedShopPhone.whatsappDisplay}
                                    </span>
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <ContactActionButtons
                            lang={lang}
                            mobile={orderedShop.mobile}
                            contactEnabled={orderedShop.contactEnabled}
                            callingStartTime={orderedShop.callingStartTime}
                            callingEndTime={orderedShop.callingEndTime}
                            recipientName={
                              orderedShop.shopProfile?.shopName ||
                              orderedShop.name ||
                              order.shopName
                            }
                            compact
                          />
                        </div>
                      )}
                      <p className="text-xs text-slate-600">
                        {isHi ? PAYMENT_METHOD_LABELS[order.paymentMethod].hi : PAYMENT_METHOD_LABELS[order.paymentMethod].en}
                        {' · '}
                        {order.deliveryMethod === 'shopkeeper_self'
                          ? isHi
                            ? 'दुकानदार खुद डिलीवरी'
                            : 'Shopkeeper Self-Delivery'
                          : `${isHi ? 'डिलीवरी पार्टनर' : 'Delivery Partner'}: ${order.deliveryPartnerName || (isHi ? 'नियुक्त हो रहा है' : 'Assigning')}`}
                      </p>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            setChatTarget({
                              kind: 'order',
                              id: order.id,
                              referenceNo: order.receiptNo,
                              title: order.shopName,
                              counterpartyName: order.shopName,
                              customerId: order.customerId,
                              partnerId: order.shopkeeperId,
                              initialMessages: order.chatMessages,
                            })
                          }
                          className="min-h-[36px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>
                            {isHi ? 'दुकानदार से चैट करें' : 'Chat with Shopkeeper'}
                            {order.chatMessages && order.chatMessages.length > 0
                              ? ` (${order.chatMessages.length})`
                              : ''}
                          </span>
                        </button>
                      </div>
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2.5 space-y-1.5 text-xs mt-1">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-800">
                            <div className="flex items-center gap-1.5">
                              <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                              <span className="font-semibold text-slate-600">
                                {isHi ? 'कस्टमर मोबाइल:' : 'Customer Mobile:'}
                              </span>
                              <span className="font-mono font-bold text-slate-900">
                                {placedPhoneInfo.display}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <MessageCircle className="w-3.5 h-3.5 text-green-700 shrink-0" />
                              <span className="font-semibold text-slate-600">
                                {isHi ? 'WhatsApp:' : 'WhatsApp:'}
                              </span>
                              <span className="font-mono font-bold text-slate-900">
                                {placedPhoneInfo.whatsappDisplay}
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {placedPhoneInfo.hasPhone && placedPhoneInfo.telHref ? (
                              <a
                                href={placedPhoneInfo.telHref}
                                className="min-h-[30px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                              >
                                <Phone className="w-3 h-3" />
                                <span>{isHi ? 'कॉल करें' : 'Call'}</span>
                              </a>
                            ) : (
                              <span className="min-h-[28px] px-2 rounded-lg bg-slate-200/80 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                                <PhoneOff className="w-3 h-3" />
                                <span>{isHi ? 'कॉल उपलब्ध नहीं' : 'Call Unavailable'}</span>
                              </span>
                            )}
                            {placedPhoneInfo.hasWhatsapp && placedPhoneInfo.whatsappHref ? (
                              <a
                                href={placedPhoneInfo.whatsappHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[30px] px-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>{isHi ? 'WhatsApp करें' : 'WhatsApp'}</span>
                              </a>
                            ) : (
                              <span className="min-h-[28px] px-2 rounded-lg bg-slate-200/80 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                                <MessageCircle className="w-3 h-3" />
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
                            <span className="text-slate-900">{placedFullAddress}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-xl font-bold text-slate-900">₹{order.totalAmount}</div>
                        <div className="text-xs text-emerald-700 font-semibold">
                          {order.paymentStatus === 'confirmed_at_delivery'
                            ? isHi
                              ? 'भुगतान पुष्ट'
                              : 'Payment Confirmed'
                            : order.paymentStatus === 'paid_demo'
                            ? isHi
                              ? 'ऑनलाइन भुगतान'
                              : 'Online Paid'
                            : order.paymentMethod === 'upi_direct'
                            ? isHi
                              ? 'सीधा UPI (दुकानदार पुष्टि)'
                              : 'Direct UPI (Shopkeeper Verify)'
                            : isHi
                            ? 'डिलीवरी पर देय'
                            : 'Payable on Delivery'}
                        </div>
                      </div>
                      {!isNativeApp && (
                        <button
                          type="button"
                          onClick={() =>
                            onSpeak(
                              isHi
                                ? `ऑर्डर नंबर ${order.receiptNo}, दुकान ${order.shopName}, कुल ${order.totalAmount} रुपये। वर्तमान स्थिति: ${activeStepObj?.hi || order.status}।`
                                : `Order ${order.receiptNo} from ${order.shopName}, total ${order.totalAmount} rupees. Current status: ${activeStepObj?.en || order.status}.`
                            )
                          }
                          aria-label={isHi ? 'ऑर्डर स्थिति सुनें' : 'Listen to order status'}
                          className="min-h-[42px] min-w-[42px] rounded-xl border border-slate-200 hover:border-emerald-700 flex items-center justify-center text-emerald-800 cursor-pointer"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 6-Step Visual Order Timeline */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {ORDER_TIMELINE_STEPS.map((step, idx) => {
                      const completed = currentStepIdx >= idx;
                      return (
                        <div
                          key={step.status}
                          className={`p-3 rounded-xl border text-xs ${
                            completed
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-semibold'
                              : 'bg-slate-50 border-slate-200 text-slate-400'
                          }`}
                        >
                          <div className="font-mono tabular-nums text-[11px] mb-1">
                            0{idx + 1}.
                          </div>
                          <div className="leading-snug">{isHi ? step.hi : step.en}</div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Ordered Items & Receipt Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 text-xs text-slate-600">
                    <div className="flex flex-wrap gap-3">
                      {order.items.map((it) => (
                        <span key={it.productId} className="inline-flex items-center gap-1.5 text-slate-800 font-medium">
                          <Package className="w-3.5 h-3.5 text-emerald-700" />
                          {it.name} ({it.unitWeight}) × {it.qty}
                        </span>
                      ))}
                    </div>
                    <div className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <Receipt className="w-3.5 h-3.5 text-slate-500" />
                      <span>
                        {isHi ? 'कमीशन: ₹0' : 'Commission: ₹0'}
                        {order.settlementStatus === 'settled'
                          ? ` · ${isHi ? 'सेटलमेंट पूर्ण' : 'Settled'} (${order.settlementTxnId || ''})`
                          : order.settlementStatus === 'pending_settlement'
                          ? ` · ${isHi ? 'दुकानदार सेटलमेंट लंबित' : 'Shopkeeper settlement pending'}`
                          : ''}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: SERVICE & VEHICLE BOOKINGS */}
      {subTab === 'bookings' && (
        <div className="space-y-4">
          {!user ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center">
              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
              >
                {isHi ? 'बुकिंग देखने के लिए लॉगिन करें' : 'Login to View Bookings'}
              </button>
            </div>
          ) : myPlacedBookings.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-slate-600">
              {isHi ? 'अभी कोई सेवा या वाहन बुकिंग नहीं है।' : 'No service or vehicle bookings yet.'}
            </div>
          ) : (
            myPlacedBookings.map((bk) => {
              const bkCustomerPhone = formatCustomerPhone(
                bk,
                isHi,
                bk.customerId === user.id ? user.mobile : undefined
              );
              const bookedProvider = shopOrProviderById.get(bk.providerId);
              const bookedProviderPhone = bookedProvider
                ? formatCustomerPhone(bookedProvider, isHi)
                : null;
              return (
              <div
                key={bk.id}
                className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
              >
                <div className="space-y-2 flex-1 min-w-[220px]">
                  <div className="text-xs font-mono tabular-nums text-slate-500">
                    {bk.bookingNo} · {bk.scheduledDate} · {bk.status.toUpperCase()}
                  </div>
                  <h3 className="text-base font-bold text-slate-900 mt-0.5">{bk.serviceSummary}</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    {isHi ? `सेवा प्रदाता: ${bk.providerName}` : `Provider: ${bk.providerName}`} ·{' '}
                    {bk.paymentStatus === 'confirmed_at_delivery'
                      ? isHi
                        ? `भुगतान पूर्ण (${bk.transactionId})`
                        : `Paid (${bk.transactionId})`
                      : isHi
                      ? 'काम पर भुगतान'
                      : 'Pay on Service'}
                  </p>
                  {bookedProvider && (
                    <div className="space-y-2.5 pt-1">
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs sm:text-sm text-slate-800">
                        <div className="flex items-start gap-2">
                          <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                          <span>
                            <span className="font-bold text-slate-900">
                              {isHi ? 'पूरा पता: ' : 'Full Address: '}
                            </span>
                            {formatFullCustomerAddress(bookedProvider.address, isHi)}
                          </span>
                        </div>
                        {bookedProvider.contactEnabled !== false &&
                          bookedProviderPhone?.hasPhone && (
                            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-1.5 border-t border-slate-200/80">
                              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-bold text-slate-900">
                                <Phone className="w-4 h-4 text-emerald-700 shrink-0" />
                                <span>
                                  {isHi ? 'मोबाइल नंबर:' : 'Mobile:'}{' '}
                                  {bookedProviderPhone.display}
                                </span>
                              </span>
                              {bookedProviderPhone.hasWhatsapp && (
                                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-bold text-emerald-800">
                                  <MessageCircle className="w-4 h-4 text-emerald-700 shrink-0" />
                                  <span>
                                    {isHi ? 'WhatsApp नंबर:' : 'WhatsApp:'}{' '}
                                    {bookedProviderPhone.whatsappDisplay}
                                  </span>
                                </span>
                              )}
                            </div>
                          )}
                      </div>

                      <ContactActionButtons
                        lang={lang}
                        mobile={bookedProvider.mobile}
                        contactEnabled={bookedProvider.contactEnabled}
                        callingStartTime={bookedProvider.callingStartTime}
                        callingEndTime={bookedProvider.callingEndTime}
                        recipientName={
                          bookedProvider.serviceProfile?.serviceTitle ||
                          bookedProvider.shopProfile?.shopName ||
                          bookedProvider.name ||
                          bk.providerName
                        }
                        compact
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700 mt-1.5">
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span className="font-semibold text-slate-600">
                        {isHi ? 'कस्टमर मोबाइल:' : 'Customer Mobile:'}
                      </span>
                      <span className="font-mono font-bold text-slate-900">{bkCustomerPhone.display}</span>
                    </span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2 font-mono tabular-nums shrink-0">
                  <div className="text-lg font-bold text-slate-900">₹{bk.quotedFee}</div>
                  <button
                    type="button"
                    onClick={() =>
                      setChatTarget({
                        kind: 'booking',
                        id: bk.id,
                        referenceNo: bk.bookingNo,
                        title: bk.serviceSummary,
                        counterpartyName: bk.providerName,
                        customerId: bk.customerId,
                        partnerId: bk.providerId,
                        initialMessages: bk.chatMessages,
                      })
                    }
                    className="min-h-[36px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-sans font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>
                      {isHi ? 'चैट करें' : 'Chat'}
                      {bk.chatMessages && bk.chatMessages.length > 0
                        ? ` (${bk.chatMessages.length})`
                        : ''}
                    </span>
                  </button>
                </div>
              </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3B: MY SALON & CSC TOKENS */}
      {subTab === 'tokens' && (
        <div className="space-y-4">
          {!user ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center">
              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
              >
                {isHi ? 'टोकन देखने के लिए लॉगिन करें' : 'Login to View Tokens'}
              </button>
            </div>
          ) : myTokens.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-2">
              <Ticket className="w-10 h-10 text-amber-500 mx-auto" />
              <p className="text-slate-700 font-semibold">
                {isHi ? 'अभी कोई सैलून या CSC टोकन नहीं लिया गया है।' : 'No Salon or CSC tokens issued yet.'}
              </p>
              <p className="text-xs text-slate-500">
                {isHi
                  ? 'किसी भी सैलून, ब्यूटी पार्लर या CSC सेंटर के कार्ड पर "टोकन लें" दबाकर मुफ्त टोकन नंबर प्राप्त करें।'
                  : 'Tap "Get Token" on any Salon, Beauty Parlour, or CSC Center to get a free queue token.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {myTokens.map((tk) => {
                const statusLabel =
                  tk.status === 'called'
                    ? isHi
                      ? 'आपका नंबर आ गया (बुलाया गया)'
                      : 'Your Turn (Called)'
                    : tk.status === 'completed'
                    ? isHi
                      ? 'पूर्ण'
                      : 'Completed'
                    : tk.status === 'cancelled'
                    ? isHi
                      ? 'रद्द'
                      : 'Cancelled'
                    : isHi
                    ? 'प्रतीक्षा में'
                    : 'Waiting';
                const statusClasses =
                  tk.status === 'called'
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : tk.status === 'completed'
                    ? 'bg-slate-100 text-slate-700 border-slate-200'
                    : tk.status === 'cancelled'
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : 'bg-amber-50 text-amber-900 border-amber-300';
                return (
                  <div
                    key={tk.id}
                    className="rounded-2xl bg-white border border-slate-200 p-5 flex items-start justify-between gap-4"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-14 h-14 rounded-2xl bg-amber-50 border-2 border-amber-400 flex flex-col items-center justify-center shrink-0">
                        <span className="text-[10px] font-bold text-amber-800 uppercase">
                          {isHi ? 'टोकन' : 'Token'}
                        </span>
                        <span className="text-xl font-black font-mono tabular-nums text-amber-900 leading-none">
                          #{tk.tokenNumber}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-emerald-800">
                          {tk.targetKind === 'csc'
                            ? isHi
                              ? 'CSC सेंटर टोकन'
                              : 'CSC Center Token'
                            : isHi
                            ? 'सैलून टोकन'
                            : 'Salon Token'}{' '}
                          · {tk.tokenDate}
                        </div>
                        <h3 className="text-base font-bold text-slate-900 truncate mt-0.5">
                          {tk.targetName}
                        </h3>
                        {tk.serviceNote && (
                          <p className="text-xs text-slate-600 mt-0.5">{tk.serviceNote}</p>
                        )}
                        <div className="mt-2">
                          <span
                            className={`inline-block text-xs font-bold px-2.5 py-1 rounded-lg border ${statusClasses}`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    {tk.status === 'waiting' && (
                      <button
                        type="button"
                        onClick={() => handleCancelToken(tk.id)}
                        className="min-h-[38px] px-3 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        {isHi ? 'रद्द करें' : 'Cancel'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: COMPLAINTS RECORD */}
      {subTab === 'complaints' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSubmitComplaint}
            className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-orange-600" />
              <span>{isHi ? 'नई शिकायत दर्ज करें' : 'File a Complaint'}</span>
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {isHi ? 'शिकायत का विषय *' : 'Subject *'}
              </label>
              <input
                type="text"
                required
                value={cmpSubject}
                onChange={(e) => setCmpSubject(e.target.value)}
                placeholder={isHi ? 'जैसे: सामान देर से मिला / गलत कीमत' : 'e.g. Delayed delivery / billing issue'}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {isHi ? 'ऑर्डर / बुकिंग नंबर (वैकल्पिक)' : 'Order / Booking Ref (Optional)'}
              </label>
              <input
                type="text"
                value={cmpRef}
                onChange={(e) => setCmpRef(e.target.value)}
                placeholder="DB-2026-..."
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {isHi ? 'पूरा विवरण *' : 'Details *'}
              </label>
              <textarea
                rows={3}
                required
                value={cmpDetails}
                onChange={(e) => setCmpDetails(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            {cmpDone && <p className="text-sm text-emerald-800 font-medium">{cmpDone}</p>}
            <button
              type="submit"
              disabled={cmpSubmitting}
              className="w-full min-h-[46px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm cursor-pointer"
            >
              {isHi ? 'शिकायत दर्ज करें' : 'Submit Complaint'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <h2 className="text-lg font-bold text-slate-900">
              {isHi ? 'मेरी शिकायतों का रिकॉर्ड' : 'My Complaint History'}
            </h2>
            {complaints.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
                {isHi ? 'कोई शिकायत दर्ज नहीं है।' : 'No complaints filed.'}
              </div>
            ) : (
              complaints.map((c) => (
                <div key={c.id} className="rounded-2xl bg-white border border-slate-200 p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-mono">{c.orderOrBookingId || c.id}</span>
                    <span className="font-semibold text-emerald-800 uppercase">{c.status}</span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">{c.subject}</h3>
                  <p className="text-xs text-slate-600">{c.details}</p>
                  {c.adminNote && (
                    <p className="text-xs text-emerald-800 font-medium pt-1">
                      {isHi ? `Admin समाधान: ${c.adminNote}` : `Admin Resolution: ${c.adminNote}`}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
      <OrderBookingChatModal
        lang={lang}
        user={user}
        target={chatTarget}
        onClose={() => setChatTarget(null)}
        onMessagesUpdated={onRefreshData}
      />
    </div>
  );
};
