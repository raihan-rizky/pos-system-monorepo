import { describe, expect, it } from "vitest";
import { planReceiptShipmentSync, type ReceiptShipmentLine, type ReceiptShipmentDocument } from "../receipt-shipment-sync";

function line(id: string, quantity: number, fields: Partial<ReceiptShipmentLine> = {}): ReceiptShipmentLine {
  return { id, productId: "p-a", productName: "Paku", unit: "dus", multiplier: 1, quantity, ...fields };
}

function delivery(id: string, sequence: number, status: ReceiptShipmentDocument["status"], quantity: number, productName = "Paku"): ReceiptShipmentDocument {
  return { id, sequence, status, recipientName: "Toko Lama", items: [
    { id: `row-${id}`, transactionItemId: "a", productId: "p-a", productName, quantity, unit: "dus", keterangan: "Depan" },
  ] };
}

describe("planReceiptShipmentSync", () => {
  it("updates a fully allocated confirmed shipment with all revised receipt lines", () => {
    const changes = planReceiptShipmentSync({
      before: [line("a", 3)],
      after: [line("a", 4, { documentName: "Paku Baja" }), line("b", 2, { productId: "p-b", productName: "Cat" })],
      beforeCustomer: "Toko Lama", afterCustomer: "Toko Baru",
      documents: [delivery("approved", 1, "CONFIRMED", 3)],
    });
    expect(changes).toMatchObject([{ id: "approved", recipientName: "Toko Baru", cancelled: false, items: [
      { id: "row-approved", transactionItemId: "a", quantity: 4, productName: "Paku Baja", keterangan: "Depan" },
      { transactionItemId: "b", quantity: 2, productName: "Cat" },
    ] }]);
  });

  it("reduces newest pending allocations before changing a confirmed shipment", () => {
    const documents = [delivery("approved", 1, "CONFIRMED", 6), delivery("pending", 2, "PENDING", 3)];
    const input = { before: [line("a", 10)], beforeCustomer: "Toko Lama", afterCustomer: "Toko Lama", documents };
    expect(planReceiptShipmentSync({ ...input, after: [line("a", 8)] })).toMatchObject([
      { id: "pending", items: [{ quantity: 2 }] },
    ]);
    expect(planReceiptShipmentSync({ ...input, after: [line("a", 5)] })).toMatchObject([
      { id: "approved", items: [{ quantity: 5 }] },
      { id: "pending", cancelled: true, items: [] },
    ]);
  });

  it("preserves a partial allocation in base units on a unit change", () => {
    const changes = planReceiptShipmentSync({
      before: [line("a", 10, { multiplier: 12, stockGroupId: "group-1" })],
      after: [line("a", 120, { productId: "p-each", unit: "pcs", stockGroupId: "group-1" })],
      beforeCustomer: null, afterCustomer: "Pelanggan Baru",
      documents: [delivery("approved", 1, "CONFIRMED", 4, "Nama Pengiriman")],
    });
    expect(changes).toMatchObject([{ id: "approved", recipientName: "Toko Lama", items: [
      { productId: "p-each", productName: "Paku", unit: "pcs", quantity: 48 },
    ] }]);
  });

  it("keeps a custom name tied to the same product and leaves historical records alone", () => {
    const changes = planReceiptShipmentSync({
      before: [line("a", 10)],
      after: [line("a", 6, { documentName: "Nama Struk Baru" })],
      beforeCustomer: null, afterCustomer: null,
      documents: [delivery("approved", 1, "CONFIRMED", 8, "Nama Pengiriman"), delivery("past", 2, "REJECTED", 8)],
    });
    expect(changes).toMatchObject([{ id: "approved", items: [{ quantity: 6, productName: "Nama Pengiriman" }] }]);
  });
});
