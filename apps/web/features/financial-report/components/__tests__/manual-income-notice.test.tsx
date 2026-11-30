import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildFinancialReport } from "../../helpers/report-core";

const fixture = vi.hoisted(() => ({ report: undefined as unknown }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/providers/RoleProvider", () => ({ useRole: () => ({ role: "ADMIN", canAccess: () => true, canPerform: () => true }) }));
vi.mock("@/features/financial-report/hooks/useFinancialReport", () => ({ useFinancialReport: () => ({ data: fixture.report, isLoading: false, isFetching: false }) }));

import FinancialReportPage from "@/app/(main)/financial-report/page";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-02T03:00:00Z"));
});
afterEach(() => vi.useRealTimers());

it("explains which figures include manual income without mentioning HPP", () => {
  fixture.report = buildFinancialReport({ dateFrom: "2026-09-01", dateTo: "2026-09-02", transactions: [], shifts: [], manualIncome: [
    { id: "m1", occurredAt: new Date("2026-09-02T03:00:00Z"), category: "ATK", amount: 100 },
  ] });
  const html = renderToStaticMarkup(<FinancialReportPage />);
  expect(html).toContain("Pemasukan manual masuk omzet dan terkumpul");
  expect(html).not.toContain("Laba Kotor ATK");
  expect(html).toContain("Pemasukan manual");
  expect(html).toContain("1 pemasukan manual");
  expect(html).toContain("Lihat rincian angka");
  expect(html).toContain("Penjualan setelah diskon, sebelum pajak");
  expect(html).toContain("Pembayaran nota sebelum periode");
  expect(html).toContain("Tanggal nota &amp; pembayaran");
});

it("omits the HPP warning from the current report even when legacy item costs are missing", () => {
  const report = buildFinancialReport({ dateFrom: "2026-09-01", dateTo: "2026-09-02", transactions: [], shifts: [] });
  fixture.report = { ...report, summary: { ...report.summary, missingCostLineCount: 836 } };
  expect(renderToStaticMarkup(<FinancialReportPage />)).not.toContain("836 baris ATK belum punya HPP");
});

it("does not show the manual-income explanation when there is no manual income", () => {
  fixture.report = buildFinancialReport({ dateFrom: "2026-09-01", dateTo: "2026-09-02", transactions: [], shifts: [] });
  expect(renderToStaticMarkup(<FinancialReportPage />)).not.toContain("Pemasukan manual masuk omzet dan terkumpul");
});
