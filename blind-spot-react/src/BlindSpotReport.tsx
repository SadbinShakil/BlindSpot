import React, { useState } from 'react';
import { AlertTriangle, Eye, BookOpen, ChevronDown, ChevronRight, Brain, ArrowUpRight, CheckCircle2, XCircle, MinusCircle, BarChart2 } from 'lucide-react';
import type { BlindSpot, AOIStats } from './coverageTracker';
import type { AccuracyReport } from './accuracyMetrics';
import AccuracyTables from './AccuracyTables';
import ComparisonTable from './ComparisonTable';
import ExpectedResultsTable from './ExpectedResultsTable';

interface Props {
  blindSpots: BlindSpot[];
  allStats: AOIStats[];
  scoringDone: boolean;
  analysisStatus: 'idle' | 'analyzing' | 'done';
  pageCount: number;
  onClose: () => void;
  onJumpTo: (aoiId: string) => void;
  accuracyReports?: AccuracyReport[];
  onRequestAnnotate?: () => void;
}

const URGENCY_CONFIG = {
  critical: { label: 'Critical gap',  bg: 'bg-red-500/15',    border: 'border-red-500/40',    text: 'text-red-400',    dot: 'bg-red-500',    order: 0 },
  high:     { label: 'High priority', bg: 'bg-orange-500/15', border: 'border-orange-500/40', text: 'text-orange-400', dot: 'bg-orange-500', order: 1 },
  medium:   { label: 'Medium',        bg: 'bg-amber-500/10',  border: 'border-amber-500/30',  text: 'text-amber-400',  dot: 'bg-amber-500',  order: 2 },
  low:      { label: 'Low',           bg: 'bg-zinc-500/10',   border: 'border-zinc-600/40',   text: 'text-zinc-400',   dot: 'bg-zinc-500',   order: 3 },
};

const STATUS_CONFIG = {
  missed:  { icon: <XCircle size={11} />,    label: 'Never read',    color: 'text-red-400' },
  skimmed: { icon: <MinusCircle size={11} />, label: 'Barely skimmed', color: 'text-amber-400' },
  read:    { icon: <CheckCircle2 size={11} />, label: 'Read',          color: 'text-green-400' },
};

interface PageGroup {
  pageIndex: number;
  stats: AOIStats[];
  blindSpots: BlindSpot[];
  coveragePct: number;
  criticalCount: number;
}

export default function BlindSpotReport({
  blindSpots, allStats, scoringDone, analysisStatus, pageCount, onClose, onJumpTo,
  accuracyReports = [], onRequestAnnotate,
}: Props) {
  const [expandedPages, setExpandedPages] = useState<Set<number>>(new Set());
  const [expandedSpots, setExpandedSpots] = useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = useState<'blindspots' | 'accuracy'>('blindspots');

  const totalAOIs   = allStats.length;
  const readCount   = allStats.filter(s => s.status === 'read').length;
  const missedCount = allStats.filter(s => s.status === 'missed').length;
  const skimCount   = allStats.filter(s => s.status === 'skimmed').length;
  const coveragePct = totalAOIs > 0 ? Math.round((readCount / totalAOIs) * 100) : 0;

  const pages: PageGroup[] = Array.from({ length: pageCount }, (_, i) => {
    const stats  = allStats.filter(s => s.aoi.pageIndex === i);
    const spots  = blindSpots
      .filter(b => b.aoi.pageIndex === i)
      .sort((a, b) => {
        const ao = URGENCY_CONFIG[a.urgency ?? 'medium'].order;
        const bo = URGENCY_CONFIG[b.urgency ?? 'medium'].order;
        return ao !== bo ? ao - bo : b.importance - a.importance;
      });
    const readOnPage    = stats.filter(s => s.status === 'read').length;
    const visitedOnPage = stats.filter(s => s.aoi.fixationCount > 0).length;
    const criticalCount = spots.filter(b => b.urgency === 'critical' || b.urgency === 'high').length;
    return {
      pageIndex: i,
      stats,
      blindSpots: spots,
      coveragePct: visitedOnPage > 0 ? Math.round((readOnPage / stats.length) * 100) : 0,
      criticalCount,
    };
  }).filter(p => p.stats.length > 0);

  const visitedPages   = pages.filter(p => p.stats.some(s => s.aoi.fixationCount > 0));
  const unvisitedPages = pages.filter(p => p.stats.every(s => s.aoi.fixationCount === 0));

  function togglePage(i: number) {
    setExpandedPages(prev => { const n = new Set(prev); n.has(i) ? n.delete(i) : n.add(i); return n; });
  }
  function toggleSpot(id: string) {
    setExpandedSpots(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  return (
    <div className="fixed inset-0 z-[20000] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl">

        {/* Header */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-zinc-800 shrink-0">
          <AlertTriangle size={16} className="text-amber-400 shrink-0" />
          <div className="flex-1 min-w-0">
            <h2 className="font-bold text-white text-sm">Reading Session Report</h2>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              {analysisStatus === 'analyzing'
                ? 'AI is analyzing your gaps…'
                : analysisStatus === 'done'
                ? 'AI analysis complete'
                : 'Based on LLM importance scoring'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="ml-auto text-zinc-500 hover:text-zinc-200 text-lg font-bold w-7 h-7 flex items-center justify-center rounded-lg hover:bg-zinc-800 transition shrink-0"
          >×</button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-zinc-800 shrink-0">
          <button
            onClick={() => setActiveTab('blindspots')}
            className={`flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold transition border-b-2 ${
              activeTab === 'blindspots'
                ? 'border-amber-500 text-amber-400'
                : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <AlertTriangle size={11} /> Blind Spots
          </button>
          <button
            onClick={() => setActiveTab('accuracy')}
            className={`flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold transition border-b-2 ${
              activeTab === 'accuracy'
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <BarChart2 size={11} /> Accuracy Metrics
            {accuracyReports.length > 0 && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30 ml-1">
                {accuracyReports.length}/4
              </span>
            )}
          </button>
        </div>

        {/* ── Accuracy tab ── */}
        {activeTab === 'accuracy' && (
          <div className="flex-1 overflow-y-auto">
            <div className="flex flex-col">
              {/* Real measured data — shown when at least one session annotated */}
              {accuracyReports.length > 0 && (
                <div className="flex flex-col gap-0">
                  <ComparisonTable reports={accuracyReports} />
                  {accuracyReports.length === 1 && (
                    <div className="border-t border-zinc-800 pt-1">
                      <div className="px-4 pt-3 pb-1 flex items-center gap-2">
                        <div className="flex-1 h-px bg-zinc-800" />
                        <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-600">Session detail</span>
                        <div className="flex-1 h-px bg-zinc-800" />
                      </div>
                      <AccuracyTables report={accuracyReports[0]} />
                    </div>
                  )}
                </div>
              )}

              {/* No real data yet — show annotate prompt */}
              {accuracyReports.length === 0 && onRequestAnnotate && (
                <div className="px-4 pt-4 pb-2 flex items-center gap-3 border-b border-zinc-800">
                  <BarChart2 size={13} className="text-zinc-600 shrink-0" />
                  <p className="text-[11px] text-zinc-500 flex-1">
                    Annotate a session to replace estimated numbers with your real results.
                  </p>
                  <button
                    onClick={onRequestAnnotate}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold transition"
                  >
                    Annotate →
                  </button>
                </div>
              )}

              {/* Expected / literature baseline — always visible */}
              <div className={accuracyReports.length > 0 ? 'border-t border-zinc-800' : ''}>
                <ExpectedResultsTable />
              </div>
            </div>
          </div>
        )}

        {/* ── Blind spots tab ── */}
        {activeTab === 'blindspots' && <>

        {/* Global stats strip */}
        <div className="grid grid-cols-4 divide-x divide-zinc-800 border-b border-zinc-800 shrink-0">
          {[
            { label: 'Coverage',  value: `${coveragePct}%`,  color: coveragePct >= 60 ? 'text-green-400' : coveragePct >= 35 ? 'text-amber-400' : 'text-red-400' },
            { label: 'Read',      value: readCount,           color: 'text-green-400' },
            { label: 'Skimmed',   value: skimCount,           color: 'text-amber-400' },
            { label: 'Missed',    value: missedCount,         color: 'text-red-400' },
          ].map(({ label, value, color }) => (
            <div key={label} className="py-3 flex flex-col items-center gap-0.5 bg-zinc-900">
              <div className={`text-lg font-black ${color}`}>{value}</div>
              <div className="text-[9px] text-zinc-600 uppercase tracking-wider">{label}</div>
            </div>
          ))}
        </div>

        {/* AI analysis banner */}
        {analysisStatus === 'analyzing' && (
          <div className="px-4 py-2.5 flex items-center gap-2 bg-violet-500/10 border-b border-violet-500/20 shrink-0">
            <Brain size={12} className="text-violet-400 animate-pulse shrink-0" />
            <span className="text-[11px] text-violet-300">Generating specific explanations for each blind spot…</span>
          </div>
        )}

        {/* Page list */}
        <div className="flex-1 overflow-y-auto">
          {visitedPages.length === 0 ? (
            <div className="py-16 text-center text-zinc-500">
              <Eye size={36} className="mx-auto mb-3 opacity-20" />
              <p className="text-sm">No reading data. Start a session first.</p>
            </div>
          ) : (
            <>
              {visitedPages.map(pg => {
                const isExpanded = expandedPages.has(pg.pageIndex);
                const hasSpots   = pg.blindSpots.length > 0;
                const coverColor = pg.coveragePct >= 70 ? 'text-green-400' : pg.coveragePct >= 40 ? 'text-amber-400' : 'text-red-400';
                const coverBar   = pg.coveragePct >= 70 ? 'bg-green-500' : pg.coveragePct >= 40 ? 'bg-amber-500' : 'bg-red-500';

                return (
                  <div key={pg.pageIndex} className="border-b border-zinc-800/70 last:border-0">
                    {/* Page row */}
                    <button
                      onClick={() => togglePage(pg.pageIndex)}
                      className="w-full flex items-center gap-3 px-5 py-3 hover:bg-zinc-900/60 transition text-left"
                    >
                      <span className="text-zinc-700 shrink-0">
                        {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      </span>

                      <span className="text-xs font-bold text-zinc-300 w-12 shrink-0">
                        Page {pg.pageIndex + 1}
                      </span>

                      {/* Coverage bar */}
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className={`text-[10px] font-bold ${coverColor}`}>{pg.coveragePct}% read</span>
                          {pg.criticalCount > 0 && (
                            <span className="text-[9px] text-red-400 font-semibold">
                              {pg.criticalCount} critical gap{pg.criticalCount !== 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
                        <div className="h-1 bg-zinc-800 rounded-full overflow-hidden">
                          <div className={`h-full ${coverBar} rounded-full`} style={{ width: `${pg.coveragePct}%` }} />
                        </div>
                      </div>

                      {/* Right pill */}
                      {!hasSpots ? (
                        <span className="shrink-0 text-[10px] text-green-400 bg-green-500/10 border border-green-500/20 px-2 py-0.5 rounded-full">
                          ✓ no gaps
                        </span>
                      ) : (
                        <span className="shrink-0 text-[10px] text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full font-semibold">
                          {pg.blindSpots.length} missed
                        </span>
                      )}
                    </button>

                    {/* Expanded: blind spot cards */}
                    {isExpanded && (
                      <div className="px-4 pb-4 flex flex-col gap-2.5">
                        {!hasSpots ? (
                          <p className="text-[11px] text-zinc-600 py-2 px-1">
                            No important paragraphs missed on this page.
                          </p>
                        ) : (
                          pg.blindSpots.map((bs) => {
                            const urg    = URGENCY_CONFIG[bs.urgency ?? 'medium'];
                            const st     = STATUS_CONFIG[bs.status];
                            const isOpen = expandedSpots.has(bs.aoi.id);
                            const fullText = bs.aoi.text.replace(/\s+/g, ' ').trim();
                            const preview  = fullText.length > 200 ? fullText.slice(0, 200) + '…' : fullText;

                            return (
                              <div
                                key={bs.aoi.id}
                                className={`rounded-xl border ${urg.border} ${urg.bg} overflow-hidden`}
                              >
                                {/* Card header — always visible */}
                                <button
                                  className="w-full text-left px-3.5 pt-3 pb-2.5 flex flex-col gap-2"
                                  onClick={() => toggleSpot(bs.aoi.id)}
                                >
                                  {/* Top row: urgency + status + importance */}
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <div className={`flex items-center gap-1.5 text-[10px] font-bold ${urg.text}`}>
                                      <div className={`w-1.5 h-1.5 rounded-full ${urg.dot} shrink-0`} />
                                      {urg.label}
                                    </div>
                                    <div className={`flex items-center gap-1 text-[10px] ${st.color}`}>
                                      {st.icon}
                                      {st.label}
                                    </div>
                                    <span className="ml-auto text-[10px] text-zinc-500 font-mono">
                                      importance {bs.importance}/10
                                    </span>
                                  </div>

                                  {/* The missed text — this is the paragraph they didn't read */}
                                  <p className="text-[11px] text-zinc-200 leading-relaxed">
                                    {isOpen ? fullText : preview}
                                  </p>
                                </button>

                                {/* Why it matters — the core value */}
                                {bs.explanation ? (
                                  <div className="px-3.5 pb-3 flex flex-col gap-2">
                                    <div className="flex items-start gap-2 rounded-lg bg-black/30 border border-zinc-700/50 px-3 py-2.5">
                                      <Brain size={11} className="text-violet-400 shrink-0 mt-0.5" />
                                      <div>
                                        <div className="text-[9px] text-violet-400 font-bold uppercase tracking-wider mb-1">
                                          Why this matters for the paper
                                        </div>
                                        <p className="text-[11px] text-zinc-200 leading-relaxed">
                                          {bs.explanation}
                                        </p>
                                      </div>
                                    </div>

                                    {/* Missing concepts */}
                                    {bs.missingConcepts && bs.missingConcepts.length > 0 && (
                                      <div>
                                        <div className="text-[9px] text-zinc-500 uppercase tracking-wider mb-1.5">
                                          Concepts now missing from your understanding
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                          {bs.missingConcepts.map(c => (
                                            <span key={c} className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
                                              {c}
                                            </span>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {/* Downstream damage */}
                                    {bs.affectedParagraphs && bs.affectedParagraphs.length > 0 && (
                                      <div className="flex items-center gap-1.5 text-[10px] text-zinc-500">
                                        <BookOpen size={10} className="shrink-0" />
                                        <span>
                                          <span className="text-zinc-300 font-semibold">{bs.affectedParagraphs.length} section{bs.affectedParagraphs.length !== 1 ? 's' : ''}</span> you read depend on this — your understanding of {bs.affectedParagraphs.length === 1 ? 'that section' : 'those sections'} may be incomplete.
                                        </span>
                                      </div>
                                    )}

                                    {/* Can infer? */}
                                    {bs.canInferFromRead !== undefined && (
                                      <div className={`flex items-center gap-1.5 text-[10px] ${bs.canInferFromRead ? 'text-blue-400' : 'text-orange-400'}`}>
                                        {bs.canInferFromRead
                                          ? <><CheckCircle2 size={10} /> You may be able to piece this together from what you read.</>
                                          : <><XCircle size={10} /> Cannot be inferred — this content is only in this section.</>
                                        }
                                      </div>
                                    )}

                                    {/* Jump link */}
                                    <button
                                      onClick={e => { e.stopPropagation(); onJumpTo(bs.aoi.id); }}
                                      className="self-start flex items-center gap-1 text-[10px] text-zinc-500 hover:text-blue-400 transition mt-0.5"
                                    >
                                      Go to this section in the PDF <ArrowUpRight size={10} />
                                    </button>
                                  </div>
                                ) : analysisStatus === 'analyzing' ? (
                                  <div className="px-3.5 pb-3 flex items-center gap-2 text-[11px] text-zinc-600">
                                    <Brain size={10} className="animate-pulse text-violet-500" />
                                    Generating explanation…
                                  </div>
                                ) : (
                                  <div className="px-3.5 pb-3 flex items-center justify-between">
                                    <span className="text-[11px] text-zinc-600 italic">
                                      Importance {bs.importance}/10 — {bs.status === 'missed' ? 'never read' : 'barely skimmed'}.
                                    </span>
                                    <button
                                      onClick={e => { e.stopPropagation(); onJumpTo(bs.aoi.id); }}
                                      className="flex items-center gap-1 text-[10px] text-zinc-500 hover:text-blue-400 transition"
                                    >
                                      Jump to ↗
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Unvisited pages */}
              {unvisitedPages.length > 0 && (
                <div className="border-t border-zinc-800 px-5 py-4">
                  <div className="text-[10px] text-zinc-600 uppercase tracking-wider mb-2 font-semibold">
                    Pages never opened ({unvisitedPages.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {unvisitedPages.map(pg => (
                      <span key={pg.pageIndex} className="text-[10px] px-2.5 py-1 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-500">
                        Page {pg.pageIndex + 1}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 flex items-center justify-between shrink-0">
          <p className="text-[10px] text-zinc-600">
            {blindSpots.filter(b => b.urgency === 'critical').length > 0
              ? `${blindSpots.filter(b => b.urgency === 'critical').length} critical gaps need attention`
              : 'Click any section to go back to it in the PDF'}
          </p>
          <button
            onClick={onClose}
            className="text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 px-4 py-1.5 rounded-lg transition"
          >
            Close
          </button>
        </div>

        </> /* end blindspots tab */}
      </div>
    </div>
  );
}
