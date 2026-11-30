"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ReceiptText, X } from "lucide-react";
import { formatRupiahPrecise } from "@/lib/utils";
import { FinancialAnalysisRequestError } from "../financial-analysis-client";
import { MONTHLY_METRICS, monthlyMetricTone, type MonthlyMetricKey, type MonthlyReview, type MonthlySourceRow, type MonthlySourceChanges, type MonthlyUnit } from "../monthly-contracts";
import { fetchMonthlySource, monthlyReviewQueryKey } from "../use-monthly-financial-analysis";
import { financialRangeLabel, FinancialSavedTime } from "./FinancialReviewFinding";
import { MonthlyReceiptPreview, MONTHLY_KIND_LABELS } from "./MonthlyReceiptPreview";
import styles from "./monthly-financial-review.module.css";

const countFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const isMissingRevision = (error: unknown) => error instanceof FinancialAnalysisRequestError && error.status === 404;
export function formatMonthlyMetric(value: number, unit: MonthlyUnit) {
  if (unit === "IDR") return formatRupiahPrecise(value);
  return countFormat.format(value) + (unit === "percent" ? "%" : "");
}

export function MonthlySourceDialog({ review, metric, scope, dialogId, onClose, changes, initialChanges = false }: {
  review: MonthlyReview;
  metric: MonthlyMetricKey;
  scope: readonly unknown[];
  dialogId: string;
  onClose: () => void;
  changes?: MonthlySourceChanges;
  initialChanges?: boolean;
}) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const invoiceTrigger = useRef<HTMLButtonElement | null>(null);
  const sourceScroll = useRef(0);
  const [paging, setPaging] = useState({ group: 0, offset: 0 });
  const [invoice, setInvoice] = useState<MonthlySourceRow | null>(null);
  const [compare, setCompare] = useState(initialChanges);
  const [comparisonMetric, setComparisonMetric] = useState(metric);
  const changedMetrics = MONTHLY_METRICS.filter(key => changes?.changes[key]);
  const change = changes?.changes[metric];
  const saved = review.metrics[metric];
  const comparison = changes?.changes[comparisonMetric];
  const comparisonSaved = review.metrics[comparisonMetric];
  const queryKey = ["financial-analysis", "monthly-source", ...scope, review.id, review.revisionId, review.generatedAt, metric] as const;
  async function loadPage(group: number, offset: number, signal: AbortSignal) {
    try {
      return await fetchMonthlySource(review, metric, group, offset, signal);
    } catch (error) {
      if (isMissingRevision(error)) {
        void queryClient.invalidateQueries({ queryKey: monthlyReviewQueryKey(scope), exact: true });
      }
      throw error;
    }
  }
  const initial = useQuery({
    queryKey: [...queryKey, 0, 0],
    queryFn: ({ signal }) => loadPage(0, 0, signal),
    enabled: Boolean(saved),
    staleTime: 5 * 60_000, retry: false,
  });
  const selectedPage = useQuery({
    queryKey: [...queryKey, paging.group, paging.offset],
    queryFn: ({ signal }) => loadPage(paging.group, paging.offset, signal),
    enabled: paging.group !== 0 || paging.offset !== 0,
    staleTime: 5 * 60_000, retry: false,
  });
  const current = paging.group === 0 && paging.offset === 0 ? initial : selectedPage;
  const data = initial.data;
  const currentGroup = data?.groups[paging.group];

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    node.showModal();
    return () => { if (node.open) node.close(); };
  }, []);

  useEffect(() => {
    if (!invoice) return;
    if (dialog.current) dialog.current.scrollTop = 0;
    backButton.current?.focus();
  }, [invoice]);

  function goBack() {
    setInvoice(null);
    requestAnimationFrame(() => {
      const rowButton = invoiceTrigger.current;
      if (!rowButton) return;
      const rows = dialog.current?.querySelectorAll<HTMLButtonElement>("[data-invoice]");
      if (dialog.current) dialog.current.scrollTop = sourceScroll.current;
      [...(rows ?? [])].find(button => button.dataset.invoice === rowButton.dataset.invoice)?.focus({ preventScroll: true });
    });
  }

  return <dialog id={dialogId} ref={dialog} className={styles.sourceDialog} aria-labelledby={titleId} closedby="any"
    onClose={event => { if (!event.currentTarget.open) onClose(); }}>
    <header className={styles.sourceHeader}>
      <div>
        <p className={styles.meta}>{invoice ? invoice.invoiceId ? "Pratinjau Struk" : "Rincian sumber" : compare ? "Perubahan sumber" : "Sumber angka"}</p>
        <h3 id={titleId} aria-live="polite">{invoice ? invoice.label : compare
          ? comparisonSaved?.label ?? comparison?.current?.label ?? "Rincian angka"
          : saved?.label ?? "Rincian angka"}</h3>
      </div>
      <button type="button" className={styles.close} aria-label="Tutup rincian angka" onClick={() => dialog.current?.close()}>
        <X size={19} aria-hidden="true" />
      </button>
    </header>
    <div className={styles.sourceBody}>
      {invoice ? <>
        <button ref={backButton} type="button" className={styles.secondary} onClick={goBack}>
          <ArrowLeft size={16} aria-hidden="true" /> Kembali ke sumber angka
        </button>
        {invoice.invoiceId ? <MonthlyReceiptPreview row={invoice} scope={scope} review={review} />
          : <dl className={styles.breakdown}>
            <div><dt>Jenis</dt><dd>{MONTHLY_KIND_LABELS[invoice.kind ?? "MANUAL"]}</dd></div>
            <div><dt>Tanggal</dt><dd>{financialRangeLabel({ dateFrom: invoice.date, dateTo: invoice.date })}</dd></div>
            <div><dt>Nominal</dt><dd data-money-tone={invoice.value ? currentGroup?.moneyTone ?? monthlyMetricTone(metric, invoice.value) : undefined}>
              {invoice.value === null ? "Belum tersedia" : formatMonthlyMetric(invoice.value, saved?.unit === "count" ? "count" : "IDR")}
            </dd></div>
          </dl>}
      </> : compare && changes && comparison ? <>
        {changedMetrics.length > 1 && <label className={styles.groupLabel}>Angka yang berubah
          <select value={comparisonMetric} onChange={event => {
            const next = changedMetrics.find(key => key === event.target.value);
            if (next) setComparisonMetric(next);
          }}>
            {changedMetrics.map(key => <option key={key} value={key}>{review.metrics[key]?.label ?? changes.changes[key]?.current?.label ?? key}</option>)}
          </select>
        </label>}
        <dl className={styles.breakdown}>
          <div><dt>Tersimpan · {financialRangeLabel(review)}</dt>
            <dd data-money-tone={comparisonSaved ? monthlyMetricTone(comparisonMetric, comparisonSaved.value) : undefined}>
              {comparisonSaved ? formatMonthlyMetric(comparisonSaved.value, comparisonSaved.unit) : "Belum tersedia"}
            </dd></div>
          <div><dt>Terkini · {financialRangeLabel({ dateFrom: review.dateFrom, dateTo: changes.dateTo })}</dt>
            <dd data-money-tone={comparison.current ? monthlyMetricTone(comparisonMetric, comparison.current.value) : undefined}>
              {comparison.current ? formatMonthlyMetric(comparison.current.value, comparison.current.unit) : "Belum tersedia"}
            </dd></div>
          {comparison.current && comparisonSaved && comparison.current.unit === comparisonSaved.unit && <div><dt>Selisih</dt>
            <dd data-money-tone={comparison.current.value > comparisonSaved.value ? "positive" : comparison.current.value < comparisonSaved.value ? "negative" : undefined}>
              {comparison.current.value > comparisonSaved.value && "+"}{formatMonthlyMetric(Math.round((comparison.current.value - comparisonSaved.value) * 100) / 100, comparisonSaved.unit)}
            </dd></div>}
        </dl>
        <p className={styles.meta}><time dateTime={changes.checkedAt}>Diperiksa {new Date(changes.checkedAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</time></p>
        {saved && <button type="button" className={styles.secondary} onClick={() => setCompare(false)}>
          <ArrowLeft size={16} aria-hidden="true" /> Kembali ke sumber angka
        </button>}
      </> : isMissingRevision(initial.error) || isMissingRevision(current.error) ? <p role="alert">
          Arsip sumber angka ini belum tersedia.
        </p> : initial.isPending ? <p role="status">Memuat sumber angka…</p>
        : initial.error || !data ? <p role="alert">
          Rincian belum bisa dibuka. <button type="button" onClick={() => void initial.refetch()}>Coba lagi</button>
        </p> : <>
          <div>
            <p className={styles.sourceAmount} data-money-tone={monthlyMetricTone(metric, data.metric.value)}>{formatMonthlyMetric(data.metric.value, data.metric.unit)}</p>
            <p className={styles.meta}>{financialRangeLabel(data)} · <FinancialSavedTime dateTime={data.generatedAt} /></p>
          </div>
          {change && <div className={styles.changedNotice}><strong>Sumber berubah</strong>
            <button type="button" className={styles.secondary} onClick={() => { setComparisonMetric(metric); setCompare(true); }}>Lihat perubahan</button>
          </div>}
          {data.breakdown.length > 0 && <dl className={styles.breakdown}>
            {data.breakdown.map((entry, index) => <div key={index}><dt>{entry.label}</dt>
              <dd data-money-tone={entry.unit && entry.unit !== "IDR" ? undefined : /kas keluar|dikurangi|pengeluaran/iu.test(entry.label) && entry.value !== 0 ? "negative" : monthlyMetricTone(metric, entry.value)}>
                {formatMonthlyMetric(entry.value, entry.unit ?? (data.metric.unit === "count" ? "count" : "IDR"))}</dd>
            </div>)}
          </dl>}
          {data.notes.map(note => <p key={note} className={styles.note}>{note}</p>)}
          {data.groups.length > 1 && <label className={styles.groupLabel}>Kelompok sumber
            <select value={paging.group} onChange={event => setPaging({ group: Number(event.target.value), offset: 0 })}>
              {data.groups.map((group, index) => <option key={index} value={index}>{group.label} ({countFormat.format(group.count)})</option>)}
            </select>
          </label>}
          {currentGroup && <section aria-label={currentGroup.label}>
            <h3>{currentGroup.label}</h3>
            {currentGroup.range && <p className={styles.meta}>{financialRangeLabel(currentGroup.range)}</p>}
            {current.isPending ? <p role="status">Memuat rincian sumber…</p>
              : current.error ? <p role="alert">Rincian belum bisa dibuka. <button type="button" onClick={() => void current.refetch()}>Coba lagi</button></p>
              : current.data?.page?.rows.length ? <>
                <ul className={styles.records}>
                  {current.data.page.rows.map(row => <li key={row.id} data-source-kind={row.kind ?? (row.invoiceId ? "UNKNOWN" : "MANUAL")}>
                    <div>
                      <button type="button" className={styles.metric} data-invoice={row.id}
                        aria-label={(row.invoiceId ? "Buka nota " : "Buka rincian ") + row.label}
                        onClick={event => { invoiceTrigger.current = event.currentTarget; sourceScroll.current = dialog.current?.scrollTop ?? 0; setInvoice(row); }}>
                        {row.invoiceId && <ReceiptText size={14} aria-hidden="true" />} {row.label}
                      </button>
                      <small><span className={styles.sourceKind}>{MONTHLY_KIND_LABELS[row.kind ?? (row.invoiceId ? "UNKNOWN" : "MANUAL")]}</span>
                        {" · "}{financialRangeLabel({ dateFrom: row.date, dateTo: row.date })}</small>
                    </div>
                    <strong data-money-tone={row.value ? currentGroup.moneyTone ?? monthlyMetricTone(metric, row.value) : undefined}>
                      {row.value === null ? "Belum tersedia" : formatMonthlyMetric(row.value, data.metric.unit === "count" ? "count" : "IDR")}
                    </strong>
                  </li>)}
                </ul>
                {(paging.offset > 0 || current.data.page.next !== null) && <div className={styles.paging}>
                  <button type="button" className={styles.secondary} disabled={paging.offset === 0}
                    onClick={() => setPaging({ ...paging, offset: Math.max(0, paging.offset - 25) })}>Sebelumnya</button>
                  <button type="button" className={styles.secondary} disabled={current.data.page.next === null}
                    onClick={() => setPaging({ ...paging, offset: current.data?.page?.next ?? paging.offset })}>Berikutnya</button>
                </div>}
              </> : <p>Belum ada catatan pada kelompok ini.</p>}
          </section>}
        </>}
    </div>
  </dialog>;
}
