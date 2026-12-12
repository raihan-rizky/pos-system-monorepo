import { Boxes, CreditCard, Factory, FileText, Receipt, Truck } from "lucide-react";
import type { TransactionActivitySource } from "../types";

export const activitySources = {
  transaction: { label: "Transaksi", Icon: Receipt },
  payment: { label: "Pembayaran", Icon: CreditCard },
  document: { label: "Invoice dan nota", Icon: FileText },
  dispatch: { label: "Surat Jalan", Icon: Truck },
  stock: { label: "Stok", Icon: Boxes },
  production: { label: "Produksi", Icon: Factory },
  receipt_change: { label: "Perubahan nota", Icon: FileText },
} satisfies Record<TransactionActivitySource, { label: string; Icon: typeof Receipt }>;

const statusLabels: Partial<Record<TransactionActivitySource, Record<string, string>>> = {
  transaction: {
    DRAFT: "Faktur sementara",
    PENDING_APPROVAL: "Menunggu persetujuan",
    COMPLETED: "Selesai",
    VOIDED: "Void",
    REFUNDED: "Refund",
  },
  dispatch: {
    PENDING: "Menunggu persetujuan",
    CONFIRMED: "Disetujui",
    CANCELLED: "Dibatalkan",
    REJECTED: "Ditolak",
    UNMARKED: "Belum ditandai",
    COMPLETED: "Selesai",
    NOT_DELIVERED: "Belum dikirim",
    NEEDS_SIGNATURE: "Perlu tanda tangan",
    NEEDS_FOLLOW_UP: "Perlu ditindaklanjuti",
    POSTPONED: "Ditunda",
    NOT_RELEVANT: "Tidak relevan",
  },
  production: {
    PRINTING: "Sedang diproduksi",
    READY_PICKUP: "Siap diambil",
    DELIVERED: "Selesai",
  },
};

export function activityChangeLabel(source: TransactionActivitySource, value: string | null) {
  if (!value) return null;
  const labels = statusLabels[source];
  return labels && Object.hasOwn(labels, value) ? labels[value] : value;
}

const timeZone = "Asia/Jakarta";
const dateKeyFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
});
const dateFormat = new Intl.DateTimeFormat("id-ID", { timeZone, dateStyle: "long" });
const timeFormat = new Intl.DateTimeFormat("id-ID", {
  timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const dayFormat = new Intl.DateTimeFormat("id-ID", { timeZone, weekday: "short" });
const shortDateFormat = new Intl.DateTimeFormat("id-ID", { timeZone, day: "numeric", month: "short" });

export function activityDateKey(instant: string | Date) {
  return dateKeyFormat.format(new Date(instant));
}

export function activityDateLabel(date: string) {
  return dateFormat.format(new Date(`${date}T00:00:00+07:00`));
}

export function activityShortDateLabel(date: string) {
  return shortDateFormat.format(new Date(`${date}T00:00:00+07:00`));
}

export function activityTimeLabel(instant: string) {
  return timeFormat.format(new Date(instant));
}

export function getActivityWeek(today: string) {
  const date = new Date(`${today}T00:00:00+07:00`);
  date.setUTCDate(date.getUTCDate() - 6);
  return Array.from({ length: 7 }, () => {
    const day = { date: activityDateKey(date), weekday: dayFormat.format(date) };
    date.setUTCDate(date.getUTCDate() + 1);
    return day;
  });
}
