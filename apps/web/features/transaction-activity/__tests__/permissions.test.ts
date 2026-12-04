import { describe, expect, it } from "vitest";
import { ALL_ROLES, buildDefaultRolePermissions, canRolePerformAction } from "@/features/rbac/helpers/rbac-core";
import { RBAC_RESOURCE_METADATA } from "@/features/rbac/helpers/rbac-activity-catalog";
import { RBAC_PERMISSION_MODULES } from "@/features/rbac/helpers/rbac-settings-ui";

describe("izin Aktivitas Riwayat Transaksi", () => {
  it("mendaftarkan izin baca yang aktif untuk Owner secara default", () => {
    const defaults = buildDefaultRolePermissions();
    for (const role of ALL_ROLES) {
      expect(canRolePerformAction(role, "transaction.activity", "read", defaults)).toBe(role === "OWNER");
    }
    expect(RBAC_RESOURCE_METADATA["transaction.activity"]).toMatchObject({ actions: ["read"] });
  });

  it("menghormati izin yang diberikan kepada role lain", () => {
    const permissions = buildDefaultRolePermissions();
    permissions.CASHIER.resources["transaction.activity"].read = true;
    expect(canRolePerformAction("CASHIER", "transaction.activity", "read", permissions)).toBe(true);
  });

  it("menampilkan pemberian izin di pengaturan RBAC Owner", () => {
    expect(RBAC_PERMISSION_MODULES.find((module) => module.resourceTargets.includes("transaction.activity")))
      .toMatchObject({ groupId: "operations", sensitivity: "sensitive" });
  });
});
