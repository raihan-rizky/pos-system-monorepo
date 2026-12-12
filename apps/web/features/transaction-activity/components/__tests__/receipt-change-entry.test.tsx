import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActivityFilterBar } from "../ActivityFilterBar";
import { ActivityTimeline } from "../ActivityTimeline";
import { createActivityNavigationState } from "../../lib/activity-navigation";
import type { TransactionActivityEvent } from "../../types";

const event: TransactionActivityEvent = {
  id: "activity-1", transactionId: "invoice-1", invoiceNumber: "INV-CONTOH",
  occurredAt: "2026-12-12T02:00:00Z", source: "receipt_change", kind: "updated",
  actorName: "Pemilik", label: "Nota diperbarui", summary: "Harga dan catatan berubah",
  previousValue: null, nextValue: null, receiptChangeId: "revision-1",
  receiptChangeSections: ["pricing", "note"], receiptTotalBefore: 10000, receiptTotalAfter: 12000,
};
function timeline(entry = event, canViewReceiptChanges = true) {
  return renderToStaticMarkup(<ActivityTimeline id="timeline" selection={entry} entries={[entry]}
    arrivals={new Set()} loading={false} error={false} loadingMore={false} hasMore={false}
    onClose={() => {}} onRetry={() => {}} onMore={() => {}} onOnlyInvoice={() => {}}
    canViewReceiptChanges={canViewReceiptChanges} onPreview={() => {}}
    returnTo="/history?tab=aktivitas&source=receipt_change&section=pricing" />);
}
describe("receipt change activity entry points", () => {
  it("hides the privileged source from non-Owners", () => {
    const html = renderToStaticMarkup(<ActivityFilterBar filters={createActivityNavigationState().filters} today="2026-12-12" searchRef={null} onChange={() => {}} canViewReceiptChanges={false} />);
    expect(html).not.toContain('value="receipt_change"');
  });
  it("offers section filtering when Owner selects receipt changes", () => {
    const html = renderToStaticMarkup(<ActivityFilterBar filters={{...createActivityNavigationState().filters, source: "receipt_change"}} today="2026-12-12" searchRef={null} onChange={() => {}} canViewReceiptChanges />);
    expect(html).toContain('aria-label="Bagian nota yang berubah"');
    expect(html).toContain("Harga &amp; diskon");
    expect(html).toContain('value="note"');
  });
  it("opens the exact revision with return context and a preview action", () => {
    const html = timeline();
    expect(html).toContain("/history/receipt-changes/invoice-1?change=revision-1&amp;returnTo=");
    expect(html).toContain("Pratinjau struk");
    expect(html).toContain("Harga &amp; diskon");
    expect(html).toContain("12.000");
  });
  it("does not substitute a revision when the event has no revision ID", () => {
    const html = timeline({...event, receiptChangeId: null});
    expect(html).toContain("Rincian revisi tidak tersedia");
    expect(html).not.toContain("Pratinjau struk");
    expect(html).not.toContain("/history/receipt-changes/");
  });
  it.each([
    [12000, "Total naik Rp 2.000"],
    [8000, "Total turun Rp 2.000"],
    [10000, "Total tetap"],
  ])("explains the total impact for %s without relying on color", (total, label) => {
    expect(timeline({...event, receiptTotalAfter: total})).toContain(label);
  });
  it("does not fabricate totals when historical amounts are unavailable", () => {
    expect(timeline({...event, receiptTotalBefore: null, receiptTotalAfter: null})).not.toContain("Total tetap");
  });
  it("does not expose receipt audit actions to non-Owners", () => {
    const html = timeline(event, false);
    expect(html).not.toContain("Pratinjau struk");
    expect(html).not.toContain("/history/receipt-changes/");
  });
});
