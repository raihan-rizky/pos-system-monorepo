import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssistantLauncher } from "@/features/ai-assistant/components/AssistantLauncher";
import type { FinancialAnalysisStatus, WeeklyFinancialReview } from "../contracts";
import { ChartReviewDetails } from "../components/ChartFinancialAnalysis";
import { DirectionText, FinancialStatusBadge } from "../components/FinancialReviewFinding";
import { WeeklyReviewContent, WeeklyReviewInAssistant } from "../components/WeeklyFinancialReview";

const weekly: WeeklyFinancialReview = {
  id: "review-1",
  dateFrom: "2026-10-12",
  dateTo: "2026-11-29",
  generatedAt: "2026-11-30T00:00:00.000Z",
  conclusion: { status: "attention", bullets: ["Laba menguat, tetapi kas turun 5%.", "Cek tagihan pemasok."] },
  areas: {
    profitability: { status: "improving", bullets: ["Laba kotor naik 14,3%."] },
    cashFlow: { status: "attention", bullets: ["Kas bersih turun Rp9 jt."] },
    balances: { status: "stable", bullets: ["Piutang relatif stabil."] },
  },
  weeks: [
    ["2026-10-12", "2026-10-18"], ["2026-10-19", "2026-10-25"], ["2026-10-26", "2026-11-01"],
    ["2026-11-02", "2026-11-08"], ["2026-11-09", "2026-11-15"], ["2026-11-16", "2026-11-22"],
    ["2026-11-23", "2026-11-29"],
  ].map(([dateFrom, dateTo], index) => ({
    dateFrom: dateFrom!, dateTo: dateTo!, grossProfit: index * 1_000_000,
    netCash: index === 6 ? -8_000_000 : 1_000_000, receivables: index === 3 ? null : 39_600_000, payables: 25_700_000,
  })),
};

describe("financial review presentation", () => {
  it.each<[FinancialAnalysisStatus, string, string]>([
    ["improving", "Membaik", "trending-up"],
    ["stable", "Stabil", "minus"],
    ["mixed", "Sinyal Campuran", "arrow-left-right"],
    ["attention", "Perlu Perhatian", "triangle-alert"],
    ["limited", "Data Terbatas", "info"],
  ])("gives %s its own written status and icon", (status, label, icon) => {
    const html = renderToStaticMarkup(<FinancialStatusBadge status={status} />);
    expect(html).toContain(label);
    expect(html).toContain(`lucide-${icon}`);
  });

  it("emphasizes adjacent amounts without interpreting model text as markup", () => {
    const html = renderToStaticMarkup(<DirectionText text={"HPP turun Rp9 jt, laba naik 14,3%. Menaikkan & <b>cek</b>"} />);
    expect(html).toContain('data-direction="down">turun Rp9 jt</strong>');
    expect(html).toContain('data-direction="up">naik 14,3%</strong>');
    expect(html).toContain("Menaikkan &amp; &lt;b&gt;cek&lt;/b&gt;");
  });

  it("shows the shared conclusion, three areas and seven native week choices when deep linked", () => {
    const report = renderToStaticMarkup(<WeeklyReviewContent review={weekly} requestedArea="cashFlow" />);
    const assistant = renderToStaticMarkup(<WeeklyReviewInAssistant review={weekly} />);

    for (const html of [report, assistant]) {
      expect(html).toContain("Ringkasan Keuangan 7 Minggu");
      expect(html).toContain("Laba ");
      expect(html).toContain("turun 5%");
      expect(html).toContain("Perlu Perhatian");
      expect(html).toContain("Profitabilitas");
      expect(html).toContain("Arus Kas");
      expect(html).toContain("Piutang &amp; Utang");
    }

    expect(report.match(/type="radio"/g)).toHaveLength(7);
    const selectedWeek = report.match(/<input[^>]*checked=""[^>]*>/)?.[0];
    expect(selectedWeek).toContain('value="2026-11-23"');
    expect(report).toContain("Arus kas bersih");
    expect(report).toContain("Tutup analisis grafik");
    for (const area of ["profitability", "cashFlow", "balances"]) {
      expect(assistant).toContain(`/financial-report?analysis=weekly&amp;area=${area}`);
    }
  });

  it("keeps a saved chart result visible after failed regeneration", () => {
    const html = renderToStaticMarkup(<ChartReviewDetails
      range={weekly}
      analysis={{ ...weekly, id: "manual-1", ...weekly.areas.profitability }}
      canGenerate={true}
      generationFailed={true}
    />);
    expect(html).toContain("Analisis ulang");
    expect(html).toContain("Laba kotor ");
    expect(html).toContain("Gagal membuat analisis");
    expect(html).toContain("Tersimpan");
  });

  it("shows distinct loading, empty and denied states for the saved chart", () => {
    const loading = renderToStaticMarkup(<ChartReviewDetails range={weekly} loading />);
    const empty = renderToStaticMarkup(<ChartReviewDetails range={weekly} canGenerate />);
    const denied = renderToStaticMarkup(<ChartReviewDetails range={weekly} denied />);
    expect(loading).toContain("Memuat analisis tersimpan");
    expect(empty).toContain("Belum ada analisis tersimpan");
    expect(empty).toContain("Buat analisis");
    expect(denied).toContain("Akses analisis grafik belum diizinkan");
    expect(denied).not.toContain("Buat analisis");
  });

  it("shows general and weekly unread indicators separately", () => {
    const html = renderToStaticMarkup(<AssistantLauncher
      open={false} chatId="pak-teladan" generalUnread={32} weeklyUnread
      onToggle={() => {}} onShowWeekly={() => {}}
    />);
    expect(html).toContain('aria-label="32 notifikasi belum dibaca"');
    expect(html).toContain('aria-label="Buka ringkasan keuangan, 1 belum dibaca"');
    expect(html).toContain('width="24" height="24"');
    expect(html.match(/<button[^>]*>/g)).toHaveLength(2);
  });
});

it("shows the current seven-day title and full prior dates for a scoped weekly review", () => {
  const comparison = { dateFrom: "2026-11-23", dateTo: "2026-11-29" };
  const current = { dateFrom: "2026-11-30", dateTo: "2026-12-06" };
  const point = { grossProfit: 100, netCash: 10, receivables: 20, payables: 30 };
  const review = { ...weekly, ...current, comparison, weeks: [{ ...comparison, ...point }, { ...current, ...point }] };
  const html = renderToStaticMarkup(<WeeklyReviewContent review={review} />);
  expect(html).toContain("Analisis Keuangan 7 Hari");
  expect(html).toMatch(/Pembanding[^<]*23[^<]*29 Nov/);
});
