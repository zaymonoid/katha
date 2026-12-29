/**
 * The site's public address, base path included: https://example.com/katha. Social networks need
 * an absolute address for the preview image, so without this variable pages have no preview image.
 */
export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;

export const title = "katha: state management for TypeScript, built on Effect";
export const description =
  "katha is a TypeScript state library. Reducers compute state, and Effect processes wait for actions and do the asynchronous work.";
