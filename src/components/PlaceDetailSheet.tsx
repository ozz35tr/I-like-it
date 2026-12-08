import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeTurkishLira,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Heart,
  Link2,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Share2,
  Star,
  Trash2,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { formatFriendlyFirestoreError } from '../lib/firebase';
import {
  extractAllUrlsFromText,
  extractPromoLinkInput,
  extractSharedMapsInput,
  getPlaceExternalMapsUrl,
  getPromoPlatformLabel,
  maskAuthorName,
  normalizeLinkDedupeKey,
  resolveGoogleMapsLink,
} from '../lib/mapsLink';
import { sharePlaceDetails } from '../lib/sharePlace';
import {
  addReview,
  deleteReview,
  isLocalDeviceRecord,
  markPlaceAsWishlist,
  removePlace,
  subscribeUserOrLocalPlaceReviews,
  updateCoverImage,
  updateMapsUrl,
  updatePlaceDetails,
  updatePlaceMetadata,
  updatePromoUrl,
  updateReview,
  type CloudActor,
} from '../lib/placeRepository';
import {
  BUILT_IN_CATEGORY_KEYS,
  PRODUCT_TYPE_PRESETS,
  STORAGE_LIMITS,
  getCategoryLabel,
  type PlaceCategory,
  type PlaceItem,
  type PromoLinkItem,
  type ReviewItem,
} from '../types/place';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { LinkifiedText } from './LinkifiedText';
import { PhotoUploader } from './PhotoUploader';
import { PRICE_RATING_LABELS, PriceRatingDisplay, PriceRatingInput } from './PriceRating';
import { PromoPlatformIcon } from './PromoPlatformIcon';
import { ReceiptUploader } from './ReceiptUploader';
import { StarRatingDisplay, StarRatingInput } from './StarRating';
import { useSheetPullToDismiss } from '../hooks/useSheetPullToDismiss';

interface PlaceDetailSheetProps {
  actor?: CloudActor | null;
  unverifiedEmail?: string | null;
  place: PlaceItem;
  isInUserWishlist?: boolean;
  isFavorited?: boolean;
  initialShowReviewForm?: boolean;
  initialReviewRating?: 1 | 2 | 3 | 4 | 5;
  initialReviewPriceRating?: 1 | 2 | 3 | 4 | 5;
  initialReviewComment?: string;
  onToggleUserWishlist?: (place: PlaceItem) => Promise<void> | void;
  onToggleFavorite?: (place: PlaceItem) => Promise<void> | void;
  onRevertedToWishlist?: (place: PlaceItem) => void;
  onRequestSignIn?: () => void;
  onClose: () => void;
  onDeleted: () => void;
}

function formatDate(ts: number): string {
  if (!ts) return 'Az önce';
  return new Date(ts).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export const PlaceDetailSheet: React.FC<PlaceDetailSheetProps> = ({
  actor,
  unverifiedEmail = null,
  place,
  isInUserWishlist = false,
  isFavorited = false,
  initialShowReviewForm = false,
  initialReviewRating = 5,
  initialReviewPriceRating = 3,
  initialReviewComment = '',
  onToggleUserWishlist,
  onToggleFavorite,
  onRevertedToWishlist,
  onRequestSignIn,
  onClose,
  onDeleted,
}) => {
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [showReviewForm, setShowReviewForm] = useState(initialShowReviewForm);
  const reviewFormContainerRef = useRef<HTMLDivElement | null>(null);
  const reviewCommentRef = useRef<HTMLTextAreaElement | null>(null);
  const { backdropRef, sheetRef, headerRef, contentScrollRef } = useSheetPullToDismiss({
    onClose,
    mouseBreakpointPx: 1024,
    restrictTouchToBreakpoint: true,
  });
  const [confirmRevertWishlist, setConfirmRevertWishlist] = useState(false);
  const [revertingToWishlist, setRevertingToWishlist] = useState(false);

  const [rating, setRating] = useState<1 | 2 | 3 | 4 | 5>(initialReviewRating);
  const [priceRating, setPriceRating] = useState<1 | 2 | 3 | 4 | 5>(initialReviewPriceRating);
  const [newReviewRatingTab, setNewReviewRatingTab] = useState<'venue' | 'price'>('venue');
  const [comment, setComment] = useState(initialReviewComment);
  const [photos, setPhotos] = useState<string[]>([]);
  const [receiptImage, setReceiptImage] = useState('');
  const [receiptNote, setReceiptNote] = useState('');
  const [reviewSocialUrlInput, setReviewSocialUrlInput] = useState('');
  const [reviewSocialUrls, setReviewSocialUrls] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<'shared' | 'copied' | null>(null);
  const [sharing, setSharing] = useState(false);

  // Per-user own review editing state
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [editReviewRating, setEditReviewRating] = useState<1 | 2 | 3 | 4 | 5>(5);
  const [editReviewPriceRating, setEditReviewPriceRating] = useState<1 | 2 | 3 | 4 | 5 | undefined>(undefined);
  const [editReviewRatingTab, setEditReviewRatingTab] = useState<'venue' | 'price'>('venue');
  const [editReviewComment, setEditReviewComment] = useState('');
  const [editReviewPhotos, setEditReviewPhotos] = useState<string[]>([]);
  const [editReviewReceiptImage, setEditReviewReceiptImage] = useState('');
  const [editReviewReceiptNote, setEditReviewReceiptNote] = useState('');
  const [editReviewSocialUrlInput, setEditReviewSocialUrlInput] = useState('');
  const [editReviewSocialUrls, setEditReviewSocialUrls] = useState<string[]>([]);
  const [editReviewError, setEditReviewError] = useState<string | null>(null);
  const [savingReviewEdit, setSavingReviewEdit] = useState(false);

  const [editingLink, setEditingLink] = useState(false);
  const [linkDraft, setLinkDraft] = useState(place.mapsUrl || '');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [savingLink, setSavingLink] = useState(false);

  const [editingPromoLinkId, setEditingPromoLinkId] = useState<string | null>(null);
  const [addingPromoLink, setAddingPromoLink] = useState(false);
  const [promoDraft, setPromoDraft] = useState('');
  const [promoError, setPromoError] = useState<string | null>(null);
  const [savingPromo, setSavingPromo] = useState(false);
  const [copiedPromoLinkId, setCopiedPromoLinkId] = useState<string | null>(null);
  const [showAllCommunityLinks, setShowAllCommunityLinks] = useState(false);

  // Ek Bilgiler / Linkler editing
  const [editingExtraInfo, setEditingExtraInfo] = useState(false);
  const [extraInfoDraft, setExtraInfoDraft] = useState(place.extraInfo || '');
  const [savingExtraInfo, setSavingExtraInfo] = useState(false);

  // Cover photo editing (no rating/review required)
  const [editingCoverPhoto, setEditingCoverPhoto] = useState(false);
  const [coverPhotoDraft, setCoverPhotoDraft] = useState(place.coverImage || '');
  const [savingCoverPhoto, setSavingCoverPhoto] = useState(false);
  const [coverPhotoError, setCoverPhotoError] = useState<string | null>(null);

  // Multi-product, location & category metadata editing
  const [editingMeta, setEditingMeta] = useState(false);
  const [selectedCuisines, setSelectedCuisines] = useState<string[]>(place.cuisineTypes || []);
  const [customCuisineInput, setCustomCuisineInput] = useState('');
  const [locationDraft, setLocationDraft] = useState(place.locationArea || '');
  const [categoryDraft, setCategoryDraft] = useState<PlaceCategory>(place.category);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  // Delete confirmation states
  const [confirmDeletePlaceOpen, setConfirmDeletePlaceOpen] = useState(false);
  const [deletingPlace, setDeletingPlace] = useState(false);
  const [deletePlaceError, setDeletePlaceError] = useState<string | null>(null);
  const [pendingDeleteReview, setPendingDeleteReview] = useState<ReviewItem | null>(null);
  const [deletingReview, setDeletingReview] = useState(false);
  const [deleteReviewError, setDeleteReviewError] = useState<string | null>(null);

  const isLocalPlace = isLocalDeviceRecord(place.ownerId);
  const canWritePlaceOrReview = Boolean(actor) || isLocalPlace;
  const canAddReview = Boolean(actor);
  const canManagePlace = actor ? place.ownerId === actor.uid : isLocalPlace;
  const isWishlist = place.visitStatus === 'wishlist' && place.reviewCount === 0;
  const hasUserVisited = Boolean(
    actor && (place.ownerId === actor.uid || reviews.some((r) => r.ownerId === actor.uid))
  );
  const canRevertToWishlist = !isWishlist && (actor ? hasUserVisited : isLocalPlace);

  const distinctReviewerCount = new Set(reviews.map((r) => r.ownerId).filter(Boolean)).size;
  const visitorCount =
    !loadingReviews && reviews.length > 0
      ? Math.max(place.visitorCount ?? 0, distinctReviewerCount)
      : place.visitorCount ?? (isWishlist ? 0 : place.reviewCount > 0 ? 1 : 0);

  const hasAnyReceipt = Boolean(
    place.hasReceipt || reviews.some((r) => Boolean(r.receiptImage || r.receiptNote))
  );

  useEffect(() => {
    setLinkDraft(place.mapsUrl || '');
    setEditingLink(false);
    setLinkError(null);
  }, [place.id, place.mapsUrl]);

  useEffect(() => {
    setEditingPromoLinkId(null);
    setAddingPromoLink(false);
    setPromoDraft('');
    setPromoError(null);
    setCopiedPromoLinkId(null);
    setShowAllCommunityLinks(false);
    setReviewSocialUrlInput('');
    setReviewSocialUrls([]);
    setEditingReviewId(null);
    setEditReviewSocialUrlInput('');
    setEditReviewSocialUrls([]);
    setEditReviewError(null);
  }, [place.id]);

  useEffect(() => {
    setExtraInfoDraft(place.extraInfo || '');
  }, [place.extraInfo]);

  useEffect(() => {
    setCoverPhotoDraft(place.coverImage || '');
    setEditingCoverPhoto(false);
    setCoverPhotoError(null);
  }, [place.id, place.coverImage]);

  useEffect(() => {
    setSelectedCuisines(place.cuisineTypes || []);
    setLocationDraft(place.locationArea || '');
    setCategoryDraft(place.category);
  }, [place.cuisineTypes, place.locationArea, place.category]);

  useEffect(() => {
    setLoadingReviews(true);
    const unsub = subscribeUserOrLocalPlaceReviews(
      actor,
      place.id,
      (items) => {
        setReviews(items);
        setLoadingReviews(false);
      },
      (err) => {
        setError(formatFriendlyFirestoreError(err, 'Yorumlar yüklenemedi.'));
        setLoadingReviews(false);
      }
    );
    return () => unsub();
  }, [actor, place.id]);

  const openReviewForm = (focusComment = true) => {
    setError(null);
    setShowReviewForm(true);
    window.setTimeout(() => {
      reviewFormContainerRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
      if (focusComment) {
        reviewCommentRef.current?.focus({ preventScroll: true });
      }
    }, 60);
  };

  useEffect(() => {
    if (initialShowReviewForm) {
      openReviewForm(true);
    }
  }, [initialShowReviewForm]);

  const allPhotos = [
    ...(place.coverImage ? [place.coverImage] : []),
    ...reviews.flatMap((r) => r.photos || []),
  ].filter((src, idx, arr) => arr.indexOf(src) === idx);

  const hasAnyPhoto = allPhotos.length > 0 || Boolean(place.coverImage);
  const effectiveCoverOwnerId = place.coverImage
    ? place.coverImageOwnerId || place.ownerId
    : '';
  const canAddMissingCoverPhoto =
    Boolean(actor || isLocalPlace) &&
    !hasAnyPhoto &&
    (!loadingReviews || place.reviewCount === 0);
  const canEditExistingCoverPhoto = Boolean(
    place.coverImage && (actor ? effectiveCoverOwnerId === actor.uid : isLocalPlace)
  );
  const canManageCoverPhoto = canAddMissingCoverPhoto || canEditExistingCoverPhoto;

  const getReviewSocialUrls = (rev: ReviewItem): string[] => {
    const raw =
      rev.socialUrls && rev.socialUrls.length > 0
        ? rev.socialUrls
        : rev.socialUrl
          ? [rev.socialUrl]
          : [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const u of raw) {
      if (!u || !/^https?:\/\//i.test(u)) continue;
      const key = normalizeLinkDedupeKey(u);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(u);
    }
    return out;
  };

  const getCardSocialLinks = (): PromoLinkItem[] =>
    place.promoLinks && place.promoLinks.length > 0
      ? place.promoLinks.filter((item) => Boolean(item.url && /^https?:\/\//i.test(item.url)))
      : place.promoUrl && /^https?:\/\//i.test(place.promoUrl)
        ? [
            {
              id: 'primary',
              url: place.promoUrl,
              ownerId: place.promoUrlOwnerId || place.ownerId,
              authorName: place.authorName,
              createdAt: place.createdAt,
            },
          ]
        : [];

  const findDuplicatePlaceLinkError = (
    candidateUrls: string[],
    commentText: string,
    excludeReviewId?: string
  ): string | null => {
    const cardKeys = new Set(
      getCardSocialLinks()
        .map((l) => normalizeLinkDedupeKey(l.url))
        .filter(Boolean)
    );
    const otherReviewKeys = new Set<string>();
    for (const rev of reviews) {
      if (excludeReviewId && rev.id === excludeReviewId) continue;
      for (const u of getReviewSocialUrls(rev)) {
        const key = normalizeLinkDedupeKey(u);
        if (key) otherReviewKeys.add(key);
      }
      for (const u of extractAllUrlsFromText(rev.comment)) {
        const key = normalizeLinkDedupeKey(u);
        if (key) otherReviewKeys.add(key);
      }
    }

    const seenCandidate = new Set<string>();
    for (const u of candidateUrls) {
      const key = normalizeLinkDedupeKey(u);
      if (!key) continue;
      if (seenCandidate.has(key)) {
        return 'Aynı bağlantıyı birden fazla kez ekleyemezsiniz.';
      }
      seenCandidate.add(key);
      if (cardKeys.has(key)) {
        return 'Bu bağlantı mekânın ana sosyal medya linkinde zaten ekli.';
      }
      if (otherReviewKeys.has(key)) {
        return 'Bu bağlantı daha önce başka bir yorumda paylaşılmış.';
      }
    }

    for (const u of extractAllUrlsFromText(commentText)) {
      const key = normalizeLinkDedupeKey(u);
      if (!key) continue;
      if (cardKeys.has(key) || otherReviewKeys.has(key)) {
        return 'Yorum metnindeki bir bağlantı bu mekânda zaten paylaşılmış.';
      }
    }
    return null;
  };

  const resolveReviewSocialUrlsInput = (
    currentList: string[],
    draftInput: string
  ): { urls: string[] | null; error: string | null } => {
    const next = [...currentList];
    const rawDraft = draftInput.trim();
    if (rawDraft) {
      const { url } = extractPromoLinkInput(rawDraft);
      if (!url) {
        return {
          urls: null,
          error:
            'Geçerli bir sosyal medya veya web bağlantısı girin (Instagram, YouTube, TikTok veya web).',
        };
      }
      const key = normalizeLinkDedupeKey(url);
      if (next.some((u) => normalizeLinkDedupeKey(u) === key)) {
        return { urls: null, error: 'Bu bağlantı listede zaten mevcut.' };
      }
      if (next.length >= STORAGE_LIMITS.MAX_REVIEW_SOCIAL_LINKS) {
        return {
          urls: null,
          error: `Bir yoruma en fazla ${STORAGE_LIMITS.MAX_REVIEW_SOCIAL_LINKS} bağlantı eklenebilir.`,
        };
      }
      next.push(url);
    }
    return { urls: next, error: null };
  };

  const handleAddNewReviewSocialLinkChip = () => {
    const raw = reviewSocialUrlInput.trim();
    if (!raw) return;
    const { urls, error: resErr } = resolveReviewSocialUrlsInput(reviewSocialUrls, raw);
    if (resErr || !urls) {
      setError(resErr || 'Geçerli bir bağlantı girin.');
      return;
    }
    const dupErr = findDuplicatePlaceLinkError(urls, '');
    if (dupErr) {
      setError(dupErr);
      return;
    }
    setError(null);
    setReviewSocialUrls(urls);
    setReviewSocialUrlInput('');
  };

  const handleAddEditReviewSocialLinkChip = (revId: string) => {
    const raw = editReviewSocialUrlInput.trim();
    if (!raw) return;
    const { urls, error: resErr } = resolveReviewSocialUrlsInput(editReviewSocialUrls, raw);
    if (resErr || !urls) {
      setEditReviewError(resErr || 'Geçerli bir bağlantı girin.');
      return;
    }
    const dupErr = findDuplicatePlaceLinkError(urls, '', revId);
    if (dupErr) {
      setEditReviewError(dupErr);
      return;
    }
    setEditReviewError(null);
    setEditReviewSocialUrls(urls);
    setEditReviewSocialUrlInput('');
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAddReview) {
      setError('Yorum yazmak ve tıklanabilir bağlantı eklemek için giriş yapmanız gerekiyor.');
      return;
    }
    const trimmed = comment.trim();
    if (trimmed.length < STORAGE_LIMITS.COMMENT_MIN) {
      setError('Lütfen en az 2 karakterlik bir yorum yazın.');
      return;
    }
    const { urls, error: linkResolveErr } = resolveReviewSocialUrlsInput(
      reviewSocialUrls,
      reviewSocialUrlInput
    );
    if (linkResolveErr || !urls) {
      setError(linkResolveErr || 'Geçerli bir sosyal medya bağlantısı girin.');
      return;
    }
    const dupErr = findDuplicatePlaceLinkError(urls, trimmed);
    if (dupErr) {
      setError(dupErr);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await addReview(actor, {
        placeId: place.id,
        rating,
        priceRating,
        comment: trimmed,
        photos,
        receiptImage,
        receiptNote: receiptNote.trim().slice(0, STORAGE_LIMITS.RECEIPT_NOTE_MAX),
        ...(urls.length > 0 ? { socialUrl: urls[0], socialUrls: urls } : {}),
      });
      setComment('');
      setPhotos([]);
      setReceiptImage('');
      setReceiptNote('');
      setReviewSocialUrlInput('');
      setReviewSocialUrls([]);
      setRating(5);
      setPriceRating(3);
      setNewReviewRatingTab('venue');
      setShowReviewForm(false);
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, 'Yorum eklenemedi.'));
    } finally {
      setSubmitting(false);
    }
  };

  const startEditingReview = (rev: ReviewItem) => {
    setError(null);
    setEditReviewError(null);
    setEditingReviewId(rev.id);
    setEditReviewRating(rev.rating);
    setEditReviewPriceRating(rev.priceRating);
    setEditReviewRatingTab('venue');
    setEditReviewComment(rev.comment);
    setEditReviewPhotos(rev.photos || []);
    setEditReviewReceiptImage(rev.receiptImage || '');
    setEditReviewReceiptNote(rev.receiptNote || '');
    setEditReviewSocialUrls(getReviewSocialUrls(rev));
    setEditReviewSocialUrlInput('');
  };

  const handleSaveReviewEdit = async (e: React.FormEvent, rev: ReviewItem) => {
    e.preventDefault();
    if (actor && rev.ownerId !== actor.uid) {
      setEditReviewError('Yalnızca kendi yorumunuzu düzenleyebilirsiniz.');
      return;
    }
    const trimmed = editReviewComment.trim();
    if (trimmed.length < STORAGE_LIMITS.COMMENT_MIN) {
      setEditReviewError('Lütfen en az 2 karakterlik bir yorum yazın.');
      return;
    }
    const { urls, error: linkResolveErr } = resolveReviewSocialUrlsInput(
      editReviewSocialUrls,
      editReviewSocialUrlInput
    );
    if (linkResolveErr || !urls) {
      setEditReviewError(linkResolveErr || 'Geçerli bir sosyal medya bağlantısı girin.');
      return;
    }
    const dupErr = findDuplicatePlaceLinkError(urls, trimmed, rev.id);
    if (dupErr) {
      setEditReviewError(dupErr);
      return;
    }
    setSavingReviewEdit(true);
    setEditReviewError(null);
    setError(null);
    try {
      await updateReview(actor, {
        placeId: place.id,
        reviewId: rev.id,
        rating: editReviewRating,
        priceRating: editReviewPriceRating,
        comment: trimmed,
        photos: editReviewPhotos,
        receiptImage: editReviewReceiptImage,
        receiptNote: editReviewReceiptNote.trim().slice(0, STORAGE_LIMITS.RECEIPT_NOTE_MAX),
        socialUrl: urls[0] || '',
        socialUrls: urls,
      });
      setEditingReviewId(null);
      setEditReviewSocialUrlInput('');
      setEditReviewSocialUrls([]);
    } catch (err) {
      setEditReviewError(formatFriendlyFirestoreError(err, 'Yorum güncellenemedi.'));
    } finally {
      setSavingReviewEdit(false);
    }
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageMapsUrl || savingLink) return;
    const trimmed = linkDraft.trim();
    if (!trimmed) {
      if (!hasSavedMapsUrl) {
        setLinkError('Lütfen eklemek için geçerli bir Google Haritalar bağlantısı girin.');
        return;
      }
      setSavingLink(true);
      setLinkError(null);
      try {
        await updateMapsUrl(actor, place.id, '', isWishlist);
        setEditingLink(false);
      } catch (err) {
        setLinkError(formatFriendlyFirestoreError(err, 'Bağlantı güncellenemedi.'));
      } finally {
        setSavingLink(false);
      }
      return;
    }
    const { url } = extractSharedMapsInput(trimmed);
    if (!url) {
      setLinkError('Geçerli bir Google Haritalar bağlantısı girin.');
      return;
    }
    setSavingLink(true);
    setLinkError(null);
    try {
      await updateMapsUrl(actor, place.id, url, isWishlist);
      const resolved = await resolveGoogleMapsLink(url);
      if (resolved) {
        const nextArea = place.locationArea || resolved.locationArea || undefined;
        const nextLat = place.lat ?? resolved.lat ?? null;
        const nextLng = place.lng ?? resolved.lng ?? null;
        if (nextArea || (nextLat !== null && nextLng !== null)) {
          await updatePlaceMetadata(
            actor,
            place.id,
            {
              locationArea: nextArea,
              lat: nextLat,
              lng: nextLng,
            },
            isWishlist
          );
        }
      }
      setLinkDraft(url);
      setEditingLink(false);
    } catch (err) {
      setLinkError(formatFriendlyFirestoreError(err, 'Bağlantı güncellenemedi.'));
    } finally {
      setSavingLink(false);
    }
  };

  const isPromoUrlUsedInReviews = (url: string): boolean => {
    const targetKey = normalizeLinkDedupeKey(url);
    if (!targetKey) return false;
    for (const rev of reviews) {
      for (const u of getReviewSocialUrls(rev)) {
        if (normalizeLinkDedupeKey(u) === targetKey) return true;
      }
      for (const u of extractAllUrlsFromText(rev.comment)) {
        if (normalizeLinkDedupeKey(u) === targetKey) return true;
      }
    }
    return false;
  };

  const handleSaveNewPromoLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAddSocialLink || savingPromo) return;
    const trimmed = promoDraft.trim();
    if (!trimmed) {
      setPromoError('Lütfen eklemek için geçerli bir sosyal medya bağlantısı girin.');
      return;
    }

    const { url } = extractPromoLinkInput(trimmed);
    if (!url) {
      setPromoError('Geçerli bir sosyal medya bağlantısı girin (Instagram, YouTube, Facebook veya web).');
      return;
    }
    if (isPromoUrlUsedInReviews(url)) {
      setPromoError('Bu bağlantı bu mekândaki bir yorumda zaten paylaşılmış.');
      return;
    }

    setSavingPromo(true);
    setPromoError(null);
    try {
      await updatePromoUrl(actor, place.id, url, { action: 'add', isWishlist });
      setPromoDraft('');
      setAddingPromoLink(false);
    } catch (err) {
      setPromoError(formatFriendlyFirestoreError(err, 'Sosyal medya linki eklenemedi.'));
    } finally {
      setSavingPromo(false);
    }
  };

  const handleSaveExistingPromoLink = async (e: React.FormEvent, link: PromoLinkItem) => {
    e.preventDefault();
    if (!canManageSingleSocialLink(link) || savingPromo) return;
    const trimmed = promoDraft.trim();
    if (!trimmed) {
      setSavingPromo(true);
      setPromoError(null);
      try {
        await updatePromoUrl(actor, place.id, '', {
          linkId: link.id,
          action: 'delete',
          isWishlist,
        });
        setEditingPromoLinkId(null);
        setPromoDraft('');
      } catch (err) {
        setPromoError(formatFriendlyFirestoreError(err, 'Sosyal medya linki kaldırılamadı.'));
      } finally {
        setSavingPromo(false);
      }
      return;
    }

    const { url } = extractPromoLinkInput(trimmed);
    if (!url) {
      setPromoError('Geçerli bir sosyal medya bağlantısı girin (Instagram, YouTube, Facebook veya web).');
      return;
    }
    if (isPromoUrlUsedInReviews(url)) {
      setPromoError('Bu bağlantı bu mekândaki bir yorumda zaten paylaşılmış.');
      return;
    }

    setSavingPromo(true);
    setPromoError(null);
    try {
      await updatePromoUrl(actor, place.id, url, {
        linkId: link.id,
        action: 'update',
        isWishlist,
      });
      setPromoDraft('');
      setEditingPromoLinkId(null);
    } catch (err) {
      setPromoError(formatFriendlyFirestoreError(err, 'Sosyal medya linki güncellenemedi.'));
    } finally {
      setSavingPromo(false);
    }
  };

  const handleDeleteExistingPromoLink = async (link: PromoLinkItem) => {
    if (!canManageSingleSocialLink(link) || savingPromo) return;
    setSavingPromo(true);
    setPromoError(null);
    try {
      await updatePromoUrl(actor, place.id, '', {
        linkId: link.id,
        action: 'delete',
        isWishlist,
      });
      setEditingPromoLinkId(null);
      setPromoDraft('');
    } catch (err) {
      setPromoError(formatFriendlyFirestoreError(err, 'Sosyal medya linki kaldırılamadı.'));
    } finally {
      setSavingPromo(false);
    }
  };

  const toggleCuisineTag = (label: string) => {
    const clean = label.trim().slice(0, STORAGE_LIMITS.CUISINE_TYPE_MAX);
    if (!clean) return;
    const key = clean.toLocaleLowerCase('tr');

    setSelectedCuisines((prev) => {
      const exists = prev.some((item) => item.toLocaleLowerCase('tr') === key);
      if (exists) {
        return prev.filter((item) => item.toLocaleLowerCase('tr') !== key);
      }
      if (prev.length >= STORAGE_LIMITS.MAX_CUISINE_TYPES) {
        return prev;
      }
      return [...prev, clean];
    });
  };

  const handleAddCustomCuisine = () => {
    const parts = customCuisineInput
      .split(',')
      .map((s) => s.trim().slice(0, STORAGE_LIMITS.CUISINE_TYPE_MAX))
      .filter(Boolean);
    if (parts.length === 0) return;

    setSelectedCuisines((prev) => {
      const next = [...prev];
      for (const p of parts) {
        if (next.length >= STORAGE_LIMITS.MAX_CUISINE_TYPES) break;
        if (!next.some((item) => item.toLocaleLowerCase('tr') === p.toLocaleLowerCase('tr'))) {
          next.push(p);
        }
      }
      return next;
    });
    setCustomCuisineInput('');
  };

  const handleAddCustomCategory = () => {
    const clean = customCategoryInput.trim().slice(0, STORAGE_LIMITS.CATEGORY_MAX);
    if (!clean) return;
    setCategoryDraft(clean);
    setCustomCategoryInput('');
  };

  const handleSaveExtraInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManagePlace || savingExtraInfo) return;
    setSavingExtraInfo(true);
    setError(null);
    try {
      const clean = extraInfoDraft.trim().slice(0, STORAGE_LIMITS.EXTRA_INFO_MAX);
      await updatePlaceDetails(actor, place.id, { extraInfo: clean }, isWishlist);
      setExtraInfoDraft(clean);
      setEditingExtraInfo(false);
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, 'Ek bilgiler kaydedilemedi.'));
    } finally {
      setSavingExtraInfo(false);
    }
  };

  const handleSaveCoverPhoto = async () => {
    if (!canManageCoverPhoto || savingCoverPhoto) return;
    if (!hasAnyPhoto && !coverPhotoDraft.trim()) {
      setCoverPhotoError('Lütfen eklemek için bir fotoğraf seçin.');
      return;
    }
    setSavingCoverPhoto(true);
    setCoverPhotoError(null);
    setError(null);
    try {
      await updateCoverImage(actor, place.id, coverPhotoDraft, isWishlist);
      setEditingCoverPhoto(false);
    } catch (err) {
      setCoverPhotoError(formatFriendlyFirestoreError(err, 'Mekân fotoğrafı kaydedilemedi.'));
    } finally {
      setSavingCoverPhoto(false);
    }
  };

  const handleRevertToWishlist = async () => {
    if (revertingToWishlist) return;
    setRevertingToWishlist(true);
    setError(null);
    try {
      await markPlaceAsWishlist(actor, place);
      setConfirmRevertWishlist(false);
      setEditingReviewId(null);
      onRevertedToWishlist?.(place);
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, 'Mekân durumu Gidilecek olarak güncellenemedi.'));
    } finally {
      setRevertingToWishlist(false);
    }
  };

  const handleSaveMeta = async () => {
    setSavingMeta(true);
    setError(null);
    try {
      const pendingCustom = customCuisineInput
        .split(',')
        .map((s) => s.trim().slice(0, STORAGE_LIMITS.CUISINE_TYPE_MAX))
        .filter(Boolean);
      const nextCuisines = [...selectedCuisines];
      for (const p of pendingCustom) {
        if (nextCuisines.length >= STORAGE_LIMITS.MAX_CUISINE_TYPES) break;
        if (!nextCuisines.some((item) => item.toLocaleLowerCase('tr') === p.toLocaleLowerCase('tr'))) {
          nextCuisines.push(p);
        }
      }

      const pendingCategory = customCategoryInput.trim().slice(0, STORAGE_LIMITS.CATEGORY_MAX);
      const nextCategory = pendingCategory || categoryDraft;

      await updatePlaceMetadata(
        actor,
        place.id,
        {
          cuisineTypes: nextCuisines,
          cuisineType: nextCuisines.join(', '),
          locationArea: locationDraft.trim().slice(0, STORAGE_LIMITS.LOCATION_AREA_MAX),
          category: nextCategory,
        },
        isWishlist
      );
      setSelectedCuisines(nextCuisines);
      setCategoryDraft(nextCategory);
      setCustomCuisineInput('');
      setCustomCategoryInput('');
      setEditingMeta(false);
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, 'Ürün çeşidi ve bölge kaydedilemedi.'));
    } finally {
      setSavingMeta(false);
    }
  };

  const handleConfirmDeletePlace = async () => {
    if (deletingPlace) return;
    setDeletingPlace(true);
    setDeletePlaceError(null);
    setError(null);
    try {
      await removePlace(actor, place.id, isWishlist);
      setConfirmDeletePlaceOpen(false);
      onDeleted();
    } catch (err) {
      const message = formatFriendlyFirestoreError(err, 'Mekan silinemedi.');
      setDeletePlaceError(message);
      setError(message);
    } finally {
      setDeletingPlace(false);
    }
  };

  const handleConfirmDeleteReview = async () => {
    if (!pendingDeleteReview || deletingReview) return;
    setDeletingReview(true);
    setDeleteReviewError(null);
    setError(null);
    try {
      await deleteReview(actor, place.id, pendingDeleteReview.id);
      setPendingDeleteReview(null);
    } catch (err) {
      const message = formatFriendlyFirestoreError(err, 'Yorum silinemedi.');
      setDeleteReviewError(message);
      setError(message);
    } finally {
      setDeletingReview(false);
    }
  };

  const hasSavedMapsUrl = Boolean(place.mapsUrl && /^https?:\/\//i.test(place.mapsUrl));
  const effectiveMapsUrlOwnerId = hasSavedMapsUrl ? place.mapsUrlOwnerId || place.ownerId : '';
  const canManageMapsUrl = !hasSavedMapsUrl
    ? canWritePlaceOrReview
    : actor
      ? effectiveMapsUrlOwnerId === actor.uid
      : isLocalPlace;

  const socialLinks: PromoLinkItem[] = getCardSocialLinks();
  const canAddSocialLink = canManagePlace && socialLinks.length === 0;
  const canManageSingleSocialLink = (_link: PromoLinkItem): boolean => canManagePlace;
  const communitySocialEntries = reviews.flatMap((rev) =>
    getReviewSocialUrls(rev).map((url, idx) => ({
      id: `${rev.id}-${idx}`,
      reviewId: rev.id,
      url,
      authorName: rev.authorName,
      ownerId: rev.ownerId,
    }))
  );
  const fallbackSearchUrl = getPlaceExternalMapsUrl(place);

  const handleCopyMapsUrl = async () => {
    if (!hasSavedMapsUrl || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(place.mapsUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyPromoUrl = async (linkId: string, url: string) => {
    if (!url || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPromoLinkId(linkId);
      window.setTimeout(() => setCopiedPromoLinkId(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSharePlace = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const result = await sharePlaceDetails(place);
      if (result === 'shared' || result === 'copied') {
        setShareFeedback(result);
        window.setTimeout(() => setShareFeedback(null), 2200);
      } else if (result === 'unsupported') {
        setError('Bu tarayıcıda paylaşım veya pano kopyalama desteklenmiyor.');
      }
    } finally {
      setSharing(false);
    }
  };

  const renderReviewFormPanel = () => (
    <div ref={reviewFormContainerRef} id="place-review-form" className="scroll-mt-4">
      {!canAddReview ? (
        <div className="rounded-2xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] p-4 space-y-3 text-center">
          <p className="text-xs text-slate-700 dark:text-zinc-200 leading-relaxed">
            {unverifiedEmail
              ? `Bu mekana yorum yazmak ve tıklanabilir linkler eklemek için önce ${unverifiedEmail} adresine gönderilen doğrulama bağlantısını onaylayın.`
              : 'Yorum yazmak ve tıklanabilir linkler eklemek için yalnızca giriş yapmış kullanıcılar işlem yapabilir.'}
          </p>
          {onRequestSignIn && (
            <button
              type="button"
              onClick={onRequestSignIn}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors"
            >
              <Users className="w-4 h-4" />
              <span>{unverifiedEmail ? 'E-postayı Doğrula' : 'Giriş Yap / Kayıt Ol'}</span>
            </button>
          )}
        </div>
      ) : (
        <form
          onSubmit={(e) => void handleSubmitReview(e)}
          className="rounded-2xl bg-[var(--app-surface-soft)] border border-emerald-500/40 dark:border-emerald-400/35 p-4 space-y-3.5 shadow-xs"
        >
          {isWishlist && (
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-[var(--app-border)]">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Gidildi Olarak İşaretle &amp; Puanla</span>
              </span>
              <button
                type="button"
                onClick={() => setShowReviewForm(false)}
                className="text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
              >
                Vazgeç
              </button>
            </div>
          )}

          <div className="space-y-2">
            <div
              role="tablist"
              aria-label="Yorum puanlama türü"
              className="grid grid-cols-2 gap-1.5 p-1 bg-[var(--app-surface-subtle)] rounded-xl"
            >
              <button
                type="button"
                role="tab"
                aria-selected={newReviewRatingTab === 'venue'}
                onClick={() => setNewReviewRatingTab('venue')}
                className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  newReviewRatingTab === 'venue'
                    ? 'bg-[var(--app-surface)] text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100'
                }`}
              >
                <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500 shrink-0" />
                <span>Lokanta Puanı · {rating}/5</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={newReviewRatingTab === 'price'}
                onClick={() => setNewReviewRatingTab('price')}
                className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  newReviewRatingTab === 'price'
                    ? 'bg-[var(--app-surface)] text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100'
                }`}
              >
                <BadgeTurkishLira className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Fiyat Puanı · {priceRating}/5</span>
              </button>
            </div>
            {newReviewRatingTab === 'venue' ? (
              <StarRatingInput value={rating} onChange={setRating} />
            ) : (
              <PriceRatingInput value={priceRating} onChange={setPriceRating} />
            )}
          </div>

          <div>
            <label
              htmlFor="new-review-comment"
              className="block text-xs font-semibold text-slate-700 dark:text-zinc-200 mb-1"
            >
              Yorumunuz
            </label>
            <textarea
              ref={reviewCommentRef}
              id="new-review-comment"
              required
              rows={3}
              maxLength={STORAGE_LIMITS.COMMENT_MAX}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Notunuzu yazın..."
              className="w-full px-3 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-base sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <PhotoUploader photos={photos} onChange={setPhotos} />

          <ReceiptUploader
            receiptImage={receiptImage}
            receiptNote={receiptNote}
            onImageChange={setReceiptImage}
            onNoteChange={setReceiptNote}
          />

          <div className="space-y-2">
            <label
              htmlFor="new-review-social-url"
              className="block text-xs font-semibold text-slate-700 dark:text-zinc-200"
            >
              Kişisel Sosyal Medya / Video Linkleri{' '}
              <span className="font-normal text-slate-500 dark:text-zinc-400">
                (İsteğe bağlı, en fazla {STORAGE_LIMITS.MAX_REVIEW_SOCIAL_LINKS})
              </span>
            </label>
            {reviewSocialUrls.length > 0 && (
              <div className="space-y-1.5">
                {reviewSocialUrls.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <PromoPlatformIcon url={url} className="w-4 h-4 shrink-0" />
                      <span className="font-mono text-[11px] text-slate-700 dark:text-zinc-200 truncate">
                        {url}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setReviewSocialUrls((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Bağlantıyı kaldır"
                      className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {reviewSocialUrls.length < STORAGE_LIMITS.MAX_REVIEW_SOCIAL_LINKS && (
              <div className="flex items-center gap-2">
                <div className="relative flex-1 flex items-center min-w-0">
                  <span className="absolute left-3 pointer-events-none flex items-center justify-center">
                    {extractPromoLinkInput(reviewSocialUrlInput).url ? (
                      <PromoPlatformIcon
                        url={extractPromoLinkInput(reviewSocialUrlInput).url!}
                        className="w-4 h-4"
                      />
                    ) : (
                      <Globe className="w-4 h-4 text-slate-400 dark:text-zinc-400" />
                    )}
                  </span>
                  <input
                    id="new-review-social-url"
                    type="text"
                    inputMode="url"
                    maxLength={STORAGE_LIMITS.PROMO_URL_MAX}
                    value={reviewSocialUrlInput}
                    onChange={(e) => setReviewSocialUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddNewReviewSocialLinkChip();
                      }
                    }}
                    placeholder="https://... (Instagram, YouTube, TikTok veya web)"
                    className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-base sm:text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddNewReviewSocialLinkChip}
                  disabled={!reviewSocialUrlInput.trim()}
                  className="min-h-[40px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-[var(--app-surface-subtle)] disabled:opacity-45 shrink-0 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ekle</span>
                </button>
              </div>
            )}
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Birden fazla paylaşım linki (Reels, video, web) ekleyebilirsiniz; yorum metnindeki linkler de tıklanabilir olur ve aynı link tekrar eklenemez.
            </p>
          </div>

          {error && (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 font-medium break-words">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[44px] rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {submitting
                ? 'Kaydediliyor...'
                : isWishlist
                  ? 'Gidildi Olarak Kaydet & Puanla'
                  : 'Yorumu Kaydet'}
            </span>
          </button>
        </form>
      )}
    </div>
  );

  return (
    <>
      <div
        ref={backdropRef}
        className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end bg-slate-900/55 dark:bg-black/70 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-place-title"
      >
        <div
          ref={sheetRef}
          className="w-full lg:max-w-lg max-h-[92dvh] lg:max-h-full bg-[var(--app-surface)] rounded-t-3xl lg:rounded-none lg:border-l border-[var(--app-border)] shadow-2xl flex flex-col overflow-hidden will-change-transform"
        >
          <div
            ref={headerRef}
            className="shrink-0 touch-none lg:touch-auto select-none lg:select-auto cursor-grab active:cursor-grabbing lg:cursor-auto"
          >
            <div
              aria-label="Kapatmak için aşağı çekin"
              className="lg:hidden pt-3 pb-2.5 flex justify-center"
            >
              <div className="w-11 h-1.5 rounded-full bg-slate-300 dark:bg-zinc-600" />
            </div>

            <div className="px-5 py-3 border-b border-[var(--app-border)] flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                  {getCategoryLabel(place.category)}
                  {place.locationArea ? ` · ${place.locationArea}` : ''}
                  {place.cuisineType ? ` · ${place.cuisineType}` : ''}
                  {' · '}Ekleyen: <span className="font-medium text-slate-700 dark:text-zinc-200">{maskAuthorName(place.authorName)}</span>
                </p>
                <h2 id="detail-place-title" className="text-lg font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {place.name}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={sharing}
                  onClick={() => void handleSharePlace()}
                  aria-label={`${place.name} mekânını paylaş`}
                  className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-50 ${
                    shareFeedback
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-400/35 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[var(--app-surface)] border-[var(--app-border)] text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)] hover:text-emerald-700 dark:hover:text-emerald-300 hover:border-emerald-200 dark:hover:border-emerald-400/40'
                  }`}
                >
                  {sharing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : shareFeedback ? (
                    <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                  ) : (
                    <Share2 className="w-4 h-4" />
                  )}
                  <span>
                    {shareFeedback === 'copied'
                      ? 'Kopyalandı'
                      : shareFeedback === 'shared'
                        ? 'Paylaşıldı'
                        : 'Paylaş'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Kapat"
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-[var(--app-surface-subtle)]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>

          <div ref={contentScrollRef} className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-5">
            {(allPhotos.length > 0 || canManageCoverPhoto || (!actor && !isLocalPlace && !hasAnyPhoto && onRequestSignIn)) && (
              <div className="space-y-2.5">
                {allPhotos.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {allPhotos.slice(0, 6).map((src, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setLightboxImage(src)}
                        className="aspect-[4/3] rounded-xl overflow-hidden bg-[var(--app-surface-subtle)] border border-[var(--app-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                      >
                        <img
                          src={src}
                          alt={`${place.name} fotoğraf ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}

                {canManageCoverPhoto ? (
                  editingCoverPhoto ? (
                    <div className="rounded-2xl bg-[var(--app-surface-soft)] border border-emerald-500/40 dark:border-emerald-400/35 p-3.5 space-y-3">
                      <PhotoUploader
                        maxPhotos={1}
                        photos={coverPhotoDraft ? [coverPhotoDraft] : []}
                        onChange={(next) => {
                          setCoverPhotoDraft(next[0] || '');
                          setCoverPhotoError(null);
                        }}
                        label={place.coverImage ? 'Mekân Fotoğrafını Güncelle' : 'Mekân Fotoğrafı Ekle'}
                      />
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Mekâna henüz gitmemiş olsanız da puan veya yorum eklemeden fotoğraf kaydedebilirsiniz.
                      </p>
                      {coverPhotoError && (
                        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 font-medium break-words">
                          {coverPhotoError}
                        </p>
                      )}
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={savingCoverPhoto}
                          onClick={() => {
                            setEditingCoverPhoto(false);
                            setCoverPhotoDraft(place.coverImage || '');
                            setCoverPhotoError(null);
                          }}
                          className="min-h-[38px] px-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-[var(--app-surface-subtle)] disabled:opacity-50"
                        >
                          İptal
                        </button>
                        <button
                          type="button"
                          disabled={savingCoverPhoto || coverPhotoDraft === (place.coverImage || '')}
                          onClick={() => void handleSaveCoverPhoto()}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {savingCoverPhoto && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{savingCoverPhoto ? 'Kaydediliyor...' : 'Kaydet'}</span>
                        </button>
                      </div>
                    </div>
                  ) : !hasAnyPhoto ? (
                    <div className="rounded-xl bg-[var(--app-surface-soft)] border border-dashed border-[var(--app-border)] px-3 py-2.5 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <Camera className="w-4 h-4 text-slate-400 dark:text-zinc-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-700 dark:text-zinc-200 truncate">
                            Mekân fotoğrafı eklenmemiş
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                            Puan veya yorum olmadan da ekleyebilirsiniz
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCoverPhotoError(null);
                          setCoverPhotoDraft(place.coverImage || '');
                          setEditingCoverPhoto(true);
                        }}
                        className="min-h-[36px] shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Fotoğraf Ekle</span>
                      </button>
                    </div>
                  ) : canEditExistingCoverPhoto ? (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setCoverPhotoError(null);
                          setCoverPhotoDraft(place.coverImage || '');
                          setEditingCoverPhoto(true);
                        }}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--app-surface-soft)] border border-[var(--app-border)] text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)] hover:text-emerald-700 dark:hover:text-emerald-300"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Mekân Fotoğrafını Güncelle</span>
                      </button>
                    </div>
                  ) : null
                ) : (
                  !actor &&
                  !isLocalPlace &&
                  !hasAnyPhoto &&
                  onRequestSignIn && (
                    <div className="rounded-xl bg-[var(--app-surface-soft)] border border-dashed border-[var(--app-border)] px-3 py-2.5 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <Camera className="w-4 h-4 text-slate-400 dark:text-zinc-400 shrink-0" />
                        <span className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                          Mekân fotoğrafı eklenmemiş
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={onRequestSignIn}
                        className="min-h-[34px] shrink-0 px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                      >
                        Eklemek için giriş yap
                      </button>
                    </div>
                  )
                )}
              </div>
            )}

            {isWishlist && (
              actor ? (
                <div
                  className={`rounded-2xl border p-4 space-y-2.5 ${
                    isInUserWishlist
                      ? 'bg-amber-50/70 dark:bg-orange-500/12 border-amber-200 dark:border-orange-400/35'
                      : 'bg-stone-100/80 dark:bg-zinc-900/85 theme-gray:bg-white/[0.06] border-[var(--app-border)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`flex items-center gap-2 text-xs font-semibold ${
                        isInUserWishlist
                          ? 'text-amber-900 dark:text-orange-200'
                          : 'text-slate-700 dark:text-zinc-200'
                      }`}
                    >
                      <Bookmark
                        className={`w-4 h-4 shrink-0 ${
                          isInUserWishlist
                            ? 'text-amber-600 dark:text-orange-300'
                            : 'text-slate-500 dark:text-zinc-400'
                        }`}
                      />
                      <span>
                        {isInUserWishlist
                          ? 'Kişisel Gitmek İstiyorum Listenizde · Henüz puanlanmadı'
                          : 'Henüz değerlendirme paylaşılmadı'}
                      </span>
                    </div>
                  </div>
                  {place.latestComment && (
                    <p
                      className={`text-xs leading-relaxed ${
                        isInUserWishlist
                          ? 'text-amber-950 dark:text-orange-100'
                          : 'text-slate-700 dark:text-zinc-300'
                      }`}
                    >
                      {place.latestComment}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {onToggleUserWishlist && (
                      <button
                        type="button"
                        onClick={() => {
                          void onToggleUserWishlist(place);
                        }}
                        className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors active:scale-[0.98] ${
                          isInUserWishlist
                            ? 'bg-amber-100 dark:bg-orange-500/25 border-amber-300 dark:border-orange-400/45 text-amber-950 dark:text-orange-100 hover:bg-amber-200/70 dark:hover:bg-orange-500/35'
                            : 'bg-[var(--app-surface)] border-amber-300 dark:border-orange-400/40 text-amber-900 dark:text-orange-200 hover:bg-amber-100/70 dark:hover:bg-orange-500/15'
                        }`}
                      >
                        {isInUserWishlist ? (
                          <BookmarkCheck className="w-3.5 h-3.5 text-amber-700 dark:text-orange-300" />
                        ) : (
                          <BookmarkPlus className="w-3.5 h-3.5 text-amber-700 dark:text-orange-300" />
                        )}
                        <span>{isInUserWishlist ? 'Listemde (Çıkar)' : 'Kişisel Listeme Ekle'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      aria-expanded={showReviewForm}
                      aria-controls="place-review-form"
                      onClick={() => {
                        if (showReviewForm) {
                          setShowReviewForm(false);
                        } else {
                          openReviewForm(true);
                        }
                      }}
                      className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-white text-xs font-semibold transition-colors ${
                        showReviewForm
                          ? 'bg-emerald-900 hover:bg-emerald-950 ring-2 ring-emerald-500/40'
                          : 'bg-emerald-700 hover:bg-emerald-800'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {showReviewForm ? 'Formu Gizle' : 'Gidildi Olarak İşaretle & Puanla'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-stone-100/80 dark:bg-zinc-900/85 theme-gray:bg-white/[0.06] border border-[var(--app-border)] p-4 space-y-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                    Bu mekân için henüz kullanıcı değerlendirmesi eklenmemiş.
                  </p>
                  {place.latestComment && (
                    <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
                      {place.latestComment}
                    </p>
                  )}
                </div>
              )
            )}

            {isWishlist && showReviewForm && renderReviewFormPanel()}

            {!showReviewForm && error && (
              <p
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/40 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200 font-medium break-words"
              >
                {error}
              </p>
            )}

            <div className="space-y-3 pb-4 border-b border-[var(--app-border)]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {isWishlist ? (
                  <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                    {actor ? 'Henüz gidilmedi' : 'Henüz değerlendirme paylaşılmadı'}
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <StarRatingDisplay rating={place.avgRating} reviewCount={place.reviewCount} size="md" />
                    <PriceRatingDisplay
                      rating={place.avgPriceRating}
                      count={place.priceRatingCount}
                      size="md"
                    />
                  </div>
                )}
                {hasSavedMapsUrl ? (
                  <a
                    href={place.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors"
                  >
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span>Haritada Aç</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                ) : (
                  <a
                    href={fallbackSearchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-soft)] text-slate-700 dark:text-zinc-200 text-xs font-semibold hover:bg-[var(--app-surface-subtle)] transition-colors"
                  >
                    <span>Google&apos;da Ara</span>
                    <ExternalLink className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  </a>
                )}
              </div>

              {!isWishlist && visitorCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50/75 dark:bg-sky-500/12 border border-sky-200/80 dark:border-sky-400/35 px-3 py-2">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-sky-950 dark:text-sky-100">
                    <Users className="w-4 h-4 text-sky-700 dark:text-sky-300 shrink-0" />
                    <span>
                      Bu mekân{' '}
                      <span className="font-semibold tabular-nums">{visitorCount}</span>{' '}
                      kullanıcı tarafından tercih edildi.
                    </span>
                  </div>
                  {hasAnyReceipt && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/12 text-emerald-800 dark:text-emerald-200 border border-emerald-300/60 dark:border-emerald-400/35 text-[11px] font-semibold">
                      <Receipt className="w-3 h-3 shrink-0" />
                      <span>Adisyon / Fiş / Fiyat bilgisi mevcut</span>
                    </span>
                  )}
                </div>
              )}

              {canRevertToWishlist && (
                <div className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  {!confirmRevertWishlist ? (
                    <>
                      <span className="text-xs text-slate-600 dark:text-zinc-300">
                        Bu mekânı tekrar planladığınız yerlere mi taşımak istiyorsunuz?
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmRevertWishlist(true)}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-amber-300 dark:border-orange-400/45 bg-amber-50/75 dark:bg-orange-500/15 text-amber-900 dark:text-orange-200 text-xs font-semibold hover:bg-amber-100 dark:hover:bg-orange-500/25 transition-colors shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span>Gidilecek Olarak Güncelle</span>
                      </button>
                    </>
                  ) : (
                    <div className="w-full space-y-2">
                      <p className="text-xs text-slate-700 dark:text-zinc-200 leading-relaxed">
                        {actor && reviews.some((r) => r.ownerId !== actor.uid)
                          ? 'Kendi değerlendirmeniz kaldırılacak ve bu mekân kişisel Gitmek İstiyorum listenize taşınacaktır.'
                          : 'Ziyaret kaydı Gitmek İstiyorum durumuna güncellenecektir.'}
                      </p>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={revertingToWishlist}
                          onClick={() => setConfirmRevertWishlist(false)}
                          className="min-h-[34px] px-3 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-600 dark:text-zinc-300"
                        >
                          Vazgeç
                        </button>
                        <button
                          type="button"
                          disabled={revertingToWishlist}
                          onClick={() => void handleRevertToWishlist()}
                          className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-orange-600 text-white text-xs font-semibold hover:bg-orange-700 disabled:opacity-50"
                        >
                          {revertingToWishlist && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Evet, Gidilecek Yap</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {actor && !isWishlist && !hasUserVisited && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50/60 dark:bg-orange-500/12 border border-amber-200/80 dark:border-orange-400/35 px-3 py-2">
                  <span className="text-xs text-amber-950 dark:text-orange-100">
                    {isInUserWishlist
                      ? 'Bu mekan kişisel Gitmek İstiyorum listenizde.'
                      : 'Henüz gitmediniz mi? Kişisel listenize ekleyebilirsiniz.'}
                  </span>
                  {onToggleUserWishlist && (
                    <button
                      type="button"
                      onClick={() => {
                        void onToggleUserWishlist(place);
                      }}
                      className={`min-h-[36px] shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors active:scale-[0.98] ${
                        isInUserWishlist
                          ? 'bg-amber-100 dark:bg-orange-500/25 border-amber-300 dark:border-orange-400/45 text-amber-950 dark:text-orange-100 hover:bg-amber-200/70 dark:hover:bg-orange-500/35'
                          : 'bg-[var(--app-surface)] border-amber-300 dark:border-orange-400/40 text-amber-900 dark:text-orange-200 hover:bg-amber-100/70 dark:hover:bg-orange-500/15'
                      }`}
                    >
                      {isInUserWishlist ? (
                        <BookmarkCheck className="w-3.5 h-3.5 text-amber-700 dark:text-orange-300" />
                      ) : (
                        <BookmarkPlus className="w-3.5 h-3.5 text-amber-700 dark:text-orange-300" />
                      )}
                      <span>{isInUserWishlist ? 'Gitmek İstiyorum Listemde' : 'Gitmek İstiyorum'}</span>
                    </button>
                  )}
                </div>
              )}

              {hasSavedMapsUrl && !editingLink ? (
                <div className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Link2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span className="font-mono text-xs text-slate-600 dark:text-zinc-300 truncate">
                      {place.mapsUrl}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyMapsUrl()}
                      aria-label="Linki kopyala"
                      className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)]"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                          <span>Kopyalandı</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Kopyala</span>
                        </>
                      )}
                    </button>
                    {canManageMapsUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setLinkDraft(place.mapsUrl || '');
                          setLinkError(null);
                          setEditingLink(true);
                        }}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-[var(--app-surface-subtle)]"
                      >
                        Değiştir
                      </button>
                    )}
                  </div>
                </div>
              ) : editingLink && canManageMapsUrl ? (
                <form onSubmit={(e) => void handleSaveLink(e)} className="space-y-2">
                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                    <input
                      type="text"
                      value={linkDraft}
                      onChange={(e) => setLinkDraft(e.target.value)}
                      placeholder="https://maps.app.goo.gl/..."
                      className="flex-1 min-w-0 min-h-[44px] px-3 py-1.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface-soft)] text-base sm:text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="submit"
                        disabled={savingLink}
                        className="min-h-[40px] px-3.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1"
                      >
                        {savingLink && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Kaydet</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLink(false);
                          setLinkDraft(place.mapsUrl || '');
                          setLinkError(null);
                        }}
                        className="min-h-[40px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-600 dark:text-zinc-300"
                      >
                        İptal
                      </button>
                    </div>
                  </div>
                  {linkError && <p className="text-xs text-rose-600 dark:text-rose-400">{linkError}</p>}
                </form>
              ) : (
                <div className="rounded-xl bg-[var(--app-surface-soft)] border border-dashed border-[var(--app-border)] px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500 dark:text-zinc-400">Lokasyon linki eklenmemiş</span>
                  {canManageMapsUrl ? (
                    <button
                      type="button"
                      onClick={() => {
                        setLinkDraft('');
                        setLinkError(null);
                        setEditingLink(true);
                      }}
                      className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Link Ekle</span>
                    </button>
                  ) : (
                    onRequestSignIn && (
                      <button
                        type="button"
                        onClick={onRequestSignIn}
                        className="min-h-[34px] shrink-0 px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                      >
                        Eklemek için giriş yap
                      </button>
                    )
                  )}
                </div>
              )}

              {/* Sosyal Medya Linkleri */}
              <div className="space-y-2">
                {socialLinks.map((link) => {
                  const linkPlatform = getPromoPlatformLabel(link.url);
                  const canManageThisLink = canManageSingleSocialLink(link);
                  const isOwnLink = Boolean(
                    (actor && (link.ownerId || place.ownerId) === actor.uid) ||
                      (!actor && isLocalPlace)
                  );

                  if (editingPromoLinkId === link.id && canManageThisLink) {
                    return (
                      <form
                        key={link.id}
                        onSubmit={(e) => void handleSaveExistingPromoLink(e, link)}
                        className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] p-2.5 space-y-2"
                      >
                        <div className="flex flex-wrap sm:flex-nowrap gap-2">
                          <input
                            type="text"
                            inputMode="url"
                            maxLength={STORAGE_LIMITS.PROMO_URL_MAX}
                            value={promoDraft}
                            onChange={(e) => setPromoDraft(e.target.value)}
                            placeholder="https://... (Instagram, YouTube, Facebook veya web)"
                            className="flex-1 min-w-0 min-h-[42px] px-3 py-1.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-base sm:text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="submit"
                              disabled={savingPromo}
                              className="min-h-[38px] px-3 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              {savingPromo && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>Kaydet</span>
                            </button>
                            <button
                              type="button"
                              disabled={savingPromo}
                              onClick={() => void handleDeleteExistingPromoLink(link)}
                              aria-label="Sosyal medya linkini kaldır"
                              title="Linki Kaldır"
                              className="min-h-[38px] px-2.5 rounded-xl border border-rose-200 dark:border-rose-400/35 bg-rose-50/70 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 text-xs font-medium hover:bg-rose-100 dark:hover:bg-rose-500/25 disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={savingPromo}
                              onClick={() => {
                                setEditingPromoLinkId(null);
                                setPromoDraft('');
                                setPromoError(null);
                              }}
                              className="min-h-[38px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-600 dark:text-zinc-300"
                            >
                              İptal
                            </button>
                          </div>
                        </div>
                        {promoError && (
                          <p className="text-xs text-rose-600 dark:text-rose-400">{promoError}</p>
                        )}
                      </form>
                    );
                  }

                  return (
                    <div
                      key={link.id}
                      className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={linkPlatform ? `${linkPlatform} bağlantısını aç` : 'Web bağlantısını aç'}
                          aria-label={
                            linkPlatform ? `${linkPlatform} bağlantısını aç` : 'Web bağlantısını aç'
                          }
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)] shadow-xs shrink-0 transition-transform hover:scale-105"
                        >
                          <PromoPlatformIcon url={link.url} className="w-5 h-5" />
                        </a>
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-slate-800 dark:text-zinc-100 truncate">
                            {linkPlatform ? `Sosyal Medya · ${linkPlatform}` : 'Web Bağlantısı'}
                            {(isOwnLink || link.authorName || place.authorName) && (
                              <span className="font-normal text-slate-500 dark:text-zinc-400">
                                {' · '}
                                {maskAuthorName(link.authorName || place.authorName)}
                                {isOwnLink ? ' (Siz)' : ''}
                              </span>
                            )}
                          </p>
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-[11px] text-slate-600 dark:text-zinc-300 hover:text-emerald-700 dark:hover:text-emerald-300 hover:underline truncate block"
                          >
                            {link.url}
                          </a>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyPromoUrl(link.id, link.url)}
                          aria-label="Sosyal medya linkini kopyala"
                          className="min-h-[34px] inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)]"
                        >
                          {copiedPromoLinkId === link.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {canManageThisLink && (
                          <button
                            type="button"
                            onClick={() => {
                              setAddingPromoLink(false);
                              setEditingPromoLinkId(link.id);
                              setPromoDraft(link.url);
                              setPromoError(null);
                            }}
                            className="min-h-[34px] px-2 py-1 rounded-lg text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-[var(--app-surface-subtle)]"
                          >
                            Değiştir
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {addingPromoLink && canAddSocialLink ? (
                  <form
                    onSubmit={(e) => void handleSaveNewPromoLink(e)}
                    className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] p-2.5 space-y-2"
                  >
                    <div className="flex flex-wrap sm:flex-nowrap gap-2">
                      <input
                        type="text"
                        inputMode="url"
                        maxLength={STORAGE_LIMITS.PROMO_URL_MAX}
                        value={promoDraft}
                        onChange={(e) => setPromoDraft(e.target.value)}
                        placeholder="https://... (Instagram, YouTube, Facebook veya web)"
                        className="flex-1 min-w-0 min-h-[42px] px-3 py-1.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-base sm:text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="submit"
                          disabled={savingPromo}
                          className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          {savingPromo && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Kaydet</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingPromo}
                          onClick={() => {
                            setAddingPromoLink(false);
                            setPromoDraft('');
                            setPromoError(null);
                          }}
                          className="min-h-[38px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-600 dark:text-zinc-300"
                        >
                          İptal
                        </button>
                      </div>
                    </div>
                    {promoError && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{promoError}</p>
                    )}
                  </form>
                ) : socialLinks.length === 0 ? (
                  <div className="rounded-xl bg-[var(--app-surface-soft)] border border-dashed border-[var(--app-border)] px-3 py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Globe className="w-4 h-4 text-slate-400 dark:text-zinc-400 shrink-0" />
                      <span className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                        Kart ana sosyal medya linki eklenmemiş
                      </span>
                    </div>
                    {canAddSocialLink && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPromoLinkId(null);
                          setPromoDraft('');
                          setPromoError(null);
                          setAddingPromoLink(true);
                        }}
                        className="min-h-[34px] shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)]"
                      >
                        <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
                        <span>Sosyal Medya Ekle</span>
                      </button>
                    )}
                  </div>
                ) : null}

                {communitySocialEntries.length > 0 && (
                  <div className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-zinc-200">
                        Topluluktan Paylaşılan Linkler ({communitySocialEntries.length})
                      </span>
                      {communitySocialEntries.length > 3 && (
                        <button
                          type="button"
                          onClick={() => setShowAllCommunityLinks((prev) => !prev)}
                          className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
                        >
                          {showAllCommunityLinks
                            ? 'Daha az göster'
                            : `Tümünü gör (${communitySocialEntries.length})`}
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {(showAllCommunityLinks
                        ? communitySocialEntries
                        : communitySocialEntries.slice(0, 3)
                      ).map((entry) => {
                        const revSocialUrl = entry.url;
                        const revPlatform = getPromoPlatformLabel(revSocialUrl);
                        const copyId = `community-${entry.id}`;
                        const isOwn = Boolean(
                          (actor && entry.ownerId === actor.uid) ||
                            (!actor && isLocalDeviceRecord(entry.ownerId))
                        );

                        return (
                          <div
                            key={entry.id}
                            className="rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] px-2.5 py-1.5 flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <a
                                href={revSocialUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={
                                  revPlatform
                                    ? `${revPlatform} bağlantısını aç`
                                    : 'Web bağlantısını aç'
                                }
                                aria-label={
                                  revPlatform
                                    ? `${revPlatform} bağlantısını aç`
                                    : 'Web bağlantısını aç'
                                }
                                className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-[var(--app-surface-soft)] border border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)] shrink-0"
                              >
                                <PromoPlatformIcon url={revSocialUrl} className="w-4 h-4" />
                              </a>
                              <div className="min-w-0">
                                <p className="text-[11px] font-medium text-slate-800 dark:text-zinc-100 truncate">
                                  {revPlatform || 'Web Bağlantısı'}
                                  <span className="text-slate-500 dark:text-zinc-400">
                                    {' · '}
                                    {maskAuthorName(entry.authorName)}
                                    {isOwn ? ' (Siz)' : ''}
                                  </span>
                                </p>
                                <a
                                  href={revSocialUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-mono text-[10px] text-slate-600 dark:text-zinc-300 hover:text-emerald-700 dark:hover:text-emerald-300 hover:underline truncate block"
                                >
                                  {revSocialUrl}
                                </a>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleCopyPromoUrl(copyId, revSocialUrl)}
                              aria-label="Paylaşılan sosyal medya linkini kopyala"
                              className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-[var(--app-surface-soft)] border border-[var(--app-border)] text-slate-600 dark:text-zinc-300 hover:bg-[var(--app-surface-subtle)] shrink-0"
                            >
                              {copiedPromoLinkId === copyId ? (
                                <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Ek Bilgiler / Linkler */}
              {editingExtraInfo && canManagePlace ? (
                <form
                  onSubmit={(e) => void handleSaveExtraInfo(e)}
                  className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] p-3 space-y-2"
                >
                  <label
                    htmlFor="detail-extra-info"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200"
                  >
                    <FileText className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    <span>Ek Bilgiler / Linkler</span>
                  </label>
                  <textarea
                    id="detail-extra-info"
                    rows={3}
                    maxLength={STORAGE_LIMITS.EXTRA_INFO_MAX}
                    value={extraInfoDraft}
                    onChange={(e) => setExtraInfoDraft(e.target.value)}
                    placeholder="Menü linki, rezervasyon adresi, çalışma saatleri veya ekstra notlar..."
                    className="w-full px-3 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-sm sm:text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingExtraInfo(false);
                        setExtraInfoDraft(place.extraInfo || '');
                      }}
                      className="min-h-[36px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-600 dark:text-zinc-300"
                    >
                      İptal
                    </button>
                    <button
                      type="submit"
                      disabled={savingExtraInfo}
                      className="min-h-[36px] px-3.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1"
                    >
                      {savingExtraInfo && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Kaydet</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] px-3 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
                      <FileText className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span>Ek Bilgiler / Linkler</span>
                    </span>
                    {canManagePlace ? (
                      <button
                        type="button"
                        onClick={() => setEditingExtraInfo(true)}
                        className="min-h-[30px] px-2.5 py-0.5 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 shrink-0"
                      >
                        {place.extraInfo ? 'Düzenle' : 'Ekle'}
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">
                        Yalnızca kaydı ekleyen düzenler
                      </span>
                    )}
                  </div>
                  {place.extraInfo ? (
                    <LinkifiedText
                      text={place.extraInfo}
                      className="text-xs text-slate-700 dark:text-zinc-200"
                    />
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      Ek bilgi veya bağlantı eklenmemiş
                    </p>
                  )}
                </div>
              )}

              {/* Ürün Çeşidi (Çoklu), Bölge ve Mekan Türü Güncelleme */}
              {!editingMeta ? (
                <div className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] px-3 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <UtensilsCrossed className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span className="text-xs text-slate-700 dark:text-zinc-300 truncate">
                        Ürün çeşidi:{' '}
                        <span className="font-semibold text-slate-900 dark:text-zinc-100">
                          {place.cuisineTypes.length > 0
                            ? place.cuisineTypes.join(', ')
                            : 'Belirtilmedi'}
                        </span>
                      </span>
                    </div>
                    {canWritePlaceOrReview ? (
                      <button
                        type="button"
                        onClick={() => setEditingMeta(true)}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 shrink-0"
                      >
                        Güncelle
                      </button>
                    ) : (
                      onRequestSignIn && (
                        <button
                          type="button"
                          onClick={onRequestSignIn}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 shrink-0"
                        >
                          Düzenlemek için giriş yap
                        </button>
                      )
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300">
                    <MapPin className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">
                      Bölge:{' '}
                      <span className="font-semibold text-slate-900 dark:text-zinc-100">
                        {place.locationArea || 'Belirtilmedi'}
                      </span>
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] p-3.5 space-y-3">
                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-slate-700 dark:text-zinc-200">Mekân Türü</span>
                    <div className="flex flex-wrap gap-1.5">
                      {BUILT_IN_CATEGORY_KEYS.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryDraft(cat)}
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                            getCategoryLabel(categoryDraft) === getCategoryLabel(cat)
                              ? 'bg-slate-900 dark:bg-emerald-700 text-white border-slate-900 dark:border-emerald-700'
                              : 'bg-[var(--app-surface)] text-slate-700 dark:text-zinc-200 border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)]'
                          }`}
                        >
                          {getCategoryLabel(cat)}
                        </button>
                      ))}
                      {!BUILT_IN_CATEGORY_KEYS.some(
                        (k) =>
                          k.toLocaleLowerCase('tr') === categoryDraft.toLocaleLowerCase('tr') ||
                          getCategoryLabel(k).toLocaleLowerCase('tr') ===
                            getCategoryLabel(categoryDraft).toLocaleLowerCase('tr')
                      ) && (
                        <button
                          type="button"
                          onClick={() => setCategoryDraft(categoryDraft)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border bg-slate-900 dark:bg-emerald-700 text-white border-slate-900 dark:border-emerald-700 whitespace-nowrap"
                        >
                          {getCategoryLabel(categoryDraft)}
                        </button>
                      )}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        maxLength={STORAGE_LIMITS.CATEGORY_MAX}
                        value={customCategoryInput}
                        onChange={(e) => setCustomCategoryInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomCategory();
                          }
                        }}
                        placeholder="Yeni mekân türü ekle..."
                        className="flex-1 min-w-0 min-h-[38px] px-3 py-1 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-sm sm:text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomCategory}
                        disabled={!customCategoryInput.trim()}
                        className="min-h-[38px] inline-flex items-center gap-1 px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)] disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        <span>Ekle</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="detail-location-area"
                      className="block text-xs font-semibold text-slate-700 dark:text-zinc-200"
                    >
                      Bölge / Semt / İlçe
                    </label>
                    <input
                      id="detail-location-area"
                      type="text"
                      maxLength={STORAGE_LIMITS.LOCATION_AREA_MAX}
                      value={locationDraft}
                      onChange={(e) => setLocationDraft(e.target.value)}
                      placeholder="Örn: Buca, İzmir veya Kemeraltı"
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-base sm:text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-slate-700 dark:text-zinc-200">
                      Ürün Çeşidi (Birden fazla seçilebilir · {selectedCuisines.length}/
                      {STORAGE_LIMITS.MAX_CUISINE_TYPES})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {PRODUCT_TYPE_PRESETS.map((preset) => {
                        const active = selectedCuisines.some(
                          (c) => c.toLocaleLowerCase('tr') === preset.toLocaleLowerCase('tr')
                        );
                        return (
                          <button
                            key={preset}
                            type="button"
                            disabled={savingMeta}
                            onClick={() => toggleCuisineTag(preset)}
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-[var(--app-surface)] text-slate-700 dark:text-zinc-200 border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)]'
                            }`}
                          >
                            {preset}
                          </button>
                        );
                      })}
                      {selectedCuisines
                        .filter(
                          (c) =>
                            !PRODUCT_TYPE_PRESETS.some(
                              (preset) => preset.toLocaleLowerCase('tr') === c.toLocaleLowerCase('tr')
                            )
                        )
                        .map((custom) => (
                          <button
                            key={custom}
                            type="button"
                            onClick={() => toggleCuisineTag(custom)}
                            className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-700 text-white border border-emerald-700 whitespace-nowrap"
                          >
                            <span>{custom}</span>
                            <X className="w-3 h-3" />
                          </button>
                        ))}
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={STORAGE_LIMITS.CUISINE_TYPE_MAX}
                        value={customCuisineInput}
                        onChange={(e) => setCustomCuisineInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomCuisine();
                          }
                        }}
                        placeholder="Özel ürün ekle..."
                        className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-base sm:text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomCuisine}
                        disabled={
                          !customCuisineInput.trim() ||
                          selectedCuisines.length >= STORAGE_LIMITS.MAX_CUISINE_TYPES
                        }
                        className="min-h-[40px] inline-flex items-center gap-1 px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)] disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        <span>Ekle</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMeta(false);
                        setSelectedCuisines(place.cuisineTypes || []);
                        setLocationDraft(place.locationArea || '');
                        setCategoryDraft(place.category);
                        setCustomCuisineInput('');
                        setCustomCategoryInput('');
                      }}
                      className="min-h-[40px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-600 dark:text-zinc-300"
                    >
                      İptal
                    </button>
                    <button
                      type="button"
                      disabled={savingMeta}
                      onClick={() => void handleSaveMeta()}
                      className="min-h-[40px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      {savingMeta && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Değişiklikleri Kaydet</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    Yorumlar ({place.reviewCount})
                  </h3>
                  {!isWishlist && actor && onToggleFavorite && (
                    <button
                      type="button"
                      aria-pressed={isFavorited}
                      onClick={() => void onToggleFavorite(place)}
                      className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-semibold transition-colors active:scale-95 cursor-pointer ${
                        isFavorited
                          ? 'bg-rose-500/12 dark:bg-rose-500/20 border-rose-300/90 dark:border-rose-400/50 text-rose-700 dark:text-rose-200 hover:bg-rose-500/20 dark:hover:bg-rose-500/30'
                          : 'bg-[var(--app-surface)] border-[var(--app-border)] text-slate-700 dark:text-zinc-200 hover:border-rose-300 hover:text-rose-600 dark:hover:text-rose-300'
                      }`}
                    >
                      <Heart
                        className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                          isFavorited ? 'fill-rose-500 text-rose-500 scale-110' : ''
                        }`}
                      />
                      <span>{isFavorited ? 'Favorimde' : 'Favoriye Ekle'}</span>
                    </button>
                  )}
                  {!isWishlist && (place.favoriteCount ?? 0) > 0 && (
                    <span
                      title={`Toplam ${place.favoriteCount} kullanıcı bu mekânı favorilerine ekledi.`}
                      className="min-h-[28px] inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/10 dark:bg-rose-500/20 border border-rose-200/80 dark:border-rose-400/35 text-rose-700 dark:text-rose-200 text-xs font-semibold tabular-nums"
                    >
                      <Heart className="w-3 h-3 fill-rose-500 text-rose-500 shrink-0" />
                      <span>{place.favoriteCount} favori</span>
                    </span>
                  )}
                </div>
                {canAddReview ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (showReviewForm) {
                        setShowReviewForm(false);
                      } else {
                        openReviewForm(true);
                      }
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 shadow-xs transition-colors"
                  >
                    <MessageSquarePlus className="w-4 h-4 shrink-0" />
                    <span>{showReviewForm ? 'Gizle' : 'Yorum / Foto Ekle'}</span>
                  </button>
                ) : (
                  onRequestSignIn && (
                    <button
                      type="button"
                      onClick={onRequestSignIn}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 shadow-xs transition-colors"
                    >
                      <Users className="w-4 h-4 shrink-0" />
                      <span>{unverifiedEmail ? 'Yorum için Doğrula' : 'Yorum için Giriş Yap'}</span>
                    </button>
                  )
                )}
              </div>

              {!isWishlist && showReviewForm && renderReviewFormPanel()}

              {loadingReviews ? (
                <div className="py-6 flex justify-center text-slate-400 dark:text-zinc-400">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
              ) : reviews.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-zinc-400 py-4 text-center">Henüz yorum yok.</p>
              ) : (
                <div className="divide-y divide-[var(--app-border)]">
                  {reviews.map((rev) => {
                    const isOwnReview = actor
                      ? rev.ownerId === actor.uid
                      : isLocalDeviceRecord(rev.ownerId);
                    const isEditingThis = editingReviewId === rev.id;

                    if (isEditingThis && isOwnReview) {
                      return (
                        <form
                          key={rev.id}
                          onSubmit={(e) => void handleSaveReviewEdit(e, rev)}
                          className="py-3 first:pt-0 space-y-3"
                        >
                          <div className="rounded-2xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] p-3.5 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                                Yorumunuzu Düzenleyin
                              </span>
                              <button
                                type="button"
                                onClick={() => setEditingReviewId(null)}
                                className="text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
                              >
                                Vazgeç
                              </button>
                            </div>
                            <div className="space-y-2">
                              <div
                                role="tablist"
                                aria-label="Düzenlenen yorum puanlama türü"
                                className="grid grid-cols-2 gap-1.5 p-1 bg-[var(--app-surface-subtle)] rounded-xl"
                              >
                                <button
                                  type="button"
                                  role="tab"
                                  aria-selected={editReviewRatingTab === 'venue'}
                                  onClick={() => setEditReviewRatingTab('venue')}
                                  className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                                    editReviewRatingTab === 'venue'
                                      ? 'bg-[var(--app-surface)] text-slate-900 dark:text-zinc-100 shadow-xs'
                                      : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100'
                                  }`}
                                >
                                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500 shrink-0" />
                                  <span>Lokanta · {editReviewRating}/5</span>
                                </button>
                                <button
                                  type="button"
                                  role="tab"
                                  aria-selected={editReviewRatingTab === 'price'}
                                  onClick={() => setEditReviewRatingTab('price')}
                                  className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                                    editReviewRatingTab === 'price'
                                      ? 'bg-[var(--app-surface)] text-slate-900 dark:text-zinc-100 shadow-xs'
                                      : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100'
                                  }`}
                                >
                                  <BadgeTurkishLira className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                                  <span>
                                    Fiyat {editReviewPriceRating ? `· ${editReviewPriceRating}/5` : ''}
                                  </span>
                                </button>
                              </div>
                              {editReviewRatingTab === 'venue' ? (
                                <StarRatingInput value={editReviewRating} onChange={setEditReviewRating} />
                              ) : (
                                <PriceRatingInput
                                  value={editReviewPriceRating}
                                  onChange={setEditReviewPriceRating}
                                />
                              )}
                            </div>
                            <textarea
                              required
                              rows={3}
                              maxLength={STORAGE_LIMITS.COMMENT_MAX}
                              value={editReviewComment}
                              onChange={(e) => setEditReviewComment(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-base sm:text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                            />
                            <PhotoUploader photos={editReviewPhotos} onChange={setEditReviewPhotos} />
                            <ReceiptUploader
                              receiptImage={editReviewReceiptImage}
                              receiptNote={editReviewReceiptNote}
                              onImageChange={setEditReviewReceiptImage}
                              onNoteChange={setEditReviewReceiptNote}
                            />
                            <div className="space-y-2">
                              <label
                                htmlFor={`edit-review-social-url-${rev.id}`}
                                className="block text-xs font-semibold text-slate-700 dark:text-zinc-200"
                              >
                                Kişisel Sosyal Medya / Video Linkleri{' '}
                                <span className="font-normal text-slate-500 dark:text-zinc-400">
                                  (İsteğe bağlı, en fazla {STORAGE_LIMITS.MAX_REVIEW_SOCIAL_LINKS})
                                </span>
                              </label>
                              {editReviewSocialUrls.length > 0 && (
                                <div className="space-y-1.5">
                                  {editReviewSocialUrls.map((url, idx) => (
                                    <div
                                      key={`${url}-${idx}`}
                                      className="rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] px-2.5 py-1.5 flex items-center justify-between gap-2"
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <PromoPlatformIcon url={url} className="w-4 h-4 shrink-0" />
                                        <span className="font-mono text-[11px] text-slate-700 dark:text-zinc-200 truncate">
                                          {url}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditReviewSocialUrls((prev) =>
                                            prev.filter((_, i) => i !== idx)
                                          )
                                        }
                                        aria-label="Bağlantıyı kaldır"
                                        className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 shrink-0"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {editReviewSocialUrls.length < STORAGE_LIMITS.MAX_REVIEW_SOCIAL_LINKS && (
                                <div className="flex items-center gap-2">
                                  <div className="relative flex-1 flex items-center min-w-0">
                                    <span className="absolute left-3 pointer-events-none flex items-center justify-center">
                                      {extractPromoLinkInput(editReviewSocialUrlInput).url ? (
                                        <PromoPlatformIcon
                                          url={extractPromoLinkInput(editReviewSocialUrlInput).url!}
                                          className="w-4 h-4"
                                        />
                                      ) : (
                                        <Globe className="w-4 h-4 text-slate-400 dark:text-zinc-400" />
                                      )}
                                    </span>
                                    <input
                                      id={`edit-review-social-url-${rev.id}`}
                                      type="text"
                                      inputMode="url"
                                      maxLength={STORAGE_LIMITS.PROMO_URL_MAX}
                                      value={editReviewSocialUrlInput}
                                      onChange={(e) => setEditReviewSocialUrlInput(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleAddEditReviewSocialLinkChip(rev.id);
                                        }
                                      }}
                                      placeholder="https://... (Yeni bağlantı ekleyin)"
                                      className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-base sm:text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleAddEditReviewSocialLinkChip(rev.id)}
                                    disabled={!editReviewSocialUrlInput.trim()}
                                    className="min-h-[40px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-[var(--app-surface-subtle)] disabled:opacity-45 shrink-0 inline-flex items-center gap-1"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Ekle</span>
                                  </button>
                                </div>
                              )}
                            </div>
                            {editReviewError && (
                              <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 font-medium break-words">
                                {editReviewError}
                              </p>
                            )}
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingReviewId(null);
                                  setEditReviewError(null);
                                }}
                                className="min-h-[40px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-600 dark:text-zinc-300"
                              >
                                İptal
                              </button>
                              <button
                                type="submit"
                                disabled={savingReviewEdit}
                                className="min-h-[40px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1.5"
                              >
                                {savingReviewEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                <span>Güncelle</span>
                              </button>
                            </div>
                          </div>
                        </form>
                      );
                    }

                    return (
                      <div key={rev.id} className="py-3 first:pt-0 space-y-2">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
                              <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                              {rev.rating}.0
                            </span>
                            {rev.priceRating && (
                              <>
                                <span className="text-xs text-slate-400 dark:text-zinc-500">·</span>
                                <span
                                  title={`Fiyat Puanı: ${PRICE_RATING_LABELS[rev.priceRating]}`}
                                  className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-emerald-800 dark:text-emerald-300 tabular-nums"
                                >
                                  <BadgeTurkishLira className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                                  {rev.priceRating}.0
                                </span>
                              </>
                            )}
                            <span className="text-xs text-slate-400 dark:text-zinc-500">·</span>
                            <span className="text-xs font-semibold text-slate-800 dark:text-zinc-100 truncate">
                              {maskAuthorName(rev.authorName)}
                              {actor && rev.ownerId === actor.uid ? ' (Siz)' : ''}
                            </span>
                            <span className="text-xs text-slate-400 dark:text-zinc-500">·</span>
                            <span className="text-xs text-slate-500 dark:text-zinc-400">{formatDate(rev.createdAt)}</span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">

                            {isOwnReview && (
                              <>
                                <button
                                  type="button"
                                  aria-label="Yorumu düzenle"
                                  onClick={() => startEditingReview(rev)}
                                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Yorumu sil"
                                  onClick={() => {
                                    setDeleteReviewError(null);
                                    setPendingDeleteReview(rev);
                                  }}
                                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <LinkifiedText
                          text={rev.comment}
                          className="text-sm text-slate-700 dark:text-zinc-200 leading-relaxed whitespace-pre-line break-words"
                        />

                        {getReviewSocialUrls(rev).length > 0 && (
                          <div className="space-y-1.5">
                            {getReviewSocialUrls(rev).map((revSocialUrl, linkIdx) => {
                              const linkCopyId = `review-${rev.id}-${linkIdx}`;
                              const platformLabel = getPromoPlatformLabel(revSocialUrl);
                              return (
                                <div
                                  key={linkCopyId}
                                  className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <a
                                      href={revSocialUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={
                                        platformLabel
                                          ? `${platformLabel} bağlantısını aç`
                                          : 'Web bağlantısını aç'
                                      }
                                      aria-label={
                                        platformLabel
                                          ? `${platformLabel} bağlantısını aç`
                                          : 'Web bağlantısını aç'
                                      }
                                      className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)] shrink-0"
                                    >
                                      <PromoPlatformIcon url={revSocialUrl} className="w-4 h-4" />
                                    </a>
                                    <div className="min-w-0">
                                      <p className="text-[11px] font-semibold text-slate-800 dark:text-zinc-100 truncate">
                                        {platformLabel || 'Web Bağlantısı'}
                                      </p>
                                      <a
                                        href={revSocialUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 dark:text-zinc-300 hover:text-emerald-700 dark:hover:text-emerald-300 hover:underline max-w-full truncate"
                                      >
                                        <span className="truncate">{revSocialUrl}</span>
                                        <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                                      </a>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyPromoUrl(linkCopyId, revSocialUrl)}
                                    aria-label="Yorum sosyal medya linkini kopyala"
                                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] text-slate-600 dark:text-zinc-300 hover:bg-[var(--app-surface-subtle)] shrink-0"
                                  >
                                    {copiedPromoLinkId === linkCopyId ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {(rev.receiptImage || rev.receiptNote) && (
                          <div className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] p-2.5 flex items-center gap-3">
                            {rev.receiptImage && (
                              <button
                                type="button"
                                onClick={() => setLightboxImage(rev.receiptImage || null)}
                                className="w-16 aspect-[4/3] rounded-lg overflow-hidden border border-[var(--app-border)] bg-[var(--app-surface)] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                              >
                                <img
                                  src={rev.receiptImage}
                                  alt="Adisyon veya ödeme belgesi"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            )}
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                                <Receipt className="w-3.5 h-3.5 shrink-0" />
                                <span>Adisyon / Fiş / Fiyat Bilgisi</span>
                              </span>
                              {rev.receiptNote && (
                                <p className="text-xs text-slate-600 dark:text-zinc-300 break-words">
                                  {rev.receiptNote}
                                </p>
                              )}
                            </div>
                          </div>
                        )}

                        {rev.photos && rev.photos.length > 0 && (
                          <div className="grid grid-cols-3 gap-2 pt-1">
                            {rev.photos.map((photo, pIdx) => (
                              <button
                                key={pIdx}
                                type="button"
                                onClick={() => setLightboxImage(photo)}
                                className="aspect-[4/3] rounded-xl overflow-hidden border border-[var(--app-border)] bg-[var(--app-surface-subtle)]"
                              >
                                <img
                                  src={photo}
                                  alt={`Yorum fotoğrafı ${pIdx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {canManagePlace && (
              <div className="pt-2 pb-safe border-t border-[var(--app-border)] flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setDeletePlaceError(null);
                    setConfirmDeletePlaceOpen(true);
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Mekanı Listeden Sil</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Görseli kapat"
            className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 min-h-[44px] min-w-[44px] rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxImage}
            alt="Büyütülmüş mekan fotoğrafı"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88dvh] rounded-xl object-contain"
          />
        </div>
      )}

      <ConfirmDeleteModal
        open={confirmDeletePlaceOpen}
        title={`${place.name} silinsin mi?`}
        description="Bu mekân kaydı ve size ait değerlendirmeler kalıcı olarak silinecektir. Bu işlem geri alınamaz."
        confirmLabel="Mekânı Sil"
        deleting={deletingPlace}
        error={deletePlaceError}
        onCancel={() => {
          if (!deletingPlace) {
            setConfirmDeletePlaceOpen(false);
            setDeletePlaceError(null);
          }
        }}
        onConfirm={handleConfirmDeletePlace}
      />

      <ConfirmDeleteModal
        open={Boolean(pendingDeleteReview)}
        title="Yorumunuz silinsin mi?"
        description="Bu mekân için bıraktığınız puan, yorum ve varsa eklediğiniz fotoğraflar/fiş kalıcı olarak kaldırılacaktır."
        confirmLabel="Yorumu Sil"
        deleting={deletingReview}
        error={deleteReviewError}
        onCancel={() => {
          if (!deletingReview) {
            setPendingDeleteReview(null);
            setDeleteReviewError(null);
          }
        }}
        onConfirm={handleConfirmDeleteReview}
      />
    </>
  );
};
