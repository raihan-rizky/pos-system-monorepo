"use client";

import React from "react";
import { Button } from "@pos/ui";
import { useRole } from "@/components/providers/RoleProvider";
import { DailyIncomeReport } from "@/features/financial-report/components/DailyIncomeReport";
import { DailyIncomeReceiptDialog } from "@/features/financial-report/components/DailyIncomeReceiptDialog";
import { DailyReportDialog } from "@/features/financial-report/components/DailyReportDialog";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  RefreshCw,
  Wallet,
  CheckCircle2,
  Users,
  Hourglass,
  AlertTriangle,
  CalendarRange,
  PackageX,
  ReceiptText,
} from "lucide-react";
import { formatRupiahPrecise } from "@/lib/utils";
import {
  buildFinancialReportRange,
  type FinancialReportPreset,
} from "@/features/financial-report/helpers/report-core";
import { useFinancialReport } from "@/features/financial-report/hooks/useFinancialReport";
import { KpiCard } from "@/features/financial-report/components/KpiCard";
import {
  FinancialReportDetails,
  type FinancialReportDetailFocus,
  type FinancialReportDetailKey,
} from "@/features/financial-report/components/FinancialReportDetails";
import { PaymentBreakdownCard } from "@/features/financial-report/components/PaymentBreakdownCard";
import { RankedListCard } from "@/features/financial-report/components/RankedListCard";
import { ShiftReconciliationCard } from "@/features/financial-report/components/ShiftReconciliationCard";
import { LossStokBreakdownCard } from "@/features/financial-report/components/LossStokBreakdownCard";
import { MonthlyFinancialReportSection } from "@/features/financial-analysis/components/MonthlyFinancialReview";
import { WeeklyFinancialReportSection } from "@/features/financial-analysis/components/WeeklyFinancialReview";
import { financialAnalysisLocation, type FinancialAnalysisLocation } from "@/features/financial-analysis/financial-analysis-client";

const ReportExportMenu = dynamic(
  () =>
    import("@/features/financial-report/components/ReportExportMenu").then(
      (module) => module.ReportExportMenu,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-10 w-24 rounded-xl bg-surface-100 animate-pulse" />
    ),
  },
);

const TrendChart = dynamic(
  () =>
    import("@/features/financial-report/components/TrendChart").then(
      (module) => module.TrendChart,
    ),
  {
    ssr: false,
    loading: () => (
      <section className="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm">
        <div className="h-[280px] rounded-xl bg-surface-100 animate-pulse" />
      </section>
    ),
  },
);

const PRESETS: Array<{ value: FinancialReportPreset; label: string }> = [
  { value: "today", label: "Hari ini" },
  { value: "7d", label: "7 hari" },
  { value: "30d", label: "30 hari" },
  { value: "month", label: "Bulan ini" },
];

function formatRange(dateFrom: string, dateTo: string): string {
  if (!dateFrom || !dateTo) return "";
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Jakarta",
    }).format(new Date(`${iso}T00:00:00+07:00`));
  if (dateFrom === dateTo) return fmt(dateFrom);
  return `${fmt(dateFrom)} – ${fmt(dateTo)}`;
}

const COUNT_FORMATTER = new Intl.NumberFormat("id-ID");
const PERCENT_FORMATTER = new Intl.NumberFormat("id-ID", { style: "percent", maximumFractionDigits: 1 });

function FinancialAnalysisRoute({ onNavigate }: { onNavigate: (location: FinancialAnalysisLocation | null) => void }) {
  const search = useSearchParams()?.toString() ?? "";
  React.useEffect(() => {
    onNavigate(financialAnalysisLocation(new URLSearchParams(search)));
  }, [onNavigate, search]);
  return null;
}

export default function FinancialReportPage() {
  const { role, canAccess, canPerform } = useRole();
  const [viewMode, setViewMode] = React.useState<"full" | "daily" | "sales">("full");
  const [analysisLocation, setAnalysisLocation] = React.useState<FinancialAnalysisLocation | null>(null);
  const navigateToAnalysis = React.useCallback((location: FinancialAnalysisLocation | null) => {
    setAnalysisLocation(location);
    if (location) setViewMode("full");
  }, []);
  if (!canAccess("/financial-report")) return <p className="p-6 text-sm text-surface-600">Akses Laporan Keuangan belum diizinkan.</p>;
  const canReadFullReport = canPerform("financial-report", "read");
  if (!canReadFullReport) return <DailyIncomeReport />;
  const owner = role === "OWNER";
  const currentView = (owner ? viewMode === "daily" : viewMode === "sales") ? "full" : viewMode;
  const views: Array<["full" | "daily" | "sales", string]> = [
    ["full", "Laporan Lengkap"],
    owner ? ["sales", "Lihat sebagai Sales"] : ["daily", "Pemasukan Harian"],
  ];
  return <div className="flex min-h-0 flex-1 flex-col">
    <React.Suspense fallback={null}><FinancialAnalysisRoute onNavigate={navigateToAnalysis} /></React.Suspense>
    <div className="border-b border-surface-200 bg-white px-4 py-3 md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Tampilan laporan" className="inline-flex flex-wrap gap-1 rounded-xl bg-surface-100 p-1">
          {views.map(([mode, label]) => <button key={mode} type="button" aria-pressed={currentView === mode} onClick={() => setViewMode(mode)} className={`min-h-10 rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${currentView === mode ? "bg-white text-brand-800 shadow-sm" : "text-surface-600 hover:bg-white hover:text-surface-900"}`}>{label}</button>)}
        </div>
        {currentView === "sales" && <p className="text-xs text-surface-600">Tampilan Sales mengikuti izin Sales yang diatur di Hak Akses.</p>}
      </div>
    </div>
    {currentView === "sales" ? <DailyIncomeReport previewSales fullReportPreview={exportAccess => <FullFinancialReport previewSales previewExportAccess={exportAccess} />} /> : currentView === "daily" ? <DailyIncomeReport /> : <FullFinancialReport analysisLocation={analysisLocation} />}
  </div>;
}

function FullFinancialReport({ previewSales = false, previewExportAccess = false, analysisLocation }: {
  previewSales?: boolean;
  previewExportAccess?: boolean;
  analysisLocation?: FinancialAnalysisLocation | null;
} = {}) {
  const { role, canPerform } = useRole();
  const canOpenDailyReport = canPerform("financial-report.daily-report", "read");
  const canOpenReceiptDetails = role === "OWNER" && !previewSales;
  const [receiptDate, setReceiptDate] = React.useState<string | null>(null);
  const initialRange = React.useMemo(
    () => buildFinancialReportRange("month"),
    [],
  );
  const [preset, setPreset] = React.useState<FinancialReportPreset | "custom">(
    "month",
  );
  const [detailFocus, setDetailFocus] = React.useState<FinancialReportDetailFocus | null>(null);
  const detailFocusSequence = React.useRef(0);
  const [dateFrom, setDateFrom] = React.useState(initialRange.dateFrom);
  const [dateTo, setDateTo] = React.useState(initialRange.dateTo);
  const linkedChartRange = analysisLocation?.kind === "chart" ? analysisLocation.range : null;
  const openLinkedChart = linkedChartRange?.dateFrom === dateFrom && linkedChartRange.dateTo === dateTo;

  React.useEffect(() => {
    if (!linkedChartRange) return;
    setPreset("custom");
    setDateFrom(linkedChartRange.dateFrom);
    setDateTo(linkedChartRange.dateTo);
  }, [linkedChartRange]);

  const weeklyLink = analysisLocation?.kind === "weekly" ? analysisLocation : null;
  const showArchive = Boolean(weeklyLink && !weeklyLink.scope);
  const showSevenDayReview = preset === "7d" && !showArchive;

  const validRange = Boolean(dateFrom && dateTo && dateFrom <= dateTo);
  const { data: result, isLoading, isFetching, error } = useFinancialReport({
    dateFrom,
    dateTo,
    ...(previewSales ? { view: "sales" as const } : {}),
  });
  const report = result?.dateFrom === dateFrom && result.dateTo === dateTo ? result : undefined;

  const selectPreset = React.useCallback((nextPreset: FinancialReportPreset) => {
    const range = buildFinancialReportRange(nextPreset);
    setDetailFocus(null);
    setPreset(nextPreset);
    setDateFrom(range.dateFrom);
    setDateTo(range.dateTo);
  }, []);

  const linkedSevenDayReview = weeklyLink?.scope === "7d";
  React.useEffect(() => {
    if (linkedSevenDayReview) selectPreset("7d");
  }, [linkedSevenDayReview, selectPreset]);

  const handleDateFromChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setDetailFocus(null);
      setPreset("custom");
      setDateFrom(event.target.value);
    },
    [],
  );

  const handleDateToChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setDetailFocus(null);
      setPreset("custom");
      setDateTo(event.target.value);
    },
    [],
  );

  const summary = report?.summary;
  const showDetail = React.useCallback((key: FinancialReportDetailKey) => {
    detailFocusSequence.current += 1;
    setDetailFocus({ key, request: detailFocusSequence.current });
  }, []);
  const transactionCount = summary?.transactionCount ?? 0;
  const lossStokNet = summary?.lossStokNet ?? 0;
  const lossStokUnclassifiedCount = summary?.lossStokUnclassifiedCount ?? 0;
  const incompleteExpenseCount = summary?.incompleteExpenseCount ?? 0;
  const lossTone = lossStokNet > 0 ? "warning" : lossStokNet < 0 ? "success" : "neutral";

  const productRows = React.useMemo(
    () =>
      (report?.topProducts ?? []).map((row) => ({
        key: row.productId || row.productName,
        name: row.productName,
        primaryValue: row.revenue,
        secondaryValue: row.grossProfit,
        countLabel: `${row.quantity} pcs`,
      })),
    [report?.topProducts],
  );

  const salesRows = React.useMemo(
    () =>
      (report?.salespersons ?? []).map((row) => ({
        key: row.name,
        name: row.name,
        primaryValue: row.revenue,
        secondaryValue: row.grossProfit,
        countLabel: `${row.transactionCount} trx`,
      })),
    [report?.salespersons],
  );

  const categoryRows = React.useMemo(
    () =>
      (report?.categories ?? [])
        .slice()
        .sort((a, b) => b.revenue - a.revenue)
        .map((row) => ({
          key: row.categoryName,
          name: row.categoryName,
          primaryValue: row.revenue,
          secondaryValue: row.categoryName === "ATK" ? row.grossProfit : undefined,
          countLabel: `${row.transactionCount} entri`,
        })),
    [report?.categories],
  );

  return (
    <main className="flex-1 overflow-y-auto bg-surface-50/40">
      <header className="sticky top-0 z-20 border-b border-surface-100 bg-white/85 backdrop-blur-md">
        <div className="px-4 py-3 md:px-6 md:py-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-surface-900 md:text-xl">
                Laporan Keuangan
              </h1>
              <p className="mt-0.5 text-xs text-surface-500">
                Omzet, pelanggan bertransaksi, pembayaran, piutang, dan selisih shift.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div
                role="tablist"
                aria-label="Periode cepat"
                className="inline-flex rounded-xl border border-surface-200 bg-surface-50 p-1"
              >
                {PRESETS.map((item) => {
                  const active = preset === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => selectPreset(item.value)}
                      className={`min-h-8 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                        active
                          ? "bg-white text-brand-700 shadow-sm"
                          : "text-surface-500 hover:text-surface-900"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canOpenReceiptDetails && dateFrom === dateTo && <Button type="button" variant="secondary" aria-haspopup="dialog" onClick={() => setReceiptDate(dateFrom)}>Rincian Pemasukan</Button>}
                {canOpenDailyReport && <DailyReportDialog dateFrom={dateFrom} dateTo={dateTo} openedAsOwner={previewSales} />}
                <ReportExportMenu previewSales={previewSales} previewExportAccess={previewExportAccess} reportRange={{ from: dateFrom, to: dateTo }} />
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="space-y-4 px-3 py-4 md:px-6">
        <section
          aria-label="Filter periode"
          className="rounded-2xl border border-surface-200 bg-white shadow-sm"
        >
          <div className="grid grid-cols-1 gap-2 p-3 md:grid-cols-[1fr_1fr_auto] md:items-end md:gap-3 md:p-4">
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-surface-500">
                Dari
              </span>
              <input
                type="date"
                value={dateFrom}
                onChange={handleDateFromChange}
                className="w-full rounded-xl border border-surface-200 bg-surface-50 px-3 py-2.5 text-sm text-surface-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-surface-500">
                Sampai
              </span>
              <input
                type="date"
                value={dateTo}
                onChange={handleDateToChange}
                min={dateFrom || undefined}
                className="w-full rounded-xl border border-surface-200 bg-surface-50 px-3 py-2.5 text-sm text-surface-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
            </label>
            <div
              role="status"
              aria-live="polite"
              className="flex min-h-10 items-center gap-2 rounded-xl bg-surface-50 px-3 py-2 text-sm font-medium text-surface-600 md:bg-transparent md:px-0"
            >
              <CalendarRange
                className="h-4 w-4 text-surface-400"
                aria-hidden="true"
              />
              <span className="truncate">
                {report
                  ? formatRange(report.dateFrom, report.dateTo)
                  : isLoading
                    ? "Memuat data…"
                    : formatRange(dateFrom, dateTo)}
              </span>
              {isFetching && !isLoading && (
                <RefreshCw
                  className="h-3.5 w-3.5 animate-spin text-brand-500"
                  aria-label="Menyegarkan"
                />
              )}
            </div>
          </div>

          {!isLoading && (summary?.manualIncomeCount ?? 0) > 0 && (
            <p role="note" className="border-t border-surface-200 px-4 py-2.5 text-xs text-surface-600 md:px-5">
              Pemasukan manual masuk omzet dan terkumpul. Jumlah pelanggan dan nota dihitung dari transaksi penjualan.
            </p>
          )}

          {!isLoading && lossStokUnclassifiedCount > 0 && (
            <div
              role="note"
              className="flex items-start gap-2 border-t border-amber-100 bg-amber-50/70 px-4 py-2.5 text-[12px] text-amber-800 md:px-5"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <p>
                {lossStokUnclassifiedCount} entri stok belum ditandai alasannya
                (waste, opname, dan lainnya). Entri dengan HPP tercatat tampil sebagai alasan belum ditentukan.
              </p>
            </div>
          )}

          {!isLoading && incompleteExpenseCount > 0 && (
            <div
              role="note"
              className="flex items-start gap-2 border-t border-amber-100 bg-amber-50/70 px-4 py-2.5 text-[12px] text-amber-800 md:px-5"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <p>
                {incompleteExpenseCount} pengeluaran bertanda Harga modal tidak tersedia saat approval.
                Nilai Pengeluaran dapat lebih rendah dari biaya sebenarnya.
              </p>
            </div>
          )}
        </section>

        {(!validRange || error) && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
          >
            {!validRange ? "Pilih tanggal mulai dan akhir yang valid." : error instanceof Error ? error.message : "Gagal memuat laporan"}
          </div>
        )}

        {!previewSales && !showSevenDayReview && <MonthlyFinancialReportSection
          requestedOpen={analysisLocation?.kind === "monthly"} />}
        {!previewSales && (showSevenDayReview || showArchive) &&
          <WeeklyFinancialReportSection scope={showSevenDayReview ? "7d" : undefined}
            requestedOpen={Boolean(weeklyLink)} requestedArea={weeklyLink?.area} />}

        {(report || isLoading) && <section
          aria-label="Ringkasan KPI"
          className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4"
        >
          <KpiCard
            label="Omzet"
            value={formatRupiahPrecise(summary?.revenue ?? 0)}
            hint={`${transactionCount} transaksi${summary?.manualIncomeCount ? ` · ${summary.manualIncomeCount} pemasukan manual` : ""}`}
            tone="brand"
            loading={isLoading}
            icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
            detailKey="revenue"
            onShowDetails={showDetail}
            infoText={{
              title: "Omzet",
              description:
                "Penjualan menurut tanggal nota dalam periode, setelah diskon dan sebelum pajak, ditambah pemasukan manual.",
              formula: "penjualan bersih sebelum pajak + pemasukan manual",
            }}
          />
          <KpiCard
            label="Terkumpul"
            value={formatRupiahPrecise(summary?.collected ?? 0)}
            hint="Tanggal nota & pembayaran"
            tone="success"
            loading={isLoading}
            icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
            detailKey="collected"
            onShowDetails={showDetail}
            infoText={{
              title: "Uang Terkumpul",
              description:
                "Pembayaran awal mengikuti tanggal nota. Pelunasan, pembayaran piutang manual, dan pengembalian dana pemasok mengikuti tanggal pencatatannya.",
              formula: "pembayaran bersih nota + pemasukan manual + pembayaran piutang manual + pengembalian dana pemasok",
            }}
          />
          <KpiCard
            label="Pelanggan Bertransaksi"
            value={COUNT_FORMATTER.format(summary?.transactingCustomerCount ?? 0)}
            hint={summary?.repeatCustomerRate == null
              ? "Belum ada pelanggan terdaftar"
              : `${COUNT_FORMATTER.format(summary.repeatCustomerCount)} berulang · ${PERCENT_FORMATTER.format(summary.repeatCustomerRate)}`}
            tone="brand"
            loading={isLoading}
            icon={<Users className="h-4 w-4" aria-hidden="true" />}
            detailKey="customers"
            onShowDetails={showDetail}
            infoText={{
              title: "Pelanggan Bertransaksi",
              description:
                "Jumlah pelanggan unik yang memiliki nota selesai atau DP. Nota tanpa identitas pelanggan tetap masuk total transaksi.",
              formula: "ID pelanggan unik pada nota selesai dan DP",
            }}
          />
          <KpiCard
            label="Pengeluaran"
            value={summary?.expenseRecognitionIncomplete ? "Belum tersedia" : formatRupiahPrecise(summary?.expenseTotal ?? 0)}
            hint={summary?.expenseRecognitionIncomplete ? "Riwayat belum lengkap" : `${summary?.expenseEntryCount ?? 0} entri`}
            tone="danger"
            loading={isLoading}
            icon={<ReceiptText className="h-4 w-4" aria-hidden="true" />}
            detailKey="expenses"
            onShowDetails={showDetail}
            infoText={{
              title: "Pengeluaran",
              description:
                "Pengeluaran mengikuti pencatatan Keuangan. Transfer memakai tanggal bayar, giro memakai tanggal jatuh tempo.",
              formula: "pengeluaran yang diakui dalam rentang tanggal",
            }}
          />
          <KpiCard
            label="Outstanding DP"
            value={formatRupiahPrecise(summary?.outstandingDp ?? 0)}
            hint={report?.details?.outstandingDp?.incompleteCount ? "Riwayat belum lengkap" : `Saldo akhir · ${dateTo}`}
            tone="warning"
            loading={isLoading}
            icon={<Hourglass className="h-4 w-4" aria-hidden="true" />}
            detailKey="outstandingDp"
            onShowDetails={showDetail}
            infoText={{
              title: "Sisa DP Belum Lunas",
              description:
                "Sisa pembayaran nota DP sampai akhir periode, termasuk nota DP dari periode sebelumnya.",
              formula: "saldo awal + tagihan baru − pembayaran tercatat",
            }}
          />
          {report?.summary.receivableBalance !== undefined && (
            <KpiCard
              label="Piutang"
              value={formatRupiahPrecise(report.summary.receivableBalance)}
              hint={report?.details?.receivables?.incompleteCount ? "Riwayat belum lengkap" : `Saldo akhir · ${dateTo}`}
              tone="warning"
              loading={isLoading}
              icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
              detailKey="receivables"
              onShowDetails={showDetail}
              infoText={{
                title: "Piutang Tempo dan Manual",
                description:
                  "Saldo sisa nota Tempo dan Piutang Manual berdasarkan pembayaran hingga akhir periode.",
                formula: "saldo awal + tagihan baru − pembayaran tercatat",
              }}
            />
          )}
          <KpiCard
            label="Loss Stok"
            value={formatRupiahPrecise(lossStokNet)}
            hint={
              report?.details?.profit.missingStockCostCount
                ? "Belum lengkap"
                : lossStokUnclassifiedCount > 0
                ? `${lossStokUnclassifiedCount} belum diklasifikasi`
                : lossStokNet < 0
                  ? "Kelebihan stok ditemukan"
                  : "Waste, pemakaian, opname & penyesuaian"
            }
            tone={lossTone}
            loading={isLoading}
            icon={<PackageX className="h-4 w-4" aria-hidden="true" />}
            detailKey="lossStock"
            onShowDetails={showDetail}
            infoText={{
              title: "Loss Stok (Net)",
              description:
                "Nilai stok yang hilang di periode ini. Opname yang menemukan kelebihan stok akan mengurangi nilai ini.",
              formula: "(waste + usage + opname + penyesuaian) × HPP",
            }}
          />
        </section>}

        {report && report.dateFrom === dateFrom && report.dateTo === dateTo && report.details && (
          <FinancialReportDetails
            report={report}
            rangeLabel={formatRange(report.dateFrom, report.dateTo)}
            focusRequest={detailFocus}
          />
        )}

        <TrendChart trend={report?.trend} loading={isLoading} range={{ dateFrom, dateTo }}
          view={previewSales ? "sales" : undefined} requestedAnalysisOpen={openLinkedChart} />

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <PaymentBreakdownCard
            rows={report?.paymentMethods ?? []}
            totalRevenue={summary?.revenue ?? 0}
            loading={isLoading}
          />
          <LossStokBreakdownCard
            rows={report?.lossStok ?? []}
            loading={isLoading}
          />
        </section>

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <RankedListCard
            title="Sales Teratas"
            accent="success"
            rows={salesRows}
            loading={isLoading}
            emptyText="Belum ada sales pada periode ini."
          />
          <RankedListCard
            title="Produk Terlaris"
            accent="brand"
            rows={productRows}
            loading={isLoading}
            maxRows={10}
            emptyText="Belum ada produk terjual."
          />
        </section>

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <RankedListCard
            title="Top Kategori"
            accent="warning"
            rows={categoryRows}
            loading={isLoading}
            emptyText="Belum ada kategori pada periode ini."
          />
          <RankedListCard
            title="Top Subkategori"
            accent="brand"
            rows={(report?.subcategories ?? []).slice().sort((a, b) => b.revenue - a.revenue).map(row => ({ key: `${row.categoryName}:${row.subcategoryName}`, name: `${row.categoryName} / ${row.subcategoryName}`, primaryValue: row.revenue, secondaryValue: row.categoryName === "ATK" ? row.grossProfit : undefined, countLabel: `${row.transactionCount} entri` }))}
            maxRows={report?.subcategories?.length ?? 0}
            loading={isLoading}
            emptyText="Belum ada subkategori pada periode ini."
          />
        </section>

        <ShiftReconciliationCard
          shifts={report?.shifts ?? []}
          loading={isLoading}
        />
      </div>
      {canOpenReceiptDetails && receiptDate && <DailyIncomeReceiptDialog date={receiptDate} allowComparison onClose={() => setReceiptDate(null)} />}
    </main>
  );
}
