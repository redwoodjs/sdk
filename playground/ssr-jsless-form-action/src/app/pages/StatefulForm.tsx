"use client";

import { useActionState } from "react";
import { answerWithState } from "../answer";

export function StatefulForm() {
  const [state, submit] = useActionState(answerWithState, "Saved answer");

  return (
    <form id="stateful-answer" action={submit}>
      <label htmlFor="state-input">Answer with state</label>
      <input id="state-input" name="text" required />
      <button type="submit">Save answer</button>
      <p id="form-state">{state}</p>
    </form>
  );
}
