import type { PlaceCategory } from '../types/place';

export interface AutoFillPlaceInput {
  name?: string;
  mapsUrl?: string;
  promoUrl?: string;
  locationHint?: string;
  descriptionHint?: string;
  knownRegions?: string[];
}

export interface AutoFillPlaceResult {
  found: boolean;
  name: string;
  category: PlaceCategory | null;
  locationArea: string;
  cuisineTypes: string[];
  mapsUrl: string;
  promoUrl: string;
  noteSnippet: string;
  lat: number | null;
  lng: number | null;
  error?: string;
}

const VALID_CATEGORIES = new Set<string>([
  'restaurant',
  'esnaf',
  'cafe',
  'bakery',
  'bistro',
  'bufe',
  'bar',
  'pastane',
  'hamburger',
  'kasap',
  'sarkuteri',
  'isletme',
]);

export async function fetchPlaceAutoFill(
  input: AutoFillPlaceInput,
  signal?: AbortSignal
): Promise<AutoFillPlaceResult> {
  const empty: AutoFillPlaceResult = {
    found: false,
    name: '',
    category: null,
    locationArea: '',
    cuisineTypes: [],
    mapsUrl: '',
    promoUrl: '',
    noteSnippet: '',
    lat: null,
    lng: null,
  };

  try {
    const response = await fetch('/api/autofill-place', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: input.name || '',
        mapsUrl: input.mapsUrl || '',
        promoUrl: input.promoUrl || '',
        locationHint: input.locationHint || '',
        descriptionHint: input.descriptionHint || '',
        knownRegions: input.knownRegions || [],
      }),
      signal,
    });

    if (signal?.aborted) return empty;

    const payload = (await response.json().catch(() => ({}))) as {
      found?: boolean;
      name?: unknown;
      category?: unknown;
      locationArea?: unknown;
      cuisineTypes?: unknown;
      mapsUrl?: unknown;
      promoUrl?: unknown;
      noteSnippet?: unknown;
      lat?: unknown;
      lng?: unknown;
      error?: unknown;
    };

    if (!response.ok) {
      return {
        ...empty,
        error:
          typeof payload.error === 'string' && payload.error.trim()
            ? payload.error.trim()
            : 'Mekân bilgileri otomatik aranamadı.',
      };
    }

    if (!payload.found) {
      return empty;
    }

    const rawCategory = typeof payload.category === 'string' ? payload.category.trim() : '';
    const lowerCategory = rawCategory.toLocaleLowerCase('tr');
    const category: PlaceCategory | null =
      lowerCategory === 'hamburger' || lowerCategory === 'hamburger restoranı'
        ? 'hamburger'
        : VALID_CATEGORIES.has(lowerCategory)
          ? (lowerCategory as PlaceCategory)
          : null;

    const cuisineTypes = Array.isArray(payload.cuisineTypes)
      ? payload.cuisineTypes
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
      : [];

    return {
      found: true,
      name: typeof payload.name === 'string' ? payload.name.trim() : '',
      category,
      locationArea: typeof payload.locationArea === 'string' ? payload.locationArea.trim() : '',
      cuisineTypes,
      mapsUrl: typeof payload.mapsUrl === 'string' ? payload.mapsUrl.trim() : '',
      promoUrl: typeof payload.promoUrl === 'string' ? payload.promoUrl.trim() : '',
      noteSnippet: typeof payload.noteSnippet === 'string' ? payload.noteSnippet.trim() : '',
      lat: typeof payload.lat === 'number' && Number.isFinite(payload.lat) ? payload.lat : null,
      lng: typeof payload.lng === 'number' && Number.isFinite(payload.lng) ? payload.lng : null,
    };
  } catch (err) {
    if (signal?.aborted) return empty;
    return {
      ...empty,
      error: err instanceof Error ? err.message : 'Mekân araması sırasında bağlantı hatası oluştu.',
    };
  }
}
