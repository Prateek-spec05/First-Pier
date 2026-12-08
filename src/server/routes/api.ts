import { Hono } from 'hono';
import { context, reddit } from '@devvit/web/server';
import type {
  ArchiveResponse,
  CargoType,
  InitResponse,
  LeaderboardResponse,
  SubmitRunRequest,
  SubmitRunResponse,
} from '../../shared/api';
import { getCurrentUtcDayNumber, getDayInfo } from '../../shared/rng';
import {
  formatShareLine,
  normalizeInputSpans,
  simulateFullRun,
} from '../../shared/sim';
import {
  ensureDaySeeded,
  getArchiveDays,
  getGhostsForDay,
  getLeaderboard,
  getPlayerDailyResult,
  getPlayerStreak,
  getReliefState,
  loadUserGhosts,
  recordScoredRun,
  saveUserGhosts,
} from '../core/dayData';

type ErrorResponse = {
  status: 'error';
  message: string;
};

export const api = new Hono();

const parseValidCargo = (val: unknown): CargoType | null => {
  if (val === 'light' || val === 'medium' || val === 'heavy') return val;
  return null;
};

api.get('/init', async (c) => {
  const { postId, subredditName } = context;

  if (!postId) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'postId is required but missing from context' },
      400
    );
  }

  try {
    const dayParam = c.req.query('day');
    const currentDay = getCurrentUtcDayNumber();
    const parsedDay = dayParam ? parseInt(dayParam, 10) : NaN;
    const requestedDay =
      Number.isFinite(parsedDay) && parsedDay >= 1 && parsedDay <= currentDay
        ? parsedDay
        : currentDay;

    const dayInfo = getDayInfo(Date.now(), requestedDay);
    await ensureDaySeeded(dayInfo.dayNumber);

    const rawUsername = await reddit.getCurrentUsername();
    const isLoggedIn = Boolean(rawUsername);
    const username = rawUsername ?? 'Deckhand';

    const [lb, streak, ghosts, relief, todayResult] = await Promise.all([
      getLeaderboard(dayInfo.dayNumber, isLoggedIn ? username : null, 10),
      getPlayerStreak(isLoggedIn ? username : null, currentDay),
      getGhostsForDay(dayInfo.dayNumber, isLoggedIn ? username : null),
      getReliefState(dayInfo.dayNumber),
      isLoggedIn ? getPlayerDailyResult(dayInfo.dayNumber, username) : Promise.resolve(null),
    ]);

    if (isLoggedIn) {
      await saveUserGhosts(dayInfo.dayNumber, username, ghosts);
    }

    return c.json<InitResponse>({
      type: 'init',
      postId,
      username,
      isLoggedIn,
      subredditName: subredditName ?? 'first_pier_dev',
      dayInfo,
      hasPlayedToday: Boolean(todayResult),
      todayResult,
      streak,
      playersToday: lb.playersToday,
      leaderboard: lb.entries,
      ghosts,
      relief,
    });
  } catch (error) {
    console.error(`API Init Error for post ${postId}:`, error);
    const message = error instanceof Error ? error.message : 'Initialization failed';
    return c.json<ErrorResponse>({ status: 'error', message }, 500);
  }
});

api.post('/submit-run', async (c) => {
  const { postId } = context;
  if (!postId) {
    return c.json<ErrorResponse>({ status: 'error', message: 'postId is required' }, 400);
  }

  try {
    const body = await c.req.json<SubmitRunRequest>();
    const cargoType = parseValidCargo(body.cargoType);
    if (!cargoType) {
      return c.json<ErrorResponse>({ status: 'error', message: 'Invalid cargoType' }, 400);
    }
    if (!Array.isArray(body.inputs)) {
      return c.json<ErrorResponse>({ status: 'error', message: 'Invalid inputs' }, 400);
    }

    const currentDay = getCurrentUtcDayNumber();
    const dayNumber =
      typeof body.dayNumber === 'number' &&
      Number.isInteger(body.dayNumber) &&
      body.dayNumber >= 1 &&
      body.dayNumber <= currentDay
        ? body.dayNumber
        : currentDay;

    const rawUsername = await reddit.getCurrentUsername();
    const isLoggedIn = Boolean(rawUsername);
    const username = rawUsername ?? 'Deckhand';
    const isToday = dayNumber === currentDay;
    const shouldScore = isLoggedIn && isToday && !body.isPractice;

    const normalizedInputs = normalizeInputSpans(body.inputs);
    const ghosts =
      (isLoggedIn ? await loadUserGhosts(dayNumber, username) : null) ??
      (await getGhostsForDay(dayNumber, isLoggedIn ? username : null));

    // Full deterministic server re-simulation
    const simResult = simulateFullRun(dayNumber, cargoType, normalizedInputs, ghosts);

    // Plausibility ceiling checks
    const maxTheoreticalScore = 5 * 330 + 100;
    if (simResult.score < 0 || simResult.score > maxTheoreticalScore) {
      return c.json<ErrorResponse>({ status: 'error', message: 'Score out of bounds' }, 400);
    }

    if (!shouldScore) {
      const [lb, streak, relief] = await Promise.all([
        getLeaderboard(dayNumber, isLoggedIn ? username : null, 10),
        getPlayerStreak(isLoggedIn ? username : null, currentDay),
        getReliefState(dayNumber),
      ]);
      const hypotheticalRank =
        lb.entries.filter((e) => e.score > simResult.score).length + 1;
      return c.json<SubmitRunResponse>({
        status: 'ok',
        scored: false,
        alreadyPlayedToday: false,
        result: {
          score: simResult.score,
          firstDocks: simResult.firstDocks,
          totalPiers: simResult.totalPiers,
          draftBonus: simResult.draftBonus,
          elapsedMs: simResult.elapsedMs,
          cargoType,
          rank: hypotheticalRank,
          totalPlayers: lb.playersToday,
          shareLine: formatShareLine({
            dayNumber,
            firstDocks: simResult.firstDocks,
            totalPiers: simResult.totalPiers,
            elapsedMs: simResult.elapsedMs,
            cargoType,
            rank: hypotheticalRank,
          }),
        },
        streak,
        playersToday: lb.playersToday,
        leaderboard: lb.entries,
        relief,
      });
    }

    const saved = await recordScoredRun({
      dayNumber,
      username,
      cargoType,
      inputs: normalizedInputs,
      score: simResult.score,
      firstDocks: simResult.firstDocks,
      totalPiers: simResult.totalPiers,
      draftBonus: simResult.draftBonus,
      elapsedMs: simResult.elapsedMs,
    });

    return c.json<SubmitRunResponse>({
      status: 'ok',
      scored: !saved.alreadyPlayedToday,
      alreadyPlayedToday: saved.alreadyPlayedToday,
      result: saved.result,
      streak: saved.streak,
      playersToday: saved.playersToday,
      leaderboard: saved.leaderboard,
      relief: saved.relief,
    });
  } catch (error) {
    console.error('Submit run error:', error);
    const message = error instanceof Error ? error.message : 'Failed to submit run';
    return c.json<ErrorResponse>({ status: 'error', message }, 500);
  }
});

api.get('/leaderboard', async (c) => {
  try {
    const currentDay = getCurrentUtcDayNumber();
    const dayParam = c.req.query('day');
    const parsed = dayParam ? parseInt(dayParam, 10) : NaN;
    const dayNumber =
      Number.isFinite(parsed) && parsed >= 1 && parsed <= currentDay ? parsed : currentDay;

    const rawUsername = await reddit.getCurrentUsername();
    const lb = await getLeaderboard(dayNumber, rawUsername ?? null, 20);

    return c.json<LeaderboardResponse>({
      dayNumber,
      playersToday: lb.playersToday,
      leaderboard: lb.entries,
      playerEntry: lb.playerEntry,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load leaderboard';
    return c.json<ErrorResponse>({ status: 'error', message }, 500);
  }
});

api.get('/archive', async (c) => {
  try {
    const currentDay = getCurrentUtcDayNumber();
    const days = await getArchiveDays(currentDay);
    return c.json<ArchiveResponse>({
      currentDay,
      days,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load archive';
    return c.json<ErrorResponse>({ status: 'error', message }, 500);
  }
});

api.post('/join-subreddit', async (c) => {
  try {
    await reddit.subscribeToCurrentSubreddit();
    return c.json({ ok: true });
  } catch (error) {
    console.warn('Subscribe failed (fallback to navigate):', error);
    return c.json({ ok: false });
  }
});

api.post('/share-comment', async (c) => {
  const { postId } = context;
  if (!postId) {
    return c.json({ ok: false, fallbackClipboard: true });
  }
  try {
    const body = await c.req.json<{ text?: string }>();
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 280) : '';
    if (!text) {
      return c.json({ ok: false, fallbackClipboard: true });
    }
    await reddit.submitComment({
      id: postId,
      text,
      runAs: 'USER',
    });
    return c.json({ ok: true, fallbackClipboard: false });
  } catch (error) {
    console.warn('Comment as user unavailable, using clipboard fallback:', error);
    return c.json({ ok: false, fallbackClipboard: true });
  }
});
