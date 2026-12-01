import { FormEvent } from 'react';
import { Search, AlertTriangle, Info, Loader2 } from 'lucide-react';
import type { AuditProgressEvent } from '../audit/types';
import { CHECKLIST_PDF_HREF } from '../config.ts';

interface AuditLauncherProps {
  urlInput: string;
  onUrlChange: (val: string) => void;
  onSubmit: (e: FormEvent) => void;
  onRunSample: (sampleUrl: string) => void;
  isRunning: boolean;
  progressLogs: AuditProgressEvent[];
  latestProgress: AuditProgressEvent | null;
  errorMsg: string | null;
  backendAvailable: boolean | null;
}

export function AuditLauncher({
  urlInput,
  onUrlChange,
  onSubmit,
  onRunSample,
  isRunning,
  progressLogs,
  latestProgress,
  errorMsg,
  backendAvailable,
}: AuditLauncherProps) {
  return (
    <section id="overview" className="border-b border-slate-200 bg-white">
      <div className="mx-auto max-w-[1280px] px-6 py-8">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-7">
            <p className="text-xs font-medium text-sky-700 mb-2">
              SEO Master v1.0.0 · 20 Modules · 400 Controls · Read-Only Diagnostic Audit
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 [text-wrap:balance] max-w-2xl">
              400-Point SEO, AI Visibility &amp; Web Quality Audit
            </h1>
            <p className="mt-3 text-sm sm:text-base text-slate-600 max-w-2xl leading-relaxed">
              Enter a public website URL to run live HTTP, TLS, DNS, robots.txt, sitemap, Chromium DOM, Core Web Vitals lab, and WCAG 2.2 accessibility probes. Unavailable checks are reported as Not Tested rather than assumed. This tool performs inspection only and makes no changes to target sites.
            </p>
          </div>

          <div className="lg:col-span-5">
            <form onSubmit={onSubmit} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <label htmlFor="audit-target-url" className="block text-xs font-semibold text-slate-700 mb-2">
                Target Public URL
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" aria-hidden="true" />
                  <input
                    id="audit-target-url"
                    type="text"
                    inputMode="url"
                    value={urlInput}
                    onChange={e => onUrlChange(e.target.value)}
                    placeholder="https://example.com"
                    disabled={isRunning}
                    aria-describedby="audit-url-hint"
                    className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 disabled:bg-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isRunning}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 transition-colors disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                >
                  {isRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Auditing...
                    </>
                  ) : (
                    'Run 400-Point Audit'
                  )}
                </button>
              </div>
              <div id="audit-url-hint" className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>Public HTTP/HTTPS only. Private networks blocked.</span>
                <div className="flex items-center gap-3">
                  <a
                    href={CHECKLIST_PDF_HREF}
                    download="SEO_Master_400_Point_Audit_Checklist_v1.0.0.pdf"
                    className="font-medium text-slate-700 hover:text-sky-800 hover:underline whitespace-nowrap shrink-0"
                  >
                    400-Point PDF List
                  </a>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => onRunSample('https://example.com')}
                    className="font-medium text-sky-700 hover:text-sky-900 hover:underline disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Use example.com
                  </button>
                </div>
              </div>
            </form>

            {backendAvailable === false && (
              <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950">
                <Info className="h-4 w-4 shrink-0 text-sky-700 mt-0.5" aria-hidden="true" />
                <span>
                  Static hosting mode active: all 400 checklist controls, official references, guide, FAQ, and the 400-Point PDF download work here; live URL probing requires the Node.js/Docker backend (or <span className="font-mono">VITE_API_BASE_URL</span>).
                </span>
              </div>
            )}
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-6 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-700 mt-0.5" aria-hidden="true" />
            <div>
              <span className="font-semibold">Audit halted: </span>
              <span>{errorMsg}</span>
            </div>
          </div>
        )}

        {isRunning && (
          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-live="polite">
            <div className="flex items-center justify-between gap-4 mb-2">
              <span className="text-xs font-semibold text-slate-800">
                {latestProgress ? `${latestProgress.phase} — ${latestProgress.message}` : 'Initializing audit probes...'}
              </span>
              <span className="font-mono text-xs font-semibold text-sky-700 tabular-nums">
                {latestProgress ? `${latestProgress.pct}%` : '0%'}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full bg-sky-700 transition-all duration-300"
                style={{ width: `${latestProgress?.pct ?? 5}%` }}
              />
            </div>
            {progressLogs.length > 0 && (
              <div className="mt-3 max-h-28 overflow-y-auto font-mono text-xs text-slate-600 space-y-1">
                {progressLogs.map((log, i) => (
                  <div key={`${log.phase}-${i}`} className="tabular-nums">
                    [{log.pct}%] {log.phase}: {log.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
