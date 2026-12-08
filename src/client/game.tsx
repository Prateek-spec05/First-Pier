import './index.css';

import { showToast } from '@devvit/web/client';
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  ArchiveDaySummary,
  ArchiveResponse,
  CargoType,
  InitResponse,
  InputSpan,
  LeaderboardEntry,
  PlayerDailyResult,
  ReliefState,
  SteerDir,
  SubmitRunResponse,
} from '../shared/api';
import { RUN_DURATION_SECONDS, TICK_RATE, TOTAL_TICKS } from '../shared/deltaMap';
import {
  formatShareLine,
  getNearestGrappleTarget,
  initSimulation,
  stepSimulation,
} from '../shared/sim';
import type { SimState } from '../shared/sim';
import { SoundEffects } from './audio';
import { ArchiveModal } from './components/ArchiveModal';
import { BriefingView } from './components/BriefingView';
import { CargoGlyph } from './components/CargoGlyph';
import { ResultCard } from './components/ResultCard';
import { renderGameCanvas } from './renderer';
import type { FloatingPopup } from './renderer';

type ScreenPhase = 'loading' | 'briefing' | 'running' | 'submitting' | 'result';

type HudSnapshot = {
  timeLeftSec: number;
  score: number;
  firstDocks: number;
  totalPiers: number;
  cargo: CargoType | null;
  draftActive: boolean;
  draftBonus: number;
  grappleReady: boolean;
  grappleCooldownPct: number;
  hint: string;
};

const appendInputTick = (
  spans: InputSpan[],
  steer: SteerDir,
  grapple: boolean
): void => {
  const prev = spans[spans.length - 1];
  if (prev && prev.steer === steer && !prev.grapple && !grapple) {
    prev.ticks += 1;
  } else {
    spans.push({ steer, grapple, ticks: 1 });
  }
};

export const GameApp = () => {
  const [phase, setPhase] = useState<ScreenPhase>('loading');
  const [initData, setInitData] = useState<InitResponse | null>(null);
  const [activeDay, setActiveDay] = useState<number | undefined>(undefined);
  const [isArchiveDay, setIsArchiveDay] = useState(false);
  const [selectedCargo, setSelectedCargo] = useState<CargoType>('medium');
  const [soundEnabled, setSoundEnabled] = useState(false);

  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveDays, setArchiveDays] = useState<ArchiveDaySummary[]>([]);

  const [lastResult, setLastResult] = useState<{
    result: PlayerDailyResult;
    leaderboard: LeaderboardEntry[];
    relief: ReliefState;
    streak: number;
    isPractice: boolean;
    alreadyPlayedToday: boolean;
  } | null>(null);

  const [hud, setHud] = useState<HudSnapshot>({
    timeLeftSec: RUN_DURATION_SECONDS,
    score: 0,
    firstDocks: 0,
    totalPiers: 5,
    cargo: 'medium',
    draftActive: false,
    draftBonus: 0,
    grappleReady: false,
    grappleCooldownPct: 0,
    hint: 'Drag left or right to steer · Reach matching piers first!',
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const soundRef = useRef<SoundEffects>(new SoundEffects());
  const simRef = useRef<SimState | null>(null);
  const recordedInputsRef = useRef<InputSpan[]>([]);
  const popupsRef = useRef<FloatingPopup[]>([]);
  const nextPopupIdRef = useRef(1);
  const processedEventIdxRef = useRef(0);

  // Input refs for 60Hz loop
  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const pointerSteerRef = useRef<SteerDir>(0);
  const dragOriginXRef = useRef<number | null>(null);
  const dragPointerIdRef = useRef<number | null>(null);
  const queuedGrappleRef = useRef(false);
  const isPracticeRunRef = useRef(false);
  const hintTimerRef = useRef<{ text: string; untilTick: number }>({
    text: 'Drag left/right (or A/D) to steer · Claim matching piers first!',
    untilTick: 280,
  });

  const loadInit = useCallback(async (dayOverride?: number) => {
    try {
      const url = dayOverride ? `/api/init?day=${dayOverride}` : '/api/init';
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: InitResponse = await res.json();
      setInitData(json);
      setIsArchiveDay(Boolean(dayOverride));
      setActiveDay(dayOverride);
      setPhase('briefing');
    } catch (err) {
      console.error('Failed to init game:', err);
      showToast('Could not load daily delta — retrying...');
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const res = await fetch('/api/init');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json: InitResponse = await res.json();
        if (!active) return;
        setInitData(json);
        setIsArchiveDay(false);
        setActiveDay(undefined);
        setPhase('briefing');
      } catch (err) {
        console.error('Failed to init game:', err);
        showToast('Could not load daily delta — retrying...');
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, []);

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundRef.current.setEnabled(next);
      return next;
    });
  }, []);

  const handleOpenArchive = useCallback(async () => {
    setArchiveOpen(true);
    setArchiveLoading(true);
    try {
      const res = await fetch('/api/archive');
      if (res.ok) {
        const json: ArchiveResponse = await res.json();
        setArchiveDays(json.days);
      }
    } catch {
      showToast('Could not load archive days');
    } finally {
      setArchiveLoading(false);
    }
  }, []);

  const handleSelectArchiveDay = useCallback(
    (dayNum: number) => {
      setArchiveOpen(false);
      setPhase('loading');
      void loadInit(dayNum);
    },
    [loadInit]
  );

  const handleReturnToday = useCallback(() => {
    setArchiveOpen(false);
    setPhase('loading');
    void loadInit();
  }, [loadInit]);

  const handleViewTodayResult = useCallback(() => {
    if (!initData || !initData.todayResult) return;
    setLastResult({
      result: initData.todayResult,
      leaderboard: initData.leaderboard,
      relief: initData.relief,
      streak: initData.streak,
      isPractice: false,
      alreadyPlayedToday: true,
    });
    setPhase('result');
  }, [initData]);

  const finishAndSubmitRun = useCallback(
    async (sim: SimState, cargo: CargoType, isPractice: boolean) => {
      setPhase('submitting');
      soundRef.current.play('finish');

      const data = initData;
      const dayNumber = sim.map.dayInfo.dayNumber;
      const inputs = recordedInputsRef.current;

      try {
        const res = await fetch('/api/submit-run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dayNumber,
            cargoType: cargo,
            inputs,
            isPractice,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json: SubmitRunResponse = await res.json();

        setLastResult({
          result: json.result,
          leaderboard: json.leaderboard,
          relief: json.relief,
          streak: json.streak,
          isPractice: !json.scored,
          alreadyPlayedToday: json.alreadyPlayedToday,
        });

        if (json.scored && data) {
          setInitData({
            ...data,
            hasPlayedToday: true,
            todayResult: json.result,
            streak: json.streak,
            playersToday: json.playersToday,
            leaderboard: json.leaderboard,
            relief: json.relief,
          });
        }
        setPhase('result');
      } catch (err) {
        console.error('Submit run failed:', err);
        const fallbackRank = data
          ? data.leaderboard.filter((e) => e.score > sim.score).length + 1
          : 1;
        setLastResult({
          result: {
            score: sim.score,
            firstDocks: sim.firstDocks,
            totalPiers: sim.piers.length,
            draftBonus: sim.draftBonus,
            elapsedMs: sim.elapsedMs,
            cargoType: cargo,
            rank: fallbackRank,
            totalPlayers: data ? data.playersToday : 1,
            shareLine: formatShareLine({
              dayNumber,
              firstDocks: sim.firstDocks,
              totalPiers: sim.piers.length,
              elapsedMs: sim.elapsedMs,
              cargoType: cargo,
              rank: fallbackRank,
            }),
          },
          leaderboard: data ? data.leaderboard : [],
          relief: data
            ? data.relief
            : {
                deliveries: sim.firstDocks,
                target: 100,
                percent: sim.firstDocks,
                milestoneName: 'Supply Drop',
                nextModifier: 'Community relief meter updating...',
              },
          streak: data ? data.streak : 0,
          isPractice: true,
          alreadyPlayedToday: false,
        });
        setPhase('result');
      }
    },
    [initData]
  );

  const startRun = useCallback(() => {
    if (!initData) return;
    const practice = isArchiveDay || initData.hasPlayedToday || !initData.isLoggedIn;
    isPracticeRunRef.current = practice;

    const sim = initSimulation(
      initData.dayInfo.dayNumber,
      selectedCargo,
      initData.ghosts
    );
    simRef.current = sim;
    recordedInputsRef.current = [];
    popupsRef.current = [];
    processedEventIdxRef.current = 0;
    keysRef.current = { left: false, right: false };
    pointerSteerRef.current = 0;
    dragOriginXRef.current = null;
    dragPointerIdRef.current = null;
    queuedGrappleRef.current = false;
    hintTimerRef.current = {
      text: 'Drag left/right (or A/D) to steer · Reach matching piers first!',
      untilTick: 280,
    };

    setHud({
      timeLeftSec: RUN_DURATION_SECONDS,
      score: 0,
      firstDocks: 0,
      totalPiers: sim.piers.length,
      cargo: selectedCargo,
      draftActive: false,
      draftBonus: 0,
      grappleReady: false,
      grappleCooldownPct: 0,
      hint: hintTimerRef.current.text,
    });
    setPhase('running');
  }, [initData, isArchiveDay, selectedCargo]);

  // Keyboard controls during run
  useEffect(() => {
    if (phase !== 'running') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keysRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keysRef.current.right = true;
      } else if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        queuedGrappleRef.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keysRef.current.left = false;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keysRef.current.right = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [phase]);

  // Main 60Hz deterministic simulation + render loop
  useEffect(() => {
    if (phase !== 'running') return;
    const canvas = canvasRef.current;
    const sim = simRef.current;
    if (!canvas || !sim) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    const fixedDt = 1000 / TICK_RATE;
    let hudSyncCounter = 0;
    let shownBuoyHint = false;
    let shownEmptyHint = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const frame = (now: number) => {
      const elapsed = Math.min(80, Math.max(0, now - lastTime));
      lastTime = now;
      accumulator += elapsed;

      while (accumulator >= fixedDt && !sim.finished) {
        let steer: SteerDir = pointerSteerRef.current;
        if (keysRef.current.left && !keysRef.current.right) steer = -1;
        else if (keysRef.current.right && !keysRef.current.left) steer = 1;

        const grapple = queuedGrappleRef.current;
        queuedGrappleRef.current = false;

        appendInputTick(recordedInputsRef.current, steer, grapple);
        stepSimulation(sim, steer, grapple);

        // Process simulation events for popups, audio, and contextual hints
        while (processedEventIdxRef.current < sim.events.length) {
          const ev = sim.events[processedEventIdxRef.current];
          processedEventIdxRef.current++;
          if (!ev) continue;

          const color =
            ev.kind === 'pier_claimed' || ev.kind === 'claim_voided'
              ? '#DDA13B'
              : ev.kind === 'pier_stolen' || ev.kind === 'timber_hit' || ev.kind === 'gate_locked'
                ? '#D94E28'
                : '#F5EDE0';

          popupsRef.current.push({
            id: nextPopupIdRef.current++,
            text: ev.text,
            x: ev.x,
            y: ev.y,
            color,
            ageTicks: 0,
            maxTicks: 75,
          });

          if (ev.kind === 'pier_claimed') {
            soundRef.current.play('pier');
            if (!shownEmptyHint) {
              shownEmptyHint = true;
              hintTimerRef.current = {
                text: 'Delivered! Scoop any floating crate for the next pier!',
                untilTick: sim.tick + 210,
              };
            }
          } else if (ev.kind === 'pickup') {
            soundRef.current.play('pickup');
          } else if (ev.kind === 'pier_stolen') {
            soundRef.current.play('stolen');
            hintTimerRef.current = {
              text: `${ev.text} Pivot to another open pier!`,
              untilTick: sim.tick + 200,
            };
          } else if (ev.kind === 'grapple') {
            soundRef.current.play('grapple');
          } else if (ev.kind === 'draft_start') {
            soundRef.current.play('draft');
            hintTimerRef.current = {
              text: 'Drafting rival wake! +Speed & +10 pts/s',
              untilTick: sim.tick + 150,
            };
          } else if (ev.kind === 'timber_hit') {
            soundRef.current.play('hit');
          } else if (ev.kind === 'gate_warn') {
            soundRef.current.play('warn');
            hintTimerRef.current = {
              text: `${ev.text} Reroute before floodgate seals!`,
              untilTick: sim.tick + 220,
            };
          }
        }

        // Age floating popups
        popupsRef.current = popupsRef.current
          .map((p) => ({ ...p, ageTicks: p.ageTicks + 1 }))
          .filter((p) => p.ageTicks < p.maxTicks);

        // One-time contextual buoy hint
        if (!shownBuoyHint && getNearestGrappleTarget(sim)) {
          shownBuoyHint = true;
          hintTimerRef.current = {
            text: 'Buoy in range — tap WHIP (or Space) to sling around the bend!',
            untilTick: sim.tick + 180,
          };
        }

        accumulator -= fixedDt;
      }

      // Render canvas
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderGameCanvas(ctx, sim, popupsRef.current, rect.width, rect.height);
      ctx.restore();

      // Sync React HUD at ~15Hz
      hudSyncCounter++;
      if (hudSyncCounter >= 4 || sim.finished) {
        hudSyncCounter = 0;
        const activeHint =
          sim.tick <= hintTimerRef.current.untilTick ? hintTimerRef.current.text : '';
        setHud({
          timeLeftSec: Math.max(0, (TOTAL_TICKS - sim.tick) / TICK_RATE),
          score: sim.score,
          firstDocks: sim.firstDocks,
          totalPiers: sim.piers.length,
          cargo: sim.player.cargo,
          draftActive: sim.player.draftActive || sim.player.slingshotTicks > 0,
          draftBonus: sim.draftBonus,
          grappleReady: Boolean(getNearestGrappleTarget(sim)),
          grappleCooldownPct: Math.round((sim.player.grappleCooldownTicks / 175) * 100),
          hint: activeHint,
        });
      }

      if (sim.finished) {
        void finishAndSubmitRun(sim, selectedCargo, isPracticeRunRef.current);
        return;
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [phase, selectedCargo, finishAndSubmitRun]);

  // One-thumb pointer drag steering handlers on canvas
  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    dragPointerIdRef.current = e.pointerId;
    dragOriginXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
    // Tap on left/right edges gives immediate responsive steer even before dragging
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    if (relX < 0.36) pointerSteerRef.current = -1;
    else if (relX > 0.64) pointerSteerRef.current = 1;
    else pointerSteerRef.current = 0;
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (dragPointerIdRef.current !== e.pointerId || dragOriginXRef.current === null) {
      return;
    }
    const dx = e.clientX - dragOriginXRef.current;
    if (dx < -10) {
      pointerSteerRef.current = -1;
      if (dx < -45) dragOriginXRef.current = e.clientX + 35;
    } else if (dx > 10) {
      pointerSteerRef.current = 1;
      if (dx > 45) dragOriginXRef.current = e.clientX - 35;
    } else {
      pointerSteerRef.current = 0;
    }
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (dragPointerIdRef.current !== e.pointerId) return;
    dragPointerIdRef.current = null;
    dragOriginXRef.current = null;
    pointerSteerRef.current = 0;
  };

  if (phase === 'loading' || !initData) {
    return (
      <div className="flex h-dvh w-screen flex-col items-center justify-center bg-[#F5EDE0] text-[#0F2933]">
        <div className="rounded-2xl border-2 border-[#0F2933] bg-[#F5EDE0] px-6 py-4 text-center shadow-[0_4px_0_#0F2933]">
          <div className="text-xs font-black uppercase tracking-widest text-[#1E6D7D]">
            Charting Delta
          </div>
          <div className="mt-1 text-lg font-black">Loading First Pier...</div>
        </div>
      </div>
    );
  }

  if (phase === 'briefing') {
    return (
      <>
        <BriefingView
          data={initData}
          isArchiveDay={isArchiveDay}
          selectedCargo={selectedCargo}
          onSelectCargo={setSelectedCargo}
          onStartRun={startRun}
          onOpenArchive={() => void handleOpenArchive()}
          onReturnToday={handleReturnToday}
          onViewTodayResult={handleViewTodayResult}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
        />
        {archiveOpen && (
          <ArchiveModal
            days={archiveDays}
            loading={archiveLoading}
            onSelectDay={handleSelectArchiveDay}
            onClose={() => setArchiveOpen(false)}
          />
        )}
      </>
    );
  }

  if (phase === 'submitting') {
    return (
      <div className="flex h-dvh w-screen flex-col items-center justify-center bg-[#F5EDE0] text-[#0F2933]">
        <div className="rounded-2xl border-2 border-[#0F2933] bg-[#F5EDE0] px-6 py-4 text-center shadow-[0_4px_0_#0F2933]">
          <div className="text-xs font-black uppercase tracking-widest text-[#D94E28]">
            Verifying Logbook
          </div>
          <div className="mt-1 text-lg font-black">Calculating Dock Rank...</div>
        </div>
      </div>
    );
  }

  if (phase === 'result' && lastResult) {
    return (
      <>
        <ResultCard
          dayNumber={activeDay ?? initData.dayInfo.dayNumber}
          subredditName={initData.subredditName}
          username={initData.username}
          isPractice={lastResult.isPractice}
          isArchiveDay={isArchiveDay}
          alreadyPlayedToday={lastResult.alreadyPlayedToday}
          result={lastResult.result}
          streak={lastResult.streak}
          leaderboard={lastResult.leaderboard}
          relief={lastResult.relief}
          onPracticeAgain={() => setPhase('briefing')}
          onOpenArchive={() => void handleOpenArchive()}
          onReturnToday={handleReturnToday}
        />
        {archiveOpen && (
          <ArchiveModal
            days={archiveDays}
            loading={archiveLoading}
            onSelectDay={handleSelectArchiveDay}
            onClose={() => setArchiveOpen(false)}
          />
        )}
      </>
    );
  }

  // Running Canvas View
  const urgentTime = hud.timeLeftSec <= 15;
  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#1E6D7D] touch-none select-none">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        className="block h-full w-full touch-none"
      />

      {/* Minimal Top HUD */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 px-3 pt-2.5">
        <div className="flex items-center gap-1.5">
          <div
            className={`rounded-full border-2 border-[#0F2933] px-3 py-1 text-xs font-black tabular-nums shadow-[0_2px_0_#0F2933] ${
              urgentTime
                ? 'bg-[#D94E28] text-[#F5EDE0]'
                : 'bg-[#F5EDE0]/95 text-[#0F2933]'
            }`}
          >
            {hud.timeLeftSec.toFixed(1)}s
          </div>
          <div className="rounded-full border-2 border-[#0F2933] bg-[#F5EDE0]/95 px-2.5 py-1 text-xs font-black text-[#0F2933] tabular-nums shadow-[0_2px_0_#0F2933]">
            {hud.firstDocks}/{hud.totalPiers} piers · {hud.score}
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <div className="flex items-center gap-1 rounded-full border-2 border-[#0F2933] bg-[#F5EDE0]/95 px-2 py-0.5 text-[11px] font-black shadow-[0_2px_0_#0F2933]">
            {hud.cargo ? (
              <>
                <CargoGlyph cargo={hud.cargo} size={18} />
                <span className="uppercase">{hud.cargo}</span>
              </>
            ) : (
              <span className="px-1 text-[#D94E28]">EMPTY</span>
            )}
          </div>

          <button
            type="button"
            onClick={handleToggleSound}
            className="cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#F5EDE0]/95 px-2.5 py-1 text-[11px] font-black shadow-[0_2px_0_#0F2933]"
          >
            {soundEnabled ? 'SFX' : 'MUTE'}
          </button>

          <button
            type="button"
            onClick={() => setPhase('briefing')}
            className="cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#F5EDE0]/95 px-2.5 py-1 text-[11px] font-black shadow-[0_2px_0_#0F2933]"
          >
            Exit
          </button>
        </div>
      </div>

      {/* Contextual Hint Banner */}
      {hud.hint && (
        <div className="pointer-events-none absolute inset-x-0 top-14 flex justify-center px-4">
          <div className="rounded-full border-2 border-[#0F2933] bg-[#F5EDE0]/95 px-3.5 py-1 text-center text-[11px] font-extrabold text-[#0F2933] shadow-[0_2px_0_#0F2933]">
            {hud.hint}
          </div>
        </div>
      )}

      {/* Wake-Draft Indicator */}
      {hud.draftActive && (
        <div className="pointer-events-none absolute bottom-20 left-3 rounded-full border-2 border-[#0F2933] bg-[#DDA13B] px-3 py-1 text-xs font-black text-[#0F2933] shadow-[0_2px_0_#0F2933]">
          DRAFTING +{hud.draftBonus}
        </div>
      )}

      {/* One-Thumb Action Button (Buoy Grapple Whip) */}
      <div className="absolute bottom-5 right-4 flex flex-col items-end gap-1.5">
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            queuedGrappleRef.current = true;
          }}
          disabled={hud.grappleCooldownPct > 0}
          className={`flex h-16 w-16 cursor-pointer flex-col items-center justify-center rounded-full border-2 border-[#0F2933] text-xs font-black shadow-[0_4px_0_#0F2933] transition-transform active:translate-y-0.5 ${
            hud.grappleReady
              ? 'bg-[#DDA13B] text-[#0F2933] scale-105'
              : hud.grappleCooldownPct > 0
                ? 'bg-[#F5EDE0]/75 text-[#0F2933]/50'
                : 'bg-[#F5EDE0]/95 text-[#0F2933]'
          }`}
        >
          <span>WHIP</span>
          <span className="text-[9px] font-bold">
            {hud.grappleReady
              ? 'READY!'
              : hud.grappleCooldownPct > 0
                ? 'COOL'
                : 'BUOY'}
          </span>
        </button>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GameApp />
  </StrictMode>
);
