"use client";
import { Tabs } from "@base-ui/react/tabs";
import type { StoreHandle } from "@zaymonoid/katha";
import type { Debugger, Devtool } from "@zaymonoid/katha/debugger";
import type { QueriesAction, QueriesState } from "@zaymonoid/katha/query";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { actionOfKey } from "@/components/demos/debugger-keys";

type QueryStore = StoreHandle<{ queries: QueriesState }, QueriesAction>;

type Props = {
  /** Null until the demo's store has started. A new debugger replaces the view. */
  readonly appDebugger: Debugger | null;
  /** The store, if its state has a `queries` slice. */
  readonly queries?: QueryStore;
  /** Starts the demo's store, for a demo that waits for its visitor. Must set `appDebugger`. */
  readonly start?: () => Promise<unknown>;
};

/** The footer of a demo's card, which opens katha's devtools for the demo's own store. */
export function Devtools(props: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="devtools not-prose">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        Devtools
      </button>
      {open && (
        <section id={id} className="devtools-view" aria-label="Devtools">
          <View {...props} />
        </section>
      )}
    </div>
  );
}

const queryInspector = (store: QueryStore): Devtool => ({
  id: "query-inspector",
  title: "Query inspector",
  load: async () => {
    // The module defines a custom element, so it loads in the browser only.
    const { makeQueryInspector } = await import("@zaymonoid/katha/query-inspector");
    const element = await makeQueryInspector({ store }).load();
    // Keeps its relative times up to date.
    element.toggleAttribute("active", true);
    return element;
  },
});

function View({ appDebugger, queries, start }: Props) {
  const [failed, setFailed] = useState(false);

  // Runs again when the demo drops its store.
  // biome-ignore lint/correctness/useExhaustiveDependencies: start is new on every render
  useEffect(() => {
    if (appDebugger !== null) return;
    let stopped = false;
    setFailed(false);
    start?.().catch((error) => {
      console.error("The demo's store failed to start", error);
      if (!stopped) setFailed(true);
    });
    return () => {
      stopped = true;
    };
  }, [appDebugger]);

  // Without the devtools, nothing would show why the demo is held in the past.
  useEffect(() => () => appDebugger?.handle.dispatch({ id: "debugger/live" }), [appDebugger]);

  const inspector = useMemo(() => queries && queryInspector(queries), [queries]);

  if (appDebugger === null) return <Message failed={failed} />;
  const view = <DebuggerView appDebugger={appDebugger} />;
  if (inspector === undefined) return view;
  return (
    <Tabs.Root className="devtools-tabs" defaultValue={appDebugger.title}>
      <Tabs.List aria-label="Devtools">
        {[appDebugger, inspector].map(({ title }) => (
          <Tabs.Tab key={title} value={title}>
            {title}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      <Tabs.Panel value={appDebugger.title} tabIndex={-1}>
        {view}
      </Tabs.Panel>
      <Tabs.Panel value={inspector.title} tabIndex={-1} keepMounted>
        <Tool tool={inspector} />
      </Tabs.Panel>
    </Tabs.Root>
  );
}

const typingIn = "input, textarea, select";

/**
 * The debugger's own shortcuts listen on the window while its `active` attribute is set, so they
 * would take the page's arrow keys. This view leaves `active` off and handles the keys inside it.
 */
function DebuggerView({ appDebugger }: { readonly appDebugger: Debugger }) {
  const onKeyDown = (event: KeyboardEvent) => {
    const typing = event.nativeEvent
      .composedPath()
      .some((target) => target instanceof Element && target.matches(typingIn));
    if (typing) return;
    const action = actionOfKey(event, appDebugger.handle.getState().cursor !== null);
    if (action === null) return;
    event.preventDefault();
    appDebugger.handle.dispatch(action);
  };
  return (
    // A click on a row of the log focuses this element, so the keys work after it.
    // biome-ignore lint/a11y/noStaticElementInteractions: every shortcut also has a button
    <div className="devtools-keys" tabIndex={-1} onKeyDown={onKeyDown}>
      <Tool tool={appDebugger} />
    </div>
  );
}

/** Styles for inside a devtool's shadow root, which the page's CSS does not reach. */
const inlineStyles = `
:host { container-type: inline-size; }
button.primary { background: var(--accent); border-color: var(--accent); color: var(--bg); }
:is(button, input, select):focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.lanes-legend { display: none; }
.chips { flex-wrap: nowrap; overflow-x: auto; }
@container (max-width: 42rem) {
  .toolbar { flex-wrap: wrap; }
  .toolbar .sep { display: none; }
  .slider { flex-wrap: wrap; }
  .slider .pos { min-width: 0; margin-left: auto; }
  .slider .track { flex: 1 0 100%; order: 1; margin: 0; }
  .body { grid-template: repeat(2, minmax(0, 1fr)) / minmax(0, 1fr) !important; }
  .split { display: none; }
  .log, .rows { border-right: 0; }
  .inspector { border-top: 2px solid var(--line); }
}
/* iOS zooms the page when a field with small text gets focus. */
@media (pointer: coarse) {
  input, select { font-size: 16px; }
}
`;

/** One devtool's element. */
function Tool({ tool }: { readonly tool: Devtool }) {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let element: HTMLElement | undefined;
    let stopped = false;
    setStatus("loading");
    Promise.resolve(tool.load()).then(
      (loaded) => {
        if (stopped) return;
        element = loaded;
        host.current?.append(element);
        const styles = new CSSStyleSheet();
        styles.replaceSync(inlineStyles);
        element.shadowRoot?.adoptedStyleSheets.push(styles);
        setStatus("ready");
      },
      (error) => {
        console.error(`${tool.title} failed to load`, error);
        if (!stopped) setStatus("failed");
      },
    );
    return () => {
      stopped = true;
      element?.remove();
    };
  }, [tool]);

  return (
    <>
      {status !== "ready" && <Message failed={status === "failed"} />}
      <div className="devtools-tool" ref={host} />
    </>
  );
}

function Message({ failed }: { readonly failed: boolean }) {
  return (
    <p className="devtools-message" role="status">
      {failed ? "Did not load. Close and try again." : "Loading"}
    </p>
  );
}
