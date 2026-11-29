import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../route";

const requirePermissionMock = vi.hoisted(() => vi.fn());
const handleAuthErrorMock = vi.hoisted(() => vi.fn());
const globalRolePermissionsMock = vi.hoisted(() => vi.fn(async () => ({})));
const canRolePerformActionMock = vi.hoisted(() =>
  vi.fn(
    (_role: string, _resource: string, _action: string, _permissions: unknown) =>
      false,
  ),
);
const transactionFindManyMock = vi.hoisted(() => vi.fn());
const debtPaymentLogFindManyMock = vi.hoisted(() => vi.fn());
const cashierShiftFindManyMock = vi.hoisted(() => vi.fn());
const inventoryLogFindManyMock = vi.hoisted(() => vi.fn());
const expenseFindManyMock = vi.hoisted(() => vi.fn());
const payableFindManyMock = vi.hoisted(() => vi.fn());
const receivableFindManyMock = vi.hoisted(() => vi.fn());
const manualIncomeFindManyMock = vi.hoisted(() => vi.fn());
const productSubcategoryFindManyMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rbac/guard", () => ({
  requirePermission: requirePermissionMock,
  handleAuthError: handleAuthErrorMock,
}));

vi.mock("@/features/rbac/helpers/rbac-server", () => ({
  getGlobalRolePermissions: globalRolePermissionsMock,
}));

vi.mock("@/features/rbac/helpers/rbac-core", () => ({
  canRolePerformAction: canRolePerformActionMock,
}));

vi.mock("@pos/db", () => ({
  db: {
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback({
      expense: { findMany: expenseFindManyMock },
      supplierPayable: { findMany: payableFindManyMock },
    }),
    manualIncome: { findMany: manualIncomeFindManyMock },
    productSubcategory: { findMany: productSubcategoryFindManyMock },
    transaction: {
      findMany: transactionFindManyMock,
    },
    debtPaymentLog: {
      findMany: debtPaymentLogFindManyMock,
    },
    cashierShift: {
      findMany: cashierShiftFindManyMock,
    },
    inventoryLog: {
      findMany: inventoryLogFindManyMock,
    },
    expense: {
      findMany: expenseFindManyMock,
    },
    supplierPayable: { findMany: payableFindManyMock },
    customerReceivable: { findMany: receivableFindManyMock },
  },
}));

describe("GET /api/finance/report", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePermissionMock.mockResolvedValue({
      id: "user-1",
      storeId: "store-main",
    });
    handleAuthErrorMock.mockReturnValue(null);
    transactionFindManyMock.mockResolvedValue([]);
    debtPaymentLogFindManyMock.mockResolvedValue([]);
    cashierShiftFindManyMock.mockResolvedValue([]);
    inventoryLogFindManyMock.mockResolvedValue([]);
    expenseFindManyMock.mockResolvedValue([]);
    payableFindManyMock.mockResolvedValue([]);
    receivableFindManyMock.mockResolvedValue([]);
    globalRolePermissionsMock.mockResolvedValue({});
    canRolePerformActionMock.mockImplementation(() => false);
    manualIncomeFindManyMock.mockResolvedValue([]);
    productSubcategoryFindManyMock.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("requires financial-report read permission", async () => {
    const request = new NextRequest(
      "http://localhost/api/finance/report?dateFrom=2026-05-01&dateTo=2026-05-31",
    );

    await GET(request);

    expect(requirePermissionMock).toHaveBeenCalledWith("financial-report", "read");
    expect(productSubcategoryFindManyMock).not.toHaveBeenCalled();
  });

  it("loads dated balance movements only for the permitted store and exposes the expense category totals", async () => {
    canRolePerformActionMock.mockImplementation((_role, resource) =>
      ["transaction", "customer.receivable"].includes(resource));
    receivableFindManyMock.mockImplementation(async ({ where }) => where.debtDate ? [{
      debtDate: new Date("2026-10-30T00:00:00Z"), amount: 100, amountPaid: 100,
      payments: [
        { method: "CASH", amount: 30, paidAt: new Date("2026-11-29T00:00:00Z"), createdAt: new Date("2026-11-30T03:00:00Z") },
        { method: "CASH", amount: 70, paidAt: new Date("2026-11-30T00:00:00Z"), createdAt: new Date("2026-11-30T03:00:00Z") },
      ],
    }] : []);
    expenseFindManyMock.mockImplementation(async ({ where }) => where.manualTransferAllocations ? [] : [{
      category: "SUPPLIES", customCategory: { name: "Bahan" }, amount: 50, changeAmount: 5, hasMissingCostSnapshot: true,
    }]);

    const response = await GET(new NextRequest("http://localhost/api/finance/report?dateFrom=2026-11-01&dateTo=2026-11-29"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.summary).toMatchObject({ expenseTotal: 45, receivableBalance: 70 });
    expect(body.details).toMatchObject({
      receivables: { opening: 100, originated: 0, paid: 30, closing: 70 },
      expenseCategories: [{ label: "Bahan", amount: 45, count: 1, incompleteCount: 1 }],
    });
    expect(receivableFindManyMock).toHaveBeenCalledWith(expect.objectContaining({
      where: { storeId: "store-main", debtDate: { lte: new Date("2026-11-29T00:00:00Z") } },
    }));
  });

  it("returns the reporting catalog for a summary even on a day without sales", async () => {
    productSubcategoryFindManyMock.mockResolvedValue([
      { group: "ATK", name: "Amplop", legacyCategory: { name: "Amplop lama" } },
      { group: "PERCETAKAN", name: "print", legacyCategory: null },
    ]);

    const response = await GET(new NextRequest("http://localhost/api/finance/report?dateFrom=2026-11-25&dateTo=2026-11-25&summaryCatalog=1"));
    expect(response.status).toBe(200);
    const report = await response.json();
    expect(report.subcategories).toEqual([]);
    expect(report.summaryCatalog.categories).toEqual(["ATK", "Percetakan"]);
    expect(report.summaryCatalog.subcategories).toEqual([
      { categoryName: "ATK", subcategoryName: "Amplop", legacyName: "Amplop lama" },
      ...["Cetak", "Plat", "Print", "Spanduk", "Stempel"].map(subcategoryName => ({ categoryName: "Percetakan", subcategoryName })),
    ]);
  });

  it("includes only the current store's manual income in the selected WIB period", async () => {
    manualIncomeFindManyMock.mockResolvedValue([{ id: "m1", occurredAt: new Date("2026-05-03T04:00:00Z"), category: "ATK", amount: 100, payments: [{ method: "CASH", amount: 100 }] }]);
    const response = await GET(new NextRequest("http://localhost/api/finance/report?dateFrom=2026-05-03&dateTo=2026-05-03"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(manualIncomeFindManyMock).toHaveBeenCalledWith(expect.objectContaining({ where: {
      storeId: "store-main", deletedAt: null, occurredAt: { gte: new Date("2026-05-02T17:00:00.000Z"), lt: new Date("2026-05-03T17:00:00.000Z") },
    } }));
    expect(body.summary).toMatchObject({ revenue: 100, collected: 100, grossProfit: 0 });
    expect(body.subcategories).toEqual([expect.objectContaining({ categoryName: "ATK", subcategoryName: "Pemasukan manual", revenue: 100 })]);
  });

  it("queries initial collections independently of invoice date", async () => {
    transactionFindManyMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{
      id: "backdated", status: "COMPLETED", createdAt: new Date("2026-05-20T03:00:00Z"), total: 100, amountPaid: 150, change: 50, paymentMethod: "CASH",
      payments: [{ method: "CASH", amount: 150, createdAt: new Date("2026-05-20T03:00:00Z") }],
      debtPaymentLogs: [],
    }]);
    const response = await GET(new NextRequest("http://localhost/api/finance/report?dateFrom=2026-05-20&dateTo=2026-05-20"));
    expect(response.status).toBe(200);
    expect(transactionFindManyMock).toHaveBeenCalledTimes(3);
    const query = transactionFindManyMock.mock.calls[1][0];
    expect(query.where).not.toHaveProperty("invoiceDate");
    expect(query.where.OR[0].payments.some.createdAt).toEqual({ gte: new Date("2026-05-19T17:00:00Z"), lt: new Date("2026-05-20T17:00:00Z") });
    expect((await response.json()).summary).toMatchObject({ collected: 100, revenue: 0 });
  });

  it("queries confirmed sales by invoiceDate and shifts within the requested Jakarta date range", async () => {
    const request = new NextRequest(
      "http://localhost/api/finance/report?dateFrom=2026-05-01&dateTo=2026-05-31",
    );

    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(transactionFindManyMock.mock.calls[0][0].select.items.select.product.select.catalogSubcategory).toEqual({ select: { group: true, name: true } });

    expect(transactionFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          storeId: "store-main",
          status: { in: ["COMPLETED", "DP"] },
          invoiceDate: {
            gte: new Date("2026-04-30T17:00:00.000Z"),
            lt: new Date("2026-05-31T17:00:00.000Z"),
          },
        }),
      }),
    );
    expect(cashierShiftFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          storeId: "store-main",
          openedAt: {
            gte: new Date("2026-04-30T17:00:00.000Z"),
            lt: new Date("2026-05-31T17:00:00.000Z"),
          },
        }),
      }),
    );
  });

  it("reports Tempo revenue separately from dated cash settlements", async () => {
    transactionFindManyMock.mockResolvedValue([
      {
        id: "tempo-1",
        invoiceNumber: "INV-TEMPO-1",
        invoiceDate: new Date("2026-05-02T03:00:00.000Z"),
        createdAt: new Date("2026-05-02T03:00:00.000Z"),
        status: "COMPLETED",
        paymentMethod: "TEMPO",
        total: "100000",
        amountPaid: "25000",
        discount: "0",
        salesName: null,
        salesperson: null,
        items: [],
        payments: [],
        debtPaymentLogs: [{ id: "debt-log-1" }],
      },
    ]);
    debtPaymentLogFindManyMock.mockResolvedValue([
      {
        transactionId: "tempo-1",
        paymentMethod: "CASH",
        amount: "25000",
        createdAt: new Date("2026-05-03T04:00:00.000Z"),
      },
    ]);

    const response = await GET(
      new NextRequest(
        "http://localhost/api/finance/report?dateFrom=2026-05-01&dateTo=2026-05-31",
      ),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.summary.revenue).toBe(100000);
    expect(body.summary.collected).toBe(25000);
    expect(body.summary.outstandingTempo).toBe(75000);
    expect(body.paymentMethods).toEqual([
      expect.objectContaining({ method: "CASH", collected: 25000 }),
    ]);
    expect(JSON.stringify(body.paymentMethods)).not.toContain("TEMPO");
    expect(debtPaymentLogFindManyMock).toHaveBeenCalledWith({
      where: {
        storeId: "store-main",
        createdAt: {
          gte: new Date("2026-04-30T17:00:00.000Z"),
          lt: new Date("2026-05-31T17:00:00.000Z"),
        },
        transaction: { status: { in: ["COMPLETED", "DP"] } },
      },
      select: {
        transactionId: true,
        paymentMethod: true,
        amount: true,
        createdAt: true,
        transaction: {
          select: {
            invoiceDate: true,
            salesName: true,
            salesperson: { select: { name: true } },
          },
        },
      },
    });
    expect(transactionFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          payments: expect.any(Object),
          debtPaymentLogs: expect.any(Object),
        }),
      }),
    );
  });

  it("aggregates store expenses and exposes expense and estimated-net-profit KPIs", async () => {
    expenseFindManyMock.mockImplementation(async ({ where }) => where.manualTransferAllocations ? [] : [
      { category: "SUPPLIES", amount: { toString: () => "25000.00" }, changeAmount: 5000, hasMissingCostSnapshot: true },
      { category: "OTHER", amount: 10000, changeAmount: 0, hasMissingCostSnapshot: false },
    ]);

    const response = await GET(
      new NextRequest(
        "http://localhost/api/finance/report?dateFrom=2026-05-01&dateTo=2026-05-31",
      ),
    );
    const body = await response.json();

    expect(expenseFindManyMock).toHaveBeenCalledWith({
      where: expect.objectContaining({
        storeId: "store-main",
        deletedAt: null,
        occurredAt: {
          gte: new Date("2026-04-30T17:00:00.000Z"),
          lt: new Date("2026-05-31T17:00:00.000Z"),
        },
        OR: expect.arrayContaining([expect.objectContaining({ backdatedPurchaseDueId: null })]),
      }),
      select: expect.objectContaining({
        amount: true,
        changeAmount: true,
        hasMissingCostSnapshot: true,
      }),
    });
    expect(body.summary.expenseTotal).toBe(30000);
    expect(body.summary.expenseEntryCount).toBe(2);
    expect(body.summary.incompleteExpenseCount).toBe(1);
    expect(body.summary.estimatedNetProfit).toBe(-30000);
  });

  it("menghitung pelunasan otomatis dan transfer beberapa hutang tepat satu kali", async () => {
    const payment = (id: string, amount: number) => ({ id, amount, paidAt: new Date("2026-11-05T00:00:00Z"), origin: "MANUAL" });
    const debt = (id: string, amount: number, reportCategory: string, payments: unknown[], dueDate: Date | null = null) => ({ id, storeId: "store-main", supplierName: id, amount, debtDate: new Date("2026-11-01T00:00:00Z"), dueDate, reportCategory, note: null, payments });
    payableFindManyMock.mockResolvedValue([
      debt("a", 100, "ATK", [payment("p-a", 100)]), debt("b", 200, "SPANDUK", [payment("p-b", 200)]),
      debt("c", 600, "ATK", [], new Date("2026-11-05T00:00:00Z")),
    ]);
    expenseFindManyMock.mockResolvedValue([{ id: "transfer", storeId: "store-main", amount: 350, changeAmount: 0,
      occurredAt: new Date("2026-11-05T03:00:00Z"), reportCategory: "CETAK_PLAT", manualTransferAllocations: [
        { paymentId: "p-a", payableId: "a", amount: 100 }, { paymentId: "p-b", payableId: "b", amount: 200 },
      ] }]);
    const response = await GET(new NextRequest("http://localhost/api/finance/report?dateFrom=2026-11-05&dateTo=2026-11-05"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.summary.expenseTotal).toBe(950);
    expect(body.summary.expenseEntryCount).toBe(2);
  });

  it("menambahkan pembayaran piutang manual ke penerimaan tanpa menambah penjualan", async () => {
    receivableFindManyMock.mockResolvedValue([{ id: "r1", amount: 100, reportCategory: "ATK", note: null, customer: { name: "Pelanggan" },
      payments: [{ id: "p1", amount: 100, method: "TRANSFER", paidAt: new Date("2026-11-05T00:00:00Z"), createdAt: new Date("2026-11-06T04:00:00Z") }] }]);
    const response = await GET(new NextRequest("http://localhost/api/finance/report?dateFrom=2026-11-05&dateTo=2026-11-05"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.summary).toMatchObject({ collected: 100, revenue: 0, transactionCount: 0 });
    expect(body.paymentMethods).toEqual(expect.arrayContaining([expect.objectContaining({ method: "TRANSFER", collected: 100, revenue: 0 })]));
  });

  it("rejects invalid date ranges before querying the database", async () => {
    const invalidDate = new NextRequest(
      "http://localhost/api/finance/report?dateFrom=not-a-date&dateTo=2026-05-31",
    );
    const reversedRange = new NextRequest(
      "http://localhost/api/finance/report?dateFrom=2026-06-01&dateTo=2026-05-31",
    );

    const invalidResponse = await GET(invalidDate);
    const reversedResponse = await GET(reversedRange);

    expect(invalidResponse.status).toBe(422);
    expect(reversedResponse.status).toBe(422);
    expect(transactionFindManyMock).not.toHaveBeenCalled();
    expect(cashierShiftFindManyMock).not.toHaveBeenCalled();

    const body = await invalidResponse.json();
    expect(body.code).toBe("ValidationError");
  });

  it("rejects date ranges exceeding the 366-day cap", async () => {
    const request = new NextRequest(
      "http://localhost/api/finance/report?dateFrom=2024-01-01&dateTo=2026-05-31",
    );
    const response = await GET(request);
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.code).toBe("ValidationError");
    expect(body.message).toContain("366");
    expect(transactionFindManyMock).not.toHaveBeenCalled();
  });

  it("queries inventoryLog by store, date range, and loss reasons including null", async () => {
    const request = new NextRequest(
      "http://localhost/api/finance/report?dateFrom=2026-05-01&dateTo=2026-05-31",
    );

    inventoryLogFindManyMock.mockResolvedValue([
      { type: "OUT", reason: "WASTE", quantity: 2, unitCost: "5000" },
    ]);

    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(inventoryLogFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          product: { storeId: "store-main" },
          createdAt: {
            gte: new Date("2026-04-30T17:00:00.000Z"),
            lt: new Date("2026-05-31T17:00:00.000Z"),
          },
          OR: [
            { reason: { in: ["WASTE", "USAGE", "OPNAME", "MANUAL_ADJUSTMENT"] } },
            { reason: null },
          ],
        }),
      }),
    );
    expect(body.summary.lossStokNet).toBe(10000);
    expect(body.lossStok).toEqual([
      { reason: "WASTE", netValue: 10000, netQuantity: 2, entryCount: 1 },
    ]);
  });

  it("defaults to the current Jakarta month when dates are omitted", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-20T03:30:00.000Z"));

    const request = new NextRequest("http://localhost/api/finance/report");

    const response = await GET(request);
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.dateFrom).toBe("2026-05-01");
    expect(json.dateTo).toBe("2026-05-20");
    expect(transactionFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          invoiceDate: {
            gte: new Date("2026-04-30T17:00:00.000Z"),
            lt: new Date("2026-05-20T17:00:00.000Z"),
          },
        }),
      }),
    );
  });

  it("includes Piutang as of dateTo for an Owner Sales preview with both read permissions", async () => {
    const permissions = { catalog: "test" };
    requirePermissionMock.mockResolvedValueOnce({
      id: "owner-1",
      role: "OWNER",
      storeId: "store-main",
    });
    globalRolePermissionsMock.mockResolvedValueOnce(permissions);
    canRolePerformActionMock.mockImplementation(
      (_role, resource, action) =>
        action === "read" && ["transaction", "customer.receivable"].includes(resource),
    );
    receivableFindManyMock.mockImplementation(async ({ where }) => where.debtDate ? [{
      debtDate: new Date("2026-04-30T00:00:00Z"), amount: 425000, amountPaid: 0, payments: [],
    }] : []);

    const response = await GET(
      new NextRequest(
        "http://localhost/api/finance/report?dateFrom=2026-05-01&dateTo=2026-05-31&view=sales",
      ),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(canRolePerformActionMock).toHaveBeenCalledWith(
      "SALES",
      "transaction",
      "read",
      permissions,
    );
    expect(canRolePerformActionMock).toHaveBeenCalledWith(
      "SALES",
      "customer.receivable",
      "read",
      permissions,
    );
    expect(canRolePerformActionMock).not.toHaveBeenCalledWith(
      "SALES",
      "customer",
      "read",
      permissions,
    );
    expect(receivableFindManyMock).toHaveBeenCalledWith(expect.objectContaining({
      where: { storeId: "store-main", debtDate: { lte: new Date("2026-05-31T00:00:00Z") } },
    }));
    expect(body.summary.receivableBalance).toBe(425000);
  });

  it.each(["transaction", "customer.receivable"])(
    "omits Piutang from the full report when the effective role lacks %s:read",
    async (deniedResource) => {
      const permissions = { catalog: "test" };
      requirePermissionMock.mockResolvedValueOnce({
        id: "owner-1",
        role: "OWNER",
        storeId: "store-main",
      });
      globalRolePermissionsMock.mockResolvedValueOnce(permissions);
      canRolePerformActionMock.mockImplementation(
        (role, resource, action) =>
          role === "OWNER" && action === "read" && resource !== deniedResource,
      );

      const response = await GET(
        new NextRequest(
          "http://localhost/api/finance/report?dateFrom=2026-05-01&dateTo=2026-05-31",
        ),
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(canRolePerformActionMock).toHaveBeenCalledWith(
        "OWNER",
        "transaction",
        "read",
        permissions,
      );
      expect(canRolePerformActionMock).toHaveBeenCalledWith(
        "OWNER",
        deniedResource,
        "read",
        permissions,
      );
      expect(receivableFindManyMock.mock.calls.some(([query]) => query.where.debtDate)).toBe(false);
      expect(body.summary).not.toHaveProperty("receivableBalance");
      expect(body.details).not.toHaveProperty("receivables");
    },
  );

  it.each(["transaction", "customer.receivable"])(
    "omits Piutang when the effective role lacks %s:read",
    async (deniedResource) => {
      const permissions = { catalog: "test" };
      requirePermissionMock.mockResolvedValueOnce({
        id: "owner-1",
        role: "OWNER",
        storeId: "store-main",
      });
      globalRolePermissionsMock.mockResolvedValueOnce(permissions);
      canRolePerformActionMock.mockImplementation(
        (role, resource, action) =>
          role === "SALES" && action === "read" && resource !== deniedResource,
      );

      const response = await GET(
        new NextRequest(
          "http://localhost/api/finance/report?dateFrom=2026-05-01&dateTo=2026-05-31&view=sales",
        ),
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(canRolePerformActionMock).toHaveBeenCalledWith(
        "SALES",
        "transaction",
        "read",
        permissions,
      );
      expect(canRolePerformActionMock).toHaveBeenCalledWith(
        "SALES",
        deniedResource,
        "read",
        permissions,
      );
      expect(receivableFindManyMock.mock.calls.some(([query]) => query.where.debtDate)).toBe(false);
      expect(body.summary).not.toHaveProperty("receivableBalance");
      expect(body.details).not.toHaveProperty("receivables");
    },
  );

  it("rejects view=sales for non-Owners", async () => {
    requirePermissionMock.mockResolvedValueOnce({
      id: "sales-1",
      role: "SALES",
      storeId: "store-main",
    });

    const response = await GET(
      new NextRequest(
        "http://localhost/api/finance/report?dateFrom=2026-05-01&dateTo=2026-05-31&view=sales",
      ),
    );

    expect(response.status).toBe(403);
    expect(transactionFindManyMock).not.toHaveBeenCalled();
    expect(receivableFindManyMock).not.toHaveBeenCalled();
  });
});
