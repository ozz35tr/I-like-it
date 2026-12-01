import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  User as UserIcon,
  X,
} from 'lucide-react';
import { GourmandLogo } from './GourmandLogo';

export type AuthModalMode = 'login' | 'register' | 'reset';

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthModalMode;
  unverifiedUser: User | null;
  signingInWithGoogle: boolean;
  onGoogleSignIn: () => Promise<boolean>;
  onEmailLogin: (email: string, password: string) => Promise<void>;
  onEmailRegister: (displayName: string, email: string, password: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
  onResendVerification: () => Promise<void>;
  onCheckVerification: () => Promise<boolean>;
  onSignOut: () => Promise<void>;
  externalError?: string | null;
  onClearExternalError?: () => void;
  onClose: () => void;
}

function GoogleIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.45c-.24 1.26-.96 2.33-2.04 3.04l3.3 2.56c1.92-1.77 3.03-4.38 3.03-7.48 0-.72-.06-1.41-.19-2.07H12z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.75 0 5.06-.91 6.75-2.46l-3.3-2.56c-.91.61-2.08.98-3.45.98-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A10.18 10.18 0 0 0 12 22z"
      />
      <path
        fill="#FBBC05"
        d="M6.3 13.76A6.1 6.1 0 0 1 5.98 12c0-.61.11-1.2.32-1.76V7.6H2.89A10.18 10.18 0 0 0 1.82 12c0 1.64.39 3.19 1.07 4.4l3.41-2.64z"
      />
      <path
        fill="#4285F4"
        d="M12 6.04c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3.01 14.74 2 12 2 8.02 2 4.58 4.28 2.89 7.6l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2z"
      />
    </svg>
  );
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = 'login',
  unverifiedUser,
  signingInWithGoogle,
  onGoogleSignIn,
  onEmailLogin,
  onEmailRegister,
  onPasswordReset,
  onResendVerification,
  onCheckVerification,
  onSignOut,
  externalError,
  onClearExternalError,
  onClose,
}) => {
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [checkingVerify, setCheckingVerify] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setLocalError(null);
    setLocalSuccess(null);
    setPassword('');
    setShowPassword(false);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !signingInWithGoogle) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, signingInWithGoogle, onClose]);

  if (!open) return null;

  const activeError = localError || externalError || null;
  const busy = submitting || signingInWithGoogle || checkingVerify || resendingVerify;

  const switchMode = (nextMode: AuthModalMode) => {
    setMode(nextMode);
    setLocalError(null);
    setLocalSuccess(null);
    onClearExternalError?.();
  };

  const handleGoogleClick = async () => {
    if (busy) return;
    setLocalError(null);
    setLocalSuccess(null);
    onClearExternalError?.();
    await onGoogleSignIn();
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Lütfen geçerli bir e-posta adresi girin.');
      return;
    }

    if (mode !== 'reset' && password.length < 6) {
      setLocalError('Şifre en az 6 karakter olmalıdır.');
      return;
    }

    setLocalError(null);
    setLocalSuccess(null);
    onClearExternalError?.();
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await onEmailLogin(cleanEmail, password);
      } else if (mode === 'register') {
        await onEmailRegister(displayName.trim(), cleanEmail, password);
        setLocalSuccess(
          'Hesabınız oluşturuldu ve doğrulama bağlantısı e-posta adresinize gönderildi.'
        );
      } else {
        await onPasswordReset(cleanEmail);
        setLocalSuccess(
          'Şifre sıfırlama bağlantısı e-posta adresinize gönderildi. Gelen kutunuzu ve spam klasörünü kontrol edin.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'İşlem tamamlanamadı.';
      setLocalError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckVerifyClick = async () => {
    if (busy) return;
    setLocalError(null);
    setLocalSuccess(null);
    setCheckingVerify(true);
    try {
      const verified = await onCheckVerification();
      if (!verified) {
        setLocalError(
          'E-posta henüz doğrulanmamış görünüyor. E-postanızdaki bağlantıya tıkladıktan sonra tekrar deneyin.'
        );
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Doğrulama durumu kontrol edilemedi.');
    } finally {
      setCheckingVerify(false);
    }
  };

  const handleResendVerifyClick = async () => {
    if (busy) return;
    setLocalError(null);
    setLocalSuccess(null);
    setResendingVerify(true);
    try {
      await onResendVerification();
      setLocalSuccess('Yeni doğrulama bağlantısı gönderildi. Lütfen gelen kutunuzu kontrol edin.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Doğrulama e-postası gönderilemedi.');
    } finally {
      setResendingVerify(false);
    }
  };

  const modalTitle = unverifiedUser
    ? 'E-posta Doğrulaması'
    : mode === 'register'
      ? 'Hesap Oluştur'
      : mode === 'reset'
        ? 'Şifremi Sıfırla'
        : 'Gurme Log’a Giriş Yap';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 dark:bg-black/70 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] bg-[var(--app-surface)] rounded-t-3xl sm:rounded-2xl border border-[var(--app-border)] shadow-2xl flex flex-col overflow-hidden">
        <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-zinc-600" />
        </div>

        <div className="px-5 py-3.5 border-b border-[var(--app-border)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <GourmandLogo className="w-7 h-7 shrink-0" />
            <h2
              id="auth-modal-title"
              className="text-base sm:text-lg font-semibold text-slate-900 dark:text-zinc-100 truncate"
            >
              {modalTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Kapat"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-[var(--app-surface-subtle)] disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
          {unverifiedUser ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/35 p-4 space-y-2">
                <div className="flex items-start gap-2.5">
                  <Mail className="w-5 h-5 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs leading-relaxed text-amber-950 dark:text-amber-100">
                    <p className="font-semibold text-sm">E-posta adresinizi doğrulayın</p>
                    <p>
                      <span className="font-semibold">{unverifiedUser.email}</span> adresine bir
                      doğrulama bağlantısı gönderdik. Ortak listeye mekân/yorum ekleyebilmek için
                      bağlantıya tıklayın.
                    </p>
                    <p className="text-amber-900/80 dark:text-amber-200/80">
                      İleti gelmediyse Spam / Gereksiz klasörünü de kontrol edebilirsiniz.
                    </p>
                  </div>
                </div>
              </div>

              {activeError && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{activeError}</span>
                </div>
              )}

              {localSuccess && (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-400/40 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{localSuccess}</span>
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => void handleCheckVerifyClick()}
                  disabled={busy}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {checkingVerify ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>Doğruladım, Devam Et</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleResendVerifyClick()}
                  disabled={busy}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-zinc-200 text-xs font-semibold hover:bg-[var(--app-surface-subtle)] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {resendingVerify ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>Doğrulama E-postasını Tekrar Gönder</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setLocalError(null);
                    setLocalSuccess(null);
                    void onSignOut();
                  }}
                  disabled={busy}
                  className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Çıkış Yap / Farklı Yöntem Seç</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
                Ortak lezzet listesine mekân veya yorum eklemek ve kişisel Gitmek İstiyorum
                listenizi tüm cihazlarınızda eşitlemek için tercih ettiğiniz yöntemle giriş yapın.
              </p>

              {/* Alternative 1: Google Sign-In */}
              <button
                type="button"
                onClick={() => void handleGoogleClick()}
                disabled={busy}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-slate-800 dark:text-zinc-100 text-sm font-semibold hover:bg-[var(--app-surface-subtle)] active:scale-[0.99] disabled:opacity-50 transition-all cursor-pointer shadow-2xs"
              >
                {signingInWithGoogle ? (
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <GoogleIcon className="w-4 h-4 shrink-0" />
                )}
                <span>Google ile Devam Et</span>
              </button>

              <div className="relative flex items-center py-0.5">
                <div className="flex-1 border-t border-[var(--app-border)]" />
                <span className="px-3 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                  veya e-posta &amp; şifre ile
                </span>
                <div className="flex-1 border-t border-[var(--app-border)]" />
              </div>

              {/* Alternative 2: Email & Password Tabs */}
              {mode !== 'reset' && (
                <div
                  role="tablist"
                  aria-label="E-posta hesap işlemi"
                  className="grid grid-cols-2 gap-1.5 p-1 bg-[var(--app-surface-subtle)] rounded-xl border border-[var(--app-border)]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'login'}
                    onClick={() => switchMode('login')}
                    className={`min-h-[40px] rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      mode === 'login'
                        ? 'bg-[var(--app-surface)] text-slate-900 dark:text-zinc-100 shadow-2xs'
                        : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    Giriş Yap
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'register'}
                    onClick={() => switchMode('register')}
                    className={`min-h-[40px] rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      mode === 'register'
                        ? 'bg-[var(--app-surface)] text-slate-900 dark:text-zinc-100 shadow-2xs'
                        : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    Kayıt Ol
                  </button>
                </div>
              )}

              {activeError && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-start gap-2 break-words"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{activeError}</span>
                </div>
              )}

              {localSuccess && (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-400/40 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{localSuccess}</span>
                </div>
              )}

              <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-3.5">
                {mode === 'register' && (
                  <div>
                    <label
                      htmlFor="auth-display-name"
                      className="block text-xs font-semibold text-slate-700 dark:text-zinc-200 mb-1"
                    >
                      Görünür Ad <span className="font-normal text-slate-500">(İsteğe bağlı)</span>
                    </label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-display-name"
                        type="text"
                        maxLength={60}
                        autoComplete="name"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Örn. Ayşe Yılmaz"
                        className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-base sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-200 mb-1"
                  >
                    E-posta Adresi
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="ornek@eposta.com"
                      className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-base sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>

                {mode !== 'reset' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="auth-password"
                        className="block text-xs font-semibold text-slate-700 dark:text-zinc-200"
                      >
                        Şifre
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => switchMode('reset')}
                          className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          Şifremi Unuttum
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={mode === 'register' ? 'En az 6 karakter' : '••••••••'}
                        className="w-full min-h-[44px] pl-9 pr-11 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-base sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-[var(--app-surface-subtle)] absolute right-1 top-1/2 -translate-y-1/2"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 active:scale-[0.99] disabled:opacity-50 transition-all cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {mode === 'register'
                      ? 'E-posta ile Kayıt Ol'
                      : mode === 'reset'
                        ? 'Sıfırlama Bağlantısı Gönder'
                        : 'E-posta ile Giriş Yap'}
                  </span>
                </button>

                {mode === 'reset' && (
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="w-full min-h-[40px] text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:underline cursor-pointer"
                  >
                    Giriş ekranına dön
                  </button>
                )}
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
