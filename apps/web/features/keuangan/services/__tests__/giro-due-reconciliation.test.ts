import { describe, expect, it } from "vitest";
import { planGiroDuePayments } from "../giro-due-plan";

describe("Giro due payments", () => {
  const schedule = [
    { id: "first", amountCents: 30_000_000, dueDate: "2026-12-07" },
    { id: "second", amountCents: 70_000_000, dueDate: "2027-01-09" },
  ];

  it("uses the updated date and waits for midnight in Jakarta", () => {
    const moved = [{ ...schedule[0], dueDate: "2027-01-09" }];
    expect(planGiroDuePayments(moved, 0, new Date("2027-01-08T16:59:59Z"))).toEqual([]);
    expect(planGiroDuePayments(moved, 0, new Date("2027-01-08T17:00:00Z"))).toEqual([
      { id: "first", amountCents: 30_000_000, dueDate: "2027-01-09" },
    ]);
  });

  it("uses existing payments for the earliest installments before settling the remainder", () => {
    expect(planGiroDuePayments([...schedule].reverse(), 10_000_000, new Date("2026-12-10T00:00:00Z"))).toEqual([
      { id: "first", amountCents: 20_000_000, dueDate: "2026-12-07" },
    ]);
    expect(planGiroDuePayments(schedule, 30_000_000, new Date("2027-01-10T00:00:00Z"))).toEqual([schedule[1]]);
    expect(planGiroDuePayments(schedule, 100_000_000, new Date("2027-01-10T00:00:00Z"))).toEqual([]);
  });

  it("keeps a saved automatic payment on its installment when another installment moves earlier", () => {
    const moved = [{ ...schedule[1], dueDate: "2026-12-01" }, schedule[0]];
    const existing = new Map([["first", 30_000_000]]);
    expect(planGiroDuePayments(moved, 30_000_000, new Date("2026-12-08T00:00:00Z"), existing)).toEqual([moved[0]]);
  });
});
