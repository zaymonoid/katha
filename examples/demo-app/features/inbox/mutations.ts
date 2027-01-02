import { defineMutation } from "@zaymonoid/katha/query";
import { MailApi, type MessageSummary } from "./api.ts";
import { inboxQuery } from "./queries.ts";

type Change = { readonly id: string; readonly starred: boolean };

export const setStarred = defineMutation("inbox/setStarred", {
  query: inboxQuery,
  optimistic: (list: readonly MessageSummary[], change: Change) =>
    list.map((m) => (m.id === change.id ? { ...m, starred: change.starred } : m)),
  run: (change: Change) => MailApi.use((api) => api.setStarred(change)),
});

export const markRead = defineMutation("inbox/markRead", {
  query: inboxQuery,
  optimistic: (list: readonly MessageSummary[], id: string) =>
    list.map((m) => (m.id === id ? { ...m, unread: false } : m)),
  run: (id: string) => MailApi.use((api) => api.markRead(id)),
});

export const archiveMessages = defineMutation("inbox/archiveMessages", {
  query: inboxQuery,
  optimistic: (list: readonly MessageSummary[], ids: readonly string[]) =>
    list.filter((m) => !ids.includes(m.id)),
  run: (ids: readonly string[]) => MailApi.use((api) => api.archive(ids)),
});
