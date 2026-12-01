import { ArrowUp, Download, FileText } from 'lucide-react';
import { CHECKLIST_PDF_HREF } from '../config.ts';
import { APP_DESCRIPTION_PILLARS } from '../data/seoContent.ts';

interface AppDescriptionAndSalesLetterProps {
  onFocusLauncher: () => void;
}

export function AppDescriptionAndSalesLetter({ onFocusLauncher }: AppDescriptionAndSalesLetterProps) {
  return (
    <section id="guide" className="mx-auto max-w-[1280px] px-4 sm:px-6 pt-10">
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-8">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
          <div className="min-w-0 lg:col-span-7">
            <p className="text-xs font-medium text-sky-700 mb-2">
              Full Application Overview · Technical SEO, Core Web Vitals &amp; AI Search Readiness
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              Forensic 400-Point Technical SEO &amp; AI Visibility Diagnostics Without Guesswork
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
              The SEO Spymaster is a read-only diagnostic audit platform built on the SEO Master v1.0.0 specification. Instead of grading surface metadata alone, it runs real DNS, TLS, HTTP redirect, robots.txt, XML sitemap, headless Chromium DOM, Core Web Vitals lab, and axe-core WCAG 2.2 AA accessibility probes across your public pages and organizes every observation against 400 standardized controls and 57 official search and accessibility references.
            </p>

            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              {APP_DESCRIPTION_PILLARS.map(pillar => (
                <div key={pillar.index} className="min-w-0 border-t border-slate-200 pt-3.5">
                  <h3 className="text-sm font-bold text-slate-900">
                    <span className="font-mono text-sky-700 mr-1.5 tabular-nums">{pillar.index}</span>
                    {pillar.title}
                  </h3>
                  <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{pillar.summary}</p>
                </div>
              ))}
            </div>
          </div>

          <aside
            id="checklist-download"
            className="min-w-0 lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-6 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-sky-800">
                <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Reference Specification Document</span>
              </div>
              <h3 className="mt-2 text-lg font-bold text-slate-900 [text-wrap:balance]">
                Download the Full 400-Point PDF Audit List
              </h3>
              <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
                Get the complete 27-page <strong>SEO Master 400-Point Audit Checklist (v1.0.0)</strong> covering controls <span className="font-mono text-slate-800">SM-01-01</span> through <span className="font-mono text-slate-800">SM-20-20</span>, priority weights (<span className="font-mono">P0–P3</span>), evidence grades, and all 57 official source links for offline reviews, stakeholder sign-off, and sprint planning.
              </p>

              <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-xs">
                <div className="min-w-0">
                  <dt className="text-slate-500">Format &amp; Length</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">PDF · 27 Pages</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">Coverage</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">20 Modules · 400 Controls</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">Baseline</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-slate-900">LI-SEO-2026.11-RC1</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">Official Sources</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">57 References (G01–O03)</dd>
                </div>
              </dl>
            </div>

            <div className="mt-6 flex flex-col gap-2.5">
              <a
                href={CHECKLIST_PDF_HREF}
                download="SEO_Master_400_Point_Audit_Checklist_v1.0.0.pdf"
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-700 px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-sky-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                Download 400-Point Checklist (PDF)
              </a>
              <button
                type="button"
                onClick={onFocusLauncher}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
              >
                <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Run Live Audit Above
              </button>
            </div>
          </aside>
        </div>

        <div id="sales-letter" className="mt-8 border-t border-slate-200 pt-8">
          <div className="max-w-4xl">
            <p className="text-xs font-medium text-sky-700 mb-2">
              Open Letter to Website Owners, Technical SEOs &amp; Engineering Leads
            </p>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              Why Serious Teams Stopped Trusting 40-Point SEO Checklists and Switched to a 400-Point Forensic Audit
            </h2>

            <div className="mt-4 space-y-4 text-sm text-slate-700 leading-relaxed">
              <p>
                Most website audits fail before an engineer ever opens a ticket. A lightweight crawler checks title length and meta descriptions, prints an arbitrary 92/100 score, and misses the real issues quietly costing you organic traffic, AI search citations, and conversions: an apex domain and <span className="font-mono text-slate-900">www</span> host both returning HTTP 200 without canonical consolidation, a <span className="font-mono text-slate-900">robots.txt</span> rule unintentionally blocking <span className="font-mono text-slate-900">OAI-SearchBot</span> or <span className="font-mono text-slate-900">Bingbot</span>, client-side JavaScript omitting structured JSON-LD entities from raw HTML, or a 320px mobile layout overflow hiding primary calls to action.
              </p>
              <p>
                Worse, conventional SEO tools blur what they verified with what they guessed. When an automated checker cannot read your Google Search Console index coverage, GA4 key events, or server access logs, many tools still pad the scorecard green—leaving stakeholders surprised when rankings stagnate after a launch or site migration.
              </p>
              <p>
                <strong>The SEO Spymaster</strong> was engineered to eliminate guesswork on both sides. Every live scan tests public infrastructure directly—DNS records, TLS certificate expiration, multi-hop redirects, engine-specific crawler access for Googlebot, Bingbot, OAI-SearchBot, and GPTBot, XML sitemap integrity, rendered DOM parity in headless Chromium, Core Web Vitals lab telemetry, and WCAG 2.2 AA accessibility compliance—while keeping unobservable private controls strictly marked <span className="font-mono font-semibold text-slate-900">NOT TESTED</span>.
              </p>
              <p>
                You get two honest numbers instead of one vanity percentage: your <strong>Readiness Score</strong> across tested public controls and your <strong>URL-Only Coverage</strong> showing exactly what remains for Search Console or manual review—plus unmistakable <strong>P0 Critical Gates</strong> whenever a blocking issue is detected. And because The SEO Spymaster performs diagnostic inspection only with zero automated edits to your site, every finding arrives as a verified, timestamped specification your team can audit, approve, and ship safely.
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onFocusLauncher}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
              >
                Audit Your URL Free Now
              </button>
              <a
                href={CHECKLIST_PDF_HREF}
                download="SEO_Master_400_Point_Audit_Checklist_v1.0.0.pdf"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
              >
                <Download className="h-4 w-4 text-sky-700 shrink-0" aria-hidden="true" />
                Download 400-Point PDF List
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
