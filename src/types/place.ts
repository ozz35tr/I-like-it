export type BuiltInPlaceCategory =
  | 'restaurant'
  | 'esnaf'
  | 'cafe'
  | 'bakery'
  | 'bistro'
  | 'bufe'
  | 'bar'
  | 'pastane'
  | 'hamburger'
  | 'kasap'
  | 'sarkuteri'
  | 'isletme';

export type PlaceCategory = BuiltInPlaceCategory | (string & {});

export type VisitStatus = 'visited' | 'wishlist';
export type SortField =
  | 'name'
  | 'product'
  | 'rating'
  | 'price'
  | 'location'
  | 'distance'
  | 'comment'
  | 'date';
export type SortDirection = 'asc' | 'desc';

export type ServiceRatingKey =
  | 'serviceQuality'
  | 'productQuality'
  | 'pricePerformance'
  | 'cleanliness'
  | 'atmosphere';

export type ServiceRatings = Partial<Record<ServiceRatingKey, number>>;

export interface PlaceAmenities {
  hasWc?: boolean | null;
  wcClean?: boolean | null;
  staffFriendly?: boolean | null;
  staffAttentive?: boolean | null;
}

export interface PlaceItem {
  id: string;
  ownerId: string;
  authorName: string;
  name: string;
  category: PlaceCategory;
  visitStatus: VisitStatus;
  cuisineType: string;
  cuisineTypes: string[];
  locationArea: string;
  lat: number | null;
  lng: number | null;
  mapsUrl: string;
  promoUrl?: string;
  extraInfo?: string;
  coverImage: string;
  latestComment: string;
  avgRating: number;
  reviewCount: number;
  ratingSum: number;
  avgPriceRating?: number;
  priceRatingCount?: number;
  priceRatingSum?: number;
  visitorCount?: number;
  hiddenByCount?: number;
  hasReceipt?: boolean;
  amenities?: PlaceAmenities;
  serviceRatingsAvg?: ServiceRatings;
  serviceRatingsCounts?: ServiceRatings;
  serviceRatingsSums?: ServiceRatings;
  createdAt: number;
  updatedAt: number;
}

export interface ReviewItem {
  id: string;
  ownerId: string;
  authorName: string;
  placeId: string;
  rating: 1 | 2 | 3 | 4 | 5;
  priceRating?: 1 | 2 | 3 | 4 | 5;
  comment: string;
  photos: string[];
  receiptImage?: string;
  receiptNote?: string;
  amenities?: PlaceAmenities;
  serviceRatings?: ServiceRatings;
  createdAt: number;
  updatedAt: number;
}

export const CATEGORY_LABELS: Record<BuiltInPlaceCategory, string> = {
  restaurant: 'Restoran',
  esnaf: 'Lokanta',
  cafe: 'Kafe',
  pastane: 'Pastane',
  bufe: 'Büfe',
  bar: 'Bar',
  bakery: 'Tatlı & Fırın',
  bistro: 'Bistro',
  hamburger: 'Hamburger Restoranı',
  kasap: 'Kasap',
  sarkuteri: 'Şarküteri',
  isletme: 'İşletme',
};

export const BUILT_IN_CATEGORY_KEYS = Object.keys(CATEGORY_LABELS) as BuiltInPlaceCategory[];

export function getCategoryLabel(category: string | null | undefined): string {
  const clean = (category || '').trim();
  if (!clean) return CATEGORY_LABELS.restaurant;
  const lower = clean.toLocaleLowerCase('tr');
  if (lower === 'hamburger' || lower === 'hamburger restoranı' || lower === 'hamburger restorani') {
    return CATEGORY_LABELS.hamburger;
  }
  if (lower === 'kasap') return CATEGORY_LABELS.kasap;
  if (lower === 'şarküteri' || lower === 'sarkuteri') return CATEGORY_LABELS.sarkuteri;
  if (lower === 'işletme' || lower === 'isletme') return CATEGORY_LABELS.isletme;
  if (Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, clean)) {
    return CATEGORY_LABELS[clean as BuiltInPlaceCategory];
  }
  for (const [key, label] of Object.entries(CATEGORY_LABELS)) {
    if (key.toLocaleLowerCase('tr') === lower || label.toLocaleLowerCase('tr') === lower) {
      return label;
    }
  }
  return clean;
}

export const SERVICE_RATING_CRITERIA: ReadonlyArray<{
  key: ServiceRatingKey;
  label: string;
}> = [
  { key: 'serviceQuality', label: 'Hizmet Kalitesi' },
  { key: 'productQuality', label: 'Ürün Kalitesi' },
  { key: 'pricePerformance', label: 'Fiyat / Performans' },
  { key: 'cleanliness', label: 'Temizlik' },
  { key: 'atmosphere', label: 'Atmosfer' },
];

export const SERVICE_RATING_LEVELS: ReadonlyArray<{
  score: 1 | 2 | 3 | 4 | 5;
  label: string;
  colorName: string;
  hex: string;
  badgeClass: string;
  dotClass: string;
}> = [
  {
    score: 5,
    label: 'Mükemmel',
    colorName: 'Mavi',
    hex: '#2563eb',
    badgeClass:
      'bg-blue-500/15 text-blue-800 border-blue-400/60 dark:bg-blue-500/20 dark:text-blue-200 dark:border-blue-400/50',
    dotClass: 'bg-blue-600 ring-blue-300 dark:ring-blue-400',
  },
  {
    score: 4,
    label: 'İyi',
    colorName: 'Yeşil',
    hex: '#16a34a',
    badgeClass:
      'bg-emerald-500/15 text-emerald-800 border-emerald-400/60 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/50',
    dotClass: 'bg-emerald-600 ring-emerald-300 dark:ring-emerald-400',
  },
  {
    score: 3,
    label: 'Orta',
    colorName: 'Sarı',
    hex: '#eab308',
    badgeClass:
      'bg-yellow-400/20 text-amber-900 border-yellow-500/60 dark:bg-yellow-400/20 dark:text-yellow-200 dark:border-yellow-400/50',
    dotClass: 'bg-yellow-400 ring-yellow-200 dark:ring-yellow-300',
  },
  {
    score: 2,
    label: 'Zayıf',
    colorName: 'Turuncu',
    hex: '#f97316',
    badgeClass:
      'bg-orange-500/15 text-orange-800 border-orange-400/60 dark:bg-orange-500/20 dark:text-orange-200 dark:border-orange-400/50',
    dotClass: 'bg-orange-500 ring-orange-300 dark:ring-orange-400',
  },
  {
    score: 1,
    label: 'Çok Kötü',
    colorName: 'Siyah',
    hex: '#09090b',
    badgeClass:
      'bg-zinc-900 text-white border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:border-zinc-500',
    dotClass: 'bg-zinc-950 ring-zinc-400 dark:ring-zinc-300',
  },
];

export const PRODUCT_TYPE_PRESETS: readonly string[] = [
  'Kebap',
  'Köfte',
  'Et',
  'Tavuk',
  'Çiğ Köfte',
  'Kokoreç',
  'Hamburger',
  'Balık & Deniz Ürünleri',
  'Döner & İskender',
  'Lahmacun & Pide',
  'Pizza',
  'Ev Yemeği',
  'Kahve & Tatlı',
  'Kahvaltı',
  'Sokak Lezzetleri',
];

export const STORAGE_LIMITS = {
  AUTHOR_NAME_MAX: 60,
  CATEGORY_MAX: 40,
  CUISINE_TYPE_MAX: 40,
  CUISINE_SUMMARY_MAX: 160,
  MAX_CUISINE_TYPES: 6,
  LOCATION_AREA_MAX: 80,
  NAME_MIN: 2,
  NAME_MAX: 100,
  MAPS_URL_MAX: 600,
  PROMO_URL_MAX: 600,
  EXTRA_INFO_MAX: 1000,
  RECEIPT_NOTE_MAX: 300,
  COMMENT_MIN: 2,
  COMMENT_MAX: 1500,
  MAX_PHOTOS: 2,
  MAX_IMAGE_CHARS: 155000,
} as const;
