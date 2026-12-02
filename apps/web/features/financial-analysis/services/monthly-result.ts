import { z } from "zod";
import { FINANCIAL_ANALYSIS_STATUSES } from "../contracts";
import { CURRENT_MONTHLY_AREAS, CURRENT_MONTHLY_AREA_METRICS, MONTHLY_ADVICE_ICONS, MONTHLY_ADVICE_PRIORITIES, MONTHLY_SOURCE_KINDS, type CurrentMonthlyArea, MONTHLY_AREAS, MONTHLY_AREA_METRICS, MONTHLY_METRICS, parseGroundedFinding, type MonthlyMetrics } from "../monthly-contracts";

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

const reviewFields = {
  dateTo: z.iso.date(),
  metrics: z.partialRecord(z.enum(MONTHLY_METRICS), metric),
  points: z.array(points).min(1).max(7),
};
const advice = z.strictObject({
  action: text, metric: z.enum(MONTHLY_METRICS), purpose: text,
  icon: z.enum(MONTHLY_ADVICE_ICONS), priority: z.enum(MONTHLY_ADVICE_PRIORITIES),
});
const currentAreaFinding = z.strictObject({ status, points: z.array(text).min(1).max(2) }).refine(
  ({ points }) => new Set(points.map(point => point.toLocaleLowerCase("id"))).size === points.length,
  { path: ["points"], message: "Temuan harus berbeda." },
);
const currentFindings = z.strictObject({
  conclusion: finding, areas: z.record(z.enum(CURRENT_MONTHLY_AREAS), currentAreaFinding), advice: z.array(advice).max(3),
});
const comparison = z.strictObject({ current: period, previous: period });
const currentReviewFields = { ...reviewFields, version: z.literal(2), comparison: comparison.nullish(), closedThrough: z.iso.date().optional() };
export const monthlyReviewSchema = z.union([
  z.strictObject({ ...reviewFields, version: z.literal(1).optional(), findings, partialProfit: z.boolean() }),
  z.strictObject({ ...currentReviewFields, findings: currentFindings }),
  z.strictObject({ ...currentReviewFields, findings: z.null(), summaryStatus: z.enum(["retrying", "unavailable"]) }),
]);

const sourceRow = z.strictObject({
  id: z.string(), label: z.string(), date: z.iso.date(), value: z.number().nullable(),
  invoiceId: z.string().optional(),
  kind: z.enum(MONTHLY_SOURCE_KINDS).optional(),
  lines: z.array(z.strictObject({ label: z.string(), revenue: z.number(), cost: z.number().nullable() })).optional(),
});

export const monthlySourceSchema = z.strictObject({
  breakdown: z.array(metric.partial({ unit: true })),
  notes: z.array(z.string()),
  groups: z.array(z.strictObject({ label: z.string(), range: period.optional(), moneyTone: z.enum(["positive", "negative"]).optional(), rows: z.array(sourceRow) })),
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

export const currentMonthlyFindingsJsonSchema = objectSchema({
  conclusion: findingJsonSchema,
  areas: objectSchema(Object.fromEntries(CURRENT_MONTHLY_AREAS.map(area => [area, objectSchema({
    status: { type: "string", enum: FINANCIAL_ANALYSIS_STATUSES },
    points: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 2 },
  })]))),
  advice: { type: "array", maxItems: 3, items: objectSchema({
    action: { type: "string" }, metric: { type: "string", enum: MONTHLY_METRICS },
    purpose: { type: "string" }, icon: { type: "string", enum: MONTHLY_ADVICE_ICONS },
    priority: { type: "string", enum: MONTHLY_ADVICE_PRIORITIES },
  }) },
});

const actionVerb = /^(?:prioritaskan|tagih|jadwalkan|susun|cocokkan|verifikasi|periksa|telusuri|tinjau|pantau|alokasikan|konfirmasi|atur|hubungi|bagi|buat|negosiasikan|catat|lengkapi|evaluasi|kurangi|tunda)\b/iu;
const directions: Partial<Record<(typeof MONTHLY_METRICS)[number], true>> = { revenueChange: true, customerChange: true };

export function currentMonthlyFindingsSchema(metrics: MonthlyMetrics, limitedAreas: CurrentMonthlyArea[]) {
  return currentFindings.superRefine((result, context) => {
    const invalid = (path: Array<string | number>) => context.addIssue({
      code: "custom", path, message: "Temuan atau saran belum cocok dengan sumber angka.",
    });
    const references = (written: string, allowed: readonly string[], path: Array<string | number>) => {
      try {
        const keys = [...new Set(parseGroundedFinding(written, allowed).flatMap(part => "metric" in part ? [part.metric] : []))].sort();
        for (const [, direction] of written.matchAll(/\b(naik|turun)\b/giu)) {
          if (!keys.some(key => directions[key] && (direction.toLowerCase() === "naik"
            ? (metrics[key]?.value ?? 0) > 0 : (metrics[key]?.value ?? 0) < 0))) invalid(path);
        }
        return keys;
      } catch {
        invalid(path);
        return [];
      }
    };
    const refs = Object.keys(metrics);
    if (!references(result.conclusion.text, refs, ["conclusion", "text"]).length) invalid(["conclusion", "text"]);
    for (const area of CURRENT_MONTHLY_AREAS) {
      const { status, points } = result.areas[area];
      const allowed = CURRENT_MONTHLY_AREA_METRICS[area].filter(key => metrics[key] !== undefined);
      const limited = limitedAreas.includes(area);
      const path = ["areas", area, "points"];
      if ((status === "limited") !== limited) invalid(["areas", area, "status"]);
      if (!limited && points.length !== 2) invalid(path);
      const cited = points.map((point, index) => {
        const keys = references(point, allowed, [...path, index]);
        if (!keys.length && (!limited || !/\b(belum|tidak)\b/iu.test(point))) invalid([...path, index]);
        return keys;
      });
      if ((allowed.length && cited.every(keys => !keys.length))
        || (cited[0].length && cited[0].join(",") === cited[1]?.join(","))) invalid(path);
    }
    const seen = new Set<string>();
    result.advice.forEach(({ action, metric, purpose, priority }, index) => {
      references(action, [], ["advice", index, "action"]);
      references(purpose, [], ["advice", index, "purpose"]);
      if (!actionVerb.test(action) || !metrics[metric] || seen.has(metric)
        || (priority === "high" && !(metric === "netCash" && (metrics.netCash?.value ?? 0) < 0))) invalid(["advice", index]);
      seen.add(metric);
    });
  });
}
