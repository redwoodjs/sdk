import {
  poll,
  setupPlaygroundEnvironment,
  testDevAndDeploy,
  waitForHydration,
} from "rwsdk/e2e";
import { expect } from "vitest";

setupPlaygroundEnvironment(import.meta.url);

const CLIENT_COMPONENT_TIMEOUT = 10_000;

testDevAndDeploy("renders Hello World", async ({ page, url }) => {
  await page.goto(url);

  const getPageContent = () => page.content();

  await poll(async () => {
    const content = await getPageContent();
    expect(content).toContain("Hello World");
    return true;
  });
});

testDevAndDeploy(
  "welcome page redirects its old link without running except",
  async ({ page, url }) => {
    await page.goto(new URL("/welcome", url).href);
    expect(await page.$eval("h1", (heading) => heading.textContent)).toBe(
      "Welcome",
    );

    const response = await fetch(new URL("/welcome?legacy=1", url), {
      redirect: "manual",
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(new URL("/", url).href);
    expect(response.headers.get("x-welcome-except-ran")).toBeNull();
  },
);

testDevAndDeploy("error handling demo is visible", async ({ page, url }) => {
  await page.goto(url);

  // Wait for the document to finish loading
  await page.waitForFunction("document.readyState === 'complete'");

  const getErrorDemo = () => page.$("text=Error Handling Demo");

  await poll(async () => {
    const errorDemo = await getErrorDemo();
    expect(errorDemo).not.toBeNull();
    return true;
  });
});

testDevAndDeploy(
  "error handling works for uncaught errors",
  async ({ page, url }) => {
    await page.goto(url);

    // Wait for the document to finish loading
    await page.waitForFunction("document.readyState === 'complete'");

    // Wait for the error demo buttons to be available
    const getUncaughtErrorButton = async () => {
      const buttons = await page.$$("button");
      for (const button of buttons) {
        const text = await page.evaluate((el) => el.textContent, button);
        if (
          text?.includes("Trigger Uncaught Error") &&
          (await button.evaluate((el) => !el.disabled))
        ) {
          return button;
        }
      }
      return null;
    };

    await poll(async () => {
      const button = await getUncaughtErrorButton();
      expect(button).not.toBeNull();
      return button !== null;
    });

    const uncaughtErrorButton = await getUncaughtErrorButton();

    // Click the button and wait for navigation to /error
    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle0", timeout: 10000 }),
      uncaughtErrorButton!.click(),
    ]);

    // Verify we were redirected to /error
    expect(page.url()).toContain("/error");

    // Wait for the error page to be fully loaded
    await page.waitForFunction("document.readyState === 'complete'");

    // Verify the error page content is displayed
    const getErrorPageContent = () => page.content();
    await poll(
      async () => {
        const content = await getErrorPageContent();
        expect(content).toContain("Error Page");
        expect(content).not.toContain("Hello World");
        return true;
      },
      { timeout: 10000 },
    );
  },
);

testDevAndDeploy(
  "error handling works for async errors",
  async ({ page, url }) => {
    await page.goto(url);

    // Wait for the document to finish loading
    await page.waitForFunction("document.readyState === 'complete'");

    // Wait for the error demo buttons to be available
    const getAsyncErrorButton = async () => {
      const buttons = await page.$$("button");
      for (const button of buttons) {
        const text = await page.evaluate((el) => el.textContent, button);
        if (
          text?.includes("Trigger Async Error") &&
          (await button.evaluate((el) => !el.disabled))
        ) {
          return button;
        }
      }
      return null;
    };

    await poll(async () => {
      const button = await getAsyncErrorButton();
      expect(button).not.toBeNull();
      return button !== null;
    });

    const asyncErrorButton = await getAsyncErrorButton();

    // Click the button that triggers an async error
    // Async errors happen after a setTimeout, so navigation may be delayed
    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle0", timeout: 10000 }),
      asyncErrorButton!.click(),
    ]);

    // Verify we were redirected to /error
    expect(page.url()).toContain("/error");

    // Wait for the error page to be fully loaded
    await page.waitForFunction("document.readyState === 'complete'");

    // Verify the error page content is displayed
    const getErrorPageContent = () => page.content();
    await poll(
      async () => {
        const content = await getErrorPageContent();
        expect(content).toContain("Error Page");
        expect(content).not.toContain("Hello World");
        return true;
      },
      { timeout: 10000 },
    );
  },
);

testDevAndDeploy(
  "except handler catches errors from route handlers",
  async ({ page, url }) => {
    // Navigate directly to the route that throws an error
    await page.goto(`${url}/debug/throw`);

    // Wait for page to be fully loaded
    await page.waitForFunction("document.readyState === 'complete'");

    // Verify the error page is displayed (caught by except handler)
    const getErrorPageContent = () => page.content();
    await poll(
      async () => {
        const content = await getErrorPageContent();
        expect(content).toContain("Error Page");
        expect(content).toContain("Error Details");
        expect(content).toContain(
          "This is a test error from the /debug/throw route",
        );
        expect(content).not.toContain("Hello World");
        return true;
      },
      { timeout: 10000 },
    );
  },
);

testDevAndDeploy(
  "except handler catches errors from component route handlers",
  async ({ page, url }) => {
    // Navigate to a route where a server *component* throws during rendering.
    // This exercises the renderPage/RSC stream path (unlike /debug/throw which
    // is a function handler and throws before rendering).
    await page.goto(`${url}/debug/throw-component`);

    await page.waitForFunction("document.readyState === 'complete'");

    const getErrorPageContent = () => page.content();
    await poll(
      async () => {
        const content = await getErrorPageContent();
        expect(content).toContain("Error Page");
        expect(content).toContain("Error Details");
        expect(content).toContain(
          "This is a test error from the /debug/throw-component route",
        );
        expect(content).not.toContain("Hello World");
        return true;
      },
      { timeout: 10000 },
    );
  },
);

testDevAndDeploy(
  "client components work on initial load (inc. .client.tsx and inlined functions)",
  async ({ page, url }) => {
    await page.goto(url);
    await waitForHydration(page);

    // 1. Verify Button.client.tsx works
    const clientButton = await page.waitForSelector("#client-button", {
      timeout: CLIENT_COMPONENT_TIMEOUT,
    });
    if (!clientButton) {
      throw new Error("Client button was not found after hydration");
    }

    const buttonTextBefore = await page.$eval(
      "#client-button",
      (el) => el.textContent,
    );
    expect(buttonTextBefore).toContain("Client Count: 0");

    await clientButton.click();

    let buttonTextAfter = buttonTextBefore;
    try {
      await poll(
        async () => {
          buttonTextAfter = await page.$eval(
            "#client-button",
            (el) => el.textContent,
          );
          return buttonTextAfter?.includes("Client Count: 1") ?? false;
        },
        { timeout: CLIENT_COMPONENT_TIMEOUT },
      );
    } catch (error) {
      throw new Error(
        `Client button did not update after hydration. Expected: "Client Count: 1". Received: ${JSON.stringify(buttonTextAfter)}.`,
        { cause: error },
      );
    }
    expect(buttonTextAfter).toContain("Client Count: 1");

    // 2. Verify Stars.client.tsx works (Issue #471 repro)
    await page.waitForSelector("#stars-container", {
      timeout: CLIENT_COMPONENT_TIMEOUT,
    });

    const starsCount = await page.$eval(
      "#stars-container",
      (el) => el.children.length,
    );
    expect(starsCount).toBe(5);
  },
);
