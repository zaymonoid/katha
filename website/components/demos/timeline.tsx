"use client";
import type { Debugger } from "@zaymonoid/katha/debugger";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Choice } from "@/components/demos/choice";
import { type DemoClock, makeDemoClock } from "@/components/demos/clock";
import {
  type Demo,
  type DemoRecord,
  describe,
  isReplaced,
  isSettled,
  type Lane,
  type Line,
  linesOf,
  maxRecords,
  summarise,
} from "@/components/demos/demo";
import { Devtools } from "@/components/demos/devtools";
import { KathaWord } from "@/components/demos/katha-word";

/** How long the axis keeps moving after the last handler ends, in milliseconds. */
const restDelay = 800;
/** The same for the landing page: long enough for the last toast to scroll off the bar. */
const storyRestDelay = 6500;

const vars = (values: Record<`--${string}`, number | string>) => values as CSSProperties;
const plural = (total: number, noun: string) => `${total} ${noun}${total === 1 ? "" : "s"}`;

const never = () => () => {};
/** False in the static HTML, where the buttons cannot work yet. */
const useHydrated = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

type Session = {
  readonly appDebugger: Debugger;
  readonly clock: DemoClock;
  readonly dispatch: (duration: number) => void;
  readonly playBurst: (duration: number) => void;
  readonly stop: () => void;
};

/** Load katha and start the demo's store. */
const startSession = async (
  demo: Demo,
  onRecord: (record: DemoRecord) => void,
): Promise<Session> => {
  const [{ makeDemoStore }, { runStore }] = await Promise.all([
    import("@/components/demos/demo-store"),
    import("@/components/demos/run-store"),
  ]);
  const clock = makeDemoClock();
  let stopped = false;
  let playing = false;
  const { config, nextAction } = makeDemoStore(demo, clock.now, (record) => {
    if (!stopped) onRecord(record);
  });
  const { handle, appDebugger, stop } = await runStore(config);
  const dispatch = (duration: number) => {
    if (stopped) return;
    clock.resume();
    handle.dispatch(nextAction(duration));
  };
  return {
    appDebugger,
    clock,
    dispatch,
    playBurst: (duration) => {
      if (playing) return;
      playing = true;
      for (const at of demo.burst) setTimeout(() => dispatch(duration), at);
      setTimeout(
        () => {
          playing = false;
        },
        Math.max(...demo.burst),
      );
    },
    stop: () => {
      stopped = true;
      stop();
    },
  };
};

type Props = {
  readonly demo: Demo;
  /** What the burst did, for each duration that a visitor can choose. */
  readonly examples: readonly (readonly DemoRecord[])[];
  /** The name of each lane. */
  readonly names: readonly ReactNode[];
  /** The landing page's bar, which continues the letters of कथा. */
  readonly variant?: "story";
};

/** Dispatch actions to a katha store, and see what each process does with them. */
export function Timeline({ demo, examples, names, variant }: Props) {
  const { action, burst, lanes } = demo;
  const { label, options, initial } = demo.duration;
  const [duration, setDuration] = useState(initial);
  /** Null until the first dispatch, while the example is shown. */
  const [live, setLive] = useState<readonly DemoRecord[] | null>(null);
  const [status, setStatus] = useState<"ready" | "loading" | "failed">("ready");
  const [appDebugger, setAppDebugger] = useState<Debugger | null>(null);
  const hydrated = useHydrated();
  const session = useRef<Promise<Session> | null>(null);
  const main = useRef<HTMLButtonElement>(null);

  const records = live ?? examples[options.indexOf(duration)];
  const dispatched = records.filter((record) => record.kind === "dispatched").length;
  const views = lanes.map((lane, index) => linesOf(records, lane, index));
  const settled = views.every((lines) => lines.every(isSettled));
  const story = variant === "story";
  const chart = useAxis(
    session,
    live === null ? 0 : dispatched,
    settled,
    story ? storyRestDelay : restDelay,
  );

  /** Load the store's code as soon as the visitor reaches for a button. */
  const start = () => {
    if (session.current !== null) return session.current;
    const starting = startSession(demo, (record) =>
      setLive((current) => [...(current ?? []), record].slice(-maxRecords)),
    );
    session.current = starting;
    starting.then(
      (started) => {
        if (session.current === starting) setAppDebugger(started.appDebugger);
      },
      () => {
        if (session.current === starting) session.current = null;
      },
    );
    return starting;
  };
  const prepare = () => {
    start().catch(() => {});
  };
  const stop = () => {
    session.current?.then(
      (running) => running.stop(),
      () => {},
    );
    session.current = null;
    setAppDebugger(null);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: stop reads a ref, on unmount only
  useEffect(() => stop, []);

  const use = async (act: (running: Session) => void) => {
    // Only a slow download shows the loading text.
    const loading = setTimeout(() => setStatus("loading"), 300);
    try {
      act(await start());
      setStatus("ready");
    } catch (error) {
      setStatus("failed");
      console.error("The demo's store failed to start", error);
    } finally {
      clearTimeout(loading);
    }
  };

  const clear = () => {
    stop();
    setLive(null);
    main.current?.focus({ preventScroll: true });
  };

  const button = (className: string, content: ReactNode, act: (running: Session) => void) => (
    <button
      ref={className === "button" ? main : undefined}
      type="button"
      className={className}
      disabled={!hydrated}
      onPointerEnter={prepare}
      onPointerDown={prepare}
      onFocus={prepare}
      onKeyDown={(event) => {
        // Holding Enter would dispatch an action for every key repeat.
        if (event.repeat) event.preventDefault();
      }}
      onClick={() => use(act)}
    >
      {content}
    </button>
  );

  const message = (
    <span role="status">
      {status === "loading" ? "Loading" : status === "failed" ? "Did not load. Try again." : ""}
    </span>
  );

  return (
    <>
      <section
        className={story ? "story" : "demo not-prose"}
        aria-label={`${action} timeline`}
        data-lanes={lanes.length}
      >
        <div className="demo-chart" ref={chart} data-live={live !== null}>
          {story && <KathaWord />}
          {lanes.map((lane, index) => (
            <div key={lane.process} className="demo-lane">
              {!story && (
                <div className="demo-head">
                  <span>
                    {names[index]}
                    {lane.process === "debounce" && <small> {lane.wait} ms</small>}
                  </span>
                  {index === 0 && (
                    <span>
                      {message}
                      {status === "ready" &&
                        (live === null ? (
                          "Example"
                        ) : (
                          <button type="button" onClick={clear}>
                            Clear
                          </button>
                        ))}
                    </span>
                  )}
                </div>
              )}
              <LaneLines demo={demo} lane={lane} lines={views[index]} />
            </div>
          ))}
        </div>
        <div className="demo-controls">
          {button(
            "button",
            <>
              Dispatch <code>{action}</code>
            </>,
            (running) => running.dispatch(duration),
          )}
          {burst.length > 1 &&
            button("button secondary", "Play burst", (running) => running.playBurst(duration))}
          {story && message}
          {options.length > 1 && (
            <Choice
              label={label}
              options={options.map((ms) => [ms, `${ms / 1000} s`])}
              value={duration}
              onChange={setDuration}
            />
          )}
        </div>
        <p className="sr-only" role="status">
          {live !== null && settled
            ? `${records.length === maxRecords ? `Last ${maxRecords} records: ` : ""}${plural(dispatched, "action")}. ${lanes.map((lane, index) => summarise(lane, views[index])).join(". ")}.`
            : ""}
        </p>
        {records.length > 0 && (
          <ol className="sr-only" aria-label={live === null ? "Example" : "Log"}>
            {records.map((record) => (
              <li key={`${record.kind}-${"lane" in record ? record.lane : ""}-${record.n}`}>
                {(record.at / 1000).toFixed(2)} s, {describe(record, demo)}
              </li>
            ))}
          </ol>
        )}
      </section>
      {/* The landing page shows no state, so there is nothing to see in time travel. */}
      {!story && <Devtools appDebugger={appDebugger} start={start} />}
    </>
  );
}

function LaneLines({
  demo: { action, data, maxLines = data.length },
  lane,
  lines,
}: {
  readonly demo: Demo;
  readonly lane: Lane;
  readonly lines: readonly Line[];
}) {
  const rows = data.length;
  return (
    <ol
      className="demo-lines"
      data-process={lane.process}
      style={vars({ "--rows": rows })}
      aria-hidden="true"
    >
      {lines
        .filter((line) => !isReplaced(line, lines, maxLines))
        .map(({ n, at, startedAt, endedAt, status }) => {
          const end = endedAt === null ? "var(--now)" : endedAt / 1000;
          // The end of a toast's handler is an action too.
          const clears = lane.process === "autoDismiss" && status === "finished";
          return (
            <li
              key={n}
              data-status={status}
              data-clears={clears || undefined}
              style={vars({
                "--row": n % rows,
                "--at": at / 1000,
                "--start": startedAt === null ? end : startedAt / 1000,
                "--end": end,
              })}
            >
              <i />
              <span>
                <b data-action={action}>{data[n % rows]}</b>{" "}
                <em>{clears ? "toast/clear" : status}</em>
              </span>
            </li>
          );
        })}
    </ol>
  );
}

/** Set `--now` on the chart while anything is happening. Everything else on the axis is CSS. */
const useAxis = (
  session: RefObject<Promise<Session> | null>,
  dispatched: number,
  settled: boolean,
  rest: number,
) => {
  const chart = useRef<HTMLDivElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new action restarts a resting axis
  useEffect(() => {
    const element = chart.current;
    if (element === null || dispatched === 0) return;
    let stopped = false;
    let stop = () => {
      stopped = true;
    };
    session.current?.then(({ clock }) => {
      if (stopped) return;
      const draw = () => element.style.setProperty("--now", (clock.now() / 1000).toFixed(3));
      draw();
      let frame = 0;
      let interval: ReturnType<typeof setInterval> | undefined;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        interval = setInterval(draw, 400);
      } else {
        const loop = () => {
          draw();
          frame = requestAnimationFrame(loop);
        };
        frame = requestAnimationFrame(loop);
      }
      const halt = () => {
        cancelAnimationFrame(frame);
        clearInterval(interval);
      };
      const resting = settled
        ? setTimeout(() => {
            clock.pause();
            halt();
          }, rest)
        : undefined;
      stop = () => {
        clearTimeout(resting);
        halt();
      };
    });
    return () => stop();
  }, [dispatched, settled, rest]);

  return chart;
};
