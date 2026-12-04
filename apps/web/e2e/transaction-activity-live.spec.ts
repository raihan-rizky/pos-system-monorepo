import { randomUUID } from "node:crypto";
import { db } from "@pos/db";
import { authenticate, expect, test } from "./fixtures/app";
import { recordTransactionActivities } from "../features/transaction-activity/server/record";

test("pembaruan invoice muncul langsung di sesi Owner lain", async ({ browser, page, baseURL }) => {
  test.skip(process.env.RUN_TRANSACTION_ACTIVITY_POSTGRES !== "1", "Memerlukan database PostgreSQL khusus pengujian yang telah dimigrasikan.");
  test.setTimeout(180_000);
  const suffix = randomUUID();
  const storeId = "activity-e2e-" + suffix;
  const transactionId = "draft-e2e-" + suffix;
  const draftNumber = "PNW-UJI-" + suffix.slice(0, 8).toUpperCase();

  await db.store.create({ data: { id: storeId, name: "Toko Uji Aktivitas" } });
  await db.transaction.create({
    data: { id: transactionId, storeId, status: "DRAFT", draftNumber: draftNumber + "-01", subtotal: 0, total: 0 },
  });
  const other = await browser.newContext({ baseURL });
  try {
    const editor = await other.newPage();
    await authenticate(editor, "OWNER", "activity-editor");
    await authenticate(page, "OWNER", "activity-viewer");
    const storeCookie = { name: "x-pos-store-id", value: storeId, url: baseURL! };
    await page.context().addCookies([storeCookie]);
    await other.addCookies([storeCookie]);

    await page.goto("/history?tab=aktivitas", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Belum ada aktivitas", { exact: true })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole("status").filter({ hasText: "Langsung" })).toBeVisible({ timeout: 40_000 });

    const changed = await editor.request.patch(`/api/transactions/${transactionId}/draft-number`, {
      data: { draftNumber: draftNumber + "-02" },
    });
    expect(changed.status(), await changed.text()).toBe(200);
    const event = page.getByRole("button", { name: /Nomor faktur sementara diubah/ });
    await expect(event).toBeVisible({ timeout: 35_000 });
    await event.click();
    const timeline = page.getByRole("dialog", { name: /Timeline invoice/ });
    await expect(timeline).toBeVisible();
    await expect(timeline.getByText(draftNumber + "-02", { exact: true }).first()).toBeVisible({ timeout: 35_000 });

    const secondEdit = await editor.request.patch(`/api/transactions/${transactionId}/draft-number`, {
      data: { draftNumber: draftNumber + "-03" },
    });
    expect(secondEdit.status(), await secondEdit.text()).toBe(200);
    await expect(timeline.getByText(draftNumber + "-03", { exact: true }).first()).toBeVisible({ timeout: 35_000 });
    await expect(event).toHaveCount(2);

    if (process.env.TRANSACTION_ACTIVITY_SCREENSHOT) {
      const exampleId = transactionId + "-contoh";
      const exampleNumber = "INV-CONTOH-084";
      await db.transaction.create({
        data: { id: exampleId, storeId, status: "COMPLETED", invoiceNumber: exampleNumber, subtotal: 0, total: 0 },
      });
      const example = { storeId, transactionId: exampleId, invoiceNumber: exampleNumber, actor: { name: "Pengguna demo" } };
      await recordTransactionActivities(db, [
        { ...example, source: "transaction", kind: "transaction.created", label: "Transaksi dibuat" },
        { ...example, source: "stock", kind: "stock.moved.out", label: "Stok keluar dicatat", summary: "Kertas A4 · 2 rim" },
        { ...example, source: "production", kind: "production.status-changed", label: "Status produksi berubah", previousValue: "Diproses", nextValue: "Siap diambil" },
        { ...example, source: "dispatch", kind: "dispatch.created", label: "Surat jalan dibuat", summary: "SJ-CONTOH-018" },
        { ...example, source: "payment", kind: "payment.settled", label: "Pembayaran dilunasi", previousValue: "DP", nextValue: "Lunas" },
      ]);
      await page.getByRole("button", { name: /Pembayaran dilunasi/ }).click();
      await expect(timeline.getByText(exampleNumber, { exact: true }).first()).toBeVisible();
      const activityView = page.getByRole("main").filter({ has: page.getByRole("heading", { name: "Aktivitas toko" }) });
      await activityView.screenshot({ path: process.env.TRANSACTION_ACTIVITY_SCREENSHOT, animations: "disabled" });
    }

    const cashier = await other.newPage();
    await authenticate(cashier, "CASHIER", "activity-cashier");
    await cashier.goto("/history?tab=aktivitas", { waitUntil: "domcontentloaded" });
    await expect(cashier.getByRole("heading", { name: "Riwayat Transaksi" })).toBeVisible();
    await expect(cashier.getByRole("link", { name: "Aktivitas", exact: true })).toHaveCount(0);
    for (const path of ["/api/transactions/activity", "/api/transactions/activity/stream", `/api/transactions/${transactionId}/activity`]) {
      expect((await cashier.request.get(path)).status()).toBe(403);
    }
  } finally {
    await other.close();
    await db.transaction.deleteMany({ where: { storeId } });
    await db.store.deleteMany({ where: { id: storeId } });
  }
});
