import { afterEach, expect, it, vi } from "vitest";

import { fetchNotificationInbox } from "../notifications-api";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("fetches enough notifications to show the unread count in the assistant inbox", async () => {
  const notifications = Array.from({ length: 31 }, (_, index) => ({
    id: `notification-${index + 1}`,
    eventName: "shopping-request-created",
    title: `Notifikasi ${index + 1}`,
    body: `Detail notifikasi ${index + 1}.`,
    url: "/dashboard",
    readAt: null,
    createdAt: "2026-07-22T02:00:00.000Z",
  }));
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ data: { notifications, unreadCount: 31 } }),
  });
  vi.stubGlobal("fetch", fetchMock);

  const inbox = await fetchNotificationInbox();

  expect(fetchMock).toHaveBeenCalledWith("/api/notifications?limit=50&offset=0&unreadOnly=true", {
    cache: "no-store",
  });
  expect(inbox.notifications).toHaveLength(31);
});

it("fetches every unread page when the inbox exceeds one page", async () => {
  const createNotification = (index: number) => ({
    id: `notification-${index + 1}`,
    eventName: "shopping-request-created",
    title: `Notifikasi ${index + 1}`,
    body: `Detail notifikasi ${index + 1}.`,
    url: "/dashboard",
    readAt: null,
    createdAt: "2026-07-22T02:00:00.000Z",
  });
  const firstPage = Array.from({ length: 50 }, (_, index) => createNotification(index));
  const secondPage = [createNotification(50), createNotification(51)];
  const fetchMock = vi.fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: { notifications: firstPage, unreadCount: 52 } }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: { notifications: secondPage, unreadCount: 52 } }),
    });
  vi.stubGlobal("fetch", fetchMock);

  const inbox = await fetchNotificationInbox();

  expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/notifications?limit=50&offset=0&unreadOnly=true", {
    cache: "no-store",
  });
  expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/notifications?limit=50&offset=50&unreadOnly=true", {
    cache: "no-store",
  });
  expect(inbox.notifications).toHaveLength(52);
});
