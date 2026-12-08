export type WaterRiseLabel = 'Slow' | 'Medium' | 'Fast' | 'Very fast';

export type WeatherProfile = {
  weekdayIndex: number;
  weekdayName: string;
  name: string;
  currentMult: number;
  hazardCount: number;
  waterRise: WaterRiseLabel;
  lockSpeedMult: number;
};

export type DayInfo = {
  dayNumber: number;
  utcDate: string;
  seed: number;
  weather: WeatherProfile;
  nextResetMs: number;
};

const MS_PER_DAY = 86_400_000;
const EPOCH_UTC_MS = Date.UTC(2026, 11, 1, 0, 0, 0);

const WEEKDAY_CURVE: readonly WeatherProfile[] = [
  {
    weekdayIndex: 0,
    weekdayName: 'Sun',
    name: 'Cyclone',
    currentMult: 1.6,
    hazardCount: 8,
    waterRise: 'Very fast',
    lockSpeedMult: 1.32,
  },
  {
    weekdayIndex: 1,
    weekdayName: 'Mon',
    name: 'Drizzle',
    currentMult: 1.0,
    hazardCount: 2,
    waterRise: 'Slow',
    lockSpeedMult: 0.85,
  },
  {
    weekdayIndex: 2,
    weekdayName: 'Tue',
    name: 'Showers',
    currentMult: 1.1,
    hazardCount: 3,
    waterRise: 'Slow',
    lockSpeedMult: 0.92,
  },
  {
    weekdayIndex: 3,
    weekdayName: 'Wed',
    name: 'Swell',
    currentMult: 1.2,
    hazardCount: 4,
    waterRise: 'Medium',
    lockSpeedMult: 1.0,
  },
  {
    weekdayIndex: 4,
    weekdayName: 'Thu',
    name: 'Storm',
    currentMult: 1.3,
    hazardCount: 5,
    waterRise: 'Medium',
    lockSpeedMult: 1.08,
  },
  {
    weekdayIndex: 5,
    weekdayName: 'Fri',
    name: 'Squall',
    currentMult: 1.4,
    hazardCount: 6,
    waterRise: 'Fast',
    lockSpeedMult: 1.18,
  },
  {
    weekdayIndex: 6,
    weekdayName: 'Sat',
    name: 'Monsoon',
    currentMult: 1.5,
    hazardCount: 7,
    waterRise: 'Fast',
    lockSpeedMult: 1.25,
  },
];

export const getCurrentUtcDayNumber = (nowMs: number = Date.now()): number => {
  const diffDays = Math.floor((nowMs - EPOCH_UTC_MS) / MS_PER_DAY);
  return Math.max(1, diffDays + 1);
};

export const getDaySeed = (dayNumber: number): number => {
  let h = (dayNumber * 0x9e3779b1) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h === 0 ? 1 : h;
};

export const getDayInfo = (
  nowMs: number = Date.now(),
  overrideDayNumber?: number
): DayInfo => {
  const currentDay = getCurrentUtcDayNumber(nowMs);
  const dayNumber =
    overrideDayNumber !== undefined && overrideDayNumber >= 1
      ? Math.floor(overrideDayNumber)
      : currentDay;

  const dayStartMs = EPOCH_UTC_MS + (dayNumber - 1) * MS_PER_DAY;
  const dateObj = new Date(dayStartMs);
  const weekdayIndex = dateObj.getUTCDay();
  const weather = WEEKDAY_CURVE[weekdayIndex] ?? WEEKDAY_CURVE[1]!;

  const yyyy = dateObj.getUTCFullYear();
  const mm = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getUTCDate()).padStart(2, '0');

  const currentDayEndMs = EPOCH_UTC_MS + currentDay * MS_PER_DAY;
  const nextResetMs = Math.max(0, currentDayEndMs - nowMs);

  return {
    dayNumber,
    utcDate: `${yyyy}-${mm}-${dd}`,
    seed: getDaySeed(dayNumber),
    weather,
    nextResetMs,
  };
};

export type SeededRng = {
  next: () => number;
  range: (min: number, max: number) => number;
  int: (minInclusive: number, maxInclusive: number) => number;
  pick: <T>(items: readonly T[]) => T;
  shuffle: <T>(items: readonly T[]) => T[];
};

export const createRng = (seed: number): SeededRng => {
  let state = seed >>> 0;
  if (state === 0) state = 0x6d2b79f5;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const range = (min: number, max: number): number => min + (max - min) * next();

  const int = (minInclusive: number, maxInclusive: number): number =>
    Math.floor(next() * (maxInclusive - minInclusive + 1)) + minInclusive;

  const pick = <T>(items: readonly T[]): T => {
    const idx = Math.floor(next() * items.length);
    const chosen = items[idx] ?? items[0];
    if (chosen === undefined) {
      throw new Error('Cannot pick from empty array');
    }
    return chosen;
  };

  const shuffle = <T>(items: readonly T[]): T[] => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const a = copy[i];
      const b = copy[j];
      if (a !== undefined && b !== undefined) {
        copy[i] = b;
        copy[j] = a;
      }
    }
    return copy;
  };

  return { next, range, int, pick, shuffle };
};
