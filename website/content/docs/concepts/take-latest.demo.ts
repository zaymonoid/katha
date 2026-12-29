import { type Demo, handlerTakes } from "@/components/demos/demo";

export const destinations: Demo = {
  action: "destination/change",
  data: ["Pune", "Goa", "Agra", "Delhi"],
  burst: [0, 250, 500, 1500],
  lanes: [{ process: "takeLatest" }],
  duration: handlerTakes,
};
