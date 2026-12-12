"use client";

import { useLayoutEffect, useRef } from "react";
import { ArrowRight, ChevronDown, ListTree, X } from "lucide-react";
import { Button } from "@pos/ui";
import type { TransactionActivityEvent } from "../types";
import { activityChangeLabel, activityDateKey, activityShortDateLabel, activitySources, activityTimeLabel } from "./activity-display";
import { ActivityListState } from "./ActivityListState";
import styles from "./TransactionActivityView.module.css";
import { ReceiptActivityDetails } from "./ReceiptActivityDetails";

export const timelineDesktopMedia = "(min-width: 1024px)";

export function ActivityTimeline({
  id, selection, entries, arrivals, loading, error, loadingMore, hasMore,
  onClose, onRetry, onMore, onOnlyInvoice, canViewReceiptChanges = false, returnTo, onPreview, suspended = false,
}: {
  id: string;
  selection: TransactionActivityEvent | null;
  entries: readonly TransactionActivityEvent[];
  arrivals: ReadonlySet<string>;
  loading: boolean;
  error: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  onClose: () => void;
  onRetry: () => void;
  onMore: () => void;
  onOnlyInvoice: (number: string) => void;
  canViewReceiptChanges?: boolean;
  returnTo?: string;
  onPreview?: (entry: TransactionActivityEvent) => void;
  suspended?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const selectedId = selection?.id;
  const invoiceNumber = selection?.invoiceNumber;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element || !selectedId || suspended) return;
    const desktop = window.matchMedia(timelineDesktopMedia);
    function show() {
      if (!element) return;
      if (element.open) element.close();
      if (desktop.matches) element.show();
      else element.showModal();
      closeButton.current?.focus({ preventScroll: true });
    }
    show();
    desktop.addEventListener("change", show);
    return () => {
      desktop.removeEventListener("change", show);
      if (element.open) element.close();
    };
  }, [selectedId, suspended]);

  return (
    <dialog
      ref={dialog}
      id={id}
      aria-labelledby={`${id}-title`}
      className={`${styles.timeline} rounded-2xl border border-surface-200 bg-white text-surface-900 shadow-sm`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.currentTarget.matches(":modal")) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-surface-200 bg-white py-1 pl-4 pr-2">
        <h2 id={`${id}-title`} className="flex items-center gap-2 text-sm font-bold">
          <ListTree className="h-4 w-4 text-brand-700" aria-hidden="true" />
          Timeline invoice
        </h2>
        <button
          ref={closeButton}
          type="button"
          aria-label="Tutup timeline"
          className="grid h-11 w-11 place-items-center rounded-lg text-surface-600 hover:bg-surface-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>
      {selection && (
        <>
          <div className="mx-3 mt-3 rounded-xl border border-brand-100 bg-brand-50 px-3 py-2.5">
            <h3 className="break-words font-mono text-sm font-bold text-brand-900">{invoiceNumber || "Invoice tanpa nomor"}</h3>
            {invoiceNumber && (
              <button
                type="button"
                onClick={() => onOnlyInvoice(invoiceNumber)}
                className="mt-1 rounded-md py-1 text-xs font-semibold text-brand-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
              >
                Hanya invoice ini
              </button>
            )}
          </div>
          {loading ? (
            <ActivityListState title="Memuat timeline…" loading />
          ) : entries.length === 0 ? (
            error
              ? <ActivityListState title="Timeline belum dapat dimuat" onRetry={onRetry} />
              : <ActivityListState title="Belum ada aktivitas invoice" />
          ) : (
            <>
              <ol className="space-y-1 p-3" aria-label="Aktivitas invoice, terbaru di atas">
                {entries.map((entry) => {
                  const { Icon, label } = activitySources[entry.source];
                  const chosen = entry.id === selection.id;
                  const previous = activityChangeLabel(entry.source, entry.previousValue);
                  const next = activityChangeLabel(entry.source, entry.nextValue);
                  return (
                    <li
                      key={entry.id}
                      data-source={entry.source}
                      data-arrival={arrivals.has(entry.id) || undefined}
                      aria-current={chosen || undefined}
                      className={`${styles.eventTone} ${styles.timelineItem} grid grid-cols-[1.75rem_minmax(0,1fr)] gap-2 rounded-lg border p-2 ${chosen ? "border-brand-200 bg-brand-50" : "border-transparent"}`}
                    >
                      <span className={`${styles.eventMark} z-[1] grid h-7 w-7 place-items-center rounded-lg`}>
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 space-y-1 break-words">
                        <p className="text-sm font-bold leading-snug text-surface-900">{entry.label}</p>
                        <time dateTime={entry.occurredAt} className="block text-xs text-surface-600">
                          {activityShortDateLabel(activityDateKey(entry.occurredAt))} · {activityTimeLabel(entry.occurredAt)} WIB
                        </time>
                        {entry.summary && <p className="text-xs leading-relaxed text-surface-700">{entry.summary}</p>}
                        {canViewReceiptChanges && entry.source === "receipt_change" && <ReceiptActivityDetails entry={entry} returnTo={returnTo} onPreview={onPreview} />}
                        {previous && next ? (
                          <div
                            role="group"
                            aria-label={`Dari ${previous} menjadi ${next}`}
                            className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-surface-700"
                          >
                            <span className="rounded-md bg-surface-100 px-1.5 py-0.5">{previous}</span>
                            <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="rounded-md bg-brand-100 px-1.5 py-0.5 text-brand-900">{next}</span>
                          </div>
                        ) : (previous || next) && (
                          <p className="text-xs text-surface-700">
                            {previous ? "Sebelumnya" : "Status baru"} <strong>{previous ?? next}</strong>
                          </p>
                        )}
                        <p className="text-xs leading-relaxed text-surface-600">
                          {entry.actorName} <span aria-hidden="true">·</span> {label}
                          {entry.invoiceNumber && entry.invoiceNumber !== invoiceNumber && (
                            <span className="font-mono"> <span aria-hidden="true">·</span> {entry.invoiceNumber}</span>
                          )}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {error && <ActivityListState title="Pembaruan timeline belum berhasil" compact onRetry={onRetry} />}
            </>
          )}
          {hasMore && !error && (
            <div className="flex justify-center px-3 pb-3">
              <Button type="button" size="sm" variant="secondary" disabled={loadingMore} onClick={onMore}>
                {loadingMore ? "Memuat…" : "Muat sebelumnya"}
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          )}
        </>
      )}
    </dialog>
  );
}
