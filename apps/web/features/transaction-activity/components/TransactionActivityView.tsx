"use client";

import { ChevronDown, ChevronRight, History } from "lucide-react";
import { Button } from "@pos/ui";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { TransactionActivityEvent, TransactionActivityPage } from "../types";
import { activityDateKey, activityDateLabel, activitySources, activityTimeLabel, getActivityWeek } from "./activity-display";
import { ActivityFilterBar, activityRangeLabel } from "./ActivityFilterBar";
import { ActivityListState } from "./ActivityListState";
import { ActivityTimeline, timelineDesktopMedia } from "./ActivityTimeline";
import {
  getActivityEvents,
  getRetainedActivity,
  isActivityAccessDenied,
  useActivityArrivals,
  useActivityExpiry,
  useActivityQuery,
  useActivityStream,
  type ActivityFilters,
  type ActivityScope,
} from "./useTransactionActivity";
import styles from "./TransactionActivityView.module.css";

const noFilters: ActivityFilters = { search: "", source: "", kind: "", actor: "", dateFrom: "", dateTo: "" };

function ActivityDateRail({
  today, days, filters, onPick,
}: {
  today: string;
  days?: TransactionActivityPage["days"];
  filters: ActivityFilters;
  onPick: (date: string) => void;
}) {
  const counts = new Map(days?.map(({ date, count }) => [date, count]));
  const maximum = Math.max(1, ...counts.values());

  return (
    <div className="rounded-t-2xl border-b border-brand-100 bg-brand-50 px-2.5 pb-3 pt-2.5 sm:px-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h2 className="text-sm font-bold text-brand-900">7 hari terakhir</h2>
        <p className="flex items-center gap-1 text-xs font-medium text-surface-600">
          <History className="h-3.5 w-3.5" aria-hidden="true" />
          Retensi 2 bulan
        </p>
      </div>
      <div className={styles.dateRail} role="group" aria-label="Lompat ke aktivitas pada tanggal">
        {getActivityWeek(today).map(({ date, weekday }) => {
          const count = counts.get(date) ?? 0;
          const selected = filters.dateFrom === date && filters.dateTo === date;
          return (
            <button
              key={date}
              type="button"
              aria-label={days ? `${activityDateLabel(date)}, ${count} aktivitas` : activityDateLabel(date)}
              aria-pressed={selected}
              aria-current={today === date ? "date" : undefined}
              onClick={() => onPick(date)}
              className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border px-0.5 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-700 ${selected
                ? "border-brand-700 bg-brand-700 text-white hover:bg-brand-800"
                : `${date === today ? "border-brand-200" : "border-transparent"} bg-white/75 text-surface-700 hover:border-brand-300 hover:bg-white`
              }`}
            >
              <span className="text-[11px] font-medium">{weekday}</span>
              <time dateTime={date} className="font-mono text-[15px] font-bold leading-tight">{date.slice(-2)}</time>
              <span aria-hidden="true" className={`mt-1 h-1 w-3/4 max-w-[2.25rem] rounded-full ${selected ? "bg-white/25" : "bg-brand-700/10"}`}>
                <span
                  className={`block h-full rounded-full ${selected ? "bg-white" : "bg-brand-600"}`}
                  style={{ width: `${(count / maximum) * 100}%` }}
                />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ActivityFeedRows({
  entries, today, selection, arrivals, timelineId, onSelect,
}: {
  entries: readonly TransactionActivityEvent[];
  today: string;
  selection: TransactionActivityEvent | null;
  arrivals: ReadonlySet<string>;
  timelineId: string;
  onSelect: (entry: TransactionActivityEvent, trigger: HTMLButtonElement) => void;
}) {
  const days = new Map<string, TransactionActivityEvent[]>();
  for (const entry of entries) {
    const day = activityDateKey(entry.occurredAt);
    const group = days.get(day);
    if (group) group.push(entry);
    else days.set(day, [entry]);
  }

  return <div className="space-y-1 px-2 pb-2 sm:px-3">
    {Array.from(days, ([day, group]) => (
      <section key={day} aria-labelledby={`${timelineId}-group-${day}`}>
        <h3
          id={`${timelineId}-group-${day}`}
          className="flex flex-wrap items-center gap-x-1.5 px-2 py-1.5 text-xs font-semibold text-surface-600 after:ml-1 after:h-px after:min-w-3 after:flex-1 after:bg-surface-200"
        >
          {day === today && <strong className="text-surface-900">Hari ini</strong>}
          <time dateTime={day}>{activityDateLabel(day)}</time>
        </h3>
        <ol>
          {group.map((entry) => {
            const { Icon, label } = activitySources[entry.source];
            const chosen = entry.id === selection?.id;
            return (
              <li key={entry.id} className={styles.feedItem}>
                <button
                  type="button"
                  data-source={entry.source}
                  data-arrival={arrivals.has(entry.id) || undefined}
                  aria-controls={timelineId}
                  aria-expanded={chosen}
                  onClick={(event) => onSelect(entry, event.currentTarget)}
                  className={`${styles.row} ${styles.eventTone} w-full rounded-lg border px-2 py-2 text-left focus-visible:z-[1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 ${chosen
                    ? "border-brand-200 bg-brand-50"
                    : "border-transparent hover:bg-surface-50"
                  }`}
                >
                  <time dateTime={entry.occurredAt} className="font-mono text-[11px] font-medium text-surface-600">
                    {activityTimeLabel(entry.occurredAt)}<span className="sr-only"> WIB</span>
                  </time>
                  <span className={`${styles.eventMark} grid aspect-square w-full place-items-center rounded-lg`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 space-y-0.5 break-words">
                    <strong className="block text-sm font-bold leading-snug text-surface-900">{entry.label}</strong>
                    <span className="flex flex-wrap items-baseline gap-x-1.5 text-xs leading-snug text-surface-600">
                      <span className="min-w-0 font-mono font-medium text-brand-800">{entry.invoiceNumber || "Tanpa nomor"}</span>
                      <span aria-hidden="true">·</span>
                      <span className="min-w-0">{entry.actorName}</span>
                      <span className={`${styles.inlineSource} font-semibold`}>{label}</span>
                    </span>
                    {entry.summary && <span className="block text-xs leading-relaxed text-surface-700">{entry.summary}</span>}
                  </span>
                  <span className="flex items-center gap-1 text-surface-500">
                    <span className={`${styles.rowSource} whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold`}>{label}</span>
                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>
    ))}
  </div>;
}

const connectionLabel = {
  connecting: { text: "Menghubungkan…", dot: "bg-surface-400" },
  live: { text: "Langsung", dot: "bg-emerald-600" },
  reconnecting: { text: "Menyambungkan kembali", dot: "bg-amber-600" },
};

export function TransactionActivityView({
  userId, storeId, activityTabs, initialSearch = "",
}: ActivityScope & { activityTabs?: ReactNode; initialSearch?: string }) {
  const [filters, setFilters] = useState<ActivityFilters>({ ...noFilters, search: initialSearch });
  const [appliedText, setAppliedText] = useState({ search: initialSearch, actor: "" });
  const [selection, setSelection] = useState<TransactionActivityEvent | null>(null);
  const [kindOptions, setKindOptions] = useState<TransactionActivityPage["kinds"]>();
  const searchInput = useRef<HTMLInputElement>(null);
  const focusAfterClose = useRef<HTMLElement | null>(null);
  const timelineId = useId();

  const scope = { userId, storeId };
  const textPending = filters.search !== appliedText.search || filters.actor !== appliedText.actor;
  const { query: feed, viewKey: feedKey } = useActivityQuery(scope, { ...filters, ...appliedText });
  const feedDenied = isActivityAccessDenied(feed.error);
  const { query: timeline, viewKey: timelineKey } = useActivityQuery(scope, null, feedDenied ? undefined : selection?.transactionId);
  const accessDenied = feedDenied || isActivityAccessDenied(timeline.error);
  const connection = connectionLabel[useActivityStream(scope, !accessDenied)];
  const firstPage = feed.data?.pages[0];
  const timelinePage = timeline.data?.pages[0];
  const feedArrivals = useActivityArrivals(feedKey, textPending ? undefined : firstPage?.data);
  const timelineArrivals = useActivityArrivals(timelineKey, timelinePage?.data);
  const feedEntries = getActivityEvents(feed.data?.pages);
  const openTimelineEntries = getActivityEvents(timeline.data?.pages);
  const now = useActivityExpiry(scope, [...feedEntries, ...openTimelineEntries], !accessDenied);
  const entries = getRetainedActivity(feedEntries, now);
  const timelineEntries = getRetainedActivity(openTimelineEntries, now);
  const today = activityDateKey(new Date(now));
  const hasFilters = Object.values(filters).some((value) => value.trim());
  const range = activityRangeLabel(filters);

  useEffect(() => {
    if (!textPending) return;
    const timer = window.setTimeout(() => {
      setAppliedText({ search: filters.search, actor: filters.actor });
    }, 240);
    return () => window.clearTimeout(timer);
  }, [filters.actor, filters.search, textPending]);

  useEffect(() => {
    if (firstPage?.kinds) setKindOptions(firstPage.kinds);
  }, [firstPage?.kinds]);

  useLayoutEffect(() => {
    if (selection || !focusAfterClose.current) return;
    const trigger = focusAfterClose.current;
    focusAfterClose.current = null;
    (trigger.isConnected ? trigger : searchInput.current)?.focus({ preventScroll: true });
  }, [selection]);

  function updateFilters(next: Partial<ActivityFilters>, debounce = false) {
    const updated = { ...filters, ...next };
    setFilters(updated);
    if (!debounce) setAppliedText({ search: updated.search, actor: updated.actor });
  }

  function pickDate(date: string) {
    const selected = filters.dateFrom === date && filters.dateTo === date;
    const value = selected ? "" : date;
    updateFilters({ dateFrom: value, dateTo: value });
  }

  function onlyInvoice(invoiceNumber: string) {
    updateFilters({ ...noFilters, search: invoiceNumber });
    if (window.matchMedia(timelineDesktopMedia).matches) {
      searchInput.current?.focus({ preventScroll: true });
    } else {
      focusAfterClose.current = searchInput.current;
      setSelection(null);
    }
  }

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-50">
      <header className="border-b border-surface-100 bg-white px-4 pt-4 md:px-8">
        <div className="pb-4 md:pb-6">
          <h1 className="text-xl font-extrabold text-surface-900 md:text-2xl">Riwayat Transaksi</h1>
          <p className="mt-1 text-sm text-surface-500">Daftar seluruh transaksi dan invoice toko</p>
        </div>
        {!accessDenied && activityTabs}
      </header>
      {accessDenied ? (
        <div className="space-y-3 p-4 text-sm text-surface-800 md:p-8">
          <p role="alert">Akses Aktivitas tidak tersedia.</p>
          <a href="/history" className="inline-block rounded-md font-semibold text-brand-700 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600">
            Kembali ke Transaksi
          </a>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-7xl space-y-3 px-3 py-4 sm:px-4 md:px-8">
            <ActivityFilterBar
              filters={filters}
              kinds={firstPage?.kinds ?? kindOptions}
              today={today}
              searchRef={searchInput}
              onChange={updateFilters}
            />
            <div
              className={`${styles.workspace} ${selection ? styles.withTimeline : ""}`}
              onKeyDown={(event) => {
                if (event.key === "Escape" && selection && !event.defaultPrevented
                  && window.matchMedia(timelineDesktopMedia).matches) setSelection(null);
              }}
            >
              <section
                className={`${styles.feed} rounded-2xl border border-surface-200 bg-white shadow-sm`}
                aria-labelledby={`${timelineId}-feed`}
              >
                <ActivityDateRail today={today} days={firstPage?.days} filters={filters} onPick={pickDate} />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pb-1 pt-2.5 sm:px-4">
                  <h2 id={`${timelineId}-feed`} className="text-sm font-bold text-surface-900">Aktivitas toko</h2>
                  {hasFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        updateFilters(noFilters);
                        searchInput.current?.focus({ preventScroll: true });
                      }}
                      className="rounded-md px-1.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
                    >
                      Hapus filter
                    </button>
                  )}
                  <p role="status" className="ml-auto flex items-center gap-1.5 text-xs font-medium text-surface-600">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${connection.dot}`} aria-hidden="true" />
                    {connection.text}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-2 px-3 pb-1 text-xs sm:px-4">
                  <span className="font-medium text-brand-700">{range}</span>
                  {firstPage && <span className="text-surface-600">{entries.length} aktivitas dimuat · WIB</span>}
                </div>
                <div aria-busy={feed.isPending || textPending}>
                  {feed.isRefetchError && firstPage && (
                    <ActivityListState title="Pembaruan aktivitas belum berhasil" compact onRetry={() => void feed.refetch()} />
                  )}
                  {feed.isPending ? (
                    <ActivityListState title="Memuat aktivitas…" loading />
                  ) : feed.isError && !firstPage ? (
                    <ActivityListState title="Aktivitas belum dapat dimuat" onRetry={() => void feed.refetch()} />
                  ) : entries.length === 0 ? (
                    <ActivityListState
                      title={hasFilters ? "Tidak ada hasil" : "Belum ada aktivitas"}
                      detail={hasFilters ? "Coba ubah pencarian atau filter." : "Aktivitas transaksi baru akan muncul di sini."}
                      filtered={hasFilters}
                    />
                  ) : (
                    <ActivityFeedRows
                      entries={entries}
                      today={today}
                      selection={selection}
                      arrivals={feedArrivals}
                      timelineId={timelineId}
                      onSelect={(entry, trigger) => {
                        focusAfterClose.current = trigger;
                        setSelection(entry);
                      }}
                    />
                  )}
                  {feed.isFetchNextPageError ? (
                    <ActivityListState title="Aktivitas sebelumnya belum dapat dimuat" compact onRetry={() => void feed.fetchNextPage()} />
                  ) : feed.hasNextPage && (
                    <div className="flex justify-center px-3 pb-3">
                      <Button type="button" size="sm" variant="secondary" disabled={feed.isFetching} onClick={() => void feed.fetchNextPage()}>
                        {feed.isFetchingNextPage ? "Memuat…" : "Muat sebelumnya"}
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              </section>
              <ActivityTimeline
                id={timelineId}
                selection={selection}
                entries={timelineEntries}
                arrivals={timelineArrivals}
                loading={timeline.isPending}
                error={timeline.isError}
                hasMore={timeline.hasNextPage}
                loadingMore={timeline.isFetchingNextPage}
                onClose={() => setSelection(null)}
                onRetry={() => {
                  if (timeline.isFetchNextPageError) void timeline.fetchNextPage();
                  else void timeline.refetch();
                }}
                onMore={() => {
                  if (!timeline.isFetching) void timeline.fetchNextPage();
                }}
                onOnlyInvoice={onlyInvoice}
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
