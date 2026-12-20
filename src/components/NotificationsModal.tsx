import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellRing,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Package,
  RefreshCw,
  X,
} from 'lucide-react';
import type { Language, Order, OrderNotification, UserAccount } from '../types';
import { isIndicLanguage } from '../utils/i18n';
import { getNotificationPermissionState } from '../utils/orderNotifications';
import {
  enablePushNotificationsWithStatus,
  getOpenInChromeUrl,
  inspectPushDiagnostics,
  isStandaloneLaunch,
  syncUserFcmTokenWithStatus,
  type PushEnableResult,
  type PushEnvironmentDiagnostics,
} from '../services/fcmService';

interface NotificationsModalProps {
  lang: Language;
  user?: UserAccount | null;
  notifications: OrderNotification[];
  orders: Order[];
  onClose: () => void;
  onMarkRead: (notifId: string) => void;
  onMarkAllRead: () => void;
  onOpenOrderDetails?: (orderId: string) => void;
  onPermissionChanged?: (permission: NotificationPermission | 'unsupported') => void;
  initialPushResult?: PushEnableResult | null;
}

function formatNotificationTime(iso: string, isHi: boolean): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString(isHi ? 'hi-IN' : 'en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  lang,
  user = null,
  notifications,
  orders,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onOpenOrderDetails,
  onPermissionChanged,
  initialPushResult = null,
}) => {
  const isHi = isIndicLanguage(lang);
  const [isStandalone] = useState<boolean>(() => isStandaloneLaunch());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    initialPushResult?.permission || getNotificationPermissionState()
  );
  const [enabling, setEnabling] = useState(false);
  const [checkingDiagnostics, setCheckingDiagnostics] = useState(false);
  const [diagnostics, setDiagnostics] = useState<PushEnvironmentDiagnostics | null>(
    initialPushResult?.diagnostics || null
  );
  const [pushDiagnostic, setPushDiagnostic] = useState<PushEnableResult | null>(
    initialPushResult
  );
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(() => {
    if (!initialPushResult) return null;
    if (initialPushResult.permission === 'granted' && initialPushResult.tokenSaved) {
      return {
        tone: 'success',
        text: isHi
          ? 'नोटिफ़िकेशन चालू हैं और आपका डिवाइस सुरक्षित रूप से सेव हो गया है।'
          : 'Notifications are enabled and your device is saved securely.',
      };
    }
    if (initialPushResult.errorHi || initialPushResult.errorEn) {
      return {
        tone:
          initialPushResult.permission === 'denied' ||
          initialPushResult.reason === 'firestore_write_failed'
            ? 'error'
            : 'info',
        text: isHi
          ? initialPushResult.errorHi || initialPushResult.errorEn || ''
          : initialPushResult.errorEn || initialPushResult.errorHi || '',
      };
    }
    return null;
  });

  const unreadCount = notifications.filter((n) => !n.read).length;
  const onPermissionChangedRef = useRef(onPermissionChanged);
  onPermissionChangedRef.current = onPermissionChanged;

  useEffect(() => {
    if (!isStandalone) return;
    let active = true;
    setCheckingDiagnostics(true);
    void inspectPushDiagnostics({ registerIfStandalone: true })
      .then((diag) => {
        if (!active) return;
        setDiagnostics(diag);
        setPermission(diag.permission);
        onPermissionChangedRef.current?.(diag.permission);
      })
      .finally(() => {
        if (active) setCheckingDiagnostics(false);
      });
    return () => {
      active = false;
    };
  }, [isStandalone]);

  const handleEnableBrowserAlerts = async () => {
    setEnabling(true);
    setStatusMessage(null);
    setPushDiagnostic(null);
    try {
      if (isStandalone) {
        const diag = await inspectPushDiagnostics({ registerIfStandalone: true });
        setDiagnostics(diag);
        if (diag.permission === 'granted' || diag.permission === 'default') {
          setPermission(diag.permission);
          onPermissionChanged?.(diag.permission);
        }
      }

      const currentPerm =
        typeof Notification !== 'undefined' ? Notification.permission : permission;
      const res =
        currentPerm === 'granted'
          ? await syncUserFcmTokenWithStatus(user, { forceSync: true })
          : await enablePushNotificationsWithStatus(user);
      setPermission(res.permission);
      setPushDiagnostic(res);
      if (res.diagnostics) {
        setDiagnostics(res.diagnostics);
      }
      onPermissionChanged?.(res.permission);
      if (res.permission === 'granted' && res.tokenSaved) {
        setStatusMessage({
          tone: 'success',
          text: isHi
            ? `नोटिफ़िकेशन चालू हैं और डिवाइस सेव हो गया है${res.firestorePath ? ` (${res.firestorePath})` : ''}।`
            : `Notifications are enabled and saved${res.firestorePath ? ` (${res.firestorePath})` : ''}.`,
        });
      } else if (res.errorHi || res.errorEn) {
        setStatusMessage({
          tone:
            res.permission === 'denied' || res.reason === 'firestore_write_failed'
              ? 'error'
              : 'info',
          text: isHi ? res.errorHi || res.errorEn || '' : res.errorEn || res.errorHi || '',
        });
      }
    } finally {
      setEnabling(false);
    }
  };

  const handleRetryStandaloneCheck = async () => {
    setCheckingDiagnostics(true);
    try {
      const diag = await inspectPushDiagnostics({ registerIfStandalone: true });
      setDiagnostics(diag);
      setPermission(diag.permission);
      onPermissionChanged?.(diag.permission);
      if (diag.permission === 'granted' && user) {
        await handleEnableBrowserAlerts();
      }
    } finally {
      setCheckingDiagnostics(false);
    }
  };

  const chromeUrl = getOpenInChromeUrl();
  const isStandalonePushBlockedOrUnsupported =
    isStandalone &&
    (permission === 'denied' ||
      permission === 'unsupported' ||
      pushDiagnostic?.reason === 'not_supported' ||
      pushDiagnostic?.reason === 'sw_unavailable');

  const handleToggleItem = (item: OrderNotification) => {
    if (!item.read) {
      onMarkRead(item.id);
    }
    setExpandedId((prev) => (prev === item.id ? null : item.id));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                  {isHi ? 'नोटिफ़िकेशन' : 'Notifications'}
                </h2>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-700 text-white text-[11px] font-bold tabular-nums">
                    {unreadCount} {isHi ? 'नए' : 'New'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {isHi
                  ? 'नए ऑर्डर की सूचनाएं — विवरण देखने के लिए किसी भी सूचना पर टैप करें'
                  : 'New order alerts — tap any notification to view details and mark as read'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isHi ? 'बंद करें' : 'Close'}
            className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Strip: Push Notification Control + Status + Mark All Read */}
        <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {permission === 'default' ? (
              <button
                type="button"
                disabled={enabling}
                onClick={handleEnableBrowserAlerts}
                className="min-h-[36px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {enabling
                    ? isHi
                      ? 'चालू हो रहा है...'
                      : 'Enabling...'
                    : isHi
                    ? 'पॉप-अप नोटिफ़िकेशन चालू करें'
                    : 'Enable Notifications'}
                </span>
              </button>
            ) : permission === 'granted' ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{isHi ? 'नोटिफ़िकेशन चालू हैं' : 'Notifications enabled'}</span>
                </span>
                {user && (
                  <button
                    type="button"
                    disabled={enabling}
                    onClick={handleEnableBrowserAlerts}
                    className="min-h-[32px] px-2.5 rounded-lg bg-white border border-slate-300 hover:border-emerald-700 disabled:opacity-60 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 shrink-0 ${enabling ? 'animate-spin' : ''}`} />
                    <span>{isHi ? 'दोबारा सिंक करें' : 'Sync Device'}</span>
                  </button>
                )}
              </div>
            ) : permission === 'denied' ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-900">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  {isHi
                    ? 'ब्राउज़र में नोटिफ़िकेशन ब्लॉक हैं — साइट सेटिंग्स से Allow करें'
                    : 'Notifications blocked — allow in browser site settings'}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <AlertCircle className="w-4 h-4 text-slate-500 shrink-0" />
                <span>
                  {isStandalone
                    ? isHi
                      ? 'Standalone ऐप में Push उपलब्ध नहीं या जांच अधूरी है — दोबारा जांचें या Chrome में खोलें'
                      : 'Push unavailable in standalone mode — retry or open in Chrome'
                    : isHi
                    ? 'यह ब्राउज़र Push Notification सपोर्ट नहीं करता'
                    : 'Push notifications are not supported in this browser'}
                </span>
              </span>
            )}

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="min-h-[36px] px-3 rounded-lg bg-white border border-slate-300 hover:border-emerald-700 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>{isHi ? 'सभी पढ़ा हुआ मार्क करें' : 'Mark all as read'}</span>
              </button>
            )}
          </div>

          {/* Standalone Mode Diagnostics (isStandalone, swReady, permission) + Retry / Open in Chrome */}
          {isStandalone && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80 text-[11px]">
              <div className="font-mono text-slate-600 break-all">
                isStandalone: <span className="font-bold text-slate-900">true</span> | swReady:{' '}
                <span
                  className={`font-bold ${
                    diagnostics?.swReady ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {checkingDiagnostics ? 'checking...' : diagnostics?.swReady ? 'true' : 'false'}
                </span>{' '}
                | permission:{' '}
                <span className="font-bold text-slate-900">
                  {diagnostics?.permission || permission}
                </span>
                {diagnostics?.swScriptUrl ? (
                  <>
                    {' '}
                    | sw:{' '}
                    <span className="text-slate-700">
                      {diagnostics.swScriptUrl.split('/').pop()}
                    </span>
                  </>
                ) : null}
              </div>

              {isStandalonePushBlockedOrUnsupported && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={checkingDiagnostics || enabling}
                    onClick={handleRetryStandaloneCheck}
                    className="min-h-[30px] px-2.5 rounded-lg bg-white border border-slate-300 hover:border-emerald-700 disabled:opacity-60 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3 h-3 shrink-0 ${
                        checkingDiagnostics || enabling ? 'animate-spin' : ''
                      }`}
                    />
                    <span>{isHi ? 'दोबारा जांचें / Retry' : 'Retry Check'}</span>
                  </button>
                  <a
                    href={chromeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[30px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span>{isHi ? 'Chrome में खोलें' : 'Open in Chrome'}</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className={`px-3 py-2 rounded-lg text-xs font-medium border space-y-1 ${
                statusMessage.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : statusMessage.tone === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="break-words">{statusMessage.text}</div>
              {pushDiagnostic &&
                !pushDiagnostic.tokenSaved &&
                (pushDiagnostic.errorCode || pushDiagnostic.firestorePath) && (
                  <div className="pt-1 border-t border-current/15 font-mono text-[11px] leading-snug break-all opacity-90">
                    <div>
                      code: {pushDiagnostic.errorCode || 'unknown'} | path:{' '}
                      {pushDiagnostic.firestorePath || 'fcmTokens'}
                    </div>
                    {pushDiagnostic.errorMessage && (
                      <div>message: {pushDiagnostic.errorMessage}</div>
                    )}
                    <div>
                      userId: {pushDiagnostic.userId || user?.id || 'none'} | authUid:{' '}
                      {pushDiagnostic.authUid || 'none (custom-session)'}
                    </div>
                  </div>
                )}
            </div>
          )}
        </div>

        {/* Notifications List */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5 bg-slate-50/50">
          {notifications.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2 bg-white rounded-xl border border-slate-200">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
                <Bell className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-slate-800">
                {isHi ? 'अभी कोई ऑर्डर नोटिफ़िकेशन नहीं है' : 'No order notifications yet'}
              </p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {isHi
                  ? 'जैसे ही कोई नया ऑर्डर बनेगा या प्राप्त होगा, उसकी सूचना तुरंत यहाँ दिखाई देगी।'
                  : 'As soon as a new order is placed or received, its alert will appear here immediately.'}
              </p>
            </div>
          ) : (
            notifications.map((item) => {
              const isExpanded = expandedId === item.id;
              const matchedOrder = orders.find((o) => o.id === item.orderId);

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border transition-colors overflow-hidden ${
                    item.read
                      ? 'bg-white border-slate-200'
                      : 'bg-emerald-50/70 border-emerald-300 shadow-xs'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleItem(item)}
                    className="w-full p-3.5 text-left flex items-start gap-3 cursor-pointer hover:bg-slate-50/70 transition-colors"
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        item.read
                          ? 'bg-slate-100 text-slate-500'
                          : 'bg-emerald-700 text-white'
                      }`}
                    >
                      <Package className="w-4 h-4" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-bold text-slate-900">
                          {isHi ? 'ऑर्डर ID:' : 'Order ID:'}{' '}
                          <span className="font-mono text-emerald-800">{item.receiptNo}</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            item.read
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-amber-100 text-amber-900 border border-amber-300'
                          }`}
                        >
                          {item.read
                            ? isHi
                              ? 'पढ़ा गया'
                              : 'Read'
                            : isHi
                            ? 'न पढ़ा (नया)'
                            : 'Unread'}
                        </span>
                      </div>

                      <p className="text-xs text-slate-700 leading-relaxed">
                        {isHi ? item.messageHi : item.messageEn}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>{formatNotificationTime(item.createdAt, isHi)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                          <span>
                            {isExpanded
                              ? isHi
                                ? 'विवरण छुपाएं'
                                : 'Hide details'
                              : isHi
                              ? 'विवरण देखें'
                              : 'View details'}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </span>
                      </div>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-200/80 bg-white space-y-2.5 text-xs">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                          <div className="text-[10px] text-slate-500">
                            {isHi ? 'ऑर्डर ID' : 'Order ID'}
                          </div>
                          <div className="font-mono font-bold text-slate-900 break-all">
                            {item.receiptNo}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                          <div className="text-[10px] text-slate-500">
                            {isHi ? 'दुकान' : 'Shop'}
                          </div>
                          <div className="font-semibold text-slate-900 truncate">
                            {item.shopName}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                          <div className="text-[10px] text-slate-500">
                            {isHi ? 'ग्राहक' : 'Customer'}
                          </div>
                          <div className="font-semibold text-slate-900 truncate">
                            {item.customerName}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                          <div className="text-[10px] text-slate-500">
                            {isHi ? 'कुल राशि' : 'Total Amount'}
                          </div>
                          <div className="font-bold text-emerald-800 tabular-nums">
                            ₹{item.totalAmount}
                          </div>
                        </div>
                      </div>

                      {matchedOrder && matchedOrder.items.length > 0 && (
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70 space-y-1">
                          <div className="text-[11px] font-bold text-slate-700">
                            {isHi ? 'ऑर्डर किए गए सामान:' : 'Ordered Items:'}
                          </div>
                          {matchedOrder.items.map((prod, idx) => (
                            <div
                              key={`${item.id}_prod_${idx}`}
                              className="flex items-center justify-between gap-2 text-xs text-slate-700"
                            >
                              <span className="truncate">
                                {prod.name} × {prod.qty}
                              </span>
                              <span className="font-semibold tabular-nums shrink-0">
                                ₹{prod.price * prod.qty}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {onOpenOrderDetails && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => onOpenOrderDetails(item.orderId)}
                            className="min-h-[36px] px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            <span>{isHi ? 'ऑर्डर सेक्शन खोलें' : 'Open Orders Section'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
