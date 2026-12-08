import type { DayInfo, WeatherProfile } from './rng';

export type CargoType = 'light' | 'medium' | 'heavy';

export type SteerDir = -1 | 0 | 1;

export type InputSpan = {
  steer: SteerDir;
  grapple: boolean;
  ticks: number;
};

export type GhostTier = 'bronze' | 'silver' | 'gold' | 'player';

export type GhostDefinition = {
  id: string;
  label: string;
  kind: 'bot' | 'champion' | 'rival';
  tier: GhostTier;
  cargoType: CargoType;
  inputs?: InputSpan[];
};

export type LeaderboardEntry = {
  rank: number;
  username: string;
  score: number;
  firstDocks: number;
  totalPiers: number;
  elapsedMs: number;
  cargoType: CargoType;
  isBot?: boolean;
};

export type ReliefState = {
  deliveries: number;
  target: number;
  percent: number;
  milestoneName: string;
  nextModifier: string;
};

export type PlayerDailyResult = {
  score: number;
  firstDocks: number;
  totalPiers: number;
  draftBonus: number;
  elapsedMs: number;
  cargoType: CargoType;
  rank: number;
  totalPlayers: number;
  shareLine: string;
};

export type InitResponse = {
  type: 'init';
  postId: string;
  username: string;
  isLoggedIn: boolean;
  subredditName: string;
  dayInfo: DayInfo;
  hasPlayedToday: boolean;
  todayResult: PlayerDailyResult | null;
  streak: number;
  playersToday: number;
  leaderboard: LeaderboardEntry[];
  ghosts: GhostDefinition[];
  relief: ReliefState;
};

export type SubmitRunRequest = {
  dayNumber: number;
  cargoType: CargoType;
  inputs: InputSpan[];
  isPractice: boolean;
};

export type SubmitRunResponse = {
  status: 'ok';
  scored: boolean;
  alreadyPlayedToday: boolean;
  result: PlayerDailyResult;
  streak: number;
  playersToday: number;
  leaderboard: LeaderboardEntry[];
  relief: ReliefState;
};

export type LeaderboardResponse = {
  dayNumber: number;
  playersToday: number;
  leaderboard: LeaderboardEntry[];
  playerEntry: LeaderboardEntry | null;
};

export type ArchiveDaySummary = {
  dayNumber: number;
  utcDate: string;
  weather: WeatherProfile;
  topScore: number;
  topCaptain: string;
  playersCount: number;
};

export type ArchiveResponse = {
  currentDay: number;
  days: ArchiveDaySummary[];
};
