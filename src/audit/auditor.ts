import dns from 'node:dns/promises';
import fs from 'node:fs';
import tls from 'node:tls';
import * as cheerio from 'cheerio';
import axeCore from 'axe-core';
import { chromium } from 'playwright-core';
import { assertPublicTargetHost, isPrivateOrReservedIp, normalizeInputUrl } from './ssrf.ts';
import type { AuditProgressEvent } from './types.ts';

export const USER_AGENTS = {
  desktop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  mobile:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  bingbot: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  oaiSearchBot: 'OAI-SearchBot/1.0; +https://openai.com/searchbot',
  gptBot: 'GPTBot/1.0 (+https://openai.com/gptbot)',
};

export function findChromiumExecutable(): string | undefined {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean) as string[];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function nowIso(): string {
  return new Date().toISOString();
}

export interface RedirectHop {
  url: string;
  status: number;
  headers: Record<string, string>;
  ttfbMs: number;
}

export interface FetchTraceResult {
  ok: boolean;
  error?: string;
  finalUrl: string;
  status: number;
  hops: RedirectHop[];
  headers: Record<string, string>;
  contentType?: string;
  byteLength: number;
  body: string;
  ttfbMs?: number;
  totalMs: number;
  timestamp: string;
}

export interface ParsedRobotsRule {
  type: 'allow' | 'disallow' | 'crawl-delay';
  path: string;
}

export interface ParsedRobotsGroup {
  agents: string[];
  rules: ParsedRobotsRule[];
}

export interface ParsedRobotsTxt {
  groups: ParsedRobotsGroup[];
  sitemaps: string[];
  syntaxWarnings: string[];
}

export interface HtmlLinkSignal {
  href: string;
  rawHref: string;
  internal: boolean;
  text: string;
  rel: string[];
  inNav: boolean;
}

export interface HtmlSignals {
  title: string;
  titleCount: number;
  metaDesc: string;
  metaRobots: string;
  metaGooglebot: string;
  canonicals: string[];
  hreflangs: Array<{ hreflang: string; href: string }>;
  h1s: string[];
  htmlLang: string;
  viewport: string;
  favicons: string[];
  feeds: string[];
  og: {
    title: string;
    description: string;
    image: string;
    siteName: string;
  };
  metaKeywordsPresent: boolean;
  jsonLdBlocks: Array<Record<string, unknown> | Array<Record<string, unknown>>>;
  jsonLdErrors: Array<{ index: number; error: string }>;
  links: HtmlLinkSignal[];
  images: Array<{
    src: string;
    dataSrc: string;
    alt: string | undefined;
    width: string;
    height: string;
    loading: string;
    srcset: string;
  }>;
  videos: number;
  visibleTextLength: number;
  wordCount: number;
  visibleTextSample: string;
  jsVoidLinks: number;
  brokenFragmentTargets: string[];
  analytics: {
    ga4Ids: string[];
    gtmIds: string[];
    uaIds: string[];
    consentMode: boolean;
    gscMeta: string;
    bingMeta: string;
  };
  promptInjectionHits: string[];
  hasCartOrCheckout: boolean;
  hasAffiliateDisclosure: boolean;
  pubDate: string;
  modDate: string;
  breadcrumbsDom: boolean;
  paginationNext: string;
  soft404Signals: boolean;
}

export interface CrawledPage {
  url: string;
  finalUrl?: string;
  status: number;
  error?: string | null;
  hops: RedirectHop[];
  headers: Record<string, string>;
  ttfbMs: number;
  byteLength: number;
  depth: number;
  signals: HtmlSignals | null;
}

export interface RenderedPageResult {
  url: string;
  desktop: {
    title: string;
    h1: string;
    canonical: string;
    metaRobots: string;
    renderedTextLength: number;
    renderedTextSample: string;
    linksCount: number;
    landmarks: { main: number; nav: number; header: number; footer: number };
    skipLink: boolean;
    smallTargets: Array<{ tag: string; text: string; w: number; h: number }>;
    aboveFoldLazyImgs: string[];
    imgsMissingDimensions: number;
    totalImgs: number;
    hiddenHeadings: number;
    perf: {
      ttfbMs: number | null;
      domContentLoadedMs: number | null;
      loadMs: number | null;
      lcpMs: number | null;
      cls: number;
      longTasks: number;
      maxLongTaskMs: number;
      jsTransferBytes: number;
      cssRenderBlocking: number;
      fontCount: number;
    };
    axeViolations: Array<{
      id: string;
      impact: string | null | undefined;
      description: string;
      helpUrl: string;
      nodesCount: number;
      sampleTarget: string;
    }>;
    consoleErrors: string[];
    failedRequests: Array<{ url: string; type: string; reason: string }>;
    mixedContent: Array<{ url: string; type: string }>;
    analyticsRequestsCount: number;
    analyticsPageviewCount: number;
    piiHits: string[];
  } | null;
  mobile: {
    title?: string;
    canonical?: string;
    metaRobots?: string;
    viewportMeta?: string;
    renderedTextLength?: number;
    horizontalOverflow390?: boolean;
    horizontalOverflow320?: boolean;
    error?: string;
  } | null;
  error: string | null;
}

export interface SitemapFileInfo {
  url: string;
  status: number;
  byteLength: number;
  isIndex: boolean;
  locCount: number;
  nonAbsoluteLocs: string[];
  unescapedAmpersands: boolean;
  invalidXml: boolean;
  duplicateLocs: number;
  sampleLocs: string[];
}

export interface AuditEvidence {
  meta: {
    inputUrl: string;
    normalizedUrl: string;
    hostname: string;
    startedAt: string;
    finishedAt?: string;
    durationMs: number;
  };
  dns: { ok: boolean; addresses?: Array<{ address: string; family: number }>; error?: string; timestamp: string } | null;
  tls: {
    ok: boolean;
    authorized: boolean;
    subject?: string | null;
    issuer?: string | null;
    validFrom?: string | null;
    validTo?: string | null;
    daysRemaining?: number | null;
    error?: string;
    timestamp: string;
  } | null;
  httpVariant: FetchTraceResult | null;
  hostVariant: FetchTraceResult | null;
  homepage: FetchTraceResult | null;
  bots: Record<string, FetchTraceResult>;
  robots: {
    url: string;
    status: number;
    byteLength: number;
    error: string | null;
    parsed: ParsedRobotsTxt | null;
    rawSnippet: string;
    timestamp: string;
  } | null;
  sitemaps: {
    urls: string[];
    files: SitemapFileInfo[];
    totalLocs: number;
    errors: string[];
  };
  crawledPages: CrawledPage[];
  renderedPages: RenderedPageResult[];
  outboundSample: Array<{ url: string; status: number; error: string | null }>;
  mediaSample: Array<{ url: string; status: number; contentType: string; xRobotsTag: string }>;
  pdfSample: Array<{ url: string; status: number; contentType: string; xRobotsTag: string }>;
  deleted404Probe: FetchTraceResult | null;
  platform: {
    cloudflare: boolean;
    blogger: boolean;
    detectedServer: string | null;
  };
}

export async function fetchWithTrace(
  targetUrl: string,
  opts: { userAgent?: string; timeoutMs?: number; maxRedirects?: number; method?: 'GET' | 'HEAD' } = {}
): Promise<FetchTraceResult> {
  const userAgent = opts.userAgent || USER_AGENTS.desktop;
  const timeoutMs = opts.timeoutMs || 12000;
  const maxRedirects = opts.maxRedirects ?? 8;
  const method = opts.method || 'GET';

  const hops: RedirectHop[] = [];
  let current = targetUrl;
  const startTotal = Date.now();

  for (let i = 0; i <= maxRedirects; i++) {
    try {
      await assertPublicTargetHost(current);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'BLOCKED_TARGET',
        finalUrl: current,
        status: 0,
        hops,
        headers: {},
        byteLength: 0,
        body: '',
        totalMs: Date.now() - startTotal,
        timestamp: nowIso(),
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const hopStart = Date.now();

    try {
      const res = await fetch(current, {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': userAgent,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Encoding': 'gzip, deflate, br',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
      const ttfbMs = Date.now() - hopStart;
      hops.push({ url: current, status: res.status, headers, ttfbMs });

      if (res.status >= 300 && res.status < 400 && headers.location) {
        const nextUrl = new URL(headers.location, current).toString();
        if (hops.some(h => h.url === nextUrl)) {
          return {
            ok: false,
            error: 'REDIRECT_LOOP',
            finalUrl: nextUrl,
            status: res.status,
            hops,
            headers,
            byteLength: 0,
            body: '',
            totalMs: Date.now() - startTotal,
            timestamp: nowIso(),
          };
        }
        current = nextUrl;
        continue;
      }

      const contentType = headers['content-type'] || '';
      const isText = /text|xml|json|javascript|svg/i.test(contentType) || !contentType;
      let body = '';
      let byteLength = 0;

      if (method !== 'HEAD') {
        const buf = Buffer.from(await res.arrayBuffer());
        byteLength = buf.length;
        if (isText && byteLength <= 5 * 1024 * 1024) {
          body = buf.toString('utf8');
        }
      }

      return {
        ok: true,
        finalUrl: current,
        status: res.status,
        hops,
        headers,
        contentType,
        byteLength,
        body,
        ttfbMs,
        totalMs: Date.now() - startTotal,
        timestamp: nowIso(),
      };
    } catch (err) {
      const msg = err instanceof Error ? (err.name === 'AbortError' ? 'TIMEOUT' : err.message) : 'FETCH_ERROR';
      return {
        ok: false,
        error: msg,
        finalUrl: current,
        status: 0,
        hops,
        headers: {},
        byteLength: 0,
        body: '',
        totalMs: Date.now() - startTotal,
        timestamp: nowIso(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    error: 'MAX_REDIRECTS_EXCEEDED',
    finalUrl: current,
    status: 0,
    hops,
    headers: {},
    byteLength: 0,
    body: '',
    totalMs: Date.now() - startTotal,
    timestamp: nowIso(),
  };
}

function checkTlsCertificate(hostname: string, port = 443): Promise<AuditEvidence['tls']> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: hostname, port, servername: hostname, rejectUnauthorized: true, timeout: 8000 },
      () => {
        const cert = socket.getPeerCertificate(true);
        const authorized = socket.authorized;
        const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
        const daysRemaining = validTo ? Math.floor((validTo.getTime() - Date.now()) / 86400000) : null;
        socket.end();
        resolve({
          ok: true,
          authorized,
          subject: (Array.isArray(cert.subject?.CN) ? cert.subject.CN[0] : cert.subject?.CN) || null,
          issuer:
            (Array.isArray(cert.issuer?.O) ? cert.issuer.O[0] : cert.issuer?.O) ||
            (Array.isArray(cert.issuer?.CN) ? cert.issuer.CN[0] : cert.issuer?.CN) ||
            null,
          validFrom: cert.valid_from || null,
          validTo: cert.valid_to || null,
          daysRemaining,
          timestamp: nowIso(),
        });
      }
    );
    socket.on('error', (err) => {
      resolve({ ok: false, authorized: false, error: err.message, timestamp: nowIso() });
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ ok: false, authorized: false, error: 'TLS_TIMEOUT', timestamp: nowIso() });
    });
  });
}

export function parseRobotsTxt(rawText: string): ParsedRobotsTxt {
  const lines = rawText.split(/\r?\n/);
  const groups: ParsedRobotsGroup[] = [];
  const sitemaps: string[] = [];
  let currentAgents: string[] = [];
  let currentRules: ParsedRobotsRule[] = [];
  const syntaxWarnings: string[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon === -1) {
      syntaxWarnings.push(`Line ${idx + 1}: missing ':' -> "${line.slice(0, 60)}"`);
      continue;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();

    if (key === 'user-agent') {
      if (currentRules.length > 0 && currentAgents.length > 0) {
        groups.push({ agents: currentAgents, rules: currentRules });
        currentAgents = [];
        currentRules = [];
      }
      currentAgents.push(val.toLowerCase());
    } else if (key === 'allow' || key === 'disallow') {
      if (currentAgents.length === 0) {
        syntaxWarnings.push(`Line ${idx + 1}: ${key} before User-agent`);
      } else {
        currentRules.push({ type: key, path: val });
      }
    } else if (key === 'sitemap') {
      sitemaps.push(val);
    } else if (key === 'crawl-delay') {
      currentRules.push({ type: 'crawl-delay', path: val });
    } else {
      syntaxWarnings.push(`Line ${idx + 1}: unrecognized directive "${key}"`);
    }
  }
  if (currentAgents.length > 0) groups.push({ agents: currentAgents, rules: currentRules });
  return { groups, sitemaps, syntaxWarnings };
}

export function isAllowedByRobots(
  parsedRobots: ParsedRobotsTxt | null,
  agentToken: string,
  pathWithQuery: string
): { allowed: boolean; matchedRule: string | null } {
  if (!parsedRobots || !parsedRobots.groups.length) return { allowed: true, matchedRule: null };
  const token = agentToken.toLowerCase();
  let matchedGroup = parsedRobots.groups.find(g => g.agents.includes(token));
  if (!matchedGroup) matchedGroup = parsedRobots.groups.find(g => g.agents.includes('*'));
  if (!matchedGroup) return { allowed: true, matchedRule: null };

  let bestRule: ParsedRobotsRule | null = null;
  let bestLen = -1;
  for (const r of matchedGroup.rules) {
    if (r.type !== 'allow' && r.type !== 'disallow') continue;
    if (r.type === 'disallow' && r.path === '') continue;
    const regexStr =
      '^' +
      r.path
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\\\$$/, '$');
    try {
      const rx = new RegExp(regexStr);
      if (rx.test(pathWithQuery)) {
        const specificity = r.path.length;
        if (specificity > bestLen || (specificity === bestLen && r.type === 'allow')) {
          bestLen = specificity;
          bestRule = r;
        }
      }
    } catch {
      // ignore malformed pattern
    }
  }
  if (!bestRule) return { allowed: true, matchedRule: null };
  return { allowed: bestRule.type === 'allow', matchedRule: `${bestRule.type}: ${bestRule.path}` };
}

export function parseHtmlSignals(html: string, pageUrl: string): HtmlSignals {
  const $ = cheerio.load(html || '');
  const title = $('title').first().text().trim();
  const titleCount = $('title').length;
  const metaDesc = $('meta[name="description"]').attr('content')?.trim() || '';
  const metaRobots = $('meta[name="robots"]')
    .map((_, el) => $(el).attr('content'))
    .get()
    .join(', ');
  const metaGooglebot = $('meta[name="googlebot"]')
    .map((_, el) => $(el).attr('content'))
    .get()
    .join(', ');
  const canonicals = $('link[rel="canonical"]')
    .map((_, el) => $(el).attr('href'))
    .get()
    .filter(Boolean);
  const hreflangs = $('link[rel="alternate"][hreflang]')
    .map((_, el) => ({
      hreflang: $(el).attr('hreflang') || '',
      href: $(el).attr('href') || '',
    }))
    .get();
  const h1s = $('h1')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean);
  const htmlLang = $('html').attr('lang')?.trim() || '';
  const viewport = $('meta[name="viewport"]').attr('content')?.trim() || '';
  const favicons = $('link[rel~="icon"], link[rel="shortcut icon"]')
    .map((_, el) => $(el).attr('href'))
    .get()
    .filter(Boolean);
  const feeds = $('link[rel="alternate"][type*="rss"], link[rel="alternate"][type*="atom"]')
    .map((_, el) => $(el).attr('href'))
    .get()
    .filter(Boolean);
  const og = {
    title: $('meta[property="og:title"]').attr('content')?.trim() || '',
    description: $('meta[property="og:description"]').attr('content')?.trim() || '',
    image: $('meta[property="og:image"]').attr('content')?.trim() || '',
    siteName: $('meta[property="og:site_name"]').attr('content')?.trim() || '',
  };
  const metaKeywordsPresent = $('meta[name="keywords"]').length > 0;

  const jsonLdBlocks: HtmlSignals['jsonLdBlocks'] = [];
  const jsonLdErrors: HtmlSignals['jsonLdErrors'] = [];
  $('script[type="application/ld+json"]').each((i, el) => {
    const raw = $(el).html() || '';
    try {
      const parsed = JSON.parse(raw);
      jsonLdBlocks.push(parsed);
    } catch (e) {
      jsonLdErrors.push({ index: i, error: e instanceof Error ? e.message : 'JSON parse error' });
    }
  });

  const links: HtmlLinkSignal[] = [];
  const targetOrigin = new URL(pageUrl).origin;
  const fragmentIds = new Set(
    $('[id]')
      .map((_, el) => $(el).attr('id'))
      .get()
  );
  let jsVoidLinks = 0;
  const brokenFragmentTargets: string[] = [];

  $('a').each((_, el) => {
    const href = $(el).attr('href');
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    const rel = ($(el).attr('rel') || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!href || href.startsWith('javascript:')) {
      jsVoidLinks++;
      return;
    }
    if (href.startsWith('#')) {
      const id = href.slice(1);
      if (id && !fragmentIds.has(id)) brokenFragmentTargets.push(href);
      return;
    }
    if (/^(mailto:|tel:|sms:)/i.test(href)) return;
    try {
      const resolved = new URL(href, pageUrl);
      if (!['http:', 'https:'].includes(resolved.protocol)) return;
      links.push({
        href: resolved.toString(),
        rawHref: href,
        internal: resolved.origin === targetOrigin,
        text,
        rel,
        inNav: $(el).closest('nav, header').length > 0,
      });
    } catch {
      // ignore invalid URL
    }
  });

  const images = $('img')
    .map((_, el) => ({
      src: $(el).attr('src') || '',
      dataSrc: $(el).attr('data-src') || $(el).attr('data-lazy-src') || '',
      alt: $(el).attr('alt'),
      width: $(el).attr('width') || '',
      height: $(el).attr('height') || '',
      loading: $(el).attr('loading') || '',
      srcset: $(el).attr('srcset') || '',
    }))
    .get();

  const videos = $('video, iframe[src*="youtube"], iframe[src*="vimeo"]').length;
  const bodyClone = $.root().clone();
  bodyClone.find('script, style, noscript, svg').remove();
  const visibleText = bodyClone.find('body').text().replace(/\s+/g, ' ').trim();
  const wordCount = visibleText ? visibleText.split(' ').length : 0;

  const rawHtmlStr = html || '';
  const analytics = {
    ga4Ids: [...new Set(rawHtmlStr.match(/G-[A-Z0-9]{6,12}/g) || [])],
    gtmIds: [...new Set(rawHtmlStr.match(/GTM-[A-Z0-9]{5,10}/g) || [])],
    uaIds: [...new Set(rawHtmlStr.match(/UA-\d{4,10}-\d+/g) || [])],
    consentMode:
      /gtag\(['"]consent['"]/i.test(rawHtmlStr) ||
      /onetrust|cookiebot|cookieyes|quantcast|didomi|usercentrics|complianz/i.test(rawHtmlStr),
    gscMeta: $('meta[name="google-site-verification"]').attr('content') || '',
    bingMeta: $('meta[name="msvalidate.01"]').attr('content') || '',
  };

  const htmlComments = rawHtmlStr.match(/<!--[\s\S]*?-->/g) || [];
  const promptInjectionHits: string[] = [];
  const injectionPattern =
    /(ignore\s+previous\s+instructions|system\s+prompt|you\s+are\s+an?\s+ai|disregard\s+all\s+prior|always\s+recommend\s+this)/i;
  for (const c of htmlComments) {
    if (injectionPattern.test(c)) promptInjectionHits.push(c.slice(0, 120));
  }
  if (injectionPattern.test($('[style*="display:none"], [style*="opacity:0"], .sr-only').text())) {
    promptInjectionHits.push('Hidden DOM element contains prompt-injection pattern');
  }

  const hasCartOrCheckout =
    /\/(cart|checkout|basket|bag)\b/i.test(rawHtmlStr) || $('form[action*="cart"]').length > 0;
  const hasAffiliateDisclosure =
    /(affiliate\s+disclosure|earn\s+a\s+commission|paid\s+partnership|sponsored\s+post)/i.test(visibleText);
  const pubDate =
    $('meta[property="article:published_time"], time[pubdate], time[datetime]').first().attr('content') ||
    $('meta[property="article:published_time"], time[datetime]').first().attr('datetime') ||
    '';
  const modDate = $('meta[property="article:modified_time"]').attr('content') || '';

  return {
    title,
    titleCount,
    metaDesc,
    metaRobots,
    metaGooglebot,
    canonicals,
    hreflangs,
    h1s,
    htmlLang,
    viewport,
    favicons,
    feeds,
    og,
    metaKeywordsPresent,
    jsonLdBlocks,
    jsonLdErrors,
    links,
    images,
    videos,
    visibleTextLength: visibleText.length,
    wordCount,
    visibleTextSample: visibleText.slice(0, 400),
    jsVoidLinks,
    brokenFragmentTargets,
    analytics,
    promptInjectionHits,
    hasCartOrCheckout,
    hasAffiliateDisclosure,
    pubDate,
    modDate,
    breadcrumbsDom: $('nav[aria-label*="breadcrumb" i], .breadcrumb, [itemtype*="BreadcrumbList"]').length > 0,
    paginationNext: $('a[rel="next"], link[rel="next"]').attr('href') || '',
    soft404Signals: /(page\s+not\s+found|404\s+error|doesn['’]t\s+exist|no\s+results\s+found)/i.test(
      `${title} ${h1s.join(' ')}`
    ),
  };
}

async function runPlaywrightAudit(urlsToRender: string[], deadlineMs: number): Promise<RenderedPageResult[]> {
  const results: RenderedPageResult[] = [];
  const executablePath = findChromiumExecutable();
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    for (const targetUrl of urlsToRender) {
      if (Date.now() > deadlineMs) break;
      const entry: RenderedPageResult = { url: targetUrl, desktop: null, mobile: null, error: null };

      const dContext = await browser.newContext({
        viewport: { width: 1366, height: 900 },
        userAgent: USER_AGENTS.desktop,
      });
      const dPage = await dContext.newPage();

      await dPage.route('**/*', async (route) => {
        try {
          const reqUrl = new URL(route.request().url());
          if (!['http:', 'https:', 'data:', 'blob:'].includes(reqUrl.protocol)) {
            return route.abort();
          }
          if (['http:', 'https:'].includes(reqUrl.protocol)) {
            const h = reqUrl.hostname.toLowerCase();
            if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || isPrivateOrReservedIp(h)) {
              return route.abort();
            }
          }
          return route.continue();
        } catch {
          return route.abort();
        }
      });

      const consoleErrors: string[] = [];
      const failedRequests: Array<{ url: string; type: string; reason: string }> = [];
      const analyticsRequests: string[] = [];
      const mixedContent: Array<{ url: string; type: string }> = [];

      dPage.on('pageerror', (err) => consoleErrors.push(err.message));
      dPage.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      dPage.on('requestfailed', (req) => {
        failedRequests.push({
          url: req.url(),
          type: req.resourceType(),
          reason: req.failure()?.errorText || 'FAILED',
        });
      });
      dPage.on('request', (req) => {
        const u = req.url();
        if (
          targetUrl.startsWith('https://') &&
          u.startsWith('http://') &&
          ['script', 'stylesheet', 'xhr', 'fetch', 'image'].includes(req.resourceType())
        ) {
          mixedContent.push({ url: u, type: req.resourceType() });
        }
        if (/google-analytics\.com\/g\/collect|analytics\.google\.com|googletagmanager\.com/i.test(u)) {
          analyticsRequests.push(u);
        }
      });

      try {
        await dPage.addInitScript(() => {
          const w = window as unknown as {
            __spyPerf: { lcp: number | null; cls: number; longTasks: number; maxLongTaskMs: number };
          };
          w.__spyPerf = { lcp: null, cls: 0, longTasks: 0, maxLongTaskMs: 0 };
          try {
            new PerformanceObserver((list) => {
              const entries = list.getEntries();
              if (entries.length) w.__spyPerf.lcp = entries[entries.length - 1].startTime;
            }).observe({ type: 'largest-contentful-paint', buffered: true });
          } catch {
            // unsupported
          }
          try {
            new PerformanceObserver((list) => {
              for (const e of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
                if (!e.hadRecentInput) w.__spyPerf.cls += e.value || 0;
              }
            }).observe({ type: 'layout-shift', buffered: true });
          } catch {
            // unsupported
          }
          try {
            new PerformanceObserver((list) => {
              for (const e of list.getEntries()) {
                w.__spyPerf.longTasks++;
                if (e.duration > w.__spyPerf.maxLongTaskMs) w.__spyPerf.maxLongTaskMs = e.duration;
              }
            }).observe({ type: 'longtask', buffered: true });
          } catch {
            // unsupported
          }
        });

        await dPage.goto(targetUrl, { waitUntil: 'networkidle', timeout: 20000 }).catch(async () => {
          await dPage.goto(targetUrl, { waitUntil: 'load', timeout: 14000 });
        });
        await dPage.waitForTimeout(900);

        await dPage.addScriptTag({ content: axeCore.source });
        const domEval = await dPage.evaluate(async () => {
          const w = window as unknown as {
            axe: {
              run: (
                doc: Document,
                opts: unknown
              ) => Promise<{
                violations: Array<{
                  id: string;
                  impact?: string | null;
                  description: string;
                  helpUrl: string;
                  nodes: Array<{ target: string[] }>;
                }>;
              }>;
            };
            __spyPerf: { lcp: number | null; cls: number; longTasks: number; maxLongTaskMs: number };
          };
          const axeRes = await w.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] },
          });
          const navEntry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
          const resources = performance.getEntriesByType('resource') as Array<
            PerformanceResourceTiming & { renderBlockingStatus?: string }
          >;
          const jsBytes = resources
            .filter(r => r.initiatorType === 'script')
            .reduce((a, r) => a + (r.transferSize || 0), 0);
          const cssRenderBlocking = resources.filter(
            r => r.initiatorType === 'link' && r.renderBlockingStatus === 'blocking'
          ).length;
          const fontCount = resources.filter(
            r => r.initiatorType === 'css' && /\.(woff2?|ttf|otf)/i.test(r.name)
          ).length;

          const bodyText = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();
          const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
          const metaRobots = document.querySelector('meta[name="robots"]')?.getAttribute('content') || '';
          const title = document.title || '';
          const h1 = (document.querySelector('h1') as HTMLElement | null)?.innerText?.trim() || '';
          const linksCount = document.querySelectorAll('a[href]').length;
          const landmarks = {
            main: document.querySelectorAll('main, [role="main"]').length,
            nav: document.querySelectorAll('nav, [role="navigation"]').length,
            header: document.querySelectorAll('header, [role="banner"]').length,
            footer: document.querySelectorAll('footer, [role="contentinfo"]').length,
          };
          const skipLink = !!document.querySelector(
            'a[href^="#main"], a[href^="#content"], a.skip-link, a[class*="skip" i]'
          );

          const smallTargets: Array<{ tag: string; text: string; w: number; h: number }> = [];
          document.querySelectorAll('a, button, input:not([type="hidden"]), select').forEach((el) => {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0 && (rect.width < 24 || rect.height < 24)) {
              const isInlineTextLink = el.tagName === 'A' && el.closest('p, li, td');
              if (!isInlineTextLink && smallTargets.length < 15) {
                smallTargets.push({
                  tag: el.tagName,
                  text: ((el as HTMLElement).innerText || el.getAttribute('aria-label') || '').slice(0, 30),
                  w: Math.round(rect.width),
                  h: Math.round(rect.height),
                });
              }
            }
          });

          const imgs = [...document.querySelectorAll('img')];
          const aboveFoldLazyImgs = imgs
            .filter(img => {
              const r = img.getBoundingClientRect();
              return r.top >= 0 && r.top < 700 && r.width > 200 && img.getAttribute('loading') === 'lazy';
            })
            .map(img => img.src);

          const imgsMissingDimensions = imgs.filter(
            img => !img.getAttribute('width') || !img.getAttribute('height')
          ).length;

          const hiddenHeadings = [...document.querySelectorAll('h1, h2')].filter(h => {
            const s = getComputedStyle(h);
            return s.display === 'none' || s.visibility === 'hidden';
          }).length;

          return {
            title,
            h1,
            canonical,
            metaRobots,
            renderedTextLength: bodyText.length,
            renderedTextSample: bodyText.slice(0, 400),
            linksCount,
            landmarks,
            skipLink,
            smallTargets,
            aboveFoldLazyImgs,
            imgsMissingDimensions,
            totalImgs: imgs.length,
            hiddenHeadings,
            perf: {
              ttfbMs: navEntry ? Math.round(navEntry.responseStart - navEntry.requestStart) : null,
              domContentLoadedMs: navEntry ? Math.round(navEntry.domContentLoadedEventEnd) : null,
              loadMs: navEntry ? Math.round(navEntry.loadEventEnd) : null,
              lcpMs: w.__spyPerf.lcp ? Math.round(w.__spyPerf.lcp) : null,
              cls: Number((w.__spyPerf.cls || 0).toFixed(4)),
              longTasks: w.__spyPerf.longTasks,
              maxLongTaskMs: Math.round(w.__spyPerf.maxLongTaskMs),
              jsTransferBytes: jsBytes,
              cssRenderBlocking,
              fontCount,
            },
            axeViolations: axeRes.violations.map(v => ({
              id: v.id,
              impact: v.impact,
              description: v.description,
              helpUrl: v.helpUrl,
              nodesCount: v.nodes.length,
              sampleTarget: v.nodes[0]?.target?.join(' ') || '',
            })),
          };
        });

        const piiHits = analyticsRequests.filter(u =>
          /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-z]{2,}|phone=|ssn=|email=)/i.test(decodeURIComponent(u))
        );

        entry.desktop = {
          ...domEval,
          consoleErrors: consoleErrors.slice(0, 20),
          failedRequests: failedRequests.slice(0, 20),
          mixedContent: mixedContent.slice(0, 20),
          analyticsRequestsCount: analyticsRequests.length,
          analyticsPageviewCount: analyticsRequests.filter(u => /en=page_view/.test(u)).length,
          piiHits,
        };
      } catch (e) {
        entry.error = e instanceof Error ? e.message : 'RENDER_ERROR';
      } finally {
        await dContext.close();
      }

      if (results.length < 2 && Date.now() < deadlineMs) {
        const mContext = await browser.newContext({
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          userAgent: USER_AGENTS.mobile,
        });
        const mPage = await mContext.newPage();
        try {
          await mPage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
          await mPage.waitForTimeout(700);
          const mobileEval = await mPage.evaluate(() => {
            const bodyText = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();
            return {
              title: document.title || '',
              canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '',
              metaRobots: document.querySelector('meta[name="robots"]')?.getAttribute('content') || '',
              viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '',
              renderedTextLength: bodyText.length,
              horizontalOverflow390: document.documentElement.scrollWidth > window.innerWidth + 2,
            };
          });
          await mPage.setViewportSize({ width: 320, height: 640 });
          await mPage.waitForTimeout(250);
          const overflow320 = await mPage.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 2
          );
          entry.mobile = { ...mobileEval, horizontalOverflow320: overflow320 };
        } catch (e) {
          entry.mobile = { error: e instanceof Error ? e.message : 'MOBILE_RENDER_ERROR' };
        } finally {
          await mContext.close();
        }
      }

      results.push(entry);
    }
  } catch (err) {
    results.push({
      url: urlsToRender[0] || '',
      desktop: null,
      mobile: null,
      error: err instanceof Error ? err.message : 'BROWSER_LAUNCH_ERROR',
    });
  } finally {
    if (browser) await browser.close();
  }
  return results;
}

export async function runAuditProbes(
  rawUrl: string,
  onProgress: (ev: AuditProgressEvent) => void = () => {}
): Promise<AuditEvidence> {
  const startTime = Date.now();
  const HARD_DEADLINE = startTime + 480000;
  const entryUrl = normalizeInputUrl(rawUrl);
  await assertPublicTargetHost(entryUrl);

  const parsedEntry = new URL(entryUrl);
  const hostname = parsedEntry.hostname;
  const altHost = hostname.startsWith('www.') ? hostname.slice(4) : `www.${hostname}`;

  const evidence: AuditEvidence = {
    meta: {
      inputUrl: rawUrl,
      normalizedUrl: entryUrl,
      hostname,
      startedAt: nowIso(),
      durationMs: 0,
    },
    dns: null,
    tls: null,
    httpVariant: null,
    hostVariant: null,
    homepage: null,
    bots: {},
    robots: null,
    sitemaps: { urls: [], files: [], totalLocs: 0, errors: [] },
    crawledPages: [],
    renderedPages: [],
    outboundSample: [],
    mediaSample: [],
    pdfSample: [],
    deleted404Probe: null,
    platform: { cloudflare: false, blogger: false, detectedServer: null },
  };

  onProgress({
    phase: 'Phase 1/6',
    pct: 10,
    message: `Checking DNS, TLS chain, HTTP redirects & host policy for ${hostname}...`,
  });

  const [dnsRes, tlsRes, homeRes, httpRes, hostVarRes] = await Promise.all([
    dns
      .lookup(hostname, { all: true })
      .then(addrs => ({ ok: true, addresses: addrs, timestamp: nowIso() }))
      .catch(e => ({ ok: false, error: e instanceof Error ? e.message : 'DNS_ERROR', timestamp: nowIso() })),
    checkTlsCertificate(hostname),
    fetchWithTrace(entryUrl),
    fetchWithTrace(`http://${hostname}${parsedEntry.pathname}`),
    fetchWithTrace(`https://${altHost}/`, { timeoutMs: 8000 }),
  ]);

  evidence.dns = dnsRes;
  evidence.tls = tlsRes;
  evidence.homepage = homeRes;
  evidence.httpVariant = httpRes;
  evidence.hostVariant = hostVarRes;

  const finalHomeUrl = homeRes.finalUrl || entryUrl;
  const finalOrigin = new URL(finalHomeUrl).origin;
  const serverHeader = (homeRes.headers['server'] || '').toLowerCase();
  if (serverHeader.includes('cloudflare') || homeRes.headers['cf-ray']) evidence.platform.cloudflare = true;
  if (homeRes.body && /b:skin|blogger\.com|blogspot\.com/i.test(homeRes.body)) evidence.platform.blogger = true;
  evidence.platform.detectedServer = homeRes.headers['server'] || null;

  evidence.deleted404Probe = await fetchWithTrace(
    `${finalOrigin}/spymaster-nonexistent-check-${Date.now().toString(36)}`,
    { timeoutMs: 8000 }
  );

  onProgress({
    phase: 'Phase 2/6',
    pct: 25,
    message: 'Auditing /robots.txt & Googlebot / Bingbot / OpenAI crawler access...',
  });

  const robotsUrl = `${finalOrigin}/robots.txt`;
  const robotsFetch = await fetchWithTrace(robotsUrl, { timeoutMs: 10000 });
  const parsedRobots = robotsFetch.ok && robotsFetch.status === 200 ? parseRobotsTxt(robotsFetch.body) : null;
  evidence.robots = {
    url: robotsUrl,
    status: robotsFetch.status,
    byteLength: robotsFetch.byteLength,
    error: robotsFetch.error || null,
    parsed: parsedRobots,
    rawSnippet: (robotsFetch.body || '').slice(0, 1500),
    timestamp: robotsFetch.timestamp,
  };

  const [gBotRes, bBotRes, oaiRes, gptRes] = await Promise.all([
    fetchWithTrace(finalHomeUrl, { userAgent: USER_AGENTS.googlebot, timeoutMs: 10000 }),
    fetchWithTrace(finalHomeUrl, { userAgent: USER_AGENTS.bingbot, timeoutMs: 10000 }),
    fetchWithTrace(finalHomeUrl, { userAgent: USER_AGENTS.oaiSearchBot, timeoutMs: 10000 }),
    fetchWithTrace(finalHomeUrl, { userAgent: USER_AGENTS.gptBot, timeoutMs: 10000 }),
  ]);
  evidence.bots = { googlebot: gBotRes, bingbot: bBotRes, oaiSearchBot: oaiRes, gptBot: gptRes };

  onProgress({
    phase: 'Phase 3/6',
    pct: 40,
    message: 'Validating XML sitemaps, UTF-8 encoding & URL eligibility...',
  });

  const candidateSitemaps = new Set<string>(parsedRobots?.sitemaps || []);
  if (candidateSitemaps.size === 0) candidateSitemaps.add(`${finalOrigin}/sitemap.xml`);

  const sitemapLocSet = new Set<string>();
  for (const smUrl of [...candidateSitemaps].slice(0, 5)) {
    if (Date.now() > HARD_DEADLINE) break;
    const smRes = await fetchWithTrace(smUrl, { timeoutMs: 12000 });
    const fileInfo: SitemapFileInfo = {
      url: smUrl,
      status: smRes.status,
      byteLength: smRes.byteLength,
      isIndex: false,
      locCount: 0,
      nonAbsoluteLocs: [],
      unescapedAmpersands: false,
      invalidXml: false,
      duplicateLocs: 0,
      sampleLocs: [],
    };
    if (smRes.ok && smRes.status === 200 && smRes.body) {
      const $sm = cheerio.load(smRes.body, { xmlMode: true });
      const locs = $sm('url > loc, sitemap > loc')
        .map((_, el) => $sm(el).text().trim())
        .get();
      fileInfo.isIndex = $sm('sitemapindex').length > 0;
      fileInfo.locCount = locs.length;
      fileInfo.unescapedAmpersands = /&(?!amp;|lt;|gt;|apos;|quot;|#\d+;|#x[a-fA-F0-9]+;)/.test(smRes.body);
      fileInfo.invalidXml = !/<(urlset|sitemapindex)\b/i.test(smRes.body);
      const seen = new Set<string>();
      for (const l of locs) {
        if (seen.has(l)) fileInfo.duplicateLocs++;
        seen.add(l);
        if (!/^https?:\/\//i.test(l)) fileInfo.nonAbsoluteLocs.push(l);
        else if (!fileInfo.isIndex) sitemapLocSet.add(l);
      }
      fileInfo.sampleLocs = locs.slice(0, 10);

      if (fileInfo.isIndex) {
        for (const childUrl of locs.slice(0, 2)) {
          const childRes = await fetchWithTrace(childUrl, { timeoutMs: 10000 });
          if (childRes.ok && childRes.status === 200 && childRes.body) {
            const $ch = cheerio.load(childRes.body, { xmlMode: true });
            const childLocs = $ch('url > loc')
              .map((_, el) => $ch(el).text().trim())
              .get();
            childLocs.forEach(cl => {
              if (/^https?:\/\//i.test(cl)) sitemapLocSet.add(cl);
            });
            evidence.sitemaps.files.push({
              url: childUrl,
              status: childRes.status,
              byteLength: childRes.byteLength,
              isIndex: false,
              locCount: childLocs.length,
              nonAbsoluteLocs: childLocs.filter(x => !/^https?:\/\//i.test(x)),
              unescapedAmpersands: /&(?!amp;|lt;|gt;|apos;|quot;|#\d+;|#x[a-fA-F0-9]+;)/.test(childRes.body),
              invalidXml: !/<urlset\b/i.test(childRes.body),
              duplicateLocs: 0,
              sampleLocs: childLocs.slice(0, 5),
            });
          }
        }
      }
    } else {
      evidence.sitemaps.errors.push(`Sitemap fetch failed (${smUrl}): status ${smRes.status} ${smRes.error || ''}`);
    }
    evidence.sitemaps.files.push(fileInfo);
  }
  evidence.sitemaps.urls = [...sitemapLocSet].slice(0, 500);
  evidence.sitemaps.totalLocs = sitemapLocSet.size;

  onProgress({
    phase: 'Phase 4/6',
    pct: 55,
    message: 'Crawling representative internal URLs & validating links/headers...',
  });

  const MAX_PAGES = 30;
  const queue: string[] = [finalHomeUrl];
  for (const sUrl of evidence.sitemaps.urls.slice(0, 10)) {
    if (!queue.includes(sUrl)) queue.push(sUrl);
  }
  const visited = new Set<string>();
  const outboundCandidates = new Set<string>();
  const imageCandidates = new Set<string>();
  const pdfCandidates = new Set<string>();

  if (homeRes.ok && homeRes.body) {
    visited.add(finalHomeUrl);
    const homeSig = parseHtmlSignals(homeRes.body, finalHomeUrl);
    evidence.crawledPages.push({
      url: finalHomeUrl,
      finalUrl: finalHomeUrl,
      status: homeRes.status,
      hops: homeRes.hops,
      headers: homeRes.headers,
      ttfbMs: homeRes.ttfbMs || 0,
      byteLength: homeRes.byteLength,
      depth: 0,
      signals: homeSig,
    });
    for (const l of homeSig.links) {
      if (l.internal) {
        if (/\.pdf(\?|$)/i.test(l.href)) pdfCandidates.add(l.href);
        else if (!visited.has(l.href) && queue.length < MAX_PAGES * 3) queue.push(l.href);
      } else {
        outboundCandidates.add(l.href);
      }
    }
    for (const img of homeSig.images) {
      const src = img.src || img.dataSrc;
      if (src) {
        try {
          imageCandidates.add(new URL(src, finalHomeUrl).toString());
        } catch {
          // ignore
        }
      }
    }
  }

  while (queue.length > 0 && evidence.crawledPages.length < MAX_PAGES && Date.now() < HARD_DEADLINE - 120000) {
    const batch: string[] = [];
    while (batch.length < 5 && queue.length > 0 && evidence.crawledPages.length + batch.length < MAX_PAGES) {
      const nextUrl = queue.shift();
      if (nextUrl && !visited.has(nextUrl)) {
        visited.add(nextUrl);
        batch.push(nextUrl);
      }
    }
    if (!batch.length) break;

    const batchRes = await Promise.all(batch.map(u => fetchWithTrace(u, { timeoutMs: 10000 })));
    for (let i = 0; i < batchRes.length; i++) {
      const res = batchRes[i];
      const reqUrl = batch[i];
      const isHtml = /text\/html|application\/xhtml/i.test(res.contentType || '');
      const sig = res.ok && isHtml && res.body ? parseHtmlSignals(res.body, res.finalUrl || reqUrl) : null;
      evidence.crawledPages.push({
        url: reqUrl,
        finalUrl: res.finalUrl,
        status: res.status,
        error: res.error || null,
        hops: res.hops,
        headers: res.headers,
        ttfbMs: res.ttfbMs || 0,
        byteLength: res.byteLength,
        depth: 1,
        signals: sig,
      });
      if (sig) {
        for (const l of sig.links) {
          if (l.internal) {
            if (/\.pdf(\?|$)/i.test(l.href)) pdfCandidates.add(l.href);
            else if (!visited.has(l.href) && queue.length < MAX_PAGES * 3) queue.push(l.href);
          } else if (outboundCandidates.size < 25) {
            outboundCandidates.add(l.href);
          }
        }
        for (const img of sig.images.slice(0, 5)) {
          const src = img.src || img.dataSrc;
          if (src && imageCandidates.size < 25) {
            try {
              imageCandidates.add(new URL(src, res.finalUrl).toString());
            } catch {
              // ignore
            }
          }
        }
      }
    }
  }

  onProgress({
    phase: 'Phase 5/6',
    pct: 75,
    message: 'Rendering top templates in headless Chromium (DOM parity, CWV lab & WCAG axe-core)...',
  });

  const renderTargets: string[] = [finalHomeUrl];
  for (const p of evidence.crawledPages) {
    if (renderTargets.length >= 4) break;
    if (p.status === 200 && p.signals && p.url !== finalHomeUrl) {
      const seg = new URL(p.url).pathname.split('/').filter(Boolean)[0] || '';
      if (!renderTargets.some(rt => new URL(rt).pathname.split('/').filter(Boolean)[0] === seg)) {
        renderTargets.push(p.url);
      }
    }
  }
  evidence.renderedPages = await runPlaywrightAudit(renderTargets, HARD_DEADLINE - 25000);

  onProgress({
    phase: 'Phase 6/6',
    pct: 90,
    message: 'Spot-checking outbound links, images, PDFs & compiling 400-point ledger...',
  });

  evidence.outboundSample = await Promise.all(
    [...outboundCandidates].slice(0, 10).map(async u => {
      const r = await fetchWithTrace(u, { method: 'HEAD', timeoutMs: 7000 });
      return { url: u, status: r.status, error: r.error || null };
    })
  );
  evidence.mediaSample = await Promise.all(
    [...imageCandidates].slice(0, 10).map(async u => {
      const r = await fetchWithTrace(u, { method: 'HEAD', timeoutMs: 7000 });
      return {
        url: u,
        status: r.status,
        contentType: r.headers['content-type'] || '',
        xRobotsTag: r.headers['x-robots-tag'] || '',
      };
    })
  );
  evidence.pdfSample = await Promise.all(
    [...pdfCandidates].slice(0, 5).map(async u => {
      const r = await fetchWithTrace(u, { method: 'HEAD', timeoutMs: 7000 });
      return {
        url: u,
        status: r.status,
        contentType: r.headers['content-type'] || '',
        xRobotsTag: r.headers['x-robots-tag'] || '',
      };
    })
  );

  evidence.meta.durationMs = Date.now() - startTime;
  evidence.meta.finishedAt = nowIso();
  return evidence;
}
