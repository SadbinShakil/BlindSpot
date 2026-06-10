import React, { useState } from 'react';
import { FileText, AlignLeft, Type, Image, Target, Zap, Crosshair, Layers, ChevronRight } from 'lucide-react';

// ── Level: what granularity are you testing? ──────────────────────────
export type TestingLevel = 'page' | 'paragraph' | 'word' | 'image_table';

export interface LevelConfig {
  id: TestingLevel;
  label: string;
  shortLabel: string;
  question: string;
  description: string;
  expectation: string;
  icon: React.ReactNode;
  color: string;
  bg: string;
  border: string;
  badgeColor: string;
  accuracyLevels: string[];
}

export const LEVEL_CONFIGS: LevelConfig[] = [
  {
    id: 'page',
    label: 'Page Level',
    shortLabel: 'Page',
    question: 'Can the webcam tell which page I am on?',
    description: 'You will read across multiple pages. After the session you confirm which pages you actually visited. The system checks whether gaze tracking correctly detected each page visit.',
    expectation: 'Easiest level — pages are large. Expect high accuracy. If even this fails, the system is not usable at all.',
    icon: <FileText size={15} />,
    color: 'text-blue-400',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/30',
    badgeColor: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
    accuracyLevels: ['page'],
  },
  {
    id: 'paragraph',
    label: 'Paragraph Level',
    shortLabel: 'Paragraph',
    question: 'Can the webcam tell which paragraph I am reading?',
    description: 'You read normally. After the session you confirm which paragraphs you actually read. The system checks whether it correctly detected each paragraph as read or skipped.',
    expectation: 'The most important level for this system — it powers blind spot detection. The result directly answers whether webcam tracking is feasible for reading analysis.',
    icon: <AlignLeft size={15} />,
    color: 'text-indigo-400',
    bg: 'bg-indigo-500/10',
    border: 'border-indigo-500/30',
    badgeColor: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
    accuracyLevels: ['paragraph'],
  },
  {
    id: 'word',
    label: 'Word Level',
    shortLabel: 'Word',
    question: 'Can the webcam detect which individual words I looked at?',
    description: 'Same reading session. After annotation the system checks how many individual words in paragraphs you confirmed reading actually received a gaze fixation.',
    expectation: 'Hardest level — webcam gaze error is typically wider than a single word. Expect low accuracy. The result answers whether word-level tracking is feasible at all with a webcam.',
    icon: <Type size={15} />,
    color: 'text-amber-400',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/30',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    accuracyLevels: ['word'],
  },
  {
    id: 'image_table',
    label: 'Image & Table Level',
    shortLabel: 'Image/Table',
    question: 'Can the webcam detect when I look at figures and tables?',
    description: 'You read normally, including looking at any figures or tables. After the session you confirm which images and tables you actually viewed. The system checks if gaze tracking detected those.',
    expectation: 'Figures and tables are large regions — easier than words but harder than whole pages. Tests whether the system can distinguish text reading from figure viewing.',
    icon: <Image size={15} />,
    color: 'text-violet-400',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/30',
    badgeColor: 'bg-violet-500/20 text-violet-300 border-violet-500/30',
    accuracyLevels: ['image', 'table'],
  },
];

// ── Algorithm: how should detection work? ─────────────────────────────
export type DetectionCondition = 'direct' | 'gaussian' | 'linesnap' | 'hybrid';

export interface AlgorithmConfig {
  id: DetectionCondition;
  label: string;
  shortLabel: string;
  description: string;
  detail: string;
  icon: React.ReactNode;
  color: string;
  bg: string;
  border: string;
  badgeColor: string;
}

export const ALGORITHM_CONFIGS: AlgorithmConfig[] = [
  {
    id: 'direct',
    label: 'Exact Gaze',
    shortLabel: 'Exact',
    description: 'Your gaze must land exactly inside a paragraph to count',
    detail: 'No error tolerance. If webcam noise pushes your gaze point outside the paragraph boundary, it gets no credit. Shows the absolute worst case — the floor of what raw gaze can do.',
    icon: <Target size={14} />,
    color: 'text-red-400',
    bg: 'bg-red-500/10',
    border: 'border-red-500/30',
    badgeColor: 'bg-red-500/20 text-red-300 border-red-500/30',
  },
  {
    id: 'gaussian',
    label: 'Nearest Paragraph',
    shortLabel: 'Nearest',
    description: 'Whichever paragraph your gaze spent the most time near gets the credit',
    detail: 'Watches where your eyes have been for the last 2 seconds. The paragraph you were near the longest wins — even if gaze drifted 200-300px off it. More forgiving of webcam noise.',
    icon: <Zap size={14} />,
    color: 'text-amber-400',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/30',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  },
  {
    id: 'linesnap',
    label: 'Line Snap',
    shortLabel: 'Line Snap',
    description: 'Locks onto the nearest line of text your eyes are on, updated every frame',
    detail: 'Finds the line of text closest to your gaze vertically, then the nearest word on that line. Snaps to the paragraph containing it. No time window — updates 30 times per second.',
    icon: <Crosshair size={14} />,
    color: 'text-blue-400',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/30',
    badgeColor: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  },
  {
    id: 'hybrid',
    label: 'Full System',
    shortLabel: 'Full',
    description: 'All methods combined — best overall accuracy',
    detail: 'Uses "nearest paragraph" as the main signal, switches to line snap right after you scroll, and also improves calibration every time you click. Expected to give the highest accuracy across all levels.',
    icon: <Layers size={14} />,
    color: 'text-green-400',
    bg: 'bg-green-500/10',
    border: 'border-green-500/30',
    badgeColor: 'bg-green-500/20 text-green-300 border-green-500/30',
  },
];

// ── Component ─────────────────────────────────────────────────────────
interface Props {
  defaultLevel: TestingLevel;
  defaultAlgorithm: DetectionCondition;
  onStart: (level: TestingLevel, algorithm: DetectionCondition) => void;
  onCancel: () => void;
}

type Step = 'level' | 'algorithm';

export default function ConditionPicker({ defaultLevel, defaultAlgorithm, onStart, onCancel }: Props) {
  const [step, setStep] = useState<Step>('level');
  const [selectedLevel, setSelectedLevel] = useState<TestingLevel>(defaultLevel);
  const [selectedAlgo, setSelectedAlgo] = useState<DetectionCondition>(defaultAlgorithm);

  const levelCfg = LEVEL_CONFIGS.find(c => c.id === selectedLevel)!;
  const algoCfg  = ALGORITHM_CONFIGS.find(c => c.id === selectedAlgo)!;

  return (
    <div className="fixed inset-0 z-[24000] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-lg shadow-2xl flex flex-col max-h-[94vh]">

        {/* Header */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-zinc-800 shrink-0">
          <div className="flex-1 min-w-0">
            {/* Step indicator */}
            <div className="flex items-center gap-2 mb-1.5">
              <button
                onClick={() => setStep('level')}
                className={`text-[10px] font-bold px-2 py-0.5 rounded transition ${step === 'level' ? 'bg-blue-500/20 text-blue-300' : 'text-zinc-600 hover:text-zinc-400'}`}
              >
                1 · What level
              </button>
              <ChevronRight size={10} className="text-zinc-700" />
              <button
                onClick={() => setStep('algorithm')}
                className={`text-[10px] font-bold px-2 py-0.5 rounded transition ${step === 'algorithm' ? 'bg-blue-500/20 text-blue-300' : 'text-zinc-600 hover:text-zinc-400'}`}
              >
                2 · Which algorithm
              </button>
            </div>
            <h2 className="font-bold text-white text-sm">
              {step === 'level' ? 'What are you testing today?' : 'Which detection method?'}
            </h2>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              {step === 'level'
                ? 'Pick one level per session. Run the same PDF 4 times to cover all levels.'
                : 'Pick how the system detects what you\'re reading. Run all 4 algorithms to compare.'}
            </p>
          </div>
          <button
            onClick={onCancel}
            className="text-zinc-500 hover:text-zinc-200 w-7 h-7 flex items-center justify-center rounded-lg hover:bg-zinc-800 transition shrink-0 text-lg font-bold"
          >×</button>
        </div>

        {/* Step 1 — Level */}
        {step === 'level' && (
          <div className="p-4 flex flex-col gap-2 overflow-y-auto">
            {LEVEL_CONFIGS.map(c => {
              const isSelected = selectedLevel === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedLevel(c.id)}
                  className={`w-full text-left rounded-xl border p-3.5 transition-all ${
                    isSelected ? `${c.bg} ${c.border}` : 'bg-zinc-900/40 border-zinc-800 hover:bg-zinc-800/60 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`shrink-0 mt-0.5 ${isSelected ? c.color : 'text-zinc-600'}`}>{c.icon}</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className={`text-[11px] font-bold ${isSelected ? c.color : 'text-zinc-300'}`}>{c.label}</span>
                        {isSelected && <span className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full border ${c.badgeColor}`}>selected</span>}
                      </div>
                      <p className={`text-[11px] font-medium ${isSelected ? 'text-zinc-200' : 'text-zinc-400'}`}>{c.question}</p>
                      {isSelected && (
                        <p className={`text-[10px] mt-1 leading-relaxed font-medium ${c.color}`}>{c.expectation}</p>
                      )}
                    </div>
                    <div className={`shrink-0 w-4 h-4 rounded-full border-2 mt-0.5 flex items-center justify-center ${isSelected ? c.border : 'border-zinc-700'}`}>
                      {isSelected && <div className={`w-2 h-2 rounded-full ${c.color.replace('text-', 'bg-')}`} />}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Step 2 — Algorithm */}
        {step === 'algorithm' && (
          <div className="p-4 flex flex-col gap-2 overflow-y-auto">
            {ALGORITHM_CONFIGS.map(c => {
              const isSelected = selectedAlgo === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedAlgo(c.id)}
                  className={`w-full text-left rounded-xl border p-3.5 transition-all ${
                    isSelected ? `${c.bg} ${c.border}` : 'bg-zinc-900/40 border-zinc-800 hover:bg-zinc-800/60 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`shrink-0 mt-0.5 ${isSelected ? c.color : 'text-zinc-600'}`}>{c.icon}</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className={`text-[11px] font-bold ${isSelected ? c.color : 'text-zinc-300'}`}>{c.label}</span>
                        {isSelected && <span className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full border ${c.badgeColor}`}>selected</span>}
                      </div>
                      <p className="text-[10px] text-zinc-400 leading-relaxed">{c.description}</p>
                      {isSelected && (
                        <p className="text-[10px] text-zinc-500 mt-1.5 leading-relaxed border-t border-zinc-800/60 pt-1.5">{c.detail}</p>
                      )}
                    </div>
                    <div className={`shrink-0 w-4 h-4 rounded-full border-2 mt-0.5 flex items-center justify-center ${isSelected ? c.border : 'border-zinc-700'}`}>
                      {isSelected && <div className={`w-2 h-2 rounded-full ${c.color.replace('text-', 'bg-')}`} />}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-zinc-800 flex items-center gap-3 shrink-0">
          <button
            onClick={onCancel}
            className="text-xs px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 transition"
          >
            Cancel
          </button>

          {step === 'level' ? (
            <button
              onClick={() => setStep('algorithm')}
              className="ml-auto flex items-center gap-2 text-xs px-5 py-2 rounded-lg font-semibold transition text-white bg-blue-600 hover:bg-blue-500 shadow-lg shadow-blue-900/30"
            >
              Next — pick algorithm <ChevronRight size={12} />
            </button>
          ) : (
            <>
              <button
                onClick={() => setStep('level')}
                className="text-xs px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-400 transition"
              >
                ← Back
              </button>
              {/* Summary of both selections */}
              <div className="flex items-center gap-1.5 flex-1 justify-center">
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${levelCfg.badgeColor}`}>{levelCfg.shortLabel}</span>
                <span className="text-zinc-700 text-[10px]">+</span>
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${algoCfg.badgeColor}`}>{algoCfg.shortLabel}</span>
              </div>
              <button
                onClick={() => onStart(selectedLevel, selectedAlgo)}
                className="flex items-center gap-2 text-xs px-5 py-2 rounded-lg font-semibold transition text-white bg-blue-600 hover:bg-blue-500 shadow-lg shadow-blue-900/30"
              >
                Start Session
              </button>
            </>
          )}
        </div>

      </div>
    </div>
  );
}
