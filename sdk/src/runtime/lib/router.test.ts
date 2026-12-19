import React from "react";
import { jsx } from "react/jsx-runtime";
import { describe, expect, it, vi } from "vitest";

import type { RequestInfo } from "../requestInfo/types";
import {
  defineRoutes,
  except,
  index,
  layout,
  matchPath,
  prefix,
  render,
  route,
} from "./router";
import type { RwContext } from "./types.js";

describe("matchPath", () => {
  // Test case 1: Static paths
  it("should match static paths", () => {
    expect(matchPath("/about/", "/about/")).toEqual({});
    expect(matchPath("/contact/", "/contact/")).toEqual({});
  });

  it("should not match different static paths", () => {
    expect(matchPath("/about/", "/service/")).toBeNull();
  });

  // Test case 2: Paths with parameters
  it("should match paths with parameters and extract them", () => {
    expect(matchPath("/users/:id/", "/users/123/")).toEqual({ id: "123" });
    expect(
      matchPath("/posts/:category/:slug/", "/posts/tech/my-first-post/"),
    ).toEqual({ category: "tech", slug: "my-first-post" });
  });

  it("should not match if parameter is missing", () => {
    expect(matchPath("/users/:id/", "/users/")).toBeNull();
  });

  // Test case 3: Paths with wildcards
  it("should match paths with wildcards and extract them", () => {
    expect(matchPath("/files/*/", "/files/document.pdf/")).toEqual({
      $0: "document.pdf",
    });
    expect(matchPath("/data/*/content/", "/data/archive/content/")).toEqual({
      $0: "archive",
    });
    expect(matchPath("/assets/*/*/", "/assets/images/pic.png/")).toEqual({
      $0: "images",
      $1: "pic.png",
    });
  });

  it("should match empty wildcard", () => {
    expect(matchPath("/files/*/", "/files//")).toEqual({ $0: "" });
  });

  it("should match wildcard route against root path", () => {
    // Wildcard route should match the root path "/"
    // This tests the regression where route("*") stopped matching "/"
    expect(matchPath("/*", "/")).toEqual({ $0: "" });
  });

  // Test case 4: Paths with both parameters and wildcards
  it("should match paths with both parameters and wildcards", () => {
    expect(
      matchPath("/products/:productId/*/", "/products/abc/details/more/"),
    ).toEqual({ productId: "abc", $0: "details/more" });
  });

  // Test case 5: Paths that don't match
  it("should return null for non-matching paths", () => {
    expect(matchPath("/specific/path/", "/a/different/path/")).toBeNull();
  });

  // Test case 6: Edge cases
  it("should handle trailing slashes correctly", () => {
    // Current implementation in defineRoutes adds a trailing slash if missing,
    // and route() function also enforces it. matchPath itself doesn't normalize.
    expect(matchPath("/path/", "/path")).toBeNull(); // Path to match must end with /
    expect(matchPath("/path/", "/path/")).toEqual({});
  });

  it("should handle paths with multiple parameters and wildcards interspersed", () => {
    expect(
      matchPath(
        "/type/:typeId/item/*/:itemId/*/",
        "/type/a/item/image/b/thumb/",
      ),
    ).toEqual({ typeId: "a", $0: "image", itemId: "b", $1: "thumb" });
  });

  it("should not allow named parameters or wildcards in the same path", () => {
    expect(() =>
      matchPath("/type/:typeId:is:broken", "/type/a-thumb-drive"),
    ).toThrow();

    expect(() => matchPath("/type/**", "/type/a-thumb-drive")).toThrow();
  });
});

describe("defineRoutes - Request Handling Behavior", () => {
  // Helper to create mock dependencies using dependency injection
  const createMockDependencies = () => {
    const mockRequestInfo: RequestInfo = {
      request: new Request("http://localhost:3000/"),
      path: "/",
      params: {},
      ctx: {},
      rw: {
        nonce: "test-nonce",
        Document: () => React.createElement("html"),
        rscPayload: true,
        ssr: true,
        databases: new Map(),
        scriptsToBeLoaded: new Set(),
        entryScripts: new Set(),
        inlineScripts: new Set(),
        pageRouteResolved: undefined,
      } as RwContext,
      cf: {} as any,
      response: { headers: new Headers() },
      isAction: false,
    };

    const mockRenderPage = async (
      requestInfo: RequestInfo,
      Page: React.FC,
      onError: (error: unknown) => void,
    ): Promise<Response> => {
      return new Response(`Rendered: ${Page.name || "Component"}`, {
        headers: { "content-type": "text/html" },
      });
    };

    const mockRscActionHandler = async (request: Request): Promise<unknown> => {
      return { actionResult: "test-action-result" };
    };

    const mockRunWithRequestInfoOverrides = async <Result>(
      overrides: Partial<RequestInfo>,
      fn: () => Promise<Result>,
    ): Promise<Result> => {
      // Merge overrides into the mock request info
      Object.assign(mockRequestInfo, overrides);
      return await fn();
    };

    return {
      mockRequestInfo,
      mockRenderPage,
      mockRscActionHandler,
      mockRunWithRequestInfoOverrides,
      getRequestInfo: () => mockRequestInfo,
      onError: (error: unknown) => {
        throw error;
      },
    };
  };

  describe("Sequential Route Evaluation", () => {
    it("should process routes in the exact order they are defined", async () => {
      const executionOrder: string[] = [];

      const middleware1 = (requestInfo: RequestInfo) => {
        executionOrder.push("middleware1");
      };

      const middleware2 = (requestInfo: RequestInfo) => {
        executionOrder.push("middleware2");
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const router = defineRoutes([
        middleware1,
        middleware2,
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual([
        "middleware1",
        "middleware2",
        "PageComponent",
      ]);
    });
  });

  describe("Middleware Short-Circuiting", () => {
    it("should stop processing when middleware returns a Response", async () => {
      const executionOrder: string[] = [];

      const middleware1 = (requestInfo: RequestInfo) => {
        executionOrder.push("middleware1");
      };

      const middleware2 = (requestInfo: RequestInfo) => {
        executionOrder.push("middleware2");
        return new Response("Middleware2 Response", { status: 200 });
      };

      const middleware3 = (requestInfo: RequestInfo) => {
        executionOrder.push("middleware3");
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const router = defineRoutes([
        middleware1,
        middleware2,
        middleware3,
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["middleware1", "middleware2"]);
      expect(await response.text()).toBe("Middleware2 Response");
      expect(response.status).toBe(200);
    });

    it("should stop processing when middleware returns a JSX element", async () => {
      const executionOrder: string[] = [];

      const middleware1 = (requestInfo: RequestInfo) => {
        executionOrder.push("middleware1");
      };

      const middleware2 = (requestInfo: RequestInfo) => {
        executionOrder.push("middleware2");
        return React.createElement("div", {}, "Middleware JSX");
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const router = defineRoutes([
        middleware1,
        middleware2,
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["middleware1", "middleware2"]);
      expect(await response.text()).toBe("Rendered: Element");
    });
  });

  describe("Prefix Handling", () => {
    it("should only run middleware within the specified prefix", async () => {
      const executionOrder: string[] = [];

      const prefixedMiddleware = () => {
        executionOrder.push("prefixedMiddleware");
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const AdminPageComponent = () => {
        executionOrder.push("AdminPageComponent");
        return React.createElement("div", {}, "Admin Page");
      };

      const router = defineRoutes([
        ...prefix("/admin", [
          prefixedMiddleware,
          route("/", AdminPageComponent),
        ]),
        route("/", PageComponent),
      ]);

      const deps = createMockDependencies();

      // Test 1: Request to a path outside the prefix
      deps.mockRequestInfo.request = new Request("http://localhost:3000/");
      const request1 = new Request("http://localhost:3000/");
      await router.handle({
        request: request1,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["PageComponent"]);

      // Reset execution order
      executionOrder.length = 0;

      // Test 2: Request to a path inside the prefix
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/admin/",
      );
      const request2 = new Request("http://localhost:3000/admin/");
      await router.handle({
        request: request2,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual([
        "prefixedMiddleware",
        "AdminPageComponent",
      ]);
    });

    it("should short-circuit from a prefixed middleware", async () => {
      const executionOrder: string[] = [];

      const prefixedMiddleware = () => {
        executionOrder.push("prefixedMiddleware");
        return new Response("From prefixed middleware");
      };

      const AdminPageComponent = () => {
        executionOrder.push("AdminPageComponent");
        return React.createElement("div", {}, "Admin Page");
      };

      const router = defineRoutes([
        ...prefix("/admin", [
          prefixedMiddleware,
          route("/", AdminPageComponent),
        ]),
      ]);

      const deps = createMockDependencies();

      // Request to a path inside the prefix
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/admin/",
      );
      const request = new Request("http://localhost:3000/admin/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["prefixedMiddleware"]);
      expect(await response.text()).toBe("From prefixed middleware");
    });

    it("should pass prefix parameters to route handlers", async () => {
      let capturedParams: any = null;

      const TaskDetailPage = (requestInfo: RequestInfo) => {
        capturedParams = requestInfo.params;
        return React.createElement("div", {}, "Task Detail");
      };

      const router = defineRoutes([
        ...prefix("/tasks/:containerId", [route("/", TaskDetailPage)]),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/tasks/123/",
      );
      const request = new Request("http://localhost:3000/tasks/123/");

      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(capturedParams).toEqual({ containerId: "123" });
    });

    it("should pass prefix parameters to middlewares within a parameterized prefix", async () => {
      const executionOrder: string[] = [];
      let capturedParams: any = null;

      const prefixedMiddleware = (requestInfo: RequestInfo) => {
        executionOrder.push("prefixedMiddleware");
        capturedParams = requestInfo.params;
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const router = defineRoutes([
        ...prefix("/tasks/:containerId", [
          prefixedMiddleware,
          route("/", PageComponent),
        ]),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/tasks/123/",
      );
      const request = new Request("http://localhost:3000/tasks/123/");

      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["prefixedMiddleware", "PageComponent"]);
      // The wildcard captures the trailing slash as an empty string
      expect(capturedParams).toEqual({ containerId: "123", $0: "" });
    });

    it("should pass prefix parameters to route handlers (array)", async () => {
      let capturedParamsInMiddleware: any = null;
      let capturedParamsInComponent: any = null;

      const middleware = (requestInfo: RequestInfo) => {
        capturedParamsInMiddleware = requestInfo.params;
      };

      const Component = (requestInfo: RequestInfo) => {
        capturedParamsInComponent = requestInfo.params;
        return React.createElement("div", {}, "Component");
      };

      const router = defineRoutes([
        ...prefix("/tasks/:containerId", [route("/", [middleware, Component])]),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/tasks/123/",
      );
      const request = new Request("http://localhost:3000/tasks/123/");

      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(capturedParamsInMiddleware).toEqual({ containerId: "123" });
      expect(capturedParamsInComponent).toEqual({ containerId: "123" });
    });

    it("should match even if prefix has a trailing slash", async () => {
      let capturedParams: any = null;

      const TaskDetailPage = (requestInfo: RequestInfo) => {
        capturedParams = requestInfo.params;
        return React.createElement("div", {}, "Task Detail");
      };

      const router = defineRoutes([
        ...prefix("/tasks/:containerId/", [route("/", TaskDetailPage)]),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/tasks/123/",
      );
      const request = new Request("http://localhost:3000/tasks/123/");

      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(capturedParams).toEqual({ containerId: "123" });
    });
  });

  describe("RSC Action Handling", () => {
    it("classifies a native form after global and route middleware", async () => {
      const executionOrder: string[] = [];

      const middleware = ({ isAction }: RequestInfo) => {
        expect(isAction).toBe(false);
        executionOrder.push("middleware");
      };

      const PageComponent = () => {
        return jsx("div", { children: "Page" });
      };

      const routeMiddleware = ({ isAction }: RequestInfo) => {
        expect(isAction).toBe(false);
        executionOrder.push("route middleware");
      };
      const router = defineRoutes([
        middleware,
        route("/test/", [routeMiddleware, PageComponent]),
      ]);
      const deps = createMockDependencies();
      const body = new URLSearchParams({
        "$ACTION_ID_test": "",
        message: "hello",
      });
      const request = new Request("http://localhost:3000/test/", {
        method: "POST",
        body,
      });
      deps.mockRequestInfo.request = request;

      await router.handle({
        request,
        async renderPage(requestInfo) {
          expect(requestInfo.isAction).toBe(true);
          executionOrder.push("renderPage");
          return new Response();
        },
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        async rscActionHandler(actionRequest, nativeFormAction) {
          expect(actionRequest).toBe(request);
          expect(nativeFormAction?.formData.get("message")).toBe("hello");
          expect(deps.getRequestInfo().isAction).toBe(true);
          executionOrder.push("rscActionHandler");
          return "saved";
        },
      });

      expect(executionOrder).toEqual([
        "middleware",
        "route middleware",
        "rscActionHandler",
        "renderPage",
      ]);
      expect(deps.mockRequestInfo.rw.actionResult).toBe("saved");
    });

    it.each([
      "global rejection",
      "route rejection",
      "plain POST handler",
      "unmatched route",
    ] as const)(
      "skips the native form body for %s",
      async (scenario) => {
        const page = () => jsx("div", { children: "Page" });
        const reject = () => new Response(null, { status: 401 });
        const handleUpload = async ({ request }: RequestInfo) =>
          new Response(request.body);
        const router = defineRoutes([
          ...(scenario === "global rejection" ? [reject] : []),
          route(
            "/test/",
            scenario === "route rejection" ? [reject, page] : page,
          ),
          route("/upload/", { get: page, post: handleUpload }),
        ]);
        const deps = createMockDependencies();
        const paths = {
          "global rejection": "/test/",
          "route rejection": "/test/",
          "plain POST handler": "/upload/",
          "unmatched route": "/missing/",
        };
        const path = paths[scenario];
        const body = new URLSearchParams({
          "$ACTION_ID_test": "",
          message: "hello",
        });
        const request = new Request(`http://localhost:3000${path}`, {
          method: "POST",
          body,
        });
        const clone = vi.spyOn(request, "clone");
        const rscActionHandler = vi.fn();
        deps.mockRequestInfo.request = request;

        const response = await router.handle({
          request,
          renderPage: deps.mockRenderPage,
          getRequestInfo: deps.getRequestInfo,
          onError: deps.onError,
          runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
          rscActionHandler,
        });

        expect(clone).not.toHaveBeenCalled();
        expect(rscActionHandler).not.toHaveBeenCalled();
        if (scenario === "plain POST handler") {
          expect(await response.text()).toBe(body.toString());
        } else {
          expect(response.status).toBe(scenario === "unmatched route" ? 404 : 401);
          expect(request.bodyUsed).toBe(false);
        }
      },
    );

    it("should handle RSC actions after global middleware but before page rendering", async () => {
      const executionOrder: string[] = [];

      const middleware1 = (requestInfo: RequestInfo) => {
        executionOrder.push("middleware1");
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const router = defineRoutes([
        middleware1,
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/?__rsc_action_id=test",
      );
      deps.mockRscActionHandler = async (request: Request) => {
        executionOrder.push("rscActionHandler");
        return { actionResult: "test-result" };
      };

      const request = new Request(
        "http://localhost:3000/test/?__rsc_action_id=test",
      );
      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual([
        "middleware1",
        "rscActionHandler",
        "PageComponent",
      ]);
      expect(deps.mockRequestInfo.rw.actionResult).toEqual({
        actionResult: "test-result",
      });
    });

    it("should not handle RSC actions multiple times for multiple routes", async () => {
      const executionOrder: string[] = [];

      const PageComponent1 = () => {
        executionOrder.push("PageComponent1");
        return React.createElement("div", {}, "Page1");
      };

      const PageComponent2 = () => {
        executionOrder.push("PageComponent2");
        return React.createElement("div", {}, "Page2");
      };

      const router = defineRoutes([
        route("/other/", PageComponent1),
        route("/test/", PageComponent2),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/?__rsc_action_id=test",
      );
      deps.mockRscActionHandler = async (request: Request) => {
        executionOrder.push("rscActionHandler");
        return { actionResult: "test-result" };
      };

      const request = new Request(
        "http://localhost:3000/test/?__rsc_action_id=test",
      );
      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["rscActionHandler", "PageComponent2"]);
      // Should only call action handler once, even though there are multiple routes
    });

    // Regression test for issue #1110:
    // When a route definition appears before global middleware in the flattened
    // route list (e.g. an API route defined before a session-setup middleware),
    // the RSC action handler was incorrectly fired at the first route definition
    // encountered – before those later middlewares had run. Interruptors
    // (registered via serverAction/serverQuery) execute inside rscActionHandler,
    // so they would see an incomplete request context (e.g. ctx.user not yet set).
    it("should run all global middleware before rscActionHandler even when a route definition appears first", async () => {
      const executionOrder: string[] = [];

      // A route definition that appears BEFORE global middleware
      const apiRoute = route(
        "/api/data/",
        async () => new Response(JSON.stringify({ data: "ok" })),
      );

      // Global middleware that sets up context (e.g. session / auth)
      const globalMiddleware = async (requestInfo: RequestInfo) => {
        executionOrder.push("globalMiddleware");
        (requestInfo.ctx as any).user = { id: 1 };
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const router = defineRoutes([
        apiRoute,
        globalMiddleware, // global middleware defined AFTER a route definition
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/?__rsc_action_id=test",
      );
      deps.mockRscActionHandler = async (request: Request) => {
        executionOrder.push("rscActionHandler");
        return { actionResult: "test-result" };
      };

      const request = new Request(
        "http://localhost:3000/test/?__rsc_action_id=test",
      );
      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      // globalMiddleware must complete before rscActionHandler runs so that
      // interruptors inside the action have access to ctx.user.
      expect(executionOrder).toEqual([
        "globalMiddleware",
        "rscActionHandler",
        "PageComponent",
      ]);
    });

    it("should handle RSC actions after route-specific middleware", async () => {
      const executionOrder: string[] = [];

      const globalMiddleware = async (requestInfo: RequestInfo) => {
        executionOrder.push("globalMiddleware");
        (requestInfo.ctx as any).user = { id: 1 };
      };

      const requireAdmin = async (requestInfo: RequestInfo) => {
        executionOrder.push("requireAdmin");
        if (!(requestInfo.ctx as any).user?.isAdmin) {
          return new Response("Forbidden", { status: 403 });
        }
      };

      const AdminPage = () => {
        executionOrder.push("AdminPage");
        return React.createElement("div", {}, "Admin");
      };

      const router = defineRoutes([
        globalMiddleware,
        route("/admin/", [requireAdmin, AdminPage]),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/admin/?__rsc_action_id=test",
      );
      deps.mockRscActionHandler = async (request: Request) => {
        executionOrder.push("rscActionHandler");
        return { actionResult: "test-result" };
      };

      const request = new Request(
        "http://localhost:3000/admin/?__rsc_action_id=test",
      );
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      // requireAdmin should short-circuit before the action runs
      expect(executionOrder).toEqual([
        "globalMiddleware",
        "requireAdmin",
      ]);
      expect(response.status).toBe(403);
    });
  });

  describe("Page Route Matching and Rendering", () => {
    it("should match the first route that matches the path", async () => {
      const executionOrder: string[] = [];

      const PageComponent1 = () => {
        executionOrder.push("PageComponent1");
        return React.createElement("div", {}, "Page1");
      };

      const PageComponent2 = () => {
        executionOrder.push("PageComponent2");
        return React.createElement("div", {}, "Page2");
      };

      const router = defineRoutes([
        route("/test/", PageComponent1),
        route("/test/", PageComponent2), // This should never be reached
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["PageComponent1"]);
    });

    it("should continue to next route if path does not match", async () => {
      const executionOrder: string[] = [];

      const PageComponent1 = () => {
        executionOrder.push("PageComponent1");
        return React.createElement("div", {}, "Page1");
      };

      const PageComponent2 = () => {
        executionOrder.push("PageComponent2");
        return React.createElement("div", {}, "Page2");
      };

      const router = defineRoutes([
        route("/other/", PageComponent1),
        route("/test/", PageComponent2),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["PageComponent2"]);
    });

    it("should return 404 when no routes match", async () => {
      const PageComponent = () => React.createElement("div", {}, "Page");

      const router = defineRoutes([route("/other/", PageComponent)]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(404);
      expect(await response.text()).toBe("Not Found");
    });

    it("should match wildcard route against root path", async () => {
      // Regression test: wildcard route should match the root path "/"
      const executionOrder: string[] = [];

      const WildcardPage = () => {
        executionOrder.push("WildcardPage");
        return React.createElement("div", {}, "Wildcard Page");
      };

      const router = defineRoutes([route("*", WildcardPage)]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/");
      deps.mockRequestInfo.path = "/";

      const request = new Request("http://localhost:3000/");
      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["WildcardPage"]);
    });
  });

  describe("Multiple Render Blocks with SSR Configuration", () => {
    it("should short-circuit on first matching render block and not apply later configurations", async () => {
      const executionOrder: string[] = [];
      const ssrSettings: boolean[] = [];

      const Document1 = () => React.createElement("html", {}, "Doc1");
      const Document2 = () => React.createElement("html", {}, "Doc2");

      const PageComponent1 = (requestInfo: RequestInfo) => {
        executionOrder.push("PageComponent1");
        ssrSettings.push(requestInfo.rw.ssr);
        return React.createElement("div", {}, "Page1");
      };

      const PageComponent2 = (requestInfo: RequestInfo) => {
        executionOrder.push("PageComponent2");
        ssrSettings.push(requestInfo.rw.ssr);
        return React.createElement("div", {}, "Page2");
      };

      const router = defineRoutes([
        ...render(Document1, [route("/test/", PageComponent1)], { ssr: true }),
        ...render(Document2, [route("/other/", PageComponent2)], {
          ssr: false,
        }),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["PageComponent1"]);
      expect(ssrSettings).toEqual([true]);
      // The second render block's ssr: false should not have been applied
      expect(deps.mockRequestInfo.rw.Document).toBe(Document1);
    });
  });

  describe("Route-Specific Middleware", () => {
    it("should execute route-specific middleware before the component", async () => {
      const executionOrder: string[] = [];

      const globalMiddleware = (requestInfo: RequestInfo) => {
        executionOrder.push("globalMiddleware");
      };

      const routeMiddleware = (requestInfo: RequestInfo) => {
        executionOrder.push("routeMiddleware");
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const router = defineRoutes([
        globalMiddleware,
        route("/test/", [routeMiddleware, PageComponent]),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual([
        "globalMiddleware",
        "routeMiddleware",
        "PageComponent",
      ]);
    });

    it("should short-circuit if route-specific middleware returns a Response", async () => {
      const executionOrder: string[] = [];

      const routeMiddleware = (requestInfo: RequestInfo) => {
        executionOrder.push("routeMiddleware");
        return new Response("Route Middleware Response");
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const router = defineRoutes([
        route("/test/", [routeMiddleware, PageComponent]),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["routeMiddleware"]);
      expect(await response.text()).toBe("Route Middleware Response");
    });
  });

  describe("Layout Handling", () => {
    it("should wrap components with layouts", async () => {
      const executionOrder: string[] = [];

      const TestLayout = ({ children }: { children?: React.ReactNode }) => {
        executionOrder.push("TestLayout");
        return React.createElement("div", { className: "layout" }, children);
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page Content");
      };

      const router = defineRoutes([
        ...layout(TestLayout, [route("/test/", PageComponent)]),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      // Mock renderPage to track layout wrapping
      deps.mockRenderPage = async (requestInfo, WrappedComponent, onError) => {
        // The component should be wrapped with layouts
        const element = React.createElement(WrappedComponent);
        return new Response(`Rendered with layouts`);
      };

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(await response.text()).toBe("Rendered with layouts");
    });

    it("should accept child routes whose params are a superset of the layout's params", async () => {
      let capturedLayoutProps: any = null;
      let capturedRouteParams: any = null;

      // Layout only needs { orgId }
      const AppLayout = (props: {
        children?: React.ReactNode;
        requestInfo?: RequestInfo<{ orgId: string }>;
      }) => {
        capturedLayoutProps = props;
        return React.createElement("div", { className: "app-layout" }, props.children);
      };

      const OrgIndex = () => {
        return React.createElement("div", {}, "Org Index");
      };

      // Schedule needs { orgId, date } — a superset
      const Schedule = (requestInfo: RequestInfo<{ orgId: string; date: string }>) => {
        capturedRouteParams = requestInfo.params;
        return React.createElement(
          "div",
          {},
          `${requestInfo.params.orgId} / ${requestInfo.params.date}`,
        );
      };

      const routes = prefix("/:orgId", [
        layout(AppLayout, [
          index(OrgIndex),
          prefix("/schedule", [
            route("/:date", Schedule),
          ]),
        ]),
      ]);

      const router = defineRoutes([...routes]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/acme/schedule/2025-01-15/",
      );

      const request = new Request(
        "http://localhost:3000/acme/schedule/2025-01-15/",
      );
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(200);
      expect(deps.mockRequestInfo.params).toEqual({
        orgId: "acme",
        date: "2025-01-15",
      });
    });
  });

  describe("Parameter Extraction", () => {
    it("should extract path parameters and make them available in request info", async () => {
      let extractedParams: any = null;

      const PageComponent = (requestInfo: RequestInfo) => {
        extractedParams = requestInfo.params;
        return React.createElement("div", {}, `User: ${requestInfo.params.id}`);
      };

      const router = defineRoutes([route("/users/:id/", PageComponent)]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/users/123/",
      );

      const request = new Request("http://localhost:3000/users/123/");
      await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(extractedParams).toEqual({ id: "123" });
    });
  });

  describe("HTTP Method Routing", () => {
    it("should route GET request to get handler", async () => {
      const router = defineRoutes([
        route("/test/", {
          get: () => new Response("GET Response"),
          post: () => new Response("POST Response"),
        }),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/",
        {
          method: "GET",
        },
      );

      const request = new Request("http://localhost:3000/test/", {
        method: "GET",
      });

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(await response.text()).toBe("GET Response");
    });

    it("should route POST request to post handler", async () => {
      const router = defineRoutes([
        route("/test/", {
          get: () => new Response("GET Response"),
          post: () => new Response("POST Response"),
        }),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/",
        {
          method: "POST",
        },
      );

      const request = new Request("http://localhost:3000/test/", {
        method: "POST",
      });

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(await response.text()).toBe("POST Response");
    });

    it("should return 405 for unsupported method with Allow header", async () => {
      const router = defineRoutes([
        route("/test/", {
          get: () => new Response("GET Response"),
          post: () => new Response("POST Response"),
        }),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/",
        {
          method: "DELETE",
        },
      );

      const request = new Request("http://localhost:3000/test/", {
        method: "DELETE",
      });

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(405);
      expect(await response.text()).toBe("Method Not Allowed");
      expect(response.headers.get("Allow")).toBe("GET, OPTIONS, POST");
    });

    it("should handle OPTIONS request with Allow header", async () => {
      const router = defineRoutes([
        route("/test/", {
          get: () => new Response("GET Response"),
          post: () => new Response("POST Response"),
        }),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/",
        {
          method: "OPTIONS",
        },
      );

      const request = new Request("http://localhost:3000/test/", {
        method: "OPTIONS",
      });

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(204);
      expect(response.headers.get("Allow")).toBe("GET, OPTIONS, POST");
    });

    it("should support custom methods (case-insensitive)", async () => {
      const router = defineRoutes([
        route("/test/", {
          custom: {
            report: () => new Response("REPORT Response"),
          },
        }),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/",
        {
          method: "REPORT",
        },
      );

      const request = new Request("http://localhost:3000/test/", {
        method: "REPORT",
      });

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(await response.text()).toBe("REPORT Response");
    });

    it("should normalize custom method keys to lowercase", async () => {
      const router = defineRoutes([
        route("/test/", {
          custom: {
            REPORT: () => new Response("REPORT Response"),
          },
        }),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/",
        {
          method: "report",
        },
      );

      const request = new Request("http://localhost:3000/test/", {
        method: "report",
      });

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(await response.text()).toBe("REPORT Response");
    });

    it("should disable 405 when config.disable405 is true", async () => {
      const router = defineRoutes([
        route("/test/", {
          get: () => new Response("GET Response"),
          config: {
            disable405: true,
          },
        }),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/",
        {
          method: "POST",
        },
      );

      const request = new Request("http://localhost:3000/test/", {
        method: "POST",
      });

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(404);
      expect(await response.text()).toBe("Not Found");
    });

    it("should disable OPTIONS when config.disableOptions is true", async () => {
      const router = defineRoutes([
        route("/test/", {
          get: () => new Response("GET Response"),
          post: () => new Response("POST Response"),
          config: {
            disableOptions: true,
          },
        }),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/",
        {
          method: "OPTIONS",
        },
      );

      const request = new Request("http://localhost:3000/test/", {
        method: "OPTIONS",
      });

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(405);
      expect(await response.text()).toBe("Method Not Allowed");
      expect(response.headers.get("Allow")).toBe("GET, POST");
    });

    it("should support middleware arrays in method handlers", async () => {
      const executionOrder: string[] = [];

      const authMiddleware = () => {
        executionOrder.push("authMiddleware");
      };

      const getHandler = () => {
        executionOrder.push("getHandler");
        return new Response("GET Response");
      };

      const router = defineRoutes([
        route("/test/", {
          get: [authMiddleware, getHandler],
        }),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/",
        {
          method: "GET",
        },
      );

      const request = new Request("http://localhost:3000/test/", {
        method: "GET",
      });

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["authMiddleware", "getHandler"]);
      expect(await response.text()).toBe("GET Response");
    });
  });

  describe("Cross-realm Response.json() handling", () => {
    // In Cloudflare's vite dev mode, Response.json() constructs from a
    // different realm's prototype, so `instanceof Response` fails.
    // handleMiddlewareResult must recognize these as valid Responses.
    //
    // We simulate this by calling Response.json() and then stripping the
    // prototype, which is exactly what a cross-realm boundary does: the
    // object is a real Response but its [[Prototype]] comes from a different
    // global, so `instanceof` against the local `Response` returns false.

    function crossRealmResponseJson(data: unknown, init?: ResponseInit) {
      // In workerd/vite dev mode, Response.json() constructs from a different
      // realm's Response. The resulting object has constructor.name === "Response"
      // but fails instanceof against the local Response global.
      //
      // We can't just swap the prototype in Node because V8's brand checks on
      // Response internal slots would throw. Instead, wrap a real Response.json()
      // result in a Proxy that fakes a foreign prototype chain — matching exactly
      // what workerd produces: instanceof false, constructor.name "Response",
      // all properties/methods functional.
      const real = Response.json(data, init);
      const foreignProto = { constructor: { name: "Response" } };
      const proxy = new Proxy(real, {
        get(target, prop, _receiver) {
          if (prop === "constructor") return foreignProto.constructor;
          const val = Reflect.get(target, prop, target);
          if (typeof val === "function") return val.bind(target);
          return val;
        },
        getPrototypeOf() {
          return foreignProto;
        },
      });
      // Sanity: must match the real workerd behavior
      if (proxy instanceof Response) {
        throw new Error("Test setup broken: cross-realm response should not pass instanceof");
      }
      // TS narrows proxy to `never` after the instanceof check above (it
      // assumes non-Response means no constructor), but the whole point is
      // that this object IS a Response from a foreign realm.
      if ((proxy as any).constructor?.name !== "Response") {
        throw new Error("Test setup broken: constructor.name should be 'Response'");
      }
      return proxy;
    }

    it("should return cross-realm Response.json() from a POST route handler", async () => {
      const router = defineRoutes([
        route("/api/users/", {
          post: () => crossRealmResponseJson({ created: true }, { status: 201 }),
        }),
      ]);

      const deps = createMockDependencies();
      const request = new Request("http://localhost:3000/api/users/", {
        method: "POST",
      });
      deps.mockRequestInfo.request = request;

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ created: true });
    });

    it("should short-circuit global middleware returning cross-realm Response.json()", async () => {
      const executionOrder: string[] = [];

      const authMiddleware = () => {
        executionOrder.push("authMiddleware");
        return crossRealmResponseJson({ error: "forbidden" }, { status: 403 });
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const router = defineRoutes([
        authMiddleware,
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      const request = new Request("http://localhost:3000/test/");
      deps.mockRequestInfo.request = request;

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["authMiddleware"]);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "forbidden" });
    });

    it("should short-circuit route-specific middleware returning cross-realm Response.json()", async () => {
      const executionOrder: string[] = [];

      const checkRole = () => {
        executionOrder.push("checkRole");
        return crossRealmResponseJson({ error: "unauthorized" }, { status: 401 });
      };

      const PageComponent = () => {
        executionOrder.push("PageComponent");
        return React.createElement("div", {}, "Page");
      };

      const router = defineRoutes([
        route("/admin/", [checkRole, PageComponent]),
      ]);

      const deps = createMockDependencies();
      const request = new Request("http://localhost:3000/admin/");
      deps.mockRequestInfo.request = request;

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(executionOrder).toEqual(["checkRole"]);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "unauthorized" });
    });

    it("should handle cross-realm Response.json() from an except handler", async () => {
      const errorHandler = except(() => {
        return crossRealmResponseJson({ error: "internal" }, { status: 500 });
      });

      const PageComponent = () => {
        throw new Error("boom");
      };

      const router = defineRoutes([
        errorHandler,
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      const request = new Request("http://localhost:3000/test/");
      deps.mockRequestInfo.request = request;

      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "internal" });
    });
  });

  describe("Edge Cases", () => {
    it("should handle middleware-only apps with RSC actions", async () => {
      const executionOrder: string[] = [];

      const middleware1 = (requestInfo: RequestInfo) => {
        executionOrder.push("middleware1");
      };

      const middleware2 = (requestInfo: RequestInfo) => {
        executionOrder.push("middleware2");
        return new Response("Middleware Response");
      };

      // No route definitions, only middleware
      const router = defineRoutes([middleware1, middleware2]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/?__rsc_action_id=test",
      );
      deps.mockRscActionHandler = async (request: Request) => {
        executionOrder.push("rscActionHandler");
        return { actionResult: "test-result" };
      };

      const request = new Request(
        "http://localhost:3000/test/?__rsc_action_id=test",
      );
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      // Action should still be handled even with no route definitions
      expect(executionOrder).toEqual(["middleware1", "middleware2"]);
      expect(await response.text()).toBe("Middleware Response");
    });

    it("should handle trailing slash normalization", async () => {
      const PageComponent = () => React.createElement("div", {}, "Page");

      const router = defineRoutes([route("/test/", PageComponent)]);

      const deps = createMockDependencies();

      // Request without trailing slash should be normalized
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test");
      const request = new Request("http://localhost:3000/test");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).not.toBe(404);
      expect(await response.text()).toBe("Rendered: Element");
    });
  });

  describe("except - Error Handling", () => {
    it("skips except when a page returns a redirect", async () => {
      const request = new Request("http://localhost:3000/welcome?legacy=1");
      const redirect = Response.redirect(new URL("/", request.url));
      const onExcept = vi.fn(() => new Response(null, { status: 500 }));
      const router = defineRoutes([
        except(onExcept),
        route("/welcome", ({ request }) => {
          if (new URL(request.url).searchParams.has("legacy")) {
            return redirect;
          }
          return jsx("h1", { children: "Welcome" });
        }),
      ]);
      const {
        mockRequestInfo,
        getRequestInfo,
        onError,
        mockRunWithRequestInfoOverrides,
        mockRscActionHandler,
      } = createMockDependencies();
      mockRequestInfo.request = request;

      const response = await router.handle({
        request,
        renderPage: async (requestInfo, Page) => {
          void requestInfo.rw.pageRouteResolved?.promise.catch(() => {});
          try {
            await Page(requestInfo);
          } catch (error) {
            requestInfo.rw.renderError = error;
          }
          return new Response(null, { status: 500 });
        },
        getRequestInfo,
        onError,
        runWithRequestInfoOverrides: mockRunWithRequestInfoOverrides,
        rscActionHandler: mockRscActionHandler,
      });

      expect(onExcept).not.toHaveBeenCalled();
      expect(response).toBe(redirect);
      await expect(mockRequestInfo.rw.pageRouteResolved?.promise).rejects.toBe(
        redirect,
      );
    });

    it("should catch errors from global middleware", async () => {
      const errorMessage = "Middleware error";
      const middleware = () => {
        throw new Error(errorMessage);
      };

      const errorHandler = except((error) => {
        return new Response(
          `Caught: ${error instanceof Error ? error.message : String(error)}`,
          {
            status: 500,
          },
        );
      });

      const router = defineRoutes([
        middleware,
        errorHandler,
        route("/test/", () => React.createElement("div")),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(500);
      expect(await response.text()).toBe(`Caught: ${errorMessage}`);
    });

    it("should catch errors from route handlers (components)", async () => {
      const errorMessage = "Component error";
      const PageComponent = () => {
        throw new Error(errorMessage);
      };

      const errorHandler = except((error) => {
        return new Response(
          `Caught: ${error instanceof Error ? error.message : String(error)}`,
          {
            status: 500,
          },
        );
      });

      const router = defineRoutes([
        errorHandler,
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(500);
      expect(await response.text()).toBe(`Caught: ${errorMessage}`);
    });

    it("should catch errors from route handlers (functions)", async () => {
      const errorMessage = "Handler error";
      const routeHandler = () => {
        throw new Error(errorMessage);
      };

      const errorHandler = except((error) => {
        return new Response(
          `Caught: ${error instanceof Error ? error.message : String(error)}`,
          {
            status: 500,
          },
        );
      });

      const router = defineRoutes([
        errorHandler,
        route("/test/", routeHandler),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(500);
      expect(await response.text()).toBe(`Caught: ${errorMessage}`);
    });

    it("should catch errors from RSC actions", async () => {
      const errorMessage = "RSC action error";
      const errorHandler = except((error) => {
        return new Response(
          `Caught: ${error instanceof Error ? error.message : String(error)}`,
          {
            status: 500,
          },
        );
      });

      const router = defineRoutes([
        errorHandler,
        route("/test/", () => React.createElement("div")),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/test/?__rsc_action_id=test",
      );
      deps.mockRscActionHandler = async () => {
        throw new Error(errorMessage);
      };

      const request = new Request(
        "http://localhost:3000/test/?__rsc_action_id=test",
      );
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(500);
      expect(await response.text()).toBe(`Caught: ${errorMessage}`);
    });

    it("should use the most recent except handler before the error", async () => {
      const errorMessage = "Route error";
      const firstHandler = except((error) => {
        return new Response("First handler", { status: 500 });
      });

      const secondHandler = except((error) => {
        return new Response("Second handler", { status: 500 });
      });

      const PageComponent = () => {
        throw new Error(errorMessage);
      };

      const router = defineRoutes([
        firstHandler,
        secondHandler,
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      // Should use the second handler (most recent before the route)
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("Second handler");
    });

    it("should try next except handler if current one throws", async () => {
      const errorMessage = "Route error";
      const firstHandler = except(() => {
        throw new Error("First handler error");
      });

      const secondHandler = except((error) => {
        return new Response(
          `Caught by second: ${error instanceof Error ? error.message : String(error)}`,
          {
            status: 500,
          },
        );
      });

      const PageComponent = () => {
        throw new Error(errorMessage);
      };

      const router = defineRoutes([
        secondHandler, // Outer handler
        firstHandler, // Inner handler (closer to route)
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      // Should catch the error from the first handler with the second handler
      expect(response.status).toBe(500);
      expect(await response.text()).toBe(
        "Caught by second: First handler error",
      );
    });

    it("should return JSX element from except handler", async () => {
      const errorMessage = "Route error";
      function ErrorComponent() {
        return React.createElement("div", {}, "Error Page");
      }

      const errorHandler = except(() => {
        return React.createElement(ErrorComponent);
      });

      const PageComponent = () => {
        throw new Error(errorMessage);
      };

      const router = defineRoutes([
        errorHandler,
        route("/test/", PageComponent),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request("http://localhost:3000/test/");

      const request = new Request("http://localhost:3000/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(await response.text()).toBe("Rendered: ErrorComponent");
    });

    it("should work with prefix and layout", async () => {
      const errorMessage = "Route error";
      const errorHandler = except((error) => {
        return new Response(
          `Caught: ${error instanceof Error ? error.message : String(error)}`,
          {
            status: 500,
          },
        );
      });

      const PageComponent = () => {
        throw new Error(errorMessage);
      };

      const Layout = ({ children }: { children?: React.ReactNode }) => {
        return React.createElement("div", {}, children);
      };

      const router = defineRoutes([
        errorHandler,
        layout(Layout, [prefix("/api", [route("/test/", PageComponent)])]),
      ]);

      const deps = createMockDependencies();
      deps.mockRequestInfo.request = new Request(
        "http://localhost:3000/api/test/",
      );

      const request = new Request("http://localhost:3000/api/test/");
      const response = await router.handle({
        request,
        renderPage: deps.mockRenderPage,
        getRequestInfo: deps.getRequestInfo,
        onError: deps.onError,
        runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
        rscActionHandler: deps.mockRscActionHandler,
      });

      expect(response.status).toBe(500);
      expect(await response.text()).toBe(`Caught: ${errorMessage}`);
    });

    describe("prefix scoping", () => {
      const makePrefixApp = () => {
        const globalHandler = except(
          () =>
            new Response("[GLOBAL]", {
              status: 500,
            }),
        );
        const adminHandler = except(
          () =>
            new Response("[ADMIN]", {
              status: 500,
            }),
        );
        const router = defineRoutes([
          globalHandler,
          ...prefix("/admin", [
            adminHandler,
            route("/dashboard/", () => {
              throw new Error("admin dashboard error");
            }),
          ]),
          route("/", () => {
            throw new Error("home route error");
          }),
        ]);
        return router;
      };

      const handle = async (router: ReturnType<typeof defineRoutes>, path: string) => {
        const deps = createMockDependencies();
        deps.mockRequestInfo.request = new Request(`http://localhost:3000${path}`);
        return router.handle({
          request: new Request(`http://localhost:3000${path}`),
          renderPage: deps.mockRenderPage,
          getRequestInfo: deps.getRequestInfo,
          onError: deps.onError,
          runWithRequestInfoOverrides: deps.mockRunWithRequestInfoOverrides,
          rscActionHandler: deps.mockRscActionHandler,
        });
      };

      it("an except inside prefix should NOT catch errors from routes outside the prefix", async () => {
        const router = makePrefixApp();
        const response = await handle(router, "/");
        expect(await response.text()).toBe("[GLOBAL]");
      });

      it("an except inside prefix should catch errors from routes inside the prefix", async () => {
        const router = makePrefixApp();
        const response = await handle(router, "/admin/dashboard/");
        expect(await response.text()).toBe("[ADMIN]");
      });

      it("an except inside prefix that returns void should bubble to the global handler", async () => {
        const router = defineRoutes([
          except(() => new Response("[GLOBAL]", { status: 500 })),
          ...prefix("/admin", [
            except(() => undefined),
            route("/dashboard/", () => {
              throw new Error("boom");
            }),
          ]),
        ]);
        const response = await handle(router, "/admin/dashboard/");
        expect(await response.text()).toBe("[GLOBAL]");
      });

      it("nested prefixes compose the scope path", async () => {
        const router = defineRoutes([
          except(() => new Response("[GLOBAL]", { status: 500 })),
          ...prefix("/a", [
            ...prefix("/b", [
              except(() => new Response("[A/B]", { status: 500 })),
              route("/c/", () => {
                throw new Error("a/b/c error");
              }),
            ]),
          ]),
          route("/d/", () => {
            throw new Error("d error");
          }),
        ]);

        const inside = await handle(router, "/a/b/c/");
        expect(await inside.text()).toBe("[A/B]");

        const outside = await handle(router, "/d/");
        expect(await outside.text()).toBe("[GLOBAL]");
      });

      it("parameterized prefixes scope the except handler", async () => {
        const router = defineRoutes([
          except(() => new Response("[GLOBAL]", { status: 500 })),
          ...prefix("/users/:id", [
            except(() => new Response("[USER]", { status: 500 })),
            route("/profile/", () => {
              throw new Error("profile error");
            }),
          ]),
          route("/about/", () => {
            throw new Error("about error");
          }),
        ]);

        const inside = await handle(router, "/users/42/profile/");
        expect(await inside.text()).toBe("[USER]");

        const outside = await handle(router, "/about/");
        expect(await outside.text()).toBe("[GLOBAL]");
      });
    });
  });
});
