/**
 * What the Debugger tab shows of the debugger's history: selection, filters, the
 * inspector's tab. Part of the debugger's one store (`DebuggerState.view`),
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
      readonly id: "debugger/selected";
      /** `fromLog`: picked from the log's own rows, so the log keeps its scroll. */
      readonly data: { readonly seq: number | null; readonly fromLog?: boolean };
    }
  | { readonly id: "debugger/filterSet"; readonly data: { readonly text: string } }
  | { readonly id: "debugger/labelToggled"; readonly data: { readonly label: string } }
  | { readonly id: "debugger/tabSet"; readonly data: { readonly tab: Tab } }
  | { readonly id: "debugger/nodeToggled"; readonly data: { readonly key: string } }
  | { readonly id: "debugger/dispatchTextSet"; readonly data: { readonly text: string } }
  | { readonly id: "debugger/errorSet"; readonly data: { readonly error: string | null } }
  | { readonly id: "debugger/logWidthSet"; readonly data: { readonly width: number | null } };

const toggle = <T>(xs: readonly T[], x: T): T[] =>
  xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];

export const reduceView = (v: ViewState, a: ViewAction): ViewState | undefined => {
  switch (a.id) {
    case "debugger/selected": {
      const reveal = !a.data.fromLog;
      return v.selected === a.data.seq && v.reveal === reveal
        ? undefined
        : { ...v, selected: a.data.seq, reveal };
    }
    case "debugger/filterSet":
      return { ...v, filter: a.data.text };
    case "debugger/labelToggled":
      return { ...v, hidden: toggle(v.hidden, a.data.label) };
    case "debugger/tabSet":
      return { ...v, tab: a.data.tab, toggled: [] };
    case "debugger/nodeToggled":
      return { ...v, toggled: toggle(v.toggled, a.data.key) };
    case "debugger/dispatchTextSet":
      return { ...v, dispatchText: a.data.text };
    case "debugger/errorSet":
      return { ...v, error: a.data.error };
    case "debugger/logWidthSet":
      return v.logWidth === a.data.width ? undefined : { ...v, logWidth: a.data.width };
  }
};
