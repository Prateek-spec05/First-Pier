import type { ArchiveDaySummary } from '../../shared/api';

type ArchiveModalProps = {
  days: readonly ArchiveDaySummary[];
  loading: boolean;
  onSelectDay: (dayNumber: number) => void;
  onClose: () => void;
};

export const ArchiveModal = ({
  days,
  loading,
  onSelectDay,
  onClose,
}: ArchiveModalProps) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2933]/65 p-4">
      <div className="flex w-full max-w-md flex-col gap-3 rounded-2xl border-2 border-[#0F2933] bg-[#F5EDE0] p-4 text-[#0F2933] shadow-[0_6px_0_#0F2933]">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-black uppercase tracking-wide">
              Past Deltas (Archive)
            </h2>
            <p className="text-[11px] font-semibold text-[#0F2933]/70">
              Practice previous weekdays — archive runs are unranked.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full border-2 border-[#0F2933] bg-[#F5EDE0] px-2.5 py-1 text-xs font-black"
          >
            Close
          </button>
        </div>

        {loading ? (
          <div className="py-6 text-center text-xs font-bold">Loading archive...</div>
        ) : days.length === 0 ? (
          <div className="py-6 text-center text-xs font-bold">
            No earlier archive days yet.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {days.map((d) => (
              <button
                key={d.dayNumber}
                type="button"
                onClick={() => onSelectDay(d.dayNumber)}
                className="flex cursor-pointer items-center justify-between rounded-xl border-2 border-[#0F2933] bg-[#F5EDE0] px-3 py-2 text-left transition-colors hover:bg-[#DDA13B]/25"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs font-black">
                    <span className="tabular-nums">Day #{d.dayNumber}</span>
                    <span className="rounded-full bg-[#1E6D7D] px-2 py-0.5 text-[10px] text-[#F5EDE0]">
                      {d.weather.weekdayName} · {d.weather.name}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-semibold text-[#0F2933]/75">
                    {d.utcDate} · Current ×{d.weather.currentMult.toFixed(1)} ·{' '}
                    {d.weather.hazardCount} hazards
                  </div>
                </div>
                <div className="text-right">
                  <div className="tabular-nums text-xs font-black text-[#D94E28]">
                    {d.topScore} pts
                  </div>
                  <div className="text-[10px] font-bold text-[#0F2933]/70">
                    Top: {d.topCaptain}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
