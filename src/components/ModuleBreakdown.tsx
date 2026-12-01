import type { ControlStatus, EvaluatedControl, ModuleDefinition } from '../audit/types';

interface ModuleBreakdownProps {
  modules: ModuleDefinition[];
  evaluations: EvaluatedControl[] | null;
  selectedModule: string;
  onSelectModule: (moduleId: string) => void;
}

export function ModuleBreakdown({
  modules,
  evaluations,
  selectedModule,
  onSelectModule,
}: ModuleBreakdownProps) {
  return (
    <section id="modules" className="mx-auto max-w-[1280px] px-6 pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">20-Module Audit Directory</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            20 controls per module (400 total). Select any module row to filter the 400-point ledger below.
          </p>
        </div>
        {selectedModule !== 'ALL' && (
          <button
            type="button"
            onClick={() => onSelectModule('ALL')}
            className="text-xs font-semibold text-sky-700 hover:text-sky-900 hover:underline"
          >
            Clear module filter ({selectedModule})
          </button>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
              <th className="py-2.5 px-4">Module</th>
              <th className="py-2.5 px-3">Baseline</th>
              <th className="py-2.5 px-3">Sources</th>
              {evaluations ? (
                <>
                  <th className="py-2.5 px-3 text-right">PASS</th>
                  <th className="py-2.5 px-3 text-right">PARTIAL</th>
                  <th className="py-2.5 px-3 text-right">FAIL</th>
                  <th className="py-2.5 px-3 text-right">NT</th>
                  <th className="py-2.5 px-4 text-right">N/A</th>
                </>
              ) : (
                <th className="py-2.5 px-4 text-right">Controls</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {modules.map(mod => {
              const isSelected = selectedModule === mod.id;
              const counts: Record<ControlStatus, number> = { P: 0, PA: 0, F: 0, NT: 0, NA: 0 };
              if (evaluations) {
                for (const item of evaluations) {
                  if (item.moduleId === mod.id) counts[item.status]++;
                }
              }

              return (
                <tr
                  key={mod.id}
                  className={`transition-colors ${
                    isSelected ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectModule(isSelected ? 'ALL' : mod.id);
                        document.getElementById('ledger')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="text-left font-medium text-slate-900 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-sky-700"
                    >
                      <span className="font-mono text-slate-500 mr-2 tabular-nums">{mod.id}</span>
                      {mod.name}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-600">{mod.baseline}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-500">{mod.sources.join(', ')}</td>
                  {evaluations ? (
                    <>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                        {counts.P}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 font-semibold">
                        {counts.PA}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                          counts.F > 0 ? 'text-red-700' : 'text-slate-400'
                        }`}
                      >
                        {counts.F}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">{counts.NT}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">{counts.NA}</td>
                    </>
                  ) : (
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {mod.controls.length}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
