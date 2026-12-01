import { except, render, route } from "rwsdk/router";
import { defineApp } from "rwsdk/worker";

import { Document } from "@/app/Document";
import { ErrorPage } from "@/app/pages/ErrorPage";
import { Home } from "@/app/pages/Home";
import { ThrowingComponent } from "@/app/pages/ThrowingComponent";
import { Welcome } from "@/app/pages/Welcome";

export type AppContext = {};

export default defineApp([
  // setCommonHeaders(),
  ({ ctx }) => {
    // setup ctx here
    ctx;
  },
  except((error, { request }) => {
    const url = new URL(request.url);
    if (
      (url.pathname === "/welcome" || url.pathname === "/welcome/") &&
      url.searchParams.get("legacy") === "1" &&
      error instanceof Response
    ) {
      // context(chrsnymn, 2026-11-27): Mark the redirect itself so the
      // regression test can see that except ran even when the redirect wins.
      error.headers.set("x-welcome-except-ran", "true");
      console.error(
        `[issue #1307] except received HTTP ${error.status} for ${url.pathname}${url.search}`,
      );
    }
    return <ErrorPage error={error} />;
  }),
  render(Document, [
    route("/", Home),
    route("/welcome", Welcome),
    route("/error", ErrorPage),
    route("/debug/throw", () => {
      throw new Error("This is a test error from the /debug/throw route");
    }),
    route("/debug/throw-component", ThrowingComponent),
  ]),
]);
