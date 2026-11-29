"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, ChartNoAxesCombined, Sparkles, X } from "lucide-react";
import type { ChartFinancialReview, FinancialDateRange } from "../contracts";
import { chartReviewHref, isFinancialDateRange } from "../financial-analysis-client";
import { useChartFinancialAnalysis, useFinancialAnalysisAccess } from "../use-financial-analysis";
import { FinancialFindingList, FinancialSavedTime, FinancialStatusBadge, financialRangeLabel } from "./FinancialReviewFinding";
import styles from "./financial-review.module.css";

type ChartReviewDetailsProps = {
  range: FinancialDateRange;
  analysis?: ChartFinancialReview | null;
  canGenerate?: boolean;
  denied?: boolean;
  loading?: boolean;
  loadFailed?: boolean;
  generationFailed?: boolean;
  generationStatus?: number | null;
  generating?: boolean;
  retry?: () => unknown;
  generate?: () => void;
};

const GENERATION_FAILURE_MESSAGES: Partial<Record<number, string>> = {
  401: "Sesi habis. Masuk kembali untuk membuat analisis.",
  403: "Akses membuat analisis belum diizinkan.",
  409: "Analisis untuk periode ini sedang dibuat. Coba lagi sebentar.",
  422: "Belum ada data keuangan untuk periode ini.",
  429: "Terlalu banyak permintaan. Coba lagi sebentar.",
};

export function ChartReviewDetails({
  range, analysis, canGenerate, denied, loading, loadFailed, generationFailed, generationStatus, generating, retry, generate,
}: ChartReviewDetailsProps) {
  return <>
    <p className={styles.meta}><CalendarDays size={15} aria-hidden="true" /> {financialRangeLabel(range)}</p>
    {loading && <p role="status">Memuat analisis tersimpan…</p>}
    {denied && <p role="status">Akses analisis grafik belum diizinkan.</p>}
    {loadFailed && <p role="alert">Gagal memuat analisis. {retry && <button type="button" className={styles.action} onClick={() => void retry()}>Coba lagi</button>}</p>}
    {!loading && !denied && !loadFailed && !analysis && <p>Belum ada analisis tersimpan untuk periode ini.</p>}
    {!denied && analysis && <>
      <div className={styles.cardHeading}>
        <FinancialStatusBadge status={analysis.status} />
        <span className={styles.meta}><FinancialSavedTime dateTime={analysis.generatedAt} /></span>
      </div>
      <FinancialFindingList bullets={analysis.bullets} />
    </>}
    {generationFailed && <p role="alert">{GENERATION_FAILURE_MESSAGES[generationStatus ?? 0] ?? "Gagal membuat analisis. Silakan coba lagi."}</p>}
    {generating && <p role="status">Sedang menganalisis data periode ini…</p>}
    {canGenerate && !denied && <button type="button" className={styles.action} onClick={generate} disabled={generating}>
      <Sparkles size={16} aria-hidden="true" /> {analysis ? "Analisis ulang" : "Buat analisis"}
    </button>}
  </>;
}

type ChartAnalysisProps = { range: FinancialDateRange; view?: "sales"; requestedOpen?: boolean };

function ChartReviewControl({ range, view, requestedOpen }: ChartAnalysisProps) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(Boolean(requestedOpen));
  const query = useChartFinancialAnalysis(range, open || view === "sales", view);

  useEffect(() => {
    if (requestedOpen) setOpen(true);
  }, [requestedOpen]);

  useEffect(() => {
    if (requestedOpen && open) panel.current?.focus();
  }, [open, requestedOpen]);

  // Sales preview must be granted by the preview response, independently of the Owner session.
  if (view === "sales" && !query.verified) return null;

  function close() {
    setOpen(false);
    button.current?.focus();
  }

  return <>
    <button ref={button} type="button" className={styles.action} aria-expanded={open} aria-controls={id}
      onClick={() => setOpen((current) => !current)}>
      <Sparkles size={16} aria-hidden="true" /> Analisis AI
    </button>
    <section ref={panel} id={id} className={styles.chartAnalysis} aria-labelledby={`${id}-title`} tabIndex={-1}
      hidden={!open} onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
      {open && <>
        <header className={styles.cardHeading}>
          <h3 id={`${id}-title`}>Analisis grafik</h3>
          <button type="button" className={styles.close} aria-label="Tutup analisis grafik" onClick={close}><X size={18} aria-hidden="true" /></button>
        </header>
        <ChartReviewDetails range={range} {...query} />
      </>}
    </section>
  </>;
}

export function ChartFinancialAnalysis({ range, view, requestedOpen }: ChartAnalysisProps) {
  const access = useFinancialAnalysisAccess();
  if (!(view === "sales" ? access.salesPreview : access.chart) || !isFinancialDateRange(range)) return null;

  return <ChartReviewControl key={JSON.stringify([access.scope, view, range.dateFrom, range.dateTo])}
    range={range} view={view} requestedOpen={requestedOpen} />;
}

export function ChartReviewInAssistant({ analysis, headingRef, onNavigate }: {
  analysis: ChartFinancialReview;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onNavigate: () => void;
}) {
  const id = useId();
  return <article className={styles.assistantReview} aria-labelledby={id}>
    <header className={styles.cardHeading}>
      <h3 id={id} ref={headingRef} tabIndex={-1}><ChartNoAxesCombined size={17} aria-hidden="true" />Analisis grafik 30 hari</h3>
    </header>
    <ChartReviewDetails range={analysis} analysis={analysis} />
    <Link href={chartReviewHref(analysis)} scroll={false} prefetch={false} onClick={onNavigate} className={styles.action}>
      Buka grafik <ArrowUpRight size={16} aria-hidden="true" />
    </Link>
  </article>;
}
