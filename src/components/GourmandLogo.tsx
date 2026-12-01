import React from 'react';

interface GourmandLogoProps {
  className?: string;
}

export const GourmandLogo: React.FC<GourmandLogoProps> = ({ className = 'w-8 h-8' }) => (
  <img
    src={`${import.meta.env.BASE_URL}gurme-log-logo.png`}
    alt=""
    aria-hidden="true"
    className={`object-contain shrink-0 dark:drop-shadow-[0_0_3px_rgba(255,255,255,0.65)] ${className}`}
  />
);
