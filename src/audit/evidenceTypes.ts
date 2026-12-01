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
    auditMode?: 'server-full' | 'browser-static';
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
