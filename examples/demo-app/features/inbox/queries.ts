import { defineQuery } from "@zaymonoid/katha/query";
import type { AppState } from "../../store/state.ts";
import { MailApi, type MessageSummary } from "./api.ts";

export const inboxQuery = defineQuery("inbox/list", (_: AppState) => ({
  key: "all",
  fetch: MailApi.use((api) => api.fetchInbox),
}));

/** The inbox as the user sees it: without what is waiting out its Undo. `null` until it loads. */
export const selectMessages = (state: AppState): readonly MessageSummary[] | null => {
  const list = inboxQuery.select(state)?.data;
  return list ? list.filter((m) => !state.inbox.archiving.includes(m.id)) : null;
};

/**
 * The open message's id, if the user can see it: archiving hides it, and
 * Undo shows it, still open, again.
 */
export const selectOpenId = (state: AppState): string | null => {
  const { openId } = state.inbox;
  return selectMessages(state)?.some((m) => m.id === openId) ? openId : null;
};

/** The open message's text, cached per message. */
export const bodyQuery = defineQuery("inbox/body", (state: AppState) => {
  const id = selectOpenId(state);
  return id === null ? null : { key: id, fetch: MailApi.use((api) => api.fetchBody(id)) };
});
