import React from 'react';
import { ExternalLink } from 'lucide-react';

interface LinkifiedTextProps {
  text: string;
  className?: string;
}

const URL_REGEX = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;

function splitTrailingPunctuation(rawUrl: string): { url: string; trailing: string } {
  const match = rawUrl.match(/^(.*?)([.,;:!?)]+)?$/);
  if (!match) return { url: rawUrl, trailing: '' };
  return {
    url: match[1] || rawUrl,
    trailing: match[2] || '',
  };
}

export const LinkifiedText: React.FC<LinkifiedTextProps> = ({ text, className = '' }) => {
  if (!text) return null;

  const lines = text.split(/\r?\n/);

  return (
    <div className={`space-y-1 break-words ${className}`}>
      {lines.map((line, lineIdx) => {
        if (!line.trim()) {
          return <div key={lineIdx} className="h-1.5" aria-hidden="true" />;
        }

        const parts = line.split(URL_REGEX);
        return (
          <p key={lineIdx} className="leading-relaxed">
            {parts.map((part, idx) => {
              if (!part) return null;
              const isUrl = /^(https?:\/\/|www\.)/i.test(part);
              if (!isUrl) {
                return <React.Fragment key={idx}>{part}</React.Fragment>;
              }

              const { url, trailing } = splitTrailingPunctuation(part);
              const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;

              return (
                <React.Fragment key={idx}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-0.5 font-medium text-emerald-700 dark:text-emerald-300 underline decoration-emerald-500/50 underline-offset-2 hover:text-emerald-800 dark:hover:text-emerald-200 break-all"
                  >
                    <span>{url}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 inline" />
                  </a>
                  {trailing}
                </React.Fragment>
              );
            })}
          </p>
        );
      })}
    </div>
  );
};
