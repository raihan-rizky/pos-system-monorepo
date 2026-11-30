import React, { useEffect, useRef } from "react";
import { ArrowRight, CalendarDays, ChevronDown, Info, Map } from "lucide-react";
import { formatRupiahPrecise } from "@/lib/utils";
import type { FinancialReport } from "../helpers/report-core";
import type { ReportPeriodBalance } from "../helpers/report-period-balances";

export const FINANCIAL_REPORT_DETAIL_IDS = {
  revenue: "financial-report-detail-revenue",
  collected: "financial-report-detail-collected",
  customers: "financial-report-detail-customers",
  expenses: "financial-report-detail-expenses",
  lossStock: "financial-report-detail-loss-stock",
  outstandingDp: "financial-report-detail-outstanding-dp",
  receivables: "financial-report-detail-receivables",
} as const;

export type FinancialReportDetailKey = keyof typeof FINANCIAL_REPORT_DETAIL_IDS;
export type FinancialReportDetailFocus = {
  key: FinancialReportDetailKey;
  request: number;
};

type DetailTone = "brand" | "success" | "warning" | "danger" | "accent" | "neutral";
type DetailRow = { label: string; value?: number; displayValue?: string; note?: string; kind?: "total" };

const COUNT_FORMATTER = new Intl.NumberFormat("id-ID");
const PERCENT_FORMATTER = new Intl.NumberFormat("id-ID", { style: "percent", maximumFractionDigits: 1 });

const stockReasons = {
  WASTE: "Barang rusak atau terbuang",
  USAGE: "Pemakaian stok",
  OPNAME: "Selisih opname",
  MANUAL_ADJUSTMENT: "Penyesuaian manual",
  UNCLASSIFIED: "Alasan belum ditentukan",
};

const toneStyles: Record<DetailTone, {
  border: string;
  rail: string;
  marker: string;
  badge: string;
  step: string;
  total: string;
  totalValue: string;
  note: string;
}> = {
  brand: {
    border: "border-brand-100",
    rail: "bg-brand-500",
    marker: "bg-brand-500",
    badge: "bg-brand-50 text-brand-800",
    step: "border-brand-100 bg-brand-50/70",
    total: "border-brand-100 bg-brand-50",
    totalValue: "text-brand-900",
    note: "border-brand-100 bg-brand-50/60 text-brand-800",
  },
  success: {
    border: "border-emerald-100",
    rail: "bg-emerald-500",
    marker: "bg-emerald-500",
    badge: "bg-emerald-50 text-emerald-800",
    step: "border-emerald-100 bg-emerald-50/70",
    total: "border-emerald-100 bg-emerald-50",
    totalValue: "text-emerald-900",
    note: "border-emerald-100 bg-emerald-50/60 text-emerald-800",
  },
  warning: {
    border: "border-amber-100",
    rail: "bg-amber-500",
    marker: "bg-amber-500",
    badge: "bg-amber-50 text-amber-800",
    step: "border-amber-100 bg-amber-50/70",
    total: "border-amber-100 bg-amber-50",
    totalValue: "text-amber-900",
    note: "border-amber-100 bg-amber-50/60 text-amber-900",
  },
  danger: {
    border: "border-red-100",
    rail: "bg-red-500",
    marker: "bg-red-500",
    badge: "bg-red-50 text-red-800",
    step: "border-red-100 bg-red-50/70",
    total: "border-red-100 bg-red-50",
    totalValue: "text-red-900",
    note: "border-red-100 bg-red-50/60 text-red-900",
  },
  accent: {
    border: "border-accent-100",
    rail: "bg-accent-500",
    marker: "bg-accent-500",
    badge: "bg-accent-50 text-accent-800",
    step: "border-accent-100 bg-accent-50/70",
    total: "border-accent-100 bg-accent-50",
    totalValue: "text-accent-900",
    note: "border-accent-100 bg-accent-50/60 text-accent-900",
  },
  neutral: {
    border: "border-surface-200",
    rail: "bg-surface-400",
    marker: "bg-surface-500",
    badge: "bg-surface-100 text-surface-700",
    step: "border-surface-200 bg-surface-50",
    total: "border-surface-200 bg-surface-50",
    totalValue: "text-surface-900",
    note: "border-surface-200 bg-surface-50 text-surface-700",
  },
};

function DetailGroup({
  title,
  detailKey,
  rows,
  note,
  basis,
  tone = "neutral",
  emptyMessage,
  active = false,
}: {
  title: string;
  detailKey: FinancialReportDetailKey;
  rows: DetailRow[];
  note?: string;
  basis: string;
  tone?: DetailTone;
  emptyMessage?: string;
  active?: boolean;
}) {
  const style = toneStyles[tone];
  const headingId = `financial-report-detail-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

  return (
    <section
      id={FINANCIAL_REPORT_DETAIL_IDS[detailKey]}
      aria-labelledby={headingId}
      tabIndex={-1}
      data-active-detail={active ? "true" : undefined}
      data-detail-tone={tone}
      className={`min-w-0 scroll-mt-24 overflow-hidden rounded-2xl border bg-white shadow-sm transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 ${style.border} ${active ? "ring-2 ring-brand-300 ring-offset-2" : ""}`}
    >
      <div aria-hidden="true" className={`h-1.5 ${style.rail}`} />
      <div className="p-3 sm:p-4">
        <div className={`-mx-3 -mt-3 mb-3 flex flex-wrap items-start justify-between gap-2 border-b px-3 py-3 sm:-mx-4 sm:-mt-4 sm:px-4 ${style.step}`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <span aria-hidden="true" className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm ${style.badge}`}>
              <span className={`h-2.5 w-2.5 rounded-full ${style.marker}`} />
            </span>
            <h3 id={headingId} className="text-sm font-extrabold text-surface-900">{title}</h3>
          </div>
          <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${style.badge}`}>
            <CalendarDays className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{basis}</span>
          </span>
        </div>

        {emptyMessage && (
          <p className="mt-3 rounded-lg bg-surface-50 px-3 py-2 text-xs leading-relaxed text-surface-600">
            {emptyMessage}
          </p>
        )}

        {rows.length > 0 ? (
          <dl className="mt-3 space-y-1.5 text-sm">
            {rows.map((row, index) => (
              <div
                key={`${row.label}-${index}`}
                className={row.kind === "total"
                  ? `flex flex-col gap-1 rounded-xl border px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3 ${style.total}`
                  : "flex flex-col gap-1 border-b border-surface-100 px-1 py-2 last:border-b-0 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                }
              >
                <dt className={`min-w-0 ${row.kind === "total" ? "font-bold text-surface-900" : "font-medium text-surface-700"}`}>
                  {row.label}
                  {row.note && <span className="mt-0.5 block text-xs font-normal leading-relaxed text-surface-500">{row.note}</span>}
                </dt>
                <dd className={`shrink-0 text-right tabular-nums ${row.kind === "total" ? `font-bold ${style.totalValue}` : "font-semibold text-surface-900"}`}>
                  {row.displayValue ?? formatRupiahPrecise(row.value ?? 0)}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-3 text-sm text-surface-600">Tidak ada entri pada periode ini.</p>
        )}

        {note && <p className={`mt-3 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${style.note}`}>{note}</p>}
      </div>
    </section>
  );
}

function BalanceDetails({
  title,
  detailKey,
  balance,
  fallbackValue,
  tone,
  active = false,
}: {
  title: string;
  detailKey: FinancialReportDetailKey;
  balance?: ReportPeriodBalance;
  fallbackValue: number;
  tone: DetailTone;
  active?: boolean;
}) {
  return (
    <DetailGroup
      title={title}
      detailKey={detailKey}
      active={active}
      tone={tone}
      basis="Saldo sampai akhir rentang"
      rows={balance ? [
        { label: "Saldo awal", value: balance.opening },
        { label: "Tagihan baru", value: balance.originated, note: "Setelah dikurangi pembayaran di muka sebelum periode" },
        { label: "Dikurangi pembayaran tercatat", value: balance.paid },
        { label: "Saldo akhir", value: balance.closing, kind: "total" },
      ] : [{ label: "Saldo akhir", value: fallbackValue, kind: "total" }]}
      note={!balance
        ? "Rincian perubahan saldo belum tersedia untuk periode ini."
        : balance.incompleteCount
          ? `Riwayat pembayaran belum lengkap untuk ${balance.incompleteCount} tagihan. Saldo dihitung dari pembayaran yang memiliki tanggal di riwayat.`
          : undefined}
    />
  );
}

const dateFlowSteps = [
  {
    title: "Tanggal nota / pencatatan manual",
    description: "Penjualan dan pemasukan manual membentuk omzet.",
    tone: "brand" as const,
    targets: [{ key: "revenue", label: "Omzet" }],
  },
  {
    title: "Tanggal penerimaan",
    description: "Pembayaran yang benar-benar diterima selama rentang.",
    tone: "success" as const,
    targets: [{ key: "collected", label: "Terkumpul" }],
  },
  {
    title: "Tanggal nota",
    description: "Pelanggan dihitung dari ID pelanggan pada nota selesai atau DP.",
    tone: "brand" as const,
    targets: [{ key: "customers", label: "Pelanggan Bertransaksi" }],
  },
  {
    title: "Tanggal pengeluaran & pembayaran pemasok",
    description: "Biaya dan pembayaran utang pemasok yang diakui laporan.",
    tone: "danger" as const,
    targets: [{ key: "expenses", label: "Pengeluaran" }],
  },
  {
    title: "Tanggal mutasi stok",
    description: "Nilai stok rusak, terpakai, atau disesuaikan pada tanggal mutasi.",
    tone: "accent" as const,
    targets: [{ key: "lossStock", label: "Loss Stok" }],
  },
  {
    title: "Saldo akhir periode",
    description: "Saldo uang muka dan piutang sampai tanggal akhir rentang.",
    tone: "warning" as const,
    targets: [
      { key: "outstandingDp", label: "Outstanding DP" },
      { key: "receivables", label: "Piutang" },
    ],
  },
] as const;

export function FinancialReportDetails({ report, rangeLabel, focusRequest }: {
  report: FinancialReport;
  rangeLabel: string;
  focusRequest?: FinancialReportDetailFocus | null;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const activeDetailKey = focusRequest?.key;
  const { details, summary } = report;
  const { sales, collections, profit } = details;
  const metricCount = 6 + (summary.receivableBalance !== undefined ? 1 : 0);

  useEffect(() => {
    if (!focusRequest) return;
    const disclosure = detailsRef.current;
    if (!disclosure) return;

    disclosure.open = true;
    const targetId = FINANCIAL_REPORT_DETAIL_IDS[focusRequest.key];
    const target = disclosure.querySelector<HTMLElement>(`#${targetId}`);
    target?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    target?.focus({ preventScroll: true });
  }, [focusRequest]);

  return (
    <details ref={detailsRef} id="financial-report-details" className="group overflow-hidden rounded-2xl border border-brand-100 bg-white shadow-sm">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 bg-gradient-to-r from-brand-50 via-white to-accent-50/60 px-4 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 [&::-webkit-details-marker]:hidden sm:px-5">
        <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-800 shadow-sm">
          <Map className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold tracking-tight text-brand-900">Peta Arus Keuangan</span>
          <span className="mt-0.5 block truncate text-xs text-surface-700">Rincian angka tiap KPI · {rangeLabel} · WIB · {metricCount} metrik</span>
        </span>
        <span className="hidden rounded-full border border-brand-200 bg-white/90 px-3 py-1 text-xs font-bold text-brand-800 shadow-sm sm:inline-flex">BUKA RINCIAN</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-brand-700 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
      </summary>

      <div className="border-t border-surface-100 bg-gradient-to-b from-brand-50/35 via-white to-white p-3 sm:p-5">
        <section aria-labelledby="financial-report-date-map-title" className="rounded-2xl border border-brand-100 bg-white/90 p-3 shadow-sm sm:p-4">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="financial-report-date-map-title" className="text-sm font-extrabold text-surface-900">Tanggal sumber tiap angka</h2>
              <p className="mt-1 text-xs leading-relaxed text-surface-600">Pilih jalur untuk langsung membuka rincian KPI terkait.</p>
            </div>
            <p className="inline-flex w-fit items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-800">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
              {rangeLabel} · WIB
            </p>
          </div>

          <ol aria-label="Peta sumber tanggal ke KPI" className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
          {dateFlowSteps.map((step, index) => {
            const style = toneStyles[step.tone];
            return (
              <li key={step.title} className={`min-w-0 rounded-2xl border p-3 ${style.step}`}>
                <div className="flex min-w-0 items-start gap-2.5">
                  <span aria-hidden="true" className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-xs font-extrabold tabular-nums shadow-sm ${style.badge}`}>
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <h3 className="text-xs font-extrabold leading-snug text-surface-900">{step.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-surface-700">{step.description}</p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 pl-10">
                  {step.targets.map(target => (
                    target.key === "receivables" && summary.receivableBalance === undefined ? null : (
                      <a
                        key={target.key}
                        href={`#${FINANCIAL_REPORT_DETAIL_IDS[target.key]}`}
                        className={`group/link inline-flex min-h-8 items-center gap-1 rounded-full border border-white/90 px-2.5 py-1 text-xs font-bold shadow-sm transition-shadow hover:shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${style.badge}`}
                      >
                        <span>{target.label}</span>
                        <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>
                    )
                  ))}
                </div>
              </li>
            );
          })}
          </ol>

          <p role="note" className="mt-3 flex items-start gap-2 rounded-xl border border-brand-100 bg-brand-50/70 px-3 py-2.5 text-xs leading-relaxed text-brand-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
            <span>Basis tanggal tiap metrik berbeda. Baca total di dalam kartunya sendiri; jangan menjumlahkan total lintas kartu karena sumber transaksinya tidak sama.</span>
          </p>
        </section>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          <DetailGroup title="Omzet" detailKey="revenue" active={activeDetailKey === "revenue"} tone="brand" basis="Tanggal nota / pencatatan manual" rows={[
            { label: "Penjualan setelah diskon, sebelum pajak", value: sales.invoiceNet },
            { label: "Pemasukan manual", value: sales.manual },
            { label: "Total omzet", value: summary.revenue, kind: "total" },
            { label: "Diskon nota yang sudah dipotong", value: sales.discount },
            { label: "Pajak nota di luar omzet", value: sales.tax },
          ]} note="Penjualan mengikuti tanggal nota. Pemasukan manual mengikuti tanggal pencatatan pemasukan." />

          <DetailGroup title="Terkumpul" detailKey="collected" active={activeDetailKey === "collected"} tone="success" basis="Tanggal nota dan pembayaran" rows={[
            { label: "Pembayaran nota periode ini", value: collections.periodInvoices },
            { label: "Pembayaran nota sebelum periode", value: collections.earlierInvoices },
            ...(collections.laterInvoices ? [{ label: "Pembayaran di muka untuk nota setelah periode", value: collections.laterInvoices }] : []),
            { label: "Pemasukan manual", value: collections.manualIncome },
            { label: "Pembayaran piutang manual", value: collections.manualReceivables },
            ...(collections.supplierRefunds ? [{ label: "Pengembalian dana pemasok", value: collections.supplierRefunds }] : []),
            ...(collections.unknownInvoiceDate ? [{ label: "Pembayaran tanpa tanggal nota", value: collections.unknownInvoiceDate }] : []),
            { label: "Total terkumpul", value: summary.collected, kind: "total" as const },
          ]} note="Pembayaran awal mengikuti tanggal nota. Pelunasan dan pengembalian dana pemasok mengikuti tanggal pencatatan." />

          <DetailGroup title="Pelanggan Bertransaksi" detailKey="customers" active={activeDetailKey === "customers"} tone="brand" basis="Tanggal nota" rows={[
            { label: "Pelanggan unik", displayValue: COUNT_FORMATTER.format(summary.transactingCustomerCount) },
            { label: "Pelanggan dengan pembelian berulang", displayValue: COUNT_FORMATTER.format(summary.repeatCustomerCount) },
            { label: "Porsi pelanggan berulang", displayValue: summary.repeatCustomerRate == null ? "Belum tersedia" : PERCENT_FORMATTER.format(summary.repeatCustomerRate) },
            { label: "Nota dengan pelanggan terdaftar", displayValue: summary.customerCoverageRate == null ? "Belum tersedia" : PERCENT_FORMATTER.format(summary.customerCoverageRate) },
          ]} note="Nota tanpa identitas pelanggan tetap masuk total transaksi. Nota void tidak dihitung." />

          <DetailGroup title="Pengeluaran" detailKey="expenses" active={activeDetailKey === "expenses"} tone="danger" basis="Tanggal pencatatan Keuangan" rows={[
            ...details.expenseCategories.map(row => ({
              label: row.label,
              value: row.amount,
              note: `${row.count} entri${row.incompleteCount ? ` · ${row.incompleteCount} dengan harga modal belum lengkap` : ""}`,
            })),
            { label: summary.expenseRecognitionIncomplete ? "Subtotal tercatat · riwayat belum lengkap" : "Total pengeluaran",
              value: summary.expenseTotal, kind: "total" },
          ]} emptyMessage={details.expenseCategories.length === 0 ? "Tidak ada rincian kategori pengeluaran pada periode ini." : undefined}
          note="Belanja transfer mengikuti tanggal bayar dan giro mengikuti tanggal jatuh tempo." />

          <DetailGroup title="Loss Stok" detailKey="lossStock" active={activeDetailKey === "lossStock"} tone="accent" basis="Tanggal mutasi stok" rows={[
            ...report.lossStok.map(row => ({
              label: stockReasons[row.reason],
              value: row.netValue,
              note: `${row.entryCount} entri`,
            })),
            { label: "Total loss stok", value: summary.lossStokNet, kind: "total" },
          ]} note={profit.missingStockCostCount
            ? `${profit.missingStockCostCount} entri tanpa HPP belum dapat dinilai.`
            : "Stok yang bertambah mengurangi nilai loss stok."} />

          <BalanceDetails title="Outstanding DP" detailKey="outstandingDp" active={activeDetailKey === "outstandingDp"} balance={details.outstandingDp} fallbackValue={summary.outstandingDp} tone="warning" />
          {summary.receivableBalance !== undefined && <BalanceDetails
            title="Piutang Tempo dan Manual"
            detailKey="receivables"
            active={activeDetailKey === "receivables"}
            balance={details.receivables}
            fallbackValue={summary.receivableBalance}
            tone="warning"
          />}
        </div>

        <p role="note" className="mt-3 flex items-start gap-2 rounded-xl border border-surface-200 bg-surface-50 px-3 py-2.5 text-xs leading-relaxed text-surface-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
          Saldo dihitung dari saldo awal, tagihan baru, dan pembayaran bertanggal sampai akhir rentang. Pembayaran setelah rentang tidak mengurangi saldo periode ini. Koreksi nota atau pembatalan setelahnya dapat mengubah angka periode lalu.
        </p>
      </div>
    </details>
  );
}
