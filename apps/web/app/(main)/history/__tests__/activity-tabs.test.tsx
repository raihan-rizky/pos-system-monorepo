import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HistoryPage from "../page";

const access = vi.hoisted(() => ({
  user: vi.fn(),
  page: vi.fn(),
  activity: vi.fn(),
}));

vi.mock("@/lib/rbac/guard", () => ({
  getCurrentUser: access.user,
  canAuthenticatedUserAccessPage: access.page,
  canAuthenticatedUserPerform: access.activity,
}));

vi.mock("../HistoryClientPage", () => ({
  default: ({ initialSearch, activityTabs }: { initialSearch: string; activityTabs?: React.ReactNode }) => (
    <main>{activityTabs}<h1>Daftar transaksi</h1><p>{initialSearch}</p></main>
  ),
}));

vi.mock("@/features/transaction-history/components/ReceiptHistoryClient", () => ({
  ReceiptHistoryClient: () => <main>Riwayat penerimaan</main>,
}));

vi.mock("@/features/transaction-activity/components/TransactionActivityView", () => ({
  TransactionActivityView: ({ activityTabs }: { activityTabs?: React.ReactNode }) => (
    <main>{activityTabs}<h1>Aktivitas toko</h1></main>
  ),
}));

const user = { id: "owner-1", role: "OWNER", storeId: "store-a" };

async function render(params: Record<string, string> = {}) {
  return renderToStaticMarkup(await HistoryPage({ searchParams: Promise.resolve(params) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  access.user.mockResolvedValue(user);
  access.page.mockResolvedValue(true);
  access.activity.mockResolvedValue(true);
});

describe("tab aktivitas pada halaman Riwayat", () => {
  it("memberi tautan Aktivitas untuk pengguna berizin dengan Transaksi sebagai tampilan awal", async () => {
    const html = await render({ search: "INV-001" });
    expect(html).toContain("Daftar transaksi");
    expect(html).toContain("INV-001");
    expect(html).toContain('href="/history?tab=aktivitas"');
  });

  it("membuka Aktivitas dari tautan langsung setelah memeriksa kedua izin", async () => {
    expect(await render({ tab: "aktivitas" })).toContain("Aktivitas toko");
    expect(access.page).toHaveBeenCalledWith(user, "/history");
    expect(access.activity).toHaveBeenCalledWith(user, "transaction.activity", "read");
  });

  it.each(["page", "activity"] as const)("menyembunyikan Aktivitas saat izin %s ditolak", async (permission) => {
    access[permission].mockResolvedValue(false);
    const html = await render({ tab: "aktivitas" });
    expect(html).toContain("Daftar transaksi");
    expect(html).not.toContain("Aktivitas toko");
    expect(html).not.toContain('href="/history?tab=aktivitas"');
  });

  it("tetap membuka Transaksi saat izin Aktivitas belum bisa diverifikasi", async () => {
    access.activity.mockRejectedValue(new Error("Izin belum dapat diverifikasi"));
    const html = await render({ tab: "aktivitas" });
    expect(html).toContain("Daftar transaksi");
    expect(html).not.toContain('href="/history?tab=aktivitas"');
  });
});
