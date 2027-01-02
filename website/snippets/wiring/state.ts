import type { QueriesState } from "@zaymonoid/katha/query";

export type AppState = {
  readonly queries: QueriesState;
  readonly selection: {
    readonly userId: string | null;
    readonly expandedCategories: readonly string[];
  };
};
