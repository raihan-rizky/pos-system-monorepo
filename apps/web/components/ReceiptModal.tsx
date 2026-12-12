"use client";

import React, { useState } from "react";
import { TransactionCustomPriceSummary } from "@/features/pos-checkout/components/TransactionCustomPriceSummary";
import { DraftReceiptModal } from "./DraftReceiptModal";
import { InvoicePrintModal } from "./InvoicePrintModal";
import { SuratJalanBundleButton } from "@/features/surat-jalan/components/SuratJalanBundleButton";
import { Modal, Button } from "@pos/ui";
import { formatDate } from "@/lib/utils";
import type { Transaction } from "@/hooks/useTransactions";
import { useReceiptTax } from "@/features/transaction-tax/hooks/useReceiptTax";
import { TaxField } from "@/features/transaction-tax/components/TaxField";
import { PrintingReceiptTransactionModal } from "@/features/printing-receipts/components/PrintingReceiptTransactionModal";

import { RegularReceiptPreview } from "./RegularReceiptPreview";
import { ReceiptHistoryPreview } from "@/features/receipt-changes/components/ReceiptHistoryPreview";
import { useReceiptHistoryPreview } from "@/features/receipt-changes/components/useReceiptHistoryPreview";

interface ReceiptModalProps {
  open: boolean;
  onClose: () => void;
  transaction: Transaction;
  draftPrintDivision?: string;
  portalRoot?: HTMLElement | null;
}

export function ReceiptModal({
  open,
  onClose,
  transaction: initialTransaction,
  draftPrintDivision,
  portalRoot,
}: ReceiptModalProps) {
  const isPrintingReceipt = Boolean(initialTransaction.printingReceipt || initialTransaction.printingSubcategory);
  const history = useReceiptHistoryPreview(initialTransaction.id, open && !isPrintingReceipt && initialTransaction.status !== "DRAFT");
  const tax = useReceiptTax(initialTransaction, open && !isPrintingReceipt && initialTransaction.status !== "DRAFT");
  const transaction = tax.transaction;
  const [showPrintModal, setShowPrintModal] = useState(false);
  const items = transaction.items ?? [];
  const isDraft = transaction.status === "DRAFT";
  const isVoided = transaction.status === "VOIDED";
  const isRefunded = transaction.status === "REFUNDED";
  const isCancelled = isVoided || isRefunded;
  const invoiceDateChangeLogs = transaction.invoiceDateChangeLogs ?? [];

  if (isPrintingReceipt) {
    return <PrintingReceiptTransactionModal open={open} onClose={onClose} transaction={initialTransaction} />;
  }

  // ── DRAFT transactions: render the A4 formal invoice directly ──
  if (isDraft) {
    return (
      <DraftReceiptModal
        open={open}
        onClose={onClose}
        transaction={transaction}
        initialDivision={draftPrintDivision}
      />
    );
  }

  const modalTitle = isVoided
    ? "Invoice Dibatalkan"
    : isRefunded
      ? "Invoice Direfund"
      : isDraft
        ? "Faktur Sementara"
        : "Transaksi Berhasil";

  return (
    <><Modal open={open && !history.active} onClose={onClose} title={modalTitle} size="5xl" portalRoot={portalRoot}>
      <div className="space-y-6">
        {history.allowed && <div className="flex justify-end print:hidden"><Button variant="secondary" onClick={history.show} autoFocus={history.returnFocus}>Perubahan nota</Button></div>}
        <TransactionCustomPriceSummary items={items} />
        <TaxField tax={tax} />
        <RegularReceiptPreview transaction={transaction} open={open} />

        {invoiceDateChangeLogs.length > 0 && (
          <section className="print:hidden rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <h3 className="text-sm font-bold text-amber-900">
              Riwayat Perubahan Tanggal Invoice
            </h3>
            <div className="mt-3 space-y-3">
              {invoiceDateChangeLogs.map((change) => (
                <div
                  key={change.id}
                  className="rounded-lg border border-amber-200 bg-white p-3 text-sm"
                >
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <div className="font-semibold text-surface-900">
                      {formatDate(new Date(change.oldInvoiceDate))} menjadi{" "}
                      {formatDate(new Date(change.newInvoiceDate))}
                    </div>
                    <div className="text-xs text-surface-500">
                      {formatDate(new Date(change.createdAt))}
                    </div>
                  </div>
                  <div className="mt-2 grid gap-2 text-xs text-surface-600 sm:grid-cols-2">
                    <div>
                      <span className="font-semibold text-surface-700">
                        Nomor lama:
                      </span>{" "}
                      {change.oldDocumentNumber ?? "-"}
                    </div>
                    <div>
                      <span className="font-semibold text-surface-700">
                        Nomor baru:
                      </span>{" "}
                      {change.newDocumentNumber ?? "-"}
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-surface-700">
                    <span className="font-semibold">Alasan:</span>{" "}
                    {change.reason}
                  </p>
                  <p className="mt-1 text-xs text-surface-500">
                    Diubah oleh {change.actorName || change.actorRole}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Actions (Not Printed) */}
        <div className="flex gap-3 print:hidden  sticky bottom-[-16px] z-10 bg-white pt-4 pb-4 -mx-6 px-6 border-t border-gray-100 shadow-[0_-4px_10px_-1px_rgba(0,0,0,0.05)] mt-4">
          <Button
            variant="secondary"
            size="lg"
            onClick={onClose}
            className="flex-1"
          >
            Tutup
          </Button>
          {!isCancelled && (
            <>
              <div className="flex-1">
                <SuratJalanBundleButton transaction={transaction} />
              </div>
              <Button
                variant="accent"
                size="lg"
                disabled={!tax.ready || tax.saving || tax.invalid}
                onClick={async () => {
                  try { await tax.ensureSaved(); setShowPrintModal(true); } catch { /* Field shows the save error. */ }
                }}
                className="flex-1"
              >
                Cetak Invoice
              </Button>
            </>
          )}
        </div>

        {/* Print size selector modal */}
        <InvoicePrintModal
          open={showPrintModal}
          onClose={() => setShowPrintModal(false)}
        />
      </div>
    </Modal>
    {history.active && <ReceiptHistoryPreview transactionId={initialTransaction.id} onClose={history.close} />}</>
  );
}
