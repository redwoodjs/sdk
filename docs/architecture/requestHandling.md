# Unified Request Handling

This document outlines the ordered, short-circuiting loop for processing all incoming requests, ensuring that global middleware, React Server Component (RSC) actions, and page routes are handled in the correct sequence.

## The Request Processing Loop

All incoming requests are processed through a single, unified loop that works through the application's flattened list of routes. This design ensures that processing stops as soon as a response is generated, preventing unrelated middleware from interfering with the request. The loop proceeds as follows:

1.  **Sequential Route Evaluation:** The router iterates through the list of routes (which can be middleware functions or page route definitions) in the exact order they are defined.

2.  **Middleware Execution and Short-Circuiting:** When a middleware function is encountered, it is executed immediately. If the middleware returns a `Response` object (e.g., for a redirect), the entire processing loop is terminated, and the response is sent to the client. This is the core short-circuiting behavior.

3.  **Route Matching:** The router matches the request path, then selects a handler for the HTTP method when the route defines handlers by method.
    *   If the path does not match, the loop continues. If a matching route does not support the method, the router normally returns `405`.
    *   Once the router selects a handler, it proceeds to that route's middleware and action dispatch.

4.  **RSC Action Handling:** Once a route matches, the router runs its route-specific middleware. If it accepts the request, the router dispatches a URL-marked action through the existing path. For a POST to a React page without a URL marker, the router inspects a clone of the form for React's hidden action fields. This lets middleware reject an upload before the SDK reads it and keeps the original body available for an ordinary submission. Direct request handlers and unmatched routes skip the native form check. URL-marked actions retain the existing dispatch path after middleware, including the no-match fallback.

5.  **Route Execution:** The matched route's handler runs to generate a response. A React page can use the result of a native form submission to restore its form state in the returned HTML. The loop then terminates.

This single-pass, short-circuiting model is more resilient than a fixed multi-stage pipeline, as it guarantees that only the middleware relevant to a specific request is ever executed.

## Technical Challenges in Request Handling

The framework's design directly addresses several complex challenges inherent in a server-rendering framework.

### Challenge: Aborting a Streamed Render to Return a Response

A significant challenge is handling cases where a route handler, which normally renders a React component, must instead abort the render and return a standard `Response` object (e.g., for a redirect or "not found" error). Because component rendering is an asynchronous, streamed process, a simple `return` statement is not possible from within the React tree.

The framework solves this using a combination of a deferred promise and controlled error throwing:

1.  **Promise Creation:** Before rendering a page component, a deferred promise (`pageRouteResolved`) is created and stored on the request context. This promise acts as a signal to synchronize the outer request handler with the inner rendering process.
2.  **Component Wrapping:** The route's page component is wrapped in a higher-order component. If the inner component's logic attempts to return a `Response`, this wrapper intercepts it.
3.  **Throwing and Signaling:** The wrapper then `throws` the `Response` object. This action immediately aborts React's rendering process.
4.  **Top-Level Catch:** The thrown `Response` propagates up and is caught by a top-level error handler in the main fetch dispatcher, which then returns the `Response` directly to the client.

This mechanism provides a robust way to break out of the asynchronous rendering flow and allows any component in the tree to trigger a standard HTTP response.

### Follow-up for the next major release

Revisit how a page tells the Worker which HTTP response to send. Today, the page wrapper throws a returned response to stop React's render, and the router recognizes the same object when React reports it. This keeps a returned response out of `except`, the app's error handler, while allowing genuine render failures to reach it. See [issue #1307](https://github.com/redwoodjs/sdk/issues/1307).

Give the page wrapper an explicit way to report its outcome to the Worker. When the page returns a response, the wrapper can send `{ kind: "response", response }`. When the page returns content, it can send `{ kind: "rendered" }`. The wrapper can still throw to stop React when needed. The Worker would choose what to send from the reported outcome, so it would no longer depend on React handing back the same object.

Before adopting this design, verify that a full page load and a client-side navigation both receive the intended response, that a returned response skips `except`, and that a real page crash still reaches the app's error handler.

<aside>

**A Note on RSC Action Handling**
A core design principle is that all request types, including page loads and RSC actions, must be subject to the same middleware. This guarantees that security policies and context population (e.g., loading a user session) are applied consistently.

To achieve this, RSC action handling is integrated directly into the request processing loop. It executes after a matching route is found and all middleware (both global and route-specific) has run, but before the page component renders. This guarantees that action handlers have access to a fully-prepared request context.

</aside>
