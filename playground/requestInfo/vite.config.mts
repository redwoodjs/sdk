import { defineConfig } from "vite";
import { redwood } from "rwsdk/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  // Temporary workaround for #1308: pre-optimize is-number for client and SSR.
  optimizeDeps: { include: ["is-number"] },
  environments: { ssr: { optimizeDeps: { include: ["is-number"] } } },
  plugins: [
    cloudflare({
      viteEnvironment: { name: "worker" },
    }),
    redwood(),
  ],
});
