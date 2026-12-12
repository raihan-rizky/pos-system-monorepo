import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireViewer, list, findInStore } = vi.hoisted(() => ({
  requireViewer: vi.fn(), list: vi.fn(), findInStore: vi.fn(),
}));
vi.mock("../server/access", () => ({ requireTransactionActivityViewer: requireViewer }));
vi.mock("../server/read", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../server/read")>();
  return { ...actual, listTransactionActivities: list };
});
vi.mock("@pos/db", () => ({ db: { transaction: { findFirst: findInStore } } }));

import { AuthError } from "@/lib/rbac/guard";
import { GET as feed } from "@/app/api/transactions/activity/route";
import { GET as timeline } from "@/app/api/transactions/[id]/activity/route";

const request = (path: string) => new Request("https://pos.test" + path);
const empty = { data: [], nextCursor: null };
const params = { params: Promise.resolve({ id: "tx-1" }) };

beforeEach(() => {
  requireViewer.mockReset().mockResolvedValue({ id: "u", storeId: "store-a", role: "OWNER" });
  list.mockReset().mockResolvedValue(empty);
  findInStore.mockReset().mockResolvedValue(null);
});

describe("API Aktivitas", () => {
  it("memeriksa akses sebelum membaca feed dan timeline", async () => {
    requireViewer.mockRejectedValue(new AuthError(403, "Akses ditolak."));
    expect((await feed(request("/feed"))).status).toBe(403);
    expect((await timeline(request("/timeline"), params)).status).toBe(403);
    expect(list).not.toHaveBeenCalled();
  });

  it("mengabaikan ID toko dari permintaan", async () => {
    const response = await feed(request("/feed?storeId=store-b"));
    expect(response.status).toBe(200);
    expect(list).toHaveBeenCalledWith("store-a", expect.any(Object), { allowReceiptChanges: true });
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });

  it("membuka timeline dengan aktivitas walau transaksi sumber telah dihapus", async () => {
    list.mockResolvedValue({ data: [{ id: "e1" }], nextCursor: null });
    expect((await timeline(request("/timeline"), params)).status).toBe(200);
    expect(list).toHaveBeenCalledWith("store-a", expect.any(Object), { transactionId: "tx-1", allowReceiptChanges: true });
    expect(findInStore).not.toHaveBeenCalled();
  });

  it("memeriksa transaksi tanpa aktivitas dalam toko aktif", async () => {
    expect((await timeline(request("/timeline"), params)).status).toBe(404);
    expect(findInStore).toHaveBeenCalledWith({ where: { id: "tx-1", storeId: "store-a" }, select: { id: true } });
  });

  it.each(["ADMIN", "CASHIER", "SALES", "INVENTORY"])("tidak memberikan akses audit kepada %s lewat parameter permintaan", async role => {
    requireViewer.mockResolvedValue({ id: "u", storeId: "store-a", role });
    await feed(request("/feed?allowReceiptChanges=true&role=OWNER"));
    await timeline(request("/timeline?allowReceiptChanges=true&role=OWNER"), params);
    expect(list).toHaveBeenNthCalledWith(1, "store-a", expect.any(Object), { allowReceiptChanges: false });
    expect(list).toHaveBeenNthCalledWith(2, "store-a", expect.any(Object), { transactionId: "tx-1", allowReceiptChanges: false });
  });
});
