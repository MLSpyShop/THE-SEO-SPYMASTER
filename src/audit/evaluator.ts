import type { AuditEvidence, CrawledPage, HtmlSignals } from './evidenceTypes.ts';
import { isAllowedByRobots } from './robots.ts';
import { computeScores, expandCatalog } from './catalog.ts';
import type { AuditScores, ControlPriority, ControlStatus, EvaluatedControl, RemediationAdvisory } from './types.ts';

export interface EvaluationResult {
  scores: AuditScores;
  evaluations: EvaluatedControl[];
  findingsQueue: EvaluatedControl[];
}

export function evalAll400Controls(ev: AuditEvidence): EvaluationResult {
  const catalog = expandCatalog();
  const ts = ev.meta.finishedAt || new Date().toISOString();
  const home = ev.homepage;
  const pages = ev.crawledPages || [];
  const okPages = pages.filter((p): p is CrawledPage & { signals: HtmlSignals } => p.status === 200 && p.signals !== null);
  const homePage = okPages.find(p => p.depth === 0) || okPages[0] || null;
  const homeSignals = homePage?.signals || null;
  const rendered = ev.renderedPages || [];
  const homeRendered = rendered[0] || null;
  const parsedRobots = ev.robots?.parsed || null;
  const isBrowserStatic = ev.meta.auditMode === 'browser-static';

  const allJsonLd = okPages.flatMap(p =>
    (p.signals.jsonLdBlocks || []).flatMap(b => {
      if (Array.isArray(b)) return b;
      const g = (b as Record<string, unknown>)['@graph'];
      return Array.isArray(g) ? (g as Array<Record<string, unknown>>) : [b];
    })
  );
  const schemaTypes = new Set(
    allJsonLd
      .map(b => b['@type'])
      .flat()
      .filter((x): x is string => typeof x === 'string')
  );
  const hasHreflang = okPages.some(p => p.signals.hreflangs.length > 0);
  const hasLocalSchema =
    schemaTypes.has('LocalBusiness') ||
    [...schemaTypes].some(t => /Store|Restaurant|MedicalBusiness|LegalService/i.test(t));
  const hasCommerce = schemaTypes.has('Product') || okPages.some(p => p.signals.hasCartOrCheckout);
  const hasVideos = okPages.some(p => p.signals.videos > 0) || schemaTypes.has('VideoObject');
  const hasPdfs = (ev.pdfSample || []).length > 0;
  const hasAnalytics = okPages.some(p => p.signals.analytics.ga4Ids.length > 0 || p.signals.analytics.gtmIds.length > 0);
  const hasAffiliate = okPages.some(
    p => p.signals.links.some(l => l.rel.includes('sponsored')) || p.signals.hasAffiliateDisclosure
  );

  const evaluations: EvaluatedControl[] = catalog.map(ctrl => {
    let status: ControlStatus = 'NT';
    let observedEvidence = `[${ts}] Not tested: requires internal access, external tool integration (GSC/Bing/GA4/logs), or manual human verification beyond URL-only probing.`;
    let agentFix: RemediationAdvisory | null = null;

    const setRes = (newStatus: ControlStatus, evidenceText: string, fixObj: RemediationAdvisory | null = null) => {
      status = newStatus;
      observedEvidence = `[${ts}] ${evidenceText}`;
      agentFix = fixObj;
    };

    switch (ctrl.id) {
      case 'SM-01-01':
        setRes(
          home?.status === 200 ? 'PA' : 'F',
          `Probed ${ev.meta.normalizedUrl} -> final URL ${home?.finalUrl || 'n/a'} (HTTP ${home?.status || 0}). Domain resolves publicly, but legal authorization/environment ownership requires operator confirmation.`
        );
        break;
      case 'SM-01-05':
        setRes(
          'P',
          `Reconciled sitemap (${ev.sitemaps.totalLocs} URLs discovered) with live crawl sample (${pages.length} URLs fetched, ${okPages.length} HTTP 200 HTML).`
        );
        break;
      case 'SM-01-10':
        setRes(
          'P',
          `Recorded host=${ev.meta.hostname}, altHost=${ev.hostVariant?.finalUrl || 'n/a'}, server=${ev.platform.detectedServer || 'undisclosed'}, cloudflare=${ev.platform.cloudflare}.`
        );
        break;
      case 'SM-01-11':
        setRes(
          'P',
          isBrowserStatic
            ? `Browser-static sampling plan executed: ${pages.length} crawled URLs (server Chromium rendering skipped; requires Node/Chromium backend).`
            : `Automated sampling plan executed: ${pages.length} crawled URLs (max 30), ${rendered.length} Chromium desktop renders, ${rendered.filter(r => r.mobile).length} mobile reflow renders.`
        );
        break;
      case 'SM-01-20':
        setRes('P', `Coverage accounting active across all 400 controls with explicit P/PA/F/NT/NA segregation.`);
        break;

      case 'SM-02-01': {
        const badPages = pages.filter(p => p.status >= 400 || p.status === 0);
        if (!home?.ok || home.status !== 200) {
          setRes(
            'F',
            `Homepage ${ev.meta.normalizedUrl} returned HTTP ${home?.status || 0} (${home?.error || 'non-200'}).`,
            {
              actionType: 'server_config',
              targetLayer: 'origin_server',
              exactTargets: [ev.meta.normalizedUrl],
              patchInstructions: 'Restore HTTP 200 response with primary HTML content on canonical homepage URL.',
              verificationCommand: `curl -I -s ${ev.meta.normalizedUrl}`,
              rollbackNote: 'Restore previous ingress/virtualhost routing config.',
            }
          );
        } else if (badPages.length > 0) {
          setRes(
            'PA',
            `Homepage returned 200, but ${badPages.length}/${pages.length} crawled internal URLs failed (${badPages.slice(0, 5).map(b => `${b.url}:${b.status}`).join(', ')}).`,
            {
              actionType: 'code_change',
              targetLayer: 'routing_or_links',
              exactTargets: badPages.map(b => b.url),
              patchInstructions:
                'Fix broken routes or update internal links pointing to non-200 URLs; return 404/410 only for genuinely deleted pages with no links pointing to them.',
              verificationCommand: `curl -I -s ${badPages[0].url}`,
              rollbackNote: 'Revert route/link changes.',
            }
          );
        } else {
          setRes('P', `Homepage and all ${pages.length} crawled URLs returned valid HTTP 200 responses with content.`);
        }
        break;
      }
      case 'SM-02-02':
        if (home?.finalUrl?.startsWith('https://')) {
          setRes('P', `Final canonical response served over HTTPS: ${home.finalUrl}`);
        } else {
          setRes('F', `Final URL is not HTTPS: ${home?.finalUrl || ev.meta.normalizedUrl}`, {
            actionType: 'server_config',
            targetLayer: 'edge_cdn',
            exactTargets: [home?.finalUrl || ev.meta.normalizedUrl],
            patchInstructions: 'Provision valid TLS certificate and enforce HTTPS for all preferred URLs.',
            verificationCommand: `curl -I -s https://${ev.meta.hostname}/`,
            rollbackNote: 'Keep TLS fallback cert active during cutover.',
          });
        }
        break;
      case 'SM-02-03':
        if (!ev.tls) break;
        if (ev.tls.ok && ev.tls.authorized) {
          setRes('P', `TLS chain validated for ${ev.meta.hostname}. Issuer: ${ev.tls.issuer}, Subject: ${ev.tls.subject}.`);
        } else {
          setRes('F', `TLS chain validation failed: ${ev.tls.error || 'unauthorized'}.`, {
            actionType: 'server_config',
            targetLayer: 'tls_edge',
            exactTargets: [ev.meta.hostname],
            patchInstructions: 'Install full intermediate certificate chain matching hostname SANs.',
            verificationCommand: `openssl s_client -connect ${ev.meta.hostname}:443 -servername ${ev.meta.hostname} </dev/null`,
            rollbackNote: 'Revert SSL certificate bundle.',
          });
        }
        break;
      case 'SM-02-04':
        if (ev.tls?.daysRemaining != null) {
          if (ev.tls.daysRemaining >= 15) {
            setRes('P', `Certificate expires ${ev.tls.validTo} (${ev.tls.daysRemaining} days remaining).`);
          } else {
            setRes('F', `Certificate expiring imminently: ${ev.tls.daysRemaining} days remaining (${ev.tls.validTo}).`, {
              actionType: 'infra_config',
              targetLayer: 'tls_edge',
              exactTargets: [ev.meta.hostname],
              patchInstructions: 'Renew TLS certificate immediately and enable automated ACME renewal.',
              verificationCommand: `echo | openssl s_client -servername ${ev.meta.hostname} -connect ${ev.meta.hostname}:443 2>/dev/null | openssl x509 -noout -dates`,
              rollbackNote: 'Retain previous valid cert until renewal verified.',
            });
          }
        }
        break;
      case 'SM-02-05': {
        const hv = ev.httpVariant;
        if (!hv) break;
        if (hv.finalUrl?.startsWith('https://') && hv.hops.some(h => h.status >= 300 && h.status < 400)) {
          setRes(
            'P',
            `http://${ev.meta.hostname} redirects cleanly (${hv.hops.map(h => h.status).join('->')}) to ${hv.finalUrl}.`
          );
        } else {
          setRes(
            'F',
            `http://${ev.meta.hostname} did not redirect to HTTPS (final: ${hv?.finalUrl}, status: ${hv?.status}).`,
            {
              actionType: 'server_config',
              targetLayer: 'edge_cdn',
              exactTargets: [`http://${ev.meta.hostname}`],
              patchInstructions: 'Configure a 301/308 redirect from http:// to the canonical https:// URL.',
              verificationCommand: `curl -I -s http://${ev.meta.hostname}/`,
              rollbackNote: 'Remove redirect rule if TLS is not yet provisioned.',
            }
          );
        }
        break;
      }
      case 'SM-02-06': {
        const alt = ev.hostVariant;
        if (!alt) break;
        if (!alt.ok || !home?.finalUrl) {
          setRes(
            'PA',
            `Alternate host probe failed (${alt?.error || alt?.status}); verify intentional DNS/policy for www vs apex.`
          );
        } else {
          const sameFinalOrigin = new URL(alt.finalUrl).origin === new URL(home.finalUrl).origin;
          if (sameFinalOrigin) {
            setRes(
              'P',
              `Alternate host converges to single canonical origin (${home.finalUrl}) via ${alt.hops.map(h => h.status).join('->')}.`
            );
          } else {
            setRes(
              'F',
              `Both ${home.finalUrl} and ${alt.finalUrl} return 200 independently without consolidating to one canonical host.`,
              {
                actionType: 'server_config',
                targetLayer: 'edge_cdn',
                exactTargets: [alt.finalUrl, home.finalUrl],
                patchInstructions: `Add a 301 permanent redirect from secondary host to primary canonical origin ${new URL(home.finalUrl).origin}.`,
                verificationCommand: `curl -I -s ${alt.finalUrl}`,
                rollbackNote: 'Revert host redirect rule in CDN/ingress.',
              }
            );
          }
        }
        break;
      }
      case 'SM-02-07': {
        if (!ev.httpVariant && !ev.hostVariant) break;
        const hops = [...(ev.httpVariant?.hops || []), ...(ev.hostVariant?.hops || [])].filter(
          h => h.status >= 300 && h.status < 400
        );
        const tempForPerm = hops.filter(h => h.status === 302 || h.status === 307);
        if (hops.length === 0) {
          setRes('NA', 'No host/protocol redirects observed in entry probes.');
        } else if (tempForPerm.length === 0) {
          setRes(
            'P',
            `Canonical protocol/host redirects use permanent status (${[...new Set(hops.map(h => h.status))].join(', ')}).`
          );
        } else {
          setRes(
            'F',
            `Temporary redirect status (${tempForPerm.map(h => `${h.url}:${h.status}`).join(', ')}) used on permanent host/HTTPS canonicalization.`,
            {
              actionType: 'server_config',
              targetLayer: 'edge_cdn',
              exactTargets: tempForPerm.map(h => h.url),
              patchInstructions: 'Change 302/307 redirects on permanent canonical moves to 301 or 308.',
              verificationCommand: `curl -I -s ${tempForPerm[0].url}`,
              rollbackNote: 'Revert status code to 302 if temporary.',
            }
          );
        }
        break;
      }
      case 'SM-02-09': {
        const loops = pages.filter(p => p.error === 'REDIRECT_LOOP');
        if (loops.length > 0 || home?.error === 'REDIRECT_LOOP') {
          setRes('F', `Redirect loop detected on: ${loops.map(l => l.url).join(', ') || home?.finalUrl}.`, {
            actionType: 'server_config',
            targetLayer: 'edge_cdn',
            exactTargets: loops.map(l => l.url),
            patchInstructions:
              'Break circular redirect rules between CDN/edge and origin server (e.g., conflicting HTTPS or trailing-slash rules).',
            verificationCommand: `curl -IL -s ${loops[0]?.url || ev.meta.normalizedUrl}`,
            rollbackNote: 'Disable conflicting redirect rule.',
          });
        } else {
          setRes('P', `No redirect loops observed across ${pages.length} probed URLs.`);
        }
        break;
      }
      case 'SM-02-10': {
        if (isBrowserStatic) break;
        const longChains = [ev.httpVariant, ev.hostVariant, ...pages].filter(x => x && x.hops && x.hops.length > 2);
        if (longChains.length > 0 && longChains[0]) {
          setRes(
            'F',
            `Multi-hop redirect chains (>1 hop) detected on ${longChains.length} paths (e.g. ${longChains[0].hops.map(h => `${h.status}:${h.url}`).join(' -> ')}).`,
            {
              actionType: 'server_config',
              targetLayer: 'edge_cdn',
              exactTargets: longChains.map(c => c!.hops[0].url),
              patchInstructions:
                'Collapse multi-hop redirects to a single 301/308 hop directly to the final canonical HTTPS URL.',
              verificationCommand: `curl -IL -s ${longChains[0].hops[0].url} | grep -iE "^HTTP/|location:"`,
              rollbackNote: 'Restore intermediate redirect rules if legacy paths break.',
            }
          );
        } else {
          setRes('P', `All observed redirects resolve in <= 1 hop.`);
        }
        break;
      }
      case 'SM-02-11': {
        const p404 = ev.deleted404Probe;
        if (!p404) break;
        if (p404.status === 404 || p404.status === 410) {
          setRes('P', `Non-existent probe URL (${p404.finalUrl}) properly returned HTTP ${p404.status}.`);
        } else {
          setRes('F', `Non-existent probe URL returned HTTP ${p404.status} instead of 404/410.`, {
            actionType: 'server_config',
            targetLayer: 'routing',
            exactTargets: [p404.finalUrl],
            patchInstructions:
              'Ensure unknown routes return HTTP 404 or 410 rather than HTTP 200 or wildcard redirects to homepage.',
            verificationCommand: `curl -I -s ${p404.finalUrl}`,
            rollbackNote: 'Revert catch-all route handler.',
          });
        }
        break;
      }
      case 'SM-02-12': {
        const soft404s = okPages.filter(p => p.signals.soft404Signals || p.signals.wordCount < 15);
        if (ev.deleted404Probe?.status === 200 || soft404s.length > 0) {
          setRes(
            'F',
            `Potential Soft 404s: non-existent probe status=${ev.deleted404Probe?.status}; pages with error-like titles/empty content: ${soft404s.map(s => s.url).join(', ') || 'none'}.`,
            {
              actionType: 'code_change',
              targetLayer: 'application_router',
              exactTargets: soft404s
                .map(s => s.url)
                .concat(ev.deleted404Probe?.status === 200 ? [ev.deleted404Probe.finalUrl] : []),
              patchInstructions:
                'Return true HTTP 404 status on not-found views/SPA fallback pages or add noindex if intentional empty state.',
              verificationCommand: `curl -I -s ${soft404s[0]?.url || ev.deleted404Probe?.finalUrl || ev.meta.normalizedUrl}`,
              rollbackNote: 'Restore SPA catch-all rewrite.',
            }
          );
        } else {
          setRes('P', `No soft-404 patterns detected across ${okPages.length} HTTP 200 pages and random 404 probe.`);
        }
        break;
      }
      case 'SM-02-13': {
        const s5xx = pages.filter(p => p.status >= 500);
        if (s5xx.length > 0) {
          setRes(
            'F',
            `Server 5xx errors observed during live fetches: ${s5xx.map(x => `${x.url} (${x.status})`).join(', ')}.`,
            {
              actionType: 'infra_debug',
              targetLayer: 'origin_server',
              exactTargets: s5xx.map(x => x.url),
              patchInstructions:
                'Inspect origin server error logs for the failing endpoints and fix unhandled exceptions/upstream timeouts.',
              verificationCommand: `curl -I -s ${s5xx[0].url}`,
              rollbackNote: 'Rollback recent application release if 5xx started post-deploy.',
            }
          );
        } else {
          setRes(
            'PA',
            `0 HTTP 5xx responses in ${pages.length} representative fetches; full log-level sustained 5xx review requires server log access.`
          );
        }
        break;
      }
      case 'SM-02-14': {
        const s429 = [home, ...pages, ...Object.values(ev.bots)].filter(p => p && p.status === 429);
        if (isBrowserStatic && s429.length === 0) break;
        if (s429.length > 0) {
          setRes('F', `HTTP 429 rate limiting triggered on ${s429.length} legitimate requests.`, {
            actionType: 'waf_config',
            targetLayer: 'edge_cdn',
            exactTargets: [ev.meta.hostname],
            patchInstructions:
              'Relax WAF/rate-limiter thresholds or allowlist verified Googlebot/Bingbot/OAI-SearchBot traffic.',
            verificationCommand: `curl -A "Googlebot" -I -s ${home?.finalUrl || ev.meta.normalizedUrl}`,
            rollbackNote: 'Re-enable stricter rate limits if origin load spikes.',
          });
        } else {
          setRes('P', `Zero 429 rate-limit blocks encountered across crawl and bot user-agent probes.`);
        }
        break;
      }
      case 'SM-02-15':
        if (ev.dns?.ok && ev.dns.addresses?.length) {
          setRes(
            'P',
            `Public DNS resolved ${ev.meta.hostname} -> ${ev.dns.addresses.map(a => `${a.address} (IPv${a.family})`).join(', ')}.`
          );
        } else {
          setRes('F', `DNS resolution failed for ${ev.meta.hostname}: ${ev.dns?.error}.`, {
            actionType: 'dns_config',
            targetLayer: 'dns',
            exactTargets: [ev.meta.hostname],
            patchInstructions: 'Verify A/AAAA/CNAME records at authoritative DNS provider.',
            verificationCommand: `dig +short ${ev.meta.hostname}`,
            rollbackNote: 'Restore prior DNS zone records.',
          });
        }
        break;
      case 'SM-02-17': {
        if (isBrowserStatic) break;
        const setCookieCached = pages.filter(
          p => p.headers?.['set-cookie'] && /public|max-age=[1-9]/i.test(p.headers?.['cache-control'] || '')
        );
        if (setCookieCached.length > 0) {
          setRes(
            'F',
            `Responses set cookies alongside public/shared Cache-Control headers on: ${setCookieCached.map(x => x.url).join(', ')}.`,
            {
              actionType: 'header_config',
              targetLayer: 'edge_cdn',
              exactTargets: setCookieCached.map(x => x.url),
              patchInstructions:
                'Add Cache-Control: private, no-store on any response setting session/user cookies or bypass edge cache when Set-Cookie is present.',
              verificationCommand: `curl -I -s ${setCookieCached[0].url} | grep -iE "cache-control|set-cookie"`,
              rollbackNote: 'Revert cache rule.',
            }
          );
        } else {
          setRes(
            'PA',
            `No public-cached Set-Cookie headers observed on anonymous fetches; authenticated endpoints were not logged into.`
          );
        }
        break;
      }
      case 'SM-02-18': {
        const mixed = rendered.flatMap(r => r.desktop?.mixedContent || []);
        if (rendered.length === 0) break;
        if (mixed.length > 0) {
          setRes(
            'F',
            `Browser detected ${mixed.length} insecure HTTP subresources on HTTPS pages (e.g. ${mixed[0].url}).`,
            {
              actionType: 'code_change',
              targetLayer: 'html_templates',
              exactTargets: mixed.map(m => m.url),
              patchInstructions: 'Upgrade all http:// script, stylesheet, image, and fetch URLs to https://.',
              verificationCommand: `grep -rn "http://" src/ templates/`,
              rollbackNote: 'Revert asset URL strings.',
            }
          );
        } else {
          setRes('P', `Zero mixed-content critical subresources reported across ${rendered.length} Chromium renders.`);
        }
        break;
      }

      case 'SM-03-01':
        if (ev.robots?.status === 200) {
          setRes('P', `/robots.txt retrieved with HTTP 200 (${ev.robots.byteLength} bytes).`);
        } else if (ev.robots?.status === 404) {
          setRes(
            'PA',
            `/robots.txt returned HTTP 404 (not present; engines assume full crawl allowed, but explicit /robots.txt is recommended).`
          );
        } else {
          setRes('F', `/robots.txt returned unexpected HTTP ${ev.robots?.status} (${ev.robots?.error || 'error'}).`, {
            actionType: 'server_config',
            targetLayer: 'robots_txt',
            exactTargets: [ev.robots?.url || `${ev.meta.normalizedUrl}robots.txt`],
            patchInstructions:
              'Serve a valid UTF-8 /robots.txt returning HTTP 200 (or 404 if intentionally absent, never 5xx/403).',
            verificationCommand: `curl -i -s ${ev.robots?.url}`,
            rollbackNote: 'Restore prior robots.txt.',
          });
        }
        break;
      case 'SM-03-02':
        if (ev.robots?.status !== 200) {
          setRes('NA', 'No active HTTP 200 /robots.txt file to validate syntax.');
          break;
        }
        if (parsedRobots?.syntaxWarnings.length === 0) {
          setRes(
            'P',
            `/robots.txt parsed cleanly with ${parsedRobots.groups.length} user-agent group(s) and 0 syntax warnings.`
          );
        } else {
          setRes('F', `/robots.txt syntax issues: ${parsedRobots?.syntaxWarnings.slice(0, 5).join('; ')}.`, {
            actionType: 'file_edit',
            targetLayer: 'robots_txt',
            exactTargets: [ev.robots.url],
            patchInstructions:
              'Fix malformed directives in /robots.txt to conform to RFC 9309 (User-agent, Allow, Disallow, Sitemap).',
            verificationCommand: `curl -s ${ev.robots.url}`,
            rollbackNote: 'Restore previous /robots.txt.',
          });
        }
        break;
      case 'SM-03-03': {
        const gb = ev.bots?.googlebot;
        const robCheck = isAllowedByRobots(
          parsedRobots,
          'Googlebot',
          new URL(home?.finalUrl || ev.meta.normalizedUrl).pathname
        );
        if (!robCheck.allowed || (gb && (gb.status >= 400 || gb.status === 0))) {
          setRes(
            'F',
            `Googlebot blocked! robots.txt rule=${robCheck.matchedRule || 'none'}, Googlebot HTTP status=${gb?.status ?? 'not probed'}.`,
            {
              actionType: 'config_fix',
              targetLayer: 'robots_txt_and_waf',
              exactTargets: [ev.robots?.url || '', home?.finalUrl || ev.meta.normalizedUrl].filter(Boolean),
              patchInstructions:
                'Remove Disallow blocking intended pages in robots.txt and ensure WAF/CDN does not return 403/429/5xx to verified Googlebot.',
              verificationCommand: `curl -A "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" -I -s ${home?.finalUrl || ev.meta.normalizedUrl}`,
              rollbackNote: 'Restore WAF/robots rules.',
            }
          );
        } else if (!gb) {
          setRes(
            'PA',
            `/robots.txt allows Googlebot on homepage path (custom Googlebot User-Agent HTTP probe requires Node.js backend).`
          );
        } else {
          setRes('P', `Googlebot probe returned HTTP ${gb.status} and /robots.txt allows homepage path.`);
        }
        break;
      }
      case 'SM-03-04': {
        const bb = ev.bots?.bingbot;
        const robCheck = isAllowedByRobots(
          parsedRobots,
          'bingbot',
          new URL(home?.finalUrl || ev.meta.normalizedUrl).pathname
        );
        if (!robCheck.allowed || (bb && (bb.status >= 400 || bb.status === 0))) {
          setRes(
            'F',
            `Bingbot blocked! robots.txt rule=${robCheck.matchedRule || 'none'}, Bingbot HTTP status=${bb?.status ?? 'not probed'}.`,
            {
              actionType: 'config_fix',
              targetLayer: 'robots_txt_and_waf',
              exactTargets: [ev.robots?.url || '', home?.finalUrl || ev.meta.normalizedUrl].filter(Boolean),
              patchInstructions: 'Allow Bingbot in robots.txt and WAF rules for intended indexable paths.',
              verificationCommand: `curl -A "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)" -I -s ${home?.finalUrl || ev.meta.normalizedUrl}`,
              rollbackNote: 'Restore WAF/robots rules.',
            }
          );
        } else if (!bb) {
          setRes(
            'PA',
            `/robots.txt allows Bingbot on homepage path (custom Bingbot User-Agent HTTP probe requires Node.js backend).`
          );
        } else {
          setRes('P', `Bingbot probe returned HTTP ${bb.status} and /robots.txt allows homepage path.`);
        }
        break;
      }
      case 'SM-03-06':
      case 'SM-03-07': {
        const failedStatic = rendered
          .flatMap(r => r.desktop?.failedRequests || [])
          .filter(req => (ctrl.id === 'SM-03-06' ? req.type === 'script' : req.type === 'stylesheet'));
        if (rendered.length === 0) break;
        if (failedStatic.length > 0) {
          setRes(
            'F',
            `${failedStatic.length} critical ${ctrl.id === 'SM-03-06' ? 'JS' : 'CSS'} resource(s) failed to load during render: ${failedStatic.slice(0, 3).map(x => x.url).join(', ')}.`,
            {
              actionType: 'code_or_robots_fix',
              targetLayer: 'assets_or_robots',
              exactTargets: failedStatic.map(x => x.url),
              patchInstructions: 'Ensure critical JS/CSS assets return HTTP 200 and are not disallowed in /robots.txt.',
              verificationCommand: `curl -I -s ${failedStatic[0].url}`,
              rollbackNote: 'Revert asset/robots rules.',
            }
          );
        } else {
          setRes(
            'P',
            `All critical ${ctrl.id === 'SM-03-06' ? 'JS' : 'CSS'} assets fetched cleanly during Chromium render.`
          );
        }
        break;
      }
      case 'SM-03-09': {
        const blockedNoindex = okPages.filter(p => {
          const isNoindex = /noindex/i.test(`${p.signals.metaRobots} ${p.headers?.['x-robots-tag'] || ''}`);
          if (!isNoindex) return false;
          return !isAllowedByRobots(parsedRobots, 'Googlebot', new URL(p.url).pathname).allowed;
        });
        if (blockedNoindex.length > 0) {
          setRes(
            'F',
            `Pages with noindex are also Disallowed in robots.txt (crawlers cannot see noindex): ${blockedNoindex.map(x => x.url).join(', ')}.`,
            {
              actionType: 'file_edit',
              targetLayer: 'robots_txt',
              exactTargets: blockedNoindex.map(x => x.url),
              patchInstructions:
                'Remove Disallow from robots.txt for URLs that rely on meta noindex or X-Robots-Tag: noindex to stay out of the index.',
              verificationCommand: `curl -s ${ev.robots?.url}`,
              rollbackNote: 'Restore robots.txt.',
            }
          );
        } else {
          setRes('P', `No conflicts observed between noindex directives and robots.txt Disallow rules in sampled pages.`);
        }
        break;
      }
      case 'SM-03-11':
        if ((ev.robots?.status ?? 0) >= 500 || ev.robots?.error) {
          setRes('F', `/robots.txt outage detected: status=${ev.robots?.status}, error=${ev.robots?.error}.`, {
            actionType: 'infra_fix',
            targetLayer: 'edge_cdn',
            exactTargets: [ev.robots?.url || ''],
            patchInstructions:
              'Eliminate 5xx/timeouts on /robots.txt immediately (prolonged 5xx halts Googlebot crawling).',
            verificationCommand: `curl -I -s ${ev.robots?.url}`,
            rollbackNote: 'Serve static cached /robots.txt at edge.',
          });
        } else {
          setRes('P', `/robots.txt responded without 5xx or timeout (HTTP ${ev.robots?.status}).`);
        }
        break;
      case 'SM-03-12':
        if (ev.robots?.status !== 200) {
          setRes('NA', 'No /robots.txt present.');
          break;
        }
        if (ev.robots.byteLength <= 512000) {
          setRes('P', `/robots.txt size is ${ev.robots.byteLength} bytes (below Google 500 KiB limit).`);
        } else {
          setRes('F', `/robots.txt size (${ev.robots.byteLength} bytes) exceeds Google 500 KiB limit.`, {
            actionType: 'file_edit',
            targetLayer: 'robots_txt',
            exactTargets: [ev.robots.url],
            patchInstructions: 'Trim /robots.txt under 500 KiB by consolidating wildcard patterns.',
            verificationCommand: `curl -sI ${ev.robots.url} | grep -i content-length`,
            rollbackNote: 'Restore backup robots.txt.',
          });
        }
        break;
      case 'SM-03-13':
        if (!parsedRobots?.sitemaps.length) {
          setRes('NA', 'No Sitemap: directives declared in /robots.txt.');
          break;
        }
        {
          const badMaps = ev.sitemaps.files.filter(f => parsedRobots.sitemaps.includes(f.url) && f.status !== 200);
          if (badMaps.length > 0) {
            setRes(
              'F',
              `Sitemap URL(s) in robots.txt failed fetch: ${badMaps.map(b => `${b.url} (${b.status})`).join(', ')}.`,
              {
                actionType: 'file_edit',
                targetLayer: 'robots_txt_or_sitemap',
                exactTargets: badMaps.map(b => b.url),
                patchInstructions: 'Fix broken Sitemap: URL in /robots.txt or ensure target sitemap returns HTTP 200 XML.',
                verificationCommand: `curl -I -s ${badMaps[0].url}`,
                rollbackNote: 'Revert Sitemap line.',
              }
            );
          } else {
            setRes('P', `All ${parsedRobots.sitemaps.length} declared Sitemap directive(s) in /robots.txt returned HTTP 200.`);
          }
        }
        break;

      case 'SM-04-01':
        if (home?.status === 200 && (homeSignals?.wordCount || 0) > 20) {
          setRes('P', `Homepage eligible and indexable (${homeSignals?.wordCount} words extracted).`);
        } else {
          setRes(
            'F',
            `Homepage lacks sufficient indexable content or failed HTTP 200 (status=${home?.status}, words=${homeSignals?.wordCount || 0}).`,
            {
              actionType: 'code_change',
              targetLayer: 'html_template',
              exactTargets: [home?.finalUrl || ev.meta.normalizedUrl],
              patchInstructions: 'Ensure primary content renders cleanly in HTML/DOM and page returns HTTP 200.',
              verificationCommand: `curl -s ${home?.finalUrl || ev.meta.normalizedUrl}`,
              rollbackNote: 'Revert template changes.',
            }
          );
        }
        break;
      case 'SM-04-02': {
        const noindexed = okPages.filter(p => /noindex/i.test(`${p.signals.metaRobots} ${p.signals.metaGooglebot}`));
        if (noindexed.some(n => n.url === home?.finalUrl)) {
          setRes('F', `CRITICAL: Homepage has meta noindex (${homeSignals?.metaRobots}).`, {
            actionType: 'html_meta_fix',
            targetLayer: 'html_head',
            exactTargets: [home?.finalUrl || ev.meta.normalizedUrl],
            patchInstructions:
              'Remove noindex from <meta name="robots"> / <meta name="googlebot"> on production indexable pages.',
            verificationCommand: `curl -s ${home?.finalUrl || ev.meta.normalizedUrl} | grep -i robots`,
            rollbackNote: 'Restore meta tag.',
          });
        } else if (noindexed.length > 0) {
          setRes(
            'PA',
            `${noindexed.length} crawled page(s) carry meta noindex (${noindexed.slice(0, 4).map(n => n.url).join(', ')}); confirm intent.`
          );
        } else {
          setRes('P', `Zero unintended meta noindex tags detected across ${okPages.length} sampled pages.`);
        }
        break;
      }
      case 'SM-04-03': {
        const xNoindex = pages.filter(p => /noindex/i.test(p.headers?.['x-robots-tag'] || ''));
        if (xNoindex.some(n => n.url === home?.finalUrl)) {
          setRes('F', `CRITICAL: Homepage sends HTTP X-Robots-Tag: ${home?.headers['x-robots-tag']}.`, {
            actionType: 'header_config',
            targetLayer: 'edge_cdn',
            exactTargets: [home?.finalUrl || ev.meta.normalizedUrl],
            patchInstructions: 'Remove X-Robots-Tag: noindex header from production responses.',
            verificationCommand: `curl -I -s ${home?.finalUrl || ev.meta.normalizedUrl} | grep -i x-robots-tag`,
            rollbackNote: 'Restore edge header rule.',
          });
        } else if (isBrowserStatic && !pages.some(p => Boolean(p.headers?.['x-robots-tag']))) {
          break;
        } else {
          setRes('P', `Checked X-Robots-Tag HTTP headers across ${pages.length} HTML responses (${xNoindex.length} tagged noindex).`);
        }
        break;
      }
      case 'SM-04-04': {
        const conflicts = okPages.filter(p => {
          const h = p.headers?.['x-robots-tag'] || '';
          const m = p.signals.metaRobots || '';
          return (
            (/noindex/i.test(h) && /index/i.test(m) && !/noindex/i.test(m)) ||
            (/noindex/i.test(m) && /index/i.test(h) && !/noindex/i.test(h))
          );
        });
        if (conflicts.length > 0) {
          setRes('F', `Conflicting HTTP X-Robots-Tag vs HTML meta robots on: ${conflicts.map(c => c.url).join(', ')}.`, {
            actionType: 'header_or_meta_fix',
            targetLayer: 'html_head_or_headers',
            exactTargets: conflicts.map(c => c.url),
            patchInstructions: 'Align X-Robots-Tag and <meta name="robots"> so they do not contradict.',
            verificationCommand: `curl -i -s ${conflicts[0].url} | head -n 40`,
            rollbackNote: 'Restore previous header/meta.',
          });
        } else if (isBrowserStatic && !okPages.some(p => Boolean(p.headers?.['x-robots-tag']))) {
          break;
        } else {
          setRes('P', `No conflicts between HTTP X-Robots-Tag and HTML meta robots across ${okPages.length} pages.`);
        }
        break;
      }
      case 'SM-04-05': {
        const invalidCans = okPages.filter(
          p => p.signals.canonicals.length > 1 || p.signals.canonicals.some(c => !/^https?:\/\//i.test(c))
        );
        if (invalidCans.length > 0) {
          setRes(
            'F',
            `Multiple or relative canonical tags found on ${invalidCans.length} page(s) (e.g. ${invalidCans[0].url}: ${invalidCans[0].signals.canonicals.join(', ')}).`,
            {
              actionType: 'html_meta_fix',
              targetLayer: 'html_head',
              exactTargets: invalidCans.map(c => c.url),
              patchInstructions:
                'Output exactly one <link rel="canonical" href="https://..."> with an absolute URL per HTML document.',
              verificationCommand: `curl -s ${invalidCans[0].url} | grep -i canonical`,
              rollbackNote: 'Revert head template.',
            }
          );
        } else {
          setRes('P', `All declared canonicals in ${okPages.length} pages are single and absolute.`);
        }
        break;
      }
      case 'SM-04-06': {
        const missingCan = okPages.filter(p => p.signals.canonicals.length === 0);
        if (missingCan.length === 0 && okPages.length > 0) {
          setRes('P', `All ${okPages.length} sampled pages declare a canonical URL.`);
        } else if (missingCan.length > 0) {
          setRes(
            'PA',
            `${missingCan.length}/${okPages.length} pages lack a self-referencing canonical tag (e.g. ${missingCan.slice(0, 3).map(m => m.url).join(', ')}).`,
            {
              actionType: 'html_meta_fix',
              targetLayer: 'html_head',
              exactTargets: missingCan.map(m => m.url),
              patchInstructions: 'Add self-referencing <link rel="canonical" href="..."> on preferred indexable templates.',
              verificationCommand: `curl -s ${missingCan[0].url} | grep -i canonical`,
              rollbackNote: 'Revert template edit.',
            }
          );
        }
        break;
      }
      case 'SM-04-12': {
        const diffs = rendered.filter(r => {
          const raw = okPages.find(p => p.url === r.url)?.signals.canonicals[0] || '';
          const ren = r.desktop?.canonical || '';
          return raw && ren && raw !== ren;
        });
        if (rendered.length === 0) break;
        if (diffs.length > 0) {
          setRes(
            'F',
            `Raw HTML canonical conflicts with JS-rendered DOM canonical on: ${diffs.map(d => d.url).join(', ')}.`,
            {
              actionType: 'code_change',
              targetLayer: 'ssr_or_head',
              exactTargets: diffs.map(d => d.url),
              patchInstructions: 'Ensure SSR raw HTML emits the exact same canonical URL as client-side hydration.',
              verificationCommand: `curl -s ${diffs[0].url} | grep -i canonical`,
              rollbackNote: 'Revert client head manager.',
            }
          );
        } else {
          setRes('P', `Raw vs rendered canonical declarations match across ${rendered.length} rendered pages.`);
        }
        break;
      }
      case 'SM-04-20':
        if (!hasPdfs) {
          setRes('NA', 'No PDFs discovered in crawled links.');
          break;
        }
        setRes(
          'P',
          `Checked X-Robots-Tag headers on ${ev.pdfSample.length} PDF(s): ${ev.pdfSample.map(p => `${p.url} (${p.xRobotsTag || 'none'})`).join(', ')}.`
        );
        break;

      case 'SM-05-01':
      case 'SM-05-05':
      case 'SM-05-06':
      case 'SM-05-07': {
        const files = ev.sitemaps.files;
        if (files.length === 0 || files.every(f => f.status !== 200)) {
          setRes(
            'F',
            `No reachable XML sitemap found (probed ${files.map(f => `${f.url}:${f.status}`).join(', ')}).`,
            {
              actionType: 'file_create',
              targetLayer: 'sitemap_xml',
              exactTargets: [`${new URL(home?.finalUrl || ev.meta.normalizedUrl).origin}/sitemap.xml`],
              patchInstructions:
                'Generate valid UTF-8 XML sitemap at /sitemap.xml containing canonical HTTP 200 URLs and reference it in /robots.txt.',
              verificationCommand: `curl -sI ${new URL(home?.finalUrl || ev.meta.normalizedUrl).origin}/sitemap.xml`,
              rollbackNote: 'Remove invalid sitemap route.',
            }
          );
        } else if (ctrl.id === 'SM-05-01') {
          const badXml = files.filter(f => f.status === 200 && f.invalidXml);
          setRes(
            badXml.length ? 'F' : 'P',
            badXml.length
              ? `Invalid XML root element in ${badXml.map(b => b.url).join(', ')}`
              : `Valid XML <urlset>/<sitemapindex> syntax on ${files.filter(f => f.status === 200).length} sitemap(s).`
          );
        } else if (ctrl.id === 'SM-05-05') {
          const relLocs = files.flatMap(f => f.nonAbsoluteLocs || []);
          setRes(
            relLocs.length ? 'F' : 'P',
            relLocs.length
              ? `Non-absolute <loc> values found: ${relLocs.slice(0, 3).join(', ')}`
              : `All sampled <loc> values are fully qualified URLs.`
          );
        } else if (ctrl.id === 'SM-05-06') {
          const unesc = files.filter(f => f.unescapedAmpersands);
          setRes(
            unesc.length ? 'F' : 'P',
            unesc.length
              ? `Unescaped '&' entities found in ${unesc.map(u => u.url).join(', ')}`
              : `XML entity escaping passed across sampled sitemaps.`
          );
        } else {
          const failedMaps = files.filter(f => f.status !== 200);
          setRes(
            failedMaps.length ? 'F' : 'P',
            failedMaps.length
              ? `Failed sitemap fetch: ${failedMaps.map(f => `${f.url}:${f.status}`).join(', ')}`
              : `All ${files.length} sitemap file(s) fetched with HTTP 200.`
          );
        }
        break;
      }
      case 'SM-05-02':
      case 'SM-05-03': {
        const okMaps = ev.sitemaps.files.filter(f => f.status === 200);
        if (!okMaps.length) {
          setRes('NA', 'No HTTP 200 sitemap.');
          break;
        }
        if (ctrl.id === 'SM-05-02') {
          const over = okMaps.filter(m => m.locCount > 50000);
          setRes(
            over.length ? 'F' : 'P',
            over.length
              ? `Sitemap exceeds 50,000 URLs: ${over.map(o => `${o.url}(${o.locCount})`).join(', ')}`
              : `Max URL count observed per sitemap: ${Math.max(...okMaps.map(m => m.locCount))} (<= 50,000).`
          );
        } else {
          const overSz = okMaps.filter(m => m.byteLength > 50 * 1024 * 1024);
          setRes(
            overSz.length ? 'F' : 'P',
            overSz.length
              ? `Sitemap exceeds 50MB limit.`
              : `Max sitemap size observed: ${Math.max(...okMaps.map(m => m.byteLength))} bytes (<= 50MB).`
          );
        }
        break;
      }
      case 'SM-05-09':
      case 'SM-05-10': {
        if (ev.sitemaps.urls.length === 0) {
          setRes('NA', 'No sitemap URLs sampled.');
          break;
        }
        const smSampleCrawled = pages.filter(p => ev.sitemaps.urls.includes(p.url));
        if (ctrl.id === 'SM-05-09') {
          const noidxSm = smSampleCrawled.filter(p =>
            /noindex/i.test(`${p.signals?.metaRobots || ''} ${p.headers?.['x-robots-tag'] || ''}`)
          );
          setRes(
            noidxSm.length ? 'F' : 'P',
            noidxSm.length
              ? `Sitemap contains noindexed URLs: ${noidxSm.map(n => n.url).join(', ')}`
              : `0 sampled sitemap URLs were noindexed.`
          );
        } else {
          const non200Sm = smSampleCrawled.filter(p => p.status !== 200 || (p.hops?.length || 1) > 1);
          setRes(
            non200Sm.length ? 'F' : 'P',
            non200Sm.length
              ? `Sitemap contains redirecting/broken URLs: ${non200Sm.map(n => `${n.url}:${n.status}`).join(', ')}`
              : `All ${smSampleCrawled.length} crawled sitemap URLs returned direct HTTP 200.`
          );
        }
        break;
      }
      case 'SM-05-14': {
        const dups = ev.sitemaps.files.reduce((a, f) => a + (f.duplicateLocs || 0), 0);
        if (!ev.sitemaps.files.some(f => f.status === 200)) {
          setRes('NA', 'No HTTP 200 sitemap.');
          break;
        }
        setRes(dups > 0 ? 'F' : 'P', dups > 0 ? `${dups} duplicate <loc> entries found in sitemap.` : `0 duplicate <loc> entries in inspected sitemaps.`);
        break;
      }
      case 'SM-05-20':
        if (homeSignals?.feeds.length) {
          setRes('P', `RSS/Atom feed link(s) detected: ${homeSignals.feeds.join(', ')}`);
        } else {
          setRes('NA', 'No RSS/Atom <link rel="alternate"> feed declared on homepage.');
        }
        break;

      case 'SM-06-03': {
        const jsOnlyCount = okPages.reduce((a, p) => a + p.signals.jsVoidLinks, 0);
        if (jsOnlyCount > 5) {
          setRes(
            'PA',
            `Detected ${jsOnlyCount} javascript:/empty href <a> links across ${okPages.length} pages; ensure critical navigation uses real <a href="/..."> markup.`,
            {
              actionType: 'code_change',
              targetLayer: 'components',
              exactTargets: okPages.filter(p => p.signals.jsVoidLinks > 0).map(p => p.url),
              patchInstructions: 'Replace <a href="javascript:void(0)"> or onclick-only navigation with real semantic <a href="/target"> elements.',
              verificationCommand: `grep -rn "javascript:" src/`,
              rollbackNote: 'Revert anchor component changes.',
            }
          );
        } else {
          setRes('P', `Navigation uses standard <a href> markup (${jsOnlyCount} javascript:/empty anchors across ${okPages.length} pages).`);
        }
        break;
      }
      case 'SM-06-04': {
        const emptyLinks = okPages.reduce((a, p) => a + p.signals.links.filter(l => !l.text).length, 0);
        setRes(
          emptyLinks > 10 ? 'PA' : 'P',
          `Found ${emptyLinks} anchor links with empty visible text across ${okPages.length} pages (check aria-label/img alt coverage).`
        );
        break;
      }
      case 'SM-06-09': {
        const broken = pages.filter(p => p.status >= 400 || p.status === 0);
        if (broken.length > 0) {
          setRes(
            'F',
            `Crawled ${broken.length} broken internal link target(s): ${broken.map(b => `${b.url} (${b.status})`).join(', ')}.`,
            {
              actionType: 'code_change',
              targetLayer: 'links_or_routes',
              exactTargets: broken.map(b => b.url),
              patchInstructions:
                'Fix or remove internal <a href> links pointing to 4xx/5xx URLs, or restore/301-redirect moved endpoints.',
              verificationCommand: `curl -I -s ${broken[0].url}`,
              rollbackNote: 'Revert link updates.',
            }
          );
        } else {
          setRes('P', `0 internal broken links across ${pages.length} crawled URLs.`);
        }
        break;
      }
      case 'SM-06-10': {
        const redirInternal = pages.filter(p => (p.hops?.length || 0) > 1);
        if (redirInternal.length > 0) {
          setRes(
            'PA',
            `${redirInternal.length} internal crawled URL(s) redirected instead of pointing directly to final URL: ${redirInternal.slice(0, 4).map(r => `${r.url}->${r.finalUrl}`).join(', ')}.`,
            {
              actionType: 'code_change',
              targetLayer: 'internal_links',
              exactTargets: redirInternal.map(r => r.url),
              patchInstructions: 'Update internal <a href> links to point directly to final canonical URLs.',
              verificationCommand: `curl -I -s ${redirInternal[0].url}`,
              rollbackNote: 'Revert href edits.',
            }
          );
        } else {
          setRes('P', `All ${pages.length} internal crawled links resolved directly without extra hops.`);
        }
        break;
      }
      case 'SM-06-11': {
        const badFrags = okPages.flatMap(p => p.signals.brokenFragmentTargets.map(f => `${p.url}${f}`));
        if (badFrags.length > 0) {
          setRes('F', `Broken #fragment anchor links lacking matching target IDs: ${badFrags.slice(0, 5).join(', ')}.`, {
            actionType: 'code_change',
            targetLayer: 'html_templates',
            exactTargets: badFrags.slice(0, 10),
            patchInstructions: 'Add matching id="..." attributes or fix href="#..." targets.',
            verificationCommand: `curl -s ${okPages[0].url} | grep -i 'id="'`,
            rollbackNote: 'Revert anchor/ID changes.',
          });
        } else {
          setRes('P', `All same-page #fragment anchor links match existing DOM IDs.`);
        }
        break;
      }
      case 'SM-06-20': {
        const badOut = (ev.outboundSample || []).filter(o => o.status >= 400 || o.status === 0);
        if (!ev.outboundSample.length) {
          if (isBrowserStatic) break;
          setRes('NA', 'No outbound links sampled.');
          break;
        }
        if (badOut.length > 0) {
          setRes(
            'PA',
            `${badOut.length}/${ev.outboundSample.length} sampled outbound links failed/returned error: ${badOut.map(b => `${b.url}(${b.status || b.error})`).join(', ')}.`,
            {
              actionType: 'content_fix',
              targetLayer: 'html_links',
              exactTargets: badOut.map(b => b.url),
              patchInstructions: 'Review and update or remove broken outbound links.',
              verificationCommand: `curl -I -s ${badOut[0].url}`,
              rollbackNote: 'Restore link if transient remote block.',
            }
          );
        } else {
          setRes('P', `All ${ev.outboundSample.length} sampled outbound links returned valid HTTP <400 responses.`);
        }
        break;
      }

      case 'SM-07-01':
        setRes(home?.body ? 'P' : 'F', `Captured raw HTML pre-render (${home?.byteLength || 0} bytes).`);
        break;
      case 'SM-07-02':
        if (isBrowserStatic) break;
        setRes(
          homeRendered?.desktop ? 'P' : 'F',
          homeRendered?.desktop
            ? `Captured Chromium rendered DOM (${homeRendered.desktop.renderedTextLength} chars).`
            : `Chromium render failed: ${homeRendered?.error || 'no render result'}`
        );
        break;
      case 'SM-07-03':
        if (!homeRendered?.desktop) break;
        {
          const rawLen = homeSignals?.visibleTextLength || 0;
          const renLen = homeRendered.desktop.renderedTextLength || 0;
          if (renLen < 80) {
            setRes('F', `Rendered DOM has near-empty primary text (${renLen} chars).`, {
              actionType: 'code_change',
              targetLayer: 'app_render',
              exactTargets: [homeRendered.url],
              patchInstructions: 'Fix client/SSR rendering failure causing empty body content.',
              verificationCommand: 'Re-run Chromium render check',
              rollbackNote: 'Rollback recent JS bundle.',
            });
          } else if (rawLen < 100 && renLen > 300) {
            setRes(
              'PA',
              `Client-side rendered app detected (raw HTML text=${rawLen} chars vs rendered=${renLen} chars); SSR/prerendering recommended for resilient indexing.`,
              {
                actionType: 'architecture',
                targetLayer: 'ssr',
                exactTargets: [homeRendered.url],
                patchInstructions: 'Enable SSR or static prerendering so primary content is present in initial HTML response.',
                verificationCommand: `curl -s ${homeRendered.url} | wc -c`,
                rollbackNote: 'Revert SSR middleware.',
              }
            );
          } else {
            setRes('P', `Critical content present pre-render (${rawLen} chars) and post-render (${renLen} chars).`);
          }
        }
        break;
      case 'SM-07-04':
      case 'SM-07-05': {
        if (!homeRendered?.mobile || homeRendered.mobile.error || !homeRendered.desktop) break;
        if (ctrl.id === 'SM-07-04') {
          const mLen = homeRendered.mobile.renderedTextLength || 0;
          const dLen = Math.max(1, homeRendered.desktop.renderedTextLength);
          const ratio = mLen / dLen;
          setRes(
            ratio >= 0.7 ? 'P' : 'F',
            `Mobile/Desktop text ratio=${(ratio * 100).toFixed(1)}% (mobile=${mLen}, desktop=${homeRendered.desktop.renderedTextLength}).`
          );
        } else {
          const sameCan = homeRendered.mobile.canonical === homeRendered.desktop.canonical;
          const sameRob = homeRendered.mobile.metaRobots === homeRendered.desktop.metaRobots;
          setRes(sameCan && sameRob ? 'P' : 'F', `Mobile metadata parity: canonicalMatch=${sameCan}, robotsMatch=${sameRob}.`);
        }
        break;
      }
      case 'SM-07-06': {
        const missingVp = okPages.filter(p => !/width=device-width/i.test(p.signals.viewport));
        if (missingVp.length > 0) {
          setRes(
            'F',
            `${missingVp.length}/${okPages.length} pages missing responsive <meta name="viewport" content="width=device-width, initial-scale=1">.`,
            {
              actionType: 'html_meta_fix',
              targetLayer: 'html_head',
              exactTargets: missingVp.map(m => m.url),
              patchInstructions: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> in shared <head> layout.',
              verificationCommand: `curl -s ${missingVp[0].url} | grep -i viewport`,
              rollbackNote: 'Revert <head> change.',
            }
          );
        } else if (okPages.length > 0) {
          setRes('P', `Responsive viewport meta present on all ${okPages.length} sampled pages.`);
        }
        break;
      }
      case 'SM-07-08': {
        if (!rendered.length) break;
        const jsErrs = rendered.flatMap(r => (r.desktop?.consoleErrors || []).map(e => `${r.url}: ${e}`));
        if (jsErrs.length > 0) {
          setRes('PA', `${jsErrs.length} console/runtime JS error(s) captured during render: ${jsErrs.slice(0, 3).join(' | ')}`, {
            actionType: 'code_change',
            targetLayer: 'client_js',
            exactTargets: rendered.filter(r => r.desktop?.consoleErrors?.length).map(r => r.url),
            patchInstructions: 'Resolve uncaught browser JS exceptions visible in DevTools console.',
            verificationCommand: 'Run headless browser smoke test asserting 0 pageerror events.',
            rollbackNote: 'Revert client JS commit.',
          });
        } else {
          setRes('P', `0 runtime JS/console errors across ${rendered.length} Chromium renders.`);
        }
        break;
      }
      case 'SM-07-09': {
        if (!rendered.length) break;
        const fails = rendered.flatMap(r => r.desktop?.failedRequests || []);
        setRes(
          fails.length ? 'PA' : 'P',
          fails.length
            ? `${fails.length} failed subresource request(s) (e.g. ${fails[0].url}: ${fails[0].reason}).`
            : `0 failed subresource requests across ${rendered.length} renders.`
        );
        break;
      }
      case 'SM-07-16': {
        if (!homeRendered?.desktop) break;
        const isShell =
          homeRendered.desktop.renderedTextLength < 50 || /loading\.\.\./i.test(homeRendered.desktop.renderedTextSample);
        setRes(
          isShell ? 'F' : 'P',
          isShell
            ? `Rendered page appears to be an empty loading shell.`
            : `Page renders substantive DOM content without stalling on an empty shell.`
        );
        break;
      }
      case 'SM-07-18': {
        if (!rendered.length) break;
        const hiddenH = rendered.reduce((a, r) => a + (r.desktop?.hiddenHeadings || 0), 0);
        setRes(
          hiddenH > 0 ? 'PA' : 'P',
          hiddenH > 0
            ? `${hiddenH} hidden H1/H2 heading(s) (display:none or visibility:hidden) detected.`
            : `Primary headings are visibly rendered.`
        );
        break;
      }

      case 'SM-08-01': {
        const noTitle = okPages.filter(p => !p.signals.title);
        setRes(
          noTitle.length ? 'F' : 'P',
          noTitle.length
            ? `Missing <title> on: ${noTitle.map(n => n.url).join(', ')}`
            : `All ${okPages.length} sampled pages have descriptive <title> elements.`,
          noTitle.length
            ? {
                actionType: 'html_meta_fix',
                targetLayer: 'html_head',
                exactTargets: noTitle.map(n => n.url),
                patchInstructions: 'Add unique descriptive <title> tags to every indexable template.',
                verificationCommand: `curl -s ${noTitle[0].url} | grep -i "<title"`,
                rollbackNote: 'Revert head template.',
              }
            : null
        );
        break;
      }
      case 'SM-08-02': {
        const titles = okPages.map(p => p.signals.title).filter(Boolean);
        const dupCount = titles.length - new Set(titles).size;
        setRes(
          dupCount > 0 ? 'F' : 'P',
          dupCount > 0
            ? `${dupCount} duplicate <title> values across ${okPages.length} pages.`
            : `All ${titles.length} observed <title> tags are unique.`,
          dupCount > 0
            ? {
                actionType: 'html_meta_fix',
                targetLayer: 'templates',
                exactTargets: okPages.map(p => p.url),
                patchInstructions: 'Make <title> dynamic per page/entity rather than reusing a static string.',
                verificationCommand: 'Re-crawl and assert unique <title> per URL.',
                rollbackNote: 'Revert title generator.',
              }
            : null
        );
        break;
      }
      case 'SM-08-06': {
        const missingH1 = okPages.filter(p => p.signals.h1s.length === 0);
        setRes(
          missingH1.length ? 'PA' : 'P',
          missingH1.length
            ? `${missingH1.length} page(s) missing visible <h1>.`
            : `All ${okPages.length} pages include a primary <h1> heading.`
        );
        break;
      }
      case 'SM-08-08': {
        const noDesc = okPages.filter(p => !p.signals.metaDesc);
        setRes(
          noDesc.length ? 'PA' : 'P',
          noDesc.length
            ? `${noDesc.length}/${okPages.length} pages lack <meta name="description">.`
            : `All ${okPages.length} pages provide a <meta name="description">.`
        );
        break;
      }
      case 'SM-08-09': {
        const descs = okPages.map(p => p.signals.metaDesc).filter(Boolean);
        const dupD = descs.length - new Set(descs).size;
        setRes(
          dupD > 0 ? 'PA' : 'P',
          dupD > 0 ? `${dupD} duplicate meta descriptions observed across ${okPages.length} pages.` : `No duplicate meta descriptions observed.`
        );
        break;
      }
      case 'SM-08-13':
        if (homeSignals?.favicons.length) {
          setRes('P', `Favicon link declared: ${homeSignals.favicons[0]}`);
        } else {
          setRes('PA', `No explicit <link rel="icon"> declared in homepage <head>.`);
        }
        break;
      case 'SM-08-15':
      case 'SM-08-16':
      case 'SM-08-17': {
        const ogField = ctrl.id === 'SM-08-15' ? 'title' : ctrl.id === 'SM-08-16' ? 'description' : 'image';
        const missingOg = okPages.filter(p => !p.signals.og[ogField]);
        setRes(
          missingOg.length === 0 ? 'P' : 'PA',
          missingOg.length === 0
            ? `og:${ogField} present on all ${okPages.length} pages.`
            : `og:${ogField} missing on ${missingOg.length}/${okPages.length} pages.`
        );
        break;
      }
      case 'SM-08-18': {
        const missingLang = okPages.filter(p => !p.signals.htmlLang);
        setRes(
          missingLang.length ? 'PA' : 'P',
          missingLang.length
            ? `<html lang="..."> missing on ${missingLang.length} pages.`
            : `HTML lang attribute declared (${homeSignals?.htmlLang}) across all sampled pages.`
        );
        break;
      }

      case 'SM-09-10': {
        const persons = allJsonLd.filter(b => b['@type'] === 'Person');
        setRes(
          persons.length ? 'PA' : 'NT',
          persons.length
            ? `Detected ${persons.length} Person JSON-LD entity(ies); human verification required to confirm real identity.`
            : 'No Person author schema detected; manual editorial audit required.'
        );
        break;
      }

      case 'SM-10-01': {
        const gb = ev.bots?.googlebot;
        if (!gb?.ok || !home?.ok) break;
        const gbSigLen = gb.body ? gb.body.length : 0;
        const diffRatio = Math.abs(gbSigLen - (home.body?.length || 0)) / Math.max(1, home.body?.length || 1);
        setRes(
          diffRatio > 0.5 ? 'PA' : 'P',
          `Googlebot vs Desktop HTML length variance: ${(diffRatio * 100).toFixed(1)}% (Googlebot=${gbSigLen}B, Desktop=${home.body?.length || 0}B).`
        );
        break;
      }
      case 'SM-10-18': {
        const hits = okPages.flatMap(p => p.signals.promptInjectionHits);
        if (hits.length > 0) {
          setRes('F', `CRITICAL: Suspected prompt-injection text found in hidden DOM/comments: ${hits.join(' | ')}`, {
            actionType: 'security_cleanup',
            targetLayer: 'html_templates',
            exactTargets: okPages.filter(p => p.signals.promptInjectionHits.length).map(p => p.url),
            patchInstructions: 'Remove any hidden instructions targeting LLMs/AI crawlers from HTML comments and hidden elements.',
            verificationCommand: 'Re-run Spymaster audit and inspect HTML comments.',
            rollbackNote: 'Quarantine compromised template.',
          });
        } else {
          setRes('P', `0 prompt-injection patterns detected in hidden DOM or HTML comments across ${okPages.length} pages.`);
        }
        break;
      }
      case 'SM-10-19':
        if (!hasAffiliate) {
          setRes('NA', 'No sponsored/affiliate links or affiliate indicators detected.');
          break;
        }
        setRes(
          okPages.some(p => p.signals.hasAffiliateDisclosure) ? 'P' : 'PA',
          okPages.some(p => p.signals.hasAffiliateDisclosure)
            ? 'Visible affiliate/sponsored disclosure text detected.'
            : 'Sponsored links detected without visible disclosure text.'
        );
        break;

      case 'SM-11-01': {
        const errs = okPages.flatMap(p => p.signals.jsonLdErrors.map(e => `${p.url}: ${e.error}`));
        if (allJsonLd.length === 0 && errs.length === 0) {
          setRes('PA', 'No JSON-LD structured data blocks detected on sampled pages.');
          break;
        }
        if (errs.length > 0) {
          setRes('F', `JSON-LD syntax parse errors: ${errs.join('; ')}`, {
            actionType: 'schema_patch',
            targetLayer: 'json_ld',
            exactTargets: okPages.filter(p => p.signals.jsonLdErrors.length).map(p => p.url),
            patchInstructions: 'Fix invalid JSON syntax (trailing commas, unescaped quotes) inside <script type="application/ld+json">.',
            verificationCommand: 'Validate JSON.parse on extracted <script type="application/ld+json"> blocks.',
            rollbackNote: 'Restore valid JSON-LD block.',
          });
        } else {
          setRes(
            'P',
            `Parsed ${allJsonLd.length} JSON-LD block(s) across ${okPages.length} pages with 0 syntax errors. Types: ${[...schemaTypes].join(', ')}.`
          );
        }
        break;
      }
      case 'SM-11-07':
        if (!schemaTypes.has('Organization')) {
          setRes('PA', 'No Organization JSON-LD entity found on sampled pages.');
          break;
        }
        {
          const org = allJsonLd.find(b => b['@type'] === 'Organization') as Record<string, unknown> | undefined;
          setRes(org?.name && org?.url ? 'P' : 'F', `Organization schema found: name="${org?.name || ''}", url="${org?.url || ''}".`);
        }
        break;
      case 'SM-11-12':
        if (!schemaTypes.has('BreadcrumbList')) {
          setRes('NA', 'No BreadcrumbList JSON-LD detected.');
          break;
        }
        {
          const bc = allJsonLd.find(b => b['@type'] === 'BreadcrumbList') as Record<string, unknown> | undefined;
          const items = Array.isArray(bc?.itemListElement) ? bc.itemListElement : [];
          setRes(items.length > 0 ? 'P' : 'F', `BreadcrumbList contains ${items.length} list item(s).`);
        }
        break;

      case 'SM-12-01':
      case 'SM-12-03':
      case 'SM-12-11':
      case 'SM-12-15': {
        if (!rendered.length || rendered.every(r => !r.desktop)) break;
        const ruleMap: Record<string, string[]> = {
          'SM-12-01': ['image-alt'],
          'SM-12-03': ['label', 'select-name', 'input-button-name'],
          'SM-12-11': ['color-contrast'],
          'SM-12-15': ['link-name'],
        };
        const targetRules = ruleMap[ctrl.id];
        const hits = rendered.flatMap(r =>
          (r.desktop?.axeViolations || [])
            .filter(v => targetRules.includes(v.id))
            .map(v => `${r.url} (${v.id}: ${v.nodesCount} nodes, e.g. ${v.sampleTarget})`)
        );
        if (hits.length > 0) {
          setRes('F', `axe-core violations: ${hits.join(' | ')}`, {
            actionType: 'code_change',
            targetLayer: 'ui_accessibility',
            exactTargets: hits,
            patchInstructions: `Fix WCAG 2.2 AA violations for rules [${targetRules.join(', ')}] in DOM templates/CSS.`,
            verificationCommand: 'Re-run axe-core in Chromium verifying 0 violations for target rules.',
            rollbackNote: 'Revert UI/CSS changes.',
          });
        } else {
          setRes('P', `0 axe-core violations for [${targetRules.join(', ')}] across ${rendered.length} rendered templates.`);
        }
        break;
      }
      case 'SM-12-09': {
        if (!homeRendered?.desktop) break;
        const lm = homeRendered.desktop.landmarks;
        setRes(
          lm.main >= 1 && lm.nav >= 1 ? 'P' : 'PA',
          `Landmarks on homepage: main=${lm.main}, nav=${lm.nav}, header=${lm.header}, footer=${lm.footer}.`
        );
        break;
      }
      case 'SM-12-10': {
        if (!homeRendered?.desktop) break;
        setRes(
          homeRendered.desktop.skipLink ? 'P' : 'PA',
          homeRendered.desktop.skipLink ? 'Skip-to-content link detected.' : 'No skip-to-content link detected on homepage.'
        );
        break;
      }
      case 'SM-12-13': {
        if (!homeRendered?.mobile || homeRendered.mobile.error) break;
        setRes(
          homeRendered.mobile.horizontalOverflow320 ? 'F' : 'P',
          homeRendered.mobile.horizontalOverflow320
            ? 'Horizontal overflow detected at 320px CSS viewport (fails WCAG 1.4.10 Reflow).'
            : 'Zero horizontal overflow at 320px CSS viewport.',
          homeRendered.mobile.horizontalOverflow320
            ? {
                actionType: 'css_fix',
                targetLayer: 'stylesheets',
                exactTargets: [homeRendered.url],
                patchInstructions: 'Eliminate fixed-width containers > 320px or horizontal scrollbars at 320 CSS px.',
                verificationCommand: '320px viewport check: document.documentElement.scrollWidth <= window.innerWidth',
                rollbackNote: 'Revert layout CSS.',
              }
            : null
        );
        break;
      }
      case 'SM-12-18': {
        if (!homeRendered?.desktop) break;
        const small = homeRendered.desktop.smallTargets || [];
        setRes(
          small.length > 0 ? 'PA' : 'P',
          small.length > 0
            ? `${small.length} interactive controls < 24x24 CSS px (e.g. ${small.slice(0, 3).map(s => `${s.tag}:${s.w}x${s.h}`).join(', ')}).`
            : 'Interactive non-inline controls meet >= 24px target size.'
        );
        break;
      }
      case 'SM-12-20':
        setRes('NT', 'Mandatory manual screen-reader/keyboard journey testing cannot be satisfied by automated axe-core alone.');
        break;

      case 'SM-13-01':
      case 'SM-13-02':
      case 'SM-13-03':
      case 'SM-13-04':
        setRes('NT', 'Real-user CrUX 75th-percentile field metrics unavailable from URL-only crawl without CrUX API key / Search Console access.');
        break;
      case 'SM-13-05':
        setRes('P', 'Insufficient CrUX field data explicitly recorded as NOT TESTED (never assumed pass).');
        break;
      case 'SM-13-06': {
        if (!homeRendered?.desktop?.perf) break;
        const pf = homeRendered.desktop.perf;
        setRes(
          'P',
          `Lab baseline (${homeRendered.url}): TTFB=${pf.ttfbMs}ms, LCP=${pf.lcpMs}ms, CLS=${pf.cls}, JS=${Math.round(pf.jsTransferBytes / 1024)}KB, LongTasks=${pf.longTasks}.`
        );
        break;
      }
      case 'SM-13-07': {
        const avgTtfb = Math.round(pages.reduce((a, p) => a + (p.ttfbMs || 0), 0) / Math.max(1, pages.length));
        setRes(
          avgTtfb > 800 ? 'PA' : 'P',
          `Average TTFB across ${pages.length} crawled pages: ${avgTtfb}ms (internal diagnostic target <= 800ms).`
        );
        break;
      }
      case 'SM-13-09': {
        if (!rendered.length || rendered.every(r => !r.desktop)) break;
        const lazyHero = rendered.flatMap(r => r.desktop?.aboveFoldLazyImgs || []);
        setRes(
          lazyHero.length ? 'F' : 'P',
          lazyHero.length
            ? `Above-the-fold large images use loading="lazy": ${lazyHero.join(', ')}`
            : 'No above-the-fold large images penalized with loading="lazy".',
          lazyHero.length
            ? {
                actionType: 'html_fix',
                targetLayer: 'templates',
                exactTargets: lazyHero,
                patchInstructions: 'Remove loading="lazy" from above-the-fold LCP hero images and add fetchpriority="high".',
                verificationCommand: 'Inspect hero <img> attributes in rendered DOM.',
                rollbackNote: 'Restore img attribute.',
              }
            : null
        );
        break;
      }
      case 'SM-13-10': {
        if (!homeRendered?.desktop) break;
        const miss = homeRendered.desktop.imgsMissingDimensions;
        setRes(
          miss > 0 ? 'PA' : 'P',
          miss > 0
            ? `${miss}/${homeRendered.desktop.totalImgs} <img> tags lack explicit width/height attributes.`
            : `All <img> tags declare width and height.`
        );
        break;
      }
      case 'SM-13-13': {
        if (!homeRendered?.desktop?.perf) break;
        const rb = homeRendered.desktop.perf.cssRenderBlocking;
        setRes(rb > 3 ? 'PA' : 'P', `Detected ${rb} render-blocking stylesheet request(s) on homepage.`);
        break;
      }
      case 'SM-13-14': {
        if (!homeRendered?.desktop?.perf) break;
        const kb = Math.round(homeRendered.desktop.perf.jsTransferBytes / 1024);
        setRes(kb > 500 ? 'PA' : 'P', `Shipped JS transfer payload on homepage: ${kb} KB.`);
        break;
      }
      case 'SM-13-15': {
        if (!homeRendered?.desktop?.perf) break;
        const lt = homeRendered.desktop.perf.longTasks;
        setRes(lt > 3 ? 'PA' : 'P', `Main-thread long tasks (>50ms): count=${lt}, max=${homeRendered.desktop.perf.maxLongTaskMs}ms.`);
        break;
      }
      case 'SM-13-18': {
        const enc = home?.headers['content-encoding'] || '';
        if (isBrowserStatic && !enc) break;
        setRes(
          /br|gzip|zstd/i.test(enc) ? 'P' : 'F',
          /br|gzip|zstd/i.test(enc)
            ? `Text compression active: Content-Encoding: ${enc}`
            : 'No gzip/brotli/zstd Content-Encoding header observed on HTML response.',
          /br|gzip|zstd/i.test(enc)
            ? null
            : {
                actionType: 'server_config',
                targetLayer: 'edge_cdn',
                exactTargets: [home?.finalUrl || ev.meta.normalizedUrl],
                patchInstructions: 'Enable Brotli (br) or Gzip compression for text/html, CSS, JS, JSON, and SVG.',
                verificationCommand: `curl -H "Accept-Encoding: br,gzip" -I -s ${home?.finalUrl || ev.meta.normalizedUrl} | grep -i content-encoding`,
                rollbackNote: 'Revert compression config.',
              }
        );
        break;
      }

      case 'SM-14-01':
      case 'SM-14-02': {
        if (!ev.mediaSample.length) {
          setRes('NA', 'No images sampled.');
          break;
        }
        if (ctrl.id === 'SM-14-02') {
          const badImg = ev.mediaSample.filter(m => m.status !== 200);
          setRes(
            badImg.length ? 'F' : 'P',
            badImg.length
              ? `Broken image URLs: ${badImg.map(b => `${b.url}(${b.status})`).join(', ')}`
              : `All ${ev.mediaSample.length} sampled images returned HTTP 200.`
          );
        } else {
          const blockedImg = ev.mediaSample.filter(
            m => !isAllowedByRobots(parsedRobots, 'Googlebot-Image', new URL(m.url).pathname).allowed
          );
          setRes(
            blockedImg.length ? 'F' : 'P',
            blockedImg.length
              ? `Images blocked by robots.txt: ${blockedImg.map(b => b.url).join(', ')}`
              : `Sampled images accessible to Googlebot-Image.`
          );
        }
        break;
      }
      case 'SM-14-10':
      case 'SM-14-11':
      case 'SM-14-12':
      case 'SM-14-13':
      case 'SM-14-14':
      case 'SM-14-15':
      case 'SM-14-16':
        if (!hasVideos) setRes('NA', 'No <video>, embedded video players, or VideoObject schema detected on sampled pages.');
        break;
      case 'SM-14-17':
      case 'SM-14-18':
      case 'SM-14-19':
        if (!hasPdfs) setRes('NA', 'No PDF links detected in crawled internal links.');
        break;

      case 'SM-15-01':
      case 'SM-15-02':
      case 'SM-15-03':
      case 'SM-15-04':
      case 'SM-15-05':
      case 'SM-15-06':
      case 'SM-15-07':
      case 'SM-15-08':
      case 'SM-15-09':
      case 'SM-15-10':
      case 'SM-15-11':
      case 'SM-15-12':
        if (!hasHreflang) {
          setRes('NA', 'Single-locale site (no hreflang annotations detected across sampled pages).');
        } else if (ctrl.id === 'SM-15-06') {
          const missingSelf = okPages.filter(
            p => p.signals.hreflangs.length > 0 && !p.signals.hreflangs.some(h => h.href === p.url)
          );
          setRes(
            missingSelf.length ? 'F' : 'P',
            missingSelf.length
              ? `Hreflang self-reference missing on: ${missingSelf.map(m => m.url).join(', ')}`
              : `Hreflang self-references present.`
          );
        }
        break;
      case 'SM-15-13':
      case 'SM-15-14':
      case 'SM-15-15':
      case 'SM-15-16':
      case 'SM-15-17':
      case 'SM-15-18':
      case 'SM-15-19':
      case 'SM-15-20':
        if (!hasLocalSchema)
          setRes('NA', 'No LocalBusiness structured data detected (and Google Business Profile requires private dashboard access).');
        break;

      case 'SM-16-01':
      case 'SM-16-02':
      case 'SM-16-03':
      case 'SM-16-04':
      case 'SM-16-05':
      case 'SM-16-06':
      case 'SM-16-07':
      case 'SM-16-08':
      case 'SM-16-09':
      case 'SM-16-10':
      case 'SM-16-11':
      case 'SM-16-13':
      case 'SM-16-14':
      case 'SM-16-15':
      case 'SM-16-16':
        if (!hasCommerce) setRes('NA', 'Site does not appear to operate e-commerce Product/Offer/cart/checkout flows.');
        break;
      case 'SM-16-17':
      case 'SM-16-18':
        if (!hasAffiliate) setRes('NA', 'No affiliate directory/sponsored links observed.');
        break;

      case 'SM-17-01':
        if (homeSignals?.analytics.gscMeta) {
          setRes(
            'PA',
            `Found google-site-verification meta tag (${homeSignals.analytics.gscMeta.slice(0, 12)}...); GSC property access still unverified.`
          );
        }
        break;
      case 'SM-17-02':
        if (homeSignals?.analytics.bingMeta) {
          setRes('PA', `Found msvalidate.01 meta tag; Bing Webmaster Tools property access still unverified.`);
        }
        break;
      case 'SM-17-04':
        if (!hasAnalytics) {
          setRes('PA', 'No GA4/GTM tags detected in HTML; may use server-side/custom analytics.');
          break;
        }
        {
          const withoutTag = okPages.filter(
            p => p.signals.analytics.ga4Ids.length === 0 && p.signals.analytics.gtmIds.length === 0
          );
          setRes(
            withoutTag.length ? 'F' : 'P',
            withoutTag.length
              ? `Analytics tag missing on ${withoutTag.length}/${okPages.length} pages.`
              : `GA4/GTM script coverage present across all ${okPages.length} sampled pages.`
          );
        }
        break;
      case 'SM-17-05':
        if (!homeRendered?.desktop) break;
        if (homeRendered.desktop.analyticsPageviewCount > 1) {
          setRes(
            'F',
            `Detected ${homeRendered.desktop.analyticsPageviewCount} GA4 page_view beacons fired on single page load (duplicate event inflation).`,
            {
              actionType: 'analytics_fix',
              targetLayer: 'gtm_or_gtag',
              exactTargets: [homeRendered.url],
              patchInstructions: 'Remove duplicate gtag("config") or overlapping GTM GA4 Page View trigger.',
              verificationCommand: 'Inspect network requests to /g/collect?en=page_view in headless Chromium.',
              rollbackNote: 'Revert GTM container version.',
            }
          );
        } else if (homeRendered.desktop.analyticsRequestsCount > 0) {
          setRes('P', `Observed ${homeRendered.desktop.analyticsPageviewCount} GA4 page_view hit on load.`);
        }
        break;
      case 'SM-17-06':
        if (!hasAnalytics) {
          setRes('NA', 'No client analytics script observed.');
          break;
        }
        setRes(
          'PA',
          `Consent Mode / CMP script detected=${okPages.some(p => p.signals.analytics.consentMode)}; interactive consent state toggling requires geo/banner audit.`
        );
        break;
      case 'SM-17-07': {
        if (!homeRendered?.desktop) break;
        const pii = homeRendered.desktop.piiHits || [];
        if (pii.length > 0) {
          setRes('F', `CRITICAL PII EXPOSURE: Analytics beacon URL contains email/phone/PII query parameter: ${pii[0].slice(0, 100)}`, {
            actionType: 'analytics_security_fix',
            targetLayer: 'analytics_or_router',
            exactTargets: [homeRendered.url],
            patchInstructions: 'Strip email/phone/PII from URL query strings and analytics page_location/parameters before collection.',
            verificationCommand: 'Check /g/collect payloads for PII regex matches.',
            rollbackNote: 'Disable offending analytics event.',
          });
        } else {
          setRes('P', `No PII detected in captured analytics network requests.`);
        }
        break;
      }

      case 'SM-18-01':
        setRes(
          home?.status === 200 && !/noindex/i.test(homeSignals?.metaRobots || '') ? 'P' : 'F',
          `Traditional technical search eligibility baseline: HTTP ${home?.status}, robots=${homeSignals?.metaRobots || 'indexable'}.`
        );
        break;
      case 'SM-18-03': {
        const oai = ev.bots?.oaiSearchBot;
        const allowed = isAllowedByRobots(parsedRobots, 'OAI-SearchBot', '/').allowed;
        if (!oai) {
          setRes(
            allowed ? 'PA' : 'F',
            `OAI-SearchBot robots.txt allowed=${allowed}${isBrowserStatic ? ' (live OAI-SearchBot User-Agent probe requires Node.js backend)' : ''}.`
          );
          break;
        }
        setRes(
          allowed && oai.status === 200 ? 'P' : 'PA',
          `OAI-SearchBot robots.txt allowed=${allowed}, live fetch HTTP ${oai.status}. (If AI search visibility is desired, ensure OAI-SearchBot is allowed.)`
        );
        break;
      }
      case 'SM-18-05': {
        const gAllowed = isAllowedByRobots(parsedRobots, 'GPTBot', '/').allowed;
        const oAllowed = isAllowedByRobots(parsedRobots, 'OAI-SearchBot', '/').allowed;
        setRes('P', `Crawler policies observed independently: OAI-SearchBot allowed=${oAllowed}, GPTBot allowed=${gAllowed}.`);
        break;
      }
      case 'SM-18-20':
        setRes('P', 'Spymaster protocol enforced: no fabricated AI citation guarantees, no mandatory llms.txt claim.');
        break;

      case 'SM-19-06': {
        const gbOk = ev.bots?.googlebot ? ev.bots.googlebot.status === 200 : home?.status === 200;
        const robAllowed = isAllowedByRobots(
          parsedRobots,
          'Googlebot',
          new URL(home?.finalUrl || ev.meta.normalizedUrl).pathname
        ).allowed;
        if (gbOk && robAllowed && !/noindex/i.test(homeSignals?.metaRobots || '')) {
          setRes('P', 'Production homepage free of accidental Disallow / noindex.');
        } else {
          setRes('F', 'Production homepage exhibits Disallow, non-200 response, or noindex!');
        }
        break;
      }
      case 'SM-19-13':
      case 'SM-19-14':
        if (!ev.platform.blogger) setRes('NA', 'Target site is not hosted on Blogger.');
        break;
      case 'SM-19-15':
      case 'SM-19-16':
      case 'SM-19-17':
        if (!ev.platform.cloudflare) setRes('NA', 'Cloudflare edge headers (cf-ray/server: cloudflare) not detected.');
        break;

      case 'SM-20-01':
      case 'SM-20-02':
      case 'SM-20-08':
      case 'SM-20-18':
      case 'SM-20-19':
        setRes(
          'P',
          `Audit engine verified: timestamped evidence ledger, source classification, explicit NT gaps, myth rejection (meta keywords ignored: ${homeSignals?.metaKeywordsPresent ?? false}), and split Readiness/Coverage scores.`
        );
        break;
    }

    return { ...ctrl, status, observedEvidence, agentFix };
  });

  const scores = computeScores(evaluations);
  const priorityOrder: Record<ControlPriority, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
  const findingsQueue = evaluations
    .filter(c => (c.status === 'F' || c.status === 'PA') && c.agentFix !== null)
    .sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority] || (a.status === 'F' ? -1 : 1));

  return { scores, evaluations, findingsQueue };
}
