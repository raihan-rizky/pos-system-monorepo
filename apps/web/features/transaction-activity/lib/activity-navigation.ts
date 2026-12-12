import { RECEIPT_CHANGE_SECTIONS } from "../../receipt-changes/lib/receipt-change-description";
import { parseWibDay } from "../server/retention";
import { TRANSACTION_ACTIVITY_SOURCES } from "../types";

export type ActivityNavigationFilters = {
  search: string;
  source: string;
  kind: string;
  actor: string;
  dateFrom: string;
  dateTo: string;
  section: string;
};
export type ActivityNavigationState = {
  filters: ActivityNavigationFilters;
  transactionId: string;
  activityId: string;
};

const filterKeys = ["search", "source", "kind", "actor", "dateFrom", "dateTo", "section"] as const;
const allowedKeys = new Set<string>(["tab", ...filterKeys, "transactionId", "activityId"]);
const invalidCharacters = /[\u0000-\u001f\u007f\\]/;
const identifier = /^[A-Za-z0-9_-]{1,120}$/;
const maxLocationLength = 2048;

export function createActivityNavigationState(): ActivityNavigationState {
  return {
    filters: { search: "", source: "", kind: "", actor: "", dateFrom: "", dateTo: "", section: "" },
    transactionId: "",
    activityId: "",
  };
}

export function parseActivityNavigation(params: URLSearchParams): ActivityNavigationState | null {
  if (params.toString().length > maxLocationLength || params.get("tab") !== "aktivitas") return null;
  for (const [key, value] of params) {
    if (invalidCharacters.test(key) || invalidCharacters.test(value)) return null;
    if (allowedKeys.has(key) && params.getAll(key).length !== 1) return null;
  }
  const state = createActivityNavigationState();
  for (const key of filterKeys) state.filters[key] = params.get(key)?.trim() ?? "";
  const filters = state.filters;
  if (filters.search.length > 120 || filters.actor.length > 100 || filters.kind.length > 100) return null;
  if (filters.source && !TRANSACTION_ACTIVITY_SOURCES.some(source => source === filters.source)) return null;
  if (filters.section) {
    if (!RECEIPT_CHANGE_SECTIONS.some(section => section === filters.section)) return null;
    if (filters.source && filters.source !== "receipt_change") return null;
    filters.source = "receipt_change";
  }
  if (filters.dateFrom && !parseWibDay(filters.dateFrom) || filters.dateTo && !parseWibDay(filters.dateTo)) return null;
  if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) return null;
  for (const key of ["transactionId", "activityId"] as const) {
    const value = params.get(key) ?? "";
    if (value && !identifier.test(value)) return null;
    state[key] = value;
  }
  if (!state.transactionId) state.activityId = "";
  return state;
}

export function buildActivityHistoryHref(state: ActivityNavigationState): string {
  const params = new URLSearchParams({ tab: "aktivitas" });
  for (const key of filterKeys) {
    const value = state.filters[key].trim();
    if (value) params.set(key, value);
  }
  if (state.transactionId) {
    params.set("transactionId", state.transactionId);
    if (state.activityId) params.set("activityId", state.activityId);
  }
  return `/history?${params}`;
}

export function validateActivityReturnTo(value: unknown): string | null {
  if (typeof value !== "string" || value.length > maxLocationLength || invalidCharacters.test(value)) return null;
  if (!value.startsWith("/history?") || value.includes("#")) return null;
  const state = parseActivityNavigation(new URLSearchParams(value.slice("/history?".length)));
  if (!state) return null;
  const href = buildActivityHistoryHref(state);
  return href.length <= maxLocationLength ? href : null;
}

export function buildReceiptChangeHref({ transactionId, receiptChangeId, returnTo }: {
  transactionId: string;
  receiptChangeId?: string | null;
  returnTo?: string | null;
}): string | null {
  if (!identifier.test(transactionId) || !receiptChangeId || !identifier.test(receiptChangeId)) return null;
  const params = new URLSearchParams({ change: receiptChangeId });
  const safeReturnTo = validateActivityReturnTo(returnTo);
  if (safeReturnTo) params.set("returnTo", safeReturnTo);
  return `/history/receipt-changes/${encodeURIComponent(transactionId)}?${params}`;
}

export function updateActivityNavigation(state: ActivityNavigationState, patch: Partial<ActivityNavigationFilters>): ActivityNavigationState {
  const filters = { ...state.filters, ...patch };
  if (patch.source !== undefined && patch.source !== state.filters.source) {
    filters.kind = "";
    filters.section = "";
  }
  if (patch.section && patch.source === undefined && filters.source !== "receipt_change") {
    filters.source = "receipt_change";
    filters.kind = "";
  }
  if (filters.source !== "receipt_change") filters.section = "";
  if (filterKeys.every(key => state.filters[key] === filters[key])) return state;
  return { filters, transactionId: "", activityId: "" };
}

export function resetActivityNavigation(_state: ActivityNavigationState): ActivityNavigationState {
  return createActivityNavigationState();
}
