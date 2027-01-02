export type SearchAction =
  | { readonly id: "search/run"; readonly data: string }
  | { readonly id: "search/succeeded"; readonly data: readonly string[] }
  | { readonly id: "search/clear" };
