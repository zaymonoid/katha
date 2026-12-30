import { Tab, Tabs } from "fumadocs-ui/components/tabs";
import type { MDXComponents } from "mdx/types";
import type { ComponentType, ReactNode } from "react";
import { BeingWritten } from "@/components/being-written";
import { DevtoolsDemo } from "@/components/demos/devtools";
import { OptimisticDemo } from "@/components/demos/jug";
import { LifeDemo } from "@/components/demos/life";
import { RecordedTimeline } from "@/components/demos/recorded-timeline";
import { ToastDemo } from "@/components/demos/toasts";
import { QueryDiagram } from "@/components/diagrams/query-diagram";
import { StoreDiagram } from "@/components/diagrams/store-diagram";
import { DocsLink } from "@/components/docs-link";
import { IntegrationTabsRoot } from "@/components/integration-tabs";
import { codeComponents } from "@/components/mdx-code";
import WriteYourOwn from "@/content/write-your-own.mdx";
import type { Page } from "@/lib/link-card";

/**
 * One example in React and in Lit. The third tab, which invites readers to write their own
 * integration, is always added. Its text is in content/write-your-own.mdx.
 *
 * <IntegrationTabs>
 * <ReactExample>...</ReactExample>
 * <LitExample>...</LitExample>
 * </IntegrationTabs>
 */
function IntegrationTabs({ children, from }: { children: ReactNode; from: Page }) {
  return (
    <IntegrationTabsRoot>
      {children}
      <Tab value="Write your own">
        <WriteYourOwn components={getMDXComponents(from)} />
      </Tab>
    </IntegrationTabsRoot>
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
    IntegrationTabs: onPage(IntegrationTabs, from),
    LifeDemo,
    LitExample,
    OptimisticDemo,
    QueryDiagram,
    ReactExample,
    StoreDiagram,
    Tab,
    Tabs,
    ToastDemo,
    Timeline: onPage(RecordedTimeline, from),
  } satisfies MDXComponents;
}
