import { defineMutation } from "@zaymonoid/katha/query";
import { saveUser, type User } from "./api.ts";
import { userQuery } from "./queries.ts";

export const updateUser = defineMutation("profile/updateUser", {
  query: userQuery,
  run: (user: User) => saveUser(user),
});
