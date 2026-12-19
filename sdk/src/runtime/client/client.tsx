// note(justinvdm, 14 Aug 2025): Rendering related imports and logic go here.
// See client.tsx for the actual client entrypoint.

// context(justinvdm, 14 Aug 2025): `react-server-dom-webpack` uses this global
// to load modules, so we need to define it here before importing
// "react-server-dom-webpack."
// prettier-ignore
import "./setWebpackRequire";

import React from "react";

import { hydrateRoot, type ReactFormState } from "react-dom/client";
import {
  createFromFetch,
  createFromReadableStream,
  encodeReply,
} from "react-server-dom-webpack/client.browser";
import { rscStream } from "rsc-html-stream/client";

export { default as React } from "react";
export type { Dispatch, MutableRefObject, SetStateAction } from "react";
export { ClientOnly } from "./ClientOnly.js";
export { initClientNavigation, navigate } from "./navigation.js";
export {
  NavigationPending,
  useNavigationPending,
} from "./navigationPending.js";
export type {
  NavigationPendingOptions,
  NavigationPendingProps,
  NavigationPendingWatch,
  NavigationPendingWhenArgs,
  NavigationSearchParamsWatch,
} from "./navigationPending.js";
export type {
  NavigationErrorArgs,
  NavigationErrorHandler,
  NavigationSnapshot,
  NavigationTimeoutArgs,
  NavigationTimeoutHandler,
  PendingNavigationSnapshot,
} from "./navigationState.js";
export type { ActionResponseData, RscPayloadMeta } from "./types";

import { getCachedNavigationResponse } from "./navigationCache.js";
import { NavigationPayloadProvider } from "./navigationPending.js";
import {
  abortPendingNavigation,
  isPendingNavigationCommit,
  isSameNavigationDocumentUrl,
} from "./navigationState.js";
import { configureRecovery, type RecoveryOptions } from "./recovery.js";
import type {
  ActionResponseData,
  HydrationOptions,
  RscActionResponse,
  RscPayloadMeta,
  Transport,
  TransportContext,
} from "./types";
import { isActionResponse } from "./types";

export const fetchTransport: Transport = (transportContext) => {
  const fetchCallServer = async <Result,>(
    id: null | string,
    args: null | unknown[],
    source: "action" | "navigation" | "query" = "action",
    method: "GET" | "POST" = "POST",
  ): Promise<Result | undefined> => {
    const pageUrl = new URL(window.location.href);
    const url = new URL(pageUrl.href);
    url.searchParams.set("__rsc", "");

    const isAction = id != null;

    if (isAction) {
      url.searchParams.set("__rsc_action_id", id);

      // If args are provided and method is GET, serialize them into the query string
      if (args != null && method === "GET") {
        url.searchParams.set("args", JSON.stringify(args));
      }
    }

    let fetchPromise: Promise<Response>;

    if (!isAction && source === "navigation") {
      // Try to get cached response first
      const cachedResponse = await getCachedNavigationResponse(url);
      if (cachedResponse) {
        fetchPromise = Promise.resolve(cachedResponse);
      } else {
        // Fall back to network fetch on cache miss
        fetchPromise = fetch(url, {
          method: "GET",
          redirect: "manual",
        });
      }
    } else {
      const headers = new Headers();
      // Add x-rsc-data-only header if we want to skip the React tree render on the server
      if (source === "query") {
        headers.set("x-rsc-data-only", "true");
      }

      if (method === "GET") {
        fetchPromise = fetch(url, {
          method: "GET",
          headers,
          redirect: "manual",
        });
      } else {
        fetchPromise = fetch(url, {
          method: "POST",
          headers,
          redirect: "manual",
          body: args != null ? await encodeReply(args) : null,
        });
      }
    }

    const discardStaleNavigationResponse = () => {
      if (
        source !== "navigation" ||
        isSameNavigationDocumentUrl(pageUrl, window.location.href)
      ) {
        return false;
      }

      if (isPendingNavigationCommit(pageUrl)) {
        abortPendingNavigation();
      }

      return true;
    };

    const processActionResponse = (rawActionResult: any) => {
      if (isActionResponse(rawActionResult)) {
        const actionResponse = rawActionResult.__rw_action_response;
        const handledByHook =
          transportContext.onActionResponse?.(actionResponse) === true;

        if (!handledByHook) {
          const location = actionResponse.headers["location"];
          const isRedirect =
            actionResponse.status >= 300 && actionResponse.status < 400;

          if (location && isRedirect) {
            window.location.href = location;
            return undefined;
          }

          if (actionResponse.status >= 400) {
            throw new Error(
              `Server function returned status ${actionResponse.status}`,
            );
          }
        }

        return rawActionResult as Result;
      }

      return rawActionResult as Result;
    };

    // If there's a response handler, check the response first
    if (transportContext.handleResponse) {
      const response = await fetchPromise;
      if (discardStaleNavigationResponse()) {
        return undefined as any;
      }

      const shouldContinue = transportContext.handleResponse(response);
      if (!shouldContinue) {
        return undefined as any;
      }

      // Continue with the response if handler returned true
      const streamData = createFromFetch(Promise.resolve(response), {
        callServer: fetchCallServer,
      }) as Promise<RscActionResponse<Result>>;

      if (source === "navigation" || source === "action") {
        if (discardStaleNavigationResponse()) {
          return undefined as any;
        }

        transportContext.setRscPayload(streamData, {
          source,
          href: pageUrl.href,
        });
      }
      const result = await streamData;
      return processActionResponse(
        (result as { actionResult: Result }).actionResult,
      );
    }

    // Original behavior when no handler is present
    const response = await fetchPromise;
    if (discardStaleNavigationResponse()) {
      return undefined as any;
    }

    const location = response.headers.get("Location");

    if (response.status >= 300 && response.status < 400 && location) {
      window.location.href = location;
      return undefined as any;
    }

    const streamData = createFromFetch(Promise.resolve(response), {
      callServer: fetchCallServer,
    }) as Promise<RscActionResponse<Result>>;

    if (source === "navigation" || source === "action") {
      if (discardStaleNavigationResponse()) {
        return undefined as any;
      }

      transportContext.setRscPayload(streamData, {
        source,
        href: pageUrl.href,
      });
    }
    const result = await streamData;
    return processActionResponse(
      (result as { actionResult: Result }).actionResult,
    );
  };

  return fetchCallServer;
};

/**
 * Initializes the React client and hydrates the RSC payload.
 *
 * This function sets up client-side hydration for React Server Components,
 * making the page interactive. Call this from your client entry point.
 *
 * @param transport - Custom transport for server communication (defaults to fetchTransport)
 * @param hydrateRootOptions - Options passed to React's `hydrateRoot`. Supports all React hydration options including:
 *                             - `onUncaughtError`: Handler for uncaught errors (async errors, event handler errors).
 *                               If not provided, defaults to logging errors to console.
 *                             - `onCaughtError`: Handler for errors caught by error boundaries
 *                             - `onRecoverableError`: Handler for recoverable errors
 * @param handleResponse - Custom response handler for navigation errors (navigation GETs)
 * @param onHydrated - Callback invoked after a new RSC payload has been committed on the client
 * @param onActionResponse - Optional hook invoked when an action returns a Response;
 *                           return true to signal that the response has been handled and
 *                           default behaviour (e.g. redirects) should be skipped
 * @param onModuleNotFound - Opts into recovery when a client module is absent from the
 *                           current tab's lookup or its dynamic import cannot load. Use
 *                           `"reloadWhenReady"` for the built-in behavior, or a callback
 *                           that runs once before the same polling loop. RedwoodSDK awaits
 *                           the callback; returning continues polling, a pending callback
 *                           pauses it, and a thrown error is logged before polling continues.
 *                           Recovery keeps the current page visible and permits at most three
 *                           automatic document navigations per tab in any 60-second window.
 *
 * @example
 * // Basic usage
 * import { initClient, initClientNavigation } from "rwsdk/client";
 *
 * // RedwoodSDK uses RSC RPC to emulate client side navigation.
 * // https://docs.rwsdk.com/guides/frontend/client-side-nav/
 * const { handleResponse, onHydrated } = initClientNavigation();
 * initClient({ handleResponse, onHydrated });
 *
 * @example
 * // With error handling
 * initClient({
 *   hydrateRootOptions: {
 *     onUncaughtError: (error, errorInfo) => {
 *       console.error("Uncaught error:", error);
 *       // Send to monitoring service
 *       sendToSentry(error, errorInfo);
 *     },
 *     onCaughtError: (error, errorInfo) => {
 *       console.error("Caught error:", error);
 *       // Handle errors from error boundaries
 *       sendToSentry(error, errorInfo);
 *     },
 *   },
 * });
 *
 * @example
 * // With custom React hydration options
 * initClient({
 *   hydrateRootOptions: {
 *     onRecoverableError: (error) => {
 *       console.warn("Recoverable error:", error);
 *     },
 *   },
 * });
 *
 * @example
 * // Recover a stale tab after a deployment changes its client chunks
 * initClient({
 *   onModuleNotFound: "reloadWhenReady",
 * });
 */
export const initClient = async ({
  transport = fetchTransport,
  hydrateRootOptions,
  handleResponse,
  onHydrated,
  onActionResponse,
  onModuleNotFound,
}: {
  transport?: Transport;
  hydrateRootOptions?: HydrationOptions;
  handleResponse?: (response: Response) => boolean;
  onHydrated?: (meta?: RscPayloadMeta) => void;
  onActionResponse?: (actionResponse: ActionResponseData) => boolean | void;
} & RecoveryOptions = {}) => {
  if (onModuleNotFound) {
    configureRecovery({ onModuleNotFound });
  }
  const transportContext: TransportContext = {
    setRscPayload: () => {},
    handleResponse,
    onHydrated,
    onActionResponse,
  };

  let transportCallServer = transport(transportContext);

  const callServer = (
    id: any,
    args: any,
    source?: "action" | "navigation" | "query",
    method?: "GET" | "POST",
  ) => {
    return transportCallServer(id, args, source, method);
  };

  const upgradeToRealtime = async ({ key }: { key?: string } = {}) => {
    const { realtimeTransport } = await import("../lib/realtime/client");
    const createRealtimeTransport = realtimeTransport({ key });
    transportCallServer = createRealtimeTransport(transportContext);
  };

  globalThis.__rsc_callServer = callServer;

  globalThis.__rw = {
    hydrated: false,
    callServer,
    upgradeToRealtime,
  };

  const rootEl = document.getElementById("hydrate-root");

  if (!rootEl) {
    throw new Error(
      'RedwoodSDK: No element with id "hydrate-root" found in the document. This element is required for hydration. Ensure your Document component contains a {children}.',
    );
  }

  type InitialPayload = { node: React.ReactNode; formState?: ReactFormState };
  let rscPayload: Promise<InitialPayload> | undefined;

  // context(justinvdm, 18 Jun 2025): We inject the RSC payload
  // unless render(Document, [...], { rscPayload: false }) was used.
  if ((globalThis as any).__FLIGHT_DATA) {
    rscPayload = createFromReadableStream<InitialPayload>(rscStream, {
      callServer,
    });
  }

  const { __RWSDK_CONTEXT: initialContext } = globalThis as typeof globalThis & {
    __RWSDK_CONTEXT?: { rw?: { hasFormState?: boolean } };
  };
  // context(chrsnymn, 2026-12-19): Wait for the submitted form state only
  // when the HTML was rendered with it, so hydration starts with that value.
  const formState = initialContext?.rw?.hasFormState
    ? (await rscPayload)?.formState
    : undefined;

  type StreamState = {
    data: any;
    meta?: RscPayloadMeta;
  };

  function Content() {
    const [streamState, setStreamState] = React.useState<StreamState | null>(
      rscPayload
        ? {
            data: rscPayload,
            meta: { source: "initial", href: window.location.href },
          }
        : null,
    );
    const [_isPending, startTransition] = React.useTransition();
    transportContext.setRscPayload = (v, meta) => {
      // context(justinvdm, 30 Jul 2026): Navigation payloads must not commit
      // through an interruptible transition. Under main-thread starvation a
      // transition carrying a resolved navigation payload can be abandoned
      // and never re-committed, leaving the URL and the rendered tree
      // permanently desynced (redwoodjs/sdk#1245). Commit navigation payloads
      // with a default-priority update instead; actions keep the transition
      // path.
      if (meta?.source === "navigation") {
        setStreamState({ data: v, meta });
        return;
      }

      return startTransition(() => {
        setStreamState({ data: v, meta });
      });
    };

    React.useEffect(() => {
      if (!streamState) return;
      globalThis.__rw.hydrated = true;
      transportContext.onHydrated?.(streamState.meta);
    }, [streamState]);
    return (
      <NavigationPayloadProvider meta={streamState?.meta}>
        {streamState
          ? React.use<{ node: React.ReactNode }>(streamState.data).node
          : null}
      </NavigationPayloadProvider>
    );
  }

  hydrateRoot(rootEl, <Content />, {
    formState,
    onUncaughtError: (error, { componentStack }) => {
      console.error(
        "Uncaught error: %O\n\nComponent stack:%s",
        error,
        componentStack,
      );
    },
    ...hydrateRootOptions,
  });

  if (import.meta.hot) {
    import.meta.hot.on("rsc:update", (e: { file: string }) => {
      console.log("[rwsdk] hot update", e.file);
      callServer("__rsc_hot_update", [e.file]);
    });
  }
};
