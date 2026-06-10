// Adaptive fixation detection using MAD-based velocity threshold.
// Replaces fixed-threshold I-DT (Salvucci & Goldberg 2000).
//
// Algorithm: Engbert & Mergenthaler (2006) + REMoDNaV (Dar et al. 2021).
// Velocity threshold = median(v) + λ × 1.4826 × MAD(v) over a rolling 1s window.
// λ=6 is the standard value for reading tasks (conservative enough to suppress
// microsaccades from being classified as saccades at webcam noise levels).
// The 1.4826 constant scales MAD to match Gaussian σ.
//
// Why this beats I-DT:
//   - I-DT uses a fixed spatial dispersion threshold (60px here) which fails when
//     head moves or viewing distance changes — threshold must be retuned manually.
//   - MAD threshold adapts every frame to the current noise floor, so it naturally
//     handles head movement, varying lighting, and per-user eye movement style.

export interface GazePoint {
  x: number;
  y: number;
  t: number; // ms timestamp
}

export interface Fixation {
  cx: number;
  cy: number;
  startMs: number;
  durationMs: number;
  isRegression: boolean;
}

const MIN_FIXATION_MS = 100;        // minimum fixation duration (ms)
const LAMBDA = 6;                   // threshold multiplier — std value for reading (Engbert 2006)
const MAD_SCALE = 1.4826;           // converts MAD to Gaussian σ
const VELOCITY_WINDOW_MS = 1000;    // rolling window for MAD computation (1s)
const REGRESSION_LEFTWARD_PX = 40;  // min leftward jump to count as regression

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function computeMAD(arr: number[]): number {
  const med = median(arr);
  return median(arr.map(v => Math.abs(v - med)));
}

export class FixationDetector {
  // Rolling buffer of velocity samples for MAD threshold computation
  private velBuf: { v: number; t: number }[] = [];
  // Current fixation accumulator
  private fixBuf: GazePoint[] = [];
  private lastPt: GazePoint | null = null;
  private lastFixationCx: number | null = null;
  private readonly onFixation: (f: Fixation) => void;

  constructor(onFixation: (f: Fixation) => void) {
    this.onFixation = onFixation;
  }

  addPoint(p: GazePoint) {
    const prev = this.lastPt;
    this.lastPt = p;

    if (!prev) {
      this.fixBuf = [p];
      return;
    }

    // Compute instantaneous velocity (px/s)
    const dt = Math.max(p.t - prev.t, 1);
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    const v = Math.sqrt(dx * dx + dy * dy) / (dt / 1000);

    // Push into rolling velocity window, evict > 1s old
    this.velBuf.push({ v, t: p.t });
    const cutoff = p.t - VELOCITY_WINDOW_MS;
    while (this.velBuf.length > 0 && this.velBuf[0].t < cutoff) this.velBuf.shift();

    // Compute adaptive threshold once we have ≥8 samples
    let isSaccade = false;
    if (this.velBuf.length >= 8) {
      const vels = this.velBuf.map(e => e.v);
      const med = median(vels);
      const mad = computeMAD(vels);
      const threshold = med + LAMBDA * MAD_SCALE * mad;
      isSaccade = v > threshold;
    }

    if (!isSaccade) {
      // Velocity is below threshold — accumulate into current fixation
      this.fixBuf.push(p);
    } else {
      // Velocity exceeded threshold — saccade detected, emit fixation if long enough
      this._tryEmit();
      this.fixBuf = [p];
    }

    // Also emit if fixation buffer is getting very long (safety valve)
    if (this.fixBuf.length > 1) {
      const dur = this.fixBuf[this.fixBuf.length - 1].t - this.fixBuf[0].t;
      if (dur > 600) this._tryEmit();
    }
  }

  flush() {
    this._tryEmit();
  }

  private _tryEmit() {
    const buf = this.fixBuf;
    if (buf.length < 2) return;
    const duration = buf[buf.length - 1].t - buf[0].t;
    if (duration < MIN_FIXATION_MS) return;

    const cx = buf.reduce((s, p) => s + p.x, 0) / buf.length;
    const cy = buf.reduce((s, p) => s + p.y, 0) / buf.length;

    const isRegression =
      this.lastFixationCx !== null &&
      this.lastFixationCx - cx > REGRESSION_LEFTWARD_PX;

    this.onFixation({ cx, cy, startMs: buf[0].t, durationMs: duration, isRegression });
    this.lastFixationCx = cx;
    this.fixBuf = [];
  }
}
