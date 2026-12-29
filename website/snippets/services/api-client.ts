import { Context, Data, type Effect } from "effect";

export type User = { readonly id: string; readonly name: string };

export class ApiError extends Data.TaggedError("ApiError")<{ readonly message: string }> {}

export class ApiClient extends Context.Service<
  ApiClient,
  {
    readonly fetchUser: (id: string) => Effect.Effect<User, ApiError>;
    readonly updateUser: (user: User) => Effect.Effect<void, ApiError>;
    readonly signOut: Effect.Effect<void, ApiError>;
  }
>()("ApiClient") {}
