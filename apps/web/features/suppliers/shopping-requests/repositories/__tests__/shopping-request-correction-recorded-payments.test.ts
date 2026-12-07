import { describe, expect, it } from "vitest";
import type { ShoppingRequestCorrectionInput } from "../../types/shopping-request-correction";
import { prepareCorrectionRecordedPayments } from "../shopping-request-correction-recorded-payments";

const current = {
  sources: [{ paymentId: "expense", sourceKind: "TRANSFER_EXPENSE", amount: "39837000.00", paidAt: "2026-11-18" }],
  allocations: [{ paymentId: "expense", sourceKind: "TRANSFER_EXPENSE", method: "TRANSFER", amount: "39837000.00" }],
} satisfies Parameters<typeof prepareCorrectionRecordedPayments>[0]["current"];

const payment: ShoppingRequestCorrectionInput["payment"] = {
  followSchedule: true, method: null, dueDate: "2026-12-16", corrections: [], allocations: current.allocations,
};
const schedule = [
  { method: "TRANSFER", amount: "26850000.00", dueDate: null, note: null },
  { method: "GIRO", amount: "13894200.00", dueDate: "2026-12-16", note: null },
] satisfies Parameters<typeof prepareCorrectionRecordedPayments>[0]["schedule"];
const input = {
  purchaseId: "purchase", paymentKey: "correction", total: "40744200.00", current, payment, schedule,
};

describe("rencana pembayaran tercatat dari koreksi", () => {
  it("menyesuaikan Transfer lama dan menambahkan Giro sesuai tanggal jadwal", () => {
    const result = prepareCorrectionRecordedPayments(input);

    expect(result.schedule[0]).toMatchObject({ transferPaidAt: "2026-11-18" });
    expect(result.corrections).toEqual([{ ...current.sources[0], amount: "26850000.00" }]);
    expect(result.recordedPayments).toMatchObject([{ method: "GIRO", amount: "13894200.00", paidAt: "2026-12-16" }]);
    expect(result.paymentPlan.paid).toBe("40744200.00");
    expect(prepareCorrectionRecordedPayments(input).recordedPayments).toEqual(result.recordedPayments);
  });

  it("menggunakan kembali catatan Giro saat hanya tanggal Transfer berubah", () => {
    const initial = prepareCorrectionRecordedPayments(input);
    const updated = prepareCorrectionRecordedPayments({
      ...input,
      paymentKey: "change-transfer-date",
      current: initial.paymentPlan,
      schedule: initial.schedule.map(row => row.method === "TRANSFER" ? { ...row, transferPaidAt: "2026-12-01" } : row),
    });

    expect(updated.recordedPayments).toEqual([]);
    expect(updated.corrections).toEqual([
      { paymentId: "expense", sourceKind: "TRANSFER_EXPENSE", amount: "26850000.00", paidAt: "2026-12-01" },
    ]);
    expect(updated.paymentPlan.paid).toBe("40744200.00");
  });

  it("meminta tanggal untuk tahap Transfer yang tidak cocok dengan riwayat lama", () => {
    expect(() => prepareCorrectionRecordedPayments({
      ...input,
      schedule: [
        { method: "TRANSFER", amount: "17000000.00", dueDate: null, note: null },
        { method: "TRANSFER", amount: "9850000.00", dueDate: null, note: null },
        schedule[1],
      ],
    })).toThrow("Tanggal bayar Transfer");
  });

  it("menolak pembayaran manual yang melebihi sisa pembelian", () => {
    expect(() => prepareCorrectionRecordedPayments({
      ...input,
      payment: { ...payment, followSchedule: false, additions: [{
        clientId: "62bae139-e890-416d-8cac-f3a71b5b42db", method: "TRANSFER", amount: "1000000.00", paidAt: "2026-12-01",
      }] },
    })).toThrow("sisa utang");
  });

  it("menolak koreksi langsung pada catatan yang sedang mengikuti jadwal", () => {
    expect(() => prepareCorrectionRecordedPayments({
      ...input, payment: { ...payment, corrections: [{ ...current.sources[0], paidAt: "2026-12-01" }] },
    })).toThrow("Ikuti jadwal pembayaran");
  });
});
