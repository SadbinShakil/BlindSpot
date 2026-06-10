// Accuracy metrics engine for multi-granularity gaze detection evaluation.
// Computes standard binary classification metrics (TP/FP/FN/TN → Precision/Recall/F1)
// at page, paragraph, word, image, and table levels.
//
// Research basis: Salvucci & Goldberg (2000) AOI analysis; Rayner (1998) reading models.
// Two-threshold paragraph evaluation follows Hyrskykari et al. (ETRA 2000).

import type { AOI, AOIStats } from './coverageTracker';

export type ContentLevel = 'page' | 'paragraph' | 'word' | 'image' | 'table';

export interface AccuracyRow {
  level: ContentLevel;
  label: string;
  description: string;
  total: number;
  gazePositive: number;  // items gaze classified as viewed
  gtPositive: number;    // items user confirms as viewed
  tp: number;            // gaze=viewed AND user=viewed
  fp: number;            // gaze=viewed BUT user=not-viewed (false alarm)
  fn: number;            // gaze=not-viewed BUT user=viewed (miss)
  tn: number;            // gaze=not-viewed AND user=not-viewed
  precision: number;     // TP / (TP + FP)
  recall: number;        // TP / (TP + FN)
  f1: number;            // harmonic mean of P and R
  accuracy: number;      // (TP + TN) / total
}

export interface AccuracyReport {
  rows: AccuracyRow[];
  condition: string;          // detection algorithm ('direct'|'gaussian'|'linesnap'|'hybrid')
  conditionLabel: string;     // human-readable label for display
  testingLevel: string;       // granularity tested ('page'|'paragraph'|'word'|'image_table')
  sessionDurationMs: number;
  totalParas: number;
  totalWords: number;
  totalImages: number;
  totalTables: number;
  generatedAt: number;
}

// ── Validation criteria — per-level thresholds for research viability ────────
// Thresholds based on: Salvucci & Goldberg (2000), Hyrskykari et al. (ETRA 2000),
// Rayner (1998), Holmqvist et al. (2011). The f1Threshold is the minimum F1 for
// the system to be considered "usable" at that granularity level.
export interface ValidationCriterion {
  id: string;               // matches row keys: page/para-read/para-visited/word/image/table
  f1Threshold: number;      // minimum F1 for "usable"
  recallMin: number;        // minimum recall (FN = missed content is the critical failure)
  label: string;            // short display label
  rationale: string;        // why this threshold was chosen
  applicationNote: string;  // what capability this unlocks when passed
  reference?: string;       // literature source
}

export const VALIDATION_CRITERIA: ValidationCriterion[] = [
  {
    id: 'page',
    f1Threshold: 0.85,
    recallMin: 0.80,
    label: 'Page Visit Detection',
    rationale: 'Pages are large visual regions (~full viewport). Any viable gaze tracker should achieve high accuracy at this scale. If this fails, the system is not usable at all.',
    applicationNote: 'Required baseline — enables page-level reading logs and per-page time-on-task analysis.',
    reference: 'Salvucci & Goldberg (2000)',
  },
  {
    id: 'para-read',
    f1Threshold: 0.70,
    recallMin: 0.65,
    label: 'Paragraph Read (≥40% dwell)',
    rationale: 'Primary metric for blind-spot detection. False negatives (missed reads) are the critical failure: they create undetected knowledge gaps. 70% F1 is the minimum for research use.',
    applicationNote: 'Directly enables blind-spot detection. Below this, missed-read rate is too high for reliable gap analysis.',
    reference: 'Hyrskykari et al. (ETRA 2000)',
  },
  {
    id: 'para-visited',
    f1Threshold: 0.75,
    recallMin: 0.70,
    label: 'Paragraph Engagement (≥10% dwell)',
    rationale: 'Any meaningful engagement (even a glance) should be detectable. Lower threshold than full-read classification because the criterion is more lenient.',
    applicationNote: 'Enables attention heatmaps, skimming behaviour characterisation, and content prioritisation analysis.',
  },
  {
    id: 'word',
    f1Threshold: 0.40,
    recallMin: 0.35,
    label: 'Word-Level Fixation',
    rationale: 'Webcam gaze error (~2° = ~60 px at reading distance) often exceeds a single word\'s width. 40% F1 is an achievable upper bound; above this indicates unusually good calibration.',
    applicationNote: 'Enables vocabulary-level reading analysis if met. If missed, paragraph-level detection remains the practical ceiling for webcam tracking.',
    reference: 'Rayner (1998); Holmqvist et al. (2011)',
  },
  {
    id: 'image',
    f1Threshold: 0.75,
    recallMin: 0.70,
    label: 'Figure / Image View',
    rationale: 'Figures occupy large page regions, making them easier to detect than words. Moderate accuracy is expected; below 75% suggests the image AOI boundaries are misaligned.',
    applicationNote: 'Enables figure-reading behaviour analysis: did the reader engage with visualisations, or skip them?',
  },
  {
    id: 'table',
    f1Threshold: 0.70,
    recallMin: 0.65,
    label: 'Table View Detection',
    rationale: 'Table regions vary in size across documents. A 70% F1 threshold reflects the inherent difficulty of detecting gaze on structured data versus running text.',
    applicationNote: 'Enables distinction between tabular and textual reading strategies across document sections.',
  },
];

export interface WordDwellEntry {
  str: string;
  pageIndex: number;
  dwellMs: number;
  hitCount: number;
}

function buildRow(
  level: ContentLevel,
  label: string,
  description: string,
  items: { gazePositive: boolean; gtPositive: boolean }[],
): AccuracyRow {
  if (items.length === 0)
    return { level, label, description, total: 0, gazePositive: 0, gtPositive: 0, tp: 0, fp: 0, fn: 0, tn: 0, precision: 0, recall: 0, f1: 0, accuracy: 0 };

  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const { gazePositive: gp, gtPositive: gt } of items) {
    if (gp && gt) tp++;
    else if (gp && !gt) fp++;
    else if (!gp && gt) fn++;
    else tn++;
  }
  const total = items.length;
  const p = (tp + fp) > 0 ? tp / (tp + fp) : 0;
  const r = (tp + fn) > 0 ? tp / (tp + fn) : 0;
  const f1 = (p + r) > 0 ? 2 * p * r / (p + r) : 0;
  return {
    level, label, description, total,
    gazePositive: tp + fp, gtPositive: tp + fn,
    tp, fp, fn, tn,
    precision: p, recall: r, f1,
    accuracy: (tp + tn) / total,
  };
}

export interface AccuracyInput {
  allStats: AOIStats[];
  groundTruth: Map<string, boolean>;         // aoiId → true=user confirmed viewed
  wordDwellMap: Map<string, WordDwellEntry>; // spanId → dwell data
  wordToAOI: Map<string, string>;            // spanId → aoiId (all spans, not just fixated)
  pageCount: number;
  sessionDurationMs: number;
  condition: string;
  conditionLabel: string;
  testingLevel: string;
}

export function buildAccuracyReport(input: AccuracyInput): AccuracyReport {
  const { allStats, groundTruth, wordDwellMap, wordToAOI, pageCount, sessionDurationMs, condition, conditionLabel, testingLevel } = input;

  const paraStats  = allStats.filter(s => !s.aoi.type || s.aoi.type === 'paragraph');
  const imgStats   = allStats.filter(s => s.aoi.type === 'image');
  const tblStats   = allStats.filter(s => s.aoi.type === 'table');

  // ── Page level ─────────────────────────────────────────────────────────────
  // Positive = page was visited (any paragraph on it received ≥1 fixation).
  // GT positive = any paragraph on that page was confirmed read by user.
  const pageItems: { gazePositive: boolean; gtPositive: boolean }[] = [];
  for (let pi = 0; pi < pageCount; pi++) {
    const onPage = paraStats.filter(s => s.aoi.pageIndex === pi);
    if (onPage.length === 0) continue;
    pageItems.push({
      gazePositive: onPage.some(s => s.aoi.fixationCount > 0),
      gtPositive:   onPage.some(s => groundTruth.get(s.aoi.id) === true),
    });
  }

  // ── Paragraph level — TWO thresholds ───────────────────────────────────────
  // Threshold 1: "read" = coverage ratio ≥ 0.4 (40% of expected dwell time).
  // Threshold 2: "visited" = coverage ratio ≥ 0.1 (any meaningful engagement).
  const paraItemsRead = paraStats.map(s => ({
    gazePositive: s.status === 'read',
    gtPositive: groundTruth.get(s.aoi.id) === true,
  }));
  const paraItemsVisited = paraStats.map(s => ({
    gazePositive: s.status !== 'missed',
    gtPositive: groundTruth.get(s.aoi.id) === true,
  }));

  // ── Word level ──────────────────────────────────────────────────────────────
  // Use all spans tracked in wordToAOI (complete set — fixated AND non-fixated).
  // Gaze positive = span received ≥1 fixation (present in wordDwellMap with hitCount > 0).
  // GT positive = parent AOI was confirmed read by user.
  // This measures: "of all words in confirmed-read paragraphs, what fraction did gaze detect?"
  const wordItems: { gazePositive: boolean; gtPositive: boolean }[] = [];
  for (const [spanId, aoiId] of wordToAOI) {
    const dwell = wordDwellMap.get(spanId);
    wordItems.push({
      gazePositive: dwell !== undefined && dwell.hitCount > 0,
      gtPositive: groundTruth.get(aoiId) === true,
    });
  }

  // ── Image level ────────────────────────────────────────────────────────────
  const imgItems = imgStats.map(s => ({
    gazePositive: s.aoi.fixationCount > 0,
    gtPositive: groundTruth.get(s.aoi.id) === true,
  }));

  // ── Table level ────────────────────────────────────────────────────────────
  const tblItems = tblStats.map(s => ({
    gazePositive: s.aoi.fixationCount > 0,
    gtPositive: groundTruth.get(s.aoi.id) === true,
  }));

  const rows: AccuracyRow[] = [
    buildRow('page',      'Page Visit Detection',
      'Did gaze correctly identify which pages you visited?',
      pageItems),
    buildRow('paragraph', 'Paragraph Read (≥40% dwell)',
      'Did gaze correctly classify paragraphs as fully read (≥40% of expected reading time)?',
      paraItemsRead),
    buildRow('paragraph', 'Paragraph Visited (≥10% dwell)',
      'Did gaze detect any meaningful engagement with paragraphs (at least a brief look)?',
      paraItemsVisited),
    buildRow('word',      'Word-Level Fixation Coverage',
      'Of words in confirmed-read paragraphs, what fraction received at least one fixation?',
      wordItems),
    buildRow('image',     'Figure / Image View Detection',
      'Did gaze correctly detect when you looked at figures or images?',
      imgItems),
    buildRow('table',     'Table View Detection',
      'Did gaze correctly detect when you looked at data tables?',
      tblItems),
  ];

  return {
    rows,
    condition,
    conditionLabel,
    testingLevel,
    sessionDurationMs,
    totalParas: paraStats.length,
    totalWords: wordToAOI.size,
    totalImages: imgStats.length,
    totalTables: tblStats.length,
    generatedAt: Date.now(),
  };
}

// Export accuracy report as CSV
export function exportAccuracyCSV(report: AccuracyReport): string {
  const header = 'Level,Label,Total,Gaze Positive,GT Positive,TP,FP,FN,TN,Precision,Recall,F1,Accuracy';
  const rows = report.rows.map(r =>
    [
      r.level,
      `"${r.label}"`,
      r.total,
      r.gazePositive,
      r.gtPositive,
      r.tp, r.fp, r.fn, r.tn,
      r.precision.toFixed(4),
      r.recall.toFixed(4),
      r.f1.toFixed(4),
      r.accuracy.toFixed(4),
    ].join(',')
  );
  const meta = [
    `# Blind Spot Gaze Accuracy Report`,
    `# Generated: ${new Date(report.generatedAt).toISOString()}`,
    `# Detection condition: ${report.conditionLabel} (${report.condition})`,
    `# Session duration: ${(report.sessionDurationMs / 1000).toFixed(1)}s`,
    `# Total paragraphs: ${report.totalParas}`,
    `# Total word spans: ${report.totalWords}`,
    `# Images detected: ${report.totalImages}`,
    `# Tables detected: ${report.totalTables}`,
    '',
  ].join('\n');
  return meta + header + '\n' + rows.join('\n');
}

// Export as JSON for external analysis
export function exportAccuracyJSON(report: AccuracyReport): string {
  return JSON.stringify(report, null, 2);
}
