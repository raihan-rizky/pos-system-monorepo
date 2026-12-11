import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx-js-style";
import type { CellObject, WorkSheet } from "xlsx-js-style";
import type { MonthlyReview } from "@/features/financial-analysis/monthly-contracts";
import { buildMonthlyWorkbook, serializeMonthlyWorkbook } from "../monthly-workbook";
import type { MonthlyFinancialReport, MonthlyReportAnalysis } from "../monthly-report-types";
import { monthlyAnalysisReport, monthlyAnalysisReview } from "../../__tests__/fixtures/monthly-analysis";

function report(review = monthlyAnalysisReview()): MonthlyFinancialReport {
  return { ...monthlyAnalysisReport(), aiAnalysis: { status: "available", review } };
}
function entries(sheet: WorkSheet): Array<[string, CellObject]> {
  return Object.entries(sheet).filter(([address]) => !address.startsWith("!"));
}
function text(sheet: WorkSheet) {
  return entries(sheet).map(([, cell]) => String(cell.v ?? "")).join("\n");
}
function analysis(data: MonthlyFinancialReport = report()): WorkSheet {
  const sheet = buildMonthlyWorkbook(data).Sheets["ANALISIS AI"];
  expect(sheet, "the exported workbook includes its AI sheet").toBeDefined();
  return sheet;
}
function metric(sheet: WorkSheet, label: string): CellObject {
  const entry = entries(sheet).find(([, cell]) => cell.v === label);
  expect(entry, `metric ${label} is readable`).toBeDefined();
  const row = XLSX.utils.decode_cell(entry![0]).r;
  const value = entries(sheet).find(([address, cell]) => XLSX.utils.decode_cell(address).r === row && cell.t === "n");
  expect(value, `${label} stays numeric in Excel`).toBeDefined();
  return value![1];
}

describe("monthly AI analysis worksheet", () => {
  it("adds the saved result after the eight financial sheets, with findings and actionable advice", () => {
    const workbook = buildMonthlyWorkbook(report());
    expect(workbook.SheetNames).toEqual(["LAP KEU", "BERSIH", "SEPTEMBER", "RC SEPTEMBER", "RP SEPTEMBER", "PENGELUARAN BELANJA", "PIUTANG & HUTANG", "PANDUAN", "ANALISIS AI"]);
    const content = text(analysis());
    for (const section of ["Kesimpulan", "Pelanggan", "Sales", "Penjualan & Pemasukan", "Pengeluaran", "Arus Kas", "Piutang & Utang", "Saran tindakan"]) expect(content).toContain(section);
    expect(content).toContain("Perlu Perhatian");
    expect(content).toContain("Periksa pengeluaran tercatat");
    expect(content).toContain("Jaga dana untuk kebutuhan operasional.");
    expect(content).toMatch(/Prioritas tinggi/);
    expect(content).toMatch(/Kas bersih.*750\.000,25/);
    expect(content).not.toContain("{{");
  });

  it("distinguishes the live export period, saved analysis period, comparison and WIB saved time", () => {
    const content = text(analysis());
    expect(content).toContain("2026-09-01 s.d. 2026-09-30");
    expect(content).toContain("2026-09-01 s.d. 2026-09-29");
    expect(content).toContain("2026-08-01 s.d. 2026-08-29");
    expect(content).toMatch(/30 September 2026.*00[.:]30.*WIB/);
    expect(content).toMatch(/saat analisis disimpan/);
    expect(content).toMatch(/bisa berbeda/);
  });

  it("uses saved numeric amounts, percentages and counts, including negative and zero values", () => {
    const sheet = analysis();
    expect(metric(sheet, "Omzet").v).toBe(2500000.5);
    expect(metric(sheet, "Kas bersih").v).toBe(-750000.25);
    expect(metric(sheet, "Kas bersih").z).toContain("Rp");
    expect(metric(sheet, "Perubahan omzet").v).toBe(-0.125);
    expect(metric(sheet, "Perubahan omzet").z).toContain("%");
    expect(metric(sheet, "Pelanggan bertransaksi").v).toBe(8);
    expect(metric(sheet, "Pemasukan manual").v).toBe(0);
    expect(metric(sheet, "Piutang pelanggan").v).toBe(0);
  });

  it.each([
    ["missing", /Analisis AI belum tersedia untuk bulan ini/],
    ["restricted", /Akses Analisis AI Keuangan belum tersedia/],
    ["unavailable", /Analisis AI belum dapat dimuat/],
  ] as const)("exports an honest %s state without including a result", (status, message) => {
    const aiAnalysis = { status, review: monthlyAnalysisReview() } as MonthlyReportAnalysis;
    const content = text(analysis({ ...monthlyAnalysisReport(), aiAnalysis }));
    expect(content).toMatch(message);
    expect(content).not.toContain("Periksa pengeluaran tercatat");
    expect(content).not.toContain("750000");
    expect(content).not.toContain("Tersimpan");
  });

  it("supports reports created before the optional AI field was added", () => {
    expect(text(analysis(monthlyAnalysisReport()))).toMatch(/Analisis AI belum tersedia untuk bulan ini/);
  });

  it.each(["retrying", "unavailable"] as const)("keeps verified numbers when the saved narrative is %s", summaryStatus => {
    const saved = monthlyAnalysisReview();
    if (saved.version !== 2) throw new Error("Expected the current fixture");
    const review: MonthlyReview = { ...saved, findings: null, summaryStatus };
    const sheet = analysis(report(review));
    expect(metric(sheet, "Kas bersih").v).toBe(-750000.25);
    expect(text(sheet)).toContain(summaryStatus === "retrying" ? "Ringkasan AI sedang dicoba ulang" : "Ringkasan AI belum tersedia");
    expect(text(sheet)).not.toContain("Periksa pengeluaran tercatat");
    expect(text(sheet)).not.toContain("Saran tindakan");
  });

  it("exports legacy areas and recommendations without inventing new customer or Sales findings", () => {
    const source = monthlyAnalysisReview();
    const limited = { status: "limited" as const, points: ["Rincian belum tersedia.", "Pembanding belum tersedia."] as [string, string] };
    const review: MonthlyReview = {
      id: "legacy", dateFrom: source.dateFrom, dateTo: source.dateTo, generatedAt: source.generatedAt,
      partialProfit: true, metrics: { grossProfit: { label: "Laba kotor ATK", value: 125000, unit: "IDR" } }, points: source.points,
      findings: {
        conclusion: { status: "limited", text: "Laba parsial {{grossProfit}}." },
        areas: { profitability: limited, sales: limited, expenses: limited, cashFlow: limited, balances: limited },
        advice: ["Periksa biaya pembentuk {{grossProfit}}."],
      },
    };
    const sheet = analysis(report(review));
    expect(text(sheet)).toContain("Profitabilitas");
    expect(metric(sheet, "Laba kotor ATK").v).toBe(125000);
    expect(text(sheet)).toMatch(/Periksa biaya pembentuk.*125\.000/);
    expect(text(sheet)).toMatch(/Laba parsial.*biaya yang tercatat/);
    expect(text(sheet)).not.toContain("Pelanggan bertransaksi");
  });

  it("does not lose long findings or interpret leading equals as Excel formulas", () => {
    const review = monthlyAnalysisReview();
    if (!review.findings) throw new Error("Expected findings");
    const longFinding = "Periksa pengeluaran operasional dan cocokkan dengan kebutuhan toko. ".repeat(3);
    const formulaText = '=HYPERLINK("https://example.invalid","Buka")';
    review.findings.conclusion.text = formulaText;
    review.findings.areas.expenses.points[0] = longFinding;
    const sheet = analysis(report(review));
    const longCell = entries(sheet).find(([, cell]) => cell.v === longFinding)!;
    expect(longCell).toBeDefined();
    expect(longCell[1].s.alignment.wrapText).toBe(true);
    expect(sheet["!rows"]?.[XLSX.utils.decode_cell(longCell[0]).r].hpt).toBeGreaterThanOrEqual(60);
    const saved = XLSX.read(serializeMonthlyWorkbook(report(review)), { type: "array" }).Sheets["ANALISIS AI"];
    const formulaCell = entries(saved).find(([, cell]) => cell.v === formulaText)?.[1];
    expect(formulaCell).toMatchObject({ t: "s", v: formulaText });
    expect(formulaCell?.f).toBeUndefined();
  });

  it("round-trips the AI values and print layout, links from the guide, and preserves report formulas", () => {
    const workbook = buildMonthlyWorkbook(report());
    const guideLinks = entries(workbook.Sheets.PANDUAN).flatMap(([, cell]) => cell.l ? [cell.l.Target] : []);
    expect(guideLinks).toContain("#'ANALISIS AI'!A1");
    const bytes = serializeMonthlyWorkbook(report());
    const saved = XLSX.read(bytes, { type: "array", cellNF: true });
    expect(saved.SheetNames).toHaveLength(9);
    expect(metric(saved.Sheets["ANALISIS AI"], "Omzet").v).toBe(2500000.5);
    expect(metric(saved.Sheets["ANALISIS AI"], "Perubahan omzet").z).toContain("%");
    expect(saved.Sheets["LAP KEU"].G29.f).toBe("E24-E26");
    const archive = XLSX.CFB.read(bytes, { type: "array" });
    const xml = new TextDecoder().decode(new Uint8Array(XLSX.CFB.find(archive, "/xl/worksheets/sheet9.xml").content));
    expect(xml).toContain('orientation="landscape"');
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain("<tabColor");
    expect(saved.Workbook?.Names).toEqual(expect.arrayContaining([
      expect.objectContaining({ Name: "_xlnm.Print_Titles", Sheet: 8, Ref: "'ANALISIS AI'!$1:$4" }),
    ]));
  });
});
