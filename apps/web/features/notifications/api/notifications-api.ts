import type { NotificationInbox } from "../types/notification";

type ApiEnvelope<T> = { data?: T; message?: string };
const NOTIFICATION_PAGE_SIZE = 50;

async function parseResponse<T>(response: Response, fallbackMessage: string) {
  const body = (await response.json().catch(() => ({}))) as ApiEnvelope<T>;
  if (!response.ok || body.data === undefined) {
    throw new Error(body.message || fallbackMessage);
  }
  return body.data;
}

export async function fetchNotificationInbox() {
  const notifications: NotificationInbox["notifications"] = [];
  let unreadCount = 0;
  let offset = 0;

  while (true) {
    const response = await fetch(
      `/api/notifications?limit=${NOTIFICATION_PAGE_SIZE}&offset=${offset}&unreadOnly=true`,
      { cache: "no-store" },
    );
    const page = await parseResponse<NotificationInbox>(
      response,
      "Gagal memuat notifikasi",
    );
    notifications.push(...page.notifications);
    unreadCount = page.unreadCount;
    offset += page.notifications.length;

    if (
      notifications.length >= unreadCount ||
      page.notifications.length < NOTIFICATION_PAGE_SIZE
    ) {
      break;
    }
  }

  return { notifications, unreadCount };
}

export async function markNotificationRead(id: string) {
  const response = await fetch(`/api/notifications/${encodeURIComponent(id)}`, {
    method: "PATCH",
  });
  await parseResponse<{ id: string; read: boolean }>(
    response,
    "Gagal menandai notifikasi",
  );
}

export async function markAllNotificationsRead() {
  const response = await fetch("/api/notifications/read-all", {
    method: "POST",
  });
  await parseResponse<{ updated: number }>(
    response,
    "Gagal menandai semua notifikasi",
  );
}
