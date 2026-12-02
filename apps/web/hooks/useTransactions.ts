"use client";

import { useQuery, useSuspenseQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { CartItem } from "./useCart";
import { decrementProductStockInCache } from "@/features/pos-checkout/products-cache-update";
import { buildHistoryQueryOptions } from "@/features/transaction-history/helpers/query-options";
import {
  invalidateTransactionViews,
  scheduleTransactionViewInvalidation,
  updateTransactionInHistoryCaches,
} from "@/features/transaction-history/helpers/invalidate";
import {
  buildTransactionHistorySearchParams,
  type TransactionHistoryPaymentMethod,
} from "@/features/transaction-history/helpers/history-params";
import type { PricingPreference } from "@/features/customer-category-pricing/helpers/pricing-rules";
import type { PrintingSubcategory } from "@/features/printing-receipts/types";
import type { PriceRoundingSettings } from "@/features/product-price-rounding/rounding";

export interface Transaction {
  id: string;
  offlineOriginalPayload?: unknown;
  transactionCategory?: "ATK" | "PERCETAKAN" | null;
  printingSubcategory?: PrintingSubcategory | null;
  printingReceipt?: { id: string; subcategory: string; number: string } | null;
  invoiceNumber: string | null;
  draftNumber: string | null;
  subtotal: number;
  discount: number;
  tax: number;
  taxRate?: number | null;
  taxMethod?: "STANDARD" | "DPP_NILAI_LAIN";
  total: number;
  paymentMethod: string;
  amountPaid: number;
  change: number;
  customerId?: string | null;
  customerName: string | null;
  salesName: string | null;
  salespersonId: string | null;
  cashierId?: string | null;
  requestedById?: string | null;
  salesperson?: { name: string } | null;
  note: string | null;
  status: string; // COMPLETED, DP, PENDING_APPROVAL, VOIDED, REFUNDED, DRAFT
  invoiceDate?: string | null;
  createdAt: string;
  buktiTransaksiUrls?: string[];
  latestInvoiceDateChange?: InvoiceDateChangeLog | null;
  invoiceDateChangeLogs?: InvoiceDateChangeLog[];
  debtPaymentLogs?: {
    id: string;
    createdAt: string;
    amount: number;
    paymentMethod: string;
  }[];
  payments?: {
    amount: number;
    method: string;
  }[];
  suratJalanSummary?: {
    count: number;
    confirmedCount: number;
    pendingCount: number;
    deliveredQuantity: number;
    totalQuantity: number;
  } | null;
  items: {
    id: string;
    productId?: string | null;
    printingServiceId?: string | null;
    rawMaterialProductId?: string | null;
    productName: string;
    documentName?: string | null;
    receiptDocumentName?: string | null;
    quotationUnit?: string | null;
    size: string | null;
    material: string | null;
    serviceNote?: string | null;
    rawMaterialQuantity?: number | null;
    rawMaterialUnit?: string | null;
    quantity: number;
    unitPrice: number;
    discount?: number;
    pricingRuleId?: string | null;
    pricingCustomerType?: "UMUM" | "AGEN" | "INDUSTRI" | "PEMERINTAH" | null;
    pricingCategoryId?: string | null;
    pricingCategoryName?: string | null;
    pricingMode?: import("@/features/customer-category-pricing/helpers/pricing-rules").CategoryCustomerPricingMode | null;
    pricingValue?: number | null;
    pricingDiscountPercent?: number | null;
    originalUnitPrice?: number | null;
    appliedUnitPrice?: number | null;
    subtotal: number;
    product?: {
      unit: string;
      imageUrl?: string | null;
      category?: { name: string } | null;
    } | null;
    printingService?: { unit: string } | null;
  }[];
}

export interface InvoiceDateChangeLog {
  id: string;
  oldInvoiceDate: string;
  newInvoiceDate: string;
  oldDocumentNumber: string | null;
  newDocumentNumber: string | null;
  reason: string;
  actorName: string | null;
  actorRole: string;
  createdAt: string;
}

export interface PaginatedTransactions {
  data: Transaction[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

export interface TransactionHistoryParams {
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  categoryId?: string;
  transactionCategory?: "ATK" | "PERCETAKAN";
  printingSubcategory?: PrintingSubcategory;
  status?: string;
  paymentMethod?: TransactionHistoryPaymentMethod;
  suratJalan?: "bundled";
  page?: number;
  customerType?: string;
}

interface CreateTransactionInput {
  clientMutationId?: string;
  originCashierId?: string;
  originStoreId?: string;
  priceRoundingSettings?: PriceRoundingSettings;
  items: CartItem[];
  printingReceiptId?: string;
  printingReceiptRevision?: number;
  paymentMethod: string;
  amountPaid: number;
  discount?: number;
  taxRate?: number;
  note?: string;
  customerName?: string;
  customerId?: string | null;
  salesName?: string;
  salespersonId?: string;
  paymentStatus?: string; // 'COMPLETED' | 'DP'
  isJobOrder?: boolean;
  estimatedDoneAt?: string | null;
  pricingPreference?: PricingPreference;
  invoiceDate?: string;
  invoiceTime?: string | null;
  invoiceDateReason?: string | null;
  payments?: {
    method: string;
    amount: number;
  }[];
}

async function fetchTransactions(limit: number): Promise<Transaction[]> {
  const res = await fetch(`/api/transactions?limit=${limit}`);
  if (!res.ok) throw new Error("Failed to fetch transactions");
  const json = (await res.json()) as PaginatedTransactions;
  return json.data;
}

async function fetchTransactionHistory(
  params: TransactionHistoryParams
): Promise<PaginatedTransactions> {
  const searchParams = buildTransactionHistorySearchParams(params);

  const res = await fetch(`/api/transactions?${searchParams.toString()}`);
  if (!res.ok) throw new Error("Failed to fetch transactions");
  return res.json();
}

async function fetchTransaction(id: string): Promise<Transaction> {
  const res = await fetch(`/api/transactions/${id}`);
  if (!res.ok) throw new Error("Failed to fetch transaction");
  return res.json() as Promise<Transaction>;
}

async function createTransaction(
  input: CreateTransactionInput
): Promise<Transaction> {
  const res = await fetch("/api/transactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const error = await res.json();
    throw Object.assign(new Error(error.message || "Failed to create transaction"), { status: res.status });
  }
  return res.json();
}

export function useTransactions(options: { limit?: number } = {}) {
  const limit = options.limit ?? 50;
  return useQuery({
    queryKey: ["transactions", { limit }],
    queryFn: () => fetchTransactions(limit),
  });
}

export function usePendingTransactionCount(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ["transactions", "pending-count"],
    queryFn: async () => {
      const res = await fetch("/api/transactions?status=PENDING_APPROVAL&limit=1&page=1");
      if (!res.ok) throw new Error("Failed to fetch pending transaction count");
      const json = (await res.json()) as PaginatedTransactions;
      return json.pagination.total;
    },
    enabled: options.enabled ?? true,
    staleTime: 30_000,
  });
}

export function useUnpaidDebtTransactionCount(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ["transactions", "unpaid-debt-count"],
    queryFn: async () => {
      const res = await fetch("/api/transactions?status=DP&limit=1&page=1");
      if (!res.ok) throw new Error("Failed to fetch unpaid debt count");
      const json = (await res.json()) as PaginatedTransactions;
      return json.pagination.total;
    },
    enabled: options.enabled ?? true,
    staleTime: 30_000,
  });
}


export function useTransaction(id: string | null) {
  return useQuery({
    queryKey: ["transaction", id],
    queryFn: () => {
      if (!id) throw new Error("Transaction ID is required");
      return fetchTransaction(id);
    },
    enabled: Boolean(id),
  });
}

/** Suspense variant — blocks rendering until data arrives. Use inside <Suspense>. */
export function useSuspenseTransaction(id: string) {
  return useSuspenseQuery({
    queryKey: ["transaction", id],
    queryFn: () => fetchTransaction(id),
  });
}

export function useTransactionHistory(params: TransactionHistoryParams) {
  return useQuery({
    queryKey: ["transaction-history", params],
    queryFn: () => fetchTransactionHistory(params),
    ...buildHistoryQueryOptions(),
  });
}

export function useCreateTransaction() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: "always",
    mutationFn: createTransaction,
    onSuccess: (_result, variables) => {
      // Optimistically decrement stock in the products cache to prevent grid flash
      const itemMap = new Map<string, number>();
      for (const item of variables.items) {
        if (item.lineType === "PRODUCT") {
          itemMap.set(item.productId, (itemMap.get(item.productId) ?? 0) + item.quantity);
        } else if (item.rawMaterialProductId && item.rawMaterialQuantity) {
          itemMap.set(
            item.rawMaterialProductId,
            (itemMap.get(item.rawMaterialProductId) ?? 0) + item.rawMaterialQuantity,
          );
        }
      }
      queryClient.setQueriesData<unknown>(
        { queryKey: ["products"] },
        (old: unknown) => decrementProductStockInCache(old, itemMap)
      );

      // Defer all background refetches until *after* the receipt has painted.
      // The product cache is already optimistic, and the cashier is staring
      // at the invoice — not the transaction history — so kicking off four
      // simultaneous fetches now would only steal main-thread time during
      // the most latency-sensitive moment of the checkout flow.
      const schedule: (cb: () => void) => void =
        typeof window !== "undefined" &&
        typeof (window as unknown as { requestIdleCallback?: unknown })
          .requestIdleCallback === "function"
          ? (cb) =>
              (window as unknown as {
                requestIdleCallback: (
                  cb: () => void,
                  opts?: { timeout: number },
                ) => number;
              }).requestIdleCallback(cb, { timeout: 500 })
          : (cb) => setTimeout(cb, 250);

      schedule(() => {
        queryClient.invalidateQueries({ queryKey: ["products"] });
        queryClient.invalidateQueries({ queryKey: ["transactions"] });
        queryClient.invalidateQueries({ queryKey: ["transaction-history"] });
        queryClient.invalidateQueries({ queryKey: ["job-orders"] });
      });
    },
  });
}

export interface UpdateTransactionInput {
  id: string;
  salesName?: string;
  salespersonId?: string;
  customerName?: string;
  paymentMethod?: string;
  status?: string;
  note?: string;
  expectedNote?: string | null;
}

async function updateTransaction(input: UpdateTransactionInput): Promise<Transaction> {
  const { id, ...body } = input;
  const res = await fetch(`/api/transactions/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.message || "Failed to update transaction");
  }
  return res.json();
}

export function useUpdateTransaction() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateTransaction,
    onSuccess: (updated, input) => {
      if (input.note !== undefined) {
        updateTransactionInHistoryCaches(queryClient, { id: input.id, note: updated.note });
        queryClient.setQueryData<Transaction>(["transaction", input.id], (previous) =>
          previous ? { ...previous, note: updated.note } : previous,
        );
      }
      queryClient.invalidateQueries({ queryKey: ["transaction", input.id] });
      invalidateTransactionViews(queryClient);
    },
    onError: (_error, input) => {
      if (input.note !== undefined) {
        queryClient.invalidateQueries({ queryKey: ["transaction", input.id] });
        queryClient.invalidateQueries({ queryKey: ["transaction-history"] });
      }
    },
  });
}

export interface UpdateTransactionInvoiceDateInput {
  id: string;
  invoiceDate: string;
  invoiceTime?: string | null;
  reason: string;
  regenerateNumber?: boolean;
}

async function updateTransactionInvoiceDate(
  input: UpdateTransactionInvoiceDateInput,
): Promise<Transaction> {
  const { id, ...body } = input;
  const res = await fetch(`/api/transactions/${id}/invoice-date`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...body,
      regenerateNumber: body.regenerateNumber ?? true,
    }),
  });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.message || "Gagal mengubah tanggal invoice");
  }
  return res.json();
}

export function useUpdateTransactionInvoiceDate() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateTransactionInvoiceDate,
    onSuccess: (transaction) => {
      updateTransactionInHistoryCaches(queryClient, transaction);
      scheduleTransactionViewInvalidation(queryClient);
    },
  });
}

export interface DeleteTransactionResult {
  warnings: Array<{ code: string; message: string }>;
}

async function deleteTransaction(id: string): Promise<DeleteTransactionResult> {
  const res = await fetch(`/api/transactions/${id}`, { method: "DELETE" });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.message || "Gagal menghapus transaksi");
  }
  if (res.status === 204) return { warnings: [] };
  const result = await res.json() as Partial<DeleteTransactionResult>;
  return { warnings: result.warnings ?? [] };
}

export function useDeleteTransaction() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteTransaction,
    onSuccess: () => {
      invalidateTransactionViews(queryClient);
    },
  });
}

export interface ApproveTransactionInput {
  id: string;
  paymentMethod?: string;
  amountPaid?: number;
  isPayLater?: boolean;
  invoiceDate?: string;
  invoiceTime?: string | null;
  invoiceDateReason?: string | null;
}

async function approveTransaction(input: ApproveTransactionInput): Promise<Transaction> {
  const { id, ...body } = input;
  const res = await fetch(`/api/transactions/${id}/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.message || "Failed to approve");
  }
  return res.json();
}

export function useApproveTransaction() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: approveTransaction,
    onSuccess: (transaction) => {
      updateTransactionInHistoryCaches(queryClient, transaction);
      scheduleTransactionViewInvalidation(queryClient);
    },
  });
}

async function rejectTransaction(id: string): Promise<Transaction> {
  const res = await fetch(`/api/transactions/${id}/reject`, { method: "POST" });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.message || "Failed to reject");
  }
  return res.json();
}

export function useRejectTransaction() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: rejectTransaction,
    onSuccess: () => {
      invalidateTransactionViews(queryClient);
    },
  });
}



