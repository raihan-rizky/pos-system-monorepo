const wibOffsetMs = 7 * 60 * 60 * 1_000;
const oneDayMs = 24 * 60 * 60 * 1_000;

export function wibDay(timestamp: Date): string {
  return new Date(timestamp.getTime() + wibOffsetMs).toISOString().slice(0, 10);
}

export function parseWibDay(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = new Date(value + "T00:00:00+07:00");
  return Number.isFinite(timestamp.getTime()) && wibDay(timestamp) === value ? timestamp : null;
}

export function recentWibDays(timestamp: Date): string[] {
  return Array.from({ length: 7 }, (_, index) =>
    wibDay(new Date(timestamp.getTime() - (6 - index) * oneDayMs)),
  );
}

export function activityExpiresAt(occurredAt: Date): Date {
  const local = new Date(occurredAt.getTime() + wibOffsetMs);
  const day = local.getUTCDate();
  local.setUTCDate(1);
  local.setUTCMonth(local.getUTCMonth() + 2);
  const endOfMonth = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
  local.setUTCDate(Math.min(day, endOfMonth));
  return new Date(local.getTime() - wibOffsetMs);
}
