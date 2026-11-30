"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ReceiptText, X } from "lucide-react";
import { formatRupiahPrecise } from "@/lib/utils";
import { FinancialAnalysisRequestError } from "../financial-analysis-client";
import type { MonthlyMetricKey, MonthlyReview, MonthlySourceRow, MonthlyUnit } from "../monthly-contracts";
import { fetchMonthlySource, monthlyReviewQueryKey } from "../use-monthly-financial-analysis";
import { financialRangeLabel, FinancialSavedTime } from "./FinancialReviewFinding";
import styles from "./monthly-financial-review.module.css";

const countFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const isMissingRevision = (error: unknown) => error instanceof FinancialAnalysisRequestError && error.status === 404;
export function formatMonthlyMetric(value: number, unit: MonthlyUnit) {
  if (unit === "IDR") return formatRupiahPrecise(value);
  return countFormat.format(value) + (unit === "percent" ? "%" : "");
}

type Invoice = {
  invoiceNumber: string | null;
  invoiceDate: string;
  total: number | string;
  items: Array<{ id: string; productName: string; quantity: number; subtotal: number | string }>;
};
const invoiceDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });

function InvoiceContent({ row, scope }: { row: MonthlySourceRow; scope: readonly unknown[] }) {
  const { invoiceId } = row;
  const query = useQuery({
    queryKey: ["financial-analysis", "monthly-invoice", ...scope, invoiceId],
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/transactions/${encodeURIComponent(invoiceId!)}`, { signal, cache: "no-store" });
      if (!response.ok) throw new FinancialAnalysisRequestError(response.status);
      return response.json() as Promise<Invoice>;
    },
    enabled: Boolean(invoiceId), retry: false,
  });
  return <>
    {row.lines?.length ? <section aria-label="Rincian item saat analisis disimpan">
      <h3>Rincian saat analisis disimpan</h3>
      <ul className={styles.records}>{row.lines.map((line, index) => <li key={index}>
        <div><strong>{line.label}</strong><small>{line.cost === null ? "HPP belum tercatat" : `HPP ${formatRupiahPrecise(line.cost)}`}</small></div>
        <strong>{formatRupiahPrecise(line.revenue)}</strong>
      </li>)}</ul>
    </section> : null}
    <section aria-label="Nota terbaru">
      <h3>Nota terbaru</h3>
      {query.isPending ? <p role="status">Memuat nota…</p> : query.error ? <p role="alert">
        Nota terbaru belum bisa dibuka.{" "}<button type="button" onClick={() => void query.refetch()}>Coba lagi</button>
      </p> : query.data && <>
        <p className={styles.meta}>{query.data.invoiceNumber || "Nota tanpa nomor"} · {invoiceDate.format(new Date(query.data.invoiceDate))}</p>
        {query.data.items.length === 0 ? <p>Nota ini belum punya rincian item.</p> : <ul className={styles.records}>
          {query.data.items.map(item => <li key={item.id}>
            <div><strong>{item.productName}</strong><small>Jumlah {countFormat.format(item.quantity)}</small></div>
            <strong>{formatRupiahPrecise(item.subtotal)}</strong>
          </li>)}
        </ul>}
        <dl className={styles.breakdown}><div><dt>Total nota terbaru</dt><dd>{formatRupiahPrecise(query.data.total)}</dd></div></dl>
      </>}
    </section>
  </>;
}

export function MonthlySourceDialog({ review, metric, scope, dialogId, onClose }: {
  review: MonthlyReview;
  metric: MonthlyMetricKey;
  scope: readonly unknown[];
  dialogId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const invoiceTrigger = useRef<HTMLButtonElement | null>(null);
  const [paging, setPaging] = useState({ group: 0, offset: 0 });
  const [invoice, setInvoice] = useState<MonthlySourceRow | null>(null);
  const queryKey = ["financial-analysis", "monthly-source", ...scope, review.id, review.generatedAt, metric] as const;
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
      [...(rows ?? [])].find(button => button.dataset.invoice === rowButton.dataset.invoice)?.focus();
    });
  }

  return <dialog id={dialogId} ref={dialog} className={styles.sourceDialog} aria-labelledby={titleId} closedby="any"
    onClose={event => { if (!event.currentTarget.open) onClose(); }}>
    <header className={styles.sourceHeader}>
      <div>
        <p className={styles.meta}>{invoice ? "Nota penjualan" : "Sumber angka"}</p>
        <h3 id={titleId} aria-live="polite">{invoice ? invoice.label : (review.metrics[metric]?.label ?? "Rincian angka")}</h3>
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
        <InvoiceContent row={invoice} scope={scope} />
      </> : isMissingRevision(initial.error) || isMissingRevision(current.error) ? <p role="alert">
          Sumber angka sudah berubah. Tutup rincian, lalu pilih angka dari analisis terbaru.
        </p> : initial.isPending ? <p role="status">Memuat sumber angka…</p>
        : initial.error || !data ? <p role="alert">
          Rincian belum bisa dibuka. <button type="button" onClick={() => void initial.refetch()}>Coba lagi</button>
        </p> : <>
          <div>
            <p className={styles.sourceAmount}>{formatMonthlyMetric(data.metric.value, data.metric.unit)}</p>
            <p className={styles.meta}>{financialRangeLabel(data)} · <FinancialSavedTime dateTime={data.generatedAt} /></p>
          </div>
          {data.breakdown.length > 0 && <dl className={styles.breakdown}>
            {data.breakdown.map((entry, index) => <div key={index}><dt>{entry.label}</dt>
              <dd>{formatMonthlyMetric(entry.value, entry.unit ?? (data.metric.unit === "count" ? "count" : "IDR"))}</dd>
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
                  {current.data.page.rows.map(row => <li key={row.id}>
                    <div>
                      {row.invoiceId ? <button type="button" className={styles.metric} data-invoice={row.id} aria-label={`Buka nota ${row.label}`}
                        onClick={event => { invoiceTrigger.current = event.currentTarget; setInvoice(row); }}>
                        <ReceiptText size={14} aria-hidden="true" /> {row.label}
                      </button> : <strong>{row.label}</strong>}
                      <small>{financialRangeLabel({ dateFrom: row.date, dateTo: row.date })}</small>
                    </div>
                    <strong>{row.value === null ? "HPP belum tercatat" : formatMonthlyMetric(row.value, data.metric.unit === "count" ? "count" : "IDR")}</strong>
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
