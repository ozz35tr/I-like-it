import React from 'react';

interface GourmandLogoProps {
  className?: string;
}

export const GourmandLogo: React.FC<GourmandLogoProps> = ({ className = 'w-8 h-8' }) => (
  <span
    aria-hidden="true"
    className={`inline-flex items-center justify-center rounded-xl bg-white border border-slate-200/80 dark:border-white/15 shadow-xs overflow-hidden p-0.5 ${className}`}
  >
    <img
      src={`${import.meta.env.BASE_URL}pwa-192x192.png`}
      alt=""
      className="w-full h-full object-contain rounded-[10px]"
    />
  </span>
);
