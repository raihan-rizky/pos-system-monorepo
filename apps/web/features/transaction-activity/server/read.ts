import { db } from "@pos/db";
import type { Prisma } from "@pos/db";
import { TRANSACTION_ACTIVITY_SOURCES, type TransactionActivityPage, type TransactionActivitySource } from "../types";
import { parseWibDay, recentWibDays } from "./retention";

export class ActivityQueryError extends Error {}

type ActivityCursor = { occurredAt: Date; id: string };
type ActivityQuery = {
  limit: number;
  cursor?: ActivityCursor;
  search?: string;
  source?: TransactionActivitySource;
  kind?: string;
  actor?: string;
  dateFrom?: string;
  dateTo?: string;
};

const eventSelection = {
  id: true,
  transactionId: true,
  invoiceNumber: true,
  occurredAt: true,
  expiresAt: true,
  source: true,
  kind: true,
  actorName: true,
  label: true,
  summary: true,
  previousValue: true,
  nextValue: true,
} satisfies Prisma.TransactionActivitySelect;

function encodeCursor({ occurredAt, id }: ActivityCursor): string {
  return Buffer.from(JSON.stringify([occurredAt.toISOString(), id])).toString("base64url");
}

function decodeCursor(value: string): ActivityCursor {
  try {
    if (value.length > 300 || !/^[a-zA-Z0-9_-]+$/.test(value)) throw new Error();
    const decoded: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!Array.isArray(decoded) || decoded.length !== 2) throw new Error();
    const [timestamp, id] = decoded;
    if (typeof timestamp !== "string" || typeof id !== "string" || !/^[\w-]{1,120}$/.test(id)) throw new Error();
    const occurredAt = new Date(timestamp);
    if (occurredAt.toISOString() !== timestamp) throw new Error();
    return { occurredAt, id };
  } catch {
    throw new ActivityQueryError("Halaman aktivitas tidak valid. Muat ulang untuk melanjutkan.");
  }
}

export function parseActivityQuery(params: URLSearchParams): ActivityQuery {
  const search = params.get("search")?.trim();
  const actor = params.get("actor")?.trim();
  const kind = params.get("kind")?.trim();
  const rawSource = params.get("source");
  const source = TRANSACTION_ACTIVITY_SOURCES.find((value) => value === rawSource);
  if ((rawSource && !source) || (search && search.length > 120) || (actor && actor.length > 100) || (kind && kind.length > 100)) {
    throw new ActivityQueryError("Filter aktivitas tidak valid.");
  }
  const dateFrom = params.get("dateFrom") || undefined;
  const dateTo = params.get("dateTo") || undefined;
  if ((dateFrom && !parseWibDay(dateFrom)) || (dateTo && !parseWibDay(dateTo)) || (dateFrom && dateTo && dateFrom > dateTo)) {
    throw new ActivityQueryError("Rentang tanggal aktivitas tidak valid.");
  }
  const cursor = params.get("cursor");
  return { limit: 25, cursor: cursor ? decodeCursor(cursor) : undefined, search, actor, kind, source, dateFrom, dateTo };
}

export async function listTransactionActivities(
  storeId: string,
  query: ActivityQuery,
  { now = new Date(), transactionId }: { now?: Date; transactionId?: string } = {},
): Promise<TransactionActivityPage> {
  const identity = { storeId, expiresAt: { gt: now } };
  const scope: Prisma.TransactionActivityWhereInput = {
    ...identity,
    transactionId,
    source: query.source,
    kind: query.kind,
    actorName: query.actor ? { contains: query.actor, mode: "insensitive" } : undefined,
  };
  if (query.search) {
    const number = { contains: query.search, mode: "insensitive" } as const;
    scope.AND = [{ OR: [
      { invoiceNumber: number },
      { kind: { in: ["document.invoice-date", "document.draft_number_changed"] }, previousValue: number },
      { kind: "draft.approved", summary: number },
    ] }];
  }
  const where: Prisma.TransactionActivityWhereInput = {
    ...scope,
    activityDay: query.dateFrom || query.dateTo ? { gte: query.dateFrom, lte: query.dateTo } : undefined,
  };
  if (query.cursor) {
    const { occurredAt, id } = query.cursor;
    where.OR = [{ occurredAt: { lt: occurredAt } }, { occurredAt, id: { lt: id } }];
  }
  const recentDays = recentWibDays(now);
  const initialFeed = !transactionId && !query.cursor;
  const [rows, dayCounts, kinds] = await Promise.all([
    db.transactionActivity.findMany({
      where,
      select: eventSelection,
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
    }),
    initialFeed ? db.transactionActivity.groupBy({
      by: ["activityDay"],
      where: { ...scope, activityDay: { gte: recentDays[0], lte: recentDays.at(-1) } },
      _count: { _all: true },
    }) : undefined,
    initialFeed ? db.transactionActivity.groupBy({
      by: ["source", "kind", "label"],
      where: identity,
      orderBy: [{ source: "asc" }, { label: "asc" }],
    }) : undefined,
  ]);
  const page = rows.slice(0, query.limit);
  const result: TransactionActivityPage = {
    data: page.map((row) => ({
      ...row,
      source: row.source as TransactionActivitySource,
      occurredAt: row.occurredAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    })),
    nextCursor: rows.length > page.length ? encodeCursor(page[page.length - 1]) : null,
  };
  if (dayCounts) {
    const countsByDay = new Map(dayCounts.map((group) => [group.activityDay, group._count._all]));
    result.days = recentDays.map((date) => ({ date, count: countsByDay.get(date) ?? 0 }));
  }
  if (kinds) {
    const uniqueKinds = new Map(kinds.map((item) => [`${item.source}:${item.kind}`, item]));
    result.kinds = [...uniqueKinds.values()].map((item) => ({ ...item, source: item.source as TransactionActivitySource }));
  }
  return result;
}
