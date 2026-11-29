import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../route";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  handleAuthError: vi.fn(),
  isWaConfigured: vi.fn(),
  getWahaChats: vi.fn(),
  getWahaChatMessages: vi.fn(),
  sendWaTextMessage: vi.fn(),
  requestWaTextMessage: vi.fn(),
  normalizeWahaChatId: vi.fn(),
  enforceRateLimit: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/rbac/guard", () => ({
  requirePermission: mocks.requirePermission,
  handleAuthError: mocks.handleAuthError,
}));

vi.mock("@/lib/whatsapp", () => ({
  isWaConfigured: mocks.isWaConfigured,
  getWahaChats: mocks.getWahaChats,
  getWahaChatMessages: mocks.getWahaChatMessages,
  sendWaTextMessage: mocks.sendWaTextMessage,
  requestWaTextMessage: mocks.requestWaTextMessage,
  normalizeWahaChatId: mocks.normalizeWahaChatId,
}));

vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: mocks.enforceRateLimit,
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => mocks.logger,
}));

function postRequest(body: unknown) {
  return new Request("http://localhost/api/wa/messages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("/api/wa/messages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePermission.mockResolvedValue({ id: "owner-1", role: "OWNER" });
    mocks.handleAuthError.mockReturnValue(null);
    mocks.isWaConfigured.mockReturnValue(true);
    mocks.getWahaChats.mockResolvedValue([]);
    mocks.getWahaChatMessages.mockResolvedValue([]);
    mocks.sendWaTextMessage.mockResolvedValue({ id: "false_628123456789@c.us_ABC123" });
    mocks.requestWaTextMessage.mockResolvedValue(
      jsonResponse({ id: "false_628123456789@c.us_ABC123" }),
    );
    mocks.normalizeWahaChatId.mockImplementation((value: string) => {
      const trimmed = value.trim();
      if (!trimmed) return null;
      if (trimmed.includes("@")) return trimmed;
      let digits = trimmed.replace(/\D/g, "");
      if (!digits) return null;
      if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
      else if (digits.startsWith("8")) digits = `62${digits}`;
      if (digits.length < 8) return null;
      return `${digits}@c.us`;
    });
    mocks.enforceRateLimit.mockReturnValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("marks direct history loaded and preserves the full provider ID", async () => {
    const providerMessageId = "false_628123456789@c.us_ABC123";
    mocks.getWahaChatMessages.mockResolvedValue([
      {
        id: providerMessageId,
        timestamp: 1_760_000_000,
        fromMe: false,
        body: "Halo",
        hasMedia: false,
      },
    ]);

    const response = await GET(
      new Request("http://localhost/api/wa/messages?chatId=628123456789@c.us"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      historyStatus: "loaded",
      data: [{ id: providerMessageId, content: "Halo" }],
    });
  });

  it("marks overview fallback history partial", async () => {
    const providerMessageId = "true_628123456789@c.us_ABC123";
    mocks.getWahaChatMessages.mockRejectedValue(new Error("history unavailable"));
    mocks.getWahaChats.mockResolvedValue([
      {
        id: "628123456789@c.us",
        lastMessage: {
          _data: {
            id: { _serialized: providerMessageId, fromMe: true },
            t: 1_760_000_000,
            body: "Terkirim",
          },
        },
      },
    ]);

    const response = await GET(
      new Request("http://localhost/api/wa/messages?chatId=628123456789@c.us"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      historyStatus: "partial",
      data: [{ id: providerMessageId, content: "Terkirim" }],
    });
  });

  it("marks a successfully checked empty chat history as loaded", async () => {
    mocks.getWahaChatMessages.mockResolvedValue([]);
    mocks.getWahaChats.mockResolvedValue([
      { id: "628123456789@c.us", lastMessage: null },
    ]);

    const response = await GET(
      new Request("http://localhost/api/wa/messages?chatId=628123456789@c.us"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ historyStatus: "loaded", data: [] });
  });

  it("keeps history partial when the direct history request fails and overview is empty", async () => {
    mocks.getWahaChatMessages.mockRejectedValue(new Error("history unavailable"));
    mocks.getWahaChats.mockResolvedValue([
      { id: "628123456789@c.us", lastMessage: null },
    ]);

    const response = await GET(
      new Request("http://localhost/api/wa/messages?chatId=628123456789@c.us"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ historyStatus: "partial", data: [] });
  });

  it("keeps history partial when WAHA returns null instead of an empty list", async () => {
    mocks.getWahaChatMessages.mockResolvedValue(null);
    mocks.getWahaChats.mockResolvedValue([]);

    const response = await GET(
      new Request("http://localhost/api/wa/messages?chatId=628123456789@c.us"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ historyStatus: "partial", data: [] });
  });

  it("waits for WAHA acceptance and returns its provider message ID", async () => {
    const providerMessageId = "false_628123456789@lid_ABC123";
    mocks.requestWaTextMessage.mockResolvedValue(jsonResponse({ id: providerMessageId }));

    const response = await POST(
      postRequest({
        phone: "08123456789",
        chatId: "628123456789@lid",
        content: "Halo",
      }),
    );

    expect(response.status).toBe(201);
    expect(mocks.requirePermission).toHaveBeenCalledWith("whatsapp", "create");
    expect(mocks.requestWaTextMessage).toHaveBeenCalledWith(
      "628123456789@lid",
      "Halo",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(await response.json()).toMatchObject({
      status: "accepted",
      providerMessageId,
      data: {
        id: providerMessageId,
        phone: "08123456789",
        chat_id: "628123456789@lid",
        role: "assistant",
        content: "Halo",
        image_url: null,
      },
    });
  });

  it.each([
    ["empty", () => new Response(null, { status: 202 })],
    ["malformed", () => new Response("not json", { status: 200 })],
  ])("accepts a %s 2xx WAHA receipt without a provider ID", async (_label, makeResponse) => {
    mocks.requestWaTextMessage.mockResolvedValue(makeResponse());

    const response = await POST(
      postRequest({ chatId: "628123456789@c.us", content: "Halo" }),
    );
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body).toMatchObject({
      status: "accepted",
      providerMessageId: null,
      data: {
        phone: "628123456789@c.us",
        chat_id: "628123456789@c.us",
        role: "assistant",
      },
    });
    expect(body.data.id).toEqual(expect.any(String));
  });

  it("rejects invalid phone targets without calling WAHA", async () => {
    const response = await POST(postRequest({ phone: "not-a-phone", content: "Halo" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ status: "failed" });
    expect(mocks.requestWaTextMessage).not.toHaveBeenCalled();
  });

  it("returns unconfirmed when the WAHA transport fails", async () => {
    mocks.requestWaTextMessage.mockRejectedValue(new Error("fetch failed"));

    const response = await POST(
      postRequest({ chatId: "628123456789@c.us", content: "Halo" }),
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ status: "unconfirmed" });
  });

  it("returns failed when WAHA explicitly rejects the message", async () => {
    mocks.requestWaTextMessage.mockRejectedValue(
      Object.assign(new Error("Bad Request"), { code: "WAHA_REJECTED" }),
    );

    const response = await POST(
      postRequest({ chatId: "628123456789@c.us", content: "Halo" }),
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ status: "failed" });
  });

  it("returns unconfirmed for a WAHA gateway error", async () => {
    const { requestWaTextMessage } = await vi.importActual<typeof import("@/lib/whatsapp")>("@/lib/whatsapp");
    vi.stubEnv("WAHA_BASE_URL", "http://waha.test");
    vi.stubEnv("WAHA_API_KEY", "");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 502 })));
    mocks.requestWaTextMessage.mockImplementation(requestWaTextMessage);

    const response = await POST(
      postRequest({ chatId: "628123456789@c.us", content: "Halo" }),
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ status: "unconfirmed" });
  });

  it("returns the permission denial before contacting WAHA", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("forbidden"));
    mocks.handleAuthError.mockReturnValue(new Response("forbidden", { status: 403 }));

    const response = await POST(
      postRequest({ chatId: "628123456789@c.us", content: "Halo" }),
    );

    expect(response.status).toBe(403);
    expect(mocks.requirePermission).toHaveBeenCalledWith("whatsapp", "create");
    expect(mocks.requestWaTextMessage).not.toHaveBeenCalled();
  });

  it("returns a timeout response if WAHA does not acknowledge within ten seconds", async () => {
    vi.useFakeTimers();
    mocks.requestWaTextMessage.mockImplementation(
      (_target: string, _content: string, options: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal?.addEventListener(
            "abort",
            () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
            { once: true },
          );
        }),
    );

    const responsePromise = POST(
      postRequest({ chatId: "628123456789@c.us", content: "Halo" }),
    );
    await vi.advanceTimersByTimeAsync(10_000);
    const response = await responsePromise;

    expect(response.status).toBe(504);
    expect(await response.json()).toMatchObject({ status: "unconfirmed" });
  });

  it("keeps a confirmed send accepted when the provider receipt body stalls", async () => {
    vi.useFakeTimers();
    const receipt = new Response(new ReadableStream());
    mocks.requestWaTextMessage.mockResolvedValue(receipt);

    const responsePromise = POST(
      postRequest({ chatId: "628123456789@c.us", content: "Halo" }),
    );
    await vi.advanceTimersByTimeAsync(10_000);
    const response = await responsePromise;

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ status: "accepted", providerMessageId: null });
  });
});
