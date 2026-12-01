import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedByRobots, parseHtmlSignals, parseRobotsTxt } from './auditor.ts';
import type { AuditEvidence } from './auditor.ts';
import { evalAll400Controls } from './evaluator.ts';
import { buildHtmlReport } from './report.ts';

test('parseRobotsTxt and isAllowedByRobots honor longest match and allow precedence', () => {
  const raw = `
User-agent: *
Disallow: /private/
Allow: /private/public-page.html
Sitemap: https://example.com/sitemap.xml

User-agent: Googlebot
Disallow: /no-google/
`;
  const parsed = parseRobotsTxt(raw);
  assert.deepEqual(parsed.sitemaps, ['https://example.com/sitemap.xml']);
  assert.equal(parsed.syntaxWarnings.length, 0);

  assert.equal(isAllowedByRobots(parsed, 'Bingbot', '/private/secret').allowed, false);
  assert.equal(isAllowedByRobots(parsed, 'Bingbot', '/private/public-page.html').allowed, true);
  assert.equal(isAllowedByRobots(parsed, 'Googlebot', '/no-google/test').allowed, false);
  assert.equal(isAllowedByRobots(parsed, 'OAI-SearchBot', '/').allowed, true);
});

test('parseHtmlSignals extracts title, canonical, JSON-LD, links, and prompt-injection checks', () => {
  const html = `
    <html lang="en">
      <head>
        <title>Example Domain</title>
        <meta name="description" content="Sample description">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="canonical" href="https://example.com/">
        <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Example","url":"https://example.com"}</script>
      </head>
      <body>
        <h1>Example Heading</h1>
        <p>Hello world content body for testing parser extraction accurately.</p>
        <a href="/about">About</a>
        <a href="https://iana.org">IANA</a>
      </body>
    </html>
  `;
  const sig = parseHtmlSignals(html, 'https://example.com/');
  assert.equal(sig.title, 'Example Domain');
  assert.equal(sig.htmlLang, 'en');
  assert.deepEqual(sig.canonicals, ['https://example.com/']);
  assert.equal(sig.jsonLdBlocks.length, 1);
  assert.equal(sig.jsonLdErrors.length, 0);
  assert.equal(sig.links.length, 2);
  assert.equal(sig.links[0].internal, true);
  assert.equal(sig.links[1].internal, false);
  assert.equal(sig.promptInjectionHits.length, 0);
});

test('evalAll400Controls never fakes NT controls as PASS and generates valid HTML manifest', () => {
  const mockEvidence: AuditEvidence = {
    meta: {
      inputUrl: 'https://example.com',
      normalizedUrl: 'https://example.com/',
      hostname: 'example.com',
      startedAt: '2026-11-30T18:00:00.000Z',
      finishedAt: '2026-11-30T18:00:05.000Z',
      durationMs: 5000,
    },
    dns: { ok: true, addresses: [{ address: '93.184.216.34', family: 4 }], timestamp: '2026-11-30T18:00:01.000Z' },
    tls: {
      ok: true,
      authorized: true,
      subject: 'example.com',
      issuer: 'DigiCert',
      validFrom: '2026-01-01',
      validTo: '2027-01-01',
      daysRemaining: 60,
      timestamp: '2026-11-30T18:00:01.000Z',
    },
    httpVariant: {
      ok: true,
      finalUrl: 'https://example.com/',
      status: 200,
      hops: [
        { url: 'http://example.com/', status: 301, headers: { location: 'https://example.com/' }, ttfbMs: 50 },
        { url: 'https://example.com/', status: 200, headers: {}, ttfbMs: 50 },
      ],
      headers: {},
      byteLength: 100,
      body: '',
      totalMs: 100,
      timestamp: '2026-11-30T18:00:01.000Z',
    },
    hostVariant: {
      ok: true,
      finalUrl: 'https://example.com/',
      status: 200,
      hops: [
        { url: 'https://www.example.com/', status: 301, headers: { location: 'https://example.com/' }, ttfbMs: 50 },
        { url: 'https://example.com/', status: 200, headers: {}, ttfbMs: 50 },
      ],
      headers: {},
      byteLength: 100,
      body: '',
      totalMs: 100,
      timestamp: '2026-11-30T18:00:01.000Z',
    },
    homepage: {
      ok: true,
      finalUrl: 'https://example.com/',
      status: 200,
      hops: [{ url: 'https://example.com/', status: 200, headers: {}, ttfbMs: 50 }],
      headers: { 'content-encoding': 'gzip' },
      byteLength: 500,
      body: '<html><head><title>Example</title></head><body><h1>Example</h1><p>' + 'word '.repeat(30) + '</p></body></html>',
      totalMs: 50,
      timestamp: '2026-11-30T18:00:01.000Z',
    },
    bots: {
      googlebot: { ok: true, finalUrl: 'https://example.com/', status: 200, hops: [], headers: {}, byteLength: 500, body: 'ok', totalMs: 50, timestamp: '2026-11-30T18:00:02.000Z' },
      bingbot: { ok: true, finalUrl: 'https://example.com/', status: 200, hops: [], headers: {}, byteLength: 500, body: 'ok', totalMs: 50, timestamp: '2026-11-30T18:00:02.000Z' },
      oaiSearchBot: { ok: true, finalUrl: 'https://example.com/', status: 200, hops: [], headers: {}, byteLength: 500, body: 'ok', totalMs: 50, timestamp: '2026-11-30T18:00:02.000Z' },
      gptBot: { ok: true, finalUrl: 'https://example.com/', status: 200, hops: [], headers: {}, byteLength: 500, body: 'ok', totalMs: 50, timestamp: '2026-11-30T18:00:02.000Z' },
    },
    robots: {
      url: 'https://example.com/robots.txt',
      status: 404,
      byteLength: 0,
      error: null,
      parsed: null,
      rawSnippet: '',
      timestamp: '2026-11-30T18:00:02.000Z',
    },
    sitemaps: { urls: [], files: [], totalLocs: 0, errors: [] },
    crawledPages: [
      {
        url: 'https://example.com/',
        finalUrl: 'https://example.com/',
        status: 200,
        hops: [{ url: 'https://example.com/', status: 200, headers: {}, ttfbMs: 50 }],
        headers: { 'content-encoding': 'gzip' },
        ttfbMs: 50,
        byteLength: 500,
        depth: 0,
        signals: parseHtmlSignals(
          '<html><head><title>Example</title></head><body><h1>Example</h1><p>' + 'word '.repeat(30) + '</p></body></html>',
          'https://example.com/'
        ),
      },
    ],
    renderedPages: [],
    outboundSample: [],
    mediaSample: [],
    pdfSample: [],
    deleted404Probe: {
      ok: true,
      finalUrl: 'https://example.com/nonexistent',
      status: 404,
      hops: [],
      headers: {},
      byteLength: 0,
      body: '',
      totalMs: 40,
      timestamp: '2026-11-30T18:00:02.000Z',
    },
    platform: { cloudflare: false, blogger: false, detectedServer: null },
  };

  const evalRes = evalAll400Controls(mockEvidence);
  assert.equal(evalRes.evaluations.length, 400);

  // CrUX field metrics must remain NT
  const lcpField = evalRes.evaluations.find(e => e.id === 'SM-13-01');
  assert.equal(lcpField?.status, 'NT');

  // Missing sitemap must be F
  const smSyntax = evalRes.evaluations.find(e => e.id === 'SM-05-01');
  assert.equal(smSyntax?.status, 'F');

  // E-commerce should be NA
  const commerce = evalRes.evaluations.find(e => e.id === 'SM-16-01');
  assert.equal(commerce?.status, 'NA');

  const html = buildHtmlReport(mockEvidence, evalRes);
  assert.ok(html.includes('id="spymaster-audit-manifest"'));
  assert.ok(html.includes('SM-20-20'));
});

test('evalAll400Controls in browser-static mode leaves server-only probes NT without false failures', () => {
  const htmlBody =
    '<html lang="en"><head><title>Static Test Site</title><meta name="description" content="Sample description for test"></head><body><h1>Static Heading</h1><p>' +
    'word '.repeat(35) +
    '</p></body></html>';
  const staticEvidence: AuditEvidence = {
    meta: {
      inputUrl: 'https://example.com',
      normalizedUrl: 'https://example.com/',
      hostname: 'example.com',
      startedAt: '2026-11-30T18:00:00.000Z',
      finishedAt: '2026-11-30T18:00:02.000Z',
      durationMs: 2000,
      auditMode: 'browser-static',
    },
    dns: { ok: true, addresses: [{ address: '93.184.216.34', family: 4 }], timestamp: '2026-11-30T18:00:01.000Z' },
    tls: null,
    httpVariant: null,
    hostVariant: null,
    homepage: {
      ok: true,
      finalUrl: 'https://example.com/',
      status: 200,
      hops: [{ url: 'https://example.com/', status: 200, headers: {}, ttfbMs: 90 }],
      headers: {},
      byteLength: htmlBody.length,
      body: htmlBody,
      totalMs: 90,
      timestamp: '2026-11-30T18:00:01.000Z',
    },
    bots: {},
    robots: {
      url: 'https://example.com/robots.txt',
      status: 200,
      byteLength: 24,
      error: null,
      parsed: parseRobotsTxt('User-agent: *\nAllow: /\n'),
      rawSnippet: 'User-agent: *\nAllow: /\n',
      timestamp: '2026-11-30T18:00:01.000Z',
    },
    sitemaps: { urls: [], files: [], totalLocs: 0, errors: [] },
    crawledPages: [
      {
        url: 'https://example.com/',
        finalUrl: 'https://example.com/',
        status: 200,
        hops: [{ url: 'https://example.com/', status: 200, headers: {}, ttfbMs: 90 }],
        headers: {},
        ttfbMs: 90,
        byteLength: htmlBody.length,
        depth: 0,
        signals: parseHtmlSignals(htmlBody, 'https://example.com/'),
      },
    ],
    renderedPages: [],
    outboundSample: [],
    mediaSample: [],
    pdfSample: [],
    deleted404Probe: null,
    platform: { cloudflare: false, blogger: false, detectedServer: null },
  };

  const evalRes = evalAll400Controls(staticEvidence);
  const byId = new Map(evalRes.evaluations.map(e => [e.id, e.status]));

  assert.equal(byId.get('SM-02-03'), 'NT'); // TLS cert chain not probed in browser
  assert.equal(byId.get('SM-02-05'), 'NT'); // HTTP->HTTPS redirect chain not probed in browser
  assert.equal(byId.get('SM-04-03'), 'NT'); // X-Robots-Tag header hidden by browser CORS when unexposed
  assert.equal(byId.get('SM-04-04'), 'NT'); // X-Robots-Tag conflict check needs header visibility
  assert.equal(byId.get('SM-07-02'), 'NT'); // Server Chromium render not executed
  assert.equal(byId.get('SM-13-18'), 'NT'); // Content-Encoding header hidden by browser CORS when unexposed
  assert.equal(byId.get('SM-02-01'), 'P');  // Homepage HTTP 200 passed
  assert.equal(byId.get('SM-19-06'), 'P');  // Homepage not noindex/disallowed
});
