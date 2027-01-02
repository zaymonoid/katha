import type { Process } from "@zaymonoid/katha";
import { MutationActionId } from "@zaymonoid/katha/query";
import { Effect } from "effect";
import { debounce, takeLatest } from "../../store/combinators.ts";
import type { AppAction, AppState } from "../../store/state.ts";
import type { MailApi } from "./api.ts";
import { archiveMessages, markRead, setStarred } from "./mutations.ts";
import { bodyQuery, inboxQuery, selectMessages } from "./queries.ts";

/**
 * Mark a message read once it has been open for a second. Opening or
 * archiving another first interrupts the wait, so flicking through the inbox
 * reads only the message you stop on.
 */
const readAfterOpening = takeLatest(["inbox/open", "inbox/archive"], (action, ctx, state) =>
  Effect.gen(function* () {
    if (action.id !== "inbox/open") return;
    const message = selectMessages(state)?.find((m) => m.id === action.data.id);
    if (!message?.unread) return;
    yield* Effect.sleep("1 second");
    yield* ctx.put(markRead.makeAction(message.id));
  }),
);

/** Four seconds after the last archive or Undo, send what is still archived. */
const sendArchive = debounce(
  "4 seconds",
  ["inbox/archive", "inbox/undoArchive"],
  (_action, ctx, state) =>
    state.inbox.archiving.length === 0
      ? Effect.void
      : ctx.put(archiveMessages.makeAction(state.inbox.archiving)),
);

const expireFailure = debounce("3 seconds", [MutationActionId.error], (_action, ctx) =>
  ctx.put({ id: "inbox/failureExpired" }),
);

export const inboxProcess: Process<AppState, AppAction, MailApi> = (ctx) =>
  Effect.gen(function* () {
    yield* inboxQuery.process(ctx);
    yield* bodyQuery.process(ctx);
    yield* setStarred.process(ctx);
    yield* markRead.process(ctx);
    yield* archiveMessages.process(ctx);
    yield* readAfterOpening(ctx);
    yield* sendArchive(ctx);
    yield* expireFailure(ctx);
  });
