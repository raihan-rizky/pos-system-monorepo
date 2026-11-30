"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FinancialAnalysisRequestError, isFinancialAnalysisDenied } from "./financial-analysis-client";
import { useFinancialAnalysisAccess } from "./use-financial-analysis";
import type { MonthlyMetricKey, MonthlyReview, MonthlyReviewResponse, MonthlySourceResponse, MonthlySourceChanges } from "./monthly-contracts";

const endpoint = "/api/finance/ai-analysis/monthly";
export const MONTHLY_REVIEW_HREF = "/financial-report?analysis=monthly";
type Revision = Pick<MonthlyReview, "id" | "generatedAt" | "revisionId">;

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init });
  if (!response.ok) throw new FinancialAnalysisRequestError(response.status);
  return response.json() as Promise<T>;
}

export const monthlyReviewQueryKey = (scope: readonly unknown[]) => ["financial-analysis", "monthly", ...scope] as const;

export function useMonthlyFinancialAnalysis() {
  const access = useFinancialAnalysisAccess();
  const queryClient = useQueryClient();
  const key = monthlyReviewQueryKey(access.scope);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => request<MonthlyReviewResponse>(endpoint, { signal }),
    enabled: access.weekly,
    staleTime: 30_000,
    refetchInterval: 5 * 60_000,
    retry: false,
  });
  const review = query.data?.review;
  const changes = useQuery({
    queryKey: [...key, "changes", review?.revisionId, review?.generatedAt],
    queryFn: ({ signal }) => request<MonthlySourceChanges>(
      '/api/finance/ai-analysis/monthly/changes?' + monthlyRevisionParams(review!), { signal },
    ),
    enabled: access.weekly && review?.version === 2 && !isFinancialAnalysisDenied(query.error),
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    retry: false,
  });
  const generation = useMutation({
    mutationFn: () => request<MonthlyReviewResponse>(endpoint, { method: "POST" }),
    onMutate: () => ({ key }),
    onSuccess: async (response, _, context) => {
      await queryClient.cancelQueries({ queryKey: context.key });
      queryClient.setQueryData(context.key, response);
    },
    onError: (error, _, context) => {
      if (context && isFinancialAnalysisDenied(error)) void queryClient.invalidateQueries({ queryKey: context.key });
    },
  });
  const mark = useMutation({
    mutationFn: ({ id, generatedAt }: Revision) => request<{ unread: false }>(endpoint, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, generatedAt }),
    }),
    onMutate: () => ({ key }),
    onSuccess: (_, sent, context) => queryClient.setQueryData<MonthlyReviewResponse>(context.key, current =>
      current?.review?.id === sent.id && current.review.generatedAt === sent.generatedAt ? { ...current, unread: false } : current),
    onError: (_, __, context) => {
      if (context) void queryClient.invalidateQueries({ queryKey: context.key });
    },
  });
  const denied = isFinancialAnalysisDenied(query.error);
  const allowed = access.weekly && !denied;
  const data = allowed ? query.data : undefined;
  return {
    scope: access.scope,
    allowed,
    review: data?.review ?? null,
    changes: data?.review ? changes.data : undefined,
    unread: Boolean(data?.review && data.unread),
    canGenerate: Boolean(data?.canGenerate && access.chartWrite && !isFinancialAnalysisDenied(generation.error)),
    loading: allowed && query.isPending,
    failed: allowed && query.isError && !data?.review,
    generating: generation.isPending,
    generationFailed: generation.isError && !denied,
    generationStatus: generation.error instanceof FinancialAnalysisRequestError ? generation.error.status : null,
    retry: query.refetch,
    generate: generation.mutate,
    markRead: mark.mutate,
  };
}

export function fetchMonthlySource(revision: Revision, metric: MonthlyMetricKey, group: number, offset: number, signal: AbortSignal) {
  const params = monthlyRevisionParams(revision);
  params.set("metric", metric);
  params.set("group", String(group));
  params.set("offset", String(offset));
  return request<MonthlySourceResponse>(`${endpoint}/source?${params}`, { signal });
}

export function monthlyRevisionParams(revision: Revision) {
  const params = new URLSearchParams({ id: revision.id, generatedAt: revision.generatedAt });
  if (revision.revisionId) params.set("revisionId", revision.revisionId);
  return params;
}
