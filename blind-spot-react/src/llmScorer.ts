import type { AOI, AOIStats, BlindSpot } from './coverageTracker';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface DependencyNode {
  id: string;
  introduces: string[];   // concepts/terms this paragraph defines or introduces
  dependsOn: string[];    // ids of paragraphs that must be understood first
  structuralRole:
    | 'thesis'       // core claim / contribution
    | 'definition'   // defines a term used elsewhere
    | 'evidence'     // experimental result / proof
    | 'method'       // describes how something works
    | 'background'   // related work / context
    | 'transition'   // bridges sections
    | 'peripheral';  // boilerplate, acknowledgments, references
  importanceScore: number; // 1–10
}

export type DependencyGraph = Map<string, DependencyNode>;

export interface GapAnalysisResult {
  blindSpotId: string;
  explanation: string;           // plain-English reason this matters
  missingConcepts: string[];     // specific concepts the reader is now missing
  affectedParagraphs: string[];  // ids of read paragraphs that depend on this
  canInferFromRead: boolean;     // can reader piece this together from what they read?
  urgency: 'critical' | 'high' | 'medium' | 'low';
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 2 — Pre-session: build dependency graph + importance scores
// One API call before reading starts
// ─────────────────────────────────────────────────────────────────────────────

export async function buildDependencyGraph(aois: AOI[]): Promise<{
  graph: DependencyGraph;
  scores: Map<string, number>;
}> {
  const candidates = aois.filter(a => a.wordCount >= 5 && a.text.trim().length > 20);
  if (candidates.length === 0) {
    return { graph: new Map(), scores: defaultScores(aois) };
  }

  // Chunk if paper is very long — send max 80 paragraphs per call to avoid token limits
  // For most papers this is one call; for very long papers we merge chunks
  const CHUNK_SIZE = 80;
  const allNodes = new Map<string, DependencyNode>();
  const allScores = new Map<string, number>();

  for (let i = 0; i < candidates.length; i += CHUNK_SIZE) {
    const chunk = candidates.slice(i, i + CHUNK_SIZE);
    const { nodes, scores } = await _fetchDependencyChunk(chunk);
    nodes.forEach((v, k) => allNodes.set(k, v));
    scores.forEach((v, k) => allScores.set(k, v));
  }

  // Fill defaults for any AOI that didn't get scored
  for (const aoi of aois) {
    if (!allScores.has(aoi.id)) allScores.set(aoi.id, 5);
    if (!allNodes.has(aoi.id)) {
      allNodes.set(aoi.id, {
        id: aoi.id,
        introduces: [],
        dependsOn: [],
        structuralRole: 'peripheral',
        importanceScore: 5,
      });
    }
  }

  return { graph: allNodes, scores: allScores };
}

async function _fetchDependencyChunk(chunk: AOI[]): Promise<{
  nodes: Map<string, DependencyNode>;
  scores: Map<string, number>;
}> {
  const paragraphList = chunk
    .map(a => `[${a.id}] ${a.text.replace(/\s+/g, ' ').trim().slice(0, 350)}`)
    .join('\n\n');

  const prompt = `You are analyzing a research paper paragraph by paragraph.

For each paragraph, output a JSON object with:
- "importance": integer 1-10 (10 = core to understanding the paper, 1 = boilerplate)
- "role": one of "thesis" | "definition" | "evidence" | "method" | "background" | "transition" | "peripheral"
- "introduces": array of key concepts/terms this paragraph defines or first introduces (use short noun phrases, max 4 words each, max 5 per paragraph)
- "dependsOn": array of paragraph IDs (from the list below) that should be understood BEFORE this paragraph makes full sense

Scoring guidance:
- 10: Core thesis, key contribution claim, central definition the whole paper builds on
- 8-9: Critical methodology, key results, important definitions used in multiple sections
- 6-7: Supporting evidence, important context, method details
- 4-5: Useful examples, related work, elaboration
- 1-3: Acknowledgments, author info, references, figure captions, boilerplate

Output ONLY a single valid JSON object, no markdown, no explanation:
{
  "p0-b1": { "importance": 9, "role": "thesis", "introduces": ["attention mechanism"], "dependsOn": [] },
  "p0-b2": { "importance": 7, "role": "definition", "introduces": ["softmax function", "query vector"], "dependsOn": ["p0-b1"] }
}

Paragraphs:
${paragraphList}`;

  try {
    const res = await fetch('/api/score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
    });

    if (!res.ok) {
      console.error('Dependency graph HTTP error', res.status);
      return _defaultChunk(chunk);
    }

    const { text } = await res.json();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return _defaultChunk(chunk);

    const raw: Record<string, {
      importance: number;
      role: string;
      introduces: string[];
      dependsOn: string[];
    }> = JSON.parse(jsonMatch[0]);

    const nodes = new Map<string, DependencyNode>();
    const scores = new Map<string, number>();

    for (const [id, val] of Object.entries(raw)) {
      const score = Math.max(1, Math.min(10, Math.round(Number(val.importance))));
      scores.set(id, score);
      nodes.set(id, {
        id,
        introduces: Array.isArray(val.introduces) ? val.introduces.slice(0, 5) : [],
        dependsOn: Array.isArray(val.dependsOn) ? val.dependsOn : [],
        structuralRole: _validRole(val.role),
        importanceScore: score,
      });
    }

    return { nodes, scores };
  } catch (err) {
    console.error('Dependency graph error:', err);
    return _defaultChunk(chunk);
  }
}

function _validRole(r: string): DependencyNode['structuralRole'] {
  const valid = ['thesis', 'definition', 'evidence', 'method', 'background', 'transition', 'peripheral'];
  return valid.includes(r) ? r as DependencyNode['structuralRole'] : 'peripheral';
}

function _defaultChunk(chunk: AOI[]): { nodes: Map<string, DependencyNode>; scores: Map<string, number> } {
  const nodes = new Map<string, DependencyNode>();
  const scores = new Map<string, number>();
  for (const aoi of chunk) {
    scores.set(aoi.id, 5);
    nodes.set(aoi.id, { id: aoi.id, introduces: [], dependsOn: [], structuralRole: 'peripheral', importanceScore: 5 });
  }
  return { nodes, scores };
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 3 — Post-session: personalized gap analysis
// Called once after the user clicks "End & Report"
// ─────────────────────────────────────────────────────────────────────────────

export async function analyzeGaps(
  allStats: AOIStats[],
  blindSpots: BlindSpot[],
  graph: DependencyGraph,
): Promise<Map<string, GapAnalysisResult>> {
  const results = new Map<string, GapAnalysisResult>();

  // Only analyze blind spots with importance >= 6 — low-importance misses don't need deep analysis
  const significant = blindSpots.filter(b => b.importance >= 6).slice(0, 20); // cap at 20 to control cost
  if (significant.length === 0) return results;

  const readIds = new Set(allStats.filter(s => s.status === 'read').map(s => s.aoi.id));
  const skimmedIds = new Set(allStats.filter(s => s.status === 'skimmed').map(s => s.aoi.id));

  // Build context: for each blind spot, what paragraphs that the user READ depend on it?
  const buildAffected = (bs: BlindSpot): string[] => {
    const affected: string[] = [];
    for (const [id, node] of graph.entries()) {
      if (readIds.has(id) && node.dependsOn.includes(bs.aoi.id)) {
        affected.push(id);
      }
    }
    return affected;
  };

  // Build the prompt with full context
  const missedSummary = significant.map(bs => {
    const node = graph.get(bs.aoi.id);
    const affected = buildAffected(bs);
    return `[${bs.aoi.id}] (importance: ${bs.importance}/10, behavior: ${bs.behavior}, role: ${node?.structuralRole ?? 'unknown'})
Text: ${bs.aoi.text.replace(/\s+/g, ' ').trim().slice(0, 300)}
Introduces concepts: ${node?.introduces.join(', ') || 'none identified'}
Read paragraphs that depend on this: ${affected.length > 0 ? affected.join(', ') : 'none detected'}`;
  }).join('\n\n---\n\n');

  const readSummary = allStats
    .filter(s => s.status === 'read')
    .map(s => `[${s.aoi.id}] ${s.aoi.text.replace(/\s+/g, ' ').trim().slice(0, 120)}`)
    .join('\n');

  const prompt = `A researcher used an eye-tracker while reading a paper. I have exact data on which paragraphs they read vs missed.

WHAT THEY READ (${allStats.filter(s => s.status === 'read').length} paragraphs):
${readSummary.slice(0, 3000)}

WHAT THEY MISSED OR BARELY SKIMMED (analyze each of these):
${missedSummary}

For each missed paragraph write a JSON entry. Rules for the explanation field:
- 2 sentences max. Be brutally specific — name the actual concepts, methods, or claims from the paper text above.
- Sentence 1: What exactly does this paragraph say/define/claim (quote key terms from it).
- Sentence 2: Which specific section they DID read will now be confusing or misunderstood because of this gap, and exactly how.
- Do NOT write generic statements like "this is important for understanding the paper". Cite actual content.
- Bad example: "This paragraph is important background for the methodology."
- Good example: "This paragraph defines D_s (difficulty score) as a weighted sum of six confusion signals — without it, the formula in Section 3.2 that the reader spent time on has no concrete meaning. The reader likely does not know what D_s represents in the CoRead agent decision logic."

Output ONLY valid JSON, no markdown:
{
  "p0-b3": {
    "canInferFromRead": false,
    "missingConcepts": ["D_s difficulty score", "confusion signal weighting"],
    "urgency": "critical",
    "explanation": "This paragraph defines D_s as a real-time difficulty score computed from six multimodal confusion signals (scroll regression, gaze dwell, mouse jitter). Without it, the CoRead orchestration logic in Section 4 — which the reader read — cannot be understood because every agent decision threshold references D_s without re-explaining it."
  }
}`;

  try {
    const res = await fetch('/api/score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, maxTokens: 2048 }),
    });

    if (!res.ok) {
      console.error('Gap analysis HTTP error', res.status);
      return _defaultGapAnalysis(significant, graph);
    }

    const { text } = await res.json();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return _defaultGapAnalysis(significant, graph);

    const raw: Record<string, {
      canInferFromRead: boolean;
      missingConcepts: string[];
      urgency: string;
      explanation: string;
    }> = JSON.parse(jsonMatch[0]);

    for (const bs of significant) {
      const val = raw[bs.aoi.id];
      const affected = buildAffected(bs);
      if (val) {
        results.set(bs.aoi.id, {
          blindSpotId: bs.aoi.id,
          explanation: val.explanation ?? '',
          missingConcepts: Array.isArray(val.missingConcepts) ? val.missingConcepts : [],
          affectedParagraphs: affected,
          canInferFromRead: Boolean(val.canInferFromRead),
          urgency: _validUrgency(val.urgency),
        });
      } else {
        results.set(bs.aoi.id, _defaultGapResult(bs, affected, graph));
      }
    }

    return results;
  } catch (err) {
    console.error('Gap analysis error:', err);
    return _defaultGapAnalysis(significant, graph);
  }
}

function _validUrgency(u: string): GapAnalysisResult['urgency'] {
  const valid = ['critical', 'high', 'medium', 'low'];
  return valid.includes(u) ? u as GapAnalysisResult['urgency'] : 'medium';
}

function _defaultGapResult(bs: BlindSpot, affected: string[], graph: DependencyGraph): GapAnalysisResult {
  const node = graph.get(bs.aoi.id);
  return {
    blindSpotId: bs.aoi.id,
    explanation: `This paragraph (importance ${bs.importance}/10) was ${bs.behavior === 'zero_fixation' ? 'never looked at' : 'barely skimmed'}.`,
    missingConcepts: node?.introduces ?? [],
    affectedParagraphs: affected,
    canInferFromRead: false,
    urgency: bs.importance >= 9 ? 'critical' : bs.importance >= 7 ? 'high' : 'medium',
  };
}

function _defaultGapAnalysis(blindSpots: BlindSpot[], graph: DependencyGraph): Map<string, GapAnalysisResult> {
  const m = new Map<string, GapAnalysisResult>();
  for (const bs of blindSpots) {
    m.set(bs.aoi.id, _defaultGapResult(bs, [], graph));
  }
  return m;
}

function defaultScores(aois: AOI[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const aoi of aois) m.set(aoi.id, 5);
  return m;
}
