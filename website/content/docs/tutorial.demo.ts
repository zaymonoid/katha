import type { Demo } from "@/components/demos/demo";

export const toasts: Demo = {
  action: "toast/show",
  data: ["Saved", "Copied", "Sent", "Deleted"],
  burst: [0, 400, 1200],
  lanes: [{ process: "toastProcess" }],
  duration: { label: "Toast stays", options: [1000, 2000, 4000], initial: 2000 },
  beside: "toasts",
};
