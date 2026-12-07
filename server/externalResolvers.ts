import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { getQueryParam, readJsonBody, sendJson, type UnifiedRequest, type UnifiedResponse } from './httpUtils.js';

const ALLOWED_MAPS_HOSTS = [
  'maps.app.goo.gl',
  'search.app.goo.gl',
  'goo.gl',
  'app.goo.gl',
  'g.page',
  'share.google',
  'www.share.google',
  'maps.google.com',
  'www.google.com',
  'google.com',
];

export function isAllowedGoogleMapsUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    const allowed =
      ALLOWED_MAPS_HOSTS.includes(host) || /^(www\.|maps\.)?google\.[a-z.]{2,6}$/i.test(host);
    return allowed ? parsed : null;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function extractMetaTag(html: string, property: string): string {
  const regex = new RegExp(
    `<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const match = html.match(regex);
  if (match?.[1]) return decodeHtmlEntities(match[1].trim());

  const reverseRegex = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`,
    'i'
  );
  const reverseMatch = html.match(reverseRegex);
  return reverseMatch?.[1] ? decodeHtmlEntities(reverseMatch[1].trim()) : '';
}

function parseDetailsFromUrl(
  urlStr: string,
  depth = 0
): {
  name: string;
  lat?: number;
  lng?: number;
  unwrappedUrl?: string;
} {
  try {
    const parsed = new URL(urlStr);
    const pathnameLower = parsed.pathname.toLowerCase();
    const isSorryPage = pathnameLower === '/sorry' || pathnameLower.startsWith('/sorry/');
    const isShareGoogleRedirect =
      parsed.hostname.toLowerCase() === 'share.google' ||
      parsed.hostname.toLowerCase() === 'www.share.google' ||
      pathnameLower === '/share.google';

    if (isSorryPage && depth < 2) {
      const continueParam = parsed.searchParams.get('continue');
      if (continueParam && isAllowedGoogleMapsUrl(continueParam)) {
        const inner = parseDetailsFromUrl(continueParam, depth + 1);
        return {
          name: inner.name,
          lat: inner.lat,
          lng: inner.lng,
          unwrappedUrl: inner.unwrappedUrl || continueParam,
        };
      }
      return { name: '' };
    }

    let name = '';
    const placeMatch = parsed.pathname.match(/\/maps\/place\/([^/]+)/i);
    if (placeMatch?.[1]) {
      name = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
    }

    const qParam = parsed.searchParams.get('q') || parsed.searchParams.get('query') || '';
    const coordMatch =
      urlStr.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
      urlStr.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
      qParam.match(/^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/);

    let lat: number | undefined;
    let lng: number | undefined;
    if (coordMatch) {
      const pLat = Number(coordMatch[1]);
      const pLng = Number(coordMatch[2]);
      if (Number.isFinite(pLat) && Number.isFinite(pLng)) {
        lat = pLat;
        lng = pLng;
      }
    } else if (qParam && !name && !isShareGoogleRedirect && !isSorryPage) {
      name = qParam.trim();
    }

    return { name, lat, lng };
  } catch {
    return { name: '' };
  }
}

const ALLOWED_SOCIAL_HOSTS = [
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
  'instagr.am',
];

function isAllowedSocialUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_SOCIAL_HOSTS.includes(host) ? parsed : null;
  } catch {
    return null;
  }
}

function decodeUnicodeEscapes(str: string): string {
  return str
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\n/g, ' ')
    .replace(/\\\//g, '/')
    .replace(/\\"/g, '"');
}

function stripHtmlTags(str: string): string {
  return decodeHtmlEntities(str.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function isGenericInstagramBoilerplate(text: string): boolean {
  const clean = text.trim();
  if (!clean) return true;
  return (
    /^(login\s*[•·-]\s*instagram|instagram|welcome back to instagram)/i.test(clean) ||
    /sign in to check out what your friends/i.test(clean) ||
    /create an account or log in to instagram/i.test(clean) ||
    /giriş yap\s*[•·-]\s*instagram/i.test(clean)
  );
}

function extractInstagramUsernameFromUrl(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return '';
    const first = segments[0].toLowerCase();
    const reserved = new Set([
      'p',
      'reel',
      'reels',
      'tv',
      'stories',
      'explore',
      'accounts',
      'direct',
      'share',
      's',
      'about',
      'legal',
      'developer',
    ]);
    if (reserved.has(first)) return '';
    return segments[0].replace(/^@/, '').trim();
  } catch {
    return '';
  }
}

function extractShortcodeFromInstagramUrl(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr);
    const match = parsed.pathname.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

function extractFirstAllowedMapsUrl(text: string): string {
  if (!text) return '';
  const matches = text.match(/https?:\/\/[^\s"'<>\\]+/gi) || [];
  for (const raw of matches) {
    const cleaned = raw.replace(/[),.;]+$/, '');
    const allowed = isAllowedGoogleMapsUrl(cleaned);
    if (allowed) return allowed.toString();
  }
  return '';
}

function parseInstagramHtmlMetadata(
  html: string,
  sourceUrl: string
): {
  username: string;
  displayName: string;
  description: string;
  locationText: string;
  mapsUrl: string;
} {
  let username = extractInstagramUsernameFromUrl(sourceUrl);
  let displayName = '';
  let description = '';
  let locationText = '';
  let mapsUrl = '';

  const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const rawTitle = titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1].trim()) : '';
  const ogTitle = extractMetaTag(html, 'og:title');
  const ogDesc = extractMetaTag(html, 'og:description');
  const metaDesc = extractMetaTag(html, 'description');

  const candidateTitle = [ogTitle, rawTitle].find((t) => t && !isGenericInstagramBoilerplate(t)) || '';
  if (candidateTitle) {
    const handleMatch = candidateTitle.match(/\(@([A-Za-z0-9._]+)\)/);
    if (handleMatch?.[1] && !username) username = handleMatch[1];
    const onIgMatch = candidateTitle.match(/^(.+?)\s+(?:on Instagram|Instagram'da)\s*:/i);
    if (onIgMatch?.[1]) {
      displayName = onIgMatch[1].trim();
    } else {
      displayName = candidateTitle
        .replace(/\(@[A-Za-z0-9._]+\)/g, '')
        .replace(/\s*[•·|]\s*Instagram.*$/i, '')
        .trim();
    }
  }

  const candidateDesc = [ogDesc, metaDesc].find((d) => d && !isGenericInstagramBoilerplate(d)) || '';
  if (candidateDesc) {
    const fromMatch = candidateDesc.match(/See Instagram photos and videos from\s+(.+?)\s*\(@([A-Za-z0-9._]+)\)/i);
    if (fromMatch) {
      if (!displayName) displayName = fromMatch[1].trim();
      if (!username) username = fromMatch[2].trim();
    }
    const postDescMatch = candidateDesc.match(
      /^\d[\d.,KMBkmb\s]*(?:likes|beğeni)[^-]+-\s*([^\s:]+)\s+(?:on|tarihinde)[^:]*:\s*"?([\s\S]+)"?$/i
    );
    if (postDescMatch) {
      if (!username && !postDescMatch[1].includes(' ')) {
        username = postDescMatch[1].replace(/^@/, '').trim();
      }
      description = postDescMatch[2].replace(/^"|"$/g, '').trim();
    } else if (!/^[\d.,KMBkmb\s]+Followers/i.test(candidateDesc)) {
      description = candidateDesc;
    }
  }

  const jsonFullName = html.match(/"full_name"\s*:\s*"((?:\\.|[^"\\])+)"/);
  if (jsonFullName?.[1] && !displayName) {
    const decoded = decodeUnicodeEscapes(jsonFullName[1]).trim();
    if (decoded && !isGenericInstagramBoilerplate(decoded)) displayName = decoded;
  }

  const jsonBio = html.match(/"biography"\s*:\s*"((?:\\.|[^"\\])+)"/);
  if (jsonBio?.[1]) {
    const decoded = decodeUnicodeEscapes(jsonBio[1]).trim();
    if (decoded) description = description ? `${decoded} · ${description}` : decoded;
  }

  const jsonCity = html.match(/"city_name"\s*:\s*"((?:\\.|[^"\\])+)"/);
  const jsonStreet = html.match(/"street_address"\s*:\s*"((?:\\.|[^"\\])+)"/);
  const jsonLocName = html.match(/"location"\s*:\s*\{[^}]*"name"\s*:\s*"((?:\\.|[^"\\])+)"/);
  const locParts = [
    jsonStreet?.[1] ? decodeUnicodeEscapes(jsonStreet[1]).trim() : '',
    jsonCity?.[1] ? decodeUnicodeEscapes(jsonCity[1]).trim() : '',
    jsonLocName?.[1] ? decodeUnicodeEscapes(jsonLocName[1]).trim() : '',
  ].filter(Boolean);
  if (locParts.length > 0) locationText = Array.from(new Set(locParts)).join(', ');

  const embedUsername = html.match(/class=["'][^"']*UsernameText[^"']*["'][^>]*>([^<]+)</i);
  if (embedUsername?.[1] && !username) {
    username = decodeHtmlEntities(embedUsername[1]).replace(/^@/, '').trim();
  }
  const embedLocation = html.match(/class=["'][^"']*HeaderLocation[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
  if (embedLocation?.[1] && !locationText) locationText = stripHtmlTags(embedLocation[1]);
  const embedCaption = html.match(/class=["'][^"']*Caption[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  if (embedCaption?.[1]) {
    const cleanCaption = stripHtmlTags(embedCaption[1]);
    if (cleanCaption && !description) description = cleanCaption;
  }

  const jsonExtUrl = html.match(/"external_url"\s*:\s*"((?:\\.|[^"\\])+)"/);
  if (jsonExtUrl?.[1]) {
    const ext = decodeUnicodeEscapes(jsonExtUrl[1]).trim();
    const allowedExtMap = extractFirstAllowedMapsUrl(ext);
    if (allowedExtMap) mapsUrl = allowedExtMap;
  }
  if (!mapsUrl && description) mapsUrl = extractFirstAllowedMapsUrl(description);

  if (displayName && /^@[A-Za-z0-9._]+$/.test(displayName)) {
    if (!username) username = displayName.slice(1);
    displayName = '';
  }

  return {
    username: username.slice(0, 80),
    displayName: displayName.slice(0, 120),
    description: description.slice(0, 500),
    locationText: locationText.slice(0, 120),
    mapsUrl,
  };
}

const ALLOWED_PLACE_CATEGORIES = new Set([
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

export async function reverseGeocodeAreaFromCoords(
  lat: number,
  lng: number
): Promise<{ area: string; city: string }> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      String(lat)
    )}&lon=${encodeURIComponent(String(lng))}&zoom=14&accept-language=tr`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'GourmandApp/1.0',
        Accept: 'application/json',
        'Accept-Language': 'tr-TR,tr;q=0.9',
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return { area: '', city: '' };
    const data = (await response.json()) as { address?: Record<string, string | undefined> };
    const addr = data.address || {};
    const district =
      addr.town ||
      addr.city_district ||
      addr.suburb ||
      addr.neighbourhood ||
      addr.county ||
      addr.city ||
      addr.province ||
      '';
    const city = addr.province || addr.city || addr.state || '';
    return { area: district.trim(), city: city.trim() };
  } catch {
    return { area: '', city: '' };
  }
}

async function geocodePlaceCoords(query: string): Promise<{ lat: number; lng: number } | null> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return null;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      trimmed
    )}&countrycodes=tr&limit=1&accept-language=tr`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'GourmandApp/1.0',
        Accept: 'application/json',
        'Accept-Language': 'tr-TR,tr;q=0.9',
      },
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return null;
    const rows = (await response.json()) as Array<{ lat?: string; lon?: string }>;
    const first = rows?.[0];
    if (!first?.lat || !first?.lon) return null;
    const lat = Number(first.lat);
    const lng = Number(first.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng };
  } catch {
    return null;
  }
}

export async function handleResolveMapsLink(
  req: UnifiedRequest,
  res: UnifiedResponse
): Promise<void> {
  const rawUrl = getQueryParam(req, 'url').trim();
  const initial = isAllowedGoogleMapsUrl(rawUrl);

  if (!initial) {
    sendJson(res, 400, { error: 'Geçerli bir Google Haritalar bağlantısı giriniz.' });
    return;
  }

  let currentUrl = initial.toString();
  let finalHtml = '';

  try {
    for (let hop = 0; hop < 6; hop += 1) {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MekanNotu/1.0)',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(6000),
      });

      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        const nextAbsolute = new URL(location, currentUrl).toString();
        const allowedNext = isAllowedGoogleMapsUrl(nextAbsolute);
        if (!allowedNext) break;
        currentUrl = allowedNext.toString();
        continue;
      }

      if (response.ok) {
        const text = await response.text();
        finalHtml = text.slice(0, 120000);
      }
      break;
    }

    let urlInfo = parseDetailsFromUrl(currentUrl);
    if (urlInfo.unwrappedUrl) currentUrl = urlInfo.unwrappedUrl;
    let name = urlInfo.name;
    let address = '';

    if (finalHtml) {
      const continueMatch = finalHtml.match(
        /<input[^>]+name=["']continue["'][^>]+value=["']([^"']+)["']/i
      );
      const titleUrlMatch = finalHtml.match(/<title>(https?:\/\/[^<]+)<\/title>/i);
      const embeddedTargetRaw = decodeHtmlEntities(
        (continueMatch?.[1] || titleUrlMatch?.[1] || '').trim()
      );
      if (embeddedTargetRaw) {
        const allowedEmbedded = isAllowedGoogleMapsUrl(embeddedTargetRaw);
        if (allowedEmbedded) {
          const embeddedInfo = parseDetailsFromUrl(allowedEmbedded.toString());
          if (!name && embeddedInfo.name) name = embeddedInfo.name;
          if (urlInfo.lat === undefined && embeddedInfo.lat !== undefined) {
            urlInfo = { ...urlInfo, lat: embeddedInfo.lat, lng: embeddedInfo.lng };
          }
          currentUrl = embeddedInfo.unwrappedUrl || allowedEmbedded.toString();
        }
      }

      const ogTitle = extractMetaTag(finalHtml, 'og:title');
      const ogDesc = extractMetaTag(finalHtml, 'og:description');
      const cleanOgTitle = ogTitle.replace(/\s*[-·]\s*Google\s*(Maps|Haritalar)\s*$/i, '').trim();

      if (
        cleanOgTitle &&
        !/^https?:\/\//i.test(cleanOgTitle) &&
        !/^Google\s*(Maps|Haritalar)$/i.test(cleanOgTitle) &&
        (!name || name.length < 2)
      ) {
        name = cleanOgTitle;
      }

      if (ogDesc && !/Find local businesses/i.test(ogDesc) && !/Yerel işletmeleri/i.test(ogDesc)) {
        address = ogDesc.replace(/^★+\s*[\d.,]+\s*·\s*/u, '').trim();
      }
    }

    if (!address && typeof urlInfo.lat === 'number' && typeof urlInfo.lng === 'number') {
      const geo = await reverseGeocodeAreaFromCoords(urlInfo.lat, urlInfo.lng);
      if (geo.area && geo.city && geo.area.toLowerCase() !== geo.city.toLowerCase()) {
        address = `${geo.area}, ${geo.city}`;
      } else if (geo.area || geo.city) {
        address = geo.area || geo.city;
      }
    }

    sendJson(res, 200, {
      resolvedUrl: currentUrl,
      name,
      address,
      lat: urlInfo.lat,
      lng: urlInfo.lng,
    });
  } catch {
    const urlInfo = parseDetailsFromUrl(currentUrl);
    sendJson(res, 200, {
      resolvedUrl: currentUrl,
      name: urlInfo.name,
      address: '',
      lat: urlInfo.lat,
      lng: urlInfo.lng,
    });
  }
}

export async function handleResolveSocialLink(
  req: UnifiedRequest,
  res: UnifiedResponse
): Promise<void> {
  const rawUrl = getQueryParam(req, 'url').trim();
  const initial = isAllowedSocialUrl(rawUrl);

  if (!initial) {
    sendJson(res, 400, { error: 'Geçerli bir Instagram bağlantısı giriniz.' });
    return;
  }

  let currentUrl = initial.toString();
  let finalHtml = '';

  const fetchWithBotUa = async (targetUrl: string, ua: string) => {
    return fetch(targetUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': ua,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(5500),
    });
  };

  try {
    for (let hop = 0; hop < 5; hop += 1) {
      const response = await fetchWithBotUa(currentUrl, 'TelegramBot (like TwitterBot)');
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        const nextAbsolute = new URL(location, currentUrl);
        if (nextAbsolute.pathname.toLowerCase().startsWith('/accounts/login')) break;
        const allowedNext = isAllowedSocialUrl(nextAbsolute.toString());
        if (!allowedNext) break;
        currentUrl = allowedNext.toString();
        continue;
      }
      if (response.ok) {
        const text = await response.text();
        finalHtml = text.slice(0, 160000);
      }
      break;
    }

    let meta = parseInstagramHtmlMetadata(finalHtml, currentUrl);

    const shortcode = extractShortcodeFromInstagramUrl(currentUrl);
    if (shortcode && (!meta.description || !meta.username || !meta.locationText)) {
      try {
        const embedUrl = `https://www.instagram.com/p/${encodeURIComponent(shortcode)}/embed/captioned/`;
        const embedRes = await fetchWithBotUa(embedUrl, 'Mozilla/5.0 (compatible; MekanNotu/1.0)');
        if (embedRes.ok) {
          const embedHtml = (await embedRes.text()).slice(0, 160000);
          const embedMeta = parseInstagramHtmlMetadata(embedHtml, currentUrl);
          meta = {
            username: meta.username || embedMeta.username,
            displayName: meta.displayName || embedMeta.displayName,
            description: meta.description || embedMeta.description,
            locationText: meta.locationText || embedMeta.locationText,
            mapsUrl: meta.mapsUrl || embedMeta.mapsUrl,
          };
        }
      } catch {
        // Ignore embed fetch errors
      }
    }

    sendJson(res, 200, {
      resolvedUrl: currentUrl,
      username: meta.username,
      displayName: meta.displayName,
      description: meta.description,
      locationText: meta.locationText,
      mapsUrl: meta.mapsUrl,
    });
  } catch {
    sendJson(res, 200, {
      resolvedUrl: currentUrl,
      username: extractInstagramUsernameFromUrl(currentUrl),
      displayName: '',
      description: '',
      locationText: '',
      mapsUrl: '',
    });
  }
}

export async function handleReverseGeocode(
  req: UnifiedRequest,
  res: UnifiedResponse
): Promise<void> {
  const lat = Number(getQueryParam(req, 'lat'));
  const lng = Number(getQueryParam(req, 'lng'));
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    sendJson(res, 400, { error: 'Geçersiz koordinat.' });
    return;
  }

  const geo = await reverseGeocodeAreaFromCoords(lat, lng);
  sendJson(res, 200, geo);
}

export interface AutoFillPlaceCandidate {
  placeId?: string;
  name: string;
  category: string;
  categoryLabel?: string;
  address?: string;
  locationArea: string;
  cuisineTypes: string[];
  mapsUrl: string;
  promoUrl: string;
  noteSnippet: string;
  lat?: number;
  lng?: number;
}

interface GooglePlaceAddressComponent {
  longText?: string;
  shortText?: string;
  types?: string[];
}

interface GooglePlacesTextSearchPlace {
  id?: string;
  displayName?: { text?: string; languageCode?: string };
  formattedAddress?: string;
  shortFormattedAddress?: string;
  addressComponents?: GooglePlaceAddressComponent[];
  location?: { latitude?: number; longitude?: number };
  googleMapsUri?: string;
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string; languageCode?: string };
  types?: string[];
  websiteUri?: string;
}

function foldTurkishText(value: string): string {
  return value
    .toLocaleLowerCase('tr')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractLocationAreaFromGooglePlace(place: GooglePlacesTextSearchPlace): string {
  const components = Array.isArray(place.addressComponents) ? place.addressComponents : [];
  const findComponent = (targetTypes: string[]): string => {
    for (const type of targetTypes) {
      const match = components.find((c) => Array.isArray(c.types) && c.types.includes(type));
      const text = (match?.longText || match?.shortText || '').trim();
      if (text) return text;
    }
    return '';
  };

  const cleanNeighborhood = (raw: string): string =>
    raw.replace(/\s+(Mahallesi|Mah\.|Mh\.)$/i, '').trim();

  const neighborhood = cleanNeighborhood(
    findComponent(['neighborhood', 'sublocality_level_2', 'sublocality_level_1', 'sublocality'])
  );
  const district = findComponent([
    'administrative_area_level_2',
    'locality',
    'postal_town',
  ]);
  const province = findComponent(['administrative_area_level_1']);

  if (district && province && foldTurkishText(district) !== foldTurkishText(province)) {
    if (
      neighborhood &&
      foldTurkishText(neighborhood) !== foldTurkishText(district) &&
      foldTurkishText(neighborhood) !== foldTurkishText(province) &&
      neighborhood.length <= 24
    ) {
      return `${neighborhood}, ${district}`.slice(0, 80);
    }
    return `${district}, ${province}`.slice(0, 80);
  }

  if (neighborhood && (district || province)) {
    const parent = district || province;
    if (foldTurkishText(neighborhood) !== foldTurkishText(parent)) {
      return `${neighborhood}, ${parent}`.slice(0, 80);
    }
  }

  if (district || province) {
    return (district || province).slice(0, 80);
  }

  const rawAddress = (place.shortFormattedAddress || place.formattedAddress || '')
    .replace(/,\s*(Türkiye|Turkey)$/i, '')
    .trim();
  if (!rawAddress) return '';

  const slashMatch = rawAddress.match(
    /(?:\b\d{5}\s+)?([A-Za-zÇĞIİÖŞÜçğıöşü\s.-]+\/[A-Za-zÇĞIİÖŞÜçğıöşü\s.-]+)$/
  );
  if (slashMatch?.[1]) {
    return slashMatch[1].replace('/', ', ').trim().slice(0, 80);
  }

  const parts = rawAddress
    .split(',')
    .map((p) => p.replace(/\b\d{5}\b/g, '').trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return parts.slice(-2).join(', ').slice(0, 80);
  }
  return rawAddress.slice(0, 80);
}

const SERVER_CUISINE_PATTERNS: readonly { tag: string; patterns: string[] }[] = [
  { tag: 'Kebap', patterns: ['kebap', 'kebab', 'ocakbasi', 'beyti', 'cag kebap'] },
  { tag: 'Köfte', patterns: ['kofte', 'inegol', 'akcaabat'] },
  { tag: 'Et', patterns: ['steak', 'steakhouse', 'kasap', 'pirzola', 'antrikot', 'mangal', 'et lokanta', 'et restoran'] },
  { tag: 'Tavuk', patterns: ['tavuk', 'pilic', 'kanat', 'chicken'] },
  { tag: 'Çiğ Köfte', patterns: ['cigkofte', 'cig kofte'] },
  { tag: 'Kokoreç', patterns: ['kokorec', 'sirdan', 'mumbar', 'uykuluk'] },
  { tag: 'Hamburger', patterns: ['hamburger', 'burger', 'smash'] },
  { tag: 'Balık & Deniz Ürünleri', patterns: ['balik', 'deniz urun', 'seafood', 'fish', 'kalamar', 'hamsi'] },
  { tag: 'Döner & İskender', patterns: ['doner', 'iskender', 'shawarma'] },
  { tag: 'Lahmacun & Pide', patterns: ['lahmacun', 'pide', 'etli ekmek'] },
  { tag: 'Pizza', patterns: ['pizza', 'pizzeria', 'napoliten'] },
  { tag: 'Ev Yemeği', patterns: ['ev yemek', 'sulu yemek', 'esnaf lokanta', 'fasulye', 'corba', 'iskembe', 'kelle paca'] },
  { tag: 'Kahve & Tatlı', patterns: ['kahve', 'coffee', 'espresso', 'roastery', 'tatli', 'pastane', 'baklava', 'kunefe', 'kadayif', 'waffle', 'dondurma', 'sutlac', 'kruvasan'] },
  { tag: 'Kahvaltı', patterns: ['kahvalti', 'breakfast', 'brunch', 'serpme', 'boyoz', 'simit'] },
  { tag: 'Sokak Lezzetleri', patterns: ['kumru', 'tost', 'tantuni', 'midye', 'sogus', 'sandwich', 'sandvic', 'fast_food'] },
];

function inferCategoryAndCuisinesFromGooglePlace(place: GooglePlacesTextSearchPlace): {
  category: string;
  cuisineTypes: string[];
} {
  const primaryType = (place.primaryType || '').toLowerCase();
  const types = Array.isArray(place.types) ? place.types.map((t) => t.toLowerCase()) : [];
  const textSignal = foldTurkishText(
    [place.displayName?.text, place.primaryTypeDisplayName?.text, primaryType, ...types]
      .filter(Boolean)
      .join(' ')
  );

  const hasKeyword = (kw: string) => textSignal.includes(foldTurkishText(kw));

  const cuisineTypes: string[] = [];
  for (const entry of SERVER_CUISINE_PATTERNS) {
    if (cuisineTypes.length >= 4) break;
    if (entry.patterns.some((p) => hasKeyword(p))) {
      cuisineTypes.push(entry.tag);
    }
  }

  let category = '';
  const hasType = (candidates: string[]) =>
    candidates.includes(primaryType) || candidates.some((t) => types.includes(t));

  if (primaryType === 'hamburger_restaurant' || hasKeyword('hamburger') || hasKeyword('burger')) {
    category = 'hamburger';
  } else if (primaryType === 'butcher_shop' || (hasKeyword('kasap') && !hasKeyword('doner'))) {
    category = 'kasap';
  } else if (hasType(['deli', 'cheese_shop', 'gourmet_grocery_store']) || hasKeyword('sarkuteri')) {
    category = 'sarkuteri';
  } else if (
    hasType(['dessert_shop', 'ice_cream_shop', 'pastry_shop', 'confectionery', 'chocolate_shop']) ||
    ['pastane', 'baklava', 'kunefe', 'dondurma', 'tatli'].some(hasKeyword)
  ) {
    category = 'pastane';
  } else if (
    hasType(['cafe', 'coffee_shop', 'tea_house']) ||
    ['kahve', 'coffee', 'espresso', 'roastery'].some(hasKeyword)
  ) {
    category = 'cafe';
  } else if (
    hasType(['bakery', 'bagel_shop']) ||
    ['firin', 'ekmek', 'borek', 'boyoz'].some(hasKeyword)
  ) {
    category = 'bakery';
  } else if (
    ['esnaf', 'lokanta', 'sulu yemek', 'ev yemek', 'corbaci', 'fasulye'].some(hasKeyword)
  ) {
    category = 'esnaf';
  } else if (
    hasType(['fast_food_restaurant', 'sandwich_shop', 'meal_takeaway', 'food_court']) ||
    ['bufe', 'kokorec', 'kumru', 'tantuni', 'midye', 'sogus', 'tost'].some(hasKeyword)
  ) {
    category = 'bufe';
  } else if (hasType(['bar', 'pub', 'wine_bar', 'cocktail_bar', 'night_club'])) {
    category = 'bar';
  } else if (
    hasType(['bistro', 'steak_house', 'bar_and_grill']) ||
    ['meyhane', 'ocakbasi', 'bistro', 'steakhouse'].some(hasKeyword)
  ) {
    category = 'bistro';
  } else if (
    primaryType.includes('restaurant') ||
    types.some((t) => t === 'restaurant' || t.endsWith('_restaurant')) ||
    primaryType === 'kebab_shop' ||
    primaryType === 'seafood_restaurant'
  ) {
    category = 'restaurant';
  } else if (types.includes('food') || types.includes('establishment')) {
    category = 'isletme';
  }

  return { category, cuisineTypes };
}

function buildSearchQueryText(params: {
  nameHint: string;
  locationHint: string;
  mapsUrl: string;
}): string {
  let queryName = params.nameHint;
  if (!queryName && params.mapsUrl) {
    const parsed = parseDetailsFromUrl(params.mapsUrl);
    queryName = parsed.name;
  }
  const parts = [queryName, params.locationHint].map((s) => s.trim()).filter(Boolean);
  return parts.join(' ').trim();
}

async function searchPlacesWithGooglePlacesApi(params: {
  apiKey: string;
  textQuery: string;
}): Promise<{
  ok: boolean;
  status: number;
  candidates: AutoFillPlaceCandidate[];
  errorMessage?: string;
}> {
  const endpoint = 'https://places.googleapis.com/v1/places:searchText';
  const fieldMask = [
    'places.id',
    'places.displayName',
    'places.formattedAddress',
    'places.shortFormattedAddress',
    'places.addressComponents',
    'places.location',
    'places.googleMapsUri',
    'places.primaryType',
    'places.primaryTypeDisplayName',
    'places.types',
    'places.websiteUri',
  ].join(',');

  // Do not automatically retry 429/403/400 responses from Places API (New)
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': params.apiKey,
      'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      'X-Goog-FieldMask': fieldMask,
    },
    body: JSON.stringify({
      textQuery: params.textQuery,
      languageCode: 'tr',
      regionCode: 'TR',
      pageSize: 6,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    let message = `Google Places araması başarısız oldu (${response.status}).`;
    try {
      const errJson = (await response.json()) as {
        error?: { message?: string; status?: string };
      };
      const rawMsg = errJson?.error?.message || '';
      if (response.status === 429) {
        message = 'Google Places arama kotası aşıldı. Lütfen biraz sonra tekrar deneyin.';
      } else if (response.status === 403) {
        message = `Google Places API erişim hatası: ${rawMsg || 'Yetki veya API kısıtlaması.'}`;
      } else if (rawMsg) {
        message = rawMsg;
      }
    } catch {
      // keep default message
    }
    return { ok: false, status: response.status, candidates: [], errorMessage: message };
  }

  const data = (await response.json()) as { places?: GooglePlacesTextSearchPlace[] };
  const rawPlaces = Array.isArray(data.places) ? data.places : [];

  const candidates: AutoFillPlaceCandidate[] = [];
  for (const place of rawPlaces) {
    const cleanName = (place.displayName?.text || '').trim().slice(0, 100);
    if (!cleanName) continue;

    const locationArea = extractLocationAreaFromGooglePlace(place);
    const { category, cuisineTypes } = inferCategoryAndCuisinesFromGooglePlace(place);
    const address = (place.shortFormattedAddress || place.formattedAddress || '')
      .replace(/,\s*(Türkiye|Turkey)$/i, '')
      .trim()
      .slice(0, 140);
    const mapsUri =
      place.googleMapsUri && isAllowedGoogleMapsUrl(place.googleMapsUri)
        ? place.googleMapsUri.trim()
        : '';

    let promoUrl = '';
    if (place.websiteUri) {
      try {
        const u = new URL(place.websiteUri.trim());
        if ((u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.')) {
          promoUrl = u.toString().slice(0, 600);
        }
      } catch {
        promoUrl = '';
      }
    }

    const lat =
      typeof place.location?.latitude === 'number' && Number.isFinite(place.location.latitude)
        ? place.location.latitude
        : undefined;
    const lng =
      typeof place.location?.longitude === 'number' && Number.isFinite(place.location.longitude)
        ? place.location.longitude
        : undefined;

    candidates.push({
      placeId: place.id,
      name: cleanName,
      category,
      categoryLabel: (place.primaryTypeDisplayName?.text || '').trim().slice(0, 50) || undefined,
      address: address || undefined,
      locationArea,
      cuisineTypes,
      mapsUrl: mapsUri,
      promoUrl,
      noteSnippet: '',
      lat,
      lng,
    });
  }

  return { ok: true, status: 200, candidates };
}

function formatFriendlyGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return 'Otomatik mekân arama kotası şu an dolu (429). Biraz sonra tekrar deneyebilir veya bilgileri manuel girebilirsiniz.';
  }
  if (/403|PERMISSION_DENIED|API_KEY_INVALID|400/i.test(raw)) {
    return 'Sunucudaki arama anahtarı geçersiz veya yetkisiz görünüyor.';
  }
  return raw || 'Otomatik mekân araması başarısız oldu.';
}

const AUTOFILL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const AUTOFILL_CACHE_MAX_ENTRIES = 300;
const autoFillServerCache = new Map<
  string,
  { expiresAt: number; payload: Record<string, unknown> }
>();

function buildServerAutoFillCacheKey(params: {
  nameHint: string;
  mapsUrl: string;
  promoUrl: string;
  locationHint: string;
}): string {
  return JSON.stringify([
    params.nameHint.toLocaleLowerCase('tr'),
    params.mapsUrl,
    params.promoUrl,
    params.locationHint.toLocaleLowerCase('tr'),
  ]);
}

function readServerAutoFillCache(key: string): Record<string, unknown> | null {
  const entry = autoFillServerCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    autoFillServerCache.delete(key);
    return null;
  }
  return entry.payload;
}

function writeServerAutoFillCache(key: string, payload: Record<string, unknown>): void {
  if (autoFillServerCache.size >= AUTOFILL_CACHE_MAX_ENTRIES) {
    const oldestKey = autoFillServerCache.keys().next().value;
    if (oldestKey !== undefined) {
      autoFillServerCache.delete(oldestKey);
    }
  }
  autoFillServerCache.set(key, {
    expiresAt: Date.now() + AUTOFILL_CACHE_TTL_MS,
    payload,
  });
}

export async function handleAutofillPlace(
  req: UnifiedRequest,
  res: UnifiedResponse
): Promise<void> {
  const googleMapsApiKey =
    process.env.GOOGLE_MAPS_API_KEY?.trim() || process.env.VITE_GOOGLE_MAPS_API_KEY?.trim() || '';
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';

  if (!googleMapsApiKey && !geminiApiKey) {
    sendJson(res, 503, {
      error:
        'Otomatik mekân arama anahtarı sunucuda tanımlı değil. Sunucu ortam değişkenlerine GOOGLE_MAPS_API_KEY veya GEMINI_API_KEY ekleyin.',
    });
    return;
  }

  const body = await readJsonBody<{
    name?: unknown;
    mapsUrl?: unknown;
    promoUrl?: unknown;
    locationHint?: unknown;
    descriptionHint?: unknown;
    knownRegions?: unknown;
  }>(req);

  const nameHint = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
  const mapsUrl = typeof body.mapsUrl === 'string' ? body.mapsUrl.trim().slice(0, 600) : '';
  const promoUrl = typeof body.promoUrl === 'string' ? body.promoUrl.trim().slice(0, 600) : '';
  const locationHint =
    typeof body.locationHint === 'string' ? body.locationHint.trim().slice(0, 120) : '';
  const descriptionHint =
    typeof body.descriptionHint === 'string' ? body.descriptionHint.trim().slice(0, 300) : '';
  const knownRegions = Array.isArray(body.knownRegions)
    ? body.knownRegions
        .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
        .slice(0, 15)
    : [];

  if (nameHint.length < 2 && !mapsUrl && !promoUrl) {
    sendJson(res, 400, { error: 'Arama için mekân adı, Harita linki veya Instagram linki girin.' });
    return;
  }

  const cacheKey = buildServerAutoFillCacheKey({
    nameHint,
    mapsUrl,
    promoUrl,
    locationHint,
  });
  const cachedPayload = readServerAutoFillCache(cacheKey);
  if (cachedPayload) {
    sendJson(res, 200, cachedPayload);
    return;
  }

  const textQuery = buildSearchQueryText({ nameHint, locationHint, mapsUrl });
  let placesErrorMessage = '';

  // 1) Primary: Google Maps Places API (New) Text Search (fast, returns multiple verified places)
  if (googleMapsApiKey && textQuery.length >= 2) {
    try {
      const placesResult = await searchPlacesWithGooglePlacesApi({
        apiKey: googleMapsApiKey,
        textQuery,
      });

      if (placesResult.ok) {
        if (placesResult.candidates.length > 0) {
          const primary = placesResult.candidates[0];
          const okPayload = {
            found: true,
            provider: 'google_places',
            candidates: placesResult.candidates,
            ...primary,
          };
          writeServerAutoFillCache(cacheKey, okPayload);
          sendJson(res, 200, okPayload);
          return;
        }
        // Places API succeeded with 0 matches; let Gemini search if available, otherwise return not found
        if (!geminiApiKey) {
          const notFoundPayload = { found: false, provider: 'google_places', candidates: [] };
          writeServerAutoFillCache(cacheKey, notFoundPayload);
          sendJson(res, 200, notFoundPayload);
          return;
        }
      } else {
        placesErrorMessage = placesResult.errorMessage || '';
      }
    } catch {
      placesErrorMessage = 'Google Places bağlantısı zaman aşımına uğradı.';
    }
  }

  // 2) Secondary / Fallback: Gemini with Google Search grounding (supports social/URL lookups & multi-candidate)
  if (!geminiApiKey) {
    sendJson(res, 502, {
      error:
        placesErrorMessage ||
        'Google Places araması tamamlanamadı ve yedek GEMINI_API_KEY tanımlı değil.',
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const promptParts = [
      'Sen Türkiye ağırlıklı bir yeme-içme ve mekân rehberi için gerçek mekân bilgisi doğrulayıcı asistanısın.',
      'Kullanıcının girdiği ipuçlarını Google Arama ile araştır ve eşleşen gerçek, doğrulanmış mekânları (birden fazla şube veya benzer isimli farklı mekân varsa en fazla 5 adede kadar) listele.',
      'Kesinlikle uydurma link, uydurma adres veya tahminî Instagram/Google Harita adresi üretme; emin olmadığın alanı boş ("") bırak.',
      '',
      'Girdi ipuçları:',
      nameHint ? `- Mekân adı: ${nameHint}` : '',
      mapsUrl ? `- Google Haritalar linki: ${mapsUrl}` : '',
      promoUrl ? `- Sosyal medya / web linki: ${promoUrl}` : '',
      locationHint ? `- Bölge ipucu: ${locationHint}` : '',
      descriptionHint ? `- Açıklama/biyografi ipucu: ${descriptionHint}` : '',
      knownRegions.length > 0 ? `- Kullanıcının sık kullandığı bölgeler: ${knownRegions.join(', ')}` : '',
      '',
      'İzin verilen category değerleri (sadece birini seç veya boş bırak):',
      'restaurant (Restoran), esnaf (Lokanta/Esnaf), cafe (Kafe), pastane (Pastane/Tatlıcı), bufe (Büfe/Sokak Lezzeti/Kokoreç/Kumru), bar (Bar/Pub), bakery (Tatlı & Fırın), bistro (Bistro/Meyhane/Ocakbaşı), hamburger (Hamburger Restoranı/Burgerci), kasap (Kasap/Et Satış & Izgara), sarkuteri (Şarküteri/Kahvaltılık/Meze), isletme (Genel İşletme).',
      '',
      'Öncelikli cuisineTypes etiketleri (uygunsa bunlardan 1-4 tane seç, gerekirse kısa Türkçe yemek adı ekle):',
      'Kebap, Köfte, Et, Tavuk, Çiğ Köfte, Kokoreç, Hamburger, Balık & Deniz Ürünleri, Döner & İskender, Lahmacun & Pide, Pizza, Ev Yemeği, Kahve & Tatlı, Kahvaltı, Sokak Lezzetleri.',
      '',
      'SADECE aşağıdaki şemada geçerli tek bir JSON nesnesi döndür, başka hiçbir metin yazma:',
      '{',
      '  "found": true veya false,',
      '  "candidates": [',
      '    {',
      '      "name": "Mekânın gerçek resmi adı (en fazla 100 karakter)",',
      '      "category": "restaurant|esnaf|cafe|bakery|bistro|bufe|bar|pastane|hamburger|kasap|sarkuteri|isletme veya boş string",',
      '      "address": "Kısa açık adres veya mahalle/cadde bilgisi (en fazla 120 karakter)",',
      '      "locationArea": "Semt/İlçe, Şehir (ör. Bostanlı, Karşıyaka veya Kadıköy, İstanbul)",',
      '      "cuisineTypes": ["Etiket1", "Etiket2"],',
      '      "mapsUrl": "Bulunan gerçek Google Haritalar linki veya boş string",',
      '      "promoUrl": "Bulunan resmi Instagram veya web sitesi linki veya boş string",',
      '      "noteSnippet": "Mekânın öne çıkan yemeği/özelliği hakkında tek kısa Türkçe cümle veya boş string"',
      '    }',
      '  ]',
      '}',
    ]
      .filter(Boolean)
      .join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: promptParts,
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const rawText = (response.text ?? '').trim();
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      sendJson(res, 200, { found: false, provider: 'gemini', candidates: [] });
      return;
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      found?: boolean;
      candidates?: Array<{
        name?: string;
        category?: string;
        address?: string;
        locationArea?: string;
        cuisineTypes?: unknown;
        mapsUrl?: string;
        promoUrl?: string;
        noteSnippet?: string;
      }>;
      name?: string;
      category?: string;
      address?: string;
      locationArea?: string;
      cuisineTypes?: unknown;
      mapsUrl?: string;
      promoUrl?: string;
      noteSnippet?: string;
    };

    const rawList = Array.isArray(parsed.candidates) && parsed.candidates.length > 0
      ? parsed.candidates.slice(0, 5)
      : parsed.found && parsed.name
        ? [parsed]
        : [];

    if (!parsed.found || rawList.length === 0) {
      sendJson(res, 200, { found: false, provider: 'gemini', candidates: [] });
      return;
    }

    const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    let groundedMapsUrl = '';
    let groundedInstagramUrl = '';
    for (const chunk of groundingChunks) {
      const uri = chunk?.web?.uri;
      if (!uri) continue;
      if (!groundedMapsUrl && isAllowedGoogleMapsUrl(uri)) groundedMapsUrl = uri;
      if (!groundedInstagramUrl && /^https?:\/\/(?:www\.)?instagram\.com\/[^/?#]+/i.test(uri)) {
        groundedInstagramUrl = uri;
      }
    }

    const candidates: AutoFillPlaceCandidate[] = [];
    for (let i = 0; i < rawList.length; i += 1) {
      const item = rawList[i];
      const cleanName = typeof item.name === 'string' ? item.name.trim().slice(0, 100) : '';
      if (!cleanName) continue;

      const cleanCategory =
        typeof item.category === 'string' && ALLOWED_PLACE_CATEGORIES.has(item.category.trim())
          ? item.category.trim()
          : '';
      const cleanAddress =
        typeof item.address === 'string' ? item.address.trim().slice(0, 140) : '';
      const cleanLocationArea =
        typeof item.locationArea === 'string' ? item.locationArea.trim().slice(0, 80) : '';
      const cleanCuisines = Array.isArray(item.cuisineTypes)
        ? item.cuisineTypes
            .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
            .map((entry) => entry.trim().slice(0, 40))
            .slice(0, 6)
        : [];

      const candidateMaps = typeof item.mapsUrl === 'string' ? item.mapsUrl.trim() : '';
      const validMapsUrl = isAllowedGoogleMapsUrl(candidateMaps)
        ? candidateMaps
        : i === 0
          ? groundedMapsUrl
          : '';

      let validPromoUrl = '';
      const candidatePromo = typeof item.promoUrl === 'string' ? item.promoUrl.trim() : '';
      if (candidatePromo) {
        try {
          const u = new URL(candidatePromo);
          if ((u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.')) {
            validPromoUrl = u.toString().slice(0, 600);
          }
        } catch {
          validPromoUrl = '';
        }
      }
      if (!validPromoUrl && i === 0 && groundedInstagramUrl) {
        validPromoUrl = groundedInstagramUrl.slice(0, 600);
      }

      const noteSnippet =
        typeof item.noteSnippet === 'string' ? item.noteSnippet.trim().slice(0, 220) : '';

      let lat: number | undefined;
      let lng: number | undefined;
      if (!mapsUrl && i === 0 && cleanLocationArea) {
        const geo = await geocodePlaceCoords(`${cleanName} ${cleanLocationArea}`);
        if (geo) {
          lat = geo.lat;
          lng = geo.lng;
        }
      }

      candidates.push({
        name: cleanName,
        category: cleanCategory,
        address: cleanAddress || undefined,
        locationArea: cleanLocationArea,
        cuisineTypes: cleanCuisines,
        mapsUrl: validMapsUrl,
        promoUrl: validPromoUrl,
        noteSnippet,
        lat,
        lng,
      });
    }

    if (candidates.length === 0) {
      const emptyPayload = { found: false, provider: 'gemini', candidates: [] };
      writeServerAutoFillCache(cacheKey, emptyPayload);
      sendJson(res, 200, emptyPayload);
      return;
    }

    const okPayload = {
      found: true,
      provider: 'gemini',
      candidates,
      ...candidates[0],
    };
    writeServerAutoFillCache(cacheKey, okPayload);
    sendJson(res, 200, okPayload);
  } catch (err) {
    const friendly = formatFriendlyGeminiError(err);
    const message = placesErrorMessage ? `${placesErrorMessage} (${friendly})` : friendly;
    sendJson(res, 502, { error: message });
  }
}
