export type Problem = {
  /** Relative to website/. */
  readonly file: string;
  readonly line?: number;
  readonly message: string;
};

export type Doc = { readonly file: string; readonly content: string };

export const format = ({ file, line, message }: Problem): string =>
  `${file}${line === undefined ? "" : `:${line}`} ${message}`;
