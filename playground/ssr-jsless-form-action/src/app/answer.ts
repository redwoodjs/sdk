"use server";

import { recordAnswer } from "./answerState";

export async function answer(formData: FormData) {
  const text = formData.get("text");
  console.log("answer called", text);
  recordAnswer(typeof text === "string" ? text : "");
}

export async function answerWithLabel(label: string, formData: FormData) {
  recordAnswer(`${label}: ${formData.get("text")}`);
}

export async function answerWithState(previous: string, formData: FormData) {
  return `${previous}: ${formData.get("text")}`;
}
