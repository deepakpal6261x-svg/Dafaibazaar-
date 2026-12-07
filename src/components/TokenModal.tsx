import React, { useState } from 'react';
import { Check, Clock, Ticket, X } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { isIndicLanguage } from '../utils/i18n';
import type { Language, QueueToken, TokenQueueSummary, UserAccount } from '../types';

interface TokenModalProps {
  lang: Language;
  target: UserAccount;
  kind: 'salon' | 'csc';
  onClose: () => void;
  onTokenIssued: (token: QueueToken) => void;
}

const SALON_QUICK_SERVICES_HI = ['हेयर कटिंग', 'दाढ़ी / शेविंग', 'फेशियल / मसाज', 'दुल्हन / दूल्हा तैयारी'];
const CSC_QUICK_SERVICES_HI = ['PAN कार्ड / आधार सेवा', 'ऑनलाइन फॉर्म', 'आय / जाति / निवास प्रमाण पत्र', 'बैंकिंग / प्रिंटिंग'];

export const TokenModal: React.FC<TokenModalProps> = ({
  lang,
  target,
  kind,
  onClose,
  onTokenIssued,
}) => {
  const isHi = isIndicLanguage(lang);
  const [serviceNote, setServiceNote] = useState(
    kind === 'salon' ? SALON_QUICK_SERVICES_HI[0] : CSC_QUICK_SERVICES_HI[0]
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedToken, setIssuedToken] = useState<QueueToken | null>(null);
  const [queueInfo, setQueueInfo] = useState<TokenQueueSummary | undefined>(target.tokenQueue);

  const targetDisplayName =
    target.shopProfile?.shopName || target.serviceProfile?.serviceTitle || target.name;
  const quickChoices = kind === 'salon' ? SALON_QUICK_SERVICES_HI : CSC_QUICK_SERVICES_HI;

  const handleIssueToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: QueueToken; queueSummary?: TokenQueueSummary }>(
        '/api/tokens',
        {
          method: 'POST',
          body: {
            targetId: target.id,
            serviceNote: serviceNote.trim() || undefined,
          },
        }
      );
      setIssuedToken(res.token);
      if (res.queueSummary) setQueueInfo(res.queueSummary);
      onTokenIssued(res.token);
    } catch (err: any) {
      setError(err.message || (isHi ? 'टोकन जारी करने में समस्या आई' : 'Failed to issue token'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-2xl my-auto">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-center justify-center shrink-0">
              <Ticket className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {kind === 'salon'
                  ? isHi
                    ? 'सैलून / पार्लर टोकन लें'
                    : 'Get Salon / Parlour Token'
                  : isHi
                  ? 'CSC सेंटर टोकन लें'
                  : 'Get CSC Center Token'}
              </h3>
              <p className="text-xs text-slate-500 truncate">{targetDisplayName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isHi ? 'बंद करें' : 'Close'}
            className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5 text-slate-600" />
          </button>
        </div>

        {issuedToken ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-600 p-5 text-center space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                <Check className="w-4 h-4" />
                <span>{isHi ? 'आपका टोकन पक्का हो गया!' : 'Your Token is Confirmed!'}</span>
              </div>
              <div className="text-4xl sm:text-5xl font-black font-mono tabular-nums text-emerald-950">
                #{issuedToken.tokenNumber}
              </div>
              <div className="text-sm font-bold text-slate-900">{issuedToken.targetName}</div>
              {issuedToken.serviceNote && (
                <div className="text-xs font-medium text-slate-700">{issuedToken.serviceNote}</div>
              )}
              <div className="text-xs text-slate-600 pt-1">
                {isHi ? `तारीख: ${issuedToken.tokenDate}` : `Date: ${issuedToken.tokenDate}`} ·{' '}
                {isHi ? 'टोकन शुल्क ₹0 (मुफ़्त)' : 'Token Fee ₹0 (Free)'}
              </div>
            </div>
            <p className="text-xs text-slate-600 text-center">
              {isHi
                ? 'आप अपना टोकन कभी भी ऊपर "ऑर्डर" सेक्शन में देख सकते हैं। अपनी बारी आने पर यह टोकन नंबर दिखाएं।'
                : 'You can view your token anytime in the Orders section. Show this token number on your turn.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[46px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm cursor-pointer"
            >
              {isHi ? 'ठीक है' : 'Done'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleIssueToken} className="space-y-4">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-slate-500">
                  {isHi ? 'आज की टोकन स्थिति' : "Today's Token Queue"}
                </div>
                <div className="text-sm font-bold text-slate-900 mt-0.5 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-emerald-700" />
                  <span>
                    {queueInfo && queueInfo.totalToday > 0
                      ? isHi
                        ? `चालू टोकन: #${queueInfo.currentTokenNumber || 1} · प्रतीक्षा: ${queueInfo.waitingCount}`
                        : `Current: #${queueInfo.currentTokenNumber || 1} · Waiting: ${queueInfo.waitingCount}`
                      : isHi
                      ? 'अभी कतार खाली है — आपका टोकन #1 होगा'
                      : 'Queue is open — Your token will be #1'}
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] text-slate-500">{isHi ? 'अगला टोकन' : 'Next'}</div>
                <div className="text-xl font-black font-mono tabular-nums text-emerald-800">
                  #{(queueInfo?.totalToday || 0) + 1}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-800">
                {isHi ? 'किस काम के लिए टोकन चाहिए?' : 'Select service for token'}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {quickChoices.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setServiceNote(item)}
                    className={`min-h-[36px] px-3 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                      serviceNote === item
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-600'
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={serviceNote}
                onChange={(e) => setServiceNote(e.target.value)}
                placeholder={isHi ? 'या अपना काम लिखें...' : 'Or type your service...'}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-sm cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <Ticket className="w-4 h-4" />
              <span>
                {loading
                  ? isHi
                    ? 'टोकन जारी हो रहा है...'
                    : 'Issuing Token...'
                  : isHi
                  ? 'मुफ़्त टोकन प्राप्त करें (₹0)'
                  : 'Get Free Token (₹0)'}
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
