import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  BUILT_IN_CATEGORY_KEYS,
  CATEGORY_LABELS,
  STORAGE_LIMITS,
  type BuiltInPlaceCategory,
  type PlaceCategory,
  type PlaceItem,
  type ReviewItem,
  type VisitStatus,
} from '../types/place';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const SHARED_PLACES_TTL_MS = 5 * 60 * 1000;
const USER_WISHLIST_TTL_MS = 10 * 60 * 1000;
const HIDDEN_IDS_TTL_MS = 10 * 60 * 1000;
const LIKED_KEYS_TTL_MS = 10 * 60 * 1000;
const FAVORITE_IDS_TTL_MS = 10 * 60 * 1000;
const REVIEWS_TTL_MS = 10 * 60 * 1000;

const SHARED_PLACES_QUERY_LIMIT = 250;
const WISHLIST_QUERY_LIMIT = 200;
const REVIEWS_QUERY_LIMIT = 100;

const CACHE_KEY_SHARED_PLACES = 'gourmand_cache_shared_places_v1';
const CACHE_KEY_WISHLIST_PREFIX = 'gourmand_cache_wishlist_v1_';
const CACHE_KEY_HIDDEN_IDS_PREFIX = 'gourmand_cache_hidden_ids_v1_';
const CACHE_KEY_LIKED_KEYS_PREFIX = 'gourmand_cache_liked_keys_v1_';
const CACHE_KEY_FAVORITE_IDS_PREFIX = 'gourmand_cache_favorite_ids_v1_';
const CACHE_KEY_REVIEW_LOOKUP_PREFIX = 'gourmand_cache_review_lookup_v1_';
const FLAG_KEY_LEGACY_PERSONAL_ZERO_PREFIX = 'gourmand_flag_legacy_personal_zero_v1_';
const FLAG_KEY_HAMBURGER_MIGRATED_PREFIX = 'gourmand_flag_hamburger_cat_v1_';

const VALID_DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_LIKED_KEY_REGEX = /^[a-zA-Z0-9_-]{1,128}:[a-zA-Z0-9_-]{1,128}$/;
const MAX_LOCAL_CACHE_CHARS = 1_400_000;

function assertValidId(id: string, label = 'kayıt'): void {
  if (typeof id !== 'string' || !VALID_DOC_ID_REGEX.test(id)) {
    throw new Error(`Geçersiz ${label} kimliği.`);
  }
}

function evictBulkyStorageCaches(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && (k === CACHE_KEY_SHARED_PLACES || k.startsWith(CACHE_KEY_WISHLIST_PREFIX))) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage eviction failure
  }
}

function readStorageJson<T>(key: string): T | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeStorageJson(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const isBulkyListKey =
    key === CACHE_KEY_SHARED_PLACES || key.startsWith(CACHE_KEY_WISHLIST_PREFIX);
  try {
    const serialized = JSON.stringify(value);
    if (isBulkyListKey && serialized.length > MAX_LOCAL_CACHE_CHARS) {
      // Firestore persistentLocalCache IndexedDB already holds large base64-backed lists;
      // avoid blocking the main thread or blowing the 5MB localStorage quota.
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, serialized);
  } catch {
    // On QuotaExceededError, drop bulky list caches (Firestore IndexedDB remains active)
    // and retry once for lightweight preference/lookup keys.
    evictBulkyStorageCaches();
    if (!isBulkyListKey) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Ignore remaining storage error
      }
    }
  }
}

function readStorageFlag(key: string): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeStorageFlag(key: string, val: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (val) {
      window.localStorage.setItem(key, '1');
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage error
  }
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function resolveSafeAuthorName(
  displayName?: string | null,
  email?: string | null
): string {
  const candidate =
    displayName?.trim() ||
    (email ? email.split('@')[0]?.trim() : '') ||
    'Kullanıcı';
  const clean = candidate.slice(0, STORAGE_LIMITS.AUTHOR_NAME_MAX).trim();
  return clean.length >= 1 ? clean : 'Kullanıcı';
}

export function normalizeCategory(raw: unknown): PlaceCategory {
  if (typeof raw !== 'string') return 'restaurant';
  const clean = raw.trim().slice(0, STORAGE_LIMITS.CATEGORY_MAX);
  if (!clean) return 'restaurant';

  const lower = clean.toLocaleLowerCase('tr');
  if (
    lower === 'hamburger' ||
    lower === 'hamburger restoranı' ||
    lower === 'hamburger restorani'
  ) {
    return 'hamburger';
  }
  if (lower === 'kasap') return 'kasap';
  if (lower === 'şarküteri' || lower === 'sarkuteri') return 'sarkuteri';
  if (lower === 'işletme' || lower === 'isletme') return 'isletme';

  for (const key of BUILT_IN_CATEGORY_KEYS) {
    if (key.toLocaleLowerCase('tr') === lower) {
      return key;
    }
    const label = CATEGORY_LABELS[key as BuiltInPlaceCategory];
    if (label.toLocaleLowerCase('tr') === lower) {
      return key;
    }
  }

  return clean;
}

function applyLegacyPlaceCleanup(
  target: Record<string, unknown>,
  existingData?: DocumentData
): void {
  if (!existingData) return;
  for (const key of [
    'amenities',
    'serviceRatingsAvg',
    'serviceRatingsCounts',
    'serviceRatingsSums',
  ]) {
    if (key in existingData) {
      target[key] = deleteField();
    }
  }
}

function applyLegacyReviewCleanup(
  target: Record<string, unknown>,
  existingData?: DocumentData
): void {
  if (!existingData) return;
  for (const key of ['amenities', 'serviceRatings']) {
    if (key in existingData) {
      target[key] = deleteField();
    }
  }
}

export function computeReviewAggregates(
  reviews: ReviewItem[],
  fallbackCover = ''
): {
  avgRating: number;
  reviewCount: number;
  ratingSum: number;
  avgPriceRating: number;
  priceRatingCount: number;
  priceRatingSum: number;
  visitorCount: number;
  hasReceipt: boolean;
  likeCount: number;
  latestComment: string;
  coverImage: string;
} {
  const sorted = [...reviews].sort((a, b) => b.createdAt - a.createdAt);
  const reviewCount = sorted.length;
  const ratingSum = sorted.reduce((acc, r) => acc + r.rating, 0);
  const avgRating = reviewCount > 0 ? Math.round((ratingSum / reviewCount) * 100) / 100 : 0;

  const priceReviews = sorted.filter((r) => typeof r.priceRating === 'number');
  const priceRatingCount = priceReviews.length;
  const priceRatingSum = priceReviews.reduce((acc, r) => acc + (r.priceRating || 0), 0);
  const avgPriceRating =
    priceRatingCount > 0 ? Math.round((priceRatingSum / priceRatingCount) * 100) / 100 : 0;

  const visitorIds = new Set(sorted.map((r) => r.ownerId).filter(Boolean));
  const visitorCount = visitorIds.size;
  const hasReceipt = sorted.some((r) => Boolean(r.receiptImage || r.receiptNote));
  const likeCount = sorted.reduce(
    (acc, r) =>
      acc + (typeof r.likeCount === 'number' && Number.isFinite(r.likeCount) ? Math.max(0, r.likeCount) : 0),
    0
  );

  const latestComment = sorted[0]?.comment ?? '';
  const coverImage = sorted.find((r) => r.photos.length > 0)?.photos[0] ?? fallbackCover;

  return {
    avgRating,
    reviewCount,
    ratingSum,
    avgPriceRating,
    priceRatingCount,
    priceRatingSum,
    visitorCount,
    hasReceipt,
    likeCount,
    latestComment,
    coverImage,
  };
}

export function normalizeCuisineTags(
  cuisineTypes?: unknown,
  cuisineTypeFallback?: unknown
): { cuisineTypes: string[]; cuisineType: string } {
  const rawList: string[] = [];

  if (Array.isArray(cuisineTypes)) {
    for (const item of cuisineTypes) {
      if (typeof item === 'string' && item.trim()) {
        rawList.push(item.trim());
      }
    }
  }

  if (rawList.length === 0 && typeof cuisineTypeFallback === 'string' && cuisineTypeFallback.trim()) {
    for (const part of cuisineTypeFallback.split(',')) {
      if (part.trim()) {
        rawList.push(part.trim());
      }
    }
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const tag of rawList) {
    const clean = tag.slice(0, STORAGE_LIMITS.CUISINE_TYPE_MAX).trim();
    if (!clean) continue;
    const key = clean.toLocaleLowerCase('tr');
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(clean);
    if (deduped.length >= STORAGE_LIMITS.MAX_CUISINE_TYPES) break;
  }

  const summary = deduped.join(', ').slice(0, STORAGE_LIMITS.CUISINE_SUMMARY_MAX);
  return { cuisineTypes: deduped, cuisineType: summary };
}

function normalizeCoord(val: unknown, min: number, max: number): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max) {
    return val;
  }
  return null;
}

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return Date.now();
}

function normalizePriceRating(raw: unknown): 1 | 2 | 3 | 4 | 5 | undefined {
  if (raw === 1 || raw === 2 || raw === 3 || raw === 4 || raw === 5) {
    return raw;
  }
  return undefined;
}

function mapPlaceDoc(id: string, data: DocumentData): PlaceItem {
  const { cuisineTypes, cuisineType } = normalizeCuisineTags(data.cuisineTypes, data.cuisineType);
  const reviewCount = typeof data.reviewCount === 'number' ? data.reviewCount : 0;
  const visitStatus: VisitStatus = data.visitStatus === 'wishlist' ? 'wishlist' : 'visited';
  const visitorCount =
    typeof data.visitorCount === 'number' && Number.isFinite(data.visitorCount)
      ? data.visitorCount
      : visitStatus === 'visited' && reviewCount > 0
        ? 1
        : 0;
  const hiddenByCount =
    typeof data.hiddenByCount === 'number' && Number.isFinite(data.hiddenByCount)
      ? data.hiddenByCount
      : 0;

  return {
    id,
    ownerId: typeof data.ownerId === 'string' ? data.ownerId : '',
    authorName:
      typeof data.authorName === 'string' && data.authorName.trim()
        ? data.authorName.trim().slice(0, STORAGE_LIMITS.AUTHOR_NAME_MAX)
        : 'Kullanıcı',
    name: typeof data.name === 'string' ? data.name : 'Mekan',
    category: normalizeCategory(data.category),
    visitStatus,
    cuisineType,
    cuisineTypes,
    locationArea:
      typeof data.locationArea === 'string'
        ? data.locationArea.trim().slice(0, STORAGE_LIMITS.LOCATION_AREA_MAX)
        : '',
    lat: normalizeCoord(data.lat, -90, 90),
    lng: normalizeCoord(data.lng, -180, 180),
    mapsUrl: typeof data.mapsUrl === 'string' ? data.mapsUrl : '',
    promoUrl: typeof data.promoUrl === 'string' ? data.promoUrl : '',
    extraInfo:
      typeof data.extraInfo === 'string'
        ? data.extraInfo.slice(0, STORAGE_LIMITS.EXTRA_INFO_MAX)
        : '',
    coverImage: typeof data.coverImage === 'string' ? data.coverImage : '',
    latestComment: typeof data.latestComment === 'string' ? data.latestComment : '',
    avgRating: typeof data.avgRating === 'number' ? data.avgRating : 0,
    reviewCount,
    ratingSum: typeof data.ratingSum === 'number' ? data.ratingSum : 0,
    avgPriceRating: typeof data.avgPriceRating === 'number' ? data.avgPriceRating : 0,
    priceRatingCount: typeof data.priceRatingCount === 'number' ? data.priceRatingCount : 0,
    priceRatingSum: typeof data.priceRatingSum === 'number' ? data.priceRatingSum : 0,
    visitorCount,
    hiddenByCount,
    hasReceipt: Boolean(data.hasReceipt),
    likeCount:
      typeof data.likeCount === 'number' && Number.isFinite(data.likeCount)
        ? Math.max(0, Math.floor(data.likeCount))
        : 0,
    favoriteCount:
      typeof data.favoriteCount === 'number' && Number.isFinite(data.favoriteCount)
        ? Math.max(0, Math.floor(data.favoriteCount))
        : 0,
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
  };
}

function mapReviewDoc(id: string, data: DocumentData): ReviewItem {
  const priceRating = normalizePriceRating(data.priceRating);
  const receiptImage =
    typeof data.receiptImage === 'string' && data.receiptImage.length <= 160000
      ? data.receiptImage
      : '';
  const receiptNote =
    typeof data.receiptNote === 'string'
      ? data.receiptNote.slice(0, STORAGE_LIMITS.RECEIPT_NOTE_MAX)
      : '';

  return {
    id,
    ownerId: typeof data.ownerId === 'string' ? data.ownerId : '',
    authorName:
      typeof data.authorName === 'string' && data.authorName.trim()
        ? data.authorName.trim().slice(0, STORAGE_LIMITS.AUTHOR_NAME_MAX)
        : 'Kullanıcı',
    placeId: typeof data.placeId === 'string' ? data.placeId : '',
    rating:
      data.rating === 1 || data.rating === 2 || data.rating === 3 || data.rating === 4 || data.rating === 5
        ? data.rating
        : 5,
    ...(priceRating ? { priceRating } : {}),
    comment: typeof data.comment === 'string' ? data.comment : '',
    photos: Array.isArray(data.photos)
      ? data.photos.filter((x): x is string => typeof x === 'string').slice(0, STORAGE_LIMITS.MAX_PHOTOS)
      : [],
    ...(receiptImage ? { receiptImage } : {}),
    ...(receiptNote ? { receiptNote } : {}),
    likeCount:
      typeof data.likeCount === 'number' && Number.isFinite(data.likeCount)
        ? Math.max(0, Math.floor(data.likeCount))
        : 0,
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
  };
}

// ---------------------------------------------------------------------------
// In-Memory + LocalStorage TTL Stores & Reactive Listener Registries
// ---------------------------------------------------------------------------

interface CachedListState<T> {
  items: T[] | null;
  fetchedAt: number;
}

interface PersistedListCache<T> {
  fetchedAt: number;
  items: T[];
}

interface ReviewCacheEntry {
  signature: string;
  fetchedAt: number;
  items: ReviewItem[];
}

const sharedPlacesState: CachedListState<PlaceItem> = {
  items: null,
  fetchedAt: 0,
};
let sharedPlacesInFlight: Promise<PlaceItem[]> | null = null;
const sharedPlacesListeners = new Set<(places: PlaceItem[]) => void>();

const wishlistStates = new Map<string, CachedListState<PlaceItem>>();
const wishlistInFlight = new Map<string, Promise<PlaceItem[]>>();
const wishlistListeners = new Map<string, Set<(places: PlaceItem[]) => void>>();

const hiddenIdsStates = new Map<string, CachedListState<string>>();
const hiddenIdsInFlight = new Map<string, Promise<string[]>>();
const hiddenIdsListeners = new Map<string, Set<(ids: string[]) => void>>();

const likedKeysStates = new Map<string, CachedListState<string>>();
const likedKeysInFlight = new Map<string, Promise<string[]>>();
const likedKeysListeners = new Map<string, Set<(keys: string[]) => void>>();

const favoriteIdsStates = new Map<string, CachedListState<string>>();
const favoriteIdsInFlight = new Map<string, Promise<string[]>>();
const favoriteIdsListeners = new Map<string, Set<(ids: string[]) => void>>();

const reviewsCache = new Map<string, ReviewCacheEntry>();
const reviewsInFlight = new Map<string, Promise<ReviewItem[]>>();
const reviewListeners = new Map<string, Set<(reviews: ReviewItem[]) => void>>();

function isFresh(fetchedAt: number, ttlMs: number): boolean {
  return fetchedAt > 0 && Date.now() - fetchedAt < ttlMs;
}

function placeSignature(place: Pick<PlaceItem, 'reviewCount' | 'updatedAt'>): string {
  return `${place.reviewCount}:${place.updatedAt}`;
}

function reviewMembershipSignature(place: Pick<PlaceItem, 'reviewCount'>): string {
  return `rc:${place.reviewCount}`;
}

function getKnownSharedPlace(placeId: string): PlaceItem | undefined {
  return sharedPlacesState.items?.find((p) => p.id === placeId);
}

function isKnownWishlistWithNoReviews(placeId: string): boolean {
  const shared = getKnownSharedPlace(placeId);
  if (shared) {
    return shared.visitStatus === 'wishlist' && shared.reviewCount === 0;
  }
  for (const state of wishlistStates.values()) {
    if (state.items?.some((p) => p.id === placeId)) {
      return true;
    }
  }
  return false;
}

function notifySharedPlaces(): void {
  if (!sharedPlacesState.items) return;
  const snapshot = sharedPlacesState.items;
  for (const listener of sharedPlacesListeners) {
    listener(snapshot);
  }
}

function notifyWishlist(userId: string): void {
  const state = wishlistStates.get(userId);
  const listeners = wishlistListeners.get(userId);
  if (!state?.items || !listeners) return;
  const snapshot = state.items;
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function notifyHiddenIds(userId: string): void {
  const state = hiddenIdsStates.get(userId);
  const listeners = hiddenIdsListeners.get(userId);
  if (!state?.items || !listeners) return;
  const snapshot = state.items;
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function notifyLikedKeys(userId: string): void {
  const state = likedKeysStates.get(userId);
  const listeners = likedKeysListeners.get(userId);
  if (!state?.items || !listeners) return;
  const snapshot = state.items;
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function notifyFavoriteIds(userId: string): void {
  const state = favoriteIdsStates.get(userId);
  const listeners = favoriteIdsListeners.get(userId);
  if (!state?.items || !listeners) return;
  const snapshot = state.items;
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function notifyPlaceReviews(placeId: string): void {
  const entry = reviewsCache.get(placeId);
  const listeners = reviewListeners.get(placeId);
  if (!entry || !listeners) return;
  const snapshot = entry.items;
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function persistSharedPlaces(items: PlaceItem[], fetchedAt: number): void {
  sharedPlacesState.items = items;
  sharedPlacesState.fetchedAt = fetchedAt;
  writeStorageJson(CACHE_KEY_SHARED_PLACES, { fetchedAt, items } satisfies PersistedListCache<PlaceItem>);
}

function persistWishlistPlaces(userId: string, items: PlaceItem[], fetchedAt: number): void {
  wishlistStates.set(userId, { items, fetchedAt });
  writeStorageJson(
    `${CACHE_KEY_WISHLIST_PREFIX}${userId}`,
    { fetchedAt, items } satisfies PersistedListCache<PlaceItem>
  );
}

function persistHiddenIds(userId: string, ids: string[], fetchedAt: number): void {
  hiddenIdsStates.set(userId, { items: ids, fetchedAt });
  writeStorageJson(
    `${CACHE_KEY_HIDDEN_IDS_PREFIX}${userId}`,
    { fetchedAt, items: ids } satisfies PersistedListCache<string>
  );
}

function persistLikedKeys(userId: string, keys: string[], fetchedAt: number): void {
  likedKeysStates.set(userId, { items: keys, fetchedAt });
  writeStorageJson(
    `${CACHE_KEY_LIKED_KEYS_PREFIX}${userId}`,
    { fetchedAt, items: keys } satisfies PersistedListCache<string>
  );
}

function persistFavoriteIds(userId: string, ids: string[], fetchedAt: number): void {
  favoriteIdsStates.set(userId, { items: ids, fetchedAt });
  writeStorageJson(
    `${CACHE_KEY_FAVORITE_IDS_PREFIX}${userId}`,
    { fetchedAt, items: ids } satisfies PersistedListCache<string>
  );
}

function hydrateSharedPlacesFromStorage(): PlaceItem[] | null {
  if (sharedPlacesState.items && isFresh(sharedPlacesState.fetchedAt, SHARED_PLACES_TTL_MS)) {
    return sharedPlacesState.items;
  }
  const stored = readStorageJson<PersistedListCache<PlaceItem>>(CACHE_KEY_SHARED_PLACES);
  if (stored && Array.isArray(stored.items) && isFresh(stored.fetchedAt, SHARED_PLACES_TTL_MS)) {
    sharedPlacesState.items = stored.items;
    sharedPlacesState.fetchedAt = stored.fetchedAt;
    return stored.items;
  }
  return null;
}

function hydrateWishlistFromStorage(userId: string): PlaceItem[] | null {
  const mem = wishlistStates.get(userId);
  if (mem?.items && isFresh(mem.fetchedAt, USER_WISHLIST_TTL_MS)) {
    return mem.items;
  }
  const stored = readStorageJson<PersistedListCache<PlaceItem>>(`${CACHE_KEY_WISHLIST_PREFIX}${userId}`);
  if (stored && Array.isArray(stored.items) && isFresh(stored.fetchedAt, USER_WISHLIST_TTL_MS)) {
    wishlistStates.set(userId, { items: stored.items, fetchedAt: stored.fetchedAt });
    return stored.items;
  }
  return null;
}

function hydrateHiddenIdsFromStorage(userId: string): string[] | null {
  const mem = hiddenIdsStates.get(userId);
  if (mem?.items && isFresh(mem.fetchedAt, HIDDEN_IDS_TTL_MS)) {
    return mem.items;
  }
  const stored = readStorageJson<PersistedListCache<string>>(`${CACHE_KEY_HIDDEN_IDS_PREFIX}${userId}`);
  if (stored && Array.isArray(stored.items) && isFresh(stored.fetchedAt, HIDDEN_IDS_TTL_MS)) {
    hiddenIdsStates.set(userId, { items: stored.items, fetchedAt: stored.fetchedAt });
    return stored.items;
  }
  return null;
}

function hydrateLikedKeysFromStorage(userId: string): string[] | null {
  const mem = likedKeysStates.get(userId);
  if (mem?.items && isFresh(mem.fetchedAt, LIKED_KEYS_TTL_MS)) {
    return mem.items;
  }
  const stored = readStorageJson<PersistedListCache<string>>(`${CACHE_KEY_LIKED_KEYS_PREFIX}${userId}`);
  if (stored && Array.isArray(stored.items) && isFresh(stored.fetchedAt, LIKED_KEYS_TTL_MS)) {
    likedKeysStates.set(userId, { items: stored.items, fetchedAt: stored.fetchedAt });
    return stored.items;
  }
  return null;
}

function hydrateFavoriteIdsFromStorage(userId: string): string[] | null {
  const mem = favoriteIdsStates.get(userId);
  if (mem?.items && isFresh(mem.fetchedAt, FAVORITE_IDS_TTL_MS)) {
    return mem.items;
  }
  const stored = readStorageJson<PersistedListCache<string>>(`${CACHE_KEY_FAVORITE_IDS_PREFIX}${userId}`);
  if (stored && Array.isArray(stored.items) && isFresh(stored.fetchedAt, FAVORITE_IDS_TTL_MS)) {
    favoriteIdsStates.set(userId, { items: stored.items, fetchedAt: stored.fetchedAt });
    return stored.items;
  }
  return null;
}

export interface UserReviewLookupCacheEntry {
  signature: string;
  hasReview: boolean;
}

function readPersistedReviewLookup(userId: string): Record<string, UserReviewLookupCacheEntry> {
  return readStorageJson<Record<string, UserReviewLookupCacheEntry>>(
    `${CACHE_KEY_REVIEW_LOOKUP_PREFIX}${userId}`
  ) || {};
}

function writePersistedReviewLookup(
  userId: string,
  map: Map<string, UserReviewLookupCacheEntry>
): void {
  const obj: Record<string, UserReviewLookupCacheEntry> = {};
  map.forEach((value, key) => {
    obj[key] = value;
  });
  writeStorageJson(`${CACHE_KEY_REVIEW_LOOKUP_PREFIX}${userId}`, obj);
}

function updateUserReviewLookupEntry(
  userId: string | null | undefined,
  placeId: string,
  signature: string,
  hasReview: boolean
): void {
  if (!userId) return;
  const existing = readPersistedReviewLookup(userId);
  existing[placeId] = { signature, hasReview };
  writeStorageJson(`${CACHE_KEY_REVIEW_LOOKUP_PREFIX}${userId}`, existing);
}

function removeUserReviewLookupEntry(userId: string | null | undefined, placeId: string): void {
  if (!userId) return;
  const existing = readPersistedReviewLookup(userId);
  if (placeId in existing) {
    delete existing[placeId];
    writeStorageJson(`${CACHE_KEY_REVIEW_LOOKUP_PREFIX}${userId}`, existing);
  }
}

export function clearFirestoreReadCaches(): void {
  sharedPlacesState.items = null;
  sharedPlacesState.fetchedAt = 0;
  sharedPlacesInFlight = null;
  wishlistStates.clear();
  wishlistInFlight.clear();
  hiddenIdsStates.clear();
  hiddenIdsInFlight.clear();
  likedKeysStates.clear();
  likedKeysInFlight.clear();
  favoriteIdsStates.clear();
  favoriteIdsInFlight.clear();
  reviewsCache.clear();
  reviewsInFlight.clear();

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (
          key &&
          (key === CACHE_KEY_SHARED_PLACES ||
            key.startsWith(CACHE_KEY_WISHLIST_PREFIX) ||
            key.startsWith(CACHE_KEY_HIDDEN_IDS_PREFIX) ||
            key.startsWith(CACHE_KEY_LIKED_KEYS_PREFIX) ||
            key.startsWith(CACHE_KEY_FAVORITE_IDS_PREFIX))
        ) {
          keysToRemove.push(key);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // Ignore storage error
    }
  }
}

async function fetchSharedPlacesOnce(force = false): Promise<PlaceItem[]> {
  if (!force) {
    const cached = hydrateSharedPlacesFromStorage();
    if (cached) return cached;
  }

  if (sharedPlacesInFlight) {
    return sharedPlacesInFlight;
  }

  const path = 'places';
  const q = query(
    collection(db, path),
    where('visibility', '==', 'shared'),
    limit(SHARED_PLACES_QUERY_LIMIT)
  );

  sharedPlacesInFlight = (async () => {
    try {
      const snap = await getDocs(q);
      const items: PlaceItem[] = [];

      for (const d of snap.docs) {
        const data = d.data();
        const mapped = mapPlaceDoc(d.id, data);
        items.push(mapped);
      }

      items.sort((a, b) => b.updatedAt - a.updatedAt);

      persistSharedPlaces(items, Date.now());
      return items;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    } finally {
      sharedPlacesInFlight = null;
    }
  })();

  return sharedPlacesInFlight;
}

export function subscribePlaces(
  onData: (places: PlaceItem[]) => void,
  onError: (error: Error) => void
): () => void {
  let active = true;
  sharedPlacesListeners.add(onData);

  const cached = hydrateSharedPlacesFromStorage();
  if (cached) {
    onData(cached);
  } else {
    void fetchSharedPlacesOnce()
      .then((items) => {
        if (active) {
          onData(items);
        }
      })
      .catch((err) => {
        if (active) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      });
  }

  return () => {
    active = false;
    sharedPlacesListeners.delete(onData);
  };
}

export interface FindUserReviewedOptions {
  fetchMissing?: boolean;
}

export async function findUserReviewedPlaceIds(
  userId: string,
  places: PlaceItem[],
  cache: Map<string, UserReviewLookupCacheEntry>,
  options?: FindUserReviewedOptions
): Promise<Set<string>> {
  const result = new Set<string>();
  const activeIds = new Set(places.map((p) => p.id));
  const persisted = readPersistedReviewLookup(userId);
  let cacheDirty = false;

  // Seed in-memory cache from persistent localStorage entries so reloads retain lookup state
  for (const [placeId, entry] of Object.entries(persisted)) {
    if (activeIds.has(placeId) && !cache.has(placeId)) {
      cache.set(placeId, entry);
    }
  }

  for (const key of Array.from(cache.keys())) {
    if (!activeIds.has(key)) {
      cache.delete(key);
    }
  }

  const targetsToFetch: Array<{
    place: PlaceItem;
    reviewSig: string;
    membershipSig: string;
  }> = [];

  for (const place of places) {
    const isWishlist = place.visitStatus === 'wishlist' && place.reviewCount === 0;
    if (isWishlist || place.reviewCount <= 0) continue;

    const membershipSig = reviewMembershipSignature(place);
    const reviewSig = placeSignature(place);

    // Owner with a single initial review already reviewed this place; no subcollection read needed.
    if (place.ownerId === userId && place.reviewCount === 1) {
      const prev = cache.get(place.id);
      if (!prev || prev.signature !== membershipSig || !prev.hasReview) {
        cache.set(place.id, { signature: membershipSig, hasReview: true });
        cacheDirty = true;
      }
      result.add(place.id);
      continue;
    }

    const memReviews = reviewsCache.get(place.id);
    if (memReviews && memReviews.signature === reviewSig) {
      const hasReview = memReviews.items.some((r) => r.ownerId === userId);
      const prev = cache.get(place.id);
      if (!prev || prev.signature !== membershipSig || prev.hasReview !== hasReview) {
        cache.set(place.id, { signature: membershipSig, hasReview });
        cacheDirty = true;
      }
      if (hasReview) {
        result.add(place.id);
      }
      continue;
    }

    const cached = cache.get(place.id);
    if (cached && cached.signature === membershipSig) {
      if (cached.hasReview) {
        result.add(place.id);
      }
    } else {
      if (cached?.hasReview) {
        // Optimistically retain prior positive match until checked
        result.add(place.id);
      }
      if (options?.fetchMissing) {
        targetsToFetch.push({ place, reviewSig, membershipSig });
      }
    }
  }

  if (options?.fetchMissing && targetsToFetch.length > 0) {
    for (let i = 0; i < targetsToFetch.length; i += 6) {
      const chunk = targetsToFetch.slice(i, i + 6);
      await Promise.all(
        chunk.map(async ({ place, reviewSig, membershipSig }) => {
          try {
            const reviews = await fetchPlaceReviewsOnce(place.id, reviewSig);
            const hasReview = reviews.some((r) => r.ownerId === userId);
            cache.set(place.id, { signature: membershipSig, hasReview });
            cacheDirty = true;
            if (hasReview) {
              result.add(place.id);
            } else {
              result.delete(place.id);
            }
          } catch {
            const fallback = cache.get(place.id);
            if (fallback?.hasReview) {
              result.add(place.id);
            }
          }
        })
      );
    }
  }

  if (cacheDirty) {
    writePersistedReviewLookup(userId, cache);
  }

  return result;
}

async function fetchUserWishlistOnce(userId: string, force = false): Promise<PlaceItem[]> {
  if (!force) {
    const cached = hydrateWishlistFromStorage(userId);
    if (cached) return cached;
  }

  const pending = wishlistInFlight.get(userId);
  if (pending) return pending;

  const path = `users/${userId}/wishlist`;
  const q = query(
    collection(db, path),
    where('ownerId', '==', userId),
    limit(WISHLIST_QUERY_LIMIT)
  );

  const req = (async () => {
    try {
      const snap = await getDocs(q);
      const items = snap.docs
        .map((d) => ({
          ...mapPlaceDoc(d.id, d.data()),
          visitStatus: 'wishlist' as const,
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      persistWishlistPlaces(userId, items, Date.now());
      return items;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    } finally {
      wishlistInFlight.delete(userId);
    }
  })();

  wishlistInFlight.set(userId, req);
  return req;
}

export function subscribeUserWishlistPlaces(
  userId: string,
  onData: (places: PlaceItem[]) => void,
  onError: (error: Error) => void
): () => void {
  let active = true;
  let set = wishlistListeners.get(userId);
  if (!set) {
    set = new Set();
    wishlistListeners.set(userId, set);
  }
  set.add(onData);

  const cached = hydrateWishlistFromStorage(userId);
  if (cached) {
    onData(cached);
  } else {
    void fetchUserWishlistOnce(userId)
      .then((items) => {
        if (active) {
          onData(items);
        }
      })
      .catch((err) => {
        if (active) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      });
  }

  return () => {
    active = false;
    const listeners = wishlistListeners.get(userId);
    listeners?.delete(onData);
  };
}

const FLAG_KEY_WISHLIST_SYNC_SHARED_PREFIX = 'gourmand_flag_wish_shared_sync_v1_';

export async function syncUserWishlistToShared(userId: string, authorName: string): Promise<number> {
  const flagKey = `${FLAG_KEY_WISHLIST_SYNC_SHARED_PREFIX}${userId}`;
  if (readStorageFlag(flagKey)) {
    return 0;
  }

  try {
    const wishSnap = await getDocs(
      query(collection(db, `users/${userId}/wishlist`), where('ownerId', '==', userId), limit(100))
    );
    if (wishSnap.empty) {
      writeStorageFlag(flagKey, true);
      return 0;
    }

    const shared = sharedPlacesState.items || (await fetchSharedPlacesOnce());
    const sharedIdSet = new Set(shared.map((p) => p.id));
    const missingDocs = wishSnap.docs.filter((d) => !sharedIdSet.has(d.id));

    if (missingDocs.length === 0) {
      writeStorageFlag(flagKey, true);
      return 0;
    }

    let synced = 0;
    for (let i = 0; i < missingDocs.length; i += 200) {
      const chunk = missingDocs.slice(i, i + 200);
      const batch = writeBatch(db);

      for (const d of chunk) {
        const data = d.data();
        const { cuisineTypes, cuisineType } = normalizeCuisineTags(data.cuisineTypes, data.cuisineType);
        const cleanName =
          typeof data.name === 'string' && data.name.trim().length >= STORAGE_LIMITS.NAME_MIN
            ? data.name.trim().slice(0, STORAGE_LIMITS.NAME_MAX)
            : 'Mekan';
        const cleanAuthor = resolveSafeAuthorName(
          typeof data.authorName === 'string' ? data.authorName : authorName
        );
        const cleanCategory = normalizeCategory(data.category);
        const cleanArea =
          typeof data.locationArea === 'string'
            ? data.locationArea.trim().slice(0, STORAGE_LIMITS.LOCATION_AREA_MAX)
            : '';
        const cleanLat = normalizeCoord(data.lat, -90, 90);
        const cleanLng = normalizeCoord(data.lng, -180, 180);
        const cleanMapsUrl =
          typeof data.mapsUrl === 'string'
            ? data.mapsUrl.trim().slice(0, STORAGE_LIMITS.MAPS_URL_MAX)
            : '';
        const cleanPromoUrl =
          typeof data.promoUrl === 'string'
            ? data.promoUrl.trim().slice(0, STORAGE_LIMITS.PROMO_URL_MAX)
            : '';
        const cleanCover =
          typeof data.coverImage === 'string' ? data.coverImage.slice(0, 160000) : '';
        const cleanComment =
          typeof data.latestComment === 'string'
            ? data.latestComment.slice(0, STORAGE_LIMITS.COMMENT_MAX)
            : '';

        batch.set(doc(db, `places/${d.id}`), {
          ownerId: userId,
          authorName: cleanAuthor,
          visibility: 'shared',
          name: cleanName,
          category: cleanCategory,
          visitStatus: 'wishlist',
          cuisineType,
          cuisineTypes,
          locationArea: cleanArea,
          lat: cleanLat,
          lng: cleanLng,
          mapsUrl: cleanMapsUrl,
          promoUrl: cleanPromoUrl,
          coverImage: cleanCover,
          latestComment: cleanComment,
          avgRating: 0,
          reviewCount: 0,
          ratingSum: 0,
          avgPriceRating: 0,
          priceRatingCount: 0,
          priceRatingSum: 0,
          visitorCount: 0,
          hiddenByCount: 0,
          hasReceipt: false,
          likeCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        synced += 1;
      }

      await batch.commit();
    }

    if (synced > 0) {
      await fetchSharedPlacesOnce(true);
      notifySharedPlaces();
    }

    writeStorageFlag(flagKey, true);
    return synced;
  } catch {
    return 0;
  }
}

export async function migrateLegacySharedWishlistToPrivate(_userId: string): Promise<number> {
  return 0;
}

async function fetchPlaceReviewsOnce(
  placeId: string,
  expectedSignature?: string,
  force = false
): Promise<ReviewItem[]> {
  if (isKnownWishlistWithNoReviews(placeId)) {
    return [];
  }

  const sharedPlace = getKnownSharedPlace(placeId);
  if (sharedPlace && sharedPlace.reviewCount === 0) {
    return [];
  }

  const effectiveSignature =
    expectedSignature || (sharedPlace ? placeSignature(sharedPlace) : '');

  if (!force) {
    const cached = reviewsCache.get(placeId);
    if (cached) {
      const signatureMatches =
        effectiveSignature !== ''
          ? cached.signature === effectiveSignature
          : isFresh(cached.fetchedAt, REVIEWS_TTL_MS);
      if (signatureMatches) {
        return cached.items;
      }
    }
  }

  const pending = reviewsInFlight.get(placeId);
  if (pending) return pending;

  const path = `places/${placeId}/reviews`;
  const q = query(
    collection(db, path),
    where('visibility', '==', 'shared'),
    limit(REVIEWS_QUERY_LIMIT)
  );

  const req = (async () => {
    try {
      const snap = await getDocs(q);
      const items = snap.docs
        .map((d) => mapReviewDoc(d.id, d.data()))
        .sort((a, b) => b.createdAt - a.createdAt);

      const sig =
        effectiveSignature ||
        (sharedPlace ? placeSignature(sharedPlace) : `${items.length}:${Date.now()}`);
      reviewsCache.set(placeId, {
        signature: sig,
        fetchedAt: Date.now(),
        items,
      });

      const currentUid = auth.currentUser?.uid;
      if (currentUid) {
        updateUserReviewLookupEntry(
          currentUid,
          placeId,
          `rc:${sharedPlace ? sharedPlace.reviewCount : items.length}`,
          items.some((r) => r.ownerId === currentUid)
        );
      }

      return items;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    } finally {
      reviewsInFlight.delete(placeId);
    }
  })();

  reviewsInFlight.set(placeId, req);
  return req;
}

export function subscribePlaceReviews(
  placeId: string,
  onData: (reviews: ReviewItem[]) => void,
  onError: (error: Error) => void
): () => void {
  let active = true;
  let set = reviewListeners.get(placeId);
  if (!set) {
    set = new Set();
    reviewListeners.set(placeId, set);
  }
  set.add(onData);

  if (isKnownWishlistWithNoReviews(placeId)) {
    onData([]);
    return () => {
      active = false;
      reviewListeners.get(placeId)?.delete(onData);
    };
  }

  const sharedPlace = getKnownSharedPlace(placeId);
  const sig = sharedPlace ? placeSignature(sharedPlace) : undefined;
  const cached = reviewsCache.get(placeId);
  const cacheHit =
    cached &&
    (sig ? cached.signature === sig : isFresh(cached.fetchedAt, REVIEWS_TTL_MS));

  if (cacheHit && cached) {
    onData(cached.items);
  } else {
    void fetchPlaceReviewsOnce(placeId, sig)
      .then((items) => {
        if (active) {
          onData(items);
        }
      })
      .catch((err) => {
        if (active) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      });
  }

  return () => {
    active = false;
    reviewListeners.get(placeId)?.delete(onData);
  };
}

export interface CreatePlaceInput {
  name: string;
  category: PlaceCategory;
  visitStatus?: VisitStatus;
  isFavorite?: boolean;
  cuisineType?: string;
  cuisineTypes?: string[];
  locationArea?: string;
  lat?: number | null;
  lng?: number | null;
  mapsUrl?: string;
  promoUrl?: string;
  extraInfo?: string;
  initialRating?: 1 | 2 | 3 | 4 | 5;
  initialPriceRating?: 1 | 2 | 3 | 4 | 5;
  initialComment?: string;
  photos: string[];
  receiptImage?: string;
  receiptNote?: string;
}

export async function createPlaceWithInitialReview(
  userId: string,
  authorName: string,
  input: CreatePlaceInput
): Promise<string> {
  const placeId = generateId();
  const placePath = `places/${placeId}`;
  const visitStatus: VisitStatus = input.visitStatus === 'wishlist' ? 'wishlist' : 'visited';

  const cleanAuthor = resolveSafeAuthorName(authorName);
  const cleanName = input.name.trim().slice(0, STORAGE_LIMITS.NAME_MAX);
  const cleanCategory = normalizeCategory(input.category);
  const { cuisineTypes, cuisineType } = normalizeCuisineTags(input.cuisineTypes, input.cuisineType);
  const cleanLocationArea = (input.locationArea || '').trim().slice(0, STORAGE_LIMITS.LOCATION_AREA_MAX);
  const cleanLat = normalizeCoord(input.lat, -90, 90);
  const cleanLng = normalizeCoord(input.lng, -180, 180);
  const cleanMapsUrl = (input.mapsUrl || '').trim().slice(0, STORAGE_LIMITS.MAPS_URL_MAX);
  const cleanPromoUrl = (input.promoUrl || '').trim().slice(0, STORAGE_LIMITS.PROMO_URL_MAX);
  const cleanExtraInfo = (input.extraInfo || '').trim().slice(0, STORAGE_LIMITS.EXTRA_INFO_MAX);
  const cleanComment = (input.initialComment || '').trim().slice(0, STORAGE_LIMITS.COMMENT_MAX);
  const cleanPhotos = input.photos
    .filter((p) => typeof p === 'string' && p.length <= 160000)
    .slice(0, STORAGE_LIMITS.MAX_PHOTOS);
  const coverImage = cleanPhotos[0] || '';
  const now = Date.now();

  if (visitStatus === 'wishlist') {
    const wishlistPath = `users/${userId}/wishlist/${placeId}`;
    const hiddenByCount = 0;
    try {
      const batch = writeBatch(db);

      // 1. Write to public shared collection so non-hidden wishlist cards are visible to community/guests
      batch.set(doc(db, placePath), {
        ownerId: userId,
        authorName: cleanAuthor,
        visibility: 'shared',
        name: cleanName,
        category: cleanCategory,
        visitStatus: 'wishlist',
        cuisineType,
        cuisineTypes,
        locationArea: cleanLocationArea,
        lat: cleanLat,
        lng: cleanLng,
        mapsUrl: cleanMapsUrl,
        promoUrl: cleanPromoUrl,
        ...(cleanExtraInfo ? { extraInfo: cleanExtraInfo } : {}),
        coverImage,
        latestComment: cleanComment,
        avgRating: 0,
        reviewCount: 0,
        ratingSum: 0,
        avgPriceRating: 0,
        priceRatingCount: 0,
        priceRatingSum: 0,
        visitorCount: 0,
        hiddenByCount,
        hasReceipt: false,
        likeCount: 0,
        favoriteCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // 2. Also write to user's private wishlist so it appears in their personal wishlist tab
      batch.set(doc(db, wishlistPath), {
        ownerId: userId,
        authorName: cleanAuthor,
        visibility: 'private',
        name: cleanName,
        category: cleanCategory,
        visitStatus: 'wishlist',
        cuisineType,
        cuisineTypes,
        locationArea: cleanLocationArea,
        lat: cleanLat,
        lng: cleanLng,
        mapsUrl: cleanMapsUrl,
        promoUrl: cleanPromoUrl,
        ...(cleanExtraInfo ? { extraInfo: cleanExtraInfo } : {}),
        coverImage,
        latestComment: cleanComment,
        avgRating: 0,
        reviewCount: 0,
        ratingSum: 0,
        avgPriceRating: 0,
        priceRatingCount: 0,
        priceRatingSum: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      const newPlace: PlaceItem = {
        id: placeId,
        ownerId: userId,
        authorName: cleanAuthor,
        name: cleanName,
        category: cleanCategory,
        visitStatus: 'wishlist',
        cuisineType,
        cuisineTypes,
        locationArea: cleanLocationArea,
        lat: cleanLat,
        lng: cleanLng,
        mapsUrl: cleanMapsUrl,
        promoUrl: cleanPromoUrl,
        extraInfo: cleanExtraInfo,
        coverImage,
        latestComment: cleanComment,
        avgRating: 0,
        reviewCount: 0,
        ratingSum: 0,
        avgPriceRating: 0,
        priceRatingCount: 0,
        priceRatingSum: 0,
        visitorCount: 0,
        hiddenByCount,
        hasReceipt: false,
        likeCount: 0,
        favoriteCount: 0,
        createdAt: now,
        updatedAt: now,
      };

      const prevShared = sharedPlacesState.items || hydrateSharedPlacesFromStorage() || [];
      persistSharedPlaces([newPlace, ...prevShared.filter((p) => p.id !== placeId)], now);
      notifySharedPlaces();

      const prevWish = wishlistStates.get(userId)?.items || hydrateWishlistFromStorage(userId) || [];
      persistWishlistPlaces(userId, [newPlace, ...prevWish.filter((p) => p.id !== placeId)], now);
      notifyWishlist(userId);

      return placeId;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, placePath);
    }
  }

  const reviewId = generateId();
  const reviewPath = `places/${placeId}/reviews/${reviewId}`;
  const rating: 1 | 2 | 3 | 4 | 5 = input.initialRating || 5;
  const priceRating = normalizePriceRating(input.initialPriceRating);
  const finalComment = cleanComment.length >= STORAGE_LIMITS.COMMENT_MIN ? cleanComment : 'Ziyaret notu';
  const cleanReceiptImage =
    typeof input.receiptImage === 'string' && input.receiptImage.length <= 160000
      ? input.receiptImage
      : '';
  const cleanReceiptNote = (input.receiptNote || '').trim().slice(0, STORAGE_LIMITS.RECEIPT_NOTE_MAX);
  const hasReceipt = Boolean(cleanReceiptImage || cleanReceiptNote);

  const batch = writeBatch(db);
  batch.set(doc(db, placePath), {
    ownerId: userId,
    authorName: cleanAuthor,
    visibility: 'shared',
    name: cleanName,
    category: cleanCategory,
    visitStatus: 'visited',
    cuisineType,
    cuisineTypes,
    locationArea: cleanLocationArea,
    lat: cleanLat,
    lng: cleanLng,
    mapsUrl: cleanMapsUrl,
    promoUrl: cleanPromoUrl,
    ...(cleanExtraInfo ? { extraInfo: cleanExtraInfo } : {}),
    coverImage,
    latestComment: finalComment,
    avgRating: rating,
    reviewCount: 1,
    ratingSum: rating,
    avgPriceRating: priceRating ?? 0,
    priceRatingCount: priceRating ? 1 : 0,
    priceRatingSum: priceRating ?? 0,
    visitorCount: 1,
    hiddenByCount: 0,
    hasReceipt,
    likeCount: 0,
    favoriteCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, reviewPath), {
    ownerId: userId,
    authorName: cleanAuthor,
    visibility: 'shared',
    placeId,
    rating,
    ...(priceRating ? { priceRating } : {}),
    comment: finalComment,
    photos: cleanPhotos,
    ...(cleanReceiptImage ? { receiptImage: cleanReceiptImage } : {}),
    ...(cleanReceiptNote ? { receiptNote: cleanReceiptNote } : {}),
    likeCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();

    const newPlace: PlaceItem = {
      id: placeId,
      ownerId: userId,
      authorName: cleanAuthor,
      name: cleanName,
      category: cleanCategory,
      visitStatus: 'visited',
      cuisineType,
      cuisineTypes,
      locationArea: cleanLocationArea,
      lat: cleanLat,
      lng: cleanLng,
      mapsUrl: cleanMapsUrl,
      promoUrl: cleanPromoUrl,
      extraInfo: cleanExtraInfo,
      coverImage,
      latestComment: finalComment,
      avgRating: rating,
      reviewCount: 1,
      ratingSum: rating,
      avgPriceRating: priceRating ?? 0,
      priceRatingCount: priceRating ? 1 : 0,
      priceRatingSum: priceRating ?? 0,
      visitorCount: 1,
      hiddenByCount: 0,
      hasReceipt,
      likeCount: 0,
      favoriteCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const newReview: ReviewItem = {
      id: reviewId,
      ownerId: userId,
      authorName: cleanAuthor,
      placeId,
      rating,
      ...(priceRating ? { priceRating } : {}),
      comment: finalComment,
      photos: cleanPhotos,
      ...(cleanReceiptImage ? { receiptImage: cleanReceiptImage } : {}),
      ...(cleanReceiptNote ? { receiptNote: cleanReceiptNote } : {}),
      likeCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const prevShared = sharedPlacesState.items || hydrateSharedPlacesFromStorage() || [];
    persistSharedPlaces([newPlace, ...prevShared], now);
    reviewsCache.set(placeId, {
      signature: placeSignature(newPlace),
      fetchedAt: now,
      items: [newReview],
    });
    updateUserReviewLookupEntry(userId, placeId, reviewMembershipSignature(newPlace), true);
    notifySharedPlaces();
    notifyPlaceReviews(placeId);

    if (input.isFavorite) {
      try {
        await togglePlaceFavorite(userId, newPlace, true);
      } catch (favError) {
        console.warn('Initial place favorite update failed:', favError);
      }
    }

    return placeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, placePath);
  }
}

export async function addExistingPlaceToWishlist(
  userId: string,
  authorName: string,
  sourcePlace: PlaceItem
): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(sourcePlace.id)) {
    throw new Error('Geçersiz mekan kimliği.');
  }

  const wishlistPath = `users/${userId}/wishlist/${sourcePlace.id}`;
  const cleanAuthor = resolveSafeAuthorName(authorName);
  const rawName = (sourcePlace.name || '').trim();
  const cleanName = (rawName.length >= STORAGE_LIMITS.NAME_MIN ? rawName : 'Mekan').slice(
    0,
    STORAGE_LIMITS.NAME_MAX
  );
  const cleanCategory = normalizeCategory(sourcePlace.category);
  const { cuisineTypes, cuisineType } = normalizeCuisineTags(
    sourcePlace.cuisineTypes,
    sourcePlace.cuisineType
  );
  const cleanLocationArea = (sourcePlace.locationArea || '')
    .trim()
    .slice(0, STORAGE_LIMITS.LOCATION_AREA_MAX);
  const cleanLat = normalizeCoord(sourcePlace.lat, -90, 90);
  const cleanLng = normalizeCoord(sourcePlace.lng, -180, 180);
  const cleanMapsUrl = (sourcePlace.mapsUrl || '').trim().slice(0, STORAGE_LIMITS.MAPS_URL_MAX);
  const cleanPromoUrl = (sourcePlace.promoUrl || '').trim().slice(0, STORAGE_LIMITS.PROMO_URL_MAX);
  const cleanCover =
    typeof sourcePlace.coverImage === 'string' && sourcePlace.coverImage.length <= 160000
      ? sourcePlace.coverImage
      : '';
  const now = Date.now();

  try {
    const wishRef = doc(db, wishlistPath);
    await runTransaction(db, async (tx) => {
      const existingSnap = await tx.get(wishRef);
      if (existingSnap.exists()) {
        const wishUpdatePayload: Record<string, unknown> = {
          name: cleanName,
          category: cleanCategory,
          cuisineType,
          cuisineTypes,
          locationArea: cleanLocationArea,
          lat: cleanLat,
          lng: cleanLng,
          mapsUrl: cleanMapsUrl,
          promoUrl: cleanPromoUrl,
          coverImage: cleanCover,
          updatedAt: serverTimestamp(),
        };
        applyLegacyPlaceCleanup(wishUpdatePayload, existingSnap.data());
        tx.update(wishRef, wishUpdatePayload);
      } else {
        tx.set(wishRef, {
          ownerId: userId,
          authorName: cleanAuthor,
          visibility: 'private',
          name: cleanName,
          category: cleanCategory,
          visitStatus: 'wishlist',
          cuisineType,
          cuisineTypes,
          locationArea: cleanLocationArea,
          lat: cleanLat,
          lng: cleanLng,
          mapsUrl: cleanMapsUrl,
          promoUrl: cleanPromoUrl,
          coverImage: cleanCover,
          latestComment: '',
          avgRating: 0,
          reviewCount: 0,
          ratingSum: 0,
          avgPriceRating: 0,
          priceRatingCount: 0,
          priceRatingSum: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    const newWishPlace: PlaceItem = {
      id: sourcePlace.id,
      ownerId: userId,
      authorName: cleanAuthor,
      name: cleanName,
      category: cleanCategory,
      visitStatus: 'wishlist',
      cuisineType,
      cuisineTypes,
      locationArea: cleanLocationArea,
      lat: cleanLat,
      lng: cleanLng,
      mapsUrl: cleanMapsUrl,
      promoUrl: cleanPromoUrl,
      coverImage: cleanCover,
      latestComment: '',
      avgRating: 0,
      reviewCount: 0,
      ratingSum: 0,
      avgPriceRating: 0,
      priceRatingCount: 0,
      priceRatingSum: 0,
      createdAt: now,
      updatedAt: now,
    };

    const prevWish = wishlistStates.get(userId)?.items || hydrateWishlistFromStorage(userId) || [];
    const filtered = prevWish.filter((p) => p.id !== sourcePlace.id);
    persistWishlistPlaces(userId, [newWishPlace, ...filtered], now);
    notifyWishlist(userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wishlistPath);
  }
}

function patchPlacesBatchInLocalStores(
  patches: Array<{ placeId: string; patch: Partial<PlaceItem> }>,
  userId?: string,
  preserveUpdatedAt = false
): void {
  if (patches.length === 0) return;
  const now = Date.now();
  const patchMap = new Map<string, Partial<PlaceItem>>();
  for (const entry of patches) {
    patchMap.set(entry.placeId, { ...(patchMap.get(entry.placeId) || {}), ...entry.patch });
  }

  if (userId) {
    const list = wishlistStates.get(userId)?.items || hydrateWishlistFromStorage(userId);
    if (list) {
      let wishChanged = false;
      const next = list
        .map((p) => {
          const patch = patchMap.get(p.id);
          if (!patch) return p;
          wishChanged = true;
          return { ...p, ...patch, updatedAt: preserveUpdatedAt ? p.updatedAt : now };
        })
        .sort((a, b) => b.updatedAt - a.updatedAt);
      if (wishChanged) {
        persistWishlistPlaces(userId, next, now);
        notifyWishlist(userId);
      }
    }
  }

  const shared = sharedPlacesState.items || hydrateSharedPlacesFromStorage();
  if (shared) {
    let changed = false;
    const next = shared
      .map((p) => {
        const patch = patchMap.get(p.id);
        if (!patch) return p;
        changed = true;
        return { ...p, ...patch, updatedAt: preserveUpdatedAt ? p.updatedAt : now };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
    if (changed) {
      persistSharedPlaces(next, now);
      notifySharedPlaces();
    }
  }
}

function patchPlaceInLocalStores(
  placeId: string,
  patch: Partial<PlaceItem>,
  userId?: string,
  preserveUpdatedAt = false
): void {
  patchPlacesBatchInLocalStores([{ placeId, patch }], userId, preserveUpdatedAt);
}

export async function updatePlaceMapsUrl(
  placeId: string,
  mapsUrl: string,
  userId?: string,
  isWishlist?: boolean
): Promise<void> {
  assertValidId(placeId, 'mekân');
  const cleanUrl = mapsUrl.trim().slice(0, STORAGE_LIMITS.MAPS_URL_MAX);
  const sharedPath = `places/${placeId}`;
  const wishPath = userId ? `users/${userId}/wishlist/${placeId}` : null;
  let activePath = isWishlist && wishPath ? wishPath : sharedPath;

  try {
    const batch = writeBatch(db);
    let writeCount = 0;

    if (wishPath) {
      activePath = wishPath;
      const wishSnap = await getDoc(doc(db, wishPath));
      if (wishSnap.exists()) {
        const wishUpdate: Record<string, unknown> = {
          mapsUrl: cleanUrl,
          updatedAt: serverTimestamp(),
        };
        applyLegacyPlaceCleanup(wishUpdate, wishSnap.data());
        batch.update(doc(db, wishPath), wishUpdate);
        writeCount += 1;
      }
    }

    activePath = sharedPath;
    const sharedSnap = await getDoc(doc(db, sharedPath));
    if (sharedSnap.exists() && (!userId || sharedSnap.data().ownerId === userId)) {
      const sharedUpdate: Record<string, unknown> = {
        mapsUrl: cleanUrl,
        updatedAt: serverTimestamp(),
      };
      applyLegacyPlaceCleanup(sharedUpdate, sharedSnap.data());
      batch.update(doc(db, sharedPath), sharedUpdate);
      writeCount += 1;
    }

    if (writeCount > 0) {
      await batch.commit();
    }
    patchPlaceInLocalStores(placeId, { mapsUrl: cleanUrl }, userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, activePath);
  }
}

export async function updatePlacePromoUrl(
  placeId: string,
  promoUrl: string,
  userId?: string,
  isWishlist?: boolean
): Promise<void> {
  assertValidId(placeId, 'mekân');
  const cleanUrl = promoUrl.trim().slice(0, STORAGE_LIMITS.PROMO_URL_MAX);
  const sharedPath = `places/${placeId}`;
  const wishPath = userId ? `users/${userId}/wishlist/${placeId}` : null;
  let activePath = isWishlist && wishPath ? wishPath : sharedPath;

  try {
    const batch = writeBatch(db);
    let writeCount = 0;

    if (wishPath) {
      activePath = wishPath;
      const wishSnap = await getDoc(doc(db, wishPath));
      if (wishSnap.exists()) {
        const wishUpdate: Record<string, unknown> = {
          promoUrl: cleanUrl,
          updatedAt: serverTimestamp(),
        };
        applyLegacyPlaceCleanup(wishUpdate, wishSnap.data());
        batch.update(doc(db, wishPath), wishUpdate);
        writeCount += 1;
      }
    }

    activePath = sharedPath;
    const sharedSnap = await getDoc(doc(db, sharedPath));
    if (sharedSnap.exists()) {
      const sharedUpdate: Record<string, unknown> = {
        promoUrl: cleanUrl,
        updatedAt: serverTimestamp(),
      };
      applyLegacyPlaceCleanup(sharedUpdate, sharedSnap.data());
      batch.update(doc(db, sharedPath), sharedUpdate);
      writeCount += 1;
    }

    if (writeCount > 0) {
      await batch.commit();
    }
    patchPlaceInLocalStores(placeId, { promoUrl: cleanUrl }, userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, activePath);
  }
}

export interface UpdatePlaceTagsAndLocationInput {
  cuisineTypes?: string[];
  cuisineType?: string;
  locationArea?: string;
  category?: PlaceCategory;
  lat?: number | null;
  lng?: number | null;
}

export async function updatePlaceTagsAndLocation(
  placeId: string,
  input: UpdatePlaceTagsAndLocationInput,
  userId?: string,
  isWishlist?: boolean
): Promise<void> {
  assertValidId(placeId, 'mekân');
  const sharedPath = `places/${placeId}`;
  const wishPath = userId ? `users/${userId}/wishlist/${placeId}` : null;
  let activePath = isWishlist && wishPath ? wishPath : sharedPath;

  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  const localPatch: Partial<PlaceItem> = {};

  if (input.cuisineTypes !== undefined || input.cuisineType !== undefined) {
    const { cuisineTypes, cuisineType } = normalizeCuisineTags(input.cuisineTypes, input.cuisineType);
    payload.cuisineTypes = cuisineTypes;
    payload.cuisineType = cuisineType;
    localPatch.cuisineTypes = cuisineTypes;
    localPatch.cuisineType = cuisineType;
  }
  if (input.locationArea !== undefined) {
    const cleanArea = input.locationArea.trim().slice(0, STORAGE_LIMITS.LOCATION_AREA_MAX);
    payload.locationArea = cleanArea;
    localPatch.locationArea = cleanArea;
  }
  if (input.category !== undefined) {
    const cleanCat = normalizeCategory(input.category);
    payload.category = cleanCat;
    localPatch.category = cleanCat;
  }
  if (input.lat !== undefined) {
    const cleanLat = normalizeCoord(input.lat, -90, 90);
    payload.lat = cleanLat;
    localPatch.lat = cleanLat;
  }
  if (input.lng !== undefined) {
    const cleanLng = normalizeCoord(input.lng, -180, 180);
    payload.lng = cleanLng;
    localPatch.lng = cleanLng;
  }

  try {
    const batch = writeBatch(db);
    let writeCount = 0;

    if (wishPath) {
      activePath = wishPath;
      const wishSnap = await getDoc(doc(db, wishPath));
      if (wishSnap.exists()) {
        const wishUpdate: Record<string, unknown> = { ...payload };
        applyLegacyPlaceCleanup(wishUpdate, wishSnap.data());
        batch.update(doc(db, wishPath), wishUpdate);
        writeCount += 1;
      }
    }

    activePath = sharedPath;
    const sharedSnap = await getDoc(doc(db, sharedPath));
    if (sharedSnap.exists()) {
      const sharedUpdate: Record<string, unknown> = { ...payload };
      applyLegacyPlaceCleanup(sharedUpdate, sharedSnap.data());
      batch.update(doc(db, sharedPath), sharedUpdate);
      writeCount += 1;
    }

    if (writeCount > 0) {
      await batch.commit();
    }
    patchPlaceInLocalStores(placeId, localPatch, userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, activePath);
  }
}

export interface UpdatePlaceDetailsInput {
  extraInfo?: string;
}

export async function updatePlaceDetails(
  placeId: string,
  input: UpdatePlaceDetailsInput,
  userId?: string,
  _isWishlist?: boolean
): Promise<void> {
  assertValidId(placeId, 'mekân');
  const sharedPath = `places/${placeId}`;
  const wishPath = userId ? `users/${userId}/wishlist/${placeId}` : null;
  let activePath = sharedPath;

  const sharedPayload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  const wishPayload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  const localPatch: Partial<PlaceItem> = {};
  let hasWishUpdates = false;

  if (input.extraInfo !== undefined) {
    const cleanExtra = input.extraInfo.trim().slice(0, STORAGE_LIMITS.EXTRA_INFO_MAX);
    sharedPayload.extraInfo = cleanExtra;
    wishPayload.extraInfo = cleanExtra;
    localPatch.extraInfo = cleanExtra;
    hasWishUpdates = true;
  }

  try {
    const batch = writeBatch(db);
    let writeCount = 0;

    if (wishPath && hasWishUpdates) {
      activePath = wishPath;
      const wishSnap = await getDoc(doc(db, wishPath));
      if (wishSnap.exists()) {
        applyLegacyPlaceCleanup(wishPayload, wishSnap.data());
        batch.update(doc(db, wishPath), wishPayload);
        writeCount += 1;
      }
    }

    activePath = sharedPath;
    const sharedSnap = await getDoc(doc(db, sharedPath));
    if (sharedSnap.exists() && hasWishUpdates) {
      applyLegacyPlaceCleanup(sharedPayload, sharedSnap.data());
      batch.update(doc(db, sharedPath), sharedPayload);
      writeCount += 1;
    }

    if (writeCount > 0) {
      await batch.commit();
    }
    patchPlaceInLocalStores(placeId, localPatch, userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, activePath);
  }
}

export interface AddReviewInput {
  placeId: string;
  rating: 1 | 2 | 3 | 4 | 5;
  priceRating?: 1 | 2 | 3 | 4 | 5;
  comment: string;
  photos: string[];
  receiptImage?: string;
  receiptNote?: string;
}

export async function addReviewToPlace(
  userId: string,
  authorName: string,
  input: AddReviewInput
): Promise<void> {
  assertValidId(input.placeId, 'mekân');
  const reviewId = generateId();
  const placePath = `places/${input.placeId}`;
  const reviewPath = `${placePath}/reviews/${reviewId}`;
  const wishPath = `users/${userId}/wishlist/${input.placeId}`;

  const cleanAuthor = resolveSafeAuthorName(authorName);
  const rawComment = input.comment.trim().slice(0, STORAGE_LIMITS.COMMENT_MAX);
  const finalComment =
    rawComment.length >= STORAGE_LIMITS.COMMENT_MIN ? rawComment : 'Ziyaret notu';
  const cleanPriceRating = normalizePriceRating(input.priceRating);
  const cleanPhotos = input.photos
    .filter((p) => typeof p === 'string' && p.length <= 160000)
    .slice(0, STORAGE_LIMITS.MAX_PHOTOS);
  const cleanReceiptImage =
    typeof input.receiptImage === 'string' && input.receiptImage.length <= 160000
      ? input.receiptImage
      : '';
  const cleanReceiptNote = (input.receiptNote || '')
    .trim()
    .slice(0, STORAGE_LIMITS.RECEIPT_NOTE_MAX);
  const now = Date.now();

  const newReview: ReviewItem = {
    id: reviewId,
    ownerId: userId,
    authorName: cleanAuthor,
    placeId: input.placeId,
    rating: input.rating,
    ...(cleanPriceRating ? { priceRating: cleanPriceRating } : {}),
    comment: finalComment,
    photos: cleanPhotos,
    ...(cleanReceiptImage ? { receiptImage: cleanReceiptImage } : {}),
    ...(cleanReceiptNote ? { receiptNote: cleanReceiptNote } : {}),
    likeCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const reviewPayload = {
    ownerId: userId,
    authorName: cleanAuthor,
    visibility: 'shared',
    placeId: input.placeId,
    rating: input.rating,
    ...(cleanPriceRating ? { priceRating: cleanPriceRating } : {}),
    comment: finalComment,
    photos: cleanPhotos,
    ...(cleanReceiptImage ? { receiptImage: cleanReceiptImage } : {}),
    ...(cleanReceiptNote ? { receiptNote: cleanReceiptNote } : {}),
    likeCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  let activePath = placePath;

  try {
    const placeRef = doc(db, placePath);
    const wishRef = doc(db, wishPath);

    activePath = placePath;
    const [placeSnap, wishSnap] = await Promise.all([getDoc(placeRef), getDoc(wishRef)]);
    activePath = wishPath;

    const existingReviews =
      placeSnap.exists() &&
      typeof placeSnap.data().reviewCount === 'number' &&
      placeSnap.data().reviewCount > 0
        ? await fetchPlaceReviewsOnce(input.placeId, undefined, true).catch(() => [] as ReviewItem[])
        : ([] as ReviewItem[]);

    let promotedFromWishlist = false;
    let reviewsAfter: ReviewItem[] = [];
    let updatedPlace: PlaceItem;

    const batch = writeBatch(db);

    if (placeSnap.exists()) {
      const data = placeSnap.data();
      const mappedExisting = mapPlaceDoc(input.placeId, data);
      const combinedReviews = [newReview, ...existingReviews];
      const aggs = computeReviewAggregates(combinedReviews, mappedExisting.coverImage);

      const nextReviewCount = Math.max(
        aggs.reviewCount,
        (typeof data.reviewCount === 'number' ? data.reviewCount : 0) + 1
      );
      const nextVisitorCount = Math.max(
        aggs.visitorCount,
        typeof data.visitorCount === 'number' ? data.visitorCount : 0,
        1
      );
      const safeExistingCover =
        typeof mappedExisting.coverImage === 'string' && mappedExisting.coverImage.length <= 160000
          ? mappedExisting.coverImage
          : '';
      const safeAggCover =
        typeof aggs.coverImage === 'string' && aggs.coverImage.length <= 160000
          ? aggs.coverImage
          : '';
      const nextCover = safeExistingCover || safeAggCover;
      const nextLatestComment = (finalComment || aggs.latestComment || 'Ziyaret notu').slice(
        0,
        STORAGE_LIMITS.COMMENT_MAX
      );

      const nextLikeCount =
        existingReviews.length === 0 && typeof data.likeCount === 'number' && Number.isFinite(data.likeCount)
          ? Math.max(0, Math.floor(data.likeCount))
          : aggs.likeCount;

      const placeUpdatePayload: Record<string, unknown> = {
        avgRating: aggs.avgRating,
        reviewCount: nextReviewCount,
        ratingSum: aggs.ratingSum,
        avgPriceRating: aggs.avgPriceRating,
        priceRatingCount: aggs.priceRatingCount,
        priceRatingSum: aggs.priceRatingSum,
        visitorCount: nextVisitorCount,
        hasReceipt: aggs.hasReceipt,
        likeCount: nextLikeCount,
        latestComment: nextLatestComment,
        coverImage: nextCover,
        visitStatus: 'visited',
        updatedAt: serverTimestamp(),
      };
      applyLegacyPlaceCleanup(placeUpdatePayload, data);

      const isOwner = data.ownerId === userId;
      let resolvedAuthorName = mappedExisting.authorName;
      let resolvedName = mappedExisting.name;
      let resolvedCategory = mappedExisting.category;
      let resolvedMapsUrl = mappedExisting.mapsUrl;
      let resolvedPromoUrl = mappedExisting.promoUrl || '';
      let resolvedExtraInfo = mappedExisting.extraInfo || '';
      let resolvedCuisineType = mappedExisting.cuisineType;
      let resolvedCuisineTypes = mappedExisting.cuisineTypes;
      let resolvedLocationArea = mappedExisting.locationArea;
      let resolvedLat = mappedExisting.lat;
      let resolvedLng = mappedExisting.lng;

      if (isOwner) {
        if (
          typeof data.authorName !== 'string' ||
          data.authorName.length < 1 ||
          data.authorName.length > STORAGE_LIMITS.AUTHOR_NAME_MAX
        ) {
          resolvedAuthorName = resolveSafeAuthorName(
            typeof data.authorName === 'string' ? data.authorName : cleanAuthor
          );
          placeUpdatePayload.authorName = resolvedAuthorName;
        }
        if (!(data.createdAt instanceof Timestamp)) {
          placeUpdatePayload.createdAt = serverTimestamp();
        }
        if (
          typeof data.name !== 'string' ||
          data.name.length < STORAGE_LIMITS.NAME_MIN ||
          data.name.length > STORAGE_LIMITS.NAME_MAX
        ) {
          const fallbackName =
            typeof data.name === 'string' && data.name.trim().length >= STORAGE_LIMITS.NAME_MIN
              ? data.name.trim().slice(0, STORAGE_LIMITS.NAME_MAX)
              : 'Mekan';
          resolvedName = fallbackName;
          placeUpdatePayload.name = fallbackName;
        }
        if (
          typeof data.category !== 'string' ||
          data.category.length < 1 ||
          data.category.length > STORAGE_LIMITS.CATEGORY_MAX
        ) {
          resolvedCategory = normalizeCategory(data.category);
          placeUpdatePayload.category = resolvedCategory;
        }
        if (
          typeof data.mapsUrl !== 'string' ||
          data.mapsUrl.length > STORAGE_LIMITS.MAPS_URL_MAX
        ) {
          resolvedMapsUrl = (typeof data.mapsUrl === 'string' ? data.mapsUrl : '')
            .trim()
            .slice(0, STORAGE_LIMITS.MAPS_URL_MAX);
          placeUpdatePayload.mapsUrl = resolvedMapsUrl;
        }
        if (
          'promoUrl' in data &&
          (typeof data.promoUrl !== 'string' || data.promoUrl.length > STORAGE_LIMITS.PROMO_URL_MAX)
        ) {
          resolvedPromoUrl = (typeof data.promoUrl === 'string' ? data.promoUrl : '')
            .trim()
            .slice(0, STORAGE_LIMITS.PROMO_URL_MAX);
          placeUpdatePayload.promoUrl = resolvedPromoUrl;
        }
        if (
          'extraInfo' in data &&
          (typeof data.extraInfo !== 'string' ||
            data.extraInfo.length > STORAGE_LIMITS.EXTRA_INFO_MAX)
        ) {
          resolvedExtraInfo = (typeof data.extraInfo === 'string' ? data.extraInfo : '')
            .trim()
            .slice(0, STORAGE_LIMITS.EXTRA_INFO_MAX);
          placeUpdatePayload.extraInfo = resolvedExtraInfo;
        }
        if (
          'cuisineType' in data &&
          (typeof data.cuisineType !== 'string' ||
            data.cuisineType.length > STORAGE_LIMITS.CUISINE_SUMMARY_MAX)
        ) {
          resolvedCuisineType = mappedExisting.cuisineType;
          placeUpdatePayload.cuisineType = resolvedCuisineType;
        }
        if (
          'cuisineTypes' in data &&
          (!Array.isArray(data.cuisineTypes) ||
            data.cuisineTypes.length > STORAGE_LIMITS.MAX_CUISINE_TYPES ||
            data.cuisineTypes.some(
              (t) =>
                typeof t !== 'string' || t.length < 1 || t.length > STORAGE_LIMITS.CUISINE_TYPE_MAX
            ))
        ) {
          resolvedCuisineTypes = mappedExisting.cuisineTypes;
          placeUpdatePayload.cuisineTypes = resolvedCuisineTypes;
        }
        if (
          'locationArea' in data &&
          (typeof data.locationArea !== 'string' ||
            data.locationArea.length > STORAGE_LIMITS.LOCATION_AREA_MAX)
        ) {
          resolvedLocationArea = mappedExisting.locationArea;
          placeUpdatePayload.locationArea = resolvedLocationArea;
        }
        if (
          'lat' in data &&
          data.lat !== null &&
          !(
            typeof data.lat === 'number' &&
            Number.isFinite(data.lat) &&
            data.lat >= -90 &&
            data.lat <= 90
          )
        ) {
          resolvedLat = null;
          placeUpdatePayload.lat = null;
        }
        if (
          'lng' in data &&
          data.lng !== null &&
          !(
            typeof data.lng === 'number' &&
            Number.isFinite(data.lng) &&
            data.lng >= -180 &&
            data.lng <= 180
          )
        ) {
          resolvedLng = null;
          placeUpdatePayload.lng = null;
        }
      }

      batch.update(placeRef, placeUpdatePayload);
      batch.set(doc(db, reviewPath), reviewPayload);

      const hasOwnWish = wishSnap.exists() && wishSnap.data().ownerId === userId;
      if (hasOwnWish) {
        batch.delete(wishRef);
      }

      activePath = placePath;
      await batch.commit();

      promotedFromWishlist = hasOwnWish;
      reviewsAfter = combinedReviews;
      updatedPlace = {
        ...mappedExisting,
        authorName: resolvedAuthorName,
        name: resolvedName,
        category: resolvedCategory,
        mapsUrl: resolvedMapsUrl,
        promoUrl: resolvedPromoUrl,
        extraInfo: resolvedExtraInfo,
        cuisineType: resolvedCuisineType,
        cuisineTypes: resolvedCuisineTypes,
        locationArea: resolvedLocationArea,
        lat: resolvedLat,
        lng: resolvedLng,
        avgRating: aggs.avgRating,
        reviewCount: nextReviewCount,
        ratingSum: aggs.ratingSum,
        avgPriceRating: aggs.avgPriceRating,
        priceRatingCount: aggs.priceRatingCount,
        priceRatingSum: aggs.priceRatingSum,
        visitorCount: nextVisitorCount,
        hasReceipt: aggs.hasReceipt,
        likeCount: nextLikeCount,
        latestComment: nextLatestComment,
        coverImage: nextCover,
        visitStatus: 'visited' as const,
        updatedAt: now,
      };
    } else {
      if (!wishSnap.exists()) {
        throw new Error('Mekan bulunamadı.');
      }

      const wishData = wishSnap.data();
      const { cuisineTypes, cuisineType } = normalizeCuisineTags(
        wishData.cuisineTypes,
        wishData.cuisineType
      );
      const wishName =
        typeof wishData.name === 'string' && wishData.name.trim().length >= STORAGE_LIMITS.NAME_MIN
          ? wishData.name.trim().slice(0, STORAGE_LIMITS.NAME_MAX)
          : 'Mekan';
      const existingCover =
        typeof wishData.coverImage === 'string' && wishData.coverImage.length <= 160000
          ? wishData.coverImage
          : '';
      const nextCover = existingCover || cleanPhotos[0] || '';
      const placeAuthor = resolveSafeAuthorName(
        typeof wishData.authorName === 'string' ? wishData.authorName : cleanAuthor
      );
      const placeCategory = normalizeCategory(wishData.category);
      const placeArea =
        typeof wishData.locationArea === 'string'
          ? wishData.locationArea.trim().slice(0, STORAGE_LIMITS.LOCATION_AREA_MAX)
          : '';
      const placeLat = normalizeCoord(wishData.lat, -90, 90);
      const placeLng = normalizeCoord(wishData.lng, -180, 180);
      const placeMapsUrl =
        typeof wishData.mapsUrl === 'string'
          ? wishData.mapsUrl.trim().slice(0, STORAGE_LIMITS.MAPS_URL_MAX)
          : '';
      const placePromoUrl =
        typeof wishData.promoUrl === 'string'
          ? wishData.promoUrl.trim().slice(0, STORAGE_LIMITS.PROMO_URL_MAX)
          : '';
      const placeExtraInfo =
        typeof wishData.extraInfo === 'string'
          ? wishData.extraInfo.trim().slice(0, STORAGE_LIMITS.EXTRA_INFO_MAX)
          : '';
      const aggs = computeReviewAggregates([newReview], nextCover);

      batch.set(placeRef, {
        ownerId: userId,
        authorName: placeAuthor,
        visibility: 'shared',
        name: wishName,
        category: placeCategory,
        visitStatus: 'visited',
        cuisineType,
        cuisineTypes,
        locationArea: placeArea,
        lat: placeLat,
        lng: placeLng,
        mapsUrl: placeMapsUrl,
        promoUrl: placePromoUrl,
        extraInfo: placeExtraInfo,
        coverImage: nextCover,
        latestComment: finalComment,
        avgRating: aggs.avgRating,
        reviewCount: aggs.reviewCount,
        ratingSum: aggs.ratingSum,
        avgPriceRating: aggs.avgPriceRating,
        priceRatingCount: aggs.priceRatingCount,
        priceRatingSum: aggs.priceRatingSum,
        visitorCount: 1,
        hiddenByCount: 0,
        hasReceipt: aggs.hasReceipt,
        likeCount: 0,
        favoriteCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, reviewPath), reviewPayload);

      if (wishData.ownerId === userId) {
        batch.delete(wishRef);
      }

      activePath = placePath;
      await batch.commit();

      promotedFromWishlist = true;
      reviewsAfter = [newReview];
      updatedPlace = {
        id: input.placeId,
        ownerId: userId,
        authorName: placeAuthor,
        name: wishName,
        category: placeCategory,
        visitStatus: 'visited' as const,
        cuisineType,
        cuisineTypes,
        locationArea: placeArea,
        lat: placeLat,
        lng: placeLng,
        mapsUrl: placeMapsUrl,
        promoUrl: placePromoUrl,
        extraInfo: placeExtraInfo,
        coverImage: nextCover,
        latestComment: finalComment,
        avgRating: aggs.avgRating,
        reviewCount: aggs.reviewCount,
        ratingSum: aggs.ratingSum,
        avgPriceRating: aggs.avgPriceRating,
        priceRatingCount: aggs.priceRatingCount,
        priceRatingSum: aggs.priceRatingSum,
        visitorCount: 1,
        hiddenByCount: 0,
        hasReceipt: aggs.hasReceipt,
        likeCount: 0,
        favoriteCount: 0,
        createdAt: toMillis(wishData.createdAt),
        updatedAt: now,
      };
    }

    const nextReviews = reviewsAfter.sort((a, b) => b.createdAt - a.createdAt);
    const nextSig = placeSignature(updatedPlace);
    reviewsCache.set(input.placeId, {
      signature: nextSig,
      fetchedAt: now,
      items: nextReviews,
    });
    updateUserReviewLookupEntry(
      userId,
      input.placeId,
      reviewMembershipSignature(updatedPlace),
      true
    );

    if (promotedFromWishlist) {
      const wishList = wishlistStates.get(userId)?.items || hydrateWishlistFromStorage(userId);
      if (wishList) {
        persistWishlistPlaces(
          userId,
          wishList.filter((p) => p.id !== input.placeId),
          now
        );
        notifyWishlist(userId);
      }
    }

    const shared = sharedPlacesState.items || hydrateSharedPlacesFromStorage() || [];
    const withoutTarget = shared.filter((p) => p.id !== input.placeId);
    const nextShared = [updatedPlace, ...withoutTarget].sort((a, b) => b.updatedAt - a.updatedAt);
    persistSharedPlaces(nextShared, now);

    notifySharedPlaces();
    notifyPlaceReviews(input.placeId);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, activePath);
  }
}

export interface UpdateReviewInput {
  placeId: string;
  reviewId: string;
  rating: 1 | 2 | 3 | 4 | 5;
  priceRating?: 1 | 2 | 3 | 4 | 5;
  comment: string;
  photos: string[];
  receiptImage?: string;
  receiptNote?: string;
}

export async function updateReviewInPlace(input: UpdateReviewInput): Promise<void> {
  assertValidId(input.placeId, 'mekân');
  assertValidId(input.reviewId, 'yorum');
  const placePath = `places/${input.placeId}`;
  const reviewsPath = `${placePath}/reviews`;
  const reviewPath = `${reviewsPath}/${input.reviewId}`;

  const cleanComment = input.comment.trim().slice(0, STORAGE_LIMITS.COMMENT_MAX);
  const cleanPriceRating = normalizePriceRating(input.priceRating);
  const cleanPhotos = input.photos
    .filter((p) => typeof p === 'string' && p.length <= 160000)
    .slice(0, STORAGE_LIMITS.MAX_PHOTOS);
  const cleanReceiptImage =
    typeof input.receiptImage === 'string' && input.receiptImage.length <= 160000
      ? input.receiptImage
      : '';
  const cleanReceiptNote = (input.receiptNote || '')
    .trim()
    .slice(0, STORAGE_LIMITS.RECEIPT_NOTE_MAX);

  try {
    const [currentReviews, placeSnap, reviewSnap] = await Promise.all([
      fetchPlaceReviewsOnce(input.placeId, undefined, true),
      getDoc(doc(db, placePath)),
      getDoc(doc(db, reviewPath)),
    ]);

    const now = Date.now();
    const allReviews = currentReviews
      .map((mapped) => {
        if (mapped.id === input.reviewId) {
          const updated: ReviewItem = {
            ...mapped,
            rating: input.rating,
            comment: cleanComment,
            photos: cleanPhotos,
            updatedAt: now,
          };
          if (cleanPriceRating) {
            updated.priceRating = cleanPriceRating;
          } else {
            delete updated.priceRating;
          }
          if (cleanReceiptImage) {
            updated.receiptImage = cleanReceiptImage;
          } else {
            delete updated.receiptImage;
          }
          if (cleanReceiptNote) {
            updated.receiptNote = cleanReceiptNote;
          } else {
            delete updated.receiptNote;
          }
          return updated;
        }
        return mapped;
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    const aggs = computeReviewAggregates(allReviews);

    const reviewUpdatePayload: Record<string, unknown> = {
      rating: input.rating,
      ...(cleanPriceRating ? { priceRating: cleanPriceRating } : {}),
      comment: cleanComment,
      photos: cleanPhotos,
      receiptImage: cleanReceiptImage,
      receiptNote: cleanReceiptNote,
      updatedAt: serverTimestamp(),
    };
    applyLegacyReviewCleanup(reviewUpdatePayload, reviewSnap.exists() ? reviewSnap.data() : undefined);

    const placeUpdatePayload: Record<string, unknown> = {
      avgRating: aggs.avgRating,
      reviewCount: aggs.reviewCount,
      ratingSum: aggs.ratingSum,
      avgPriceRating: aggs.avgPriceRating,
      priceRatingCount: aggs.priceRatingCount,
      priceRatingSum: aggs.priceRatingSum,
      visitorCount: aggs.visitorCount,
      hasReceipt: aggs.hasReceipt,
      likeCount: aggs.likeCount,
      latestComment: aggs.latestComment,
      coverImage: aggs.coverImage,
      updatedAt: serverTimestamp(),
    };
    applyLegacyPlaceCleanup(placeUpdatePayload, placeSnap.exists() ? placeSnap.data() : undefined);

    const batch = writeBatch(db);
    batch.update(doc(db, reviewPath), reviewUpdatePayload);
    if (placeSnap.exists()) {
      batch.update(doc(db, placePath), placeUpdatePayload);
    }
    await batch.commit();

    const nextSig = `${aggs.reviewCount}:${now}`;
    reviewsCache.set(input.placeId, {
      signature: nextSig,
      fetchedAt: now,
      items: allReviews,
    });
    patchPlaceInLocalStores(input.placeId, {
      avgRating: aggs.avgRating,
      reviewCount: aggs.reviewCount,
      ratingSum: aggs.ratingSum,
      avgPriceRating: aggs.avgPriceRating,
      priceRatingCount: aggs.priceRatingCount,
      priceRatingSum: aggs.priceRatingSum,
      visitorCount: aggs.visitorCount,
      hasReceipt: aggs.hasReceipt,
      likeCount: aggs.likeCount,
      latestComment: aggs.latestComment,
      coverImage: aggs.coverImage,
    });
    const uid = auth.currentUser?.uid;
    if (uid) {
      updateUserReviewLookupEntry(
        uid,
        input.placeId,
        `rc:${aggs.reviewCount}`,
        allReviews.some((r) => r.ownerId === uid)
      );
    }
    notifyPlaceReviews(input.placeId);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, reviewPath);
  }
}

export async function deleteReviewFromPlace(
  placeId: string,
  reviewId: string
): Promise<void> {
  assertValidId(placeId, 'mekân');
  assertValidId(reviewId, 'yorum');
  const placePath = `places/${placeId}`;
  const reviewsPath = `${placePath}/reviews`;
  const reviewPath = `${reviewsPath}/${reviewId}`;

  try {
    const sharedPlace = getKnownSharedPlace(placeId);
    const [currentReviews, placeSnap] = await Promise.all([
      fetchPlaceReviewsOnce(placeId, undefined, true),
      getDoc(doc(db, placePath)),
    ]);

    const remaining = currentReviews
      .filter((r) => r.id !== reviewId)
      .sort((a, b) => b.createdAt - a.createdAt);

    const aggs = computeReviewAggregates(remaining);

    const nextVisitStatus: VisitStatus = remaining.length > 0 ? 'visited' : 'wishlist';
    const fallbackCover =
      typeof sharedPlace?.coverImage === 'string' && sharedPlace.coverImage.length <= 160000
        ? sharedPlace.coverImage
        : '';

    const placeUpdatePayload: Record<string, unknown> = {
      avgRating: aggs.avgRating,
      reviewCount: aggs.reviewCount,
      ratingSum: aggs.ratingSum,
      avgPriceRating: aggs.avgPriceRating,
      priceRatingCount: aggs.priceRatingCount,
      priceRatingSum: aggs.priceRatingSum,
      visitorCount: aggs.visitorCount,
      hasReceipt: aggs.hasReceipt,
      likeCount: aggs.likeCount,
      latestComment: aggs.latestComment,
      coverImage: aggs.coverImage || fallbackCover,
      visitStatus: nextVisitStatus,
      updatedAt: serverTimestamp(),
    };
    applyLegacyPlaceCleanup(placeUpdatePayload, placeSnap.exists() ? placeSnap.data() : undefined);

    const batch = writeBatch(db);
    batch.delete(doc(db, reviewPath));
    if (placeSnap.exists()) {
      batch.update(doc(db, placePath), placeUpdatePayload);
    }
    await batch.commit();

    const now = Date.now();
    const nextSig = `${aggs.reviewCount}:${now}`;
    reviewsCache.set(placeId, {
      signature: nextSig,
      fetchedAt: now,
      items: remaining,
    });
    patchPlaceInLocalStores(placeId, {
      avgRating: aggs.avgRating,
      reviewCount: aggs.reviewCount,
      ratingSum: aggs.ratingSum,
      avgPriceRating: aggs.avgPriceRating,
      priceRatingCount: aggs.priceRatingCount,
      priceRatingSum: aggs.priceRatingSum,
      visitorCount: aggs.visitorCount,
      hasReceipt: aggs.hasReceipt,
      likeCount: aggs.likeCount,
      latestComment: aggs.latestComment,
      coverImage: aggs.coverImage || fallbackCover,
      visitStatus: nextVisitStatus,
    });
    const uid = auth.currentUser?.uid;
    if (uid) {
      updateUserReviewLookupEntry(
        uid,
        placeId,
        `rc:${aggs.reviewCount}`,
        remaining.some((r) => r.ownerId === uid)
      );
    }
    notifyPlaceReviews(placeId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, reviewPath);
  }
}

export async function markVisitedPlaceAsWishlist(
  userId: string,
  authorName: string,
  sourcePlace: PlaceItem
): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(sourcePlace.id)) {
    throw new Error('Geçersiz mekan kimliği.');
  }

  const placePath = `places/${sourcePlace.id}`;
  const wishPath = `users/${userId}/wishlist/${sourcePlace.id}`;
  const cleanAuthor = resolveSafeAuthorName(authorName);
  const rawName = (sourcePlace.name || '').trim();
  const cleanName = (rawName.length >= STORAGE_LIMITS.NAME_MIN ? rawName : 'Mekan').slice(
    0,
    STORAGE_LIMITS.NAME_MAX
  );
  const cleanCategory = normalizeCategory(sourcePlace.category);
  const { cuisineTypes, cuisineType } = normalizeCuisineTags(
    sourcePlace.cuisineTypes,
    sourcePlace.cuisineType
  );
  const cleanLocationArea = (sourcePlace.locationArea || '')
    .trim()
    .slice(0, STORAGE_LIMITS.LOCATION_AREA_MAX);
  const cleanLat = normalizeCoord(sourcePlace.lat, -90, 90);
  const cleanLng = normalizeCoord(sourcePlace.lng, -180, 180);
  const cleanMapsUrl = (sourcePlace.mapsUrl || '').trim().slice(0, STORAGE_LIMITS.MAPS_URL_MAX);
  const cleanPromoUrl = (sourcePlace.promoUrl || '').trim().slice(0, STORAGE_LIMITS.PROMO_URL_MAX);
  const cleanExtraInfo = (sourcePlace.extraInfo || '').trim().slice(0, STORAGE_LIMITS.EXTRA_INFO_MAX);
  const cleanCover =
    typeof sourcePlace.coverImage === 'string' && sourcePlace.coverImage.length <= 160000
      ? sourcePlace.coverImage
      : '';
  const now = Date.now();

  try {
    // If the user previously favorited this place while visited, clear favorite before reverting
    await togglePlaceFavorite(userId, sourcePlace, false).catch(() => {});

    const [currentReviews, placeSnap, wishSnap] = await Promise.all([
      fetchPlaceReviewsOnce(sourcePlace.id, undefined, true).catch(() => [] as ReviewItem[]),
      getDoc(doc(db, placePath)),
      getDoc(doc(db, wishPath)),
    ]);

    const myReviews = currentReviews.filter((r) => r.ownerId === userId);
    const remaining = currentReviews
      .filter((r) => r.ownerId !== userId)
      .sort((a, b) => b.createdAt - a.createdAt);
    const aggs = computeReviewAggregates(remaining, cleanCover);
    const nextVisitStatus: VisitStatus = remaining.length > 0 ? 'visited' : 'wishlist';

    const batch = writeBatch(db);
    for (const r of myReviews) {
      batch.delete(doc(db, `${placePath}/reviews/${r.id}`));
    }

    if (wishSnap.exists()) {
      const wishUpdate: Record<string, unknown> = {
        name: cleanName,
        category: cleanCategory,
        cuisineType,
        cuisineTypes,
        locationArea: cleanLocationArea,
        lat: cleanLat,
        lng: cleanLng,
        mapsUrl: cleanMapsUrl,
        promoUrl: cleanPromoUrl,
        extraInfo: cleanExtraInfo,
        coverImage: cleanCover,
        updatedAt: serverTimestamp(),
      };
      applyLegacyPlaceCleanup(wishUpdate, wishSnap.data());
      batch.update(doc(db, wishPath), wishUpdate);
    } else {
      batch.set(doc(db, wishPath), {
        ownerId: userId,
        authorName: cleanAuthor,
        visibility: 'private',
        name: cleanName,
        category: cleanCategory,
        visitStatus: 'wishlist',
        cuisineType,
        cuisineTypes,
        locationArea: cleanLocationArea,
        lat: cleanLat,
        lng: cleanLng,
        mapsUrl: cleanMapsUrl,
        promoUrl: cleanPromoUrl,
        extraInfo: cleanExtraInfo,
        coverImage: cleanCover,
        latestComment: '',
        avgRating: 0,
        reviewCount: 0,
        ratingSum: 0,
        avgPriceRating: 0,
        priceRatingCount: 0,
        priceRatingSum: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (placeSnap.exists()) {
      const placeUpdate: Record<string, unknown> = {
        avgRating: aggs.avgRating,
        reviewCount: aggs.reviewCount,
        ratingSum: aggs.ratingSum,
        avgPriceRating: aggs.avgPriceRating,
        priceRatingCount: aggs.priceRatingCount,
        priceRatingSum: aggs.priceRatingSum,
        visitorCount: aggs.visitorCount,
        hasReceipt: aggs.hasReceipt,
        likeCount: aggs.likeCount,
        latestComment: aggs.latestComment,
        coverImage: aggs.coverImage || cleanCover,
        visitStatus: nextVisitStatus,
        updatedAt: serverTimestamp(),
      };
      applyLegacyPlaceCleanup(placeUpdate, placeSnap.data());
      batch.update(doc(db, placePath), placeUpdate);
    }

    await batch.commit();

    const nextSig = `${aggs.reviewCount}:${now}`;
    reviewsCache.set(sourcePlace.id, {
      signature: nextSig,
      fetchedAt: now,
      items: remaining,
    });
    updateUserReviewLookupEntry(userId, sourcePlace.id, `rc:${aggs.reviewCount}`, false);

    if (placeSnap.exists()) {
      patchPlaceInLocalStores(sourcePlace.id, {
        avgRating: aggs.avgRating,
        reviewCount: aggs.reviewCount,
        ratingSum: aggs.ratingSum,
        avgPriceRating: aggs.avgPriceRating,
        priceRatingCount: aggs.priceRatingCount,
        priceRatingSum: aggs.priceRatingSum,
        visitorCount: aggs.visitorCount,
        hasReceipt: aggs.hasReceipt,
        likeCount: aggs.likeCount,
        latestComment: aggs.latestComment,
        coverImage: aggs.coverImage || cleanCover,
        visitStatus: nextVisitStatus,
      });
    }

    const newWishPlace: PlaceItem = {
      id: sourcePlace.id,
      ownerId: userId,
      authorName: cleanAuthor,
      name: cleanName,
      category: cleanCategory,
      visitStatus: 'wishlist',
      cuisineType,
      cuisineTypes,
      locationArea: cleanLocationArea,
      lat: cleanLat,
      lng: cleanLng,
      mapsUrl: cleanMapsUrl,
      promoUrl: cleanPromoUrl,
      extraInfo: cleanExtraInfo,
      coverImage: cleanCover,
      latestComment: '',
      avgRating: 0,
      reviewCount: 0,
      ratingSum: 0,
      avgPriceRating: 0,
      priceRatingCount: 0,
      priceRatingSum: 0,
      createdAt: sourcePlace.createdAt || now,
      updatedAt: now,
    };

    const prevWish = wishlistStates.get(userId)?.items || hydrateWishlistFromStorage(userId) || [];
    const filteredWish = prevWish.filter((p) => p.id !== sourcePlace.id);
    persistWishlistPlaces(userId, [newWishPlace, ...filteredWish], now);
    notifyWishlist(userId);
    notifyPlaceReviews(sourcePlace.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, placePath);
  }
}

export async function removeFromUserWishlist(
  userId: string,
  placeId: string
): Promise<void> {
  assertValidId(placeId, 'mekân');
  const now = Date.now();
  const wishPath = `users/${userId}/wishlist/${placeId}`;
  try {
    const wishRef = doc(db, wishPath);
    const wishSnap = await getDoc(wishRef);
    if (wishSnap.exists()) {
      await deleteDoc(wishRef);
    }

    const list = wishlistStates.get(userId)?.items || hydrateWishlistFromStorage(userId);
    if (list) {
      persistWishlistPlaces(
        userId,
        list.filter((p) => p.id !== placeId),
        now
      );
      notifyWishlist(userId);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, wishPath);
  }
}

export async function deletePlace(
  userId: string,
  placeId: string,
  _isWishlist?: boolean
): Promise<void> {
  assertValidId(placeId, 'mekân');
  const now = Date.now();
  const wishPath = `users/${userId}/wishlist/${placeId}`;
  const placePath = `places/${placeId}`;
  const reviewsPath = `${placePath}/reviews`;
  let activePath = placePath;

  try {
    const wishRef = doc(db, wishPath);
    const placeRef = doc(db, placePath);

    activePath = wishPath;
    const wishSnap = await getDoc(wishRef);

    activePath = placePath;
    const placeSnap = await getDoc(placeRef);

    const canDeleteShared = placeSnap.exists() && placeSnap.data().ownerId === userId;
    const canDeleteWish = wishSnap.exists() && wishSnap.data().ownerId === userId;

    const batch = writeBatch(db);
    let deleteCount = 0;

    if (canDeleteWish) {
      batch.delete(wishRef);
      deleteCount += 1;
    }

    if (canDeleteShared) {
      const reviewsSnap = await getDocs(
        query(
          collection(db, reviewsPath),
          where('visibility', '==', 'shared'),
          limit(REVIEWS_QUERY_LIMIT)
        )
      );
      reviewsSnap.docs.forEach((d) => {
        if (d.data().ownerId === userId) {
          batch.delete(d.ref);
        }
      });
      batch.delete(placeRef);
      deleteCount += 1;
    }

    if (deleteCount > 0) {
      activePath = canDeleteShared ? placePath : wishPath;
      await batch.commit();
    }

    const list = wishlistStates.get(userId)?.items || hydrateWishlistFromStorage(userId);
    if (list) {
      const filteredWish = list.filter((p) => p.id !== placeId);
      if (filteredWish.length !== list.length) {
        persistWishlistPlaces(userId, filteredWish, now);
        notifyWishlist(userId);
      }
    }

    if (canDeleteShared) {
      const shared = sharedPlacesState.items || hydrateSharedPlacesFromStorage();
      if (shared) {
        persistSharedPlaces(
          shared.filter((p) => p.id !== placeId),
          now
        );
        notifySharedPlaces();
      }
      reviewsCache.delete(placeId);
      removeUserReviewLookupEntry(userId, placeId);
    }

    const hiddenIds = hiddenIdsStates.get(userId)?.items || hydrateHiddenIdsFromStorage(userId);
    if (hiddenIds && hiddenIds.includes(placeId)) {
      const nextHidden = hiddenIds.filter((id) => id !== placeId);
      persistHiddenIds(userId, nextHidden, now);
      notifyHiddenIds(userId);
      void updateDoc(doc(db, `users/${userId}/preferences/wishlist`), {
        hiddenPlaceIds: nextHidden,
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Best-effort cleanup of stale hidden ID
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, activePath);
  }
}

async function fetchHiddenWishlistIdsOnce(userId: string, force = false): Promise<string[]> {
  if (!force) {
    const cached = hydrateHiddenIdsFromStorage(userId);
    if (cached) return cached;
  }

  const pending = hiddenIdsInFlight.get(userId);
  if (pending) return pending;

  const prefPath = `users/${userId}/preferences/wishlist`;
  const req = (async () => {
    try {
      const snap = await getDoc(doc(db, prefPath));
      if (!snap.exists()) {
        persistHiddenIds(userId, [], Date.now());
        return [];
      }
      const data = snap.data();
      const ids = Array.isArray(data.hiddenPlaceIds)
        ? data.hiddenPlaceIds.filter(
            (x): x is string => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x)
          )
        : [];
      persistHiddenIds(userId, ids, Date.now());
      return ids;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, prefPath);
    } finally {
      hiddenIdsInFlight.delete(userId);
    }
  })();

  hiddenIdsInFlight.set(userId, req);
  return req;
}

export function subscribeFirestoreHiddenWishlistIds(
  userId: string,
  onData: (ids: string[]) => void,
  onError?: (error: Error) => void
): () => void {
  let active = true;
  let set = hiddenIdsListeners.get(userId);
  if (!set) {
    set = new Set();
    hiddenIdsListeners.set(userId, set);
  }
  set.add(onData);

  const cached = hydrateHiddenIdsFromStorage(userId);
  if (cached) {
    onData(cached);
  } else {
    void fetchHiddenWishlistIdsOnce(userId)
      .then((ids) => {
        if (active) {
          onData(ids);
        }
      })
      .catch((err) => {
        if (active) {
          onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      });
  }

  return () => {
    active = false;
    hiddenIdsListeners.get(userId)?.delete(onData);
  };
}

export async function toggleFirestoreWishlistPlaceHidden(
  userId: string,
  placeId: string,
  hide: boolean
): Promise<string[]> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(placeId)) {
    throw new Error('Geçersiz mekan kimliği.');
  }
  const prefPath = `users/${userId}/preferences/wishlist`;
  const prefRef = doc(db, prefPath);

  try {
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(prefRef);
      const existingIds =
        snap.exists() && Array.isArray(snap.data().hiddenPlaceIds)
          ? (snap.data().hiddenPlaceIds as unknown[]).filter(
              (id): id is string =>
                typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
            )
          : [];

      const wasHidden = existingIds.includes(placeId);
      const computed = hide
        ? Array.from(new Set([...existingIds, placeId])).slice(0, 500)
        : existingIds.filter((id) => id !== placeId);

      if (!snap.exists()) {
        tx.set(prefRef, {
          ownerId: userId,
          hiddenPlaceIds: computed,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(prefRef, {
          hiddenPlaceIds: computed,
          updatedAt: serverTimestamp(),
        });
      }

      return { computed, changed: wasHidden !== hide };
    });

    if (result.changed) {
      const sharedRef = doc(db, `places/${placeId}`);
      const sharedSnap = await getDoc(sharedRef);
      if (sharedSnap.exists()) {
        const prevCount =
          typeof sharedSnap.data().hiddenByCount === 'number'
            ? sharedSnap.data().hiddenByCount
            : 0;
        const nextCount = Math.max(0, prevCount + (hide ? 1 : -1));
        const hiddenUpdate: Record<string, unknown> = {
          hiddenByCount: nextCount,
          updatedAt: serverTimestamp(),
        };
        applyLegacyPlaceCleanup(hiddenUpdate, sharedSnap.data());
        await updateDoc(sharedRef, hiddenUpdate);
        patchPlaceInLocalStores(placeId, { hiddenByCount: nextCount });
      }
    }

    persistHiddenIds(userId, result.computed, Date.now());
    notifyHiddenIds(userId);
    return result.computed;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, prefPath);
  }
}

class ReviewLikeValidationError extends Error {}

function sanitizeLikedKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry === 'string' && VALID_LIKED_KEY_REGEX.test(entry) && !seen.has(entry)) {
      seen.add(entry);
      deduped.push(entry);
      if (deduped.length >= 500) break;
    }
  }
  return deduped;
}

async function fetchUserLikedReviewKeysOnce(
  userId: string,
  force = false
): Promise<string[]> {
  assertValidId(userId, 'kullanıcı');
  if (!force) {
    const cached = hydrateLikedKeysFromStorage(userId);
    if (cached) return cached;
  }

  const pending = likedKeysInFlight.get(userId);
  if (pending) return pending;

  const prefPath = `users/${userId}/preferences/likes`;
  const req = (async () => {
    try {
      const snap = await getDoc(doc(db, prefPath));
      if (!snap.exists()) {
        persistLikedKeys(userId, [], Date.now());
        return [];
      }
      const keys = sanitizeLikedKeys(snap.data().likedReviewKeys);
      persistLikedKeys(userId, keys, Date.now());
      return keys;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, prefPath);
    } finally {
      likedKeysInFlight.delete(userId);
    }
  })();

  likedKeysInFlight.set(userId, req);
  return req;
}

export function subscribeUserLikedReviewKeys(
  userId: string,
  onData: (keys: string[]) => void,
  onError?: (error: Error) => void
): () => void {
  let active = true;
  let set = likedKeysListeners.get(userId);
  if (!set) {
    set = new Set();
    likedKeysListeners.set(userId, set);
  }
  set.add(onData);

  const cached = hydrateLikedKeysFromStorage(userId);
  if (cached) {
    onData(cached);
  } else {
    void fetchUserLikedReviewKeysOnce(userId)
      .then((keys) => {
        if (active) {
          onData(keys);
        }
      })
      .catch((err) => {
        if (active) {
          onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      });
  }

  return () => {
    active = false;
    likedKeysListeners.get(userId)?.delete(onData);
  };
}

export interface ToggleReviewLikeResult {
  liked: boolean;
  likeCount: number;
  reviewId: string;
  reviewLikeCount: number;
  likedKeys: string[];
}

export async function toggleReviewLike(
  userId: string,
  placeId: string,
  reviewId: string,
  desiredLike?: boolean
): Promise<ToggleReviewLikeResult> {
  assertValidId(userId, 'kullanıcı');
  assertValidId(placeId, 'mekân');
  assertValidId(reviewId, 'yorum');

  const placePath = `places/${placeId}`;
  const reviewPath = `${placePath}/reviews/${reviewId}`;
  const likePath = `${reviewPath}/likes/${userId}`;
  const prefPath = `users/${userId}/preferences/likes`;

  const placeRef = doc(db, placePath);
  const reviewRef = doc(db, reviewPath);
  const likeRef = doc(db, likePath);
  const prefRef = doc(db, prefPath);

  let activePath = reviewPath;

  try {
    activePath = reviewPath;
    const [placeSnap, reviewSnap, likeSnap, prefSnap] = await Promise.all([
      getDoc(placeRef),
      getDoc(reviewRef),
      getDoc(likeRef),
      getDoc(prefRef),
    ]);

    if (!placeSnap.exists() || placeSnap.data().visibility !== 'shared') {
      throw new ReviewLikeValidationError('Mekân bulunamadı.');
    }
    if (!reviewSnap.exists() || reviewSnap.data().visibility !== 'shared') {
      throw new ReviewLikeValidationError('Beğenilecek yorum bulunamadı.');
    }

    const placeData = placeSnap.data();
    const reviewData = reviewSnap.data();

    if (reviewData.ownerId === userId) {
      throw new ReviewLikeValidationError('Kendi yorumunuzu beğenemezsiniz.');
    }

    const currentlyLiked = likeSnap.exists();
    const shouldLike = desiredLike ?? !currentlyLiked;

    const prevReviewLikes =
      typeof reviewData.likeCount === 'number' && Number.isFinite(reviewData.likeCount)
        ? Math.max(0, Math.floor(reviewData.likeCount))
        : 0;
    const prevPlaceLikes =
      typeof placeData.likeCount === 'number' && Number.isFinite(placeData.likeCount)
        ? Math.max(0, Math.floor(placeData.likeCount))
        : 0;

    const existingKeys = prefSnap.exists() ? sanitizeLikedKeys(prefSnap.data().likedReviewKeys) : [];
    const targetKey = `${placeId}:${reviewId}`;

    // Idempotent check if server state already matches desiredLike
    if (shouldLike === currentlyLiked) {
      const nextKeys = shouldLike
        ? Array.from(new Set([targetKey, ...existingKeys])).slice(0, 500)
        : existingKeys.filter((k) => k !== targetKey);
      const keysDiffer =
        nextKeys.length !== existingKeys.length ||
        nextKeys.some((k, idx) => k !== existingKeys[idx]);

      if (keysDiffer) {
        activePath = prefPath;
        if (prefSnap.exists()) {
          await updateDoc(prefRef, {
            likedReviewKeys: nextKeys,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(prefRef, {
            ownerId: userId,
            likedReviewKeys: nextKeys,
            updatedAt: serverTimestamp(),
          });
        }
      }

      persistLikedKeys(userId, nextKeys, Date.now());
      notifyLikedKeys(userId);
      return {
        liked: shouldLike,
        likeCount: prevPlaceLikes,
        reviewId,
        reviewLikeCount: prevReviewLikes,
        likedKeys: nextKeys,
      };
    }

    if (!shouldLike && (prevReviewLikes < 1 || prevPlaceLikes < 1)) {
      throw new ReviewLikeValidationError('Beğeni sayısı senkronize ediliyor, lütfen sayfayı yenileyin.');
    }

    const nextReviewLikes = shouldLike ? prevReviewLikes + 1 : prevReviewLikes - 1;
    const nextPlaceLikes = shouldLike ? prevPlaceLikes + 1 : prevPlaceLikes - 1;
    const nextKeys = shouldLike
      ? Array.from(new Set([targetKey, ...existingKeys])).slice(0, 500)
      : existingKeys.filter((k) => k !== targetKey);

    const batch = writeBatch(db);

    if (shouldLike) {
      batch.set(likeRef, {
        ownerId: userId,
        placeId,
        reviewId,
        createdAt: serverTimestamp(),
      });
    } else {
      batch.delete(likeRef);
    }

    const reviewUpdate: Record<string, unknown> = {
      likeCount: nextReviewLikes,
    };
    applyLegacyReviewCleanup(reviewUpdate, reviewData);
    batch.update(reviewRef, reviewUpdate);

    const placeUpdate: Record<string, unknown> = {
      likeCount: nextPlaceLikes,
    };
    applyLegacyPlaceCleanup(placeUpdate, placeData);
    batch.update(placeRef, placeUpdate);

    if (prefSnap.exists()) {
      batch.update(prefRef, {
        likedReviewKeys: nextKeys,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(prefRef, {
        ownerId: userId,
        likedReviewKeys: nextKeys,
        updatedAt: serverTimestamp(),
      });
    }

    activePath = likePath;
    await batch.commit();

    const now = Date.now();
    const cachedReviewEntry = reviewsCache.get(placeId);
    if (cachedReviewEntry) {
      const updatedItems = cachedReviewEntry.items.map((r) =>
        r.id === reviewId ? { ...r, likeCount: nextReviewLikes } : r
      );
      reviewsCache.set(placeId, {
        signature: cachedReviewEntry.signature,
        fetchedAt: now,
        items: updatedItems,
      });
      notifyPlaceReviews(placeId);
    }

    patchPlaceInLocalStores(placeId, { likeCount: nextPlaceLikes }, undefined, true);
    persistLikedKeys(userId, nextKeys, now);
    notifyLikedKeys(userId);

    return {
      liked: shouldLike,
      likeCount: nextPlaceLikes,
      reviewId,
      reviewLikeCount: nextReviewLikes,
      likedKeys: nextKeys,
    };
  } catch (error) {
    if (error instanceof ReviewLikeValidationError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, activePath);
  }
}

export async function togglePlaceCardLike(
  userId: string,
  place: PlaceItem,
  currentLikedKeys: string[]
): Promise<ToggleReviewLikeResult> {
  assertValidId(userId, 'kullanıcı');
  assertValidId(place.id, 'mekân');

  const isWishlist = place.visitStatus === 'wishlist' && place.reviewCount === 0;
  if (isWishlist || place.reviewCount <= 0) {
    throw new Error('Henüz yorumu olmayan mekânlar beğenilemez.');
  }

  let reviews = await fetchPlaceReviewsOnce(place.id, placeSignature(place));
  if (reviews.length === 0) {
    reviews = await fetchPlaceReviewsOnce(place.id, placeSignature(place), true);
  }

  if (reviews.length === 0) {
    throw new Error('Bu mekân için henüz yorum bulunamadı.');
  }

  const reviewById = new Map(reviews.map((r) => [r.id, r]));
  const prefix = `${place.id}:`;

  // Check if user currently likes any active review on this place
  let activeLikedReviewId: string | null = null;
  for (const key of currentLikedKeys) {
    if (!key.startsWith(prefix)) continue;
    const revId = key.slice(prefix.length);
    const rev = reviewById.get(revId);
    if (rev && rev.ownerId !== userId) {
      activeLikedReviewId = rev.id;
      break;
    }
  }

  if (activeLikedReviewId) {
    return toggleReviewLike(userId, place.id, activeLikedReviewId, false);
  }

  const targetReview = reviews.find((r) => r.ownerId !== userId);
  if (!targetReview) {
    throw new Error('Kendi yorumunuzu beğenemezsiniz.');
  }

  return toggleReviewLike(userId, place.id, targetReview.id, true);
}

class FavoriteValidationError extends Error {}

function sanitizeFavoriteIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry === 'string' && VALID_DOC_ID_REGEX.test(entry) && !seen.has(entry)) {
      seen.add(entry);
      deduped.push(entry);
      if (deduped.length >= 500) break;
    }
  }
  return deduped;
}

async function fetchUserFavoritePlaceIdsOnce(
  userId: string,
  force = false
): Promise<string[]> {
  assertValidId(userId, 'kullanıcı');
  if (!force) {
    const cached = hydrateFavoriteIdsFromStorage(userId);
    if (cached) return cached;
  }

  const pending = favoriteIdsInFlight.get(userId);
  if (pending) return pending;

  const prefPath = `users/${userId}/preferences/favorites`;
  const req = (async () => {
    try {
      const snap = await getDoc(doc(db, prefPath));
      if (!snap.exists()) {
        persistFavoriteIds(userId, [], Date.now());
        return [];
      }
      const ids = sanitizeFavoriteIds(snap.data().favoritePlaceIds);
      persistFavoriteIds(userId, ids, Date.now());
      return ids;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, prefPath);
    } finally {
      favoriteIdsInFlight.delete(userId);
    }
  })();

  favoriteIdsInFlight.set(userId, req);
  return req;
}

export function subscribeUserFavoritePlaceIds(
  userId: string,
  onData: (ids: string[]) => void,
  onError?: (error: Error) => void
): () => void {
  let active = true;
  let set = favoriteIdsListeners.get(userId);
  if (!set) {
    set = new Set();
    favoriteIdsListeners.set(userId, set);
  }
  set.add(onData);

  const cached = hydrateFavoriteIdsFromStorage(userId);
  if (cached) {
    onData(cached);
  } else {
    void fetchUserFavoritePlaceIdsOnce(userId)
      .then((ids) => {
        if (active) {
          onData(ids);
        }
      })
      .catch((err) => {
        if (active) {
          onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      });
  }

  return () => {
    active = false;
    favoriteIdsListeners.get(userId)?.delete(onData);
  };
}

export interface TogglePlaceFavoriteResult {
  favorited: boolean;
  favoriteCount: number;
  favoriteIds: string[];
}

export async function togglePlaceFavorite(
  userId: string,
  place: PlaceItem,
  desiredFavorite?: boolean
): Promise<TogglePlaceFavoriteResult> {
  assertValidId(userId, 'kullanıcı');
  assertValidId(place.id, 'mekân');

  const placePath = `places/${place.id}`;
  const favPath = `${placePath}/favorites/${userId}`;
  const prefPath = `users/${userId}/preferences/favorites`;

  const placeRef = doc(db, placePath);
  const favRef = doc(db, favPath);
  const prefRef = doc(db, prefPath);

  let activePath = placePath;

  try {
    activePath = placePath;
    const [placeSnap, favSnap, prefSnap] = await Promise.all([
      getDoc(placeRef),
      getDoc(favRef),
      getDoc(prefRef),
    ]);

    if (!placeSnap.exists() || placeSnap.data().visibility !== 'shared') {
      throw new FavoriteValidationError('Mekân bulunamadı.');
    }

    const placeData = placeSnap.data();
    const isPlaceVisited =
      (typeof placeData.reviewCount === 'number' && placeData.reviewCount > 0) ||
      placeData.visitStatus !== 'wishlist';
    if (!isPlaceVisited) {
      throw new FavoriteValidationError('Yalnızca gidilen mekânlar favorilere eklenebilir.');
    }

    const currentlyFavorited = favSnap.exists();
    const shouldFavorite = desiredFavorite ?? !currentlyFavorited;

    const prevCount =
      typeof placeData.favoriteCount === 'number' && Number.isFinite(placeData.favoriteCount)
        ? Math.max(0, Math.floor(placeData.favoriteCount))
        : 0;

    const existingIds = prefSnap.exists()
      ? sanitizeFavoriteIds(prefSnap.data().favoritePlaceIds)
      : [];

    if (shouldFavorite === currentlyFavorited) {
      const nextIds = shouldFavorite
        ? Array.from(new Set([place.id, ...existingIds])).slice(0, 500)
        : existingIds.filter((id) => id !== place.id);
      const idsDiffer =
        nextIds.length !== existingIds.length ||
        nextIds.some((id, idx) => id !== existingIds[idx]);

      if (idsDiffer) {
        activePath = prefPath;
        if (prefSnap.exists()) {
          await updateDoc(prefRef, {
            favoritePlaceIds: nextIds,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(prefRef, {
            ownerId: userId,
            favoritePlaceIds: nextIds,
            updatedAt: serverTimestamp(),
          });
        }
      }

      persistFavoriteIds(userId, nextIds, Date.now());
      notifyFavoriteIds(userId);
      return {
        favorited: shouldFavorite,
        favoriteCount: prevCount,
        favoriteIds: nextIds,
      };
    }

    if (!shouldFavorite && prevCount < 1) {
      throw new FavoriteValidationError(
        'Favori sayısı senkronize ediliyor, lütfen sayfayı yenileyin.'
      );
    }

    const nextCount = shouldFavorite ? prevCount + 1 : prevCount - 1;
    const nextIds = shouldFavorite
      ? Array.from(new Set([place.id, ...existingIds])).slice(0, 500)
      : existingIds.filter((id) => id !== place.id);

    const batch = writeBatch(db);

    if (shouldFavorite) {
      batch.set(favRef, {
        ownerId: userId,
        placeId: place.id,
        createdAt: serverTimestamp(),
      });
    } else {
      batch.delete(favRef);
    }

    const placeUpdate: Record<string, unknown> = {
      favoriteCount: nextCount,
    };
    applyLegacyPlaceCleanup(placeUpdate, placeData);
    batch.update(placeRef, placeUpdate);

    if (prefSnap.exists()) {
      batch.update(prefRef, {
        favoritePlaceIds: nextIds,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(prefRef, {
        ownerId: userId,
        favoritePlaceIds: nextIds,
        updatedAt: serverTimestamp(),
      });
    }

    activePath = favPath;
    await batch.commit();

    patchPlaceInLocalStores(place.id, { favoriteCount: nextCount }, userId, true);
    persistFavoriteIds(userId, nextIds, Date.now());
    notifyFavoriteIds(userId);

    return {
      favorited: shouldFavorite,
      favoriteCount: nextCount,
      favoriteIds: nextIds,
    };
  } catch (error) {
    if (error instanceof FavoriteValidationError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, activePath);
  }
}

export async function migrateLegacyHamburgerCategories(userId: string): Promise<number> {
  const flagKey = `${FLAG_KEY_HAMBURGER_MIGRATED_PREFIX}${userId}`;
  if (readStorageFlag(flagKey)) return 0;

  try {
    const sharedSnap = await getDocs(
      query(
        collection(db, 'places'),
        where('visibility', '==', 'shared'),
        limit(SHARED_PLACES_QUERY_LIMIT)
      )
    );

    const targets = sharedSnap.docs.filter((d) => {
      const data = d.data();
      const rawCat = typeof data.category === 'string' ? data.category.trim().toLocaleLowerCase('tr') : '';
      if (rawCat === 'hamburger' && d.data().category !== 'hamburger') {
        return true;
      }
      if (rawCat === 'hamburger restorani' || rawCat === 'hamburger restoranı') {
        return true;
      }
      if (rawCat === 'restaurant') {
        const cuisines = Array.isArray(data.cuisineTypes) ? data.cuisineTypes : [];
        if (
          cuisines.length === 1 &&
          typeof cuisines[0] === 'string' &&
          cuisines[0].trim().toLocaleLowerCase('tr') === 'hamburger'
        ) {
          return true;
        }
      }
      return false;
    });

    if (targets.length === 0) {
      writeStorageFlag(flagKey, true);
      return 0;
    }

    let updated = 0;
    const batchedPatches: Array<{ placeId: string; patch: Partial<PlaceItem> }> = [];
    for (let i = 0; i < targets.length; i += 200) {
      const chunk = targets.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const d of chunk) {
        const sharedCatUpdate: Record<string, unknown> = {
          category: 'hamburger',
          updatedAt: serverTimestamp(),
        };
        applyLegacyPlaceCleanup(sharedCatUpdate, d.data());
        batch.update(d.ref, sharedCatUpdate);
        batchedPatches.push({ placeId: d.id, patch: { category: 'hamburger' } });
        updated += 1;
      }
      await batch.commit();
    }

    const wishSnap = await getDocs(
      query(collection(db, `users/${userId}/wishlist`), where('ownerId', '==', userId), limit(WISHLIST_QUERY_LIMIT))
    );
    const wishTargets = wishSnap.docs.filter((d) => {
      const data = d.data();
      const rawCat = typeof data.category === 'string' ? data.category.trim().toLocaleLowerCase('tr') : '';
      if ((rawCat === 'hamburger' && data.category !== 'hamburger') || rawCat === 'hamburger restoranı') {
        return true;
      }
      if (rawCat === 'restaurant') {
        const cuisines = Array.isArray(data.cuisineTypes) ? data.cuisineTypes : [];
        return (
          cuisines.length === 1 &&
          typeof cuisines[0] === 'string' &&
          cuisines[0].trim().toLocaleLowerCase('tr') === 'hamburger'
        );
      }
      return false;
    });
    if (wishTargets.length > 0) {
      const wBatch = writeBatch(db);
      for (const d of wishTargets) {
        const wishCatUpdate: Record<string, unknown> = {
          category: 'hamburger',
          updatedAt: serverTimestamp(),
        };
        applyLegacyPlaceCleanup(wishCatUpdate, d.data());
        wBatch.update(d.ref, wishCatUpdate);
        batchedPatches.push({ placeId: d.id, patch: { category: 'hamburger' } });
      }
      await wBatch.commit();
    }

    if (batchedPatches.length > 0) {
      patchPlacesBatchInLocalStores(batchedPatches, userId);
    }

    writeStorageFlag(flagKey, true);
    return updated;
  } catch {
    return 0;
  }
}

export async function saveFirestoreHiddenWishlistIds(
  userId: string,
  nextIds: string[]
): Promise<void> {
  const prefPath = `users/${userId}/preferences/wishlist`;
  const cleanIds = Array.from(
    new Set(nextIds.filter((id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)))
  ).slice(0, 500);

  try {
    await setDoc(doc(db, prefPath), {
      ownerId: userId,
      hiddenPlaceIds: cleanIds,
      updatedAt: serverTimestamp(),
    });
    persistHiddenIds(userId, cleanIds, Date.now());
    notifyHiddenIds(userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, prefPath);
  }
}

export async function countLegacyPersonalCloudPlaces(userId: string): Promise<number> {
  const flagKey = `${FLAG_KEY_LEGACY_PERSONAL_ZERO_PREFIX}${userId}`;
  if (readStorageFlag(flagKey)) {
    return 0;
  }

  const legacyPath = `users/${userId}/places`;
  try {
    const probeSnap = await getDocs(
      query(collection(db, legacyPath), where('ownerId', '==', userId), limit(1))
    );
    if (probeSnap.empty) {
      writeStorageFlag(flagKey, true);
      return 0;
    }

    const fullSnap = await getDocs(
      query(collection(db, legacyPath), where('ownerId', '==', userId), limit(200))
    );
    return fullSnap.size;
  } catch {
    return 0;
  }
}

export async function migrateLegacyPersonalCloudToShared(
  userId: string,
  authorName: string
): Promise<number> {
  const legacyPath = `users/${userId}/places`;
  try {
    const placesSnap = await getDocs(
      query(collection(db, legacyPath), where('ownerId', '==', userId), limit(200))
    );
    if (placesSnap.empty) {
      writeStorageFlag(`${FLAG_KEY_LEGACY_PERSONAL_ZERO_PREFIX}${userId}`, true);
      return 0;
    }

    let migrated = 0;
    for (const pDoc of placesSnap.docs) {
      const p = mapPlaceDoc(pDoc.id, pDoc.data());
      const reviewsPath = `${legacyPath}/${pDoc.id}/reviews`;
      const revSnap = await getDocs(
        query(collection(db, reviewsPath), where('ownerId', '==', userId), limit(REVIEWS_QUERY_LIMIT))
      );
      const reviews = revSnap.docs
        .map((d) => mapReviewDoc(d.id, d.data()))
        .sort((a, b) => a.createdAt - b.createdAt);

      const firstRev = reviews[0];
      const newPlaceId = await createPlaceWithInitialReview(userId, authorName, {
        name: p.name,
        category: p.category,
        visitStatus: p.visitStatus,
        cuisineType: p.cuisineType,
        cuisineTypes: p.cuisineTypes,
        locationArea: p.locationArea,
        lat: p.lat,
        lng: p.lng,
        mapsUrl: p.mapsUrl,
        promoUrl: p.promoUrl,
        initialRating: firstRev?.rating || 5,
        initialPriceRating: firstRev?.priceRating,
        initialComment:
          firstRev?.comment ||
          (p.latestComment.length >= 2 ? p.latestComment : 'Ziyaret notu'),
        photos: firstRev?.photos || (p.coverImage ? [p.coverImage] : []),
      });

      for (const extraRev of reviews.slice(1)) {
        await addReviewToPlace(userId, authorName, {
          placeId: newPlaceId,
          rating: extraRev.rating,
          priceRating: extraRev.priceRating,
          comment: extraRev.comment,
          photos: extraRev.photos,
        });
      }

      const cleanupBatch = writeBatch(db);
      revSnap.docs.forEach((d) => cleanupBatch.delete(d.ref));
      cleanupBatch.delete(pDoc.ref);
      await cleanupBatch.commit();

      migrated += 1;
    }

    writeStorageFlag(`${FLAG_KEY_LEGACY_PERSONAL_ZERO_PREFIX}${userId}`, true);
    return migrated;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, legacyPath);
  }
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  places: PlaceItem[];
  reviews: ReviewItem[];
}

export async function exportFirestoreBackup(userId?: string): Promise<BackupPayload> {
  const placesPath = 'places';
  try {
    const sharedVisitedPlaces = await fetchSharedPlacesOnce();

    let wishlistPlaces: PlaceItem[] = [];
    if (userId) {
      wishlistPlaces = await fetchUserWishlistOnce(userId);
    }

    const places = [...sharedVisitedPlaces, ...wishlistPlaces];
    const allReviews: ReviewItem[] = [];

    for (let i = 0; i < sharedVisitedPlaces.length; i += 6) {
      const chunk = sharedVisitedPlaces.slice(i, i + 6);
      const chunkReviews = await Promise.all(
        chunk.map((p) =>
          p.reviewCount > 0 ? fetchPlaceReviewsOnce(p.id, placeSignature(p)) : Promise.resolve([])
        )
      );
      for (const list of chunkReviews) {
        allReviews.push(...list);
      }
    }

    return {
      version: 5,
      exportedAt: new Date().toISOString(),
      places,
      reviews: allReviews,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, placesPath);
  }
}

export async function importBackupToFirestore(
  userId: string,
  authorName: string,
  jsonText: string
): Promise<number> {
  const parsed = JSON.parse(jsonText) as Partial<BackupPayload>;
  if (!parsed || !Array.isArray(parsed.places)) {
    throw new Error('Geçersiz yedek dosyası formatı.');
  }

  const reviewsByPlace = new Map<
    string,
    Array<{ rating: 1 | 2 | 3 | 4 | 5; priceRating?: 1 | 2 | 3 | 4 | 5; comment: string; photos: string[] }>
  >();
  if (Array.isArray(parsed.reviews)) {
    for (const r of parsed.reviews) {
      if (r && typeof r.placeId === 'string' && typeof r.comment === 'string') {
        const list = reviewsByPlace.get(r.placeId) || [];
        const priceRating = normalizePriceRating(r.priceRating);
        list.push({
          rating:
            r.rating === 1 || r.rating === 2 || r.rating === 3 || r.rating === 4 || r.rating === 5
              ? r.rating
              : 5,
          ...(priceRating ? { priceRating } : {}),
          comment: r.comment,
          photos: Array.isArray(r.photos) ? r.photos.slice(0, STORAGE_LIMITS.MAX_PHOTOS) : [],
        });
        reviewsByPlace.set(r.placeId, list);
      }
    }
  }

  let imported = 0;
  for (const p of parsed.places) {
    if (!p || typeof p.name !== 'string' || p.name.trim().length < 2) continue;
    const relatedReviews = reviewsByPlace.get(p.id) || [];
    const firstRev = relatedReviews[0];
    const isWishlist = p.visitStatus === 'wishlist' && relatedReviews.length === 0;
    const comment = (firstRev?.comment || p.latestComment || (isWishlist ? '' : 'Ziyaret notu')).trim();
    const rating: 1 | 2 | 3 | 4 | 5 =
      firstRev?.rating ||
      (p.avgRating >= 4.5
        ? 5
        : p.avgRating >= 3.5
          ? 4
          : p.avgRating >= 2.5
            ? 3
            : p.avgRating >= 1.5
              ? 2
              : 1);
    const derivedPriceRating: 1 | 2 | 3 | 4 | 5 | undefined =
      firstRev?.priceRating ||
      (typeof p.avgPriceRating === 'number' && p.avgPriceRating > 0
        ? p.avgPriceRating >= 4.5
          ? 5
          : p.avgPriceRating >= 3.5
            ? 4
            : p.avgPriceRating >= 2.5
              ? 3
              : p.avgPriceRating >= 1.5
                ? 2
                : 1
        : undefined);

    const placeId = await createPlaceWithInitialReview(userId, authorName, {
      name: p.name,
      category: normalizeCategory(p.category),
      visitStatus: isWishlist ? 'wishlist' : 'visited',
      cuisineType: typeof p.cuisineType === 'string' ? p.cuisineType : '',
      cuisineTypes: Array.isArray(p.cuisineTypes) ? p.cuisineTypes : undefined,
      locationArea: typeof p.locationArea === 'string' ? p.locationArea : '',
      lat: typeof p.lat === 'number' ? p.lat : null,
      lng: typeof p.lng === 'number' ? p.lng : null,
      mapsUrl: typeof p.mapsUrl === 'string' ? p.mapsUrl : '',
      promoUrl: typeof p.promoUrl === 'string' ? p.promoUrl : '',
      initialRating: rating,
      initialPriceRating: isWishlist ? undefined : derivedPriceRating,
      initialComment: isWishlist ? comment : comment.length >= 2 ? comment : 'Ziyaret notu',
      photos: firstRev?.photos || (p.coverImage ? [p.coverImage] : []),
    });

    for (const extraRev of relatedReviews.slice(1)) {
      await addReviewToPlace(userId, authorName, {
        placeId,
        rating: extraRev.rating,
        priceRating: extraRev.priceRating,
        comment: extraRev.comment.trim().length >= 2 ? extraRev.comment : 'Ziyaret notu',
        photos: extraRev.photos,
      });
    }

    imported += 1;
  }

  return imported;
}
