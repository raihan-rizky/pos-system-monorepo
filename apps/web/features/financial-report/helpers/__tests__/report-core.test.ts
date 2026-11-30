import { describe, expect, it } from "vitest";
import {
  buildFinancialReport,
  buildFinancialReportRange,
  bucketKeyForDate,
  pickGranularity,
} from "../report-core";

describe("buildFinancialReportRange", () => {
  it("builds Jakarta calendar day ranges for supported presets", () => {
    const now = new Date("2026-05-20T10:30:00.000Z");

    expect(buildFinancialReportRange("today", now)).toEqual({
      dateFrom: "2026-05-20",
      dateTo: "2026-05-20",
    });
    expect(buildFinancialReportRange("7d", now)).toEqual({
      dateFrom: "2026-05-14",
      dateTo: "2026-05-20",
    });
    expect(buildFinancialReportRange("month", now)).toEqual({
      dateFrom: "2026-05-01",
      dateTo: "2026-05-20",
    });
    expect(buildFinancialReportRange("30d", now)).toEqual({
      dateFrom: "2026-04-21",
      dateTo: "2026-05-20",
    });
  });
});

describe("buildFinancialReport", () => {
  it("uses only ATK lines for profit and HPP warnings without changing sales or collections", () => {
    const now = new Date("2026-11-30T03:00:00Z");
    const invoice = { invoiceNumber: null, createdAt: now, status: "COMPLETED", paymentMethod: "CASH", discount: 0 };
    const report = buildFinancialReport({
      dateFrom: "2026-11-30", dateTo: "2026-11-30", shifts: [], profitScope: "ATK",
      transactions: [
        { ...invoice, id: "atk", transactionCategory: "ATK", total: 150, amountPaid: 150, items: [
          { productName: "Buku", quantity: 2, subtotal: 100, unitCost: 20 },
          { productName: "Pulpen", quantity: 1, subtotal: 50, unitCost: null },
        ] },
        { ...invoice, id: "printing", transactionCategory: "PERCETAKAN", total: 300, amountPaid: 300, items: [
          { productName: "Spanduk", quantity: 1, subtotal: 200, unitCost: 50 },
          { productName: "Stempel", quantity: 1, subtotal: 100, unitCost: null },
        ] },
      ],
      inventoryLogs: [{ type: "OUT", reason: "WASTE", quantity: 1, unitCost: 25, createdAt: now }],
    });
    expect(report.summary).toMatchObject({
      revenue: 450, collected: 450, grossProfit: 60, grossMargin: 0.6,
      missingCostLineCount: 1, lossStokNet: 25, estimatedNetProfit: null,
    });
    expect(report.details.profit).toMatchObject({ salesWithCost: 100, recordedCost: 40, salesWithoutCost: 50 });
    expect(report.trend.points[0]).toMatchObject({ omzet: 450, cost: 40, labaKotor: 60 });
  });

  it("recognizes legacy ATK products alongside custom printing lines without service IDs", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-11-30", dateTo: "2026-11-30", shifts: [], profitScope: "ATK",
      transactions: [{
        id: "mixed", invoiceNumber: "INV-MIX", createdAt: new Date("2026-11-30T03:00:00Z"),
        status: "COMPLETED", paymentMethod: "CASH", transactionCategory: "PERCETAKAN",
        total: 300, amountPaid: 300, discount: 0,
        items: [
          { productId: "kertas", productName: "Kertas", quantity: 1, subtotal: 100, unitCost: 40, product: { category: { name: "Kertas" } } },
          { productId: null, printingServiceId: null, productName: "Cetak custom", quantity: 1, subtotal: 200, unitCost: null },
        ],
      }],
    });
    expect(report.summary).toMatchObject({ revenue: 300, grossProfit: 60, missingCostLineCount: 0 });
    expect(report.categories).toEqual(expect.arrayContaining([
      expect.objectContaining({ categoryName: "ATK", revenue: 100, grossProfit: 60 }),
      expect.objectContaining({ categoryName: "Percetakan", revenue: 200, grossProfit: 0 }),
    ]));
  });

  it("counts transacting and repeat customers per invoice independently of HPP", () => {
    const date = new Date("2026-11-30T18:00:00.000Z");
    const invoices = [
      { id: "tx-1", customerId: "customer-1", salespersonId: "sales-1", salesName: "Budi", total: 100 },
      { id: "tx-2", customerId: "customer-1", salespersonId: "sales-1", salesName: "Budi", total: 100 },
      { id: "tx-3", customerId: "customer-2", salespersonId: "sales-2", salesName: "Citra", total: 150 },
      { id: "tx-4", customerId: null, salespersonId: null, salesName: "  Ari  ", total: 100 },
      { id: "tx-5", customerId: null, salespersonId: null, salesName: null, total: 50 },
      { id: "tx-void", customerId: "customer-2", salespersonId: "sales-2", salesName: "Citra", total: 999, status: "VOIDED" },
    ].map(invoice => ({
      ...invoice,
      invoiceNumber: invoice.id,
      invoiceDate: date,
      createdAt: date,
      status: invoice.status ?? "COMPLETED",
      paymentMethod: "CASH",
      amountPaid: invoice.total,
      discount: 0,
      items: [{ productName: "Barang", quantity: 1, subtotal: invoice.total, unitCost: 0 }],
    }));

    const report = buildFinancialReport({
      dateFrom: "2026-12-01",
      dateTo: "2026-12-01",
      transactions: invoices,
      shifts: [],
    });
    const changedHpp = buildFinancialReport({
      dateFrom: "2026-12-01",
      dateTo: "2026-12-01",
      transactions: invoices.map(invoice => ({
        ...invoice,
        items: invoice.items.map(item => ({ ...item, unitCost: 750 })),
      })),
      shifts: [],
    });

    expect(report.summary).toMatchObject({
      transactionCount: 5,
      transactingCustomerCount: 2,
      repeatCustomerCount: 1,
      repeatCustomerRate: 0.5,
      customerCoverageRate: 0.6,
      salesAssignedRate: 0.8,
      topSalespersonContribution: 0.4,
    });
    expect(report.salespersons[0]).toMatchObject({ name: "Budi", transactionCount: 2, revenue: 200 });
    expect(report.trend.points[0]).toMatchObject({ omzet: 500, customerCount: 2 });
    expect(changedHpp.summary).toMatchObject({
      transactingCustomerCount: report.summary.transactingCustomerCount,
      repeatCustomerCount: report.summary.repeatCustomerCount,
      repeatCustomerRate: report.summary.repeatCustomerRate,
      customerCoverageRate: report.summary.customerCoverageRate,
      salesAssignedRate: report.summary.salesAssignedRate,
      topSalespersonContribution: report.summary.topSalespersonContribution,
    });
  });

  it("includes customer and salesperson identity on invoice evidence without dropping sales allocations", () => {
    const evidenceRows: unknown[] = [];
    buildFinancialReport({
      dateFrom: "2026-12-01",
      dateTo: "2026-12-01",
      profitScope: "ATK",
      transactions: [{
        id: "tx-evidence",
        customerId: "customer-1",
        salespersonId: "sales-1",
        salesName: "  Budi  ",
        transactionCategory: "ATK",
        invoiceNumber: "INV-EVIDENCE",
        invoiceDate: new Date("2026-11-30T18:00:00.000Z"),
        createdAt: new Date("2026-11-30T18:00:00.000Z"),
        status: "COMPLETED",
        paymentMethod: "CASH",
        total: 100,
        amountPaid: 100,
        discount: 0,
        items: [{ productName: "Buku", quantity: 1, subtotal: 100, unitCost: 25 }],
      }],
      shifts: [],
      onEvidence: (kind, row) => { if (kind === "invoice") evidenceRows.push(row); },
    });

    expect(evidenceRows[0]).toMatchObject({
      customerId: "customer-1",
      salespersonId: "sales-1",
      salespersonName: "Budi",
      receiptType: "ATK",
    });
    expect(evidenceRows[0]).toHaveProperty("salesAllocations");
  });

  describe.each([
    { label: "transfer", initialTransfer: 150000, initialCash: 0 },
    { label: "split cash and transfer", initialTransfer: 140000, initialCash: 10000 },
  ])("historical $label receipt with a later cash settlement", ({ initialTransfer, initialCash }) => {
    it.each([
      ["2026-10-06", "2026-10-07", 110000, 100000, 10000],
      ["2026-10-06", "2026-10-06", 100000, 100000, 0],
      ["2026-10-07", "2026-10-07", 10000, 0, 10000],
    ])("keeps already-returned initial change separate from settlement cash for %s through %s", (dateFrom, dateTo, collected, transfer, cash) => {
      const report = buildFinancialReport({
        dateFrom, dateTo, shifts: [], transactions: [],
        collectionTransactions: [{
          id: "tx-later-cash", createdAt: new Date("2026-10-06T03:00:00Z"), status: "COMPLETED",
          paymentMethod: "TRANSFER", total: 110000, amountPaid: 110000, change: 0,
          // Rp50.000 was already returned on the original Rp100.000 receipt.
          payments: [
            { method: "TRANSFER", amount: initialTransfer, createdAt: new Date("2026-10-06T03:00:00Z") },
            { method: "CASH", amount: initialCash, createdAt: new Date("2026-10-06T03:00:00Z") },
          ],
          debtPaymentLogs: [{ id: "later-cash", amount: 10000, paymentMethod: "CASH", createdAt: new Date("2026-10-07T03:00:00Z") }],
        }],
        debtPayments: [{ transactionId: "tx-later-cash", amount: 10000, paymentMethod: "CASH", createdAt: new Date("2026-10-07T03:00:00Z") }],
      });
      expect(report.summary.collected).toBe(collected);
      expect(report.paymentMethods.find(row => row.method === "TRANSFER")?.collected ?? 0).toBe(transfer);
      expect(report.paymentMethods.find(row => row.method === "CASH")?.collected ?? 0).toBe(cash);
    });
  });

  it.each([
    ["2026-10-06", "2026-10-07", 110000, 100000, 10000],
    ["2026-10-06", "2026-10-06", 100000, 100000, 0],
    ["2026-10-07", "2026-10-07", 10000, 0, 10000],
  ])("separates initial cash and later tax debt for %s through %s", (dateFrom, dateTo, collected, cash, transfer) => {
    const report = buildFinancialReport({
      dateFrom, dateTo, shifts: [], transactions: [],
      collectionTransactions: [{
        id: "tx-tax-debt", createdAt: new Date("2026-10-06T03:00:00Z"), status: "COMPLETED",
        paymentMethod: "CASH", total: 110000, amountPaid: 110000, change: 0, salesName: "Ari",
        payments: [{ method: "CASH", amount: 150000, createdAt: new Date("2026-10-06T03:00:00Z") }],
        // The original receipt returned Rp50.000. A tax edit normalized its
        // header, then a transfer on the next day settled the new Rp10.000 debt.
        debtPaymentLogs: [{ id: "tax-settlement", amount: 10000, paymentMethod: "TRANSFER", createdAt: new Date("2026-10-07T03:00:00Z") }],
      }],
      debtPayments: [{
        transactionId: "tx-tax-debt", paymentMethod: "TRANSFER", amount: 10000,
        createdAt: new Date("2026-10-07T03:00:00Z"), transaction: { salesName: "Ari" },
      }].filter(payment => payment.createdAt.toISOString().slice(0, 10) >= dateFrom && payment.createdAt.toISOString().slice(0, 10) <= dateTo),
    });
    expect(report.summary.collected).toBe(collected);
    expect(report.paymentMethods.find(row => row.method === "CASH")?.collected ?? 0).toBe(cash);
    expect(report.paymentMethods.find(row => row.method === "TRANSFER")?.collected ?? 0).toBe(transfer);
    expect(report.salespersons).toEqual([
      { name: "Ari", transactionCount: 0, revenue: 0, collected, grossProfit: 0 },
    ]);
  });

  it("subtracts returned change before separating settled debt from initial collections", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-10-06", dateTo: "2026-10-07", shifts: [], transactions: [],
      collectionTransactions: [{
        id: "tx-tax-refund", createdAt: new Date("2026-10-06T03:00:00Z"), status: "COMPLETED",
        paymentMethod: "CASH", total: 105000, amountPaid: 110000, change: 5000,
        payments: [{ method: "CASH", amount: 150000, createdAt: new Date("2026-10-06T03:00:00Z") }],
        debtPaymentLogs: [{ id: "tax-settlement", amount: 10000, paymentMethod: "TRANSFER", createdAt: new Date("2026-10-07T03:00:00Z") }],
      }],
      debtPayments: [{ transactionId: "tx-tax-refund", paymentMethod: "TRANSFER", amount: 10000, createdAt: new Date("2026-10-07T03:00:00Z") }],
    });
    expect(report.summary.collected).toBe(105000);
    expect(report.paymentMethods).toEqual([
      { method: "CASH", transactionCount: 1, revenue: 0, collected: 95000 },
      { method: "TRANSFER", transactionCount: 1, revenue: 0, collected: 10000 },
    ]);
  });

  it("keeps legacy ID-only debt logs compatible with initial payment allocation", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-10-06", dateTo: "2026-10-06", shifts: [], transactions: [],
      collectionTransactions: [{
        id: "tx-legacy", createdAt: new Date("2026-10-06T03:00:00Z"), status: "COMPLETED",
        paymentMethod: "CASH", total: 100000, amountPaid: 150000, change: 50000,
        payments: [{ method: "CASH", amount: 150000, createdAt: new Date("2026-10-06T03:00:00Z") }],
        debtPaymentLogs: [{ id: "legacy-log" }],
      }],
    });
    expect(report.summary.collected).toBe(100000);
  });

  it.each([
    ["2026-10-06", "2026-10-07", 100000, 0, 100000],
    ["2026-10-06", "2026-10-06", 0, 0, 0],
    ["2026-10-07", "2026-10-07", 100000, 0, 100000],
  ])("reduces initial receipts before settlements when tax refunds exceed initial cash for %s through %s", (dateFrom, dateTo, collected, cash, transfer) => {
    const report = buildFinancialReport({
      dateFrom, dateTo, shifts: [], transactions: [],
      collectionTransactions: [{
        id: "tx-large-refund", createdAt: new Date("2026-10-06T03:00:00Z"), status: "COMPLETED",
        paymentMethod: "CASH", total: 100000, amountPaid: 200000, change: 100000,
        payments: [{ method: "CASH", amount: 50000, createdAt: new Date("2026-10-06T03:00:00Z") }],
        debtPaymentLogs: [{ id: "large-settlement", amount: 150000, paymentMethod: "TRANSFER", createdAt: new Date("2026-10-07T03:00:00Z") }],
      }],
      debtPayments: [{ transactionId: "tx-large-refund", paymentMethod: "TRANSFER", amount: 150000, createdAt: new Date("2026-10-07T03:00:00Z") }],
    });
    expect(report.summary.collected).toBe(collected);
    expect(report.paymentMethods.find(row => row.method === "CASH")?.collected ?? 0).toBe(cash);
    expect(report.paymentMethods.find(row => row.method === "TRANSFER")?.collected ?? 0).toBe(transfer);
  });

  it("subtracts change from cash before allocating split initial collections", () => {
    const report = buildFinancialReport({ dateFrom: "2026-10-06", dateTo: "2026-10-06", shifts: [], transactions: [{
      id: "tx-change", invoiceNumber: "INV-1", createdAt: new Date("2026-10-06T03:00:00Z"), status: "COMPLETED",
      paymentMethod: "CASH", total: 100000, amountPaid: 150000, change: 50000, discount: 0, items: [],
      payments: [{ method: "CASH", amount: 75000, createdAt: new Date("2026-10-06T03:00:00Z") }, { method: "TRANSFER", amount: 75000, createdAt: new Date("2026-10-06T03:00:00Z") }],
    }] });
    expect(report.summary.collected).toBe(100000);
    expect(report.paymentMethods).toEqual(expect.arrayContaining([
      expect.objectContaining({ method: "CASH", collected: 25000 }), expect.objectContaining({ method: "TRANSFER", collected: 75000 }),
    ]));
  });
  it("counts independent collections from backdated invoices without adding their revenue", () => {
    const report = buildFinancialReport({ dateFrom: "2026-10-06", dateTo: "2026-10-06", shifts: [], transactions: [], collectionTransactions: [{
      id: "tx-backdate", createdAt: new Date("2026-10-06T03:00:00Z"), status: "COMPLETED", paymentMethod: "CASH", total: 100000, amountPaid: 150000, change: 50000,
      payments: [{ method: "CASH", amount: 150000, createdAt: new Date("2026-10-06T03:00:00Z") }],
    }] });
    expect(report.summary).toMatchObject({ revenue: 0, collected: 100000, transactionCount: 0 });
  });
  it("counts completed Tempo sales as revenue but only counts collected amounts as cash received", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-10-05",
      dateTo: "2026-10-05",
      transactions: [
        {
          id: "tx-tempo-unpaid",
          invoiceNumber: "INV-T-1",
          createdAt: new Date("2026-10-05T03:00:00.000Z"),
          status: "COMPLETED",
          paymentMethod: "TEMPO",
          total: 100000,
          amountPaid: 0,
          discount: 0,
          payments: [],
          debtPaymentLogs: [],
          items: [],
        },
        {
          id: "tx-tempo-partial",
          invoiceNumber: "INV-T-2",
          createdAt: new Date("2026-10-05T04:00:00.000Z"),
          status: "COMPLETED",
          paymentMethod: "TEMPO",
          total: 100000,
          amountPaid: 25000,
          discount: 0,
          payments: [],
          debtPaymentLogs: [{ id: "tempo-settlement-1" }],
          items: [],
        },
      ],
      shifts: [],
      debtPayments: [
        {
          transactionId: "tx-tempo-partial",
          paymentMethod: "CASH",
          amount: 25000,
          createdAt: new Date("2026-10-05T05:00:00.000Z"),
        },
      ],
    });

    expect(report.summary).toMatchObject({
      revenue: 200000,
      collected: 25000,
      outstandingDp: 0,
      outstandingTempo: 175000,
    });
    expect(report.paymentMethods).toEqual([
      { method: "CASH", transactionCount: 1, revenue: 0, collected: 25000 },
    ]);
  });

  it("subtracts manual and shopping-request expenses from estimated net profit", () => {
    const input = {
      dateFrom: "2026-07-01",
      dateTo: "2026-07-31",
      transactions: [
        {
          id: "tx-1",
          invoiceNumber: "INV-1",
          createdAt: new Date("2026-07-10T02:00:00.000Z"),
          status: "COMPLETED",
          paymentMethod: "CASH",
          total: 100000,
          amountPaid: 100000,
          discount: 0,
          salesName: null,
          salesperson: null,
          items: [
            {
              productId: "product-1",
              productName: "Produk",
              quantity: 1,
              subtotal: 100000,
              unitCost: 40000,
              product: null,
            },
          ],
        },
      ],
      shifts: [],
      inventoryLogs: [],
      expenses: [
        { amount: "25000.00", changeAmount: "5000.00", hasMissingCostSnapshot: false },
        { amount: "10000.00", changeAmount: "0.00", hasMissingCostSnapshot: true },
      ],
    };

    const report = buildFinancialReport(input);
    const summary = report.summary as typeof report.summary & {
      expenseTotal: number;
      expenseEntryCount: number;
      incompleteExpenseCount: number;
      estimatedNetProfit: number;
    };

    expect(summary.expenseTotal).toBe(30000);
    expect(summary.expenseEntryCount).toBe(2);
    expect(summary.incompleteExpenseCount).toBe(1);
    expect(summary.estimatedNetProfit).toBe(30000);
  });

  it("summarizes revenue, gross profit, collections, outstanding DP, and shifts", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      transactions: [
        {
          id: "tx-cash",
          invoiceNumber: "INV-1",
          createdAt: new Date("2026-05-20T02:00:00.000Z"),
          status: "COMPLETED",
          paymentMethod: "CASH",
          total: 100000,
          amountPaid: 100000,
          discount: 5000,
          salesName: "Ari",
          salesperson: null,
          items: [
            {
              productId: "prod-a",
              productName: "Banner",
              quantity: 2,
              subtotal: 100000,
              unitCost: 30000,
              product: { category: { name: "Printing" } },
            },
          ],
        },
        {
          id: "tx-dp",
          invoiceNumber: "INV-2",
          createdAt: new Date("2026-05-20T03:00:00.000Z"),
          status: "DP",
          paymentMethod: "QRIS",
          total: 200000,
          amountPaid: 50000,
          discount: 0,
          salesName: null,
          salesperson: { name: "Budi" },
          items: [
            {
              productId: "prod-b",
              productName: "Sticker",
              quantity: 1,
              subtotal: 200000,
              unitCost: 120000,
              product: { category: { name: "Sticker" } },
            },
          ],
        },
        {
          id: "tx-pending",
          invoiceNumber: "INV-3",
          createdAt: new Date("2026-05-20T04:00:00.000Z"),
          status: "PENDING_APPROVAL",
          paymentMethod: "TRANSFER",
          total: 75000,
          amountPaid: 0,
          discount: 0,
          salesName: null,
          salesperson: null,
          items: [],
        },
        {
          id: "tx-void",
          invoiceNumber: "INV-4",
          createdAt: new Date("2026-05-20T05:00:00.000Z"),
          status: "VOIDED",
          paymentMethod: "CASH",
          total: 90000,
          amountPaid: 90000,
          discount: 0,
          salesName: null,
          salesperson: null,
          items: [],
        },
      ],
      shifts: [
        {
          id: "shift-1",
          cashier: { name: "Siti" },
          openedAt: new Date("2026-05-20T01:00:00.000Z"),
          closedAt: new Date("2026-05-20T09:00:00.000Z"),
          openingBalance: 100000,
          expectedBalance: 200000,
          closingBalance: 198000,
          discrepancy: -2000,
          status: "CLOSED",
        },
      ],
    });

    expect(report.summary).toMatchObject({
      transactionCount: 2,
      revenue: 300000,
      collected: 150000,
      grossProfit: 120000,
      grossMargin: 0.4,
      discount: 5000,
      outstandingDp: 150000,
      shiftDiscrepancy: -2000,
    });
    expect(report.paymentMethods).toEqual([
      { method: "CASH", transactionCount: 1, revenue: 100000, collected: 100000 },
      { method: "QRIS", transactionCount: 1, revenue: 200000, collected: 50000 },
    ]);
    expect(report.topProducts[0]).toMatchObject({
      productId: "prod-b",
      productName: "Sticker",
      quantity: 1,
      revenue: 200000,
      grossProfit: 80000,
    });
    expect(report.categories).toEqual([
      { categoryName: "ATK", transactionCount: 2, quantity: 3, revenue: 300000, grossProfit: 120000 },
    ]);
    expect(report.salespersons).toEqual([
      { name: "Budi", transactionCount: 1, revenue: 200000, collected: 50000, grossProfit: 80000 },
      { name: "Ari", transactionCount: 1, revenue: 100000, collected: 100000, grossProfit: 40000 },
    ]);
    expect(report.shifts).toEqual([
      {
        id: "shift-1",
        cashierName: "Siti",
        openedAt: "2026-05-20T01:00:00.000Z",
        closedAt: "2026-05-20T09:00:00.000Z",
        openingBalance: 100000,
        expectedBalance: 200000,
        closingBalance: 198000,
        discrepancy: -2000,
        status: "CLOSED",
      },
    ]);
  });

  it("returns zero loss stok when inventoryLogs is empty", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      transactions: [],
      shifts: [],
      inventoryLogs: [],
    });

    expect(report.summary.lossStokNet).toBe(0);
    expect(report.summary.lossStokUnclassifiedCount).toBe(0);
    expect(report.lossStok).toEqual([]);
  });

  it("tidak menghitung jurnal pemulihan transaksi sebagai pemakaian stok kedua", () => {
    const base = { dateFrom: "2026-05-01", dateTo: "2026-05-31", transactions: [], shifts: [] };
    const usage = { type: "OUT", reason: "USAGE", quantity: 2, unitCost: 2500 } as const;
    const before = buildFinancialReport({ ...base, inventoryLogs: [usage] });
    const after = buildFinancialReport({ ...base, inventoryLogs: [usage, { type: "OUT", reason: "TRANSACTION_RESTORE", quantity: 2, unitCost: 2500 }] });
    expect(after.summary.lossStokNet).toBe(before.summary.lossStokNet);
    expect(after.lossStok).toEqual(before.lossStok);
  });

  it("buckets loss stok by reason and values each at unitCost × quantity", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      transactions: [],
      shifts: [],
      inventoryLogs: [
        { type: "OUT", reason: "WASTE", quantity: 2, unitCost: 5000 },
        { type: "OUT", reason: "USAGE", quantity: 1, unitCost: 8000 },
        { type: "ADJUSTMENT", reason: "OPNAME", quantity: -3, unitCost: 4000 },
        { type: "ADJUSTMENT", reason: "MANUAL_ADJUSTMENT", quantity: -1, unitCost: 2000 },
      ],
    });

    expect(report.summary.lossStokNet).toBe(10000 + 8000 + (-12000) + (-2000));
    expect(report.lossStok).toEqual(
      expect.arrayContaining([
        { reason: "WASTE", netValue: 10000, netQuantity: 2, entryCount: 1 },
        { reason: "USAGE", netValue: 8000, netQuantity: 1, entryCount: 1 },
        { reason: "OPNAME", netValue: -12000, netQuantity: -3, entryCount: 1 },
        {
          reason: "MANUAL_ADJUSTMENT",
          netValue: -2000,
          netQuantity: -1,
          entryCount: 1,
        },
      ]),
    );
    expect(report.lossStok).toHaveLength(4);
  });

  it("nets a batch-undo IN log against the original OUT log of the same reason", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      transactions: [],
      shifts: [],
      inventoryLogs: [
        { type: "OUT", reason: "WASTE", quantity: 5, unitCost: 3000 },
        { type: "IN", reason: "WASTE", quantity: 5, unitCost: 3000 },
      ],
    });

    expect(report.summary.lossStokNet).toBe(0);
    expect(report.lossStok).toEqual([
      { reason: "WASTE", netValue: 0, netQuantity: 0, entryCount: 2 },
    ]);
  });

  it("buckets null-reason rows as UNCLASSIFIED with 0 Rp when unitCost is null", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      transactions: [],
      shifts: [],
      inventoryLogs: [
        { type: "OUT", reason: null, quantity: 4, unitCost: null },
        { type: "ADJUSTMENT", reason: null, quantity: -2, unitCost: null },
      ],
    });

    expect(report.summary.lossStokNet).toBe(0);
    expect(report.summary.lossStokUnclassifiedCount).toBe(2);
    expect(report.lossStok).toEqual([
      { reason: "UNCLASSIFIED", netValue: 0, netQuantity: 2, entryCount: 2 },
    ]);
  });

  it("subtracts lossStokNet from grossProfit and recomputes margin", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      transactions: [
        {
          id: "tx-1",
          invoiceNumber: "INV-1",
          createdAt: new Date("2026-05-20T02:00:00.000Z"),
          status: "COMPLETED",
          paymentMethod: "CASH",
          total: 100000,
          amountPaid: 100000,
          discount: 0,
          salesName: null,
          salesperson: null,
          items: [
            {
              productId: "prod-a",
              productName: "Item A",
              quantity: 1,
              subtotal: 100000,
              unitCost: 60000,
              product: { category: { name: "Cat" } },
            },
          ],
        },
      ],
      shifts: [],
      inventoryLogs: [
        { type: "OUT", reason: "WASTE", quantity: 1, unitCost: 10000 },
      ],
    });

    expect(report.summary.lossStokNet).toBe(10000);
    expect(report.summary.grossProfit).toBe(40000 - 10000);
    expect(report.summary.grossMargin).toBe(0.3);
  });

  it("counts lines with missing cost without inventing gross profit", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      transactions: [
        {
          id: "tx-no-cost",
          invoiceNumber: "INV-NO-COST",
          createdAt: new Date("2026-05-20T02:00:00.000Z"),
          status: "COMPLETED",
          paymentMethod: "TRANSFER",
          total: 125000,
          amountPaid: 125000,
          discount: 0,
          salesName: null,
          salesperson: null,
          items: [
            {
              productId: "prod-no-cost",
              productName: "Custom Print",
              quantity: 1,
              subtotal: 125000,
              unitCost: null,
              product: { category: { name: "Printing" } },
            },
          ],
        },
      ],
      shifts: [],
    });

    expect(report.summary).toMatchObject({
      revenue: 125000,
      collected: 125000,
      grossProfit: 0,
      grossMargin: 0,
      missingCostLineCount: 1,
    });
    expect(report.topProducts).toEqual([
      {
        productId: "prod-no-cost",
        productName: "Custom Print",
        quantity: 1,
        revenue: 125000,
        grossProfit: 0,
      },
    ]);
  });
});

describe("pickGranularity", () => {
  it("returns daily for ranges up to 60 days", () => {
    expect(pickGranularity(1)).toBe("daily");
    expect(pickGranularity(60)).toBe("daily");
  });

  it("returns weekly for ranges 61–180 days", () => {
    expect(pickGranularity(61)).toBe("weekly");
    expect(pickGranularity(180)).toBe("weekly");
  });

  it("returns monthly for ranges over 180 days", () => {
    expect(pickGranularity(181)).toBe("monthly");
    expect(pickGranularity(366)).toBe("monthly");
  });
});

describe("bucketKeyForDate", () => {
  it("uses Asia/Jakarta calendar day for daily bucketing", () => {
    // 23:30 WIB on 19th = 16:30 UTC on 19th
    const lateNightWIB = new Date("2026-05-19T16:30:00.000Z");
    expect(bucketKeyForDate(lateNightWIB, "daily")).toBe("2026-05-19");
  });

  it("rolls Sunday into the prior ISO week", () => {
    // 2026-05-17 is a Sunday — should belong to ISO week W20 (Mon 2026-05-11 → Sun 2026-05-17)
    const sunday = new Date("2026-05-17T05:00:00.000Z");
    expect(bucketKeyForDate(sunday, "weekly")).toBe("2026-W20");

    // 2026-05-18 is the Monday after — starts W21
    const monday = new Date("2026-05-18T05:00:00.000Z");
    expect(bucketKeyForDate(monday, "weekly")).toBe("2026-W21");
  });

  it("formats monthly buckets as YYYY-MM", () => {
    const mid = new Date("2026-05-19T05:00:00.000Z");
    expect(bucketKeyForDate(mid, "monthly")).toBe("2026-05");
  });
});

describe("buildFinancialReport receivable balance", () => {
  it("includes the optional Piutang balance in summary only when supplied", () => {
    const withReceivableBalance = buildFinancialReport({
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      transactions: [],
      shifts: [],
      receivableBalance: 125000,
    });
    const withoutReceivableBalance = buildFinancialReport({
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      transactions: [],
      shifts: [],
    });

    expect(withReceivableBalance.summary.receivableBalance).toBe(125000);
    expect(withoutReceivableBalance.summary).not.toHaveProperty(
      "receivableBalance",
    );
  });
});

describe("buildFinancialReport — trend", () => {
  it("returns a daily trend with one zero-filled point per day for short ranges", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-18",
      dateTo: "2026-05-20",
      transactions: [],
      shifts: [],
      inventoryLogs: [],
    });

    expect(report.trend.granularity).toBe("daily");
    expect(report.trend.points).toHaveLength(3);
    expect(report.trend.points.map((p) => p.bucketKey)).toEqual([
      "2026-05-18",
      "2026-05-19",
      "2026-05-20",
    ]);
    expect(report.trend.points.every((p) => p.omzet === 0 && p.customerCount === 0 && p.cost === 0 && p.labaKotor === 0)).toBe(
      true,
    );
  });

  it("rolls a transaction into the correct daily bucket", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-19",
      dateTo: "2026-05-20",
      transactions: [
        {
          id: "tx-1",
          invoiceNumber: "INV-1",
          createdAt: new Date("2026-05-20T02:00:00.000Z"),
          status: "COMPLETED",
          paymentMethod: "CASH",
          total: 100000,
          amountPaid: 100000,
          discount: 0,
          salesName: null,
          salesperson: null,
          items: [
            {
              productId: "prod-a",
              productName: "Item A",
              quantity: 1,
              subtotal: 100000,
              unitCost: 60000,
              product: { category: { name: "Cat" } },
            },
          ],
        },
      ],
      shifts: [],
      inventoryLogs: [],
    });

    const may19 = report.trend.points.find((p) => p.bucketKey === "2026-05-19");
    const may20 = report.trend.points.find((p) => p.bucketKey === "2026-05-20");

    expect(may19).toEqual({
      bucketKey: "2026-05-19",
      label: expect.any(String),
      omzet: 0,
      customerCount: 0,
      cost: 0,
      labaKotor: 0,
    });
    expect(may20).toEqual({
      bucketKey: "2026-05-20",
      label: expect.any(String),
      omzet: 100000,
      customerCount: 0,
      cost: 60000,
      labaKotor: 40000,
    });
  });

  it("adds inventory loss to the cost of the corresponding bucket", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-19",
      dateTo: "2026-05-20",
      transactions: [],
      shifts: [],
      inventoryLogs: [
        {
          type: "OUT",
          reason: "WASTE",
          quantity: 2,
          unitCost: 5000,
          createdAt: new Date("2026-05-20T03:00:00.000Z"),
        },
      ],
    });

    const may20 = report.trend.points.find((p) => p.bucketKey === "2026-05-20")!;
    expect(may20.cost).toBe(10000);
    expect(may20.labaKotor).toBe(-10000);
  });

  it("subtracts opname surplus (negative quantity) from the bucket cost", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-19",
      dateTo: "2026-05-20",
      transactions: [],
      shifts: [],
      inventoryLogs: [
        {
          type: "ADJUSTMENT",
          reason: "OPNAME",
          quantity: -3,
          unitCost: 4000,
          createdAt: new Date("2026-05-20T03:00:00.000Z"),
        },
      ],
    });

    const may20 = report.trend.points.find((p) => p.bucketKey === "2026-05-20")!;
    expect(may20.cost).toBe(-12000);
    expect(may20.labaKotor).toBe(12000);
  });

  it("preserves omzet − cost = labaKotor for every point", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-05-18",
      dateTo: "2026-05-20",
      transactions: [
        {
          id: "tx-1",
          invoiceNumber: "INV-1",
          createdAt: new Date("2026-05-19T02:00:00.000Z"),
          status: "COMPLETED",
          paymentMethod: "CASH",
          total: 200000,
          amountPaid: 200000,
          discount: 0,
          salesName: null,
          salesperson: null,
          items: [
            {
              productId: "p1",
              productName: "P1",
              quantity: 1,
              subtotal: 200000,
              unitCost: 120000,
              product: { category: { name: "Cat" } },
            },
          ],
        },
      ],
      shifts: [],
      inventoryLogs: [
        {
          type: "OUT",
          reason: "WASTE",
          quantity: 1,
          unitCost: 5000,
          createdAt: new Date("2026-05-20T03:00:00.000Z"),
        },
      ],
    });

    for (const point of report.trend.points) {
      expect(point.labaKotor).toBe(point.omzet - point.cost);
    }
  });

  it("uses weekly granularity for 61-day range", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-03-21",
      dateTo: "2026-05-20",
      transactions: [],
      shifts: [],
      inventoryLogs: [],
    });

    expect(report.trend.granularity).toBe("weekly");
    // ISO weeks W12..W21 = 10 buckets
    expect(report.trend.points.length).toBeGreaterThanOrEqual(9);
    expect(report.trend.points.length).toBeLessThanOrEqual(10);
  });

  it("uses monthly granularity for ranges over 180 days", () => {
    const report = buildFinancialReport({
      dateFrom: "2025-09-01",
      dateTo: "2026-05-20",
      transactions: [],
      shifts: [],
      inventoryLogs: [],
    });

    expect(report.trend.granularity).toBe("monthly");
    expect(report.trend.points.map((p) => p.bucketKey)).toEqual([
      "2025-09",
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
      "2026-03",
      "2026-04",
      "2026-05",
    ]);
  });
});
