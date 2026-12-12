import type { ReceiptChangeRecord } from "../types";
export async function loadReceiptChangeHistory(transactionId: string, signal?: AbortSignal): Promise<ReceiptChangeRecord[]> {
  const response = await fetch(`/api/transactions/${encodeURIComponent(transactionId)}/receipt-changes`, {cache: "no-store", signal});
  if (response.status === 401 || response.status === 403) throw new Error("Akses perubahan nota tidak tersedia.");
  if (!response.ok) throw new Error("Riwayat perubahan nota belum dapat dimuat. Silakan coba lagi.");
  const result: unknown = await response.json().catch(() => null);
  const changes = (result as {data?: {changes?: unknown}} | null)?.data?.changes;
  if (!Array.isArray(changes) || !changes.every(change => change && typeof change.id === "string" && typeof change.actorName === "string" && typeof change.createdAt === "string" && change.before && typeof change.before === "object" && change.after && typeof change.after === "object")) {
    throw new Error("Rincian perubahan belum dapat dibaca. Silakan coba lagi.");
  }
  return changes as ReceiptChangeRecord[];
}
