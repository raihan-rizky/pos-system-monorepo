import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, groupBy } = vi.hoisted(() => ({ findMany: vi.fn(), groupBy: vi.fn() }));
vi.mock("@pos/db", () => ({ db: { transactionActivity: { findMany, groupBy } } }));

import { listTransactionActivities, parseActivityQuery } from "../server/read";

beforeEach(() => {
  findMany.mockReset().mockResolvedValue([]);
  groupBy.mockReset().mockResolvedValue([]);
});

describe("membaca aktivitas transaksi", () => {
  it("memakai toko terautentikasi dan batas retensi untuk hasil dan rel tanggal", async () => {
    const clock = new Date("2026-12-04T08:30:00Z");
    groupBy.mockResolvedValue([{ activityDay: "2026-12-04", _count: { _all: 2 } }]);
    const query = parseActivityQuery(new URLSearchParams({
      search: "INV-31", source: "payment", actor: "Nadia", dateFrom: "2026-12-02", dateTo: "2026-12-02",
    }));
    const result = await listTransactionActivities("toko-a", query, { now: clock });
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      storeId: "toko-a",
      expiresAt: { gt: clock },
      AND: [{ OR: [
        { invoiceNumber: { contains: "INV-31", mode: "insensitive" } },
        { kind: { in: ["document.invoice-date", "document.draft_number_changed"] }, previousValue: { contains: "INV-31", mode: "insensitive" } },
        { kind: "draft.approved", summary: { contains: "INV-31", mode: "insensitive" } },
      ] }],
      source: "payment",
      actorName: { contains: "Nadia", mode: "insensitive" },
      activityDay: { gte: "2026-12-02", lte: "2026-12-02" },
    });
    expect(groupBy.mock.calls[0][0].where).toMatchObject({
      storeId: "toko-a", expiresAt: { gt: clock },
      activityDay: { gte: "2026-11-28", lte: "2026-12-04" },
    });
    expect(result.days).toHaveLength(7);
    expect(result.days?.at(-1)).toEqual({ date: "2026-12-04", count: 2 });
  });

  it("melanjutkan urutan cap waktu dan ID pada timeline invoice terhapus", async () => {
    const time = new Date("2026-12-04T08:00:00Z");
    const expiresAt = new Date("2027-02-04T08:00:00Z");
    findMany.mockResolvedValue([{ id: "event-b", occurredAt: time, expiresAt }, { id: "event-a", occurredAt: time, expiresAt }]);
    const result = await listTransactionActivities("toko-a", { limit: 1 }, { transactionId: "invoice-terhapus" });
    expect(result.data).toHaveLength(1);
    const query = parseActivityQuery(new URLSearchParams({ cursor: result.nextCursor! }));
    await listTransactionActivities("toko-a", query, { transactionId: "invoice-terhapus" });
    expect(findMany.mock.calls[1][0]).toMatchObject({
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      where: {
        storeId: "toko-a", transactionId: "invoice-terhapus",
        OR: [{ occurredAt: { lt: time } }, { occurredAt: time, id: { lt: "event-b" } }],
      },
    });
    expect(groupBy).not.toHaveBeenCalled();
  });

  it("menolak cursor dan rentang tanggal tidak valid", () => {
    expect(() => parseActivityQuery(new URLSearchParams({ cursor: "bad-cursor" }))).toThrow();
    expect(() => parseActivityQuery(new URLSearchParams({ dateFrom: "2026-12-04", dateTo: "2026-12-03" }))).toThrow();
    expect(() => parseActivityQuery(new URLSearchParams({ dateFrom: "2026-02-29" }))).toThrow();
  });
});
