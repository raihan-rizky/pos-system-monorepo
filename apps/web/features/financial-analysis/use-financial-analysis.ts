"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRole } from "@/components/providers/RoleProvider";
import { FINANCIAL_ANALYSIS_RESOURCE, type FinancialDateRange } from "./contracts";
import {
  canReadFinancialChart,
  canReadWeeklyReview,
  fetchFinancialChartReview,
  fetchWeeklyReview,
  FinancialAnalysisRequestError,
  isFinancialAnalysisDenied,
  isFinancialDateRange,
  markWeeklyReviewRead,
  type ChartReviewResponse,
  type WeeklyReviewResponse,
} from "./financial-analysis-client";

export function useFinancialAnalysisAccess() {
  const access = useRole();
  const scope = [access.storeId, access.userId, access.role, access.authorizationFingerprint] as const;
  const enabled = Boolean(access.storeId && access.userId && !access.isOfflineSession && !access.isSessionRecovering);
  const chart = enabled && canReadFinancialChart(access);
  return {
    scope,
    chart,
    chartWrite: chart && access.canPerform(FINANCIAL_ANALYSIS_RESOURCE, "create"),
    weekly: enabled && canReadWeeklyReview(access),
    salesPreview: chart && access.role === "OWNER",
  };
}

export function useWeeklyFinancialAnalysis(view?: "sales", scope?: "7d") {
  const access = useFinancialAnalysisAccess();
  const queryClient = useQueryClient();
  const allowed = view === "sales" ? access.salesPreview : access.weekly;
  const scopeKey = ["financial-analysis", "weekly", ...access.scope] as const;
  const key = [...scopeKey, view ?? "report", scope ?? "archive"] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchWeeklyReview(signal, view, scope),
    enabled: allowed,
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: 5 * 60_000,
  });
  const mark = useMutation({
    mutationFn: (id: string) => markWeeklyReviewRead(id, view, scope),
    onMutate: (id) => ({ id, scopeKey }),
    onSuccess: (_, __, context) => queryClient.setQueriesData<WeeklyReviewResponse>({ queryKey: context.scopeKey }, (current) =>
      current?.review?.id === context.id ? { ...current, unread: false } : current),
    onError: () => { void queryClient.invalidateQueries({ queryKey: key }); },
  });

  const denied = isFinancialAnalysisDenied(query.error);
  const weekly = allowed && !denied ? query.data : undefined;
  return {
    allowed: allowed && !denied,
    verified: query.isSuccess && !denied,
    denied,
    review: weekly?.review ?? null,
    unread: Boolean(weekly?.review && weekly.unread),
    loading: allowed && query.isPending,
    failed: query.isError && !denied && !weekly?.review,
    retry: query.refetch,
    markRead: mark.mutate,
  };
}

export function useChartFinancialAnalysis(range: FinancialDateRange, enabled: boolean, view?: "sales") {
  const queryClient = useQueryClient();
  const access = useFinancialAnalysisAccess();
  const key = ["financial-analysis", "chart", ...access.scope, view ?? "report", range.dateFrom, range.dateTo] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchFinancialChartReview(range, { view, signal }),
    enabled: enabled && (view === "sales" ? access.salesPreview : access.chart) && isFinancialDateRange(range),
    retry: false,
    staleTime: 30_000,
  });
  const generation = useMutation({
    mutationFn: (requestedRange: FinancialDateRange) => fetchFinancialChartReview(requestedRange, { view, method: "POST" }),
    onMutate: () => ({ key }),
    onSuccess: (response, _, context) => queryClient.setQueryData<ChartReviewResponse>(context.key, response),
    onError: (error, _, context) => {
      if (isFinancialAnalysisDenied(error) && context) void queryClient.invalidateQueries({ queryKey: context.key });
    },
  });

  const denied = isFinancialAnalysisDenied(query.error);
  const generationStatus = generation.error instanceof FinancialAnalysisRequestError ? generation.error.status : null;
  const analysis = denied ? null : query.data?.analysis ?? null;
  return {
    analysis,
    verified: query.isSuccess && !denied,
    canGenerate: !denied && !isFinancialAnalysisDenied(generation.error) && query.data?.canGenerate === true && access.chartWrite,
    denied,
    loading: query.isPending,
    loadFailed: query.isError && !denied && !analysis,
    generationFailed: generation.isError && !denied,
    generationStatus,
    generating: generation.isPending,
    retry: query.refetch,
    generate: () => generation.mutate(range),
  };
}
