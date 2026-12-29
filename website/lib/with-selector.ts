// ../src/react.ts imports use-sync-external-store, which it can't find from outside this package.
// tsconfig.json points that import here, so types and bundled code come from one place.
export { useSyncExternalStoreWithSelector } from "use-sync-external-store/with-selector";
