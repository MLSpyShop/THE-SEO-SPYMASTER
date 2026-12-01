import { chromium } from 'playwright-core';
import { findChromiumExecutable } from './auditor.ts';
import type { AuditEvidence } from './auditor.ts';
import { MODULES } from './catalog.ts';
import type { EvaluationResult } from './evaluator.ts';
import type { ControlStatus } from './types.ts';

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildHtmlReport(evidence: AuditEvidence, evaluationResult: EvaluationResult): string {
  const { scores, evaluations, findingsQueue } = evaluationResult;
  const manifest = {
    schemaVersion: 'spymaster.audit.v1',
    tool: 'The SEO Spymaster',
    methodology: 'SEO Master / Landry Industries 400-Point Audit Checklist v1.0.0',
    auditOnly: true,
    targetUrl: evidence.meta.normalizedUrl,
    hostname: evidence.meta.hostname,
    auditedAt: evidence.meta.finishedAt,
    durationMs: evidence.meta.durationMs,
    sampleStats: {
      crawledUrls: evidence.crawledPages.length,
      renderedPages: evidence.renderedPages.length,
      sitemapUrlsDiscovered: evidence.sitemaps.totalLocs,
      platform: evidence.platform,
    },
    scores,
    agentFixQueue: findingsQueue.map(c => ({
      controlId: c.id,
      moduleId: c.moduleId,
      name: c.name,
      status: c.status,
      grade: c.grade,
      priority: c.priority,
      observedEvidence: c.observedEvidence,
      ...(c.agentFix || {}),
    })),
    controls: evaluations.map(c => ({
      id: c.id,
      moduleId: c.moduleId,
      name: c.name,
      target: c.target,
      grade: c.grade,
      priority: c.priority,
      weight: c.weight,
      status: c.status,
      sources: c.sources,
      observedEvidence: c.observedEvidence,
      agentFix: c.agentFix,
    })),
  };

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Report',
    name: `The SEO Spymaster 400-Point Audit: ${evidence.meta.hostname}`,
    datePublished: evidence.meta.finishedAt,
    about: evidence.meta.normalizedUrl,
  };

  const moduleRows = MODULES.map(m => {
    const items = evaluations.filter(e => e.moduleId === m.id);
    const cnt: Record<ControlStatus, number> = { P: 0, PA: 0, F: 0, NT: 0, NA: 0 };
    items.forEach(i => {
      cnt[i.status]++;
    });
    return `<tr>
      <td><strong>${esc(m.id)}</strong> ${esc(m.name)}</td>
      <td>${esc(m.baseline)}</td>
      <td class="num st-P">${cnt.P}</td>
      <td class="num st-PA">${cnt.PA}</td>
      <td class="num st-F">${cnt.F}</td>
      <td class="num st-NT">${cnt.NT}</td>
      <td class="num st-NA">${cnt.NA}</td>
    </tr>`;
  }).join('');

  const fixCards = findingsQueue
    .map((item, idx) => {
      const fix = item.agentFix!;
      return `
    <div class="fix-card priority-${esc(item.priority)}" data-fix-id="${esc(item.id)}">
      <div class="fix-head">
        <span class="badge prio-${esc(item.priority)}">${esc(item.priority)}</span>
        <span class="badge st-${esc(item.status)}">${esc(item.status)}</span>
        <strong>${idx + 1}. [${esc(item.id)}] ${esc(item.name)}</strong>
        <span class="layer-tag">${esc(fix.targetLayer)}</span>
      </div>
      <p><strong>Observed Evidence:</strong> ${esc(item.observedEvidence)}</p>
      <p><strong>Affected Targets:</strong> <code>${esc((fix.exactTargets || []).slice(0, 6).join(', '))}</code></p>
      <p><strong>Recommended Remediation Specification:</strong> ${esc(fix.patchInstructions)}</p>
      <p><strong>Verification Command:</strong> <code>${esc(fix.verificationCommand)}</code></p>
      <p><strong>Rollback Note:</strong> ${esc(fix.rollbackNote)}</p>
    </div>
  `;
    })
    .join('');

  const ledgerRows = evaluations
    .map(
      c => `
    <tr data-control-id="${esc(c.id)}" data-module="${esc(c.moduleId)}" data-status="${esc(c.status)}" data-priority="${esc(c.priority)}" data-grade="${esc(c.grade)}">
      <td class="mono">${esc(c.id)}</td>
      <td>${esc(c.grade)}/${esc(c.priority)}</td>
      <td><strong>${esc(c.name)}</strong><div class="sub">${esc(c.target)}</div></td>
      <td><span class="badge st-${esc(c.status)}">${esc(c.status)}</span></td>
      <td class="ev-cell">${esc(c.observedEvidence)}</td>
    </tr>
  `
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>The SEO Spymaster — 400-Point Audit: ${esc(evidence.meta.hostname)}</title>
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
<script type="application/json" id="spymaster-audit-manifest">${JSON.stringify(manifest).replace(/<\/script>/gi, '<\\/script>')}</script>
<style>
  @page { size: letter; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 24px; font-size: 11px; line-height: 1.45; }
  .sheet { max-width: 1020px; margin: 0 auto; background: #fff; padding: 28px 32px; border: 1px solid #cbd5e1; }
  @media print { body { background: #fff; padding: 0; } .sheet { border: none; padding: 0; max-width: 100%; } .no-print { display: none; } }
  h1 { font-size: 22px; margin: 0 0 4px; color: #0f172a; }
  h2 { font-size: 14px; margin: 20px 0 8px; padding-bottom: 4px; border-bottom: 2px solid #0284c7; color: #0369a1; page-break-after: avoid; }
  .meta-bar { display: flex; flex-wrap: wrap; gap: 14px; font-size: 10px; color: #475569; margin-bottom: 16px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 12px 0 18px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; background: #f8fafc; }
  .kpi .val { font-size: 20px; font-weight: 700; color: #0f172a; font-variant-numeric: tabular-nums; }
  .kpi .lbl { font-size: 9.5px; text-transform: uppercase; color: #64748b; }
  .kpi.alert .val { color: #b91c1c; }
  .agent-box { background: #0f172a; color: #e2e8f0; padding: 14px 16px; border-radius: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; margin-bottom: 16px; page-break-inside: avoid; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0 18px; font-size: 10px; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: top; }
  th { background: #0f172a; color: #fff; font-weight: 600; }
  tr { page-break-inside: avoid; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .mono { font-family: ui-monospace, monospace; white-space: nowrap; }
  .sub { font-size: 9px; color: #64748b; margin-top: 2px; }
  .ev-cell { max-width: 420px; word-break: break-word; }
  .badge { display: inline-block; padding: 1px 6px; border-radius: 3px; font-weight: 700; font-size: 9px; }
  .st-P { background: #dcfce7; color: #166534; }
  .st-PA { background: #fef9c3; color: #854d0e; }
  .st-F { background: #fee2e2; color: #991b1b; }
  .st-NT { background: #e2e8f0; color: #334155; }
  .st-NA { background: #f1f5f9; color: #64748b; }
  .prio-P0 { background: #991b1b; color: #fff; }
  .prio-P1 { background: #d97706; color: #fff; }
  .prio-P2 { background: #0284c7; color: #fff; }
  .prio-P3 { background: #475569; color: #fff; }
  .fix-card { border: 1px solid #cbd5e1; padding: 10px 12px; margin-bottom: 10px; border-radius: 4px; page-break-inside: avoid; }
  .fix-card.priority-P0 { border-color: #fca5a5; background: #fffafa; }
  .fix-head { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; flex-wrap: wrap; }
  .layer-tag { margin-left: auto; background: #e0f2fe; color: #0369a1; padding: 1px 6px; border-radius: 3px; font-family: monospace; font-size: 9px; }
  code { background: #f1f5f9; padding: 1px 4px; border-radius: 3px; font-family: ui-monospace, monospace; word-break: break-all; }
  .page-break { page-break-before: always; }
</style>
</head>
<body>
<div class="sheet">
  <div class="no-print" style="margin-bottom:14px;display:flex;gap:10px;">
    <button onclick="window.print()" style="padding:8px 14px;background:#0284c7;color:#fff;border:none;border-radius:4px;cursor:pointer;font-weight:600;">Print / Save as PDF</button>
  </div>

  <h1>THE SEO SPYMASTER — 400-POINT AUDIT REPORT (AUDIT ONLY)</h1>
  <div class="meta-bar">
    <span><strong>Target:</strong> ${esc(evidence.meta.normalizedUrl)}</span>
    <span><strong>Audited:</strong> ${esc(evidence.meta.finishedAt)}</span>
    <span><strong>Duration:</strong> ${(evidence.meta.durationMs / 1000).toFixed(1)}s</span>
    <span><strong>Sample:</strong> ${evidence.crawledPages.length} crawled / ${evidence.renderedPages.length} rendered / ${evidence.sitemaps.totalLocs} sitemap URLs</span>
  </div>

  <div class="kpi-grid">
    <div class="kpi"><div class="val">${scores.readinessPct}%</div><div class="lbl">Readiness Score (Tested)</div></div>
    <div class="kpi"><div class="val">${scores.coveragePct}%</div><div class="lbl">Coverage (URL-Only)</div></div>
    <div class="kpi ${scores.p0UnresolvedCount > 0 ? 'alert' : ''}"><div class="val">${scores.p0UnresolvedCount}</div><div class="lbl">Unresolved P0 Gates</div></div>
    <div class="kpi"><div class="val">${scores.counts.P}P / ${scores.counts.PA}PA / ${scores.counts.F}F</div><div class="lbl">${scores.counts.NT} NT · ${scores.counts.NA} NA</div></div>
  </div>

  <section id="ai-agent-execution-protocol" class="agent-box">
    <strong>MACHINE-READABLE AUDIT MANIFEST SPECIFICATION</strong><br>
    1. Parse <code>#spymaster-audit-manifest</code> JSON (&lt;script type="application/json"&gt;) or iterate <code>.fix-card</code> / <code>tr[data-status="F"]</code>.<br>
    2. Prioritized advisory findings in <code>agentFixQueue</code> are ordered <strong>P0 -&gt; P1 -&gt; P2 -&gt; P3</strong>. Never override an unresolved P0 gate.<br>
    3. Controls marked <code>NT</code> lack URL-only access (GSC/GA4/logs/manual); request credentials or human verification—never mark NT as PASS without evidence.
  </section>

  <h2>1. Module Coverage &amp; Status Breakdown (400 Controls)</h2>
  <table>
    <thead><tr><th>Module</th><th>Baseline</th><th class="num">PASS</th><th class="num">PARTIAL</th><th class="num">FAIL</th><th class="num">NT</th><th class="num">NA</th></tr></thead>
    <tbody>${moduleRows}</tbody>
  </table>

  <h2>2. Prioritized Audit Findings &amp; Remediation Advisories (${findingsQueue.length} Findings)</h2>
  ${fixCards || '<p>No automatable FAIL or PARTIAL findings with remediation advisories were triggered in the sampled scope.</p>'}

  <div class="page-break"></div>
  <h2>3. Full 400-Point Evidence Ledger (SM-01-01 to SM-20-20)</h2>
  <table>
    <thead><tr><th>ID</th><th>Grade/Prio</th><th>Control &amp; Acceptance Target</th><th>Status</th><th>Timestamped Observed Evidence</th></tr></thead>
    <tbody>${ledgerRows}</tbody>
  </table>
</div>
</body>
</html>`;
}

export async function generatePdfFromHtml(htmlContent: string, outputPdfPath: string): Promise<void> {
  const executablePath = findChromiumExecutable();
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(htmlContent, { waitUntil: 'load' });
    await page.pdf({
      path: outputPdfPath,
      format: 'Letter',
      printBackground: true,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    });
  } finally {
    await browser.close();
  }
}
