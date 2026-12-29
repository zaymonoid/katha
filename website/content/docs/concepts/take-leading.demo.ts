import { type Demo, handlerTakes } from "@/components/demos/demo";

export const orders: Demo = {
  action: "order/place",
  data: ["basket 7", "basket 7", "basket 7", "basket 8"],
  burst: [0, 250, 500, 1500],
  lanes: [{ process: "takeLeading" }],
  duration: handlerTakes,
};
