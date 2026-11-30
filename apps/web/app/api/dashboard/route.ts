import { NextResponse } from "next/server";
import { db } from "@pos/db";
import { requirePermission, handleAuthError } from "@/lib/rbac/guard";

import { getLogger } from "@/lib/logger";
import { apiError } from "@/lib/api/responses";
import { getGlobalRolePermissions } from "@/features/rbac/helpers/rbac-server";
import { canRolePerformAction } from "@/features/rbac/helpers/rbac-core";
import { resolveIncomeAccess } from "@/features/financial-report/helpers/income-access";
import { buildFinancialReport, type FinancialReportInventoryLog, type FinancialReportTransaction } from "@/features/financial-report/helpers/report-core";
import { loadIncomePeriod } from "@/features/financial-report/services/daily-income";
import { loadReceivableBreakdown } from "@/features/customer-debt/services/receivable-balance";
import {
  SALES_GROUP_LABELS,
  type SalesGroup,
} from "@/features/dashboard/helpers/sales-groups";

const log = getLogger("api:dashboard");
export const dynamic = 'force-dynamic';

const SALES_GROUP_ORDER: readonly SalesGroup[] = [
  "ATK",
  "PAPER",
  "CARTRIDGE",
  "INK",
  "OTHER",
];

type LowStockProduct = {
  id: string;
  name: string;
  sku: string;
  stock: number;
  minStock: number;
  imageUrl: string | null;
  categoryId: string;
};

const jakartaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function jakartaDateKey(date: Date) {
  return jakartaDateFormatter.format(date);
}

// GET /api/dashboard - Dashboard statistics optimized for serverless performance
export async function GET() {
  try {
    const user = await requirePermission("transaction", "read");
    if (!user.storeId) return apiError("Toko pengguna belum tersedia.", 403, { code: "Forbidden" });
    const storeId = user.storeId;

    const now = new Date();
    const todayKey = jakartaDateKey(now);
    const todayStartWib = new Date(`${todayKey}T00:00:00+07:00`);
    const todayEndWib = new Date(todayStartWib.getTime() + 86_400_000);
    const monthStartKey = `${todayKey.slice(0, 7)}-01`;
    const chartStartKey = jakartaDateKey(new Date(todayStartWib.getTime() - 6 * 86_400_000));
    const incomeStartKey = monthStartKey < chartStartKey ? monthStartKey : chartStartKey;
    const rolePermissions = await getGlobalRolePermissions().catch(() => null);
    const incomeAccess = rolePermissions
      ? resolveIncomeAccess(user.role, rolePermissions)
      : null;
    const canReadReceivables = rolePermissions
      ? canRolePerformAction(user.role, "transaction", "read", rolePermissions) &&
        canRolePerformAction(user.role, "customer.receivable", "read", rolePermissions)
      : false;
    const firstDayOfMonth = new Date(`${monthStartKey}T00:00:00+07:00`);
    const last30Days = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
    const statsRangeStart = new Date(`${incomeStartKey}T00:00:00+07:00`);

    // Parallel execution of all queries to prevent timeouts
    const [
      transactionStats,
      inventoryLogs,
      totalProducts,
      lowStockProducts,
      topSalespersonsRaw,
      topCustomersRaw,
      topProductsRaw,
      productionStatusCountsRaw,
      dpTransactionsRaw,
      incomePeriod,
      receivableSnapshot,
    ] = await Promise.all([
      // 1. Revenue, profit, chart, and payment mix share one transaction range.
      db.transaction.findMany({
        where: {
          storeId,
          invoiceDate: { gte: statsRangeStart, lt: todayEndWib },
          status: { in: ["COMPLETED", "DP"] },
        },
        select: {
          id: true, invoiceNumber: true, invoiceDate: true, discount: true, tax: true, change: true,
          total: true,
          status: true,
          amountPaid: true,
          paymentMethod: true,
          items: {
            select: { productName: true, quantity: true, unitCost: true, subtotal: true },
          },
        },
      }),
      db.inventoryLog.findMany({
        where: {
          product: { storeId }, createdAt: { gte: statsRangeStart, lt: todayEndWib },
          OR: [{ reason: { in: ["WASTE", "USAGE", "OPNAME", "MANUAL_ADJUSTMENT"] } }, { reason: null }],
        },
        select: { type: true, reason: true, quantity: true, unitCost: true, createdAt: true },
      }),
      // 2. Total Products
      db.product.count({
        where: { storeId, isActive: true },
      }),
      // 3. Low Stock (Respecting dynamic minStock)
      db.$queryRaw<LowStockProduct[]>`
        SELECT id, name, sku, stock, "minStock", "imageUrl", "categoryId"
        FROM pos_products
        WHERE "storeId" = ${storeId}
          AND "isActive" = true
          AND stock <= "minStock"
        ORDER BY stock ASC
        LIMIT 5
      `,
      // 4. Top Sales (Last 30 Days)
      db.transaction.groupBy({
        by: ["salespersonId", "salesName"],
        where: {
          storeId,
          invoiceDate: { gte: last30Days },
          status: { in: ["COMPLETED", "DP"] },
        },
        _sum: { total: true },
        _count: { id: true },
        orderBy: { _sum: { total: "desc" } },
        take: 5,
      }),
      // 5. Top Customers (Last 30 Days)
      db.transaction.groupBy({
        by: ["customerId", "customerName"],
        where: {
          storeId,
          invoiceDate: { gte: last30Days },
          status: { in: ["COMPLETED", "DP"] },
          customerId: { not: null },
        },
        _sum: { total: true },
        orderBy: { _sum: { total: "desc" } },
        take: 5,
      }),
      // 6. Top Products (All Time)
      db.transactionItem.groupBy({
        by: ["productId", "productName"],
        where: {
          transaction: {
            storeId,
            status: { in: ["COMPLETED", "DP"] },
          },
        },
        _sum: { quantity: true, subtotal: true },
        orderBy: { _sum: { quantity: "desc" } },
      }),
      // 7. Production Status
      db.transaction.groupBy({
        by: ["productionStatus"],
        where: {
          storeId,
          isJobOrder: true,
          status: { in: ["COMPLETED", "DP"] },
          productionStatus: { not: null },
        },
        _count: { id: true },
      }),
      // 8. Active DP (Include Items for Modal)
      db.transaction.findMany({
        where: { storeId, status: "DP", paymentMethod: { not: "TEMPO" }, createdAt: { lt: todayEndWib } },
        include: { items: true },
        take: 5,
        orderBy: { invoiceDate: "desc" },
      }),
      // 9. Shared receipts and current outstanding DP.
      incomeAccess ? loadIncomePeriod(storeId, incomeStartKey, todayKey, {
        initialPaymentDate: "received", includeSupplierRefunds: false,
      }) : Promise.resolve(null),
      // 10. Outstanding Tempo and manual customer receivables for this store.
      canReadReceivables ? loadReceivableBreakdown(storeId, todayKey) : Promise.resolve(null),
    ]);

    const profitTransactions: FinancialReportTransaction[] = transactionStats.map(transaction => ({
      ...transaction,
      createdAt: transaction.invoiceDate,
      total: Number(transaction.total), tax: Number(transaction.tax), amountPaid: Number(transaction.amountPaid),
      change: Number(transaction.change), discount: Number(transaction.discount),
      items: transaction.items.map(item => ({
        ...item, subtotal: Number(item.subtotal), unitCost: item.unitCost == null ? null : Number(item.unitCost),
      })),
    }));
    const stockForProfit: FinancialReportInventoryLog[] = inventoryLogs.map(row => ({
      ...row, unitCost: row.unitCost == null ? null : Number(row.unitCost),
    }));
    const buildProfit = (from: string) => {
      const fromWib = new Date(`${from}T00:00:00+07:00`);
      return buildFinancialReport({
        dateFrom: from, dateTo: todayKey,
        transactions: profitTransactions.filter(row => row.createdAt >= fromWib),
        inventoryLogs: stockForProfit.filter(row => row.createdAt && row.createdAt >= fromWib),
        shifts: [], collectionTransactions: [],
      });
    };
    const monthly = buildProfit(monthStartKey);
    const todayReport = buildProfit(todayKey);
    const chartProfit = monthStartKey <= chartStartKey ? monthly : buildProfit(chartStartKey);
    const manualRevenue = (from: string) => (incomePeriod?.contributions ?? [])
      .filter(row => row.date >= from && row.source === "manual")
      .reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100;
    const todayOmzet = todayReport.summary.revenue + manualRevenue(todayKey);
    const monthlyOmzet = monthly.summary.revenue + manualRevenue(monthStartKey);
    const isProfitIncomplete = (report: ReturnType<typeof buildFinancialReport>) =>
      report.summary.missingCostLineCount > 0 || report.details.profit.missingItemDetailsCount > 0
      || report.details.profit.missingStockCostCount > 0;

    // Process all overlapping transaction buckets in one pass.
    let todaySalesRevenue = 0;
    let monthlySalesRevenue = 0;
    const dailyData: Record<string, { revenue: number | null; profit: number }> = {};
    for (let i = 0; i < 7; i++) {
      const d = new Date(todayStartWib.getTime() - i * 86_400_000);
      const dateStr = jakartaDateKey(d);
      const day = incomePeriod?.days.find(row => row.date === dateStr);
      dailyData[dateStr] = { revenue: incomeAccess?.periodTotals ? day?.total ?? 0 : null, profit: chartProfit.trend.points.find(point => point.bucketKey === dateStr)?.labaKotor ?? 0 };
    }
    const paymentMixMap = new Map<string, { revenue: number; txCount: number }>();

    transactionStats.forEach((transaction) => {
      const revenue = Number(
        transaction.status === "DP"
          ? transaction.amountPaid
          : transaction.total || 0,
      );
      const invoiceTime = transaction.invoiceDate.getTime();

      if (invoiceTime >= firstDayOfMonth.getTime()) {
        monthlySalesRevenue += revenue;
      }

      if (invoiceTime >= todayStartWib.getTime()) {
        todaySalesRevenue += revenue;

        const payment = paymentMixMap.get(transaction.paymentMethod) || {
          revenue: 0,
          txCount: 0,
        };
        payment.revenue += revenue;
        payment.txCount += 1;
        paymentMixMap.set(transaction.paymentMethod, payment);
      }

    });

    const revenueChart = Object.entries(dailyData)
      .map(([date, data]) => ({
        name: new Intl.DateTimeFormat("id-ID", {
          weekday: "short",
          timeZone: "Asia/Jakarta",
        }).format(new Date(`${date}T00:00:00+07:00`)),
        date,
        ...data,
      }))
      .reverse();
    const todayIncome = incomePeriod?.days.find(row => row.date === todayKey);
    const todayRevenue = incomeAccess?.dailyTotal && todayIncome ? todayIncome.total : null;
    const monthlyRevenue = incomeAccess?.periodTotals && incomePeriod
      ? incomePeriod.days.filter(row => row.date >= monthStartKey).reduce((sum, row) => sum + Math.round(row.total * 100), 0) / 100
      : null;
    const paymentMixToday = incomeAccess?.dailyMethods && todayIncome
      ? todayIncome.paymentMethods.map(row => ({ method: row.method, revenue: row.amount, transactionCount: paymentMixMap.get(row.method)?.txCount ?? 0 }))
      : null;

    const topProductIds = Array.from(
      new Set(
        topProductsRaw.flatMap((product) =>
          product.productId ? [product.productId] : [],
        ),
      ),
    );
    const productsWithSalesGroups = topProductIds.length
      ? await db.product.findMany({
          where: { storeId, id: { in: topProductIds } },
          select: { id: true, category: { select: { salesGroup: true } } },
        })
      : [];
    const productSalesGroups = new Map(
      productsWithSalesGroups.map((product) => [
        product.id,
        product.category.salesGroup,
      ]),
    );
    const groupedTopProducts = new Map<SalesGroup, Array<{
      name: string;
      quantity: number;
      revenue: number;
    }>>(SALES_GROUP_ORDER.map((group) => [group, []]));

    for (const product of topProductsRaw) {
      const group = product.productId
        ? productSalesGroups.get(product.productId) ?? "OTHER"
        : "OTHER";
      groupedTopProducts.get(group)?.push({
        name: product.productName,
        quantity: product._sum.quantity || 0,
        revenue: Number(product._sum.subtotal || 0),
      });
    }

    const topProductGroups = SALES_GROUP_ORDER.map((key) => ({
      key,
      label: SALES_GROUP_LABELS[key],
      products: (groupedTopProducts.get(key) ?? []).slice(0, 5),
    }));

    return NextResponse.json({
      todayRevenue,
      todaySalesRevenue,
      todayProfit: todayReport.summary.grossProfit,
      todayGrossMargin: incomeAccess?.dailyTotal && todayOmzet > 0 ? todayReport.summary.grossProfit / todayOmzet : null,
      todayProfitIncomplete: isProfitIncomplete(todayReport),
      monthlyRevenue,
      monthlySalesRevenue,
      monthlyProfit: monthly.summary.grossProfit,
      monthlyGrossMargin: incomeAccess?.periodTotals && monthlyOmzet > 0 ? monthly.summary.grossProfit / monthlyOmzet : null,
      monthlyProfitIncomplete: isProfitIncomplete(monthly),
      totalProducts,
      topProducts: topProductsRaw.slice(0, 5).map((tp) => ({
        name: tp.productName,
        quantity: tp._sum.quantity || 0,
        revenue: Number(tp._sum.subtotal || 0),
      })),
      topProductGroups,
      lowStockProducts: lowStockProducts.map(p => ({
        ...p,
        minStock: p.minStock || 5,
      })),
      revenueChart,
      topSalespersons: topSalespersonsRaw.map((sp) => ({
        id: sp.salespersonId || `manual:${sp.salesName || "sales"}`,
        name: sp.salesName || "Sales",
        revenue: Number(sp._sum.total || 0),
        txCount: sp._count.id,
      })),
      topCustomers: topCustomersRaw.map(c => ({
        id: c.customerId,
        name: c.customerName,
        totalSpent: Number(c._sum.total || 0),
      })),
      productionStatusCounts: productionStatusCountsRaw.map(ps => ({
        status: ps.productionStatus,
        count: ps._count.id,
      })),
      dpTransactions: dpTransactionsRaw,
      totalOutstandingDP: incomePeriod
        ? incomePeriod.outstandingDp.reduce((sum, row) => sum + Math.round(row.remaining * 100), 0) / 100
        : null,
      ...(incomePeriod?.outstandingDpIncomplete ? { outstandingDpIncomplete: true } : {}),
      receivableBalance: receivableSnapshot?.total ?? null,
      ...(receivableSnapshot?.incompleteCount ? { receivableBalanceIncomplete: true } : {}),
      paymentMixToday,
    });
  } catch (error) {
    const authErr = handleAuthError(error);
    if (authErr) return authErr;
    log.error("Dashboard Error:", error);
    return NextResponse.json({ message: "Failed to load dashboard" }, { status: 500 });
  }
}
