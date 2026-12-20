import { defineConfig } from "vite";
import { redwood } from "rwsdk/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  // Temporary workaround for #1308: avoid late SSR optimization during HMR.
  environments: { ssr: { optimizeDeps: { include: ["is-number"] } } },
  plugins: [
    cloudflare({
      viteEnvironment: { name: "worker" },
    }),
    redwood(),
  ],
});
