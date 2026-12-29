import { Data, Effect } from "effect";

export type User = { readonly id: string; readonly name: string };

export class ApiError extends Data.TaggedError("ApiError")<{ readonly message: string }> {}

const userUrl = (id: string) => `/api/users/${encodeURIComponent(id)}`;

export const fetchUser = (id: string) =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(userUrl(id), { signal });
      if (!response.ok) throw new Error(`The server answered ${response.status}`);
      return (await response.json()) as User;
    },
    catch: (cause) => new ApiError({ message: String(cause) }),
  });

export const saveUser = (user: User) =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch(userUrl(user.id), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(user),
      });
      if (!response.ok) throw new Error(`The server answered ${response.status}`);
    },
    catch: (cause) => new ApiError({ message: String(cause) }),
  });
