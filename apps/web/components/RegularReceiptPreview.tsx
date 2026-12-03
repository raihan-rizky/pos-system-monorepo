"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import type { Transaction } from "@/hooks/useTransactions";
import { useStoreSettings } from "@/hooks/useSettings";
import { formatDate } from "@/lib/utils";
import { buildReceiptPaymentLines, getReceiptPrintStatus } from "@/lib/receipt-payment-lines";
import { getFinalReceiptDocumentName } from "@/features/transaction-history/helpers/receipt-item-name";
import { formatDraftNumberForDisplay } from "@/features/transactions-draft/helpers/draft-number";
import { formatTaxRate, getTransactionTaxRate } from "@/features/transaction-tax/helpers/tax-calculation";
import { StatusBanner } from "./StatusBanner";
import "./receipt-print.css";

/** Default page height in px (165mm ≈ 623px at 96dpi). */
const DEFAULT_PAGE_H_PX = 623;

// ── Fix #10: inline styles instead of dynamic Tailwind classes ──────
/** Status → style mapping (purge-safe: no dynamic class generation). */
const STATUS_STYLE_MAP: Record<string, { label: string; color: string }> = {
  DRAFT: { label: "BELUM LUNAS", color: "#b45309" },
  PENDING_APPROVAL: { label: "MENUNGGU PERSETUJUAN", color: "#1d4ed8" },
  DP: { label: "UANG MUKA (DP)", color: "#b45309" },
  VOIDED: { label: "DIBATALKAN", color: "#64748b" },
  REFUNDED: { label: "DIREFUND", color: "#dc2626" },
};
const DEFAULT_STATUS_STYLE = { label: "LUNAS", color: "#047857" };

function getReceiptStatusStyle(status: string, transaction: Transaction) {
  const hasUnpaidTempoBalance =
    transaction.paymentMethod === "TEMPO" &&
    (status === "COMPLETED" || status === "DP") &&
    Number(transaction.total) > Number(transaction.amountPaid);

  if (hasUnpaidTempoBalance) {
    return { label: "BELUM LUNAS", color: "#b45309" };
  }

  return STATUS_STYLE_MAP[status] ?? DEFAULT_STATUS_STYLE;
}

function formatReceiptSize(size?: string | null) {
  return size?.split(" = ")[0] ?? "";
}

export function RegularReceiptPreview({
  transaction,
  open = true,
  printId = "print-receipt",
}: {
  transaction: Transaction;
  open?: boolean;
  printId?: "print-receipt" | "print-main-receipt";
}) {
  const { data: storeSettings } = useStoreSettings();
  const transactionTaxRate = getTransactionTaxRate(transaction);
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [contentScale, setContentScale] = useState(1);

  const items = React.useMemo(() => transaction?.items || [], [transaction?.items]);
  const isDraft = transaction?.status === "DRAFT";

  const printStatus = getReceiptPrintStatus(transaction);
  const isVoided = transaction?.status === "VOIDED";
  const isRefunded = transaction?.status === "REFUNDED";
  const isCancelled = isVoided || isRefunded;
  const rawInvoice =
    transaction?.invoiceNumber ??
    formatDraftNumberForDisplay(transaction?.draftNumber) ??
    "";
  const displayInvoice = rawInvoice.replace(/-/g, "/");

  const storeName = storeSettings?.name || "TOKO TELADAN";

  const paymentsList = React.useMemo(
    () => buildReceiptPaymentLines(transaction, printStatus),
    [transaction, printStatus],
  );
  const displayNote = transaction?.note
    ? transaction.note.replace(/(?: \| )?Pelunasan(?: piutang)? [\d.,]+ \([A-Z]+\)(?:, [\d.,]+ \([A-Z]+\))*/g, "").trim()
    : null;

  // ── Dynamic scaling: measure content and shrink to fit one page ──
  useLayoutEffect(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    // Reset scale to 1 so we can measure the natural height
    setContentScale(1);

    // Use rAF to ensure the DOM has rendered at scale=1 before measuring
    requestAnimationFrame(() => {
      const containerH = container.clientHeight;
      const contentH = content.scrollHeight;

      if (contentH > containerH && containerH > 0) {
        // Shrink to fit, with a small safety margin (0.98)
        const scale = Math.max((containerH / contentH) * 0.98, 0.45);
        setContentScale(scale);
      } else {
        setContentScale(1);
      }
    });
  }, [items, open, transaction]);

  const storeAddress = storeSettings?.address || "Jl. Temu Putih No.30 Cilegon";
  const storePhone = storeSettings?.phone || "0254 393022";

  // ── Fix #10: returns inline color, not a Tailwind class ───────
  const statusInfo = getReceiptStatusStyle(printStatus ?? "COMPLETED", transaction);

  return (
    <div className="w-full overflow-x-auto pb-4">
      <div
        ref={containerRef}
        id={printId}
        className={`bg-white text-black font-sans mx-auto min-w-[210mm] max-w-[210mm] min-h-[165mm] print:w-[210mm] print:h-[165mm] print:-mt-4 box-border border border-surface-200 print:border-none shadow-sm print:shadow-none overflow-hidden text-xs ${isCancelled ? "opacity-80" : ""}`}
        style={{
          // Jika jumlah item lebih dari 5, atur ke 49%, jika tidak maka 50%
          "--print-top": items.length > 5 ? "49%" : "50%",
        } as React.CSSProperties}
      >
        <div
          ref={contentRef}
          className="p-4 print:p-4 print:pt-6 flex flex-col origin-top-left w-full"
          style={{
            transform: `scale(${contentScale})`,
            /* Scale shrinks rendered size; expand width to compensate
               so content still fills the page width. */
            width: `${100 / contentScale}%`,
            minHeight: `${100 / contentScale}%`,
          }}
        >
          {/* Fix #3: single data-driven StatusBanner */}
          <StatusBanner status={printStatus ?? ""} />

          {/* Header — logo + FAKTUR PENJUALAN + store info */}
          <div className="flex items-start gap-3 mb-2">
            <img
              src="/images/logo_teladan.png"
              alt="Logo Toko"
              className="w-16 h-16 object-contain"
            />
            <div className="flex-1">
              <h2 className="font-bold text-base text-black mb-0.5">
                FAKTUR PENJUALAN
              </h2>
              <p className="font-bold text-sm text-[#003366]">
                {storeName}
              </p>
              <p className="text-black text-[11px]">
                {storeAddress}
              </p>
              <p className="text-black text-[11px]">
                Telp: {storePhone}
              </p>
            </div>
          </div>

          <div
            className="w-full mb-3"
            style={
              {
                borderTop: isVoided
                  ? "2.5px dashed #94a3b8"
                  : isRefunded
                    ? "2.5px dashed #dc2626"
                    : "2.5px solid #cc0000",
                printColorAdjust: "exact",
                WebkitPrintColorAdjust: "exact",
              } as React.CSSProperties
            }
          />

          {/* Info */}
          <div className="grid grid-cols-2 gap-4 mb-3 text-[12px]">
            <div className="space-y-2">
              <div className="flex">
                <span className="w-32">
                  ID Transaksi
                </span>
                <span className="mr-4">:</span>
                <span className="font-bold text-[#cc0000]">
                  {displayInvoice}
                </span>
              </div>
              <div className="flex">
                <span className="w-32">Pelanggan</span>
                <span className="mr-4">:</span>
                <span className="font-bold">
                  {transaction?.customerName || "Pelanggan Umum"}
                </span>
              </div>
              <div className="flex">
                <span className="w-32">Sales</span>
                <span className="mr-4">:</span>
                <span className="font-bold">
                  {transaction?.salesName ||
                    transaction?.salesperson?.name ||
                    "-"}
                </span>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex">
                <span className="w-24">Tanggal</span>
                <span className="mr-4">:</span>
                <span>
                  {formatDate(
                    transaction?.invoiceDate ||
                      transaction?.createdAt ||
                      new Date().toISOString(),
                  )}
                </span>
              </div>
              <div className="flex">
                <span className="w-24">Pajak</span>
                <span className="mr-4">:</span>
                <span>{transactionTaxRate === 0 ? "-" : formatTaxRate(transactionTaxRate)}</span>
              </div>
              <div className="flex">
                <span className="w-24">Pembayaran</span>
                <span className="mr-4">:</span>
                <span>
                  {paymentsList.length > 0
                    ? paymentsList.map((p, idx) => (
                      <React.Fragment key={idx}>
                        <span style={{ color: p.subLabel === "DP" ? "#b45309" : (p.subLabel === "pelunasan" ? "#047857" : "inherit") }}>
                          {p.label}
                        </span>
                        {idx < paymentsList.length - 1 ? ", " : ""}
                      </React.Fragment>
                    ))
                    : "-"}
                  {" "}
                  <span className="font-bold" style={{ color: statusInfo.color }}>
                    ({statusInfo.label})
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* Table */}
          {(() => {
            const serviceItems = items.filter((item) => item.printingServiceId);
            const hasSize = serviceItems.length > 0;
            const isCompact = items.length > 5;
            const cellPad = isCompact ? "py-1 px-2" : "py-2 px-3";
            const tableFontSize = isCompact ? "text-[9px]" : "text-[11px]";
            const MIN_ROWS = 5;
            const emptyRowCount = Math.max(0, MIN_ROWS - items.length);
            return (
              <table
                className={`w-full border-collapse border border-black ${tableFontSize} mb-2 flex-grow-0 ${isCancelled ? "line-through opacity-60" : ""}`}
              >
                <thead>
                  <tr>
                    <th className={`border border-black ${cellPad} text-center w-10 font-extrabold text-black`}>No</th>
                    <th className={`border border-black ${cellPad} text-center w-64 font-extrabold text-black`}>Nama Barang</th>
                    {hasSize && (
                      <th className={`border border-black ${cellPad} text-center w-20 font-extrabold text-black`}>Ukuran</th>
                    )}
                    <th className={`border border-black ${cellPad} text-center w-16 font-extrabold text-black`}>Qty</th>
                    <th className={`border border-black ${cellPad} text-center w-28 font-extrabold text-black`}>Harga Satuan</th>
                    <th className={`border border-black ${cellPad} text-center w-32 font-extrabold text-black`}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, index) => (
                    <tr key={item.id ?? `item-${index}`}>
                      <td className={`border border-black ${cellPad} text-center`}>{index + 1}</td>
                      <td className={`border border-black ${cellPad}`}>
                        {getFinalReceiptDocumentName(item) || item.productName}
                        {Number(item.discount) > 0 && (
                          <div className="text-[0.9em]">{`Diskon item Rp${Number(item.discount).toLocaleString("id-ID")}`}</div>
                        )}
                      </td>
                      {hasSize && (
                        <td className={`border border-black ${cellPad} text-center`}>{formatReceiptSize(item.size) || "-"}</td>
                      )}
                      <td className={`border border-black ${cellPad} text-center`}>{item.quantity} {item.quotationUnit ?? (item.product?.unit || item.printingService?.unit || item.rawMaterialUnit || "pcs")}</td>
                      <td className={`border border-black ${cellPad} text-right`}>{Number(item.unitPrice).toLocaleString("id-ID")}</td>
                      <td className={`border border-black ${cellPad} text-right`}>{Number(item.subtotal).toLocaleString("id-ID")}</td>
                    </tr>
                  ))}
                  {/* Empty filler rows to maintain minimum 5 rows */}
                  {Array.from({ length: emptyRowCount }).map((_, i) => (
                    <tr key={`empty-${i}`}>
                      <td className={`border border-black ${cellPad} text-center`}>&nbsp;</td>
                      <td className={`border border-black ${cellPad}`}>&nbsp;</td>
                      {hasSize && (
                        <td className={`border border-black ${cellPad}`}>&nbsp;</td>
                      )}
                      <td className={`border border-black ${cellPad}`}>&nbsp;</td>
                      <td className={`border border-black ${cellPad}`}>&nbsp;</td>
                      <td className={`border border-black ${cellPad}`}>&nbsp;</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          })()}
          <div className="flex-1">
            {isCancelled && (
              <div className="text-[12px]">
                <span className="font-bold">
                  {isVoided ? "Dibatalkan" : "Direfund"}:{" "}
                </span>
                <span>Invoice ini tidak sah sebagai bukti pembayaran.</span>
              </div>
            )}
            {!isCancelled && isDraft && (
              <div className="text-[12px]">
                <span className="font-bold">Catatan: </span>
                <span>Faktur sementara</span>
              </div>
            )}
            {!isCancelled && displayNote && displayNote.length > 0 && (
              <div className="text-[12px]">
                <span className="font-bold">Catatan: </span>
                <span className="whitespace-pre-wrap break-words">{displayNote}</span>
              </div>
            )}
          </div>

          {/* Notes + Totals, mt-auto ensures this section sticks to the bottom, mb buat geser ke atas sedikit */}
          <div
            className="flex flex-col items-end mt-auto mb-4 text-[12px]"
          >

            <div className="flex flex-col items-end">
              <div className="flex w-[350px]">
                <div
                  className={`flex-1 flex items-center justify-end font-bold pr-4 py-2 ${isCancelled ? "line-through opacity-50" : ""}`}
                >
                  GRAND TOTAL
                </div>
                <div
                  className={`border border-black bg-[#e5e7eb] py-2 px-4 font-bold text-center w-[180px] ${isCancelled ? "line-through opacity-50" : ""}`}
                  style={
                    {
                      printColorAdjust: "exact",
                      WebkitPrintColorAdjust: "exact",
                    } as React.CSSProperties
                  }
                >
                  Rp {Number(transaction.total).toLocaleString("id-ID")}
                </div>
              </div>
              {!isCancelled && (
                <>
                  {paymentsList.length > 0 && (
                    <div className="flex w-[350px]">
                      <div className="flex-1 flex flex-col items-end justify-center pr-4 py-2">
                        <div className="font-bold uppercase">
                          {paymentsList.map((p, idx, arr) => (
                            <React.Fragment key={idx}>
                              <span style={{ color: p.subLabel === "DP" ? "#b45309" : (p.subLabel?.toLowerCase() === "pelunasan" ? "#047857" : "inherit") }}>
                                {p.label}
                              </span>
                              {idx < arr.length - 1 && " / "}
                            </React.Fragment>
                          ))}
                        </div>
                        {paymentsList.some(p => p.subLabel) && (
                          <div className="text-[9px] uppercase mt-[-2px]">
                            {paymentsList.filter(p => p.subLabel).map((p, idx, arr) => (
                              <React.Fragment key={idx}>
                                <span style={{ color: p.subLabel === "DP" ? "#b45309" : (p.subLabel?.toLowerCase() === "pelunasan" ? "#047857" : "#6b7280") }}>
                                  {p.subLabel}
                                </span>
                                {idx < arr.length - 1 && <span className="text-gray-500"> / </span>}
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="border-l border-r border-b border-black font-bold text-center w-[180px] flex items-stretch justify-center">
                        {paymentsList.map((p, idx) => (
                          <div key={idx} className={`flex-1 flex flex-col items-center justify-center py-2 px-1 ${idx > 0 ? "border-l border-black" : ""}`}>
                            <span className="text-[11px] whitespace-nowrap" style={{ color: p.subLabel === "DP" ? "#b45309" : (p.subLabel?.toLowerCase() === "pelunasan" ? "#047857" : "inherit") }}>
                              Rp {p.amountFormatted}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex w-[350px]">
                    <div className="flex-1 flex items-center justify-end font-bold pr-4 py-2">
                      {transaction.status === "DP" ? "SISA" : "KEMBALI"}
                    </div>
                    <div
                      className="border-l border-r border-b border-black py-2 px-4 font-bold text-center w-[180px]"
                      style={
                        printStatus === "DP"
                          ? { color: "#b45309" }
                          : undefined
                      }
                    >
                      Rp{" "}
                      {printStatus === "DP"
                        ? (
                          Number(transaction.total) -
                          Number(transaction.amountPaid)
                        ).toLocaleString("id-ID")
                        : Number(transaction.change).toLocaleString("id-ID")}
                    </div>
                  </div>
                </>
              )}
              {isCancelled && (
                <div className="flex w-[350px]">
                  <div className="flex-1 flex items-center justify-end font-bold pr-4 py-2">
                    {isVoided ? "DIBATALKAN" : "DIREFUND"}
                  </div>
                  <div
                    className="border-l border-r border-b border-black py-2 px-4 font-bold text-center w-[180px]"
                    style={{ color: isVoided ? "#64748b" : "#dc2626" }}
                  >
                    Rp 0
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
