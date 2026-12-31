/** Code blocks that must match a file in snippets/, because a demo or a later example uses that file. */
export type PrintedFile = {
  readonly page: string;
  /** The code block's title. */
  readonly title: string;
  readonly snippet: string;
  /** Which block with this title, from 1, on a page that builds the file in steps. All by default. */
  readonly block?: number;
};

/** The snippet directory that each block of the tutorial matches, in page order. */
const tutorialSteps = {
  "toast.ts": ["show", "hold", "hold"],
  "state.ts": ["show", "hold"],
  "store.ts": ["show", "clear", "hold"],
  "combinators.ts": ["clear", "hold"],
  "auto-dismiss.ts": ["clear", "every", "hold", "hold"],
  "toast-list.tsx": ["show", "clear", "hold"],
  "toast.css": ["clear"],
};

export const printedFiles: readonly PrintedFile[] = [
  ...Object.entries(tutorialSteps).flatMap(([title, steps]) =>
    steps.map((step, index) => ({
      page: "content/docs/tutorial.mdx",
      title,
      snippet: `snippets/tutorial/${step}/${title}`,
      block: index + 1,
    })),
  ),
  { page: "content/landing.mdx", title: "auto-dismiss.ts", snippet: "snippets/auto-dismiss.ts" },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "features/toasts/toasts.ts",
    snippet: "snippets/structure/features/toasts/toasts.ts",
  },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "features/session/session.ts",
    snippet: "snippets/structure/features/session/session.ts",
  },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "store/state.ts",
    snippet: "snippets/structure/store/state.ts",
  },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "store/combinators.ts",
    snippet: "snippets/structure/store/combinators.ts",
  },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "features/profile/api.ts",
    snippet: "snippets/structure/features/profile/api.ts",
  },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "features/profile/queries.ts",
    snippet: "snippets/structure/features/profile/queries.ts",
  },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "features/profile/mutations.ts",
    snippet: "snippets/structure/features/profile/mutations.ts",
  },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "features/profile/process.ts",
    snippet: "snippets/structure/features/profile/process.ts",
  },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "features/toasts/process.ts",
    snippet: "snippets/structure/features/toasts/process.ts",
  },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "store/store.ts",
    snippet: "snippets/structure/store/store.ts",
  },
  {
    page: "content/docs/guides/structuring-an-app.mdx",
    title: "boot.ts",
    snippet: "snippets/structure/boot.ts",
  },
  {
    page: "content/docs/guides/services.mdx",
    title: "api-client.ts",
    snippet: "snippets/services/api-client.ts",
  },
  {
    page: "content/docs/guides/services.mdx",
    title: "state.ts",
    snippet: "snippets/services/state.ts",
  },
  {
    page: "content/docs/guides/services.mdx",
    title: "sign-out.ts",
    snippet: "snippets/services/sign-out.ts",
  },
  {
    page: "content/docs/guides/services.mdx",
    title: "user.ts",
    snippet: "snippets/services/user.ts",
  },
  {
    page: "content/docs/guides/services.mdx",
    title: "store.ts",
    snippet: "snippets/services/store.ts",
  },
  {
    page: "content/docs/guides/testing.mdx",
    title: "wait-for.ts",
    snippet: "snippets/wait-for.ts",
  },
  { page: "content/docs/quick-start.mdx", title: "life.ts", snippet: "snippets/life.ts" },
  {
    page: "content/docs/quick-start.mdx",
    title: "GameOfLife.tsx",
    snippet: "snippets/GameOfLife.tsx",
  },
  { page: "content/docs/quick-start.mdx", title: "board.ts", snippet: "snippets/board.ts" },
  { page: "content/docs/query/wiring.mdx", title: "state.ts", snippet: "snippets/wiring/state.ts" },
  { page: "content/docs/query/wiring.mdx", title: "store.ts", snippet: "snippets/wiring/store.ts" },
  {
    page: "content/docs/ui/write-your-own.mdx",
    title: "use-selector.ts",
    snippet: "snippets/vue/use-selector.ts",
  },
  {
    page: "content/docs/concepts/take-every.mdx",
    title: "uploads.ts",
    snippet: "snippets/uploads.ts",
  },
  {
    page: "content/docs/concepts/take-leading.mdx",
    title: "orders.ts",
    snippet: "snippets/orders.ts",
  },
  {
    page: "content/docs/concepts/actions.mdx",
    title: "search-actions.ts",
    snippet: "snippets/search-actions.ts",
  },
  {
    page: "content/docs/concepts/reducers.mdx",
    title: "reducer.ts",
    snippet: "snippets/reducer.ts",
  },
];
