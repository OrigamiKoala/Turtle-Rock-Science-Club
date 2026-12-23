import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, CircleHelp, Lightbulb, LogOut, Map as MapIcon, Maximize2, Minus, Plus, RotateCcw, Settings, Volume2, VolumeX, X } from 'lucide-react';
import { UserProfile } from '../../types';
import { GAME_VIEWS, useGameProgress } from '../games/GameView';
import { Museum, Target } from './engine/Museum';
import type { Quality } from './engine/pipeline';
import { FullGame, STATION_TEXT } from './content';
import layout from './layout.json';

const GravitySlingshotPage = React.lazy(() => import('../GravitySlingshotPage'));
const MolarCruciblePage = React.lazy(() => import('../MolarCruciblePage'));
const CircuitLoopPage = React.lazy(() => import('../CircuitLoopPage'));
const TitrationLab = React.lazy(() => import('../TitrationLab'));

interface Props {
  userProfile: UserProfile;
  onUpdateXp: (xp: number, badge?: string) => void;
  onExit: () => void;
}
interface Progress {
  solved: Record<string, number[]>;
  guess: Record<string, number>;
}
const KEY = 'tr_sc_museum_progress';
const QKEY = 'tr_sc_museum_quality';
const XP = 5;
const TOTAL = Object.values(STATION_TEXT).reduce((n, s) => n + s.steps.length, 0);

function load(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (p && typeof p.solved === 'object') return { solved: p.solved ?? {}, guess: p.guess ?? {} };
  } catch {
    // storage unavailable
  }
  return { solved: {}, guess: {} };
}
const save = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    // storage unavailable
  }
};

const panel = 'rounded-3xl border-2 border-[#e8efe9]/12 bg-[#0d181b]/95 text-[#e8efe9] shadow-[0_10px_40px_rgba(0,0,0,0.45)]';
const green = 'inline-flex items-center justify-center gap-2 rounded-full bg-[#6CC24A] px-5 py-2.5 font-display text-sm font-bold text-[#14351F] shadow-[0_3px_0_#4C9A3A] transition-all hover:bg-[#5bb33b] active:translate-y-0.5 cursor-pointer';
const quiet = 'inline-flex items-center justify-center gap-2 rounded-full border-2 border-[#e8efe9]/18 px-4 py-2 font-display text-sm font-bold text-[#e8efe9] transition-colors hover:border-[#8fe07a]/70 cursor-pointer';
const round = 'grid h-11 w-11 place-items-center rounded-full border-2 border-[#e8efe9]/15 bg-[#0d181b]/85 text-[#e8efe9] transition-colors hover:border-[#8fe07a]/70 cursor-pointer';

export default function MuseumPage({ userProfile, onUpdateXp, onExit }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const mus = useRef<Museum | null>(null);
  const [prog, setProg] = useState({ p: 0, label: 'Opening the doors' });
  const [ready, setReady] = useState(false);
  const [inside, setInside] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [near, setNear] = useState<Target | null>(null);
  const [note, setNote] = useState<Target | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [msg, setMsg] = useState('');
  const [hint, setHint] = useState(0);
  const [nudge, setNudge] = useState(0);
  const [room, setRoom] = useState('atrium');
  const [sheet, setSheet] = useState<'map' | 'help' | 'settings' | null>(null);
  const [kiosk, setKiosk] = useState<FullGame | null>(null);
  const [muted, setMuted] = useState(false);
  const [quality, setQualityState] = useState<Quality>('high');
  const [, bump] = useState(0);
  const [progress, setProgress] = useState<Progress>(load);
  const progRef = useRef(progress);
  progRef.current = progress;
  const xpRef = useRef(onUpdateXp);
  xpRef.current = onUpdateXp;
  const coarse = useMemo(() => matchMedia('(pointer: coarse)').matches, []);
  const reduce = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, []);

  const setGate = useCallback((id: string | null, i: number) => {
    const m = mus.current;
    if (!m) return;
    const st = id ? STATION_TEXT[id]?.steps[i] : null;
    m.locked = !!st?.predict && progRef.current.guess[`${id}:${i}`] === undefined;
  }, []);

  const openStep = useCallback(
    (id: string, i: number) => {
      setStep(i);
      setMsg('');
      setHint(0);
      const m = mus.current;
      m?.stations.get(id)?.setStep(i);
      setGate(id, i);
      if (!m) return;
      const wide = matchMedia('(min-width: 1024px)').matches;
      m.inset = wide ? { left: 386, top: 76, right: 28, bottom: 28 } : { left: 12, top: 68, right: 12, bottom: innerHeight * 0.46 + 16 };
      m.reframe();
    },
    [setGate],
  );

  useEffect(() => {
    document.title = 'Science Museum | Turtle Rock Science Club';
    const q = (() => {
      try {
        return localStorage.getItem(QKEY) as Quality | null;
      } catch {
        return null;
      }
    })();
    // a fresh canvas each time: a WebGL context that was let go cannot be used again
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 h-full w-full touch-none outline-none';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '3D science museum. Use the Map button to go to an exhibit.');
    holder.current!.replaceChildren(canvas);
    let m: Museum;
    try {
      m = new Museum(
        canvas,
        `${import.meta.env.BASE_URL}museum/`,
        {
          progress: (p, label) => setProg({ p, label }),
          ready: () => setReady(true),
          near: (t) => {
            setNear(t);
            setNote((n) => (n && t?.id !== n.id ? null : n));
          },
          focus: (id) => {
            setFocus(id);
            setNote(null);
            if (id) {
              const done = progRef.current.solved[id] ?? [];
              const n = STATION_TEXT[id].steps.length;
              const first = Array.from({ length: n }, (_, i) => i).find((i) => !done.includes(i));
              openStep(id, first ?? 0);
            } else m.locked = false;
          },
          say: setMsg,
          solve: (id, i) => {
            const old = progRef.current.solved[id] ?? [];
            if (old.includes(i)) return bump((n) => n + 1);
            const next = { ...progRef.current, solved: { ...progRef.current.solved, [id]: [...old, i] } };
            progRef.current = next;
            setProgress(next);
            save(KEY, JSON.stringify(next));
            xpRef.current(XP);
          },
          touch: () => bump((n) => n + 1),
          locked: () => setNudge((n) => n + 1),
          room: setRoom,
          quality: setQualityState,
          lost: () => setFailed('The graphics driver stopped. Reload the page to come back in.'),
        },
        reduce,
        q && ['low', 'medium', 'high'].includes(q) ? q : null,
      );
    } catch (e) {
      console.error(e);
      setFailed('This browser could not start 3D graphics. Every game is still on its own page.');
      return;
    }
    mus.current = m;
    setQualityState(m.quality);
    m.load().catch((e) => {
      console.error(e);
      setFailed('Some of the museum did not download. Check the connection and reload the page.');
    });
    return () => {
      mus.current = null;
      setReady(false);
      m.dispose();
      canvas.remove();
    };
  }, [openStep, reduce]);

  useEffect(() => {
    const f = () => {
      const m = mus.current;
      if (m) m.inset = innerWidth >= 1024 ? { left: 386, top: 76, right: 28, bottom: 28 } : { left: 12, top: 68, right: 12, bottom: innerHeight * 0.46 + 16 };
    };
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);

  // the world waits while a sheet or a full game is on top of it
  useEffect(() => {
    mus.current?.setPaused(!inside || !!sheet || !!kiosk || !!failed);
  }, [inside, sheet, kiosk, failed, ready]);

  useEffect(() => {
    if (kiosk) return;
    const w = window as unknown as { __sim?: unknown };
    const hook = {
      museum: () => mus.current,
      getState: () => ({ ready, inside, focus, step, room, near, solved: progRef.current.solved, msg }),
      enter: () => setInside(true),
      openStep,
    };
    w.__sim = hook;
    return () => {
      if (w.__sim === hook) delete w.__sim;
    };
  });

  const use = useCallback((t: Target) => {
    if (t.kind === 'station') mus.current?.focus(t.id);
    else setNote((n) => (n?.id === t.id ? null : t));
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Escape') {
        if (kiosk) setKiosk(null);
        else if (sheet) setSheet(null);
        else if (note) setNote(null);
        return;
      }
      if (kiosk || sheet || !inside || focus) return;
      if ((e.code === 'KeyE' || (e.code === 'Enter' && el.tagName !== 'BUTTON')) && near) {
        e.preventDefault();
        use(near);
      }
      if (e.code === 'KeyM') setSheet('map');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [kiosk, sheet, note, near, inside, focus, use]);

  const count = (Object.values(progress.solved) as number[][]).reduce((n, a) => n + a.length, 0);
  const text = focus ? STATION_TEXT[focus] : null;
  const noteText = note ? (layout.cases.find((c) => c.prop === note.id)?.note ?? layout.heroes.find((h) => h.id === note.id)?.note) : null;

  const pickGuess = (i: number) => {
    if (!focus) return;
    const next = { ...progRef.current, guess: { ...progRef.current.guess, [`${focus}:${step}`]: i } };
    progRef.current = next;
    setProgress(next);
    save(KEY, JSON.stringify(next));
    setNudge(0);
    setGate(focus, step);
  };

  return (
    <div className="fixed inset-0 z-50 select-none overflow-hidden bg-[#0b1417] font-sans">
      <div ref={holder} className="absolute inset-0" />

      {inside && !failed && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 sm:p-4">
            <div className={`${focus ? 'max-lg:hidden' : ''} whitespace-nowrap rounded-full border-2 border-[#e8efe9]/12 bg-[#0d181b]/85 px-4 py-2.5 text-sm text-[#e8efe9]`}>
              <span className="font-display font-bold">{layout.rooms[room as keyof typeof layout.rooms]?.name}</span>
              <span className="ml-3 text-[#a9bab8] max-md:hidden">{count} of {TOTAL} puzzles solved</span>
            </div>
            <div className="pointer-events-auto ml-auto flex gap-2">
              <button type="button" className={round} onClick={() => setSheet('map')} aria-label="Map" title="Map (M)"><MapIcon className="h-5 w-5" /></button>
              <button type="button" className={round} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} title={muted ? 'Sound On' : 'Sound Off'} onClick={() => { const v = !muted; setMuted(v); if (mus.current) mus.current.sfx.muted = v; }}>{muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</button>
              <button type="button" className={round} onClick={() => setSheet('settings')} aria-label="Settings" title="Settings"><Settings className="h-5 w-5" /></button>
              <button type="button" className={round} onClick={() => setSheet('help')} aria-label="Help" title="Help"><CircleHelp className="h-5 w-5" /></button>
              <button type="button" className={round} onClick={onExit} aria-label="Leave the museum" title="Leave"><LogOut className="h-5 w-5" /></button>
            </div>
          </div>

          {!focus && near && !note && (
            <div className={`absolute inset-x-0 flex justify-center px-4 ${coarse ? 'bottom-44' : 'bottom-8'}`}>
              <button type="button" onClick={() => use(near)} className={`${green} shadow-[0_3px_0_#4C9A3A,0_10px_30px_rgba(0,0,0,0.4)]`}>
                {!coarse && <kbd className="rounded-md bg-[#14351F]/15 px-2 py-0.5 font-display text-xs">E</kbd>}
                {near.kind === 'station' ? `Try ${near.title}` : `Read About ${near.title}`}
              </button>
            </div>
          )}

          {note && noteText && (
            <div className={`absolute inset-x-0 flex justify-center px-4 ${coarse ? 'bottom-44' : 'bottom-6'}`}>
              <div className={`${panel} w-full max-w-xl p-5`} role="status">
                <div className="flex items-start justify-between gap-4">
                  <h2 className="font-display text-lg font-bold">{note.title}</h2>
                  <button type="button" onClick={() => setNote(null)} aria-label="Close" className="cursor-pointer p-1 text-[#a9bab8] hover:text-[#e8efe9]"><X className="h-5 w-5" /></button>
                </div>
                <p className="mt-1.5 text-[15px] leading-relaxed text-[#cfdad7]">{noteText}</p>
              </div>
            </div>
          )}

          {coarse && !focus && <Stick onMove={(x, y) => { if (mus.current) mus.current.stick = { x, y }; }} />}

          {focus && text && (
            <Card
              key={focus}
              id={focus}
              step={step}
              msg={msg}
              hint={hint}
              nudge={nudge}
              progress={progress}
              museum={mus.current!}
              onHint={() => setHint((h) => Math.min(3, h + 1))}
              onGuess={pickGuess}
              onStep={(i) => openStep(focus, i)}
              onBack={() => mus.current?.leave()}
              onFull={(f) => (f.kind === 'link' ? window.open(f.url, '_blank', 'noopener') : setKiosk(f))}
            />
          )}
        </>
      )}

      {(!inside || failed) && (
        <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-[#0b1417] p-6 text-[#e8efe9]" style={ready && !failed ? { background: 'linear-gradient(180deg, rgba(11,20,23,.55), rgba(11,20,23,.92))' } : undefined}>
          <div className="w-full max-w-lg text-center">
            <h1 className="font-display text-4xl font-bold leading-tight sm:text-5xl">The Science Museum</h1>
            {failed ? (
              <>
                <p className="mx-auto mt-4 max-w-md leading-relaxed text-[#cfdad7]">{failed}</p>
                <div className="mt-6 flex justify-center gap-3">
                  <button type="button" className={green} onClick={() => window.location.reload()}>Reload</button>
                  <button type="button" className={quiet} onClick={onExit}>Go to Interactives</button>
                </div>
              </>
            ) : (
              <>
                <p className="mx-auto mt-4 max-w-md leading-relaxed text-[#cfdad7]">Six halls and sixteen tables where you can try things. The skeletons, rocks and tools in the cases are 3D scans and models you can walk around.</p>
                <div className="mx-auto mt-8 h-2 w-64 overflow-hidden rounded-full bg-[#e8efe9]/12" role="progressbar" aria-valuenow={Math.round(prog.p * 100)} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full rounded-full bg-[#6CC24A] transition-[width] duration-300" style={{ width: `${(ready ? 1 : prog.p) * 100}%` }} />
                </div>
                <p className="mt-3 h-5 text-sm text-[#a9bab8]">{ready ? 'The doors are open' : prog.label}</p>
                <div className="mt-6 flex justify-center gap-3">
                  <button type="button" className={`${green} disabled:cursor-default disabled:opacity-40`} disabled={!ready} onClick={() => setInside(true)}>Walk In</button>
                  <button type="button" className={quiet} onClick={onExit}>Leave</button>
                </div>
                <p className="mx-auto mt-8 max-w-md text-sm leading-relaxed text-[#a9bab8]">
                  {coarse ? 'Use the round pad to walk. Drag anywhere else to look around. Tap a table to use it.' : 'Walk with W A S D or the arrow keys. Drag to look around. Click the floor to walk there, or click a table to use it.'}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {sheet && (
        <Sheet title={{ map: 'Museum Map', help: 'How to Get Around', settings: 'Settings' }[sheet]} onClose={() => setSheet(null)}>
          {sheet === 'map' && <FloorMap progress={progress} at={mus.current ? { x: mus.current.pos.x, z: mus.current.pos.z, yaw: mus.current.yaw } : null} onGo={(id) => { mus.current?.goTo(id); setSheet(null); }} />}
          {sheet === 'help' && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-[15px] text-[#cfdad7]">
              {([
                ['Walk', coarse ? 'Round pad, bottom left' : 'W A S D or arrow keys. Hold Shift to go faster'],
                ['Look', 'Drag'],
                ['Walk to a spot', coarse ? 'Tap the floor' : 'Click the floor'],
                ['Use a table', coarse ? 'Tap it, or tap the green button' : 'Click it, or press E'],
                ['Turn a dial', 'Drag around it. Or open "Controls as Buttons" in the panel'],
                ['Look closer', coarse ? 'Drag to look around a table' : 'Scroll to zoom at a table'],
                ['Step back', coarse ? 'Step Back button' : 'Esc'],
              ] as const).map(([k, v]) => (
                <React.Fragment key={k}><dt className="font-display font-bold text-[#e8efe9]">{k}</dt><dd>{v}</dd></React.Fragment>
              ))}
            </dl>
          )}
          {sheet === 'settings' && (
            <fieldset>
              <legend className="font-display font-bold">Picture Quality</legend>
              <p className="mt-1 text-sm text-[#a9bab8]">If walking feels jerky, choose a lower one.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {(['low', 'medium', 'high'] as const).map((q) => (
                  <button key={q} type="button" aria-pressed={quality === q} onClick={() => { mus.current?.setQuality(q); save(QKEY, q); }} className={`${quiet} capitalize ${quality === q ? '!border-[#8fe07a] !text-[#8fe07a]' : ''}`}>{q}</button>
                ))}
              </div>
              <p className="mt-6 text-sm leading-relaxed text-[#a9bab8]">The Triceratops, Apollo 11 command module, saber tooth and fossil whale are scans from Smithsonian Open Access. Other objects and materials are from Poly Haven. The Moon uses NASA maps from the Lunar Reconnaissance Orbiter.</p>
            </fieldset>
          )}
        </Sheet>
      )}

      {kiosk && createPortal(<Kiosk game={kiosk} userProfile={userProfile} onUpdateXp={onUpdateXp} onClose={() => setKiosk(null)} />, document.body)}
    </div>
  );
}

// ---------------------------------------------------------------- station panel

function Card(p: {
  key?: string;
  id: string;
  step: number;
  msg: string;
  hint: number;
  nudge: number;
  progress: Progress;
  museum: Museum;
  onHint: () => void;
  onGuess: (i: number) => void;
  onStep: (i: number) => void;
  onBack: () => void;
  onFull: (f: FullGame) => void;
}) {
  const t = STATION_TEXT[p.id];
  const s = t.steps[p.step];
  const solved = p.progress.solved[p.id] ?? [];
  const done = solved.includes(p.step);
  const guess = p.progress.guess[`${p.id}:${p.step}`];
  const waiting = !!s.predict && guess === undefined;
  const controls = p.museum.stations.get(p.id)?.controls.filter((c) => !c.hidden) ?? [];
  const [list, setList] = useState(false);
  return (
    <section aria-label={t.title} className={`${panel} absolute inset-x-2 bottom-2 flex max-h-[46%] flex-col overflow-hidden lg:inset-x-auto lg:bottom-auto lg:left-4 lg:top-4 lg:max-h-[calc(100%-2rem)] lg:w-[350px]`}>
      <div className="flex items-center gap-3 px-5 pt-4">
        <button type="button" onClick={p.onBack} aria-label="Step back" title="Step Back (Esc)" className="-ml-1.5 cursor-pointer rounded-full p-1.5 text-[#a9bab8] hover:text-[#e8efe9]"><ArrowLeft className="h-5 w-5" /></button>
        <h2 className="font-display text-xl font-bold">{t.title}</h2>
        {t.steps.length > 1 && (
          <div className="ml-auto flex gap-1.5">
            {t.steps.map((_, i) => {
              const open = i === 0 || solved.includes(i - 1) || solved.includes(i);
              return (
                <button key={i} type="button" disabled={!open} aria-current={i === p.step} aria-label={`Puzzle ${i + 1}${solved.includes(i) ? ', solved' : open ? '' : ', locked'}`} onClick={() => p.onStep(i)} className={`grid h-7 w-7 place-items-center rounded-full border-2 font-display text-xs font-bold ${i === p.step ? 'border-[#8fe07a]' : 'border-[#e8efe9]/18'} ${solved.includes(i) ? 'text-[#8fe07a]' : ''} ${open ? 'cursor-pointer' : 'opacity-35'}`}>
                  {solved.includes(i) ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 pb-4 pt-2.5">
        <p className="text-[15px] leading-relaxed text-[#e8efe9]">{s.goal}</p>

        {s.predict && (waiting ? (
          <div className={`rounded-2xl border-2 p-3.5 ${p.nudge ? 'border-[#ffc857]' : 'border-[#e8efe9]/12'}`}>
            <p className="text-[15px] font-bold leading-snug">{s.predict.q}</p>
            <div className="mt-2.5 flex flex-col gap-2">
              {s.predict.options.map((o, i) => (
                <button key={o} type="button" onClick={() => p.onGuess(i)} className="cursor-pointer rounded-xl border-2 border-[#e8efe9]/15 px-3.5 py-2 text-left text-[15px] hover:border-[#8fe07a]/80">{o}</button>
              ))}
            </div>
            <p className="mt-2.5 text-sm text-[#a9bab8]">Pick your guess. Then the table is yours.</p>
          </div>
        ) : (
          <p className="text-sm text-[#a9bab8]">Your guess: <span className="text-[#e8efe9]">{s.predict.options[guess]}</span></p>
        ))}

        <div aria-live="polite">
          {p.msg && <p className="border-l-4 border-[#ffc857] pl-3 text-[15px] leading-relaxed text-[#f3e3bd]">{p.msg}</p>}
        </div>

        {done && (
          <div className="rounded-2xl bg-[#1b3322] p-4">
            {s.predict && guess !== undefined && <p className="mb-2 text-[15px] font-bold text-[#b9e8a8]">{guess === s.predict.right ? 'Your guess fits what happened.' : `You guessed “${s.predict.options[guess]}”. The table did something else.`}</p>}
            <p className="text-[15px] leading-relaxed text-[#e4f2de]">{s.after}</p>
          </div>
        )}

        {!done && !waiting && p.hint > 0 && (
          <ol className="space-y-2">
            {s.hints.slice(0, p.hint).map((h) => <li key={h} className="flex gap-2.5 text-[15px] leading-relaxed text-[#cfdad7]"><Lightbulb className="mt-1 h-4 w-4 shrink-0 text-[#ffc857]" />{h}</li>)}
          </ol>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {done && p.step < t.steps.length - 1 && <button type="button" className={green} onClick={() => p.onStep(p.step + 1)}>Next Puzzle</button>}
          {!done && !waiting && p.hint < 3 && <button type="button" className={quiet} onClick={p.onHint}><Lightbulb className="h-4 w-4" />{p.hint ? 'Another Hint' : 'Hint'}</button>}
          {!waiting && <button type="button" className={quiet} onClick={() => p.onStep(p.step)}><RotateCcw className="h-4 w-4" />Reset</button>}
        </div>

        {t.full.length > 0 && (
          <div className="border-t-2 border-[#e8efe9]/10 pt-3.5">
            <p className="text-sm text-[#a9bab8]">Full {t.full.length > 1 ? 'games' : 'game'} for this table</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {t.full.map((f) => <button key={f.label} type="button" className={quiet} onClick={() => p.onFull(f)}><Maximize2 className="h-4 w-4" />{f.label}</button>)}
            </div>
          </div>
        )}

        {!waiting && controls.length > 0 && (
          <div className="border-t-2 border-[#e8efe9]/10 pt-3">
            <button type="button" aria-expanded={list} onClick={() => setList(!list)} className="cursor-pointer text-sm text-[#a9bab8] underline underline-offset-4 hover:text-[#e8efe9]">{list ? 'Hide Controls' : 'Controls as Buttons'}</button>
            {list && (
              <ul className="mt-2.5 space-y-1.5">
                {controls.map((c) => {
                  const off = !!c.enabled && !c.enabled();
                  if (off) return null;
                  return (
                    <li key={c.id} className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 leading-snug">{c.label}{c.value && <span className="text-[#8fe07a]"> {c.value()}</span>}</span>
                      {c.nudge && (
                        <>
                          <button type="button" aria-label={`${c.label}: less`} onClick={() => p.museum.useControl(c.id, -1)} className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border-2 border-[#e8efe9]/18 hover:border-[#8fe07a]/70"><Minus className="h-3.5 w-3.5" /></button>
                          <button type="button" aria-label={`${c.label}: more`} onClick={() => p.museum.useControl(c.id, 1)} className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border-2 border-[#e8efe9]/18 hover:border-[#8fe07a]/70"><Plus className="h-3.5 w-3.5" /></button>
                        </>
                      )}
                      {c.press && <button type="button" aria-label={c.label} onClick={() => p.museum.useControl(c.id, 'press')} className="h-8 cursor-pointer rounded-full border-2 border-[#e8efe9]/18 px-3 font-display font-bold hover:border-[#8fe07a]/70">Press</button>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- small parts

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return createPortal(
    <div className="fixed inset-0 z-[90] flex overflow-y-auto bg-black/65 p-4 will-change-transform" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`${panel} m-auto w-full max-w-3xl p-6 font-sans outline-none`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-2xl font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={round}><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function FloorMap({ progress, at, onGo }: { progress: Progress; at: { x: number; z: number; yaw: number } | null; onGo: (id: string) => void }) {
  return (
    <div className="grid gap-5 sm:grid-cols-[1.1fr_1fr]">
      <svg viewBox="-25.5 -33.5 51 50" className="w-full" role="img" aria-label="Floor plan of the museum">
        {Object.entries(layout.rooms).map(([id, r]) => (
          <g key={id}>
            <rect x={r.x[0]} y={r.z[0]} width={r.x[1] - r.x[0]} height={r.z[1] - r.z[0]} rx={0.5} fill="#16282c" stroke="#3a5459" strokeWidth={0.22} />
            <text x={(r.x[0] + r.x[1]) / 2} y={id === 'matter' || id === 'energy' ? r.z[1] - 0.7 : r.z[0] + 2} textAnchor="middle" fontSize={1.35} fill="#a9bab8">{r.name}</text>
          </g>
        ))}
        {layout.doors.map((d, i) => (d.axis === 'x' ? <rect key={i} x={d.at[0] - 0.2} y={d.c - d.w / 2} width={d.at[1] - d.at[0] + 0.4} height={d.w} fill="#16282c" /> : <rect key={i} x={d.c - d.w / 2} y={d.at[0] - 0.2} width={d.w} height={d.at[1] - d.at[0] + 0.4} fill="#16282c" />))}
        {layout.heroes.map((h) => <rect key={h.id} x={h.x - h.w / 2} y={h.z - h.d / 2} width={h.w} height={h.d} rx={h.id === 'apollo' ? h.w / 2 : 0.3} fill="#2c4247" />)}
        {layout.stations.map((s) => {
          const all = STATION_TEXT[s.id].steps.length;
          const n = progress.solved[s.id]?.length ?? 0;
          return (
            <g key={s.id} className="cursor-pointer" onClick={() => onGo(s.id)}>
              <title>{STATION_TEXT[s.id].title}</title>
              <circle cx={s.x} cy={s.z} r={1.15} fill={n === all ? '#6CC24A' : '#ffc857'} />
              <text x={s.x} y={s.z + 0.45} textAnchor="middle" fontSize={1.25} fontWeight={700} fill="#14351F">{layout.stations.indexOf(s) + 1}</text>
            </g>
          );
        })}
        {at && <path d="M0,-1.3 L0.85,0.95 L0,0.45 L-0.85,0.95 Z" fill="#fff" transform={`translate(${at.x} ${at.z}) rotate(${(-at.yaw * 180) / Math.PI})`} />}
      </svg>
      <ul className="space-y-0.5 pr-1 sm:max-h-[52vh] sm:overflow-y-auto">
        {layout.stations.map((s, i) => {
          const all = STATION_TEXT[s.id].steps.length;
          const n = progress.solved[s.id]?.length ?? 0;
          return (
            <li key={s.id}>
              <button type="button" onClick={() => onGo(s.id)} className="flex w-full cursor-pointer items-baseline gap-3 rounded-xl px-2.5 py-1.5 text-left hover:bg-[#e8efe9]/8">
                <span className="w-5 text-right text-sm text-[#a9bab8]">{i + 1}</span>
                <span className="flex-1 font-display font-bold">{STATION_TEXT[s.id].title}</span>
                <span className={`text-sm ${n === all ? 'text-[#8fe07a]' : 'text-[#a9bab8]'}`}>{n}/{all}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Stick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const [p, setP] = useState({ x: 0, y: 0 });
  const box = useRef<HTMLDivElement>(null);
  const go = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2 - 18);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2 - 18);
    const l = Math.max(1, Math.hypot(x, y));
    x /= l;
    y /= l;
    setP({ x, y });
    onMove(x, y);
  };
  const stop = () => {
    setP({ x: 0, y: 0 });
    onMove(0, 0);
  };
  useEffect(() => () => onMove(0, 0), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      ref={box}
      aria-hidden
      className="absolute bottom-6 left-5 h-32 w-32 touch-none rounded-full border-2 border-[#e8efe9]/25 bg-[#0d181b]/55"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); go(e); }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && go(e)}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      <div className="absolute left-1/2 top-1/2 h-14 w-14 rounded-full bg-[#e8efe9]/75" style={{ transform: `translate(calc(-50% + ${p.x * 38}px), calc(-50% + ${p.y * 38}px))` }} />
    </div>
  );
}

/** The site's own full-size games, opened on top of the paused museum. */
function Kiosk({ game, userProfile, onUpdateXp, onClose }: { game: FullGame; userProfile: UserProfile; onUpdateXp: (xp: number, badge?: string) => void; onClose: () => void }) {
  const { gameProgress, solveHandler } = useGameProgress(onUpdateXp);
  useEffect(() => {
    const o = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = o;
    };
  }, []);
  const props = { userProfile, onUpdateXp, onNavigateHome: onClose, onOpenJoin: onClose, onOpenLogin: onClose };
  let body: React.ReactNode = null;
  if (game.kind === 'game') {
    const id = game.id as keyof typeof GAME_VIEWS;
    const { View } = GAME_VIEWS[id];
    body = (
      <div className="mx-auto max-w-7xl p-3 sm:p-6">
        <div className="rounded-[28px] border-2 border-[#1F3A42]/8 bg-white p-5 sm:p-7">
          <View solvedLevels={gameProgress[id]} onSolve={solveHandler(id)} />
        </div>
      </div>
    );
  } else if (game.kind === 'frame') body = <iframe src={`${import.meta.env.BASE_URL}${game.url}`} title={game.label} className="block h-full w-full border-0" allow="fullscreen" />;
  else if (game.kind === 'page') {
    const P = { slingshot: GravitySlingshotPage, crucible: MolarCruciblePage, circuits: CircuitLoopPage, titration: TitrationLab }[game.id];
    body = <P {...props} />;
  }
  return (
    <div role="dialog" aria-modal="true" aria-label={game.label} className="fixed inset-0 z-[80] flex flex-col bg-[#0f1b1e] font-sans will-change-transform">
      <div className="flex shrink-0 items-center justify-between gap-4 border-b-2 border-[#e8efe9]/10 bg-[#0d181b] px-4 py-2.5 text-[#e8efe9]">
        <h2 className="font-display text-lg font-bold">{game.label}</h2>
        <button type="button" onClick={onClose} className={quiet}><ArrowLeft className="h-4 w-4" />Back to the Museum</button>
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <React.Suspense fallback={<p className="p-8 text-[#a9bab8]">Loading</p>}>{body}</React.Suspense>
      </div>
    </div>
  );
}
