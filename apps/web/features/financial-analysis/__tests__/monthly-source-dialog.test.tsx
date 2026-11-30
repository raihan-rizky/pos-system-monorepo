import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MonthlySourceDialog } from "../components/MonthlySourceDialog";
import { FinancialAnalysisRequestError } from "../financial-analysis-client";
import { MONTHLY_AREAS, type MonthlyFindings, type MonthlyReview } from "../monthly-contracts";

const mocks = vi.hoisted(() => ({ useQuery: vi.fn(), invalidate: vi.fn(), fetchSource: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: mocks.useQuery,
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
vi.mock("../use-monthly-financial-analysis", () => ({
  fetchMonthlySource: mocks.fetchSource,
  monthlyReviewQueryKey: (scope: readonly unknown[]) => ["financial-analysis", "monthly", ...scope],
}));

const scope = ["store", "owner", "OWNER", "rbac"];
const limited: MonthlyFindings["areas"]["sales"] = { status: "limited", points: ["Angka utama belum tersedia.", "Pembanding periode belum tersedia."] };
const review: MonthlyReview = {
  id: "review", dateFrom: "2026-11-01", dateTo: "2026-11-30", generatedAt: "2026-11-30T05:00:00.000Z",
  metrics: { revenue: { value: 50000, label: "Omzet", unit: "IDR" } }, points: [], partialProfit: false,
  findings: {
    conclusion: { status: "limited", text: "Data belum cukup." },
    areas: Object.fromEntries(MONTHLY_AREAS.map(area => [area, limited])) as MonthlyFindings["areas"],
    advice: [],
  },
};

describe("monthly source revision changes", () => {
  it.each([0, 1])("refreshes the scoped review when source query %i returns 404", async queryIndex => {
    const error = new FinancialAnalysisRequestError(404);
    mocks.useQuery.mockReset().mockReturnValue({ isPending: true });
    mocks.invalidate.mockReset().mockResolvedValue(undefined);
    mocks.fetchSource.mockReset().mockRejectedValue(error);

    renderToStaticMarkup(<MonthlySourceDialog review={review} metric="revenue" scope={scope} dialogId="source" onClose={vi.fn()} />);
    const query = mocks.useQuery.mock.calls[queryIndex][0];
    await expect(query.queryFn({ signal: new AbortController().signal })).rejects.toBe(error);
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["financial-analysis", "monthly", ...scope], exact: true });
  });
});
