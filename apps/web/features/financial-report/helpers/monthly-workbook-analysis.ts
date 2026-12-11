import { utils, type CellObject, type WorkSheet } from "xlsx-js-style";
import {
  CURRENT_MONTHLY_AREAS, CURRENT_MONTHLY_AREA_METRICS, MONTHLY_ADVICE_PRIORITIES,
  MONTHLY_AREAS, MONTHLY_AREA_METRICS,
  type MonthlyArea, type MonthlyMetric, type MonthlyMetricKey, type MonthlyMetrics,
} from "@/features/financial-analysis/monthly-contracts";
import type { FinancialAnalysisStatus } from "@/features/financial-analysis/contracts";
import type { MonthlyFinancialReport } from "./monthly-report-types";
import { MONTHLY_CONTENT_PALETTES } from "./monthly-workbook-theme";

const AREAS: Record<MonthlyArea, string> = {
  customers: "Pelanggan", salesTeam: "Sales", profitability: "Profitabilitas",
  sales: "Penjualan & Pemasukan", expenses: "Pengeluaran", cashFlow: "Arus Kas", balances: "Piutang & Utang",
};
const AREA_METRICS = { ...MONTHLY_AREA_METRICS, ...CURRENT_MONTHLY_AREA_METRICS };
const STATUSES: Record<FinancialAnalysisStatus, string> = {
  improving: "Membaik", stable: "Stabil", mixed: "Sinyal Campuran", attention: "Perlu Perhatian", limited: "Data Terbatas",
};
const PRIORITIES = { high: "tinggi", medium: "sedang", low: "rendah" };
const FORMATS = {
  IDR: '"Rp" #,##0.00;[Red]("Rp" #,##0.00);"Rp" 0.00',
  percent: '0.0%;[Red](0.0%);0.0%',
  count: '#,##0',
};
const NUMBER = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const CURRENCY = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SAVED_TIME = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta",
});

function metricText(metric: MonthlyMetric): string {
  return metric.unit === "IDR" ? CURRENCY.format(metric.value)
    : `${NUMBER.format(metric.value)}${metric.unit === "percent" ? "%" : ""}`;
}

function findingText(text: string, metrics: MonthlyMetrics): string {
  return text.replace(/\{\{([A-Za-z]+)\}\}/g, (_, key: string) => {
    const metric = metrics[key as MonthlyMetricKey];
    return metric ? metricText(metric) : "Belum tersedia";
  });
}

/** A saved snapshot, never recalculated from the current financial report. */
export function buildMonthlyAnalysisSheet(report: MonthlyFinancialReport): WorkSheet {
  const { brand, surface, warning } = MONTHLY_CONTENT_PALETTES;
  const sheet: WorkSheet = {
    "!cols": [{ wch: 32 }, { wch: 22 }, { wch: 24 }, { wch: 28 }],
    "!rows": [], "!merges": [],
    "!margins": { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
  };
  let row = 0;

  function cell(column: number, value: string | number, options: { fill?: string; ink?: string; bold?: boolean; size?: number } = {}): CellObject {
    const entry: CellObject = {
      t: typeof value === "number" ? "n" : "s", v: value,
      s: {
        font: { name: "Calibri", sz: options.size ?? 11, bold: options.bold ?? false, color: { rgb: options.ink ?? surface.ink } },
        fill: { fgColor: { rgb: options.fill ?? "FFFFFF" } },
        alignment: { vertical: "center", horizontal: typeof value === "number" ? "right" : "left", wrapText: true },
      },
    };
    sheet[utils.encode_cell({ r: row, c: column })] = entry;
    return entry;
  }

  function line(value: string, options: { fill?: string; ink?: string; bold?: boolean; size?: number } = {}): void {
    for (let column = 0; column < 4; column++) cell(column, column ? "" : value, options);
    sheet["!merges"]!.push({ s: { r: row, c: 0 }, e: { r: row, c: 3 } });
    const lines = value.split("\n").reduce((total, part) => total + Math.max(1, Math.ceil(part.length / 84)), 0);
    sheet["!rows"]![row++] = { hpt: Math.min(409, Math.max(options.size ? options.size + 18 : 28, lines * 17 + 10)) };
  }

  function heading(value: string): void {
    sheet["!rows"]![row++] = { hpt: 12 };
    line(value, { fill: brand.head, ink: "FFFFFF", bold: true });
  }

  function metricRow(metric: MonthlyMetric): void {
    const style = { fill: brand.light };
    cell(0, metric.label, style); cell(1, "", style);
    const value = cell(2, metric.unit === "percent" ? metric.value / 100 : metric.value, { ...style, bold: true });
    value.z = FORMATS[metric.unit];
    cell(3, "", style);
    sheet["!merges"]!.push({ s: { r: row, c: 0 }, e: { r: row, c: 1 } }, { s: { r: row, c: 2 }, e: { r: row, c: 3 } });
    sheet["!rows"]![row++] = { hpt: Math.max(26, Math.ceil(metric.label.length / 44) * 17 + 10) };
  }

  const finish = () => { sheet["!ref"] = `A1:D${row}`; return sheet; };
  line("ANALISIS AI", { fill: brand.head, ink: "FFFFFF", bold: true, size: 18 });
  line(`Periode laporan: ${report.from} s.d. ${report.to} (WIB)`, { fill: brand.stripe });
  const analysis = report.aiAnalysis;
  if (!analysis || analysis.status !== "available") {
    const messages = {
      missing: "Analisis AI belum tersedia untuk bulan ini.",
      restricted: "Akses Analisis AI Keuangan belum tersedia untuk akun ini.",
      unavailable: "Analisis AI belum dapat dimuat. Silakan unduh ulang laporan nanti.",
    };
    heading("Status analisis");
    line(messages[analysis?.status ?? "missing"], { fill: warning.light });
    return finish();
  }

  const { review } = analysis;
  const render = (text: string) => findingText(text, review.metrics);
  line(`Periode analisis: ${review.dateFrom} s.d. ${review.dateTo} (WIB)`);
  line(`Tersimpan: ${SAVED_TIME.format(new Date(review.generatedAt))} WIB`);
  line("Angka AI berasal dari data saat analisis disimpan dan bisa berbeda dari laporan yang diekspor sekarang. Periksa periode analisis sebelum membandingkan angka.", { fill: warning.light });
  if (review.version === 2 && review.comparison) {
    const { current, previous } = review.comparison;
    line(`Pembanding: ${current.dateFrom} s.d. ${current.dateTo} dengan ${previous.dateFrom} s.d. ${previous.dateTo} (WIB).`);
  }
  if (review.version !== 2 && review.partialProfit) line("Laba parsial hanya mencakup biaya yang tercatat.", { fill: warning.light });
  heading(review.findings ? "Kesimpulan" : "Status ringkasan AI");
  if (review.findings) {
    line(STATUSES[review.findings.conclusion.status], { bold: true });
    line(render(review.findings.conclusion.text));
  } else {
    line(review.summaryStatus === "retrying"
      ? "Ringkasan AI sedang dicoba ulang. Angka terverifikasi sudah tersedia."
      : "Ringkasan AI belum tersedia. Angka terverifikasi sudah tersedia.", { fill: warning.light });
  }

  const findings: Partial<Record<MonthlyArea, { status: FinancialAnalysisStatus; points: string[] }>> | undefined = review.findings?.areas;
  for (const area of review.version === 2 ? CURRENT_MONTHLY_AREAS : MONTHLY_AREAS) {
    heading(AREAS[area]);
    const finding = findings?.[area];
    if (finding) {
      line(STATUSES[finding.status], { bold: true });
      for (const point of finding.points) line(render(point));
    }
    const metrics = AREA_METRICS[area].flatMap(key => review.metrics[key] ? [review.metrics[key]!] : []);
    if (!metrics.length) line("Angka pendukung belum tersedia.");
    for (const metric of metrics) metricRow(metric);
  }

  if (review.findings?.advice.length) {
    heading("Saran tindakan");
    if (review.version === 2) {
      const ordered = [...review.findings.advice].sort((a, b) => MONTHLY_ADVICE_PRIORITIES.indexOf(a.priority) - MONTHLY_ADVICE_PRIORITIES.indexOf(b.priority));
      ordered.forEach((advice, index) => {
        line(`${index + 1}. ${advice.action} · Prioritas ${PRIORITIES[advice.priority]}`, { bold: true });
        line(advice.purpose);
        const metric = review.metrics[advice.metric];
        if (metric) metricRow(metric);
      });
    } else {
      review.findings.advice.forEach((advice, index) => line(`${index + 1}. ${render(advice)}`));
    }
  }
  return finish();
}
