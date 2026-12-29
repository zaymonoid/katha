/** Runs every code block titled *.test.ts or *.test.tsx, exactly as the pages print it. */
import { glob, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { startVitest } from "vitest/node";
import { filesIn, pageTests } from "./page-tests";

const website = path.resolve(import.meta.dirname, "..");
const root = path.join(website, ".examples");
await mkdir(root, { recursive: true });
// A separate directory for each run, so two checks can run at the same time.
const dir = await mkdtemp(path.join(root, "run-"));

try {
  let count = 0;
  for await (const page of glob("content/**/*.mdx", { cwd: website })) {
    const content = await readFile(path.join(website, page), "utf8");
    for (const { title, code } of pageTests(page, content)) {
      const target = path.join(dir, page.replace(/\W+/g, "-"), title.replace(/\W+/g, "-"));
      for (const [name, text] of filesIn(code)) {
        const file = path.join(target, name);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, text);
      }
      count++;
    }
  }
  if (count === 0) throw new Error("No code blocks titled *.test.ts");
  const vitest = await startVitest("test", [], {
    root: website,
    config: path.join(website, "vitest.config.ts"),
    dir,
    include: ["**/*.test.{ts,tsx}"],
    watch: false,
  });
  await vitest.close();
} finally {
  await rm(dir, { recursive: true, force: true });
}
