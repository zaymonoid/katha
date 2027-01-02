/**
 * The store behind a timeline demo. The combinators are katha's own, and the records come from
 * their handlers. An ignored record is inferred: no handler had started some time after the action.
 */
import { combinators, type Process, type StoreConfig } from "@zaymonoid/katha";
import { Effect, Exit } from "effect";
import type { Demo, DemoRecord, Lane } from "@/components/demos/demo";
import { autoDismiss } from "@/snippets/auto-dismiss";
import {
  initialToastState,
  type Toast,
  type ToastAction,
  type ToastState,
  toastReducer,
} from "@/snippets/toast";

/** Every demo's data has the shape of a toast, and `data.id` is the action's number. */
type DemoAction = { readonly id: string; readonly data: Toast };
type DemoProcess = Process<ToastState, DemoAction>;

/** What autoDismiss puts when a toast's time is over. */
const clearId: string = "toast/clear" satisfies ToastAction["id"];

const { takeEvery, takeLatest, takeLeading, debounce } = combinators<ToastState, DemoAction>();

/** `nextAction` numbers and records an action. Call it when the action is dispatched. */
export const makeDemoStore = (
  { action, data, lanes }: Demo,
  now: () => number,
  onRecord: (record: DemoRecord) => void,
) => {
  let count = 0;
  const nextAction = (duration: number): DemoAction => {
    const n = count++;
    onRecord({ kind: "dispatched", n, at: now() });
    return { id: action, data: { id: n, message: data[n % data.length], durationMs: duration } };
  };

  const makeProcess = (lane: Lane, index: number): DemoProcess => {
    const started = new Set<number>();
    const record = (kind: "started" | "finished" | "interrupted" | "ignored", n: number) =>
      Effect.sync(() => {
        // The debugger can dispatch actions that have no number, and the demo does not draw those.
        if (!(n < count)) return;
        if (kind === "started") started.add(n);
        onRecord({ kind, lane: index, n, at: now() });
      });

    if (lane.process === "autoDismiss") {
      // The reducer has its own numbers. The debugger can set them back, so a toast's can repeat.
      const shown = new Map<number, number[]>();
      return (ctx) =>
        Effect.gen(function* () {
          yield* takeEvery([action], ({ data }, _ctx, { lastId }) => {
            shown.set(lastId, [...(shown.get(lastId) ?? []), data.id]);
            return record("started", data.id);
          })(ctx);
          yield* takeEvery([clearId], ({ data }) => {
            const n = shown.get(data.id)?.shift();
            return n === undefined ? Effect.void : record("finished", n);
          })(ctx);
          // This store has only the actions of autoDismiss, with ids that TypeScript cannot see.
          yield* (autoDismiss as unknown as DemoProcess)(ctx);
        });
    }

    const handler = ({ data }: DemoAction) =>
      record("started", data.id).pipe(
        Effect.andThen(Effect.sleep(data.durationMs)),
        Effect.onExit((exit) => record(Exit.isSuccess(exit) ? "finished" : "interrupted", data.id)),
      );
    const wait = lane.process === "debounce" ? lane.wait : 0;
    const process = {
      takeEvery: takeEvery([action], handler),
      takeLatest: takeLatest([action], handler),
      takeLeading: takeLeading([action], handler),
      debounce: debounce(wait, [action], handler),
    }[lane.process];
    const watchIgnored = takeEvery([action], ({ data }) =>
      Effect.sleep(wait + 150).pipe(
        Effect.andThen(
          Effect.suspend(() => (started.has(data.id) ? Effect.void : record("ignored", data.id))),
        ),
      ),
    );
    return (ctx) => Effect.andThen(process(ctx), watchIgnored(ctx));
  };

  const config: StoreConfig<ToastState, DemoAction, never> = {
    initialState: initialToastState,
    reduce: toastReducer as StoreConfig<ToastState, DemoAction, never>["reduce"],
    process: (ctx) =>
      Effect.forEach(lanes, (lane, index) => makeProcess(lane, index)(ctx), { discard: true }),
  };
  return { config, nextAction };
};
