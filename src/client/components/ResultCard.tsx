import { navigateTo, showToast } from '@devvit/web/client';
import { useEffect, useState } from 'react';
import type {
  LeaderboardEntry,
  PlayerDailyResult,
  ReliefState,
} from '../../shared/api';
import { getDayInfo } from '../../shared/rng';

type ResultCardProps = {
  dayNumber: number;
  subredditName: string;
  username: string;
  isPractice: boolean;
  isArchiveDay: boolean;
  alreadyPlayedToday: boolean;
  result: PlayerDailyResult;
  streak: number;
  leaderboard: readonly LeaderboardEntry[];
  relief: ReliefState;
  onPracticeAgain: () => void;
  onOpenArchive: () => void;
  onReturnToday: () => void;
};

const formatCountdown = (ms: number): string => {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
};

const formatFinishTime = (ms: number): string => {
  const sec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(sec / 60);
  const rem = String(sec % 60).padStart(2, '0');
  return `${mins}:${rem}`;
};

export const ResultCard = ({
  dayNumber,
  subredditName,
  username,
  isPractice,
  isArchiveDay,
  alreadyPlayedToday,
  result,
  streak,
  leaderboard,
  relief,
  onPracticeAgain,
  onOpenArchive,
  onReturnToday,
}: ResultCardProps) => {
  const [countdownMs, setCountdownMs] = useState<number>(() => getDayInfo().nextResetMs);
  const [joinedSub, setJoinedSub] = useState(false);
  const [postingComment, setPostingComment] = useState(false);
  const [postedComment, setPostedComment] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdownMs(getDayInfo().nextResetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(result.shareLine);
      showToast('Route line copied for the comments!');
    } catch {
      showToast(result.shareLine);
    }
  };

  const handlePostComment = async () => {
    if (postingComment || postedComment) return;
    setPostingComment(true);
    try {
      const res = await fetch('/api/share-comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: result.shareLine }),
      });
      const json: { ok?: boolean; fallbackClipboard?: boolean } = await res.json();
      if (json.ok) {
        setPostedComment(true);
        showToast('Shared your route to the comments!');
      } else {
        await handleCopyShare();
      }
    } catch {
      await handleCopyShare();
    } finally {
      setPostingComment(false);
    }
  };

  const handleJoinSubreddit = async () => {
    try {
      const res = await fetch('/api/join-subreddit', { method: 'POST' });
      const json: { ok?: boolean } = await res.json();
      if (json.ok) {
        setJoinedSub(true);
        showToast(`Joined r/${subredditName}!`);
      } else {
        navigateTo(`https://www.reddit.com/r/${subredditName}`);
      }
    } catch {
      navigateTo(`https://www.reddit.com/r/${subredditName}`);
    }
  };

  return (
    <div className="flex h-dvh w-screen flex-col justify-between overflow-hidden bg-[#F5EDE0] px-4 py-3 text-[#0F2933]">
      {/* Top Status Strip */}
      <header className="mx-auto flex w-full max-w-lg items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full border-2 border-[#0F2933] bg-[#1E6D7D] px-2.5 py-0.5 text-xs font-black text-[#F5EDE0] tabular-nums">
            DAY #{dayNumber}
          </span>
          <span className="text-xs font-extrabold">
            {isArchiveDay
              ? 'Archive Practice'
              : isPractice || alreadyPlayedToday
                ? 'Practice Run'
                : 'Daily Run Scored'}
          </span>
        </div>
        <div className="tabular-nums text-xs font-bold text-[#0F2933]/75">
          Next delta in {formatCountdown(countdownMs)}
        </div>
      </header>

      {/* Main Single End Card */}
      <main className="mx-auto flex w-full max-w-lg flex-col gap-2">
        {/* Hero Score Card */}
        <section className="rounded-2xl border-2 border-[#0F2933] bg-[#F5EDE0] px-4 py-3 shadow-[0_4px_0_#0F2933]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-black uppercase tracking-wider text-[#1E6D7D]">
                {result.firstDocks}/{result.totalPiers} First Docks ·{' '}
                {formatFinishTime(result.elapsedMs)}
              </div>
              <div className="tabular-nums text-3xl font-black leading-none text-[#0F2933]">
                {result.score} <span className="text-sm font-extrabold">pts</span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-right">
              <div className="rounded-xl border-2 border-[#0F2933] bg-[#DDA13B]/35 px-2.5 py-1">
                <div className="text-[10px] font-black uppercase">Rank</div>
                <div className="tabular-nums text-sm font-black">
                  #{result.rank}/{result.totalPlayers}
                </div>
              </div>
              <div className="rounded-xl border-2 border-[#0F2933] bg-[#D94E28]/15 px-2.5 py-1">
                <div className="text-[10px] font-black uppercase">Streak</div>
                <div className="tabular-nums text-sm font-black text-[#D94E28]">
                  {streak}d
                </div>
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between border-t border-[#0F2933]/15 pt-2 text-[11px] font-bold text-[#0F2933]/80">
            <span>Start Cargo: {result.cargoType.toUpperCase()}</span>
            <span>Wake Draft Bonus: +{result.draftBonus} pts</span>
          </div>
        </section>

        {/* Share Line + Comment CTA */}
        <section className="rounded-xl border-2 border-[#0F2933] bg-[#1E6D7D]/10 px-3 py-2">
          <div className="truncate font-mono text-[11px] font-bold text-[#0F2933]">
            {result.shareLine}
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyShare()}
              className="flex-1 cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#D94E28] px-3 py-1.5 text-xs font-black text-[#F5EDE0] shadow-[0_2px_0_#0F2933] active:translate-y-0.5"
            >
              Copy Route Line
            </button>
            <button
              type="button"
              disabled={postingComment || postedComment}
              onClick={() => void handlePostComment()}
              className="cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#F5EDE0] px-3 py-1.5 text-xs font-black disabled:opacity-60"
            >
              {postedComment ? 'Posted!' : postingComment ? 'Posting...' : 'Comment'}
            </button>
            <button
              type="button"
              disabled={joinedSub}
              onClick={() => void handleJoinSubreddit()}
              className="cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#DDA13B] px-3 py-1.5 text-xs font-black disabled:opacity-60"
            >
              {joinedSub ? 'Joined' : `Join r/${subredditName}`}
            </button>
          </div>
        </section>

        {/* Village Relief Meter + Top 5 Leaderboard */}
        <section className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-xl border-2 border-[#0F2933] bg-[#F5EDE0] px-3 py-2">
            <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider">
              <span>Village Relief ({relief.milestoneName})</span>
              <span className="tabular-nums text-[#1E6D7D]">
                {relief.deliveries}/{relief.target}
              </span>
            </div>
            <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full border border-[#0F2933] bg-[#F5EDE0]">
              <div
                className="h-full bg-[#1E6D7D]"
                style={{ width: `${relief.percent}%` }}
              />
            </div>
            <p className="mt-1 text-[10px] font-semibold leading-tight text-[#0F2933]/75">
              {relief.nextModifier}
            </p>
          </div>

          <div className="rounded-xl border-2 border-[#0F2933] bg-[#F5EDE0] px-3 py-2">
            <div className="mb-1 text-[10px] font-black uppercase tracking-wider text-[#0F2933]/70">
              Top Captains · Day #{dayNumber}
            </div>
            <div className="flex flex-col gap-0.5 text-[11px]">
              {leaderboard.slice(0, 4).map((row) => {
                const isMe = row.username === username;
                return (
                  <div
                    key={`${row.rank}-${row.username}`}
                    className={`flex items-center justify-between rounded px-1 ${
                      isMe ? 'bg-[#DDA13B]/40 font-black' : 'font-semibold'
                    }`}
                  >
                    <span className="truncate">
                      #{row.rank} {row.username}
                    </span>
                    <span className="tabular-nums">
                      {row.score} · {row.firstDocks}/{row.totalPiers}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Footer Actions */}
      <footer className="mx-auto flex w-full max-w-lg items-center justify-between gap-2">
        {isArchiveDay ? (
          <button
            type="button"
            onClick={onReturnToday}
            className="flex-1 cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#1E6D7D] px-4 py-2.5 text-xs font-black text-[#F5EDE0] shadow-[0_3px_0_#0F2933]"
          >
            Back to Today&apos;s Delta
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenArchive}
            className="cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#F5EDE0] px-4 py-2.5 text-xs font-black shadow-[0_3px_0_#0F2933]"
          >
            Try Archive
          </button>
        )}
        <button
          type="button"
          onClick={onPracticeAgain}
          className="flex-1 cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#1E6D7D] px-4 py-2.5 text-xs font-black text-[#F5EDE0] shadow-[0_3px_0_#0F2933] active:translate-y-0.5"
        >
          Practice Run Again →
        </button>
      </footer>
    </div>
  );
};
