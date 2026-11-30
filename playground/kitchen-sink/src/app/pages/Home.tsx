import { RequestInfo } from "rwsdk/worker";
import { Button } from "./Button.client";
import { ErrorDemo } from "./ErrorDemo";
import { Stars } from "./Stars.client";

export function Home({ ctx }: RequestInfo) {
  return (
    <div>
      <h1>Hello World</h1>
      <p>This playground demonstrates core features and error handling.</p>
      <p>
        <a href="/welcome">Open the welcome page</a>
        {" · "}
        <a href="/welcome?legacy=1">Open the old welcome link</a>
      </p>
      <p>
        Open the browser console and click the buttons below to see them in action.
      </p>
      <Button />
      <Stars level={5} />
      <ErrorDemo />
    </div>
  );
}
