import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, RotateCcw, Search, ChevronRight, Zap } from 'lucide-react';
import { UserProfile } from '../types';
import {
  CircuitState,
  createCircuitState,
  isLoopClosed,
  recordTrial,
  stepSimulation,
} from './circuits/physics';
import { STAGES_CONTENT } from './circuits/content';
import { CircuitCanvas } from './circuits/CircuitCanvas';

interface Props {
  userProfile: UserProfile;
  onUpdateXp: (xp: number, badge?: string) => void;
  onNavigateHome: () => void;
  onOpenJoin?: () => void;
  onOpenLogin?: () => void;
}

const STORE_KEY = 'tr_sc_circuit_progress';

function loadCompleted(): number[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (raw && Array.isArray(raw.completed)) return raw.completed;
  } catch {
    /* storage unavailable */
  }
  return [];
}

function saveCompleted(completed: number[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ completed }));
  } catch {
    /* storage unavailable */
  }
}

export default function CircuitLoopPage({
  userProfile: _userProfile,
  onUpdateXp,
  onNavigateHome,
}: Props) {
  const [state, setState] = useState<CircuitState>(createCircuitState);
  const [completedStages, setCompletedStages] = useState<number[]>(loadCompleted);
  const [currentHintIndex, setCurrentHintIndex] = useState<number>(0);
  const [hintRevealed, setHintRevealed] = useState<boolean>(false);

  // Animation frame ref
  const animRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(performance.now());
  const stateRef = useRef<CircuitState>(state);
  stateRef.current = state;

  // Persist completed stages
  useEffect(() => {
    saveCompleted(completedStages);
  }, [completedStages]);

  // Main simulation animation loop
  useEffect(() => {
    const loop = (currentTime: number) => {
      const dt = Math.min((currentTime - lastTimeRef.current) / 1000, 0.1);
      lastTimeRef.current = currentTime;

      setState((prev) => stepSimulation(prev, dt));
      animRef.current = requestAnimationFrame(loop);
    };

    lastTimeRef.current = performance.now();
    animRef.current = requestAnimationFrame(loop);

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, []);

  // Stage configuration setup
  const setStage = useCallback((stageNum: number) => {
    setState((prev) => {
      const next = { ...prev, stage: stageNum };
      if (stageNum === 1) {
        next.switchA = false;
        next.switchB = true;
        next.hasBulb2 = false;
        next.jumperConnected = false;
      } else if (stageNum === 2) {
        next.switchA = true;
        next.switchB = true;
        next.hasBulb2 = false;
        next.jumperConnected = false;
      } else if (stageNum === 3) {
        next.switchA = true;
        next.switchB = true;
        next.hasBulb2 = false;
        next.jumperConnected = false;
      } else if (stageNum === 4) {
        next.switchA = true;
        next.switchB = true;
        next.hasBulb2 = true;
        next.jumperConnected = false;
      }
      return next;
    });

    setCurrentHintIndex(0);
    setHintRevealed(false);
  }, []);

  const handleToggleSwitch = useCallback((name: 'switchA' | 'switchB') => {
    setState((prev) => {
      if (name === 'switchA') return { ...prev, switchA: !prev.switchA };
      return { ...prev, switchB: !prev.switchB };
    });
  }, []);

  const handleToggleJumper = useCallback(() => {
    setState((prev) => ({ ...prev, jumperConnected: !prev.jumperConnected }));
  }, []);

  const handleSelectOption = useCallback((optionId: string) => {
    setState((prev) => ({
      ...prev,
      stagePredictions: {
        ...prev.stagePredictions,
        [`stage${prev.stage}`]: optionId,
      },
    }));
  }, []);

  const handleRecordTrial = useCallback(() => {
    setState((prev) => recordTrial(prev));
  }, []);

  const handleReset = useCallback(() => {
    setState(createCircuitState());
    setCurrentHintIndex(0);
    setHintRevealed(false);
  }, []);

  // Evaluate stage completion
  const stageData = STAGES_CONTENT[state.stage];
  const isStageSolved = useCallback(() => {
    if (state.stage === 1) {
      return state.stagePredictions.stage1 === 'prefilled';
    }
    if (state.stage === 2) {
      return state.stagePredictions.stage2 === 'turns_off' && !state.switchB;
    }
    if (state.stage === 3) {
      return state.stagePredictions.stage3 === 'equal_exit' && isLoopClosed(state);
    }
    if (state.stage === 4) {
      return state.jumperConnected && isLoopClosed(state);
    }
    return false;
  }, [state]);

  const solved = isStageSolved();

  // Award XP upon solving each stage
  useEffect(() => {
    if (solved && !completedStages.includes(state.stage)) {
      setCompletedStages((prev) => [...prev, state.stage]);
      onUpdateXp(15);
    }
  }, [solved, state.stage, completedStages, onUpdateXp]);

  // Expose window.__sim for automated test scripts and verification
  useEffect(() => {
    (window as unknown as { __sim: unknown }).__sim = {
      getState: () => stateRef.current,
      setState: (partial: Partial<CircuitState>) => {
        setState((prev) => ({ ...prev, ...partial }));
      },
      step: (dt: number) => {
        setState((prev) => stepSimulation(prev, dt));
      },
      toggleSwitch: handleToggleSwitch,
      toggleJumper: handleToggleJumper,
      selectOption: handleSelectOption,
      setStage,
      recordTrial: handleRecordTrial,
      reset: handleReset,
    };
  }, [handleToggleSwitch, handleToggleJumper, handleSelectOption, setStage, handleRecordTrial, handleReset]);

  const loopClosed = isLoopClosed(state);
  const selectedOptionId = state.stagePredictions[`stage${state.stage}` as keyof typeof state.stagePredictions];
  const selectedOption = stageData?.options?.find((o) => o.id === selectedOptionId);

  return (
    <div
      className="relative min-h-screen bg-[#090d16] text-slate-100 flex flex-col select-none"
      style={{ fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}
    >
      {/* Top Header */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-4 px-4 sm:px-8 py-3.5 border-b border-white/[0.08] bg-[#0c1220]/80 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNavigateHome}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] rounded-lg transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Interactives</span>
          </button>
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <h1 className="text-sm sm:text-base font-semibold tracking-tight text-white whitespace-nowrap">
              Electric Circuit Loop
            </h1>
          </div>
        </div>

        {/* Stage Navigation Pills */}
        <nav className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          {[1, 2, 3, 4].map((sNum) => {
            const isCurrent = state.stage === sNum;
            const isDone = completedStages.includes(sNum);
            return (
              <button
                key={sNum}
                type="button"
                onClick={() => setStage(sNum)}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  isCurrent
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/20'
                    : isDone
                    ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/40 hover:bg-emerald-900/60'
                    : 'bg-white/[0.04] text-slate-400 border border-white/[0.06] hover:bg-white/[0.08] hover:text-slate-200'
                }`}
              >
                {isDone && <Check className="w-3 h-3 text-emerald-400" />}
                <span>Stage {sNum}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 bg-white/[0.04] hover:bg-white/[0.08] transition-colors cursor-pointer"
            title="Start Over"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </nav>
      </header>

      {/* Main Content Grid */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-6 items-start">
        {/* Left Side: Stage Guide, Predictions & Hints */}
        <section className="flex flex-col gap-4">
          {/* Stage Prompt Card */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0f172a]/90 p-5 space-y-2 shadow-lg">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-400">
              Stage {state.stage} of 4
            </span>
            <h2 className="text-base sm:text-lg font-semibold text-white leading-snug">
              {stageData.prompt}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              {stageData.operatingText}
            </p>
          </div>

          {/* Prediction Selection (Stages 1, 2, 3) */}
          {stageData.options && (
            <div className="rounded-2xl border border-white/[0.08] bg-[#0f172a]/90 p-5 space-y-3 shadow-lg">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                Your Prediction
              </span>
              <div className="space-y-2">
                {stageData.options.map((opt) => {
                  const isSelected = selectedOptionId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectOption(opt.id)}
                      className={`w-full text-left p-3.5 rounded-xl border text-xs sm:text-sm leading-relaxed transition-all cursor-pointer ${
                        isSelected
                          ? 'border-blue-500 bg-blue-950/40 text-blue-100 font-medium'
                          : 'border-white/[0.08] bg-white/[0.02] text-slate-300 hover:bg-white/[0.05] hover:border-white/[0.15]'
                      }`}
                    >
                      {opt.text}
                    </button>
                  );
                })}
              </div>

              {/* Feedback Box */}
              {selectedOption && (
                <div
                  className={`p-3.5 rounded-xl border text-xs sm:text-sm leading-relaxed ${
                    selectedOption.isCorrect
                      ? 'border-emerald-800/60 bg-emerald-950/40 text-emerald-200'
                      : 'border-amber-800/60 bg-amber-950/40 text-amber-200'
                  }`}
                >
                  {selectedOption.feedback}
                </div>
              )}
            </div>
          )}

          {/* Jumper Control (Stage 4) */}
          {state.stage === 4 && (
            <div className="rounded-2xl border border-white/[0.08] bg-[#0f172a]/90 p-5 space-y-3 shadow-lg">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                Jumper Connection
              </span>
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <span className="text-xs sm:text-sm font-medium text-slate-300">
                  {state.jumperConnected ? 'Status: Connected' : 'Status: Gap Open'}
                </span>
                <button
                  type="button"
                  onClick={handleToggleJumper}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    state.jumperConnected
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-blue-600 hover:bg-blue-500 text-white'
                  }`}
                >
                  {state.jumperConnected ? 'Disconnect' : 'Connect Jumper'}
                </button>
              </div>
            </div>
          )}

          {/* Naming / Reveal Card */}
          {solved && (
            <div className="rounded-2xl border border-emerald-700/50 bg-emerald-950/50 p-5 space-y-3 shadow-xl">
              <div className="flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm sm:text-base font-semibold text-emerald-300">
                  {stageData.namingCard.title}
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed">
                {stageData.namingCard.body}
              </p>
              {state.stage < 4 && (
                <button
                  type="button"
                  onClick={() => setStage(state.stage + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors cursor-pointer"
                >
                  <span>Continue to Stage {state.stage + 1}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* 3-Rung Hint Drawer */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0f172a]/90 p-4 space-y-2 shadow-lg">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setHintRevealed(!hintRevealed)}
                className="text-xs font-medium text-blue-400 hover:text-blue-300 underline cursor-pointer"
              >
                {hintRevealed ? 'Hide hint' : 'Need a hint?'}
              </button>
              {hintRevealed && (
                <span className="text-[11px] text-slate-400">
                  Hint {currentHintIndex + 1} of {stageData.hints.length}
                </span>
              )}
            </div>

            {hintRevealed && (
              <div className="p-3 bg-white/[0.03] border-l-2 border-blue-500 text-xs sm:text-sm text-slate-300 space-y-2">
                <p>{stageData.hints[currentHintIndex]}</p>
                {currentHintIndex < stageData.hints.length - 1 && (
                  <button
                    type="button"
                    onClick={() => setCurrentHintIndex((prev) => prev + 1)}
                    className="text-[11px] font-medium text-slate-400 hover:text-slate-200 underline cursor-pointer"
                  >
                    Next Hint
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right Side: Canvas Simulation & Data Memory */}
        <section className="flex flex-col gap-4">
          <div className="relative">
            {/* Top Canvas Controls Bar */}
            <div className="flex items-center justify-between gap-3 mb-2 px-1">
              <div className="flex items-center gap-2">
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold tracking-wide ${
                    loopClosed
                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                      : 'bg-red-950 text-red-300 border border-red-800'
                  }`}
                >
                  {loopClosed ? 'Continuous Loop' : 'Broken Loop'}
                </span>
                <span className="px-2.5 py-1 rounded-full text-xs font-mono bg-slate-800 text-sky-300 border border-slate-700">
                  Flow: {state.meter1Rate} charges/s
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  setState((prev) => ({ ...prev, magnifierActive: !prev.magnifierActive }))
                }
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  state.magnifierActive
                    ? 'bg-blue-950 border-blue-600 text-blue-300'
                    : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Magnifier</span>
              </button>
            </div>

            {/* Interactive Circuit Canvas */}
            <CircuitCanvas
              state={state}
              onToggleSwitch={handleToggleSwitch}
              onToggleJumper={handleToggleJumper}
            />
          </div>

          {/* Trial History Log Table */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0f172a]/90 p-5 space-y-3 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="text-xs sm:text-sm font-semibold uppercase tracking-wide text-slate-300">
                Measurement Log
              </h3>
              <button
                type="button"
                onClick={handleRecordTrial}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/[0.08] transition-colors cursor-pointer"
              >
                Record Flow
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    <th className="py-2 px-2.5">#</th>
                    <th className="py-2 px-2.5">Switch A</th>
                    <th className="py-2 px-2.5">Switch B</th>
                    <th className="py-2 px-2.5">Meter 1 (In)</th>
                    <th className="py-2 px-2.5">Meter 2 (Out)</th>
                    <th className="py-2 px-2.5">Bulb</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {state.trialHistory.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-4 px-2.5 text-center text-slate-500 italic text-xs">
                        No measurements recorded yet. Click &quot;Record Flow&quot; to log.
                      </td>
                    </tr>
                  ) : (
                    state.trialHistory.slice(-5).map((entry) => (
                      <tr key={entry.id} className="text-slate-300">
                        <td className="py-2 px-2.5 text-slate-500">#{entry.id}</td>
                        <td className="py-2 px-2.5">{entry.switchA}</td>
                        <td className="py-2 px-2.5">{entry.switchB}</td>
                        <td className="py-2 px-2.5 text-sky-400 font-mono">{entry.meter1Rate} chg/s</td>
                        <td className="py-2 px-2.5 text-sky-400 font-mono">{entry.meter2Rate} chg/s</td>
                        <td className="py-2 px-2.5">{entry.bulbGlow}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
