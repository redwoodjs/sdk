import { describe, expect } from "vitest";
import {
  setupPlaygroundEnvironment,
  testDevAndDeploy,
  poll,
  waitForHydration,
} from "rwsdk/e2e";

setupPlaygroundEnvironment(import.meta.url);

describe("SSR Inter-Module Imports", () => {
  testDevAndDeploy(
    "hydrates a minified package export (#1319)",
    async ({ page, url }) => {
      expect((await page.goto(url))?.ok()).toBe(true);
      await waitForHydration(page);
      await page.click("text=Package Button clicks: 0");
      await poll(async () => {
        expect(await page.$("text=Package Button clicks: 1")).not.toBeNull();
        return true;
      });
    },
  );

  testDevAndDeploy(
    "it should correctly render messages from client utils",
    async ({ page, url }) => {
      await page.goto(url);
      await page.waitForSelector("button");

      const getMessageText = (selector: string) =>
        page.$eval(selector, (el) => el.textContent);

      // Scenario 1: App -> App
      await poll(async () => {
        const text = await getMessageText("#message-from-app-util");
        expect(text).toBe("Hello from the app, Home Page!");
        return true;
      });

      // Scenario 2: App -> Package
      await poll(async () => {
        const text = await getMessageText("#message-from-package-util");
        expect(text).toBe("Hello from the package, Home Page!");
        return true;
      });

      // Scenario 3: Package -> Package
      await poll(async () => {
        const text = await getMessageText(
          "#message-from-package-server-component",
        );
        expect(text).toBe("Hello from the package, Package Server Component!");
        return true;
      });
    },
  );
});
