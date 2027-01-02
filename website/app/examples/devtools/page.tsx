import type { Metadata } from "next";
import { Example } from "./example";

export const metadata: Metadata = {
  title: "Devtools example",
  description: "An inbox with the debugger and the query inspector open below it.",
};

/** The app in ../../../../examples/devtools, without the site's header and sidebar. */
export default function Page() {
  return <Example />;
}
