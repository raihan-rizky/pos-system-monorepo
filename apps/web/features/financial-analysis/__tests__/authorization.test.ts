import { describe, expect, it } from "vitest";
import { buildDefaultRolePermissions, normalizeRolePermissions } from "@/features/rbac/helpers/rbac-core";
import { financeAnalysisAccess } from "../services/authorization";

describe("financial analysis access", () => {
  it.each(["OWNER", "ADMIN"] as const)("grants %s full access by default", (role) => {
    expect(financeAnalysisAccess(role, buildDefaultRolePermissions())).toEqual({
      chart: true, generate: true, weekly: true,
    });
  });

  it.each(["CASHIER", "SALES", "INVENTORY"] as const)("denies %s by default", (role) => {
    expect(financeAnalysisAccess(role, buildDefaultRolePermissions())).toEqual({
      chart: false, generate: false, weekly: false,
    });
  });

  it("applies explicit revocation to an existing Admin", () => {
    const permissions = normalizeRolePermissions([
      { role: "ADMIN", scope: "resource", target: "chart-ai-insight", action: "read", allowed: false },
    ]);
    expect(financeAnalysisAccess("ADMIN", permissions)).toEqual({ chart: false, generate: false, weekly: false });
  });

  it("allows chart reading while protecting cash and payable details and disabling manual generation", () => {
    const permissions = normalizeRolePermissions([
      { role: "ADMIN", scope: "resource", target: "chart-ai-insight", action: "create", allowed: false },
      { role: "ADMIN", scope: "resource", target: "expense.payable", action: "read", allowed: false },
    ]);
    expect(financeAnalysisAccess("ADMIN", permissions)).toEqual({ chart: true, generate: false, weekly: false });
  });
});
