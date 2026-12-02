import { createHash } from "node:crypto";
import type { Prisma } from "@pos/db";
import { applyProductStockDelta } from "@/features/product-stock-groups/stock-mutations";
import { assertDocumentStockProof, type DocumentStockProduct, SuratJalanDocumentError } from "../helpers/surat-jalan-document";
import type { ReceiptShipmentChange, ReceiptShipmentDocument } from "../helpers/receipt-shipment-sync";
import type { TransactionStockDeductionSource } from "../types/surat-jalan";

type ReceiptVersionSource = {
  status: string;
  customerName?: string | null;
  salesName?: string | null;
  note?: string | null;
  paymentMethod: string;
  total: unknown;
  amountPaid: unknown;
  change: unknown;
  discount: unknown;
  tax: unknown;
  taxMethod?: string;
  taxRate?: unknown;
  items: ReadonlyArray<{
    id: string; productId: string | null; productName: string; documentName?: string | null;
    receiptDocumentName?: string | null; quotationUnit?: string | null;
    quantity: number; unitPrice: unknown; appliedUnitPrice: unknown; originalUnitPrice: unknown;
    discount: unknown; subtotal: unknown;
  }>;
};

type SavedShipment = ReceiptShipmentDocument & {
  number: string;
  updatedAt: Date;
  markingStatus: string;
  markingNote: string | null;
  markedAt: Date | null;
  markedById: string | null;
  markedByName: string | null;
};

export function getReceiptShipmentVersion(
  receipt: ReceiptVersionSource,
  documents: ReadonlyArray<{ id: string; status: string; updatedAt?: Date }>,
) {
  const rows = [...receipt.items].sort((a, b) => a.id.localeCompare(b.id)).map(item => [
    item.id, item.productId, item.productName, item.documentName ?? null,
    item.receiptDocumentName ?? null, item.quotationUnit ?? null, item.quantity,
    Number(item.unitPrice), Number(item.appliedUnitPrice), Number(item.originalUnitPrice),
    Number(item.discount), Number(item.subtotal),
  ]);
  const revisions = [...documents].sort((a, b) => a.id.localeCompare(b.id))
    .map(doc => [doc.id, doc.status, doc.updatedAt]);
  return createHash("sha256").update(JSON.stringify([
    receipt.status, receipt.customerName, receipt.salesName, receipt.note, receipt.paymentMethod,
    Number(receipt.total), Number(receipt.amountPaid), Number(receipt.change), Number(receipt.discount),
    Number(receipt.tax), receipt.taxMethod, Number(receipt.taxRate), rows, revisions,
  ])).digest("hex");
}

function shipmentProductQuantities(items: ReadonlyArray<{ productId: string; quantity: number }>) {
  const quantities = new Map<string, number>();
  for (const item of items) {
    quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  }
  return quantities;
}

export async function persistReceiptShipmentChanges(tx: Prisma.TransactionClient, input: {
  storeId: string;
  transactionId: string;
  stockDeductionSource: TransactionStockDeductionSource;
  actor: { id: string; name?: string | null };
  changes: readonly ReceiptShipmentChange[];
  documents: readonly SavedShipment[];
  products: readonly DocumentStockProduct[];
}) {
  const documentsById = new Map(input.documents.map(document => [document.id, document]));
  const productsById = new Map(input.products.map(product => [product.id, product]));
  const movements: Array<{ document: SavedShipment; productId: string; delta: number }> = [];
  if (input.stockDeductionSource === "SURAT_JALAN") {
    for (const change of input.changes) {
      if (change.status !== "CONFIRMED") continue;
      const document = documentsById.get(change.id)!;
      const before = shipmentProductQuantities(document.items);
      const after = shipmentProductQuantities(change.items);
      for (const productId of new Set([...before.keys(), ...after.keys()])) {
        const previous = before.get(productId) ?? 0;
        const delta = previous - (after.get(productId) ?? 0);
        if (Math.abs(delta) < 1e-8) continue;
        const proof = await tx.inventoryLog.findMany({
          where: { suratJalanId: document.id, transactionId: input.transactionId, productId, status: "APPROVED" },
          select: { productId: true, type: true, quantity: true, stockBaseDelta: true, stockGroupIdSnapshot: true, unitMultiplierSnapshot: true },
        });
        if (previous > 0 || proof.length > 0) assertDocumentStockProof(productId, previous, proof, input.products);
        movements.push({ document, productId, delta });
      }
    }
  }

  // Release all stock before applying deductions in the same stock group.
  movements.sort((a, b) => Math.sign(b.delta) - Math.sign(a.delta) || a.productId.localeCompare(b.productId));
  const inventoryRows: Prisma.InventoryLogCreateManyInput[] = [];
  for (const { document, productId, delta } of movements) {
    const product = productsById.get(productId);
    const multiplier = product?.stockGroupId ? Number(product.unitMultiplierToBase) : 1;
    if (!product || !Number.isFinite(multiplier) || multiplier <= 0) {
      throw new SuratJalanDocumentError("Satuan stok untuk koreksi Surat Jalan perlu diperiksa.", 409);
    }
    const result = await applyProductStockDelta(tx, { storeId: input.storeId, productId, delta });
    if (result.stockGroupId !== product.stockGroupId || Math.abs(result.baseDelta - delta * multiplier) > 1e-8) {
      throw new SuratJalanDocumentError("Konversi stok berubah saat Surat Jalan diperbarui.", 409);
    }
    inventoryRows.push({
      productId, transactionId: input.transactionId, sourceTransactionRef: input.transactionId, suratJalanId: document.id,
      type: delta > 0 ? "IN" : "OUT", reason: delta > 0 ? "SALE_RETURN" : "SALE", status: "APPROVED",
      quantity: Math.abs(delta), stockBaseDelta: result.baseDelta, stockGroupIdSnapshot: result.stockGroupId,
      unitMultiplierSnapshot: multiplier, note: `Koreksi Struk Utama untuk Surat Jalan ${document.number}`,
      createdBy: input.actor.id, person: input.actor.name ?? null,
    });
  }
  if (inventoryRows.length) await tx.inventoryLog.createMany({ data: inventoryRows });

  for (const change of input.changes) {
    const document = documentsById.get(change.id)!;
    const originalItems = new Map(document.items.map(item => [item.id, item]));
    const restored = new Set(change.items.flatMap(item => item.id ? [item.id] : []));
    const activeItems = change.items.map(({ id, ...item }) => {
      const old = id ? originalItems.get(id) : undefined;
      const stockChanged = old && (old.quantity !== item.quantity || old.productId !== item.productId);
      return { id, data: { ...item, ...(stockChanged ? { stockBefore: null, stockAfter: null } : {}) } };
    });
    const needsFollowUp = !change.cancelled && document.markingStatus !== "UNMARKED";
    const revisedAt = new Date();
    const note = "Isi Surat Jalan berubah karena koreksi Struk Utama.";
    await tx.suratJalan.update({
      where: { id: document.id, storeId: input.storeId, updatedAt: document.updatedAt },
      data: {
        recipientName: change.recipientName,
        ...(change.cancelled ? { status: "CANCELLED", cancelledAt: revisedAt, rejectionReason: note } : {
          items: {
            deleteMany: { id: { in: document.items.filter(item => !restored.has(item.id)).map(item => item.id) } },
            update: activeItems.flatMap(item => item.id ? [{ where: { id: item.id }, data: item.data }] : []),
            create: activeItems.filter(item => !item.id).map(item => item.data),
          },
        }),
        ...(needsFollowUp ? {
          markingStatus: "NEEDS_FOLLOW_UP", markingNote: note, markedAt: revisedAt,
          markedById: input.actor.id, markedByName: input.actor.name ?? null,
        } : {}),
      },
    });
    await tx.suratJalanReceiptRevision.create({
      data: {
        suratJalanId: document.id,
        actorId: input.actor.id,
        actorName: input.actor.name ?? null,
        before: {
          status: document.status, recipientName: document.recipientName,
          items: document.items.map(({ id, transactionItemId, productId, productName, quantity, unit, keterangan }) =>
            ({ id, transactionItemId, productId, productName, quantity, unit, keterangan })),
          markingStatus: document.markingStatus, markingNote: document.markingNote,
          markedAt: document.markedAt?.toISOString() ?? null,
          markedById: document.markedById, markedByName: document.markedByName,
        },
        after: {
          status: change.cancelled ? "CANCELLED" : document.status, recipientName: change.recipientName,
          items: change.items.map(({ id, ...item }) => ({ ...item, id: id ?? null })),
          markingStatus: needsFollowUp ? "NEEDS_FOLLOW_UP" : document.markingStatus,
          markingNote: needsFollowUp ? note : document.markingNote,
        },
      },
    });
  }
}
