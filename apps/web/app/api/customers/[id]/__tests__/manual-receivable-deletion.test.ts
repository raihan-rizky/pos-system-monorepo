import { beforeEach, expect, it, vi } from "vitest";
import { DELETE } from "../route";
const mocks = vi.hoisted(() => ({ permission: vi.fn(), identity: vi.fn(), customer: vi.fn(), count: vi.fn(), unlink: vi.fn(), remove: vi.fn(), lock: vi.fn(), transaction: vi.fn(), activity: vi.fn().mockResolvedValue({ count: 2 }) }));
vi.mock("@/lib/rbac/guard", () => ({ requirePermission: mocks.permission, handleAuthError: () => null }));
vi.mock("@/features/customer-debt/server/customer-identity-authorization", () => ({ requireCustomerDebtIdentityPermission: mocks.identity }));
vi.mock("@pos/db", () => ({ db: { customer: { findFirst: mocks.customer, delete: mocks.remove }, transaction: { updateMany: mocks.unlink, updateManyAndReturn: mocks.unlink }, $transaction: mocks.transaction } }));
beforeEach(() => {
  vi.clearAllMocks(); mocks.permission.mockResolvedValue({ id: "user-1", storeId: "store-1" }); mocks.identity.mockResolvedValue(undefined); mocks.customer.mockResolvedValue({ id: "customer-1", name: "Ari" }); mocks.count.mockResolvedValue(1); mocks.unlink.mockResolvedValue([]);
  mocks.transaction.mockImplementation(callback => callback({ $queryRaw: mocks.lock, customer: { findFirst: mocks.customer, delete: mocks.remove }, customerReceivable: { count: mocks.count }, transactionActivity: { createMany: mocks.activity }, transaction: { updateMany: mocks.unlink, updateManyAndReturn: mocks.unlink } }));
});
it("protects even settled manual debt history when deleting a customer", async () => {
  const response = await DELETE(new Request("http://localhost/api/customers/customer-1", { method: "DELETE" }), { params: Promise.resolve({ id: "customer-1" }) });
  expect(response.status).toBe(409);
  expect(mocks.remove).not.toHaveBeenCalled(); expect(mocks.unlink).not.toHaveBeenCalled();
});
it("keeps ordinary customer deletion available when there is no manual ledger", async () => {
  mocks.count.mockResolvedValueOnce(0);
  const response = await DELETE(new Request("http://localhost/api/customers/customer-1", { method: "DELETE" }), { params: Promise.resolve({ id: "customer-1" }) });
  expect(response.status).toBe(204);
  expect(mocks.remove).toHaveBeenCalledWith({ where: { id: "customer-1" } });
  expect(mocks.identity).toHaveBeenCalledWith(expect.anything(), "store-1", expect.objectContaining({ id: "user-1" }), { id: "customer-1", name: "Ari" }, null);
});
it("records each detached invoice without exposing the deleted customer name", async () => {
  mocks.count.mockResolvedValueOnce(0);
  mocks.unlink.mockResolvedValueOnce([
    { id: "tx-1", invoiceNumber: "INV-001", draftNumber: null },
    { id: "tx-2", invoiceNumber: null, draftNumber: "PNW-001" },
  ]);
  const response = await DELETE(new Request("http://localhost/api/customers/customer-1", { method: "DELETE" }), { params: Promise.resolve({ id: "customer-1" }) });
  expect(response.status).toBe(204);
  expect(mocks.activity).toHaveBeenCalledOnce();
  const [args] = mocks.activity.mock.calls[0];
  expect(args.data).toEqual([
    expect.objectContaining({ transactionId: "tx-1", invoiceNumber: "INV-001", kind: "transaction.customer_detached", actorId: "user-1", summary: null }),
    expect.objectContaining({ transactionId: "tx-2", invoiceNumber: "PNW-001", kind: "transaction.customer_detached", actorId: "user-1", summary: null }),
  ]);
  expect(JSON.stringify(args.data)).not.toContain("Ari");
});

it("does not mutate anything when the customer is outside the current store", async () => {
  mocks.customer.mockResolvedValueOnce(null);
  const response = await DELETE(new Request("http://localhost/api/customers/foreign", { method: "DELETE" }), { params: Promise.resolve({ id: "foreign" }) });
  expect(response.status).toBe(404); expect(mocks.transaction).not.toHaveBeenCalled(); expect(mocks.remove).not.toHaveBeenCalled();
  expect(mocks.customer).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "foreign", storeId: "store-1" } }));
});
it("rechecks deletion after obtaining the same customer lock used by manual debt writes", async () => {
  mocks.customer.mockResolvedValueOnce({ id: "customer-1" }).mockResolvedValueOnce(null);
  const response = await DELETE(new Request("http://localhost/api/customers/customer-1", { method: "DELETE" }), { params: Promise.resolve({ id: "customer-1" }) });
  expect(response.status).toBe(404); expect(mocks.lock).toHaveBeenCalledOnce(); expect(mocks.remove).not.toHaveBeenCalled(); expect(mocks.unlink).not.toHaveBeenCalled();
});
