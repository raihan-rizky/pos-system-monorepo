"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { ArrowUpRight, Banknote, CalendarDays, ChartNoAxesCombined, CircleCheck, ReceiptText, TrendingUp, X } from "lucide-react";
import { formatRupiahPrecise } from "@/lib/utils";
import { FINANCIAL_AREAS, type FinancialArea, type WeeklyFinancialReview } from "../contracts";
import { weeklyReviewHref } from "../financial-analysis-client";
import { useFinancialAnalysisAccess, useWeeklyFinancialAnalysis } from "../use-financial-analysis";
import {
  DirectionText, FinancialFindingList, FinancialSavedTime, FinancialStatusBadge, compactFinancialRupiah, financialRangeLabel, financialWeekLabel,
} from "./FinancialReviewFinding";
import { WEEKLY_METRIC_LABEL, WeeklyTrendPlot, type WeeklyMetric } from "./WeeklyTrendPlot";
import styles from "./financial-review.module.css";

const TITLE = "Ringkasan Keuangan 7 Minggu";
const SEVEN_DAY_TITLE = "Analisis Keuangan 7 Hari";
const AREAS = {
  profitability: { label: "Profitabilitas", Icon: TrendingUp, metrics: ["grossProfit"] },
  cashFlow: { label: "Arus Kas", Icon: Banknote, metrics: ["netCash"] },
  balances: { label: "Piutang & Utang", Icon: ReceiptText, metrics: ["receivables", "payables"] },
} satisfies Record<FinancialArea, { label: string; Icon: typeof TrendingUp; metrics: [WeeklyMetric, ...WeeklyMetric[]] }>;

function useReadWhenVisible(ref: RefObject<HTMLElement | null>, id: string, onRead?: (id: string) => void) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !onRead) return;
    if (typeof IntersectionObserver === "undefined") {
      onRead(id);
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      onRead(id);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [id, onRead, ref]);
}

function WeeklyAreaDetail({ area, review, id, onClose }: {
  area: FinancialArea; review: WeeklyFinancialReview; id: string; onClose: () => void;
}) {
  const { label, metrics } = AREAS[area];
  const { weeks } = review;
  const latest = weeks.at(-1);
  const choices = useId();
  const [selected, setSelected] = useState(weeks.length - 1);
  const week = weeks[selected];
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => { heading.current?.focus(); }, []);

  return <section id={id} className={styles.detail} data-area={area} aria-labelledby={`${id}-title`}
    onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <header className={styles.cardHeading}>
      <h3 ref={heading} tabIndex={-1} id={`${id}-title`}>Analisis grafik {label}</h3>
      <button type="button" className={styles.close} aria-label="Tutup analisis grafik" onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </header>
    <WeeklyTrendPlot weeks={weeks} metrics={metrics} selected={selected} detailed />
    {weeks.length > 0 && <fieldset className={styles.weekChoices}>
      <legend className="sr-only">Pilih pekan untuk {label}</legend>
      {weeks.map((point, index) => <label key={point.dateFrom}>
        <input type="radio" name={choices} value={point.dateFrom} checked={index === selected} onChange={() => setSelected(index)} />
        <span aria-hidden="true">{financialWeekLabel(point.dateFrom)}</span>
        <span className="sr-only">{financialRangeLabel(point)}</span>
      </label>)}
    </fieldset>}
    {week && <div className={styles.selectedWeek} aria-live="polite">
      <p>{financialRangeLabel(week)}</p>
      <dl>{metrics.map((metric) => <div className={styles.selectedMetric} key={metric} data-metric={metric}>
        <dt>{WEEKLY_METRIC_LABEL[metric]}</dt>
        <dd>{week[metric] === null ? "Data belum tersedia" : formatRupiahPrecise(week[metric])}</dd>
      </div>)}</dl>
    </div>}
    <div className={styles.latestNotes}>
      <h4>Temuan pekan terakhir{latest ? ` · ${financialRangeLabel(latest, false)}` : ""}</h4>
      <FinancialFindingList bullets={review.areas[area].bullets} />
    </div>
  </section>;
}

export function WeeklyReviewContent({ review, requestedArea, requestedOpen, onRead }: {
  review: WeeklyFinancialReview; requestedArea?: FinancialArea; requestedOpen?: boolean; onRead?: (id: string) => void;
}) {
  const id = useId();
  const [activeArea, setActiveArea] = useState(requestedArea);
  const [lead, ...details] = review.conclusion.bullets;
  const latest = review.weeks.at(-1);
  const previous = review.weeks.at(-2);
  const heading = useRef<HTMLHeadingElement>(null);
  const areaButtons = useRef<Partial<Record<FinancialArea, HTMLButtonElement | null>>>({});

  useReadWhenVisible(heading, review.id, onRead);

  useEffect(() => {
    setActiveArea(requestedArea);
    if (requestedOpen && !requestedArea) heading.current?.focus();
  }, [requestedArea, requestedOpen]);

  function closeArea() {
    if (activeArea) areaButtons.current[activeArea]?.focus();
    setActiveArea(undefined);
  }

  return <section className={styles.review} aria-labelledby={`${id}-title`}>
    <header className={styles.reviewHeading}>
      <div>
        <h2 id={`${id}-title`} ref={heading} tabIndex={-1}>{review.comparison ? SEVEN_DAY_TITLE : TITLE}</h2>
        <p className={styles.meta}><CalendarDays size={16} aria-hidden="true" /> {financialRangeLabel(review)}</p>
        {review.comparison && <p className={styles.meta}>Pembanding {financialRangeLabel(review.comparison)}</p>}
      </div>
      <p className={styles.meta}><CircleCheck size={16} aria-hidden="true" /><FinancialSavedTime dateTime={review.generatedAt} /></p>
    </header>

    <section className={styles.conclusion} aria-labelledby={`${id}-conclusion`}>
      <div>
        <div className={styles.conclusionHeading}>
          <h3 id={`${id}-conclusion`}>Kesimpulan</h3>
          <FinancialStatusBadge status={review.conclusion.status} />
        </div>
        {lead && <p className={styles.lead}><DirectionText text={lead} /></p>}
        {details.length > 0 && <FinancialFindingList bullets={details} />}
      </div>
      {latest && latest.netCash !== null && <dl className={styles.conclusionMetric}>
        <dt>Arus kas bersih · {financialRangeLabel(latest, false)}</dt>
        <dd>{compactFinancialRupiah(latest.netCash)}</dd>
        {previous && previous.netCash !== null && <dd>{review.comparison ? "Periode pembanding" : "Pekan lalu"} {compactFinancialRupiah(previous.netCash)}</dd>}
      </dl>}
    </section>

    <section aria-labelledby={`${id}-areas`}>
      <header className={styles.areaHeading}>
        <h3 id={`${id}-areas`}>Analisis per area</h3>
        {!review.comparison && latest && <p className={styles.meta}>{financialRangeLabel(latest, false)} dibandingkan pekan sebelumnya</p>}
      </header>
      <div className={styles.areaGrid}>
        {FINANCIAL_AREAS.map((area) => {
          const { label, Icon, metrics } = AREAS[area];
          const finding = review.areas[area];
          return <article key={area} className={styles.area} data-area={area} data-open={activeArea === area || undefined}>
            <div className={styles.cardHeading}>
              <h4><Icon size={18} aria-hidden="true" />{label}</h4>
              <FinancialStatusBadge status={finding.status} />
            </div>
            <div>
              <dl className={styles.areaMetrics}>{metrics.map((metric) => <div key={metric} data-metric={metric}>
                <dt>{WEEKLY_METRIC_LABEL[metric]}</dt>
                <dd>{latest?.[metric] == null ? "Belum tersedia" : compactFinancialRupiah(latest[metric])}</dd>
              </div>)}</dl>
              <WeeklyTrendPlot weeks={review.weeks} metrics={metrics} selected={review.weeks.length - 1} />
            </div>
            <FinancialFindingList bullets={finding.bullets} />
            <button type="button" ref={(el) => { areaButtons.current[area] = el; }} className={styles.action}
              aria-label={`Analisis grafik ${label}`} aria-expanded={activeArea === area} aria-controls={activeArea === area ? `${id}-detail-${area}` : undefined}
              onClick={() => setActiveArea((current) => current === area ? undefined : area)}>
              <ChartNoAxesCombined size={16} aria-hidden="true" /> Analisis grafik
            </button>
          </article>;
        })}
      </div>
    </section>

    {activeArea && <WeeklyAreaDetail key={activeArea} id={`${id}-detail-${activeArea}`} area={activeArea} review={review} onClose={closeArea} />}
  </section>;
}

export function WeeklyReviewInAssistant({ review, headingRef, onRead, onNavigate }: {
  review: WeeklyFinancialReview; headingRef?: RefObject<HTMLHeadingElement | null>;
  onRead?: (id: string) => void; onNavigate?: () => void;
}) {
  const localHeading = useRef<HTMLHeadingElement>(null);
  const heading = headingRef ?? localHeading;
  const scope = review.comparison ? "7d" : undefined;
  const id = useId();
  useReadWhenVisible(heading, review.id, onRead);

  return <article className={styles.assistantReview} aria-labelledby={id}>
    <header className={styles.cardHeading}>
      <h3 id={id} ref={heading} tabIndex={-1}><ChartNoAxesCombined size={17} aria-hidden="true" />{scope ? SEVEN_DAY_TITLE : TITLE}</h3>
      <FinancialStatusBadge status={review.conclusion.status} />
    </header>
    <p className={styles.meta}><CalendarDays size={15} aria-hidden="true" />{financialRangeLabel(review)}</p>
    <FinancialFindingList bullets={review.conclusion.bullets} />
    <ul className={styles.assistantAreaList}>
      {FINANCIAL_AREAS.map((area) => <li key={area}>
        <Link href={weeklyReviewHref(area, scope)} scroll={false} prefetch={false} className={styles.action} onClick={onNavigate}
          aria-label={`Buka analisis grafik ${AREAS[area].label}`}>
          <ChartNoAxesCombined size={16} aria-hidden="true" /> {AREAS[area].label}
        </Link>
        <FinancialStatusBadge status={review.areas[area].status} />
      </li>)}
    </ul>
    <Link href={weeklyReviewHref(undefined, scope)} scroll={false} prefetch={false} className={styles.action} onClick={onNavigate}>
      Buka laporan <ArrowUpRight size={16} aria-hidden="true" />
    </Link>
  </article>;
}

type WeeklyReportProps = { requestedArea?: FinancialArea; requestedOpen?: boolean; view?: "sales"; scope?: "7d" };

function WeeklyReportQuery({ requestedArea, requestedOpen, view, scope }: WeeklyReportProps) {
  const weekly = useWeeklyFinancialAnalysis(view, scope);
  const title = scope ? SEVEN_DAY_TITLE : TITLE;
  if (weekly.denied || (view === "sales" && !weekly.verified)) return null;
  if (weekly.review) return <WeeklyReviewContent key={weekly.review.id} review={weekly.review} onRead={weekly.unread ? weekly.markRead : undefined}
    requestedArea={requestedArea} requestedOpen={requestedOpen} />;

  return <section className={styles.review} aria-label={title}>
    <header className={styles.reviewHeading}><h2>{title}</h2></header>
    {weekly.loading ? <p role="status">Memuat ringkasan tersimpan…</p>
      : weekly.failed ? <p role="alert">Gagal memuat ringkasan. {" "}<button type="button" className={styles.action} onClick={() => void weekly.retry()}>Coba lagi</button></p>
        : <p>{scope ? "Analisis 7 hari belum tersedia." : "Ringkasan mingguan belum tersedia."}</p>}
  </section>;
}

export function WeeklyFinancialReportSection(props: WeeklyReportProps) {
  const access = useFinancialAnalysisAccess();
  const allowed = props.view === "sales" ? access.salesPreview : access.weekly;
  return allowed ? <WeeklyReportQuery key={JSON.stringify([access.scope, props.view, props.scope])} {...props} /> : null;
}
