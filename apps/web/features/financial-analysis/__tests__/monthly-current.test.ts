import { expect, it } from "vitest";
import { CURRENT_MONTHLY_AREAS } from "../monthly-contracts";
import { currentMonthlyFindingsSchema } from "../services/monthly-result";
import { fingerprintMonthlySources } from "../services/monthly-source-fingerprint";

it("uses current customer evidence without making the absence of comparison a limited status", () => {
  const metrics = {
    customerCount: { label: "Pelanggan bertransaksi", value: 10, unit: "count" },
    repeatCustomerRate: { label: "Belanja berulang", value: 20, unit: "percent" },
  } as const;
  const areas = Object.fromEntries(CURRENT_MONTHLY_AREAS.map(area => [area, {
    status: "limited", points: ["Angka utama belum tercatat."],
  }]));
  const customers = { status: "stable", points: [
    "Ada {{customerCount}} pelanggan bertransaksi.", "Porsi belanja ulang mencapai {{repeatCustomerRate}}.",
  ] };
  const schema = currentMonthlyFindingsSchema(metrics, CURRENT_MONTHLY_AREAS.filter(area => area !== "customers"));
  const result = {
    conclusion: { status: "stable", text: "Pelanggan yang bertransaksi mencapai {{customerCount}}." },
    areas: { ...areas, customers }, advice: [],
  };
  expect(schema.safeParse(result).success).toBe(true);
  expect(schema.safeParse({ ...result, areas: { ...result.areas, customers: { ...customers, points: [customers.points[0]] } } }).success).toBe(false);
  expect(schema.safeParse({ ...result, areas: { ...result.areas, customers: { ...customers, status: "limited" } } }).success).toBe(false);
  expect(schema.safeParse({ ...result, advice: [{ action: "Pantau pelanggan", metric: "customerCount", purpose: "memantau aktivitas", icon: "users", priority: "high" }] }).success).toBe(false);
});

it("detects changed source rows even when the total is unchanged", () => {
  const metrics = { receivables: { label: "Piutang", value: 10, unit: "IDR" } } as const;
  const a = { id: "one", label: "Nota", date: "2026-12-01", value: 4 };
  const b = { id: "two", label: "Nota", date: "2026-12-01", value: 6 };
  const read = (rows: [typeof a, typeof b]) => fingerprintMonthlySources(metrics, {
    receivables: { notes: [], breakdown: [], groups: [{ label: "Nota", rows }] },
  });
  expect(read([a, b])).toEqual(read([b, a]));
  expect(read([a, b])).not.toEqual(read([{ ...a, value: 5 }, { ...b, value: 5 }]));
});
