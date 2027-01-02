# katha documentation site

The site is built with [Fumadocs](https://www.fumadocs.dev) and Next.js. The examples compile against `../src`, so a change to the library can break a page.

## Commands

Run `npm ci` in this directory first.

| Command                     | What the command does                                                         |
| --------------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`               | Starts the development server                                                 |
| `npm run build`             | Writes the static site to `out/`. A type error in an example fails the build  |
| `npm run check`             | Checks types, unit tests, page tests, examples, signatures, links and sidebar |
| `npm run check -- --strict` | Also fails if a page is unfinished                                            |

`check` can run beside `dev` or `build`. To run one part, use `check:types`, `check:unit`, `check:examples` (the page tests) or `check:docs` (everything else). `deno task check` in the repository root formats and lints, and writes fixes.

## Where things are

- `content/docs/`: the pages. Each `meta.json` sets the sidebar order.
- `content/landing.mdx`: the example on the landing page.
- `content/write-your-own.mdx`: the text of the third tab on React and Lit examples.
- `snippets/`: code that several examples import.
- `app/examples/`: pages that run the apps in `../examples`.
- `components/`: site components and demos. Register a component in `components/mdx.tsx` to use it in a page.

## Writing an example

Every TypeScript block needs `twoslash`. `check` rejects blocks without `twoslash`, and rejects `@noErrors`, `@ts-ignore` and `@ts-nocheck`.

````md
```ts twoslash title="search.ts"
import type { Action, State } from "@/snippets/search";
// ---cut---
import { combinators } from "@zaymonoid/katha";

const { takeLatest } = combinators<State, Action>();
```
````

- Code above `// ---cut---` is compiled and hidden. If a reader needs a name to understand the example, show the name.
- `// ---cut-start---` and `// ---cut-end---` hide lines in the middle, and `// ---cut-after---` hides the rest.
- `// @filename: toast.ts` starts another file in the same block.
- `// --- Reducer ---` divides a long example into parts. Fill the line with dashes to 80 characters, and leave an empty line after it. Do not number the parts.

Put setup that several pages need in `snippets/`. If a page prints code from a snippet, add the block to `scripts/printed.ts`, and `check` fails if the block and the snippet differ.

## Adding a demo

A timeline demo is a description, not a component. Write a `Demo` (see `components/demos/demo.ts`) in a `.demo.ts` file beside the page, import the description in the page, and render it:

```mdx
import { orders } from "./take-leading.demo";

<Timeline demo={orders} />
```

The build runs the description's `burst` in a real katha store on a test clock, and the page shows that recording until a visitor dispatches an action. The store's code loads on first use.

## React and Lit examples

Use `<IntegrationTabs>` with one example of each, in this order. `check` rejects React and Lit examples in plain `<Tabs>`.

````md
<IntegrationTabs>
<ReactExample>

```tsx twoslash
```

</ReactExample>
<LitExample>

```ts twoslash
```

</LitExample>
</IntegrationTabs>
````

## Signatures on the reference pages

Mark a printed signature with ` ```ts twoslash signature `. `check` compares these blocks on `content/docs/reference/<entry>.mdx` with the declarations of `../src`, and needs a heading with the exact name of each export. If a signature uses a type that katha does not export, print that type too.

A new entry point also needs a line in `entryPoints` in `scripts/signatures.ts`, and a page. Entry points in `partialPages` also export the parts of their own view, and their pages can leave exports out.

## Tests on the pages

`check` runs every block with a title that ends in `.test.ts` or `.test.tsx` in Vitest. The block needs a `// @filename:` line with the same name as the title.

## Card text

A link to a docs page shows a card on hover and on keyboard focus. The card shows the page's title and the `description` from its frontmatter. The page header and the metadata use the same text.

- Define the page's subject in one sentence, or two short ones. Readers see the card beside a link on another page, where nothing else defines the term.
- Use at most 160 characters, which fill the four lines of a card, and no backticks. `check` fails if a description is missing or too long. The limit is `maxCardText` in `lib/card-text.ts`.
- A link to a section also shows the section's heading. If the link text or the heading is a Glossary term, the card shows the Glossary's definition. The limit applies to Glossary definitions too.

The build writes each card into the pages that link to it. Links to the current page have no card.

## Tests of the site's code

`check:unit` runs every `*.test.ts` and `*.test.tsx` file in `components/`, `lib/` and `scripts/`. Each check in `scripts/checks/` is a function that returns its problems, and `scripts/check-docs.ts` runs the functions on the pages.

## Unfinished pages

Put `<BeingWritten />` on a page that is not finished. Run `npm run check -- --strict`, which fails for these pages, before you publish.

## Publishing under a base path

```sh
NEXT_PUBLIC_BASE_PATH=/katha NEXT_PUBLIC_SITE_URL=https://example.com/katha npm run build
```

`NEXT_PUBLIC_SITE_URL` is the full public address of the site, including the base path. Without the variable, pages have no preview image. The build fails if the two variables disagree.

Write internal links as `/docs/…`, without the base path.

## House style

- Cut first. Delete a sentence if, without the sentence, a reader makes no mistake and misses nothing that the code, demo, table, heading or link does not already show. Do not shorten a sentence that can go.
- Delete demo captions, narration of code, page announcements and lists of links. Keep limits, costs, warnings and choices between two APIs.
- Write plain technical English for a TypeScript developer who knows a little Effect.
- Take behaviour claims from `../src` or `../tests`, or run the code. State costs and limits.
- Name the subject. Replace "it", "this" and "they" when a reader could ask "what?".
- Say what code does with ordinary verbs: stores, calls, passes, runs. Do not personify code.
- Define a term in the `description` or in bold on its own page, and link the term elsewhere. Use one term per concept, from the Glossary.
- Link a concept at its first mention on each page. Do not link headings or link a page to itself.
- Name pure constructors `makeX`. Give error classes a `message` field, because katha stores `String(error)`.
- Use no em dashes, slogans, rhetorical questions, closing summaries or filler such as "simply" and "just".
- Write headings in sentence case that name the subject of the section.
- Use a callout only for something that will cause the reader a problem.
