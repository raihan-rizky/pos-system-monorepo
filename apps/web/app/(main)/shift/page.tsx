"use client";

import React, { useState, useCallback } from "react";
import { Button } from "@pos/ui";
import {
  useShiftHistory,
  useActiveShift,
  useShiftSummary,
  useCloseShiftSummary,
  CashierShift,
} from "@/hooks/useShift";
import { formatRupiah, formatDate } from "@/lib/utils";
import { useRole } from "@/components/providers/RoleProvider";
import { useAssistantModalAction } from "@/features/ai-assistant/hooks/useAssistantModalAction";
import { EditShiftModal } from "@/components/EditShiftModal";
import { OpenShiftModal } from "@/components/OpenShiftModal";
import { CloseShiftModal } from "@/components/CloseShiftModal";
import { StatTile } from "@/features/dashboard/components/StatTile";
import { SectionCard } from "@/features/dashboard/components/SectionCard";
import { shouldShowUpdateAction } from "@/features/rbac/helpers/rbac-ui";
import { formatEffectiveDuration, getEffectiveDurationSeconds } from "@/lib/shift/shift-pause";
import {
  Wallet,
  Clock,
  Receipt,
  Edit2,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  MinusCircle,
} from "lucide-react";

// ─── Sort types ──────────────────────────────────────────────────────────────
type SortField =
  | "openedAt"
  | "closedAt"
  | "openingBalance"
  | "closingBalance"
  | "expectedBalance"
  | "discrepancy";

// ─── Active Shift Dashboard ──────────────────────────────────────────────────
function ActiveShiftPanel({
  shift,
  onCloseShift,
}: {
  shift: CashierShift;
  onCloseShift?: () => void;
}) {
  const { data: summary, isLoading, isError, refetch } = useCloseShiftSummary(
    shift.id,
    !shift.isLocalOnly && !!onCloseShift,
  );
  const totalCash = summary?.totalCashTransactions ?? null;
  const expectedBalance = summary?.expectedBalance ?? null;
  const uptime = useUptime(shift);
  const status = shift.isLocalOnly ? "Shift aktif offline" : shift.pausedAt ? "Shift dijeda" : "Shift aktif";

  return (
    <section
      aria-labelledby="shift-active-heading"
      className="grid overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
    >
      <div className="flex min-w-0 flex-col justify-between gap-6 border-t-4 border-brand-400 bg-surface-900 px-5 py-5 text-white sm:px-6 sm:py-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 id="shift-active-heading" className="inline-flex items-center gap-2 text-sm font-semibold text-surface-100">
            <span
              aria-hidden="true"
              className={shift.pausedAt || shift.isLocalOnly ? "h-2 w-2 rounded-full bg-amber-400" : "h-2 w-2 rounded-full bg-brand-400"}
            />
            {status}
          </h2>
          <span className="inline-flex items-center gap-1.5 font-mono text-sm tabular-nums text-surface-200" aria-label={uptime ? "Durasi " + uptime : "Durasi"}>
            <Clock className="h-4 w-4" aria-hidden="true" />
            {uptime || "—"}
          </span>
        </div>
        <dl aria-busy={isLoading}>
          <dt className="text-sm font-medium text-surface-200">Saldo perkiraan</dt>
          <dd className="mt-1 break-words font-mono text-3xl font-bold leading-tight tracking-tight tabular-nums sm:text-4xl">
            {expectedBalance === null ? "—" : formatRupiah(expectedBalance)}
          </dd>
        </dl>
        <p className="min-w-0 text-sm text-surface-200">
          <span className="font-semibold text-white">{shift.cashier?.name || "Kasir"}</span>
          <span className="mx-2 text-surface-400" aria-hidden="true">·</span>
          Mulai <time dateTime={shift.openedAt}>{formatDate(shift.openedAt)}</time>
        </p>
      </div>
      <div className="flex min-w-0 flex-col justify-center gap-4 px-5 py-5 sm:px-6 sm:py-6">
        <dl className="space-y-3 border-b border-dashed border-surface-200 pb-4 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <dt className="text-surface-600">Modal awal</dt>
            <dd className="font-mono font-semibold tabular-nums text-surface-900">{formatRupiah(shift.openingBalance)}</dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <dt className="text-surface-600">Kas bersih masuk</dt>
            <dd className="font-mono font-semibold tabular-nums text-surface-900">
              {totalCash === null ? "—" : formatRupiah(totalCash)}
            </dd>
          </div>
        </dl>
        {shift.isLocalOnly && <p className="text-sm text-surface-600">Rekap kas tersedia setelah sinkronisasi.</p>}
        {isLoading && <p role="status" className="text-sm text-surface-600">Memuat rekap kas…</p>}
        {isError && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p role="status" className="text-surface-600">Rekap kas belum bisa dimuat.</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => void refetch()}>
              Muat ulang
            </Button>
          </div>
        )}
        {onCloseShift && (
          <Button type="button" variant="secondary" className="min-h-11 w-full sm:w-auto sm:self-end" onClick={onCloseShift}>
            Tutup Shift
          </Button>
        )}
      </div>
    </section>
  );
}

function useUptime(shift: CashierShift): string {
  const [uptime, setUptime] = useState<string>("");

  React.useEffect(() => {
    const update = () => {
      setUptime(formatEffectiveDuration(getEffectiveDurationSeconds(shift)));
    };
    update();
    const interval = setInterval(update, 60000);
    return () => clearInterval(interval);
  }, [shift]);

  return uptime;
}

function NoActiveShiftPanel({ onOpenShift }: { onOpenShift?: () => void }) {
  return (
    <section
      aria-labelledby="shift-closed-heading"
      className="flex flex-col gap-4 rounded-2xl border border-surface-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"
    >
      <div className="flex min-w-0 items-start gap-4">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
          <Wallet className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="shift-closed-heading" className="text-base font-bold text-surface-900">Belum ada shift aktif</h2>
          {onOpenShift && <p className="mt-1 text-sm text-surface-600">Siapkan uang modal di laci, lalu buka shift.</p>}
        </div>
      </div>
      {onOpenShift && <Button type="button" className="min-h-11" onClick={onOpenShift}>Buka Shift</Button>}
    </section>
  );
}

// ─── Summary Stats ───────────────────────────────────────────────────────────
function ShiftSummaryRow() {
  const { data, isLoading } = useShiftSummary();

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <StatTile
        label="Total Shift"
        value={isLoading ? "…" : String(data?.totalShifts ?? 0)}
        hint={
          data
            ? `${data.openShifts} aktif · ${data.totalShifts - data.openShifts} selesai`
            : undefined
        }
        tone="neutral"
        icon={<Receipt className="h-4 w-4" />}
        loading={isLoading}
      />
      <StatTile
        label="Total Selisih"
        value={
          isLoading
            ? "…"
            : data
              ? `${data.totalDiscrepancy > 0 ? "+" : ""}${formatRupiah(data.totalDiscrepancy)}`
              : "—"
        }
        hint={
          !isLoading && data
            ? data.totalDiscrepancy === 0
              ? "Sempurna"
              : data.totalDiscrepancy < 0
                ? "Kas kurang"
                : "Kas lebih"
            : undefined
        }
        tone={
          !isLoading && data
            ? data.totalDiscrepancy === 0
              ? "success"
              : data.totalDiscrepancy < 0
                ? "danger"
                : "warning"
            : "neutral"
        }
        icon={<AlertTriangle className="h-4 w-4" />}
        loading={isLoading}
      />
      <StatTile
        label="Rata-rata Durasi"
        value={isLoading ? "…" : formatDuration(data?.avgDurationMinutes ?? null)}
        tone="brand"
        icon={<Clock className="h-4 w-4" />}
        loading={isLoading}
      />
    </div>
  );
}

function formatDuration(minutes: number | null): string {
  if (minutes === null) return "—";
  if (minutes < 60) return `${minutes} mnt`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hrs}j ${mins}m`;
}

// ─── Sortable Table ──────────────────────────────────────────────────────────
interface ColumnDef {
  field: SortField;
  label: string;
  sortable: boolean;
  align?: "left" | "right" | "center";
}

const COLUMNS: ColumnDef[] = [
  { field: "openedAt", label: "Waktu Mulai", sortable: true },
  { field: "closedAt", label: "Waktu Selesai", sortable: true },
  { field: "openingBalance", label: "Modal awal", sortable: true, align: "right" },
  { field: "expectedBalance", label: "Saldo perkiraan", sortable: true, align: "right" },
  { field: "closingBalance", label: "Uang fisik", sortable: true, align: "right" },
  { field: "discrepancy", label: "Selisih", sortable: true, align: "right" },
  { field: "openedAt", label: "Kasir", sortable: false },
  { field: "openedAt", label: "Catatan", sortable: false },
  { field: "openedAt", label: "Status", sortable: false, align: "center" },
];

function SortIcon({
  field,
  sortBy,
  sortOrder,
}: {
  field: SortField;
  sortBy: SortField;
  sortOrder: "asc" | "desc";
}) {
  if (field !== sortBy)
    return <ArrowUpDown className="h-3 w-3 opacity-30" aria-hidden="true" />;
  return sortOrder === "asc" ? (
    <ArrowUp className="h-3 w-3 text-brand-600" aria-hidden="true" />
  ) : (
    <ArrowDown className="h-3 w-3 text-brand-600" aria-hidden="true" />
  );
}

function DiscrepancyBadge({ value }: { value: number }) {
  if (value === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-success-600 font-extrabold">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        {formatRupiah(value)}
      </span>
    );
  }
  if (value < 0) {
    return (
      <span className="inline-flex items-center gap-1 text-danger-600 font-extrabold">
        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
        {formatRupiah(value)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-amber-600 font-extrabold">
      <MinusCircle className="h-3.5 w-3.5" aria-hidden="true" />
      +{formatRupiah(value)}
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  const isOpen = status === "OPEN";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider ${
        isOpen
          ? "bg-brand-50 text-brand-700 border border-brand-200"
          : "bg-surface-100 text-surface-600 border border-surface-200"
      }`}
    >
      {isOpen && (
        <span
          className="relative flex h-1.5 w-1.5"
          aria-hidden="true"
        >
          <span className="absolute inline-flex h-full w-full rounded-full bg-brand-400 opacity-75 motion-safe:animate-ping" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-brand-500" />
        </span>
      )}
      {status}
    </span>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────
export default function ShiftHistoryPage() {
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<SortField>("openedAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const { data: result, isLoading } = useShiftHistory(page, 10, sortBy, sortOrder);
  const {
    data: activeShift,
    isLoading: activeShiftLoading,
    isError: activeShiftError,
    refetch: refetchActiveShift,
  } = useActiveShift();
  const { canPerform } = useRole();
  const canOpenShift = canPerform("shift", "create");
  const canUpdateShifts = shouldShowUpdateAction("shift", canPerform);

  const [editOpen, setEditOpen] = useState(false);
  const [selectedShift, setSelectedShift] = useState<CashierShift | null>(null);
  const [openShiftModalOpen, setOpenShiftModalOpen] = useState(false);
  const [closeShiftModalOpen, setCloseShiftModalOpen] = useState(false);

  const openShiftFromAssistant = useCallback(() => {
    if (!activeShift) setOpenShiftModalOpen(true);
  }, [activeShift]);
  useAssistantModalAction("shift-open", openShiftFromAssistant);

  const shifts = result?.data ?? [];
  const total = result?.pagination.total ?? 0;
  const totalPages = result?.pagination.totalPages ?? 1;
  const startItem = total === 0 ? 0 : (page - 1) * 10 + 1;
  const endItem = Math.min(page * 10, total);

  const handleSortClick = useCallback((field: SortField) => {
    if (sortBy === field) {
      setSortOrder((order) => order === "asc" ? "desc" : "asc");
    } else {
      setSortBy(field);
      setSortOrder("desc");
    }
    setPage(1);
  }, [sortBy]);

  const handleEditShift = useCallback((shift: CashierShift) => {
    setSelectedShift(shift);
    setEditOpen(true);
  }, []);

  return (
    <>
      <main className="min-w-0 flex-1 overflow-y-auto bg-surface-50/70">
        <div className="mx-auto max-w-[90rem] space-y-5 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
          <header className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-brand-100 bg-brand-50 text-brand-700">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </span>
            <h1 className="text-xl font-extrabold tracking-tight text-surface-900 sm:text-2xl">Riwayat Shift Kasir</h1>
          </header>

          {activeShift ? (
            <ActiveShiftPanel
              shift={activeShift}
              onCloseShift={canUpdateShifts ? () => setCloseShiftModalOpen(true) : undefined}
            />
          ) : activeShiftLoading ? (
            <p role="status" className="rounded-2xl border border-surface-200 bg-white p-5 text-sm text-surface-600">Memuat status shift…</p>
          ) : activeShiftError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-200 bg-white p-5">
              <p role="status" className="text-sm text-surface-600">Status shift belum bisa dimuat.</p>
              <Button type="button" variant="secondary" onClick={() => void refetchActiveShift()}>Muat ulang</Button>
            </div>
          ) : (
            <NoActiveShiftPanel onOpenShift={canOpenShift ? () => setOpenShiftModalOpen(true) : undefined} />
          )}

          {/* Summary stats */}
          <ShiftSummaryRow />

          {/* History table */}
          <SectionCard
            title="Riwayat Shift"
            subtitle={`${total} shift tercatat`}
            accent="brand"
            icon={<Receipt className="h-4 w-4" />}
            bodyClassName="px-0 py-0"
          >
            {isLoading ? (
              <div className="flex items-center justify-center py-12 text-surface-400 font-medium">
                Memuat data shift…
              </div>
            ) : shifts.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-surface-400">
                <Wallet className="h-10 w-10 mb-3 opacity-30" aria-hidden="true" />
                <p className="font-medium text-surface-600">Belum ada riwayat shift.</p>
              </div>
            ) : (
              <>
                <div
                  role="region"
                  aria-label="Tabel riwayat shift"
                  tabIndex={0}
                  className="hidden overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 lg:block"
                >
                  <table className="w-full text-left text-sm border-collapse">
                    <caption className="sr-only">Saldo laci, selisih, dan durasi setiap shift</caption>
                    <thead>
                      <tr className="border-b border-surface-200 bg-surface-50/80 text-surface-600">
                        {COLUMNS.map(({ field, label, sortable, align }) => sortable ? (
                          <SortableTh key={label} field={field} sortBy={sortBy} sortOrder={sortOrder} onSort={handleSortClick} align={align}>
                            {label}
                          </SortableTh>
                        ) : (
                          <th
                            key={label}
                            scope="col"
                            className={`px-5 py-3.5 font-semibold ${align === "center" ? "text-center" : ""}`}
                          >
                            {label}
                          </th>
                        ))}
                        {canUpdateShifts && (
                          <th scope="col" className="px-5 py-3.5 text-center font-semibold text-surface-600">
                            Aksi
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-100">
                      {shifts.map((shift) => (
                        <tr
                          key={shift.id}
                          className="hover:bg-surface-50/60 transition-colors duration-150"
                        >
                          <td className="py-3.5 px-5 text-surface-900 tabular-nums whitespace-nowrap">
                            <time dateTime={shift.openedAt}>{formatDate(shift.openedAt)}</time>
                          </td>
                          <td className="py-3.5 px-5 text-surface-500 tabular-nums whitespace-nowrap">
                            {shift.closedAt ? (
                              <>
                                <time dateTime={shift.closedAt}>{formatDate(shift.closedAt)}</time>
                                <span className="mt-0.5 block text-xs font-medium text-surface-600">
                                  {formatEffectiveDuration(getEffectiveDurationSeconds(shift))}
                                </span>
                              </>
                            ) : "—"}
                          </td>
                          <td className="py-3.5 px-5 text-right font-bold text-surface-900 tabular-nums">
                            {formatRupiah(shift.openingBalance)}
                          </td>
                          <td className="py-3.5 px-5 text-right font-bold text-surface-700 tabular-nums">
                            {shift.expectedBalance != null
                              ? formatRupiah(shift.expectedBalance)
                              : "—"}
                          </td>
                          <td className="py-3.5 px-5 text-right font-bold text-surface-900 tabular-nums">
                            {shift.closingBalance != null
                              ? formatRupiah(shift.closingBalance)
                              : "—"}
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            {shift.discrepancy != null ? (
                              <DiscrepancyBadge value={shift.discrepancy} />
                            ) : (
                              <span className="text-surface-400">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-5 font-medium text-surface-900 whitespace-nowrap">
                            {shift.cashier?.name || "Kasir"}
                          </td>
                          <td
                            className="py-3.5 px-5 text-surface-500 max-w-[140px] truncate"
                            title={shift.note || ""}
                          >
                            {shift.note || "—"}
                          </td>
                          <td className="py-3.5 px-5 text-center">
                            <StatusBadge status={shift.status} />
                          </td>
                          {canUpdateShifts && (
                            <td className="py-3.5 px-5 text-center">
                              <button
                                onClick={() => handleEditShift(shift)}
                                className="cursor-pointer rounded-lg p-2 text-surface-400 transition-colors duration-200 hover:bg-brand-50 hover:text-brand-600"
                                title="Ubah Shift"
                                aria-label={`Ubah shift ${shift.id}`}
                              >
                                <Edit2 className="h-4 w-4" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="lg:hidden">
                  <div className="flex flex-wrap items-end gap-2 border-b border-surface-100 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <label htmlFor="shift-history-sort" className="mb-1 block text-xs font-semibold text-surface-600">Urutkan</label>
                      <select
                        id="shift-history-sort"
                        value={sortBy}
                        onChange={(event) => handleSortClick(event.target.value as SortField)}
                        className="min-h-11 w-full rounded-xl border border-surface-200 bg-white px-3 text-sm text-surface-900 focus-visible:ring-2 focus-visible:ring-brand-400"
                      >
                        {COLUMNS.filter((column) => column.sortable).map(({ field, label }) => (
                          <option key={field} value={field}>{label}</option>
                        ))}
                      </select>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11"
                      aria-label={sortOrder === "asc" ? "Urutkan menurun" : "Urutkan menaik"}
                      onClick={() => handleSortClick(sortBy)}
                    >
                      {sortOrder === "asc" ? <ArrowUp className="h-4 w-4" aria-hidden="true" /> : <ArrowDown className="h-4 w-4" aria-hidden="true" />}
                    </Button>
                  </div>
                  <ul aria-label="Daftar shift" className="divide-y divide-surface-100">
                    {shifts.map((shift) => (
                      <li key={shift.id} className="space-y-3 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-surface-900">{shift.cashier?.name || "Kasir"}</p>
                            <p className="mt-0.5 text-xs text-surface-600">
                              Mulai <time dateTime={shift.openedAt}>{formatDate(shift.openedAt)}</time>
                            </p>
                            {shift.closedAt && (
                              <p className="text-xs text-surface-600">
                                Selesai <time dateTime={shift.closedAt}>{formatDate(shift.closedAt)}</time>
                                {" · "}{formatEffectiveDuration(getEffectiveDurationSeconds(shift))}
                              </p>
                            )}
                          </div>
                          <StatusBadge status={shift.status} />
                        </div>
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-surface-50 p-3 text-sm">
                          <div>
                            <dt className="text-xs text-surface-600">Modal awal</dt>
                            <dd className="mt-0.5 font-semibold tabular-nums text-surface-900">{formatRupiah(shift.openingBalance)}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-surface-600">Saldo perkiraan</dt>
                            <dd className="mt-0.5 font-semibold tabular-nums text-surface-900">
                              {shift.expectedBalance == null ? "—" : formatRupiah(shift.expectedBalance)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-surface-600">Uang fisik</dt>
                            <dd className="mt-0.5 font-semibold tabular-nums text-surface-900">
                              {shift.closingBalance == null ? "—" : formatRupiah(shift.closingBalance)}
                            </dd>
                          </div>
                          <div>
                            <dt className="mb-0.5 text-xs text-surface-600">Selisih</dt>
                            <dd>{shift.discrepancy == null ? "—" : <DiscrepancyBadge value={shift.discrepancy} />}</dd>
                          </div>
                        </dl>
                        {(shift.note || canUpdateShifts) && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {shift.note && <p className="min-w-0 break-words text-sm text-surface-600">{shift.note}</p>}
                            {canUpdateShifts && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="ml-auto min-h-11"
                                onClick={() => handleEditShift(shift)}
                              >
                                <Edit2 className="h-4 w-4" aria-hidden="true" />
                                Ubah Shift
                              </Button>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-100 px-4 py-3.5 sm:px-5">
                  <p className="text-sm text-surface-500">
                    Menampilkan{" "}
                    <span className="font-semibold text-surface-900">
                      {startItem}–{endItem}
                    </span>{" "}
                    dari{" "}
                    <span className="font-semibold text-surface-900">{total}</span>
                  </p>
                  <nav aria-label="Halaman riwayat shift" className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page <= 1}
                      className="cursor-pointer rounded-xl border border-surface-200 px-3 py-2 text-sm font-medium transition-colors duration-200 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Sebelumnya
                    </button>
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page >= totalPages}
                      className="cursor-pointer rounded-xl border border-surface-200 px-3 py-2 text-sm font-medium transition-colors duration-200 hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Berikutnya
                    </button>
                  </nav>
                </div>
              </>
            )}
          </SectionCard>
        </div>
      </main>

      {/* Modals */}
      <EditShiftModal
        open={editOpen && canUpdateShifts}
        onClose={() => {
          setEditOpen(false);
          setSelectedShift(null);
        }}
        shift={selectedShift}
      />
      <OpenShiftModal
        open={openShiftModalOpen && canOpenShift}
        onClose={() => setOpenShiftModalOpen(false)}
      />
      <CloseShiftModal
        open={closeShiftModalOpen && canUpdateShifts}
        onClose={() => setCloseShiftModalOpen(false)}
        shift={activeShift ?? null}
      />
    </>
  );
}

// ─── Sortable Table Header ───────────────────────────────────────────────────
function SortableTh({
  field,
  sortBy,
  sortOrder,
  onSort,
  children,
  align = "left",
}: {
  field: SortField;
  sortBy: SortField;
  sortOrder: "asc" | "desc";
  onSort: (field: SortField) => void;
  children: React.ReactNode;
  align?: "left" | "right" | "center";
}) {
  const alignClass = align === "right" ? "text-right" : align === "center" ? "text-center" : "";
  return (
    <th
      scope="col"
      className={`px-5 py-2 font-semibold ${alignClass}`}
      aria-sort={sortBy === field ? (sortOrder === "asc" ? "ascending" : "descending") : undefined}
    >
      <button
        type="button"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md text-inherit hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        onClick={() => onSort(field)}
      >
        {children}
        <span aria-hidden="true"><SortIcon field={field} sortBy={sortBy} sortOrder={sortOrder} /></span>
      </button>
    </th>
  );
}
