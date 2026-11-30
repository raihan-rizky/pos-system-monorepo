import { createHash } from "node:crypto";
import { MONTHLY_METRICS, type MonthlyMetrics, type MonthlySourceFingerprints, type MonthlySources } from "../monthly-contracts";

const order = (values: unknown[]) => values.map(value => JSON.stringify(value)).sort();

export function fingerprintMonthlySources(metrics: MonthlyMetrics, sources: MonthlySources): MonthlySourceFingerprints {
  const fingerprints: MonthlySourceFingerprints = {};
  for (const key of MONTHLY_METRICS) {
    const metric = metrics[key];
    const source = sources[key];
    if (!metric || !source) continue;
    const breakdown = order(source.breakdown.map(row => [row.label, row.value, row.unit ?? null]));
    const groups = order(source.groups.map(group => [
      group.label,
      order(group.rows.map(row => [
        row.id, row.label, row.date, row.value, row.invoiceId ?? null, row.kind ?? null,
        row.lines?.map(line => [line.label, line.revenue, line.cost]) ?? null,
      ])),
    ]));
    const data = [metric.label, metric.value, metric.unit, breakdown, groups, [...source.notes].sort()];
    fingerprints[key] = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  }
  return fingerprints;
}
