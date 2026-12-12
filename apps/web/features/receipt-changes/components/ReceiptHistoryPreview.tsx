"use client";
import { useRole } from "@/components/providers/RoleProvider";
import { buildReceiptChangeHref } from "../../transaction-activity/lib/activity-navigation";
import { ReceiptRevisionPreview } from "./ReceiptRevisionPreview";
import { useReceiptChangeHistory, useReceiptPreviewStore } from "./useReceiptHistoryPreview";

export function ReceiptHistoryPreview({transactionId, initialChangeId, returnTo, onClose}: {
  transactionId: string;
  initialChangeId?: string;
  returnTo?: string;
  onClose: () => void;
}) {
  const {role, userId, storeId, authorizationFingerprint, isOfflineSession} = useRole();
  const allowed = role === "OWNER" && Boolean(userId) && !isOfflineSession;
  const scope = JSON.stringify([userId, storeId, authorizationFingerprint]);
  const history = useReceiptChangeHistory(transactionId, allowed, scope);
  const store = useReceiptPreviewStore(allowed, scope);
  if (!allowed) return null;
  return <ReceiptRevisionPreview key={`${scope}:${transactionId}`} changes={history.changes ?? []} initialChangeId={initialChangeId}
    loading={history.loading} error={history.error} onRetry={history.reload} store={store} onClose={onClose}
    fullRevisionHref={receiptChangeId => buildReceiptChangeHref({transactionId, receiptChangeId, returnTo})} />;
}
