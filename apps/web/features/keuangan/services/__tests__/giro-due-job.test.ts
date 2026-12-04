import { expect, it } from "vitest";
import { runGiroDueJob } from "../giro-due-job";

it("processes each store at the same instant and reports individual failures", async () => {
  const now = new Date("2026-12-07T00:00:00Z");
  const seen: Array<[string, Date]> = [];
  const result = await runGiroDueJob(["A", "B", "C"], async (store, timestamp) => {
    seen.push([store, timestamp]);
    if (store === "B") throw new Error("temporary connection failure");
  }, now);
  expect(seen).toEqual([["A", now], ["B", now], ["C", now]]);
  expect(result).toEqual({ saved: 2, skipped: 0, failed: 1 });
});
