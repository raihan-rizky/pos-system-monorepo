import type { SuratJalanStatus } from "../types/surat-jalan";

export interface ReceiptShipmentLine {
  id: string;
  productId: string;
  productName: string;
  documentName?: string | null;
  quantity: number;
  unit: string | null;
  multiplier: number;
  stockGroupId?: string | null;
}

type ShipmentLine = {
  transactionItemId: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: string | null;
  keterangan: string | null;
};

export interface ReceiptShipmentDocument {
  id: string;
  sequence: number;
  status: SuratJalanStatus;
  recipientName: string;
  items: ReadonlyArray<Omit<ShipmentLine, "transactionItemId"> & { id: string; transactionItemId: string | null }>;
}

const quantityTolerance = 1e-8;
const customerLabel = (name: string | null) => name?.trim() || "Pelanggan Umum";
const lineLabel = (line: ReceiptShipmentLine) => line.documentName || line.productName;

export function planReceiptShipmentSync(input: {
  before: readonly ReceiptShipmentLine[];
  after: readonly ReceiptShipmentLine[];
  beforeCustomer: string | null;
  afterCustomer: string | null;
  documents: readonly ReceiptShipmentDocument[];
}) {
  const active = input.documents.filter(document => document.status === "PENDING" || document.status === "CONFIRMED");
  if (active.length === 0) return [];

  const before = new Map(input.before.map(item => [item.id, item]));
  const after = new Map(input.after.map(item => [item.id, item]));
  const single = active.length === 1 ? active[0] : undefined;
  const coversReceipt = single && before.size > 0 && single.items.length === before.size && single.items.every(item => {
    const previous = item.transactionItemId ? before.get(item.transactionItemId) : undefined;
    return previous?.productId === item.productId && Math.abs(previous.quantity - item.quantity) < quantityTolerance;
  });

  const changes = active.map(document => ({
    id: document.id,
    status: document.status,
    sequence: document.sequence,
    recipientName: document.recipientName === customerLabel(input.beforeCustomer)
      ? customerLabel(input.afterCustomer) : document.recipientName,
    items: document.items.flatMap(item => {
      if (!item.transactionItemId) return [];
      const previous = before.get(item.transactionItemId);
      const next = after.get(item.transactionItemId);
      if (!previous || !next) return [];
      const sameProduct = previous.productId === next.productId;
      const sameGroup = previous.stockGroupId && previous.stockGroupId === next.stockGroupId;
      const quantity = sameProduct || !sameGroup ? item.quantity : item.quantity * previous.multiplier / next.multiplier;
      return [{
        id: item.id as string | undefined,
        transactionItemId: next.id,
        productId: next.productId,
        productName: sameProduct && item.productName !== lineLabel(previous) && item.productName !== previous.productName
          ? item.productName : lineLabel(next),
        unit: sameProduct ? item.unit : next.unit,
        quantity: coversReceipt ? next.quantity : quantity,
        keterangan: item.keterangan,
      }];
    }),
  }));

  if (coversReceipt) {
    const items = changes[0].items;
    for (const line of input.after) {
      if (items.some(item => item.transactionItemId === line.id)) continue;
      items.push({ id: undefined, transactionItemId: line.id, productId: line.productId, productName: lineLabel(line), unit: line.unit, quantity: line.quantity, keterangan: null });
    }
  } else {
    const newestPendingFirst = [...changes].sort((left, right) =>
      Number(right.status === "PENDING") - Number(left.status === "PENDING") || right.sequence - left.sequence);
    for (const line of input.after) {
      const allocations = newestPendingFirst.flatMap(document => document.items.filter(item => item.transactionItemId === line.id));
      let excess = allocations.reduce((sum, item) => sum + item.quantity, 0) - line.quantity;
      for (const item of allocations) {
        if (excess <= quantityTolerance) break;
        const reduction = Math.min(item.quantity, excess);
        item.quantity -= reduction;
        excess -= reduction;
      }
    }
  }

  return changes.flatMap(({ sequence: _sequence, ...change }, index) => {
    const previous = active[index];
    const items = change.items.filter(item => item.quantity > quantityTolerance);
    const changed = change.recipientName !== previous.recipientName || items.length !== previous.items.length ||
      items.some((item, itemIndex) => {
        const old = previous.items[itemIndex];
        return item.id !== old.id || item.productId !== old.productId || item.productName !== old.productName ||
          item.unit !== old.unit || Math.abs(item.quantity - old.quantity) > quantityTolerance;
      });
    return changed ? [{ ...change, items, cancelled: items.length === 0 }] : [];
  });
}

export type ReceiptShipmentChange = ReturnType<typeof planReceiptShipmentSync>[number];
