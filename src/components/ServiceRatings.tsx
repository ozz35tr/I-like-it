import React from 'react';
import { Check, Sparkles, Users, X } from 'lucide-react';
import {
  SERVICE_RATING_CRITERIA,
  SERVICE_RATING_LEVELS,
  type PlaceAmenities,
  type ServiceRatingKey,
  type ServiceRatings,
} from '../types/place';

const GRADIENT_BAR_BG =
  'linear-gradient(90deg, #09090b 0%, #f97316 25%, #eab308 50%, #16a34a 75%, #2563eb 100%)';

const LEVELS_ASC = [...SERVICE_RATING_LEVELS].sort((a, b) => a.score - b.score);

export function getServiceLevelForScore(score: number) {
  const rounded = Math.min(5, Math.max(1, Math.round(score)));
  return (
    SERVICE_RATING_LEVELS.find((l) => l.score === rounded) ||
    SERVICE_RATING_LEVELS[2]
  );
}

interface ServiceRatingsInputProps {
  value: ServiceRatings;
  onChange: (next: ServiceRatings) => void;
}

export const ServiceRatingsInput: React.FC<ServiceRatingsInputProps> = ({
  value,
  onChange,
}) => {
  const setCriterion = (key: ServiceRatingKey, score: number) => {
    const current = value[key];
    const next = { ...value };
    if (current === score) {
      delete next[key];
    } else {
      next[key] = score;
    }
    onChange(next);
  };

  return (
    <div className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
          <Sparkles className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <span>
            Hizmet Değerlendirme{' '}
            <span className="font-normal text-slate-500 dark:text-zinc-400">(İsteğe Bağlı)</span>
          </span>
        </span>
        {Object.keys(value).length > 0 && (
          <button
            type="button"
            onClick={() => onChange({})}
            className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
          >
            Temizle
          </button>
        )}
      </div>

      {/* Renk Skalası Açıklaması */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] text-slate-600 dark:text-zinc-300 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg px-2.5 py-1.5">
        {SERVICE_RATING_LEVELS.map((lvl) => (
          <span key={lvl.score} className="inline-flex items-center gap-1">
            <span
              className="w-2.5 h-2.5 rounded-full border border-slate-400/60 dark:border-zinc-500 shrink-0"
              style={{ backgroundColor: lvl.hex }}
            />
            <span className="font-semibold">{lvl.colorName}</span>
            <span className="text-slate-400 dark:text-zinc-500">=</span>
            <span>{lvl.label}</span>
          </span>
        ))}
      </div>

      <div className="space-y-3">
        {SERVICE_RATING_CRITERIA.map(({ key, label }) => {
          const current = value[key];
          const activeLevel =
            typeof current === 'number' ? getServiceLevelForScore(current) : null;

          return (
            <div key={key} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                  {label}
                </span>
                {activeLevel ? (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold ${activeLevel.badgeClass}`}
                  >
                    <span
                      className="w-2 h-2 rounded-full border border-white/50 shrink-0"
                      style={{ backgroundColor: activeLevel.hex }}
                    />
                    {activeLevel.label} ({current}/5)
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                    Seçilmedi
                  </span>
                )}
              </div>

              {/* Renk Geçişli Değerlendirme Çubuğu */}
              <div className="relative pt-1 pb-0.5">
                <div
                  className="h-3 rounded-full border border-slate-300/80 dark:border-zinc-600 shadow-inner"
                  style={{ background: GRADIENT_BAR_BG }}
                />
                <div className="mt-1.5 grid grid-cols-5 gap-1">
                  {LEVELS_ASC.map((lvl) => {
                    const selected = current === lvl.score;
                    return (
                      <button
                        key={lvl.score}
                        type="button"
                        onClick={() => setCriterion(key, lvl.score)}
                        aria-pressed={selected}
                        title={`${label}: ${lvl.colorName} (${lvl.label})`}
                        className={`min-h-[30px] px-1 py-1 rounded-lg border text-[10px] font-semibold transition-all flex items-center justify-center gap-1 ${
                          selected
                            ? `${lvl.badgeClass} ring-2 ring-offset-1 ring-emerald-500/70 dark:ring-offset-zinc-900 shadow-xs`
                            : 'bg-[var(--app-surface)] text-slate-600 dark:text-zinc-300 border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-slate-400/70 dark:border-zinc-400/70 shrink-0"
                          style={{ backgroundColor: lvl.hex }}
                        />
                        <span className="truncate">{lvl.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface ServiceRatingsDisplayProps {
  ratings?: ServiceRatings;
  counts?: ServiceRatings;
  compact?: boolean;
}

export const ServiceRatingsDisplay: React.FC<ServiceRatingsDisplayProps> = ({
  ratings,
  counts,
  compact = false,
}) => {
  if (!ratings) return null;

  const entries = SERVICE_RATING_CRITERIA.filter(
    ({ key }) => typeof ratings[key] === 'number' && (ratings[key] || 0) >= 1
  );
  if (entries.length === 0) return null;

  return (
    <div className="space-y-2">
      {entries.map(({ key, label }) => {
        const score = ratings[key] || 0;
        const level = getServiceLevelForScore(score);
        const pct = Math.min(100, Math.max(0, ((score - 1) / 4) * 100));
        const voteCount = counts?.[key];

        return (
          <div key={key} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700 dark:text-zinc-200">{label}</span>
              <div className="flex items-center gap-1.5">
                {typeof voteCount === 'number' && voteCount > 1 && !compact && (
                  <span className="text-[10px] text-slate-400 dark:text-zinc-500 tabular-nums">
                    ({voteCount} oy)
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold tabular-nums ${level.badgeClass}`}
                >
                  <span
                    className="w-2 h-2 rounded-full border border-white/50 shrink-0"
                    style={{ backgroundColor: level.hex }}
                  />
                  {level.label} · {Number.isInteger(score) ? score : score.toFixed(1)}/5
                </span>
              </div>
            </div>
            <div className="relative h-2.5 rounded-full border border-slate-300/80 dark:border-zinc-600 overflow-visible" style={{ background: GRADIENT_BAR_BG }}>
              <span
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-zinc-900 shadow-md"
                style={{ left: `${pct}%`, backgroundColor: level.hex }}
                aria-hidden="true"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const AMENITY_FIELDS: ReadonlyArray<{
  key: keyof PlaceAmenities;
  label: string;
}> = [
  { key: 'hasWc', label: 'WC Var mı?' },
  { key: 'wcClean', label: 'WC Temiz mi?' },
  { key: 'staffFriendly', label: 'Personel Güler Yüzlü mü?' },
  { key: 'staffAttentive', label: 'Personel İlgili mi?' },
];

interface AmenitiesInputProps {
  value: PlaceAmenities;
  onChange: (next: PlaceAmenities) => void;
}

export const AmenitiesInput: React.FC<AmenitiesInputProps> = ({ value, onChange }) => {
  const toggleField = (key: keyof PlaceAmenities, boolVal: boolean) => {
    const current = value[key];
    onChange({
      ...value,
      [key]: current === boolVal ? null : boolVal,
    });
  };

  return (
    <div className="rounded-xl bg-[var(--app-surface-soft)] border border-[var(--app-border)] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
          <Users className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <span>
            Mekân Detayları{' '}
            <span className="font-normal text-slate-500 dark:text-zinc-400">(İsteğe Bağlı)</span>
          </span>
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {AMENITY_FIELDS.map(({ key, label }) => {
          const val = value[key];
          return (
            <div
              key={key}
              className="flex items-center justify-between gap-2 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] px-2.5 py-2"
            >
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                {label}
              </span>
              <div className="inline-flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleField(key, true)}
                  aria-pressed={val === true}
                  className={`min-h-[28px] px-2.5 py-0.5 rounded-md text-[11px] font-semibold border transition-colors inline-flex items-center gap-1 ${
                    val === true
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-[var(--app-surface-soft)] text-slate-600 dark:text-zinc-300 border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)]'
                  }`}
                >
                  <Check className="w-3 h-3" />
                  <span>Evet</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleField(key, false)}
                  aria-pressed={val === false}
                  className={`min-h-[28px] px-2.5 py-0.5 rounded-md text-[11px] font-semibold border transition-colors inline-flex items-center gap-1 ${
                    val === false
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-[var(--app-surface-soft)] text-slate-600 dark:text-zinc-300 border-[var(--app-border)] hover:bg-[var(--app-surface-subtle)]'
                  }`}
                >
                  <X className="w-3 h-3" />
                  <span>Hayır</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface AmenitiesDisplayProps {
  amenities?: PlaceAmenities;
}

export const AmenitiesDisplay: React.FC<AmenitiesDisplayProps> = ({ amenities }) => {
  if (!amenities) return null;
  const filled = AMENITY_FIELDS.filter(({ key }) => typeof amenities[key] === 'boolean');
  if (filled.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {filled.map(({ key, label }) => {
        const yes = amenities[key] === true;
        return (
          <span
            key={key}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
              yes
                ? 'bg-emerald-500/12 text-emerald-800 border-emerald-300/70 dark:bg-emerald-500/18 dark:text-emerald-200 dark:border-emerald-400/40'
                : 'bg-rose-500/10 text-rose-800 border-rose-300/70 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-400/40'
            }`}
          >
            {yes ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
            <span>{label.replace('?', '')}:</span>
            <span className="font-semibold">{yes ? 'Evet' : 'Hayır'}</span>
          </span>
        );
      })}
    </div>
  );
};
