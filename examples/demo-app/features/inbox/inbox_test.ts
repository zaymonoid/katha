/**
 * The inbox, tested the way the docs suggest: the slice and the selectors as
 * pure functions, and the processes against a fake `MailApi` on a test clock.
 */

import { assert, assertEquals, assertExists } from "@std/assert";
import { MutationActionId } from "@zaymonoid/katha/query";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { initialState } from "../../store/state.ts";
import { AppStore, AppStoreLive } from "../../store/store.ts";
import { MailApi, MailError, type MessageSummary } from "./api.ts";
import { inboxReducer, initialInboxState } from "./inbox.ts";
import { archiveMessages } from "./mutations.ts";
import { selectInboxView } from "./select.ts";

/** Let forked fibers run: the store's processes, or a handler after a put. */
const letProcessesRun = Effect.yieldNow.pipe(Effect.repeat({ times: 5 }));

/** Yield until `holds()`. A test clock never fires a timeout, so this counts yields instead. */
const settle = (holds: () => boolean) =>
  Effect.gen(function* () {
    for (let i = 0; i < 1000 && !holds(); i++) yield* Effect.yieldNow;
    if (!holds()) return yield* Effect.die(new Error("settle: the condition never held"));
  });

const summary = (id: string, unread = false): MessageSummary => ({
  id,
  from: "Ada",
  subject: id,
  snippet: "",
  receivedAt: "9:41",
  unread,
  starred: false,
});

const withInbox = (list: readonly MessageSummary[], inbox = initialInboxState) => ({
  ...initialState,
  inbox,
  queries: {
    ...initialState.queries,
    cache: {
      "inbox/list": {
        all: {
          status: "success" as const,
          data: list,
          error: undefined,
          isFetching: false,
          isStale: false,
          dataUpdatedAt: 0,
        },
      },
    },
  },
});

// --- The fake server -----------------------------------------------------------

Deno.test("a mail error reads as its message, as the view shows it", () => {
  assertEquals(String(new MailError({ message: "Timed out" })), "Timed out");
});

// --- The slice ----------------------------------------------------------------

Deno.test("archiving the open message keeps it open, for Undo; archiving it again changes nothing", () => {
  const open = { ...initialInboxState, openId: "m1" };
  const archived = inboxReducer(open, { id: "inbox/archive", data: { id: "m1" } });
  assertExists(archived);
  assertEquals(archived, { ...open, archiving: ["m1"] });
  assertEquals(inboxReducer(archived, { id: "inbox/archive", data: { id: "m1" } }), undefined);
});

Deno.test("closing forgets the open message; closing nothing changes nothing", () => {
  const open = { ...initialInboxState, openId: "m1" };
  assertEquals(inboxReducer(open, { id: "inbox/close" }), initialInboxState);
  assertEquals(inboxReducer(initialInboxState, { id: "inbox/close" }), undefined);
});

Deno.test("the archive mutation starting closes the Undo window for what it sends", () => {
  const state = { ...initialInboxState, archiving: ["m1", "m2"] };
  const started = (name: string) =>
    inboxReducer(state, {
      id: MutationActionId.started,
      data: { name, intentId: "i", variables: ["m1"], targets: [], submittedAt: 0 },
    });
  assertEquals(started(archiveMessages.name)?.archiving, ["m2"]);
  assertEquals(started("inbox/markRead"), undefined);
});

Deno.test("a failed write is kept until it expires", () => {
  const failed = inboxReducer(initialInboxState, {
    id: MutationActionId.error,
    data: { name: "inbox/setStarred", intentId: "i", error: "Can't star" },
  });
  assertExists(failed);
  assertEquals(failed.failure, "Can't star");
  assertEquals(inboxReducer(failed, { id: "inbox/failureExpired" })?.failure, null);
});

// --- The selectors --------------------------------------------------------------

Deno.test("the view leaves out what is waiting out its Undo, and doesn't open it", () => {
  const view = selectInboxView(
    withInbox([summary("m1", true), summary("m2", true)], {
      ...initialInboxState,
      openId: "m2",
      archiving: ["m2"],
    }),
  );
  assertEquals(
    view.messages?.map((m) => m.id),
    ["m1"],
  );
  assertEquals(view.unreadCount, 1);
  assertEquals(view.open, null);
  assertEquals(view.undoable, 1);
});

Deno.test("Undo brings an archived open message back, open", () => {
  const list = [summary("m1"), summary("m2")];
  const opened = { ...initialInboxState, openId: "m2" };
  const archived = inboxReducer(opened, { id: "inbox/archive", data: { id: "m2" } });
  assertExists(archived);
  assertEquals(selectInboxView(withInbox(list, archived)).open, null);
  const undone = inboxReducer(archived, { id: "inbox/undoArchive" });
  assertExists(undone);
  assertEquals(selectInboxView(withInbox(list, undone)).open?.message.id, "m2");
});

Deno.test("once the server has the archive, the message stays closed", () => {
  // The archive's overlay has removed it from the list; `openId` still names it.
  const view = selectInboxView(withInbox([summary("m1")], { ...initialInboxState, openId: "m2" }));
  assertEquals(view.open, null);
});

Deno.test("the view is loading until the inbox arrives", () => {
  assertEquals(selectInboxView(initialState).messages, null);
});

// --- The processes --------------------------------------------------------------

/** A mail server that answers at once and records the writes. */
const makeTestApi = (list: readonly MessageSummary[]) => {
  const writes: string[] = [];
  const layer = Layer.succeed(MailApi, {
    fetchInbox: Effect.succeed(list),
    fetchBody: (id) => Effect.succeed({ id, text: "" }),
    setStarred: ({ id, starred }) => Effect.sync(() => void writes.push(`star ${id} ${starred}`)),
    markRead: (id) => Effect.sync(() => void writes.push(`read ${id}`)),
    archive: (ids) => Effect.sync(() => void writes.push(`archive ${ids.join(",")}`)),
  });
  return { writes, layer };
};

/** Let forked handlers reach their sleep, then move the test clock on. */
const advance = (duration: Parameters<typeof TestClock.adjust>[0]) =>
  Effect.andThen(letProcessesRun, TestClock.adjust(duration));

const runApp = <A>(
  list: readonly MessageSummary[],
  test: (app: AppStore["Service"], writes: readonly string[]) => Effect.Effect<A, unknown, never>,
) => {
  const api = makeTestApi(list);
  return Effect.gen(function* () {
    const app = yield* AppStore;
    yield* letProcessesRun;
    yield* settle(() => selectInboxView(app.handle.getState()).messages !== null);
    return yield* test(app, api.writes);
  }).pipe(
    Effect.provide(AppStoreLive.pipe(Layer.provide(api.layer))),
    Effect.provide(TestClock.layer()),
    Effect.runPromise,
  );
};

Deno.test("Undo within four seconds: the server never hears of the archive", () =>
  runApp([summary("m1")], (app, writes) =>
    Effect.gen(function* () {
      app.handle.dispatch({ id: "inbox/archive", data: { id: "m1" } });
      yield* advance("2 seconds");
      app.handle.dispatch({ id: "inbox/undoArchive" });
      yield* advance("10 seconds");
      assertEquals(writes, []);
      assertEquals(selectInboxView(app.handle.getState()).messages?.length, 1);
    }),
  ));

Deno.test("Undo reopens the message that was open when it was archived", () =>
  runApp([summary("m1"), summary("m2")], (app, writes) =>
    Effect.gen(function* () {
      app.handle.dispatch({ id: "inbox/open", data: { id: "m1" } });
      app.handle.dispatch({ id: "inbox/archive", data: { id: "m1" } });
      assertEquals(selectInboxView(app.handle.getState()).open, null);
      yield* advance("2 seconds");
      app.handle.dispatch({ id: "inbox/undoArchive" });
      yield* advance("10 seconds");
      assertEquals(writes, []);
      assertEquals(selectInboxView(app.handle.getState()).open?.message.id, "m1");
    }),
  ));

Deno.test("four seconds after the last archive, both are sent together", () =>
  runApp([summary("m1"), summary("m2")], (app, writes) =>
    Effect.gen(function* () {
      app.handle.dispatch({ id: "inbox/archive", data: { id: "m1" } });
      yield* advance("3 seconds");
      app.handle.dispatch({ id: "inbox/archive", data: { id: "m2" } });
      yield* advance("3 seconds");
      assertEquals(writes, []);
      yield* advance("1 second");
      yield* settle(() => writes.length > 0);
      assertEquals(writes, ["archive m1,m2"]);
      assertEquals(app.handle.getState().inbox.archiving, []);
    }),
  ));

Deno.test("flicking through unread messages marks read only the one you stop on", () =>
  runApp([summary("m1", true), summary("m2", true)], (app, writes) =>
    Effect.gen(function* () {
      app.handle.dispatch({ id: "inbox/open", data: { id: "m1" } });
      yield* advance("500 millis");
      app.handle.dispatch({ id: "inbox/open", data: { id: "m2" } });
      yield* advance("1 second");
      yield* settle(() => writes.length > 0);
      assertEquals(writes, ["read m2"]);
      assert(!selectInboxView(app.handle.getState()).messages?.find((m) => m.id === "m2")?.unread);
    }),
  ));
