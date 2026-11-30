import { test as base, expect, type Page, type Route } from "@playwright/test";
import { CHANGELOG } from "../../features/changelog/data/changelog";
import { changeKey, seenStorageKey } from "../../features/changelog/helpers/changelog";
import {
  activeShift,
  categories,
  closedShift,
  customers,
  dashboard,
  jobOrder,
  products,
  salespersons,
  storeSettings,
  transaction,
} from "./mock-data";

type Role = "OWNER" | "ADMIN" | "CASHIER" | "SALES";

async function json(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

async function emptyOk(route: Route) {
  await json(route, { ok: true });
}

export async function authenticate(page: Page, role: Role = "OWNER", userId = "e2e-user") {
  await page.context().addCookies([
    { name: "x-pos-role", value: role, domain: "localhost", path: "/" },
    { name: "x-pos-user-id", value: userId, domain: "localhost", path: "/" },
    { name: "x-pos-user-name", value: "E2E%20Owner", domain: "localhost", path: "/" },
  ]);
  // Shared workflow scenarios use a returning user who has seen release notes and the notification prompt.
  await page.addInitScript(({ storageKey, seen }) => {
    localStorage.setItem(storageKey, JSON.stringify(seen));
    localStorage.setItem("pos_push_prompt_seen_v1", "1");
  }, { storageKey: seenStorageKey(userId), seen: CHANGELOG.map(changeKey) });
}

export async function mockApis(page: Page) {
  let currentJobOrder = { ...jobOrder };
  let currentStoreSettings = { ...storeSettings };
  let currentShiftSettings = { enabled: true };
  let currentPriceRoundingSettings = { enabled: true, increment: 500, threshold: 50 };
  let currentSpecialPricingSettings = { enabled: false };
  let currentProductionActivity: Array<Record<string, unknown>> = [];

  await page.route("**/auth/v1/token**", async (route) => {
    await json(route, { error: "Invalid login credentials", msg: "Invalid login credentials" }, 400);
  });

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname;

    if (path === "/api/auth/permissions" && method === "GET") return route.fallback();
    if (path === "/api/notifications" && method === "GET") return json(route, { data: { notifications: [], unreadCount: 0 } });
    if (path === "/api/categories") return json(route, categories);
    if (path === "/api/products" && method === "GET") return json(route, { data: products, pagination: { total: products.length, page: 1, limit: 100, totalPages: 1 } });
    if (path === "/api/products" && method === "POST") return json(route, { ...products[0], id: "prod-new" }, 201);
    if (path.match(/^\/api\/products\/[^/]+$/) && method === "GET") {
      const product = products.find((item) => item.id === decodeURIComponent(path.split("/")[3]));
      return product
        ? json(route, { data: product })
        : json(route, { message: "Produk tidak ditemukan" }, 404);
    }
    if (path.startsWith("/api/products/")) return json(route, { ...products[0], name: "Updated Product" });
    if (path === "/api/inventory") return emptyOk(route);

    if (path === "/api/shifts" && method === "GET" && url.searchParams.get("active") === "true") {
      return json(route, { data: activeShift });
    }
    if (path === "/api/shifts" && method === "GET") {
      return json(route, { data: [activeShift, closedShift], pagination: { total: 2, page: 1, limit: 50, totalPages: 1, hasNextPage: false, hasPreviousPage: false } });
    }
    if (path === "/api/shifts" && method === "POST") return json(route, activeShift, 201);
    if (path === "/api/shifts" && method === "PATCH") return json(route, closedShift);
    if (path === "/api/shifts/close" && method === "GET") {
      return json(route, {
        data: {
          shiftId: activeShift.id,
          openingBalance: activeShift.openingBalance,
          totalCashTransactions: transaction.total,
          expectedBalance: activeShift.openingBalance + transaction.total,
        },
      });
    }
    if (path === "/api/shifts/close") return json(route, closedShift);

    if (path === "/api/transactions" && method === "GET") {
      const salespersonId = url.searchParams.get("salespersonId");
      const status = url.searchParams.get("status");
      const transactionRows = [transaction, jobOrder].filter((row) => {
        if (salespersonId && row.salespersonId !== salespersonId) return false;
        if (status && row.status !== status) return false;
        return true;
      });
      return json(route, { data: transactionRows, pagination: { total: transactionRows.length, page: 1, limit: 50, totalPages: 1, hasNextPage: false, hasPreviousPage: false } });
    }
    if (path === "/api/transactions" && method === "POST") {
      return json(route, { ...transaction, id: "tx-new", invoiceNumber: "INV-20260509-0002" }, 201);
    }
    if (path === "/api/transactions/draft" && method === "POST") {
      return json(
        route,
        {
          id: "draft-new",
          invoiceNumber: null,
          draftNumber: "DRAFT-20260520-0001",
          status: "DRAFT",
          subtotal: 100000,
          discount: 0,
          tax: 0,
          total: 100000,
          paymentMethod: "CASH",
          amountPaid: 0,
          change: 0,
          customerName: "Pak Budi",
          customerId: null,
          salesName: null,
          salespersonId: null,
          salesperson: null,
          note: null,
          isJobOrder: false,
          createdAt: new Date().toISOString(),
          items: [
            {
              id: "draft-item-1",
              productName: "Kertas A4",
              size: null,
              material: null,
              quantity: 2,
              unitPrice: 50000,
              subtotal: 100000,
            },
          ],
        },
        201,
      );
    }
    if (path.match(/^\/api\/transactions\/[^/]+\/approve-draft$/)) {
      return json(route, {
        ...transaction,
        id: path.split("/")[3],
        invoiceNumber: "INV-20260520-0099",
        draftNumber: "DRAFT-20260520-0001",
        status: "COMPLETED",
      });
    }
    if (path.match(/^\/api\/transactions\/[^/]+\/cancel-draft$/)) {
      return json(route, { id: path.split("/")[3], status: "VOIDED" });
    }
    if (path.match(/^\/api\/transactions\/[^/]+\/pay-debt$/)) {
      return json(route, {
        success: true,
        transaction: {
          id: path.split("/")[3],
          amountPaid: jobOrder.total,
          status: "COMPLETED",
        },
      });
    }
    if (path.match(/^\/api\/transactions\/[^/]+$/)) return json(route, transaction);
    if (path.match(/^\/api\/transactions\/[^/]+\/(approve|reject)$/)) return json(route, transaction);

    if (path === "/api/dashboard") return json(route, dashboard);
    if (path === "/api/job-orders") return json(route, { data: [currentJobOrder] });
    if (path === "/api/job-orders/activity") {
      return json(route, { data: currentProductionActivity });
    }
    if (path.match(/^\/api\/job-orders\/[^/]+\/activity$/)) {
      const jobId = path.split("/")[3];
      return json(route, {
        data: currentProductionActivity.filter(
          (entry) => entry.transactionId === jobId,
        ),
      });
    }
    if (path === "/api/job-orders/job-1/status") {
      const body = JSON.parse(request.postData() || "{}") as { productionStatus?: typeof jobOrder.productionStatus };
      const fromStatus = currentJobOrder.productionStatus;
      currentJobOrder = {
        ...currentJobOrder,
        productionStatus: body.productionStatus || "PRINTING",
      };
      if (fromStatus !== currentJobOrder.productionStatus) {
        currentProductionActivity = [
          {
            id: `activity-${currentProductionActivity.length + 1}`,
            transactionId: currentJobOrder.id,
            storeId: "store-main",
            invoiceNumber: currentJobOrder.invoiceNumber,
            customerName: currentJobOrder.customerName,
            fromStatus,
            toStatus: currentJobOrder.productionStatus,
            actorId: "e2e-user",
            actorName: "E2E Owner",
            actorRole: "OWNER",
            createdAt: new Date().toISOString(),
          },
          ...currentProductionActivity,
        ];
      }
      return json(route, currentJobOrder);
    }

    if (path === "/api/customers" && method === "GET") {
      return json(route, { data: customers, pagination: { total: customers.length, page: 1, limit: 50, totalPages: 1, hasNextPage: false, hasPreviousPage: false } });
    }
    if (path === "/api/customers" && method === "POST") return json(route, { ...customers[0], id: "cust-new" }, 201);
    if (path === "/api/customers/recap") {
      return json(route, {
        data: {
          dateFrom: url.searchParams.get("dateFrom") || "2026-05-01",
          dateTo: url.searchParams.get("dateTo") || "2026-05-20",
          summary: {
            newCustomers: 1,
            returningCustomers: 1,
            churnedCustomers: 0,
            totalDebtOutstanding: 70_000,
            debtCollectedInPeriod: 50_000,
            avgOrderValue: 55_000,
            orderFrequency: 1,
            repeatPurchaseRate: 100,
          },
          byType: [
            {
              type: "AGEN",
              customerCount: 1,
              revenue: 55_000,
              debtAmount: 70_000,
            },
          ],
          topSpenders: [
            {
              id: customers[0].id,
              name: customers[0].name,
              type: customers[0].type,
              spentInPeriod: 55_000,
              orderCount: 1,
              lastVisitAt: customers[0].lastVisitAt,
            },
          ],
          trend: {
            granularity: "daily",
            points: [
              {
                bucketKey: "2026-05-09",
                label: "09 Mei",
                revenue: 55_000,
                orderCount: 1,
                transactionCount: 1,
                averageOrderValue: 55_000,
                newCustomers: 1,
                returningCustomers: 0,
              },
            ],
          },
        },
      });
    }
    if (path.startsWith("/api/customers/") && path.endsWith("/dp-transactions")) return json(route, [jobOrder]);
    if (path.startsWith("/api/customers/") && path.endsWith("/pay-debt")) return json(route, { success: true, customer: { ...customers[0], totalDebt: 0 } });
    if (path.startsWith("/api/customers/")) return json(route, customers[0]);

    if (path === "/api/salespersons" && method === "GET") return json(route, { data: salespersons });
    if (path === "/api/salespersons" && method === "POST") return json(route, { ...salespersons[0], id: "sp-new" }, 201);
    if (path.startsWith("/api/salespersons/")) return json(route, salespersons[0]);

    if (path === "/api/settings/store" && method === "GET") return json(route, currentStoreSettings);
    if (path === "/api/settings/store" && method === "PATCH") {
      currentStoreSettings = {
        ...currentStoreSettings,
        ...(JSON.parse(request.postData() || "{}") as Partial<typeof storeSettings>),
      };
      return json(route, currentStoreSettings);
    }
    if (path === "/api/settings/price-rounding" && method === "GET") return json(route, currentPriceRoundingSettings);
    if (path === "/api/settings/price-rounding" && method === "PATCH") {
      currentPriceRoundingSettings = JSON.parse(request.postData() || "{}") as typeof currentPriceRoundingSettings;
      return json(route, currentPriceRoundingSettings);
    }
    if (path === "/api/settings/special-pricing" && method === "GET") return json(route, currentSpecialPricingSettings);
    if (path === "/api/settings/special-pricing" && method === "PATCH") {
      currentSpecialPricingSettings = JSON.parse(request.postData() || "{}") as typeof currentSpecialPricingSettings;
      return json(route, currentSpecialPricingSettings);
    }
    if (path === "/api/settings/shift") {
      if (method === "PATCH") {
        const body = JSON.parse(request.postData() || "{}") as { enabled: boolean };
        currentShiftSettings = { enabled: body.enabled };
      }
      return json(route, currentShiftSettings);
    }
    if (path === "/api/settings/whatsapp/status") return json(route, { status: "CONNECTED", raw: { me: { id: "628123456789@c.us", pushName: "E2E WA" } } });
    if (path === "/api/settings/whatsapp/qr") return json(route, { value: "" });
    if (path === "/api/settings/whatsapp/pair-code") {
      return json(route, {
        code: "123-456",
        phoneNumber: "628123456789",
      });
    }
    if (path === "/api/wa/auto-reply" && method === "GET") return json(route, { isAutoReplyOn: true });
    if (path === "/api/wa/auto-reply") return json(route, { isAutoReplyOn: false });
    if (path === "/api/wa/contacts") return json(route, { data: [{ id: "628123456789@c.us", phone: "628123456789", name: "Budi WA", picture: null, role: "user", content: "Halo toko", created_at: "2026-05-09T01:00:00.000Z", image_url: null }] });
    if (path === "/api/wa/messages" && method === "GET") return json(route, { data: [{ id: "wa-1", phone: "628123456789", role: "user", content: "Halo toko", created_at: "2026-05-09T01:00:00.000Z", image_url: null }] });
    if (path === "/api/wa/messages" && method === "POST") return json(route, { data: { id: "wa-new", phone: "628123456789", role: "assistant", content: "Siap dibantu", created_at: new Date().toISOString(), image_url: null } });

    if (path === "/api/upload") return json(route, { url: "/images/icon.png" });
    if (path === "/api/push/subscriptions") return emptyOk(route);

    if (path === "/api/finance/cash-flow/summary" && method === "GET") {
      return json(route, {
        month: "2026-05",
          income: { total: 45_000_000, components: { sales: 40_000_000, manualIncome: 2_000_000, manualReceivable: 3_000_000 }, daily: [
            { date: "2026-05-19", total: 20_000_000, manualReceivable: 0 },
            { date: "2026-05-20", total: 25_000_000, manualReceivable: 3_000_000 },
          ] },
        expense: { total: 850_000, incomplete: false, daily: [
          { date: "2026-05-20", total: 850_000 },
          ], components: { manual: 500_000, transfer: 350_000, giroPayment: 0, giroDue: 0, overpayment: 0 },
          byCategory: [{ category: "SUPPLIES", total: 500_000 }, { category: "BEVERAGES", total: 350_000 }], entryCount: 2 },
      });
    }
    if (path === "/api/finance/income/summary") {
      return json(route, {
        month: "2026-05",
        monthlyTotal: 45_000_000,
        transactionCount: 312,
        daily: [
          { date: "2026-05-19", total: 1_250_000, count: 8 },
          { date: "2026-05-20", total: 2_100_000, count: 14 },
        ],
        cashDaily: [
            { date: "2026-05-19", total: 20_000_000, manualReceivable: 0 },
            { date: "2026-05-20", total: 25_000_000, manualReceivable: 3_000_000 },
        ],
        cashTotal: 45_000_000,
          incomeComponents: { sales: 40_000_000, manualIncome: 2_000_000, manualReceivable: 3_000_000 },
      });
    }
    if (path === "/api/finance/expenses/summary" && method === "GET") {
      return json(route, {
        month: "2026-05",
        monthlyTotal: 850_000,
          incomplete: false,
        entryCount: 2,
          components: { manual: 500_000, transfer: 350_000, giroPayment: 0, giroDue: 0, overpayment: 0 },
        byCategory: [
          { category: "SUPPLIES", total: 500_000 },
          { category: "BEVERAGES", total: 350_000 },
        ],
        daily: [
          {
            date: "2026-05-20",
            total: 850_000,
            byCategory: { SUPPLIES: 500_000, BEVERAGES: 350_000 },
          },
        ],
        cashDaily: [{ date: "2026-05-20", total: 850_000 }],
        cashExpense: { total: 850_000, incomplete: false },
      });
    }
    if (path === "/api/finance/expenses" && method === "POST") {
      return json(
        route,
        {
          data: {
            id: "exp-new",
            applicantName: "Pak Budi",
            category: "SUPPLIES",
            description: null,
            amount: 100_000,
            changeAmount: 0,
            netAmount: 100_000,
            occurredAt: "2026-05-20T00:00:00.000Z",
            createdAt: new Date().toISOString(),
            transactionId: null,
            attachmentUrl: null,
          },
        },
        201,
      );
    }
    if (path === "/api/finance/expenses" && method === "GET") {
      return json(route, {
        data: [
          {
            id: "exp-1",
            applicantName: "Pak Budi",
            category: "SUPPLIES",
            description: "Kertas A4",
            amount: 500_000,
            changeAmount: 0,
            netAmount: 500_000,
            occurredAt: "2026-05-20T01:00:00.000Z",
            createdAt: "2026-05-20T01:00:00.000Z",
            transactionId: null,
            attachmentUrl: null,
            hasMissingCostSnapshot: false,
            source: { type: "MANUAL" },
            recordedBy: { id: "e2e-user", name: "E2E Owner" },
          },
          {
            id: "exp-2",
            applicantName: "Sari",
            category: "BEVERAGES",
            description: null,
            amount: 350_000,
            changeAmount: 0,
            netAmount: 350_000,
            occurredAt: "2026-05-20T02:00:00.000Z",
            createdAt: "2026-05-20T02:00:00.000Z",
            transactionId: null,
            attachmentUrl: null,
            hasMissingCostSnapshot: false,
            source: { type: "MANUAL" },
            recordedBy: { id: "e2e-user", name: "E2E Owner" },
          },
        ],
        pagination: {
          total: 2,
          page: 1,
          limit: 50,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }
    if (path.match(/^\/api\/finance\/expenses\/[^/]+$/) && method === "DELETE") {
      return json(route, {
        data: { id: path.split("/").pop(), deletedAt: new Date().toISOString() },
      });
    }

    if (path === "/api/finance/report" && method === "GET") {
      return json(route, {
        dateFrom: url.searchParams.get("dateFrom") || "2026-05-01",
        dateTo: url.searchParams.get("dateTo") || "2026-05-20",
        summary: {
          transactionCount: 12,
          transactingCustomerCount: 3,
          repeatCustomerCount: 1,
          repeatCustomerRate: 1 / 3,
          customerCoverageRate: 0.75,
          salesAssignedRate: 0.75,
          topSalespersonContribution: 0.5,
          revenue: 4_500_000,
          collected: 4_200_000,
          grossProfit: 1_500_000,
          grossMargin: 0.333,
          discount: 0,
          outstandingDp: 300_000,
          shiftDiscrepancy: 0,
          missingCostLineCount: 0,
          lossStokNet: 250_000,
          lossStokUnclassifiedCount: 1,
        },
        paymentMethods: [
          { method: "CASH", transactionCount: 8, revenue: 3_000_000, collected: 3_000_000 },
          { method: "TRANSFER", transactionCount: 4, revenue: 1_500_000, collected: 1_200_000 },
        ],
        topProducts: [
          { productId: "prod-1", productName: "Kertas A4", quantity: 20, revenue: 1_000_000, grossProfit: 400_000 },
        ],
        categories: [
          { categoryName: "ATK", quantity: 30, revenue: 2_500_000, grossProfit: 800_000, transactionCount: 8 },
        ],
        subcategories: [
          { categoryName: "ATK", subcategoryName: "Alat Tulis", quantity: 30, revenue: 2_500_000, grossProfit: 800_000, transactionCount: 8 },
        ],
        salespersons: [
          { name: "Budi", transactionCount: 6, revenue: 2_000_000, collected: 1_900_000, grossProfit: 700_000 },
        ],
        shifts: [],
        lossStok: [
          { reason: "WASTE", netValue: 200_000, netQuantity: 4, entryCount: 2 },
          { reason: "OPNAME", netValue: 50_000, netQuantity: 1, entryCount: 1 },
          { reason: "UNCLASSIFIED", netValue: 0, netQuantity: 1, entryCount: 1 },
        ],
        trend: {
          granularity: "daily",
          points: [{ bucketKey: "2026-05-20", label: "20 Mei", omzet: 4_500_000, customerCount: 3, cost: 0, labaKotor: 0 }],
        },
      });
    }

    if (path === "/api/finance/report/journal" && method === "GET") {
      const period = url.searchParams.get("period") || "daily";
      return json(route, {
        period,
        from: "2026-05-20",
        to: "2026-05-20",
        rows: [
          {
            tanggal: "2026-05-20",
            invoice: "INV-20260520-0001",
            person: "Budi",
            products: "Kertas A4",
            categories: "ATK / Alat Tulis",
            status: "Pemasukan",
            amount: 100_000,
            method: "CASH",
          },
          {
            tanggal: "2026-05-20",
            invoice: "EXP-exp-1",
            person: "Pak Budi",
            products: "Kertas A4",
            categories: "Perlengkapan",
            status: "Pengeluaran",
            amount: -50_000,
            method: "",
          },
        ],
        footer: {
          totalPemasukan: 100_000,
          totalPengeluaran: -50_000,
          grandTotal: 50_000,
          byMethod: { CASH: 100_000, TRANSFER: 0, QRIS: 0, DEBIT: 0, CREDIT: 0 },
        },
        categories: [
          { categoryName: "ATK / Alat Tulis", transactionCount: 1, revenue: 100_000 },
        ],
      });
    }

    return json(route, { message: `Unhandled E2E mock: ${method} ${path}` }, 501);
  });
}

export const test = base.extend<{ appPage: Page }>({
  appPage: async ({ page }, use) => {
    await authenticate(page);
    await mockApis(page);
    // eslint-disable-next-line react-hooks/rules-of-hooks
    await use(page);
  },
});

export { expect };
