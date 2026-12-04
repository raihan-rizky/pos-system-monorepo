export async function runGiroDueJob(
  storeIds: string[],
  reconcile: (storeId: string, now: Date) => Promise<void>,
  now = new Date(),
) {
  const counts = { saved: 0, skipped: 0, failed: 0 };
  for (const storeId of storeIds) {
    try {
      await reconcile(storeId, now);
      counts.saved++;
    } catch {
      counts.failed++;
    }
  }
  return counts;
}
