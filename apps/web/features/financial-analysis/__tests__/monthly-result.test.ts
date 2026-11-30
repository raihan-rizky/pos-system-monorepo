import { describe, expect, it } from "vitest";
import { monthlyFindingsSchema } from "../services/monthly-result";
import { MONTHLY_AREAS } from "../monthly-contracts";

const limited = { status: "limited", text: "Data belum cukup untuk dibaca." };
const findings = {
  conclusion: { status: "attention", text: "Kas bersih {{netCash}}. Cek pengeluaran dulu." },
  areas: Object.fromEntries(MONTHLY_AREAS.map(area => [area, limited])),
  advice: ["Telusuri pengeluaran yang membentuk {{netCash}}."],
};
const validate = monthlyFindingsSchema({ netCash: { label: "Arus kas bersih", value: -100000, unit: "IDR" } });

describe("monthly analysis provider output", () => {
  it("attributes figures and recommendations to the allowed evidence", () => {
    expect(validate.safeParse(findings).success).toBe(true);
    expect(validate.safeParse({ ...findings, advice: ["Turunkan pengeluaran 25%."] }).success).toBe(false);
    expect(validate.safeParse({ ...findings, advice: ["Cek utang {{payables}}."] }).success).toBe(false);
    expect(validate.safeParse({ ...findings, advice: ["Kurangi biaya operasional."] }).success).toBe(false);
  });

  it("requires every area and a grounded conclusion", () => {
    expect(validate.safeParse({ ...findings, areas: { profitability: limited } }).success).toBe(false);
    expect(validate.safeParse({ ...findings, conclusion: limited }).success).toBe(false);
  });

  it.each(["satu juta rupiah", "ratusan ribu rupiah", "dua kali lipat"])("rejects an unlinked figure written as %s", amount => {
    const conclusion = { status: "attention", text: `Kas bersih {{netCash}} masih kurang ${amount}.` };
    expect(validate.safeParse({ ...findings, conclusion }).success).toBe(false);
  });

  it("rejects a claimed direction that contradicts the known comparison", () => {
    const compare = monthlyFindingsSchema({ revenueChange: { label: "Perubahan omzet", value: -6, unit: "percent" } });
    const result = { ...findings, advice: [] };
    expect(compare.safeParse({ ...result, conclusion: { status: "attention", text: "Omzet naik {{revenueChange}}." } }).success).toBe(false);
    expect(compare.safeParse({ ...result, conclusion: { status: "attention", text: "Omzet turun {{revenueChange}}." } }).success).toBe(true);
  });
});
