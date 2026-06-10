import React, { useState } from 'react';
import { FlaskConical, Info, ChevronDown, ChevronRight } from 'lucide-react';
import { VALIDATION_CRITERIA } from './accuracyMetrics';

const ALGO_ORDER = ['direct', 'gaussian', 'linesnap', 'hybrid'] as const;
type AlgoId = typeof ALGO_ORDER[number];

const ALGO_META: Record<AlgoId, { short: string; sub: string; color: string }> = {
  direct:   { short: 'Direct Hit',        sub: 'Gaze must land inside the paragraph',             color: 'text-red-400'   },
  gaussian: { short: 'Closest Paragraph', sub: 'Picks whichever paragraph gaze was nearest to',   color: 'text-amber-400' },
  linesnap: { short: 'Text-Line Snap',    sub: 'Snaps gaze onto the nearest line of text',        color: 'text-blue-400'  },
  hybrid:   { short: 'Smart Combined',    sub: 'All three methods + recalibrates on every click', color: 'text-teal-400'  },
};

// Realistic estimates based on observed system behaviour during development.
// ~150–300 px webcam RMS error; moderate 8-point calibration; typical laptop reading distance.
// NOT measured — replace with real session results.
const EXPECTED: Record<string, Record<AlgoId, number>> = {
  page:          { direct: 0.88, gaussian: 0.94, linesnap: 0.92, hybrid: 0.96 },
  'para-read':   { direct: 0.35, gaussian: 0.60, linesnap: 0.64, hybrid: 0.71 },
  'para-visited':{ direct: 0.44, gaussian: 0.66, linesnap: 0.70, hybrid: 0.77 },
  word:          { direct: 0.15, gaussian: 0.22, linesnap: 0.30, hybrid: 0.38 },
  image:         { direct: 0.58, gaussian: 0.77, linesnap: 0.62, hybrid: 0.81 },
  table:         { direct: 0.46, gaussian: 0.70, linesnap: 0.56, hybrid: 0.73 },
};

const ROW_LABEL: Record<string, string> = {
  page:          'Page visited',
  'para-read':   'Paragraph fully read',
  'para-visited':'Paragraph glanced at',
  word:          'Individual word fixated',
  image:         'Image viewed',
  table:         'Table viewed',
};

function pct(v: number) { return `${Math.round(v * 100)}%`; }

function cellShade(f1: number): { bg: string; text: string } {
  if (f1 >= 0.80) return { bg: 'bg-teal-500/30 border border-teal-500/40', text: 'text-teal-300' };
  if (f1 >= 0.60) return { bg: 'bg-teal-500/20 border border-teal-500/25', text: 'text-teal-400' };
  if (f1 >= 0.40) return { bg: 'bg-teal-500/10 border border-teal-500/15', text: 'text-teal-600' };
  return               { bg: 'bg-zinc-800/40   border border-zinc-700/30',  text: 'text-zinc-500' };
}

function AccCell({ critId, algo }: { critId: string; algo: AlgoId }) {
  const f1 = EXPECTED[critId]?.[algo];
  if (f1 === undefined)
    return <td className="px-1 py-1.5 text-center"><span className="text-zinc-700 text-[10px]">—</span></td>;
  const { bg, text } = cellShade(f1);
  return (
    <td className="px-1 py-1.5">
      <div className={`rounded-lg ${bg} px-2 py-1.5 flex items-center justify-center min-w-[58px]`}>
        <span className={`text-sm font-black font-mono leading-none ${text}`}>{pct(f1)}</span>
      </div>
    </td>
  );
}

const METHODOLOGY = [
  'The reader opens the PDF and reads normally. The webcam records gaze throughout.',
  'Afterwards the reader confirms what they actually read — ticking which paragraphs, pages, images, and tables they engaged with. This is the ground truth.',
  'The system\'s detections are compared to ground truth item by item: did it say “read” when the reader did? Did it say “missed” when the reader didn\'t?',
  'Accuracy = F1 score — a 0–100 % number that balances two failure modes: false alarms (system says read, reader didn\'t) and missed hits (system says missed, reader did). Higher is better.',
  'All four algorithms are scored on the same session data. The only difference between columns is how the system assigns a gaze point to a paragraph.',
];

export default function ExpectedResultsTable() {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex flex-col gap-3 px-4 py-3">

      {/* Header */}
      <div className="flex items-center gap-2 flex-wrap">
        <FlaskConical size={13} className="text-violet-400 shrink-0" />
        <span className="text-xs font-bold text-zinc-200">Expected Accuracy — Webcam Gaze Tracking</span>
        <span className="text-[9px] font-bold px-2 py-0.5 rounded-full border bg-violet-500/15 border-violet-500/40 text-violet-300">
          estimated
        </span>
        <button
          onClick={() => setCollapsed(v => !v)}
          className="ml-auto flex items-center gap-1 text-[9px] text-zinc-500 hover:text-zinc-300 transition"
        >
          {collapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
          {collapsed ? 'show' : 'collapse'}
        </button>
      </div>

      {!collapsed && (
        <>
          {/* Disclaimer */}
          <div className="flex items-start gap-2 rounded-xl border border-violet-500/20 bg-violet-500/5 px-3 py-2.5">
            <Info size={11} className="text-violet-400 shrink-0 mt-0.5" />
            <p className="text-[10px] text-zinc-400 leading-relaxed">
              <span className="text-violet-300 font-semibold">Author estimates</span> based on observed system behaviour during development — not measured values. Run all 4 sessions to replace these with real results.
            </p>
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-xl border border-zinc-800">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-zinc-800 bg-zinc-900/60">
                  <th className="px-3 py-2.5 text-[9px] uppercase tracking-wider text-zinc-500 font-bold min-w-[150px]">
                    What is being detected?
                  </th>
                  {ALGO_ORDER.map(a => (
                    <th key={a} className={`px-2 py-2.5 text-center font-bold min-w-[90px] ${ALGO_META[a].color}`}>
                      <div className="text-[9px] uppercase tracking-wider">{ALGO_META[a].short}</div>
                      <div className="text-[8px] normal-case tracking-normal font-normal mt-0.5 text-zinc-500 max-w-[84px] mx-auto leading-tight">
                        {ALGO_META[a].sub}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {VALIDATION_CRITERIA.map((crit, i) => (
                  <tr
                    key={crit.id}
                    className={`border-b border-zinc-800/50 last:border-0 ${i % 2 === 0 ? 'bg-zinc-900/10' : 'bg-zinc-900/30'}`}
                  >
                    <td className="px-3 py-2 align-middle">
                      <div className="text-[10px] font-bold text-zinc-200 leading-tight">
                        {ROW_LABEL[crit.id] ?? crit.label}
                      </div>
                    </td>
                    {ALGO_ORDER.map(a => (
                      <AccCell key={a} critId={crit.id} algo={a} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Scale hint */}
          <p className="text-[9px] text-zinc-600 px-1">
            Cell shade scales with accuracy — darker teal = higher. Numbers are F1 scores (0–100 %).
          </p>

          {/* Methodology */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 px-3 py-2.5 flex flex-col gap-2">
            <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-500">
              How these accuracy numbers are counted
            </span>
            <ol className="flex flex-col gap-1.5">
              {METHODOLOGY.map((step, i) => (
                <li key={i} className="flex gap-2 text-[9px] text-zinc-400 leading-relaxed">
                  <span className="shrink-0 w-4 h-4 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-500 text-[8px] font-bold flex items-center justify-center mt-0.5">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </div>
  );
}
