import { jakartaToday } from "@/features/financial-report/helpers/daily-income";
import type { FinancialDateRange } from "./contracts";

const DAY_MS = 86_400_000;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function calendarDate(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}

function dateKey(value: number): string {
  return new Date(value).toISOString().slice(0, 10);
}

export function parseFinancialDateRange(dateFrom: string | null, dateTo: string | null): FinancialDateRange | null {
  if (!dateFrom || !dateTo || !DATE_KEY.test(dateFrom) || !DATE_KEY.test(dateTo)) return null;
  const start = calendarDate(dateFrom).getTime();
  const end = calendarDate(dateTo).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || jakartaToday(new Date(start)) !== dateFrom || jakartaToday(new Date(end)) !== dateTo) return null;
  if (end < start || end - start >= 366 * DAY_MS) return null;
  return { dateFrom, dateTo };
}

export function getCompletedFinancialWeeks(now: Date): FinancialDateRange[] {
  const today = calendarDate(jakartaToday(now));
  const currentMonday = today.getTime() - ((today.getUTCDay() + 6) % 7) * DAY_MS;
  return Array.from({ length: 7 }, (_, index) => {
    const start = currentMonday - (7 - index) * 7 * DAY_MS;
    return { dateFrom: dateKey(start), dateTo: dateKey(start + 6 * DAY_MS) };
  });
}

export function getPreviousFinancialRange(range: FinancialDateRange): FinancialDateRange | null {
  const start = calendarDate(range.dateFrom).getTime();
  const end = calendarDate(range.dateTo).getTime();
  const previousStart = dateKey(start - (end - start + DAY_MS));
  return parseFinancialDateRange(previousStart, dateKey(start - DAY_MS));
}

export function getLastCompletedFinancialDay(now: Date): Date {
  const midnight = new Date(`${jakartaToday(now)}T00:00:00+07:00`);
  return new Date(midnight.getTime() - 1);
}
