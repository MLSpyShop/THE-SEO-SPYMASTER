import { useEffect } from 'react';
import { X, ExternalLink } from 'lucide-react';
import type { SourceRef } from '../audit/types';

interface SourceRegisterModalProps {
  isOpen: boolean;
  onClose: () => void;
  sources: Record<string, SourceRef>;
}

export function SourceRegisterModal({ isOpen, onClose, sources }: SourceRegisterModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const entries = Object.entries(sources);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-register-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="source-register-title" className="text-base font-bold text-slate-900">
              Source Register ({entries.length} Official References)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              SEO Master v1.0.0 baseline (LI-SEO-2026.11-RC1 · 29 November 2026)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close source register"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-4 divide-y divide-slate-100">
          {entries.map(([id, ref]) => (
            <div key={id} className="flex items-center justify-between gap-4 py-2.5 text-xs">
              <div className="min-w-0">
                <span className="font-mono font-bold text-sky-800 mr-2.5">{id}</span>
                <span className="font-medium text-slate-900">{ref.title}</span>
                <div className="font-mono text-[11px] text-slate-400 truncate mt-0.5">{ref.url}</div>
              </div>
              <a
                href={ref.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${id} ${ref.title}`}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0"
              >
                Open
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
