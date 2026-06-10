import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, Upload, Crosshair, RefreshCcw, BookOpen, FileText } from 'lucide-react';
import { FixationDetector } from './fixationDetector';

// ── PDF.js wired via CDN script in index.html ─────────────────────────
const pdfjsLib = (window as any).pdfjsLib;
pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

declare global {
  interface Window {
    webgazer: {
      setGazeListener: (cb: ((d: { x: number; y: number } | null, e: Event) => void) | null) => any;
      clearData: () => void;
      begin: () => Promise<void>;
      showPredictionPoints: (v: boolean) => any;
      showVideoPreview: (v: boolean) => any;
      showVideo: (v: boolean) => any;
      showFaceOverlay: (v: boolean) => any;
      showFaceFeedbackBox: (v: boolean) => any;
      pause: () => any;
      removeMouseEventListeners: () => any;
      addMouseEventListeners: () => any;
      recordScreenPosition: (x: number, y: number, eventType?: string) => any;
    };
  }
}

// ── Paragraph AOI — pre-detected at PDF load time ────────────────────
export interface ParagraphAOI {
  id: string;           // "p{pageIndex}-b{blockIdx}"
  pageIndex: number;    // 0-based
  paraIndex: number;    // 0-based within page
  column: 0 | 1;        // which column (always 0 for single-column pages)
  text: string;
  firstLines: string;   // first ~120 chars for display
  wordCount: number;
  rawRect: { top: number; bot: number; left: number; right: number };
  rect: () => DOMRect;
}

// ── Per-page layout metadata (set at load time, read at runtime) ──────
interface PageLayout {
  isTwoColumn: boolean;
  colSplitX: number;    // page-relative X of column boundary (0 if single-column)
  lineYs: number[];     // sorted Y centres of every text line (page-relative)
  lineHalfH: number;    // half the median line height — snap radius
}

// ── Per-page rendered data ────────────────────────────────────────────
interface SpanItem {
  el: HTMLSpanElement;
  str: string;
}

interface PageRec {
  wrap: HTMLDivElement;
  pageIndex: number;
  zoom: number;
  spans: SpanItem[];
}

// ── Calibration grid — 5×5 = 25 training points ──────────────────────
const CALIB_FRACTIONS: [number, number][] = [
  [0.1,0.1],[0.3,0.1],[0.5,0.1],[0.7,0.1],[0.9,0.1],
  [0.1,0.3],[0.3,0.3],[0.5,0.3],[0.7,0.3],[0.9,0.3],
  [0.1,0.5],[0.3,0.5],[0.5,0.5],[0.7,0.5],[0.9,0.5],
  [0.1,0.7],[0.3,0.7],[0.5,0.7],[0.7,0.7],[0.9,0.7],
  [0.1,0.9],[0.3,0.9],[0.5,0.9],[0.7,0.9],[0.9,0.9],
];
const VALID_FRACTIONS: [number, number][] = [
  [0.2,0.2],[0.8,0.2],[0.5,0.5],[0.2,0.8],[0.8,0.8],
];
const CALIB_TOTAL = CALIB_FRACTIONS.length;
const VALID_TOTAL = VALID_FRACTIONS.length;
const DOT_MAX_R = 20;
const DOT_MIN_R = 4;

// ── 4-state Kalman filter for gaze smoothing ─────────────────────────
class GazeKalman {
  private x = [0, 0, 0, 0];
  private P = [1e4,0,0,0, 0,1e4,0,0, 0,0,1e2,0, 0,0,0,1e2];
  private initialized = false;
  private readonly dt = 1 / 30;
  private readonly Q = [0.1,0,0,0, 0,0.1,0,0, 0,0,0.01,0, 0,0,0,0.01];
  private readonly R = 90000;

  reset() { this.initialized = false; }

  update(mx: number, my: number): [number, number] {
    if (!this.initialized) {
      this.x = [mx, my, 0, 0];
      this.initialized = true;
      return [mx, my];
    }
    const dt = this.dt;
    const px = this.x[0] + dt * this.x[2];
    const py = this.x[1] + dt * this.x[3];
    const pvx = this.x[2];
    const pvy = this.x[3];
    this.x = [px, py, pvx, pvy];
    const P = this.P;
    const Q = this.Q;
    const p00 = P[0] + dt*P[8] + dt*(P[2] + dt*P[10]) + Q[0];
    const p01 = P[1] + dt*P[9] + dt*(P[3] + dt*P[11]);
    const p02 = P[2] + dt*P[10] + Q[2];
    const p03 = P[3] + dt*P[11];
    const p10 = P[4] + dt*P[12] + dt*(P[6] + dt*P[14]);
    const p11 = P[5] + dt*P[13] + dt*(P[7] + dt*P[15]) + Q[5];
    const p12 = P[6] + dt*P[14];
    const p13 = P[7] + dt*P[15] + Q[7];
    const p20 = P[8] + dt*P[10] + Q[8];
    const p21 = P[9] + dt*P[11];
    const p22 = P[10] + Q[10];
    const p23 = P[11];
    const p30 = P[12] + dt*P[14];
    const p31 = P[13] + dt*P[15];
    const p32 = P[14];
    const p33 = P[15] + Q[15];
    this.P = [p00,p01,p02,p03, p10,p11,p12,p13, p20,p21,p22,p23, p30,p31,p32,p33];
    const innX = mx - this.x[0];
    const innY = my - this.x[1];
    const S00 = this.P[0] + this.R;
    const S11 = this.P[5] + this.R;
    const k0 = this.P[0] / S00;
    const k1 = this.P[1] / S11;
    const k2 = this.P[4] / S00;
    const k3 = this.P[5] / S11;
    const k4 = this.P[8] / S00;
    const k5 = this.P[9] / S11;
    const k6 = this.P[12]/ S00;
    const k7 = this.P[13]/ S11;
    this.x[0] += k0*innX + k1*innY;
    this.x[1] += k2*innX + k3*innY;
    this.x[2] += k4*innX + k5*innY;
    this.x[3] += k6*innX + k7*innY;
    const _P = this.P;
    this.P = [
      _P[0]-k0*_P[0]-k1*_P[4], _P[1]-k0*_P[1]-k1*_P[5], _P[2]-k0*_P[2]-k1*_P[6], _P[3]-k0*_P[3]-k1*_P[7],
      _P[4]-k2*_P[0]-k3*_P[4], _P[5]-k2*_P[1]-k3*_P[5], _P[6]-k2*_P[2]-k3*_P[6], _P[7]-k2*_P[3]-k3*_P[7],
      _P[8]-k4*_P[0]-k5*_P[4], _P[9]-k4*_P[1]-k5*_P[5], _P[10]-k4*_P[2]-k5*_P[6],_P[11]-k4*_P[3]-k5*_P[7],
      _P[12]-k6*_P[0]-k7*_P[4],_P[13]-k6*_P[1]-k7*_P[5],_P[14]-k6*_P[2]-k7*_P[6],_P[15]-k6*_P[3]-k7*_P[7],
    ];
    return [this.x[0], this.x[1]];
  }
}

// ── CalibDot ─────────────────────────────────────────────────────────
interface CalibDotProps {
  x: number; y: number;
  isValidating: boolean;
  smoothX: React.MutableRefObject<number>;
  smoothY: React.MutableRefObject<number>;
  onComplete: (gazeX: number, gazeY: number) => void;
}
function CalibDot({ x, y, isValidating, smoothX, smoothY, onComplete }: CalibDotProps) {
  const doneRef = useRef(false);
  const gazeBufRef = useRef<{gx: number; gy: number}[]>([]);

  useEffect(() => {
    gazeBufRef.current = [];
    const id = setInterval(() => {
      const gx = smoothX.current; const gy = smoothY.current;
      if (gx >= 0 && gy >= 0) gazeBufRef.current.push({ gx, gy });
      if (gazeBufRef.current.length > 45) gazeBufRef.current.shift();
    }, 33);
    return () => clearInterval(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleClick = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (isValidating && gazeBufRef.current.length >= 5) {
      const n = gazeBufRef.current.length;
      onComplete(
        gazeBufRef.current.reduce((s,p) => s + p.gx, 0) / n,
        gazeBufRef.current.reduce((s,p) => s + p.gy, 0) / n,
      );
    } else {
      onComplete(smoothX.current, smoothY.current);
    }
  };

  const hitR = DOT_MAX_R + 20;
  return (
    <div
      style={{ position:'fixed', left:x-hitR, top:y-hitR, width:hitR*2, height:hitR*2, cursor:'pointer', zIndex:10001 }}
      onClick={handleClick}
    />
  );
}

// ── Text cleaning ─────────────────────────────────────────────────────
function cleanText(raw: string): string {
  return raw
    .replace(/-\s+([a-z])/g, '$1')
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/\bdoi:\s*\S+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^\s*[,.\-–·•]+\s*/g, '')
    .trim();
}

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [trackerActive, setTrackerActive] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [calibPts, setCalibPts] = useState(0);
  const [calibPhase, setCalibPhase] = useState<'training'|'validating'|'done'>('training');
  const [validErrors, setValidErrors] = useState<number[]>([]);
  const validOffsetsRef = useRef<{dx: number; dy: number}[]>([]);
  const [sessionActive, setSessionActive] = useState(false);
  const sessionActiveRef = useRef(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [faceStatus, setFaceStatus] = useState('–');
  const [pageCount, setPageCount] = useState(0);

  // ── Live detection state ───────────────────────────────────────────
  const [activePage, setActivePage] = useState<number | null>(null);   // 1-based
  const [activePara, setActivePara] = useState<ParagraphAOI | null>(null);

  // ── Refs ───────────────────────────────────────────────────────────
  const pdfInnerRef = useRef<HTMLDivElement>(null);
  const pdfScrollRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<PageRec[]>([]);

  // paragraphMap: pageIndex → sorted array of ParagraphAOIs (built at load time)
  const paragraphMapRef = useRef<Map<number, ParagraphAOI[]>>(new Map());
  // layoutMap: pageIndex → PageLayout (column structure + line positions)
  const layoutMapRef = useRef<Map<number, PageLayout>>(new Map());
  // flat list for cross-page lookups
  const allParasRef = useRef<ParagraphAOI[]>([]);

  // ── Column continuity state ───────────────────────────────────────
  // Tracks which column the reader is currently in per page.
  // Only switches column after gaze X is past the midpoint for COLUMN_SWITCH_MS.
  const activeColumnRef = useRef<0 | 1>(0);
  const columnCandidateRef = useRef<0 | 1>(0);
  const columnCandSinceRef = useRef<number>(0);
  const COLUMN_SWITCH_MS = 400;

  const isCalibrating = useRef(false);
  const smoothX = useRef(-1);
  const smoothY = useRef(-1);
  const gazeKalman = useRef(new GazeKalman());
  const biasCorrX = useRef(0);
  const biasCorrY = useRef(0);
  const dotHideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fixDetRef = useRef<FixationDetector | null>(null);
  const onGazeRef = useRef<((data: { x: number; y: number } | null, e?: Event) => void) | null>(null);
  const webgazerStarted = useRef(false);
  const webgazerStarting = useRef(false);
  const webgazerRetryCount = useRef(0);

  // Active paragraph ref (for callbacks that can't capture state)
  const activeParaRef = useRef<ParagraphAOI | null>(null);
  const activePageRef = useRef<number | null>(null);

  // Hysteresis: candidate must lead for STABILITY_MS before committing
  const STABILITY_MS = 250;
  const candidateParaRef = useRef<ParagraphAOI | null>(null);
  const candidateSinceRef = useRef<number>(0);

  // Amber highlight state
  const amberSpanRef = useRef<HTMLSpanElement | null>(null);
  const amberCandRef = useRef<HTMLSpanElement | null>(null);
  const amberCandSince = useRef<number>(0);
  const AMBER_DEBOUNCE_MS = 80;

  // Paragraph outline ring element (absolutely positioned div drawn over the active paragraph)
  const paraRingRef = useRef<HTMLDivElement | null>(null);

  // Scroll suppression
  const isScrollingRef = useRef(false);
  const scrollSuppressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Build paragraph map from a rendered page ──────────────────────
  function buildParagraphsForPage(
    pageIndex: number,
    wrap: HTMLDivElement,
  ): { paras: ParagraphAOI[]; layout: PageLayout } {
    const EMPTY_LAYOUT: PageLayout = { isTwoColumn: false, colSplitX: 0, lineYs: [], lineHalfH: 16 };
    // Build from spans already in the DOM — positions come from the viewport transform
    const spans = Array.from(wrap.querySelectorAll<HTMLSpanElement>('.tLayer span'));
    if (spans.length === 0) return { paras: [], layout: EMPTY_LAYOUT };

    interface SBox { top: number; bot: number; left: number; right: number; str: string }
    const domBoxes: SBox[] = spans.map(s => ({
      top:   parseFloat(s.style.top)    || 0,
      bot:   (parseFloat(s.style.top)   || 0) + (parseFloat(s.style.height) || 10),
      left:  parseFloat(s.style.left)   || 0,
      right: (parseFloat(s.style.left)  || 0) + (parseFloat(s.style.width)  || 5),
      str:   s.textContent ?? '',
    })).filter(b => b.right > b.left && b.bot > b.top && b.str.trim());

    if (domBoxes.length === 0) return { paras: [], layout: EMPTY_LAYOUT };

    // Use the vp dimensions baked into the wrap's inline style (reliable even before layout)
    const pageW = parseFloat(wrap.style.width) || wrap.offsetWidth || 800;
    const pageH = parseFloat(wrap.style.height) || wrap.offsetHeight || 1000;

    // Median span height — used to calibrate line clustering
    const heights = domBoxes.map(b => b.bot - b.top).sort((a, b) => a - b);
    const medH = heights[Math.floor(heights.length / 2)] || 12;

    // Step 1: cluster word-spans into lines by shared top (within lineThresh).
    // Word spans on the same line have nearly identical `top` values.
    const lineThresh = medH * 0.5;

    interface Line { top: number; bot: number; left: number; right: number; texts: string[] }
    const allLines: Line[] = [];
    for (const b of [...domBoxes].sort((a, bb) => a.top - bb.top)) {
      const existing = allLines.find(l => Math.abs(l.top - b.top) < lineThresh);
      if (existing) {
        existing.texts.push(b.str);
        existing.top   = Math.min(existing.top, b.top);
        existing.bot   = Math.max(existing.bot, b.bot);
        existing.left  = Math.min(existing.left, b.left);
        existing.right = Math.max(existing.right, b.right);
      } else {
        allLines.push({ top: b.top, bot: b.bot, left: b.left, right: b.right, texts: [b.str] });
      }
    }
    allLines.sort((a, b) => a.top - b.top);

    // Line height = median gap between consecutive line tops (more reliable than span height)
    let lineH = medH;
    if (allLines.length >= 2) {
      const gaps = [];
      for (let i = 1; i < allLines.length; i++) gaps.push(allLines[i].top - allLines[i-1].top);
      gaps.sort((a, b) => a - b);
      lineH = gaps[Math.floor(gaps.length / 2)] || medH;
    }

    // A paragraph break = gap between line bottom and next line top > 40% of lineH.
    // Within a paragraph, lines are typically 0–4px apart after accounting for line height.
    // Between paragraphs there's visible whitespace (usually > 0.4 × lineH).
    const paraGap = lineH * 0.4;

    // Column detection — done on lines, not raw word spans
    const midZoneL = pageW * 0.35;
    const midZoneR = pageW * 0.65;
    const midLineItems = allLines.filter(l => l.left > midZoneL && l.left < midZoneR);
    const isTwoColumn = midLineItems.length < allLines.length * 0.08;
    const colSplit = isTwoColumn ? pageW * 0.5 : pageW;

    const leftLines  = isTwoColumn ? allLines.filter(l => l.left < colSplit) : allLines;
    const rightLines = isTwoColumn ? allLines.filter(l => l.left >= colSplit) : [];
    const colGroups  = isTwoColumn ? [leftLines, rightLines] : [allLines];

    interface Block { top: number; bot: number; left: number; right: number; texts: string[] }
    const allBlocks: Block[] = [];

    for (const colLines of colGroups) {
      if (colLines.length === 0) continue;

      const blocks: Block[] = [];
      for (const ln of colLines) {
        const last = blocks[blocks.length - 1];
        // Gap = space between the bottom of the previous line and the top of this one
        const gap = last ? ln.top - last.bot : Infinity;
        if (last && gap <= paraGap) {
          last.texts.push(...ln.texts);
          last.bot   = Math.max(last.bot, ln.bot);
          last.left  = Math.min(last.left, ln.left);
          last.right = Math.max(last.right, ln.right);
        } else {
          blocks.push({ top: ln.top, bot: ln.bot, left: ln.left, right: ln.right, texts: [...ln.texts] });
        }
      }
      allBlocks.push(...blocks);
    }

    // Cap oversized blocks (using lineH — the actual rendered line spacing)
    const MAX_BLOCK_H = lineH * 10;
    const CHUNK_H = lineH * 5;
    const cappedBlocks: Block[] = [];
    for (const b of allBlocks) {
      if (b.bot - b.top <= MAX_BLOCK_H) {
        cappedBlocks.push(b);
      } else {
        let sliceTop = b.top;
        while (sliceTop < b.bot) {
          const sliceBot = Math.min(sliceTop + CHUNK_H, b.bot);
          cappedBlocks.push({ top: sliceTop, bot: sliceBot, left: b.left, right: b.right, texts: b.texts });
          sliceTop = sliceBot;
        }
      }
    }

    cappedBlocks.sort((a, b) => a.top !== b.top ? a.top - b.top : a.left - b.left);

    // Filter out page margins (headers/footers/page numbers) and pure-noise blocks
    const filtered = cappedBlocks.filter(b => {
      const inMargin = b.bot < pageH * 0.06 || b.top > pageH * 0.94;
      const rawText = b.texts.join(' ');
      const wc = rawText.split(/\s+/).filter(Boolean).length;
      if (inMargin && wc < 15) return false;
      if (/^\s*[\d\s\-–·•]+\s*$/.test(rawText)) return false;
      return true;
    });

    // Build line Y centres for line-snap correction (page-relative)
    const lineYs = allLines.map(l => (l.top + l.bot) / 2).sort((a, b) => a - b);
    const lineHalfH = lineH * 0.6;

    const layout: PageLayout = { isTwoColumn, colSplitX: isTwoColumn ? colSplit : 0, lineYs, lineHalfH };

    console.log(`[Para] p${pageIndex}: lineH=${Math.round(lineH)}px paraGap=${Math.round(paraGap)}px twoCol=${isTwoColumn} lines=${allLines.length} blocks=${filtered.length}`);

    // Build ParagraphAOI objects, tagging each with its column
    let paraIdx = 0;
    const paras: ParagraphAOI[] = [];
    for (const b of filtered) {
      const text = cleanText(b.texts.join(' '));
      const wordCount = text.split(/\s+/).filter(Boolean).length;
      if (wordCount < 5) continue;

      const column: 0 | 1 = (isTwoColumn && b.left >= colSplit) ? 1 : 0;
      const rawRect = { top: b.top, bot: b.bot, left: b.left, right: b.right };
      const firstLines = text.length > 120 ? text.slice(0, 120) + '…' : text;

      paras.push({
        id: `p${pageIndex}-b${paraIdx}`,
        pageIndex,
        paraIndex: paraIdx,
        column,
        text,
        firstLines,
        wordCount,
        rawRect,
        rect: () => {
          const wr = wrap.getBoundingClientRect();
          return new DOMRect(wr.left + b.left, wr.top + b.top, b.right - b.left, b.bot - b.top);
        },
      });
      paraIdx++;
    }

    return { paras, layout };
  }

  // ── Load PDF ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!file) return;

    const load = async () => {
      setPdfLoading(true);
      setSessionActive(false); sessionActiveRef.current = false;
      paragraphMapRef.current = new Map();
      layoutMapRef.current = new Map();
      allParasRef.current = [];
      pagesRef.current = [];
      setActivePage(null);
      setActivePara(null);
      activeParaRef.current = null;
      activePageRef.current = null;
      setPageCount(0);

      const inner = pdfInnerRef.current;
      if (inner) inner.innerHTML = '';

      try {
        const buf = await file.arrayBuffer();
        const doc = await pdfjsLib.getDocument({ data: buf }).promise;
        const zoom = 1.5;
        setPageCount(doc.numPages);

        for (let i = 1; i <= doc.numPages; i++) {
          const pageIndex = i - 1;
          const page = await doc.getPage(i);
          const vp = page.getViewport({ scale: zoom });

          const wrap = document.createElement('div');
          wrap.className = 'pWrap';
          wrap.style.cssText = `width:${vp.width}px;height:${vp.height}px;position:relative;`;

          const DPR = window.devicePixelRatio || 1;
          const canvas = document.createElement('canvas');
          canvas.width = vp.width * DPR;
          canvas.height = vp.height * DPR;
          canvas.style.cssText = `width:${vp.width}px;height:${vp.height}px;display:block;`;
          const ctx = canvas.getContext('2d')!;
          ctx.scale(DPR, DPR);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;

          // Text layer — word spans for amber highlight + paragraph detection
          const tLayer = document.createElement('div');
          tLayer.className = 'tLayer';
          tLayer.style.cssText = `width:${vp.width}px;height:${vp.height}px;position:absolute;top:0;left:0;pointer-events:none;`;

          const tc = await page.getTextContent().catch(() => ({ items: [] as any[] }));
          const pageSpans: SpanItem[] = [];

          for (const item of tc.items) {
            if (!('str' in item) || !(item as any).str.trim()) continue;
            const it = item as any;
            const tx = pdfjsLib.Util.transform(vp.transform, it.transform);
            const [a, b, c, d, x, y] = tx;
            const h = it.height > 0 ? it.height * Math.sqrt(c*c + d*d) : Math.abs(d) * 1.1;
            const totalW = it.width * Math.sqrt(a*a + b*b);
            const ang = Math.atan2(b, a);
            const raw = it.str as string;
            const baseTop = y - h;

            // Split into individual word spans for per-word amber highlight
            const wordRe = /\S+/g;
            let wm: RegExpExecArray | null;
            while ((wm = wordRe.exec(raw)) !== null) {
              const wordText = wm[0];
              const wordLeft = x + totalW * wm.index / raw.length;
              const wordW = Math.max(5, totalW * wordText.length / raw.length);
              const span = document.createElement('span');
              span.textContent = wordText;
              span.style.cssText = `left:${wordLeft}px;top:${baseTop}px;width:${wordW}px;height:${h}px;font-size:${Math.abs(d)}px;`;
              if (ang) span.style.transform = `rotate(${ang}rad)`;
              tLayer.appendChild(span);
              pageSpans.push({ el: span, str: wordText });
            }
          }

          wrap.appendChild(canvas);
          wrap.appendChild(tLayer);
          inner?.appendChild(wrap);

          pagesRef.current.push({ wrap, pageIndex, zoom, spans: pageSpans });

          // Build paragraph map + layout for this page now that spans are in the DOM
          const { paras, layout } = buildParagraphsForPage(pageIndex, wrap);
          paragraphMapRef.current.set(pageIndex, paras);
          layoutMapRef.current.set(pageIndex, layout);
          allParasRef.current.push(...paras);

          console.log(`Page ${i}: ${paras.length} paragraphs detected`);
        }
      } catch (err) {
        console.error('PDF load error:', err);
      }
      setPdfLoading(false);
    };

    load();
  }, [file]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Detect which page the gaze is on ─────────────────────────────
  function detectActivePage(gy: number): number | null {
    let best: number | null = null;
    let bestDist = Infinity;
    for (const page of pagesRef.current) {
      const wr = page.wrap.getBoundingClientRect();
      if (wr.width === 0 || wr.height === 0) continue;
      const cy = (wr.top + wr.bottom) / 2;
      // If gaze is inside the page vertically, it wins immediately
      if (gy >= wr.top && gy <= wr.bottom) return page.pageIndex;
      const dist = Math.abs(gy - cy);
      if (dist < bestDist) { bestDist = dist; best = page.pageIndex; }
    }
    return best;
  }

  // ── Detect which paragraph on a page the gaze is on ──────────────
  function detectActivePara(pageIndex: number, gx: number, gy: number): ParagraphAOI | null {
    const paras = paragraphMapRef.current.get(pageIndex);
    const layout = layoutMapRef.current.get(pageIndex);
    if (!paras || paras.length === 0) return null;

    const page = pagesRef.current.find(p => p.pageIndex === pageIndex);
    if (!page) return null;

    const wr = page.wrap.getBoundingClientRect();
    const relX = gx - wr.left;
    const relY = gy - wr.top;

    // ── Column continuity (two-column pages only) ─────────────────
    // Determine which column gaze is currently in. Only switch columns
    // after gaze X has been clearly on the other side for COLUMN_SWITCH_MS.
    let activeCol: 0 | 1 = activeColumnRef.current;
    if (layout?.isTwoColumn && layout.colSplitX > 0) {
      const gazeCol: 0 | 1 = relX >= layout.colSplitX ? 1 : 0;
      const now = Date.now();
      if (gazeCol !== columnCandidateRef.current) {
        columnCandidateRef.current = gazeCol;
        columnCandSinceRef.current = now;
      } else if (gazeCol !== activeColumnRef.current &&
                 now - columnCandSinceRef.current >= COLUMN_SWITCH_MS) {
        activeColumnRef.current = gazeCol;
      }
      activeCol = activeColumnRef.current;
    }

    // Filter to current column only (on two-column pages)
    const columnParas = (layout?.isTwoColumn)
      ? paras.filter(p => p.column === activeCol)
      : paras;
    const candidates = columnParas.length > 0 ? columnParas : paras;

    // First: exact hit inside a paragraph's rawRect (with small X tolerance)
    for (const para of candidates) {
      const rr = para.rawRect;
      if (relX >= rr.left - 20 && relX <= rr.right + 20 &&
          relY >= rr.top        && relY <= rr.bot) {
        return para;
      }
    }

    // Fallback: nearest by Y (heavily weighted) within the active column
    let best: ParagraphAOI | null = null;
    let bestDist = Infinity;
    for (const para of candidates) {
      const rr = para.rawRect;
      const cy = (rr.top + rr.bot) / 2;
      const cx = (rr.left + rr.right) / 2;
      const dy = Math.abs(relY - cy);
      const dx = Math.abs(relX - cx) * 0.08;
      const dist = dy + dx;
      if (dist < bestDist) { bestDist = dist; best = para; }
    }
    return best;
  }

  // ── Amber word highlight ──────────────────────────────────────────
  function updateTextHighlight(gx: number, gy: number) {
    const now = Date.now();
    const visible: { el: HTMLSpanElement; str: string; r: DOMRect }[] = [];
    for (const page of pagesRef.current) {
      for (const { el, str } of page.spans) {
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) continue;
        if (r.width < 2 || r.height < 2) continue;
        visible.push({ el, str, r });
      }
    }
    if (!visible.length) return;

    // Find nearest span: Y heavily weighted (line-snap behaviour)
    let best = visible[0];
    let bestScore = Infinity;
    // Step 1: find the nearest line by Y
    let closestLineCy = 0, closestDy = Infinity;
    for (const { r } of visible) {
      const cy = (r.top + r.bottom) / 2;
      const dy = Math.abs(gy - cy);
      if (dy < closestDy) { closestDy = dy; closestLineCy = cy; }
    }
    // Step 2: among spans on that line, pick nearest by X
    const LINE_HALF = 16;
    const onLine = visible.filter(({ r }) => Math.abs((r.top + r.bottom) / 2 - closestLineCy) <= LINE_HALF);
    if (onLine.length) {
      best = onLine.reduce((b, s) => {
        const dx = Math.abs(gx - (s.r.left + s.r.right) / 2);
        const bd = Math.abs(gx - (b.r.left + b.r.right) / 2);
        return dx < bd ? s : b;
      });
      bestScore = 0;
    }

    // Amber debounce — prevent flicker on boundary crossings
    const candidateEl = best.el;
    const currentEl = amberSpanRef.current;
    let committed: typeof best;
    if (currentEl === candidateEl) {
      committed = best;
    } else if (amberCandRef.current === candidateEl) {
      if (now - amberCandSince.current >= AMBER_DEBOUNCE_MS) {
        committed = best;
        amberSpanRef.current = candidateEl;
        amberCandRef.current = null;
      } else {
        const prev = visible.find(s => s.el === currentEl);
        committed = prev ?? best;
      }
    } else {
      amberCandRef.current = candidateEl;
      amberCandSince.current = now;
      const prev = visible.find(s => s.el === currentEl);
      committed = prev ?? best;
    }
    amberSpanRef.current = committed.el;

    // Apply highlight class
    for (const { el } of visible) {
      if (el.classList.contains('hit') && el !== committed.el) el.classList.remove('hit');
    }
    if (!committed.el.classList.contains('hit')) committed.el.classList.add('hit');
  }

  // ── Paragraph outline ring ────────────────────────────────────────
  function updateParaRing(para: ParagraphAOI | null) {
    if (!para) {
      if (paraRingRef.current) paraRingRef.current.style.display = 'none';
      return;
    }
    const page = pagesRef.current.find(p => p.pageIndex === para.pageIndex);
    if (!page) return;

    // Create ring element once
    if (!paraRingRef.current) {
      const ring = document.createElement('div');
      ring.className = 'paraRing';
      ring.style.cssText = `
        position: fixed;
        pointer-events: none;
        z-index: 9998;
        border-radius: 4px;
        border: 2px solid rgba(234,179,8,0.7);
        box-shadow: 0 0 0 3px rgba(234,179,8,0.12), inset 0 0 12px rgba(234,179,8,0.06);
        transition: all 0.15s ease;
      `;
      document.body.appendChild(ring);
      paraRingRef.current = ring;
    }

    const wr = page.wrap.getBoundingClientRect();
    const rr = para.rawRect;
    const ring = paraRingRef.current;
    ring.style.display = 'block';
    ring.style.left   = `${wr.left + rr.left - 4}px`;
    ring.style.top    = `${wr.top  + rr.top  - 4}px`;
    ring.style.width  = `${rr.right - rr.left + 8}px`;
    ring.style.height = `${rr.bot   - rr.top  + 8}px`;
  }

  // ── Main detection: called on every gaze frame ────────────────────
  function detectFromGaze(gx: number, gy: number) {
    if (!sessionActiveRef.current || isCalibrating.current || isScrollingRef.current) return;

    // Always update amber highlight every frame
    updateTextHighlight(gx, gy);

    // Always reposition the ring every frame — page scrolls so fixed coords drift
    updateParaRing(activeParaRef.current);

    const pageIdx = detectActivePage(gy);
    if (pageIdx === null) return;

    const para = detectActivePara(pageIdx, gx, gy);

    // Update active page immediately; reset column continuity on page change
    if (pageIdx + 1 !== activePageRef.current) {
      activePageRef.current = pageIdx + 1;
      setActivePage(pageIdx + 1);
      activeColumnRef.current = 0;
      columnCandidateRef.current = 0;
      columnCandSinceRef.current = 0;
    }

    // Hysteresis gate — candidate must lead for STABILITY_MS before committing
    const now = Date.now();
    if (para?.id !== candidateParaRef.current?.id) {
      candidateParaRef.current = para;
      candidateSinceRef.current = now;
      return;
    }
    if ((now - candidateSinceRef.current) >= STABILITY_MS && para?.id !== activeParaRef.current?.id) {
      activeParaRef.current = para;
      setActivePara(para);
      // Ring will reposition next frame via the updateParaRing call above
    }
  }

  // ── Line-snap: snap gaze Y to nearest text line on visible pages ──
  // This is the single biggest fix for vertical drift. We know exactly
  // where every text line is — if gaze lands within lineHalfH of a line,
  // snap Y to that line's centre. Drift of up to half a line height is
  // silently corrected every frame with zero user interaction required.
  function lineSnapY(gy: number): number {
    let bestY = gy;
    let bestDist = Infinity;
    for (const page of pagesRef.current) {
      const layout = layoutMapRef.current.get(page.pageIndex);
      if (!layout || layout.lineYs.length === 0) continue;
      const wr = page.wrap.getBoundingClientRect();
      if (wr.bottom < 0 || wr.top > window.innerHeight) continue;
      for (const lineY of layout.lineYs) {
        const screenY = wr.top + lineY;
        const dist = Math.abs(gy - screenY);
        if (dist < bestDist && dist <= layout.lineHalfH * 2) {
          bestDist = dist;
          bestY = screenY;
        }
      }
    }
    return bestY;
  }

  // ── Gaze listener ─────────────────────────────────────────────────
  const onGaze = useCallback((data: { x: number; y: number } | null) => {
    setFaceStatus(data ? 'Detected' : 'Not Found');
    if (!data) return;

    const [gxRaw, gyRaw] = gazeKalman.current.update(data.x, data.y);
    // Bias correction
    const gxBias = gxRaw + biasCorrX.current;
    const gyBias = gyRaw + biasCorrY.current;
    // Line-snap: during a session, snap Y to the nearest text line
    const gx = gxBias;
    const gy = (sessionActiveRef.current && !isCalibrating.current)
      ? lineSnapY(gyBias)
      : gyBias;

    smoothX.current = gx;
    smoothY.current = gy;

    fixDetRef.current?.addPoint({ x: gx, y: gy, t: Date.now() });

    if (dotRef.current) {
      dotRef.current.style.left = `${gx}px`;
      dotRef.current.style.top  = `${gy}px`;
      const showDot = isCalibrating.current || !sessionActiveRef.current;
      dotRef.current.style.display = showDot ? 'block' : 'none';
      if (showDot) {
        if (dotHideTimer.current) clearTimeout(dotHideTimer.current);
        dotHideTimer.current = setTimeout(() => {
          if (dotRef.current) dotRef.current.style.display = 'none';
        }, 300);
      }
    }

    if (sessionActiveRef.current && !isCalibrating.current) {
      detectFromGaze(gx, gy);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  onGazeRef.current = onGaze;

  function suppressWebGazerUI() {
    if (document.getElementById('_wghide')) return;
    const s = document.createElement('style');
    s.id = '_wghide';
    s.textContent = '#webgazerVideoContainer,#webgazerFaceOverlay,#webgazerFaceFeedbackBox{display:none!important}';
    document.head.appendChild(s);
  }

  // ── Start eye tracking ────────────────────────────────────────────
  const startTracking = useCallback(() => {
    if (!window.webgazer) { alert('WebGazer not loaded — check your connection and refresh.'); return; }
    suppressWebGazerUI();
    setCameraError(null);

    smoothX.current = -1;
    smoothY.current = -1;
    gazeKalman.current.reset();
    biasCorrX.current = 0;
    biasCorrY.current = 0;
    activeParaRef.current = null;
    activePageRef.current = null;
    candidateParaRef.current = null;
    candidateSinceRef.current = 0;
    activeColumnRef.current = 0;
    columnCandidateRef.current = 0;
    columnCandSinceRef.current = 0;
    setActivePage(null);
    setActivePara(null);
    isScrollingRef.current = false;

    fixDetRef.current = new FixationDetector((f) => {
      if (!sessionActiveRef.current || isCalibrating.current) return;
      if (!isScrollingRef.current) detectFromGaze(f.cx, f.cy);
    });

    setTrackerActive(true);
    setSessionActive(true); sessionActiveRef.current = true;
    isCalibrating.current = true;
    setCalibrating(true);
    setCalibPts(0);
    setCalibPhase('training');
    setValidErrors([]);
    validOffsetsRef.current = [];

    const gazeListener = (d: { x: number; y: number } | null, e?: Event) => onGazeRef.current?.(d, e);

    if (webgazerStarted.current) {
      window.webgazer.setGazeListener(gazeListener);
      return;
    }
    if (webgazerStarting.current) return;
    webgazerStarting.current = true;
    window.webgazer.setGazeListener(gazeListener);

    const MAX_RETRIES = 3;
    const tryBegin = (delayMs: number) => {
      setTimeout(() => {
        window.webgazer.begin()
          .then(() => {
            webgazerStarted.current = true;
            webgazerStarting.current = false;
            webgazerRetryCount.current = 0;
            setCameraError(null);
            window.webgazer.showPredictionPoints(false);
            window.webgazer.showVideoPreview(false);
            window.webgazer.showVideo(false);
            window.webgazer.showFaceOverlay(false);
            window.webgazer.showFaceFeedbackBox(false);
          })
          .catch((e: unknown) => {
            webgazerStarted.current = false;
            webgazerStarting.current = false;
            const msg = (e as any)?.message ?? String(e);
            if (/abort/i.test(msg)) {
              const attempt = ++webgazerRetryCount.current;
              if (attempt <= MAX_RETRIES) {
                const backoff = attempt * 1200;
                setCameraError(`Camera busy — retrying in ${backoff/1000}s… (${attempt}/${MAX_RETRIES})`);
                webgazerStarting.current = true;
                tryBegin(backoff);
              } else {
                webgazerRetryCount.current = 0;
                setCameraError('Camera unavailable. Close other apps using the camera, then click Retry.');
                setTrackerActive(false);
                setSessionActive(false); sessionActiveRef.current = false;
                setCalibrating(false);
              }
            } else if (/permission|notallowed|camera/i.test(msg)) {
              setCameraError('Camera access denied. Click the camera icon in the address bar → Allow, then Retry.');
              setTrackerActive(false);
              setSessionActive(false); sessionActiveRef.current = false;
              setCalibrating(false);
            } else {
              setCameraError(`Camera error: ${msg}`);
              setTrackerActive(false);
              setSessionActive(false); sessionActiveRef.current = false;
              setCalibrating(false);
            }
          });
      }, delayMs);
    };
    tryBegin(300);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Scroll handling ────────────────────────────────────────────────
  const handlePdfScroll = useCallback(() => {
    isScrollingRef.current = true;
    candidateParaRef.current = null;
    // Hide ring while scrolling — it'll reposition after settle
    if (paraRingRef.current) paraRingRef.current.style.display = 'none';
    // Clear amber highlights during scroll
    for (const page of pagesRef.current) {
      for (const { el } of page.spans) el.classList.remove('hit');
    }
    amberSpanRef.current = null;
    if (scrollSuppressTimer.current) clearTimeout(scrollSuppressTimer.current);
    scrollSuppressTimer.current = setTimeout(() => {
      isScrollingRef.current = false;
      if (sessionActiveRef.current && !isCalibrating.current && smoothX.current >= 0) {
        detectFromGaze(smoothX.current, smoothY.current);
        updateParaRing(activeParaRef.current);
      }
    }, 400);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Click-based adaptive bias correction ─────────────────────────
  // Every click on the PDF during a session is ground truth — user was
  // looking at that spot. We compute offset between click and raw gaze
  // and update bias with EMA (α=0.25) so drift is corrected passively.
  const onPdfClick = useCallback((e: React.MouseEvent) => {
    if (!sessionActiveRef.current || isCalibrating.current) return;
    if (smoothX.current < 0) return;
    const cx = e.clientX;
    const cy = e.clientY;
    // Undo current bias to get raw Kalman output, then compute new offset
    const rawGazeX = smoothX.current - biasCorrX.current;
    const rawGazeY = smoothY.current - biasCorrY.current;
    const ALPHA = 0.25;
    biasCorrX.current = (1 - ALPHA) * biasCorrX.current + ALPHA * (cx - rawGazeX);
    biasCorrY.current = (1 - ALPHA) * biasCorrY.current + ALPHA * (cy - rawGazeY);
  }, []);

  // ── Stop session ───────────────────────────────────────────────────
  const stopSession = useCallback(() => {
    fixDetRef.current?.flush();
    window.webgazer?.setGazeListener(null);
    setSessionActive(false); sessionActiveRef.current = false;
    setActivePage(null);
    setActivePara(null);
    activeParaRef.current = null;
    activePageRef.current = null;
    if (paraRingRef.current) paraRingRef.current.style.display = 'none';
    for (const page of pagesRef.current) {
      for (const { el } of page.spans) el.classList.remove('hit');
    }
    amberSpanRef.current = null;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Page count label ───────────────────────────────────────────────
  const paraCountForPage = (pi: number) => paragraphMapRef.current.get(pi - 1)?.length ?? 0;

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-zinc-950 text-zinc-100 font-sans">

      {/* Gaze dot */}
      <div
        ref={dotRef}
        style={{
          position:'fixed', width:40, height:40, borderRadius:'50%',
          background:'rgba(239,68,68,0.55)', border:'3px solid #ef4444',
          pointerEvents:'none', transform:'translate(-50%,-50%)',
          zIndex:99999, display:'none',
          boxShadow:'0 0 16px rgba(239,68,68,0.7)',
          transition:'left 0.04s, top 0.04s',
        }}
      />

      {/* Camera error banner */}
      {cameraError && (
        <div className="flex items-center gap-3 px-4 py-2.5 bg-red-950/80 border-b border-red-800/60 shrink-0">
          <div className="w-1.5 h-1.5 rounded-full bg-red-400 shrink-0 animate-pulse" />
          <span className="text-xs text-red-300 flex-1">{cameraError}</span>
          {!cameraError.includes('Retrying') && (
            <button onClick={() => { setCameraError(null); startTracking(); }}
              className="text-xs px-3 py-1 rounded bg-red-700 hover:bg-red-600 text-white font-semibold transition shrink-0">
              Retry
            </button>
          )}
          <button onClick={() => setCameraError(null)}
            className="text-red-500 hover:text-red-300 text-base font-bold leading-none shrink-0">×</button>
        </div>
      )}

      {/* Top bar */}
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-zinc-800 bg-zinc-900 shrink-0">
        <h1 className="text-sm font-black tracking-widest text-white flex items-center gap-2 mr-auto">
          <Eye size={16} className="text-blue-500" /> BLIND SPOT
        </h1>

        <label className="cursor-pointer flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-zinc-800 border border-zinc-700 hover:bg-zinc-700 transition">
          <Upload size={13} /> Open PDF
          <input type="file" className="hidden" accept="application/pdf"
            onChange={e => {
              setFile(e.target.files?.[0] || null);
              setActivePage(null);
              setActivePara(null);
            }} />
        </label>

        {sessionActive && (
          <button onClick={stopSession}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-zinc-700 text-white hover:bg-zinc-600 transition">
            Stop
          </button>
        )}

        {!trackerActive ? (
          <button onClick={startTracking} disabled={!file}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-lg shadow-blue-900/40">
            <Crosshair size={13} /> Start Eye Tracking
          </button>
        ) : (
          <button
            onClick={() => {
              window.webgazer?.addMouseEventListeners();
              isCalibrating.current = true;
              setCalibrating(true);
              setCalibPts(0);
              setCalibPhase('training');
              setValidErrors([]);
              validOffsetsRef.current = [];
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-amber-600 text-white hover:bg-amber-700 transition">
            <RefreshCcw size={13} /> Recalibrate
          </button>
        )}
      </div>

      {/* Main area */}
      <div className="flex flex-1 overflow-hidden">

        {/* PDF viewer */}
        <div ref={pdfScrollRef}
          className="flex-1 overflow-auto bg-zinc-900/50 relative p-8"
          onScroll={handlePdfScroll}
          onClick={onPdfClick}>
          {pdfLoading && (
            <div className="text-zinc-500 animate-pulse text-center mt-20 text-sm">Rendering PDF…</div>
          )}
          {!file && !pdfLoading && (
            <div className="text-zinc-500 text-center mt-32 flex flex-col items-center gap-4">
              <Upload size={48} className="opacity-20" />
              <p className="text-sm">Open a PDF to begin</p>
            </div>
          )}
          <div ref={pdfInnerRef} className="flex flex-col items-center gap-6" />
        </div>

        {/* Live reading sidebar */}
        <div className="w-72 bg-zinc-900 border-l border-zinc-800 flex flex-col shrink-0">

          {/* Header */}
          <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center gap-2 shrink-0">
            <BookOpen size={13} className="text-indigo-400 shrink-0" />
            <span className="text-[10px] uppercase tracking-widest text-zinc-400 font-bold flex-1">Now Reading</span>
            {sessionActive
              ? <span className="text-[9px] text-green-400 font-mono">● live</span>
              : <span className="text-[9px] text-zinc-600 font-mono">○ idle</span>}
          </div>

          {/* Page + Paragraph indicator */}
          <div className="flex-1 flex flex-col p-4 gap-4">

            {/* Page indicator */}
            <div className={`rounded-xl p-4 flex flex-col gap-2 border transition-all duration-300 ${
              activePage !== null
                ? 'bg-blue-500/5 border-blue-500/30 shadow-[0_0_16px_rgba(59,130,246,0.08)]'
                : 'bg-zinc-800/60 border-zinc-700/50'
            }`}>
              <div className="flex items-center gap-2">
                <span className="text-[9px] uppercase tracking-widest text-zinc-500 font-bold">Page</span>
                {activePage !== null && <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />}
              </div>
              {activePage !== null ? (
                <div className="flex items-baseline gap-2">
                  <span className="text-5xl font-black text-white tabular-nums leading-none">{activePage}</span>
                  {pageCount > 0 && (
                    <span className="text-zinc-500 text-lg">/ {pageCount}</span>
                  )}
                </div>
              ) : (
                <span className="text-zinc-600 text-sm italic">
                  {sessionActive ? 'Look at the PDF' : 'Not tracking'}
                </span>
              )}
              {activePage !== null && (
                <div className="text-[10px] text-zinc-500">
                  {paraCountForPage(activePage)} paragraph{paraCountForPage(activePage) !== 1 ? 's' : ''} on this page
                </div>
              )}
            </div>

            {/* Paragraph indicator */}
            <div className="rounded-xl bg-zinc-800/60 border border-zinc-700/50 p-4 flex flex-col gap-2 flex-1">
              <div className="flex items-center justify-between">
                <span className="text-[9px] uppercase tracking-widest text-zinc-500 font-bold">Paragraph</span>
                {activePara && (
                  <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                    #{activePara.paraIndex + 1}
                  </span>
                )}
              </div>

              {activePara ? (
                <div className="flex flex-col gap-3">
                  {/* Live amber pulse dot */}
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
                    <span className="text-[9px] text-amber-400 font-mono font-bold tracking-wide">tracking</span>
                  </div>
                  <div className="rounded-lg bg-zinc-900/80 border border-amber-500/20 p-3 shadow-[0_0_12px_rgba(234,179,8,0.07)]">
                    <p className="text-[11px] leading-relaxed text-zinc-200">
                      {activePara.firstLines}
                    </p>
                  </div>
                  <div className="text-[9px] text-zinc-600 flex items-center gap-1.5">
                    <FileText size={9} />
                    {activePara.wordCount} words
                    {activePara.sectionLabel && (
                      <span className="ml-auto text-zinc-500 truncate max-w-[120px]">§ {activePara.sectionLabel}</span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center flex-1 text-center gap-2 py-6">
                  <Eye size={20} className="text-zinc-700" />
                  <p className="text-[11px] text-zinc-600">
                    {sessionActive
                      ? 'Move your eyes over a paragraph'
                      : 'Start tracking to detect paragraphs'}
                  </p>
                </div>
              )}
            </div>

            {/* Debug status */}
            <div className="rounded-lg bg-zinc-800/30 border border-zinc-700/30 p-2.5 grid grid-cols-2 gap-y-1 text-[9px] font-mono">
              <span className="text-zinc-600">Face</span>
              <span className={`text-right ${faceStatus === 'Detected' ? 'text-green-400' : 'text-red-500'}`}>{faceStatus}</span>
              <span className="text-zinc-600">Total paras</span>
              <span className="text-right text-zinc-400">{allParasRef.current.length}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Calibration overlay */}
      {calibrating && (() => {
        const sidebarW = 288;
        const topbarH = 44;
        const pdfW = window.innerWidth - sidebarW;
        const pdfH = window.innerHeight - topbarH;
        const toXY = (rx: number, ry: number) => ({ x: pdfW * rx, y: topbarH + pdfH * ry });

        if (calibPhase === 'done') {
          return (
            <div style={{position:'fixed',inset:0,zIndex:10000,background:'#0f0f12',display:'flex',alignItems:'center',justifyContent:'center'}}>
              <div style={{background:'#1a1a24',border:'1px solid #2e2e3e',borderRadius:20,padding:'48px 56px',maxWidth:440,width:'90%',display:'flex',flexDirection:'column',alignItems:'center',gap:20,boxShadow:'0 24px 80px rgba(0,0,0,0.8)'}}>
                <div style={{width:64,height:64,borderRadius:'50%',background:'#34d39922',border:'2px solid #34d399',display:'flex',alignItems:'center',justifyContent:'center',fontSize:28}}>✓</div>
                <div style={{textAlign:'center'}}>
                  <div style={{fontSize:22,fontWeight:700,color:'#e8e8f0',marginBottom:8}}>Calibration complete</div>
                  <div style={{fontSize:14,color:'#8888aa',lineHeight:1.6}}>
                    Bias correction applied from your {VALID_TOTAL} validation points.
                  </div>
                </div>
                {validErrors.length > 0 && (
                  <div style={{background:'#1e1e2e',border:'1px solid #2e2e44',borderRadius:10,padding:'12px 16px',fontSize:13,color:'#8888aa',width:'100%'}}>
                    <div style={{fontWeight:600,color:'#aaaacc',marginBottom:4}}>Validation accuracy:</div>
                    <div>Average error: {Math.round(validErrors.reduce((a,b)=>a+b,0)/validErrors.length)}px</div>
                    <div>Max error: {Math.round(Math.max(...validErrors))}px</div>
                  </div>
                )}
                <div style={{display:'flex',gap:12,width:'100%',marginTop:4}}>
                  <button
                    style={{flex:1,padding:'12px 0',borderRadius:10,background:'#2a2a3c',border:'1px solid #3a3a50',color:'#ccccdd',fontWeight:600,fontSize:14,cursor:'pointer'}}
                    onClick={() => { window.webgazer?.addMouseEventListeners(); setCalibPts(0); setCalibPhase('training'); setValidErrors([]); validOffsetsRef.current = []; }}>
                    Redo
                  </button>
                  <button
                    style={{flex:1,padding:'12px 0',borderRadius:10,background:'#34d399',border:'none',color:'#0a2e1e',fontWeight:700,fontSize:14,cursor:'pointer'}}
                    onClick={() => {
                      isCalibrating.current = false;
                      setCalibrating(false);
                      window.webgazer?.removeMouseEventListeners();
                    }}>
                    Start Reading
                  </button>
                </div>
              </div>
            </div>
          );
        }

        const isValidating = calibPhase === 'validating';
        const fractions = isValidating ? VALID_FRACTIONS : CALIB_FRACTIONS;
        const total = isValidating ? VALID_TOTAL : CALIB_TOTAL;
        const current = calibPts;
        if (current >= total) return null;
        const { x: px, y: py } = toXY(...fractions[current]);

        return (
          <div className="fixed inset-0 z-[10000] bg-black/92 select-none">
            <div className="absolute top-6 left-1/2 -translate-x-1/2 bg-zinc-900 border border-zinc-700 text-zinc-300 px-6 py-2.5 rounded-full text-sm font-medium shadow-2xl whitespace-nowrap">
              {isValidating
                ? `Validating — look at the dot then click it  (${current + 1} / ${VALID_TOTAL})`
                : `Look at the dot then click it  (${current + 1} / ${CALIB_TOTAL})`}
            </div>
            <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex gap-1.5">
              {Array.from({ length: total }).map((_, i) => (
                <div key={i} className={`rounded-full transition-all duration-150 ${
                  i < current ? 'w-2 h-2 bg-amber-400' :
                  i === current ? 'w-2.5 h-2.5 bg-white' : 'w-2 h-2 bg-zinc-700'
                }`} />
              ))}
            </div>
            <svg
              style={{ position:'fixed', left:px, top:py, transform:'translate(-50%,-50%)', overflow:'visible', pointerEvents:'none' }}
              width={(DOT_MAX_R+20)*2} height={(DOT_MAX_R+20)*2}
              viewBox={`${-(DOT_MAX_R+20)} ${-(DOT_MAX_R+20)} ${(DOT_MAX_R+20)*2} ${(DOT_MAX_R+20)*2}`}>
              <circle cx={0} cy={0} r={DOT_MAX_R+8} fill="none"
                stroke={isValidating ? 'rgba(99,102,241,0.35)' : 'rgba(245,158,11,0.35)'}
                strokeWidth={2}>
                <animate attributeName="r" values={`${DOT_MAX_R+4};${DOT_MAX_R+16};${DOT_MAX_R+4}`} dur="1.2s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.7;0;0.7" dur="1.2s" repeatCount="indefinite" />
              </circle>
              <circle cx={0} cy={0} r={DOT_MAX_R} fill={isValidating ? 'rgba(99,102,241,0.9)' : 'rgba(245,158,11,0.9)'} />
              <circle cx={0} cy={0} r={3} fill="white" />
            </svg>
            <CalibDot
              key={`${calibPhase}-${current}`}
              x={px} y={py}
              isValidating={isValidating}
              smoothX={smoothX}
              smoothY={smoothY}
              onComplete={(gazeX, gazeY) => {
                if (isValidating) {
                  validOffsetsRef.current.push({ dx: px - gazeX, dy: py - gazeY });
                  const allOffs = validOffsetsRef.current;
                  if (allOffs.length >= VALID_TOTAL) {
                    const sortedDx = [...allOffs.map(o => o.dx)].sort((a,b)=>a-b);
                    const sortedDy = [...allOffs.map(o => o.dy)].sort((a,b)=>a-b);
                    const medDx = sortedDx[Math.floor(allOffs.length/2)];
                    const medDy = sortedDy[Math.floor(allOffs.length/2)];
                    biasCorrX.current += medDx;
                    biasCorrY.current += medDy;
                    const correctedErrs = allOffs.map(o =>
                      Math.sqrt((o.dx - medDx)**2 + (o.dy - medDy)**2)
                    );
                    setValidErrors(correctedErrs);
                    validOffsetsRef.current = [];
                    setCalibPhase('done');
                  } else {
                    setCalibPts(p => p + 1);
                  }
                } else {
                  const nextPts = calibPts + 1;
                  setCalibPts(nextPts);
                  if (nextPts >= CALIB_TOTAL) {
                    window.webgazer?.removeMouseEventListeners();
                    setTimeout(() => { setCalibPhase('validating'); setCalibPts(0); }, 300);
                  }
                }
              }}
            />
          </div>
        );
      })()}
    </div>
  );
}
