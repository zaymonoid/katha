import { defineQuery } from "@zaymonoid/katha/query";
import type { AppState } from "../../store/state.ts";
import { ProfileApi } from "./api.ts";

export const userQuery = defineQuery("profile/user", ({ session }: AppState) => {
  const { userId } = session;
  if (userId === null) return null;
  return { key: userId, fetch: ProfileApi.use((api) => api.fetchUser(userId)) };
});
