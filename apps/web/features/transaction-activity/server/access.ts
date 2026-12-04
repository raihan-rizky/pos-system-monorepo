import { db } from "@pos/db";
import {
  AuthError,
  canAuthenticatedUserAccessPage,
  canAuthenticatedUserPerform,
  requirePermission,
} from "@/lib/rbac/guard";
import { canRoleAccessPage, canRolePerformAction } from "@/features/rbac/helpers/rbac-core";
import { getFreshGlobalRolePermissions } from "@/features/rbac/helpers/rbac-server";

const activityPermission = "transaction.activity";
const historyPath = "/history";
const defaultStore = "store-main";

export async function requireTransactionActivityViewer() {
  const user = await requirePermission(activityPermission, "read");
  if (!await canAuthenticatedUserAccessPage(user, historyPath)) {
    throw new AuthError(403, "Anda belum punya akses ke Riwayat Transaksi.");
  }
  return { id: user.id, role: user.role, storeId: user.storeId || defaultStore };
}

export async function canContinueActivityStream(
  viewer: Awaited<ReturnType<typeof requireTransactionActivityViewer>>,
): Promise<boolean> {
  if (process.env.NODE_ENV !== "production" && process.env.E2E_AUTH_BYPASS === "1") {
    return await canAuthenticatedUserPerform(viewer, activityPermission, "read")
      && await canAuthenticatedUserAccessPage(viewer, historyPath);
  }
  const current = await db.user.findUnique({
    where: { id: viewer.id },
    select: { role: true, storeId: true, isActive: true },
  });
  if (!current?.isActive || current.role !== viewer.role || (current.storeId || defaultStore) !== viewer.storeId) {
    return false;
  }
  const grants = await getFreshGlobalRolePermissions();
  return canRoleAccessPage(current.role, historyPath, grants)
    && canRolePerformAction(current.role, activityPermission, "read", grants);
}
