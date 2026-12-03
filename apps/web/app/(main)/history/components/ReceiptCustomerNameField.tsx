import { ChevronDown, Pencil, Plus, User } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRole } from "@/components/providers/RoleProvider";
import { GENERAL_CUSTOMER_NAME } from "@/features/pos-checkout/customer-selection";
import { formatRupiah } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import { useCustomers, type CreateCustomerInput } from "@/hooks/useCustomers";

export type ReceiptCustomerNameMode = "search" | "manual" | "create" | null;

interface ReceiptCustomerNameFieldProps {
  value: string;
  onChange: (name: string) => void;
  mode: ReceiptCustomerNameMode;
  onModeChange: (mode: ReceiptCustomerNameMode) => void;
  canSearch: boolean;
  onCreate?: (input: CreateCustomerInput) => Promise<{ name: string }>;
  readOnly: boolean;
  disabled: boolean;
}

const INPUT_CLASS = "w-full rounded-xl border border-surface-200 bg-surface-50 px-3.5 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30";
const ROW_CLASS = "flex min-h-11 w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-surface-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500";
const ICON_CLASS = "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-brand-700";
const ACTION_CLASS = "min-h-10 rounded-lg px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-60";

export function ReceiptCustomerNameField({
  value, onChange, mode, onModeChange, canSearch, onCreate, readOnly, disabled,
}: ReceiptCustomerNameFieldProps) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { canPerform } = useRole();
  const canSeeDebt = canPerform("customer.receivable", "read");
  const [search, setSearch] = useState("");
  const [createError, setCreateError] = useState("");
  const expanded = !readOnly && mode !== null;
  const searching = expanded && mode === "search";
  const creating = expanded && Boolean(onCreate) && mode === "create";
  const manual = expanded && mode === "manual";
  const isGeneral = !value.trim() || value.trim() === GENERAL_CUSTOMER_NAME;
  const query = useDebounce(search.trim(), 300);
  const customers = useCustomers({ search: query, limit: 20, enabled: canSearch && searching });
  const waitingForSearch = search.trim() !== query || customers.isPending || customers.isPlaceholderData;

  useEffect(() => {
    if (!searching || disabled) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        onModeChange(null);
        setSearch("");
      }
    };
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [disabled, onModeChange, searching]);

  function closePicker() {
    onModeChange(null);
    setSearch("");
    requestAnimationFrame(() => trigger.current?.focus());
  }

  function selectName(name: string) {
    onChange(name);
    closePicker();
  }

  async function saveCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onCreate || disabled) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    if (!name) {
      setCreateError("Isi nama pelanggan terlebih dahulu.");
      return;
    }
    const phone = String(data.get("phone") ?? "").trim();
    setCreateError("");
    try {
      const customer = await onCreate({ name, phone: phone || undefined });
      selectName(customer.name);
    } catch (error: unknown) {
      const status = (error as { status?: number } | null)?.status;
      const message = status === 409 && error instanceof Error ? error.message : "Gagal menyimpan pelanggan baru. Silakan coba lagi.";
      setCreateError(status === 403 ? "Anda tidak memiliki izin menambah pelanggan." : message);
    }
  }

  return (
    <div ref={root} className="min-w-0 space-y-1.5" onKeyDown={event => {
      if (event.key !== "Escape" || !expanded) return;
      event.stopPropagation();
      if (!disabled) closePicker();
    }}>
      <label id={`${id}-label`} htmlFor={id} className="block text-sm font-medium text-surface-700">
        Nama pelanggan di nota
      </label>
      <button
        ref={trigger}
        id={id}
        type="button"
        aria-labelledby={`${id}-label`}
        aria-expanded={expanded}
        aria-controls={expanded ? `${id}-picker` : undefined}
        aria-describedby={readOnly ? `${id}-locked` : undefined}
        disabled={readOnly || disabled}
        onClick={() => expanded ? closePicker() : onModeChange("search")}
        className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border bg-white px-3 py-2.5 text-left text-surface-900 hover:border-surface-300 focus:outline-none focus:ring-2 focus:ring-brand-400 disabled:cursor-not-allowed disabled:bg-surface-50 ${expanded ? "border-brand-400 ring-2 ring-brand-400" : "border-surface-200"}`}
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{isGeneral ? GENERAL_CUSTOMER_NAME : value}</span>
          <span className="block text-xs text-surface-500">Nama yang ditampilkan di nota</span>
        </span>
        <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-surface-500 ${expanded ? "rotate-180" : ""}`} />
      </button>
      {readOnly && <p id={`${id}-locked`} className="text-xs text-surface-600">Piutang nota lama ini masih terhubung lewat nama pelanggan.</p>}
      {expanded && (
        <div id={`${id}-picker`} className="overflow-hidden rounded-xl border border-surface-200 bg-white shadow-md">
          {searching && (
            <>
              <button type="button" disabled={disabled} onClick={() => selectName(isGeneral ? value : "")}
                className={`${ROW_CLASS} ${isGeneral ? "bg-brand-50 text-brand-900 hover:bg-brand-50" : ""}`}>
                <span className={ICON_CLASS}><User size={18} aria-hidden="true" /></span>
                <span>
                  <span className="block font-bold">{GENERAL_CUSTOMER_NAME}</span>
                  <span className="block text-xs text-surface-500">Pilihan cepat untuk pelanggan walk-in</span>
                </span>
              </button>
              {canSearch && (
                <>
                  <div className="border-t border-surface-100 p-2">
                    <label htmlFor={`${id}-search`} className="sr-only">Cari pelanggan terdaftar</label>
                    <input id={`${id}-search`} type="search" autoFocus className={INPUT_CLASS} value={search} disabled={disabled}
                      onChange={event => setSearch(event.target.value)} placeholder="Cari nama, WhatsApp, perusahaan..." />
                  </div>
                  <div className="max-h-60 overflow-y-auto border-t border-surface-100">
                    {waitingForSearch ? <p role="status" className="p-3 text-sm text-surface-600">Memuat pelanggan…</p>
                      : customers.isError ? (
                        <div className="flex flex-wrap items-center gap-2 p-3 text-sm">
                          <p role="status">Daftar pelanggan gagal dimuat.</p>
                          <button type="button" disabled={disabled} className={ACTION_CLASS} onClick={() => void customers.refetch()}>Coba lagi</button>
                        </div>
                      ) : customers.data?.data.length ? (
                        <ul>
                          {customers.data.data.map(customer => (
                            <li key={customer.id}>
                              <button type="button" disabled={disabled} onClick={() => selectName(customer.name)}
                                className={`${ROW_CLASS} justify-between ${value === customer.name ? "bg-brand-50" : ""}`}>
                                <span className="min-w-0">
                                  <span className="block truncate font-semibold">{customer.name}</span>
                                  <span className="block truncate text-xs text-surface-500">{customer.phone || customer.company || customer.email || "Tanpa kontak"}</span>
                                </span>
                                <span className="flex shrink-0 items-center gap-2">
                                  {canSeeDebt && Number(customer.totalDebt) > 0 &&
                                    <span className="rounded-md bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">{formatRupiah(Number(customer.totalDebt))}</span>}
                                  {customer.type &&
                                    <span className="rounded-md bg-surface-100 px-2 py-0.5 text-[11px] font-bold text-surface-700">{customer.type}</span>}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : <p role="status" className="p-3 text-sm text-surface-600">Tidak ada pelanggan yang cocok.</p>}
                  </div>
                </>
              )}
              {onCreate && (
                <button type="button" disabled={disabled} className={`${ROW_CLASS} border-t border-surface-100 font-semibold text-brand-700`} onClick={() => {
                  setCreateError("");
                  onModeChange("create");
                }}>
                  <span className={ICON_CLASS}><Plus size={18} aria-hidden="true" /></span>
                  Tambah pelanggan baru
                </button>
              )}
              <button type="button" disabled={disabled} className={`${ROW_CLASS} border-t border-surface-100 font-semibold text-brand-700`}
                onClick={() => onModeChange("manual")}>
                <span className={ICON_CLASS}><Pencil size={18} aria-hidden="true" /></span>
                Ketik nama di nota
              </button>
            </>
          )}
          {manual && (
            <div className="space-y-2 p-3">
              <label htmlFor={`${id}-manual`} className="block text-sm font-medium text-surface-700">Ketik nama di nota</label>
              <input id={`${id}-manual`} autoFocus value={value} maxLength={200} disabled={disabled}
                className={INPUT_CLASS} onChange={event => onChange(event.target.value)} onKeyDown={event => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  closePicker();
                }} />
              <button type="button" className={ACTION_CLASS} disabled={disabled} onClick={closePicker}>Gunakan nama ini</button>
            </div>
          )}
          {creating && (
            <form onSubmit={saveCustomer} className="space-y-2 p-3">
              <label htmlFor={`${id}-new`} className="block text-xs font-semibold text-surface-600">Nama pelanggan baru</label>
              <input id={`${id}-new`} name="name" required maxLength={100} autoFocus defaultValue={search.trim()}
                disabled={disabled} className={INPUT_CLASS} />
              <label htmlFor={`${id}-phone`} className="block text-xs font-semibold text-surface-600">No. WhatsApp (opsional)</label>
              <input id={`${id}-phone`} name="phone" type="tel" disabled={disabled} className={INPUT_CLASS} />
              {createError && <p role="alert" className="text-sm text-danger-600">{createError}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={disabled} className={ACTION_CLASS}>
                  {disabled ? "Menyimpan pelanggan…" : "Simpan pelanggan baru"}
                </button>
                <button type="button" disabled={disabled} className={ACTION_CLASS} onClick={closePicker}>Batal tambah</button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
