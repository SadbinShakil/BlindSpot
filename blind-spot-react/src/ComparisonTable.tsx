// ComparisonTable — shows all 4 detection algorithms × all 6 metric levels in one view.
// Each cell shows F1 score, color-coded against the validation threshold.
// Accumulates reports across sessions (one per algorithm), so the user runs the PDF
// 4 times (once per algorithm) and gets a complete comparison.

import React, { useState } from 'react';
import { BarChart2, Download, CheckCircle2, XCircle, Clock, Info } from 'lucide-react';
import type { AccuracyReport, AccuracyRow } from './accuracyMetrics';
import { VALIDATION_CRITERIA } from './accuracyMetrics';
import type { ValidationCriterion } from './accuracyMetrics';

const ALGO_ORDER = ['direct', 'gaussian', 'linesnap', 'hybrid'] as const;
type AlgoId = typeof ALGO_ORDER[number];

const ALGO_META: Record<AlgoId, { short: string; long: string; color: string; border: string }> = {
  direct:   { short: 'Exact',   long: 'Exact Gaze',   color: 'text-red-400',   border: 'border-red-500/40' },
  gaussian: { short: 'Nearest', long: 'Nearest Para',  color: 'text-amber-400', border: 'border-amber-500/40' },
  linesnap: { short: 'Line',    long: 'Line Snap',    color: 'text-blue-400',  border: 'border-blue-500/40' },
  hybrid:   { short: 'Full',    long: 'Full System',  color: 'text-green-400', border: 'border-green-500/40' },
};

function getRow(report: AccuracyReport, key: string): AccuracyRow | undefined {
  if (key === 'page')         return report.rows.find(r => r.level === 'page');
  if (key === 'para-read')    return report.rows.find(r => r.level === 'paragraph' && r.label.includes('40%'));
  if (key === 'para-visited') return report.rows.find(r => r.level === 'paragraph' && r.label.includes('10%'));
  if (key === 'word')         return report.rows.find(r => r.level === 'word');
  if (key === 'image')        return report.rows.find(r => r.level === 'image');
  if (key === 'table')        return report.rows.find(r => r.level === 'table');
}

function f1Class(f1: number, thr: number): string {
  if (f1 >= thr)           return 'text-green-400';
  if (f1 >= thr * 0.7)    return 'text-amber-400';
  return 'text-red-400';
}
function cellBg(f1: number, thr: number): string {
  if (f1 >= thr)           return 'bg-green-500/10 border-green-500/25';
  if (f1 >= thr * 0.7)    return 'bg-amber-500/10 border-amber-500/25';
  return 'bg-red-500/8 border-red-500/20';
}
function pct(v: number) { return `${(v * 100).toFixed(1)}%`; }

// ── Individual metric cell ────────────────────────────────────────────────────
function MetricCell({ row, crit }: { row: AccuracyRow | undefined; crit: ValidationCriterion }) {
  const [open, setOpen] = useState(false);

  if (!row || row.total === 0) {
    return (
      <td className="px-1 py-1.5 text-center align-middle">
        <div className="inline-flex flex-col items-center gap-0.5 px-2 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/40 w-full">
          <span className="text-[11px] text-zinc-700 font-mono">—</span>
          <span className="text-[8px] text-zinc-700">not run</span>
        </div>
      </td>
    );
  }

  const passes = row.f1 >= crit.f1Threshold;

  return (
    <td className="px-1 py-1.5 align-top">
      <button
        onClick={() => setOpen(v => !v)}
        className={`w-full rounded-lg border ${cellBg(row.f1, crit.f1Threshold)} px-2 py-1.5 flex flex-col items-center gap-0.5 transition-opacity hover:opacity-80`}
      >
        <span className={`text-sm font-black font-mono leading-none ${f1Class(row.f1, crit.f1Threshold)}`}>
          {pct(row.f1)}
        </span>
        <span className={`flex items-center gap-0.5 text-[8px] font-bold ${f1Class(row.f1, crit.f1Threshold)}`}>
          {passes
            ? <CheckCircle2 size={7} />
            : <XCircle size={7} />}
          {passes ? 'PASS' : 'FAIL'}
        </span>
      </button>

      {open && (
        <div className="mt-1 rounded-lg bg-zinc-900 border border-zinc-700/50 p-2 text-[9px] font-mono text-zinc-400 flex flex-col gap-0.5">
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Prec</span><span>{pct(row.precision)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Rec</span><span>{pct(row.recall)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">Acc</span><span>{pct(row.accuracy)}</span>
          </div>
          <div className="border-t border-zinc-800 pt-0.5 mt-0.5 grid grid-cols-4 gap-0.5 text-center">
            <span className="text-green-600">TP<br />{row.tp}</span>
            <span className="text-red-600">FP<br />{row.fp}</span>
            <span className="text-orange-500">FN<br />{row.fn}</span>
            <span className="text-zinc-600">TN<br />{row.tn}</span>
          </div>
          <div className="text-zinc-700 text-center">{row.total} items</div>
        </div>
      )}
    </td>
  );
}

// ── Best-in-row verdict ───────────────────────────────────────────────────────
function BestVerdict({ byAlgo, crit }: { byAlgo: Map<AlgoId, AccuracyReport>; crit: ValidationCriterion }) {
  const pairs = ALGO_ORDER
    .map(a => ({ a, row: byAlgo.has(a) ? getRow(byAlgo.get(a)!, crit.id) : undefined }))
    .filter((p): p is { a: AlgoId; row: AccuracyRow } => !!(p.row && p.row.total > 0));
  if (pairs.length === 0) return <span className="text-[9px] text-zinc-700">—</span>;
  const best = pairs.reduce((m, p) => p.row.f1 > m.row.f1 ? p : m);
  const passes = best.row.f1 >= crit.f1Threshold;
  return (
    <div className="flex flex-col gap-0.5">
      <span className={`text-[9px] font-bold ${passes ? 'text-green-400' : 'text-red-400'}`}>
        {passes ? '✓ PASS' : '✗ FAIL'}
      </span>
      <span className="text-[8px] text-zinc-500">
        best: {ALGO_META[best.a].short} ({pct(best.row.f1)})
      </span>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
interface Props {
  reports: AccuracyReport[];
}

export default function ComparisonTable({ reports }: Props) {
  const [showInfo, setShowInfo] = useState<string | null>(null);

  // Latest report per algorithm
  const byAlgo = new Map<AlgoId, AccuracyReport>();
  for (const r of reports) {
    const a = r.condition as AlgoId;
    if (!ALGO_ORDER.includes(a)) continue;
    const existing = byAlgo.get(a);
    if (!existing || r.generatedAt > existing.generatedAt) byAlgo.set(a, r);
  }

  const algosDone = ALGO_ORDER.filter(a => byAlgo.has(a));
  const algosLeft = ALGO_ORDER.filter(a => !byAlgo.has(a));

  function exportCSV() {
    const algoHeader = ALGO_ORDER.flatMap(a => [`${ALGO_META[a].long} F1`, `${ALGO_META[a].long} Recall`, `${ALGO_META[a].long} Precision`, `${ALGO_META[a].long} Accuracy`]);
    const header = ['Metric Level', 'F1 Threshold', 'Recall Min', ...algoHeader, 'Best F1', 'Best Algorithm', 'Status'].join(',');

    const rows = VALIDATION_CRITERIA.map(crit => {
      const algoCols = ALGO_ORDER.flatMap(a => {
        const rep = byAlgo.get(a);
        if (!rep) return ['', '', '', ''];
        const row = getRow(rep, crit.id);
        if (!row || row.total === 0) return ['', '', '', ''];
        return [
          (row.f1 * 100).toFixed(1),
          (row.recall * 100).toFixed(1),
          (row.precision * 100).toFixed(1),
          (row.accuracy * 100).toFixed(1),
        ];
      });
      const pairs = ALGO_ORDER
        .map(a => ({ a, row: byAlgo.has(a) ? getRow(byAlgo.get(a)!, crit.id) : undefined }))
        .filter((p): p is { a: AlgoId; row: AccuracyRow } => !!(p.row && p.row.total > 0));
      const best = pairs.length > 0 ? pairs.reduce((m, p) => p.row.f1 > m.row.f1 ? p : m) : null;
      const bestF1 = best ? (best.row.f1 * 100).toFixed(1) : '';
      const bestAlgo = best ? ALGO_META[best.a].long : '';
      const status = best ? (best.row.f1 >= crit.f1Threshold ? 'PASS' : 'FAIL') : 'PENDING';
      return [
        `"${crit.label}"`,
        (crit.f1Threshold * 100).toFixed(0) + '%',
        (crit.recallMin * 100).toFixed(0) + '%',
        ...algoCols,
        bestF1,
        bestAlgo,
        status,
      ].join(',');
    });

    const meta = [
      '# Blind Spot — Gaze Accuracy Comparison Table',
      `# Generated: ${new Date().toISOString()}`,
      `# Algorithms tested: ${algosDone.map(a => ALGO_META[a].long).join(', ')}`,
      `# Algorithms pending: ${algosLeft.map(a => ALGO_META[a].long).join(', ') || 'none'}`,
      '# PASS = best algorithm meets the F1 threshold for that metric level',
      '',
    ].join('\n');

    const csv = meta + header + '\n' + rows.join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gaze-accuracy-comparison-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-3">

      {/* Header */}
      <div className="flex items-center gap-2 flex-wrap">
        <BarChart2 size={13} className="text-blue-400 shrink-0" />
        <span className="text-xs font-bold text-zinc-200">Accuracy Comparison — All Algorithms</span>
        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${
          algosDone.length === 4 ? 'bg-green-500/15 border-green-500/40 text-green-300'
          : algosDone.length > 0  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
          : 'bg-zinc-800 border-zinc-700 text-zinc-500'
        }`}>
          {algosDone.length}/4 algorithms run
        </span>
        <button
          onClick={exportCSV}
          disabled={algosDone.length === 0}
          className="ml-auto flex items-center gap-1.5 text-[10px] px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-400 transition disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Download size={10} /> Export CSV
        </button>
      </div>

      {/* Pending algorithms notice */}
      {algosLeft.length > 0 && (
        <div className="rounded-xl border border-zinc-700/50 bg-zinc-900/40 px-3 py-2.5 flex items-start gap-2">
          <Clock size={12} className="text-zinc-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-[10px] text-zinc-400 font-medium">
              Run {algosLeft.length} more session{algosLeft.length > 1 ? 's' : ''} to complete all columns:
            </p>
            <div className="flex flex-wrap gap-1 mt-1.5">
              {algosLeft.map(a => (
                <span key={a} className={`text-[9px] font-bold px-2 py-0.5 rounded border ${ALGO_META[a].border} ${ALGO_META[a].color}`}>
                  {ALGO_META[a].long}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main table */}
      <div className="overflow-x-auto rounded-xl border border-zinc-800">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-zinc-800 bg-zinc-900/60">
              <th className="px-3 py-2.5 text-[9px] uppercase tracking-wider text-zinc-500 font-bold min-w-[140px]">
                Metric Level
              </th>
              <th className="px-3 py-2.5 text-[9px] uppercase tracking-wider text-zinc-500 font-bold min-w-[110px]">
                Validation Criteria
              </th>
              {ALGO_ORDER.map(a => (
                <th key={a} className={`px-2 py-2.5 text-center text-[9px] uppercase tracking-wider font-bold min-w-[80px] ${byAlgo.has(a) ? ALGO_META[a].color : 'text-zinc-700'}`}>
                  <div>{ALGO_META[a].short}</div>
                  <div className={`text-[8px] normal-case tracking-normal font-normal mt-0.5 ${byAlgo.has(a) ? 'text-zinc-500' : 'text-zinc-700'}`}>
                    {ALGO_META[a].long}
                  </div>
                </th>
              ))}
              <th className="px-3 py-2.5 text-[9px] uppercase tracking-wider text-zinc-500 font-bold min-w-[80px]">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {VALIDATION_CRITERIA.map((crit, i) => (
              <tr
                key={crit.id}
                className={`border-b border-zinc-800/50 last:border-0 ${i % 2 === 0 ? 'bg-zinc-900/10' : 'bg-zinc-900/30'}`}
              >
                {/* Metric label + rationale toggle */}
                <td className="px-3 py-2 align-top">
                  <div className="text-[10px] font-bold text-zinc-200 leading-tight">{crit.label}</div>
                  <button
                    onClick={() => setShowInfo(showInfo === crit.id ? null : crit.id)}
                    className="flex items-center gap-0.5 mt-0.5 text-[9px] text-zinc-600 hover:text-zinc-400 transition"
                  >
                    <Info size={8} />
                    <span>{showInfo === crit.id ? 'hide' : 'rationale'}</span>
                  </button>
                  {showInfo === crit.id && (
                    <div className="mt-1.5 text-[9px] text-zinc-400 leading-relaxed max-w-[180px]">
                      {crit.rationale}
                      {crit.reference && (
                        <div className="mt-0.5 text-zinc-600 italic">{crit.reference}</div>
                      )}
                      <div className="mt-1 text-zinc-500 border-t border-zinc-800 pt-1">
                        {crit.applicationNote}
                      </div>
                    </div>
                  )}
                </td>

                {/* Threshold column */}
                <td className="px-3 py-2 align-top">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] font-bold text-zinc-200">F1 ≥ {pct(crit.f1Threshold)}</span>
                    <span className="text-[9px] text-zinc-500">Recall ≥ {pct(crit.recallMin)}</span>
                  </div>
                </td>

                {/* Algorithm cells */}
                {ALGO_ORDER.map(a => (
                  <MetricCell
                    key={a}
                    row={byAlgo.has(a) ? getRow(byAlgo.get(a)!, crit.id) : undefined}
                    crit={crit}
                  />
                ))}

                {/* Overall status */}
                <td className="px-3 py-2 align-top">
                  <BestVerdict byAlgo={byAlgo} crit={crit} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-4 flex-wrap px-1">
        <span className="text-[9px] text-zinc-600 font-medium">Legend:</span>
        <span className="flex items-center gap-1 text-[9px] text-green-400">
          <span className="w-2 h-2 rounded-sm bg-green-500/25 border border-green-500/40 shrink-0" /> F1 ≥ threshold (PASS)
        </span>
        <span className="flex items-center gap-1 text-[9px] text-amber-400">
          <span className="w-2 h-2 rounded-sm bg-amber-500/25 border border-amber-500/40 shrink-0" /> F1 ≥ 70% of threshold
        </span>
        <span className="flex items-center gap-1 text-[9px] text-red-400">
          <span className="w-2 h-2 rounded-sm bg-red-500/15 border border-red-500/25 shrink-0" /> Below threshold (FAIL)
        </span>
        <span className="flex items-center gap-1 text-[9px] text-zinc-600">
          <span className="w-2 h-2 rounded-sm bg-zinc-800 border border-zinc-700 shrink-0" /> Not yet tested
        </span>
      </div>

      <p className="text-[9px] text-zinc-700 text-center">
        Click any cell to expand Precision / Recall / TP / FP / FN / TN details.
        Status = whether the best-performing algorithm meets the validation threshold.
      </p>
    </div>
  );
}
