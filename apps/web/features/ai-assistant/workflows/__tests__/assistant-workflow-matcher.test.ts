import { describe, expect, it } from "vitest";

import { buildDefaultRolePermissions } from "@/features/rbac/helpers/rbac-core";
import { matchAssistantWorkflow } from "../assistant-workflow-matcher";

describe("assistant workflow matcher", () => {
  const permissions = buildDefaultRolePermissions();

  it("opens Aktivitas only with the History page and the delegated read permission", () => {
    const message = "lihat aktivitas transaksi";
    const delegated = buildDefaultRolePermissions();
    const activity = { id: "faq-q61-transaction-activity", route: "/history?tab=aktivitas" };
    expect(matchAssistantWorkflow({ message, role: "OWNER", permissions: delegated }))
      .toMatchObject({ kind: "matched", workflow: activity });
    expect(matchAssistantWorkflow({ message, role: "ADMIN", permissions: delegated }))
      .toMatchObject({ kind: "denied", workflow: activity, missingRequirements: ["resource:transaction.activity.read"] });
    delegated.ADMIN.resources["transaction.activity"].read = true;
    expect(matchAssistantWorkflow({ message, role: "ADMIN", permissions: delegated }))
      .toMatchObject({ kind: "matched", workflow: activity });
    delegated.ADMIN.pages["/history"] = false;
    expect(matchAssistantWorkflow({ message, role: "ADMIN", permissions: delegated }))
      .toMatchObject({ kind: "denied", workflow: activity, missingRequirements: ["page:/history"] });
  });

  it.each([
    ["hapus riwayat harga", "faq-q46-reset-database-subdata"],
    ["Bagaimana cara mereset hanya riwayat harga atau sub-data tertentu?", "faq-q46-reset-database-subdata"],
    ["lihat riwayat harga", "faq-q02-change-product-price"],
  ])("routes price-history requests by action: %s", (message, workflowId) => {
    expect(matchAssistantWorkflow({ message, role: "OWNER", permissions }))
      .toMatchObject({ kind: "matched", workflow: { id: workflowId } });
  });

  it("keeps deleting price history restricted to the owner guide", () => {
    expect(matchAssistantWorkflow({ message: "hapus riwayat harga", role: "ADMIN", permissions }))
      .toMatchObject({ kind: "denied", workflow: { id: "faq-q46-reset-database-subdata" } });
  });

  it("allows the printing receipt guide for SALES with request create permission", () => {
    expect(matchAssistantWorkflow({ message: "buat nota percetakan", role: "SALES", permissions }))
      .toMatchObject({ kind: "matched", workflow: { id: "faq-q40-printing-receipts" } });
  });

  it.each(["SALES", "CASHIER"] as const)("requires the matching receipt creation permission for %s", role => {
    const restricted = buildDefaultRolePermissions();
    const resource = role === "SALES" ? "transaction.request" : "transaction";
    restricted[role].resources[resource].create = false;
    const alternate = role === "SALES" ? "transaction" : "transaction.request";
    restricted[role].resources[alternate].create = true;
    expect(matchAssistantWorkflow({ message: "buat nota percetakan", role, permissions: restricted }))
      .toMatchObject({ kind: "denied", missingRequirements: [`resource:${resource}.create`] });
  });

  it("does not route an unresolved product question to the changelog", () => {
    expect(matchAssistantWorkflow({
      message: "cara memakai fitur toko untuk input barang baru yang belum ada",
      role: "ADMIN",
      permissions,
    })).toEqual({ kind: "none" });
  });

  it("matches the short whats-new question to the changelog", () => {
    expect(matchAssistantWorkflow({
      message: "apa yang baru",
      role: "ADMIN",
      permissions,
    })).toMatchObject({ kind: "matched", workflow: { route: "/changelog" } });
  });

  it("matches a canonical FAQ question to a permitted workflow", () => {
    const result = matchAssistantWorkflow({
      message: "Bagaimana cara menambahkan produk baru ke katalog toko?",
      role: "ADMIN",
      permissions,
    });

    expect(result).toMatchObject({
      kind: "matched",
      workflow: {
        id: "faq-q01-add-product",
        route: "/products",
      },
    });
  });

  it("returns an access denial instead of exposing a restricted workflow as a provider candidate", () => {
    const result = matchAssistantWorkflow({
      message: "cara tambah produk baru",
      role: "CASHIER",
      permissions,
    });

    expect(result).toMatchObject({
      kind: "denied",
      workflow: {
        id: "faq-q01-add-product",
      },
    });
  });

  it("keeps owner-only RBAC workflows out of non-owner candidate sets", () => {
    const result = matchAssistantWorkflow({
      message: "cara mengatur hak akses kasir dan admin di RBAC",
      role: "ADMIN",
      permissions,
    });

    expect(result).toMatchObject({
      kind: "denied",
      workflow: {
        id: "faq-q23-manage-rbac",
      },
    });
  });

  it("denies the custom invoice date workflow for cashier users", () => {
    const result = matchAssistantWorkflow({
      message: "cara ubah tanggal invoice",
      role: "CASHIER",
      permissions,
    });

    expect(result).toMatchObject({
      kind: "denied",
      workflow: {
        id: "faq-q10-custom-invoice-date",
      },
      missingRequirements: ["role:CASHIER"],
    });
  });
});
