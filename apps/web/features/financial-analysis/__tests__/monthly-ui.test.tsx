import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MonthlyReviewPanel } from "../components/MonthlyFinancialReview";
import { MONTHLY_AREAS, type MonthlyReview } from "../monthly-contracts";
import type { useMonthlyFinancialAnalysis } from "../use-monthly-financial-analysis";

const review: MonthlyReview = {
  id: "monthly-review",
  dateFrom: "2026-11-01", dateTo: "2026-11-30", generatedAt: "2026-11-30T05:00:00.000Z",
  metrics: { grossProfit: { value: 29_400_000, label: "Laba kotor parsial", unit: "IDR" } },
  points: [
    { dateFrom: "2026-11-01", dateTo: "2026-11-07", grossProfit: 9_000_000, netCash: null, receivables: null, payables: null },
    { dateFrom: "2026-11-29", dateTo: "2026-11-30", grossProfit: 29_400_000, netCash: null, receivables: null, payables: null },
  ],
  partialProfit: true,
  findings: {
    conclusion: { status: "attention", text: "Cek HPP dari laba kotor parsial {{grossProfit}}." },
    areas: Object.fromEntries(MONTHLY_AREAS.map(area => [area, { status: "limited", text: "Datanya masih terbatas." }])) as MonthlyReview["findings"]["areas"],
    advice: ["Cek data HPP untuk {{grossProfit}}."],
  },
};
const query: ReturnType<typeof useMonthlyFinancialAnalysis> = {
  scope: ["store", "owner", "OWNER", "rbac"],
  allowed: true, canGenerate: true, review, unread: false, loading: false, failed: false, generating: false,
  generationFailed: false, generationStatus: null, retry: vi.fn(), generate: vi.fn(), markRead: vi.fn(),
};

describe("monthly financial analysis presentation", () => {
  it.each(["report", "chat"] as const)("shows all areas and grounded popup triggers in %s", surface => {
    const html = renderToStaticMarkup(<MonthlyReviewPanel query={query} surface={surface} />);
    expect(html).toContain("Analisis Keuangan Bulan Ini");
    expect(html).toContain("Saran buat kamu");
    expect(html).toContain("HPP atau biaya belum lengkap");
    expect(html).toContain("aria-haspopup=\"dialog\"");
    expect(html).toMatch(/29\.400\.000/);
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(6);
    expect(html).not.toMatch(/pointLayer/);
    for (const area of MONTHLY_AREAS) expect(html).toContain(`data-area="${area}"`);
  });

  it("keeps the saved result visible on failure and hides the button for readers", () => {
    const html = renderToStaticMarkup(<MonthlyReviewPanel query={{ ...query, canGenerate: false, generationFailed: true }} />);
    expect(html).toContain("Hasil terakhir tetap bisa dibuka");
    expect(html).not.toContain("Analisis AI Keseluruhan");
  });
});
