import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatRupiahPrecise } from "@/lib/utils";
import { buildFinancialReport } from "../../helpers/report-core";
import { FinancialReportDetails } from "../FinancialReportDetails";

const reportDate = new Date("2026-11-01T00:00:00+07:00");

function createReport() {
  return buildFinancialReport({
    dateFrom: "2026-11-01",
    dateTo: "2026-11-29",
    shifts: [],
    transactions: [
      {
        id: "invoice-1",
        invoiceNumber: "INV-1",
        createdAt: reportDate,
        invoiceDate: reportDate,
        status: "COMPLETED",
        paymentMethod: "CASH",
        total: 310_590_950,
        amountPaid: 310_590_950,
        change: 0,
        discount: 107_500,
        tax: 0,
        payments: [{ method: "CASH", amount: 310_590_950, createdAt: reportDate }],
        items: [
          {
            productName: "Produk A",
            quantity: 1,
            subtotal: 310_698_450,
            unitCost: 200_000_000,
          },
        ],
      },
    ],
    manualIncome: [
      { id: "manual-1", occurredAt: reportDate, category: "LAINNYA", amount: 29_413_364 },
    ],
    expenses: [{ amount: 125_000, changeAmount: 0 }],
    inventoryLogs: [
      { type: "OUT", reason: "WASTE", quantity: 2, unitCost: 5_000, createdAt: reportDate },
    ],
    receivableBalance: 0,
    balanceTransactions: [],
    balanceManualReceivables: [],
  });
}

describe("financial report KPI details", () => {
  it("keeps the screenshot's Omzet numbers and explains the selected date flow", () => {
    const html = renderToStaticMarkup(
      <FinancialReportDetails report={createReport()} rangeLabel="1–29 Nov 2026" />,
    );
    const visibleText = html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&");

    for (const amount of [310_590_950, 29_413_364, 340_004_314, 107_500, 0]) {
      expect(html).toContain(formatRupiahPrecise(amount));
    }
    expect(html).toContain("1–29 Nov 2026");
    expect(html).toContain("Peta Arus Keuangan");
    expect(html).toContain('aria-label="Peta sumber tanggal ke KPI"');
    expect(html).toContain("Tanggal nota");
    expect(html).toContain("Tanggal penerimaan");
    expect(html).toContain("Saldo akhir periode");
    expect([
      "Tanggal nota / pencatatan manual",
      "Tanggal nota & mutasi stok",
      "Tanggal pengeluaran & pembayaran pemasok",
    ].filter(label => !visibleText.includes(label))).toEqual([]);
  });

  it("links each date-source lane to the matching KPI breakdown and explains the date basis", () => {
    const html = renderToStaticMarkup(
      <FinancialReportDetails report={createReport()} rangeLabel="1–29 Nov 2026" />,
    );

    for (const id of [
      "financial-report-detail-revenue",
      "financial-report-detail-collected",
      "financial-report-detail-gross-profit",
      "financial-report-detail-expenses",
      "financial-report-detail-loss-stock",
      "financial-report-detail-outstanding-dp",
      "financial-report-detail-receivables",
    ]) {
      expect(html).toContain(`href="#${id}"`);
    }
    expect(html).toContain("Basis tanggal tiap metrik berbeda");
  });

  it("shows a numeric breakdown and a visible total for every KPI", () => {
    const html = renderToStaticMarkup(
      <FinancialReportDetails report={createReport()} rangeLabel="1–29 Nov 2026" />,
    );

    for (const title of [
      "Omzet",
      "Terkumpul",
      "Laba Kotor",
      "Pengeluaran",
      "Loss Stok",
      "Outstanding DP",
      "Piutang Tempo dan Manual",
    ]) {
      expect(html).toContain(title);
    }
    expect(html).toContain("Total pengeluaran");
    expect(html).toContain("Total loss stok");
    expect(html).toContain(formatRupiahPrecise(125_000));
    expect(html).toContain(formatRupiahPrecise(10_000));
  });

  it("exposes a stable detail target for every KPI card", () => {
    const html = renderToStaticMarkup(
      <FinancialReportDetails report={createReport()} rangeLabel="1–29 Nov 2026" />,
    );

    for (const id of [
      "financial-report-detail-revenue",
      "financial-report-detail-collected",
      "financial-report-detail-gross-profit",
      "financial-report-detail-expenses",
      "financial-report-detail-loss-stock",
      "financial-report-detail-outstanding-dp",
      "financial-report-detail-receivables",
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
  });

  it("keeps balance KPI totals visible when the source has no movement detail", () => {
    const report = buildFinancialReport({
      dateFrom: "2026-11-01",
      dateTo: "2026-11-29",
      shifts: [],
      transactions: [],
      receivableBalance: 450_000,
    });
    const html = renderToStaticMarkup(
      <FinancialReportDetails report={report} rangeLabel="1–29 Nov 2026" />,
    );

    expect(html).toContain("Outstanding DP");
    expect(html).toContain("Piutang Tempo dan Manual");
    expect(html).toContain(formatRupiahPrecise(0));
    expect(html).toContain(formatRupiahPrecise(450_000));
    expect(html).toContain("Rincian perubahan saldo belum tersedia untuk periode ini.");
  });
});
