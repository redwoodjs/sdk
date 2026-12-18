import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, expect, it } from "vitest";

const origin = "https://app.example.com";
const headers = { Upgrade: "websocket", Origin: origin };
let mf: Miniflare;

beforeAll(async () => {
  const bundle = await build({
    stdin: {
      resolveDir: import.meta.dirname,
      contents: `
        import { syncedStateRoutes, SyncedStateServer } from "../hibernation/worker.mts";
        import { syncedStateRoutes as legacyRoutes, SyncedStateServer as Legacy } from "../worker.mts";
        export { SyncedStateServer, Legacy };
        const [legacy] = legacyRoutes(env => env.LEGACY);
        const [hibernation] = syncedStateRoutes(env => env.STATE);
        SyncedStateServer.registerKeyHandler(async (key, identity) => {
          if (key !== (identity === undefined ? "absent" : identity)) throw Error("Unexpected identity: " + identity);
          return key;
        });
        export default {
          fetch(request) {
            const { pathname } = new URL(request.url);
            if (pathname === "/none") SyncedStateServer.registerIdentityExtractor(null);
            if (pathname === "/undefined") SyncedStateServer.registerIdentityExtractor(async () => undefined);
            if (pathname === "/trusted") SyncedStateServer.registerIdentityExtractor(() => "trusted");
            const route = pathname === "/legacy" ? legacy : hibernation;
            return route.handler({ request, params: {} });
          }
        };
      `,
    },
    alias: { "rwsdk/__state": "./src/runtime/state.ts" },
    external: ["cloudflare:workers"],
    conditions: ["workerd"],
    platform: "node",
    format: "esm",
    bundle: true,
    write: false,
  });
  mf = new Miniflare({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-07-30",
    compatibilityFlags: ["nodejs_compat"],
    durableObjects: { STATE: "SyncedStateServer", LEGACY: "Legacy" },
  });
});

afterAll(() => mf.dispose());

// Verify what the DO key handler sees after upgrade.
it.each(["none", "undefined", "trusted"])("identity: %s", async (mode) => {
  const response = await mf.dispatchFetch(
    `${origin}/${mode}?%5F%5Fssi=1&__ssi=2&__ssi=3`,
    { headers },
  );
  const ws = response.webSocket!;
  ws.accept();
  const reply = new Promise((resolve) => {
    ws.addEventListener("message", ({ data }) =>
      resolve(JSON.parse(String(data))),
    );
  });
  const key = mode === "trusted" ? "trusted" : "absent";
  ws.send(JSON.stringify({ v: 1, kind: "getState", key, id: "1" }));
  const message = await reply;
  ws.close();
  expect(message).toEqual({ v: 1, kind: "getState", key, id: "1" });
});

for (const route of ["hibernation", "legacy"]) {
  it.each([
    [headers, 101],
    [{ Upgrade: "websocket" }, 403],
    [{ ...headers, Origin: "https://other.test" }, 403],
    [{ ...headers, Origin: "https://sibling.example.com" }, 403],
    [{ ...headers, Origin: "not-a-url" }, 403],
    [{ Origin: origin }, 400],
  ] as const)(`${route} upgrade %j`, async (headers, status) => {
    const response = await mf.dispatchFetch(`${origin}/${route}`, { headers });
    response.webSocket?.accept();
    response.webSocket?.close();
    expect(response.status).toBe(status);
  });
}

it.each([
  [origin, 200],
  ["https://other.test", 403],
] as const)("legacy POST %s", async (Origin, status) => {
  const response = await mf.dispatchFetch(`${origin}/legacy`, {
    method: "POST",
    headers: { Origin },
  });
  expect(response.status).toBe(status);
});
