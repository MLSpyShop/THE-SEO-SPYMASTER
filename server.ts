import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAuditProbes } from './src/audit/auditor.ts';
import { MODULES, SOURCE_REGISTER, expandCatalog } from './src/audit/catalog.ts';
import { evalAll400Controls } from './src/audit/evaluator.ts';
import { buildHtmlReport, generatePdfFromHtml } from './src/audit/report.ts';
import { assertPublicTargetHost, normalizeInputUrl } from './src/audit/ssrf.ts';
import type { AuditProgressEvent, AuditResponsePayload } from './src/audit/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const OUT_DIR = path.resolve(__dirname, 'reports');
fs.mkdirSync(OUT_DIR, { recursive: true });

async function executeOneShotAudit(
  targetUrl: string,
  onProgress: (ev: AuditProgressEvent) => void = () => {}
): Promise<AuditResponsePayload> {
  const normalizedUrl = normalizeInputUrl(targetUrl);
  await assertPublicTargetHost(normalizedUrl);

  const evidence = await runAuditProbes(normalizedUrl, onProgress);
  const evaluation = evalAll400Controls(evidence);
  const html = buildHtmlReport(evidence, evaluation);

  const safeHost = evidence.meta.hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const htmlFile = `spymaster-${safeHost}-${stamp}.html`;
  const pdfFile = `spymaster-${safeHost}-${stamp}.pdf`;
  const htmlPath = path.resolve(OUT_DIR, htmlFile);
  const pdfPath = path.resolve(OUT_DIR, pdfFile);

  if (!htmlPath.startsWith(OUT_DIR + path.sep) || !pdfPath.startsWith(OUT_DIR + path.sep)) {
    throw new Error('Invalid output report path.');
  }

  fs.writeFileSync(htmlPath, html, 'utf8');
  await generatePdfFromHtml(html, pdfPath);
  onProgress({ phase: 'Phase 6/6', pct: 100, message: 'Audit complete. HTML & PDF reports ready.' });

  return {
    targetUrl: evidence.meta.normalizedUrl,
    hostname: evidence.meta.hostname,
    auditedAt: evidence.meta.finishedAt || new Date().toISOString(),
    durationMs: evidence.meta.durationMs,
    sampleStats: {
      crawledUrls: evidence.crawledPages.length,
      renderedPages: evidence.renderedPages.length,
      sitemapUrlsDiscovered: evidence.sitemaps.totalLocs,
      platform: evidence.platform,
    },
    scores: evaluation.scores,
    evaluations: evaluation.evaluations,
    findingsQueue: evaluation.findingsQueue,
    htmlFile,
    pdfFile,
  };
}

async function startServer(): Promise<void> {
  if (process.argv.includes('--audit')) {
    const idx = process.argv.indexOf('--audit');
    const targetUrl = process.argv[idx + 1];
    if (!targetUrl) {
      console.error('Usage: node server.ts --audit <URL>');
      process.exit(1);
    }
    try {
      console.log(`[The SEO Spymaster] Starting one-shot 400-point audit for: ${targetUrl}`);
      const res = await executeOneShotAudit(targetUrl, p =>
        console.log(`[${p.pct}%] ${p.phase}: ${p.message}`)
      );
      console.log(`\nAudit complete in ${(res.durationMs / 1000).toFixed(1)}s`);
      console.log(
        `Readiness: ${res.scores.readinessPct}% | Coverage: ${res.scores.coveragePct}% | P0 Gates: ${res.scores.p0UnresolvedCount}`
      );
      console.log(`HTML Report: ${path.join(OUT_DIR, res.htmlFile)}`);
      console.log(`PDF Report:  ${path.join(OUT_DIR, res.pdfFile)}`);
      process.exit(0);
    } catch (err) {
      console.error('Audit failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    }
  }

  const app = express();
  app.disable('x-powered-by');

  const corsOrigin = process.env.CORS_ORIGIN || '*';
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'the-seo-spymaster',
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.get('/api/catalog', (_req, res) => {
    res.json({
      modules: MODULES,
      controls: expandCatalog(),
      sources: SOURCE_REGISTER,
    });
  });

  app.get('/api/checklist-pdf', (_req, res) => {
    const candidates = [
      path.resolve(
        __dirname,
        'public',
        'assets',
        'aistudio',
        'SEO_Master_400_Point_Checklist_v1.0.0__3__a5727219.pdf'
      ),
      path.resolve(
        __dirname,
        'dist',
        'assets',
        'aistudio',
        'SEO_Master_400_Point_Checklist_v1.0.0__3__a5727219.pdf'
      ),
    ];
    const pdfPath = candidates.find(candidate => fs.existsSync(candidate));
    if (!pdfPath) {
      res.status(404).send('400-point checklist PDF not found');
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="SEO_Master_400_Point_Audit_Checklist_v1.0.0.pdf"'
    );
    res.setHeader('Cache-Control', 'public, max-age=3600');
    fs.createReadStream(pdfPath).pipe(res);
  });

  app.get('/api/audit-stream', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const send = (ev: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      const normalized = normalizeInputUrl(rawUrl);
      await assertPublicTargetHost(normalized);
      const out = await executeOneShotAudit(normalized, p => send('progress', p));
      send('done', out);
    } catch (err) {
      send('err', { message: err instanceof Error ? err.message : 'Audit failed' });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  app.get('/api/reports/:filename', (req, res) => {
    const fname = req.params.filename;
    if (!/^spymaster-[a-zA-Z0-9._-]+\.(html|pdf)$/.test(fname)) {
      res.status(400).send('Invalid report filename');
      return;
    }
    const resolvedPath = path.resolve(OUT_DIR, fname);
    if (!resolvedPath.startsWith(OUT_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).send('Report not found');
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (fname.endsWith('.pdf')) {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    } else {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
    }
    fs.createReadStream(resolvedPath).pipe(res);
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`The SEO Spymaster listening on http://localhost:${PORT}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
