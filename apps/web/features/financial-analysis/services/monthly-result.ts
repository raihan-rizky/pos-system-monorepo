import { z } from "zod";
import { FINANCIAL_ANALYSIS_STATUSES } from "../contracts";
import { MONTHLY_AREAS, MONTHLY_AREA_METRICS, MONTHLY_METRICS, parseGroundedFinding, type MonthlyMetrics } from "../monthly-contracts";

const text = z.string().trim().min(1).max(220);
const status = z.enum(FINANCIAL_ANALYSIS_STATUSES);
const finding = z.strictObject({ status, text });
const areaFinding = z.strictObject({ status, points: z.tuple([text, text]) }).refine(
  ({ points: [first, second] }) => first.toLocaleLowerCase("id") !== second.toLocaleLowerCase("id"),
  { path: ["points"], message: "Kedua temuan harus berbeda." },
);
const findings = z.strictObject({
  conclusion: finding,
  areas: z.record(z.enum(MONTHLY_AREAS), areaFinding),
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
const areaFindingJsonSchema = objectSchema({
  status: { type: "string", enum: FINANCIAL_ANALYSIS_STATUSES },
  points: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 2 },
});
export const monthlyFindingsJsonSchema = objectSchema({
  conclusion: findingJsonSchema,
  areas: objectSchema(Object.fromEntries(MONTHLY_AREAS.map(area => [area, areaFindingJsonSchema]))),
  advice: { type: "array", items: { type: "string" } },
});

export function monthlyFindingsSchema(metrics: MonthlyMetrics) {
  const refs = Object.keys(metrics);
  return findings.superRefine((result, context) => {
    const validateText = (text: string, path: Array<string | number>, allowed: readonly string[], needsReference: boolean) => {
      try {
        const parts = parseGroundedFinding(text, allowed);
        const cited = [...new Set(parts.flatMap(part => "metric" in part ? [part.metric] : []))].sort();
        if (needsReference && !cited.length) throw new Error("Referensi wajib.");
        for (const [, word] of text.matchAll(/\b(naik|turun)\b/giu)) {
          const change = metrics.revenueChange?.value ?? 0;
          if (!cited.includes("revenueChange") || (word.toLowerCase() === "naik" ? change <= 0 : change >= 0)) {
            throw new Error("Arah perubahan tidak sesuai pembanding.");
          }
        }
        return cited;
      } catch {
        context.addIssue({ code: "custom", path, message: "Temuan belum bisa dicocokkan dengan data laporan." });
        return [];
      }
    };

    validateText(result.conclusion.text, ["conclusion", "text"], refs, true);
    result.advice.forEach((advice, index) => validateText(advice, ["advice", index], refs, true));
    for (const area of MONTHLY_AREAS) {
      const finding = result.areas[area];
      const allowed = MONTHLY_AREA_METRICS[area].filter(metric => metrics[metric] !== undefined);
      const hasMissingData = allowed.length < MONTHLY_AREA_METRICS[area].length;
      const path = ["areas", area, "points"];
      const cited = finding.points.map((point, index) => {
        const describesLimitation = finding.status === "limited" && hasMissingData && /\b(belum|tidak)\b/iu.test(point);
        return validateText(point, [...path, index], allowed, !describesLimitation);
      });
      if ((allowed.length > 0 && cited.every(point => point.length === 0))
        || (cited[0].length > 0 && cited[0].join(",") === cited[1].join(","))) {
        context.addIssue({ code: "custom", path, message: "Temuan per area harus memakai bukti yang tersedia dan membahas hal berbeda." });
      }
    }
  });
}
