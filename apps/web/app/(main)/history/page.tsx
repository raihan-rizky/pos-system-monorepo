import Link from "next/link";
import { ReceiptHistoryClient } from "@/features/transaction-history/components/ReceiptHistoryClient";
import { parseReceiptHistoryParams } from "@/features/transaction-history/helpers/receipt-history";
import { HistoryActivityTabs } from "@/features/transaction-activity/components/HistoryActivityTabs";
import { TransactionActivityView } from "@/features/transaction-activity/components/TransactionActivityView";
import HistoryClientPage from "./HistoryClientPage";
import { parseActivityNavigation } from "@/features/transaction-activity/lib/activity-navigation";

export default async function HistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const context = parseReceiptHistoryParams(params);
  if (context.status === "valid") return <ReceiptHistoryClient context={context} />;
  if (context.status === "invalid") return <main className="p-6"><p role="alert">Filter penerimaan tidak valid.</p><Link className="mt-4 inline-block text-blue-700 underline" href="/history">Kembali ke Riwayat</Link></main>;

  const initialSearch = typeof params.search === "string" ? params.search : "";
  try {
    const { getCurrentUser, canAuthenticatedUserAccessPage, canAuthenticatedUserPerform } = await import("@/lib/rbac/guard");
    const user = await getCurrentUser();
    if (user) {
      const [canAccessHistory, canReadActivity] = await Promise.all([
        canAuthenticatedUserAccessPage(user, "/history"),
        canAuthenticatedUserPerform(user, "transaction.activity", "read"),
      ]);
      if (canAccessHistory && canReadActivity) {
        const storeId = user.storeId || "store-main";
        if (params.tab === "aktivitas") {
          const navigationParams = new URLSearchParams();
          for (const [name, value] of Object.entries(params)) {
            if (typeof value === "string") navigationParams.append(name, value);
            else if (Array.isArray(value)) for (const item of value) navigationParams.append(name, item);
          }
          return (
            <TransactionActivityView
              key={`${user.id}:${storeId}`}
              userId={user.id}
              storeId={storeId}
              initialSearch={initialSearch.slice(0, 80)}
              initialNavigation={parseActivityNavigation(navigationParams) ?? undefined}
              canViewReceiptChanges={user.role === "OWNER"}
              activityTabs={<HistoryActivityTabs active="Aktivitas" />}
            />
          );
        }
        return <HistoryClientPage initialSearch={initialSearch} activityTabs={<HistoryActivityTabs active="Transaksi" />} />;
      }
    }
  } catch {
    // Keep the existing history available when the activity permission cannot be verified.
  }
  return <HistoryClientPage initialSearch={initialSearch} />;
}
