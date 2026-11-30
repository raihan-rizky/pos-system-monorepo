import { describe, expect, it } from "vitest";
import { monthlyFindingsSchema, monthlyReviewSchema } from "../services/monthly-result";
import { MONTHLY_AREAS } from "../monthly-contracts";

const limited = { status: "limited", points: ["Angka utama belum tercatat.", "Pembanding periode belum tersedia."] };
const findings = {
  conclusion: { status: "attention", text: "Kas bersih {{netCash}}. Cek pengeluaran dulu." },
  areas: {
    ...Object.fromEntries(MONTHLY_AREAS.map(area => [area, limited])),
    cashFlow: { status: "limited", points: ["Kas bersih tercatat {{netCash}}.", "Rincian kas masuk belum tersedia."] },
  },
  advice: ["Telusuri pengeluaran yang membentuk {{netCash}}."],
};
const validate = monthlyFindingsSchema({ netCash: { label: "Arus kas bersih", value: -100000, unit: "IDR" } });

describe("monthly analysis provider output", () => {
  it("accepts exactly two distinct points for each area", () => {
    const points = ["HPP belum tersedia.", "Cakupan laba belum dapat dinilai."];
    const areas = { ...findings.areas, profitability: { status: "limited", points } };
    expect(validate.safeParse({ ...findings, areas }).success).toBe(true);
    for (const invalid of [points.slice(0, 1), [...points, "Temuan tambahan."], [points[0], points[0]]]) {
      expect(validate.safeParse({ ...findings, areas: { ...areas, profitability: { status: "limited", points: invalid } } }).success).toBe(false);
    }
  });

  it("rejects out-of-scope, repeated or unused evidence in an area", () => {
    const check = monthlyFindingsSchema({
      netCash: { label: "Kas bersih", value: 10, unit: "IDR" },
      grossProfit: { label: "Laba Kotor ATK", value: 5, unit: "IDR" },
      missingCostSales: { label: "ATK tanpa HPP", value: 2, unit: "IDR" },
      revenue: { label: "Omzet", value: 12, unit: "IDR" },
    });
    const areas = {
      ...findings.areas,
      sales: { status: "limited", points: ["Omzet tercatat {{revenue}}.", "Pembanding omzet belum tersedia."] },
    };
    const checkProfit = (points: string[]) => check.safeParse({
      ...findings, areas: { ...areas, profitability: { status: "limited", points } },
    }).success;
    expect(checkProfit(["Laba Kotor ATK {{grossProfit}}.", "ATK tanpa HPP sebesar {{missingCostSales}}."])).toBe(true);
    expect(checkProfit(["Laba Kotor ATK {{grossProfit}}.", "Omzet {{revenue}}."])).toBe(false);
    expect(checkProfit(["Laba Kotor ATK {{grossProfit}}.", "Laba bulan ini tercatat {{grossProfit}}."])).toBe(false);
    expect(checkProfit(["HPP belum tersedia.", "Rincian biaya belum diketahui."])).toBe(false);
  });

  it("keeps legacy one-point reviews out of the new scope display", () => {
    const legacy = {
      dateTo: "2026-11-30", metrics: {}, points: [{
        dateFrom: "2026-11-29", dateTo: "2026-11-30", grossProfit: 10, netCash: null, receivables: null, payables: null,
      }], partialProfit: false,
      findings: { ...findings, areas: Object.fromEntries(MONTHLY_AREAS.map(area => [area, { status: "limited", text: "Cakupan lama." }])) },
    };
    expect(monthlyReviewSchema.safeParse(legacy).success).toBe(false);
  });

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
    const result = {
      ...findings, advice: [], areas: {
        ...Object.fromEntries(MONTHLY_AREAS.map(area => [area, limited])),
        sales: { status: "limited", points: ["Omzet turun {{revenueChange}}.", "Jumlah nota belum tersedia."] },
      },
    };
    expect(compare.safeParse({ ...result, conclusion: { status: "attention", text: "Omzet naik {{revenueChange}}." } }).success).toBe(false);
    expect(compare.safeParse({ ...result, conclusion: { status: "attention", text: "Omzet turun {{revenueChange}}." } }).success).toBe(true);
  });
});
