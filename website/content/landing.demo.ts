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
  burst: [0],
  lanes: [{ process: "toastProcess" }],
  duration: { label: "Toast stays", options: [2500], initial: 2500 },
};
