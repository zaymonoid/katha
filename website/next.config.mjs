import path from "node:path";
import { createMDX } from "fumadocs-mdx/next";
import { checkSiteUrl } from "./lib/site-url.mjs";

// For a GitHub Pages project site: NEXT_PUBLIC_BASE_PATH=/katha npm run build
// To publish, also set NEXT_PUBLIC_SITE_URL to the full address. See lib/site.ts.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
checkSiteUrl(process.env.NEXT_PUBLIC_SITE_URL, basePath);

/** @type {import('next').NextConfig} */
const config = {
  output: "export",
  reactStrictMode: true,
  // Stop `next dev` from writing an AGENTS.md here.
  agentRules: false,
  experimental: { agentUpgrade: false },
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  serverExternalPackages: ["typescript"],
  // Pages and demos import katha from ../src, which is outside this package.
  turbopack: {
    root: path.resolve(import.meta.dirname, ".."),
  },
};

export default createMDX()(config);
