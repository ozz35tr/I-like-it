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
  Receipt,
  Share2,
  Star,
  Store,
  ThumbsUp,
  Trash2,
  Users,
  Utensils,
  Wine,
} from 'lucide-react';
import { PriceRatingDisplay } from './PriceRating';
import { PromoPlatformIcon } from './PromoPlatformIcon';
import { formatDistanceLabel, getPromoPlatformLabel } from '../lib/mapsLink';
import { isLocalDeviceRecord, type CloudActor } from '../lib/placeRepository';
import { getCategoryLabel, type PlaceCategory, type PlaceItem } from '../types/place';

export interface PlaceCardProps {
  place: PlaceItem;
  distanceKm: number | null;
  actor: CloudActor | null;
  activeStatusFilter: 'visited' | 'wishlist' | 'hidden';
  isMyReviewed: boolean;
  isMarkedWishlist: boolean;
  isHidden: boolean;
  isTogglingWishlist: boolean;
  likedByMe: boolean;
  isLiking: boolean;
  onOpenDetail: (place: PlaceItem, options?: { openReviewForm?: boolean }) => void;
  onToggleWishlist: (place: PlaceItem) => void;
  onToggleHidden: (placeId: string, hide: boolean) => void;
  onToggleLike: (place: PlaceItem) => void;
  onShare: (place: PlaceItem) => void;
  onDelete: (placeId: string, isWishlist: boolean) => void;
}

function renderCardStars(avgRating: number) {
  const rounded = Math.round(avgRating);
  return (
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
      <span
        className="inline-flex items-center gap-0.5 shrink-0"
        aria-label={`${avgRating.toFixed(1)} yıldız`}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            className={`w-3.5 h-3.5 shrink-0 ${
              n <= rounded
                ? 'fill-amber-500 text-amber-500 dark:fill-amber-400 dark:text-amber-400'
                : 'text-slate-300 dark:text-zinc-600'
            }`}
          />
        ))}
      </span>
      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-zinc-100 tabular-nums shrink-0">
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
  const lower = (category || '').toLocaleLowerCase('tr');
  if (lower === 'cafe') {
    return <Coffee className={className} />;
  }
  if (lower === 'pastane' || lower === 'bakery') {
    return <Croissant className={className} />;
  }
  if (lower === 'bar') {
    return <Wine className={className} />;
  }
  if (lower === 'bufe' || lower === 'hamburger' || lower.includes('hamburger')) {
    return <Flame className={className} />;
  }
  if (
    lower === 'esnaf' ||
    lower === 'kasap' ||
    lower === 'sarkuteri' ||
    lower === 'şarküteri' ||
    lower === 'isletme' ||
    lower === 'işletme'
  ) {
    return <Store className={className} />;
  }
  return <Utensils className={className} />;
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
  likedByMe,
  isLiking,
  onOpenDetail,
  onToggleWishlist,
  onToggleHidden,
  onToggleLike,
  onShare,
  onDelete,
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [place.coverImage]);

  const isWishlist = place.visitStatus === 'wishlist' && place.reviewCount === 0;
  const visitorCount = !isWishlist
    ? place.visitorCount ?? (place.reviewCount > 0 ? 1 : 0)
    : 0;
  const likeCount = place.likeCount ?? 0;
  const canShowLikeButton = !isWishlist && place.reviewCount > 0 && !isLocalDeviceRecord(place.ownerId);
  const isSelfOnlyCard = Boolean(actor && place.ownerId === actor.uid && place.reviewCount <= 1);
  const canToggleAsWishlist = Boolean(actor) && !isMyReviewed;
  const canDeletePlace = actor
    ? place.ownerId === actor.uid
    : isLocalDeviceRecord(place.ownerId);

  const hasLink = Boolean(place.mapsUrl && /^https?:\/\//i.test(place.mapsUrl));
  const hasPromoLink = Boolean(place.promoUrl && /^https?:\/\//i.test(place.promoUrl));
  const promoPlatform =
    hasPromoLink && place.promoUrl ? getPromoPlatformLabel(place.promoUrl) : null;

  const hasPhoto = Boolean(place.coverImage && !imgError);
  const categoryLabel = getCategoryLabel(place.category);

  // Neutral stone/slate surface when logged out OR when logged-in user has not claimed the place yet.
  // Personal transparent pastel tones only appear when logged in for the user's own statuses:
  // Hidden -> Transparent Pastel Gray
  // Wishlist (Gidilecekler) -> Transparent Pastel Orange
  // Visited (Gittiklerim) -> Transparent Pastel Blue
  const visualTone: 'neutral' | 'hidden' | 'wishlist' | 'visited' = !actor
    ? 'neutral'
    : isHidden || activeStatusFilter === 'hidden'
      ? 'hidden'
      : activeStatusFilter === 'wishlist' || (isMarkedWishlist && !isMyReviewed)
        ? 'wishlist'
        : isMyReviewed
          ? 'visited'
          : 'neutral';

  const cardSurfaceClass =
    visualTone === 'hidden'
      ? 'bg-slate-400/12 border-slate-300/80 hover:bg-slate-400/[0.17] hover:border-slate-400/80 dark:bg-zinc-400/[0.11] dark:border-zinc-500/40 dark:hover:bg-zinc-400/[0.16] dark:hover:border-zinc-400/55 theme-gray:bg-slate-950/35 theme-gray:border-slate-400/35 theme-gray:border-dashed theme-gray:hover:bg-slate-950/45 theme-gray:hover:border-slate-300/50'
      : visualTone === 'wishlist'
        ? 'bg-orange-500/10 border-orange-300/75 hover:bg-orange-500/[0.15] hover:border-orange-400/85 dark:bg-orange-500/[0.13] dark:border-orange-400/35 dark:hover:bg-orange-500/[0.19] dark:hover:border-orange-400/55 theme-gray:bg-orange-400/[0.15] theme-gray:border-orange-300/40 theme-gray:hover:bg-orange-400/[0.21] theme-gray:hover:border-orange-300/60'
        : visualTone === 'visited'
          ? 'bg-sky-500/10 border-sky-300/75 hover:bg-sky-500/[0.15] hover:border-sky-400/85 dark:bg-sky-500/[0.13] dark:border-sky-400/35 dark:hover:bg-sky-500/[0.19] dark:hover:border-sky-400/55 theme-gray:bg-sky-400/[0.15] theme-gray:border-sky-300/40 theme-gray:hover:bg-sky-400/[0.21] theme-gray:hover:border-sky-300/60'
          : 'bg-stone-100/75 border-stone-200/95 hover:bg-stone-100 hover:border-stone-300 dark:bg-zinc-900/85 dark:border-zinc-800 dark:hover:bg-zinc-900 dark:hover:border-zinc-700 theme-gray:bg-white/[0.06] theme-gray:border-white/15 theme-gray:hover:bg-white/[0.1] theme-gray:hover:border-white/25';

  const placeholderSurfaceClass =
    visualTone === 'hidden'
      ? 'from-slate-200/70 via-slate-100/80 to-slate-200/50 text-slate-500 dark:from-zinc-800/70 dark:via-zinc-800/45 dark:to-zinc-900/70 dark:text-zinc-300 theme-gray:from-slate-900/55 theme-gray:via-slate-800/45 theme-gray:to-slate-900/60'
      : visualTone === 'wishlist'
        ? 'from-orange-100/75 via-amber-50/75 to-orange-200/45 text-orange-700 dark:from-orange-950/65 dark:via-amber-950/40 dark:to-orange-900/35 dark:text-orange-300'
        : visualTone === 'visited'
          ? 'from-sky-100/75 via-cyan-50/70 to-sky-200/45 text-sky-700 dark:from-sky-950/65 dark:via-cyan-950/40 dark:to-sky-900/35 dark:text-sky-300'
          : 'from-stone-200/75 via-stone-100/80 to-stone-200/45 text-stone-600 dark:from-zinc-800/80 dark:via-zinc-800/50 dark:to-zinc-900/75 dark:text-zinc-300 theme-gray:from-white/[0.09] theme-gray:via-white/[0.05] theme-gray:to-white/[0.02] theme-gray:text-zinc-200';

  const statusTextClass =
    visualTone === 'hidden'
      ? 'text-slate-700 dark:text-zinc-300'
      : visualTone === 'wishlist'
        ? 'text-orange-800 dark:text-orange-300'
        : visualTone === 'visited'
          ? 'text-sky-800 dark:text-sky-300'
          : 'text-stone-700 dark:text-zinc-200';

  const statusLabel =
    visualTone === 'hidden'
      ? 'Gizli'
      : visualTone === 'wishlist'
        ? 'Gidilecek'
        : visualTone === 'visited'
          ? 'Gidildi'
          : '';

  const cornerIconBadgeClass =
    visualTone === 'hidden'
      ? 'bg-slate-600/90 text-white border-white/45 dark:bg-zinc-700/90 dark:border-white/20'
      : visualTone === 'wishlist'
        ? 'bg-orange-500/95 text-white border-white/60 dark:border-white/25'
        : 'bg-sky-600/95 text-white border-white/60 dark:border-white/25';

  const formattedDate = new Date(place.updatedAt).toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });

  return (
    <article
      className={`relative group rounded-2xl border overflow-hidden flex flex-col transition-colors duration-200 shadow-2xs ${cardSurfaceClass}`}
    >
      {/* Corner Status Icon (only shown for the logged-in user's own card statuses) */}
      {visualTone !== 'neutral' && (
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
      )}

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
                {place.locationArea || categoryLabel}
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
            className={`relative min-h-[84px] py-3 w-full bg-gradient-to-br ${placeholderSurfaceClass} pl-4 ${
              visualTone !== 'neutral' ? 'pr-16' : 'pr-4'
            } flex items-center border-b border-slate-900/5 dark:border-white/10`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-white/75 dark:bg-white/10 border border-white/80 dark:border-white/15 shadow-2xs flex items-center justify-center shrink-0">
                <CategoryIllustration category={place.category} className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800 dark:text-zinc-100 truncate">
                  {categoryLabel}
                </p>
                <p className="text-[11px] text-slate-600/90 dark:text-zinc-300/90 flex items-center gap-1 mt-0.5 min-w-0">
                  <Camera className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    {actor || canDeletePlace
                      ? 'Fotoğraf eklemek için dokunun'
                      : 'Fotoğraflar ve detaylar için dokunun'}
                  </span>
                </p>
              </div>
            </div>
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
            ) : visualTone === 'visited' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CategoryIllustration category={place.category} className="w-3.5 h-3.5 shrink-0" />
            )}
            {visualTone !== 'neutral' ? (
              <>
                <span className="whitespace-nowrap">{statusLabel}</span>
                <span className="text-slate-400 dark:text-zinc-500 font-normal" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-600 dark:text-zinc-300 font-medium truncate">
                  {categoryLabel}
                </span>
              </>
            ) : (
              <span className="font-medium truncate">
                {categoryLabel}
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums shrink-0">
            {formattedDate}
          </span>
        </div>

        {/* Place Title */}
        <button
          type="button"
          onClick={() => onOpenDetail(place)}
          className="text-left focus-visible:outline-none group/title"
        >
          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-zinc-50 leading-snug line-clamp-1 group-hover/title:text-emerald-800 dark:group-hover/title:text-emerald-300 transition-colors">
            {place.name}
          </h3>
        </button>

        {/* Rating & Price Row */}
        <div className="flex items-center justify-between gap-2 min-h-[22px]">
          {isWishlist ? (
            actor ? (
              <button
                type="button"
                onClick={() => onOpenDetail(place, { openReviewForm: true })}
                className={`text-xs font-medium hover:underline text-left ${
                  visualTone === 'wishlist'
                    ? 'text-orange-800 dark:text-orange-300'
                    : 'text-stone-600 dark:text-zinc-300'
                }`}
              >
                Henüz puanlanmadı · Gidildi olarak işaretle
              </button>
            ) : (
              <span className="text-xs text-stone-500 dark:text-zinc-400">
                Henüz değerlendirme paylaşılmadı
              </span>
            )
          ) : (
            <>
              <div className="inline-flex items-center gap-2 min-w-0">
                {renderCardStars(place.avgRating)}
                {place.reviewCount > 1 && (
                  <span className="text-[11px] text-slate-600 dark:text-zinc-300 tabular-nums whitespace-nowrap shrink-0">
                    ({place.reviewCount} yorum)
                  </span>
                )}
              </div>
              <div className="shrink-0">
                <PriceRatingDisplay rating={place.avgPriceRating} count={place.priceRatingCount} />
              </div>
            </>
          )}
        </div>

        {/* Product & Location Unboxed Metadata */}
        <div className="space-y-1 text-xs text-slate-700 dark:text-zinc-200">
          {(place.cuisineTypes.length > 0 || actor || canDeletePlace) && (
            <div className="flex items-center gap-1.5 min-w-0">
              {place.cuisineTypes.length > 0 ? (
                <p className="font-medium text-slate-800 dark:text-zinc-100 truncate">
                  {place.cuisineTypes.join(' · ')}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenDetail(place)}
                  className="text-xs font-medium text-emerald-800 dark:text-emerald-400 hover:underline"
                >
                  + Ürün çeşidi ekle
                </button>
              )}
            </div>
          )}

          {(place.locationArea || distanceKm !== null) && (
            <div className="flex items-center gap-1.5 text-slate-600 dark:text-zinc-300 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0" />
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
          <p className="text-[13px] text-slate-700 dark:text-zinc-200 leading-relaxed line-clamp-2">
            {place.latestComment ||
              (actor
                ? isWishlist
                  ? 'Detayları görmek, puanlamak veya yorum bırakmak için dokunun.'
                  : 'İlk yorumunuzu eklemek için dokunun.'
                : 'Önceki kullanıcı deneyimlerini ve fotoğrafları görmek için dokunun.')}
          </p>
        </button>

        {/* Author & Visitor Count */}
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
          <p className="truncate min-w-0">
            Ekleyen: {place.authorName}
            {actor && place.ownerId === actor.uid ? ' (Siz)' : ''}
            {actor && place.ownerId !== actor.uid && isMyReviewed && (
              <span className="text-emerald-800 dark:text-emerald-400 font-semibold">
                {' '}
                · Değerlendirdiniz
              </span>
            )}
          </p>
          {!isWishlist && (visitorCount > 0 || place.hasReceipt) && (
            <div className="inline-flex items-center gap-1.5 shrink-0">
              {visitorCount > 0 && (
                <span
                  title={`Bu mekân ${visitorCount} kullanıcı tarafından tercih edildi.`}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-zinc-300 tabular-nums whitespace-nowrap"
                >
                  <Users className="w-3 h-3 shrink-0 text-sky-600 dark:text-sky-400" />
                  <span>{visitorCount} tercih</span>
                </span>
              )}
              {place.hasReceipt && (
                <span
                  title="Adisyon / Fiş / Ödeme Belgesi mevcut"
                  aria-label="Adisyon / Fiş mevcut"
                  className="inline-flex items-center justify-center text-emerald-700 dark:text-emerald-400"
                >
                  <Receipt className="w-3.5 h-3.5 shrink-0" />
                </span>
              )}
            </div>
          )}
        </div>

        {/* Action Bar */}
        <div className="pt-2.5 mt-auto border-t border-slate-900/10 dark:border-white/10 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {hasLink ? (
                <a
                  href={place.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Lokasyonu Haritada Aç"
                  aria-label={`${place.name} - Lokasyonu haritada aç`}
                  className="h-10 w-10 sm:h-9 sm:w-9 shrink-0 inline-flex items-center justify-center rounded-xl border border-slate-900/10 dark:border-white/12 bg-white/85 dark:bg-white/[0.08] text-emerald-800 dark:text-emerald-400 hover:bg-white dark:hover:bg-white/[0.15] transition-colors"
                >
                  <MapPin className="w-4 h-4 shrink-0" />
                </a>
              ) : (actor || canDeletePlace) ? (
                <button
                  type="button"
                  onClick={() => onOpenDetail(place)}
                  className="h-10 sm:h-9 shrink-0 px-2.5 inline-flex items-center justify-center rounded-xl border border-slate-900/10 dark:border-white/12 bg-white/70 dark:bg-white/[0.08] text-[11px] font-medium text-slate-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-white/[0.15] hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors whitespace-nowrap"
                >
                  + Harita
                </button>
              ) : null}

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
                  className="h-10 w-10 sm:h-9 sm:w-9 shrink-0 inline-flex items-center justify-center rounded-xl border border-slate-900/10 dark:border-white/12 bg-white/85 dark:bg-white/[0.08] hover:bg-white dark:hover:bg-white/[0.15] transition-colors"
                >
                  <PromoPlatformIcon url={place.promoUrl} className="w-4 h-4 shrink-0" />
                </a>
              )}

              <button
                type="button"
                onClick={() => onShare(place)}
                title="Paylaş"
                aria-label={`${place.name} mekânını paylaş`}
                className="h-10 w-10 sm:h-9 sm:w-9 shrink-0 inline-flex items-center justify-center rounded-xl border border-slate-900/10 dark:border-white/12 bg-white/85 dark:bg-white/[0.08] text-slate-600 dark:text-zinc-300 hover:text-emerald-800 dark:hover:text-emerald-300 hover:bg-white dark:hover:bg-white/[0.15] transition-colors"
              >
                <Share2 className="w-4 h-4 shrink-0" />
              </button>
            </div>

            <div className="ml-auto flex items-center gap-1.5 shrink-0">
              {canShowLikeButton && (
                <button
                  type="button"
                  disabled={isLiking || isSelfOnlyCard}
                  aria-pressed={likedByMe}
                  onClick={() => onToggleLike(place)}
                  title={
                    isSelfOnlyCard
                      ? 'Kendi yorumunuzu beğenemezsiniz'
                      : likedByMe
                        ? 'Beğeniyi kaldır'
                        : place.reviewCount > 1
                          ? 'Mekândaki yorumu beğen'
                          : 'Yorumu beğen'
                  }
                  aria-label={
                    isSelfOnlyCard
                      ? `${place.name} - kendi yorumunuz (${likeCount} beğeni)`
                      : likedByMe
                        ? `${place.name} beğenisini kaldır (${likeCount} beğeni)`
                        : `${place.name} yorumunu beğen (${likeCount} beğeni)`
                  }
                  className={`h-10 sm:h-9 shrink-0 inline-flex items-center justify-center gap-1 px-2.5 rounded-xl border text-xs font-semibold tabular-nums transition-colors ${
                    isSelfOnlyCard
                      ? 'border-slate-900/10 dark:border-white/10 bg-white/60 dark:bg-white/[0.04] text-slate-400 dark:text-zinc-500 cursor-not-allowed opacity-75'
                      : likedByMe
                        ? 'border-rose-300/90 dark:border-rose-400/50 bg-rose-500/12 dark:bg-rose-500/20 text-rose-700 dark:text-rose-200 hover:bg-rose-500/20 dark:hover:bg-rose-500/30 cursor-pointer'
                        : 'border-slate-900/10 dark:border-white/12 bg-white/85 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-200 hover:text-rose-700 dark:hover:text-rose-300 hover:border-rose-300/75 dark:hover:border-rose-400/40 hover:bg-white dark:hover:bg-white/[0.15] cursor-pointer'
                  } disabled:opacity-70`}
                >
                  {isLiking ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600 dark:text-rose-300 shrink-0" />
                  ) : (
                    <ThumbsUp
                      className={`w-3.5 h-3.5 shrink-0 ${
                        likedByMe && !isSelfOnlyCard
                          ? 'fill-rose-500/25 text-rose-600 dark:text-rose-300'
                          : ''
                      }`}
                    />
                  )}
                  <span>{likeCount}</span>
                </button>
              )}

              {canDeletePlace && (
                <button
                  type="button"
                  onClick={() => onDelete(place.id, isWishlist)}
                  aria-label={`${place.name} kaydını sil`}
                  title="Kaydı Sil"
                  className="h-10 w-10 sm:h-9 sm:w-9 shrink-0 inline-flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 dark:hover:bg-rose-500/15 transition-colors"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenDetail(place)}
                className="h-10 sm:h-9 shrink-0 px-3 inline-flex items-center justify-center rounded-xl border border-slate-900/10 dark:border-white/12 bg-white/90 dark:bg-white/[0.1] text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:bg-white dark:hover:bg-white/[0.18] hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors whitespace-nowrap"
              >
                {actor && isWishlist ? 'Detay / Puanla' : 'Detay'}
              </button>
            </div>
          </div>

          {(canToggleAsWishlist || (actor && (isMarkedWishlist || isHidden))) && (
            <div className="flex items-center gap-1.5">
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
                  className={`flex-1 h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap disabled:opacity-50 ${
                    isMarkedWishlist
                      ? 'bg-orange-500/15 dark:bg-orange-500/20 text-orange-900 dark:text-orange-200 border-orange-300 dark:border-orange-400/45 hover:bg-orange-500/25 dark:hover:bg-orange-500/30'
                      : 'bg-white/85 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-100 border-slate-900/10 dark:border-white/12 hover:text-orange-800 dark:hover:text-orange-300 hover:bg-white dark:hover:bg-white/[0.15]'
                  }`}
                >
                  {isTogglingWishlist ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-700 dark:text-orange-300 shrink-0" />
                  ) : isMarkedWishlist ? (
                    <BookmarkCheck className="w-3.5 h-3.5 text-orange-700 dark:text-orange-300 shrink-0" />
                  ) : (
                    <BookmarkPlus className="w-3.5 h-3.5 text-orange-700 dark:text-orange-300 shrink-0" />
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
                  className={`h-10 sm:h-9 shrink-0 inline-flex items-center justify-center gap-1 px-3 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                    isHidden
                      ? 'bg-white/90 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-400/40 hover:bg-white dark:hover:bg-emerald-500/25'
                      : 'bg-white/85 dark:bg-white/[0.08] text-slate-600 dark:text-zinc-300 border-slate-900/10 dark:border-white/12 hover:bg-white dark:hover:bg-white/[0.15]'
                  }`}
                >
                  {isHidden ? (
                    <>
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span>Göster</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3.5 h-3.5 shrink-0" />
                      <span>Gizle</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
};
