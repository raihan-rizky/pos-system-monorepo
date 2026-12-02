import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MonthlyReviewPanel } from "../components/MonthlyFinancialReview";
import { CURRENT_MONTHLY_AREAS, MONTHLY_AREAS, type CurrentMonthlyFindings, type MonthlyFindings, type MonthlyReview } from "../monthly-contracts";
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
    areas: Object.fromEntries(MONTHLY_AREAS.map(area => [area, { status: "limited", points: ["Temuan pertama.", "Temuan kedua."] }])) as MonthlyFindings["areas"],
    advice: ["Cek data HPP untuk {{grossProfit}}."],
  },
};
const query: ReturnType<typeof useMonthlyFinancialAnalysis> = {
  scope: ["store", "owner", "OWNER", "rbac"],
  historyReview: undefined, newer: false, older: false, goNewer: vi.fn(), goOlder: vi.fn(),
  changes: undefined,
  allowed: true, canGenerate: true, review, unread: false, loading: false, failed: false, generating: false,
  generationFailed: false, generationStatus: null, retry: vi.fn(), generate: vi.fn(), markRead: vi.fn(),
};

it("shows saved customer figures and inline page controls while retrying the summary", () => {
  const fallback: MonthlyReview = {
    version: 2, id: "fallback", generatedAt: review.generatedAt, dateFrom: review.dateFrom, dateTo: review.dateTo,
    metrics: {
      customerCount: { label: "Pelanggan bertransaksi", unit: "count", value: 12 },
      repeatCustomerRate: { label: "Pelanggan beli ulang", unit: "percent", value: 25 },
    },
    points: review.points, findings: null, summaryStatus: "retrying",
  };
  const html = renderToStaticMarkup(<MonthlyReviewPanel query={{ ...query, review: fallback, older: true }} />);
  expect(html).toContain("Ringkasan AI sedang dicoba ulang");
  expect(html).toContain("Pelanggan beli ulang");
  expect(html).toContain("Lebih baru");
  expect(html).toContain("Lebih lama");
  expect(html).not.toContain("Profitabilitas");
});

it("shows only the selected result and its timestamp when browsing across months", () => {
  const archived = {
    ...review, dateFrom: "2026-10-01", dateTo: "2026-10-31", generatedAt: "2026-11-01T00:00:00.000Z",
    metrics: { grossProfit: { label: "Laba kotor parsial", unit: "IDR" as const, value: 1_250_000 } },
  };
  const html = renderToStaticMarkup(<MonthlyReviewPanel query={{ ...query, historyReview: archived, newer: true }} />);
  expect(html).toContain("2026-11-01T00:00:00.000Z");
  expect(html).toMatch(/1\.250\.000/);
  expect(html).not.toMatch(/29\.400\.000/);
  expect(html).not.toContain(review.generatedAt);
});

describe("monthly financial analysis presentation", () => {
  it.each(["report", "chat"] as const)("shows all areas and grounded popup triggers in %s", surface => {
    const html = renderToStaticMarkup(<MonthlyReviewPanel query={query} surface={surface} />);
    expect(html).toContain("Analisis Keuangan Bulan Ini");
    expect(html).toContain("Saran buat kamu");
    expect(html).toContain("Sebagian penjualan ATK belum punya HPP atau rincian item");
    expect(html).toContain("aria-haspopup=\"dialog\"");
    expect(html).toMatch(/29\.400\.000/);
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(6);
    expect(html).not.toMatch(/pointLayer/);
    for (const scope of [
      "ATK dengan HPP", "Semua Kategori + Pemasukan Manual", "Pengeluaran Tercatat",
      "Kas Masuk &amp; Kas Keluar", "Piutang Pelanggan &amp; Utang Pemasok",
    ]) expect(html).toContain(scope);
    expect(html.match(/<li>Temuan pertama/g)).toHaveLength(5);
    expect(html.match(/<li>Temuan kedua/g)).toHaveLength(5);
    for (const area of MONTHLY_AREAS) expect(html).toContain(`data-area="${area}"`);
  });

  it("keeps the saved result visible on failure and hides the button for readers", () => {
    const html = renderToStaticMarkup(<MonthlyReviewPanel query={{ ...query, canGenerate: false, generationFailed: true }} />);
    expect(html).toContain("Hasil terakhir tetap bisa dibuka");
    expect(html).not.toContain("Analisis AI Keseluruhan");
  });

  it("renders two findings and both badges in each of the six current areas", () => {
    const current: MonthlyReview = {
      id: review.id, revisionId: "revision", dateFrom: review.dateFrom, dateTo: review.dateTo, generatedAt: review.generatedAt,
      version: 2, points: review.points,
      metrics: { netCash: { label: "Arus kas bersih", value: -2_000_000, unit: "IDR" } },
      findings: {
        conclusion: { status: "attention", text: "Arus kas bulan ini {{netCash}}." },
        areas: Object.fromEntries(CURRENT_MONTHLY_AREAS.map(area => [area, { status: "limited", points: ["Temuan pertama.", "Temuan kedua."] }])) as CurrentMonthlyFindings["areas"],
        advice: [{ action: "Perketat pengeluaran", metric: "netCash", purpose: "menjaga saldo kas", icon: "wallet", priority: "high" }],
      },
    };
    const html = renderToStaticMarkup(<MonthlyReviewPanel query={{ ...query, review: current }} />);
    for (const area of CURRENT_MONTHLY_AREAS) expect(html).toContain(`data-area="${area}"`);
    expect(html).not.toContain('data-area="profitability"');
    expect(html.match(/<li>Temuan pertama/g)).toHaveLength(6);
    expect(html.match(/<li>Temuan kedua/g)).toHaveLength(6);
    expect(html.match(/Data terbatas/gi)).toHaveLength(6);
    expect(html).toContain("Nota dengan Pelanggan Terdaftar");
    expect(html).toContain("Nota Penjualan &amp; Sales Tercatat");
    expect(html).toContain("<strong>Perketat pengeluaran</strong>");
    expect(html).toContain('data-priority="high"');
    expect(html).toContain('data-money-tone="negative"');
  });
});

it("labels both periods using saved comparison dates even when the report spans more days", () => {
  const current = {
    ...review, version: 2 as const, dateFrom: "2026-12-01", dateTo: "2026-12-31",
    comparison: {
      current: { dateFrom: "2026-12-01", dateTo: "2026-12-30" },
      previous: { dateFrom: "2026-11-01", dateTo: "2026-11-30" },
    },
    findings: {
      conclusion: { status: "stable" as const, text: "Omzet tercatat {{revenue}}." },
      areas: Object.fromEntries(CURRENT_MONTHLY_AREAS.map(area => [
        area, { status: "limited", points: ["Data area belum lengkap."] },
      ])) as CurrentMonthlyFindings["areas"],
      advice: [],
    },
    metrics: { revenue: { value: 150, label: "Omzet", unit: "IDR" as const },
      revenueChange: { value: 5, label: "Perubahan omzet", unit: "percent" as const } },
  };
  const html = renderToStaticMarkup(<MonthlyReviewPanel query={{ ...query, review: current }} />);
  expect(html).toContain("31 Des");
  expect(html).toMatch(/Pembanding[^<]*30 Des[^<]*30 Nov/);
});
