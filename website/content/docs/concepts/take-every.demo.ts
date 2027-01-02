import { type Demo, handlerTakes } from "@/components/demos/demo";

export const photos: Demo = {
  action: "photo/add",
  data: ["crow.jpg", "jug.jpg", "lion.jpg", "tortoise.jpg"],
  burst: [0, 250, 500, 1500],
  lanes: [{ process: "takeEvery" }],
  duration: handlerTakes,
};
