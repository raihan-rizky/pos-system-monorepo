import { z } from "zod";
import { FINANCIAL_ANALYSIS_STATUSES } from "../contracts";
import { MONTHLY_AREAS, MONTHLY_METRICS, parseGroundedFinding, type MonthlyMetrics } from "../monthly-contracts";

const text = z.string().trim().min(1).max(220);
const status = z.enum(FINANCIAL_ANALYSIS_STATUSES);
const finding = z.strictObject({ status, text });
const findings = z.strictObject({
  conclusion: finding,
  areas: z.record(z.enum(MONTHLY_AREAS), finding),
  advice: z.array(text).max(3),
});
const metric = z.strictObject({ label: z.string(), value: z.number(), unit: z.enum(["IDR", "percent", "count"]) });
const period = z.strictObject({ dateFrom: z.iso.date(), dateTo: z.iso.date() });
const points = period.extend({
  grossProfit: z.number().nullable(),
  netCash: z.number().nullable(),
  receivables: z.number().nullable(),
  payables: z.number().nullable(),
});

export const monthlyReviewSchema = z.strictObject({
  dateTo: z.iso.date(),
  metrics: z.partialRecord(z.enum(MONTHLY_METRICS), metric),
  findings,
  points: z.array(points).min(1).max(7),
  partialProfit: z.boolean(),
});

const sourceRow = z.strictObject({
  id: z.string(), label: z.string(), date: z.iso.date(), value: z.number().nullable(),
  invoiceId: z.string().optional(),
  lines: z.array(z.strictObject({ label: z.string(), revenue: z.number(), cost: z.number().nullable() })).optional(),
});

export const monthlySourceSchema = z.strictObject({
  breakdown: z.array(metric.partial({ unit: true })),
  notes: z.array(z.string()),
  groups: z.array(z.strictObject({ label: z.string(), range: period.optional(), rows: z.array(sourceRow) })),
});

function objectSchema(properties: Record<string, unknown>) {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}

const findingJsonSchema = objectSchema({ status: { type: "string", enum: FINANCIAL_ANALYSIS_STATUSES }, text: { type: "string" } });
export const monthlyFindingsJsonSchema = objectSchema({
  conclusion: findingJsonSchema,
  areas: objectSchema(Object.fromEntries(MONTHLY_AREAS.map(area => [area, findingJsonSchema]))),
  advice: { type: "array", items: { type: "string" } },
});

export function monthlyFindingsSchema(metrics: MonthlyMetrics) {
  const refs = Object.keys(metrics);
  return findings.superRefine((result, context) => {
    const entries = [
      { text: result.conclusion.text, path: ["conclusion", "text"], needsReference: true },
      ...MONTHLY_AREAS.map(area => ({
        text: result.areas[area].text, path: ["areas", area, "text"],
        needsReference: result.areas[area].status !== "limited",
      })),
      ...result.advice.map((advice, index) => ({ text: advice, path: ["advice", index], needsReference: true })),
    ];
    for (const entry of entries) {
      try {
        const parts = parseGroundedFinding(entry.text, refs);
        const cited = parts.flatMap(part => "metric" in part ? [part.metric] : []);
        if (entry.needsReference && !cited.length) throw new Error("Referensi wajib.");
        const direction = /\b(naik|turun)\b/giu;
        for (const [, word] of entry.text.matchAll(direction)) {
          const change = metrics.revenueChange?.value ?? 0;
          if (!cited.includes("revenueChange") || (word.toLowerCase() === "naik" ? change <= 0 : change >= 0)) {
            throw new Error("Arah perubahan tidak sesuai pembanding.");
          }
        }
      } catch {
        context.addIssue({ code: "custom", path: entry.path, message: "Temuan belum bisa dicocokkan dengan data laporan." });
      }
    }
  });
}
