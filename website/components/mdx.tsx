import { Tab, Tabs } from "fumadocs-ui/components/tabs";
import type { MDXComponents } from "mdx/types";
import type { ComponentType, ReactNode } from "react";
import { BeingWritten } from "@/components/being-written";
import { DevtoolsDemo } from "@/components/demos/devtools";
import { OptimisticDemo } from "@/components/demos/jug";
import { RecordedTimeline } from "@/components/demos/recorded-timeline";
import { QueryDiagram } from "@/components/diagrams/query-diagram";
import { StoreDiagram } from "@/components/diagrams/store-diagram";
import { DocsLink } from "@/components/docs-link";
import { FrameworkTabsRoot } from "@/components/framework-tabs";
import { codeComponents } from "@/components/mdx-code";
import YourFramework from "@/content/your-framework.mdx";
import type { Page } from "@/lib/link-card";

/**
 * One example in React and in Lit. The third tab, which invites readers to connect their own
 * framework, is always added. Its text is in content/your-framework.mdx.
 *
 * <FrameworkTabs>
 * <ReactExample>...</ReactExample>
 * <LitExample>...</LitExample>
 * </FrameworkTabs>
 */
function FrameworkTabs({ children, from }: { children: ReactNode; from: Page }) {
  return (
    <FrameworkTabsRoot>
      {children}
      <Tab value="Your framework">
        <YourFramework components={getMDXComponents(from)} />
      </Tab>
    </FrameworkTabsRoot>
  );
}

function ReactExample({ children }: { children: ReactNode }) {
  return <Tab value="React">{children}</Tab>;
}

function LitExample({ children }: { children: ReactNode }) {
  return <Tab value="Lit">{children}</Tab>;
}

/** Tells a component which page it is on, because links to the current page have no card. */
const onPage = <P extends object>(Component: ComponentType<P & { from: Page }>, from: Page) =>
  function OnPage(props: P) {
    return <Component {...props} from={from} />;
  };

/** The components for the content of the page `from`. */
export function getMDXComponents(from: Page) {
  return {
    ...codeComponents,
    a: onPage(DocsLink, from),
    BeingWritten,
    DevtoolsDemo,
    FrameworkTabs: onPage(FrameworkTabs, from),
    LitExample,
    OptimisticDemo,
    QueryDiagram,
    ReactExample,
    StoreDiagram,
    Tab,
    Tabs,
    Timeline: onPage(RecordedTimeline, from),
  } satisfies MDXComponents;
}
