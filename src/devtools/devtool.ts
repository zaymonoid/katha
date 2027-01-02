/**
 * What the devtools shell hosts. Plain data with no UI library, so a tool's
 * constructor (`makeDebugger`) can return one without loading its view.
 *
 * @module
 */

/** A devtool: one tab of the devtools shell. */
export interface Devtool {
  /** Stable id: the persisted active tab refers to it. */
  readonly id: string;
  readonly title: string;
  /** Tabs are ordered by `order`, then `id`, never by load order. Default 0. */
  readonly order?: number;
  /**
   * The tab's content, made the first time the tab opens. It may import its
   * view, so the view loads only once someone looks. It fills the shell's body.
   */
  readonly load: () => HTMLElement | Promise<HTMLElement>;
}
