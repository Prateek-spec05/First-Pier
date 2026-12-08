import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { InitResponse } from '../shared/api';
import { getDayInfo } from '../shared/rng';

const formatShortDate = (utcDate: string): string => {
  const parts = utcDate.split('-');
  if (parts.length !== 3) return utcDate;
  const year = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const dt = new Date(Date.UTC(year, month, day));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
};

export const Splash = () => {
  const fallbackDay = getDayInfo();
  const [initData, setInitData] = useState<InitResponse | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch('/api/init');
        if (!res.ok) return;
        const json: InitResponse = await res.json();
        if (active && json.type === 'init') {
          setInitData(json);
        }
      } catch {
        // Fallback day info stays visible even if offline/slow
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const dayInfo = initData ? initData.dayInfo : fallbackDay;
  const playersToday = initData ? initData.playersToday : 0;
  const streak = initData ? initData.streak : 0;
  const reliefPercent = initData ? initData.relief.percent : 0;

  return (
    <div className="relative flex h-dvh w-screen flex-col items-center justify-between overflow-hidden bg-[#F5EDE0] px-5 py-4 text-[#0F2933]">
      {/* Animated Paper-Cut River Background */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full"
        viewBox="0 0 400 320"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        {/* Main River Channel */}
        <path
          d="M 85 -20 C 125 60, 60 140, 105 220 C 130 270, 95 310, 115 340 L 295 340 C 270 280, 325 220, 285 150 C 255 95, 315 40, 275 -20 Z"
          fill="#1E6D7D"
        />
        {/* Paper-cut Lighter Current Strip */}
        <path
          d="M 135 -20 C 165 65, 115 140, 155 215 C 180 265, 145 310, 165 340 L 245 340 C 225 275, 270 215, 235 145 C 210 90, 255 35, 225 -20 Z"
          fill="#2D8A9C"
          opacity="0.65"
        />
        {/* Central Sandbar Islet */}
        <path
          d="M 188 108 C 206 104, 218 122, 210 144 C 202 164, 180 162, 175 142 C 170 124, 174 112, 188 108 Z"
          fill="#F5EDE0"
          stroke="#0F2933"
          strokeWidth="2.5"
        />
        {/* Stilt Pier on Bank */}
        <g transform="translate(274, 128)">
          <rect x="0" y="6" width="24" height="10" rx="2" fill="#DDA13B" stroke="#0F2933" strokeWidth="2" />
          <line x1="5" y1="16" x2="5" y2="23" stroke="#0F2933" strokeWidth="2" />
          <line x1="19" y1="16" x2="19" y2="23" stroke="#0F2933" strokeWidth="2" />
        </g>

        {/* Animated Flowing Current Chevrons */}
        <g className="animate-river-drift" stroke="#F5EDE0" strokeWidth="2" strokeLinecap="round" fill="none" opacity="0.45">
          <polyline points="152,30 160,20 168,30" />
          <polyline points="222,74 230,64 238,74" />
          <polyline points="142,165 150,155 158,165" />
          <polyline points="236,215 244,205 252,215" />
          <polyline points="178,275 186,265 194,275" />
        </g>

        {/* Animated Skiffs Racing */}
        <g className="animate-skiff-bob" transform="translate(154, 198)">
          <path d="M 0 -13 L 8 8 L 0 4 L -8 8 Z" fill="#D94E28" stroke="#0F2933" strokeWidth="2" />
          <path d="M -5 12 L 0 22 L 5 12" fill="none" stroke="#F5EDE0" strokeWidth="1.6" opacity="0.7" />
        </g>
        <g className="animate-ripple-pulse" transform="translate(226, 172)">
          <path d="M 0 -11 L 7 7 L 0 4 L -7 7 Z" fill="#DDA13B" stroke="#0F2933" strokeWidth="1.8" opacity="0.92" />
        </g>
      </svg>

      {/* Top Bar: Day #N, Date, Weather */}
      <header className="relative z-10 flex w-full max-w-md items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 rounded-full border-2 border-[#0F2933] bg-[#F5EDE0]/95 px-3 py-1 text-xs font-bold tracking-wide shadow-[0_2px_0_#0F2933]">
          <span className="tabular-nums">DAY #{dayInfo.dayNumber}</span>
          <span className="opacity-40">·</span>
          <span>{formatShortDate(dayInfo.utcDate)}</span>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#0F2933] bg-[#F5EDE0]/95 px-3 py-1 text-xs font-bold shadow-[0_2px_0_#0F2933]">
          <span className="inline-block h-2 w-2 rounded-full bg-[#D94E28]" />
          <span>
            {dayInfo.weather.weekdayName} · {dayInfo.weather.name} ×{dayInfo.weather.currentMult.toFixed(1)}
          </span>
        </div>
      </header>

      {/* Center Title Card */}
      <main className="relative z-10 flex flex-col items-center text-center">
        <div className="rounded-2xl border-2 border-[#0F2933] bg-[#F5EDE0]/95 px-6 py-4 shadow-[0_4px_0_#0F2933]">
          <p className="text-[11px] font-bold tracking-[0.22em] text-[#1E6D7D] uppercase">
            Daily Delta Courier
          </p>
          <h1 className="mt-0.5 text-3xl font-black tracking-tight text-[#0F2933] sm:text-4xl">
            FIRST PIER
          </h1>
          <p className="mt-1 text-xs font-medium text-[#0F2933]/80">
            Four captains. One rising river. First dock takes all.
          </p>
        </div>

        <button
          type="button"
          onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
          className="mt-4 inline-flex cursor-pointer items-center gap-2.5 rounded-full border-2 border-[#0F2933] bg-[#D94E28] px-8 py-3 text-base font-extrabold tracking-wide text-[#F5EDE0] shadow-[0_4px_0_#0F2933] transition-transform active:translate-y-0.5 active:shadow-[0_2px_0_#0F2933]"
        >
          <span>Play</span>
          <span aria-hidden="true">→</span>
        </button>
      </main>

      {/* Bottom Compact Stats Row */}
      <footer className="relative z-10 flex w-full max-w-md items-center justify-center gap-2.5">
        <div className="flex flex-1 items-center justify-between rounded-xl border-2 border-[#0F2933] bg-[#F5EDE0]/95 px-3 py-2 text-xs shadow-[0_2px_0_#0F2933]">
          <div className="flex flex-col">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F2933]/65">
              Captains Today
            </span>
            <span className="tabular-nums text-sm font-black">
              {initData ? playersToday : '—'}
            </span>
          </div>
          <div className="h-6 w-px bg-[#0F2933]/20" />
          <div className="flex flex-col text-center">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F2933]/65">
              Your Streak
            </span>
            <span className="tabular-nums text-sm font-black text-[#D94E28]">
              {initData ? `${streak}d` : '—'}
            </span>
          </div>
          <div className="h-6 w-px bg-[#0F2933]/20" />
          <div className="flex flex-col text-right">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F2933]/65">
              Village Relief
            </span>
            <span className="tabular-nums text-sm font-black text-[#1E6D7D]">
              {initData ? `${reliefPercent}%` : '—'}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
