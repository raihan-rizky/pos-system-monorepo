import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "../route";
import { getReceiptShipmentVersion } from "@/features/surat-jalan/server/receipt-shipment-sync";

const state = vi.hoisted(() => ({
  read: vi.fn(), locked: vi.fn(), save: vi.fn(), shipments: vi.fn(),
  saveShipment: vi.fn(), revision: vi.fn(), requirePermission: vi.fn(),
  inventoryProof: vi.fn(), inventoryWrite: vi.fn(), stockDelta: vi.fn(),
}));

vi.mock("@/lib/rbac/guard", () => ({
  requirePermission: state.requirePermission,
  handleAuthError: (error: { statusCode?: number }) =>
    error.statusCode ? Response.json({ message: "Akses ditolak" }, { status: error.statusCode }) : null,
}));
vi.mock("@/features/customer-debt/server/receivable-permission", () => ({
  requireReceivableChangePermission: vi.fn(),
}));
vi.mock("@/features/product-stock-groups/stock-group-lock", () => ({
  isStockMutationConflict: () => false,
  lockStockMutationRows: async (_tx: unknown, { productIds }: { productIds: string[] }) =>
    ({ lockedProductIds: productIds, lockedStockGroupIds: [] }),
}));
vi.mock("@/features/product-stock-groups/stock-mutations", () => ({
  applyProductStockDelta: state.stockDelta,
  applyProductStockDeltas: vi.fn(),
  StockMutationError: class extends Error {},
}));
vi.mock("@pos/db", () => ({
  db: {
    transaction: { findFirst: state.read },
    $transaction: (run: (tx: unknown) => unknown) => run({
      transactionActivity: { createMany: async () => ({ count: 1 }) },
      $queryRaw: vi.fn(),
      transaction: { findFirst: state.locked, update: state.save },
      suratJalanItem: { findMany: async () => [{ transactionItemId: "line" }] },
      suratJalan: { findMany: state.shipments, update: state.saveShipment },
      suratJalanReceiptRevision: { create: state.revision },
      inventoryLog: { findMany: state.inventoryProof, createMany: state.inventoryWrite },
      product: { findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.map(id => ({ id, unit: "pcs", isActive: true, stockGroupId: null, unitMultiplierToBase: 1 })),
      },
    }),
  },
}));

const item = {
  id: "line", productId: "product", productName: "Paku", documentName: null as string | null,
  quantity: 3, unitPrice: 1000, appliedUnitPrice: 1000, originalUnitPrice: 1000,
  subtotal: 3000, discount: 0,
};
function edit(quantity: number, receiptEdit?: object, fields?: Partial<typeof item>) {
  return PATCH(new Request("http://localhost/transactions/tx/items", {
    method: "PATCH", body: JSON.stringify({ items: [{ ...item, sourceItemId: item.id, quantity, ...fields }], receiptEdit }),
  }), { params: Promise.resolve({ id: "tx" }) });
}

describe("receipt item changes with an approved delivery", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    const tx = {
      id: "tx", status: "PENDING_APPROVAL", customerId: null, customerName: "Toko A",
      stockDeductionSource: "TRANSACTION", discount: 0, tax: 0, total: 3000,
      amountPaid: 0, change: 0, paymentMethod: "CASH", items: [item],
    };
    state.requirePermission.mockResolvedValue({ id: "owner", name: "Owner", storeId: "store-main" });
    state.read.mockResolvedValue(tx);
    state.locked.mockImplementation(async () => ({ ...tx, suratJalan: await state.shipments() }));
    state.shipments.mockResolvedValue([{
      id: "delivery", number: "SJ-01", status: "CONFIRMED", sequence: 1, recipientName: "Toko A",
      updatedAt: new Date("2026-12-02T00:00:00Z"),
      markingStatus: "UNMARKED", markingNote: null, markedAt: null, markedById: null, markedByName: null,
      items: [{ ...item, id: "shipment-line", transactionItemId: "line", unit: "pcs", keterangan: null }],
    }]);
  });

  it("updates the approved delivery in the same save and records the revision", async () => {
    expect((await edit(2)).status).toBe(200);
    expect(state.saveShipment).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        items: expect.objectContaining({ update: [expect.objectContaining({ data: expect.objectContaining({ quantity: 2 }) })] }),
      }),
    }));
    expect(state.revision).toHaveBeenCalledOnce();
  });

  it("requires shipment update permission before writing changes", async () => {
    state.requirePermission.mockImplementation(async (target: string) => {
      if (target === "surat_jalan") throw Object.assign(new Error("Forbidden"), { statusCode: 403 });
      return { id: "owner", storeId: "store-main" };
    });
    expect((await edit(2)).status).toBe(403);
    expect(state.save).not.toHaveBeenCalled();
    expect(state.saveShipment).not.toHaveBeenCalled();
  });

  it("rejects a stale preview before persisting either record", async () => {
    const response = await edit(2, { expectedVersion: "0".repeat(64) });
    expect(response.status).toBe(409);
    expect((await response.json()).message).toContain("sudah berubah");
    expect(state.save).not.toHaveBeenCalled();
    expect(state.saveShipment).not.toHaveBeenCalled();
  });

  it("lists the affected approved document during preview without writing", async () => {
    const current = await state.locked();
    const response = await edit(2, { expectedVersion: getReceiptShipmentVersion(current, current.suratJalan), preview: true });
    expect(response.status).toBe(200);
    expect((await response.json()).shipments).toEqual([
      { id: "delivery", number: "SJ-01", status: "CONFIRMED", cancelled: false },
    ]);
    expect(state.save).not.toHaveBeenCalled();
    expect(state.saveShipment).not.toHaveBeenCalled();
  });

  it("stores the final print name separately from the temporary invoice alias", async () => {
    const current = await state.locked();
    const response = await edit(3, { expectedVersion: getReceiptShipmentVersion(current, current.suratJalan) }, {
      documentName: "Nama pada Struk Utama",
    });
    expect(response.status).toBe(200);
    expect(state.save).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ items: expect.objectContaining({ update: [
        expect.objectContaining({ data: expect.objectContaining({ documentName: null, receiptDocumentName: "Nama pada Struk Utama" }) }),
      ] }) }),
    }));
  });

  it("keeps the approved allocation linked when a product is replaced from Struk Utama", async () => {
    const current = await state.locked();
    current.suratJalan[0].items[0].quantity = 2;
    const response = await edit(3, { expectedVersion: getReceiptShipmentVersion(current, current.suratJalan) }, {
      productId: "replacement", productName: "Cat",
    });
    expect(response.status).toBe(200);
    expect(state.saveShipment).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        items: expect.objectContaining({ update: [expect.objectContaining({
          data: expect.objectContaining({ transactionItemId: "line", productId: "replacement", quantity: 2 }),
        })] }),
      }),
    }));
  });

  it("returns only the legacy shipment stock difference using the original stock journal", async () => {
    const legacy = { ...await state.locked(), status: "COMPLETED", amountPaid: 3000, stockDeductionSource: "SURAT_JALAN" };
    state.read.mockResolvedValue(legacy);
    state.locked.mockResolvedValue(legacy);
    state.inventoryProof.mockResolvedValue([
      { productId: "product", type: "OUT", quantity: 3, stockBaseDelta: -3, stockGroupIdSnapshot: null, unitMultiplierSnapshot: 1 },
    ]);
    state.stockDelta.mockResolvedValue({ productId: "product", stockGroupId: null, baseDelta: 1 });
    expect((await edit(2)).status).toBe(200);
    expect(state.stockDelta).toHaveBeenCalledWith(expect.anything(), { storeId: "store-main", productId: "product", delta: 1 });
    expect(state.inventoryWrite).toHaveBeenCalledWith({ data: [
      expect.objectContaining({ suratJalanId: "delivery", type: "IN", quantity: 1, stockBaseDelta: 1 }),
    ] });
  });

  it("leaves the shipment and stock alone when the legacy stock proof is missing", async () => {
    const legacy = { ...await state.locked(), status: "COMPLETED", amountPaid: 3000, stockDeductionSource: "SURAT_JALAN" };
    state.read.mockResolvedValue(legacy);
    state.locked.mockResolvedValue(legacy);
    state.inventoryProof.mockResolvedValue([]);
    expect((await edit(2)).status).toBe(409);
    expect(state.stockDelta).not.toHaveBeenCalled();
    expect(state.saveShipment).not.toHaveBeenCalled();
    expect(state.revision).not.toHaveBeenCalled();
  });
});
