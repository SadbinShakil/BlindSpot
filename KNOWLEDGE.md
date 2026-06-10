# Blind Spot Reader — Knowledge Base

> Research-backed technical foundation for a webcam-based PDF reading attention tracker.
> Built from: academic papers, open-source repos, benchmarks as of May 2026.

---

## 1. What We're Building

A system that:
1. Opens a PDF research paper in a viewer window
2. Tracks the user's gaze via standard laptop webcam (no external hardware)
3. Maps gaze coordinates → PDF text regions (paragraph level)
4. Detects which regions got insufficient attention ("blind spots")
5. Uses an LLM to score which blind spots are actually important to re-read
6. Shows the user what they missed and why it matters

---

## 2. Eye Tracking — Library Selection

### Winner: GazeFollower (2025)

- **Paper:** ACM ETRA 2025 — peer-reviewed, published April 2025
- **Install:** `pip install gazefollower`
- **Accuracy (calibrated):** 1.11 cm on monitor, precision 0.11 cm
- **With fine-tuning:** 0.92 cm, precision 0.08 cm
- **Trained on:** 32M face images (7M version on PyPI)
- **API:** `gaze_follower.calibrate()` → `gaze_follower.sample()` returns (x, y) screen pixels
- **Why best:** Comparable to budget commercial trackers (Tobii Spark). Has calibration built in. Python-native. Most accurate open-source option as of 2025.

### Runner-up: L2CS-Net

- **Install:** `pip install l2cs`
- **Accuracy:** ~3-4° (ResNet-50, dual yaw+pitch branches)
- **Use if:** GazeFollower fails to install or run on target machine
- **Gap:** Outputs gaze angles (yaw/pitch), not screen pixels — requires custom projection code

### Avoid for this project:

- **GazeTracking (antoinelame):** No screen-space calibration built in, dlib install issues on Windows Python 3.11+
- **Raw MediaPipe:** Gives iris ratios only, not screen coordinates without full calibration pipeline
- **OpenCV Haar cascade pupil:** Too brittle, no accuracy validation

---

## 3. Calibration

### Why Needed

All webcam systems produce "gaze features" (iris ratios, gaze angles) that are user-specific and session-specific. A mapping from feature space → screen pixel space must be fit per user per session.

### Procedure

1. Show N calibration target points on screen as colored dots
2. For each point: user looks at dot for ~2 seconds, collect ~60 frames of gaze features
3. Average features per point to reduce noise
4. Fit a regression: `features → (screen_x, screen_y)`

### Best Regression Method

From PMC10966887 (comparative study):
- **Degree-2 polynomial with Ridge regularization** — 20% lower MSE than plain polynomial
- Does not degrade with increased degree (L2 regularization prevents overfitting)
- Implementation: scikit-learn `PolynomialFeatures(degree=2)` + `Ridge(alpha=1.0)`, separate models for X and Y

### Minimum Calibration

- **9 points** (3×3 grid) × 2 seconds each = 18 seconds setup
- User must remain still during calibration
- Show as a fullscreen overlay before reading session begins

### GazeFollower Note

GazeFollower has calibration built into its API. If it works, skip building custom calibration. Only build custom if falling back to L2CS-Net.

---

## 4. Fixation Detection

### Concepts

| Term | Definition |
|------|------------|
| Fixation | Stable gaze held on a target; computationally: low spatial dispersion over time window |
| Saccade | Rapid ballistic movement between fixations (20-200ms); visual processing suppressed |
| Regression | Backwards saccade (right→left in reading); indicates re-reading or confusion |
| Dwell time | Sum of all fixation durations on a specific area of interest (AOI) |

### Algorithm: I-DT (Identification by Dispersion Threshold)

**Why I-DT over I-VT:** I-VT needs clean high-Hz data (>60Hz); webcam is 30fps with noise. I-DT is robust to low sampling rates.

**Algorithm (Salvucci & Goldberg 2000):**
```
window = deque of recent N gaze points (N = min_duration_ms / frame_ms)
while points remain:
    dispersion = (max_x - min_x) + (max_y - min_y) in window
    if dispersion <= threshold:
        expand window until dispersion exceeds threshold or end
        record fixation = centroid of window points, duration = window_time
    else:
        discard oldest point
```

**Parameters for webcam 30fps:**
- `min_duration = 200ms` → minimum 6 frames in window
- `dispersion_threshold = 50px` (at 1920×1080, 60cm viewing distance, ~1.4°)

**Python implementations:**
- `PyGazeAnalyser` — `detectors.py` has both I-DT and I-VT, pip-installable
- Or implement from scratch (~30 lines) for full control

---

## 5. PDF Processing — PyMuPDF

### Core Extraction

```python
import fitz  # pip install pymupdf

doc = fitz.open("paper.pdf")
page = doc[page_number]

# Block-level (paragraph) extraction with bounding boxes
blocks = page.get_text("dict")["blocks"]
for block in blocks:
    if block["type"] == 0:  # text, not image
        bbox = block["bbox"]  # (x0, y0, x1, y1) in PDF points
        text = " ".join(
            span["text"]
            for line in block["lines"]
            for span in line["spans"]
        )
```

### Coordinate System

- PyMuPDF uses **points** (1/72 inch), origin **top-left**
- To render at zoom factor `z`: `pixel_x = pdf_x * z`
- This is exact linear scaling — no approximation

### Rendering to Image

```python
zoom = 1.5  # 108 DPI
mat = fitz.Matrix(zoom, zoom)
pix = page.get_pixmap(matrix=mat)
img = pix.tobytes("png")  # or pix.samples for numpy array
```

### Screen → PDF Coordinate Mapping

```python
# Given gaze at (screen_gx, screen_gy), page rendered at offset (page_ox, page_oy), zoom z:
px_in_page = screen_gx - page_ox
py_in_page = screen_gy - page_oy
pdf_x = px_in_page / zoom
pdf_y = py_in_page / zoom

# Test which paragraph the gaze hit:
for para in paragraphs:
    x0, y0, x1, y1 = para["bbox"]
    if x0 <= pdf_x <= x1 and y0 <= pdf_y <= y1:
        para["dwell_time"] += fixation_duration
```

### PyMuPDF Annotations (for final report)

```python
# Highlight missed regions in the PDF
rect = fitz.Rect(x0, y0, x1, y1)
page.add_highlight_annot(rect)
doc.save("annotated_output.pdf")
```

---

## 6. Accuracy Ceiling — What to Expect

At typical reading distance (60cm), 1° visual angle ≈ 10mm on screen ≈ 36px at 1920×1080 on 24" monitor.

| Granularity | GazeFollower (~1.1cm) | L2CS-Net (~4°) |
|-------------|----------------------|----------------|
| Page half (top/bottom) | >99% | >95% |
| Page third | ~98% | ~90% |
| Paragraph (>3 lines) | ~85-90% | ~70-80% |
| Single text line | ~50-60% | ~40% |
| Word | Not reliable | Not reliable |

**Design implication:** Build the system at **paragraph-level granularity**, not line or word level. Present blind spots as missed paragraphs/sections, not missed sentences.

Scoping review finding: "AOIs should not be less than 4° of visual angle" (~144px at 60cm, 1920×1080 24"). At typical academic paper font sizes, this is ~3-4 lines of text.

---

## 7. Coverage Analysis (Blind Spot Detection)

### Per-Session Pipeline

```
gaze_stream → fixation_detection (I-DT) → fixation_list [(cx, cy, duration_ms)]
                                                          ↓
                               for each fixation: find paragraph hit
                                                          ↓
                               accumulate: para.dwell_time += duration
                                                          ↓
                               compute coverage_ratio = dwell_time / expected_read_time
                                                          ↓
                               expected_read_time = word_count * 250ms (average reading pace)
```

### Thresholds

- **Skipped:** `dwell_time == 0` or `coverage_ratio < 0.1`
- **Skimmed:** `0.1 <= coverage_ratio < 0.4`
- **Read:** `coverage_ratio >= 0.4`

### Heatmap Generation

```python
import numpy as np
from scipy.ndimage import gaussian_filter

heatmap = np.zeros((page_height_px, page_width_px))
for (cx, cy, dur) in fixations:
    if 0 <= cy < page_height_px and 0 <= cx < page_width_px:
        heatmap[int(cy), int(cx)] += dur
heatmap = gaussian_filter(heatmap, sigma=30)
```

Render as a semi-transparent color overlay on the page image.

---

## 8. LLM Importance Scoring

### When to Run

Pre-session (before reading begins). Scores are static per document — compute once, cache.

### Prompt Pattern

```
You are analyzing a research paper. Score each paragraph (1–10) for how critical it is
to understanding the paper's main argument and contributions.

Score 10 = skipping this paragraph would severely impair comprehension (definitions, 
           core claims, key results, methods that everything else depends on)
Score 1  = peripheral detail, example, or boilerplate (acknowledgments, author affiliations)

Output ONLY valid JSON: {"P0": score, "P1": score, ...}

Paragraphs:
[P0] Abstract. This paper presents...
[P1] Introduction. Deep learning has...
...
```

### Integration Logic

```python
blind_spots = []
for para in paragraphs:
    importance = llm_scores.get(para["id"], 5)
    coverage = para["dwell_time"] / para["expected_read_time"]
    if importance >= 7 and coverage < 0.3:
        para["blind_spot_score"] = importance * (1 - coverage)
        blind_spots.append(para)

blind_spots.sort(key=lambda p: p["blind_spot_score"], reverse=True)
```

### Model Recommendation

- **Claude claude-sonnet-4-6:** Excellent document structure understanding, handles full papers
- Use prompt caching (Anthropic's beta header) if re-scoring same document
- Chunk at section level for papers >30 pages; score sections independently then renormalize

---

## 9. Recommended Tech Stack

```
Python 3.11+
├── gazefollower          # gaze estimation + calibration (primary)
├── l2cs                  # fallback gaze estimation
├── pymupdf               # PDF parsing, rendering, annotation
├── opencv-python         # webcam capture, image processing
├── PyQt6 or tkinter      # PDF viewer window + gaze overlay
├── numpy + scipy         # heatmap, I-DT algorithm, coordinate math
├── scikit-learn          # Ridge regression for fallback calibration
├── anthropic             # LLM importance scoring
└── pygazeanalyser        # I-DT fixation detection (or custom impl)
```

---

## 10. System Architecture (Module Map)

```
main.py
├── pdf_viewer.py          — PyQt6 window, renders PDF pages, handles scroll
├── gaze_engine.py         — webcam → GazeFollower → (screen_x, screen_y)
├── calibration.py         — 9-point calibration UI (only needed for fallback)
├── fixation_detector.py   — I-DT algorithm: raw gaze stream → fixation events
├── pdf_mapper.py          — PyMuPDF: extract paragraphs + bboxes, map gaze → para
├── coverage_tracker.py    — accumulate dwell times, compute coverage ratios
├── llm_scorer.py          — Anthropic API: score paragraph importance
├── blind_spot_reporter.py — cross-reference coverage + importance, generate report
└── heatmap.py             — scipy gaussian kernel → overlay image
```

### Data Flow

```
Webcam Frame
    → GazeEngine: (screen_x, screen_y, timestamp)
    → FixationDetector: emits Fixation(cx, cy, start_ms, duration_ms)
    → PDFMapper: Fixation → paragraph_id (or None if not on page)
    → CoverageTracker: paragraph_id → accumulate dwell_time

[Pre-session]
    PDF → LLMScorer → {paragraph_id: importance_score}

[Post-session]
    CoverageTracker + LLMScorer → BlindSpotReporter
        → ranked list of missed-but-important paragraphs
        → annotated PDF with highlights
        → heatmap overlay image
```

---

## 11. Key References

| Source | Key Finding |
|--------|------------|
| GazeFollower (ACM ETRA 2025) | 1.11cm accuracy on monitor, pip-installable, best open-source |
| PMC11133145 (2024) | FAZE: 2.44° accuracy in reading tasks; webcam reliable for half-screen AOIs |
| PMC10966887 | Ridge regression best for calibration; 20% MSE reduction vs plain polynomial |
| Salvucci & Goldberg (2000) | I-DT algorithm; standard for fixation detection |
| PyMuPDF docs (1.24.x) | `get_text("dict")` for bbox-accurate text extraction |
| Shubi et al. EMNLP 2024 | Fixation features predict reading comprehension at word/phrase level |
| Frontiers 2025 | Total fixation duration + regression count strongest predictors of re-reading need |
| Scoping review 2025 | AOIs <4° visual angle not reliable with webcam; paragraph-level is the floor |

---

## 12. Known Limitations

1. **Glasses / contacts:** Reflections reduce pupil detection accuracy. GazeFollower handles this better than older methods but accuracy still degrades ~15-20%.
2. **Lighting:** Side lighting or backlighting causes shadows; recommend face toward window/lamp.
3. **Head movement:** User moving head significantly between calibration and reading will shift gaze estimates. GazeFollower re-calibrates with head-pose normalization.
4. **Multi-column PDFs:** Column-aware paragraph extraction needed; PyMuPDF's block detection handles single-column well, multi-column requires ordering blocks by x then y.
5. **Paragraph granularity floor:** Cannot reliably detect missed sentences or words — only missed paragraphs (>3 lines).
6. **LLM cost:** Scoring a full 30-page paper costs ~$0.02-0.05 with Claude Sonnet. Acceptable for a prototype.
