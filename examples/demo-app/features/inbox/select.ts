import type { QueryState } from "@zaymonoid/katha/query";
import type { AppState } from "../../store/state.ts";
import type { MessageBody, MessageSummary } from "./api.ts";
import { bodyQuery, selectMessages, selectOpenId } from "./queries.ts";

export interface InboxView {
  /** `null` while the inbox loads. */
  readonly messages: readonly MessageSummary[] | null;
  readonly unreadCount: number;
  readonly open: {
    readonly message: MessageSummary;
    readonly body: QueryState<MessageBody> | undefined;
  } | null;
  /** How many archived messages Undo would bring back. */
  readonly undoable: number;
  readonly failure: string | null;
}

/** Everything the inbox renders, as plain data. */
export const selectInboxView = (state: AppState): InboxView => {
  const messages = selectMessages(state);
  const openId = selectOpenId(state);
  const message = messages?.find((m) => m.id === openId);
  return {
    messages,
    unreadCount: messages?.filter((m) => m.unread).length ?? 0,
    open: message ? { message, body: bodyQuery.select(state) } : null,
    undoable: state.inbox.archiving.length,
    failure: state.inbox.failure,
  };
};
