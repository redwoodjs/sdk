import type { RequestInfo } from "rwsdk/worker";

export function Welcome({ request }: RequestInfo) {
  const url = new URL(request.url);
  if (url.searchParams.get("legacy") === "1") {
    return new Response(null, {
      status: 302,
      headers: { location: new URL("/", url).href },
    });
  }

  return <h1>Welcome</h1>;
}
