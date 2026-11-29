"use client";

import React, { useId, useState } from "react";
import { Modal, Input, Button } from "@pos/ui";
import { AlertCircle } from "lucide-react";
import { useCloseShift, useCloseShiftSummary, CashierShift } from "@/hooks/useShift";
import { formatRupiah, formatDate } from "@/lib/utils";

interface CloseShiftModalProps {
  open: boolean;
  onClose: () => void;
  shift: CashierShift | null;
}

export function CloseShiftModal({ open, onClose, shift }: CloseShiftModalProps) {
  const amountId = useId();
  const noteId = useId();
  const [closingBalance, setClosingBalance] = useState<string>("");
  const [note, setNote] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const { mutateAsync: closeShift, isPending } = useCloseShift();
  const {
    data: summary,
    isLoading: summaryLoading,
    isError: summaryError,
  } = useCloseShiftSummary(shift?.id, open && !!shift && !shift.isLocalOnly);

  if (!shift || !open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!closingBalance) {
      setSubmitError("Pemasukan uang fisik wajib diisi.");
      return;
    }

    try {
      await closeShift({
        shiftId: shift.id,
        closingBalance: Number(closingBalance),
        note: note || undefined
      });
      setClosingBalance("");
      setNote("");
      onClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "Gagal menutup shift. Coba lagi.",
      );
    }
  };

  const currentClosing = closingBalance === "" ? 0 : Number(closingBalance);
  const hasClosingInput = closingBalance !== "" && Number.isFinite(currentClosing) && currentClosing >= 0;
  const expectedBalance = summary?.expectedBalance ?? null;
  const discrepancy =
    hasClosingInput && expectedBalance !== null ? currentClosing - expectedBalance : null;
  const discrepancyTone = discrepancy === null ? "text-surface-500"
    : discrepancy < 0 ? "text-red-700" : discrepancy > 0 ? "text-amber-800" : "text-green-800";
  const discrepancyDescription = discrepancy === null ? null
    : discrepancy < 0 ? "Kas kurang" : discrepancy > 0 ? "Kas lebih" : "Uang laci sesuai";

  return (
    <Modal open={open} onClose={onClose} title="Tutup Shift Kasir" size="lg">
      <div className="mb-5 overflow-hidden rounded-xl border border-surface-200 bg-surface-50">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 pt-4">
          <h3 className="text-sm font-bold text-surface-900">Rekap laci</h3>
          <p className="text-xs text-surface-600">
            Mulai <time dateTime={shift.openedAt}>{formatDate(shift.openedAt)}</time>
          </p>
        </div>
        <dl className="space-y-2 p-4 text-sm" aria-busy={summaryLoading}>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
            <dt className="text-surface-600">Modal awal</dt>
            <dd className="font-mono font-semibold tabular-nums text-surface-900">{formatRupiah(shift.openingBalance)}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
            <dt className="text-surface-600">Kas bersih masuk</dt>
            <dd className="font-mono font-semibold tabular-nums text-surface-900">
              {summary ? formatRupiah(summary.totalCashTransactions) : "—"}
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-t border-dashed border-surface-200 pt-3">
            <dt className="font-semibold text-surface-900">Saldo perkiraan</dt>
            <dd className="font-mono text-lg font-bold tabular-nums text-surface-900">
              {expectedBalance === null ? "—" : formatRupiah(expectedBalance)}
            </dd>
          </div>
        </dl>
        {summaryLoading && <p role="status" className="px-4 pb-3 text-xs text-surface-600">Memuat rekap kas…</p>}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {shift.isLocalOnly && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
            Penutupan disimpan di perangkat. Ringkasan dan selisih kas dihitung setelah shift dan transaksinya tersinkronisasi.
          </p>
        )}
        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-danger-50 px-3 py-2.5 text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        {summaryError && (
          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
            Rekap kas belum bisa dimuat. Saldo dihitung kembali saat shift ditutup.
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Input
              id={amountId}
              label="Uang fisik di laci"
              type="number"
              inputMode="numeric"
              required
              min="0"
              value={closingBalance}
              onChange={(e) => {
                setClosingBalance(e.target.value);
                setSubmitError(null);
              }}
              placeholder="0"
              icon={<span aria-hidden="true" className="text-sm font-semibold">Rp</span>}
              className="h-12 pl-11 font-mono text-lg font-bold tabular-nums"
            />
            {hasClosingInput && <p className="mt-1 pl-1 text-xs tabular-nums text-surface-600">{formatRupiah(currentClosing)}</p>}
          </div>
          <div className="min-w-0 rounded-xl border border-surface-200 bg-white px-3 py-2.5">
            <p className="text-sm font-medium text-surface-700">Selisih</p>
            <output htmlFor={amountId} className={`block break-words font-mono text-lg font-bold tabular-nums ${discrepancyTone}`}>
              {discrepancy === null ? "—" : (discrepancy > 0 ? "+" : "") + formatRupiah(discrepancy)}
            </output>
            {discrepancyDescription && <p className={`text-xs font-medium ${discrepancyTone}`}>{discrepancyDescription}</p>}
          </div>
        </div>

        <Input
          id={noteId}
          label="Catatan (opsional)"
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        <div className="flex gap-3 border-t border-surface-100 pt-4">
          <Button type="button" variant="secondary" onClick={onClose} className="flex-1" disabled={isPending}>
            Batal
          </Button>
          <Button type="submit" variant="danger" className="flex-1" loading={isPending}>
            {isPending ? "Menutup shift…" : "Akhiri Shift"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
