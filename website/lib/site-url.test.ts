import { expect, test } from "vitest";
import { checkSiteUrl } from "./site-url.mjs";

test.each([
  [undefined, undefined],
  ["", ""],
  [undefined, "/katha"],
  ["https://example.com", undefined],
  ["https://example.com/", ""],
  ["https://example.com/katha", "/katha"],
  ["https://example.com/katha/", "/katha"],
])("%s with the base path %s", (siteUrl, basePath) => {
  expect(() => checkSiteUrl(siteUrl, basePath)).not.toThrow();
});

test.each([
  [
    "https://example.com/katha",
    undefined,
    'Set NEXT_PUBLIC_BASE_PATH="/katha" or NEXT_PUBLIC_SITE_URL="https://example.com".',
  ],
  [
    "https://example.com",
    "/katha",
    'Set NEXT_PUBLIC_BASE_PATH="" or NEXT_PUBLIC_SITE_URL="https://example.com/katha".',
  ],
  [
    "https://example.com/a",
    "/b",
    'Set NEXT_PUBLIC_BASE_PATH="/a" or NEXT_PUBLIC_SITE_URL="https://example.com/b".',
  ],
  ["example.com/katha", "/katha", "Set the full address"],
  ["https://", "", "Set the full address"],
])("%s with the base path %s is an error", (siteUrl, basePath, message) => {
  expect(() => checkSiteUrl(siteUrl, basePath)).toThrow(message);
});
