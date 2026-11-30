"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import { Printer } from "lucide-react";
import { PrintingReceiptView } from "@/features/printing-receipts/components/PrintingReceiptView";
import { printPrintingReceiptPdf } from "@/features/printing-receipts/export-pdf";
import { formatRupiahPrecise } from "@/lib/utils";
import { FinancialAnalysisRequestError } from "../financial-analysis-client";
import type { MonthlyReview, MonthlySourceKind, MonthlySourceRow } from "../monthly-contracts";
import type { MonthlyReceipt } from "../monthly-receipt";
import { monthlyRevisionParams } from "../use-monthly-financial-analysis";
import styles from "./monthly-financial-review.module.css";

export const MONTHLY_KIND_LABELS: Record<MonthlySourceKind, string> = {
  ATK: "Nota ATK", SPANDUK: "Nota Spanduk", PERCETAKAN: "Nota Cetak", PLAT: "Nota Plat",
  STEMPEL: "Nota Stempel", PRINT: "Nota Print", UNKNOWN: "Nota penjualan", MANUAL: "Catatan manual",
  MANUAL_TRANSFER: "Transfer manual", MANUAL_INCOME: "Pemasukan manual", MANUAL_RECEIVABLE: "Piutang manual",
};
const dateTime = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const statuses: Record<string, string> = {
  COMPLETED: "Lunas", DP: "Uang muka (DP)", DRAFT: "Draf", PENDING_APPROVAL: "Menunggu persetujuan",
  VOIDED: "Dibatalkan", REFUNDED: "Dana dikembalikan",
};
const methods: Record<string, string> = {
  CASH: "Tunai", TEMPO: "Tempo", TRANSFER: "Transfer", DEBIT: "Debit", QRIS: "QRIS", GIRO: "Giro",
};

function printReceipt(node: HTMLElement) {
  const popup = window.open("", "_blank", "popup,width=850,height=760");
  if (!popup) return false;
  popup.opener = null;
  popup.document.title = "Cetak struk";
  const base = popup.document.createElement("base");
  base.href = document.baseURI;
  const style = popup.document.createElement("style");
  style.textContent = "body{font:13px system-ui;margin:2rem}header{display:flex;gap:.75rem;align-items:start;border-bottom:2px solid #ac2c3f;padding-bottom:.6rem}table{width:100%;border-collapse:collapse}th,td{padding:.45rem;border:1px solid #555;text-align:left}dt{font-weight:bold}dd{margin:0 0 .3rem}h3{margin:0}";
  popup.document.head.append(base, style);
  popup.document.body.replaceChildren(popup.document.importNode(node, true));
  popup.focus();
  popup.print();
  return true;
}

export function MonthlyReceiptPreview({ row, scope, review }: { row: MonthlySourceRow; scope: readonly unknown[]; review: MonthlyReview }) {
  const [current, setCurrent] = useState(false);
  const [printError, setPrintError] = useState(false);
  const paper = useRef<HTMLElement>(null);
  const query = useQuery({
    queryKey: ["financial-analysis", "monthly-invoice", ...scope, review.id, review.revisionId, review.generatedAt, row.invoiceId, current],
    queryFn: async ({ signal }) => {
      const params = monthlyRevisionParams(review);
      params.set("invoiceId", row.invoiceId!);
      if (current) params.set("current", "1");
      const response = await fetch("/api/finance/ai-analysis/monthly/receipt?" + params, { signal, cache: "no-store" });
      if (!response.ok) throw new FinancialAnalysisRequestError(response.status);
      return response.json() as Promise<{ receipt: MonthlyReceipt | null; current: boolean }>;
    },
    enabled: Boolean(row.invoiceId), retry: false,
  });
  const receipt = query.data?.receipt;
  if (query.isPending) return <p role="status">Memuat struk…</p>;
  if (query.error) return <p role="alert">Struk belum bisa dibuka.{" "}
    <button type="button" onClick={() => void query.refetch()}>Coba lagi</button>
  </p>;
  if (!receipt) return <section aria-label="Struk tersimpan belum tersedia">
    <p>Versi analisis ini belum menyimpan tampilan struk.</p>
    <button type="button" className={styles.secondary} onClick={() => setCurrent(true)}>Buka struk terkini</button>
  </section>;

  return <>
    <p className={styles.meta}>{query.data?.current ? "Struk terkini" : "Struk dari snapshot"}</p>
    {receipt.printing ? <div className={styles.printingPaper} tabIndex={0} role="region" aria-label="Pratinjau nota percetakan">
      <PrintingReceiptView receipt={receipt.printing} transaction={receipt} zoom={0.9} />
    </div> : <article className={styles.receiptPaper} ref={paper} aria-label="Faktur penjualan">
      <header><Image src="/images/logo_teladan.png" alt="" width={48} height={48} unoptimized /><div>
        <h3>{receipt.kind !== "ATK" && receipt.kind !== "UNKNOWN" ? MONTHLY_KIND_LABELS[receipt.kind] : "Faktur Penjualan"}</h3>
        <strong>{receipt.storeName}</strong>
        {receipt.storeAddress && <small>{receipt.storeAddress}</small>}
        {receipt.storePhone && <small>Telepon {receipt.storePhone}</small>}
      </div></header>
      <dl className={styles.receiptFacts}>
        <div><dt>Nomor nota</dt><dd><strong className={styles.receiptNumber}>{receipt.invoiceNumber || "Nota tanpa nomor"}</strong></dd></div>
        <div><dt>Tanggal</dt><dd>{dateTime.format(new Date(receipt.date))} WIB</dd></div>
        <div><dt>Pelanggan</dt><dd>{receipt.customerName || "Pelanggan Umum"}</dd></div>
        <div><dt>Sales</dt><dd>{receipt.salesName || "Belum tercatat"}</dd></div>
        <div><dt>Pembayaran</dt><dd>{methods[receipt.paymentMethod] ?? receipt.paymentMethod}</dd></div>
        <div><dt>Status</dt><dd>{receipt.status === "COMPLETED" && receipt.paymentMethod === "TEMPO" && receipt.amountPaid < receipt.total
          ? "Belum lunas" : statuses[receipt.status] ?? receipt.status}</dd></div>
      </dl>
      <table><thead><tr><th scope="col">No.</th><th scope="col">Barang atau jasa</th><th scope="col">Jumlah</th>
        <th scope="col">Harga satuan</th><th scope="col">Total</th></tr></thead>
        <tbody>{receipt.items.map((item, index) => <tr key={index}>
          <td>{index + 1}</td>
          <td>{item.label}</td><td>{item.quantity.toLocaleString("id-ID")}{item.unit && ` ${item.unit}`}</td>
          <td>{formatRupiahPrecise(item.unitPrice)}</td><td>{formatRupiahPrecise(item.total)}</td>
        </tr>)}</tbody></table>
      <dl className={styles.receiptTotals}>
        <div><dt>Subtotal</dt><dd>{formatRupiahPrecise(receipt.subtotal)}</dd></div>
        {receipt.discount > 0 && <div><dt>Diskon</dt><dd>{formatRupiahPrecise(receipt.discount)}</dd></div>}
        {receipt.tax > 0 && <div><dt>Pajak</dt><dd>{formatRupiahPrecise(receipt.tax)}</dd></div>}
        {receipt.amountPaid > 0 && <div><dt>Dibayar</dt><dd>{formatRupiahPrecise(receipt.amountPaid)}</dd></div>}
        {receipt.change > 0 && <div><dt>Kembalian</dt><dd>{formatRupiahPrecise(receipt.change)}</dd></div>}
        <div><dt>Total nota</dt><dd>{formatRupiahPrecise(receipt.total)}</dd></div>
      </dl>
    </article>}
    <div className={styles.receiptActions}><button type="button" className={styles.generate}
      onClick={() => {
        setPrintError(false);
        if (receipt.printing) void printPrintingReceiptPdf(receipt.printing, receipt).catch(() => setPrintError(true));
        else if (paper.current) setPrintError(!printReceipt(paper.current));
      }}>
      <Printer size={16} aria-hidden="true" /> Cetak struk
    </button></div>
    {printError && <p role="alert">Struk belum bisa dicetak. Periksa izin pop-up, lalu coba lagi.</p>}
  </>;
}
