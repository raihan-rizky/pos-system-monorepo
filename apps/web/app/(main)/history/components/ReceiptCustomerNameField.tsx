import { useId, useRef, useState, type FormEvent } from "react";
import { useDebounce } from "@/hooks/useDebounce";
import { useCustomers, type CreateCustomerInput } from "@/hooks/useCustomers";

export type ReceiptCustomerNameMode = "search" | "create" | null;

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
const ACTION_CLASS = "min-h-10 rounded-lg px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-60";

export function ReceiptCustomerNameField({
  value, onChange, mode, onModeChange, canSearch, onCreate, readOnly, disabled,
}: ReceiptCustomerNameFieldProps) {
  const id = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [createError, setCreateError] = useState("");
  const searching = !readOnly && canSearch && mode === "search";
  const creating = !readOnly && Boolean(onCreate) && mode === "create";
  const query = useDebounce(search.trim(), 300);
  const customers = useCustomers({ search: query, limit: 20, enabled: searching });
  const waitingForSearch = search.trim() !== query || customers.isPending || customers.isPlaceholderData;

  function selectName(name: string) {
    onChange(name);
    onModeChange(null);
    nameInput.current?.focus();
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
    <div className="space-y-2">
      <label htmlFor={id} className="block text-xs font-semibold text-surface-600">Nama pelanggan di nota</label>
      <input
        ref={nameInput}
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        readOnly={readOnly || creating}
        disabled={disabled && !creating}
        aria-describedby={readOnly ? `${id}-locked` : undefined}
        placeholder="Nama pelanggan"
        className={INPUT_CLASS}
      />
      {readOnly && (
        <p id={`${id}-locked`} className="text-xs text-surface-600">Piutang nota lama ini masih terhubung lewat nama pelanggan.</p>
      )}
      {!readOnly && (canSearch || onCreate) && (
        <div className="flex flex-wrap gap-2">
          {canSearch && (
            <button type="button" className={ACTION_CLASS} aria-expanded={searching} disabled={disabled}
              onClick={() => onModeChange(searching ? null : "search")}>
              Pilih pelanggan terdaftar
            </button>
          )}
          {onCreate && (
            <button type="button" className={ACTION_CLASS} aria-expanded={creating} disabled={disabled}
              onClick={() => {
                setCreateError("");
                onModeChange(creating ? null : "create");
              }}>
              Tambah pelanggan baru
            </button>
          )}
        </div>
      )}
      {searching && (
        <div className="rounded-xl border border-surface-200 p-3">
          <label htmlFor={`${id}-search`} className="sr-only">Cari pelanggan terdaftar</label>
          <input id={`${id}-search`} type="search" autoFocus className={INPUT_CLASS} value={search} disabled={disabled}
            onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama, WhatsApp, atau perusahaan" />
          {waitingForSearch ? (
            <p role="status" className="pt-2 text-sm text-surface-600">Memuat pelanggan…</p>
          ) : customers.isError ? (
            <div className="flex flex-wrap items-center gap-2 pt-2 text-sm">
              <p role="status">Daftar pelanggan gagal dimuat.</p>
              <button type="button" className={ACTION_CLASS} onClick={() => void customers.refetch()}>Coba lagi</button>
            </div>
          ) : customers.data?.data.length ? (
            <ul className="mt-2 max-h-40 overflow-y-auto">
              {customers.data.data.map((customer) => (
                <li key={customer.id}>
                  <button type="button" disabled={disabled} onClick={() => selectName(customer.name)}
                    className="min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500">
                    <span className="block font-semibold">{customer.name}</span>
                    <span className="block text-xs text-surface-600">{[customer.phone, customer.company].filter(Boolean).join(" · ")}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="pt-2 text-sm text-surface-600">Tidak ada pelanggan yang cocok.</p>
          )}
        </div>
      )}
      {creating && (
        <form onSubmit={saveCustomer} className="space-y-2 rounded-xl border border-surface-200 p-3">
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
            <button type="button" disabled={disabled} className={ACTION_CLASS} onClick={() => selectName(value)}>
              Batal tambah
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
