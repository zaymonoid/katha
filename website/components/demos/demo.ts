/** What a timeline demo is made from, as plain data, so a page can pass it to the browser. */
export type Demo = {
  /** The data of each dispatch, in turn. Each text has its own row. */
  readonly data: readonly string[];
  /** How many lines are drawn at once. Default: one for each text. */
  readonly maxLines?: number;
  /** When the example dispatches each action, in milliseconds. Empty: no example. */
  readonly burst: readonly number[];
  /** How long a handler runs, in milliseconds. A visitor chooses from `options`. */
  readonly duration: {
    readonly label: string;
    readonly options: readonly number[];
    readonly initial: number;
  };
} & (
  | {
      /** The id of the action that a visitor dispatches. */
      readonly action: string;
      readonly lanes: readonly CombinatorLane[];
    }
  // autoDismiss handles only this action.
  | { readonly action: "toast/show"; readonly lanes: readonly Lane[] }
);

/** One combinator that handles the action. `page` links the combinator's name to its page. */
type CombinatorLane = { readonly page?: string } & (
  | { readonly process: "takeEvery" | "takeLatest" | "takeLeading" }
  | { readonly process: "debounce"; readonly wait: number }
);

export type Lane = CombinatorLane | { readonly page?: string; readonly process: "autoDismiss" };

export const handlerTakes: Demo["duration"] = {
  label: "Handler takes",
  options: [500, 1200, 2000],
  initial: 1200,
};

/** `n` numbers the actions from 0, `at` is in milliseconds, and `lane` is an index. */
export type DemoRecord =
  | { readonly kind: "dispatched"; readonly n: number; readonly at: number }
  | {
      readonly kind: "started" | "finished" | "interrupted" | "ignored";
      readonly lane: number;
      readonly n: number;
      readonly at: number;
    };

/** Older records are dropped. */
export const maxRecords = 600;

/** What one lane did with one action. */
export type Line = {
  readonly n: number;
  readonly at: number;
  readonly startedAt: number | null;
  /** When the handler ended, or when the next action replaced a waiting one. */
  readonly endedAt: number | null;
  readonly status: "waiting" | "running" | "finished" | "interrupted" | "ignored";
};

export const linesOf = (
  records: readonly DemoRecord[],
  lane: Lane,
  index: number,
): readonly Line[] => {
  const lines = new Map<number, Line>();
  let previous: Line | undefined;
  for (const record of records) {
    const { kind, n, at } = record;
    if (kind === "dispatched") {
      // Each new action restarts a debounce's wait.
      if (lane.process === "debounce" && previous && lines.get(previous.n)?.status === "waiting") {
        lines.set(previous.n, { ...previous, endedAt: at });
      }
      previous = { n, at, startedAt: null, endedAt: null, status: "waiting" };
      lines.set(n, previous);
      continue;
    }
    const line = lines.get(n);
    if (line === undefined || record.lane !== index) continue;
    if (kind === "started") lines.set(n, { ...line, startedAt: at, status: "running" });
    else if (kind === "ignored") {
      lines.set(n, { ...line, endedAt: line.endedAt ?? line.at, status: kind });
    } else lines.set(n, { ...line, endedAt: at, status: kind });
  }
  return [...lines.values()];
};

export const isSettled = ({ status }: Line): boolean =>
  status !== "waiting" && status !== "running";

/** A new line replaces the one `maxLines` before it, if that one is still near. */
export const isReplaced = (line: Line, lines: readonly Line[], maxLines: number): boolean =>
  lines.some(
    ({ n, at }) => n === line.n + maxLines && (line.endedAt === null || at < line.endedAt + 2000),
  );

/** "takeLatest: 1 finished, 3 interrupted" */
export const summarise = (lane: Lane, lines: readonly Line[]): string => {
  const counts = (["finished", "interrupted", "ignored"] as const)
    .map((status) => [lines.filter((line) => line.status === status).length, status] as const)
    .filter(([total]) => total > 0);
  return `${lane.process}: ${counts.map((count) => count.join(" ")).join(", ")}`;
};

/** One line of the log for screen readers. */
export const describe = (record: DemoRecord, { action, data, lanes }: Demo): string => {
  const text = data[record.n % data.length];
  return record.kind === "dispatched"
    ? `${action} dispatched: ${text}`
    : `${lanes[record.lane].process}: ${text} ${record.kind}`;
};
