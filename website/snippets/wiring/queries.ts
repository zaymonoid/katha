/** The queries that the Wiring page adds to a store. */

import { defineQuery } from "@zaymonoid/katha/query";
import { fetchTransactions, fetchUser } from "../app";
import type { AppState } from "./state.ts";

export const userQuery = defineQuery("user", ({ selection }: AppState) =>
  selection.userId ? { key: selection.userId, fetch: fetchUser(selection.userId) } : null,
);
export const categoryTxQuery = defineQuery("categoryTx", ({ selection }: AppState) =>
  selection.expandedCategories.map((category) => ({
    key: category,
    fetch: fetchTransactions(category),
  })),
);
