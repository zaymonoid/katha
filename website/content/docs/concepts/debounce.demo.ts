import { type Demo, handlerTakes } from "@/components/demos/demo";

export const drafts: Demo = {
  action: "draft/edit",
  data: ["T", "Th", "The", "The crow"],
  burst: [0, 250, 500, 1500],
  lanes: [{ process: "debounce", wait: 500 }],
  duration: handlerTakes,
};
