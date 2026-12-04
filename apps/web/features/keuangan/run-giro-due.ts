import { db } from "@pos/db";
import { runGiroDueJob } from "./services/giro-due-job";
import { reconcileDueGiro } from "./services/giro-due-reconciliation";

async function main() {
  let counts = { saved: 0, skipped: 0, failed: 1 };
  try {
    const stores = await db.store.findMany({ select: { id: true } });
    counts = await runGiroDueJob(stores.map(store => store.id), reconcileDueGiro);
  } finally {
    await db.$disconnect();
    const { saved, skipped, failed } = counts;
    process.stdout.write(`saved=${saved} skipped=${skipped} failed=${failed}\n`);
    if (failed) process.exitCode = 1;
  }
}

void main().catch(() => { process.exitCode = 1; });
