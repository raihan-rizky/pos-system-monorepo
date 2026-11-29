import { getLogger } from "@/lib/logger";

const log = getLogger("lib:whatsapp");
/**
 * WhatsApp API — interact with WAHA (WhatsApp HTTP API) self-hosted server.
 *
 * Endpoints used:
 * - GET  /api/{session}/chats/overview      → list all chats with last message
 * - GET  /api/{session}/chats/{chatId}/messages → get messages for a specific chat
 * - POST /api/sendText                       → send a text message
 */

// ── Credentials ─────────────────────────────────────────────────

export function getWahaConfig() {
  const baseUrl = process.env.WAHA_BASE_URL;
  const apiKey = process.env.WAHA_API_KEY;
  const session = process.env.WAHA_SESSION || "default";
  const webhookUrl = process.env.WEBHOOK_BASE_URL;

  if (!baseUrl) {
    throw new Error("Missing WAHA_BASE_URL environment variable");
  }

  return { baseUrl, apiKey, session, webhookUrl };
}

export function isWaConfigured(): boolean {
  return !!process.env.WAHA_BASE_URL;
}

export function normalizeWahaChatId(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.includes("@")) return trimmed;

  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  if (digits.startsWith("0")) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith("8")) {
    digits = `62${digits}`;
  }

  if (digits.length < 8) return null;
  return `${digits}@c.us`;
}

function getHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (apiKey) {
    headers["X-Api-Key"] = apiKey;
  }
  return headers;
}

// ── Types ───────────────────────────────────────────────────────

export interface WahaChat {
  id: string | { _serialized: string };
  name?: string | null;
  pushname?: string | null;
  picture?: string | null;
  lastMessage?: {
    id: string | { _serialized: string; fromMe: boolean; id: string; remote: string };
    timestamp: number;
    from: string;
    fromMe: boolean;
    body: string;
    hasMedia: boolean;
    type?: string;
    pushName?: string | null;
    _data?: any;
  } | null;
  timestamp?: number;
}

export interface WahaMessage {
  id: string | { _serialized: string };
  timestamp: number;
  from: string;
  fromMe: boolean;
  body: string;
  hasMedia: boolean;
  type?: string;
  media?: {
    url: string;
    mimetype: string;
    filename: string;
  } | null;
  _data?: any;
}

// ── Get all chats (overview) ────────────────────────────────────

export async function getWahaChats(): Promise<WahaChat[]> {
  const { baseUrl, apiKey, session } = getWahaConfig();
  // Using merge=true to include contact name and chat details together as shown in the user's curl example
  const url = `${baseUrl}/api/${session}/chats?merge=true`;

  const res = await fetch(url, {
    headers: getHeaders(apiKey),
    cache: "no-store",
  });

  if (!res.ok) {
    const errorText = await res.text();
    log.error(`[WAHA] Failed to fetch chats — ${res.status}: ${errorText}`);
    throw new Error(`Failed to fetch chats from WAHA: ${res.statusText}`);
  }

  return res.json();
}

// ── Get messages for a specific chat ────────────────────────────

export async function getWahaChatMessages(
  chatId: string,
  limit = 100,
  downloadMedia = true,
): Promise<WahaMessage[]> {
  const { baseUrl, apiKey, session } = getWahaConfig();

  // Pakai URLSearchParams biar lebih rapi nyusun query-nya
  // sortBy + sortOrder ensure NOWEB returns messages in chronological order
  const params = new URLSearchParams({
    downloadMedia: String(downloadMedia),
    merge: "true",
    limit: String(limit),
    sortBy: "messageTimestamp",
    sortOrder: "asc",
  });

  const url = `${baseUrl}/api/${session}/chats/${encodeURIComponent(chatId)}/messages?${params.toString()}`;

  try {
    const res = await fetch(url, {
      headers: getHeaders(apiKey),
      cache: "no-store",
    });

    if (!res.ok) {
      // Kita log dulu di console buat dev, baru throw
      const errorData = await res.json().catch(() => null);
      const errorMessage = errorData?.exception?.message || res.statusText;

      log.error("WAHA Error Detail:", errorData);
      throw new Error(`WAHA API Error (${res.status}): ${errorMessage}`);
    }

    return await res.json();
  } catch (error) {
    log.error("Fetch Execution Failed:", error);
    throw error;
  }
}

// ── Send text message ────────────────────────────────────────────

export async function requestWaTextMessage(
  to: string,
  body: string,
  options?: { signal?: AbortSignal },
): Promise<Response> {
  const { baseUrl, apiKey, session } = getWahaConfig();
  const url = `${baseUrl}/api/sendText`;

  const chatId = normalizeWahaChatId(to);
  if (!chatId) {
    throw new Error("Invalid WhatsApp phone number");
  }

  const payload = {
    session,
    chatId,
    text: body,
  };

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: getHeaders(apiKey),
      body: JSON.stringify(payload),
      signal: options?.signal,
    });
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    const transportError = new Error(
      error instanceof Error ? error.message : "WAHA transport failed",
    ) as Error & { code: string };
    transportError.code = "WAHA_TRANSPORT";
    throw transportError;
  }

  if (!res.ok) {
    const errorText = await res.text().catch(() => "");
    log.error(
      `[WAHA] Failed to send message to ${to} — ${res.status}: ${errorText}`,
    );
    const rejectionError = new Error(
      `Failed to send WhatsApp message: ${res.statusText}`,
    ) as Error & { code: string };
    const wasRejected = res.status >= 400 && res.status < 500 && res.status !== 408;
    rejectionError.code = wasRejected ? "WAHA_REJECTED" : "WAHA_TRANSPORT";
    throw rejectionError;
  }

  log.info(`[WAHA] Message sent to ${to}`);
  return res;
}

/** Sends a text message and parses WAHA's JSON receipt for existing callers. */
export async function sendWaTextMessage(
  to: string,
  body: string,
): Promise<unknown> {
  const res = await requestWaTextMessage(to, body);
  try {
    return await res.json();
  } catch (error) {
    const transportError = new Error(
      error instanceof Error ? error.message : "WAHA response could not be read",
    ) as Error & { code: string };
    transportError.code = "WAHA_TRANSPORT";
    throw transportError;
  }
}
