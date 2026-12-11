import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  Database,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Landmark,
  Lock,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { EMPLOYEE_ROLES } from '../data/constants';
import { apiRequest, setInMemoryToken } from '../utils/api';
import type {
  AuditLogEntry,
  BankUpiDetails,
  CategoryRequest,
  Complaint,
  EmployeeCategory,
  Language,
  MasterAdminFinanceSummary,
  Order,
  PaymentLedgerEntry,
  Product,
  ServiceBooking,
  ShopCategory,
  SubscriptionConfig,
  SubscriptionMode,
  UserAccount,
} from '../types';

interface AdminOverviewData {
  users: UserAccount[];
  categories: ShopCategory[];
  categoryRequests: CategoryRequest[];
  products: Product[];
  orders: Order[];
  bookings: ServiceBooking[];
  ledger: PaymentLedgerEntry[];
  complaints: Complaint[];
  subscriptionConfig: SubscriptionConfig;
  auditLogs: AuditLogEntry[];
  masterAdminBank?: BankUpiDetails | null;
  masterAdminFinance?: MasterAdminFinanceSummary | null;
  analytics: {
    daily: { orderCount: number; orderVolume: number; bookingCount: number; commissionEarned: number };
    monthly: { orderCount: number; orderVolume: number; bookingCount: number; commissionEarned: number };
    yearly: { orderCount: number; orderVolume: number; bookingCount: number; commissionEarned: number };
    pendingCodSettlements: number;
    pendingCodAmount: number;
  };
}

interface MasterAdminPanelProps {
  lang: Language;
  user: UserAccount | null;
  onAdminAuthenticated: (adminUser: UserAccount) => void;
  onLogout: () => void;
  onGlobalRefresh: () => void;
  onBack?: () => void;
}

export const MasterAdminPanel: React.FC<MasterAdminPanelProps> = ({
  lang,
  user,
  onAdminAuthenticated,
  onLogout,
  onGlobalRefresh,
  onBack,
}) => {
  const isHi = lang !== 'en';
  const isAdmin = user?.role === 'master_admin' || user?.role === 'sub_admin';

  // Login state
  const [loginMode, setLoginMode] = useState<'master' | 'sub'>('master');
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [subMobile, setSubMobile] = useState('');
  const [subPin, setSubPin] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Admin workspace state
  const [adminTab, setAdminTab] = useState<
    'overview' | 'my_bank' | 'users' | 'subscription' | 'categories' | 'orders' | 'audit'
  >('overview');
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Master Admin's own Bank Account + UPI + QR state
  const [isEditingBank, setIsEditingBank] = useState(false);
  const [showFullAccNo, setShowFullAccNo] = useState(false);
  const [bankHolder, setBankHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccNo, setBankAccNo] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankBranch, setBankBranch] = useState('');
  const [bankNotes, setBankNotes] = useState('');
  const [bankUpiId, setBankUpiId] = useState('');
  const [bankQrImage, setBankQrImage] = useState('');
  const [savingBank, setSavingBank] = useState(false);
  const [bankError, setBankError] = useState<string | null>(null);

  // Master Admin Direct Payment Received entry form
  const [recPayerName, setRecPayerName] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recMethod, setRecMethod] = useState('UPI');
  const [recRefNo, setRecRefNo] = useState('');
  const [recNote, setRecNote] = useState('');
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);

  // PIN Reset inline state
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [newPinValue, setNewPinValue] = useState('');

  // Subscription editor state
  const [subMode, setSubMode] = useState<SubscriptionMode>('ON');
  const [defaultFee, setDefaultFee] = useState('100');
  const [catFees, setCatFees] = useState<Partial<Record<EmployeeCategory, number>>>({});

  // Add category form
  const [newCatHi, setNewCatHi] = useState('');
  const [newCatEn, setNewCatEn] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');

  // Create Sub-Admin form
  const [subAdminName, setSubAdminName] = useState('');
  const [subAdminMobile, setSubAdminMobile] = useState('');
  const [subAdminPin, setSubAdminPin] = useState('');

  const syncBankForm = (bank?: BankUpiDetails | null) => {
    setBankHolder(bank?.accountHolder || '');
    setBankName(bank?.bankName || '');
    setBankAccNo(bank?.accountNumber || '');
    setBankIfsc(bank?.ifsc || '');
    setBankBranch(bank?.branchName || '');
    setBankNotes(bank?.notes || '');
    setBankUpiId(bank?.upiId || '');
    setBankQrImage(bank?.qrImage || '');
  };

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AdminOverviewData>('/api/admin/overview');
      setData(res);
      setSubMode(res.subscriptionConfig.mode);
      setDefaultFee(String(res.subscriptionConfig.defaultMonthlyFee));
      setCatFees(res.subscriptionConfig.categoryFees || {});
      syncBankForm(res.masterAdminBank);
      if (!res.masterAdminBank?.accountNumber && !res.masterAdminBank?.upiId) {
        setIsEditingBank(true);
      }
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      loadOverview();
    }
  }, [isAdmin, loadOverview]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await apiRequest<{ user: UserAccount; token?: string }>('/api/admin/login', {
        method: 'POST',
        body:
          loginMode === 'master'
            ? { passcode: passcode.trim() }
            : { mobile: subMobile.trim(), pin: subPin.trim() },
      });
      if (res.token) setInMemoryToken(res.token);
      setPasscode('');
      onAdminAuthenticated(res.user);
    } catch (err: any) {
      setLoginError(err.message);
    } finally {
      setLoggingIn(false);
    }
  };

  const handleResetPin = async (userId: string) => {
    try {
      await apiRequest(`/api/admin/users/${userId}/reset-pin`, {
        method: 'POST',
        body: { newPin: newPinValue.trim() },
      });
      setResetTargetId(null);
      setNewPinValue('');
      setFeedback(isHi ? 'नया 4-अंक पासवर्ड सफलतापूर्वक सेट हो गया (Audit Log में दर्ज)।' : 'New 4-digit PIN set and logged.');
      loadOverview();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleChangeUserStatus = async (userId: string, status: 'active' | 'suspended' | 'blocked') => {
    try {
      await apiRequest(`/api/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      setFeedback(
        status === 'active'
          ? isHi
            ? 'खाता स्वीकृत व सक्रिय हो गया — अब यह दुकान/अकाउंट तुरंत लाइव (LIVE) होकर सभी यूज़र्स को दिख रहा है।'
            : 'Account approved & active — now immediately LIVE and visible to all users.'
          : isHi
          ? `खाता स्थिति "${status}" अपडेट की गई।`
          : `Account status changed to ${status}.`
      );
      await loadOverview();
      onGlobalRefresh();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleToggleFreeSub = async (u: UserAccount) => {
    try {
      const nextFree = !u.subscriptionFreeOverride;
      const body: Record<string, unknown> = {
        subscriptionFreeOverride: nextFree,
      };
      if (nextFree) {
        const nextDate = new Date();
        nextDate.setFullYear(nextDate.getFullYear() + 1);
        body.subscriptionValidUntil = nextDate.toISOString().slice(0, 10);
      }
      await apiRequest(`/api/admin/users/${u.id}/subscription`, {
        method: 'PATCH',
        body,
      });
      setFeedback(
        nextFree
          ? isHi
            ? `${u.name} को फ्री व स्वीकृत कर दिया गया — अब यह दुकान/अकाउंट तुरंत लाइव (LIVE) होकर सभी यूज़र्स को दिख रहा है।`
            : `${u.name} marked Free & Approved — immediately LIVE and visible across the app.`
          : isHi
          ? `${u.name} की फ्री सदस्यता हटाई गई।`
          : `Removed Free subscription override for ${u.name}.`
      );
      await loadOverview();
      onGlobalRefresh();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleSaveSubscriptionConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/subscription-config', {
        method: 'PATCH',
        body: {
          mode: subMode,
          defaultMonthlyFee: Number(defaultFee) || 0,
          categoryFees: catFees,
        },
      });
      setFeedback(
        isHi
          ? `सदस्यता नीति अपडेट: मोड ${subMode}, डिफ़ॉल्ट शुल्क ₹${defaultFee}/माह।`
          : `Subscription policy saved: mode ${subMode}, default ₹${defaultFee}/mo.`
      );
      loadOverview();
      onGlobalRefresh();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleReviewCatRequest = async (reqId: string, decision: 'approved' | 'rejected') => {
    try {
      await apiRequest(`/api/admin/category-requests/${reqId}/review`, {
        method: 'POST',
        body: { decision },
      });
      setFeedback(
        decision === 'approved'
          ? isHi
            ? 'नई श्रेणी मंजूर कर सभी के लिए लाइव लिस्ट में जोड़ दी गई!'
            : 'Category approved and added live!'
          : isHi
          ? 'अनुरोध अस्वीकार किया गया।'
          : 'Request rejected.'
      );
      loadOverview();
      onGlobalRefresh();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/categories', {
        method: 'POST',
        body: { nameHi: newCatHi, nameEn: newCatEn || newCatHi, sampleDescriptionHi: newCatDesc },
      });
      setNewCatHi('');
      setNewCatEn('');
      setNewCatDesc('');
      setFeedback(isHi ? 'नई श्रेणी जोड़ी गई।' : 'Category added.');
      loadOverview();
      onGlobalRefresh();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleDeleteCategory = async (catId: string) => {
    try {
      await apiRequest(`/api/admin/categories/${catId}`, { method: 'DELETE' });
      loadOverview();
      onGlobalRefresh();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleSettleOrder = async (orderId: string) => {
    try {
      await apiRequest(`/api/orders/${orderId}/settle`, { method: 'POST' });
      setFeedback(isHi ? 'COD/UPI सेटलमेंट पूर्ण।' : 'Order settlement completed.');
      loadOverview();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleResolveComplaint = async (cmpId: string) => {
    try {
      await apiRequest(`/api/admin/complaints/${cmpId}`, {
        method: 'PATCH',
        body: {
          status: 'resolved',
          adminNote: isHi ? 'Master Admin द्वारा जाँच कर समाधान किया गया।' : 'Verified and resolved by Master Admin.',
        },
      });
      loadOverview();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleCreateSubAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/sub-admins', {
        method: 'POST',
        body: {
          name: subAdminName,
          mobile: subAdminMobile,
          pin: subAdminPin,
          permissions: ['categories', 'complaints', 'orders'],
        },
      });
      setSubAdminName('');
      setSubAdminMobile('');
      setSubAdminPin('');
      setFeedback(isHi ? 'सीमित अधिकार वाला Sub-Admin बना दिया गया।' : 'Limited Sub-Admin created.');
      loadOverview();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const backupData = await apiRequest('/api/admin/backup');
      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dafaibazaar-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      loadOverview();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleQrFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setBankError(isHi ? 'कृपया केवल QR कोड इमेज फ़ाइल चुनें' : 'Please select an image file for QR code');
      return;
    }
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
            setBankQrImage(canvas.toDataURL('image/jpeg', 0.85));
            setBankError(null);
            return;
          }
        } catch {
          // fallback to rawUrl
        }
        setBankQrImage(rawUrl);
        setBankError(null);
      };
      img.onerror = () => {
        setBankQrImage(rawUrl);
        setBankError(null);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleSaveMasterBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setBankError(null);
    setSavingBank(true);
    try {
      const res = await apiRequest<{ masterAdminBank: BankUpiDetails; auditLogs: AuditLogEntry[] }>(
        '/api/admin/bank-account',
        {
          method: 'PUT',
          body: {
            accountHolder: bankHolder.trim(),
            bankName: bankName.trim(),
            accountNumber: bankAccNo.replace(/\s+/g, '').trim(),
            ifsc: bankIfsc.trim().toUpperCase(),
            branchName: bankBranch.trim(),
            notes: bankNotes.trim(),
            upiId: bankUpiId.trim(),
            qrImage: bankQrImage,
          },
        }
      );
      setData((prev) =>
        prev
          ? { ...prev, masterAdminBank: res.masterAdminBank, auditLogs: res.auditLogs }
          : prev
      );
      syncBankForm(res.masterAdminBank);
      setIsEditingBank(false);
      setFeedback(
        isHi
          ? 'Master Admin का बैंक खाता सुरक्षित रूप से सेव हो गया है और Audit Log में रिकॉर्ड दर्ज किया गया है।'
          : 'Master Admin bank account saved and recorded in the Audit Log.'
      );
    } catch (err: any) {
      setBankError(err.message);
    } finally {
      setSavingBank(false);
    }
  };

  const handleRecordReceivedPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setReceiptError(null);
    setSavingReceipt(true);
    try {
      const res = await apiRequest<{
        masterAdminFinance: MasterAdminFinanceSummary;
        auditLogs: AuditLogEntry[];
      }>('/api/admin/received-payments', {
        method: 'POST',
        body: {
          payerName: recPayerName.trim(),
          amount: Number(recAmount),
          method: recMethod,
          referenceNo: recRefNo.trim(),
          note: recNote.trim(),
        },
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              masterAdminFinance: res.masterAdminFinance,
              auditLogs: res.auditLogs,
            }
          : prev
      );
      setRecPayerName('');
      setRecAmount('');
      setRecRefNo('');
      setRecNote('');
      setFeedback(
        isHi
          ? 'प्राप्त राशि का रिकॉर्ड सुरक्षित दर्ज हो गया और कुल हिसाब अपडेट हो गया।'
          : 'Received payment recorded and totals updated.'
      );
    } catch (err: any) {
      setReceiptError(err.message);
    } finally {
      setSavingReceipt(false);
    }
  };

  // --- ADMIN AUTH GATE ---
  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 space-y-4">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-emerald-700 text-slate-800 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isHi ? 'वापस / Back' : 'Back'}</span>
          </button>
        )}
        <div className="rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-900 text-white flex items-center justify-center">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                {isHi ? 'Master Admin सुरक्षा प्रवेश' : 'Master Admin Secure Access'}
              </h1>
              <p className="text-xs text-slate-500">
                {isHi ? 'सुरक्षित पासकोड सत्यापन (Master Admin व Sub-Admin)' : 'Secure passcode verification (Master & Sub-Admin)'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
            <button
              type="button"
              onClick={() => {
                setLoginMode('master');
                setLoginError(null);
              }}
              className={`min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer ${
                loginMode === 'master' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Master Admin
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginMode('sub');
                setLoginError(null);
              }}
              className={`min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer ${
                loginMode === 'sub' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {isHi ? 'सीमित Sub-Admin' : 'Limited Sub-Admin'}
            </button>
          </div>

          <form onSubmit={handleAdminLogin} className="space-y-4">
            {loginMode === 'master' ? (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {isHi ? 'Master Admin पासकोड डालें (अक्षर व अंक)' : 'Enter Master Admin Passcode (Letters & Digits)'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder={isHi ? 'अपना पासकोड लिखें' : 'Enter passcode'}
                    className="w-full min-h-[48px] pl-10 pr-12 rounded-xl border border-slate-300 font-mono text-base tracking-wide"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    aria-label={showPasscode ? (isHi ? 'पासकोड छुपाएँ' : 'Hide passcode') : isHi ? 'पासकोड देखें' : 'Show passcode'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  type="tel"
                  required
                  maxLength={10}
                  value={subMobile}
                  onChange={(e) => setSubMobile(e.target.value.replace(/\D/g, ''))}
                  placeholder={isHi ? '10-अंक मोबाइल नंबर' : '10-digit mobile'}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 font-mono"
                />
                <input
                  type="password"
                  required
                  maxLength={4}
                  value={subPin}
                  onChange={(e) => setSubPin(e.target.value.replace(/\D/g, ''))}
                  placeholder={isHi ? '4-अंक PIN' : '4-digit PIN'}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 font-mono tracking-widest"
                />
              </div>
            )}

            {loginError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full min-h-[48px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm cursor-pointer"
            >
              {loggingIn
                ? isHi
                  ? 'सत्यापन हो रहा है...'
                  : 'Verifying...'
                : loginMode === 'sub'
                ? isHi
                  ? 'Sub-Admin पैनल खोलें'
                  : 'Unlock Sub-Admin Panel'
                : isHi
                ? 'Master Admin पैनल खोलें'
                : 'Unlock Master Admin Panel'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const pendingCatRequests = data?.categoryRequests.filter((r) => r.status === 'pending') || [];
  const allEmployees = data?.users.filter((u) => u.role === 'employee') || [];
  const allCustomers = data?.users.filter((u) => u.role === 'customer') || [];
  const allOtherAccounts =
    data?.users.filter((u) => u.role !== 'employee' && u.role !== 'customer') || [];
  const isMasterAdmin = user.role === 'master_admin';
  const todayStr = new Date().toISOString().slice(0, 10);
  const isEmployeeLive = (u: UserAccount) =>
    u.role === 'employee' &&
    u.status === 'active' &&
    (data?.subscriptionConfig.mode === 'FREE' ||
      data?.subscriptionConfig.mode === 'OFF' ||
      Boolean(u.subscriptionFreeOverride) ||
      Boolean(u.subscriptionValidUntil && u.subscriptionValidUntil >= todayStr));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="rounded-2xl bg-slate-900 text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-emerald-300 font-semibold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            <span>
              {user.role === 'master_admin'
                ? isHi
                  ? 'Master Admin पूर्ण नियंत्रण पैनल'
                  : 'Master Admin Full Control Console'
                : isHi
                ? 'सीमित अधिकार Sub-Admin पैनल'
                : 'Limited Sub-Admin Console'}
            </span>
          </div>
          <h1 className="text-2xl font-bold mt-1">
            {isHi ? 'DafaiBazaar (दफाई बाज़ार) Admin Control' : 'DafaiBazaar Admin Control'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadOverview}
            className="min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{isHi ? 'रिफ्रेश' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{isHi ? 'डेटा बैकअप (JSON)' : 'Backup JSON'}</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[40px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{isHi ? 'लॉगआउट' : 'Logout'}</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100">
        {([
          ['overview', isHi ? 'रिपोर्ट व सारांश' : 'Analytics'],
          ...(isMasterAdmin
            ? ([
                ['my_bank', isHi ? 'मेरा बैंक / UPI व प्राप्त राशि' : 'My Bank, UPI & Received'],
                [
                  'users',
                  `${isHi ? 'पूरे भारत के सभी यूज़र व PIN रीसेट' : 'All India Users & PIN Reset'} (${data?.users.length || 0})`,
                ],
              ] as const)
            : []),
          ['subscription', isHi ? 'सदस्यता (FREE/ON/OFF)' : 'Subscription'],
          ['categories', `${isHi ? 'श्रेणियाँ व अनुरोध' : 'Categories'} (${pendingCatRequests.length})`],
          ['orders', `${isHi ? 'ऑर्डर, COD सेटलमेंट व शिकायत' : 'Orders, COD & Support'}`],
          ['audit', isHi ? 'Audit Log व Sub-Admin' : 'Audit Log & Sub-Admin'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setAdminTab(key)}
            className={`min-h-[42px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap ${
              adminTab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 font-medium flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB: MASTER ADMIN OWN BANK / UPI + TOTAL MONEY RECEIVED TRACKER */}
      {data && adminTab === 'my_bank' && user.role === 'master_admin' && (
        <div className="space-y-6">
          {/* 1. TOTAL MONEY RECEIVED SUMMARY CARDS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-emerald-800 text-white p-5">
              <div className="text-xs text-emerald-100 font-medium flex items-center gap-1.5">
                <Wallet className="w-4 h-4" />
                <span>{isHi ? 'अब तक कुल प्राप्त राशि' : 'Total Received Till Date'}</span>
              </div>
              <div className="text-3xl font-bold font-mono tabular-nums mt-1.5">
                ₹{data.masterAdminFinance?.totalReceived ?? 0}
              </div>
              <div className="text-xs text-emerald-100/90 mt-1">
                {isHi
                  ? `सदस्यता: ₹${data.masterAdminFinance?.subscriptionReceived ?? 0} · सीधी प्राप्ति: ₹${data.masterAdminFinance?.directReceived ?? 0}`
                  : `Subscriptions: ₹${data.masterAdminFinance?.subscriptionReceived ?? 0} · Direct: ₹${data.masterAdminFinance?.directReceived ?? 0}`}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="text-xs text-slate-500">{isHi ? 'इस महीने प्राप्त राशि' : 'Received This Month'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
                ₹{data.masterAdminFinance?.monthlyReceived ?? 0}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {isHi ? 'चालू माह का कुल हिसाब' : 'Current month total'}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="text-xs text-slate-500">{isHi ? 'आज प्राप्त राशि' : 'Received Today'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-800 mt-1.5">
                ₹{data.masterAdminFinance?.todayReceived ?? 0}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {isHi ? 'आज की दर्ज प्राप्तियाँ' : 'Recorded today'}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="text-xs text-slate-500">{isHi ? 'कुल प्राप्त लेन-देन' : 'Total Received Records'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
                {data.masterAdminFinance?.totalCount ?? 0}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {isHi ? 'ऑर्डर कमीशन हमेशा 0% (₹0)' : 'Order commission always 0% (₹0)'}
              </div>
            </div>
          </div>

          {/* 2. MASTER ADMIN OWN BANK ACCOUNT / UPI / QR + RECEIVED PAYMENTS RECORD */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-5">
              {/* Saved Bank Account / UPI Summary Card */}
              {(data.masterAdminBank?.accountNumber || data.masterAdminBank?.upiId) && !isEditingBank ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-center shrink-0">
                        <Landmark className="w-6 h-6" />
                      </div>
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">
                          {isHi ? 'मेरा सहेजा गया बैंक खाता व UPI' : 'Saved Master Admin Bank & UPI'}
                        </h2>
                        <p className="text-xs text-slate-500">
                          {isHi ? 'अंतिम अपडेट: ' : 'Last updated: '}
                          {data.masterAdminBank.updatedAt
                            ? new Date(data.masterAdminBank.updatedAt).toLocaleString('hi-IN')
                            : '—'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        syncBankForm(data.masterAdminBank);
                        setBankError(null);
                        setIsEditingBank(true);
                      }}
                      className="min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                      <span>{isHi ? 'बैंक खाता / UPI बदलें' : 'Change Bank / UPI'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    {data.masterAdminBank.accountHolder && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="text-xs text-slate-500">
                          {isHi ? 'अकाउंट होल्डर का नाम' : 'Account Holder Name'}
                        </div>
                        <div className="font-bold text-slate-900 mt-0.5">
                          {data.masterAdminBank.accountHolder}
                        </div>
                      </div>
                    )}

                    {data.masterAdminBank.bankName && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="text-xs text-slate-500">
                          {isHi ? 'बैंक का नाम' : 'Bank Name'}
                        </div>
                        <div className="font-bold text-slate-900 mt-0.5 flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          <span>{data.masterAdminBank.bankName}</span>
                        </div>
                      </div>
                    )}

                    {data.masterAdminBank.accountNumber && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="text-xs text-slate-500 flex items-center justify-between">
                          <span>{isHi ? 'खाता नंबर (Account Number)' : 'Account Number'}</span>
                          <button
                            type="button"
                            onClick={() => setShowFullAccNo((v) => !v)}
                            className="text-emerald-800 hover:text-emerald-950 inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
                          >
                            {showFullAccNo ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            <span>{showFullAccNo ? (isHi ? 'छिपाएँ' : 'Hide') : (isHi ? 'दिखाएँ' : 'Show')}</span>
                          </button>
                        </div>
                        <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                          {showFullAccNo
                            ? data.masterAdminBank.accountNumber
                            : `${'•'.repeat(Math.max(4, (data.masterAdminBank.accountNumber || '').length - 4))}${(data.masterAdminBank.accountNumber || '').slice(-4)}`}
                        </div>
                      </div>
                    )}

                    {data.masterAdminBank.ifsc && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="text-xs text-slate-500">
                          {isHi ? 'IFSC कोड' : 'IFSC Code'}
                        </div>
                        <div className="font-mono font-bold text-slate-900 mt-0.5">
                          {data.masterAdminBank.ifsc}
                        </div>
                      </div>
                    )}

                    {data.masterAdminBank.branchName && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="text-xs text-slate-500">
                          {isHi ? 'शाखा (Branch)' : 'Branch'}
                        </div>
                        <div className="font-semibold text-slate-900 mt-0.5">
                          {data.masterAdminBank.branchName}
                        </div>
                      </div>
                    )}

                    {data.masterAdminBank.upiId && (
                      <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                        <div className="text-xs text-emerald-800 font-medium">UPI ID</div>
                        <div className="font-mono font-bold text-emerald-950 mt-0.5">
                          {data.masterAdminBank.upiId}
                        </div>
                      </div>
                    )}
                  </div>

                  {data.masterAdminBank.notes && (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                      <span className="font-semibold text-slate-900">
                        {isHi ? 'शाखा / नोट्स: ' : 'Notes: '}
                      </span>
                      {data.masterAdminBank.notes}
                    </div>
                  )}

                  {data.masterAdminBank.qrImage && (
                    <div className="pt-2 border-t border-slate-100 flex items-center gap-4">
                      <img
                        src={data.masterAdminBank.qrImage}
                        alt="Master Admin UPI QR"
                        referrerPolicy="no-referrer"
                        className="w-36 h-36 rounded-xl object-contain bg-white border border-slate-200 p-2"
                      />
                      <div className="text-xs text-slate-600 space-y-1">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <QrCode className="w-4 h-4 text-emerald-700" />
                          <span>{isHi ? 'सहेजा गया UPI QR कोड' : 'Saved UPI QR Code'}</span>
                        </div>
                        <p>
                          {isHi
                            ? 'केवल Master Admin ही अपना बैंक/UPI/QR जोड़ या बदल सकते हैं।'
                            : 'Only Master Admin can view, add, or change this Bank/UPI/QR.'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Add / Edit Master Admin Bank Account / UPI Form */
                <form
                  onSubmit={handleSaveMasterBank}
                  className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4"
                >
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                        <Landmark className="w-5 h-5 text-emerald-700" />
                        <span>
                          {data.masterAdminBank?.accountNumber || data.masterAdminBank?.upiId
                            ? isHi
                              ? 'Master Admin बैंक खाता / UPI बदलें'
                              : 'Change Master Admin Bank / UPI'
                            : isHi
                            ? 'Master Admin बैंक खाता / UPI जोड़ें'
                            : 'Add Master Admin Bank / UPI'}
                        </span>
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {isHi
                          ? 'आप अपना बैंक खाता, UPI ID व QR कोड जोड़ या बदल सकते हैं — हर बदलाव Audit Log में दर्ज होगा।'
                          : 'Add or change your Bank Account, UPI ID & QR code — all updates are saved in the Audit Log.'}
                      </p>
                    </div>
                    {(data.masterAdminBank?.accountNumber || data.masterAdminBank?.upiId) && (
                      <button
                        type="button"
                        onClick={() => {
                          syncBankForm(data.masterAdminBank);
                          setBankError(null);
                          setIsEditingBank(false);
                        }}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {isHi ? 'रद्द करें' : 'Cancel'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isHi ? 'अकाउंट होल्डर का नाम' : 'Account Holder Name'}
                      </label>
                      <input
                        type="text"
                        value={bankHolder}
                        onChange={(e) => setBankHolder(e.target.value)}
                        placeholder={isHi ? 'अकाउंट होल्डर का असली नाम लिखें' : 'Enter account holder name'}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isHi ? 'बैंक का नाम' : 'Bank Name'}
                      </label>
                      <input
                        type="text"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder={isHi ? 'अपने बैंक का नाम लिखें' : 'Enter bank name'}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isHi ? 'खाता नंबर (Account Number)' : 'Account Number'}
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={20}
                        value={bankAccNo}
                        onChange={(e) => setBankAccNo(e.target.value.replace(/\D/g, ''))}
                        placeholder={isHi ? '6 से 20 अंकों का खाता नंबर' : '6–20 digit account number'}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isHi ? 'IFSC कोड (11 अक्षर)' : 'IFSC Code (11 chars)'}
                      </label>
                      <input
                        type="text"
                        maxLength={11}
                        value={bankIfsc}
                        onChange={(e) => setBankIfsc(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                        placeholder={isHi ? '11 अक्षरों का IFSC कोड' : '11-character IFSC code'}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono uppercase"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isHi ? 'शाखा का नाम (Branch)' : 'Branch Name'}
                      </label>
                      <input
                        type="text"
                        value={bankBranch}
                        onChange={(e) => setBankBranch(e.target.value)}
                        placeholder={isHi ? 'अपनी बैंक शाखा का नाम लिखें' : 'Enter bank branch name'}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isHi ? 'UPI ID' : 'UPI ID'}
                      </label>
                      <input
                        type="text"
                        value={bankUpiId}
                        onChange={(e) => setBankUpiId(e.target.value)}
                        placeholder={isHi ? 'अपनी UPI ID लिखें' : 'Enter your UPI ID'}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isHi ? 'नोट्स / विवरण (वैकल्पिक)' : 'Notes / Remarks (Optional)'}
                    </label>
                    <textarea
                      rows={2}
                      value={bankNotes}
                      onChange={(e) => setBankNotes(e.target.value)}
                      placeholder={isHi ? 'जैसे: सदस्यता व प्राप्ति रिकॉर्ड हेतु मुख्य खाता' : 'e.g. Primary subscription & receipt account'}
                      className="w-full p-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>

                  {/* Optional QR Code Image Upload */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                        <QrCode className="w-4 h-4 text-emerald-700" />
                        <span>{isHi ? 'पेमेंट स्कैनर (UPI QR कोड) फ़ोटो अपलोड / अपडेट करें' : 'Upload / Update Payment Scanner (UPI QR) Photo'}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="min-h-[38px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer">
                          <Upload className="w-3.5 h-3.5 text-white" />
                          <span>{bankQrImage ? (isHi ? 'QR फ़ोटो बदलें' : 'Update QR Photo') : (isHi ? 'QR फ़ोटो अपलोड करें' : 'Upload QR Photo')}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleQrFileChange}
                            className="hidden"
                          />
                        </label>
                        {bankQrImage && (
                          <button
                            type="button"
                            onClick={() => setBankQrImage('')}
                            className="min-h-[38px] px-2.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50 cursor-pointer"
                          >
                            {isHi ? 'हटाएँ' : 'Remove'}
                          </button>
                        )}
                      </div>
                    </div>
                    {bankQrImage && (
                      <img
                        src={bankQrImage}
                        alt="Master Admin QR Preview"
                        referrerPolicy="no-referrer"
                        className="w-32 h-32 rounded-xl object-contain bg-white border border-slate-200 p-1.5"
                      />
                    )}
                  </div>

                  {bankError && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
                      {bankError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingBank}
                    className="w-full min-h-[48px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {savingBank
                        ? isHi
                          ? 'सेव हो रहा है...'
                          : 'Saving...'
                        : data.masterAdminBank?.accountNumber || data.masterAdminBank?.upiId
                        ? isHi
                          ? 'बदलाव सेव करें (Update Bank / UPI)'
                          : 'Save Bank / UPI Changes'
                        : isHi
                        ? 'बैंक खाता / UPI सेव करें'
                        : 'Save Bank / UPI'}
                    </span>
                  </button>
                </form>
              )}

              {/* Bank Account Change Audit Log */}
              <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-700" />
                  <span>{isHi ? 'बैंक / UPI बदलाव इतिहास (Audit Log)' : 'Bank / UPI Change Audit Log'}</span>
                </h3>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {data.auditLogs.filter((a) => a.action.startsWith('MASTER_ADMIN_BANK')).length === 0 ? (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 text-center">
                      {isHi
                        ? 'अभी तक बैंक खाता जोड़ने या बदलने का कोई रिकॉर्ड नहीं है।'
                        : 'No bank account additions or updates recorded yet.'}
                    </div>
                  ) : (
                    data.auditLogs
                      .filter((a) => a.action.startsWith('MASTER_ADMIN_BANK'))
                      .map((log) => (
                        <div
                          key={log.id}
                          className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-slate-500 font-mono">
                            <span className="font-semibold text-emerald-800">{log.action}</span>
                            <span>{new Date(log.createdAt).toLocaleString('hi-IN')}</span>
                          </div>
                          <div className="text-slate-800 leading-relaxed">{log.details}</div>
                        </div>
                      ))
                  )}
                </div>
              </div>
            </div>

            {/* Right Column: Money Received Record + Quick Add Direct Receipt */}
            <div className="lg:col-span-5 space-y-5">
              <form
                onSubmit={handleRecordReceivedPayment}
                className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
              >
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Plus className="w-4 h-4 text-emerald-700" />
                  <span>{isHi ? 'नई प्राप्त राशि दर्ज करें' : 'Record Money Received'}</span>
                </h3>
                <p className="text-xs text-slate-500">
                  {isHi
                    ? 'कर्मचारी सदस्यता भुगतान अपने आप जुड़ते हैं; इसके अलावा सीधे बैंक/UPI पर मिली राशि यहाँ दर्ज करें।'
                    : 'Employee subscriptions appear automatically; record any direct Bank/UPI payment received here.'}
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={recPayerName}
                    onChange={(e) => setRecPayerName(e.target.value)}
                    placeholder={isHi ? 'भुगतानकर्ता का नाम *' : 'Payer name *'}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                  <input
                    type="number"
                    required
                    min={1}
                    value={recAmount}
                    onChange={(e) => setRecAmount(e.target.value)}
                    placeholder={isHi ? 'राशि (₹) *' : 'Amount (₹) *'}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={recMethod}
                    onChange={(e) => setRecMethod(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="PhonePe UPI">PhonePe UPI</option>
                    <option value="Google Pay UPI">Google Pay UPI</option>
                    <option value="Paytm UPI">Paytm UPI</option>
                    <option value="UPI">UPI</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="QR Code">QR Code</option>
                    <option value="Cash">Cash</option>
                  </select>
                  <input
                    type="text"
                    value={recRefNo}
                    onChange={(e) => setRecRefNo(e.target.value)}
                    placeholder={isHi ? 'UTR / रिफरेंस (वैकल्पिक)' : 'UTR / Ref (Optional)'}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <input
                  type="text"
                  value={recNote}
                  onChange={(e) => setRecNote(e.target.value)}
                  placeholder={isHi ? 'नोट (जैसे: मासिक सदस्यता / सीधी प्राप्ति)' : 'Note (e.g. Monthly subscription)'}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                />
                {receiptError && <p className="text-xs text-red-700 font-medium">{receiptError}</p>}
                <button
                  type="submit"
                  disabled={savingReceipt}
                  className="w-full min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  {savingReceipt
                    ? isHi
                      ? 'दर्ज हो रहा है...'
                      : 'Recording...'
                    : isHi
                    ? 'प्राप्त राशि रिकॉर्ड में जोड़ें'
                    : 'Add to Received Record'}
                </button>
              </form>

              <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900">
                    {isHi ? 'प्राप्त राशि का पूरा रिकॉर्ड' : 'All Money Received Records'}
                  </h3>
                  <span className="text-xs font-mono tabular-nums font-bold text-emerald-800">
                    ₹{data.masterAdminFinance?.totalReceived ?? 0}
                  </span>
                </div>

                {!data.masterAdminFinance || data.masterAdminFinance.records.length === 0 ? (
                  <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 text-center">
                    {isHi
                      ? 'अभी तक कोई राशि प्राप्त नहीं हुई है। कर्मचारी सदस्यता या ऊपर से दर्ज की गई हर प्राप्ति यहाँ दिखेगी।'
                      : 'No payments received yet. Employee subscriptions and direct receipts will appear here.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                    {data.masterAdminFinance.records.map((rec) => (
                      <div key={rec.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                        <div className="space-y-0.5 min-w-0">
                          <div className="font-bold text-slate-900 truncate">{rec.payerName}</div>
                          <div className="text-slate-500">
                            {rec.source === 'subscription'
                              ? isHi
                                ? 'कर्मचारी सदस्यता'
                                : 'Subscription'
                              : isHi
                              ? 'सीधी प्राप्ति'
                              : 'Direct Receipt'}
                            {' · '}
                            {rec.method}
                            {' · '}
                            <span className="font-mono">{rec.referenceNo}</span>
                          </div>
                          {rec.note && <div className="text-slate-600">{rec.note}</div>}
                          <div className="text-[11px] text-slate-400">
                            {new Date(rec.receivedAt).toLocaleString('hi-IN')}
                          </div>
                        </div>
                        <div className="font-mono tabular-nums font-bold text-emerald-800 text-sm shrink-0">
                          +₹{rec.amount}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {data && adminTab === 'overview' && (
        <div className="space-y-6">
          {/* Daily / Monthly / Yearly Report Cards */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="text-xs text-slate-500">{isHi ? 'दैनिक रिपोर्ट (आज)' : 'Daily Report (Today)'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                ₹{data.analytics.daily.orderVolume}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {data.analytics.daily.orderCount} {isHi ? 'ऑर्डर' : 'orders'} · {data.analytics.daily.bookingCount}{' '}
                {isHi ? 'बुकिंग' : 'bookings'}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="text-xs text-slate-500">{isHi ? 'मासिक रिपोर्ट (इस माह)' : 'Monthly Report'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                ₹{data.analytics.monthly.orderVolume}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {data.analytics.monthly.orderCount} {isHi ? 'ऑर्डर' : 'orders'} · {isHi ? 'कमीशन 0%' : '0% Commission'}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="text-xs text-slate-500">{isHi ? 'वार्षिक रिपोर्ट (इस वर्ष)' : 'Yearly Report'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                ₹{data.analytics.yearly.orderVolume}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {data.analytics.yearly.orderCount} {isHi ? 'कुल ऑर्डर' : 'total orders'}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="text-xs text-slate-500">{isHi ? 'लंबित COD सेटलमेंट' : 'Pending COD Settlements'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-orange-700 mt-1">
                ₹{data.analytics.pendingCodAmount}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {data.analytics.pendingCodSettlements} {isHi ? 'ऑर्डर लंबित' : 'orders pending'}
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-sm">
            <div>
              <div className="text-xs text-slate-500">{isHi ? 'कुल खाते' : 'Total Accounts'}</div>
              <div className="text-xl font-bold font-mono tabular-nums">{data.users.length}</div>
            </div>
            {isMasterAdmin && (
              <>
                <div>
                  <div className="text-xs text-emerald-700 font-semibold">
                    {isHi ? 'कुल कर्मचारी / दुकानदार' : 'Total Employees / Shops'}
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-emerald-800">
                    {allEmployees.length}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-blue-700 font-semibold">
                    {isHi ? 'कुल कस्टमर / ग्राहक' : 'Total Customers'}
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-blue-800">
                    {allCustomers.length}
                  </div>
                </div>
              </>
            )}
            <div>
              <div className="text-xs text-slate-500">{isHi ? 'कुल सामान (फोटो सहित)' : 'Total Products'}</div>
              <div className="text-xl font-bold font-mono tabular-nums">{data.products.length}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{isHi ? 'लंबित श्रेणी अनुरोध' : 'Pending Category Req.'}</div>
              <div className="text-xl font-bold font-mono tabular-nums text-orange-700">{pendingCatRequests.length}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{isHi ? 'सदस्यता मोड' : 'Subscription Mode'}</div>
              <div className="text-xl font-bold font-mono text-emerald-800">{data.subscriptionConfig.mode}</div>
            </div>
          </div>

          {/* MASTER ADMIN ONLY: Separate Full Lists of All Employees/Shopkeepers and All Customers */}
          {isMasterAdmin && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {/* Section 1: All Employees & Shopkeepers */}
              <section className="rounded-2xl bg-white border border-emerald-200 overflow-hidden">
                <div className="px-5 py-4 bg-emerald-900 text-white flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">
                      {isHi
                        ? 'सभी कर्मचारी व दुकानदार की पूरी सूची'
                        : 'All Employees & Shopkeepers'}
                    </h2>
                    <p className="text-xs text-emerald-200">
                      {isHi
                        ? 'पूरे भारत से सभी रजिस्टर्ड खाते — कोई क्षेत्र या पिनकोड सीमा नहीं (केवल Master Admin)'
                        : 'All accounts across India — no region or pincode filter (Master Admin only)'}
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-xl bg-white/15 text-sm font-bold font-mono tabular-nums">
                    {isHi ? `कुल: ${allEmployees.length}` : `Total: ${allEmployees.length}`}
                  </span>
                </div>

                {allEmployees.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500">
                    {isHi
                      ? 'अभी कोई कर्मचारी या दुकानदार रजिस्टर्ड नहीं है।'
                      : 'No registered employees or shopkeepers yet.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                    {allEmployees.map((emp, idx) => {
                      const empRoleMeta = EMPLOYEE_ROLES.find(
                        (r) => r.id === emp.employeeCategory
                      );
                      const shopCatMeta = emp.shopProfile?.categoryId
                        ? data.categories.find((c) => c.id === emp.shopProfile?.categoryId)
                        : null;
                      const liveNow = isEmployeeLive(emp);
                      return (
                        <div key={emp.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-slate-400">#{idx + 1}</span>
                              <span className="text-sm font-bold text-slate-900">
                                {emp.name}
                                {emp.shopProfile?.shopName ? ` — ${emp.shopProfile.shopName}` : ''}
                              </span>
                            </div>
                            <div className="text-emerald-800 font-semibold">
                              {empRoleMeta
                                ? isHi
                                  ? empRoleMeta.labelHi
                                  : empRoleMeta.labelEn
                                : emp.customCategoryName || emp.employeeCategory || 'Employee'}
                              {shopCatMeta
                                ? ` · ${isHi ? shopCatMeta.nameHi : shopCatMeta.nameEn}`
                                : ''}
                            </div>
                            <div className="text-slate-700 font-mono tabular-nums">
                              {emp.mobile}
                            </div>
                            <div className="text-slate-500">
                              {[
                                emp.address?.village,
                                emp.address?.city,
                                emp.address?.district,
                                emp.address?.state,
                                emp.address?.pincode,
                              ]
                                .filter(Boolean)
                                .join(', ')}
                            </div>
                          </div>
                          <div className="text-right shrink-0 space-y-1">
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-md font-bold text-[10px] ${
                                  liveNow
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                                }`}
                              >
                                {liveNow
                                  ? isHi
                                    ? '● LIVE'
                                    : '● LIVE'
                                  : isHi
                                  ? 'लंबित'
                                  : 'PENDING'}
                              </span>
                              <span
                                className={`inline-block px-2 py-0.5 rounded-md font-bold text-[10px] ${
                                  emp.status === 'active'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : 'bg-red-50 text-red-700 border border-red-200'
                                }`}
                              >
                                {emp.status.toUpperCase()}
                              </span>
                            </div>
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => handleToggleFreeSub(emp)}
                                className={`px-2 py-1 rounded-md text-[10px] font-bold border cursor-pointer ${
                                  emp.subscriptionFreeOverride
                                    ? 'bg-emerald-50 border-emerald-600 text-emerald-800'
                                    : 'bg-emerald-700 border-emerald-700 text-white hover:bg-emerald-800'
                                }`}
                              >
                                {emp.subscriptionFreeOverride
                                  ? isHi
                                    ? 'फ्री व लाइव ✓'
                                    : 'Free & Live ✓'
                                  : isHi
                                  ? 'फ्री / लाइव करें'
                                  : 'Make Free & Live'}
                              </button>
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {new Date(emp.createdAt).toLocaleDateString(isHi ? 'hi-IN' : 'en-IN')}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Section 2: All Customers */}
              <section className="rounded-2xl bg-white border border-blue-200 overflow-hidden">
                <div className="px-5 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">
                      {isHi ? 'सभी कस्टमर / ग्राहकों की पूरी सूची' : 'All Registered Customers'}
                    </h2>
                    <p className="text-xs text-slate-300">
                      {isHi
                        ? 'पूरे भारत से सभी रजिस्टर्ड कस्टमर — कोई क्षेत्र या पिनकोड सीमा नहीं (केवल Master Admin)'
                        : 'All customers across India — no region or pincode filter (Master Admin only)'}
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-xl bg-white/15 text-sm font-bold font-mono tabular-nums">
                    {isHi ? `कुल: ${allCustomers.length}` : `Total: ${allCustomers.length}`}
                  </span>
                </div>

                {allCustomers.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500">
                    {isHi
                      ? 'अभी कोई कस्टमर रजिस्टर्ड नहीं है।'
                      : 'No registered customers yet.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                    {allCustomers.map((cust, idx) => (
                      <div key={cust.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-slate-400">#{idx + 1}</span>
                            <span className="text-sm font-bold text-slate-900">{cust.name}</span>
                          </div>
                          <div className="text-slate-700 font-mono tabular-nums">
                            {cust.mobile}
                          </div>
                          <div className="text-slate-500">
                            {[
                              cust.address?.street,
                              cust.address?.village,
                              cust.address?.city,
                              cust.address?.district,
                              cust.address?.state,
                              cust.address?.pincode,
                            ]
                              .filter(Boolean)
                              .join(', ')}
                          </div>
                        </div>
                        <div className="text-right shrink-0 space-y-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md font-bold text-[10px] ${
                              cust.status === 'active'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            {cust.status.toUpperCase()}
                          </span>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {new Date(cust.createdAt).toLocaleDateString(isHi ? 'hi-IN' : 'en-IN')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MASTER ADMIN ONLY — ALL INDIA USERS, PRIVATE DOCS, BANK/UPI/QR, PIN RESET & BLOCK/ACTIVE */}
      {data && adminTab === 'users' && isMasterAdmin && (
        <div className="space-y-6">
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-900">
            {isHi
              ? 'पूरे भारत (Pan-India) से बनाए गए सभी खाते यहाँ बिना किसी क्षेत्र या पिनकोड सीमा के दिखते हैं। यह सूची केवल Master Admin के लिए सुरक्षित है।'
              : 'All accounts registered anywhere across India appear here with no region or pincode restrictions (Master Admin only).'}
          </div>
          {([
            {
              key: 'employees',
              titleHi: 'सभी कर्मचारी व दुकानदार (Employees & Shopkeepers)',
              titleEn: 'All Employees & Shopkeepers',
              headerClass: 'bg-emerald-900 text-white',
              emptyHi: 'अभी कोई कर्मचारी या दुकानदार रजिस्टर्ड नहीं है।',
              emptyEn: 'No employees or shopkeepers registered yet.',
              list: allEmployees,
            },
            {
              key: 'customers',
              titleHi: 'सभी कस्टमर / ग्राहक (Customers)',
              titleEn: 'All Customers',
              headerClass: 'bg-slate-900 text-white',
              emptyHi: 'अभी कोई कस्टमर रजिस्टर्ड नहीं है।',
              emptyEn: 'No customers registered yet.',
              list: allCustomers,
            },
            ...(allOtherAccounts.length > 0
              ? [
                  {
                    key: 'other',
                    titleHi: 'अन्य एडमिन खाते (Admin / Sub-Admin)',
                    titleEn: 'Admin / Sub-Admin Accounts',
                    headerClass: 'bg-slate-700 text-white',
                    emptyHi: '',
                    emptyEn: '',
                    list: allOtherAccounts,
                  },
                ]
              : []),
          ] as const).map((group) => (
            <section key={group.key} className="space-y-3">
              <div
                className={`rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 ${group.headerClass}`}
              >
                <h2 className="text-base font-bold">{isHi ? group.titleHi : group.titleEn}</h2>
                <span className="px-3 py-1 rounded-xl bg-white/15 text-xs sm:text-sm font-bold font-mono tabular-nums">
                  {isHi ? `कुल संख्या: ${group.list.length}` : `Total: ${group.list.length}`}
                </span>
              </div>

              {group.list.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-sm text-slate-500">
                  {isHi ? group.emptyHi : group.emptyEn}
                </div>
              ) : (
                <div className="space-y-3">
                  {group.list.map((u) => {
                    const empLabel = EMPLOYEE_ROLES.find((r) => r.id === u.employeeCategory);
                    const liveNow = isEmployeeLive(u);
                    const fullAddr = [
                      u.address?.village,
                      u.address?.city,
                      u.address?.district,
                      u.address?.state,
                      u.address?.pincode,
                    ]
                      .filter(Boolean)
                      .join(', ');
                    return (
                      <div key={u.id} className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-800 uppercase">{u.role}</span>
                              {empLabel && (
                                <>
                                  <span>·</span>
                                  <span>{isHi ? empLabel.labelHi : empLabel.labelEn}</span>
                                </>
                              )}
                              <span>·</span>
                              <span
                                className={
                                  u.status === 'active'
                                    ? 'font-bold text-emerald-700'
                                    : 'font-bold text-red-700'
                                }
                              >
                                {u.status.toUpperCase()}
                              </span>
                              {u.role === 'employee' && (
                                <span
                                  className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
                                    liveNow
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-amber-100 text-amber-900'
                                  }`}
                                >
                                  {liveNow
                                    ? isHi
                                      ? '● लाइव (सभी को दिख रहा है)'
                                      : '● LIVE (Visible to All)'
                                    : isHi
                                    ? '● लाइव नहीं (सदस्यता लंबित)'
                                    : '● NOT LIVE (Pending)'}
                                </span>
                              )}
                            </div>
                            <h3 className="text-base font-bold text-slate-900 mt-0.5">
                              {u.name} {u.shopProfile ? `— ${u.shopProfile.shopName}` : ''}
                            </h3>
                            <div className="text-xs text-slate-600 font-mono tabular-nums">
                              {u.mobile}
                              {fullAddr ? ` · ${fullAddr}` : ''}
                            </div>
                          </div>

                          {/* Account Controls */}
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setResetTargetId(resetTargetId === u.id ? null : u.id);
                                setNewPinValue('');
                              }}
                              className="min-h-[38px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>{isHi ? '4-अंक PIN रीसेट' : 'Reset 4-Digit PIN'}</span>
                            </button>

                            {u.role === 'employee' && (
                              <button
                                type="button"
                                onClick={() => handleToggleFreeSub(u)}
                                className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                                  u.subscriptionFreeOverride
                                    ? 'bg-emerald-50 border-emerald-600 text-emerald-800'
                                    : 'bg-emerald-700 border-emerald-700 text-white hover:bg-emerald-800'
                                }`}
                              >
                                {u.subscriptionFreeOverride
                                  ? isHi
                                    ? 'फ्री व लाइव सक्रिय ✓'
                                    : 'Free & Live Active ✓'
                                  : isHi
                                  ? 'फ्री / स्वीकृत करें (तुरंत लाइव)'
                                  : 'Make Free & Live'}
                              </button>
                            )}

                            {u.status === 'active' ? (
                              <button
                                type="button"
                                onClick={() => handleChangeUserStatus(u.id, 'blocked')}
                                className="min-h-[38px] px-3 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
                              >
                                {isHi ? 'अकाउंट रोकें / बंद करें' : 'Suspend / Block'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleChangeUserStatus(u.id, 'active')}
                                className="min-h-[38px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                {isHi ? 'स्वीकृत / सक्रिय करें (तुरंत लाइव)' : 'Approve / Activate (Go Live)'}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Inline Master Admin 4-digit PIN Reset Box */}
                        {resetTargetId === u.id && (
                          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-700">
                              {isHi ? 'नया 4-अंक पासवर्ड सेट करें:' : 'Set New 4-Digit PIN:'}
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={4}
                              value={newPinValue}
                              onChange={(e) => setNewPinValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
                              placeholder={isHi ? 'नया 4-अंक PIN' : 'New 4-digit PIN'}
                              className="w-28 min-h-[38px] px-3 rounded-lg border border-slate-300 font-mono text-sm tracking-widest bg-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleResetPin(u.id)}
                              className="min-h-[38px] px-4 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              {isHi ? 'सेव करें' : 'Save PIN'}
                            </button>
                          </div>
                        )}

                        {/* Admin-Only Private Docs & Bank/UPI/QR Inspection */}
                        {(u.bankUpi || u.privateDocs) && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
                            {u.bankUpi && (
                              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
                                <div className="font-bold text-slate-800">
                                  {isHi ? 'बैंक / UPI / QR विवरण (Admin दृश्य)' : 'Bank / UPI / QR (Admin View)'}
                                </div>
                                <div>UPI: <span className="font-mono">{u.bankUpi.upiId || '—'}</span></div>
                                <div>
                                  {isHi ? 'बैंक' : 'Bank'}: {u.bankUpi.bankName || '—'} · A/C:{' '}
                                  <span className="font-mono">{u.bankUpi.accountNumber || '—'}</span> · IFSC:{' '}
                                  <span className="font-mono">{u.bankUpi.ifsc || '—'}</span>
                                </div>
                              </div>
                            )}
                            {u.privateDocs && (u.privateDocs.aadhaarPhoto || u.privateDocs.drivingLicenseNo || u.privateDocs.vehicleNumber) && (
                              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                                <div className="font-bold text-amber-950">
                                  {isHi ? 'निजी सत्यापन दस्तावेज़ (ग्राहकों से छिपा)' : 'Private Verification Docs (Hidden from Customers)'}
                                </div>
                                {u.privateDocs.aadhaarPhoto && (
                                  <div className="space-y-1">
                                    <div className="text-[11px] font-semibold text-amber-900">
                                      {isHi ? 'आधार कार्ड फ़ोटो (केवल राइडर / डिलीवरी मैन — कोई नंबर नहीं)' : 'Aadhaar Card Photo (Rider / Delivery Man only)'}
                                    </div>
                                    <img
                                      src={u.privateDocs.aadhaarPhoto}
                                      alt={isHi ? 'आधार कार्ड फ़ोटो' : 'Aadhaar Card Photo'}
                                      className="w-40 h-24 object-cover rounded-lg border border-amber-300 bg-white"
                                    />
                                  </div>
                                )}
                                {(u.employeeCategory === 'vehicle_driver' || u.employeeCategory === 'delivery_partner') &&
                                  (u.privateDocs.drivingLicenseNo || u.privateDocs.vehicleNumber) && (
                                    <div>
                                      DL: <span className="font-mono">{u.privateDocs.drivingLicenseNo || '—'}</span> ·{' '}
                                      {isHi ? 'वाहन नं.' : 'Vehicle No'}:{' '}
                                      <span className="font-mono">{u.privateDocs.vehicleNumber || '—'}</span>
                                    </div>
                                  )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {/* TAB 3: SUBSCRIPTION CONTROL (FREE / ON / OFF + Category Rates) */}
      {data && adminTab === 'subscription' && (
        <form onSubmit={handleSaveSubscriptionConfig} className="rounded-2xl bg-white border border-slate-200 p-6 space-y-6">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {isHi ? 'कर्मचारी सदस्यता नियंत्रण (FREE / ON / OFF)' : 'Employee Subscription Control (FREE / ON / OFF)'}
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              {isHi
                ? 'FREE = सभी कर्मचारियों से शुल्क न लेना · ON = मासिक शुल्क सक्रिय · OFF = वसूली अस्थायी रूप से रोकना (जिससे किसी का अकाउंट अपने आप बंद नहीं होता)। ग्राहक हमेशा ₹0 मुफ्त व कमीशन 0%।'
                : 'FREE = no charges for any employee · ON = billing active · OFF = temporarily pause collection (never auto-blocks accounts). Customers always ₹0 & 0% commission.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {([
              ['FREE', isHi ? 'FREE — सभी के लिए मुफ्त' : 'FREE — Free for All'],
              ['ON', isHi ? 'ON — सदस्यता शुल्क चालू' : 'ON — Billing Active'],
              ['OFF', isHi ? 'OFF — वसूली रुकी (अकाउंट चालू रहेंगे)' : 'OFF — Paused (No Auto-Block)'],
            ] as const).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                onClick={() => setSubMode(m)}
                className={`min-h-[54px] px-4 py-3 rounded-xl border text-sm font-bold text-left cursor-pointer ${
                  subMode === m
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="max-w-xs">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {isHi ? 'डिफ़ॉल्ट मासिक शुल्क (₹)' : 'Default Monthly Fee (₹)'}
            </label>
            <input
              type="number"
              min={0}
              value={defaultFee}
              onChange={(e) => setDefaultFee(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 font-mono tabular-nums"
            />
          </div>

          <div>
            <div className="text-sm font-bold text-slate-900 mb-2">
              {isHi ? 'श्रेणी अनुसार मासिक शुल्क (₹)' : 'Per-Category Monthly Fee (₹)'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {EMPLOYEE_ROLES.map((r) => (
                <div key={r.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-800">
                    {isHi ? r.labelHi : r.labelEn}
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={catFees[r.id] ?? Number(defaultFee)}
                    onChange={(e) =>
                      setCatFees((prev) => ({ ...prev, [r.id]: Math.max(0, Number(e.target.value)) }))
                    }
                    className="w-20 min-h-[36px] px-2 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-right"
                  />
                </div>
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="min-h-[48px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm cursor-pointer"
          >
            {isHi ? 'सदस्यता सेटिंग्स सेव करें' : 'Save Subscription Policy'}
          </button>
        </form>
      )}

      {/* TAB 4: CATEGORIES & PENDING REQUESTS */}
      {data && adminTab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              {isHi ? 'नई श्रेणी अनुरोध (स्वीकृति / अस्वीकृति)' : 'User Category Requests'}
            </h2>
            {data.categoryRequests.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-6 text-sm text-slate-500">
                {isHi ? 'कोई अनुरोध नहीं है।' : 'No requests.'}
              </div>
            ) : (
              data.categoryRequests.map((req) => (
                <div
                  key={req.id}
                  className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-base font-bold text-slate-900">{req.requestedName}</div>
                    <div className="text-xs text-slate-500">
                      {req.requestedByName} {req.requestedByMobile ? `(${req.requestedByMobile})` : ''} ·{' '}
                      <span className="font-semibold uppercase">{req.status}</span>
                    </div>
                  </div>
                  {req.status === 'pending' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleReviewCatRequest(req.id, 'approved')}
                        className="min-h-[40px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>{isHi ? 'मंजूर करें' : 'Approve'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewCatRequest(req.id, 'rejected')}
                        className="min-h-[40px] px-4 rounded-xl bg-red-50 text-red-700 text-xs font-semibold cursor-pointer"
                      >
                        {isHi ? 'अस्वीकार' : 'Reject'}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}

            <h2 className="text-lg font-bold text-slate-900 pt-4">
              {isHi ? `सभी सक्रिय दुकान श्रेणियाँ (${data.categories.length})` : `All Live Categories (${data.categories.length})`}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {data.categories.map((cat) => (
                <div
                  key={cat.id}
                  className="rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm"
                >
                  <span className="font-medium text-slate-800 truncate">{cat.nameHi}</span>
                  {cat.isCustom && (
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(cat.id)}
                      className="text-red-600 hover:text-red-800 cursor-pointer"
                      title="Delete"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleAddCategory}
            className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
          >
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-700" />
              <span>{isHi ? 'सीधे नई श्रेणी जोड़ें' : 'Add Category Directly'}</span>
            </h3>
            <input
              type="text"
              required
              value={newCatHi}
              onChange={(e) => setNewCatHi(e.target.value)}
              placeholder={isHi ? 'हिंदी नाम (जैसे: चारा दुकान)' : 'Hindi Name'}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="text"
              value={newCatEn}
              onChange={(e) => setNewCatEn(e.target.value)}
              placeholder={isHi ? 'अंग्रेजी नाम (वैकल्पिक)' : 'English Name'}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="text"
              value={newCatDesc}
              onChange={(e) => setNewCatDesc(e.target.value)}
              placeholder={isHi ? 'बाहर दिखने वाला सैंपल विवरण' : 'Outside sample items description'}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-emerald-700 text-white font-semibold text-sm cursor-pointer"
            >
              {isHi ? 'श्रेणी जोड़ें' : 'Add Category'}
            </button>
          </form>
        </div>
      )}

      {/* TAB 5: ORDERS, COD SETTLEMENTS & COMPLAINTS */}
      {data && adminTab === 'orders' && (
        <div className="space-y-6">
          <div className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900">
              {isHi ? 'ऑर्डर और COD / UPI सेटलमेंट रिपोर्ट' : 'Orders & COD / UPI Settlement Report'}
            </h2>
            {data.orders.map((ord) => (
              <div
                key={ord.id}
                className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div>
                  <div className="font-mono text-xs text-slate-500">
                    {ord.receiptNo} · {ord.paymentMethod.toUpperCase()} · {ord.status.toUpperCase()}
                  </div>
                  <div className="font-bold text-slate-900">
                    {ord.shopName} ← {ord.customerName}
                  </div>
                  <div className="text-xs text-slate-600">
                    {isHi ? 'राशि' : 'Amount'}: ₹{ord.totalAmount} · {isHi ? 'कमीशन' : 'Commission'}: ₹0 ·{' '}
                    {isHi ? 'सेटलमेंट' : 'Settlement'}:{' '}
                    <span className="font-semibold text-emerald-800">{ord.settlementStatus}</span>
                    {ord.settlementTxnId ? ` (${ord.settlementTxnId})` : ''}
                  </div>
                </div>
                {ord.settlementStatus === 'pending_settlement' && (
                  <button
                    type="button"
                    onClick={() => handleSettleOrder(ord.id)}
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    {isHi ? 'दुकानदार को सेटल करें' : 'Settle to Shopkeeper'}
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-3 pt-4 border-t border-slate-200">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-orange-600" />
              <span>{isHi ? `शिकायत समाधान (${data.complaints.length})` : `Complaints (${data.complaints.length})`}</span>
            </h2>
            {data.complaints.length === 0 ? (
              <p className="text-sm text-slate-500">{isHi ? 'कोई लंबित शिकायत नहीं है।' : 'No complaints.'}</p>
            ) : (
              data.complaints.map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs text-slate-500">
                      {c.userName} ({c.userMobile}) · {c.status.toUpperCase()}
                    </div>
                    <div className="font-bold text-slate-900 text-sm">{c.subject}</div>
                    <div className="text-xs text-slate-600">{c.details}</div>
                  </div>
                  {c.status !== 'resolved' && (
                    <button
                      type="button"
                      onClick={() => handleResolveComplaint(c.id)}
                      className="min-h-[40px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      {isHi ? 'समाधान पूर्ण करें' : 'Mark Resolved'}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 6: AUDIT LOGS & LIMITED SUB-ADMIN */}
      {data && adminTab === 'audit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-700" />
              <span>{isHi ? 'ऑडिट लॉग (सभी महत्वपूर्ण बदलाव)' : 'Audit Log (All Critical Changes)'}</span>
            </h2>
            <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto">
              {data.auditLogs.map((log) => (
                <div key={log.id} className="py-3 space-y-0.5 text-xs">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="font-mono font-semibold text-slate-800">{log.action}</span>
                    <span className="font-mono tabular-nums">
                      {new Date(log.createdAt).toLocaleString('hi-IN')}
                    </span>
                  </div>
                  <div className="text-slate-700">{log.details}</div>
                  <div className="text-[11px] text-slate-400">
                    {log.actorName} ({log.actorRole})
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            {user.role === 'master_admin' && (
              <form
                onSubmit={handleCreateSubAdmin}
                className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
              >
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-emerald-700" />
                  <span>{isHi ? 'सीमित अधिकार वाला Sub-Admin जोड़ें' : 'Add Limited Sub-Admin'}</span>
                </h3>
                <input
                  type="text"
                  required
                  value={subAdminName}
                  onChange={(e) => setSubAdminName(e.target.value)}
                  placeholder={isHi ? 'Sub-Admin का नाम' : 'Sub-Admin Name'}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                />
                <input
                  type="tel"
                  required
                  maxLength={10}
                  value={subAdminMobile}
                  onChange={(e) => setSubAdminMobile(e.target.value.replace(/\D/g, ''))}
                  placeholder={isHi ? '10-अंक मोबाइल नंबर' : '10-digit mobile'}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                />
                <input
                  type="password"
                  required
                  maxLength={4}
                  value={subAdminPin}
                  onChange={(e) => setSubAdminPin(e.target.value.replace(/\D/g, ''))}
                  placeholder={isHi ? '4-अंक पासवर्ड (PIN)' : '4-digit PIN'}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono tracking-widest"
                />
                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {isHi ? 'Sub-Admin बनाएँ' : 'Create Sub-Admin'}
                </button>
              </form>
            )}

            <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Database className="w-4 h-4 text-emerald-700" />
                <span>{isHi ? 'स्थानीय डेटा व बैकअप सुरक्षा' : 'Local Store & Backup'}</span>
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isHi
                  ? 'DafaiBazaar (दफाई बाज़ार) बिना किसी बाहरी पेड डेटाबेस के स्थानीय स्थायी स्टोरेज पर चलता है। आप ऊपर "डेटा बैकअप (JSON)" बटन से कभी भी पूरा बैकअप डाउनलोड कर सकते हैं।'
                  : 'DafaiBazaar runs with zero-cost persistent local storage without external paid DB blockers. Download a full JSON backup anytime.'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
