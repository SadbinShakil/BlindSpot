// Ground truth annotation modal — shown after a reading session.
// User confirms what they actually read/viewed, enabling accuracy computation.
//
// Design rationale: pre-populate checkboxes with gaze detections so the user
// only needs to correct errors, not annotate from scratch. Fast to complete
// (~2-5 min for a typical 8-page paper).

import React, { useState, useMemo } from 'react';
import { CheckSquare, Square, ChevronDown, ChevronRight, Image, Table2, FileText, BarChart2 } from 'lucide-react';
import type { AOI, AOIStats } from './coverageTracker';

interface Props {
  allStats: AOIStats[];
  pageCount: number;
  onSubmit: (groundTruth: Map<string, boolean>) => void;
  onCancel: () => void;
}

interface PageGroup {
  pageIndex: number;
  paragraphs: AOIStats[];
  images: AOIStats[];
  tables: AOIStats[];
  gazeVisited: boolean;
}

export default function GroundTruthAnnotator({ allStats, pageCount, onSubmit, onCancel }: Props) {
  // Pre-populate with gaze detections — user corrects errors
  const initialState = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const s of allStats) {
      // Pre-check: gaze says "read" or "skimmed" (not missed), or any fixation for images/tables
      const isParaType = !s.aoi.type || s.aoi.type === 'paragraph';
      if (isParaType) {
        m.set(s.aoi.id, s.status !== 'missed');
      } else {
        // image/table: pre-check if any fixation landed on it
        m.set(s.aoi.id, s.aoi.fixationCount > 0);
      }
    }
    return m;
  }, [allStats]);

  const [checked, setChecked] = useState<Map<string, boolean>>(initialState);
  const [expandedPages, setExpandedPages] = useState<Set<number>>(
    () => new Set(Array.from({ length: pageCount }, (_, i) => i))
  );
  const [activeTab, setActiveTab] = useState<'paragraphs' | 'images_tables'>('paragraphs');

  const pages: PageGroup[] = useMemo(() => {
    return Array.from({ length: pageCount }, (_, i) => {
      const onPage = allStats.filter(s => s.aoi.pageIndex === i);
      return {
        pageIndex: i,
        paragraphs: onPage.filter(s => !s.aoi.type || s.aoi.type === 'paragraph'),
        images: onPage.filter(s => s.aoi.type === 'image'),
        tables: onPage.filter(s => s.aoi.type === 'table'),
        gazeVisited: onPage.some(s => s.aoi.fixationCount > 0),
      };
    }).filter(p => p.paragraphs.length > 0 || p.images.length > 0 || p.tables.length > 0);
  }, [allStats, pageCount]);

  function toggle(id: string) {
    setChecked(prev => { const n = new Map(prev); n.set(id, !n.get(id)); return n; });
  }

  function togglePage(pageIndex: number, value: boolean) {
    const onPage = allStats.filter(s => s.aoi.pageIndex === pageIndex);
    setChecked(prev => {
      const n = new Map(prev);
      for (const s of onPage) n.set(s.aoi.id, value);
      return n;
    });
  }

  function toggleExpand(pageIndex: number) {
    setExpandedPages(prev => { const n = new Set(prev); n.has(pageIndex) ? n.delete(pageIndex) : n.add(pageIndex); return n; });
  }

  const totalChecked = Array.from(checked.values()).filter(Boolean).length;
  const hasSpecial = pages.some(p => p.images.length > 0 || p.tables.length > 0);

  const TABS = [
    { id: 'paragraphs' as const, label: 'Paragraphs', icon: <FileText size={12} /> },
    ...(hasSpecial ? [{ id: 'images_tables' as const, label: 'Images & Tables', icon: <Image size={12} /> }] : []),
  ];

  function cleanPreview(text: string, max = 140) {
    const t = text.replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max) + '…' : t;
  }

  function statusBadge(s: AOIStats) {
    if (s.status === 'read') return <span className="text-[9px] text-green-400 bg-green-500/10 border border-green-500/20 px-1.5 py-0.5 rounded-full">gaze: read</span>;
    if (s.status === 'skimmed') return <span className="text-[9px] text-amber-400 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded-full">gaze: skimmed</span>;
    return <span className="text-[9px] text-zinc-500 bg-zinc-800 border border-zinc-700 px-1.5 py-0.5 rounded-full">gaze: missed</span>;
  }

  return (
    <div className="fixed inset-0 z-[25000] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-2xl max-h-[94vh] flex flex-col shadow-2xl">

        {/* Header */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-zinc-800 shrink-0">
          <BarChart2 size={15} className="text-blue-400 shrink-0" />
          <div className="flex-1 min-w-0">
            <h2 className="font-bold text-white text-sm">Ground Truth Annotation</h2>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Confirm what you actually read/viewed — pre-filled from gaze data. Correct any errors.
            </p>
          </div>
          <button onClick={onCancel} className="text-zinc-500 hover:text-zinc-200 w-7 h-7 flex items-center justify-center rounded-lg hover:bg-zinc-800 transition shrink-0 text-lg font-bold">×</button>
        </div>

        {/* Stats strip */}
        <div className="grid grid-cols-3 divide-x divide-zinc-800 border-b border-zinc-800 shrink-0">
          <div className="py-2.5 flex flex-col items-center">
            <div className="text-base font-black text-blue-400">{totalChecked}</div>
            <div className="text-[9px] text-zinc-600 uppercase tracking-wider">Marked as viewed</div>
          </div>
          <div className="py-2.5 flex flex-col items-center">
            <div className="text-base font-black text-zinc-400">{allStats.filter(s => !s.aoi.type || s.aoi.type === 'paragraph').length}</div>
            <div className="text-[9px] text-zinc-600 uppercase tracking-wider">Paragraphs</div>
          </div>
          <div className="py-2.5 flex flex-col items-center">
            <div className="text-base font-black text-zinc-400">{allStats.filter(s => s.aoi.type === 'image' || s.aoi.type === 'table').length}</div>
            <div className="text-[9px] text-zinc-600 uppercase tracking-wider">Images & Tables</div>
          </div>
        </div>

        {/* Instruction */}
        <div className="px-5 py-2.5 bg-zinc-900 border-b border-zinc-800 text-[11px] text-zinc-500 shrink-0">
          <span className="text-zinc-300 font-medium">Check = you actually read/viewed it.</span> Pre-filled from gaze — uncheck anything gaze got wrong.
        </div>

        {/* Tabs */}
        {TABS.length > 1 && (
          <div className="flex border-b border-zinc-800 shrink-0">
            {TABS.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium transition border-b-2 ${
                  activeTab === tab.id
                    ? 'border-blue-500 text-blue-400'
                    : 'border-transparent text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {tab.icon} {tab.label}
              </button>
            ))}
          </div>
        )}

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto">
          {activeTab === 'paragraphs' && (
            <div>
              {pages.map(pg => {
                if (pg.paragraphs.length === 0) return null;
                const isExpanded = expandedPages.has(pg.pageIndex);
                const pageCheckedCount = pg.paragraphs.filter(s => checked.get(s.aoi.id)).length;
                const allPageChecked = pageCheckedCount === pg.paragraphs.length;
                const somePageChecked = pageCheckedCount > 0 && !allPageChecked;

                return (
                  <div key={pg.pageIndex} className="border-b border-zinc-800/70 last:border-0">
                    {/* Page row */}
                    <div className="flex items-center gap-2 px-4 py-2.5 hover:bg-zinc-900/50 transition">
                      <button onClick={() => toggleExpand(pg.pageIndex)} className="text-zinc-600 hover:text-zinc-400 transition shrink-0">
                        {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      </button>
                      <button
                        onClick={() => togglePage(pg.pageIndex, !allPageChecked)}
                        className="shrink-0"
                      >
                        {allPageChecked
                          ? <CheckSquare size={16} className="text-blue-400" />
                          : somePageChecked
                            ? <div className="w-4 h-4 border-2 border-blue-400 rounded-sm flex items-center justify-center"><div className="w-2 h-0.5 bg-blue-400 rounded-full" /></div>
                            : <Square size={16} className="text-zinc-600" />
                        }
                      </button>
                      <button onClick={() => toggleExpand(pg.pageIndex)} className="flex-1 flex items-center gap-3 text-left">
                        <span className="text-xs font-bold text-zinc-300">Page {pg.pageIndex + 1}</span>
                        <span className="text-[10px] text-zinc-600">{pg.paragraphs.length} paragraphs</span>
                        <span className="text-[10px] text-blue-400 ml-auto">{pageCheckedCount} / {pg.paragraphs.length} checked</span>
                      </button>
                    </div>

                    {/* Expanded paragraphs */}
                    {isExpanded && (
                      <div className="pb-2">
                        {pg.paragraphs.map(s => (
                          <button
                            key={s.aoi.id}
                            onClick={() => toggle(s.aoi.id)}
                            className="w-full flex items-start gap-3 px-6 py-2 hover:bg-zinc-900/40 transition text-left"
                          >
                            <div className="shrink-0 mt-0.5">
                              {checked.get(s.aoi.id)
                                ? <CheckSquare size={14} className="text-blue-400" />
                                : <Square size={14} className="text-zinc-600" />
                              }
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-0.5">
                                {statusBadge(s)}
                                <span className="text-[9px] text-zinc-600 font-mono">{s.aoi.id}</span>
                              </div>
                              <p className="text-[11px] text-zinc-400 leading-relaxed">
                                {cleanPreview(s.aoi.text)}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'images_tables' && (
            <div>
              {pages.map(pg => {
                const special = [...pg.images, ...pg.tables];
                if (special.length === 0) return null;

                return (
                  <div key={pg.pageIndex} className="border-b border-zinc-800/70 last:border-0">
                    <div className="px-5 py-2 bg-zinc-900/50 text-[10px] text-zinc-500 font-semibold uppercase tracking-wider">
                      Page {pg.pageIndex + 1}
                    </div>
                    {special.map(s => {
                      const isImage = s.aoi.type === 'image';
                      return (
                        <button
                          key={s.aoi.id}
                          onClick={() => toggle(s.aoi.id)}
                          className="w-full flex items-start gap-3 px-5 py-3 hover:bg-zinc-900/40 transition text-left border-b border-zinc-800/40 last:border-0"
                        >
                          <div className="shrink-0 mt-0.5">
                            {checked.get(s.aoi.id)
                              ? <CheckSquare size={14} className="text-blue-400" />
                              : <Square size={14} className="text-zinc-600" />
                            }
                          </div>
                          <div className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center ${isImage ? 'bg-violet-500/10 border border-violet-500/30' : 'bg-cyan-500/10 border border-cyan-500/30'}`}>
                            {isImage ? <Image size={14} className="text-violet-400" /> : <Table2 size={14} className="text-cyan-400" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <span className={`text-[9px] font-bold uppercase tracking-wider ${isImage ? 'text-violet-400' : 'text-cyan-400'}`}>
                                {isImage ? 'Figure / Image' : 'Table'}
                              </span>
                              {s.aoi.fixationCount > 0
                                ? <span className="text-[9px] text-green-400 bg-green-500/10 border border-green-500/20 px-1.5 py-0.5 rounded-full">gaze: detected</span>
                                : <span className="text-[9px] text-zinc-500 bg-zinc-800 border border-zinc-700 px-1.5 py-0.5 rounded-full">gaze: not detected</span>
                              }
                            </div>
                            <p className="text-[11px] text-zinc-400">{cleanPreview(s.aoi.text, 100)}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
              {pages.every(p => p.images.length === 0 && p.tables.length === 0) && (
                <div className="py-16 text-center text-zinc-600">
                  <Image size={32} className="mx-auto mb-3 opacity-20" />
                  <p className="text-sm">No images or tables were detected in this PDF.</p>
                  <p className="text-[11px] mt-1">Detection uses text-layout analysis — complex figures may not be found.</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-zinc-800 flex items-center gap-3 shrink-0">
          <p className="text-[10px] text-zinc-600 flex-1">
            {totalChecked} items marked as viewed out of {allStats.length} total
          </p>
          <button
            onClick={onCancel}
            className="text-xs px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 transition"
          >
            Skip
          </button>
          <button
            onClick={() => onSubmit(new Map(checked))}
            className="text-xs px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold transition shadow-lg shadow-blue-900/30"
          >
            Compute Accuracy →
          </button>
        </div>
      </div>
    </div>
  );
}
