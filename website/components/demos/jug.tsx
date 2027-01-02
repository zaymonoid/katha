"use client";
import type { StoreHandle } from "@zaymonoid/katha";
import { useSelector } from "@zaymonoid/katha/react";
import { type ReactNode, useState } from "react";
import { Choice } from "@/components/demos/choice";
import { Devtools } from "@/components/demos/devtools";
import {
  cachedJug,
  dropPebble,
  type JugAction,
  type JugState,
  jugQuery,
  type LogEntry,
  makeJug,
  type Outcome,
  openIntents,
  pebbleOf,
} from "@/components/demos/jug-store";
import { useDemoStore } from "@/components/demos/use-demo-store";

type Handle = StoreHandle<JugState, JugAction>;

const outcomes: readonly (readonly [Outcome, string])[] = [
  ["succeed", "Succeeds"],
  ["fail", "Fails"],
  ["slow", "Succeeds slowly"],
];

/** How many log entries hang from the bar. The log for screen readers has all of them. */
const stripLength = 6;

/** Drop pebbles into a cached jug and watch the cache, the intents and the selected value. */
export function OptimisticDemo() {
  // A new jug replaces the store and the fake server.
  const [jug, setJug] = useState(makeJug);
  const [outcome, setOutcome] = useState<Outcome>("succeed");
  const running = useDemoStore(jug.config);
  const store = running?.handle ?? null;

  return (
    <>
      <section className="demo jug not-prose" aria-label="Optimistic update demo">
        {store === null ? <Board state={null} /> : <Connected store={store} />}
        <div className="demo-controls">
          <button
            type="button"
            className="button"
            disabled={store === null}
            onKeyDown={(event) => {
              // Holding Enter would start a mutation for every key repeat.
              if (event.repeat) event.preventDefault();
            }}
            onClick={() => store?.dispatch(jug.nextDrop(outcome))}
          >
            Drop a pebble
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={store === null}
            onClick={() => {
              store?.dispatch(jug.nextDrop("slow"));
              store?.dispatch(jug.nextDrop("fail"));
            }}
          >
            Drop two, one fails
          </button>
          <button type="button" className="button secondary" onClick={() => setJug(makeJug)}>
            Start again
          </button>
          <Choice label="The server" options={outcomes} value={outcome} onChange={setOutcome} />
        </div>
      </section>
      <Devtools appDebugger={running?.appDebugger ?? null} queries={store ?? undefined} />
    </>
  );
}

function Connected({ store }: { readonly store: Handle }) {
  return <Board state={useSelector(store, (state) => state)} />;
}

function Board({ state }: { readonly state: JugState | null }) {
  const cached = state ? cachedJug(state) : undefined;
  const selected = state ? jugQuery.select(state) : undefined;
  const intents = state ? openIntents(state) : [];
  const mutation = state ? dropPebble.select(state) : undefined;
  const log = state?.log ?? [];
  const inCache = new Set(cached?.data);
  const added = (selected?.data ?? []).filter((pebble) => !inCache.has(pebble));
  const settled = intents.length === 0 && cached?.isFetching === false;

  return (
    <>
      <div className="jug-board">
        <Column title="Cached data" code="queries.cache">
          <Pebbles pebbles={cached?.data} />
          <p className="jug-state">
            {cached === undefined || cached.data === undefined
              ? "Loading"
              : cached.isFetching
                ? "Refetching"
                : cached.isStale
                  ? "Stale"
                  : "Fresh"}
          </p>
        </Column>
        <Column title="Open intents" code="queries.overlays" sign="+">
          {intents.length === 0 && <p className="jug-empty">None</p>}
          <ul className="jug-intents">
            {intents.map((intent) => (
              <li key={intent.intentId} data-phase={intent.phase}>
                <Pebble n={pebbleOf(intent)} optimistic />
                {intent.phase}
              </li>
            ))}
          </ul>
        </Column>
        <Column title="Selected value" code="jugQuery.select" sign="=">
          <Pebbles pebbles={selected?.data} optimistic={added} />
          <p className="jug-state">
            {selected?.data === undefined ? "Loading" : `${selected.data.length} pebbles`}
          </p>
        </Column>
      </div>
      <p className="jug-run">
        Latest run: <strong>{mutation?.status ?? "idle"}</strong>
        {mutation?.status === "error" && <span> ({mutation.error})</span>}
      </p>
      <p className="sr-only" role="status">
        {settled && mutation !== undefined && mutation.status !== "idle"
          ? `No open intents. ${mutation.status === "error" ? `${mutation.error}. ` : ""}The jug has ${selected?.data?.length} pebbles.`
          : intents.map((intent) => `Pebble ${pebbleOf(intent)} ${intent.phase}`).join(". ")}
      </p>
      <Log log={log} />
    </>
  );
}

function Column({
  title,
  code,
  sign,
  children,
}: {
  readonly title: string;
  readonly code: string;
  readonly sign?: "+" | "=";
  readonly children: ReactNode;
}) {
  return (
    <section className="jug-column" aria-label={title}>
      <h3>
        {sign && (
          <span className="jug-sign" aria-hidden="true">
            {sign}
          </span>
        )}
        {title}
      </h3>
      <code>{code}</code>
      {children}
    </section>
  );
}

function Pebbles({
  pebbles = [],
  optimistic = [],
}: {
  readonly pebbles?: readonly number[];
  readonly optimistic?: readonly number[];
}) {
  return (
    <ul className="jug-pebbles">
      {pebbles.map((n) => (
        <li key={n}>
          <Pebble n={n} optimistic={optimistic.includes(n)} />
        </li>
      ))}
    </ul>
  );
}

function Pebble({ n, optimistic = false }: { readonly n: number; readonly optimistic?: boolean }) {
  return (
    <span className="pebble" data-optimistic={optimistic || undefined}>
      {n}
      {optimistic && <span className="sr-only"> (optimistic)</span>}
    </span>
  );
}

function Log({ log }: { readonly log: readonly LogEntry[] }) {
  const keyed = log.map((entry, index) => ({ ...entry, key: `${index}-${entry.at}` }));
  return (
    <>
      <ol className="jug-log" aria-hidden="true">
        {keyed.slice(-stripLength).map(({ key, action, note, discarded }) => (
          <li key={key} data-discarded={discarded || undefined}>
            {action}
            <br />
            {note}
          </li>
        ))}
      </ol>
      <ol className="sr-only" aria-label="Log">
        {keyed.map(({ key, at, action, note }) => (
          <li key={key}>
            {(at / 1000).toFixed(2)} s, {action}: {note}
          </li>
        ))}
      </ol>
    </>
  );
}
