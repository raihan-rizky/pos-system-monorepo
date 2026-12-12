import { afterEach, describe, expect, it, vi } from "vitest";
import { loadReceiptChangeHistory } from "../lib/receipt-history-client";
import { receiptChanges } from "./receipt-change-fixture";
afterEach(() => vi.unstubAllGlobals());
describe("read-only receipt revision loading", () => {
  it("requests only the exact transaction audit endpoint without caching", async () => {
    const signal = new AbortController().signal;
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({data:{changes:receiptChanges}})));
    vi.stubGlobal("fetch", fetch);
    expect(await loadReceiptChangeHistory("invoice/example", signal)).toEqual(receiptChanges);
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/transactions/invoice%2Fexample/receipt-changes", {cache:"no-store", signal});
  });
  it.each([401,403])("does not render denied response data (%s)", async status => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({data:{changes:receiptChanges}}), {status})));
    await expect(loadReceiptChangeHistory("invoice-1")).rejects.toThrow("Akses perubahan nota tidak tersedia");
  });
  it("rejects malformed revisions instead of rendering another transaction", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({data:{changes:[{id:"bad"}]}}))));
    await expect(loadReceiptChangeHistory("invoice-1")).rejects.toThrow("Rincian perubahan belum dapat dibaca");
  });
});
