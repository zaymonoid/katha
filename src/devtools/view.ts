/**
 * What the Debugger tab shows of the debugger's history: selection, filters, the
 * inspector's tab. Part of the debugger's one store (`DevtoolsState.view`),
 * not of a session.
 *
 * @module
 */

export type Tab = "action" | "state" | "diff" | "trace";

export interface ViewState {
  /** Step being inspected; `null` follows the debugger's cursor. */
  readonly selected: number | null;
  /**
   * Whether the log scrolls the inspected step into view when it changes.
   * Off after picking a row in the log itself, so the list doesn't jump.
   */
  readonly reveal: boolean;
  readonly filter: string;
  /** Labels hidden from the log, and `prefix/*` patterns hiding whole groups. */
  readonly hidden: readonly string[];
  readonly tab: Tab;
  /** Tree nodes toggled away from their default, by `pathKey`. */
  readonly toggled: readonly string[];
  readonly dispatchText: string;
  readonly error: string | null;
  /** The log column's dragged width in px; `null` is the default split. */
  readonly logWidth: number | null;
}

export const makeViewState = (): ViewState => ({
  selected: null,
  reveal: true,
  filter: "",
  hidden: [],
  tab: "action",
  toggled: [],
  dispatchText: '{ "id": "" }',
  error: null,
  logWidth: null,
});

export type ViewAction =
  | {
      readonly id: "devtools/selected";
      /** `fromLog`: picked from the log's own rows, so the log keeps its scroll. */
      readonly data: { readonly seq: number | null; readonly fromLog?: boolean };
    }
  | { readonly id: "devtools/filterSet"; readonly data: { readonly text: string } }
  | { readonly id: "devtools/labelToggled"; readonly data: { readonly label: string } }
  | { readonly id: "devtools/tabSet"; readonly data: { readonly tab: Tab } }
  | { readonly id: "devtools/nodeToggled"; readonly data: { readonly key: string } }
  | { readonly id: "devtools/dispatchTextSet"; readonly data: { readonly text: string } }
  | { readonly id: "devtools/errorSet"; readonly data: { readonly error: string | null } }
  | { readonly id: "devtools/logWidthSet"; readonly data: { readonly width: number | null } };

const toggle = <T>(xs: readonly T[], x: T): T[] =>
  xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];

export const reduceView = (v: ViewState, a: ViewAction): ViewState | undefined => {
  switch (a.id) {
    case "devtools/selected": {
      const reveal = !a.data.fromLog;
      return v.selected === a.data.seq && v.reveal === reveal
        ? undefined
        : { ...v, selected: a.data.seq, reveal };
    }
    case "devtools/filterSet":
      return { ...v, filter: a.data.text };
    case "devtools/labelToggled":
      return { ...v, hidden: toggle(v.hidden, a.data.label) };
    case "devtools/tabSet":
      return { ...v, tab: a.data.tab, toggled: [] };
    case "devtools/nodeToggled":
      return { ...v, toggled: toggle(v.toggled, a.data.key) };
    case "devtools/dispatchTextSet":
      return { ...v, dispatchText: a.data.text };
    case "devtools/errorSet":
      return { ...v, error: a.data.error };
    case "devtools/logWidthSet":
      return v.logWidth === a.data.width ? undefined : { ...v, logWidth: a.data.width };
  }
};
