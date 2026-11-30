import { db } from "@pos/db";
import { parsePrintingReceiptDocument } from "@/features/printing-receipts/domain";
import { PRINTING_SUBCATEGORIES, type PrintingSubcategory } from "@/features/printing-receipts/types";
import { financialReportReceiptType } from "@/features/financial-report/helpers/report-evidence";
import type { MonthlyReceipts } from "../monthly-receipt";

export async function captureMonthlyReceipts(storeId: string, ids: string[]): Promise<MonthlyReceipts> {
  if (!ids.length) return {};
  const receipts: MonthlyReceipts = {};
  for (let offset = 0; offset < ids.length; offset += 500) {
    const invoices = await db.transaction.findMany({
      where: { storeId, id: { in: ids.slice(offset, offset + 500) } },
      select: {
        id: true, invoiceNumber: true, invoiceDate: true, transactionCategory: true, printingSubcategory: true,
        customerName: true, salesName: true, paymentMethod: true, status: true,
        subtotal: true, discount: true, tax: true, total: true, amountPaid: true, change: true,
        store: { select: { name: true, address: true, phone: true } }, payments: { select: { method: true } },
        salesperson: { select: { name: true } },
        printingReceipt: { select: { id: true, subcategory: true, number: true, revision: true, document: true, createdAt: true, updatedAt: true } },
        items: { orderBy: { id: "asc" }, select: {
          productName: true, quantity: true, unitPrice: true, subtotal: true,
          product: { select: { unit: true } }, printingService: { select: { unit: true } },
        } },
      },
    });
    for (const row of invoices) {
      receipts[row.id] = {
        invoiceNumber: row.invoiceNumber, date: row.invoiceDate.toISOString(),
        kind: financialReportReceiptType(row),
        customerName: row.customerName, salesName: row.salesName || row.salesperson?.name || null, paymentMethod: row.paymentMethod, status: row.status,
        subtotal: Number(row.subtotal), discount: Number(row.discount), tax: Number(row.tax), total: Number(row.total),
        amountPaid: Number(row.amountPaid), change: Number(row.change), payments: row.payments,
        storeName: row.store.name, storeAddress: row.store.address, storePhone: row.store.phone,
        items: row.items.map(item => ({
          label: item.productName, quantity: item.quantity, unit: item.product?.unit ?? item.printingService?.unit ?? null,
          unitPrice: Number(item.unitPrice), total: Number(item.subtotal),
        })),
      };
      const sheet = row.printingReceipt;
      if (sheet && PRINTING_SUBCATEGORIES.includes(sheet.subcategory as PrintingSubcategory)) {
        const document = parsePrintingReceiptDocument(sheet.document);
        receipts[row.id].printing = {
          id: sheet.id, storeId, number: sheet.number, subcategory: sheet.subcategory as PrintingSubcategory,
          revision: sheet.revision, transactionId: row.id, createdAt: sheet.createdAt.toISOString(), updatedAt: sheet.updatedAt.toISOString(),
          document: { ...document, title: undefined, customerId: null, lines: document.lines.map(line => ({ ...line, stockLink: null })) },
        };
      }
    }
  }
  return receipts;
}
