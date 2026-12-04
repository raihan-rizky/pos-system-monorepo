type GiroInstallment = { id: string; amountCents: number; dueDate: string };

export function giroDuePaymentId(purchaseId: string, scheduleId: string, dueDate: string): string {
  return `giro-due:${purchaseId}:${scheduleId}:${dueDate}`;
}

export function planGiroDuePayments(
  schedule: GiroInstallment[], paidCents: number, now: Date, settled: ReadonlyMap<string, number> = new Map(),
): GiroInstallment[] {
  const today = new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const due: GiroInstallment[] = [];
  let unallocated = Math.max(0, paidCents - [...settled.values()].reduce((sum, amount) => sum + amount, 0));
  for (const row of [...schedule].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id))) {
    if (row.dueDate > today) break;
    const remaining = Math.max(0, row.amountCents - (settled.get(row.id) ?? 0));
    const allocated = Math.min(unallocated, remaining);
    unallocated -= allocated;
    if (allocated < remaining) due.push({ ...row, amountCents: remaining - allocated });
  }
  return due;
}
