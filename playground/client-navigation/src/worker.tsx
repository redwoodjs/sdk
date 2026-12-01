import { render, route } from "rwsdk/router";
import { defineApp } from "rwsdk/worker";

import { Document } from "@/app/Document";
import { About } from "@/app/pages/About";
import { Home } from "@/app/pages/Home";
import { List } from "@/app/pages/List";
import { SuspensePageOne } from "@/app/pages/SuspensePageOne";
import { SuspensePageTwo } from "@/app/pages/SuspensePageTwo";

export type AppContext = {};

export default defineApp([
  // setCommonHeaders(),
  ({ ctx }) => {
    // setup ctx here
    ctx;
  },
  render(Document, [
    route("/", Home),
    route("/about", About),
    route("/list", List),
    route("/orders", ({ request }) => {
      const nextUrl = new URL(request.url);
      const page = Number(nextUrl.searchParams.get("page") ?? "1");
      nextUrl.searchParams.set("page", String(page + 1));

      return (
        <main>
          <h1>Orders</h1>
          <p id="orders-page">Page {page}</p>
          <a id="next-orders-page" href={nextUrl.pathname + nextUrl.search}>
            Next page
          </a>
        </main>
      );
    }),
    route("/suspense-one", SuspensePageOne),
    route("/suspense-two", SuspensePageTwo),
  ]),
]);
