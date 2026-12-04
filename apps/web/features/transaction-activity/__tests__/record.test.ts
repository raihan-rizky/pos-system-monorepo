import { afterEach, describe, expect, it, vi } from "vitest";
import { recordTransactionActivities, recordTransactionActivity } from "../server/record";

afterEach(() => vi.useRealTimers());

describe("pencatatan aktivitas transaksi", () => {
  it("menulis melalui klien transaksi pemanggil dengan waktu server dan identitas event", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T07:12:06Z"));
    const createMany = vi.fn().mockResolvedValue({ count: 1 });
    await recordTransactionActivity({ transactionActivity: { createMany } }, {
      storeId: "toko-a",
      transactionId: "transaksi-lama",
      invoiceNumber: "INV-001",
      source: "payment",
      kind: "payment.settled",
      label: "Pembayaran dilunasi",
      actor: { id: "kasir-a", name: "  Nadia  " },
      eventKey: "payment:123",
      previousValue: "DP",
      nextValue: "Lunas",
    });
    expect(createMany).toHaveBeenCalledWith({
      skipDuplicates: true,
      data: [{
        storeId: "toko-a", transactionId: "transaksi-lama", invoiceNumber: "INV-001",
        source: "payment", kind: "payment.settled", label: "Pembayaran dilunasi",
        actorId: "kasir-a", actorName: "Nadia", eventKey: "payment:123",
        previousValue: "DP", nextValue: "Lunas", summary: null,
        occurredAt: new Date("2026-12-04T07:12:06Z"), expiresAt: new Date("2027-02-04T07:12:06Z"),
        activityDay: "2026-12-04",
      }],
    });
  });

  it("meneruskan kegagalan agar perubahan bisnis dapat dibatalkan", async () => {
    const createMany = vi.fn().mockRejectedValue(new Error("write failed"));
    await expect(recordTransactionActivity({ transactionActivity: { createMany } }, {
      storeId: "toko-a", transactionId: "a", source: "stock", kind: "stock.moved", label: "Stok berubah",
    })).rejects.toThrow("write failed");
    expect(createMany.mock.calls[0][0].data[0].actorName).toBe("Sistem");
  });

  it("menulis aktivitas beberapa invoice dalam batch yang memakai waktu sama", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    const input = {
      storeId: "toko-a", source: "transaction" as const, kind: "transaction.customer-detached",
      label: "Tautan pelanggan dilepas",
    };
    await recordTransactionActivities({ transactionActivity: { createMany } }, [
      { ...input, transactionId: "a" }, { ...input, transactionId: "b" },
    ]);
    expect(createMany).toHaveBeenCalledTimes(1);
    const rows = createMany.mock.calls[0][0].data;
    expect(rows.map(({ transactionId }: { transactionId: string }) => transactionId)).toEqual(["a", "b"]);
    expect(rows[0].occurredAt).toEqual(rows[1].occurredAt);
  });
});
