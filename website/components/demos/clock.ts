/** A clock that can stop while nothing is happening, so idle time takes no space on the axis. */
export interface DemoClock {
  readonly now: () => number;
  readonly pause: () => void;
  readonly resume: () => void;
}

export const makeDemoClock = (): DemoClock => {
  let elapsed = 0;
  let runningSince: number | null = null;
  const now = () => elapsed + (runningSince === null ? 0 : performance.now() - runningSince);
  return {
    now,
    pause: () => {
      elapsed = now();
      runningSince = null;
    },
    resume: () => {
      runningSince ??= performance.now();
    },
  };
};
