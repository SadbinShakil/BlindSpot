import type { Fixation } from './fixationDetector';

export interface AOI {
  id: string;
  pageIndex: number;
  type?: 'paragraph' | 'image' | 'table';  // undefined = paragraph (legacy compat)
  text: string;
  wordCount: number;
  rect: () => DOMRect;
  sectionLabel?: string;   // nearest section heading above this AOI (e.g. "Introduction")
  // Page-relative bounding box (CSS pixel coords, stable regardless of scroll).
  // Used for nearest-AOI lookups that must not be affected by scroll position.
  rawRect?: { top: number; bot: number; left: number; right: number };
  // Raw gaze accumulation
  dwellMs: number;
  fixationCount: number;
  regressionCount: number;    // how many times reader went back over this paragraph
  firstFixationMs: number | null;
  totalFixationDurations: number[]; // individual fixation durations — for variance analysis
}

const MS_PER_WORD = 250; // average reading pace

export function computeCoverageRatio(aoi: AOI): number {
  const expected = aoi.wordCount * MS_PER_WORD;
  if (expected === 0) return 1;
  return Math.min(aoi.dwellMs / expected, 1);
}

// Richer reading behavior — goes beyond just coverage ratio
// zero_fixation : never looked at this paragraph at all
// skimmed       : glanced briefly, not enough dwell for the word count
// struggled     : high dwell time AND high regression count — reader had difficulty
// reread        : came back to this paragraph multiple times
// read_well     : normal reading pace, no signs of difficulty
export type ReadingBehavior = 'zero_fixation' | 'skimmed' | 'struggled' | 'reread' | 'read_well';

export function classifyBehavior(aoi: AOI): ReadingBehavior {
  const ratio = computeCoverageRatio(aoi);

  if (aoi.fixationCount === 0) return 'zero_fixation';
  if (ratio < 0.1) return 'skimmed';

  // High regression count relative to word count signals difficulty
  const regressionRate = aoi.regressionCount / Math.max(aoi.wordCount / 10, 1);
  if (ratio >= 0.4 && regressionRate > 0.5) return 'struggled';

  // Multiple visit bursts (fixation count much higher than word count warrants)
  // indicates the reader came back to re-read
  const expectedFixations = (aoi.wordCount / 2); // rough: 1 fixation per 2 words
  if (aoi.fixationCount > expectedFixations * 1.8 && ratio >= 0.4) return 'reread';

  if (ratio >= 0.4) return 'read_well';
  return 'skimmed';
}

export type CoverageStatus = 'read' | 'skimmed' | 'missed';

export function coverageStatus(ratio: number): CoverageStatus {
  if (ratio >= 0.4) return 'read';
  if (ratio >= 0.1) return 'skimmed';
  return 'missed';
}

export class CoverageTracker {
  aois: AOI[] = [];
  sessionStartMs: number = Date.now();

  reset() {
    this.aois = [];
    this.sessionStartMs = Date.now();
  }

  resetSession() {
    this.sessionStartMs = Date.now();
    for (const aoi of this.aois) {
      aoi.dwellMs = 0;
      aoi.fixationCount = 0;
      aoi.regressionCount = 0;
      aoi.firstFixationMs = null;
      aoi.totalFixationDurations = [];
    }
  }

  registerAOI(aoi: AOI) {
    this.aois.push(aoi);
  }

  onFixation(fixation: Fixation) {
    for (const aoi of this.aois) {
      const r = aoi.rect();
      if (
        fixation.cx >= r.left &&
        fixation.cx <= r.right &&
        fixation.cy >= r.top &&
        fixation.cy <= r.bottom
      ) {
        aoi.dwellMs += fixation.durationMs;
        aoi.fixationCount += 1;
        aoi.totalFixationDurations.push(fixation.durationMs);
        if (fixation.isRegression) aoi.regressionCount += 1;
        if (aoi.firstFixationMs === null) {
          aoi.firstFixationMs = fixation.startMs - this.sessionStartMs;
        }
      }
    }
  }

  getBlindSpots(importanceScores: Map<string, number>, minImportance = 6): BlindSpot[] {
    const results: BlindSpot[] = [];
    for (const aoi of this.aois) {
      const ratio = computeCoverageRatio(aoi);
      const status = coverageStatus(ratio);
      const behavior = classifyBehavior(aoi);
      const importance = importanceScores.get(aoi.id) ?? 5;
      if (status !== 'read' && importance >= minImportance) {
        results.push({
          aoi,
          coverageRatio: ratio,
          status,
          behavior,
          importance,
          severity: importance * (1 - ratio),
        });
      }
    }
    results.sort((a, b) => b.severity - a.severity);
    return results;
  }

  getAllStats(): AOIStats[] {
    return this.aois.map(aoi => ({
      aoi,
      coverageRatio: computeCoverageRatio(aoi),
      status: coverageStatus(computeCoverageRatio(aoi)),
      behavior: classifyBehavior(aoi),
    }));
  }
}

export interface BlindSpot {
  aoi: AOI;
  coverageRatio: number;
  status: CoverageStatus;
  behavior: ReadingBehavior;
  importance: number;
  severity: number;
  // Filled in by Phase 3 post-session analysis
  explanation?: string;
  missingConcepts?: string[];
  affectedParagraphs?: string[];
  canInferFromRead?: boolean;
  urgency?: 'critical' | 'high' | 'medium' | 'low';
}

export interface AOIStats {
  aoi: AOI;
  coverageRatio: number;
  status: CoverageStatus;
  behavior: ReadingBehavior;
}
