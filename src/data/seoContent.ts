export interface FaqEntry {
  id: string;
  category: 'Audit Scope' | 'Scoring & P0 Gates' | 'AI Search & GEO' | 'Reports & PDF';
  question: string;
  answer: string;
}

export const APP_DESCRIPTION_PILLARS: ReadonlyArray<{
  index: string;
  title: string;
  summary: string;
}> = [
  {
    index: '01.',
    title: 'Technical SEO, Crawl Access & Host Canonicalization',
    summary:
      'Verifies DNS resolution, TLS certificate validity and expiry, HTTP-to-HTTPS and apex/www host consolidation, RFC 9309 robots.txt precedence, XML sitemap syntax, canonical URLs, and 4xx/5xx error handling across up to 30 representative pages.',
  },
  {
    index: '02.',
    title: 'Headless Chromium Rendering, Core Web Vitals & WCAG 2.2 AA',
    summary:
      'Renders priority templates in headless Chromium to compare raw HTML versus hydrated DOM parity, record lab TTFB, FCP, LCP, CLS, and horizontal 320px mobile reflow, and run automated axe-core WCAG 2.2 AA accessibility audits.',
  },
  {
    index: '03.',
    title: 'AI Search Visibility (AEO & GEO) & Structured Entities',
    summary:
      'Audits crawler permissions for Googlebot, Bingbot, OAI-SearchBot, and GPTBot, inspects snippet controls, validates Schema.org JSON-LD graphs, checks answer-ready semantic structure, and flags hidden prompt-injection patterns.',
  },
  {
    index: '04.',
    title: 'Read-Only Forensic Evidence Without Score Inflation',
    summary:
      'Separates Readiness on tested public checks from URL-Only Coverage. Controls that require private Search Console, GA4, log files, or manual assistive-tech testing remain transparently marked NOT TESTED—and no automated changes are ever pushed to target sites.',
  },
];

export const FAQ_ITEMS: ReadonlyArray<FaqEntry> = [
  {
    id: 'faq-01',
    category: 'Audit Scope',
    question: 'What does The SEO Spymaster 400-point SEO audit inspect?',
    answer:
      'The SEO Spymaster evaluates 400 individual controls across 20 specialized modules covering DNS, TLS security, HTTP status and redirects, robots.txt and AI crawler governance, indexing and canonical tags, XML sitemaps, internal architecture, JavaScript rendering parity, on-page search appearance, editorial integrity, Schema.org structured data, WCAG 2.2 accessibility, Core Web Vitals lab metrics, images and PDFs, international hreflang and local SEO, commerce feeds, analytics hygiene, AI search (AEO/GEO), and migration readiness.',
  },
  {
    id: 'faq-02',
    category: 'Reports & PDF',
    question: 'How can I download the full 400-point PDF audit list?',
    answer:
      'Use the "Download 400-Point Checklist (PDF)" button in the overview hero or inside the checklist section below to download the complete 27-page SEO Master 400-Point Audit Checklist PDF (SM-01-01 through SM-20-20 with all 57 official references). After auditing a domain, you can also export that site’s dedicated PDF report, printable HTML report, or JSON ledger.',
  },
  {
    id: 'faq-03',
    category: 'Audit Scope',
    question: 'Does The SEO Spymaster apply automated fixes to my website?',
    answer:
      'No. The SEO Spymaster performs read-only diagnostic inspection only and never alters code, CMS settings, DNS records, or server rules on any target domain. When a control fails or passes partially, the Findings Queue outputs an engineering-ready advisory specification with affected URLs, verification checks, and rollback notes for your team to review.',
  },
  {
    id: 'faq-04',
    category: 'Scoring & P0 Gates',
    question: 'What is the difference between Readiness Score and URL-Only Coverage?',
    answer:
      'Readiness Score measures weighted performance strictly across controls that could be verified from public URL probes (excluding Not Tested, Not Applicable, and experimental controls). URL-Only Coverage reports what proportion of the 400-point checklist was testable publicly versus controls marked NOT TESTED because they require private tool access or manual review.',
  },
  {
    id: 'faq-05',
    category: 'Scoring & P0 Gates',
    question: 'Why are some controls marked NOT TESTED instead of PASS?',
    answer:
      'Under the zero-hallucination SEO Master v1.0.0 standard, any control requiring authenticated Google Search Console reports, Bing Webmaster Tools, GA4 conversion data, origin server log files, or manual screen-reader testing cannot be inferred from public HTML. Marking them NOT TESTED keeps readiness scores factual and highlights remaining verification steps.',
  },
  {
    id: 'faq-06',
    category: 'Scoring & P0 Gates',
    question: 'How do P0 Critical Gates work in the 400-point scoring model?',
    answer:
      'Controls are weighted by priority (P0=8, P1=4, P2=2, P3=1). P0 controls guard existential crawlability, indexability, and security requirements such as homepage index directives, robots.txt crawl blocks, server 5xx availability, and valid TLS. Any failing P0 control raises a Critical Gate Notice regardless of the overall percentage.',
  },
  {
    id: 'faq-07',
    category: 'AI Search & GEO',
    question: 'How does the audit test AI search visibility, AEO, and GEO readiness?',
    answer:
      'Module 18 parses robots.txt specificity and probes live HTTP access for Googlebot, Bingbot, OAI-SearchBot, and GPTBot, inspects snippet controls (nosnippet, max-snippet), checks whether primary content renders cleanly without brittle JavaScript dependencies, verifies structured entity clarity, and scans hidden DOM nodes for prompt-injection risks.',
  },
  {
    id: 'faq-08',
    category: 'Audit Scope',
    question: 'What Core Web Vitals and WCAG 2.2 accessibility checks are included?',
    answer:
      'Headless Chromium captures lab Time to First Byte (TTFB), First Contentful Paint (FCP), Largest Contentful Paint (LCP), Cumulative Layout Shift (CLS), 320px mobile horizontal reflow, font/asset weight, and runs axe-core across WCAG 2.2 Level A/AA rules including landmarks, heading hierarchy, form labels, focus indicators, and contrast.',
  },
  {
    id: 'faq-09',
    category: 'Reports & PDF',
    question: 'What is inside the exported PDF, HTML, and JSON audit reports?',
    answer:
      'Every completed audit generates a formatted letter-size PDF report, a standalone printable HTML report containing a machine-readable <script type="application/json" id="spymaster-audit-manifest"> payload, and a downloadable JSON file listing Readiness and Coverage scores, P0 gates, timestamped evidence for all 400 controls, and prioritized advisories.',
  },
  {
    id: 'faq-10',
    category: 'Audit Scope',
    question: 'Why are localhost, private IP addresses, and internal domains blocked?',
    answer:
      'To guard against Server-Side Request Forgery (SSRF), The SEO Spymaster inspects resolved IP addresses across initial requests, HTTP redirect hops, and headless Chromium network subrequests, automatically blocking loopback, RFC 1918 private subnets, cloud metadata endpoints, and .local or .internal hostnames.',
  },
];
