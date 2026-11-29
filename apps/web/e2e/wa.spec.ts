import { test, expect } from "./fixtures/app";
import type { Page, Route } from "@playwright/test";
import { buildAuthorizationFingerprint } from "../features/rbac/helpers/authorization-fingerprint";
import { buildDefaultRolePermissions } from "../features/rbac/helpers/rbac-core";

const CHAT_ID = "628123456789@c.us";
const PHONE = "628123456789";
const REPEATED_TEXT = "Pesan yang sama dua kali";

type WaMessage = {
  id: string;
  phone: string;
  chat_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  image_url: string | null;
};

type MessageRouteHandler = (route: Route) => Promise<void>;

function waMessage(
  id: string,
  role: WaMessage["role"],
  content: string,
  createdAt = "2026-05-09T01:00:00.000Z",
): WaMessage {
  return {
    id,
    phone: PHONE,
    chat_id: CHAT_ID,
    role,
    content,
    created_at: createdAt,
    image_url: null,
  };
}

async function fulfillJson(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

async function fulfillAcceptedMessage(route: Route, message: WaMessage) {
  await fulfillJson(route, {
    status: "accepted",
    providerMessageId: message.id,
    data: message,
  });
}

async function openWaConversation(
  page: Page,
  onGetMessages: MessageRouteHandler,
  onPostMessage: MessageRouteHandler,
) {
  let resolveInitialMessages!: () => void;
  let initialMessagesResolved = false;
  const initialMessagesLoaded = new Promise<void>((resolve) => {
    resolveInitialMessages = resolve;
  });

  await page.route("**/api/wa/contacts**", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }

    await fulfillJson(route, {
      data: [
        {
          id: CHAT_ID,
          phone: PHONE,
          name: "Budi WA",
          picture: null,
          role: "user",
          content: "Halo toko",
          created_at: "2026-05-09T01:00:00.000Z",
          image_url: null,
        },
      ],
    });
  });

  await page.route("**/api/wa/auto-reply**", async (route) => {
    await fulfillJson(route, { isAutoReplyOn: false });
  });

  await page.route("**/api/wa/messages**", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      try {
        await onGetMessages(route);
      } finally {
        if (!initialMessagesResolved) {
          initialMessagesResolved = true;
          resolveInitialMessages();
        }
      }
      return;
    }

    if (method === "POST") {
      await onPostMessage(route);
      return;
    }

    await route.fallback();
  });

  await page.goto("/wa");
  await expect(page.getByRole("heading", { name: "WA Live Chat" })).toBeVisible();
  await expect(page.getByText("Budi WA", { exact: true }).first()).toBeVisible();
  await page.getByText("Budi WA", { exact: true }).first().click();
  await initialMessagesLoaded;
  await expect(
    page.getByPlaceholder("Ketik balasan untuk pelanggan ini..."),
  ).toBeVisible();
}

function messageText(page: Page, content: string) {
  return page.locator(".wa-markdown").getByText(content, { exact: true });
}

function replyStatusText(page: Page, content: string) {
  return page
    .getByRole("article", { name: "Status balasan WhatsApp" })
    .getByText(content, { exact: true });
}

test.beforeEach(async ({ appPage: page }) => {
  const permissions = buildDefaultRolePermissions();
  await page.context().addCookies([
    { name: "x-pos-store-id", value: "store-main", domain: "localhost", path: "/" },
  ]);

  await page.route("**/api/auth/permissions", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        user: { id: "e2e-user", name: "E2E Owner", role: "OWNER", storeId: "store-main" },
        permissions,
        authorizationFingerprint: buildAuthorizationFingerprint("OWNER", permissions),
      }),
    });
  });
});

test("WA live chat lists contacts, opens messages, and sends a reply", async ({ appPage: page }) => {
  const messages = [waMessage("wa-1", "user", "Halo toko")];

  await openWaConversation(
    page,
    async (route) => {
      await fulfillJson(route, { data: messages, historyStatus: "loaded" });
    },
    async (route) => {
      const message = waMessage("wa-new", "assistant", "Siap dibantu");
      messages.push(message);
      await fulfillAcceptedMessage(route, message);
    },
  );

  await expect(messageText(page, "Halo toko")).toBeVisible();
  const reply = page.getByPlaceholder("Ketik balasan untuk pelanggan ini...");
  await reply.fill("Siap dibantu");
  await reply.press("Enter");
  await expect(messageText(page, "Siap dibantu")).toBeVisible();
});

test("WA live chat shows incoming messages without a page refresh", async ({ appPage: page }) => {
  let includeIncoming = false;

  await openWaConversation(
    page,
    async (route) => {
      await fulfillJson(route, {
        data: [
          waMessage("wa-1", "user", "Halo toko"),
          ...(includeIncoming
            ? [waMessage("wa-2", "user", "Pesan baru realtime", "2026-05-09T01:01:00.000Z")]
            : []),
        ],
        historyStatus: "loaded",
      });
    },
    async (route) => {
      await fulfillJson(route, { status: "failed", message: "Tidak ada pesan yang dikirim." }, 502);
    },
  );

  await expect(messageText(page, "Halo toko")).toBeVisible();
  await expect(messageText(page, "Pesan baru realtime")).toHaveCount(0);

  includeIncoming = true;

  await expect(messageText(page, "Pesan baru realtime")).toBeVisible({ timeout: 6_000 });
});

test("WA accepted sends reconcile by provider ID when the same text is sent twice", async ({ appPage: page }) => {
  const messages: WaMessage[] = [];
  const postBodies: Array<Record<string, unknown>> = [];
  let acceptedPostCount = 0;
  let readAfterFirstAcceptance = false;
  let readAfterSecondAcceptance = false;
  let signalFirstPostReceived!: () => void;
  const firstPostReceived = new Promise<void>((resolve) => {
    signalFirstPostReceived = resolve;
  });
  let releaseFirstPost!: () => void;
  const firstPostGate = new Promise<void>((resolve) => {
    releaseFirstPost = resolve;
  });

  await openWaConversation(
    page,
    async (route) => {
      if (acceptedPostCount >= 1) readAfterFirstAcceptance = true;
      if (acceptedPostCount >= 2) readAfterSecondAcceptance = true;
      await fulfillJson(route, { data: [...messages], historyStatus: "loaded" });
    },
    async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
      postBodies.push(body);

      if (postBodies.length === 1) {
        signalFirstPostReceived();
        await firstPostGate;
      }

      const message = waMessage(
        postBodies.length === 1 ? "wa-42" : "wa-43",
        "assistant",
        REPEATED_TEXT,
        postBodies.length === 1 ? "2026-05-09T01:01:00.000Z" : "2026-05-09T01:02:00.000Z",
      );
      messages.push(message);
      acceptedPostCount = postBodies.length;
      await fulfillAcceptedMessage(route, message);
    },
  );

  const reply = page.getByPlaceholder("Ketik balasan untuk pelanggan ini...");
  await reply.fill(REPEATED_TEXT);
  const firstPostRequest = page.waitForRequest(
    (request) => request.url().endsWith("/api/wa/messages") && request.method() === "POST",
  );
  await reply.press("Enter");
  await firstPostRequest;
  await firstPostReceived;

  try {
    await expect(page.getByText("Mengirim", { exact: true })).toBeVisible({ timeout: 1_500 });
  } finally {
    releaseFirstPost();
  }

  expect(postBodies[0]).toMatchObject({ chatId: CHAT_ID, content: REPEATED_TEXT });
  await expect(messageText(page, REPEATED_TEXT)).toHaveCount(1);
  await expect.poll(() => readAfterFirstAcceptance, { timeout: 6_000 }).toBe(true);
  await expect(messageText(page, REPEATED_TEXT)).toHaveCount(1);

  await reply.fill(REPEATED_TEXT);
  const secondPostRequest = page.waitForRequest(
    (request) => request.url().endsWith("/api/wa/messages") && request.method() === "POST",
  );
  await reply.press("Enter");
  await secondPostRequest;

  expect(postBodies[1]).toMatchObject({ chatId: CHAT_ID, content: REPEATED_TEXT });
  await expect.poll(() => postBodies.length).toBe(2);
  await expect.poll(() => readAfterSecondAcceptance, { timeout: 6_000 }).toBe(true);
  await expect(messageText(page, REPEATED_TEXT)).toHaveCount(2);
});

test("WA definite send failures keep the message and retry the original chat and text", async ({ appPage: page }) => {
  const messages: WaMessage[] = [];
  const postBodies: Array<Record<string, unknown>> = [];

  await openWaConversation(
    page,
    async (route) => {
      await fulfillJson(route, { data: [...messages], historyStatus: "loaded" });
    },
    async (route) => {
      postBodies.push(JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>);

      if (postBodies.length === 1) {
        await fulfillJson(route, { status: "failed", message: "WAHA menolak pesan." }, 502);
        return;
      }

      const message = waMessage("wa-retry-1", "assistant", "Coba kirim lagi");
      messages.push(message);
      await fulfillAcceptedMessage(route, message);
    },
  );

  page.on("dialog", (dialog) => {
    void dialog.dismiss();
  });

  const content = "Coba kirim lagi";
  const reply = page.getByPlaceholder("Ketik balasan untuk pelanggan ini...");
  await reply.fill(content);
  const initialPostRequest = page.waitForRequest(
    (request) => request.url().endsWith("/api/wa/messages") && request.method() === "POST",
  );
  await reply.press("Enter");
  await initialPostRequest;

  await expect(replyStatusText(page, content)).toBeVisible();
  const retryButton = page.getByRole("button", { name: "Coba lagi", exact: true });
  await expect(retryButton).toBeVisible();

  const retryPostRequest = page.waitForRequest(
    (request) => request.url().endsWith("/api/wa/messages") && request.method() === "POST",
  );
  await retryButton.click();
  await retryPostRequest;

  await expect.poll(() => postBodies.length).toBe(2);
  expect(postBodies).toHaveLength(2);
  expect(postBodies[1]).toMatchObject({ chatId: CHAT_ID, content });
  await expect(messageText(page, content)).toHaveCount(1);
});

test("WA uncertain sends wait for complete history before offering manual resend", async ({ appPage: page }) => {
  const postBodies: Array<Record<string, unknown>> = [];
  let historyMode: "loaded" | "partial" | "failed" = "loaded";
  let getCount = 0;

  await openWaConversation(
    page,
    async (route) => {
      getCount += 1;
      if (historyMode === "failed") {
        await fulfillJson(route, { message: "Riwayat percakapan belum tersedia." }, 503);
        return;
      }

      await fulfillJson(route, { data: [], historyStatus: historyMode });
    },
    async (route) => {
      postBodies.push(JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>);
      historyMode = "failed";
      await fulfillJson(
        route,
        { status: "unconfirmed", message: "Waktu tunggu WAHA habis." },
        504,
      );
    },
  );

  const content = "Periksa status pesan ini";
  const reply = page.getByPlaceholder("Ketik balasan untuk pelanggan ini...");
  await reply.fill(content);
  const initialPostRequest = page.waitForRequest(
    (request) => request.url().endsWith("/api/wa/messages") && request.method() === "POST",
  );
  await reply.press("Enter");
  await initialPostRequest;

  await expect(replyStatusText(page, content)).toBeVisible();
  await expect(page.getByText("Belum terkonfirmasi", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Periksa percakapan", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Kirim ulang", exact: true })).toHaveCount(0);
  expect(postBodies).toHaveLength(1);

  const checkHistory = async (mode: "failed" | "partial" | "loaded") => {
    historyMode = mode;
    const previousGetCount = getCount;
    const nextHistoryResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname === "/api/wa/messages",
      { timeout: 6_000 },
    );
    await page.getByRole("button", { name: "Periksa percakapan", exact: true }).click();
    await nextHistoryResponse;
    await expect.poll(() => getCount).toBeGreaterThan(previousGetCount);
  };

  await checkHistory("failed");
  await expect(page.getByText("Belum terkonfirmasi", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Kirim ulang", exact: true })).toHaveCount(0);
  expect(postBodies).toHaveLength(1);

  await checkHistory("partial");
  await expect(page.getByText("Belum terkonfirmasi", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Kirim ulang", exact: true })).toHaveCount(0);
  expect(postBodies).toHaveLength(1);

  await checkHistory("loaded");
  await expect(page.getByRole("button", { name: "Kirim ulang", exact: true })).toBeVisible();
  await expect.poll(() => postBodies.length, { timeout: 1_000 }).toBe(1);
});
