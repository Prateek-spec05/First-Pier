import { redis } from '@devvit/web/server';
import type {
  ArchiveDaySummary,
  CargoType,
  GhostDefinition,
  InputSpan,
  LeaderboardEntry,
  PlayerDailyResult,
  ReliefState,
} from '../../shared/api';
import { generateDailyDelta } from '../../shared/deltaMap';
import { clamp } from '../../shared/math';
import { createRng, getCurrentUtcDayNumber, getDayInfo } from '../../shared/rng';
import { formatShareLine } from '../../shared/sim';

type StoredEntry = {
  username: string;
  score: number;
  firstDocks: number;
  totalPiers: number;
  draftBonus: number;
  elapsedMs: number;
  cargoType: CargoType;
  isBot?: boolean;
};

type StoredRun = {
  username: string;
  cargoType: CargoType;
  inputs: InputSpan[];
  score: number;
  firstDocks: number;
  elapsedMs: number;
};

type StoredStreak = {
  count: number;
  lastDay: number;
};

const SEEDED_CAPTAINS: readonly {
  username: string;
  cargoType: CargoType;
  baseScore: number;
  firstDocks: number;
  elapsedMs: number;
}[] = [
  { username: 'RiverSage', cargoType: 'heavy', baseScore: 760, firstDocks: 3, elapsedMs: 69400 },
  { username: 'SiltRunner', cargoType: 'medium', baseScore: 635, firstDocks: 3, elapsedMs: 71800 },
  { username: 'TideWatcher', cargoType: 'light', baseScore: 510, firstDocks: 3, elapsedMs: 73500 },
  { username: 'ReedSkiff', cargoType: 'medium', baseScore: 415, firstDocks: 2, elapsedMs: 75000 },
  { username: 'MonsoonFox', cargoType: 'light', baseScore: 300, firstDocks: 2, elapsedMs: 75000 },
];

export const toCompositeScore = (score: number, elapsedMs: number): number => {
  const tieBreaker = 75_000 - clamp(Math.round(elapsedMs), 0, 75_000);
  return Math.max(0, Math.round(score)) * 100_000 + tieBreaker;
};

const lbKey = (day: number): string => `day:${day}:lb`;
const entriesKey = (day: number): string => `day:${day}:entries`;
const seededKey = (day: number): string => `day:${day}:seeded`;
const playedKey = (day: number, user: string): string => `day:${day}:played:${user}`;
const runKey = (day: number, user: string): string => `day:${day}:run:${user}`;
const realRunListKey = (day: number): string => `day:${day}:realruns`;
const reliefKey = (day: number): string => `day:${day}:relief`;
const championKey = (day: number): string => `day:${day}:champion`;
const streakKey = (user: string): string => `streak:${user}`;
const userGhostsKey = (day: number, user: string): string => `day:${day}:ghosts:${user}`;

const parseJson = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const ensureDaySeeded = async (dayNumber: number): Promise<void> => {
  const already = await redis.get(seededKey(dayNumber));
  if (already) return;

  const info = getDayInfo(Date.now(), dayNumber);
  const rng = createRng(info.seed ^ 0x51a7);
  const members: { member: string; score: number }[] = [];
  const hashValues: Record<string, string> = {};

  for (const cap of SEEDED_CAPTAINS) {
    const jitterScore = Math.max(150, cap.baseScore + rng.int(-45, 55));
    const jitterMs = clamp(cap.elapsedMs + rng.int(-2200, 1200), 48_000, 75_000);
    const entry: StoredEntry = {
      username: cap.username,
      score: jitterScore,
      firstDocks: cap.firstDocks,
      totalPiers: 5,
      draftBonus: rng.int(20, 70),
      elapsedMs: jitterMs,
      cargoType: cap.cargoType,
      isBot: true,
    };
    members.push({
      member: cap.username,
      score: toCompositeScore(jitterScore, jitterMs),
    });
    hashValues[cap.username] = JSON.stringify(entry);
  }

  await redis.zAdd(lbKey(dayNumber), ...members);
  await redis.hSet(entriesKey(dayNumber), hashValues);

  const existingRelief = await redis.get(reliefKey(dayNumber));
  if (!existingRelief) {
    const startDeliveries = 18 + rng.int(4, 24);
    await redis.set(reliefKey(dayNumber), String(startDeliveries));
  }

  await redis.set(seededKey(dayNumber), '1');
};

export const seedArchiveDays = async (currentDay: number): Promise<void> => {
  const start = Math.max(1, currentDay - 4);
  for (let d = start; d <= currentDay; d++) {
    await ensureDaySeeded(d);
  }
};

export const getReliefState = async (dayNumber: number): Promise<ReliefState> => {
  const raw = await redis.get(reliefKey(dayNumber));
  const deliveries = raw ? Math.max(0, parseInt(raw, 10) || 0) : 0;

  if (deliveries < 100) {
    return {
      deliveries,
      target: 100,
      percent: Math.min(100, Math.round((deliveries / 100) * 100)),
      milestoneName: 'Supply Drop',
      nextModifier: 'At 100 deliveries: +2 Bonus Crates in channels tomorrow',
    };
  }
  if (deliveries < 250) {
    return {
      deliveries,
      target: 250,
      percent: Math.min(100, Math.round((deliveries / 250) * 100)),
      milestoneName: 'Floodgate Hold',
      nextModifier: 'At 250 deliveries: Slower rising-water locks tomorrow',
    };
  }
  return {
    deliveries,
    target: 500,
    percent: Math.min(100, Math.round((deliveries / 500) * 100)),
    milestoneName: 'Delta Beacon',
    nextModifier: 'Community milestone active: Highwater Beacon lit!',
  };
};

export const getLeaderboard = async (
  dayNumber: number,
  username: string | null,
  limit: number = 10
): Promise<{
  entries: LeaderboardEntry[];
  playerEntry: LeaderboardEntry | null;
  playersToday: number;
}> => {
  await ensureDaySeeded(dayNumber);
  const [totalCard, topMembers, allEntriesRaw] = await Promise.all([
    redis.zCard(lbKey(dayNumber)),
    redis.zRange(lbKey(dayNumber), 0, limit - 1, { by: 'rank', reverse: true }),
    redis.hGetAll(entriesKey(dayNumber)),
  ]);

  const entries: LeaderboardEntry[] = [];
  for (let i = 0; i < topMembers.length; i++) {
    const item = topMembers[i];
    if (!item) continue;
    const parsed = parseJson<StoredEntry>(allEntriesRaw[item.member]);
    if (!parsed) continue;
    entries.push({
      rank: i + 1,
      username: parsed.username,
      score: parsed.score,
      firstDocks: parsed.firstDocks,
      totalPiers: parsed.totalPiers,
      elapsedMs: parsed.elapsedMs,
      cargoType: parsed.cargoType,
      ...(parsed.isBot ? { isBot: true } : {}),
    });
  }

  let playerEntry: LeaderboardEntry | null = null;
  if (username) {
    const existingInTop = entries.find((e) => e.username === username);
    if (existingInTop) {
      playerEntry = existingInTop;
    } else {
      const zRankIdx = await redis.zRank(lbKey(dayNumber), username);
      const parsed = parseJson<StoredEntry>(allEntriesRaw[username]);
      if (zRankIdx !== undefined && parsed) {
        const rank = Math.max(1, totalCard - zRankIdx);
        playerEntry = {
          rank,
          username: parsed.username,
          score: parsed.score,
          firstDocks: parsed.firstDocks,
          totalPiers: parsed.totalPiers,
          elapsedMs: parsed.elapsedMs,
          cargoType: parsed.cargoType,
        };
      }
    }
  }

  return {
    entries,
    playerEntry,
    playersToday: totalCard,
  };
};

export const getPlayerStreak = async (
  username: string | null,
  currentDay: number
): Promise<number> => {
  if (!username) return 0;
  const raw = await redis.get(streakKey(username));
  const parsed = parseJson<StoredStreak>(raw);
  if (!parsed) return 0;
  // Active if played today or yesterday
  if (parsed.lastDay >= currentDay - 1) {
    return parsed.count;
  }
  return 0;
};

export const updatePlayerStreak = async (
  username: string,
  dayNumber: number
): Promise<number> => {
  const raw = await redis.get(streakKey(username));
  const parsed = parseJson<StoredStreak>(raw);
  let nextCount = 1;
  if (parsed) {
    if (parsed.lastDay === dayNumber) {
      nextCount = parsed.count;
    } else if (parsed.lastDay === dayNumber - 1) {
      nextCount = parsed.count + 1;
    }
  }
  const updated: StoredStreak = { count: nextCount, lastDay: dayNumber };
  await redis.set(streakKey(username), JSON.stringify(updated));
  return nextCount;
};

export const getGhostsForDay = async (
  dayNumber: number,
  username: string | null
): Promise<GhostDefinition[]> => {
  const map = generateDailyDelta(dayNumber);
  const botBronze = map.botRoutes[0];
  const botSilver = map.botRoutes[1];
  const botGold = map.botRoutes[2];

  const defaultGhosts: GhostDefinition[] = [
    {
      id: 'bot-bronze',
      label: botBronze ? botBronze.label : 'Bronze Skiff',
      kind: 'bot',
      tier: 'bronze',
      cargoType: botBronze ? botBronze.cargoType : 'light',
    },
    {
      id: 'bot-silver',
      label: botSilver ? botSilver.label : 'Silver Courier',
      kind: 'bot',
      tier: 'silver',
      cargoType: botSilver ? botSilver.cargoType : 'medium',
    },
    {
      id: 'bot-gold',
      label: botGold ? botGold.label : 'Gold Ace',
      kind: 'bot',
      tier: 'gold',
      cargoType: botGold ? botGold.cargoType : 'heavy',
    },
  ];

  // Look for yesterday's champion real ghost first, then today's real player near rank
  let realGhost: GhostDefinition | null = null;
  if (dayNumber > 1) {
    const champUsername = await redis.get(championKey(dayNumber - 1));
    if (champUsername && champUsername !== username) {
      const rawRun = await redis.get(runKey(dayNumber - 1, champUsername));
      const run = parseJson<StoredRun>(rawRun);
      if (run && run.inputs.length > 0) {
        realGhost = {
          id: `champ-${run.username}`,
          label: `Champ ${run.username}`,
          kind: 'champion',
          tier: 'player',
          cargoType: run.cargoType,
          inputs: run.inputs,
        };
      }
    }
  }

  if (!realGhost) {
    const rawList = await redis.get(realRunListKey(dayNumber));
    const names = parseJson<string[]>(rawList) ?? [];
    const candidateName = names.find((n) => n !== username);
    if (candidateName) {
      const rawRun = await redis.get(runKey(dayNumber, candidateName));
      const run = parseJson<StoredRun>(rawRun);
      if (run && run.inputs.length > 0) {
        realGhost = {
          id: `rival-${run.username}`,
          label: `u/${run.username}`,
          kind: 'rival',
          tier: 'player',
          cargoType: run.cargoType,
          inputs: run.inputs,
        };
      }
    }
  }

  if (realGhost) {
    // 2 bots + 1 real-player ghost per GDD Section 6
    return [realGhost, defaultGhosts[1]!, defaultGhosts[2]!];
  }

  return defaultGhosts;
};

export const getPlayerDailyResult = async (
  dayNumber: number,
  username: string | null
): Promise<PlayerDailyResult | null> => {
  if (!username) return null;
  const rawEntry = await redis.hGet(entriesKey(dayNumber), username);
  const parsed = parseJson<StoredEntry>(rawEntry);
  if (!parsed) return null;

  const { playerEntry, playersToday } = await getLeaderboard(dayNumber, username, 10);
  const rank = playerEntry ? playerEntry.rank : Math.max(1, playersToday);

  return {
    score: parsed.score,
    firstDocks: parsed.firstDocks,
    totalPiers: parsed.totalPiers,
    draftBonus: parsed.draftBonus,
    elapsedMs: parsed.elapsedMs,
    cargoType: parsed.cargoType,
    rank,
    totalPlayers: playersToday,
    shareLine: formatShareLine({
      dayNumber,
      firstDocks: parsed.firstDocks,
      totalPiers: parsed.totalPiers,
      elapsedMs: parsed.elapsedMs,
      cargoType: parsed.cargoType,
      rank,
    }),
  };
};

export const recordScoredRun = async (params: {
  dayNumber: number;
  username: string;
  cargoType: CargoType;
  inputs: InputSpan[];
  score: number;
  firstDocks: number;
  totalPiers: number;
  draftBonus: number;
  elapsedMs: number;
}): Promise<{
  alreadyPlayedToday: boolean;
  result: PlayerDailyResult;
  streak: number;
  playersToday: number;
  leaderboard: LeaderboardEntry[];
  relief: ReliefState;
}> => {
  const {
    dayNumber,
    username,
    cargoType,
    inputs,
    score,
    firstDocks,
    totalPiers,
    draftBonus,
    elapsedMs,
  } = params;

  await ensureDaySeeded(dayNumber);

  // Atomic check per GDD Section 8: day:{n}:played:{user} with incrBy
  const playCount = await redis.incrBy(playedKey(dayNumber, username), 1);
  if (playCount > 1) {
    const existing = await getPlayerDailyResult(dayNumber, username);
    const lb = await getLeaderboard(dayNumber, username, 10);
    const streak = await getPlayerStreak(username, getCurrentUtcDayNumber());
    const relief = await getReliefState(dayNumber);
    const fallbackResult: PlayerDailyResult = existing ?? {
      score,
      firstDocks,
      totalPiers,
      draftBonus,
      elapsedMs,
      cargoType,
      rank: lb.playersToday,
      totalPlayers: lb.playersToday,
      shareLine: formatShareLine({
        dayNumber,
        firstDocks,
        totalPiers,
        elapsedMs,
        cargoType,
        rank: lb.playersToday,
      }),
    };
    return {
      alreadyPlayedToday: true,
      result: fallbackResult,
      streak,
      playersToday: lb.playersToday,
      leaderboard: lb.entries,
      relief,
    };
  }

  const entry: StoredEntry = {
    username,
    score,
    firstDocks,
    totalPiers,
    draftBonus,
    elapsedMs,
    cargoType,
  };
  const runData: StoredRun = {
    username,
    cargoType,
    inputs,
    score,
    firstDocks,
    elapsedMs,
  };

  await Promise.all([
    redis.zAdd(lbKey(dayNumber), {
      member: username,
      score: toCompositeScore(score, elapsedMs),
    }),
    redis.hSet(entriesKey(dayNumber), { [username]: JSON.stringify(entry) }),
    redis.set(runKey(dayNumber, username), JSON.stringify(runData)),
    firstDocks > 0 ? redis.incrBy(reliefKey(dayNumber), firstDocks) : Promise.resolve(0),
  ]);

  // Append username to real runs list (keep up to 25)
  const rawNames = await redis.get(realRunListKey(dayNumber));
  const names = parseJson<string[]>(rawNames) ?? [];
  if (!names.includes(username)) {
    names.unshift(username);
    if (names.length > 25) names.length = 25;
    await redis.set(realRunListKey(dayNumber), JSON.stringify(names));
  }

  // Update champion pointer if #1 real player
  const topReal = await redis.zRange(lbKey(dayNumber), 0, 5, { by: 'rank', reverse: true });
  for (const item of topReal) {
    if (names.includes(item.member)) {
      await redis.set(championKey(dayNumber), item.member);
      break;
    }
  }

  const [streak, lb, relief] = await Promise.all([
    updatePlayerStreak(username, dayNumber),
    getLeaderboard(dayNumber, username, 10),
    getReliefState(dayNumber),
  ]);

  const rank = lb.playerEntry ? lb.playerEntry.rank : Math.max(1, lb.playersToday);
  const result: PlayerDailyResult = {
    score,
    firstDocks,
    totalPiers,
    draftBonus,
    elapsedMs,
    cargoType,
    rank,
    totalPlayers: lb.playersToday,
    shareLine: formatShareLine({
      dayNumber,
      firstDocks,
      totalPiers,
      elapsedMs,
      cargoType,
      rank,
    }),
  };

  return {
    alreadyPlayedToday: false,
    result,
    streak,
    playersToday: lb.playersToday,
    leaderboard: lb.entries,
    relief,
  };
};

export const getArchiveDays = async (currentDay: number): Promise<ArchiveDaySummary[]> => {
  await seedArchiveDays(currentDay);
  const summaries: ArchiveDaySummary[] = [];
  const start = Math.max(1, currentDay - 4);
  for (let d = currentDay - 1; d >= start; d--) {
    const dayInfo = getDayInfo(Date.now(), d);
    const lb = await getLeaderboard(d, null, 1);
    const top = lb.entries[0];
    summaries.push({
      dayNumber: d,
      utcDate: dayInfo.utcDate,
      weather: dayInfo.weather,
      topScore: top ? top.score : 0,
      topCaptain: top ? top.username : 'RiverSage',
      playersCount: lb.playersToday,
    });
  }
  return summaries;
};

export const saveUserGhosts = async (
  dayNumber: number,
  username: string,
  ghosts: readonly GhostDefinition[]
): Promise<void> => {
  await redis.set(userGhostsKey(dayNumber, username), JSON.stringify(ghosts));
};

export const loadUserGhosts = async (
  dayNumber: number,
  username: string
): Promise<GhostDefinition[] | null> => {
  const raw = await redis.get(userGhostsKey(dayNumber, username));
  return parseJson<GhostDefinition[]>(raw);
};

