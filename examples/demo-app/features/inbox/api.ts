/**
 * The mail server, as a service: the queries and mutations ask for `MailApi`,
 * and `startDemoApp` provides a fake one. A test provides its own.
 */

import { Context, Data, Effect, Layer, Random, Ref } from "effect";

export interface MessageSummary {
  readonly id: string;
  readonly from: string;
  readonly subject: string;
  readonly snippet: string;
  /** When it arrived, as the list shows it. */
  readonly receivedAt: string;
  readonly unread: boolean;
  readonly starred: boolean;
}

export interface MessageBody {
  readonly id: string;
  readonly text: string;
}

export class MailError extends Data.TaggedError("MailError")<{ readonly message: string }> {
  /** A failed query or mutation keeps its error as `String(error)`, which the view shows. */
  override toString() {
    return this.message;
  }
}

export class MailApi extends Context.Service<
  MailApi,
  {
    readonly fetchInbox: Effect.Effect<readonly MessageSummary[]>;
    readonly fetchBody: (id: string) => Effect.Effect<MessageBody, MailError>;
    readonly setStarred: (change: {
      readonly id: string;
      readonly starred: boolean;
    }) => Effect.Effect<void, MailError>;
    readonly markRead: (id: string) => Effect.Effect<void>;
    readonly archive: (ids: readonly string[]) => Effect.Effect<void>;
  }
>()("MailApi") {}

/** A message as the fake server keeps it. */
export interface FakeMail {
  readonly summary: MessageSummary;
  readonly text: string;
}

export interface FakeMailOptions {
  readonly mail: readonly FakeMail[];
  /** Ids whose body times out the first time it is fetched. */
  readonly timeOutOnce?: readonly string[];
}

const latency = (minMs: number, maxMs: number) =>
  Effect.flatMap(Random.nextIntBetween(minMs, maxMs), (ms) => Effect.sleep(ms));

/** An in-memory mail server with network-like latency. */
export const makeFakeMailApi = (options: FakeMailOptions): Layer.Layer<MailApi> =>
  Layer.effect(
    MailApi,
    Effect.gen(function* () {
      const mail = yield* Ref.make(options.mail);
      const timeOutOnce = yield* Ref.make<ReadonlySet<string>>(new Set(options.timeOutOnce));

      const find = (id: string) =>
        Effect.flatMap(Ref.get(mail), (all) => {
          const found = all.find((m) => m.summary.id === id);
          return found
            ? Effect.succeed(found)
            : Effect.fail(new MailError({ message: "Not found" }));
        });
      const update = (id: string, change: (summary: MessageSummary) => MessageSummary) =>
        Ref.update(mail, (all) =>
          all.map((m) => (m.summary.id === id ? { ...m, summary: change(m.summary) } : m)),
        );

      return {
        fetchInbox: Effect.gen(function* () {
          yield* latency(200, 500);
          return (yield* Ref.get(mail)).map((m) => m.summary);
        }),
        fetchBody: (id) =>
          Effect.gen(function* () {
            yield* latency(250, 750);
            if ((yield* Ref.get(timeOutOnce)).has(id)) {
              yield* Ref.update(timeOutOnce, (ids) => new Set([...ids].filter((x) => x !== id)));
              return yield* new MailError({ message: "Timed out" });
            }
            const found = yield* find(id);
            return { id, text: found.text };
          }),
        setStarred: ({ id, starred }) =>
          Effect.gen(function* () {
            yield* latency(500, 700);
            yield* find(id);
            yield* update(id, (summary) => ({ ...summary, starred }));
          }),
        markRead: (id) =>
          Effect.gen(function* () {
            yield* latency(300, 500);
            yield* update(id, (summary) => ({ ...summary, unread: false }));
          }),
        archive: (ids) =>
          Effect.gen(function* () {
            yield* latency(400, 700);
            yield* Ref.update(mail, (all) => all.filter((m) => !ids.includes(m.summary.id)));
          }),
      };
    }),
  );
