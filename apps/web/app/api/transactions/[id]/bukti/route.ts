import { NextResponse } from "next/server";
import { db } from "@pos/db";
import { requirePermission, handleAuthError } from "@/lib/rbac/guard";
import { z } from "zod";
import { getLogger } from "@/lib/logger";
import { recordTransactionActivity } from "@/features/transaction-activity/server/record";
import { removeStoredProofAsset } from "@/features/proof-upload/server/remove-stored-proof";
import { isProofStorageUnavailableError } from "@/features/proof-upload/server/r2-proof-storage";

const log = getLogger("api:transactions:id:bukti");

const updateBuktiSchema = z.object({
  buktiTransaksiUrls: z.array(z.string().url("Harus berupa URL yang valid")).default([]),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let id = "";
  try {
    const user = await requirePermission("transaction", "update");
    const storeId = user.storeId || "store-main";
    ({ id } = await params);

    const body = await request.json();
    const parsed = updateBuktiSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { message: "Validation error", errors: parsed.error.flatten() },
        { status: 422 }
      );
    }

    const { buktiTransaksiUrls } = parsed.data;

    const updated = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "pos_transactions" WHERE "id" = ${id} AND "storeId" = ${storeId} FOR UPDATE`;
      const existing = await tx.transaction.findFirst({ where: { id, storeId } });
      if (!existing) return null;
      if (existing.buktiTransaksiUrls.length === buktiTransaksiUrls.length &&
          existing.buktiTransaksiUrls.every((url, index) => url === buktiTransaksiUrls[index])) return existing;

      const result = await tx.transaction.update({ where: { id }, data: { buktiTransaksiUrls } });
      await recordTransactionActivity(tx, {
        storeId, transactionId: id, invoiceNumber: existing.invoiceNumber ?? existing.draftNumber,
        source: "document", kind: "document.proof_changed", label: "Bukti transaksi diperbarui",
        previousValue: existing.buktiTransaksiUrls.length + " lampiran", nextValue: buktiTransaksiUrls.length + " lampiran",
        actor: { id: user.id, name: user.name || user.username },
      });
      return result;
    });

    if (!updated) {
      return NextResponse.json(
        { message: "Transaksi tidak ditemukan" },
        { status: 404 }
      );
    }

    return NextResponse.json(updated);
  } catch (error: any) {
    const authErr = handleAuthError(error);
    if (authErr) return authErr;

    log.error("Failed to update transaction bukti:", error);
    if (error?.code === "P2025") {
      return NextResponse.json(
        { message: "Transaksi tidak ditemukan" },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { message: "Failed to update transaction bukti" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requirePermission("proof_upload", "delete");
    const storeId = user.storeId || "store-main";
    const { id } = await params;
    const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
    if (typeof body?.url !== "string") {
      return NextResponse.json({ message: "Tautan bukti wajib diisi." }, { status: 422 });
    }
    const transaction = await db.transaction.findFirst({
      where: { id, storeId },
      select: { id: true, buktiTransaksiUrls: true },
    });
    if (!transaction || !transaction.buktiTransaksiUrls.includes(body.url)) {
      return NextResponse.json({ message: "Bukti transaksi tidak ditemukan." }, { status: 404 });
    }

    const proofUrl = body.url;
    const removed = await removeStoredProofAsset(proofUrl);
    const updated = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "pos_transactions" WHERE "id" = ${id} AND "storeId" = ${storeId} FOR UPDATE`;
      const current = await tx.transaction.findFirst({
        where: { id, storeId },
        select: { invoiceNumber: true, draftNumber: true, buktiTransaksiUrls: true },
      });
      if (!current || !current.buktiTransaksiUrls.includes(proofUrl)) return false;

      const retainedUrls = current.buktiTransaksiUrls.filter(url => url !== proofUrl);
      await tx.transaction.update({ where: { id }, data: { buktiTransaksiUrls: retainedUrls } });
      await recordTransactionActivity(tx, {
        storeId, transactionId: id, invoiceNumber: current.invoiceNumber ?? current.draftNumber,
        source: "document", kind: "document.proof_removed", label: "Bukti transaksi dihapus",
        previousValue: current.buktiTransaksiUrls.length + " lampiran", nextValue: retainedUrls.length + " lampiran",
        actor: { id: user.id, name: user.name || user.username },
      });
      return true;
    });
    if (!updated) return NextResponse.json({ message: "Bukti transaksi tidak ditemukan." }, { status: 404 });
    log.info("Transaction proof reference deleted", { userId: user.id, storeId, transactionId: id, storage: removed.storage });
    return NextResponse.json({ data: { id, deletedUrl: body.url } });
  } catch (error) {
    const authErr = handleAuthError(error);
    if (authErr) return authErr;
    log.error("Failed to delete transaction proof", error);
    const status = error instanceof Error && error.name === "UnknownProofReferenceError" ? 422 : isProofStorageUnavailableError(error) ? 503 : 500;
    return NextResponse.json({ message: status === 422 ? error instanceof Error ? error.message : "Tautan bukti tidak valid." : status === 503 ? "Foto bukti belum dapat dihapus dari R2. Silakan coba lagi." : "Referensi foto bukti gagal dikosongkan." }, { status });
  }
}
