"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, ChartNoAxesCombined, ChevronDown, ContactRound, History, ListChecks, PackageOpen, ReceiptText, ShoppingBag, TrendingUp, UsersRound, Wallet } from "lucide-react";
import { CURRENT_MONTHLY_AREAS, MONTHLY_AREAS, MONTHLY_ADVICE_PRIORITIES, MONTHLY_METRICS, monthlyMetricTone, parseGroundedFinding, type MonthlyAdvice, type MonthlyArea, type MonthlyAreaFinding, type MonthlyMetricKey, type MonthlyReview, type MonthlySourceChanges } from "../monthly-contracts";
import { MONTHLY_REVIEW_HREF, useMonthlyFinancialAnalysis } from "../use-monthly-financial-analysis";
import { useFinancialAnalysisAccess } from "../use-financial-analysis";
import { DirectionText, financialRangeLabel, FinancialSavedTime, FinancialStatusBadge } from "./FinancialReviewFinding";
import { formatMonthlyMetric, MonthlySourceDialog } from "./MonthlySourceDialog";
import { WeeklyTrendPlot, type WeeklyMetric } from "./WeeklyTrendPlot";
import reviewStyles from "./financial-review.module.css";
import styles from "./monthly-financial-review.module.css";

export const MONTHLY_REVIEW_TITLE = "Analisis Keuangan Bulan Ini";
type Query = ReturnType<typeof useMonthlyFinancialAnalysis>;
type SelectMetric = (key: MonthlyMetricKey, button: HTMLButtonElement) => void;
type Preference = { expanded: boolean; areas: Partial<Record<MonthlyArea, boolean>> };
const defaults: Preference = { expanded: true, areas: {} };
const preferenceEvent = "pos:finance:monthly-preferences-changed";
const AREAS = {
  customers: { label: "Pelanggan", scope: "Nota dengan Pelanggan Terdaftar", Icon: UsersRound, metrics: ["customerCount", "repeatCustomerRate", "customerChange"] },
  salesTeam: { label: "Sales", scope: "Nota Penjualan & Sales Tercatat", Icon: ContactRound, metrics: ["salesAssignedRate", "topSalesShare"] },
  profitability: { label: "Profitabilitas", scope: "ATK dengan HPP", Icon: TrendingUp, metrics: ["grossProfit", "missingCostSales"], trend: ["grossProfit"] },
  sales: { label: "Penjualan & Pemasukan", scope: "Semua Kategori + Pemasukan Manual", Icon: ShoppingBag, metrics: ["revenue", "revenueChange", "transactionCount", "manualIncome"] },
  cashFlow: { label: "Arus Kas", scope: "Kas Masuk & Kas Keluar", Icon: Wallet, metrics: ["netCash", "cashIn", "cashOut"], trend: ["netCash"] },
  balances: { label: "Piutang & Utang", scope: "Piutang Pelanggan & Utang Pemasok", Icon: ReceiptText, metrics: ["receivables", "payables"], trend: ["receivables", "payables"] },
  expenses: { label: "Pengeluaran", scope: "Pengeluaran Tercatat", Icon: PackageOpen, metrics: ["expenses", "largestExpense"] },
} satisfies Record<MonthlyArea, { label: string; scope: string; Icon: typeof Wallet; metrics: MonthlyMetricKey[]; trend?: WeeklyMetric[] }>;
const adviceIcons = { wallet: Wallet, calendar: CalendarDays, receipt: ReceiptText, users: UsersRound, sales: ContactRound, trend: TrendingUp };

function useReviewPreference(storageKey: string) {
  const [state, setState] = useState<{ key: string; value: Preference }>({ key: storageKey, value: defaults });
  useEffect(() => {
    function load() {
      try {
        const stored = JSON.parse(localStorage.getItem(storageKey) ?? "null");
        const areas = Object.fromEntries([...MONTHLY_AREAS, ...CURRENT_MONTHLY_AREAS].filter(area => stored?.areas?.[area] === false).map(area => [area, false]));
        setState({ key: storageKey, value: { expanded: stored?.expanded !== false, areas } });
      } catch {
        setState({ key: storageKey, value: defaults });
      }
    }
    const onStorage = (event: StorageEvent) => { if (event.key === storageKey) load(); };
    const onLocalPreference = (event: Event) => { if ((event as CustomEvent<string>).detail === storageKey) load(); };
    load();
    window.addEventListener("storage", onStorage);
    window.addEventListener(preferenceEvent, onLocalPreference);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(preferenceEvent, onLocalPreference);
    };
  }, [storageKey]);
  function save(value: Preference) {
    setState({ key: storageKey, value });
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
      window.dispatchEvent(new CustomEvent(preferenceEvent, { detail: storageKey }));
    } catch { /* Storage may be disabled. */ }
  }
  return { preference: state.key === storageKey ? state.value : defaults, save };
}

function MetricButton({ review, metric, onSelect, dialogId, magnitudeOnly = false }: {
  review: MonthlyReview; metric: MonthlyMetricKey; onSelect: SelectMetric; dialogId: string; magnitudeOnly?: boolean;
}) {
  const entry = review.metrics[metric];
  if (!entry) return null;
  const formatted = formatMonthlyMetric(entry.value, entry.unit);
  const display = magnitudeOnly ? formatMonthlyMetric(Math.abs(entry.value), entry.unit) : formatted;
  return <button type="button" className={styles.metric} data-money-tone={monthlyMetricTone(metric, entry.value)} aria-haspopup="dialog" aria-controls={dialogId}
    aria-label={`${entry.label} ${formatted}, lihat sumber angka`} onClick={event => onSelect(metric, event.currentTarget)}>
    {display}<ArrowUpRight size={14} aria-hidden="true" />
  </button>;
}

function FindingText({ text, review, dialogId, onSelect }: {
  text: string; review: MonthlyReview; dialogId: string; onSelect: SelectMetric;
}) {
  let segments;
  try { segments = parseGroundedFinding(text, Object.keys(review.metrics)); }
  catch { return <>Temuan belum bisa dicocokkan dengan angka laporan.</>; }
  return <>{segments.map((segment, index) => {
    if ("text" in segment) return <DirectionText key={index} text={segment.text} />;
    const previous = segments[index - 1];
    const magnitudeOnly = (segment.metric === "revenueChange" || segment.metric === "customerChange") && previous && "text" in previous
      && /\b(?:naik|turun)\b[^.!?,;]*$/iu.test(previous.text);
    return <MetricButton key={index} review={review} metric={segment.metric} dialogId={dialogId}
      onSelect={onSelect} magnitudeOnly={Boolean(magnitudeOnly)} />;
  })}</>;
}

function MonthlyAreaCard({ area, review, expanded, toggle, onSelect, dialogId, changes }: {
  area: MonthlyArea; review: MonthlyReview; expanded: boolean; toggle: () => void; onSelect: SelectMetric; dialogId: string; changes?: MonthlySourceChanges;
}) {
  const id = useId();
  const definition = AREAS[area];
  const { Icon, label, scope, metrics } = definition;
  const trend = "trend" in definition ? definition.trend : undefined;
  const finding = (review.findings?.areas as Partial<Record<MonthlyArea, MonthlyAreaFinding>> | undefined)?.[area];
  const figures = metrics.filter(key => review.metrics[key]);
  if (!finding && (!review.summaryStatus || figures.length === 0)) return null;
  return <article className={styles.area} data-area={area}>
    <h4><button type="button" className={styles.areaToggle} aria-expanded={expanded} aria-controls={id} onClick={toggle}>
      <span className={styles.areaTitle}><ChevronDown size={15} aria-hidden="true" /><Icon size={17} aria-hidden="true" />{label}</span>
      <span className={styles.areaBadges}><span className={styles.scopeBadge}>{scope}</span>{finding && <FinancialStatusBadge status={finding.status} />}</span>
    </button></h4>
    <div id={id} className={styles.areaBody} hidden={!expanded}>
      {figures.length > 0 && <dl className={styles.figures}>{figures.map(key => <div key={key}>
        <dt>{review.metrics[key]?.label} {changes?.changes[key] && <span className={styles.changedBadge}>Sumber berubah</span>}</dt><dd><MetricButton review={review} metric={key} dialogId={dialogId} onSelect={onSelect} /></dd>
      </div>)}</dl>}
      {trend && review.points.length > 1 && <figure aria-label={`Tren kumulatif ${label}`}>
        <WeeklyTrendPlot weeks={review.points} metrics={trend} selected={review.points.length - 1} markers={false} />
        {trend.length > 1 && <figcaption className={styles.legend}><span>Saldo piutang</span><span>Saldo utang</span></figcaption>}
      </figure>}
      {area === "profitability" && review.version !== 2 && review.partialProfit && <p className={styles.partial}>Sebagian penjualan ATK belum punya HPP atau rincian item.</p>}
      {finding && <ol className={styles.areaFindings} role="list">{finding.points.map(point => (
        <li key={point}><FindingText text={point} review={review} dialogId={dialogId} onSelect={onSelect} /></li>
      ))}</ol>}
    </div>
  </article>;
}

function MonthlyAdviceList({ entries, review, dialogId, onSelect }: {
  entries: MonthlyAdvice[]; review: MonthlyReview; dialogId: string; onSelect: SelectMetric;
}) {
  const ordered = [...entries].sort((a, b) => MONTHLY_ADVICE_PRIORITIES.indexOf(a.priority) - MONTHLY_ADVICE_PRIORITIES.indexOf(b.priority));
  return <ol>{ordered.map(entry => {
    const Icon = adviceIcons[entry.icon];
    return <li key={entry.metric} className={styles.adviceItem} data-priority={entry.priority}>
      <span className={styles.adviceIcon}><Icon size={15} aria-hidden="true" /></span>
      <div>{entry.priority === "high" && <span className={styles.changedBadge}>Mendesak</span>}
        <p><strong>{entry.action}</strong>{" · "}
          <MetricButton review={review} metric={entry.metric} onSelect={onSelect} dialogId={dialogId} />
          {" untuk "}{entry.purpose.replace(/^untuk\s+/iu, "").replace(/\.$/u, "")}.</p>
      </div>
    </li>;
  })}</ol>;
}

export function MonthlyReviewPanel({ query, surface = "report", requestedOpen = false, openTrigger, headingRef, onNavigate }: {
  query: Query; surface?: "report" | "chat"; requestedOpen?: boolean;
  openTrigger?: object | null;
  headingRef?: RefObject<HTMLHeadingElement | null>; onNavigate?: () => void;
}) {
  const titleId = useId();
  const contentId = useId();
  const dialogId = useId();
  const localHeading = useRef<HTMLHeadingElement>(null);
  const heading = headingRef ?? localHeading;
  const conclusion = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const [selected, setSelected] = useState<{ metric: MonthlyMetricKey; revision: MonthlyReview; changes?: MonthlySourceChanges; compare?: boolean } | null>(null);
  const [forceOpen, setForceOpen] = useState(false);
  const [storeId, userId] = query.scope;
  const { preference, save } = useReviewPreference(`pos:finance:monthly-preferences:v1:${storeId ?? ""}:${userId ?? ""}`);
  const { allowed, unread, markRead } = query;
  const browsingHistory = query.historyReview !== undefined;
  const review = browsingHistory ? query.historyReview : query.review;
  const expanded = forceOpen || preference.expanded;
  const changedMetric = MONTHLY_METRICS.find(key => query.changes?.changes[key]);

  useEffect(() => {
    if (requestedOpen) {
      setForceOpen(true);
      if (surface === "report") heading.current?.focus();
    }
  }, [heading, openTrigger, requestedOpen, surface]);

  useEffect(() => {
    const node = conclusion.current;
    if (!node || !review || !unread || !expanded || browsingHistory) return;
    const mark = () => markRead({ id: review.id, generatedAt: review.generatedAt });
    if (typeof IntersectionObserver === "undefined") { mark(); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); mark(); }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [browsingHistory, expanded, markRead, review, unread]);

  if (!allowed) return null;
  const generationMessage = query.generationStatus === 422 ? "Belum ada data yang cukup untuk dianalisis bulan ini."
    : query.generationStatus === 409 ? "Analisis sedang dibuat. Coba muat ulang sebentar lagi."
      : query.generationStatus === 403 ? "Izin membuat analisis belum tersedia."
      : "Analisis belum selesai. Coba lagi sebentar.";
  const openMetric: SelectMetric = (metric, button) => {
    if (!review) return;
    returnFocus.current = button;
    setSelected({ metric, revision: review, changes: query.changes });
  };
  const Heading = surface === "chat" ? "h3" : "h2";
  const comparison = review?.version === 2 ? review.comparison : undefined;

  return <section className={`${reviewStyles.review} ${styles.panel}`} data-surface={surface} aria-labelledby={titleId}>
    <header className={styles.heading}>
      <div>
        <Heading id={titleId} ref={heading} tabIndex={-1}>{MONTHLY_REVIEW_TITLE}</Heading>
        {review && <p className={styles.meta} aria-live="polite"><CalendarDays size={14} aria-hidden="true" /> {financialRangeLabel(review)}</p>}
        {comparison && <p className={styles.meta}>
          Pembanding {financialRangeLabel(comparison.current)} dengan {financialRangeLabel(comparison.previous)}
        </p>}
        {comparison === null && <p className={styles.meta}>Pembanding tersedia mulai tanggal 2.</p>}
      </div>
      <button type="button" className={styles.secondary} aria-expanded={expanded} aria-controls={contentId}
        onClick={() => { setForceOpen(false); save({ ...preference, expanded: !expanded }); }}>
        <ChevronDown className={expanded ? styles.rotated : undefined} size={16} aria-hidden="true" />{expanded ? "Ringkas" : "Buka analisis"}
      </button>
    </header>
    <div id={contentId} className={styles.content} hidden={!expanded}>
      {review && <section className={reviewStyles.conclusion} ref={conclusion} aria-label={review.findings ? "Kesimpulan" : "Status ringkasan AI"}>
        <div>
          {review.findings ? <>
            <div className={reviewStyles.conclusionHeading}>
              <h3>Kesimpulan</h3><FinancialStatusBadge status={review.findings.conclusion.status} />
            </div>
            <p className={reviewStyles.lead}><FindingText text={review.findings.conclusion.text} review={review} dialogId={dialogId} onSelect={openMetric} /></p>
          </> : <p className={reviewStyles.lead} role="status">
            {review.summaryStatus === "retrying" ? "Ringkasan AI sedang dicoba ulang. Angka terverifikasi sudah tersedia." : "Ringkasan AI belum tersedia. Angka terverifikasi sudah tersedia."}
          </p>}
        </div>
      </section>}
      <div className={styles.actions}>
        {review && <p className={styles.meta}><FinancialSavedTime dateTime={review.generatedAt} /></p>}
        {query.canGenerate && <button type="button" className={styles.generate} onClick={() => query.generate()} disabled={query.generating}>
          <ChartNoAxesCombined size={16} aria-hidden="true" /> {query.generating ? "Sedang menganalisis…" : "Analisis AI Keseluruhan"}
        </button>}
      </div>
      {(browsingHistory || query.older) && <nav className={styles.actions} aria-label="Riwayat analisis bulanan">
        <button type="button" className={styles.secondary} onClick={query.goNewer} disabled={!query.newer}>Lebih baru</button>
        <button type="button" className={styles.secondary} onClick={query.goOlder} disabled={!query.older}>Lebih lama</button>
      </nav>}
      {query.generationFailed && <p role="alert" className={styles.note}>{generationMessage}{review ? " Hasil terakhir tetap bisa dibuka." : ""}</p>}
      {query.loading && !review ? <p role="status">Memuat analisis tersimpan…</p>
        : query.failed ? <p role="alert">Analisis belum bisa dimuat. <button type="button" onClick={() => void query.retry()}>Coba lagi</button></p>
          : !review && <p>Belum ada analisis bulanan tersimpan.</p>}
      {review && <>
        {changedMetric && query.changes && <section className={styles.changedNotice} aria-label="Perubahan sumber angka">
          <History size={17} aria-hidden="true" />
          <div><strong>Sumber angka berubah</strong><p className={styles.meta}>Rincian tersimpan tetap bisa dibuka.</p></div>
          <button className={styles.secondary} type="button" onClick={event => {
            returnFocus.current = event.currentTarget;
            setSelected({ metric: changedMetric, revision: review, changes: query.changes, compare: true });
          }}>Lihat perubahan</button>
        </section>}
        {review.findings && review.findings.advice.length > 0 && <section aria-label="Saran buat kamu" className={styles.advice}>
          <h3><ListChecks size={17} aria-hidden="true" /> Saran buat kamu</h3>
          {review.version === 2 ? <MonthlyAdviceList entries={review.findings.advice} review={review} dialogId={dialogId} onSelect={openMetric} />
            : <ol>{review.findings.advice.map((text, index) => <li key={index}>
              <FindingText text={text} review={review} dialogId={dialogId} onSelect={openMetric} />
            </li>)}</ol>}
        </section>}
        <section aria-label="Analisis per area">
          <h3>Analisis per area</h3>
          <div className={styles.grid}>
            {(review.version === 2 ? CURRENT_MONTHLY_AREAS : MONTHLY_AREAS).map(area => <MonthlyAreaCard key={area} area={area} review={review} dialogId={dialogId} onSelect={openMetric} changes={query.changes}
              expanded={preference.areas[area] !== false} toggle={() => save({
                ...preference, areas: { ...preference.areas, [area]: preference.areas[area] === false },
              })} />)}
          </div>
        </section>
        {surface === "chat" && <Link className={styles.secondary} href={MONTHLY_REVIEW_HREF} scroll={false} prefetch={false} onClick={onNavigate}>
          Buka Laporan Keuangan <ArrowUpRight size={15} aria-hidden="true" />
        </Link>}
      </>}
    </div>
    {selected && <MonthlySourceDialog review={selected.revision} metric={selected.metric} scope={query.scope}
      dialogId={dialogId} changes={selected.changes ?? (selected.revision.generatedAt === review?.generatedAt ? query.changes : undefined)}
      initialChanges={selected.compare} onClose={() => {
        setSelected(null);
        requestAnimationFrame(() => returnFocus.current?.focus({ preventScroll: true }));
      }} />}
  </section>;
}

function MonthlyReportQuery({ requestedOpen }: { requestedOpen?: boolean }) {
  const query = useMonthlyFinancialAnalysis();
  return query.allowed ? <MonthlyReviewPanel query={query} requestedOpen={requestedOpen} /> : null;
}

export function MonthlyFinancialReportSection({ requestedOpen }: { requestedOpen?: boolean }) {
  const access = useFinancialAnalysisAccess();
  return access.weekly ? <MonthlyReportQuery key={JSON.stringify(access.scope)} requestedOpen={requestedOpen} /> : null;
}
