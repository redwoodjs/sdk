import { clientWebpackRequire } from "../imports/client";
import { memoizeOnId } from "../lib/memoizeOnId";

type ClientRequire = typeof clientWebpackRequire;

function createClientLoader() {
  const loader = {
    resolve: clientWebpackRequire,
    require: memoizeOnId((id): ReturnType<ClientRequire> => loader.resolve(id)),
  };
  return loader;
}

const clientLoaderKey = Symbol.for("rwsdk.clientLoader");
const browser = globalThis as typeof globalThis & {
  [clientLoaderKey]?: ReturnType<typeof createClientLoader>;
};

// context(justinvdm, 2026-12-01): React reads the same loading promise when it
// preloads a component and when it renders it. Vite can re-evaluate this module
// between those reads. Keep the promises and let unrequested IDs use the new lookup.
const loader = (browser[clientLoaderKey] ??= createClientLoader());
loader.resolve = clientWebpackRequire;
globalThis.__webpack_require__ = loader.require;
