import { expect, test } from "bun:test"
import { messagesForRun } from "./run-chat"

const entry = { run: 1, at: 100_000, outcome: "fired", sessionID: "ses_target", prompt: "Run checks" }
const user = (text: string, created: number) => ({ type: "user", text, time: { created } })
const reply = (text: string) => ({ type: "assistant", text })

test("a run preview stops before the next user prompt", () => {
  const prompt = user("Run checks", 100_300)
  const answer = reply("Checks complete")
  expect(messagesForRun([
    user("Other question", 93_000), reply("Other answer"), prompt, answer,
    user("Follow-up", 103_000), reply("Follow-up answer"),
  ], entry)).toEqual([prompt, answer])
})

test("no ambiguous, out-of-window, skipped, or unlinked transcript is previewed", () => {
  const prompt = user("Run checks", 100_300)
  expect(messagesForRun([prompt, user("Run checks", 100_600)], entry)).toEqual([])
  expect(messagesForRun([user("Run checks", 125_000)], entry)).toEqual([])
  expect(messagesForRun([prompt], { ...entry, outcome: "skipped" })).toEqual([])
  expect(messagesForRun([prompt], { ...entry, sessionID: undefined })).toEqual([])
})

test("one matching prompt cannot be claimed by nearby runs in the same destination", () => {
  const prompt = user("Run checks", 100_300)
  const other = { ...entry, run: 2, at: 105_000 }
  expect(messagesForRun([prompt], entry, [other, entry])).toEqual([])
  expect(messagesForRun([prompt], entry, [{ ...other, sessionID: "ses_different" }])).toEqual([prompt])
})
