/**
 * Throws if the site's address and its base path disagree, because preview images would then have
 * a wrong address. Both variables are optional.
 *
 * @param {string | undefined} siteUrl NEXT_PUBLIC_SITE_URL
 * @param {string | undefined} basePath NEXT_PUBLIC_BASE_PATH
 */
export const checkSiteUrl = (siteUrl, basePath) => {
  if (!siteUrl) return;
  if (!/^https?:\/\//.test(siteUrl) || !URL.canParse(siteUrl)) {
    throw new Error(
      `NEXT_PUBLIC_SITE_URL is "${siteUrl}". Set the full address, such as https://example.com/katha.`,
    );
  }
  const { origin, pathname } = new URL(siteUrl);
  const path = pathname.replace(/\/$/, "");
  if (path === (basePath ?? "")) return;
  throw new Error(
    `NEXT_PUBLIC_SITE_URL is "${siteUrl}", but NEXT_PUBLIC_BASE_PATH is "${basePath ?? ""}". ` +
      `Set NEXT_PUBLIC_BASE_PATH="${path}" or NEXT_PUBLIC_SITE_URL="${origin}${basePath ?? ""}".`,
  );
};
