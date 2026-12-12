import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReceiptChangesPage } from "../components/ReceiptChangesPage";

describe("keadaan awal halaman perubahan nota", () => {
  it("mengumumkan pemuatan dan tetap menyediakan jalan kembali ke Riwayat", () => {
    const html = renderToStaticMarkup(
      <ReceiptChangesPage transactionId="invoice-demo" />,
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="status"');
    expect(html).toContain("Memuat riwayat perubahan nota");
    expect(html).toContain('href="/history"');
    expect(html).toContain("Perubahan nota");
  });
  it("keeps the validated activity filters in the return link", () => {
    const html = renderToStaticMarkup(<ReceiptChangesPage transactionId="invoice-demo" returnTo="/history?tab=aktivitas&source=receipt_change&section=note" />);
    expect(html).toContain('href="/history?tab=aktivitas&amp;source=receipt_change&amp;section=note"');
  });
  it("discards external return destinations", () => {
    const html = renderToStaticMarkup(<ReceiptChangesPage transactionId="invoice-demo" returnTo="https://example.com" />);
    expect(html).toContain('href="/history"');
    expect(html).not.toContain("https://example.com");
  });
});
