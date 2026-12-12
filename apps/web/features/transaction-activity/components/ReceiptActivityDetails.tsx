import { RECEIPT_CHANGE_SECTIONS, RECEIPT_CHANGE_SECTION_LABELS } from "../../receipt-changes/lib/receipt-change-description";
import { buildReceiptChangeHref } from "../lib/activity-navigation";
import { receiptActivityTotal } from "../lib/receipt-activity-total";
import type { TransactionActivityEvent } from "../types";

export function ReceiptActivityDetails({entry, returnTo, onPreview}: {
  entry: TransactionActivityEvent;
  returnTo?: string;
  onPreview?: (entry: TransactionActivityEvent) => void;
}) {
  const href = buildReceiptChangeHref({...entry, returnTo});
  const sections = RECEIPT_CHANGE_SECTIONS.filter(section => entry.receiptChangeSections?.includes(section));
  const before = entry.receiptTotalBefore;
  const after = entry.receiptTotalAfter;
  const impact = receiptActivityTotal(entry);
  return <div className="space-y-2 pt-1 text-xs text-surface-700">
    {sections.length > 0 && <p>Bagian: {sections.map(section => RECEIPT_CHANGE_SECTION_LABELS[section]).join(" · ")}</p>}
    {impact && <p className="font-semibold">{impact}</p>}
    {typeof before === "number" && typeof after === "number" && <p>{before === after ? `Total tetap Rp ${after.toLocaleString("id-ID")}` : `Total Rp ${before.toLocaleString("id-ID")} menjadi Rp ${after.toLocaleString("id-ID")}`}</p>}
    {href ? <div className="flex flex-wrap gap-x-3">
      {onPreview && <button type="button" onClick={() => onPreview(entry)} className="min-h-11 rounded-lg px-2 font-semibold text-brand-800 hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600">Pratinjau struk</button>}
      <a href={href} className="inline-flex min-h-11 items-center rounded-lg px-2 font-semibold text-brand-800 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600">Rincian perubahan</a>
    </div> : <p>Rincian revisi tidak tersedia untuk aktivitas ini.</p>}
  </div>;
}
