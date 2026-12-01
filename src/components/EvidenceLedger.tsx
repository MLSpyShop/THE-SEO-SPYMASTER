import { useMemo } from 'react';
import { Search } from 'lucide-react';
import type {
  ControlDefinition,
  ControlPriority,
  ControlStatus,
  EvaluatedControl,
  ModuleDefinition,
  SourceRef,
} from '../audit/types';

interface EvidenceLedgerProps {
  controls: Array<ControlDefinition | EvaluatedControl>;
  modules: ModuleDefinition[];
  sources: Record<string, SourceRef>;
  hasAuditResult: boolean;
  selectedModule: string;
  onSelectModule: (m: string) => void;
  statusFilter: string;
  onStatusFilterChange: (s: string) => void;
  priorityFilter: string;
  onPriorityFilterChange: (p: string) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
}

const STATUS_LABELS: Record<ControlStatus, { label: string; cls: string }> = {
  P: { label: 'PASS', cls: 'text-emerald-700 font-bold' },
  PA: { label: 'PARTIAL', cls: 'text-amber-700 font-bold' },
  F: { label: 'FAIL', cls: 'text-red-700 font-bold' },
  NT: { label: 'NOT TESTED', cls: 'text-slate-600 font-semibold' },
  NA: { label: 'N/A', cls: 'text-slate-400 font-semibold' },
};

export function EvidenceLedger({
  controls,
  modules,
  sources,
  hasAuditResult,
  selectedModule,
  onSelectModule,
  statusFilter,
  onStatusFilterChange,
  priorityFilter,
  onPriorityFilterChange,
  searchQuery,
  onSearchQueryChange,
}: EvidenceLedgerProps) {
  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return controls.filter(c => {
      if (selectedModule !== 'ALL' && c.moduleId !== selectedModule) return false;
      if (priorityFilter !== 'ALL' && c.priority !== priorityFilter) return false;
      if (hasAuditResult && statusFilter !== 'ALL') {
        const st = (c as EvaluatedControl).status;
        if (st !== statusFilter) return false;
      }
      if (q) {
        const evText = 'observedEvidence' in c ? c.observedEvidence.toLowerCase() : '';
        const match =
          c.id.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          c.target.toLowerCase().includes(q) ||
          c.moduleName.toLowerCase().includes(q) ||
          evText.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [controls, selectedModule, priorityFilter, statusFilter, searchQuery, hasAuditResult]);

  const statusTabs: Array<{ value: string; label: string }> = [
    { value: 'ALL', label: 'All' },
    { value: 'F', label: 'Fail' },
    { value: 'PA', label: 'Partial' },
    { value: 'P', label: 'Pass' },
    { value: 'NT', label: 'Not Tested' },
    { value: 'NA', label: 'N/A' },
  ];

  const priorities: Array<'ALL' | ControlPriority> = ['ALL', 'P0', 'P1', 'P2', 'P3'];

  return (
    <section id="ledger" className="mx-auto max-w-[1280px] px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            400-Point Evidence Ledger ({filtered.length} of {controls.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {hasAuditResult
              ? 'Every PASS, PARTIAL, and FAIL includes timestamped observed evidence; unavailable checks remain NOT TESTED.'
              : 'Full SEO Master v1.0.0 control catalog (SM-01-01 to SM-20-20). Run an audit above to populate live evidence.'}
          </p>
        </div>
      </div>

      <div className="mb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {hasAuditResult && (
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Filter by status">
              {statusTabs.map(tab => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => onStatusFilterChange(tab.value)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab.value
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          <label className="sr-only" htmlFor="ledger-module-select">
            Filter by module
          </label>
          <select
            id="ledger-module-select"
            value={selectedModule}
            onChange={e => onSelectModule(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-sky-600 focus:outline-none"
          >
            <option value="ALL">All 20 Modules</option>
            {modules.map(m => (
              <option key={m.id} value={m.id}>
                {m.id}. {m.name}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="ledger-priority-select">
            Filter by priority
          </label>
          <select
            id="ledger-priority-select"
            value={priorityFilter}
            onChange={e => onPriorityFilterChange(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-sky-600 focus:outline-none"
          >
            {priorities.map(p => (
              <option key={p} value={p}>
                {p === 'ALL' ? 'All Priorities' : `Priority ${p}`}
              </option>
            ))}
          </select>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={e => onSearchQueryChange(e.target.value)}
            placeholder="Filter ID, control, or evidence..."
            aria-label="Filter controls by keyword"
            className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-900 text-white font-semibold">
              <th className="py-2.5 px-3 w-28">Control ID</th>
              <th className="py-2.5 px-3 w-24">Grade / Prio</th>
              <th className="py-2.5 px-3">Control &amp; Acceptance Target</th>
              <th className="py-2.5 px-3 w-28">Status</th>
              <th className="py-2.5 px-3">
                {hasAuditResult ? 'Timestamped Observed Evidence' : 'Source References'}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                  No controls match the active filters.
                </td>
              </tr>
            ) : (
              filtered.map(c => {
                const evaluated = 'status' in c ? c : null;
                const statusInfo = evaluated ? STATUS_LABELS[evaluated.status] : null;
                return (
                  <tr key={c.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-2.5 px-3 font-mono font-semibold text-sky-800 whitespace-nowrap tabular-nums">
                      {c.id}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                      {c.grade} · {c.priority}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      <div className="text-slate-500 mt-0.5">{c.target}</div>
                      {hasAuditResult && (
                        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-slate-400 font-mono">
                          {c.sources.map(sid => {
                            const ref = sources[sid];
                            return ref ? (
                              <a
                                key={sid}
                                href={ref.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={ref.title}
                                className="hover:text-sky-700 hover:underline"
                              >
                                {sid}
                              </a>
                            ) : (
                              <span key={sid}>{sid}</span>
                            );
                          })}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {statusInfo ? (
                        <span className={statusInfo.cls}>{statusInfo.label}</span>
                      ) : (
                        <span className="text-slate-400">PENDING</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-md break-words">
                      {evaluated ? (
                        evaluated.observedEvidence
                      ) : (
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {c.sources.map(sid => {
                            const ref = sources[sid];
                            return ref ? (
                              <a
                                key={sid}
                                href={ref.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sky-700 hover:underline"
                              >
                                {sid}: {ref.title}
                              </a>
                            ) : (
                              <span key={sid}>{sid}</span>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
