import type { EvaluatedControl } from '../audit/types';

interface FindingsQueueProps {
  findings: EvaluatedControl[];
}

export function FindingsQueue({ findings }: FindingsQueueProps) {
  return (
    <section id="findings" className="mx-auto max-w-[1280px] px-6 pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Prioritized Findings &amp; Remediation Advisories ({findings.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Ordered strictly P0 → P1 → P2 → P3. Diagnostic output only — no automated changes are applied to the target site.
          </p>
        </div>
      </div>

      {findings.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No FAIL or PARTIAL findings with automated remediation specifications were triggered in the sampled scope. Inspect the 400-Point Ledger below for full evidence details and NOT TESTED coverage gaps.
        </div>
      ) : (
        <div className="space-y-3">
          {findings.map((item, idx) => {
            const fix = item.agentFix;
            if (!fix) return null;
            const isCritical = item.priority === 'P0' || item.status === 'F';

            return (
              <article
                key={item.id}
                className={`rounded-xl border p-5 ${
                  isCritical ? 'border-red-200 bg-red-50/30' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-200/80">
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                      #{idx + 1}
                    </span>
                    <span
                      className={`font-mono text-xs font-bold ${
                        item.priority === 'P0'
                          ? 'text-red-700'
                          : item.priority === 'P1'
                          ? 'text-amber-700'
                          : 'text-sky-700'
                      }`}
                    >
                      {item.priority}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span
                      className={`font-mono text-xs font-bold ${
                        item.status === 'F' ? 'text-red-700' : 'text-amber-700'
                      }`}
                    >
                      {item.status === 'F' ? 'FAIL' : 'PARTIAL'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <h3 className="text-sm font-bold text-slate-900">
                      <span className="font-mono text-sky-800 mr-1.5">{item.id}</span>
                      {item.name}
                    </h3>
                  </div>

                  <span className="font-mono text-xs text-slate-500">
                    Layer: {fix.targetLayer}
                  </span>
                </div>

                <dl className="mt-3 grid gap-2.5 text-xs">
                  <div>
                    <dt className="font-semibold text-slate-700">Observed Evidence</dt>
                    <dd className="mt-0.5 text-slate-600 break-words">{item.observedEvidence}</dd>
                  </div>

                  {fix.exactTargets.length > 0 && (
                    <div>
                      <dt className="font-semibold text-slate-700">Affected Targets</dt>
                      <dd className="mt-0.5 font-mono text-slate-700 break-all">
                        {fix.exactTargets.slice(0, 6).join(', ')}
                        {fix.exactTargets.length > 6 ? ` (+${fix.exactTargets.length - 6} more)` : ''}
                      </dd>
                    </div>
                  )}

                  <div>
                    <dt className="font-semibold text-slate-700">Recommended Specification</dt>
                    <dd className="mt-0.5 text-slate-800">{fix.patchInstructions}</dd>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <dt className="font-semibold text-slate-700">Verification Check</dt>
                      <dd className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-800 break-all">
                        {fix.verificationCommand}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-slate-700">Rollback Consideration</dt>
                      <dd className="mt-1 text-slate-600">{fix.rollbackNote}</dd>
                    </div>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
