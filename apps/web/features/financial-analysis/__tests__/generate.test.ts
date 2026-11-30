import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateChartFinding, generateMonthlyFindings, generateWeeklyFindings } from "../services/generate";
import type { WeeklyFinancialReview } from "../contracts";
import { getMonthlyAnalysisRanges, MONTHLY_AREAS } from "../monthly-contracts";

const mocks = vi.hoisted(() => ({ create: vi.fn(), config: vi.fn() }));
vi.mock("openai", () => ({
  default: class OpenAI {
    chat = { completions: { create: mocks.create } };
  },
}));
vi.mock("@/lib/config/assistantProviderConfig", () => ({
  getAssistantProviderConfig: mocks.config,
}));

const finding = { status: "attention", bullets: ["Arus kas bersih turun Rp9 juta."] } as const;
const weekly = {
  conclusion: finding,
  areas: { profitability: finding, cashFlow: finding, balances: finding },
};
const previous: WeeklyFinancialReview = {
  id: "prior-should-not-be-sent",
  dateFrom: "2026-10-05",
  dateTo: "2026-11-22",
  generatedAt: "2026-11-23T00:00:00.000Z",
  conclusion: { status: "stable", bullets: ["Kas bersih stabil."] },
  areas: {
    profitability: { status: "stable", bullets: ["Laba stabil."] },
    cashFlow: { status: "stable", bullets: ["Kas bersih stabil."] },
    balances: { status: "stable", bullets: ["Piutang stabil."] },
  },
  weeks: [],
};

function respond(content: string | null, finishReason = "stop") {
  mocks.create.mockResolvedValueOnce({
    choices: [{ message: { content }, finish_reason: finishReason }],
    usage: { prompt_tokens: 320, completion_tokens: 300 },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.config.mockReturnValue({
    provider: "9router", model: "cx/gpt-6-luna(max)", apiKey: "test-key", baseURL: "http://example.test/v1",
  });
});

describe("financial analysis generation", () => {
  it("generates one concise typed result without asking the assistant to plan tools", async () => {
    respond(JSON.stringify(finding));
    await expect(generateChartFinding({ grossProfit: 32 })).resolves.toEqual(finding);
    expect(mocks.create).toHaveBeenCalledOnce();
    const [request] = mocks.create.mock.calls[0];
    expect(request).toMatchObject({ model: "cx/gpt-6-luna(max)", response_format: { type: "json_schema" } });
    expect(request).not.toHaveProperty("tools");
    expect(JSON.parse(request.messages.at(-1).content)).toEqual({ current: { grossProfit: 32 } });
  });

  it("uses compact previous findings alongside current weekly evidence in a single call", async () => {
    respond(JSON.stringify(weekly));
    await expect(generateWeeklyFindings({ netCash: -8 }, previous)).resolves.toEqual(weekly);
    expect(mocks.create).toHaveBeenCalledOnce();
    const prompt = mocks.create.mock.calls[0][0].messages.at(-1).content;
    expect(JSON.parse(prompt)).toMatchObject({ current: { netCash: -8 }, previous: { dateTo: "2026-11-22", conclusion: previous.conclusion } });
    expect(prompt).not.toContain(previous.id);
    expect(prompt).not.toContain("generatedAt");
    expect(prompt).not.toContain("weeks");
  });

  it("requests two structured points per monthly area with model-independent amounts", async () => {
    const area = { status: "limited", points: ["Angka utama belum tersedia.", "Pembanding periode belum dapat dinilai."] };
    const monthly = {
      conclusion: { status: "attention", text: "Saldo kas bersih {{netCash}}. Cek pengeluaran dulu." },
      areas: {
        ...Object.fromEntries(MONTHLY_AREAS.map(key => [key, area])),
        cashFlow: { status: "limited", points: ["Kas bersih tercatat {{netCash}}.", "Rincian kas masuk belum tersedia."] },
      },
      advice: ["Buka rincian kas bersih {{netCash}} untuk cek pembayaran terbesar."],
    };
    const evidence = {
      asOf: "2026-11-30", metrics: { netCash: { label: "Arus kas bersih", value: -900, unit: "IDR" as const } },
      partialProfit: false, comparison: getMonthlyAnalysisRanges(new Date("2026-11-30T00:00:00Z")).comparison,
      trend: [], previous: null,
    };
    respond(JSON.stringify(monthly));
    await expect(generateMonthlyFindings(evidence)).resolves.toEqual(monthly);
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      model: "cx/gpt-6-luna(max)", response_format: { json_schema: { name: "monthly_financial_analysis" } },
    });
    const prompt = mocks.create.mock.calls[0][0].messages[0].content as string;
    const example = prompt.split("Contoh JSON: ")[1]?.split(". Tulis")[0];
    expect(example).toBeDefined();
    expect(JSON.parse(example!)).toEqual({
      conclusion: { status: "stable", text: "Kas bersih tercatat {{netCash}}." },
      areas: Object.fromEntries(MONTHLY_AREAS.map(area => [
        area,
        area === "sales"
          ? { status: "improving", points: ["Omzet naik {{revenueChange}} dibanding periode setara.", "Pemasukan manual {{manualIncome}} ikut membentuk omzet."] }
          : { status: "limited", points: ["Angka utama belum tersedia.", "Pembanding periode belum dapat dinilai."] },
      ])),
      advice: ["Buka rincian {{netCash}}."],
    });
    respond(JSON.stringify({ ...monthly, advice: ["Potong pengeluaran Rp100."] }));
    await expect(generateMonthlyFindings(evidence)).rejects.toThrow();
  });

  it.each([
    ["invalid JSON", ":-)", "stop"],
    ["unknown status", JSON.stringify({ status: "other", bullets: ["Analisis"] }), "stop"],
    ["long visible output", JSON.stringify({ status: "stable", bullets: ["x".repeat(181)] }), "stop"],
    ["truncated output", JSON.stringify(finding), "length"],
  ])("rejects %s without repair calls", async (_case, content, finishReason) => {
    respond(content, finishReason);
    await expect(generateChartFinding({})).rejects.toThrow();
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it("does not fall back to another provider or model", async () => {
    mocks.config.mockReturnValueOnce({ provider: "nebius", model: "fallback" });
    await expect(generateChartFinding({})).rejects.toThrow();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
