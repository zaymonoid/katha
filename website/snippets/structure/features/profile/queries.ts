import { defineQuery } from "@zaymonoid/katha/query";
import type { AppState } from "../../store/state.ts";
import { fetchUser } from "./api.ts";

export const userQuery = defineQuery("profile/user", ({ session }: AppState) =>
  session.userId ? { key: session.userId, fetch: fetchUser(session.userId) } : null,
);
