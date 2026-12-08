import type {
  CargoType,
  GhostDefinition,
  InitResponse,
} from '../../shared/api';
import { CargoGlyph } from './CargoGlyph';

type BriefingViewProps = {
  data: InitResponse;
  isArchiveDay: boolean;
  selectedCargo: CargoType;
  onSelectCargo: (cargo: CargoType) => void;
  onStartRun: () => void;
  onOpenArchive: () => void;
  onReturnToday: () => void;
  onViewTodayResult: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
};

const CARGO_OPTIONS: readonly {
  type: CargoType;
  title: string;
  basePts: number;
  firstDockPts: number;
  speedBars: number;
  steerBars: number;
  tag: string;
}[] = [
  {
    type: 'light',
    title: 'Light',
    basePts: 100,
    firstDockPts: 150,
    speedBars: 5,
    steerBars: 5,
    tag: 'Swift & nimble',
  },
  {
    type: 'medium',
    title: 'Medium',
    basePts: 150,
    firstDockPts: 225,
    speedBars: 3,
    steerBars: 3,
    tag: 'Balanced hull',
  },
  {
    type: 'heavy',
    title: 'Heavy',
    basePts: 220,
    firstDockPts: 330,
    speedBars: 2,
    steerBars: 2,
    tag: 'High payout',
  },
];

const renderBars = (filled: number) => (
  <span className="inline-flex gap-0.5" aria-hidden="true">
    {[1, 2, 3, 4, 5].map((n) => (
      <span
        key={n}
        className={`h-1.5 w-2.5 rounded-xs border border-[#0F2933] ${
          n <= filled ? 'bg-[#1E6D7D]' : 'bg-[#F5EDE0]'
        }`}
      />
    ))}
  </span>
);

const ghostBadgeColor = (g: GhostDefinition): string => {
  if (g.kind === 'champion' || g.kind === 'rival') return 'bg-[#D94E28] text-[#F5EDE0]';
  if (g.tier === 'gold') return 'bg-[#DDA13B] text-[#0F2933]';
  if (g.tier === 'silver') return 'bg-[#0F2933]/15 text-[#0F2933]';
  return 'bg-[#0F2933]/10 text-[#0F2933]';
};

export const BriefingView = ({
  data,
  isArchiveDay,
  selectedCargo,
  onSelectCargo,
  onStartRun,
  onOpenArchive,
  onReturnToday,
  onViewTodayResult,
  soundEnabled,
  onToggleSound,
}: BriefingViewProps) => {
  const { dayInfo, ghosts, hasPlayedToday, streak, relief } = data;
  const isPracticeMode = isArchiveDay || hasPlayedToday;

  return (
    <div className="flex h-dvh w-screen flex-col justify-between overflow-hidden bg-[#F5EDE0] px-4 py-3 text-[#0F2933]">
      {/* Header */}
      <header className="mx-auto flex w-full max-w-lg items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full border-2 border-[#0F2933] bg-[#1E6D7D] px-2.5 py-0.5 text-xs font-black text-[#F5EDE0] tabular-nums">
            DAY #{dayInfo.dayNumber}
          </span>
          <span className="text-xs font-bold text-[#0F2933]/80">
            {dayInfo.weather.weekdayName} · {dayInfo.weather.name} (×
            {dayInfo.weather.currentMult.toFixed(1)})
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isArchiveDay ? (
            <button
              type="button"
              onClick={onReturnToday}
              className="cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#DDA13B] px-2.5 py-1 text-[11px] font-extrabold"
            >
              Today
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenArchive}
              className="cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#F5EDE0] px-2.5 py-1 text-[11px] font-extrabold hover:bg-[#0F2933]/5"
            >
              Archive
            </button>
          )}
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Mute sound' : 'Enable sound'}
            className="cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#F5EDE0] px-2.5 py-1 text-[11px] font-extrabold"
          >
            {soundEnabled ? 'SFX On' : 'SFX Off'}
          </button>
        </div>
      </header>

      {/* Main Briefing Body */}
      <main className="mx-auto flex w-full max-w-lg flex-col gap-2.5">
        {/* Weather & Mode Strip */}
        <div className="flex items-center justify-between rounded-xl border-2 border-[#0F2933] bg-[#1E6D7D]/12 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold">
            <span>{dayInfo.weather.hazardCount} hazards</span>
            <span className="opacity-40">·</span>
            <span>Rise: {dayInfo.weather.waterRise}</span>
            <span className="opacity-40">·</span>
            <span>Streak: {streak}d</span>
          </div>
          <span
            className={`shrink-0 rounded-full border border-[#0F2933] px-2 py-0.5 text-[10px] font-black uppercase ${
              isPracticeMode
                ? 'bg-[#DDA13B] text-[#0F2933]'
                : 'bg-[#D94E28] text-[#F5EDE0]'
            }`}
          >
            {isArchiveDay
              ? 'Archive Practice'
              : hasPlayedToday
                ? 'Practice Run'
                : 'Scored Daily'}
          </span>
        </div>

        {/* Cargo Selection */}
        <section>
          <div className="mb-1.5 flex items-baseline justify-between">
            <h2 className="text-sm font-black uppercase tracking-wide">
              1. Pick Starting Cargo
            </h2>
            <span className="text-[11px] font-semibold text-[#0F2933]/70">
              ×1.5 First Dock · Grab more crates mid-run
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {CARGO_OPTIONS.map((opt) => {
              const active = selectedCargo === opt.type;
              return (
                <button
                  key={opt.type}
                  type="button"
                  onClick={() => onSelectCargo(opt.type)}
                  className={`flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border-2 border-[#0F2933] p-2.5 text-left transition-transform ${
                    active
                      ? 'bg-[#DDA13B]/35 shadow-[0_3px_0_#0F2933] -translate-y-0.5'
                      : 'bg-[#F5EDE0] hover:bg-[#0F2933]/5'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <CargoGlyph cargo={opt.type} size={24} />
                    <span className="tabular-nums text-xs font-black text-[#D94E28]">
                      +{opt.firstDockPts}
                    </span>
                  </div>
                  <div>
                    <div className="text-sm font-black leading-tight">{opt.title}</div>
                    <div className="text-[10px] font-semibold text-[#0F2933]/70">
                      {opt.tag}
                    </div>
                  </div>
                  <div className="flex w-full flex-col gap-1 text-[10px] font-bold">
                    <div className="flex items-center justify-between">
                      <span>SPD</span>
                      {renderBars(opt.speedBars)}
                    </div>
                    <div className="flex items-center justify-between">
                      <span>TRN</span>
                      {renderBars(opt.steerBars)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Rival Captains & Community Relief */}
        <section className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-xl border-2 border-[#0F2933] bg-[#F5EDE0] px-3 py-2">
            <div className="mb-1 text-[10px] font-black uppercase tracking-wider text-[#0F2933]/70">
              Today&apos;s 3 Rival Ghosts
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ghosts.slice(0, 3).map((g) => (
                <span
                  key={g.id}
                  className={`inline-flex items-center gap-1 rounded-full border border-[#0F2933] px-2 py-0.5 text-[11px] font-bold ${ghostBadgeColor(
                    g
                  )}`}
                >
                  {g.label}
                </span>
              ))}
            </div>
          </div>

          <div className="rounded-xl border-2 border-[#0F2933] bg-[#F5EDE0] px-3 py-2">
            <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-[#0F2933]/70">
              <span>Village Relief</span>
              <span className="tabular-nums text-[#1E6D7D]">
                {relief.deliveries}/{relief.target}
              </span>
            </div>
            <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full border border-[#0F2933] bg-[#F5EDE0]">
              <div
                className="h-full bg-[#1E6D7D] transition-all"
                style={{ width: `${relief.percent}%` }}
              />
            </div>
            <p className="mt-1 truncate text-[10px] font-semibold text-[#0F2933]/75">
              {relief.nextModifier}
            </p>
          </div>
        </section>
      </main>

      {/* Bottom Launch Bar */}
      <footer className="mx-auto flex w-full max-w-lg items-center justify-between gap-2.5">
        {hasPlayedToday && !isArchiveDay && (
          <button
            type="button"
            onClick={onViewTodayResult}
            className="cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#F5EDE0] px-4 py-3 text-xs font-extrabold shadow-[0_3px_0_#0F2933] active:translate-y-0.5"
          >
            Leaderboard
          </button>
        )}
        <button
          type="button"
          onClick={onStartRun}
          className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-[#0F2933] bg-[#D94E28] px-6 py-3 text-base font-black text-[#F5EDE0] shadow-[0_4px_0_#0F2933] transition-transform active:translate-y-0.5 active:shadow-[0_2px_0_#0F2933]"
        >
          <span>{isPracticeMode ? 'Launch Practice Run' : 'Launch Daily Run (75s)'}</span>
          <span aria-hidden="true">→</span>
        </button>
      </footer>
    </div>
  );
};
