import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";
import { backfillReceiptChangeActivities } from "../../../apps/web/features/receipt-changes/server/backfill-activity";

async function main() {
  const { values } = parseArgs({ options: {
    apply: { type: "boolean", default: false }, help: { type: "boolean" },
    "store-id": { type: "string" }, "after-id": { type: "string" },
    "batch-size": { type: "string" }, "max-batches": { type: "string" },
  } });
  if (values.help) {
    console.log("Backfill aktivitas revisi nota. Bawaan: dry-run, 200 baris/batch, maksimal 50 batch.\nOpsi: --apply --store-id ID --after-id CURSOR --batch-size N --max-batches N\nNilai attempted mencakup percobaan duplikat yang diabaikan. Lanjutkan dengan nextCursor jika complete=false.");
    return;
  }
  const client = new PrismaClient({ log: [] });
  try {
    const result = await backfillReceiptChangeActivities(client, {
      apply: values.apply, storeId: values["store-id"], afterId: values["after-id"],
      batchSize: values["batch-size"] === undefined ? undefined : Number(values["batch-size"]),
      maxBatches: values["max-batches"] === undefined ? undefined : Number(values["max-batches"]),
    });
    console.log(JSON.stringify({ mode: values.apply ? "apply" : "dry-run", ...result }, null, 2));
  } finally { await client.$disconnect(); }
}

main().catch(error => {
  console.error("Backfill aktivitas gagal:", error instanceof RangeError || error instanceof TypeError ? error.message : error instanceof Error ? error.name : "Kesalahan tidak dikenal");
  process.exitCode = 1;
});
