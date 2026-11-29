import { ArrowLeftRight, Info, Minus, TrendingUp, TriangleAlert } from "lucide-react";
import type { FinancialAnalysisStatus, FinancialDateRange } from "../contracts";
import styles from "./financial-review.module.css";

const BADGES = {
  improving: { label: "Membaik", Icon: TrendingUp },
  stable: { label: "Stabil", Icon: Minus },
  mixed: { label: "Sinyal Campuran", Icon: ArrowLeftRight },
  attention: { label: "Perlu Perhatian", Icon: TriangleAlert },
  limited: { label: "Data Terbatas", Icon: Info },
} satisfies Record<FinancialAnalysisStatus, { label: string; Icon: typeof TrendingUp }>;

const UP_DIRECTIONS = new Set(["naik", "meningkat", "bertambah", "menguat"]);
const DIRECTIONS = /\b(naik|meningkat|bertambah|menguat|turun|menurun|berkurang|melemah)\b(?:\s+(?:sebesar\s+)?[+−-]?(?:Rp\s*)?\d+(?:[.,]\d+)*(?:\s?(?:%|poin persentase\b|poin\b|juta\b|ribu\b|jt\b|rb\b))?)?/giu;

const RANGE_FORMAT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta",
});
const WEEK_FORMAT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "short", timeZone: "Asia/Jakarta",
});
const SAVED_FORMAT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  timeZone: "Asia/Jakarta",
});
const COMPACT_RUPIAH = new Intl.NumberFormat("id-ID", {
  style: "currency", currency: "IDR", notation: "compact", maximumFractionDigits: 1,
});

function financeDate(iso: string) {
  return new Date(`${iso}T00:00:00+07:00`);
}

export function financialRangeLabel(range: FinancialDateRange, includeYear = true) {
  return (includeYear ? RANGE_FORMAT : WEEK_FORMAT).formatRange(financeDate(range.dateFrom), financeDate(range.dateTo));
}

export function financialWeekLabel(dateFrom: string) {
  return WEEK_FORMAT.format(financeDate(dateFrom));
}

export function compactFinancialRupiah(value: number) {
  return COMPACT_RUPIAH.format(value);
}

export function FinancialSavedTime({ dateTime }: { dateTime: string }) {
  return <time dateTime={dateTime}>Tersimpan {SAVED_FORMAT.format(new Date(dateTime))} WIB</time>;
}

export function FinancialStatusBadge({ status }: { status: FinancialAnalysisStatus }) {
  const { label, Icon } = BADGES[status];
  return <span className={styles.badge} data-finance-status={status}><Icon size={14} aria-hidden="true" />{label}</span>;
}

export function DirectionText({ text }: { text: string }) {
  const nodes: React.ReactNode[] = [];
  let offset = 0;
  for (const match of text.matchAll(DIRECTIONS)) {
    const start = match.index;
    nodes.push(text.slice(offset, start));
    nodes.push(<strong key={start} className={styles.direction} data-direction={UP_DIRECTIONS.has(match[1].toLowerCase()) ? "up" : "down"}>{match[0]}</strong>);
    offset = start + match[0].length;
  }
  nodes.push(text.slice(offset));
  return <>{nodes}</>;
}

export function FinancialFindingList({ bullets }: { bullets: readonly string[] }) {
  return <ul className={styles.findings}>{bullets.map((bullet, index) => <li key={index}><DirectionText text={bullet} /></li>)}</ul>;
}
