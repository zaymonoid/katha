import { type Demo, handlerTakes } from "@/components/demos/demo";

export const allFour: Demo = {
  action: "work/start",
  data: ["A", "B", "C", "D"],
  burst: [0, 250, 500, 1500],
  lanes: [
    { process: "takeEvery", page: "/docs/concepts/take-every" },
    { process: "takeLatest", page: "/docs/concepts/take-latest" },
    { process: "takeLeading", page: "/docs/concepts/take-leading" },
    { process: "debounce", wait: 500, page: "/docs/concepts/debounce" },
  ],
  duration: handlerTakes,
};
