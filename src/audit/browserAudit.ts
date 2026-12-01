import { evalAll400Controls } from './evaluator.ts';
import type {
  AuditEvidence,
  CrawledPage,
  FetchTraceResult,
  HtmlLinkSignal,
  HtmlSignals,
  SitemapFileInfo,
} from './evidenceTypes.ts';
import { buildHtmlReport } from './htmlReport.ts';
import { BLOCKED_HOSTNAMES, detectIpVersion, isPrivateOrReservedIp, normalizeInputUrl } from './ipValidation.ts';
import { parseRobotsTxt } from './robots.ts';
import type { AuditProgressEvent, AuditResponsePayload } from './types.ts';

function nowIso(): string {
  return new Date().toISOString();
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function queryDohEndpoint(
  endpointBase: string,
  hostname: string,
  recordType: 'A' | 'AAAA'
): Promise<Array<{ address: string; family: number }>> {
  const sep = endpointBase.includes('?') ? '&' : '?';
  const res = await fetchWithTimeout(
    `${endpointBase}${sep}name=${encodeURIComponent(hostname)}&type=${recordType}`,
    {
      headers: { Accept: 'application/dns-json' },
      credentials: 'omit',
    },
    6000
  );
  if (!res.ok) return [];
  const data = (await res.json()) as {
    Status?: number;
    Answer?: Array<{ type?: number; data?: string }>;
  };
  const answers = Array.isArray(data.Answer) ? data.Answer : [];
  const out: Array<{ address: string; family: number }> = [];
  for (const ans of answers) {
    if ((ans.type === 1 || ans.type === 28) && typeof ans.data === 'string') {
      const ver = detectIpVersion(ans.data);
      if (ver === 4 || ver === 6) {
        out.push({ address: ans.data, family: ver });
      }
    }
  }
  return out;
}

export async function resolveDnsBrowser(
  hostname: string
): Promise<{ ok: boolean; addresses: Array<{ address: string; family: number }>; error?: string; timestamp: string }> {
  const lower = hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(lower) || lower.endsWith('.local') || lower.endsWith('.internal')) {
    throw new Error(`Blocked non-public hostname: ${hostname}`);
  }
  const literalVer = detectIpVersion(lower);
  if (literalVer !== 0) {
    if (isPrivateOrReservedIp(lower)) {
      throw new Error(`Blocked private or reserved IP address: ${hostname}`);
    }
    return { ok: true, addresses: [{ address: lower, family: literalVer }], timestamp: nowIso() };
  }

  let addresses: Array<{ address: string; family: number }> = [];
  const endpoints = ['https://dns.google/resolve', 'https://cloudflare-dns.com/dns-query'];
  for (const ep of endpoints) {
    try {
      const [a, aaaa] = await Promise.all([
        queryDohEndpoint(ep, hostname, 'A'),
        queryDohEndpoint(ep, hostname, 'AAAA'),
      ]);
      addresses = [...a, ...aaaa];
      if (addresses.length > 0) break;
    } catch {
      // Try secondary DoH provider
    }
  }

  if (!addresses.length) {
    throw new Error(`Unable to resolve public DNS for ${hostname}. Verify the domain exists.`);
  }

  for (const addr of addresses) {
    if (isPrivateOrReservedIp(addr.address)) {
      throw new Error(`Domain ${hostname} resolves to a private or reserved network address and cannot be audited.`);
    }
  }

  return { ok: true, addresses, timestamp: nowIso() };
}

export async function browserFetchTrace(targetUrl: string, skipDirect = false): Promise<FetchTraceResult> {
  const { result } = await browserFetchTraceInternal(targetUrl, skipDirect);
  return result;
}

async function browserFetchTraceInternal(
  targetUrl: string,
  skipDirect = false
): Promise<{ result: FetchTraceResult; viaRelay: boolean }> {
  const start = Date.now();
  // 1) Direct browser CORS fetch first (fast, zero third-party proxy)
  if (!skipDirect) {
    try {
      const res = await fetchWithTimeout(
        targetUrl,
        {
          mode: 'cors',
          credentials: 'omit',
          redirect: 'follow',
        },
        4500
      );
      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
      const body = await res.text();
      const totalMs = Date.now() - start;
      const finalUrl = res.url || targetUrl;
      return {
        viaRelay: false,
        result: {
          ok: res.status > 0 && res.status < 400,
          finalUrl,
          status: res.status,
          hops: [{ url: finalUrl, status: res.status, headers, ttfbMs: totalMs }],
          headers,
          contentType: headers['content-type'] || '',
          byteLength: new TextEncoder().encode(body).length,
          body: body.slice(0, 1_500_000),
          ttfbMs: totalMs,
          totalMs,
          timestamp: nowIso(),
        },
      };
    } catch {
      // Target omitted CORS headers; try public fetch relays in parallel
    }
  }

  const tryJinaReader = async (): Promise<FetchTraceResult> => {
    const isTextTarget = /\.txt($|\?)/i.test(targetUrl);
    const relayUrl = `https://r.jina.ai/${targetUrl}`;
    const res = await fetchWithTimeout(
      relayUrl,
      {
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          'X-Return-Format': isTextTarget ? 'text' : 'html',
        },
      },
      9000
    );
    if (!res.ok) throw new Error(`Jina HTTP ${res.status}`);
    const json = (await res.json()) as {
      data?: {
        url?: string;
        finalUrl?: string;
        html?: string;
        text?: string;
        content?: string;
        warning?: string;
        httpStatus?: number;
      };
    };
    const d = json?.data;
    if (!d) throw new Error('Jina missing data');
    let code = Number(d.httpStatus || 0);
    if (!code && typeof d.warning === 'string') {
      const m = d.warning.match(/error\s+(\d{3})/i);
      if (m) code = Number(m[1]);
    }
    if (!code) code = 200;
    const body = isTextTarget
      ? typeof d.text === 'string'
        ? d.text
        : typeof d.content === 'string'
          ? d.content
          : typeof d.html === 'string'
            ? d.html
            : ''
      : typeof d.html === 'string'
        ? d.html
        : typeof d.text === 'string'
          ? d.text
          : '';
    if (code < 400 && !body) throw new Error('Jina empty body');
    const inferredCt = isTextTarget
      ? 'text/plain; charset=utf-8'
      : /^\s*(<\?xml|<urlset|<sitemapindex)/i.test(body)
        ? 'application/xml; charset=utf-8'
        : /<html|<!doctype/i.test(body.slice(0, 500))
          ? 'text/html; charset=utf-8'
          : '';
    const finalUrl = d.finalUrl || d.url || targetUrl;
    const totalMs = Date.now() - start;
    const headers: Record<string, string> = inferredCt ? { 'content-type': inferredCt } : {};
    return {
      ok: code >= 200 && code < 400,
      finalUrl,
      status: code,
      hops: [{ url: finalUrl, status: code, headers, ttfbMs: totalMs }],
      headers,
      contentType: inferredCt,
      byteLength: new TextEncoder().encode(body).length,
      body: body.slice(0, 1_500_000),
      ttfbMs: totalMs,
      totalMs,
      timestamp: nowIso(),
    };
  };

  const tryAllOrigins = async (): Promise<FetchTraceResult> => {
    const relayUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`;
    const res = await fetchWithTimeout(relayUrl, { credentials: 'omit' }, 6500);
    if (!res.ok) throw new Error('AllOrigins non-OK');
    const json = (await res.json()) as {
      contents?: string | null;
      status?: { url?: string; content_type?: string; http_code?: number; response_time?: number };
    };
    const code = Number(json?.status?.http_code || 0);
    if (code <= 0 || typeof json.contents !== 'string') throw new Error('AllOrigins empty');
    const body = json.contents;
    const ct = json.status?.content_type || '';
    const finalUrl = json.status?.url || targetUrl;
    const ttfbMs = Number(json.status?.response_time || Date.now() - start);
    const headers: Record<string, string> = ct ? { 'content-type': ct } : {};
    return {
      ok: code >= 200 && code < 400,
      finalUrl,
      status: code,
      hops: [{ url: finalUrl, status: code, headers, ttfbMs }],
      headers,
      contentType: ct,
      byteLength: new TextEncoder().encode(body).length,
      body: body.slice(0, 1_500_000),
      ttfbMs,
      totalMs: Date.now() - start,
      timestamp: nowIso(),
    };
  };

  const tryCodeTabs = async (): Promise<FetchTraceResult> => {
    const relay2 = `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`;
    const res = await fetchWithTimeout(relay2, { credentials: 'omit' }, 6500);
    if (res.status <= 0) throw new Error('CodeTabs empty');
    const body = await res.text();
    const ct = res.headers.get('content-type') || '';
    const totalMs = Date.now() - start;
    return {
      ok: res.status >= 200 && res.status < 400,
      finalUrl: targetUrl,
      status: res.status,
      hops: [{ url: targetUrl, status: res.status, headers: ct ? { 'content-type': ct } : {}, ttfbMs: totalMs }],
      headers: ct ? { 'content-type': ct } : {},
      contentType: ct,
      byteLength: new TextEncoder().encode(body).length,
      body: body.slice(0, 1_500_000),
      ttfbMs: totalMs,
      totalMs,
      timestamp: nowIso(),
    };
  };

  try {
    const result = await Promise.any([tryJinaReader(), tryAllOrigins(), tryCodeTabs()]);
    return { result, viaRelay: true };
  } catch {
    return {
      viaRelay: true,
      result: {
        ok: false,
        error: 'CORS_OR_RELAY_UNAVAILABLE',
        finalUrl: targetUrl,
        status: 0,
        hops: [],
        headers: {},
        byteLength: 0,
        body: '',
        totalMs: Date.now() - start,
        timestamp: nowIso(),
      },
    };
  }
}

export function parseHtmlSignalsBrowser(html: string, pageUrl: string): HtmlSignals {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html || '', 'text/html');

  const title = doc.querySelector('title')?.textContent?.trim() || '';
  const titleCount = doc.querySelectorAll('title').length;
  const metaDesc = doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() || '';
  const metaRobots = Array.from(doc.querySelectorAll('meta[name="robots"]'))
    .map(el => el.getAttribute('content') || '')
    .filter(Boolean)
    .join(', ');
  const metaGooglebot = Array.from(doc.querySelectorAll('meta[name="googlebot"]'))
    .map(el => el.getAttribute('content') || '')
    .filter(Boolean)
    .join(', ');

  const canonicals = Array.from(doc.querySelectorAll('link[rel="canonical"]'))
    .map(el => el.getAttribute('href') || '')
    .filter(Boolean);
  const hreflangs = Array.from(doc.querySelectorAll('link[rel="alternate"][hreflang]')).map(el => ({
    hreflang: el.getAttribute('hreflang') || '',
    href: el.getAttribute('href') || '',
  }));
  const h1s = Array.from(doc.querySelectorAll('h1'))
    .map(el => el.textContent?.trim() || '')
    .filter(Boolean);
  const htmlLang = doc.documentElement?.getAttribute('lang')?.trim() || '';
  const viewport = doc.querySelector('meta[name="viewport"]')?.getAttribute('content')?.trim() || '';
  const favicons = Array.from(doc.querySelectorAll('link[rel~="icon"], link[rel="shortcut icon"]'))
    .map(el => el.getAttribute('href') || '')
    .filter(Boolean);
  const feeds = Array.from(
    doc.querySelectorAll('link[rel="alternate"][type*="rss"], link[rel="alternate"][type*="atom"]')
  )
    .map(el => el.getAttribute('href') || '')
    .filter(Boolean);

  const og = {
    title: doc.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() || '',
    description: doc.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() || '',
    image: doc.querySelector('meta[property="og:image"]')?.getAttribute('content')?.trim() || '',
    siteName: doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content')?.trim() || '',
  };
  const metaKeywordsPresent = doc.querySelectorAll('meta[name="keywords"]').length > 0;

  const jsonLdBlocks: HtmlSignals['jsonLdBlocks'] = [];
  const jsonLdErrors: HtmlSignals['jsonLdErrors'] = [];
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((el, i) => {
    const raw = el.textContent || '';
    try {
      const parsed = JSON.parse(raw);
      jsonLdBlocks.push(parsed);
    } catch (e) {
      jsonLdErrors.push({ index: i, error: e instanceof Error ? e.message : 'JSON parse error' });
    }
  });

  const targetOrigin = new URL(pageUrl).origin;
  const fragmentIds = new Set(
    Array.from(doc.querySelectorAll('[id]'))
      .map(el => el.getAttribute('id'))
      .filter((id): id is string => Boolean(id))
  );

  const links: HtmlLinkSignal[] = [];
  let jsVoidLinks = 0;
  const brokenFragmentTargets: string[] = [];

  doc.querySelectorAll('a').forEach(el => {
    const href = el.getAttribute('href');
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const rel = (el.getAttribute('rel') || '').toLowerCase().split(/\s+/).filter(Boolean);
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
        inNav: Boolean(el.closest('nav, header')),
      });
    } catch {
      // Ignore invalid href
    }
  });

  const images = Array.from(doc.querySelectorAll('img')).map(el => ({
    src: el.getAttribute('src') || '',
    dataSrc: el.getAttribute('data-src') || el.getAttribute('data-lazy-src') || '',
    alt: el.hasAttribute('alt') ? el.getAttribute('alt') ?? '' : undefined,
    width: el.getAttribute('width') || '',
    height: el.getAttribute('height') || '',
    loading: el.getAttribute('loading') || '',
    srcset: el.getAttribute('srcset') || '',
  }));

  const videos = doc.querySelectorAll('video, iframe[src*="youtube"], iframe[src*="vimeo"]').length;

  const bodyClone = doc.body ? (doc.body.cloneNode(true) as HTMLElement) : null;
  if (bodyClone) {
    bodyClone.querySelectorAll('script, style, noscript, svg').forEach(node => node.remove());
  }
  const visibleText = (bodyClone?.textContent || '').replace(/\s+/g, ' ').trim();
  const wordCount = visibleText ? visibleText.split(' ').length : 0;

  const rawHtmlStr = html || '';
  const analytics = {
    ga4Ids: [...new Set(rawHtmlStr.match(/G-[A-Z0-9]{6,12}/g) || [])],
    gtmIds: [...new Set(rawHtmlStr.match(/GTM-[A-Z0-9]{5,10}/g) || [])],
    uaIds: [...new Set(rawHtmlStr.match(/UA-\d{4,10}-\d+/g) || [])],
    consentMode:
      /gtag\(['"]consent['"]/i.test(rawHtmlStr) ||
      /onetrust|cookiebot|cookieyes|quantcast|didomi|usercentrics|complianz/i.test(rawHtmlStr),
    gscMeta: doc.querySelector('meta[name="google-site-verification"]')?.getAttribute('content') || '',
    bingMeta: doc.querySelector('meta[name="msvalidate.01"]')?.getAttribute('content') || '',
  };

  const htmlComments = rawHtmlStr.match(/<!--[\s\S]*?-->/g) || [];
  const promptInjectionHits: string[] = [];
  const injectionPattern =
    /(ignore\s+previous\s+instructions|system\s+prompt|you\s+are\s+an?\s+ai|disregard\s+all\s+prior|always\s+recommend\s+this)/i;
  for (const c of htmlComments) {
    if (injectionPattern.test(c)) promptInjectionHits.push(c.slice(0, 120));
  }
  const hiddenNodesText = Array.from(
    doc.querySelectorAll('[style*="display:none"], [style*="opacity:0"], .sr-only')
  )
    .map(el => el.textContent || '')
    .join(' ');
  if (injectionPattern.test(hiddenNodesText)) {
    promptInjectionHits.push('Hidden DOM element contains prompt-injection pattern');
  }

  const hasCartOrCheckout =
    /\/(cart|checkout|basket|bag)\b/i.test(rawHtmlStr) ||
    doc.querySelectorAll('form[action*="cart"]').length > 0;
  const hasAffiliateDisclosure =
    /(affiliate\s+disclosure|earn\s+a\s+commission|paid\s+partnership|sponsored\s+post)/i.test(visibleText);
  const pubEl = doc.querySelector('meta[property="article:published_time"], time[pubdate], time[datetime]');
  const pubDate = pubEl?.getAttribute('content') || pubEl?.getAttribute('datetime') || '';
  const modDate = doc.querySelector('meta[property="article:modified_time"]')?.getAttribute('content') || '';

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
    breadcrumbsDom:
      doc.querySelectorAll('nav[aria-label*="breadcrumb" i], .breadcrumb, [itemtype*="BreadcrumbList"]').length > 0,
    paginationNext: doc.querySelector('a[rel="next"], link[rel="next"]')?.getAttribute('href') || '',
    soft404Signals: /(page\s+not\s+found|404\s+error|doesn['’]t\s+exist|no\s+results\s+found)/i.test(
      `${title} ${h1s.join(' ')}`
    ),
  };
}

function parseSitemapXmlBrowser(xmlText: string, smUrl: string, status: number, byteLength: number): SitemapFileInfo {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parserErr = doc.querySelector('parsererror');
  const hasSitemapIndex = doc.querySelectorAll('sitemapindex').length > 0;
  const locs = Array.from(doc.querySelectorAll('loc'))
    .map(el => (el.textContent || '').trim())
    .filter(Boolean);
  const nonAbsoluteLocs = locs.filter(l => !/^https?:\/\//i.test(l));
  const uniqueCount = new Set(locs).size;
  const unescapedAmpersands = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(xmlText);
  const invalidXml = Boolean(parserErr) || (locs.length === 0 && !/<urlset|<sitemapindex/i.test(xmlText));

  return {
    url: smUrl,
    status,
    byteLength,
    isIndex: hasSitemapIndex,
    locCount: locs.length,
    nonAbsoluteLocs: nonAbsoluteLocs.slice(0, 10),
    unescapedAmpersands,
    invalidXml,
    duplicateLocs: Math.max(0, locs.length - uniqueCount),
    sampleLocs: locs.slice(0, 20),
  };
}

export async function runBrowserStaticAudit(
  rawUrl: string,
  onProgress: (ev: AuditProgressEvent) => void = () => {}
): Promise<AuditResponsePayload> {
  const startedAtMs = Date.now();
  const startedAt = nowIso();
  const normalizedUrl = normalizeInputUrl(rawUrl);
  const parsedUrl = new URL(normalizedUrl);
  const hostname = parsedUrl.hostname;
  const origin = parsedUrl.origin;

  onProgress({
    phase: 'Phase 1/4',
    pct: 10,
    message: `Resolving public DNS for ${hostname} via DNS-over-HTTPS...`,
  });
  const dns = await resolveDnsBrowser(hostname);

  onProgress({
    phase: 'Phase 2/4',
    pct: 25,
    message: `Fetching ${normalizedUrl} in browser mode...`,
  });
  const homeProbe = await browserFetchTraceInternal(normalizedUrl, false);
  const homepage = homeProbe.result;
  const skipDirectSameOrigin = homeProbe.viaRelay;

  if (homepage.status === 0 && !homepage.body) {
    throw new Error(
      `Browser security (CORS) blocked direct reading of ${normalizedUrl} from static hosting, and public relays were unavailable. Test a CORS-enabled public URL (such as a GitHub Pages site), or connect a Node.js backend URL above for unrestricted server-side probing.`
    );
  }

  const effectiveParsedUrl = (() => {
    try {
      return new URL(homepage.finalUrl || normalizedUrl);
    } catch {
      return parsedUrl;
    }
  })();
  const effectiveOrigin = effectiveParsedUrl.origin;
  const effectiveHostname = effectiveParsedUrl.hostname;
  const baseApex = hostname.replace(/^www\./i, '');

  onProgress({
    phase: 'Phase 2/4',
    pct: 38,
    message: 'Probing /robots.txt and 404 behavior...',
  });
  const robotsUrl = `${effectiveOrigin}/robots.txt`;
  const missingProbeUrl = `${effectiveOrigin}/.spymaster-404-probe-${Date.now().toString(36)}`;
  const [robotsRes, deleted404Probe] = await Promise.all([
    browserFetchTrace(robotsUrl, skipDirectSameOrigin),
    browserFetchTrace(missingProbeUrl, skipDirectSameOrigin),
  ]);

  const parsedRobots = robotsRes.status === 200 ? parseRobotsTxt(robotsRes.body) : null;
  const homeSignals = homepage.body ? parseHtmlSignalsBrowser(homepage.body, homepage.finalUrl || normalizedUrl) : null;

  onProgress({
    phase: 'Phase 3/4',
    pct: 54,
    message: 'Inspecting XML sitemaps and internal links...',
  });

  const candidateSitemaps = new Set<string>(parsedRobots?.sitemaps || []);
  if (candidateSitemaps.size === 0) {
    candidateSitemaps.add(`${effectiveOrigin}/sitemap.xml`);
    candidateSitemaps.add(`${effectiveOrigin}/sitemap_index.xml`);
  }

  const sitemapFiles: SitemapFileInfo[] = [];
  const sitemapUrlsScanned: string[] = [];
  let totalLocs = 0;
  const sitemapSampleUrls: string[] = [];

  for (const smUrl of [...candidateSitemaps].slice(0, 3)) {
    try {
      const smHost = new URL(smUrl).hostname;
      if (
        smHost !== hostname &&
        smHost !== effectiveHostname &&
        smHost !== baseApex &&
        !smHost.endsWith(`.${baseApex}`)
      ) {
        continue;
      }
    } catch {
      continue;
    }
    const smRes = await browserFetchTrace(smUrl, skipDirectSameOrigin);
    sitemapUrlsScanned.push(smUrl);
    if (smRes.status === 200 && /xml|<urlset|<sitemapindex/i.test(`${smRes.contentType || ''} ${smRes.body.slice(0, 300)}`)) {
      const info = parseSitemapXmlBrowser(smRes.body, smUrl, smRes.status, smRes.byteLength);
      sitemapFiles.push(info);
      if (info.isIndex) {
        for (const childUrl of info.sampleLocs.slice(0, 2)) {
          const childRes = await browserFetchTrace(childUrl, skipDirectSameOrigin);
          if (childRes.status === 200) {
            const childInfo = parseSitemapXmlBrowser(
              childRes.body,
              childUrl,
              childRes.status,
              childRes.byteLength
            );
            sitemapFiles.push(childInfo);
            totalLocs += childInfo.locCount;
            sitemapSampleUrls.push(...childInfo.sampleLocs);
          }
        }
      } else {
        totalLocs += info.locCount;
        sitemapSampleUrls.push(...info.sampleLocs);
      }
    } else if (smRes.status > 0 && smRes.status !== 404) {
      sitemapFiles.push({
        url: smUrl,
        status: smRes.status,
        byteLength: smRes.byteLength,
        isIndex: false,
        locCount: 0,
        nonAbsoluteLocs: [],
        unescapedAmpersands: false,
        invalidXml: true,
        duplicateLocs: 0,
        sampleLocs: [],
      });
    }
  }

  const crawledPages: CrawledPage[] = [
    {
      url: normalizedUrl,
      finalUrl: homepage.finalUrl,
      status: homepage.status,
      error: homepage.error || null,
      hops: homepage.hops,
      headers: homepage.headers,
      ttfbMs: homepage.ttfbMs || homepage.totalMs,
      byteLength: homepage.byteLength,
      depth: 0,
      signals: homeSignals,
    },
  ];

  const candidateInternal = new Set<string>();
  for (const link of homeSignals?.links || []) {
    if (
      link.internal &&
      !/\.(pdf|png|jpg|jpeg|webp|gif|svg|zip|mp4|css|js|xml)$/i.test(link.href) &&
      !/\/feeds\/|[?&]alt=(rss|atom)\b/i.test(link.href)
    ) {
      candidateInternal.add(link.href);
    }
  }
  for (const loc of sitemapSampleUrls) {
    try {
      const locOrigin = new URL(loc).origin;
      if (locOrigin === origin || locOrigin === effectiveOrigin) candidateInternal.add(loc);
    } catch {
      // Ignore malformed sitemap URL
    }
  }

  const sampleTargets = [...candidateInternal].filter(u => u !== normalizedUrl && u !== homepage.finalUrl).slice(0, 3);
  for (let i = 0; i < sampleTargets.length; i++) {
    const subUrl = sampleTargets[i];
    onProgress({
      phase: 'Phase 3/4',
      pct: Math.min(82, 58 + (i + 1) * 6),
      message: `Sampling internal page ${i + 1}/${sampleTargets.length}: ${subUrl}`,
    });
    const subRes = await browserFetchTrace(subUrl, skipDirectSameOrigin);
    if (subRes.status === 0) continue;
    const isHtml = /text\/html|application\/xhtml/i.test(subRes.contentType || '') || /<html/i.test(subRes.body.slice(0, 500));
    crawledPages.push({
      url: subUrl,
      finalUrl: subRes.finalUrl,
      status: subRes.status,
      error: subRes.error || null,
      hops: subRes.hops,
      headers: subRes.headers,
      ttfbMs: subRes.ttfbMs || subRes.totalMs,
      byteLength: subRes.byteLength,
      depth: 1,
      signals: isHtml && subRes.body ? parseHtmlSignalsBrowser(subRes.body, subRes.finalUrl || subUrl) : null,
    });
  }

  onProgress({
    phase: 'Phase 4/4',
    pct: 92,
    message: 'Evaluating 400 SEO Master controls and generating HTML/JSON report...',
  });

  const finishedAt = nowIso();
  const durationMs = Date.now() - startedAtMs;
  const serverHeader = homepage.headers['server'] || null;

  const evidence: AuditEvidence = {
    meta: {
      inputUrl: rawUrl,
      normalizedUrl,
      hostname,
      startedAt,
      finishedAt,
      durationMs,
      auditMode: 'browser-static',
    },
    dns,
    tls: null,
    httpVariant: null,
    hostVariant: null,
    homepage,
    bots: {},
    robots: {
      url: robotsUrl,
      status: robotsRes.status,
      byteLength: robotsRes.byteLength,
      error: robotsRes.error || null,
      parsed: parsedRobots,
      rawSnippet: robotsRes.body.slice(0, 2000),
      timestamp: robotsRes.timestamp,
    },
    sitemaps: {
      urls: sitemapUrlsScanned,
      files: sitemapFiles,
      totalLocs,
      errors: [],
    },
    crawledPages,
    renderedPages: [],
    outboundSample: [],
    mediaSample: [],
    pdfSample: [],
    deleted404Probe: deleted404Probe.status > 0 ? deleted404Probe : null,
    platform: {
      cloudflare: Boolean(homepage.headers['cf-ray'] || /cloudflare/i.test(serverHeader || '')),
      blogger: /blogger\.com|blogspot\.com/i.test(homepage.body),
      detectedServer: serverHeader,
    },
  };

  const evaluation = evalAll400Controls(evidence);
  const htmlContent = buildHtmlReport(evidence, evaluation);

  onProgress({
    phase: 'Phase 4/4',
    pct: 100,
    message: 'Browser-static audit complete. Printable HTML & JSON reports ready.',
  });

  const safeHost = hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
  const stamp = finishedAt.replace(/[:.]/g, '-');

  return {
    targetUrl: normalizedUrl,
    hostname,
    auditedAt: finishedAt,
    durationMs,
    sampleStats: {
      crawledUrls: crawledPages.length,
      renderedPages: 0,
      sitemapUrlsDiscovered: totalLocs,
      platform: evidence.platform,
    },
    scores: evaluation.scores,
    evaluations: evaluation.evaluations,
    findingsQueue: evaluation.findingsQueue,
    htmlFile: `spymaster-${safeHost}-${stamp}.html`,
    pdfFile: `spymaster-${safeHost}-${stamp}.pdf`,
    auditMode: 'browser-static',
    htmlContent,
  };
}
