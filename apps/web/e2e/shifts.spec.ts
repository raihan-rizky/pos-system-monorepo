import { test, expect } from "./fixtures/app";
import { closedShift } from "./fixtures/mock-data";
import { buildAuthorizationFingerprint } from "../features/rbac/helpers/authorization-fingerprint";
import { buildDefaultRolePermissions } from "../features/rbac/helpers/rbac-core";

test.beforeEach(async ({ appPage: page }) => {
  const permissions = buildDefaultRolePermissions();
  await page.context().addCookies([
    { name: "x-pos-store-id", value: "store-main", domain: "localhost", path: "/" },
  ]);

  await page.route("**/api/auth/permissions", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        user: { id: "e2e-user", name: "E2E Owner", role: "OWNER", storeId: "store-main" },
        permissions,
        authorizationFingerprint: buildAuthorizationFingerprint("OWNER", permissions),
      }),
    });
  });
});

test("shift history shows cash drawer records and edit flow", async ({ appPage: page }) => {
  await page.goto("/shift");

  await expect(page.getByRole("heading", { name: "Riwayat Shift Kasir" })).toBeVisible();
  await expect(page.getByText("E2E shift").first()).toBeVisible();
  await expect(page.getByText("OPEN").first()).toBeVisible();

  await page.getByTitle("Ubah Shift").first().click();
  await expect(page.getByText("Ubah Riwayat Shift")).toBeVisible();
});

test("shift history shows effective duration after a stored pause", async ({ appPage: page }) => {
  const pausedShift = {
    ...closedShift,
    id: "shift-paused",
    note: "E2E paused shift",
    openedAt: "2026-05-09T00:00:00.000Z",
    closedAt: "2026-05-09T01:00:00.000Z",
    pausedDurationSeconds: 20 * 60,
  };

  await page.route(/\/api\/shifts(?:\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET" || url.searchParams.get("active") === "true") {
      await route.fallback();
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [pausedShift],
        pagination: {
          total: 1,
          page: 1,
          limit: 10,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
    });
  });

  await page.goto("/shift");

  await expect(page.getByRole("heading", { name: "Riwayat Shift Kasir" })).toBeVisible();
  const shiftRow = page.getByRole("row").filter({ hasText: "E2E paused shift" });
  await expect(shiftRow).toContainText("40 mnt");
});

test("closing a shift shows the cash reconciliation and saves the counted amount", async ({ appPage: page }) => {
  await page.route(/\/api\/shifts\/close(?:\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          shiftId: "shift-open",
          openingBalance: 100000,
          totalCashTransactions: 90000,
          expectedBalance: 190000,
        },
      }),
    });
  });

  await page.goto("/shift");
  await page.getByRole("button", { name: /Tutup Shift/i }).click();

  const dialog = page.getByRole("dialog", { name: "Tutup Shift Kasir" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Modal awal", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Kas bersih masuk", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Saldo perkiraan", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/Rp\s*100\.000/)).toBeVisible();
  await expect(dialog.getByText(/Rp\s*90\.000/)).toBeVisible();
  await expect(dialog.getByText(/Rp\s*190\.000/)).toBeVisible();

  await dialog.getByLabel("Uang fisik di laci").fill("180000");
  await expect(dialog.getByText("Selisih", { exact: true })).toBeVisible();
  await expect(
    dialog.getByText(/(?:-|−)\s*Rp\s*10\.000|Rp\s*(?:-|−)\s*10\.000/),
  ).toBeVisible();

  const closeRequestPromise = page.waitForRequest(
    (request) => request.url().endsWith("/api/shifts/close") && request.method() === "POST",
  );
  await dialog.getByRole("button", { name: /Akhiri Shift|Tutup Shift/i }).click();
  const closeRequest = await closeRequestPromise;
  expect(JSON.parse(closeRequest.postData() ?? "{}")).toMatchObject({
    shiftId: "shift-open",
    closingBalance: 180000,
  });
  await expect(dialog).not.toBeVisible();
});
