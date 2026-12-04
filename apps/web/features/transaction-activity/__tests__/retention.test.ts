import { describe, expect, it } from "vitest";
import { activityExpiresAt, parseWibDay, wibDay } from "../server/retention";

describe("retensi aktivitas transaksi", () => {
  it("memakai tanggal dan jam WIB, serta mengapit akhir bulan", () => {
    const occurredAt = new Date("2026-07-30T18:14:23.123Z");
    expect(wibDay(occurredAt)).toBe("2026-07-31");
    expect(activityExpiresAt(occurredAt).toISOString()).toBe("2026-09-29T18:14:23.123Z");
  });

  it("mempertahankan hari kabisat pada bulan tujuan", () => {
    expect(activityExpiresAt(new Date("2027-12-31T14:00:00+07:00")).toISOString())
      .toBe("2028-02-29T07:00:00.000Z");
  });

  it("menolak tanggal yang tidak benar dan membaca batas harian dalam WIB", () => {
    expect(parseWibDay("2026-02-29")).toBeNull();
    expect(parseWibDay("2026-12-04")?.toISOString()).toBe("2026-12-03T17:00:00.000Z");
  });
});
