import { readFileSync } from "fs";
import path from "path";
import { db } from "@pos/db";
import { recognizedExpenseFilter } from "@/features/keuangan/helpers/recognized-expense-filter";
import { buildFinancialReport } from "@/features/financial-report/helpers/report-core";
import { findInitialCollections } from "@/features/financial-report/services/initial-collections";
import { roundSellingPrice, type PriceRoundingSettings } from "@/features/product-price-rounding/rounding";
import { getPriceRoundingSettings } from "@/features/product-price-rounding/server/rounding-settings";

type DecimalLike = { toNumber?: () => number } | number | string | null | undefined;

function toNumber(value: DecimalLike): number {
  if (value == null) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value);
  if (typeof value.toNumber === "function") return value.toNumber();
  return Number(value);
}

function startAndEndOfDate(date: string) {
  const start = new Date(`${date}T00:00:00.000Z`);
  const end = new Date(`${date}T23:59:59.999Z`);
  return { start, end };
}

export async function getLowStockItems({
  storeId,
  limit = 50,
}: {
  storeId: string;
  limit?: number;
}) {
  const products = await db.product.findMany({
    where: {
      storeId,
      isActive: true,
    },
    select: { id: true, name: true, sku: true, stock: true, minStock: true, unit: true },
    orderBy: [{ stock: "asc" }, { name: "asc" }],
    take: 200,
  });

  const items = products
    .filter((product) => product.stock <= product.minStock)
    .slice(0, limit)
    .map((product) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      stock: product.stock,
      minStock: product.minStock,
      unit: product.unit,
    }));

  return {
    items,
    total: items.length,
    generatedAt: new Date().toISOString(),
  };
}

export async function getDailySalesSummary({
  storeId,
  date,
}: {
  storeId: string;
  date: string;
}) {
  const { start, end } = startAndEndOfDate(date);
  const transactions = await db.transaction.findMany({
    where: {
      storeId,
      status: "COMPLETED",
      createdAt: { gte: start, lte: end },
    },
    select: {
      total: true,
      items: {
        select: {
          subtotal: true,
          unitCost: true,
          quantity: true,
        },
      },
    },
  });

  let revenue = 0;
  let grossProfit = 0;

  for (const transaction of transactions) {
    revenue += toNumber(transaction.total as DecimalLike);
    for (const item of transaction.items) {
      const subtotal = toNumber(item.subtotal as DecimalLike);
      const unitCost = item.unitCost == null ? null : toNumber(item.unitCost as DecimalLike);
      if (unitCost !== null) {
        grossProfit += subtotal - unitCost * item.quantity;
      }
    }
  }

  return {
    date,
    revenue,
    grossProfit,
    transactionCount: transactions.length,
    generatedAt: new Date().toISOString(),
  };
}

export async function getFinancialReportAnalysis({
  storeId,
  dateFrom,
  dateTo,
}: {
  storeId: string;
  dateFrom: string;
  dateTo: string;
}) {
  const start = new Date(`${dateFrom}T00:00:00+07:00`);
  const end = new Date(`${dateTo}T00:00:00+07:00`);
  end.setUTCDate(end.getUTCDate() + 1);
  const dateBounds = { gte: start, lt: end };

  const [
    transactions,
    shifts,
    inventoryLogs,
    expenseAggregate,
    incompleteExpenseCount,
    collectionTransactions,
    debtPayments,
  ] = await Promise.all([
    db.transaction.findMany({
      where: {
        storeId,
        status: { in: ["COMPLETED", "DP"] },
        invoiceDate: dateBounds,
      },
      orderBy: { invoiceDate: "desc" },
      select: {
        id: true,
        invoiceNumber: true,
        transactionCategory: true,
        printingSubcategory: true,
        printingReceipt: { select: { subcategory: true } },
        invoiceDate: true,
        createdAt: true,
        status: true,
        paymentMethod: true,
        total: true,
        tax: true,
        amountPaid: true,
        discount: true,
        salesName: true,
        salesperson: { select: { name: true } },
        items: {
          select: {
            productId: true,
            printingServiceId: true,
            productName: true,
            quantity: true,
            subtotal: true,
            unitCost: true,
            product: {
              select: { category: { select: { name: true } }, catalogSubcategory: { select: { group: true, name: true } } },
            },
          },
        },
      },
    }),
    db.cashierShift.findMany({
      where: { storeId, openedAt: dateBounds },
      orderBy: { openedAt: "desc" },
      select: {
        id: true,
        openedAt: true,
        closedAt: true,
        openingBalance: true,
        expectedBalance: true,
        closingBalance: true,
        discrepancy: true,
        status: true,
        cashier: { select: { name: true } },
      },
    }),
    db.inventoryLog.findMany({
      where: {
        product: { storeId },
        createdAt: dateBounds,
        OR: [
          { reason: { in: ["WASTE", "USAGE", "OPNAME", "MANUAL_ADJUSTMENT"] } },
          { reason: null },
        ],
      },
      select: {
        type: true,
        reason: true,
        quantity: true,
        unitCost: true,
        createdAt: true,
      },
    }),
    db.expense.aggregate({
      where: {
        storeId,
        deletedAt: null,
        occurredAt: dateBounds,
        ...recognizedExpenseFilter(),
      },
      _sum: { amount: true, changeAmount: true },
      _count: { _all: true },
    }),
    db.expense.count({
      where: {
        storeId,
        deletedAt: null,
        occurredAt: dateBounds,
        ...recognizedExpenseFilter(),
        hasMissingCostSnapshot: true,
      },
    }),
    findInitialCollections(db, storeId, dateBounds),
    db.debtPaymentLog.findMany({
      where: { storeId, createdAt: dateBounds, transaction: { status: { in: ["COMPLETED", "DP"] } } },
      select: { transactionId: true, paymentMethod: true, amount: true, createdAt: true, transaction: { select: { salesName: true, salesperson: { select: { name: true } } } } },
    }),
  ]);

  return buildFinancialReport({
    dateFrom,
    dateTo,
    collectionTransactions,
    debtPayments: debtPayments.map((payment) => ({ ...payment, amount: toNumber(payment.amount) })),
    transactions: transactions.map((transaction) => ({
      ...transaction,
      createdAt: transaction.invoiceDate,
      total: toNumber(transaction.total as DecimalLike),
      tax: toNumber(transaction.tax as DecimalLike),
      amountPaid: toNumber(transaction.amountPaid as DecimalLike),
      discount: toNumber(transaction.discount as DecimalLike),
      items: transaction.items.map((item) => ({
        ...item,
        quantity: toNumber(item.quantity as DecimalLike),
        subtotal: toNumber(item.subtotal as DecimalLike),
        unitCost:
          item.unitCost === null || item.unitCost === undefined
            ? null
            : toNumber(item.unitCost as DecimalLike),
      })),
    })),
    shifts: shifts.map((shift) => ({
      ...shift,
      openingBalance: toNumber(shift.openingBalance as DecimalLike),
      expectedBalance: toNumber(shift.expectedBalance as DecimalLike),
      closingBalance: toNumber(shift.closingBalance as DecimalLike),
      discrepancy: toNumber(shift.discrepancy as DecimalLike),
    })),
    inventoryLogs: inventoryLogs.map((row) => ({
      type: row.type,
      reason: row.reason,
      quantity: toNumber(row.quantity as DecimalLike),
      unitCost:
        row.unitCost === null || row.unitCost === undefined
          ? null
          : toNumber(row.unitCost as DecimalLike),
      createdAt: row.createdAt,
    })),
    expenseSummary: {
      amount: toNumber(expenseAggregate._sum.amount as DecimalLike),
      changeAmount: toNumber(expenseAggregate._sum.changeAmount as DecimalLike),
      entryCount: expenseAggregate._count._all,
      incompleteCount: incompleteExpenseCount,
    },
  });
}

const HELP_DOCS = [
  { file: "products.md", keywords: ["produk", "product", "tambah produk", "sku", "harga", "kategori", "barcode", "variasi", "item", "barang"] },
  { file: "inventory.md", keywords: ["stok", "stock", "inventory", "inventori", "gudang", "opname", "stock opname", "barang masuk", "barang keluar", "stock out", "mutasi", "kartu stok"] },
  { file: "pos.md", keywords: ["transaksi", "pos", "kasir", "pembayaran", "checkout", "keranjang", "diskon", "tunai", "qris", "transfer", "kredit", "debit", "struk belanja"] },
  { file: "customers.md", keywords: ["customer", "pelanggan", "piutang", "utang", "pembeli", "member", "membership", "tagihan", "cicilan"] },
  { file: "suppliers.md", keywords: ["supplier", "pemasok", "vendor", "distributor", "pabrik", "agen"] },
  { file: "reports.md", keywords: ["laporan", "report", "keuangan", "omzet", "revenue", "profit", "laba rugi", "penjualan", "grafik", "analisa", "statistik", "ringkasan"] },
  { file: "keuangan.md", keywords: ["keuangan", "cash flow", "arus kas", "pengeluaran", "expense", "biaya"] },
  { file: "financial-report.md", keywords: ["laporan keuangan", "financial report", "omzet", "laba kotor", "hpp", "gross profit", "loss stok"] },
  { file: "settings-rbac.md", keywords: ["settings", "rbac", "role", "permission", "akses", "pengaturan", "hak akses", "admin", "pengguna", "user", "karyawan", "akun", "notifikasi", "notification", "unread", "badge merah", "bell", "pak teladan"] },
  { file: "production.md", keywords: ["produksi", "production", "kanban", "job order", "printing", "siap diambil", "sedang diproses", "proses", "selesai", "operator", "papan produksi"] },
  { file: "salespersons.md", keywords: ["sales", "salesperson", "tim sales", "tenaga penjual", "komisi", "target", "kinerja sales", "spg", "pramuniaga"] },
  { file: "shift.md", keywords: ["shift", "laci", "modal laci", "tutup laci", "selisih", "kasir", "sesi", "uang laci", "cash drawer", "setor", "buka shift"] },
  { file: "history.md", keywords: ["riwayat", "history", "transaksi lama", "struk", "void", "batal", "refund", "kembali", "surat jalan", "nota", "pengiriman", "detail transaksi", "pending"] },
  { file: "faq.md", keywords: ["faq", "pertanyaan", "masalah", "cara", "bagaimana", "solusi", "error", "salah", "kenapa", "mengapa", "langkah", "panduan", "proses", "tahap", "tutorial", "tambah produk", "ubah harga", "harga khusus", "harga dinas", "import", "grup stok", "pos", "kasir", "pending", "surat jalan", "bukti transaksi", "upload", "lampiran", "buka shift", "tutup shift", "tambah pelanggan", "bayar piutang", "pelunasan", "cicilan", "barang rusak", "tugas mingguan", "penerimaan barang", "inbound", "daftar belanja", "shopping request", "pengeluaran", "ekspor laporan", "info toko", "rbac", "hak akses", "kanban", "sales"] },
];

function readHelpDoc(file: string) {
  const filePath = path.join(process.cwd(), "features", "ai-assistant", "docs", "help", file);
  return readFileSync(filePath, "utf8");
}

function productWhere(storeId: string, query: string) {
  return {
    storeId,
    isActive: true,
    OR: [
      { name: { contains: query, mode: "insensitive" as const } },
      { sku: { contains: query, mode: "insensitive" as const } },
      { barcode: { contains: query, mode: "insensitive" as const } },
    ],
  };
}

const productSelect = {
  id: true,
  name: true,
  sku: true,
  stock: true,
  minStock: true,
  unit: true,
  price: true,
  categoryId: true,
  category: { select: { name: true } },
};

function mapProduct(product: any, roundingSettings: PriceRoundingSettings) {
  return {
    id: product.id,
    name: product.name,
    sku: product.sku,
    stock: product.stock,
    minStock: product.minStock,
    unit: product.unit,
    price: roundSellingPrice(toNumber(product.price), roundingSettings, product.categoryId).roundedPrice,
    category: product.category?.name ?? null,
  };
}

async function findProductMatches(storeId: string, query: string, limit = 10) {
  const [products, roundingSettings] = await Promise.all([
    db.product.findMany({
      where: productWhere(storeId, query),
      select: productSelect,
      orderBy: [{ name: "asc" }],
      take: limit,
    }),
    getPriceRoundingSettings(),
  ]);
  return products.map((product) => mapProduct(product, roundingSettings));
}

export async function getProductSearch({ storeId, query, limit = 10 }: { storeId: string; query: string; limit?: number }) {
  const items = await findProductMatches(storeId, query, limit);
  return { items, total: items.length, generatedAt: new Date().toISOString() };
}

export async function getProductStock({ storeId, query }: { storeId: string; query: string }) {
  const items = await findProductMatches(storeId, query, 10);
  return { match: items.length === 1 ? items[0] : null, candidates: items.length === 1 ? [] : items, generatedAt: new Date().toISOString() };
}

export async function getProductPrice({ storeId, query }: { storeId: string; query: string }) {
  const items = await findProductMatches(storeId, query, 10);
  return { match: items.length === 1 ? items[0] : null, candidates: items.length === 1 ? [] : items, generatedAt: new Date().toISOString() };
}

function customerWhere(storeId: string, query: string) {
  return {
    storeId,
    OR: [
      { name: { contains: query, mode: "insensitive" as const } },
      { phone: { contains: query, mode: "insensitive" as const } },
      { company: { contains: query, mode: "insensitive" as const } },
      { email: { contains: query, mode: "insensitive" as const } },
    ],
  };
}

const customerProfileSelect = {
  id: true,
  name: true,
  phone: true,
  company: true,
  type: true,
  totalSpent: true,
  totalOrders: true,
  lastVisitAt: true,
};

const customerSelect = {
  ...customerProfileSelect,
  totalDebt: true,
};

function mapCustomer(customer: any, canViewReceivables: boolean) {
  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    company: customer.company,
    type: customer.type,
    ...(canViewReceivables ? { totalDebt: toNumber(customer.totalDebt) } : {}),
    totalSpent: toNumber(customer.totalSpent),
    totalOrders: customer.totalOrders,
    lastVisitAt: customer.lastVisitAt,
  };
}

async function findCustomerMatches(storeId: string, query: string, limit = 10, canViewReceivables = false) {
  const customers = await db.customer.findMany({
    where: customerWhere(storeId, query),
    select: canViewReceivables ? customerSelect : customerProfileSelect,
    orderBy: { lastVisitAt: { sort: "desc", nulls: "last" } },
    take: limit,
  });
  return customers.map((customer) => mapCustomer(customer, canViewReceivables));
}

export async function getCustomerSearch({ storeId, query, limit = 10, canViewReceivables = false }: { storeId: string; query: string; limit?: number; canViewReceivables?: boolean }) {
  const items = await findCustomerMatches(storeId, query, limit, canViewReceivables);
  return { items, total: items.length, generatedAt: new Date().toISOString() };
}

export async function getCustomerDebtSummary({ storeId, query, canViewReceivables = false }: { storeId: string; query: string; canViewReceivables?: boolean }) {
  if (!canViewReceivables) return { match: null, candidates: [], generatedAt: new Date().toISOString() };
  const items = await findCustomerMatches(storeId, query, 10, canViewReceivables);
  return { match: items.length === 1 ? items[0] : null, candidates: items.length === 1 ? [] : items, generatedAt: new Date().toISOString() };
}

export async function getCustomerRecapSummary({ storeId, query, now = new Date(), canViewReceivables = false }: { storeId: string; query: string; now?: Date; canViewReceivables?: boolean }) {
  const items = await findCustomerMatches(storeId, query, 10, canViewReceivables);
  if (items.length !== 1) return { match: null, candidates: items, generatedAt: new Date().toISOString() };
  const customer = items[0];
  const to = now.toISOString().slice(0, 10);
  const fromDate = new Date(now);
  fromDate.setUTCDate(fromDate.getUTCDate() - 29);
  const from = fromDate.toISOString().slice(0, 10);
  const bounds = { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T23:59:59.999Z`) };
  const paymentsQuery = canViewReceivables
    ? db.debtPaymentLog.findMany({ where: { storeId, customerId: customer.id, createdAt: bounds }, select: { amount: true, createdAt: true } })
    : Promise.resolve([]);
  const [transactions, payments] = await Promise.all([
    db.transaction.findMany({ where: { storeId, customerId: customer.id, status: { in: ["COMPLETED", "DP"] }, createdAt: bounds }, select: { id: true, total: true, createdAt: true, status: true } }),
    paymentsQuery,
  ]);
  return {
    match: {
      ...customer,
      dateFrom: from,
      dateTo: to,
      transactionCount: transactions.length,
      revenue: transactions.reduce((sum, transaction) => sum + toNumber(transaction.total as DecimalLike), 0),
      ...(canViewReceivables ? { debtPaid: payments.reduce((sum, payment) => sum + toNumber(payment.amount as DecimalLike), 0) } : {}),
    },
    generatedAt: new Date().toISOString(),
  };
}

export async function getSupplierSearch({ query, limit = 10 }: { query: string; limit?: number }) {
  const suppliers = await db.supplier.findMany({
    where: {
      isActive: true,
      OR: [
        { name: { contains: query, mode: "insensitive" } },
        { phone: { contains: query, mode: "insensitive" } },
        { contactPerson: { contains: query, mode: "insensitive" } },
      ],
    },
    select: { id: true, name: true, type: true, phone: true, contactPerson: true, address: true },
    orderBy: { name: "asc" },
    take: limit,
  });
  return { items: suppliers, total: suppliers.length, generatedAt: new Date().toISOString() };
}

export async function getTopProducts({ storeId, date }: { storeId: string; date: string }) {
  const { start, end } = startAndEndOfDate(date);
  const items = await db.transactionItem.groupBy({
    by: ["productId", "productName"],
    where: {
      transaction: { storeId, status: "COMPLETED", createdAt: { gte: start, lte: end } },
      productId: { not: null },
    },
    _sum: { quantity: true, subtotal: true },
    orderBy: { _sum: { subtotal: "desc" } },
    take: 10,
  });
  return {
    date,
    items: items.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      quantitySold: item._sum.quantity ?? 0,
      revenue: toNumber(item._sum.subtotal as DecimalLike),
    })),
    generatedAt: new Date().toISOString(),
  };
}

export async function getPendingTransactions({ storeId, limit = 20 }: { storeId: string; limit?: number }) {
  const transactions = await db.transaction.findMany({
    where: { storeId, status: { in: ["PENDING_APPROVAL", "DP", "DRAFT"] } },
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
      total: true,
      customerName: true,
      createdAt: true,
      isJobOrder: true,
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return {
    items: transactions.map((t) => ({
      id: t.id,
      invoiceNumber: t.invoiceNumber,
      status: t.status,
      total: toNumber(t.total as DecimalLike),
      customerName: t.customerName,
      createdAt: t.createdAt.toISOString(),
      isJobOrder: t.isJobOrder,
    })),
    total: transactions.length,
    generatedAt: new Date().toISOString(),
  };
}

export async function getSystemHelp({ query }: { query: string }) {
  const normalized = query.toLowerCase();
  const matches = HELP_DOCS.filter((doc) =>
    doc.keywords.some((keyword) => normalized.includes(keyword))
  );
  const selectedDocs = matches.length ? matches : HELP_DOCS;
  const markdown = matches.length
    ? selectedDocs.map((doc) => readHelpDoc(doc.file)).join("\n\n")
    : `# Topik bantuan\n\n${selectedDocs.map((doc) => `- ${doc.file.replace(".md", "")}`).join("\n")}`;

  return {
    markdown,
    source: "markdown-help-docs",
    sourceRefs: selectedDocs.map((doc) => doc.file),
    generatedAt: new Date().toISOString(),
  };
}
