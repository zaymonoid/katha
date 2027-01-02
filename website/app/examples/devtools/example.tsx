"use client";
import type { LitElement } from "lit";
import { useEffect, useRef } from "react";

let app: HTMLElement | undefined;

/**
 * The elements that the example's index.html would contain, made once. The example starts once per
 * page load, so a visitor who leaves through a link and comes back gets the same elements again.
 */
const makeApp = (): HTMLElement => {
  const element = document.createElement("div");
  // The classes restore the inbox's own margins, which the site's CSS reset removes. The attribute on
  // the shell makes the example use this one, which starts open.
  element.innerHTML = `
    <demo-app class="mx-auto px-3 pt-4 pb-[50vh] min-[481px]:px-6 min-[481px]:pt-8"></demo-app>
    <katha-devtools-shell data-katha-devtools-shell open></katha-devtools-shell>`;
  return element;
};

export function Example() {
  const container = useRef<HTMLElement>(null);

  useEffect(() => {
    app ??= makeApp();
    container.current?.append(app);
    // A debugger that returns to the page listens to its store again only after an update.
    app.querySelector<LitElement>("katha-debugger")?.requestUpdate();
    import("../../../../examples/devtools/app").catch((error) =>
      console.error("The example failed to start", error),
    );
    return () => app?.remove();
  }, []);

  // The inbox has light colours only.
  return <main ref={container} className="flex-1 bg-[#fafafa] scheme-light" />;
}
