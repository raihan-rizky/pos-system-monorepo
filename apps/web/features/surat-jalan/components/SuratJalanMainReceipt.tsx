"use client";

import { useRef, useState } from "react";
import { Pencil, Printer } from "lucide-react";
import { TransactionCartEditor, type CartEditorItem } from "@/app/(main)/history/components/TransactionCartEditor";
import { ReceiptCustomerNameField, type ReceiptCustomerNameMode } from "@/app/(main)/history/components/ReceiptCustomerNameField";
import { displayTransactionNote } from "@/app/(main)/history/helpers/transaction-note";
import { useRole } from "@/components/providers/RoleProvider";
import { isActiveDebt } from "@/features/customer-debt/helpers/payment-terms";
import { RegularReceiptPreview } from "@/components/RegularReceiptPreview";
import { useCreateCustomer, type CreateCustomerInput } from "@/hooks/useCustomers";
import { useTransaction } from "@/hooks/useTransactions";
import type { SuratJalanReceiptTransaction } from "../types/surat-jalan";

type DraftItem = CartEditorItem & { documentName?: string | null };
type ShipmentPreview = { id: string; number: string; status: string; cancelled: boolean };
const fieldClass = "w-full rounded-lg border border-surface-200 bg-white px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500";

interface MainReceiptDraft {
  version: string;
  items: DraftItem[];
  customerName: string;
  salesName: string;
  note: string;
}

export function SuratJalanMainReceipt({
  transaction, canEdit, disabled, onDirtyChange, onBusyChange, onStaleChange, onRefresh, onPrint,
}: {
  transaction: SuratJalanReceiptTransaction;
  canEdit: boolean;
  disabled: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
  onStaleChange: (stale: boolean) => void;
  onRefresh: () => Promise<void>;
  onPrint: () => void;
}) {
  const preview = useTransaction(transaction.id);
  const { canPerform } = useRole();
  const createCustomer = useCreateCustomer();
  const [customerNameMode, setCustomerNameMode] = useState<ReceiptCustomerNameMode>(null);
  const [draft, setDraft] = useState<MainReceiptDraft | null>(null);
  const [affected, setAffected] = useState<ShipmentPreview[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [message, setMessage] = useState("");
  const busy = useRef(false);
  const note = displayTransactionNote(transaction.note);
  const editable = canEdit && Boolean(transaction.receiptVersion) && ["COMPLETED", "DP", "DRAFT", "PENDING_APPROVAL"].includes(transaction.status);
  const customerNameLocked = !transaction.customerId && isActiveDebt(transaction);

  async function createReceiptCustomer(input: CreateCustomerInput) {
    if (busy.current || disabled || customerNameLocked || !canPerform("customer", "create")) {
      throw new Error("Pelanggan baru belum dapat disimpan.");
    }
    busy.current = true;
    onBusyChange(true);
    try {
      return await createCustomer.mutateAsync(input);
    } finally {
      busy.current = false;
      onBusyChange(false);
    }
  }

  function startEditing() {
    if (!transaction.receiptVersion) return;
    setMessage("");
    setDraft({
      version: transaction.receiptVersion,
      customerName: transaction.customerName ?? "",
      salesName: transaction.salesName ?? transaction.salesperson?.name ?? "",
      note: note ?? "",
      items: transaction.items.map(item => ({
        sourceItemId: item.id,
        productId: item.productId ?? null,
        productName: item.productName,
        documentName: item.receiptDocumentName,
        printingServiceId: item.printingServiceId,
        rawMaterialProductId: item.rawMaterialProductId,
        quantity: item.quantity,
        unit: item.unit,
        unitPrice: item.unitPrice,
        appliedUnitPrice: item.appliedUnitPrice ?? item.unitPrice,
        originalUnitPrice: item.originalUnitPrice ?? item.unitPrice,
        subtotal: item.subtotal,
        discount: item.discount ?? 0,
        imageUrl: item.product?.imageUrl,
        categoryName: item.product?.category?.name,
      })),
    });
  }

  function updateDraft(values: Partial<MainReceiptDraft>) {
    setDraft(current => current ? { ...current, ...values } : null);
    setAffected(null);
    onDirtyChange(true);
  }

  async function submit() {
    if (!draft || busy.current || disabled) return;
    if (!draft.items.length) {
      setMessage("Tambahkan setidaknya satu barang ke struk.");
      return;
    }
    busy.current = true;
    onBusyChange(true);
    setSaving(true);
    setMessage("");
    try {
      const request = async (preview: boolean) => {
        const response = await fetch(`/api/transactions/${transaction.id}/items`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: draft.items,
            receiptEdit: {
              expectedVersion: draft.version,
              preview,
              ...(draft.customerName !== (transaction.customerName ?? "") ? { customerName: draft.customerName } : {}),
              ...(draft.salesName !== (transaction.salesName ?? transaction.salesperson?.name ?? "") ? { salesName: draft.salesName } : {}),
              ...(draft.note !== (note ?? "") ? { note: draft.note } : {}),
            },
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Struk Utama belum berhasil disimpan.");
        return result.shipments as ShipmentPreview[];
      };
      if (!affected) {
        const previews = await request(true);
        if (previews.length) {
          setAffected(previews);
          return;
        }
      }
      await request(false);
      setDraft(null);
      setAffected(null);
      onDirtyChange(false);
      setNeedsRefresh(true);
      onStaleChange(true);
      await onRefresh();
      await preview.refetch({ throwOnError: true });
      setNeedsRefresh(false);
      onStaleChange(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Struk Utama belum berhasil disimpan. Coba lagi.");
    } finally {
      busy.current = false;
      onBusyChange(false);
      setSaving(false);
    }
  }

  async function refreshReceipt() {
    if (busy.current || disabled) return;
    busy.current = true;
    onBusyChange(true);
    setSaving(true);
    try {
      await onRefresh();
      await preview.refetch({ throwOnError: true });
      setNeedsRefresh(false);
      onStaleChange(false);
      setMessage("");
    } catch {
      setMessage("Data terbaru belum dapat dimuat. Coba lagi.");
    } finally {
      busy.current = false;
      onBusyChange(false);
      setSaving(false);
    }
  }

  if (needsRefresh) {
    return <div className="bg-white p-5" role="status">
      <p>{saving ? "Struk tersimpan. Data terbaru sedang dimuat." : "Struk tersimpan. Data terbaru belum dapat dimuat."}</p>
      {!saving && <button type="button" className="sj-secondary-button mt-3" onClick={() => void refreshReceipt()}>Muat ulang data</button>}
    </div>;
  }

  return <section aria-label="Struk Utama" className="mx-4 my-4 rounded-lg bg-white p-4 sm:mx-auto sm:w-[calc(100%-3rem)] sm:p-6">
    <div className="surat-jalan-print-hide flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="text-lg font-semibold">Struk Utama</h3>
      </div>
      {!draft && <div className="flex flex-wrap gap-2">
        {editable && <button type="button" className="sj-secondary-button" disabled={disabled || preview.isFetching} onClick={() => {
          setCustomerNameMode(null);
          startEditing();
        }}><Pencil size={15} />Edit Struk Utama</button>}
        {preview.data && !preview.isError && !["VOIDED", "REFUNDED"].includes(preview.data.status) &&
          <button type="button" className="sj-primary-button" disabled={disabled || preview.isFetching} onClick={onPrint}><Printer size={15} />Cetak Invoice</button>}
      </div>}
    </div>
    {draft ? <div className="mt-4 space-y-4">
      <fieldset disabled={saving || disabled} className="space-y-4">
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <ReceiptCustomerNameField
            value={draft.customerName}
            onChange={customerName => {
              if (customerName !== draft.customerName) updateDraft({ customerName });
            }}
            mode={customerNameMode}
            onModeChange={setCustomerNameMode}
            canSearch={canPerform("customer", "read")}
            onCreate={canPerform("customer", "create") ? createReceiptCustomer : undefined}
            readOnly={customerNameLocked}
            disabled={saving || disabled || createCustomer.isPending}
          />
          <label className="grid gap-1 text-sm font-medium">Nama sales
            <input className={fieldClass} value={draft.salesName} maxLength={200} onChange={event => updateDraft({ salesName: event.target.value })} />
          </label>
        </div>
        <label className="grid gap-1 text-sm font-medium">Catatan struk
          <textarea className={fieldClass} value={draft.note} maxLength={2000} onChange={event => updateDraft({ note: event.target.value })} />
        </label>
        <TransactionCartEditor items={draft.items} editableDetails allowProductReplacement onChange={items => updateDraft({ items })} />
        <details>
          <summary className="cursor-pointer text-sm font-semibold">Nama barang pada struk</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {draft.items.map((item, index) => <label key={item.sourceItemId ?? index} className="grid gap-1 text-sm">{item.productName}
              <input className={fieldClass} value={item.documentName ?? ""} placeholder="Ikuti nama barang" maxLength={300} onChange={event => {
                const name = event.target.value;
                updateDraft({ items: draft.items.map((row, rowIndex) => rowIndex === index ? { ...row, documentName: name } : row) });
              }} />
            </label>)}
          </div>
        </details>
      </fieldset>
      {affected && <div className="rounded-md border border-surface-200 bg-surface-50 p-3 text-sm" aria-live="polite">
        <p className="font-semibold">Surat Jalan yang ikut berubah</p>
        <ul className="mt-1 list-inside list-disc">
          {affected.map(document => <li key={document.id}>{document.number}{document.status === "CONFIRMED" ? " · Disetujui" : " · Menunggu persetujuan"}{document.cancelled ? " · Akan dibatalkan" : ""}</li>)}
        </ul>
      </div>}
      {message && <p role="alert" className="sj-error">{message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="sj-secondary-button" disabled={saving || disabled || createCustomer.isPending} onClick={() => {
          setDraft(null);
          setAffected(null);
          setMessage("");
          onDirtyChange(false);
        }}>Batal edit</button>
        <button type="button" className="sj-primary-button" disabled={saving || disabled || customerNameMode === "create" || createCustomer.isPending} onClick={() => void submit()}>
          {saving ? "Memproses…" : affected ? "Simpan dan perbarui Surat Jalan" : "Simpan perubahan"}
        </button>
      </div>
    </div> : <div className="mt-4">
      {preview.isPending ? <p role="status">Memuat pratinjau nota…</p>
        : preview.isError ? <div role="alert" className="space-y-2">
          <p>Pratinjau nota belum dapat dimuat.</p>
          <button type="button" className="sj-secondary-button" disabled={disabled || preview.isFetching} onClick={() => void preview.refetch()}>Coba lagi</button>
        </div>
        : <RegularReceiptPreview transaction={preview.data} printId="print-main-receipt" />}
    </div>}
  </section>;
}
