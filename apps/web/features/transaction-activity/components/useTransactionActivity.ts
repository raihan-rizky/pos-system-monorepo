"use client";

import { useEffect, useState } from "react";
import { type InfiniteData, type QueryKey, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import type { TransactionActivityEvent, TransactionActivityPage } from "../types";

const endpoint = "/api/transactions/activity";
const emptyIds: ReadonlySet<string> = new Set();

type Connection = "connecting" | "live" | "reconnecting";

export type ActivityScope = { userId: string; storeId: string; accessKey?: string };
export type ActivityFilters = {
  search: string;
  source: string;
  kind: string;
  actor: string;
  dateFrom: string;
  dateTo: string;
  section?: string;
};

class ActivityRequestError extends Error {
  constructor(readonly status: number) {
    super("Aktivitas belum dapat dimuat.");
  }
}

export function isActivityAccessDenied(error: unknown) {
  return error instanceof ActivityRequestError && (error.status === 401 || error.status === 403);
}

export function useActivityQuery(scope: ActivityScope, filters: ActivityFilters | null, transactionId?: string) {
  const params = new URLSearchParams();
  if (filters) {
    for (const [name, value] of Object.entries(filters)) {
      if (value?.trim()) params.set(name, value.trim());
    }
  }
  const searchParams = params.toString();
  const path = filters ? endpoint : `/api/transactions/${encodeURIComponent(transactionId ?? "")}/activity`;
  const query = useInfiniteQuery<TransactionActivityPage, Error, InfiniteData<TransactionActivityPage, string | null>, QueryKey, string | null>({
    queryKey: ["transaction-activity", scope.userId, scope.storeId, scope.accessKey ?? "", path, searchParams],
    enabled: Boolean(filters || transactionId),
    initialPageParam: null,
    getNextPageParam: (page) => page.nextCursor,
    gcTime: 0,
    retry: (failures, error) => failures < 1 && !isActivityAccessDenied(error),
    queryFn: async ({ pageParam, signal }): Promise<TransactionActivityPage> => {
      const requestParams = new URLSearchParams(searchParams);
      if (pageParam) requestParams.set("cursor", pageParam);
      const search = requestParams.toString();
      const response = await fetch(search ? `${path}?${search}` : path, { cache: "no-store", signal });
      if (!response.ok) throw new ActivityRequestError(response.status);
      return response.json();
    },
  });
  return { query, viewKey: `${path}?${searchParams}` };
}

export function useActivityStream({ userId, storeId }: ActivityScope, enabled: boolean) {
  const client = useQueryClient();
  const [connection, setConnection] = useState<Connection>("connecting");

  useEffect(() => {
    if (!enabled) return;
    let source: EventSource | undefined;
    let disposed = false;
    let refreshPending = false;
    let refreshing = false;
    let refreshTimer: number | undefined;
    let reopenTimer: number | undefined;
    let reopenDelay = 1000;
    let connected = false;

    const queryKey = ["transaction-activity", userId, storeId];

    const flush = async () => {
      refreshTimer = undefined;
      refreshPending = false;
      refreshing = true;
      const alreadyFetching = client.isFetching({ queryKey }) > 0;
      try {
        await client.invalidateQueries({ queryKey }, { cancelRefetch: false });
      } finally {
        refreshing = false;
        // Re-read a request that was already in flight when the event arrived.
        if (refreshPending || alreadyFetching) scheduleRefresh();
      }
    };

    function scheduleRefresh() {
      if (disposed) return;
      refreshPending = true;
      if (!refreshing && refreshTimer === undefined) {
        refreshTimer = window.setTimeout(() => void flush(), 140);
      }
    }

    function onReady() {
      connected = true;
      reopenDelay = 1000;
      setConnection("live");
      scheduleRefresh();
    }

    function onOffline() {
      connected = false;
      setConnection("reconnecting");
      scheduleRefresh();
    }

    function onError() {
      onOffline();
      // EventSource retries interrupted connections. A terminal response needs a fresh instance.
      if (source?.readyState === EventSource.CLOSED) {
        close();
        reopenTimer = window.setTimeout(open, reopenDelay);
        reopenDelay = Math.min(reopenDelay * 2, 30_000);
      }
    }

    function close() {
      source?.removeEventListener("ready", onReady);
      source?.removeEventListener("activity", scheduleRefresh);
      source?.removeEventListener("offline", onOffline);
      source?.removeEventListener("error", onError);
      source?.close();
      source = undefined;
    }

    function open() {
      if (typeof EventSource === "undefined") {
        setConnection("reconnecting");
        return;
      }
      source = new EventSource(`${endpoint}/stream`);
      source.addEventListener("ready", onReady);
      source.addEventListener("activity", scheduleRefresh);
      source.addEventListener("offline", onOffline);
      source.addEventListener("error", onError);
    }

    open();
    const pollWhileDisconnected = window.setInterval(() => {
      if (!connected) scheduleRefresh();
    }, 30_000);

    return () => {
      disposed = true;
      window.clearTimeout(refreshTimer);
      window.clearTimeout(reopenTimer);
      window.clearInterval(pollWhileDisconnected);
      close();
    };
  }, [client, enabled, storeId, userId]);

  return connection;
}

type ArrivalState = {
  viewKey: string;
  head: readonly TransactionActivityEvent[] | undefined;
  active: ReadonlySet<string>;
};

export function useActivityArrivals(viewKey: string, head: readonly TransactionActivityEvent[] | undefined) {
  const [state, setState] = useState<ArrivalState>({ viewKey, head, active: emptyIds });
  if (state.viewKey !== viewKey || state.head !== head) {
    let active = emptyIds;
    if (state.viewKey === viewKey && state.head && head) {
      const known = new Set(state.head.map(({ id }) => id));
      const oldest = state.head.at(-1)?.occurredAt;
      const arrivals = head.filter(({ id, occurredAt }) => !known.has(id)
        && (!oldest || Date.parse(occurredAt) >= Date.parse(oldest)));
      active = arrivals.length ? new Set([...state.active, ...arrivals.map(({ id }) => id)]) : state.active;
    }
    setState({ viewKey, head, active });
  }

  useEffect(() => {
    if (!state.active.size) return;
    const timer = window.setTimeout(() => {
      setState((current) => current.active === state.active
        ? { ...current, active: emptyIds }
        : current);
    }, 1250);
    return () => window.clearTimeout(timer);
  }, [state.active]);

  return state.active;
}

function expirationOf(entry: TransactionActivityEvent) {
  return entry.expiresAt ? Date.parse(entry.expiresAt) : Number.POSITIVE_INFINITY;
}

export function useActivityExpiry({ userId, storeId }: ActivityScope, entries: readonly TransactionActivityEvent[], enabled: boolean) {
  const client = useQueryClient();
  const [observedTime, setObservedTime] = useState(() => Date.now());
  const nextExpiry = entries.reduce((earliest, entry) => {
    const expiry = expirationOf(entry);
    return expiry > observedTime ? Math.min(earliest, expiry) : earliest;
  }, Number.POSITIVE_INFINITY);

  useEffect(() => {
    if (!enabled || !Number.isFinite(nextExpiry)) return;
    let timer: number | undefined;
    let refreshed = false;

    function check() {
      if (refreshed) return;
      const now = Date.now();
      window.clearTimeout(timer);
      if (nextExpiry > now) {
        timer = window.setTimeout(check, Math.min(nextExpiry - now, 2_147_483_647));
        return;
      }
      refreshed = true;
      setObservedTime(now);
      void client.invalidateQueries({ queryKey: ["transaction-activity", userId, storeId] });
    }

    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [client, enabled, nextExpiry, storeId, userId]);

  return Math.max(observedTime, Date.now());
}

export function getRetainedActivity(entries: readonly TransactionActivityEvent[], now: number) {
  return entries.filter((entry) => expirationOf(entry) > now);
}

export function getActivityEvents(pages: readonly TransactionActivityPage[] = []) {
  return Array.from(new Map(pages.flatMap(({ data }) => data.map((entry) => [entry.id, entry] as const))).values());
}
