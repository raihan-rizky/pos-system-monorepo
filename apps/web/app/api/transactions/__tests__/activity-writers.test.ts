import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "../[id]/route";
import { POST as cancelDraft } from "../[id]/cancel-draft/route";
import { POST as rejectPending } from "../[id]/reject/route";

const { state, user } = vi.hoisted(() => ({
  state: {
    row: {} as Record<string, unknown>,
    activity: [] as Array<Record<string, unknown>>,
    changes: [] as Array<Record<string, unknown>>,
    failActivity: false,
    paymentsOnLock: null as Array<{ id: string; method: string }> | null,
  },
  user: { id: "actor", name: "Rani", username: "rani", role: "OWNER", storeId: "store" },
}));

vi.mock("@/lib/rbac/guard", () => ({
  requirePermission: async () => user,
  handleAuthError: () => null,
  canAuthenticatedUserPerform: async () => true,
}));

vi.mock("@pos/db", () => {
  type Fields = Record<string, unknown>;
  const matchingRow = (where: Fields) =>
    Object.entries(where).every(([key, value]) => state.row[key] === value);
  const find = async ({ where }: { where: Fields }) =>
    matchingRow(where) ? structuredClone(state.row) : null;
  const update = async ({ where, data }: { where: Fields; data: Fields }) => {
    if (!matchingRow(where)) throw new Error("Transaksi berubah");
    Object.assign(state.row, data);
    return structuredClone(state.row);
  };
  const insertActivity = async ({ data }: { data: Fields }) => {
    if (state.failActivity) throw new Error("Penyimpanan aktivitas gagal");
    const row = { id: "activity", ...data };
    state.activity.push(row);
    return row;
  };
  const transaction = {
    findFirst: find,
    findFirstOrThrow: async (query: { where: Fields }) => {
      const found = await find(query);
      if (!found) throw new Error("Transaksi hilang");
      return found;
    },
    update,
    updateMany: async (query: { where: Fields; data: Fields }) => {
      if (!matchingRow(query.where)) return { count: 0 };
      await update(query);
      return { count: 1 };
    },
  };
  const tx = {
    transaction,
    transactionReceiptChange: { create: async ({ data }: { data: Fields }) => {
      const id = `change-${state.changes.length + 1}`;
      state.changes.push({ id, ...structuredClone(data) });
      return { id, createdAt: new Date("2026-12-12T01:00:00Z") };
    } },
    transactionActivity: {
      createMany: async ({ data }: { data: Fields[] }) => {
        for (const row of data) await insertActivity({ data: row });
        return { count: data.length };
      },
    },
    $queryRaw: async () => {
      if (state.paymentsOnLock) state.row.payments = structuredClone(state.paymentsOnLock);
      return [{ id: state.row.id }];
    },
  };
  return {
    Prisma: {},
    db: {
      transaction,
      $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => {
        const previous = structuredClone({ row: state.row, activity: state.activity, changes: state.changes });
        try {
          return await callback(tx);
        } catch (error) {
          Object.assign(state, previous);
          throw error;
        }
      },
    },
  };
});

const context = { params: Promise.resolve({ id: "txn" }) };
const request = () => new Request("http://localhost/api/transactions/txn", { method: "POST" });
function patch(body: Record<string, unknown>) {
  return PATCH(new Request("http://localhost/api/transactions/txn", {
    method: "PATCH",
    body: JSON.stringify(body),
  }), context);
}

beforeEach(() => {
  state.row = {
    id: "txn", storeId: "store", status: "COMPLETED", invoiceNumber: "INV-001", draftNumber: "PNW-001",
    printingSubcategory: null, printingReceipt: null, suratJalan: [], payments: [],
    total: 100, amountPaid: 100, paymentMethod: "CASH", note: null,
    customerId: null, customerName: null, salespersonId: null, salesName: null,
    invoiceDate: new Date("2026-12-12T00:00:00Z"), items: [], debtPaymentLogs: [],
    subtotal: 100, discount: 0, tax: 0, taxRate: null, taxMethod: "EXCLUSIVE", change: 0,
  };
  state.activity = [];
  state.changes = [];
  state.failActivity = false;
  state.paymentsOnLock = null;
});

describe("aktivitas transaksi pada Riwayat", () => {
  it("mencatat perubahan sales sekali dan mengabaikan simpan ulang", async () => {
    expect((await patch({ salesName: "Dewi" })).status).toBe(200);
    expect((await patch({ salesName: "Dewi" })).status).toBe(200);
    expect(state.row.salesName).toBe("Dewi");
    expect(state.activity.filter(entry => entry.source !== "receipt_change")).toEqual([expect.objectContaining({
      storeId: "store", transactionId: "txn", invoiceNumber: "INV-001",
      source: "transaction", kind: "transaction.edited", actorId: "actor",
    })]);
    expect(state.activity.filter(entry => entry.source === "receipt_change")).toHaveLength(1);
    expect(state.changes).toHaveLength(1);
  });

  it("mempertahankan rincian pembayaran campuran yang tersimpan sebelum baris dikunci", async () => {
    state.row.payments = [{ id: "cash", method: "CASH" }];
    state.paymentsOnLock = [{ id: "cash", method: "CASH" }, { id: "card", method: "DEBIT" }];
    expect((await patch({ paymentMethod: "QRIS" })).status).toBe(200);
    expect(state.row.payments).toEqual(state.paymentsOnLock);
    expect(state.activity.filter(entry => entry.source !== "receipt_change")).toEqual([expect.objectContaining({ kind: "payment.method_changed", nextValue: "QRIS" })]);
  });

  it("membatalkan perubahan saat catatan aktivitas gagal disimpan", async () => {
    state.failActivity = true;
    expect((await patch({ salesName: "Dewi" })).status).toBe(500);
    expect(state.row.salesName).toBeNull();
    expect(state.activity).toEqual([]);
  });

  it("membedakan refund dari pengeditan transaksi", async () => {
    expect((await patch({ status: "REFUNDED" })).status).toBe(200);
    expect(state.row.status).toBe("REFUNDED");
    expect(state.activity.filter(entry => entry.source === "transaction")).toEqual([expect.objectContaining({
      source: "transaction", kind: "transaction.refunded", transactionId: "txn",
    })]);
    expect(state.activity.filter(entry => entry.source === "receipt_change")).toEqual([expect.objectContaining({
      kind: "receipt.changed", receiptChangeId: "change-1", receiptChangeSections: ["payments"],
    })]);
    expect(state.changes).toHaveLength(1);
  });

  it("mencatat pembatalan draft dengan nomor penawaran dan mengabaikan percobaan ulang", async () => {
    state.row.status = "DRAFT";
    state.row.invoiceNumber = null;
    expect((await cancelDraft(request(), context)).status).toBe(200);
    expect((await cancelDraft(request(), context)).status).toBe(409);
    expect(state.activity).toEqual([expect.objectContaining({
      source: "transaction", kind: "draft.cancelled", invoiceNumber: "PNW-001",
    })]);
  });

  it("membedakan penolakan pengajuan dari pembatalan draft", async () => {
    state.row.status = "PENDING_APPROVAL";
    expect((await rejectPending(request(), context)).status).toBe(200);
    expect(state.row.status).toBe("VOIDED");
    expect(state.activity).toEqual([expect.objectContaining({
      source: "transaction", kind: "transaction.rejected", invoiceNumber: "INV-001",
    })]);
  });
});
