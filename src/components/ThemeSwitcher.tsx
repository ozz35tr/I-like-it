import React, { useEffect, useRef, useState } from 'react';
import { Check, Contrast, Moon, Sun } from 'lucide-react';
import { THEME_OPTIONS, type AppTheme } from '../lib/theme';

interface ThemeSwitcherProps {
  theme: AppTheme;
  onChange: (theme: AppTheme) => void;
}

function ThemeIcon({ theme, className }: { theme: AppTheme; className?: string }) {
  switch (theme) {
    case 'black':
      return <Moon className={className} />;
    case 'gray':
      return <Contrast className={className} />;
    case 'light':
      return <Sun className={className} />;
  }
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({ theme, onChange }) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const currentMeta = THEME_OPTIONS.find((opt) => opt.id === theme) ?? THEME_OPTIONS[0];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Görünüm teması: ${currentMeta.label}`}
        title={`Tema: ${currentMeta.label} (Değiştir)`}
        className="min-h-[40px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <ThemeIcon theme={theme} className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
        <span className="hidden sm:inline">{currentMeta.label}</span>
        <span
          aria-hidden="true"
          className="w-2.5 h-2.5 rounded-full border shrink-0"
          style={{
            backgroundColor: currentMeta.swatchHex,
            borderColor: currentMeta.ringHex,
          }}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Görünüm teması seçimi"
          className="absolute right-0 mt-2 w-60 rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl p-1.5 z-50"
        >
          <div className="px-2.5 py-1.5 border-b border-[var(--app-border)] mb-1">
            <p className="text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
              Görünüm Rengi
            </p>
          </div>
          <div className="space-y-0.5">
            {THEME_OPTIONS.map((option) => {
              const selected = option.id === theme;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    onChange(option.id);
                    setOpen(false);
                  }}
                  className={`w-full min-h-[44px] flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'text-slate-700 dark:text-zinc-200 hover:bg-[var(--app-surface-subtle)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-5 h-5 rounded-lg border shrink-0 shadow-2xs flex items-center justify-center"
                      style={{
                        backgroundColor: option.swatchHex,
                        borderColor: option.ringHex,
                      }}
                    >
                      <ThemeIcon
                        theme={option.id}
                        className={`w-3 h-3 ${
                          option.id === 'light' ? 'text-slate-700' : 'text-zinc-200'
                        }`}
                      />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-tight">{option.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                        {option.description}
                      </p>
                    </div>
                  </div>
                  {selected && (
                    <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
