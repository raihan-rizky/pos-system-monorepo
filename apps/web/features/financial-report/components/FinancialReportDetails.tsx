import { formatRupiahPrecise } from "@/lib/utils";
import type { FinancialReport } from "../helpers/report-core";
import type { ReportPeriodBalance } from "../helpers/report-period-balances";

type DetailRow = { label: string; value: number; note?: string };

const stockReasons = {
  WASTE: "Barang rusak atau terbuang",
  USAGE: "Pemakaian stok",
  OPNAME: "Selisih opname",
  MANUAL_ADJUSTMENT: "Penyesuaian manual",
  UNCLASSIFIED: "Alasan belum ditentukan",
};

function DetailGroup({ title, rows, note }: { title: string; rows: DetailRow[]; note?: string }) {
  return (
    <section className="min-w-0 rounded-xl border border-surface-200 p-3">
      <h3 className="text-sm font-semibold text-surface-900">{title}</h3>
      {rows.length ? (
        <dl className="mt-2 divide-y divide-surface-100 text-sm">
          {rows.map(row => (
            <div key={row.label} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2">
              <dt className="min-w-0 text-surface-700">
                {row.label}
                {row.note && <span className="block text-xs text-surface-600">{row.note}</span>}
              </dt>
              <dd className="ml-auto font-medium tabular-nums text-surface-900">{formatRupiahPrecise(row.value)}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="mt-2 text-sm text-surface-600">Tidak ada entri pada periode ini.</p>}
      {note && <p className="mt-2 text-xs leading-relaxed text-surface-600">{note}</p>}
    </section>
  );
}

function BalanceDetails({ title, balance }: { title: string; balance: ReportPeriodBalance }) {
  return (
    <DetailGroup title={title} rows={[
      { label: "Saldo awal", value: balance.opening },
      { label: "Tagihan baru", value: balance.originated, note: "Setelah dikurangi pembayaran di muka sebelum periode" },
      { label: "Dikurangi pembayaran tercatat", value: balance.paid },
      { label: "Saldo akhir", value: balance.closing },
    ]} note={balance.incompleteCount
      ? `Riwayat pembayaran belum lengkap untuk ${balance.incompleteCount} tagihan. Saldo dihitung dari pembayaran yang memiliki tanggal di riwayat.`
      : undefined} />
  );
}

export function FinancialReportDetails({ report, rangeLabel }: { report: FinancialReport; rangeLabel: string }) {
  const { details, summary } = report;
  const { sales, collections, profit } = details;
  return (
    <details className="rounded-2xl border border-surface-200 bg-white p-3 shadow-sm sm:p-4">
      <summary className="min-h-10 cursor-pointer rounded-lg py-2 text-sm font-semibold text-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
        Lihat rincian angka
      </summary>
      <p className="mb-3 text-sm text-surface-600">{rangeLabel} WIB</p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <DetailGroup title="Omzet" rows={[
          { label: "Penjualan setelah diskon, sebelum pajak", value: sales.invoiceNet },
          { label: "Pemasukan manual", value: sales.manual },
          { label: "Total omzet", value: summary.revenue },
          { label: "Diskon nota yang sudah dipotong", value: sales.discount },
          { label: "Pajak nota di luar omzet", value: sales.tax },
        ]} note="Penjualan mengikuti tanggal nota. Pemasukan manual mengikuti tanggal pencatatan pemasukan." />
        <DetailGroup title="Terkumpul" rows={[
          { label: "Pembayaran nota periode ini", value: collections.periodInvoices },
          { label: "Pembayaran nota sebelum periode", value: collections.earlierInvoices },
          ...(collections.laterInvoices ? [{ label: "Pembayaran di muka untuk nota setelah periode", value: collections.laterInvoices }] : []),
          { label: "Pemasukan manual", value: collections.manualIncome },
          { label: "Pembayaran piutang manual", value: collections.manualReceivables },
          ...(collections.unknownInvoiceDate ? [{ label: "Pembayaran tanpa tanggal nota", value: collections.unknownInvoiceDate }] : []),
          { label: "Total terkumpul", value: summary.collected },
        ]} note="Pembayaran mengikuti tanggal uang diterima, setelah kembalian yang tercatat." />
        <DetailGroup title="Laba Kotor" rows={[
          { label: "Penjualan dengan HPP tercatat", value: profit.salesWithCost },
          { label: "Dikurangi HPP tercatat", value: profit.recordedCost },
          { label: "Dikurangi Loss Stok", value: summary.lossStokNet },
          { label: "Laba dari data yang tersedia", value: summary.grossProfit },
          { label: "Penjualan tanpa HPP atau rincian item", value: profit.salesWithoutCost,
            note: `${summary.missingCostLineCount} baris tanpa HPP · ${profit.missingItemDetailsCount} nota tanpa rincian` },
        ]} note="Laba hanya dihitung dari penjualan dengan HPP tercatat. Pemasukan manual dicatat terpisah." />
        <DetailGroup title="Pengeluaran" rows={details.expenseCategories.map(row => ({
          label: row.label, value: row.amount,
          note: `${row.count} entri${row.incompleteCount ? ` · ${row.incompleteCount} dengan harga modal belum lengkap` : ""}`,
        }))} note="Mengikuti tanggal pengeluaran dan pembayaran utang pemasok yang tercatat." />
        <DetailGroup title="Loss Stok" rows={report.lossStok.map(row => ({
          label: stockReasons[row.reason], value: row.netValue, note: `${row.entryCount} entri`,
        }))} note={profit.missingStockCostCount
          ? `${profit.missingStockCostCount} entri tanpa HPP belum dapat dinilai.`
          : "Stok yang bertambah mengurangi nilai loss stok."} />
        {details.outstandingDp && <BalanceDetails title="Outstanding DP" balance={details.outstandingDp} />}
        {details.receivables && <BalanceDetails title="Piutang Tempo dan Manual" balance={details.receivables} />}
      </div>
      {details.outstandingDp && <p className="mt-3 text-xs leading-relaxed text-surface-600">
        Saldo memakai nilai nota yang tersimpan dan tanggal pembayaran yang tersedia. Koreksi nota atau transaksi yang dibatalkan dapat mengubah angka periode lalu.
      </p>}
    </details>
  );
}
