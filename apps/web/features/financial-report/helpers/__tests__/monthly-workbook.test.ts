import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx-js-style";
import { buildMonthlyWorkbook, monthlySheetNames, serializeMonthlyWorkbook } from "../monthly-workbook";
import type { MonthlyFinancialReport } from "../monthly-report-types";
import * as contentColors from "../monthly-workbook-content";
import sharedTheme from "@pos/config/tailwind.config";
import tailwindColors from "tailwindcss/colors";

function report(): MonthlyFinancialReport {
  return {
    year: 2026, month: 9, from: "2026-09-01", to: "2026-09-30",
    income: [
      { id: "sale-1", date: "2026-09-01", reference: "INV-CONTOH", description: "=SUM(A1:A2)", amounts: { CETAK: 100, PLAT: 20, STEMPEL: 10, SPANDUK: 40, ATK: 50, PRINT: 60, UNMAPPED: 7.25 } },
      { id: "sale-2", date: "2026-09-30", reference: "INV-DUA", description: "Pesanan contoh", amounts: { CETAK: 0, PLAT: 0, STEMPEL: 0, SPANDUK: 0, ATK: 12.35, PRINT: 0, UNMAPPED: 0 } },
    ],
    expenses: [
      { id: "e1", date: "2026-09-01", description: "=HYPERLINK(\"https://example.invalid\")", amount: 30.1, group: "OTHER" },
      { id: "e2", date: "2026-09-01", description: "Gaji tercatat", amount: 40, group: "SALARY" },
      { id: "e3", date: "2026-09-30", description: "Belanja kertas", amount: 15.5, group: "CETAK_PLAT", purchase: { reference: "PB-CONTOH", method: "GIRO", dueDate: "2026-10-02", supplier: "Supplier contoh" } },
    ],
    receivables: [{ id: "r1", date: "2026-09-15", dueDate: "2026-10-15", reference: "INV-PIUTANG", description: "Pekerjaan contoh", customer: "Pelanggan contoh", amount: 90.75 }],
    inventoryBalance: null, supplierDebtBalance: null, warnings: ["Data contoh untuk pengujian."],
  };
}

function archiveText(bytes: Uint8Array, path: string): string {
  const archive = XLSX.CFB.read(bytes, { type: "array" });
  const entry = XLSX.CFB.find(archive, `/${path}`);
  expect(entry, path).toBeTruthy();
  return new TextDecoder().decode(new Uint8Array(entry.content));
}

describe("monthly workbook", () => {
  it("appends the guide and saved AI analysis after the seven ordered reports and rejects invalid months", () => {
    expect(monthlySheetNames(9)).toEqual(["LAP KEU", "BERSIH", "SEPTEMBER", "RC SEPTEMBER", "RP SEPTEMBER", "PENGELUARAN BELANJA", "PIUTANG & HUTANG", "PANDUAN", "ANALISIS AI"]);
    expect(monthlySheetNames(8)[2]).toBe("AGUSTUS");
    expect(() => monthlySheetNames(0)).toThrow();
    expect(() => monthlySheetNames(13)).toThrow();
    expect(() => monthlySheetNames(1.5)).toThrow();
    const wb = buildMonthlyWorkbook(report());
    expect(wb.SheetNames).toEqual(monthlySheetNames(9));
    expect(wb.SheetNames.join(" ")).not.toMatch(/NON TELADAN|GAJI/);
  });

  it("keeps unavailable balances blank while guarding dependent formulas", () => {
    const ws = buildMonthlyWorkbook(report()).Sheets["LAP KEU"];
    expect(ws.D8.v).toBe("");
    expect(ws.D8.f).toBeUndefined();
    expect(ws.D8.c?.[0].t).toMatch(/belum tersedia/i);
    expect(ws.D17.v).toBe("");
    expect(ws.D17.c?.[0].t).toMatch(/belum tersedia/i);
    expect(ws.F11.f).toContain("ISNUMBER(D8)");
    expect(ws.F11.v).toBe("");
    expect(ws.G21.v).toBe("");
    expect(ws.D32.v).toBe("");
    expect(ws.G29.f).toBe("E24-E26");
    expect(ws.G29.v).toBe(214);
    expect(ws["!protect"]).toBeUndefined();
  });

  it("links details and summaries with numeric caches and exposes unclassified receipts", () => {
    const wb = buildMonthlyWorkbook(report());
    const rc = wb.Sheets["RC SEPTEMBER"];
    expect(rc.H5.v).toBe("Perlu pemetaan");
    expect(rc.I7.f).toBe("SUM(B7:H7)");
    expect(rc.I7.v).toBe(287.25);
    expect(rc.A7.c?.[0].t).toContain("INV-CONTOH");
    const net = wb.Sheets.BERSIH;
    expect(net.F24.v).toBe(299.6);
    expect(net.F25.v).toBe(85.6);
    expect(net.F27.v).toBe(214);
    expect(net.F32.v).toBe(90.75);
    expect(net.F34.v).toBe("");
    const daily = wb.Sheets.SEPTEMBER;
    expect(daily.A9.z).toBe("dd/mm/yyyy");
    expect(daily.B9.f).toContain("SUMIF");
    expect(daily.B9.v).toBe(100);
    expect(daily.K9.v).toBe(30.1);
    expect(daily.L9.v).toBe(40);
    expect(daily.B10.v).toBe(0);
    expect(daily.F38.v).toBe(12.35);
    expect(daily.H38.v).toBe(15.5);
    expect(daily["!ref"]).not.toContain("1890");
  });

  it("adds colored daily subtotal rows without double-counting monthly totals", () => {
    const data = report();
    data.income.push({
      id: "sale-1b",
      date: "2026-09-01",
      reference: "INV-TIGA",
      description: "Penerimaan tambahan",
      amounts: { CETAK: 5, PLAT: 3, STEMPEL: 2, SPANDUK: 1, ATK: 4, PRINT: 6, UNMAPPED: 7 },
    });

    const wb = buildMonthlyWorkbook(data);
    const rc = wb.Sheets["RC SEPTEMBER"];
    expect(rc.A9.v).toBe("TOTAL HARIAN");
    expect(rc.A10.v).toBeTypeOf("number");
    expect(rc.A11.v).toBe("TOTAL HARIAN");
    expect(rc.A13.v).toBe("TOTAL PENDAPATAN");
    const dailyTotals = { B: 105, C: 23, D: 12, E: 41, F: 54, G: 66, H: 14.25, I: 315.25 };
    for (const [column, total] of Object.entries(dailyTotals)) {
      expect(rc[`${column}9`].f).toBe(`SUM(${column}7:${column}8)`);
      expect(rc[`${column}9`].v).toBe(total);
    }
    const monthlyTotals = { B: 105, C: 23, D: 12, E: 41, F: 66.35, G: 66, H: 14.25, I: 327.6 };
    for (const [column, total] of Object.entries(monthlyTotals)) {
      expect(rc[`${column}13`].f).toBe(`SUMIF(A7:A11,">0",${column}7:${column}11)`);
      expect(rc[`${column}13`].v).toBe(total);
    }

    for (const column of "ABCDEFGHI") {
      const cell = rc[`${column}9`];
      expect(cell.s.fill.fgColor.rgb).toBe("DFF3ED");
      expect(cell.s.font.color.rgb).toBe("14564F");
      expect(cell.s.border.top.color.rgb).toBe("15816F");
    }

    expect(wb.Sheets.SEPTEMBER.B9.v).toBe(105);
    expect(wb.Sheets.SEPTEMBER.F38.v).toBe(12.35);
  });

  it("retains salary expense, counts purchases once, and keeps input-like text as strings", () => {
    const wb = buildMonthlyWorkbook(report());
    const expense = wb.Sheets["RP SEPTEMBER"];
    expect(expense.B7.t).toBe("s");
    expect(expense.B7.f).toBeUndefined();
    expect(expense.B7.v).toContain("=HYPERLINK");
    expect(expense.E8.v).toBe(40);
    expect(expense.D8.v).toBe(0);
    expect(expense.F8.v).toBe(40);
    expect(wb.Sheets.BERSIH.F25.v).toBe(85.6);
  });

  it("handles empty months and current months without phantom rows or absent totals", () => {
    const data = { ...report(), to: "2026-09-04", income: [], expenses: [], receivables: [], warnings: [] };
    const wb = buildMonthlyWorkbook(data);
    expect(wb.Sheets.BERSIH.F24.v).toBe(0);
    expect(wb.Sheets.BERSIH.F25.v).toBe(0);
    expect(wb.Sheets.SEPTEMBER.A12.v).toBeTypeOf("number");
    expect(wb.Sheets.SEPTEMBER.A13.v).toBe("TOTAL");
    expect(wb.Sheets["RC SEPTEMBER"].A9.v).toBe("TOTAL PENDAPATAN");
    expect(wb.Sheets["LAP KEU"].D9.v).toBe(0);
  });

  it("keeps long invoice descriptions visible and repeats neutral purchase headings", () => {
    const data = report();
    data.receivables[0].description = "Pekerjaan cetak dengan spesifikasi dan daftar produk yang panjang. ".repeat(8);
    const wb = buildMonthlyWorkbook(data);
    expect(wb.Sheets["PIUTANG & HUTANG"]["!rows"]?.[6].hpt).toBeGreaterThan(100);
    const purchasePrint = wb.Workbook?.Names?.find(name => name.Sheet === 5 && name.Name === "_xlnm.Print_Titles");
    expect(purchasePrint?.Ref).toBe("'PENGELUARAN BELANJA'!$1:$5");
    expect(wb.Sheets["PENGELUARAN BELANJA"].A5.v).toBe("No");
  });

  it("provides explicit light backgrounds for empty and numeric report cells", () => {
    const wb = buildMonthlyWorkbook(report());
    expect(wb.Sheets["LAP KEU"].A1.s.fill.fgColor.rgb).toBe("FFFFFF");
    expect(wb.Sheets.SEPTEMBER.B9.s.fill.fgColor.rgb).toBe("F0F7FF");
  });

  it("uses the website brand, accent, surfaces and financial status palettes throughout the content", () => {
    const colors = sharedTheme.theme!.extend!.colors as Record<string, Record<string, string>>;
    const allowed = new Set([
      "FFFFFF",
      "DFF3ED",
      "14564F",
      "15816F",
      ...Object.values(colors).flatMap(scale => Object.values(scale).map(hex => hex.slice(1).toUpperCase())),
      ...[tailwindColors.emerald, tailwindColors.amber, tailwindColors.red].flatMap(scale => Object.values(scale).map(hex => hex.slice(1).toUpperCase())),
    ]);
    const workbook = buildMonthlyWorkbook(report());
    for (const name of workbook.SheetNames) {
      for (const [address, cell] of Object.entries(workbook.Sheets[name])) {
        if (address.startsWith("!")) continue;
        const rgbValues = JSON.stringify(cell.s).matchAll(/"rgb":"([A-F0-9]{6})"/g);
        for (const [, rgb] of rgbValues) expect(allowed.has(rgb), `${name}!${address}: #${rgb}`).toBe(true);
      }
    }
    expect(workbook.Sheets["LAP KEU"].A2.s.fill.fgColor.rgb).toBe(colors.brand[700].slice(1).toUpperCase());
    expect(workbook.Sheets["LAP KEU"].E26.s.fill.fgColor.rgb).toBe(colors.accent[100].slice(1).toUpperCase());
  });

  it("colors data cells within every sheet by category and financial role", () => {
    const wb = buildMonthlyWorkbook(report());
    const probes: Record<string, string[]> = {
      "LAP KEU": ["D8", "D9", "D13", "D17", "E24", "E26"],
      BERSIH: ["B13", "C13", "D13", "E13", "J13", "F24", "F25"],
      SEPTEMBER: ["B9", "C9", "D9", "E9", "F9", "G9", "L9"],
      "RC SEPTEMBER": ["B7", "C7", "D7", "E7", "F7", "G7", "H7"],
      "RP SEPTEMBER": ["A7", "D7", "E7", "F7", "G7"],
      "PENGELUARAN BELANJA": ["B9", "C9", "D9", "E9"],
      "PIUTANG & HUTANG": ["B7", "C7", "D7", "G7"],
    };
    for (const [name, cells] of Object.entries(probes)) {
      const colors = cells.map(cell => wb.Sheets[name][cell].s.fill.fgColor.rgb);
      expect(new Set(colors).size, name).toBeGreaterThanOrEqual(4);
      expect(colors, name).not.toContain("FFFFFF");
    }
    const daily = wb.Sheets.SEPTEMBER;
    expect(daily.B5.s.fill.fgColor.rgb).not.toBe(daily.H5.s.fill.fgColor.rgb);
    expect(daily.B7.s.fill.fgColor.rgb).not.toBe(daily.C7.s.fill.fgColor.rgb);
    expect(daily.B9.s.fill.fgColor.rgb).not.toBe(daily.B10.s.fill.fgColor.rgb);
    expect(daily.B9.s.fill.fgColor.rgb).toBe(wb.Sheets["RC SEPTEMBER"].B7.s.fill.fgColor.rgb);
    expect(wb.Sheets["RP SEPTEMBER"].E7.s.fill.fgColor.rgb).toBe(daily.L9.s.fill.fgColor.rgb);
    expect(wb.Sheets["PENGELUARAN BELANJA"].A7.s.fill.fgColor.rgb).not.toBe(wb.Sheets["PENGELUARAN BELANJA"].A13.s.fill.fgColor.rgb);
    expect(wb.Sheets["PIUTANG & HUTANG"].A12.s.fill.fgColor.rgb).not.toBe(wb.Sheets["PIUTANG & HUTANG"].A1.s.fill.fgColor.rgb);
    expect(wb.Sheets["LAP KEU"].D8.v).toBe("");
    expect(wb.Sheets["LAP KEU"].D17.v).toBe("");
    expect(wb.Sheets.BERSIH.F27.f).toBe("F24-F25");
  });

  it("changes only styles while preserving every cell, merge, dimension and print definition", () => {
    const original = contentColors.colorMonthlyWorkbookContent;
    const withoutStyles = (workbook: XLSX.WorkBook) => JSON.parse(JSON.stringify(workbook, (key, value) => key === "s" && value?.fill ? undefined : value));
    const spy = vi.spyOn(contentColors, "colorMonthlyWorkbookContent").mockImplementation((workbook, layout) => {
      const before = withoutStyles(workbook);
      original(workbook, layout);
      expect(withoutStyles(workbook)).toEqual(before);
    });
    try {
      buildMonthlyWorkbook(report());
      const empty = { ...report(), month: 2, from: "2026-02-01", to: "2026-02-28", income: [], expenses: [], receivables: [] };
      buildMonthlyWorkbook(empty);
      const extraMethod = report();
      extraMethod.expenses[2].purchase!.method = "TUNAI";
      buildMonthlyWorkbook(extraMethod);
      expect(spy).toHaveBeenCalledTimes(3);
    } finally {
      spy.mockRestore();
    }
  });

  it("gives every sheet a distinct readable theme without moving existing tables", () => {
    const wb = buildMonthlyWorkbook(report());
    const titles = wb.SheetNames.slice(0, 7).map(name => wb.Sheets[name].A2.s.fill.fgColor.rgb);
    expect(new Set(titles).size).toBe(7);
    for (const name of wb.SheetNames.slice(0, 7)) {
      const ws = wb.Sheets[name];
      expect(ws.A2.s.font.color.rgb).toBe("FFFFFF");
      expect(ws[name === "SEPTEMBER" ? "A8" : "A6"].v).not.toBe("");
      expect(ws[name === "SEPTEMBER" ? "A8" : "A6"].f).toBeTruthy();
    }
    expect(wb.Sheets["RC SEPTEMBER"].A7.v).toBeTypeOf("number");
    expect(wb.Sheets["RP SEPTEMBER"].F7.v).toBe(30.1);
    expect(wb.Sheets["PENGELUARAN BELANJA"].A7.v).toBe("VIA GIRO");
    expect(wb.Sheets["LAP KEU"].D8.v).toBe("");
    expect(wb.Sheets["LAP KEU"].D8.s.fill.fgColor.rgb).not.toBe("FEF3C7");
  });

  it("summarizes actual cash, mapping, salary, purchases and unavailable debt in existing spaces", () => {
    const wb = buildMonthlyWorkbook(report());
    expect(wb.Sheets["LAP KEU"].A6.v).toContain("Surplus kas");
    expect(wb.Sheets.BERSIH.A6.v).toContain("71.4%");
    expect(wb.Sheets.SEPTEMBER.A8.v).toContain("7.25");
    expect(wb.Sheets["RC SEPTEMBER"].A6.v).toContain("2 penerimaan");
    expect(wb.Sheets["RP SEPTEMBER"].A6.v).toContain("40.00");
    expect(wb.Sheets["PENGELUARAN BELANJA"].A6.v).toContain("15.50");
    expect(wb.Sheets["PIUTANG & HUTANG"].A6.v).toContain("Hutang belum tersedia");
    expect(wb.Sheets["PENGELUARAN BELANJA"].A6.f).toContain("E10");
    const empty = buildMonthlyWorkbook({ ...report(), income: [], expenses: [], receivables: [] });
    expect(empty.Sheets.BERSIH.A6.v).toContain("Belum ada penerimaan");
    expect(empty.Sheets["RC SEPTEMBER"].A6.v).toContain("0 penerimaan");
    expect(empty.Sheets["RP SEPTEMBER"].A6.v).toContain("0 pengeluaran");
    expect(empty.Sheets["PIUTANG & HUTANG"].A6.v).toContain("0 nota piutang");
    const deficit = buildMonthlyWorkbook({ ...report(), income: [] });
    expect(deficit.Sheets["LAP KEU"].A6.v).toContain("Defisit kas");
    expect(deficit.Sheets.BERSIH.F27.v).toBe(-85.6);
  });

  it("colors all seven Excel tabs and never freezes a side column", () => {
    const bytes = serializeMonthlyWorkbook(report());
    const colors: string[] = [];
    for (let index = 1; index <= 7; index++) {
      const xml = archiveText(bytes, `xl/worksheets/sheet${index}.xml`);
      expect(xml).not.toMatch(/xSplit=|bottomRight|topLeftCell="B/);
      const color = xml.match(/<tabColor rgb="FF([A-F0-9]{6})"\/>/)?.[1];
      expect(color).toBeTruthy();
      colors.push(color!);
      expect(xml.indexOf("<tabColor")).toBeLessThan(xml.indexOf("<pageSetUpPr"));
      if (index > 2) expect(xml).toContain('activePane="bottomLeft"');
    }
    expect(new Set(colors).size).toBe(7);
  });

  it("serializes real XLSX formulas, stable print ranges, frozen headers and auto recalculation", () => {
    const bytes = serializeMonthlyWorkbook(report());
    const wb = XLSX.read(bytes, { type: "array", cellFormula: true, cellNF: true });
    expect(wb.SheetNames).toEqual(monthlySheetNames(9));
    expect(wb.Sheets["LAP KEU"].D8.v ?? "").toBe("");
    expect(wb.Sheets.BERSIH.F27.v).toBe(214);
    expect(wb.Sheets.BERSIH.F27.f).toBe("F24-F25");
    const xml = archiveText(bytes, "xl/worksheets/sheet3.xml");
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain('topLeftCell="A9"');
    expect(xml).toContain('showGridLines="0"');
    expect(xml).toContain('orientation="landscape"');
    expect(xml).toContain('fitToHeight="0"');
    expect(xml).toContain('fitToWidth="1"');
    expect(xml.indexOf("<headerFooter>")).toBeLessThan(xml.indexOf("<ignoredErrors>"));
    const commentedXml = archiveText(bytes, "xl/worksheets/sheet1.xml");
    expect(commentedXml.indexOf("<headerFooter>")).toBeLessThan(commentedXml.indexOf("<legacyDrawing"));
    const workbook = archiveText(bytes, "xl/workbook.xml");
    expect(workbook).toContain('fullCalcOnLoad="1"');
    expect(workbook).toContain('_xlnm.Print_Area');
    expect(workbook).toContain('_xlnm.Print_Titles');
    expect(workbook).not.toContain("#REF!");
    expect(archiveText(bytes, "xl/worksheets/sheet5.xml")).not.toContain("<f>HYPERLINK");
  });

  it("exports guide shortcuts to the actual editable inputs even when the debt section moves", () => {
    for (const receivables of [[], report().receivables, Array.from({ length: 5 }, (_, i) => ({ ...report().receivables[0], id: `r${i}` }))]) {
      const wb = XLSX.read(serializeMonthlyWorkbook({ ...report(), receivables }), { type: "array", cellStyles: true });
      const guide = wb.Sheets.PANDUAN;
      expect(guide, "Panduan must be included in the downloaded workbook").toBeDefined();
      const links = Object.entries(guide).filter(([key, cell]) => !key.startsWith("!") && cell.l).map(([, cell]) => cell.l.Target);
      expect(links).toContain("#'LAP KEU'!D8");
      expect(links).toContain("#'LAP KEU'!D17");
      const debtRow = receivables.length === 5 ? 18 : 14;
      expect(links).toContain(`#'PIUTANG & HUTANG'!D${debtRow}`);
      for (const target of ["#'LAP KEU'!D8", "#'LAP KEU'!D17", `#'PIUTANG & HUTANG'!D${debtRow}`]) {
        const [, sheet, cell] = target.match(/^#'(.+)'!(.+)$/)!;
        expect(wb.Sheets[sheet][cell].f).toBeUndefined();
        expect(wb.Sheets[sheet][cell].v ?? "").toBe("");
      }
    }
  });

  it("prints a colorful guide with internal links and leaves its side columns unfrozen", () => {
    const bytes = serializeMonthlyWorkbook(report());
    const wb = buildMonthlyWorkbook(report());
    expect(wb.SheetNames[7]).toBe("PANDUAN");
    const guide = wb.Sheets.PANDUAN;
    expect(guide).toBeDefined();
    expect(guide.A2.s.fill.fgColor.rgb).toBe("0160A1");
    const fills = Object.entries(guide).filter(([key]) => !key.startsWith("!")).map(([, cell]) => cell.s?.fill?.fgColor?.rgb);
    expect(fills).toEqual(expect.arrayContaining(["FEF3C7", "D1FAE5", "FFEED4", "E0EFFE"]));
    const xml = archiveText(bytes, "xl/worksheets/sheet8.xml");
    expect(xml).toContain('orientation="landscape"');
    expect(xml).not.toMatch(/xSplit=|<pane /);
    expect(xml).toContain("<hyperlink ");
    const definitions = archiveText(bytes, "xl/workbook.xml");
    const reopened = XLSX.read(bytes, { type: "array" });
    expect(reopened.Workbook?.Names).toContainEqual({ Name: "_xlnm.Print_Area", Sheet: 7, Ref: "'PANDUAN'!$A$1:$L$74" });
    expect(definitions).not.toContain("#REF!");
  });
});
