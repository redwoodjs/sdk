## Client Navigation Playground

This playground demonstrates client-side navigation features in RedwoodSDK.

- **Home page (`/`)**: A client component that uses `navigate` to programmatically move to different pages and renders an x-prefetch `<link>` to warm the RSC cache.
- **About page (`/about`)**:
  - A server component that shows a basic About layout.
  - Includes a `React.Suspense` boundary that wraps an async server component with an artificial delay.
- **Suspense Pages (`/suspense-one`, `/suspense-two`)**:
  - Pages designed to test end-to-end RSC streaming during client navigation.
  - Each page has an async server component wrapped in a `React.Suspense` boundary with a "skeleton" loading state.
  - Navigation between these pages exercises the `tee()`-based streaming implementation in the client runtime, ensuring that the browser doesn't deadlock when one branch of a tee'd stream isn't immediately consumed.
  - **Note on identical structures**: If you are navigating between routes that share an identical component structure (e.g., using the same Page component for different paths), you must provide a unique `key` to your `Suspense` boundaries (e.g., `<Suspense key={path} ...>`). This ensures React treats it as a new boundary and correctly shows the fallback UI during the transition.

End-to-end tests in `__tests__/e2e.test.mts` verify that:

1. Suspense fallbacks are shown immediately during client navigation (streaming is working).
2. Navigating between pages with async content doesn't deadlock (the `tee()` branch is correctly handled).
3. Prefetch links are correctly hoisted and used.

### Verify document loads for issue #1310

The `/orders` route builds its next-page link from the incoming request URL so it carries over any query parameters, such as filters, while updating `page`.

From the repository root, build the workspace SDK with `pnpm --filter rwsdk build`, then start the playground with `pnpm --filter programmatic-navigation exec vite dev --force`. The flag makes Vite rebuild its dependency cache after an SDK change.

1. Open `/orders` at the printed local address.
2. Click **Next page**, then hover over the next link. Keep paging until the link preview includes `__rsc=`. Look for the flag on the link, for example `/orders?page=4&__rsc=`.
3. Click that link. The next page renders, and the address bar now includes `__rsc=`.
4. In DevTools, check that the background fetch for that URL returns `Content-Type: text/x-component`.
5. Refresh. The document request uses the same URL and returns `Content-Type: text/html`. The orders page should still render. Before the fix, this refresh displayed raw React server-component data.

[GitHub issue #1310](https://github.com/redwoodjs/sdk/issues/1310)
