import React, { useRef, useState } from 'react';
import {
  Crosshair,
  Heart,
  MapPin,
  Mic,
  MicOff,
  Search,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { INDIA_STATES_DISTRICTS } from '../data/constants';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { DEFAULT_INDIA_CENTER, DISTRICT_COORDS, type GeoPoint } from '../utils/geo';
import { FreeOsmMap } from './FreeOsmMap';
import { isIndicLanguage, t } from '../utils/i18n';
import { BACK_PRIORITY, useBackHandler } from '../utils/backNavigation';
import { useIsNativeOrStandaloneApp } from '../utils/platform';
import type { Language } from '../types';

interface ActionToolbarProps {
  lang: Language;
  searchQuery: string;
  onChangeSearch: (q: string) => void;
  onSubmitSearch: (q: string) => void;
  selectedDistrict: string;
  onChangeDistrict: (d: string) => void;
  userPoint: GeoPoint;
  onChangeUserPoint: (pt: GeoPoint) => void;
  selectedPincode: string;
  onChangePincode: (pin: string) => void;
  isListening: boolean;
  interimTranscript?: string;
  isSpeaking: boolean;
  voiceError: string | null;
  onClearVoiceError: () => void;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onSpeakSummary: () => void;
  onStopSpeaking: () => void;
  favoritesCount: number;
  onOpenFavorites: () => void;
}

export const ActionToolbar: React.FC<ActionToolbarProps> = ({
  lang,
  searchQuery,
  onChangeSearch,
  onSubmitSearch,
  selectedDistrict,
  onChangeDistrict,
  userPoint,
  onChangeUserPoint,
  selectedPincode,
  onChangePincode,
  isListening,
  interimTranscript = '',
  isSpeaking,
  voiceError,
  onClearVoiceError,
  onStartVoice,
  onStopVoice,
  onSpeakSummary,
  onStopSpeaking,
  favoritesCount,
  onOpenFavorites,
}) => {
  const isHi = isIndicLanguage(lang);
  const isOnline = useOnlineStatus();
  const isNativeApp = useIsNativeOrStandaloneApp();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [selectedState, setSelectedState] = useState(Object.keys(INDIA_STATES_DISTRICTS)[0]);
  const [customVillage, setCustomVillage] = useState('');
  const [pincodeDraft, setPincodeDraft] = useState(selectedPincode);
  const [gpsStatus, setGpsStatus] = useState('');

  useBackHandler(showLocationModal, () => setShowLocationModal(false), BACK_PRIORITY.MODAL);

  const handleUseBrowserGPS = () => {
    if (!navigator.geolocation) {
      setGpsStatus(
        isHi
          ? 'GPS उपलब्ध नहीं है — नीचे OpenStreetMap पर टैप करें या जिला/पिनकोड लिखें।'
          : 'GPS unavailable — tap the free OpenStreetMap or enter district/pincode below.'
      );
      return;
    }
    setGpsStatus(isHi ? 'फ़ोन से मुफ्त GPS लोकेशन ली जा रही है...' : 'Fetching free phone GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pt = {
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        };
        onChangeUserPoint(pt);
        setGpsStatus(
          isHi
            ? `GPS सेट: ${pt.lat}, ${pt.lng} (Haversine दूरी सक्रिय)`
            : `GPS set: ${pt.lat}, ${pt.lng} (Haversine distance active)`
        );
      },
      () => {
        setGpsStatus(
          isHi
            ? 'GPS अनुमति नहीं मिली — नीचे OpenStreetMap पर पिन चुनें या पिनकोड/गाँव लिखें (₹0 मुफ्त)।'
            : 'GPS declined — pick a pin on OpenStreetMap or enter village/pincode freely.'
        );
      }
    );
  };

  const handleSelectDistrict = (dist: string) => {
    onChangeDistrict(dist);
    if (dist && DISTRICT_COORDS[dist]) {
      onChangeUserPoint(DISTRICT_COORDS[dist]);
    } else if (!dist) {
      onChangeUserPoint(DEFAULT_INDIA_CENTER);
    }
  };

  return (
    <section className="bg-slate-50 border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 space-y-2.5">
        {/* Clean Focused Search Bar + Voice Mic + Fast 1-2s Speaker + Free Location */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitSearch(searchQuery);
          }}
          className="flex flex-col sm:flex-row items-stretch gap-2"
        >
          <div className="relative flex-1 flex items-center">
            <Search className="w-5 h-5 text-slate-400 absolute left-3.5 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                if (isListening) onStopVoice();
                if (voiceError) onClearVoiceError();
                onChangeSearch(e.target.value);
              }}
              placeholder={t(lang, 'searchPlaceholder')}
              className="w-full min-h-[48px] pl-11 pr-10 py-2.5 rounded-xl bg-white border border-slate-300 focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20 text-base text-slate-900 placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onChangeSearch('')}
                aria-label={isHi ? 'साफ करें' : 'Clear'}
                className="absolute right-2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={isListening ? onStopVoice : onStartVoice}
              className={`min-h-[48px] px-3.5 py-2.5 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap flex-1 sm:flex-none ${
                isListening
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-orange-600 hover:bg-orange-700 text-white'
              }`}
            >
              {isListening ? <MicOff className="w-4 h-4 shrink-0" /> : <Mic className="w-4 h-4 shrink-0" />}
              <span>{isListening ? t(lang, 'stopListening') : t(lang, 'voiceSearch')}</span>
            </button>

            {!isNativeApp && (
              <button
                type="button"
                onClick={isSpeaking ? onStopSpeaking : onSpeakSummary}
                className={`min-h-[48px] px-3.5 py-2.5 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap flex-1 sm:flex-none ${
                  isSpeaking
                    ? 'bg-emerald-800 text-white border-emerald-800'
                    : 'bg-white hover:bg-emerald-50 text-emerald-800 border-emerald-700'
                }`}
              >
                {isSpeaking ? <VolumeX className="w-4 h-4 shrink-0" /> : <Volume2 className="w-4 h-4 shrink-0" />}
                <span>{isSpeaking ? t(lang, 'stopSpeaking') : t(lang, 'listen')}</span>
              </button>
            )}

            <button
              type="submit"
              className="min-h-[48px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm cursor-pointer whitespace-nowrap"
            >
              {t(lang, 'searchBtn')}
            </button>
          </div>
        </form>

        {/* Quiet Location + Favorites / Like List Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPincodeDraft(selectedPincode);
                setShowLocationModal(true);
              }}
              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-emerald-600 text-slate-700 font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="truncate max-w-[200px]">
                {selectedDistrict || t(lang, 'allIndia')}
                {selectedPincode ? ` · ${selectedPincode}` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenFavorites}
              className={`min-h-[36px] px-3 py-1 rounded-lg border font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                favoritesCount > 0
                  ? 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-rose-400 hover:text-rose-700'
              }`}
            >
              <Heart
                className={`w-3.5 h-3.5 shrink-0 ${
                  favoritesCount > 0 ? 'text-rose-600 fill-rose-600' : 'text-rose-600'
                }`}
              />
              <span>
                {isHi ? 'पसंद / लाइक लिस्ट' : 'Favorites / Like List'}
                {favoritesCount > 0 ? ` (${favoritesCount})` : ''}
              </span>
            </button>
          </div>

          <span className="text-slate-500 hidden sm:inline">
            {isHi ? 'दुकान, सामान या सेवा खोजें' : 'Search shops, items or services'}
          </span>
        </div>

        {isListening && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-orange-50 border border-orange-200 text-sm text-orange-900">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse shrink-0" />
              <span className="font-semibold">
                {interimTranscript
                  ? isHi
                    ? `सुना गया: "${interimTranscript}"`
                    : `Heard: "${interimTranscript}"`
                  : isHi
                  ? 'सुन रहा है... अब साफ़ बोलें (हिंदी या अंग्रेजी में)'
                  : 'Listening... Speak clearly now'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onStopVoice();
                  searchInputRef.current?.focus();
                }}
                className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer"
              >
                {isHi ? 'टाइप करें' : 'Type'}
              </button>
              <button
                type="button"
                onClick={onStopVoice}
                className="px-2.5 py-1 rounded-lg bg-white border border-orange-300 hover:bg-orange-100 text-xs font-bold text-orange-900 cursor-pointer"
              >
                {t(lang, 'stopListening')}
              </button>
            </div>
          </div>
        )}

        {voiceError && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-sm text-amber-950"
          >
            <span className="leading-snug">{voiceError}</span>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onClearVoiceError();
                  searchInputRef.current?.focus();
                  searchInputRef.current?.select();
                }}
                className="min-h-[36px] px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                {isHi ? 'टाइप करें' : 'Type Instead'}
              </button>
              <button
                type="button"
                onClick={onStartVoice}
                className="min-h-[36px] px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Mic className="w-3.5 h-3.5 shrink-0" />
                <span>{isHi ? 'दोबारा कोशिश करें' : 'Try Again'}</span>
              </button>
              <button
                type="button"
                onClick={onClearVoiceError}
                className="min-h-[36px] px-2 text-amber-800 hover:text-amber-950 text-xs font-semibold cursor-pointer"
              >
                {isHi ? 'बंद करें' : 'Dismiss'}
              </button>
            </div>
          </div>
        )}

        {!isOnline && (
          <div className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-100 border border-amber-300 text-sm font-medium text-amber-950">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              {isHi
                ? 'ऑफ़लाइन मोड — इंटरनेट न होने पर भी टाइप और बटन से कैश डेटा देखें।'
                : 'Offline Mode — Browse cached pages with typing and buttons.'}
            </span>
          </div>
        )}
      </div>

      {/* Free OpenStreetMap + GPS + Pincode + State/District Location Modal */}
      {showLocationModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4 shadow-xl my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {isHi
                    ? 'मुफ्त लोकेशन, GPS, पिनकोड और OpenStreetMap चुनें'
                    : 'Free Location, GPS, Pincode & OpenStreetMap'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isHi
                    ? '100% मुफ्त (₹0) · मैप पर टैप करके या GPS से सटीक दूरी (Haversine किमी) देखें'
                    : '100% Free (₹0) · Tap map or use GPS for live Haversine km distance'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLocationModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleUseBrowserGPS}
                  className="min-h-[42px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Crosshair className="w-4 h-4" />
                  <span>{isHi ? 'मेरी मुफ्त GPS लोकेशन लें' : 'Use My Free Phone GPS'}</span>
                </button>
                <span className="text-xs font-mono tabular-nums text-slate-600">
                  {userPoint.lat.toFixed(4)}, {userPoint.lng.toFixed(4)}
                </span>
              </div>

              <FreeOsmMap
                center={userPoint}
                selectedPoint={userPoint}
                onPickPoint={(pt) => {
                  onChangeUserPoint(pt);
                  setGpsStatus(
                    isHi ? `मैप पिन सेट: ${pt.lat}, ${pt.lng}` : `Map pin set: ${pt.lat}, ${pt.lng}`
                  );
                }}
                heightClass="h-48 sm:h-56"
              />
              {gpsStatus && <p className="text-xs text-emerald-800 font-medium">{gpsStatus}</p>}
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isHi ? 'राज्य (State)' : 'State'}
                  </label>
                  <select
                    value={selectedState}
                    onChange={(e) => setSelectedState(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                  >
                    {Object.keys(INDIA_STATES_DISTRICTS).map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isHi ? 'पिनकोड (6 अंक Pincode)' : '6-Digit Pincode'}
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={6}
                    value={pincodeDraft}
                    onChange={(e) => setPincodeDraft(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder={isHi ? '6 अंकों का पिनकोड' : '6-digit pincode'}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isHi ? 'जिला चुनें (District)' : 'Choose District'}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-36 overflow-y-auto p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectDistrict('');
                      onChangePincode(pincodeDraft);
                      setShowLocationModal(false);
                    }}
                    className={`min-h-[38px] px-3 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
                      selectedDistrict === ''
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white border-slate-200 hover:border-emerald-600'
                    }`}
                  >
                    {isHi ? 'सभी जिले' : 'All Districts'}
                  </button>
                  {(INDIA_STATES_DISTRICTS[selectedState] || []).map((dist) => (
                    <button
                      key={dist}
                      type="button"
                      onClick={() => {
                        handleSelectDistrict(dist);
                        onChangePincode(pincodeDraft);
                        setShowLocationModal(false);
                      }}
                      className={`min-h-[38px] px-3 py-1 rounded-lg border text-xs font-medium cursor-pointer truncate ${
                        selectedDistrict === dist
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white border-slate-200 hover:border-emerald-600'
                      }`}
                    >
                      {dist}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isHi ? 'या अपना गाँव / कस्बा / शहर लिखें' : 'Or type Village / Town / City'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customVillage}
                    onChange={(e) => setCustomVillage(e.target.value)}
                    placeholder={isHi ? 'अपना गाँव, कस्बा या शहर लिखें...' : 'Enter your village, town, or city...'}
                    className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (customVillage.trim()) handleSelectDistrict(customVillage.trim());
                      onChangePincode(pincodeDraft);
                      setShowLocationModal(false);
                    }}
                    className="min-h-[44px] px-5 rounded-xl bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                  >
                    {isHi ? 'सेव करें' : 'Apply'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
