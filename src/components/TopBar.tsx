import React, { useState } from 'react';
import {
  Bell,
  Briefcase,
  Download,
  Globe,
  Home,
  LayoutDashboard,
  Package,
  Shield,
  Truck,
  X,
} from 'lucide-react';
import { APK_DOWNLOAD_LINK } from '../data/constants';
import type { Language, UserAccount } from '../types';
import { getLanguageMeta, INDIAN_LANGUAGES, isIndicLanguage, t } from '../utils/i18n';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';
import { useIsNativeOrStandaloneApp } from '../utils/platform';

export type ActiveTab = 'market' | 'services' | 'vehicles' | 'orders' | 'dashboard' | 'admin';

interface TopBarProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  user: UserAccount | null;
  cartCount: number;
  incomingOrderCount?: number;
  unreadNotificationCount?: number;
  notificationPermission?: NotificationPermission | 'unsupported';
  onOpenNotifications?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  lang,
  onChangeLang,
  activeTab,
  onSelectTab,
  user,
  cartCount,
  incomingOrderCount = 0,
  unreadNotificationCount = 0,
  notificationPermission,
  onOpenNotifications,
}) => {
  const isHi = isIndicLanguage(lang);
  const currentLangMeta = getLanguageMeta(lang);
  const isNativeApp = useIsNativeOrStandaloneApp();
  const hasNativeBridge =
    typeof window !== 'undefined' &&
    Boolean((window as { DafaiBazaarPush?: unknown }).DafaiBazaarPush);
  const showDownloadAppButton = !isNativeApp && !hasNativeBridge;
  const [showLangModal, setShowLangModal] = useState(false);

  useBackHandler(showLangModal, () => setShowLangModal(false), BACK_PRIORITY.MODAL + 3);

  const isEmployee = user?.role === 'employee';
  const isAdmin = user?.role === 'master_admin' || user?.role === 'sub_admin';

  const accountBase = t(lang, 'navAccount');
  const accountLabel = isAdmin
    ? t(lang, 'navAdmin')
    : isEmployee && incomingOrderCount > 0
    ? `${accountBase} (${incomingOrderCount})`
    : accountBase;

  const ordersBase = t(lang, 'navOrders');

  // Inside App Navigation: होम स्क्रीन | सेवा | वाहन | ऑर्डर | Account (STRICTLY ZERO Register button inside!)
  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    { id: 'market', label: t(lang, 'navMarket'), icon: <Home className="w-5 h-5" /> },
    { id: 'services', label: t(lang, 'navServices'), icon: <Briefcase className="w-5 h-5" /> },
    { id: 'vehicles', label: t(lang, 'navVehicles'), icon: <Truck className="w-5 h-5" /> },
    {
      id: 'orders',
      label: cartCount > 0 ? `${ordersBase} (${cartCount})` : ordersBase,
      icon: <Package className="w-5 h-5" />,
    },
    {
      id: isAdmin ? 'admin' : 'dashboard',
      label: accountLabel,
      icon: isAdmin ? <Shield className="w-5 h-5" /> : <LayoutDashboard className="w-5 h-5" />,
    },
  ];

  return (
    <>
      {/* Clean Inside App Header: Brand — होम स्क्रीन / सेवा / वाहन / ऑर्डर / Account — भाषा (NO Register button!) */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 transform-gpu">
        <div className="max-w-7xl mx-auto px-2 sm:px-6 h-full flex items-center justify-between gap-1.5 sm:gap-4">
          {/* Brand Wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('market')}
            className="text-sm sm:text-xl font-bold tracking-tight text-emerald-800 whitespace-nowrap shrink-0 h-9 sm:h-10 inline-flex items-center cursor-pointer focus-visible:ring-2 focus-visible:ring-emerald-700 rounded"
          >
            {t(lang, 'brandShort')}
          </button>

          {/* Desktop Navigation: होम स्क्रीन | सेवा | वाहन | ऑर्डर | Account */}
          <nav
            aria-label={isHi ? 'मुख्य नेविगेशन' : 'Main navigation'}
            className="hidden md:flex items-center gap-6 lg:gap-7 text-sm font-semibold text-slate-600"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-emerald-700 text-emerald-800 font-bold'
                      : 'border-transparent hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Notifications, Download App & Language Selector */}
          <div className="flex items-center gap-1 sm:gap-2 min-w-0 shrink">
            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                aria-label={isHi ? 'नोटिफ़िकेशन' : 'Notifications'}
                title={
                  notificationPermission === 'default'
                    ? isHi
                      ? 'नोटिफ़िकेशन चालू करें'
                      : 'Enable Notifications'
                    : isHi
                    ? 'नोटिफ़िकेशन'
                    : 'Notifications'
                }
                className="relative h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-white border border-slate-200 hover:border-emerald-600 text-slate-700 hover:text-emerald-800 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <Bell className="w-4 h-4 shrink-0" />
                {unreadNotificationCount > 0 ? (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-700 text-white text-[10px] font-bold leading-[18px] text-center tabular-nums">
                    {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
                  </span>
                ) : notificationPermission === 'default' ? (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white" />
                ) : null}
              </button>
            )}

            {showDownloadAppButton && (
              <a
                href={APK_DOWNLOAD_LINK}
                download="dafaibazaar-release.apk"
                className="h-8 sm:h-10 px-2 sm:px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1 sm:gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="truncate max-w-[118px] sm:max-w-none">
                  {isHi ? 'ऐप डाउनलोड करें' : 'Download App'}
                </span>
              </a>
            )}

            <button
              type="button"
              onClick={() => setShowLangModal(true)}
              className="h-8 sm:h-10 px-2 sm:px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] sm:text-sm font-semibold transition-colors whitespace-nowrap min-w-0 shrink inline-flex items-center gap-1 sm:gap-1.5 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">
                {t(lang, 'languageLabel')}: {currentLangMeta.nativeName}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar: होम स्क्रीन | सेवा | वाहन | ऑर्डर | Account */}
      <nav
        aria-label={isHi ? 'मोबाइल नेविगेशन' : 'Mobile navigation'}
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-2px_10px_rgba(15,23,42,0.06)] transform-gpu"
      >
        <div className="grid grid-cols-5 h-[60px] items-stretch">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer px-0.5 min-w-0 ${
                  active ? 'text-emerald-700 font-bold' : 'text-slate-500 font-medium'
                }`}
              >
                {item.icon}
                <span className="text-[11px] leading-tight whitespace-nowrap truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* All 15 Indian Languages Modal (Hindi Default + Bhojpuri) */}
      {showLangModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">{t(lang, 'chooseLanguage')}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isHi
                    ? 'खुलने पर डिफ़ॉल्ट भाषा हिन्दी है — आप भोजपुरी सहित भारत की किसी भी भाषा को चुन सकते हैं'
                    : 'Opens in Hindi by default — switch anytime to Bhojpuri or any Indian language'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLangModal(false)}
                aria-label={isHi ? 'बंद करें' : 'Close'}
                className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5 text-slate-600" />
              </button>
            </div>
            <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[70vh] overflow-y-auto">
              {INDIAN_LANGUAGES.map((opt) => {
                const selected = lang === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => {
                      onChangeLang(opt.code);
                      setShowLangModal(false);
                    }}
                    className={`min-h-[54px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-700/20'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-emerald-500'
                    }`}
                  >
                    <div className="text-sm font-bold leading-tight">{opt.nativeName}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">{opt.englishName}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
