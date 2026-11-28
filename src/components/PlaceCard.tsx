import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  Camera,
  Check,
  CheckCircle2,
  Coffee,
  Croissant,
  Eye,
  EyeOff,
  Flame,
  Loader2,
  MapPin,
  Share2,
  Star,
  Store,
  Trash2,
  Utensils,
  Wine,
} from 'lucide-react';
import { PriceRatingDisplay } from './PriceRating';
import { PromoPlatformIcon } from './PromoPlatformIcon';
import { formatDistanceLabel, getPromoPlatformLabel } from '../lib/mapsLink';
import { isLocalDeviceRecord, type CloudActor } from '../lib/placeRepository';
import { CATEGORY_LABELS, type PlaceCategory, type PlaceItem } from '../types/place';

export interface PlaceCardProps {
  place: PlaceItem;
  distanceKm: number | null;
  actor: CloudActor | null;
  activeStatusFilter: 'visited' | 'wishlist' | 'hidden';
  isMyReviewed: boolean;
  isMarkedWishlist: boolean;
  isHidden: boolean;
  isTogglingWishlist: boolean;
  onOpenDetail: (place: PlaceItem) => void;
  onToggleWishlist: (place: PlaceItem) => void;
  onToggleHidden: (placeId: string, hide: boolean) => void;
  onShare: (place: PlaceItem) => void;
  onDelete: (placeId: string, isWishlist: boolean) => void;
}

function renderCardStars(avgRating: number) {
  const rounded = Math.round(avgRating);
  return (
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span
        className="inline-flex items-center gap-0.5"
        aria-label={`${avgRating.toFixed(1)} yıldız`}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            className={`w-3.5 h-3.5 ${
              n <= rounded ? 'fill-amber-500 text-amber-500' : 'text-slate-300'
            }`}
          />
        ))}
      </span>
      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
        {avgRating.toFixed(1)}
      </span>
    </div>
  );
}

function CategoryIllustration({
  category,
  className,
}: {
  category: PlaceCategory;
  className?: string;
}) {
  switch (category) {
    case 'cafe':
      return <Coffee className={className} />;
    case 'pastane':
    case 'bakery':
      return <Croissant className={className} />;
    case 'bar':
      return <Wine className={className} />;
    case 'bufe':
      return <Flame className={className} />;
    case 'esnaf':
      return <Store className={className} />;
    case 'restaurant':
    case 'bistro':
    default:
      return <Utensils className={className} />;
  }
}

export const PlaceCard: React.FC<PlaceCardProps> = ({
  place,
  distanceKm,
  actor,
  activeStatusFilter,
  isMyReviewed,
  isMarkedWishlist,
  isHidden,
  isTogglingWishlist,
  onOpenDetail,
  onToggleWishlist,
  onToggleHidden,
  onShare,
  onDelete,
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [place.coverImage]);

  const isWishlist = place.visitStatus === 'wishlist' && place.reviewCount === 0;
  const canToggleAsWishlist = !isMyReviewed;
  const canDeletePlace = actor
    ? place.ownerId === actor.uid
    : isLocalDeviceRecord(place.ownerId);

  const hasLink = Boolean(place.mapsUrl && /^https?:\/\//i.test(place.mapsUrl));
  const hasPromoLink = Boolean(place.promoUrl && /^https?:\/\//i.test(place.promoUrl));
  const promoPlatform =
    hasPromoLink && place.promoUrl ? getPromoPlatformLabel(place.promoUrl) : null;

  const hasPhoto = Boolean(place.coverImage && !imgError);

  // Transparent pastel surface tone based on status:
  // Hidden -> Transparent Pastel Gray
  // Wishlist (Gidilecekler) -> Transparent Pastel Orange
  // Visited (Gidilenler) -> Transparent Pastel Blue
  const visualTone: 'hidden' | 'wishlist' | 'visited' = isHidden || activeStatusFilter === 'hidden'
    ? 'hidden'
    : isWishlist || activeStatusFilter === 'wishlist' || (isMarkedWishlist && !isMyReviewed)
      ? 'wishlist'
      : 'visited';

  const cardSurfaceClass =
    visualTone === 'hidden'
      ? 'bg-slate-400/12 border-slate-300/80 hover:bg-slate-400/[0.17] hover:border-slate-400/80'
      : visualTone === 'wishlist'
        ? 'bg-orange-500/10 border-orange-300/75 hover:bg-orange-500/[0.15] hover:border-orange-400/85'
        : 'bg-sky-500/10 border-sky-300/75 hover:bg-sky-500/[0.15] hover:border-sky-400/85';

  const placeholderSurfaceClass =
    visualTone === 'hidden'
      ? 'from-slate-200/70 via-slate-100/80 to-slate-200/50 text-slate-500'
      : visualTone === 'wishlist'
        ? 'from-orange-100/75 via-amber-50/75 to-orange-200/45 text-orange-700'
        : 'from-sky-100/75 via-cyan-50/70 to-sky-200/45 text-sky-700';

  const statusTextClass =
    visualTone === 'hidden'
      ? 'text-slate-700'
      : visualTone === 'wishlist'
        ? 'text-orange-800'
        : 'text-sky-800';

  const statusLabel =
    visualTone === 'hidden' ? 'Gizli' : visualTone === 'wishlist' ? 'Gidilecek' : 'Gidildi';

  const cornerIconBadgeClass =
    visualTone === 'hidden'
      ? 'bg-slate-600/90 text-white border-white/45'
      : visualTone === 'wishlist'
        ? 'bg-orange-500/95 text-white border-white/60'
        : 'bg-sky-600/95 text-white border-white/60';

  const formattedDate = new Date(place.updatedAt).toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });

  return (
    <article
      className={`relative group rounded-2xl border overflow-hidden flex flex-col transition-colors duration-200 shadow-2xs ${cardSurfaceClass}`}
    >
      {/* Corner Status Icon */}
      <div
        title={statusLabel}
        aria-label={`Durum: ${statusLabel}`}
        className={`pointer-events-none absolute top-3 right-3 z-10 w-9 h-9 rounded-xl border shadow-sm backdrop-blur-md flex items-center justify-center ${cornerIconBadgeClass}`}
      >
        {visualTone === 'hidden' ? (
          <EyeOff className="w-5 h-5" />
        ) : visualTone === 'wishlist' ? (
          <Bookmark className="w-5 h-5 fill-white/25" />
        ) : (
          <Check className="w-5 h-5 stroke-[2.75]" />
        )}
      </div>

      {/* Photo Showcase / Compact Category Header */}
      <button
        type="button"
        onClick={() => onOpenDetail(place)}
        aria-label={`${place.name} detaylarını aç`}
        className="relative w-full text-left overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600 cursor-pointer"
      >
        {hasPhoto ? (
          <div className="relative aspect-[16/9] w-full bg-slate-900/5 overflow-hidden">
            <img
              src={place.coverImage}
              alt={place.name}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setImgError(true)}
              className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                visualTone === 'hidden' ? 'grayscale-[40%] opacity-85' : ''
              }`}
            />
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/55 via-slate-950/15 to-transparent"
              aria-hidden="true"
            />
            <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px] font-medium text-white/95">
              <span className="truncate drop-shadow-xs">
                {place.locationArea || CATEGORY_LABELS[place.category]}
              </span>
              {distanceKm !== null && (
                <span className="font-mono tabular-nums shrink-0 drop-shadow-xs">
                  {formatDistanceLabel(distanceKm)}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div
            className={`relative h-24 w-full bg-gradient-to-br ${placeholderSurfaceClass} pl-4 pr-14 flex items-center justify-between gap-3 border-b border-slate-900/5`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-white/75 border border-white/80 shadow-2xs flex items-center justify-center shrink-0">
                <CategoryIllustration category={place.category} className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800 truncate">
                  {CATEGORY_LABELS[place.category]}
                </p>
                <p className="text-[11px] text-slate-600/90 inline-flex items-center gap-1 mt-0.5">
                  <Camera className="w-3 h-3 shrink-0" />
                  <span>Fotoğraf eklemek için dokunun</span>
                </p>
              </div>
            </div>
            {distanceKm !== null && (
              <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums shrink-0">
                {formatDistanceLabel(distanceKm)}
              </span>
            )}
          </div>
        )}
      </button>

      {/* Card Content */}
      <div className="p-4 flex-1 flex flex-col gap-2.5">
        {/* Quiet 1-line Status & Category Kicker */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className={`inline-flex items-center gap-1.5 font-semibold min-w-0 ${statusTextClass}`}>
            {visualTone === 'hidden' ? (
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
            ) : visualTone === 'wishlist' ? (
              <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="whitespace-nowrap">{statusLabel}</span>
            <span className="text-slate-400 font-normal" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-600 font-medium truncate">
              {CATEGORY_LABELS[place.category]}
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
            {formattedDate}
          </span>
        </div>

        {/* Place Title */}
        <button
          type="button"
          onClick={() => onOpenDetail(place)}
          className="text-left focus-visible:outline-none group/title"
        >
          <h3 className="font-display text-lg font-bold text-slate-900 leading-snug line-clamp-1 group-hover/title:text-emerald-800 transition-colors">
            {place.name}
          </h3>
        </button>

        {/* Rating & Price Row */}
        <div className="flex items-center justify-between gap-2 min-h-[22px]">
          {isWishlist ? (
            <button
              type="button"
              onClick={() => onOpenDetail(place)}
              className="text-xs font-medium text-orange-800 hover:underline text-left"
            >
              Henüz puanlanmadı · Gidildi olarak işaretle
            </button>
          ) : (
            <>
              <div className="inline-flex items-center gap-2 min-w-0">
                {renderCardStars(place.avgRating)}
                {place.reviewCount > 1 && (
                  <span className="text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                    ({place.reviewCount} yorum)
                  </span>
                )}
              </div>
              <PriceRatingDisplay rating={place.avgPriceRating} count={place.priceRatingCount} />
            </>
          )}
        </div>

        {/* Product & Location Unboxed Metadata */}
        <div className="space-y-1 text-xs text-slate-700">
          <div className="flex items-center gap-1.5 min-w-0">
            {place.cuisineTypes.length > 0 ? (
              <p className="font-medium text-slate-800 truncate">
                {place.cuisineTypes.join(' · ')}
              </p>
            ) : (
              <button
                type="button"
                onClick={() => onOpenDetail(place)}
                className="text-xs font-medium text-emerald-800 hover:underline"
              >
                + Ürün çeşidi ekle
              </button>
            )}
          </div>

          {(place.locationArea || distanceKm !== null) && (
            <div className="flex items-center gap-1.5 text-slate-600 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="truncate">
                {place.locationArea || 'Konum'}
                {distanceKm !== null ? ` · ${formatDistanceLabel(distanceKm)}` : ''}
              </span>
            </div>
          )}
        </div>

        {/* Latest Comment Preview */}
        <button
          type="button"
          onClick={() => onOpenDetail(place)}
          className="text-left focus-visible:outline-none"
        >
          <p className="text-[13px] text-slate-700 leading-relaxed line-clamp-2">
            {place.latestComment ||
              (isWishlist
                ? 'Detayları görmek, puanlamak veya yorum bırakmak için dokunun.'
                : 'İlk yorumunuzu eklemek için dokunun.')}
          </p>
        </button>

        {/* Author */}
        <p className="text-[11px] text-slate-500 truncate">
          Ekleyen: {place.authorName}
          {actor && place.ownerId === actor.uid ? ' (Siz)' : ''}
          {actor && place.ownerId !== actor.uid && isMyReviewed && (
            <span className="text-emerald-800 font-semibold"> · Değerlendirdiniz</span>
          )}
        </p>

        {/* Action Bar */}
        <div className="pt-2.5 mt-auto border-t border-slate-900/10 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            {hasLink ? (
              <a
                href={place.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Lokasyonu Haritada Aç"
                aria-label={`${place.name} - Lokasyonu haritada aç`}
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-slate-900/10 bg-white/85 text-emerald-800 hover:bg-white transition-colors"
              >
                <MapPin className="w-4 h-4" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => onOpenDetail(place)}
                className="min-h-[38px] px-2.5 rounded-xl border border-slate-900/10 bg-white/70 text-[11px] font-medium text-slate-600 hover:bg-white hover:text-emerald-800 transition-colors whitespace-nowrap"
              >
                + Harita
              </button>
            )}

            {hasPromoLink && place.promoUrl && (
              <a
                href={place.promoUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={promoPlatform ? `${promoPlatform} bağlantısını aç` : 'Web bağlantısını aç'}
                aria-label={
                  promoPlatform
                    ? `${place.name} - ${promoPlatform} bağlantısını aç`
                    : `${place.name} - bağlantıyı aç`
                }
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-slate-900/10 bg-white/85 hover:bg-white transition-colors"
              >
                <PromoPlatformIcon url={place.promoUrl} className="w-4 h-4" />
              </a>
            )}

            <button
              type="button"
              onClick={() => onShare(place)}
              title="Paylaş"
              aria-label={`${place.name} mekânını paylaş`}
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-slate-900/10 bg-white/85 text-slate-600 hover:text-emerald-800 hover:bg-white transition-colors"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            {canToggleAsWishlist && (
              <button
                type="button"
                disabled={isTogglingWishlist}
                onClick={() => onToggleWishlist(place)}
                title={
                  isMarkedWishlist
                    ? 'Gitmek İstiyorum listemde — kaldırmak için tıklayın'
                    : 'Bu mekanı Gitmek İstiyorum listeme ekle'
                }
                aria-label={
                  isMarkedWishlist
                    ? `${place.name} kaydını Gitmek İstiyorum listemden çıkar`
                    : `${place.name} kaydını Gitmek İstiyorum olarak işaretle`
                }
                className={`min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap disabled:opacity-50 ${
                  isMarkedWishlist
                    ? 'bg-orange-500/15 text-orange-900 border-orange-300 hover:bg-orange-500/25'
                    : 'bg-white/85 text-slate-700 border-slate-900/10 hover:text-orange-800 hover:bg-white'
                }`}
              >
                {isTogglingWishlist ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-700" />
                ) : isMarkedWishlist ? (
                  <BookmarkCheck className="w-3.5 h-3.5 text-orange-700" />
                ) : (
                  <BookmarkPlus className="w-3.5 h-3.5 text-orange-700" />
                )}
                <span>{isMarkedWishlist ? 'Listemde' : 'Gideceğim'}</span>
              </button>
            )}

            {actor && (isMarkedWishlist || isHidden) && (
              <button
                type="button"
                onClick={() => onToggleHidden(place.id, !isHidden)}
                title={
                  isHidden
                    ? 'Gitmek İstiyorum listemde tekrar göster'
                    : 'Gitmek İstiyorum listemde gizle'
                }
                aria-label={
                  isHidden ? `${place.name} kaydını göster` : `${place.name} kaydını gizle`
                }
                className={`min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                  isHidden
                    ? 'bg-white/90 text-emerald-800 border-emerald-300 hover:bg-white'
                    : 'bg-white/85 text-slate-600 border-slate-900/10 hover:bg-white'
                }`}
              >
                {isHidden ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>Göster</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Gizle</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenDetail(place)}
              className="min-h-[38px] px-3 py-1 rounded-xl border border-slate-900/10 bg-white/90 text-xs font-semibold text-slate-800 hover:bg-white hover:text-emerald-800 transition-colors whitespace-nowrap"
            >
              {isWishlist ? 'Detay / Puanla' : 'Detay'}
            </button>

            {canDeletePlace && (
              <button
                type="button"
                onClick={() => onDelete(place.id, isWishlist)}
                aria-label={`${place.name} kaydını sil`}
                title="Kaydı Sil"
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-500/10 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};
