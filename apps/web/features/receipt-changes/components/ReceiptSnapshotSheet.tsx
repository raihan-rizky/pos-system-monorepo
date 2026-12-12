import type { ReceiptChangeSnapshot } from "../types";
import { formatReceiptCurrency, formatReceiptDate, formatReceiptPaymentMethod, formatReceiptStatus } from "../lib/receipt-comparison";
import styles from "./ReceiptSnapshotSheet.module.css";

export type ReceiptPreviewStore = { name: string; address?: string | null; phone?: string | null };

export function ReceiptSnapshotSheet({ snapshot, store, changedTargets = [] }: {
  snapshot: ReceiptChangeSnapshot;
  store?: ReceiptPreviewStore;
  changedTargets?: readonly string[];
}) {
  const changed = new Set(changedTargets);
  const unpaid = snapshot.total > snapshot.amountPaid && (snapshot.status === "DP" || snapshot.paymentMethod === "TEMPO");
  const status = unpaid ? "Belum lunas" : ({ VOIDED: "Dibatalkan", REFUNDED: "Direfund", PENDING_APPROVAL: "Menunggu persetujuan" } as Record<string, string>)[snapshot.status] ?? formatReceiptStatus(snapshot.status);
  const taxMethod = ({ STANDARD: "Standar", DPP_NILAI_LAIN: "DPP nilai lain", EXCLUSIVE: "Eksklusif", INCLUSIVE: "Inklusif" } as Record<string, string>)[snapshot.taxMethod] ?? snapshot.taxMethod;
  const show = (key: string, value: unknown) => Boolean(value) || changed.has(key);
  return <article className={styles.sheet} aria-label="Faktur dari versi nota tersimpan">
    <header className={styles.header}>
      <img src="/images/logo_teladan.png" width={64} height={64} alt="Logo Teladan" />
      <div><h3>FAKTUR PENJUALAN</h3><strong>{store?.name || "Identitas toko belum dimuat"}</strong>
        {store?.address && <p>{store.address}</p>}{store?.phone && <p>Telp: {store.phone}</p>}
      </div>
    </header>
    <div className={styles.information}>
      <dl>
        <div><dt>ID Transaksi</dt><dd data-receipt-target="transaction:invoiceNumber" className={styles.invoice}>{snapshot.invoiceNumber?.replace(/-/g, "/") || "Tanpa nomor nota"}</dd></div>
        <div><dt>Pelanggan</dt><dd data-receipt-target="transaction:customerName">{snapshot.customerName || "Tanpa nama pelanggan"}</dd></div>
        <div><dt>Sales</dt><dd data-receipt-target="transaction:salesName">{snapshot.salesName || "Tidak tercatat"}</dd></div>
      </dl>
      <dl>
        <div><dt>Tanggal</dt><dd data-receipt-target="transaction:invoiceDate">{formatReceiptDate(snapshot.invoiceDate)}</dd></div>
        <div><dt>Pajak</dt><dd><span data-receipt-target="totals:taxRate">{snapshot.taxRate === null ? "Tidak tercatat" : `${snapshot.taxRate}%`}</span> <span data-receipt-target="totals:taxMethod">({taxMethod})</span></dd></div>
        <div><dt>Pembayaran</dt><dd><span data-receipt-target="payments:paymentMethod">{formatReceiptPaymentMethod(snapshot.paymentMethod)}</span> <strong data-receipt-target="transaction:status" className={styles.status}>({status})</strong></dd></div>
      </dl>
    </div>
    <table className={styles.items}>
      <caption className={styles.hidden}>Barang pada versi nota ini</caption>
      <thead><tr><th scope="col">No</th><th scope="col">Nama Barang</th><th scope="col">Qty</th><th scope="col">Harga Satuan</th><th scope="col">Total</th></tr></thead>
      <tbody>{snapshot.items.map((item, index) => <tr key={index} data-receipt-target={`item:${index}`}>
        <td>{index + 1}</td>
        <td><strong data-receipt-target={`item:${index}:name`}>{item.documentName || item.productName}</strong>
          {show(`item:${index}:material`, item.material) && <p>Bahan: <span data-receipt-target={`item:${index}:material`}>{item.material || "Kosong"}</span></p>}
          {show(`item:${index}:size`, item.size) && <p>Ukuran: <span data-receipt-target={`item:${index}:size`}>{item.size || "Kosong"}</span></p>}
          {show(`item:${index}:serviceNote`, item.serviceNote) && <p data-receipt-target={`item:${index}:serviceNote`}>{item.serviceNote || "Tanpa catatan layanan"}</p>}
          {show(`item:${index}:discount`, item.discount) && <p>Diskon: <span data-receipt-target={`item:${index}:discount`}>{formatReceiptCurrency(item.discount)}</span></p>}
        </td>
        <td><span data-receipt-target={`item:${index}:quantity`}>{item.quantity}</span> <span data-receipt-target={`item:${index}:unit`}>{item.unit}</span></td>
        <td data-receipt-target={`item:${index}:unitPrice`}>{item.unitPrice.toLocaleString("id-ID")}</td>
        <td data-receipt-target={`item:${index}:subtotal`}>{item.subtotal.toLocaleString("id-ID")}</td>
      </tr>)}
        {Array.from({ length: Math.max(0, 5 - snapshot.items.length) }, (_, index) => <tr key={`blank-${index}`} aria-hidden="true"><td>&nbsp;</td><td /><td /><td /><td /></tr>)}
      </tbody>
    </table>
    <div className={styles.bottom}>
      <div className={styles.note}><strong>Catatan</strong><p data-receipt-target="transaction:note">{snapshot.note || "Tidak ada catatan"}</p></div>
      <dl className={styles.totals}>
        <div><dt>Subtotal</dt><dd data-receipt-target="totals:subtotal">{formatReceiptCurrency(snapshot.subtotal)}</dd></div>
        <div><dt>Diskon</dt><dd data-receipt-target="totals:discount">{formatReceiptCurrency(snapshot.discount)}</dd></div>
        <div><dt>Pajak</dt><dd data-receipt-target="totals:tax">{formatReceiptCurrency(snapshot.tax)}</dd></div>
        <div className={styles.grandTotal}><dt>GRAND TOTAL</dt><dd data-receipt-target="totals:total">{formatReceiptCurrency(snapshot.total)}</dd></div>
        <div><dt>Dibayar</dt><dd data-receipt-target="payments:amountPaid">{formatReceiptCurrency(snapshot.amountPaid)}</dd></div>
        <div><dt>Kembali</dt><dd data-receipt-target="payments:change">{formatReceiptCurrency(snapshot.change)}</dd></div>
        {unpaid && <div><dt>Sisa tagihan</dt><dd>{formatReceiptCurrency(Math.max(0, snapshot.total - snapshot.amountPaid))}</dd></div>}
      </dl>
    </div>
    <footer className={styles.paymentDetails}>
      <div><strong>Rincian pembayaran: </strong><span data-receipt-target="payments:payments">{snapshot.payments.length ? snapshot.payments.map(payment => `${formatReceiptPaymentMethod(payment.method)} ${formatReceiptCurrency(payment.amount)}`).join("; ") : "Tidak tercatat"}</span></div>
      {(snapshot.debtPayments.length > 0 || changed.has("payments:debtPayments")) && <div><strong>Pelunasan: </strong><span data-receipt-target="payments:debtPayments">{snapshot.debtPayments.length ? snapshot.debtPayments.map(payment => `${formatReceiptPaymentMethod(payment.method)} ${formatReceiptCurrency(payment.amount)}`).join("; ") : "Belum ada pelunasan"}</span></div>}
    </footer>
  </article>;
}
