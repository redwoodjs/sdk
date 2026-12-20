import {
  setupPlaygroundEnvironment,
  testDevAndDeploy,
  waitForHydration,
} from "rwsdk/e2e";
import { expect } from "vitest";

setupPlaygroundEnvironment(import.meta.url);

testDevAndDeploy(
  "runs a server-function form action without browser JavaScript",
  async ({ page, url }) => {
    await page.setJavaScriptEnabled(false);
    await page.goto(url);

    const hiddenFieldNames = await page.$$eval(
      '#direct-answer input[type="hidden"]',
      (inputs) => inputs.map((input) => input.getAttribute("name")),
    );
    expect(
      hiddenFieldNames.some((name) => name?.startsWith("$ACTION_ID_")),
    ).toBe(true);
    expect(await page.$("#answer-result")).toBeNull();

    let submittedPostData: string | undefined;
    page.on("request", (request) => {
      if (request.method() === "POST") {
        submittedPostData = request.postData();
      }
    });

    await page.type('textarea[name="text"]', "A form answer");
    const [response] = await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle0" }),
      page.click('#direct-answer button[type="submit"]'),
    ]);

    expect(response?.status()).toBe(200);
    expect(submittedPostData).toContain("$ACTION_ID_");
    expect(submittedPostData).toContain("A form answer");
    expect(
      await page.$eval("#answer-result", (element) => element.textContent),
    ).toBe("The server function ran with: A form answer");
  },
);

testDevAndDeploy(
  "runs a bound form without JavaScript",
  async ({ page, url }) => {
    await page.setJavaScriptEnabled(false);
    await page.goto(url);
    await page.type("#bound-input", "A form answer");

    const [response] = await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle0" }),
      page.click('#bound-answer button[type="submit"]'),
    ]);
    expect(response?.status()).toBe(200);
    expect(
      await page.$eval("#answer-result", (element) => element.textContent),
    ).toBe("The server function ran with: Bound: A form answer");
  },
);

testDevAndDeploy(
  "renders the submitted state without JavaScript",
  async ({ page, url }) => {
    await page.setJavaScriptEnabled(false);
    await page.goto(url);
    await page.type("#state-input", "A form answer");

    const [response] = await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle0" }),
      page.click('#stateful-answer button[type="submit"]'),
    ]);
    expect(response?.status()).toBe(200);
    expect(
      await page.$eval("#form-state", (element) => element.textContent),
    ).toBe("Saved answer: A form answer");
  },
);

testDevAndDeploy(
  "accepts an ordinary page form over 1 MiB",
  async ({ url }) => {
    const body = new FormData();
    body.set("text", "a".repeat(1024 * 1024 + 1));
    const response = await fetch(url, {
      method: "POST",
      headers: { Origin: new URL(url).origin },
      body,
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("The form was submitted");
  },
);

testDevAndDeploy(
  "keeps the submitted form state when JavaScript loads",
  async ({ page, url }) => {
    await page.setJavaScriptEnabled(false);
    await page.goto(new URL("/interactive", url).href);
    await page.type("#state-input", "A form answer");

    await page.setJavaScriptEnabled(true);
    const [response] = await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle0" }),
      page.click('#stateful-answer button[type="submit"]'),
    ]);
    expect(response?.request().method()).toBe("POST");
    await waitForHydration(page);
    expect(
      await page.$eval("#form-state", (element) => element.textContent),
    ).toBe("Saved answer: A form answer");
  },
);
