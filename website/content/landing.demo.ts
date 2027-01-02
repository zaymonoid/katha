import type { Demo } from "@/components/demos/demo";

export const story: Demo = {
  action: "toast/show",
  data: [
    "The crow is thirsty.",
    "The jug is half empty.",
    "A pebble drops in.",
    "The water rises.",
    "The crow drinks.",
  ],
  maxLines: 30,
  burst: [],
  lanes: [{ process: "autoDismiss" }],
  duration: { label: "Toast stays", options: [2500], initial: 2500 },
};
