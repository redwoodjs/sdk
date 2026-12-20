import type { RequestInfo } from "rwsdk/worker";

export function Document({
  children,
  rw,
}: Pick<RequestInfo, "rw"> & { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Server function form action reproduction</title>
      </head>
      <body>
        {children}
        {rw.rscPayload && <script>import("/src/client.tsx")</script>}
      </body>
    </html>
  );
}
