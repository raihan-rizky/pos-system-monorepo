"use client";

import { type FormEvent, type Ref, useRef, useState } from "react";
import { CalendarRange, ChevronDown, ListFilter, Search, UserRound } from "lucide-react";
import { Button } from "@pos/ui";
import { TRANSACTION_ACTIVITY_SOURCES, type TransactionActivityPage } from "../types";
import { activityDateLabel, activitySources } from "./activity-display";
import type { ActivityFilters } from "./useTransactionActivity";
import styles from "./TransactionActivityView.module.css";
import { RECEIPT_CHANGE_SECTIONS, RECEIPT_CHANGE_SECTION_LABELS } from "../../receipt-changes/lib/receipt-change-description";

type DateRange = Pick<ActivityFilters, "dateFrom" | "dateTo">;

export function activityRangeLabel({ dateFrom, dateTo }: DateRange) {
  if (dateFrom && dateTo) {
    const start = activityDateLabel(dateFrom);
    return dateFrom === dateTo ? start : `${start} – ${activityDateLabel(dateTo)}`;
  }
  if (dateFrom) return `Mulai ${activityDateLabel(dateFrom)}`;
  if (dateTo) return `Sampai ${activityDateLabel(dateTo)}`;
  return "";
}

const control = "h-11 w-full min-w-0 rounded-xl border border-surface-200 bg-surface-50 text-base text-surface-900 placeholder:text-surface-600 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 sm:text-sm";
const controlIcon = "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-surface-500";

function ActivityDateRange({
  value,
  today,
  onChange,
}: {
  value: DateRange;
  today: string;
  onChange: (next: DateRange) => void;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const toInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  const [invalid, setInvalid] = useState(false);

  function close() {
    if (details.current) details.current.open = false;
    trigger.current?.focus();
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo) {
      setInvalid(true);
      toInput.current?.focus();
      return;
    }
    onChange(draft);
    close();
  }

  return (
    <details
      ref={details}
      className={`relative min-w-0 ${styles.rangeControl}`}
      onToggle={(event) => {
        if (event.currentTarget.open) {
          setDraft(value);
          setInvalid(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && event.currentTarget.open) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <summary
        ref={trigger}
        className={`${control} flex w-fit cursor-pointer items-center gap-2 px-3 font-semibold`}
      >
        <CalendarRange className="h-4 w-4 text-surface-500" aria-hidden="true" />
        Rentang tanggal
        <ChevronDown className="h-4 w-4 text-surface-500" aria-hidden="true" />
      </summary>
      <form
        onSubmit={apply}
        className={`${styles.rangePanel} space-y-3 rounded-xl border border-surface-200 bg-white p-3 shadow-lg`}
        aria-label="Pilih rentang tanggal WIB"
      >
        <label className="block text-sm font-semibold text-surface-700">
          Dari
          <input
            type="date"
            max={today}
            value={draft.dateFrom}
            onChange={(event) => {
              setDraft({ ...draft, dateFrom: event.target.value });
              setInvalid(false);
            }}
            className={`${control} mt-1 px-2`}
          />
        </label>
        <label className="block text-sm font-semibold text-surface-700">
          Sampai
          <input
            ref={toInput}
            type="date"
            max={today}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? "activity-date-error" : undefined}
            value={draft.dateTo}
            onChange={(event) => {
              setDraft({ ...draft, dateTo: event.target.value });
              setInvalid(false);
            }}
            className={`${control} mt-1 px-2`}
          />
        </label>
        {invalid && (
          <p id="activity-date-error" role="alert" className="text-xs text-red-700">
            Tanggal akhir harus sama atau setelah tanggal mulai.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              onChange({ dateFrom: "", dateTo: "" });
              close();
            }}
          >
            Hapus rentang
          </Button>
          <Button type="submit" size="sm">Terapkan</Button>
        </div>
      </form>
    </details>
  );
}

export function ActivityFilterBar({
  filters, kinds, today, searchRef, onChange, canViewReceiptChanges = false,
}: {
  filters: ActivityFilters;
  kinds?: TransactionActivityPage["kinds"];
  today: string;
  searchRef: Ref<HTMLInputElement>;
  onChange: (next: Partial<ActivityFilters>, debounce?: boolean) => void;
  canViewReceiptChanges?: boolean;
}) {
  const kindValue = filters.kind ? `${filters.source}:${filters.kind}` : filters.source;
  const kindsByValue = new Map(kinds?.map((option) => [`${option.source}:${option.kind}`, option]));
  return (
    <div className={styles.toolbar}>
      <label className={`relative min-w-0 ${styles.searchControl}`}>
        <Search className={controlIcon} aria-hidden="true" />
        <input
          ref={searchRef}
          type="search"
          aria-label="Cari nomor invoice"
          placeholder="Cari nomor invoice…"
          maxLength={80}
          value={filters.search}
          onChange={(event) => onChange({ search: event.target.value }, true)}
          className={`${control} pl-9 pr-3`}
        />
      </label>
      <label className="relative min-w-0">
        <ListFilter className={controlIcon} aria-hidden="true" />
        <select
          aria-label="Jenis aktivitas"
          value={kindValue}
          onChange={(event) => {
            const selected = kindsByValue.get(event.target.value);
            onChange({ source: selected?.source ?? event.target.value, kind: selected?.kind ?? "" });
          }}
          className={`${control} appearance-none pl-9 pr-7`}
        >
          <option value="">Semua jenis</option>
          {TRANSACTION_ACTIVITY_SOURCES.filter(source => source !== "receipt_change" || canViewReceiptChanges).map((source) => (
            <optgroup key={source} label={activitySources[source].label}>
              <option value={source}>Semua {activitySources[source].label.toLowerCase()}</option>
              {Array.from(kindsByValue).filter(([, option]) => option.source === source).map(([value, { label }]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-surface-500" aria-hidden="true" />
      </label>
      <label className="relative min-w-0">
        <UserRound className={controlIcon} aria-hidden="true" />
        <input
          type="search"
          aria-label="Pelaku aktivitas"
          placeholder="Cari pelaku…"
          maxLength={80}
          value={filters.actor}
          onChange={(event) => onChange({ actor: event.target.value }, true)}
          className={`${control} pl-9 pr-3`}
        />
      </label>
      <ActivityDateRange value={filters} today={today} onChange={onChange} />
      {canViewReceiptChanges && filters.source === "receipt_change" && <label className="min-w-0 text-xs font-medium text-surface-700">
        Bagian yang berubah
        <select aria-label="Bagian nota yang berubah" value={filters.section ?? ""} onChange={event => onChange({section: event.target.value})} className={`${control} mt-1 px-3`}>
          <option value="">Semua bagian nota</option>
          {RECEIPT_CHANGE_SECTIONS.map(section => <option key={section} value={section}>{RECEIPT_CHANGE_SECTION_LABELS[section]}</option>)}
        </select>
      </label>}
    </div>
  );
}
