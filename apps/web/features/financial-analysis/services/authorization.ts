import {
  canRoleAccessPage,
  canRolePerformAction,
  type Role,
  type RolePermissions,
} from "@/features/rbac/helpers/rbac-core";
import { getFreshGlobalRolePermissions } from "@/features/rbac/helpers/rbac-server";
import { AuthError, getCurrentUser } from "@/lib/rbac/guard";
import { FINANCIAL_ANALYSIS_RESOURCE } from "../contracts";

const weeklyDataResources = ["transaction", "customer.receivable", "income", "expense", "expense.payable"];

export function financeAnalysisAccess(role: Role, permissions: RolePermissions) {
  const canRead = (resource: string) => canRolePerformAction(role, resource, "read", permissions);
  const chart = canRoleAccessPage(role, "/financial-report", permissions)
    && canRead("financial-report")
    && canRead(FINANCIAL_ANALYSIS_RESOURCE);
  return {
    chart,
    generate: chart && canRolePerformAction(role, FINANCIAL_ANALYSIS_RESOURCE, "create", permissions),
    weekly: chart && weeklyDataResources.every(canRead),
  };
}

export async function requireAnalysisAccess(request: Request, kind: "chart" | "weekly") {
  const user = await getCurrentUser();
  if (!user?.isActive) throw new AuthError(401, "Silakan masuk untuk membuka analisis.");
  if (!user.storeId) throw new AuthError(403, "Toko pengguna belum tersedia.");

  const views = new URL(request.url).searchParams.getAll("view");
  const salesPreview = views.length === 1 && views[0] === "sales";
  if (views.length > 0 && (!salesPreview || user.role !== "OWNER")) {
    throw new AuthError(403, "Tampilan laporan ini belum diizinkan.");
  }
  let permissions: RolePermissions;
  try {
    permissions = await getFreshGlobalRolePermissions();
  } catch {
    throw new AuthError(503, "Hak akses belum dapat diperiksa. Silakan coba lagi.");
  }
  const access = financeAnalysisAccess(salesPreview ? "SALES" : user.role, permissions);
  if (!access[kind]) throw new AuthError(403, "Akses Analisis AI Keuangan belum diizinkan.");
  return { userId: user.id, storeId: user.storeId, canGenerate: access.generate };
}
