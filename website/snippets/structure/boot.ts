import { Layer, ManagedRuntime } from "effect";
import { ProfileApiLive } from "./features/profile/api.ts";
import { AppStore, AppStoreLive, attach } from "./store/store.ts";

const runtime = ManagedRuntime.make(AppStoreLive.pipe(Layer.provide(ProfileApiLive)));

runtime
  .runPromise(AppStore)
  .then(attach)
  .catch((error) => console.error("Store failed to start", error));
