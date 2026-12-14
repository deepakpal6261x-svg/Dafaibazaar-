import React, { useState } from 'react';
import {
  Briefcase,
  Download,
  Globe,
  LogIn,
  Shield,
  ShoppingBag,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { APK_DOWNLOAD_LINK } from '../data/constants';
import { getLanguageMeta, INDIAN_LANGUAGES, isIndicLanguage, t } from '../utils/i18n';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';
import { useIsNativeOrStandaloneApp } from '../utils/platform';
import type { Language } from '../types';

interface WelcomeGateProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  isSpeaking: boolean;
  onSpeakWelcome: () => void;
  onStopSpeaking: () => void;
  onClickExistingAccount: () => void;
  onClickCustomerAccount: () => void;
  onClickEmployeeAccount: () => void;
  onOpenAdmin: () => void;
}

export const WelcomeGate: React.FC<WelcomeGateProps> = ({
  lang,
  onChangeLang,
  isSpeaking,
  onSpeakWelcome,
  onStopSpeaking,
  onClickExistingAccount,
  onClickCustomerAccount,
  onClickEmployeeAccount,
  onOpenAdmin,
}) => {
  const isHi = isIndicLanguage(lang);
  const isBho = lang === 'bho';
  const currentLangMeta = getLanguageMeta(lang);
  const isNativeApp = useIsNativeOrStandaloneApp();
  const [showLangModal, setShowLangModal] = useState(false);

  useBackHandler(showLangModal, () => setShowLangModal(false), BACK_PRIORITY.MODAL + 3);

  return (
    <div
      dir={currentLangMeta.dir || 'ltr'}
      className="min-h-screen flex flex-col bg-slate-50 text-slate-900"
    >
      {/* Clean Opening Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 min-h-[56px] py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-lg sm:text-xl font-bold tracking-tight text-emerald-800 whitespace-nowrap">
            {t(lang, 'brandShort')}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isNativeApp && (
              <a
                href={APK_DOWNLOAD_LINK}
                download="dafaibazaar-release.apk"
                className="min-h-[40px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>{isHi ? 'ऐप डाउनलोड करें' : 'Download App'}</span>
              </a>
            )}

            {!isNativeApp && (
              <button
                type="button"
                onClick={isSpeaking ? onStopSpeaking : onSpeakWelcome}
                className={`min-h-[40px] px-3 rounded-lg border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  isSpeaking
                    ? 'bg-emerald-800 text-white border-emerald-800'
                    : 'bg-white hover:bg-emerald-50 text-emerald-800 border-emerald-700'
                }`}
              >
                {isSpeaking ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                <span>{isSpeaking ? t(lang, 'stopSpeaking') : t(lang, 'listen')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowLangModal(true)}
              className="min-h-[40px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span>
                {t(lang, 'languageLabel')}: {currentLangMeta.nativeName}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Opening Screen: Strictly ONLY the 3 Primary Options in Exact Requested Order */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="w-full max-w-xl rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 flex flex-col gap-6 shadow-xs">
          <div className="space-y-2 text-center sm:text-left">
            <p className="text-xs sm:text-sm font-semibold text-emerald-800">
              {t(lang, 'brandShort')}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">
              {t(lang, 'tagline')}
            </h1>
            <p className="text-sm text-slate-600">
              {isBho
                ? 'आगे बढ़े खातिर नीचे दिहल विकल्प चुनीं।'
                : isHi
                ? 'आगे बढ़ने के लिए नीचे दिया गया विकल्प चुनें।'
                : 'Choose an option below to continue.'}
            </p>
          </div>

          {/* Exact Ordered 3 Primary Options:
              1. ग्राहक का अकाउंट बनाएं
              2. कर्मचारी का अकाउंट बनाएं
              3. पहले से अकाउंट है */}
          <div className="grid grid-cols-1 gap-3.5">
            {/* 1. ग्राहक का अकाउंट बनाएं */}
            <button
              type="button"
              onClick={onClickCustomerAccount}
              className="w-full min-h-[76px] px-5 py-4 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white text-left flex items-center gap-4 transition-colors cursor-pointer shadow-xs"
            >
              <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-lg sm:text-xl font-bold leading-snug">
                  {isBho
                    ? 'ग्राहक जोड़ें'
                    : isHi
                    ? 'ग्राहक जोड़ें'
                    : 'Add Customer'}
                </div>
                <div className="text-xs sm:text-sm text-emerald-100 mt-0.5">
                  {isBho
                    ? '₹0 मुफ्त — गाँव आ शहर के दुकान से खरीदारी व सेवा बुकिंग'
                    : isHi
                    ? '₹0 मुफ्त — स्थानीय दुकानों से खरीदारी व सेवा बुकिंग'
                    : '₹0 Free — Shop from local stores & book services'}
                </div>
              </div>
            </button>

            {/* 2. कर्मचारी का अकाउंट बनाएं */}
            <button
              type="button"
              onClick={onClickEmployeeAccount}
              className="w-full min-h-[76px] px-5 py-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-left flex items-center gap-4 transition-colors cursor-pointer"
            >
              <div className="w-12 h-12 rounded-xl bg-white/12 flex items-center justify-center shrink-0">
                <Briefcase className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-lg sm:text-xl font-bold leading-snug">
                  {isBho
                    ? 'दुकान जोड़ें'
                    : isHi
                    ? 'दुकान जोड़ें'
                    : 'Add Shop'}
                </div>
                <div className="text-xs sm:text-sm text-slate-300 mt-0.5">
                  {isBho
                    ? 'दुकानदार, सेवा, राइडर व डिलीवरी (सब श्रेणियाँ उपलब्ध · 0% कमीशन)'
                    : isHi
                    ? 'दुकानदार, सेवा, राइडर व डिलीवरी (सभी श्रेणियाँ उपलब्ध · 0% कमीशन)'
                    : 'Shopkeeper, Service, Rider & Delivery (all categories · 0% commission)'}
                </div>
              </div>
            </button>

            {/* 3. पहले से अकाउंट है */}
            <button
              type="button"
              onClick={onClickExistingAccount}
              className="w-full min-h-[76px] px-5 py-4 rounded-2xl bg-white hover:bg-emerald-50 text-slate-900 border-2 border-emerald-700 text-left flex items-center gap-4 transition-colors cursor-pointer"
            >
              <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
                <LogIn className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-lg sm:text-xl font-bold leading-snug text-slate-900">
                  {isBho
                    ? 'पहले से जुड़े हैं'
                    : isHi
                    ? 'पहले से जुड़े हैं'
                    : 'Already Joined'}
                </div>
                <div className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  {isBho
                    ? 'मोबाइल नंबर आ 4-अंक PIN से लॉगिन करीं (स्थायी सेशन)'
                    : isHi
                    ? 'मोबाइल नंबर और 4-अंक के PIN से लॉगिन करें (स्थायी सेशन)'
                    : 'Login with mobile number & 4-digit PIN (persistent session)'}
                </div>
              </div>
            </button>
          </div>
        </div>
      </main>

      {/* Quiet Footer with Master Admin access */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            <strong className="text-slate-800">{t(lang, 'brandShort')}</strong> — {t(lang, 'tagline')}
          </span>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex items-center gap-1.5 hover:text-slate-900 font-medium cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Master Admin</span>
          </button>
        </div>
      </footer>

      {/* Language Picker Modal */}
      {showLangModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">{t(lang, 'chooseLanguage')}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isHi
                    ? 'डिफ़ॉल्ट भाषा हिन्दी है — आप भोजपुरी सहित भारत की कोई भी भाषा चुन सकते हैं'
                    : 'Default is Hindi — switch anytime to Bhojpuri or any Indian language'}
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
    </div>
  );
};
