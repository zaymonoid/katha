import type { ComponentProps } from "react";
import { recordBurst } from "@/components/demos/record-burst";
import { Timeline } from "@/components/demos/timeline";
import { DocsLink } from "@/components/docs-link";
import type { Page } from "@/lib/link-card";

/** A timeline that shows its burst, recorded when the site is built, until a visitor uses it. */
export async function RecordedTimeline({
  demo,
  from,
  ...props
}: Pick<ComponentProps<typeof Timeline>, "demo" | "variant"> & { readonly from?: Page }) {
  const examples = await Promise.all(
    demo.duration.options.map((duration) => recordBurst(demo, duration)),
  );
  const names = demo.lanes.map(({ page, process }) =>
    page ? (
      <DocsLink key={process} from={from} href={page}>
        {process}
      </DocsLink>
    ) : (
      process
    ),
  );
  return <Timeline {...props} demo={demo} examples={examples} names={names} />;
}
