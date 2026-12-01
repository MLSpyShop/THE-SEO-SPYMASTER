import { useEffect, useState } from 'react';
import { AlertOctagon, Download, FileCode2, FileText } from 'lucide-react';
import type { AuditResponsePayload } from '../audit/types';
import { apiUrl } from '../config.ts';

interface ExecutiveSummaryProps {
  result: AuditResponsePayload;
  apiBase?: string;
}

export function ExecutiveSummary({ result, apiBase }: ExecutiveSummaryProps) {
  const { scores, sampleStats } = result;
  const isBrowserMode = result.auditMode === 'browser-static';
  const [htmlBlobUrl, setHtmlBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!result.htmlContent) {
      setHtmlBlobUrl(null);
      return;
    }
    const blob = new Blob([result.htmlContent], { type: 'text/html;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    setHtmlBlobUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [result.htmlContent]);

  const htmlHref = htmlBlobUrl || apiUrl(`/api/reports/${encodeURIComponent(result.htmlFile)}`, apiBase);
  const pdfHref = apiUrl(`/api/reports/${encodeURIComponent(result.pdfFile)}`, apiBase);

  const handleDownloadJson = () => {
    const manifest = {
      schemaVersion: 'spymaster.audit.v1',
      tool: 'The SEO Spymaster',
      methodology: 'SEO Master / Landry Industries 400-Point Audit Checklist v1.0.0',
      auditOnly: true,
      auditMode: result.auditMode || 'server-full',
      targetUrl: result.targetUrl,
      hostname: result.hostname,
      auditedAt: result.auditedAt,
      durationMs: result.durationMs,
      sampleStats: result.sampleStats,
      scores: result.scores,
      findingsQueue: result.findingsQueue,
      controls: result.evaluations,
    };
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spymaster-${result.hostname}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="mx-auto max-w-[1280px] px-6 pt-8">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold text-slate-900">
              Audit Summary: <span className="font-mono text-sky-800">{result.hostname}</span>
            </h2>
            {isBrowserMode && (
              <span className="rounded bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                Browser Static Mode
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Target {result.targetUrl} · Audited {new Date(result.auditedAt).toLocaleString()} · {(result.durationMs / 1000).toFixed(1)}s · {sampleStats.crawledUrls} crawled / {sampleStats.renderedPages} rendered / {sampleStats.sitemapUrlsDiscovered} sitemap URLs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={htmlHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FileCode2 className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
            Open PDF-in-HTML
          </a>
          {isBrowserMode && htmlBlobUrl ? (
            <a
              href={htmlBlobUrl}
              download={result.htmlFile}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Download Printable HTML
            </a>
          ) : (
            <a
              href={pdfHref}
              download={result.pdfFile}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Download PDF
            </a>
          )}
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
            Export JSON
          </button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Readiness Score (Tested)</div>
          <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
            {scores.readinessPct}%
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Tested weight {scores.weights.tested} (excludes E &amp; NA)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">URL-Only Coverage</div>
          <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
            {scores.coveragePct}%
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {scores.counts.NT} controls require private access / manual review
          </div>
        </div>

        <div
          className={`rounded-xl border p-5 ${
            scores.p0UnresolvedCount > 0 ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="text-xs font-medium text-slate-600">Unresolved P0 Critical Gates</div>
          <div
            className={`mt-2 font-mono text-3xl font-bold tabular-nums ${
              scores.p0UnresolvedCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {scores.p0UnresolvedCount}
          </div>
          <div className="mt-1.5 text-xs text-slate-600 truncate">
            {scores.p0UnresolvedCount > 0
              ? scores.unresolvedP0Ids.join(', ')
              : 'No failing P0 blocker gates detected'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">400-Control Distribution</div>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 font-mono text-base font-bold tabular-nums">
            <span className="text-emerald-700">{scores.counts.P} PASS</span>
            <span className="text-amber-700">{scores.counts.PA} PARTIAL</span>
            <span className={scores.counts.F > 0 ? 'text-red-700' : 'text-slate-600'}>
              {scores.counts.F} FAIL
            </span>
          </div>
          <div className="mt-2 font-mono text-xs text-slate-500 tabular-nums">
            {scores.counts.NT} Not Tested · {scores.counts.NA} N/A
          </div>
        </div>
      </div>

      {scores.p0UnresolvedCount > 0 && (
        <div className="mt-4 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <AlertOctagon className="h-4 w-4 shrink-0 text-red-700 mt-0.5" aria-hidden="true" />
          <div>
            <span className="font-semibold">Critical Gate Notice: </span>
            <span>
              Unresolved P0 gate(s) detected ({scores.unresolvedP0Ids.join(', ')}). Per SEO Master protocol, a high readiness percentage never overrides an unresolved P0 blocker.
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
