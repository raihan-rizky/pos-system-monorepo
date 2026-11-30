import type { MonthlySourceKind } from "./monthly-contracts";
import type { PrintingReceipt } from "@/features/printing-receipts/types";

export type MonthlyReceipt = {
  invoiceNumber: string | null;
  date: string;
  kind: MonthlySourceKind;
  customerName: string | null;
  salesName: string | null;
  paymentMethod: string;
  status: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  amountPaid: number;
  change: number;
  payments: Array<{ method: string }>;
  printing?: PrintingReceipt;
  storeName: string;
  storeAddress: string | null;
  storePhone: string | null;
  items: Array<{ label: string; quantity: number; unit: string | null; unitPrice: number; total: number }>;
};

export type MonthlyReceipts = Record<string, MonthlyReceipt>;
