import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { runBrowserStaticAudit } from './audit/browserAudit.ts';
import { MODULES, SOURCE_REGISTER, expandCatalog } from './audit/catalog.ts';
import type {
  AuditProgressEvent,
  AuditResponsePayload,
  ControlDefinition,
  ModuleDefinition,
  SourceRef,
} from './audit/types.ts';
import { CHECKLIST_PDF_HREF, apiUrl, readStoredApiBase, saveStoredApiBase } from './config.ts';
import { AppDescriptionAndSalesLetter } from './components/AppDescriptionAndSalesLetter.tsx';
import { AuditLauncher } from './components/AuditLauncher.tsx';
import { EvidenceLedger } from './components/EvidenceLedger.tsx';
import { ExecutiveSummary } from './components/ExecutiveSummary.tsx';
import { FaqSection } from './components/FaqSection.tsx';
import { FindingsQueue } from './components/FindingsQueue.tsx';
import { ModuleBreakdown } from './components/ModuleBreakdown.tsx';
import { SourceRegisterModal } from './components/SourceRegisterModal.tsx';
import { TopBar } from './components/TopBar.tsx';

export default function App() {
  const initialControls = useMemo(() => expandCatalog(), []);

  const [modules, setModules] = useState<ModuleDefinition[]>(MODULES);
  const [catalogControls, setCatalogControls] = useState<ControlDefinition[]>(initialControls);
  const [sources, setSources] = useState<Record<string, SourceRef>>(SOURCE_REGISTER);

  const [urlInput, setUrlInput] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [progressLogs, setProgressLogs] = useState<AuditProgressEvent[]>([]);
  const [latestProgress, setLatestProgress] = useState<AuditProgressEvent | null>(null);
  const [result, setResult] = useState<AuditResponsePayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedModule, setSelectedModule] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSourcesOpen, setIsSourcesOpen] = useState(false);

  const [apiBase, setApiBase] = useState<string>(() => readStoredApiBase());
  const [backendAvailable, setBackendAvailable] = useState<boolean | null>(null);
  const [backendCheckError, setBackendCheckError] = useState<string | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);

  const probeBackend = useCallback(async (targetBase: string): Promise<boolean> => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      const res = await fetch(apiUrl('/api/health', targetBase), { signal: controller.signal });
      window.clearTimeout(timer);
      if (!res.ok) {
        setBackendAvailable(false);
        return false;
      }
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) {
        setBackendAvailable(false);
        return false;
      }
      const health = (await res.json()) as { status?: string };
      const isLive = Boolean(health && health.status === 'ok');
      setBackendAvailable(isLive);
      if (isLive) {
        setBackendCheckError(null);
        const catRes = await fetch(apiUrl('/api/catalog', targetBase));
        if (catRes.ok) {
          const data = await catRes.json();
          if (Array.isArray(data.modules)) setModules(data.modules);
          if (Array.isArray(data.controls)) setCatalogControls(data.controls);
          if (data.sources && typeof data.sources === 'object') setSources(data.sources);
        }
      }
      return isLive;
    } catch {
      setBackendAvailable(false);
      return false;
    }
  }, []);

  useEffect(() => {
    const canonicalUrl = window.location.origin + window.location.pathname;
    let canonicalLink = document.querySelector('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute('href', canonicalUrl);

    let ogUrlMeta = document.querySelector('meta[property="og:url"]');
    if (!ogUrlMeta) {
      ogUrlMeta = document.createElement('meta');
      ogUrlMeta.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrlMeta);
    }
    ogUrlMeta.setAttribute('content', canonicalUrl);

    void probeBackend(apiBase);

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [apiBase, probeBackend]);

  const closeActiveStream = () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  };

  const handleConnectBackend = async (nextUrl: string) => {
    const trimmed = nextUrl.trim();
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      setBackendCheckError('Backend URL must start with http:// or https://.');
      return;
    }
    setBackendCheckError(null);
    const saved = saveStoredApiBase(trimmed);
    setApiBase(saved);
    const ok = await probeBackend(saved);
    if (trimmed && !ok) {
      setBackendCheckError('Could not reach /api/health at that URL. Verify CORS and server availability.');
    }
  };

  const runInBrowserMode = async (target: string) => {
    try {
      const payload = await runBrowserStaticAudit(target, ev => {
        setLatestProgress(ev);
        setProgressLogs(prev => [...prev, ev]);
      });
      setResult(payload);
      setSelectedModule('ALL');
      setStatusFilter('ALL');
      setPriorityFilter('ALL');
      setSearchQuery('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Browser audit failed.');
    } finally {
      setIsRunning(false);
    }
  };

  const startAudit = async (target: string) => {
    const trimmed = target.trim();
    if (!trimmed) {
      setErrorMsg('Please enter a public website URL (for example, https://example.com).');
      return;
    }

    closeActiveStream();
    setErrorMsg(null);
    setResult(null);
    setProgressLogs([]);
    setLatestProgress({ phase: 'INIT', pct: 2, message: 'Validating URL and initializing audit probes...' });
    setIsRunning(true);

    let liveBackend = backendAvailable;
    if (liveBackend === null) {
      liveBackend = await probeBackend(apiBase);
    }

    if (!liveBackend) {
      await runInBrowserMode(trimmed);
      return;
    }

    const es = new EventSource(apiUrl(`/api/audit-stream?url=${encodeURIComponent(trimmed)}`, apiBase));
    eventSourceRef.current = es;
    let settled = false;

    es.addEventListener('progress', event => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as AuditProgressEvent;
        setLatestProgress(parsed);
        setProgressLogs(prev => [...prev, parsed]);
      } catch {
        // Ignore malformed progress event
      }
    });

    es.addEventListener('done', event => {
      settled = true;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as AuditResponsePayload;
        setResult({ ...payload, auditMode: payload.auditMode || 'server-full' });
        setSelectedModule('ALL');
        setStatusFilter('ALL');
        setPriorityFilter('ALL');
        setSearchQuery('');
      } catch {
        setErrorMsg('Received invalid audit payload from server.');
      } finally {
        setIsRunning(false);
        closeActiveStream();
      }
    });

    es.addEventListener('err', event => {
      settled = true;
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as { message?: string };
        setErrorMsg(parsed.message || 'Audit failed.');
      } catch {
        setErrorMsg('Audit failed.');
      } finally {
        setIsRunning(false);
        closeActiveStream();
      }
    });

    es.onerror = () => {
      if (settled) return;
      settled = true;
      setErrorMsg('Connection to the audit stream was interrupted before completion.');
      setIsRunning(false);
      closeActiveStream();
    };
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void startAudit(urlInput);
  };

  const handleRunSample = (sampleUrl: string) => {
    setUrlInput(sampleUrl);
    void startAudit(sampleUrl);
  };

  const handleFocusLauncher = () => {
    const overview = document.getElementById('overview');
    overview?.scrollIntoView({ behavior: 'smooth' });
    window.setTimeout(() => {
      document.getElementById('audit-target-url')?.focus();
    }, 250);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar hasResult={Boolean(result)} onOpenSources={() => setIsSourcesOpen(true)} />

      <main className="flex-1">
        <AuditLauncher
          urlInput={urlInput}
          onUrlChange={setUrlInput}
          onSubmit={handleSubmit}
          onRunSample={handleRunSample}
          isRunning={isRunning}
          progressLogs={progressLogs}
          latestProgress={latestProgress}
          errorMsg={errorMsg}
          backendAvailable={backendAvailable}
          apiBase={apiBase}
          backendCheckError={backendCheckError}
          onConnectBackend={handleConnectBackend}
        />

        {result && (
          <>
            <ExecutiveSummary result={result} apiBase={apiBase} />
            <FindingsQueue findings={result.findingsQueue} />
          </>
        )}

        <AppDescriptionAndSalesLetter onFocusLauncher={handleFocusLauncher} />

        <ModuleBreakdown
          modules={modules}
          evaluations={result ? result.evaluations : null}
          selectedModule={selectedModule}
          onSelectModule={setSelectedModule}
        />

        <EvidenceLedger
          controls={result ? result.evaluations : catalogControls}
          modules={modules}
          sources={sources}
          hasAuditResult={Boolean(result)}
          selectedModule={selectedModule}
          onSelectModule={setSelectedModule}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          priorityFilter={priorityFilter}
          onPriorityFilterChange={setPriorityFilter}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
        />

        <FaqSection />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-6 py-4 text-xs text-slate-500">
          <span>The SEO Spymaster — SEO Master 400-Point Audit Checklist (v1.0.0 · LI-SEO-2026.11-RC1)</span>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href={CHECKLIST_PDF_HREF}
              download="SEO_Master_400_Point_Audit_Checklist_v1.0.0.pdf"
              className="font-medium text-sky-700 hover:text-sky-900 hover:underline"
            >
              Download 400-Point Checklist (PDF)
            </a>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>Read-Only Inspection Tool · No Target Modifications Performed</span>
          </div>
        </div>
      </footer>

      <SourceRegisterModal
        isOpen={isSourcesOpen}
        onClose={() => setIsSourcesOpen(false)}
        sources={sources}
      />
    </div>
  );
}
