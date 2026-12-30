import type { Demo } from "@/components/demos/demo";

export const timers: Demo = {
  action: "toast/show",
  data: ["Toast 1", "Toast 2", "Toast 3"],
  burst: [0, 400, 1200],
  lanes: [
    { process: "takeLatest", page: "/docs/concepts/take-latest" },
    { process: "takeEvery", page: "/docs/concepts/take-every" },
  ],
  duration: { label: "Timer", options: [1000, 2000, 3000], initial: 2000 },
};
