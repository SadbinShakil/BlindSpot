// Accuracy tables component — renders multi-granularity gaze detection metrics.
// One table per content level (page, paragraph, word, image, table).
// Designed to answer: "In what context is webcam gaze tracking useful?"

import React, { useState } from 'react';
import { BarChart2, Download, ChevronDown, ChevronRight, Info, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import type { AccuracyReport, AccuracyRow, ContentLevel } from './accuracyMetrics';
import { exportAccuracyCSV, exportAccuracyJSON } from './accuracyMetrics';

interface Props {
  report: AccuracyReport;
}

const LEVEL_CONFIG: Record<ContentLevel, { label: string; color: string; bg: string; border: string }> = {
  page:      { label: 'Page',      color: 'text-blue-400',   bg: 'bg-blue-500/10',   border: 'border-blue-500/30' },
  paragraph: { label: 'Paragraph', color: 'text-indigo-400', bg: 'bg-indigo-500/10', border: 'border-indigo-500/30' },
  word:      { label: 'Word',      color: 'text-amber-400',  bg: 'bg-amber-500/10',  border: 'border-amber-500/30' },
  image:     { label: 'Image',     color: 'text-violet-400', bg: 'bg-violet-500/10', border: 'border-violet-500/30' },
  table:     { label: 'Table',     color: 'text-cyan-400',   bg: 'bg-cyan-500/10',   border: 'border-cyan-500/30' },
};

function f1Color(f1: number): string {
  if (f1 >= 0.75) return 'text-green-400';
  if (f1 >= 0.5)  return 'text-amber-400';
  return 'text-red-400';
}

function f1Bar(f1: number): string {
  if (f1 >= 0.75) return 'bg-green-500';
  if (f1 >= 0.5)  return 'bg-amber-500';
  return 'bg-red-500';
}

function pct(v: number) { return `${(v * 100).toFixed(1)}%`; }

function Pct({ v, highlight = false }: { v: number; highlight?: boolean }) {
  const color = highlight ? f1Color(v) : (v >= 0.75 ? 'text-green-400' : v >= 0.5 ? 'text-amber-400' : 'text-red-400');
  return <span className={`font-mono font-bold ${color}`}>{pct(v)}</span>;
}

function interpretation(row: AccuracyRow): string {
  if (row.total === 0) return 'No data available.';
  const useful = row.f1 >= 0.75;
  const ok = row.f1 >= 0.5;

  if (row.level === 'page') {
    if (useful) return `Excellent page-level detection — system reliably identifies visited pages.`;
    if (ok)     return `Acceptable page-level detection. Some pages missed or falsely flagged.`;
    return `Poor page-level detection. Gaze positioning too inaccurate at this scale.`;
  }
  if (row.level === 'paragraph') {
    if (row.label.includes('40%')) {
      if (useful) return `Strong read/unread discrimination at paragraph level. Suitable for blind-spot detection.`;
      if (ok)     return `Moderate paragraph detection. Consider using "skimmed" threshold instead.`;
      return `Paragraph-level read detection is unreliable — high missed reads or false alarms.`;
    } else {
      if (useful) return `Good engagement detection — system reliably identifies paragraphs you looked at.`;
      if (ok)     return `Moderate engagement detection. Some visited paragraphs not detected.`;
      return `Engagement detection unreliable. WebGazer noise may be too high for this session.`;
    }
  }
  if (row.level === 'word') {
    if (useful) return `High word-level resolution — most words in read paragraphs received a fixation.`;
    if (ok)     return `Moderate word coverage. Not all words in read paragraphs were fixated — normal for webcam trackers.`;
    return `Low word coverage — webcam gaze too noisy for reliable word-level detection.`;
  }
  if (row.level === 'image') {
    if (row.total === 0) return 'No image regions detected.';
    if (useful) return `Reliable figure/image viewing detection.`;
    if (ok)     return `Moderate image detection accuracy.`;
    return `Image detection unreliable — figure regions may be mis-sized or gaze noise too high.`;
  }
  if (row.level === 'table') {
    if (row.total === 0) return 'No table regions detected.';
    if (useful) return `Reliable table viewing detection.`;
    return `Table detection accuracy is limited.`;
  }
  return '';
}

function PercentBar({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-1.5 w-full">
      <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${f1Bar(value)}`} style={{ width: `${Math.min(value * 100, 100)}%` }} />
      </div>
      <span className={`text-[10px] font-bold font-mono w-11 text-right ${f1Color(value)}`}>{pct(value)}</span>
    </div>
  );
}

function ConfusionMatrix({ row }: { row: AccuracyRow }) {
  if (row.total === 0) return null;
  const cells = [
    { label: 'TP', value: row.tp, desc: 'Gaze: read • You: read', color: 'text-green-400', bg: 'bg-green-500/10 border-green-500/30' },
    { label: 'FP', value: row.fp, desc: 'Gaze: read • You: NOT read', color: 'text-red-400', bg: 'bg-red-500/10 border-red-500/30' },
    { label: 'FN', value: row.fn, desc: 'Gaze: NOT read • You: read', color: 'text-orange-400', bg: 'bg-orange-500/10 border-orange-500/30' },
    { label: 'TN', value: row.tn, desc: 'Gaze: NOT read • You: NOT read', color: 'text-zinc-400', bg: 'bg-zinc-700/30 border-zinc-700/50' },
  ];
  return (
    <div className="grid grid-cols-4 gap-1.5 mt-2">
      {cells.map(c => (
        <div key={c.label} className={`rounded-lg border ${c.bg} p-2 flex flex-col items-center`}>
          <div className={`text-lg font-black leading-none ${c.color}`}>{c.value}</div>
          <div className={`text-[9px] font-bold ${c.color} mt-0.5`}>{c.label}</div>
          <div className="text-[8px] text-zinc-600 text-center leading-tight mt-0.5">{c.desc}</div>
        </div>
      ))}
    </div>
  );
}

function AccuracyRowCard({ row, highlight = false }: { row: AccuracyRow; highlight?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const cfg = LEVEL_CONFIG[row.level];

  if (row.total === 0) {
    return (
      <div className={`rounded-xl border ${cfg.border} ${cfg.bg} p-3`}>
        <div className="flex items-center gap-2">
          <span className={`text-[10px] font-bold uppercase tracking-wider ${cfg.color}`}>{cfg.label}</span>
          <span className="text-[11px] text-zinc-500 font-medium">{row.label}</span>
          <span className="ml-auto text-[10px] text-zinc-600">No data</span>
        </div>
        <p className="text-[10px] text-zinc-600 mt-1">{row.description}</p>
      </div>
    );
  }

  return (
    <div className={`rounded-xl border ${cfg.border} ${cfg.bg} overflow-hidden ${highlight ? 'ring-1 ring-inset ring-current ' + cfg.color : ''}`}>
      <button className="w-full text-left p-3 flex flex-col gap-2" onClick={() => setExpanded(v => !v)}>
        {/* Top row */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-[10px] font-bold uppercase tracking-wider ${cfg.color}`}>{cfg.label}</span>
          <span className="text-[11px] text-zinc-200 font-medium">{row.label}</span>
          <span className="ml-auto text-[9px] text-zinc-600">{row.total} items</span>
          <span className="text-zinc-600">{expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}</span>
        </div>

        {/* Metrics row */}
        <div className="grid grid-cols-3 gap-2">
          <div>
            <div className="text-[8px] text-zinc-500 uppercase tracking-wider mb-1">Precision</div>
            <PercentBar value={row.precision} />
          </div>
          <div>
            <div className="text-[8px] text-zinc-500 uppercase tracking-wider mb-1">Recall</div>
            <PercentBar value={row.recall} />
          </div>
          <div>
            <div className="text-[8px] text-zinc-500 uppercase tracking-wider mb-1">F1 Score</div>
            <PercentBar value={row.f1} />
          </div>
        </div>

        {/* Accuracy + F1 summary */}
        <div className="flex items-center gap-3">
          <span className="text-[10px] text-zinc-500">Accuracy: <Pct v={row.accuracy} /></span>
          <span className="text-[10px] text-zinc-500">
            Gaze detected: {row.gazePositive}/{row.total} · GT confirmed: {row.gtPositive}/{row.total}
          </span>
        </div>
      </button>

      {/* Expanded: confusion matrix + interpretation */}
      {expanded && (
        <div className="px-3 pb-3 border-t border-zinc-800/50">
          <ConfusionMatrix row={row} />

          <div className="mt-2.5 flex items-start gap-1.5 text-[11px] text-zinc-300 leading-relaxed">
            <Info size={10} className="shrink-0 mt-0.5 text-zinc-500" />
            <span>{interpretation(row)}</span>
          </div>

          <div className="mt-2 text-[10px] text-zinc-600">
            <span className="text-zinc-500">{row.description}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function OverallVerdict({ rows }: { rows: AccuracyRow[] }) {
  const meaningful = rows.filter(r => r.total > 0);
  if (meaningful.length === 0) return null;
  const avgF1 = meaningful.reduce((s, r) => s + r.f1, 0) / meaningful.length;
  const paraRead = rows.find(r => r.level === 'paragraph' && r.label.includes('40%'));
  const pageRow = rows.find(r => r.level === 'page');
  const wordRow = rows.find(r => r.level === 'word');

  const icon = avgF1 >= 0.7 ? <TrendingUp size={14} className="text-green-400" /> :
               avgF1 >= 0.5 ? <Minus size={14} className="text-amber-400" /> :
               <TrendingDown size={14} className="text-red-400" />;

  const verdict = avgF1 >= 0.7
    ? 'System performs well overall. Suitable for reading research and blind-spot detection.'
    : avgF1 >= 0.5
    ? 'Moderate performance. Useful at page/paragraph level; word-level detection is limited.'
    : 'Performance below threshold. Gaze noise too high — recalibration or better lighting may help.';

  return (
    <div className="rounded-xl border border-zinc-700 bg-zinc-900/60 p-3 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        {icon}
        <span className="text-xs font-bold text-zinc-200">Overall Assessment</span>
        <span className={`ml-auto text-sm font-black ${f1Color(avgF1)}`}>avg F1: {pct(avgF1)}</span>
      </div>
      <p className="text-[11px] text-zinc-400 leading-relaxed">{verdict}</p>
      {pageRow && paraRead && (
        <div className="grid grid-cols-3 gap-2 text-center pt-1 border-t border-zinc-800">
          <div>
            <div className={`text-sm font-black ${f1Color(pageRow.f1)}`}>{pct(pageRow.f1)}</div>
            <div className="text-[9px] text-zinc-600">Page F1</div>
          </div>
          <div>
            <div className={`text-sm font-black ${f1Color(paraRead.f1)}`}>{pct(paraRead.f1)}</div>
            <div className="text-[9px] text-zinc-600">Para F1</div>
          </div>
          {wordRow && wordRow.total > 0 && (
            <div>
              <div className={`text-sm font-black ${f1Color(wordRow.f1)}`}>{pct(wordRow.f1)}</div>
              <div className="text-[9px] text-zinc-600">Word F1</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function AccuracyTables({ report }: Props) {
  function downloadCSV() {
    const csv = exportAccuracyCSV(report);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gaze-accuracy-${new Date(report.generatedAt).toISOString().slice(0, 16)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadJSON() {
    const json = exportAccuracyJSON(report);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gaze-accuracy-${new Date(report.generatedAt).toISOString().slice(0, 16)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const sessionMin = (report.sessionDurationMs / 60000).toFixed(1);

  return (
    <div className="flex flex-col gap-3 px-4 py-3">
      {/* Header */}
      <div className="flex items-center gap-2 flex-wrap">
        <BarChart2 size={13} className="text-blue-400" />
        <span className="text-xs font-bold text-zinc-200">Accuracy Metrics</span>
        {report.conditionLabel && (
          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border bg-zinc-800 border-zinc-600 text-zinc-300">
            {report.conditionLabel}
          </span>
        )}
        <span className="text-[10px] text-zinc-600 ml-1">session: {sessionMin}min · {report.totalParas} paragraphs · {report.totalWords} word spans</span>
        <div className="ml-auto flex gap-1.5">
          <button
            onClick={downloadCSV}
            className="flex items-center gap-1 text-[10px] px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-400 transition"
          >
            <Download size={10} /> CSV
          </button>
          <button
            onClick={downloadJSON}
            className="flex items-center gap-1 text-[10px] px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-400 transition"
          >
            <Download size={10} /> JSON
          </button>
        </div>
      </div>

      {/* Overall verdict */}
      <OverallVerdict rows={report.rows} />

      {/* Focused level rows — shown first, highlighted */}
      {(() => {
        const focusMap: Record<string, string[]> = {
          page:        ['page'],
          paragraph:   ['paragraph'],
          word:        ['word'],
          image_table: ['image', 'table'],
        };
        const focused = focusMap[report.testingLevel ?? ''] ?? [];
        if (focused.length === 0) return null;
        const focusedRows = report.rows.filter(r => focused.includes(r.level));
        const otherRows   = report.rows.filter(r => !focused.includes(r.level));
        return (
          <>
            {focusedRows.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-px bg-zinc-800" />
                  <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-500">Testing: {report.testingLevel ?? 'paragraph'} level</span>
                  <div className="flex-1 h-px bg-zinc-800" />
                </div>
                {focusedRows.map((row, i) => (
                  <AccuracyRowCard key={`f-${i}`} row={row} highlight />
                ))}
              </div>
            )}
            {otherRows.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 mt-1">
                  <div className="flex-1 h-px bg-zinc-800" />
                  <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-600">Other levels (context)</span>
                  <div className="flex-1 h-px bg-zinc-800" />
                </div>
                {otherRows.map((row, i) => (
                  <AccuracyRowCard key={`o-${i}`} row={row} />
                ))}
              </div>
            )}
          </>
        );
      })()}

      {/* Timestamp */}
      <p className="text-[9px] text-zinc-700 text-center">
        Generated {new Date(report.generatedAt).toLocaleString()}
      </p>
    </div>
  );
}
