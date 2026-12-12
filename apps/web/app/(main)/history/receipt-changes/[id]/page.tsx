import { ReceiptChangesPage } from "@/features/receipt-changes/components/ReceiptChangesPage";
import { requireRole } from "@/lib/rbac/guard";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ change?: string; returnTo?: string }>;
}) {
  await requireRole("OWNER");
  const [{ id }, { change, returnTo }] = await Promise.all([params, searchParams]);
  return <ReceiptChangesPage transactionId={id} initialChangeId={typeof change === "string" ? change : undefined} returnTo={typeof returnTo === "string" ? returnTo : undefined} />;
}
