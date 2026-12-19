import type { RequestInfo } from "rwsdk/worker";
import { answer, answerWithLabel } from "../answer";
import { readLastAnswer } from "../answerState";
import { StatefulForm } from "./StatefulForm";

export function Home({ request, isAction }: RequestInfo) {
  const lastAnswer = readLastAnswer();

  return (
    <main>
      <h1>Server function form action</h1>
      <p>
        This form uses a server function directly and does not load a client
        entry script.
      </p>

      {request.method === "POST" && !isAction ? (
        <p id="answer-result">The form was submitted as an ordinary form.</p>
      ) : lastAnswer !== undefined ? (
        <p id="answer-result">The server function ran with: {lastAnswer}</p>
      ) : request.method === "POST" ? (
        <p id="answer-result">
          The form was submitted, but the server function did not run.
        </p>
      ) : null}

      <form id="direct-answer" action={answer}>
        <label htmlFor="text">Answer</label>
        <textarea id="text" name="text" required />
        <button type="submit">Send answer</button>
      </form>
      <form id="bound-answer" action={answerWithLabel.bind(null, "Bound")}>
        <label htmlFor="bound-input">Answer with a label</label>
        <input id="bound-input" name="text" required />
        <button type="submit">Send labelled answer</button>
      </form>
      <StatefulForm />
    </main>
  );
}
