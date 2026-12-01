import { z } from "zod";
import { FINANCIAL_ANALYSIS_STATUSES } from "../contracts";

const bullet = z.string().trim().min(1).max(180);
const status = z.enum(FINANCIAL_ANALYSIS_STATUSES);
export const chartFindingSchema = z.strictObject({ status, bullets: z.array(bullet).min(1).max(3) });
const weeklyFindingSchema = z.strictObject({ status, bullets: z.array(bullet).min(1).max(2) });

export const weeklyFindingsSchema = z.strictObject({
  conclusion: weeklyFindingSchema,
  areas: z.strictObject({
    profitability: weeklyFindingSchema,
    cashFlow: weeklyFindingSchema,
    balances: weeklyFindingSchema,
  }),
});

const period = z.strictObject({ dateFrom: z.iso.date(), dateTo: z.iso.date() });

export const weeklyResultSchema = weeklyFindingsSchema.extend({
  comparison: period.optional(),
  weeks: z.array(period.extend({
    grossProfit: z.number().nullable(),
    netCash: z.number().nullable(),
    receivables: z.number().nullable(),
    payables: z.number().nullable(),
  })),
}).refine(({ weeks, comparison }) => weeks.length === (comparison ? 2 : 7));

// Keep the provider schema limited to supported structured-output keywords.
// The validators above enforce Indonesian text length and result-size bounds locally.
function jsonObject(properties: Record<string, unknown>) {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}

export const chartFindingJsonSchema = jsonObject({
  status: { type: "string", enum: FINANCIAL_ANALYSIS_STATUSES },
  bullets: { type: "array", items: { type: "string" } },
});

export const weeklyFindingsJsonSchema = jsonObject({
  conclusion: chartFindingJsonSchema,
  areas: jsonObject({
    profitability: chartFindingJsonSchema,
    cashFlow: chartFindingJsonSchema,
    balances: chartFindingJsonSchema,
  }),
});
