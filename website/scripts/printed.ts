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
  "auto-dismiss.ts": ["clear", "hold", "hold"],
  "toast-list.tsx": ["show", "clear", "hold"],
  "toast.css": ["clear"],
};

/** Guides whose blocks each match the file with the same path in a snippet directory. */
const guides = {
  "structuring-an-app": {
    directory: "snippets/structure",
    titles: [
      "features/toasts/toasts.ts",
      "features/session/session.ts",
      "store/state.ts",
      "store/combinators.ts",
      "features/profile/api.ts",
      "features/profile/queries.ts",
      "features/profile/mutations.ts",
      "features/profile/process.ts",
      "features/toasts/process.ts",
      "store/store.ts",
      "boot.ts",
    ],
  },
  services: {
    directory: "snippets/services",
    titles: ["api-client.ts", "state.ts", "sign-out.ts", "user.ts", "store.ts"],
  },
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
  ...Object.entries(guides).flatMap(([guide, { directory, titles }]) =>
    titles.map((title) => ({
      page: `content/docs/guides/${guide}.mdx`,
      title,
      snippet: `${directory}/${title}`,
    })),
  ),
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
