import { useMemo, useState } from 'react';
import { FAQ_ITEMS, type FaqEntry } from '../data/seoContent.ts';

type FaqFilter = 'ALL' | FaqEntry['category'];

const FAQ_CATEGORIES: ReadonlyArray<{ value: FaqFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'Audit Scope', label: 'Audit Scope' },
  { value: 'Scoring & P0 Gates', label: 'Scoring & P0 Gates' },
  { value: 'AI Search & GEO', label: 'AI Search & GEO' },
  { value: 'Reports & PDF', label: 'Reports & PDF' },
];

export function FaqSection() {
  const [category, setCategory] = useState<FaqFilter>('ALL');

  const visibleItems = useMemo(() => {
    if (category === 'ALL') return FAQ_ITEMS;
    return FAQ_ITEMS.filter(item => item.category === category);
  }, [category]);

  return (
    <section id="faq" className="mx-auto max-w-[1280px] px-4 sm:px-6 pb-12 pt-4">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-5">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900">
            Frequently Asked Questions ({visibleItems.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Answers on technical SEO audit methodology, AI search (AEO/GEO), P0 gates, read-only safety, and the downloadable 400-point checklist PDF.
          </p>
        </div>

        <div
          className="flex flex-wrap sm:flex-nowrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 self-start lg:self-auto shrink-0 max-w-full"
          role="group"
          aria-label="Filter FAQ by topic"
        >
          {FAQ_CATEGORIES.map(tab => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setCategory(tab.value)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                category === tab.value
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {visibleItems.map((item, idx) => (
          <article
            key={item.id}
            className="rounded-xl border border-slate-200 bg-white p-5"
          >
            <div className="text-xs font-medium text-sky-700 mb-1.5">
              <span className="font-mono tabular-nums mr-1.5">
                {String(idx + 1).padStart(2, '0')}.
              </span>
              {item.category}
            </div>
            <h3 className="text-sm font-bold text-slate-900 leading-snug">
              {item.question}
            </h3>
            <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
              {item.answer}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}
