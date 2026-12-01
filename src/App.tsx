import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BadgeTurkishLira,
  Bookmark,
  CloudUpload,
  Compass,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  MoreVertical,
  Navigation,
  Plus,
  Search,
  Star,
  ThumbsUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { AddPlaceModal, type SelectExistingPlaceOptions } from './components/AddPlaceModal';
import { AuthModal, type AuthModalMode } from './components/AuthModal';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { GourmandLogo } from './components/GourmandLogo';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlaceCard } from './components/PlaceCard';
import { PlaceDetailSheet } from './components/PlaceDetailSheet';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { auth, formatFriendlyFirestoreError, googleProvider } from './lib/firebase';
import { isInAppBrowser } from './lib/googleIdentity';
import { applyTheme, getStoredTheme, type AppTheme } from './lib/theme';
import {
  clearLegacyLocalDatabase,
  exportDatabaseBackup as exportLocalBackup,
  listPlaces as listLocalIndexedDbPlaces,
} from './lib/localDb';
import {
  haversineDistanceKm,
  matchesDetectedArea,
  matchesMultiWordQuery,
  normalizeTurkishSearchText,
  reverseGeocodeArea,
} from './lib/mapsLink';
import { sharePlaceDetails } from './lib/sharePlace';
import {
  clearFirestoreReadCaches,
  exportBackup,
  importBackup,
  migrateLegacyHamburgerCategories,
  removePlace,
  subscribeHiddenWishlistIds,
  subscribeLikedReviewKeys,
  subscribeUserOrLocalPlaces,
  subscribeUserWishlistPlaceIds,
  syncUserWishlistToShared,
  toggleExistingPlaceWishlist,
  togglePlaceCardLike,
  toggleReviewLike,
  toggleWishlistPlaceHidden,
  type CloudActor,
} from './lib/placeRepository';
import {
  countLegacyPersonalCloudPlaces,
  findUserReviewedPlaceIds,
  importBackupToFirestore,
  migrateLegacyPersonalCloudToShared,
  resolveSafeAuthorName,
  type UserReviewLookupCacheEntry,
} from './lib/placesService';
import {
  PRODUCT_TYPE_PRESETS,
  getCategoryLabel,
  type PlaceItem,
  type ReviewItem,
  type SortDirection,
  type SortField,
} from './types/place';

type ListStatusFilter = 'visited' | 'wishlist' | 'hidden';
type VisitedOwnerFilter = 'all' | 'visited_only' | 'wishlist_only' | 'mine' | 'others';

const GOOGLE_REDIRECT_PENDING_KEY = 'gurme_google_redirect_pending_v1';

function hasFreshGoogleRedirectPending(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || Date.now() - ts > 90000) {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function setGoogleRedirectPending(pending: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (pending) {
      window.sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, String(Date.now()));
    } else {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function formatAuthErrorMessage(err: unknown): string {
  const code = (err as { code?: string } | null)?.code || '';
  const msg = err instanceof Error ? err.message : String(err || '');

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Giriş penceresi kapatıldı. Devam etmek için tekrar deneyin.';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return `Bu site adresi (${host}) Firebase Yetkili Alan Adları (Authorized domains) listesinde ekli değil.`;
  }
  if (code === 'auth/email-already-in-use') {
    return 'Bu e-posta adresi zaten kayıtlı. Giriş Yap sekmesinden şifrenizle giriş yapabilirsiniz.';
  }
  if (code === 'auth/invalid-email') {
    return 'Geçerli bir e-posta adresi girin.';
  }
  if (code === 'auth/weak-password') {
    return 'Şifreniz en az 6 karakter uzunluğunda olmalıdır.';
  }
  if (
    code === 'auth/user-not-found' ||
    code === 'auth/wrong-password' ||
    code === 'auth/invalid-credential'
  ) {
    return 'E-posta adresi veya şifre hatalı.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'E-posta & Şifre girişi Firebase Console üzerinden henüz etkinleştirilmemiş.';
  }
  if (code === 'auth/user-disabled') {
    return 'Bu kullanıcı hesabı devre dışı bırakılmış.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'Bu e-posta adresi başka bir giriş yöntemiyle (ör. Google) kayıtlı. Google ile Giriş Yap seçeneğini kullanabilirsiniz.';
  }
  if (code === 'auth/network-request-failed') {
    return 'İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.';
  }
  if (
    /Requested action is invalid|missing initial state|missing-or-invalid-nonce|invalid-action-code/i.test(
      `${code} ${msg}`
    )
  ) {
    return 'Mobil tarayıcı çerez/depolama kısıtlaması nedeniyle yönlendirme tamamlanamadı. Sayfayı Safari veya Chrome üzerinden doğrudan açıp tekrar deneyin.';
  }
  if (isInAppBrowser()) {
    return 'Google, uygulama içi tarayıcılardan (WhatsApp/Instagram vb.) girişe izin vermiyor. Bağlantıyı Safari veya Chrome ile açın veya E-posta & Şifre ile giriş yapın.';
  }
  return msg ? `Giriş yapılamadı: ${msg}` : 'Giriş yapılamadı.';
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authLoadingStage, setAuthLoadingStage] = useState<
    'idle' | 'google-completing' | 'google-redirecting'
  >(() => (hasFreshGoogleRedirectPending() ? 'google-completing' : 'idle'));
  const [showCancelAuthOverlay, setShowCancelAuthOverlay] = useState(false);
  const [authRevision, setAuthRevision] = useState(0);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [checkingVerificationBanner, setCheckingVerificationBanner] = useState(false);

  const [allPlaces, setAllPlaces] = useState<PlaceItem[]>([]);
  const [loadingPlaces, setLoadingPlaces] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<ListStatusFilter>('visited');
  const [visitedOwnerFilter, setVisitedOwnerFilter] = useState<VisitedOwnerFilter>('all');
  const [productFilter, setProductFilter] = useState<string>('all');
  const [regionFilter, setRegionFilter] = useState<string>('all');

  const [hiddenWishlistIds, setHiddenWishlistIds] = useState<string[]>([]);
  const optimisticHiddenOverridesRef = useRef<Map<string, boolean>>(new Map());
  const [myWishlistPlaceIds, setMyWishlistPlaceIds] = useState<Set<string>>(() => new Set());
  const [myReviewedPlaceIds, setMyReviewedPlaceIds] = useState<Set<string>>(() => new Set());
  const [likedReviewKeys, setLikedReviewKeys] = useState<string[]>([]);
  const userReviewCacheRef = useRef<Map<string, UserReviewLookupCacheEntry>>(new Map());

  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [detectedUserArea, setDetectedUserArea] = useState<string | null>(null);
  const [locatingUser, setLocatingUser] = useState(false);
  const [bestInAreaActive, setBestInAreaActive] = useState(false);
  const [locatingBestInArea, setLocatingBestInArea] = useState(false);

  const [sortField, setSortField] = useState<SortField>('date');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const [detailPlace, setDetailPlace] = useState<PlaceItem | null>(null);
  const [detailDraftOptions, setDetailDraftOptions] = useState<SelectExistingPlaceOptions | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [togglingWishlistId, setTogglingWishlistId] = useState<string | null>(null);
  const [likingPlaceId, setLikingPlaceId] = useState<string | null>(null);
  const [likingReviewId, setLikingReviewId] = useState<string | null>(null);
  const [localLegacyCount, setLocalLegacyCount] = useState(0);
  const [legacyCloudCount, setLegacyCloudCount] = useState(0);
  const [migratingLegacy, setMigratingLegacy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [userAvatarError, setUserAvatarError] = useState(false);
  const [activeInfoTip, setActiveInfoTip] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingDeletePlace, setPendingDeletePlace] = useState<{
    placeId: string;
    name: string;
    isWishlist: boolean;
  } | null>(null);
  const [deletingPlace, setDeletingPlace] = useState(false);
  const [deletePlaceError, setDeletePlaceError] = useState<string | null>(null);
  const [theme, setTheme] = useState<AppTheme>(() => getStoredTheme());

  useEffect(() => {
    applyTheme(theme, true);
  }, [theme]);

  const activeAuthUser =
    auth.currentUser && user && auth.currentUser.uid === user.uid ? auth.currentUser : user;
  const authUid = activeAuthUser?.uid ?? null;
  const authDisplayNameRaw =
    activeAuthUser?.displayName ||
    activeAuthUser?.providerData?.find((p) => p?.displayName?.trim())?.displayName ||
    '';
  const authEmail = activeAuthUser?.email ?? null;
  const isEmailVerified = Boolean(activeAuthUser?.emailVerified);
  const unverifiedUser = activeAuthUser && !isEmailVerified ? activeAuthUser : null;

  const loggedInDisplayName = useMemo(() => {
    if (!authUid) return '';
    return resolveSafeAuthorName(authDisplayNameRaw, authEmail);
  }, [authUid, authDisplayNameRaw, authEmail, authRevision]);

  const actor: CloudActor | null = useMemo(
    () =>
      authReady && authUid && isEmailVerified
        ? {
            uid: authUid,
            authorName: loggedInDisplayName,
          }
        : null,
    [authReady, authUid, isEmailVerified, loggedInDisplayName]
  );

  const infoTipContent = useMemo<Record<string, { title: string; text: string }>>(
    () => ({
      'tab:visited': {
        title: 'Tüm Mekanlar',
        text: 'Ortak listedeki gidilen, gidilecek ve gizlediğiniz tüm mekânları kartlar halinde gösterir.',
      },
      'tab:wishlist': {
        title: 'Gitmek İstiyorum',
        text: 'Yalnızca kendi Gitmek İstiyorum listenize eklediğiniz (gizlenmemiş) mekânları listeler.',
      },
      'tab:hidden': {
        title: 'Gizlediklerim',
        text: 'Gitmek İstiyorum listenizden gizlediğiniz kayıtları tutar; dilediğinizde tekrar görünür yapabilirsiniz.',
      },
      'sub:all': {
        title: 'Hepsi',
        text: actor
          ? 'Gidilenler, gidilecekler ve gizlediğiniz mekânlar dahil ortak listedeki tüm kayıtları gösterir.'
          : 'Ortak listedeki tüm mekânları gösterir.',
      },
      'sub:visited_only': {
        title: actor ? 'Lezzet Noktalarım' : 'Lezzet Noktaları',
        text: 'Topluluk tarafından gidilip puanlanmış ve değerlendirilmiş tüm lezzet noktalarını listeler.',
      },
      'sub:wishlist_only': {
        title: 'Gitmek İstediklerim',
        text: 'Sizin Gitmek İstiyorum listenize eklediğiniz (gizlenmemiş) mekânları süzer.',
      },
      'sub:mine': {
        title: 'Gittiklerim',
        text: 'Sizin eklediğiniz veya bizzat puan ve yorum bıraktığınız gidilmiş mekânları gösterir.',
      },
      'sub:others': {
        title: 'Keşfet',
        text: 'Diğer kullanıcıların gidip puanladığı, sizin henüz eklemediğiniz veya değerlendirmediğiniz yeni mekânları gösterir.',
      },
      'action:near': {
        title: 'Yakınımdakiler',
        text: 'Cihazınızın konumunu kullanarak koordinatı kayıtlı mekânları size olan uzaklığına göre yakından uzağa sıralar.',
      },
      'action:best': {
        title: 'Bölgenin En İyileri',
        text: 'Bulunduğunuz veya seçtiğiniz bölgedeki en yüksek yıldızlı mekânları üst sıralara taşır.',
      },
      legend: {
        title: 'Kart Renkleri ve İkonlar',
        text: 'Mavi kartlar (onay ikonu) gittiğiniz/puanladığınız mekânları, turuncu kartlar (yer imi ikonu) gitmek istediklerinizi, gri kartlar (gizli göz ikonu) gizlediklerinizi, nötr kartlar ise henüz değerlendirmediğiniz keşfet mekânlarını gösterir.',
      },
    }),
    [actor]
  );

  const toggleInfoTip = (key: string) => {
    setActiveInfoTip((prev) => (prev === key ? null : key));
  };

  useEffect(() => {
    if (!activeInfoTip) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveInfoTip(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) {
        setActiveInfoTip(null);
        return;
      }
      if (
        target.closest('[data-info-tip-panel="true"]') ||
        target.closest('[data-info-tip-trigger]')
      ) {
        return;
      }
      setActiveInfoTip(null);
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [activeInfoTip]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) {
        setMobileMenuOpen(false);
        return;
      }
      if (target.closest('[data-mobile-menu="true"]')) return;
      setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    setUserAvatarError(false);
  }, [user?.photoURL]);

  useEffect(() => {
    const hadRedirectPending = hasFreshGoogleRedirectPending();
    void getRedirectResult(auth, browserPopupRedirectResolver)
      .then((res) => {
        if (res?.user) {
          setAuthModalOpen(false);
          setNotice('Google hesabınızla giriş yapıldı!');
          window.setTimeout(() => setNotice(null), 2600);
        }
      })
      .catch((err) => {
        if (err) {
          setAuthError(formatAuthErrorMessage(err));
        }
      })
      .finally(() => {
        if (hadRedirectPending) {
          setGoogleRedirectPending(false);
          setAuthLoadingStage((prev) => (prev === 'google-completing' ? 'idle' : prev));
        }
      });

    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setAuthRevision((r) => r + 1);
      if (nextUser) {
        setGoogleRedirectPending(false);
        setAuthLoadingStage('idle');
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (authLoadingStage === 'idle') {
      setShowCancelAuthOverlay(false);
      return;
    }
    const cancelRevealTimer = window.setTimeout(() => {
      setShowCancelAuthOverlay(true);
    }, 3500);
    const hardTimeoutTimer = window.setTimeout(() => {
      setGoogleRedirectPending(false);
      setAuthLoadingStage('idle');
    }, 10000);
    return () => {
      window.clearTimeout(cancelRevealTimer);
      window.clearTimeout(hardTimeoutTimer);
    };
  }, [authLoadingStage]);

  const handleCheckVerification = useCallback(async (silent = false): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    try {
      await current.reload();
      if (auth.currentUser?.emailVerified) {
        await auth.currentUser.getIdToken(true);
        setUser(auth.currentUser);
        setAuthRevision((r) => r + 1);
        setAuthModalOpen(false);
        setAuthError(null);
        setNotice('E-posta adresiniz doğrulandı! Ortak liste ve kişisel listeniz aktif.');
        window.setTimeout(() => setNotice(null), 3200);
        return true;
      }
      setAuthRevision((r) => r + 1);
      return false;
    } catch (err) {
      if (!silent) {
        throw new Error(formatAuthErrorMessage(err));
      }
      return false;
    }
  }, []);

  useEffect(() => {
    if (!unverifiedUser) return;
    const onCheckNow = () => {
      if (document.visibilityState === 'hidden') return;
      void handleCheckVerification(true);
    };
    window.addEventListener('focus', onCheckNow);
    document.addEventListener('visibilitychange', onCheckNow);
    return () => {
      window.removeEventListener('focus', onCheckNow);
      document.removeEventListener('visibilitychange', onCheckNow);
    };
  }, [unverifiedUser, handleCheckVerification]);

  const lastUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!authReady) {
      return;
    }

    const prevUid = lastUidRef.current;
    const currentUid = actor?.uid ?? null;
    const uidChanged = prevUid !== currentUid;
    lastUidRef.current = currentUid;

    if (uidChanged) {
      optimisticHiddenOverridesRef.current.clear();
      userReviewCacheRef.current.clear();
      setMyReviewedPlaceIds(new Set());
      setMyWishlistPlaceIds(new Set());
      setLikedReviewKeys([]);
      if (prevUid !== null) {
        clearFirestoreReadCaches();
      }
    }

    setLoadingPlaces(true);
    setSyncError(null);

    const unsubPlaces = subscribeUserOrLocalPlaces(
      actor,
      (places) => {
        setAllPlaces(places);
        setLoadingPlaces(false);
      },
      (err) => {
        setLoadingPlaces(false);
        setSyncError(
          formatFriendlyFirestoreError(err, 'Veriler yüklenirken bir hata oluştu.')
        );
      }
    );

    if (!actor) {
      setStatusFilter('visited');
      setVisitedOwnerFilter('all');
      setHiddenWishlistIds([]);
      setMyWishlistPlaceIds(new Set());
      setLikedReviewKeys([]);
      setActiveInfoTip((prev) =>
        prev === 'legend' || prev?.startsWith('tab:') || prev?.startsWith('sub:') ? null : prev
      );
    }

    const unsubHidden = subscribeHiddenWishlistIds(
      actor,
      (serverIds) => {
        const merged = new Set(serverIds);
        optimisticHiddenOverridesRef.current.forEach((shouldHide, placeId) => {
          if (shouldHide) merged.add(placeId);
          else merged.delete(placeId);
        });
        setHiddenWishlistIds(Array.from(merged));
      },
      (err) => {
        setNotice(
          formatFriendlyFirestoreError(err, 'Gizlenen Gitmek İstiyorum tercihiniz yüklenemedi.')
        );
      }
    );

    const unsubWishlistIds = subscribeUserWishlistPlaceIds(actor, (ids) => {
      setMyWishlistPlaceIds(ids);
    });

    const unsubLikedKeys = subscribeLikedReviewKeys(actor, (keys) => {
      setLikedReviewKeys(keys);
    });

    if (actor) {
      void syncUserWishlistToShared(actor.uid, actor.authorName);
      void migrateLegacyHamburgerCategories(actor.uid);

      void listLocalIndexedDbPlaces()
        .then((localItems) => {
          setLocalLegacyCount(localItems.length);
        })
        .catch(() => {
          setLocalLegacyCount(0);
        });

      void countLegacyPersonalCloudPlaces(actor.uid)
        .then((count) => {
          setLegacyCloudCount(count);
        })
        .catch(() => {
          setLegacyCloudCount(0);
        });
    } else {
      setLocalLegacyCount(0);
      setLegacyCloudCount(0);
    }

    return () => {
      unsubPlaces();
      unsubHidden();
      unsubWishlistIds();
      unsubLikedKeys();
    };
  }, [authReady, actor]);

  useEffect(() => {
    if (!actor) {
      setMyReviewedPlaceIds(new Set());
      return;
    }

    let cancelled = false;
    void findUserReviewedPlaceIds(actor.uid, allPlaces, userReviewCacheRef.current, {
      fetchMissing: true,
    }).then((ids) => {
      if (!cancelled) {
        setMyReviewedPlaceIds(ids);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [actor, allPlaces]);

  const hiddenWishlistSet = useMemo(() => new Set(hiddenWishlistIds), [hiddenWishlistIds]);
  const wishlistPlaceIdSet = myWishlistPlaceIds;
  const { likedPlaceIdSet, likedReviewIdSet } = useMemo(() => {
    const placeSet = new Set<string>();
    const reviewSet = new Set<string>();
    for (const key of likedReviewKeys) {
      const sep = key.indexOf(':');
      if (sep <= 0) continue;
      placeSet.add(key.slice(0, sep));
      reviewSet.add(key.slice(sep + 1));
    }
    return { likedPlaceIdSet: placeSet, likedReviewIdSet: reviewSet };
  }, [likedReviewKeys]);

  const liveDetailPlace = useMemo(() => {
    if (!detailPlace) return null;
    const detailIsWish = detailPlace.visitStatus === 'wishlist' && detailPlace.reviewCount === 0;
    return (
      allPlaces.find(
        (p) =>
          p.id === detailPlace.id &&
          (p.visitStatus === 'wishlist' && p.reviewCount === 0) === detailIsWish
      ) ||
      allPlaces.find((p) => p.id === detailPlace.id) ||
      null
    );
  }, [allPlaces, detailPlace]);

  const deepLinkHandledRef = useRef(false);

  useEffect(() => {
    if (deepLinkHandledRef.current || loadingPlaces || allPlaces.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const sharedPlaceId = params.get('place');
    if (!sharedPlaceId) {
      deepLinkHandledRef.current = true;
      return;
    }
    const matched = allPlaces.find(
      (p) => p.id === sharedPlaceId && (actor || (p.hiddenByCount ?? 0) === 0)
    );
    if (matched) {
      deepLinkHandledRef.current = true;
      setDetailPlace(matched);
    }
  }, [allPlaces, loadingPlaces, actor]);

  useEffect(() => {
    const hasOverlayOpen =
      showAddModal || authModalOpen || Boolean(liveDetailPlace) || Boolean(pendingDeletePlace);
    if (!hasOverlayOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [showAddModal, authModalOpen, liveDetailPlace, pendingDeletePlace]);

  const handleCloseDetailPlace = () => {
    setDetailPlace(null);
    setDetailDraftOptions(null);
    if (typeof window !== 'undefined' && window.location.search.includes('place=')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('place');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const handleConfirmDeletePlace = async () => {
    if (!pendingDeletePlace || deletingPlace) return;
    setDeletingPlace(true);
    setDeletePlaceError(null);
    try {
      await removePlace(actor, pendingDeletePlace.placeId, pendingDeletePlace.isWishlist);
      const deletedName = pendingDeletePlace.name;
      setPendingDeletePlace(null);
      setNotice(`${deletedName} listeden silindi.`);
      window.setTimeout(() => setNotice(null), 2600);
    } catch (err) {
      setDeletePlaceError(formatFriendlyFirestoreError(err, 'Mekan silinemedi.'));
    } finally {
      setDeletingPlace(false);
    }
  };

  const handleSharePlace = async (sourcePlace: PlaceItem) => {
    const result = await sharePlaceDetails(sourcePlace);
    if (result === 'copied') {
      setNotice(`${sourcePlace.name} bilgileri panoya kopyalandı.`);
      window.setTimeout(() => setNotice(null), 2600);
    } else if (result === 'unsupported') {
      setNotice('Bu tarayıcıda paylaşım desteklenmiyor.');
      window.setTimeout(() => setNotice(null), 3000);
    }
  };

  const openAuthModal = (mode: AuthModalMode = 'login') => {
    setAuthError(null);
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleTogglePlaceWishlist = async (sourcePlace: PlaceItem) => {
    if (!actor) {
      setNotice(
        unverifiedUser
          ? 'Gitmek İstiyorum listenize eklemek için önce e-posta doğrulamasını tamamlayın.'
          : 'Gitmek İstiyorum listenize eklemek için giriş yapın.'
      );
      window.setTimeout(() => setNotice(null), 3200);
      openAuthModal('login');
      return;
    }
    if (togglingWishlistId === sourcePlace.id) return;
    const currentlyInWishlist = wishlistPlaceIdSet.has(sourcePlace.id);
    setTogglingWishlistId(sourcePlace.id);
    try {
      await toggleExistingPlaceWishlist(actor, sourcePlace, !currentlyInWishlist);
      if (!currentlyInWishlist && hiddenWishlistSet.has(sourcePlace.id)) {
        await handleToggleHiddenWishlist(sourcePlace.id, false);
      }
      setNotice(
        currentlyInWishlist
          ? `${sourcePlace.name} Gitmek İstiyorum listenizden çıkarıldı.`
          : `${sourcePlace.name} Gitmek İstiyorum listenize eklendi.`
      );
      window.setTimeout(() => setNotice(null), 2600);
    } catch (err) {
      setNotice(
        formatFriendlyFirestoreError(err, 'Gitmek İstiyorum listesi güncellenemedi.')
      );
      window.setTimeout(() => setNotice(null), 4000);
    } finally {
      setTogglingWishlistId((prev) => (prev === sourcePlace.id ? null : prev));
    }
  };

  const handleToggleHiddenWishlist = async (placeId: string, hide: boolean) => {
    optimisticHiddenOverridesRef.current.set(placeId, hide);
    setHiddenWishlistIds((prev) => {
      const next = new Set(prev);
      if (hide) next.add(placeId);
      else next.delete(placeId);
      return Array.from(next);
    });

    try {
      const committedIds = await toggleWishlistPlaceHidden(actor, placeId, hide);
      if (optimisticHiddenOverridesRef.current.get(placeId) === hide) {
        optimisticHiddenOverridesRef.current.delete(placeId);
      }
      const merged = new Set(committedIds);
      optimisticHiddenOverridesRef.current.forEach((shouldHide, pendingId) => {
        if (shouldHide) merged.add(pendingId);
        else merged.delete(pendingId);
      });
      setHiddenWishlistIds(Array.from(merged));
      setNotice(
        hide
          ? 'Kayıt yalnızca sizin Gitmek İstiyorum listenizde gizlendi.'
          : 'Kayıt tekrar Gitmek İstiyorum listenizde gösteriliyor.'
      );
      window.setTimeout(() => setNotice(null), 2600);
    } catch (err) {
      if (optimisticHiddenOverridesRef.current.get(placeId) === hide) {
        optimisticHiddenOverridesRef.current.delete(placeId);
      }
      setHiddenWishlistIds((prev) => {
        const reverted = new Set(prev);
        if (hide) reverted.delete(placeId);
        else reverted.add(placeId);
        return Array.from(reverted);
      });
      setNotice(formatFriendlyFirestoreError(err, 'Gizleme tercihi kaydedilemedi.'));
      window.setTimeout(() => setNotice(null), 3500);
    }
  };

  const handleTogglePlaceCardLike = async (targetPlace: PlaceItem) => {
    if (!actor) {
      setNotice(
        unverifiedUser
          ? 'Yorumları beğenmek için önce e-posta doğrulamasını tamamlayın.'
          : 'Yorumları beğenmek için giriş yapın.'
      );
      window.setTimeout(() => setNotice(null), 3200);
      openAuthModal('login');
      return;
    }
    if (likingPlaceId === targetPlace.id) return;

    setLikingPlaceId(targetPlace.id);
    try {
      const result = await togglePlaceCardLike(actor, targetPlace, likedReviewKeys);
      setNotice(
        result.liked
          ? `${targetPlace.name} yorumunu beğendiniz.`
          : `${targetPlace.name} beğeniniz kaldırıldı.`
      );
      window.setTimeout(() => setNotice(null), 2200);
    } catch (err) {
      setNotice(formatFriendlyFirestoreError(err, 'Beğeni güncellenemedi.'));
      window.setTimeout(() => setNotice(null), 3500);
    } finally {
      setLikingPlaceId((prev) => (prev === targetPlace.id ? null : prev));
    }
  };

  const handleToggleReviewLike = async (placeId: string, review: ReviewItem) => {
    if (!actor) {
      setNotice(
        unverifiedUser
          ? 'Yorumları beğenmek için önce e-posta doğrulamasını tamamlayın.'
          : 'Yorumları beğenmek için giriş yapın.'
      );
      window.setTimeout(() => setNotice(null), 3200);
      openAuthModal('login');
      return;
    }
    if (review.ownerId === actor.uid) {
      setNotice('Kendi yorumunuzu beğenemezsiniz.');
      window.setTimeout(() => setNotice(null), 2600);
      return;
    }
    if (likingReviewId === review.id) return;

    setLikingReviewId(review.id);
    try {
      const result = await toggleReviewLike(actor, placeId, review.id);
      setNotice(
        result.liked
          ? `${review.authorName} yorumunu beğendiniz.`
          : 'Yorum beğeniniz kaldırıldı.'
      );
      window.setTimeout(() => setNotice(null), 2200);
    } catch (err) {
      setNotice(formatFriendlyFirestoreError(err, 'Beğeni güncellenemedi.'));
      window.setTimeout(() => setNotice(null), 3500);
    } finally {
      setLikingReviewId((prev) => (prev === review.id ? null : prev));
    }
  };

  const resolveAndStoreUserArea = async (lat: number, lng: number): Promise<string> => {
    const area = await reverseGeocodeArea(lat, lng);
    if (area) {
      setDetectedUserArea(area);
      return area;
    }
    return '';
  };

  const handleToggleNearMe = () => {
    if (userCoords && !bestInAreaActive) {
      setUserCoords(null);
      setDetectedUserArea(null);
      if (sortField === 'distance') {
        setSortField('date');
        setSortDir('desc');
      }
      return;
    }

    if (userCoords && bestInAreaActive) {
      setBestInAreaActive(false);
      setSortField('distance');
      setSortDir('asc');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setNotice('Tarayıcınız konum servisini desteklemiyor; arama kutusuna semt/ilçe yazabilirsiniz.');
      window.setTimeout(() => setNotice(null), 3500);
      return;
    }

    setLocatingUser(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setUserCoords({ lat: latitude, lng: longitude });
        setBestInAreaActive(false);
        setSortField('distance');
        setSortDir('asc');
        setLocatingUser(false);
        void resolveAndStoreUserArea(latitude, longitude);
        setNotice('Konumunuz alındı; koordinatlı mekanlar yakınlığa göre sıralandı.');
        window.setTimeout(() => setNotice(null), 3000);
      },
      () => {
        setLocatingUser(false);
        setNotice('Konum izni alınamadı. Arama kutusuna veya Bölge filtresine semt/ilçe yazabilirsiniz.');
        window.setTimeout(() => setNotice(null), 3500);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleToggleBestInArea = () => {
    if (bestInAreaActive) {
      setBestInAreaActive(false);
      if (sortField === 'rating') {
        setSortField(userCoords ? 'distance' : 'date');
        setSortDir(userCoords ? 'asc' : 'desc');
      }
      return;
    }

    const activateWithCoords = async (lat: number, lng: number) => {
      setBestInAreaActive(true);
      setSortField('rating');
      setSortDir('desc');
      if (statusFilter === 'wishlist' || statusFilter === 'hidden') {
        setStatusFilter('visited');
      }
      const resolvedArea = detectedUserArea || (await resolveAndStoreUserArea(lat, lng));
      setNotice(
        resolvedArea
          ? `${resolvedArea} bölgesindeki en yüksek yıldızlı mekanlar gösteriliyor.`
          : 'Konumunuzdaki en yüksek yıldızlı mekanlar gösteriliyor.'
      );
      window.setTimeout(() => setNotice(null), 3200);
    };

    if (userCoords) {
      void activateWithCoords(userCoords.lat, userCoords.lng);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setBestInAreaActive(true);
      setSortField('rating');
      setSortDir('desc');
      if (statusFilter === 'wishlist' || statusFilter === 'hidden') setStatusFilter('visited');
      setNotice('Konum servisi kullanılamıyor; mevcut görünümdeki en yüksek puanlı yerler sıralandı.');
      window.setTimeout(() => setNotice(null), 3500);
      return;
    }

    setLocatingBestInArea(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setUserCoords({ lat: latitude, lng: longitude });
        setLocatingBestInArea(false);
        void activateWithCoords(latitude, longitude);
      },
      () => {
        setLocatingBestInArea(false);
        setBestInAreaActive(true);
        setSortField('rating');
        setSortDir('desc');
        if (statusFilter === 'wishlist' || statusFilter === 'hidden') setStatusFilter('visited');
        setNotice(
          'Konum izni alınamadı; Bölge seçerek veya listedeki en yüksek yıldızlı yerlerden devam edebilirsiniz.'
        );
        window.setTimeout(() => setNotice(null), 3500);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleGoogleCredentialSignIn = async (idToken: string): Promise<void> => {
    setSigningIn(true);
    setAuthLoadingStage('google-completing');
    setAuthError(null);
    try {
      const credential = GoogleAuthProvider.credential(idToken);
      await signInWithCredential(auth, credential);
      setAuthModalOpen(false);
      setNotice('Google hesabınızla giriş yapıldı!');
      window.setTimeout(() => setNotice(null), 2600);
    } catch (err) {
      const friendly = formatAuthErrorMessage(err);
      setAuthError(friendly);
      throw new Error(friendly);
    } finally {
      setSigningIn(false);
      setAuthLoadingStage('idle');
    }
  };

  const handleGoogleSignIn = async (): Promise<boolean> => {
    if (isInAppBrowser()) {
      setAuthError(
        'Google, uygulama içi tarayıcılardan (WhatsApp/Instagram vb.) girişe izin vermiyor. Sağ alttan/üstten Safari veya Chrome ile açın ya da E-posta & Şifre yöntemini kullanın.'
      );
      return false;
    }

    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
      setAuthModalOpen(false);
      return true;
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          setGoogleRedirectPending(true);
          setAuthLoadingStage('google-redirecting');
          await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
          return true;
        } catch (redirectErr) {
          setGoogleRedirectPending(false);
          setAuthLoadingStage('idle');
          setAuthError(formatAuthErrorMessage(redirectErr));
          return false;
        }
      } else {
        setAuthError(formatAuthErrorMessage(err));
        return false;
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailLogin = async (email: string, password: string): Promise<void> => {
    setAuthError(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      if (cred.user.emailVerified) {
        setAuthModalOpen(false);
        setNotice('Giriş yapıldı! Hoş geldiniz.');
        window.setTimeout(() => setNotice(null), 2600);
      } else {
        setAuthRevision((r) => r + 1);
      }
    } catch (err) {
      throw new Error(formatAuthErrorMessage(err));
    }
  };

  const handleEmailRegister = async (
    displayName: string,
    email: string,
    password: string
  ): Promise<void> => {
    setAuthError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      const cleanName = displayName.trim().slice(0, 60);
      if (cleanName) {
        try {
          await updateProfile(cred.user, { displayName: cleanName });
        } catch {
          // Display name update is non-blocking
        }
      }
      await sendEmailVerification(cred.user);
      try {
        await cred.user.reload();
      } catch {
        // Non-blocking
      }
      setUser(auth.currentUser ?? cred.user);
      setAuthRevision((r) => r + 1);
    } catch (err) {
      throw new Error(formatAuthErrorMessage(err));
    }
  };

  const handlePasswordReset = async (email: string): Promise<void> => {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (err) {
      throw new Error(formatAuthErrorMessage(err));
    }
  };

  const handleResendVerification = async (): Promise<void> => {
    const current = auth.currentUser;
    if (!current) {
      throw new Error('Oturum bulunamadı. Lütfen tekrar giriş yapın.');
    }
    try {
      await sendEmailVerification(current);
    } catch (err) {
      throw new Error(formatAuthErrorMessage(err));
    }
  };

  const handleSignOut = async () => {
    clearFirestoreReadCaches();
    await signOut(auth);
    setDetailPlace(null);
    setAuthError(null);
    setAuthRevision((r) => r + 1);
  };

  const handleMigrateToShared = async () => {
    if (!actor) return;
    setMigratingLegacy(true);
    try {
      let totalMoved = 0;

      if (localLegacyCount > 0) {
        const localPayload = await exportLocalBackup();
        const importedLocal = await importBackupToFirestore(
          actor.uid,
          actor.authorName,
          JSON.stringify(localPayload)
        );
        await clearLegacyLocalDatabase();
        setLocalLegacyCount(0);
        totalMoved += importedLocal;
      }

      if (legacyCloudCount > 0) {
        const migratedCloud = await migrateLegacyPersonalCloudToShared(
          actor.uid,
          actor.authorName
        );
        setLegacyCloudCount(0);
        totalMoved += migratedCloud;
      }

      setNotice(`${totalMoved} kayıt ortak listeye aktarıldı.`);
      window.setTimeout(() => setNotice(null), 3500);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Eski kayıtlar aktarılamadı.');
    } finally {
      setMigratingLegacy(false);
    }
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(
        field === 'rating' || field === 'price' || field === 'likes' || field === 'date'
          ? 'desc'
          : 'asc'
      );
    }
  };

  const totalCatalogCount = allPlaces.length;

  const guestVisibleCount = useMemo(
    () => allPlaces.filter((p) => (p.hiddenByCount ?? 0) === 0).length,
    [allPlaces]
  );

  const visitedCount = useMemo(
    () =>
      allPlaces.filter((p) => !(p.visitStatus === 'wishlist' && p.reviewCount === 0)).length,
    [allPlaces]
  );

  const mineVisitedCount = useMemo(() => {
    if (!actor) return 0;
    return allPlaces.filter((p) => {
      const isWish = p.visitStatus === 'wishlist' && p.reviewCount === 0;
      if (isWish) return false;
      return p.ownerId === actor.uid || myReviewedPlaceIds.has(p.id);
    }).length;
  }, [allPlaces, actor, myReviewedPlaceIds]);

  const othersVisitedCount = useMemo(() => {
    if (!actor) return visitedCount;
    return allPlaces.filter((p) => {
      const isWish = p.visitStatus === 'wishlist' && p.reviewCount === 0;
      if (isWish) return false;
      return p.ownerId !== actor.uid && !myReviewedPlaceIds.has(p.id);
    }).length;
  }, [allPlaces, actor, myReviewedPlaceIds, visitedCount]);

  const personalWishlistCount = useMemo(() => {
    if (!actor) return 0;
    return allPlaces.filter(
      (p) => myWishlistPlaceIds.has(p.id) && !hiddenWishlistSet.has(p.id)
    ).length;
  }, [allPlaces, actor, myWishlistPlaceIds, hiddenWishlistSet]);

  const hiddenWishlistCount = useMemo(() => {
    if (!actor) return 0;
    return allPlaces.filter((p) => hiddenWishlistSet.has(p.id)).length;
  }, [allPlaces, actor, hiddenWishlistSet]);

  const statusScopedPlaces = useMemo(() => {
    return allPlaces.filter((p) => {
      const isCatalogWish = p.visitStatus === 'wishlist' && p.reviewCount === 0;

      // Giriş yapmamış kullanıcılar gizli olarak işaretlenmiş kartlar hariç tüm kartları nötr renkte görür;
      // diğer kullanıcıların gidilecek / gizli seçimlerini görmez.
      if (!actor) {
        return (p.hiddenByCount ?? 0) === 0;
      }

      switch (statusFilter) {
        case 'visited': {
          if (visitedOwnerFilter === 'all') return true;
          if (visitedOwnerFilter === 'visited_only') return !isCatalogWish;
          if (visitedOwnerFilter === 'wishlist_only') {
            return myWishlistPlaceIds.has(p.id) && !hiddenWishlistSet.has(p.id);
          }
          if (visitedOwnerFilter === 'mine') {
            return !isCatalogWish && (p.ownerId === actor.uid || myReviewedPlaceIds.has(p.id));
          }
          if (visitedOwnerFilter === 'others') {
            return !isCatalogWish && p.ownerId !== actor.uid && !myReviewedPlaceIds.has(p.id);
          }
          return true;
        }
        case 'wishlist':
          return myWishlistPlaceIds.has(p.id) && !hiddenWishlistSet.has(p.id);
        case 'hidden':
          return hiddenWishlistSet.has(p.id);
        default:
          return true;
      }
    });
  }, [
    allPlaces,
    statusFilter,
    visitedOwnerFilter,
    hiddenWishlistSet,
    actor,
    myReviewedPlaceIds,
    myWishlistPlaceIds,
  ]);

  const knownRegions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of allPlaces) {
      if (!actor && (p.hiddenByCount ?? 0) > 0) continue;
      const area = (p.locationArea || '').trim();
      if (!area) continue;
      const key = normalizeTurkishSearchText(area);
      if (!map.has(key)) map.set(key, area);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [allPlaces, actor]);

  const productFilterOptions = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();

    for (const preset of PRODUCT_TYPE_PRESETS) {
      counts.set(normalizeTurkishSearchText(preset), { label: preset, count: 0 });
    }

    for (const p of statusScopedPlaces) {
      if (regionFilter !== 'all') {
        const areaKey = normalizeTurkishSearchText(p.locationArea || '');
        if (!areaKey.includes(regionFilter)) continue;
      }
      for (const tag of p.cuisineTypes) {
        const clean = tag.trim();
        if (!clean) continue;
        const key = normalizeTurkishSearchText(clean);
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, { label: clean, count: 1 });
        }
      }
    }

    return Array.from(counts.entries())
      .map(([key, info]) => ({ key, ...info }))
      .sort((a, b) => {
        if (b.count > 0 && a.count === 0) return 1;
        if (a.count > 0 && b.count === 0) return -1;
        if (b.count !== a.count) return b.count - a.count;
        return a.label.localeCompare(b.label, 'tr');
      });
  }, [statusScopedPlaces, regionFilter]);

  const regionFilterOptions = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();

    for (const p of statusScopedPlaces) {
      if (productFilter !== 'all') {
        const hasProduct = p.cuisineTypes.some(
          (t) => normalizeTurkishSearchText(t) === productFilter
        );
        if (!hasProduct) continue;
      }
      const area = (p.locationArea || '').trim();
      if (!area) continue;
      const key = normalizeTurkishSearchText(area);
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { label: area, count: 1 });
      }
    }

    return Array.from(counts.entries())
      .map(([key, info]) => ({ key, ...info }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'tr'));
  }, [statusScopedPlaces, productFilter]);

  // Bidirectional intelligence: detect active product or region from explicit filter OR search query
  const inferredSearchProduct = useMemo(() => {
    if (productFilter !== 'all') {
      return productFilterOptions.find((o) => o.key === productFilter) || null;
    }
    const qNorm = normalizeTurkishSearchText(searchText);
    if (!qNorm || qNorm.length < 3) return null;
    const matched = productFilterOptions.find(
      (o) => o.key === qNorm || (o.key.includes(qNorm) && qNorm.length >= 4)
    );
    return matched || null;
  }, [productFilter, productFilterOptions, searchText]);

  const inferredSearchRegion = useMemo(() => {
    if (regionFilter !== 'all') {
      return regionFilterOptions.find((o) => o.key === regionFilter) || null;
    }
    const qNorm = normalizeTurkishSearchText(searchText);
    if (!qNorm || qNorm.length < 3) return null;
    const matched = regionFilterOptions.find(
      (o) => o.key === qNorm || o.key.includes(qNorm)
    );
    return matched || null;
  }, [regionFilter, regionFilterOptions, searchText]);

  const regionsForActiveProduct = useMemo(() => {
    if (!inferredSearchProduct) return [];
    const targetKey = inferredSearchProduct.key;
    const map = new Map<string, { key: string; label: string; count: number }>();

    for (const p of statusScopedPlaces) {
      const matchesProd = p.cuisineTypes.some(
        (t) => normalizeTurkishSearchText(t) === targetKey
      );
      if (!matchesProd) continue;
      const area = (p.locationArea || '').trim();
      if (!area) continue;
      const key = normalizeTurkishSearchText(area);
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { key, label: area, count: 1 });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.count - a.count || a.label.localeCompare(b.label, 'tr')
    );
  }, [inferredSearchProduct, statusScopedPlaces]);

  const productsInActiveRegion = useMemo(() => {
    if (!inferredSearchRegion) return [];
    const targetRegionKey = inferredSearchRegion.key;
    const map = new Map<string, { key: string; label: string; count: number }>();

    for (const p of statusScopedPlaces) {
      const areaKey = normalizeTurkishSearchText(p.locationArea || '');
      if (!areaKey.includes(targetRegionKey)) continue;
      for (const tag of p.cuisineTypes) {
        const clean = tag.trim();
        if (!clean) continue;
        const key = normalizeTurkishSearchText(clean);
        const existing = map.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(key, { key, label: clean, count: 1 });
        }
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.count - a.count || a.label.localeCompare(b.label, 'tr')
    );
  }, [inferredSearchRegion, statusScopedPlaces]);

  const effectiveDetectedArea = useMemo(() => {
    if (detectedUserArea && detectedUserArea.trim()) return detectedUserArea.trim();
    if (!userCoords) return null;

    let nearestArea = '';
    let nearestDist = Infinity;
    for (const p of allPlaces) {
      if (p.lat === null || p.lng === null || !p.locationArea.trim()) continue;
      const dist = haversineDistanceKm(userCoords.lat, userCoords.lng, p.lat, p.lng);
      if (dist <= 12 && dist < nearestDist) {
        nearestDist = dist;
        nearestArea = p.locationArea.split(',')[0]?.trim() || p.locationArea.trim();
      }
    }
    return nearestArea || null;
  }, [detectedUserArea, userCoords, allPlaces]);

  const bestInAreaResult = useMemo(() => {
    const filtered = statusScopedPlaces.filter((p) => {
      if (productFilter !== 'all') {
        const hasProduct = p.cuisineTypes.some(
          (t) => normalizeTurkishSearchText(t) === productFilter
        );
        if (!hasProduct) return false;
      }
      if (regionFilter !== 'all') {
        const areaKey = normalizeTurkishSearchText(p.locationArea || '');
        if (!areaKey.includes(regionFilter)) return false;
      }
      return matchesMultiWordQuery(
        [
          p.name,
          p.locationArea,
          p.cuisineType,
          ...p.cuisineTypes,
          p.latestComment,
          p.extraInfo,
          p.authorName,
          getCategoryLabel(p.category),
          p.mapsUrl,
          p.promoUrl,
        ],
        searchText
      );
    });

    const withDistance = filtered.map((place) => ({
      place,
      distanceKm:
        userCoords && place.lat !== null && place.lng !== null
          ? haversineDistanceKm(userCoords.lat, userCoords.lng, place.lat, place.lng)
          : null,
    }));

    let workingList = withDistance;
    let usedAreaScope = false;
    let usedGlobalFallback = false;

    if (bestInAreaActive && regionFilter === 'all' && userCoords) {
      const inRegion = withDistance.filter(
        (item) =>
          (item.distanceKm !== null && item.distanceKm <= 12) ||
          matchesDetectedArea(item.place.locationArea, effectiveDetectedArea)
      );
      if (inRegion.length > 0) {
        workingList = inRegion;
        usedAreaScope = true;
      } else {
        usedGlobalFallback = true;
      }
    }

    const factor = sortDir === 'asc' ? 1 : -1;
    const sorted = [...workingList].sort((aWrap, bWrap) => {
      const a = aWrap.place;
      const b = bWrap.place;
      switch (sortField) {
        case 'distance': {
          if (aWrap.distanceKm !== null && bWrap.distanceKm !== null) {
            return (aWrap.distanceKm - bWrap.distanceKm) * factor;
          }
          if (aWrap.distanceKm !== null) return -1;
          if (bWrap.distanceKm !== null) return 1;
          return a.name.localeCompare(b.name, 'tr');
        }
        case 'name':
          return a.name.localeCompare(b.name, 'tr') * factor;
        case 'product': {
          const prodA = a.cuisineType || getCategoryLabel(a.category);
          const prodB = b.cuisineType || getCategoryLabel(b.category);
          return (prodA.localeCompare(prodB, 'tr') || a.name.localeCompare(b.name, 'tr')) * factor;
        }
        case 'rating': {
          const ratingDiff = a.avgRating - b.avgRating;
          if (ratingDiff !== 0) return ratingDiff * factor;
          const reviewDiff = a.reviewCount - b.reviewCount;
          if (reviewDiff !== 0) return reviewDiff * factor;
          if (aWrap.distanceKm !== null && bWrap.distanceKm !== null) {
            return aWrap.distanceKm - bWrap.distanceKm;
          }
          return a.name.localeCompare(b.name, 'tr');
        }
        case 'price': {
          const priceA = a.avgPriceRating ?? 0;
          const priceB = b.avgPriceRating ?? 0;
          if (priceA > 0 && priceB <= 0) return -1;
          if (priceB > 0 && priceA <= 0) return 1;
          if (priceA !== priceB) return (priceA - priceB) * factor;
          if (b.avgRating !== a.avgRating) return b.avgRating - a.avgRating;
          return a.name.localeCompare(b.name, 'tr');
        }
        case 'likes': {
          const likesA = a.likeCount ?? 0;
          const likesB = b.likeCount ?? 0;
          if (likesA !== likesB) return (likesA - likesB) * factor;
          if (b.avgRating !== a.avgRating) return b.avgRating - a.avgRating;
          return a.name.localeCompare(b.name, 'tr');
        }
        case 'location': {
          const locA = a.locationArea || a.mapsUrl || '';
          const locB = b.locationArea || b.mapsUrl || '';
          return locA.localeCompare(locB, 'tr') * factor;
        }
        case 'comment':
          return (a.latestComment || '').localeCompare(b.latestComment || '', 'tr') * factor;
        case 'date':
        default:
          return (a.updatedAt - b.updatedAt) * factor;
      }
    });

    return {
      items: sorted,
      usedAreaScope,
      usedGlobalFallback,
    };
  }, [
    statusScopedPlaces,
    productFilter,
    regionFilter,
    searchText,
    sortField,
    sortDir,
    userCoords,
    bestInAreaActive,
    effectiveDetectedArea,
  ]);

  const sortedAndFilteredPlaces = bestInAreaResult.items;

  const handleExport = async () => {
    const payload = await exportBackup(actor);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gurme-log-yedek-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice('Yedek dosyası indirildi.');
    window.setTimeout(() => setNotice(null), 2500);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const count = await importBackup(actor, text);
      setNotice(`${count} mekan listenize eklendi.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Yedek okunamadı.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
      window.setTimeout(() => setNotice(null), 3000);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--app-bg)] text-slate-900 dark:text-zinc-100">
      {/* Compact Safe-Area Header */}
      <header className="sticky top-0 z-30 bg-[var(--app-surface-translucent)] backdrop-blur-md border-b border-[var(--app-border)] pt-safe">
        <div className="h-14 px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => {
                clearFirestoreReadCaches();
                window.location.reload();
              }}
              title="Sayfayı yenile"
              aria-label="Gurme Log - Sayfayı yenile"
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl pr-1 text-left hover:opacity-85 active:scale-[0.98] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer"
            >
              <GourmandLogo className="w-7 h-7 sm:w-8 sm:h-8 shrink-0" />
              <span className="font-display text-base sm:text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-100 whitespace-nowrap">
                Gurme <span className="text-amber-600 dark:text-amber-400">Log</span>
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 min-w-0 justify-end">
            <ThemeSwitcher theme={theme} onChange={setTheme} />
            <PWAInstallButton compact />

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void handleImport(e)}
            />
            <button
              type="button"
              onClick={() => void handleExport()}
              title="Yedek İndir"
              aria-label="Yedek İndir"
              className="hidden md:inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-[var(--app-surface-subtle)] text-xs font-medium shrink-0 transition-colors"
            >
              <Download className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span className="hidden lg:inline">Yedekle</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Yedek Yükle"
              aria-label="Yedek Yükle"
              className="hidden md:inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-[var(--app-surface-subtle)] text-xs font-medium shrink-0 transition-colors"
            >
              <Upload className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span className="hidden lg:inline">Yükle</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="hidden md:inline-flex min-h-[40px] items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Yeni Ekle</span>
            </button>

            {activeAuthUser ? (
              <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                <div
                  title={
                    activeAuthUser.email
                      ? `${loggedInDisplayName} (${activeAuthUser.email})`
                      : loggedInDisplayName
                  }
                  className="inline-flex items-center gap-1.5 min-w-0 pl-1 pr-1.5 py-1 rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)]"
                >
                  {activeAuthUser.photoURL && !userAvatarError ? (
                    <img
                      src={activeAuthUser.photoURL}
                      alt={loggedInDisplayName}
                      referrerPolicy="no-referrer"
                      onError={() => setUserAvatarError(true)}
                      className="w-6 h-6 rounded-full object-cover shrink-0 border border-white dark:border-zinc-700"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="w-6 h-6 rounded-full bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center justify-center shrink-0"
                    >
                      {loggedInDisplayName.charAt(0).toLocaleUpperCase('tr-TR')}
                    </span>
                  )}
                  <span className="text-xs font-semibold text-slate-800 dark:text-zinc-100 truncate max-w-[68px] sm:max-w-[160px]">
                    {loggedInDisplayName}
                  </span>
                  {unverifiedUser && (
                    <button
                      type="button"
                      onClick={() => openAuthModal('login')}
                      className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200 text-[10px] font-semibold hover:bg-amber-200 dark:hover:bg-amber-500/35 shrink-0 cursor-pointer"
                    >
                      Doğrula
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  title="Çıkış Yap"
                  aria-label="Çıkış Yap"
                  className="min-h-[40px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 shrink-0 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                disabled={signingIn}
                title="Google veya E-posta & Şifre ile giriş yapın"
                className="min-h-[40px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-zinc-200 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-[var(--app-surface-subtle)] text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {signingIn ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <Users className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                )}
                <span>Giriş Yap</span>
              </button>
            )}

            {/* Mobile overflow menu for backup import/export */}
            <div className="relative md:hidden" data-mobile-menu="true">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-label="Diğer işlemler"
                aria-expanded={mobileMenuOpen}
                className="min-h-[40px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-600 dark:text-zinc-300 hover:bg-[var(--app-surface-subtle)] shrink-0 transition-colors"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {mobileMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-12 w-44 rounded-2xl bg-[var(--app-surface)] border border-[var(--app-border)] shadow-xl p-1.5 z-50 space-y-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      void handleExport();
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)] text-left"
                  >
                    <Download className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>Yedek İndir</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)] text-left"
                  >
                    <Upload className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>Yedek Yükle</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 space-y-4 pb-24 md:pb-12">
        {notice && (
          <div
            role="status"
            className="fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto md:max-w-sm z-[60] rounded-xl bg-slate-900 dark:bg-[var(--app-surface-subtle)] text-white dark:text-zinc-100 shadow-lg border border-slate-700 dark:border-[var(--app-border-strong)] px-4 py-2.5 text-xs font-medium"
          >
            {notice}
          </div>
        )}

        {(syncError || (authError && !authModalOpen)) && (
          <div
            role="alert"
            className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-200 break-words"
          >
            {syncError || authError}
          </div>
        )}

        {unverifiedUser && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Mail className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-950 dark:text-amber-100 leading-relaxed">
                <span className="font-semibold">{unverifiedUser.email}</span> için e-posta
                doğrulaması bekleniyor. Ortak listeye mekân veya yorum ekleyebilmek için
                e-postanızdaki doğrulama bağlantısına tıklayın.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={checkingVerificationBanner}
                onClick={async () => {
                  setCheckingVerificationBanner(true);
                  try {
                    const ok = await handleCheckVerification(false);
                    if (!ok) {
                      setNotice(
                        'Henüz doğrulanmamış görünüyor. E-postanızdaki bağlantıya tıklayıp tekrar deneyin.'
                      );
                      window.setTimeout(() => setNotice(null), 3200);
                    }
                  } catch (err) {
                    setNotice(
                      err instanceof Error ? err.message : 'Doğrulama durumu kontrol edilemedi.'
                    );
                    window.setTimeout(() => setNotice(null), 3200);
                  } finally {
                    setCheckingVerificationBanner(false);
                  }
                }}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800 disabled:opacity-50 cursor-pointer"
              >
                {checkingVerificationBanner && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Doğruladım, Kontrol Et</span>
              </button>
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-400/40 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/20 cursor-pointer"
              >
                Seçenekler
              </button>
            </div>
          </div>
        )}

        {localLegacyCount + legacyCloudCount > 0 && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-amber-950 dark:text-amber-100">
              Daha önce kişisel olarak kaydedilmiş{' '}
              <span className="font-mono font-semibold">{localLegacyCount + legacyCloudCount}</span>{' '}
              mekan bulundu. Herkesle ortak listeye taşıyabilirsiniz.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleMigrateToShared()}
                disabled={migratingLegacy}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800 disabled:opacity-50"
              >
                {migratingLegacy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                <span>Ortak Listeye Aktar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocalLegacyCount(0);
                  setLegacyCloudCount(0);
                }}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/20"
              >
                Gizle
              </button>
            </div>
          </div>
        )}

        {/* Ana Sekmeler: Mekanlar / Gitmek İstiyorum | Gizlediklerim */}
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            {actor ? (
              <div
                role="tablist"
                aria-label="Mekan listesi görünümü"
                className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-2xl w-full sm:w-auto"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'visited'}
                  onClick={() => {
                    setStatusFilter('visited');
                    setVisitedOwnerFilter('all');
                  }}
                  className={`min-h-[40px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-2 sm:px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap tabular-nums transition-all min-w-0 ${
                    statusFilter === 'visited'
                      ? 'bg-[var(--app-surface)] text-slate-900 dark:text-zinc-100 shadow-xs ring-1 ring-slate-200/90 dark:ring-[var(--app-border-strong)]'
                      : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-white/60 dark:hover:bg-white/5'
                  }`}
                >
                  <span className="truncate sm:hidden">Mekanlar</span>
                  <span className="hidden sm:inline">Tüm Mekanlar</span>
                  <span
                    className={`inline-flex items-center justify-center min-w-[20px] px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums shrink-0 ${
                      statusFilter === 'visited'
                        ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                        : 'bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    {totalCatalogCount}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'wishlist'}
                  onClick={() => setStatusFilter('wishlist')}
                  className={`min-h-[40px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-2 sm:px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap tabular-nums transition-all min-w-0 ${
                    statusFilter === 'wishlist'
                      ? 'bg-[var(--app-surface)] text-slate-900 dark:text-zinc-100 shadow-xs ring-1 ring-slate-200/90 dark:ring-[var(--app-border-strong)]'
                      : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-white/60 dark:hover:bg-white/5'
                  }`}
                >
                  <span className="truncate sm:hidden">Gidilecek</span>
                  <span className="hidden sm:inline">Gitmek İstiyorum</span>
                  <span
                    className={`inline-flex items-center justify-center min-w-[20px] px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums shrink-0 ${
                      statusFilter === 'wishlist'
                        ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                        : 'bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    {personalWishlistCount}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'hidden'}
                  onClick={() => setStatusFilter('hidden')}
                  title="Gitmek İstiyorum listenizden gizlediğiniz kayıtlar"
                  className={`min-h-[40px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-2 sm:px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap tabular-nums transition-all min-w-0 ${
                    statusFilter === 'hidden'
                      ? 'bg-[var(--app-surface)] text-slate-900 dark:text-zinc-100 shadow-xs ring-1 ring-slate-200/90 dark:ring-[var(--app-border-strong)]'
                      : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-white/60 dark:hover:bg-white/5'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0 hidden sm:inline" />
                  <span className="truncate sm:hidden">Gizliler</span>
                  <span className="hidden sm:inline">Gizlediklerim</span>
                  <span
                    className={`inline-flex items-center justify-center min-w-[20px] px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums shrink-0 ${
                      statusFilter === 'hidden'
                        ? 'bg-amber-100 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200'
                        : hiddenWishlistCount > 0
                          ? 'bg-amber-100/80 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200'
                          : 'bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    {hiddenWishlistCount}
                  </span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                <div className="flex items-center justify-between sm:justify-start gap-2">
                  <span className="inline-flex items-center px-3 py-1.5 rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] text-xs font-semibold text-slate-900 dark:text-zinc-100 tabular-nums shrink-0">
                    Mekânlar ({guestVisibleCount})
                  </span>
                  {!unverifiedUser && (
                    <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 sm:hidden">
                      Giriş yöntemi seçin
                    </span>
                  )}
                </div>
                {!unverifiedUser && (
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <span className="hidden sm:inline text-xs text-slate-500 dark:text-zinc-400 leading-snug shrink-0">
                      Giriş seçin:
                    </span>
                    <GoogleSignInButton
                      theme={theme}
                      variant="compact"
                      disabled={signingIn}
                      loading={signingIn}
                      onCredentialSignIn={handleGoogleCredentialSignIn}
                      onFallbackSignIn={() => void handleGoogleSignIn()}
                    />
                    <button
                      type="button"
                      onClick={() => openAuthModal('login')}
                      disabled={signingIn}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full border border-emerald-200 dark:border-emerald-400/35 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-xs font-semibold whitespace-nowrap disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                    >
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span>E-posta &amp; Şifre</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between sm:justify-end gap-2 text-xs text-slate-500 dark:text-zinc-400 tabular-nums shrink-0">
              <p className="truncate">
                <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                  {sortedAndFilteredPlaces.length}
                </span>{' '}
                mekan
                {actor && hiddenWishlistCount > 0 && statusFilter === 'wishlist'
                  ? ` (${hiddenWishlistCount} gizli hariç)`
                  : ''}{' '}
                · {actor ? 'Ortak liste' : 'Ortak deneyim'}
              </p>
              <button
                type="button"
                data-info-tip-trigger={actor ? `tab:${statusFilter}` : 'sub:all'}
                onClick={() => toggleInfoTip(actor ? `tab:${statusFilter}` : 'sub:all')}
                aria-label="Liste görünümü hakkında bilgi"
                aria-expanded={activeInfoTip === (actor ? `tab:${statusFilter}` : 'sub:all')}
                title="Bu liste neyi gösterir?"
                className={`min-h-[30px] px-2 inline-flex items-center gap-1 rounded-lg text-[11px] font-medium transition-colors shrink-0 ${
                  activeInfoTip === (actor ? `tab:${statusFilter}` : 'sub:all')
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-[var(--app-surface-subtle)]'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5" />
                <span>Bilgi</span>
              </button>
            </div>
          </div>

          {actor && statusFilter === 'visited' && (
            <div
              role="group"
              aria-label="Mekan listesi alt filtresi"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap pb-0.5"
            >
              {(
                [
                  ['all', 'Hepsi', totalCatalogCount],
                  ['visited_only', 'Lezzet Noktalarım', visitedCount],
                  ['wishlist_only', 'Gideceklerim', personalWishlistCount],
                  ['mine', 'Gittiklerim', mineVisitedCount],
                  ['others', 'Keşfet', othersVisitedCount],
                ] as const
              ).map(([key, label, count]) => {
                const active = visitedOwnerFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setVisitedOwnerFilter(key)}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                      active
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-400/40 font-semibold text-emerald-900 dark:text-emerald-200'
                        : 'bg-[var(--app-surface)] border-[var(--app-border)] font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-[var(--app-surface-subtle)]'
                    }`}
                  >
                    <span>{label}</span>
                    <span
                      className={`inline-flex items-center justify-center min-w-[18px] px-1 rounded text-[10px] tabular-nums ${
                        active
                          ? 'bg-emerald-100/90 dark:bg-emerald-500/25 text-emerald-950 dark:text-emerald-100 font-semibold'
                          : 'bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Çoklu Kelime Akıllı Arama + Ürün & Bölge Seçimi + Konumum & Bölgenin En İyileri */}
          <div className="grid grid-cols-2 lg:grid-cols-12 gap-2.5">
            <div className="relative group col-span-2 lg:col-span-12">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-1.5 rounded-[22px] bg-gradient-to-r from-orange-200/70 via-amber-100/65 to-emerald-200/65 dark:from-orange-400/20 dark:via-amber-300/14 dark:to-emerald-400/18 theme-gray:from-orange-400/22 theme-gray:via-amber-300/16 theme-gray:to-emerald-400/20 blur-md opacity-85 group-focus-within:opacity-100 transition-opacity duration-200"
              />
              <div className="relative z-10">
                <Search className="w-5 h-5 text-orange-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  enterKeyHint="search"
                  aria-label="Canın ne çekiyor?, Nerdesin?, Hangi Mekan?"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Canın ne çekiyor?, Nerdesin?, Hangi Mekan?"
                  className="w-full min-h-[50px] sm:min-h-[54px] pl-11 pr-11 py-2.5 rounded-2xl border-2 border-orange-500 dark:border-orange-500 theme-gray:border-orange-500 bg-[var(--app-surface)] text-base font-medium text-slate-900 dark:text-zinc-100 placeholder:text-slate-500 dark:placeholder:text-zinc-400 shadow-[0_6px_22px_-6px_rgba(249,115,22,0.34),0_4px_14px_-6px_rgba(16,185,129,0.22)] focus:outline-none focus:border-orange-500 focus:ring-4 focus:ring-orange-500/20 transition-shadow"
                />
                {searchText && (
                  <button
                    type="button"
                    onClick={() => setSearchText('')}
                    aria-label="Aramayı temizle"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-orange-500 hover:bg-orange-500/10 absolute right-2 top-1/2 -translate-y-1/2 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="col-span-1 lg:col-span-3 min-w-0">
              <label htmlFor="product-select-filter" className="sr-only">
                Lezzetlere göre filtrele
              </label>
              <select
                id="product-select-filter"
                value={productFilter}
                onChange={(e) => setProductFilter(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-base sm:text-xs font-medium text-slate-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="all">Lezzetler</option>
                {productFilterOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                    {opt.count > 0 ? ` (${opt.count})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-1 lg:col-span-3 min-w-0">
              <label htmlFor="region-select-filter" className="sr-only">
                Bölgeye göre filtrele
              </label>
              <select
                id="region-select-filter"
                value={regionFilter}
                onChange={(e) => setRegionFilter(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-base sm:text-xs font-medium text-slate-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="all">Tüm Bölgeler</option>
                {regionFilterOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label} ({opt.count})
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-1 lg:col-span-3 min-w-0">
              <button
                type="button"
                onClick={handleToggleNearMe}
                disabled={locatingUser || locatingBestInArea}
                className={`w-full min-h-[44px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap transition-colors ${
                  userCoords && !bestInAreaActive
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-[var(--app-surface)] text-slate-700 dark:text-zinc-200 border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)]'
                }`}
              >
                {locatingUser ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Navigation className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">
                  {userCoords && !bestInAreaActive ? 'Yakınımda Aktif' : 'Yakınımdakiler'}
                </span>
              </button>
            </div>

            <div className="col-span-1 lg:col-span-3 min-w-0">
              <button
                type="button"
                onClick={handleToggleBestInArea}
                disabled={locatingUser || locatingBestInArea}
                title="Bulunduğunuz bölgedeki en yüksek yıldızlı mekanları sırala"
                className={`w-full min-h-[44px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap transition-colors ${
                  bestInAreaActive
                    ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                    : 'bg-[var(--app-surface)] text-slate-700 dark:text-zinc-200 border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)]'
                }`}
              >
                {locatingBestInArea ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Star
                    className={`w-4 h-4 shrink-0 ${
                      bestInAreaActive
                        ? 'fill-amber-400 text-amber-400 dark:fill-amber-500 dark:text-amber-500'
                        : 'fill-amber-500 text-amber-500'
                    }`}
                  />
                )}
                <span className="truncate">Bölgenin En İyileri</span>
              </button>
            </div>
          </div>

          {bestInAreaActive && (
            <div className="rounded-xl bg-amber-50/80 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/35 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-100">
              <div className="flex items-center gap-1.5 min-w-0">
                <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500 shrink-0" />
                <span>
                  {bestInAreaResult.usedAreaScope ? (
                    <>
                      <span className="font-semibold">
                        {effectiveDetectedArea || 'Bulunduğunuz bölge'}
                      </span>{' '}
                      içindeki en yüksek yıldızlı mekanlar sıralanıyor
                    </>
                  ) : bestInAreaResult.usedGlobalFallback ? (
                    <>
                      Konumunuzdaki bölgede (
                      <span className="font-semibold">{effectiveDetectedArea || '12 km çevre'}</span>)
                      henüz kayıt yok; tüm bölgelerdeki en yüksek puanlılar gösteriliyor
                    </>
                  ) : (
                    <>
                      {regionFilter !== 'all'
                        ? 'Seçili bölgedeki en yüksek yıldızlı mekanlar gösteriliyor'
                        : 'En yüksek yıldızlı mekanlar gösteriliyor'}
                    </>
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBestInAreaActive(false);
                  setSortField(userCoords ? 'distance' : 'date');
                  setSortDir(userCoords ? 'asc' : 'desc');
                }}
                className="font-semibold text-amber-900 dark:text-amber-200 hover:underline shrink-0"
              >
                Filtreyi Kapat
              </button>
            </div>
          )}

          {/* Hızlı Ürün Çeşidi Seçim Çubuğu */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-0.5">
            <button
              type="button"
              onClick={() => setProductFilter('all')}
              className={`min-h-[36px] px-3 py-1 rounded-xl text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
                productFilter === 'all'
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-[var(--app-surface)] text-slate-600 dark:text-zinc-300 border-[var(--app-border)] hover:text-slate-900 dark:hover:text-zinc-100'
              }`}
            >
              Tümü
            </button>
            {productFilterOptions.map((opt) => {
              const active = productFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setProductFilter(active ? 'all' : opt.key)}
                  className={`min-h-[36px] px-3 py-1 rounded-xl text-xs font-medium border whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                    active
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-[var(--app-surface)] text-slate-600 dark:text-zinc-300 border-[var(--app-border)] hover:text-slate-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {opt.label}
                  {opt.count > 0 ? ` (${opt.count})` : ''}
                </button>
              );
            })}
          </div>

          {/* Çift Yönlü Ürün ↔ Bölge Özeti */}
          {(inferredSearchProduct || inferredSearchRegion) && (
            <div className="rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] px-3.5 py-2.5 space-y-2">
              {inferredSearchProduct && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1 mr-1">
                    <MapPin className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    {inferredSearchProduct.label} bulunan bölgeler:
                  </span>
                  {regionsForActiveProduct.length === 0 ? (
                    <span className="text-slate-500 dark:text-zinc-400">Henüz bölge bilgisi eklenmemiş</span>
                  ) : (
                    regionsForActiveProduct.map((reg) => {
                      const active = regionFilter === reg.key;
                      return (
                        <button
                          key={reg.key}
                          type="button"
                          onClick={() => setRegionFilter(active ? 'all' : reg.key)}
                          className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors tabular-nums ${
                            active
                              ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                              : 'bg-[var(--app-surface-subtle)] text-slate-700 dark:text-zinc-200 border-[var(--app-border)] hover:bg-[var(--app-surface-soft)]'
                          }`}
                        >
                          {reg.label} · {reg.count}
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {inferredSearchRegion && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-zinc-200 mr-1">
                    {inferredSearchRegion.label} bölgesindeki ürünler:
                  </span>
                  {productsInActiveRegion.length === 0 ? (
                    <span className="text-slate-500 dark:text-zinc-400">Bu bölgede henüz ürün etiketi yok</span>
                  ) : (
                    productsInActiveRegion.map((prod) => {
                      const active = productFilter === prod.key;
                      return (
                        <button
                          key={prod.key}
                          type="button"
                          onClick={() => setProductFilter(active ? 'all' : prod.key)}
                          className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors tabular-nums ${
                            active
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-[var(--app-surface-subtle)] text-slate-700 dark:text-zinc-200 border-[var(--app-border)] hover:bg-[var(--app-surface-soft)]'
                          }`}
                        >
                          {prod.label} · {prod.count}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {loadingPlaces ? (
          <div className="py-16 flex flex-col items-center justify-center text-slate-400 dark:text-zinc-500 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-700 dark:text-emerald-400" />
            <p className="text-xs text-slate-500 dark:text-zinc-400">Liste yükleniyor...</p>
          </div>
        ) : sortedAndFilteredPlaces.length === 0 ? (
          <div className="rounded-2xl bg-[var(--app-surface)] border border-[var(--app-border)] p-6 sm:p-8 text-center space-y-3.5 max-w-xl mx-auto mt-6">
            <h1 className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-zinc-100">
              {allPlaces.length === 0
                ? 'Gittiğiniz ve Gideceğiniz Mekanları Ekleyin'
                : statusFilter === 'visited' &&
                    visitedOwnerFilter === 'mine' &&
                    mineVisitedCount === 0 &&
                    !searchText &&
                    productFilter === 'all' &&
                    regionFilter === 'all'
                  ? 'Henüz Değerlendirdiğiniz Bir Mekan Yok'
                  : statusFilter === 'visited' &&
                      visitedOwnerFilter === 'others' &&
                      othersVisitedCount === 0 &&
                      !searchText &&
                      productFilter === 'all' &&
                      regionFilter === 'all'
                    ? 'Keşfedilecek Yeni Bir Mekan Yok'
                    : statusFilter === 'hidden' &&
                        hiddenWishlistCount === 0 &&
                        !searchText &&
                        productFilter === 'all' &&
                        regionFilter === 'all'
                      ? 'Gizlediğiniz Kayıt Bulunmuyor'
                      : statusFilter === 'wishlist' &&
                          hiddenWishlistCount > 0 &&
                          !searchText &&
                          productFilter === 'all' &&
                          regionFilter === 'all'
                        ? `Gizlediğiniz ${hiddenWishlistCount} Gitmek İstiyorum Mekanı Var`
                        : 'Seçili Filtreye Uygun Mekan Yok'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
              {allPlaces.length === 0
                ? 'İster gittiğiniz restoran ve lokantaları puanlayın, ister Google Haritalar’dan seçtiğiniz mekanları Gitmek İstiyorum listenize ekleyin.'
                : statusFilter === 'visited' &&
                    visitedOwnerFilter === 'mine' &&
                    mineVisitedCount === 0 &&
                    !searchText &&
                    productFilter === 'all' &&
                    regionFilter === 'all'
                  ? 'Yeni bir lezzet noktası ekleyebilir veya topluluktaki mevcut mekanlara yorum ve puan bırakarak kendi listenizi oluşturabilirsiniz.'
                  : statusFilter === 'visited' &&
                      visitedOwnerFilter === 'others' &&
                      othersVisitedCount === 0 &&
                      !searchText &&
                      productFilter === 'all' &&
                      regionFilter === 'all'
                    ? 'Topluluktaki mevcut lezzet noktalarının tamamını değerlendirmişsiniz veya henüz başka bir kullanıcının eklediği mekan yok.'
                    : statusFilter === 'hidden' &&
                        hiddenWishlistCount === 0 &&
                        !searchText &&
                        productFilter === 'all' &&
                        regionFilter === 'all'
                      ? 'Gitmek İstiyorum listenizden gizlediğiniz mekanlar burada listelenir.'
                      : statusFilter === 'wishlist' &&
                          hiddenWishlistCount > 0 &&
                          !searchText &&
                          productFilter === 'all' &&
                          regionFilter === 'all'
                        ? 'Gitmek İstiyorum listenizdeki kayıtlarınız şu anda Gizlediklerim sekmesinde tutuluyor.'
                        : 'Farklı bir ürün çeşidi, bölge veya liste sekmesi seçebilir ya da yeni bir mekan ekleyebilirsiniz.'}
            </p>
            <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
              {actor && hiddenWishlistCount > 0 && statusFilter === 'wishlist' && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('hidden')}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/35 text-amber-950 dark:text-amber-100 text-xs sm:text-sm font-semibold hover:bg-amber-100 dark:hover:bg-amber-500/25 transition-colors"
                >
                  <Eye className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                  <span>Gizlediklerim&apos;e Git ({hiddenWishlistCount})</span>
                </button>
              )}
              {actor && statusFilter === 'hidden' && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('wishlist')}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-zinc-200 text-xs sm:text-sm font-semibold hover:bg-[var(--app-surface-subtle)] transition-colors"
                >
                  <span>Gitmek İstiyorum&apos;a Dön</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-800 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>{statusFilter === 'wishlist' ? 'Gitmek İstediğim Yer Ekle' : 'Yeni Mekan Ekle'}</span>
              </button>
              {(productFilter !== 'all' ||
                regionFilter !== 'all' ||
                searchText ||
                statusFilter !== 'visited' ||
                visitedOwnerFilter !== 'all' ||
                bestInAreaActive) && (
                <button
                  type="button"
                  onClick={() => {
                    setProductFilter('all');
                    setRegionFilter('all');
                    setSearchText('');
                    setStatusFilter('visited');
                    setVisitedOwnerFilter('all');
                    setBestInAreaActive(false);
                  }}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-zinc-200 text-xs sm:text-sm font-semibold hover:bg-[var(--app-surface-subtle)] transition-colors"
                >
                  Filtreleri Temizle
                </button>
              )}
              <a
                href="https://www.google.com/maps"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-slate-700 dark:text-zinc-200 text-xs sm:text-sm font-semibold hover:bg-[var(--app-surface-soft)] transition-colors"
              >
                <span>Google Haritalar&apos;dan Seç</span>
                <ExternalLink className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              </a>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Unified Sort Bar + Pastel Color Legend */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-0.5 lg:pb-0">
                {(
                  [
                    ...(userCoords ? ([['distance', 'Mesafe']] as const) : []),
                    ['date', 'Tarih'],
                    ['rating', 'Lokanta Puanı'],
                    ['price', 'Fiyat Puanı'],
                    ['likes', 'Beğeni'],
                    ['name', 'Mekan Adı'],
                    ['product', 'Ürün Çeşidi'],
                    ['location', 'Bölge'],
                  ] as const
                ).map(([field, label]) => {
                  const active = sortField === field;
                  return (
                    <button
                      key={field}
                      type="button"
                      onClick={() => handleSort(field)}
                      className={`min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                          : 'bg-[var(--app-surface)] text-slate-600 dark:text-zinc-300 border-[var(--app-border)] hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-[var(--app-surface-subtle)]'
                      }`}
                    >
                      {field === 'rating' && (
                        <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500 shrink-0" />
                      )}
                      {field === 'price' && (
                        <BadgeTurkishLira
                          className={`w-3.5 h-3.5 shrink-0 ${
                            active ? 'text-emerald-300 dark:text-emerald-700' : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        />
                      )}
                      {field === 'likes' && (
                        <ThumbsUp
                          className={`w-3.5 h-3.5 shrink-0 ${
                            active ? 'text-rose-300 dark:text-rose-600' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        />
                      )}
                      <span>{label}</span>
                      {active ? (
                        sortDir === 'asc' ? (
                          <ArrowUp className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      )}
                    </button>
                  );
                })}
              </div>

              {actor && (
                <div className="flex items-center gap-x-3 gap-y-1 overflow-x-auto no-scrollbar text-[11px] font-medium text-slate-600 dark:text-zinc-300 shrink-0">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                    <span className="w-3 h-3 rounded-xs bg-sky-500/20 border border-sky-400/70 dark:bg-sky-400/25 dark:border-sky-300/60 inline-block" aria-hidden="true" />
                    <span>Gidilenler</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                    <span className="w-3 h-3 rounded-xs bg-orange-500/20 border border-orange-400/70 dark:bg-orange-400/25 dark:border-orange-300/60 inline-block" aria-hidden="true" />
                    <span>Gidilecekler</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                    <span className="w-3 h-3 rounded-xs bg-slate-400/25 border border-slate-400/70 dark:bg-zinc-400/20 dark:border-zinc-400/50 theme-gray:bg-slate-950/45 theme-gray:border-slate-400/45 theme-gray:border-dashed inline-block" aria-hidden="true" />
                    <span>Gizlenenler</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                    <span className="w-3 h-3 rounded-xs bg-stone-200 border border-stone-300 dark:bg-zinc-800 dark:border-zinc-600 theme-gray:bg-white/10 theme-gray:border-white/25 inline-block" aria-hidden="true" />
                    <span>Keşfet</span>
                  </span>
                  <button
                    type="button"
                    data-info-tip-trigger="legend"
                    onClick={() => toggleInfoTip('legend')}
                    aria-label="Kart renkleri ve ikonları hakkında bilgi"
                    aria-expanded={activeInfoTip === 'legend'}
                    title="Kart renkleri ve ikonlar ne anlama gelir?"
                    className={`min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded-lg transition-colors shrink-0 ${
                      activeInfoTip === 'legend'
                        ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15'
                        : 'text-slate-400 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-white/10'
                    }`}
                  >
                    <AlertCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Responsive Photo-Forward Pastel Place Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch">
              {sortedAndFilteredPlaces.map(({ place, distanceKm }) => {
                const isWishlist = place.visitStatus === 'wishlist' && place.reviewCount === 0;
                const isMyReviewed = actor
                  ? (place.ownerId === actor.uid && place.visitStatus === 'visited') ||
                    myReviewedPlaceIds.has(place.id)
                  : false;
                const isMarkedWishlist = actor ? myWishlistPlaceIds.has(place.id) : false;
                const isHidden = actor ? hiddenWishlistSet.has(place.id) : false;
                const likedByMe = Boolean(
                  actor && (place.likeCount ?? 0) > 0 && likedPlaceIdSet.has(place.id)
                );

                return (
                  <PlaceCard
                    key={`${place.id}-${isWishlist ? 'w' : 'v'}`}
                    place={place}
                    distanceKm={distanceKm}
                    actor={actor}
                    activeStatusFilter={statusFilter}
                    isMyReviewed={isMyReviewed}
                    isMarkedWishlist={isMarkedWishlist}
                    isHidden={isHidden}
                    isTogglingWishlist={togglingWishlistId === place.id}
                    likedByMe={likedByMe}
                    isLiking={likingPlaceId === place.id}
                    onOpenDetail={(targetPlace, options) => {
                      setDetailDraftOptions(options?.openReviewForm ? { openReviewForm: true } : null);
                      setDetailPlace(targetPlace);
                    }}
                    onToggleWishlist={(targetPlace) => void handleTogglePlaceWishlist(targetPlace)}
                    onToggleHidden={(placeId, hide) => void handleToggleHiddenWishlist(placeId, hide)}
                    onToggleLike={(targetPlace) => void handleTogglePlaceCardLike(targetPlace)}
                    onShare={(targetPlace) => void handleSharePlace(targetPlace)}
                    onDelete={(placeId, targetIsWishlist) => {
                      setDeletePlaceError(null);
                      setPendingDeletePlace({
                        placeId,
                        name: place.name,
                        isWishlist: targetIsWishlist,
                      });
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}
      </main>

      {showAddModal && (
        <AddPlaceModal
          actor={actor}
          unverifiedEmail={unverifiedUser?.email ?? null}
          defaultVisitStatus={
            actor && (statusFilter === 'wishlist' || statusFilter === 'hidden')
              ? 'wishlist'
              : 'visited'
          }
          knownRegions={knownRegions}
          existingPlaces={allPlaces}
          myWishlistPlaceIds={myWishlistPlaceIds}
          myReviewedPlaceIds={myReviewedPlaceIds}
          onSelectExistingPlace={(existing, options) => {
            setShowAddModal(false);
            setDetailDraftOptions(options || null);
            setDetailPlace(existing);
          }}
          onAddExistingToWishlist={async (existing) => {
            await handleTogglePlaceWishlist(existing);
            if (actor) {
              setShowAddModal(false);
            }
          }}
          onRequestSignIn={() => openAuthModal('login')}
          onClose={() => setShowAddModal(false)}
          onCreated={(createdId, createdStatus, hideInWishlist) => {
            setShowAddModal(false);
            if (actor && createdStatus === 'wishlist' && hideInWishlist) {
              void handleToggleHiddenWishlist(createdId, true);
              setStatusFilter('hidden');
              return;
            }
            if (actor) {
              if (createdStatus === 'visited') {
                setStatusFilter('visited');
                if (visitedOwnerFilter === 'others') {
                  setVisitedOwnerFilter('mine');
                }
              } else {
                setStatusFilter('wishlist');
              }
            }
          }}
        />
      )}

      {liveDetailPlace && (
        <PlaceDetailSheet
          key={liveDetailPlace.id}
          actor={actor}
          unverifiedEmail={unverifiedUser?.email ?? null}
          place={liveDetailPlace}
          isHiddenInWishlist={
            actor ? myWishlistPlaceIds.has(liveDetailPlace.id) && hiddenWishlistSet.has(liveDetailPlace.id) : false
          }
          isInUserWishlist={actor ? myWishlistPlaceIds.has(liveDetailPlace.id) : false}
          likedReviewIds={likedReviewIdSet}
          likingReviewId={likingReviewId}
          initialShowReviewForm={Boolean(detailDraftOptions?.openReviewForm)}
          initialReviewRating={detailDraftOptions?.rating ?? 5}
          initialReviewPriceRating={detailDraftOptions?.priceRating ?? 3}
          initialReviewComment={detailDraftOptions?.comment ?? ''}
          onToggleHiddenWishlist={actor ? handleToggleHiddenWishlist : undefined}
          onToggleUserWishlist={actor ? handleTogglePlaceWishlist : undefined}
          onToggleReviewLike={handleToggleReviewLike}
          onRevertedToWishlist={(revertedPlace) => {
            setNotice(`${revertedPlace.name} Gitmek İstiyorum olarak güncellendi.`);
            window.setTimeout(() => setNotice(null), 2800);
          }}
          onRequestSignIn={() => openAuthModal('login')}
          onClose={handleCloseDetailPlace}
          onDeleted={handleCloseDetailPlace}
        />
      )}

      <AuthModal
        open={authModalOpen}
        theme={theme}
        initialMode={authModalMode}
        unverifiedUser={unverifiedUser}
        signingInWithGoogle={signingIn}
        onGoogleSignIn={handleGoogleSignIn}
        onGoogleCredentialSignIn={handleGoogleCredentialSignIn}
        onEmailLogin={handleEmailLogin}
        onEmailRegister={handleEmailRegister}
        onPasswordReset={handlePasswordReset}
        onResendVerification={handleResendVerification}
        onCheckVerification={() => handleCheckVerification(false)}
        onSignOut={handleSignOut}
        externalError={authError}
        onClearExternalError={() => setAuthError(null)}
        onClose={() => setAuthModalOpen(false)}
      />

      {authLoadingStage !== 'idle' && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[80] bg-[var(--app-bg)]/90 backdrop-blur-md flex items-center justify-center p-6"
        >
          <div className="w-full max-w-xs rounded-3xl bg-[var(--app-surface)] border border-[var(--app-border)] shadow-2xl p-6 text-center space-y-4">
            <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
              <div className="absolute inset-0 rounded-full border-2 border-emerald-500/25 border-t-emerald-600 animate-spin" />
              <GourmandLogo className="w-10 h-10" />
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {authLoadingStage === 'google-redirecting'
                  ? 'Google hesabına bağlanılıyor...'
                  : 'Google hesabınız doğrulanıyor...'}
              </p>
              <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                Ortak lezzet listeniz hazırlanıyor, lütfen bekleyin.
              </p>
            </div>
            {showCancelAuthOverlay && (
              <button
                type="button"
                onClick={() => {
                  setGoogleRedirectPending(false);
                  setAuthLoadingStage('idle');
                  setSigningIn(false);
                }}
                className="min-h-[38px] px-4 py-1.5 rounded-xl border border-[var(--app-border)] text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-[var(--app-surface-subtle)] transition-colors cursor-pointer"
              >
                Sayfaya Dön
              </button>
            )}
          </div>
        </div>
      )}

      {/* Non-shifting Floating Info Tip Overlay */}
      {activeInfoTip && infoTipContent[activeInfoTip] && (
        <div
          role="status"
          data-info-tip-panel="true"
          className="fixed bottom-20 md:bottom-6 left-4 right-4 md:left-auto md:right-6 md:max-w-md z-[60] rounded-2xl bg-slate-900 dark:bg-[var(--app-surface-subtle)] border border-slate-700 dark:border-[var(--app-border-strong)] text-white dark:text-zinc-100 px-4 py-3 text-xs flex items-start justify-between gap-3 shadow-2xl"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <span className="font-semibold text-white">
                {infoTipContent[activeInfoTip].title}:
              </span>{' '}
              <span className="text-slate-200 dark:text-zinc-300">
                {infoTipContent[activeInfoTip].text}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveInfoTip(null)}
            aria-label="Bilgi kutusunu kapat"
            className="min-h-[32px] min-w-[32px] -mr-1.5 -mt-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(pendingDeletePlace)}
        title={pendingDeletePlace ? `${pendingDeletePlace.name} silinsin mi?` : 'Mekân silinsin mi?'}
        description="Bu mekân kaydı ve size ait değerlendirmeler kalıcı olarak silinecektir. Bu işlem geri alınamaz."
        confirmLabel="Mekânı Sil"
        deleting={deletingPlace}
        error={deletePlaceError}
        onCancel={() => {
          if (!deletingPlace) {
            setPendingDeletePlace(null);
            setDeletePlaceError(null);
          }
        }}
        onConfirm={handleConfirmDeletePlace}
      />

      {/* Native Mobile App Bottom Navigation Bar */}
      <nav
        aria-label="Mobil hızlı işlemler"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--app-surface-translucent)] backdrop-blur-md border-t border-[var(--app-border)] pb-[env(safe-area-inset-bottom)]"
      >
        {actor ? (
          <div className="h-[60px] px-2 grid grid-cols-4 items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('visited');
                setVisitedOwnerFilter('all');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors ${
                statusFilter === 'visited'
                  ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/10'
                  : 'text-slate-600 dark:text-zinc-300 hover:bg-[var(--app-surface-subtle)]'
              }`}
            >
              <Compass className="w-4 h-4 shrink-0" />
              <span>Mekanlar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('wishlist');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`relative min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors ${
                statusFilter === 'wishlist'
                  ? 'text-orange-700 dark:text-orange-300 bg-orange-500/12'
                  : 'text-slate-600 dark:text-zinc-300 hover:bg-[var(--app-surface-subtle)]'
              }`}
            >
              <Bookmark className="w-4 h-4 shrink-0" />
              <span>Gidilecek</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="min-h-[44px] mx-0.5 inline-flex items-center justify-center gap-1 px-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold shadow-sm hover:bg-emerald-800 active:scale-[0.98] transition-all whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Ekle</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('hidden');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`relative min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors ${
                statusFilter === 'hidden'
                  ? 'text-slate-900 dark:text-zinc-100 bg-slate-500/15'
                  : 'text-slate-600 dark:text-zinc-300 hover:bg-[var(--app-surface-subtle)]'
              }`}
            >
              <EyeOff className="w-4 h-4 shrink-0" />
              <span>Gizliler</span>
              {hiddenWishlistCount > 0 && (
                <span className="absolute top-1 right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
                  {hiddenWishlistCount}
                </span>
              )}
            </button>
          </div>
        ) : (
          <div className="h-[60px] px-3 flex items-center justify-around gap-2">
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10"
            >
              <Compass className="w-4 h-4 shrink-0" />
              <span>Keşfet</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="min-h-[44px] flex-[1.4] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-emerald-700 text-white text-sm font-semibold shadow-sm hover:bg-emerald-800 active:scale-[0.98] transition-all"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Yeni Ekle</span>
            </button>

            <button
              type="button"
              onClick={() => openAuthModal('login')}
              disabled={signingIn}
              className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)] disabled:opacity-50 transition-colors"
            >
              {signingIn ? (
                <Loader2 className="w-4 h-4 animate-spin text-emerald-700 dark:text-emerald-400 shrink-0" />
              ) : (
                <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              )}
              <span>{unverifiedUser ? 'Doğrula' : 'Giriş Yap'}</span>
            </button>
          </div>
        )}
      </nav>

      <OfflineIndicator />
    </div>
  );
}
