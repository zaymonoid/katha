// Lets Node import .mdx files, so the check scripts can read the docs without a Next.js build.
import { registerHooks } from "node:module";
import { register } from "fumadocs-mdx/node";

register();

// Pages import images, which only the bundler can load. Stand in for them here.
registerHooks({
  load(url, context, nextLoad) {
    if (!/\.(png|jpe?g|svg|webp|avif|gif)$/.test(new URL(url).pathname)) {
      return nextLoad(url, context);
    }
    return { format: "module", shortCircuit: true, source: "export default {}" };
  },
});
