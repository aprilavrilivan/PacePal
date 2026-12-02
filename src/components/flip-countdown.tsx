type FlipCountdownProps = {
  compact?: boolean;
  immersive?: boolean;
  elapsedSeconds: number;
  isRunning: boolean;
};

function timeParts(totalSeconds: number) {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  return {
    accessible: `已计时 ${hours}小时${minutes}分${seconds}秒`,
    groups: [hours, minutes, seconds].map((value) =>
      String(value).padStart(2, "0"),
    ),
  };
}

function FlipDigit({
  compact,
  digit,
  immersive,
  position,
}: {
  compact: boolean;
  digit: string;
  immersive: boolean;
  position: number;
}) {
  return (
    <span
      aria-hidden="true"
      className={`relative flex items-center justify-center overflow-hidden border border-white/10 bg-[#252331] leading-none font-semibold tracking-[-0.08em] text-[#fffaf0] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_26px_rgba(38,30,54,0.2)] ${
        compact
          ? "min-w-8 flex-1 rounded-lg py-2.5 text-[clamp(2rem,4vw,3.25rem)] sm:min-w-10 sm:rounded-xl"
          : immersive
            ? "py-5 text-[clamp(3.1rem,10vw,8rem)] sm:py-8"
            : "min-w-10 flex-1 rounded-xl py-3 text-[clamp(2.7rem,7vw,5.5rem)] sm:min-w-14 sm:rounded-2xl sm:py-5"
      }`}
    >
      <span className="flip-clock-digit" key={`${position}-${digit}`}>
        {digit}
      </span>
      <span className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-black/65" />
      <span className="pointer-events-none absolute inset-x-0 top-[calc(50%+1px)] h-px bg-white/5" />
    </span>
  );
}

export function FlipCountdown({
  compact = false,
  immersive = false,
  elapsedSeconds,
  isRunning,
}: FlipCountdownProps) {
  const { accessible, groups } = timeParts(elapsedSeconds);

  return (
    <div
      aria-label={accessible}
      aria-live="polite"
      className="w-full"
      role="timer"
    >
      <div
        className={`flex items-center justify-center ${
          compact ? "gap-1 sm:gap-1.5" : "gap-1.5 sm:gap-2.5"
        }`}
      >
        {groups.map((group, groupIndex) => (
          <div
            className="contents"
            key={["hours", "minutes", "seconds"][groupIndex]}
          >
            <span
              className={`flex min-w-0 flex-1 ${
                compact ? "gap-0.5 sm:gap-1" : "gap-1 sm:gap-2"
              }`}
            >
              {group.split("").map((digit, digitIndex) => (
                <FlipDigit
                  compact={compact}
                  digit={digit}
                  immersive={immersive}
                  key={`${digitIndex}-${digit}`}
                  position={groupIndex * 2 + digitIndex}
                />
              ))}
            </span>
            {groupIndex < groups.length - 1 ? (
              <span
                aria-hidden="true"
                className={`${
                  compact
                    ? "pb-1 text-2xl text-amber-200 sm:text-3xl"
                    : "pb-2 text-3xl text-violet-300 sm:text-5xl"
                } font-semibold ${isRunning ? "animate-pulse" : ""}`}
              >
                :
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
