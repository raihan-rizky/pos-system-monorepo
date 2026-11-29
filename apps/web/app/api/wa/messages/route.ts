import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getWahaChatMessages,
  getWahaChats,
  isWaConfigured,
  normalizeWahaChatId,
  requestWaTextMessage,
  WahaChat,
  WahaMessage,
} from "@/lib/whatsapp";
import { requirePermission, handleAuthError } from "@/lib/rbac/guard";

import { getLogger } from "@/lib/logger";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getWahaMessageId } from "@/lib/wa-message-identity";

const log = getLogger("api:wa:messages");
export const dynamic = "force-dynamic";

/** Safely extract the string form of a WAHA id union */
function extractId(id: string | { _serialized: string } | undefined | null): string {
  if (!id) return "";
  if (typeof id === "string") return id;
  return id._serialized;
}

/** Safely check fromMe from a WAHA id union (only the object form has it) */
function extractFromMe(id: string | { _serialized: string; fromMe?: boolean } | undefined | null): boolean | undefined {
  if (!id || typeof id === "string") return undefined;
  return (id as { _serialized: string; fromMe?: boolean }).fromMe;
}

/**
 * GET /api/wa/messages?chatId=156500...89@lid
 * Fetches message history for a specific chat from WAHA.
 */
export async function GET(request: Request) {
  const startTime = performance.now();
  const rateLimited = enforceRateLimit(request, {
    namespace: "api:wa:messages:get",
    limit: 120,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const { searchParams } = new URL(request.url);
  const phoneParam = searchParams.get("phone");
  const chatIdParam = searchParams.get("chatId");
  log.info(
    `[WA/Messages] GET request â€” phone=${phoneParam}, chatId=${chatIdParam}`,
  );

  if (!isWaConfigured()) {
    log.warn(`[WA/Messages] WAHA not configured â€” returning 503`);
    return NextResponse.json(
      { message: "WAHA is not configured" },
      { status: 503 },
    );
  }

  try {
    await requirePermission("whatsapp", "read");
    const phone = phoneParam;

    const targetId = chatIdParam || phone;

    if (!targetId || targetId === "0") {
      log.warn(`[WA/Messages] Bad request â€” missing or invalid targetId`);
      return NextResponse.json(
        { message: "Valid Phone or ChatId parameter is required" },
        { status: 400 },
      );
    }

    let chatId = targetId;

    // If frontend sends an old format (no suffix), auto-discover it from the contacts list
    if (!chatId.includes("@")) {
      log.info(
        `[WA/Messages] chatId has no suffix, auto-discovering from contacts...`,
      );
      try {
        const chats: WahaChat[] = await getWahaChats();
        const match = chats.find((c: WahaChat) => {
          let id = extractId(c.id);
          if (id.endsWith("@s.whatsapp.net")) {
            id = id.replace("@s.whatsapp.net", "@c.us");
          }
          return id.split("@")[0] === chatId;
        });
        if (match) {
          chatId = extractId(match.id);
          if (chatId.endsWith("@s.whatsapp.net")) {
            chatId = chatId.replace("@s.whatsapp.net", "@c.us");
          }
          log.info(`[WA/Messages] Resolved chatId to: ${chatId}`);
        } else {
          chatId = `${chatId}@c.us`; // Fallback
          log.info(
            `[WA/Messages] No match found, falling back to: ${chatId}`,
          );
        }
      } catch (e) {
        chatId = `${chatId}@c.us`; // Fallback if WAHA chats API fails
        log.warn(
          `[WA/Messages] Chats API failed during discovery, falling back to: ${chatId}`,
        );
      }
    }

    let wahaMessages: WahaMessage[] = [];
    let historyStatus: "loaded" | "partial" = "partial";
    let directHistoryFetchSucceeded = false;
    try {
      log.info(`[WA/Messages] Fetching messages for chatId=${chatId}...`);
      const directMessages = await getWahaChatMessages(chatId, 100, true);
      if (!Array.isArray(directMessages)) {
        throw new Error("Direct fetch did not return a message list");
      }
      wahaMessages = directMessages;
      directHistoryFetchSucceeded = true;
      log.info(
        `[WA/Messages] Direct fetch returned ${wahaMessages.length} messages`,
      );

      // If WEBJS succeeds but returns an empty array due to sync delays for brand new numbers,
      // intentionally throw an error to force the fallback mechanism to extract the lastMessage.
      if (wahaMessages.length === 0) {
        log.info(
          `[WA/Messages] Empty result from direct fetch, triggering fallback...`,
        );
        throw new Error(
          "Direct fetch returned empty array, falling back to overview extraction",
        );
      }
      historyStatus = "loaded";
    } catch (fetchError: any) {
      // Fallback: extract the last message from the chat overview silently
      log.info(
        `[WA/Messages] Direct fetch failed (${fetchError.message}), attempting fallback extraction...`,
      );
      try {
        const chats: WahaChat[] = await getWahaChats();
        const chat = chats.find((c: WahaChat) => {
          const id = extractId(c.id);
          return id === chatId;
        });

        if (chat?.lastMessage) {
          const data = chat.lastMessage._data || chat.lastMessage;
          const isFromMe = data.id?.fromMe ?? data.key?.fromMe ?? data.fromMe ?? false;
          const ts = data.t || data.messageTimestamp || chat.lastMessage.timestamp || chat.timestamp;
          const hasMedia =
            (data.type &&
              data.type !== "chat" &&
              data.type !== "notification_template") ||
            (chat.lastMessage.type &&
              chat.lastMessage.type !== "chat" &&
              chat.lastMessage.type !== "notification_template");

          wahaMessages = [
            {
              id: data.id?._serialized || data.key?.id || data.id || `fallback_${Date.now()}`,
              timestamp: ts,
              from: isFromMe ? "me" : chatId,
              fromMe: isFromMe,
              body:
                data.body ||
                data.message?.conversation ||
                data.message?.extendedTextMessage?.text ||
                chat.lastMessage.body ||
                (hasMedia ? "[Media]" : ""),
              hasMedia: !!hasMedia,
              _data: data // keep _data payload for custom extracting
            },
          ];
          log.info(
            `[WA/Messages] Fallback extracted 1 message from chat overview`,
          );
        } else {
          historyStatus = directHistoryFetchSucceeded ? "loaded" : "partial";
          log.info(
            `[WA/Messages] Fallback found no lastMessage for chatId=${chatId}`,
          );
        }
      } catch (fallbackError: any) {
        log.warn(
          `[WA/Messages] Warning: fallback extraction also failed for ${chatId}:`,
          fallbackError.message,
        );
      }
    }

    // Transform WAHA messages to match the frontend's expected format natively seamlessly
    const messages = wahaMessages.map((msg: WahaMessage) => {
      const data = msg._data || msg;
      
      const extractedId = getWahaMessageId(msg);
      const msgId =
        extractedId ||
        extractId(msg.id) ||
        data.id?._serialized ||
        data.key?.id ||
        `msg_${Date.now()}_${Math.random()}`;

      const isFromMe = extractFromMe(msg.id) ?? data.key?.fromMe ?? data.id?.fromMe ?? msg.fromMe ?? data.fromMe ?? false;
      let ts = msg.timestamp || data.messageTimestamp || data.timestamp || data.t;
      if (!ts) ts = Math.floor(Date.now() / 1000);
      
      // Some WAHA properties return seconds, some milliseconds. If ts < 1e11, assume seconds.
      const tsMs = ts < 1e11 ? ts * 1000 : ts;

      const content = msg.body || data.message?.conversation || data.message?.extendedTextMessage?.text || data.body || (msg.hasMedia || data.hasMedia ? "[Media]" : "");

      // Use the full WAHA file URL directly (e.g. http://localhost:3000/api/files/default/XYZ.jpeg).
      // Our proxy at /api/wa/media/[id] will add the X-Api-Key and stream it back.
      // Fallback to the message ID if media.url is not present but hasMedia is true.
      const wahaMediaUrl: string | null =
        msg.media?.url ||
        ((msg.hasMedia || data.hasMedia)
          ? `waha_fallback:${msgId}`
          : null);

      return {
        id: msgId,
        phone,
        role: isFromMe ? "assistant" : "user",
        content,
        created_at: new Date(tsMs).toISOString(),
        image_url: wahaMediaUrl,
      };
    });

    // Safety-net: ensure chronological order regardless of WAHA response ordering
    messages.sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );

    const duration = (performance.now() - startTime).toFixed(1);
    log.info(
      `[WA/Messages] Returning ${messages.length} messages for chatId=${chatIdParam || phone} in ${duration}ms`,
    );

    return NextResponse.json({ data: messages, historyStatus });
  } catch (error: any) {
    const authErr = handleAuthError(error);
    if (authErr) return authErr;

    const duration = (performance.now() - startTime).toFixed(1);
    log.error(
      `[WA/Messages] Failed after ${duration}ms:`,
      error.message || error,
    );
    return NextResponse.json(
      { message: error.message || "Failed to fetch WA messages" },
      { status: 500 },
    );
  }
}

/**
 * POST /api/wa/messages
 * Send a text message via WAHA.
 * Body: { phone: string, content: string }
 */

const sendWaMessageSchema = z.object({
  phone: z.string().trim().optional(),
  chatId: z.string().trim().optional(),
  content: z.string().min(1, "content is required"),
}).refine((data) => data.phone || data.chatId, {
  message: "Phone/chatId and content are required",
});

const WA_SEND_TIMEOUT_MS = 10_000;

function getWahaSendErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }
  return typeof error.code === "string" ? error.code : null;
}

export async function POST(request: Request) {
  const startTime = performance.now();
  const rateLimited = enforceRateLimit(request, {
    namespace: "api:wa:messages:post",
    limit: 30,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  log.info(`[WA/SendMsg] POST request received`);

  if (!isWaConfigured()) {
    log.warn(`[WA/SendMsg] WAHA not configured â€” returning 503`);
    return NextResponse.json(
      { status: "failed", message: "Layanan WhatsApp belum dikonfigurasi." },
      { status: 503 },
    );
  }

  try {
    await requirePermission("whatsapp", "create");
    const body = await request.json();
    const validatedData = sendWaMessageSchema.safeParse(body);

    if (!validatedData.success) {
      log.warn(`[WA/SendMsg] Validation failed`);
      return NextResponse.json(
        {
          status: "failed",
          message: "Data pesan WhatsApp tidak valid.",
          errors: validatedData.error.flatten().fieldErrors,
        },
        { status: 422 },
      );
    }

    const { phone, chatId: rawChatId, content } = validatedData.data;
    const targetId = rawChatId || phone;
    if (!targetId) {
      return NextResponse.json(
        { status: "failed", message: "Nomor telepon atau ID chat wajib diisi." },
        { status: 400 },
      );
    }
    const chatId = normalizeWahaChatId(targetId);
    if (!chatId) {
      return NextResponse.json(
        { status: "failed", message: "Nomor telepon atau ID chat WhatsApp tidak valid." },
        { status: 400 },
      );
    }
    log.info(
      `[WA/SendMsg] targetId=${chatId}, contentLength=${content.length}`,
    );

    const controller = new AbortController();
    let didTimeout = false;
    let providerAccepted = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<null>((resolve, reject) => {
      timeoutId = setTimeout(() => {
        didTimeout = true;
        controller.abort();
        if (providerAccepted) resolve(null);
        else reject(new Error("WhatsApp send timed out"));
      }, WA_SEND_TIMEOUT_MS);
    });

    try {
      const providerPayloadPromise = requestWaTextMessage(chatId, content, {
        signal: controller.signal,
      }).then(async (response) => {
        providerAccepted = true;
        try {
          return await response.json();
        } catch {
          // WAHA may accept a message without returning a JSON receipt.
          return null;
        }
      });
      const providerPayload = await Promise.race([
        providerPayloadPromise,
        timeoutPromise,
      ]);
      const providerMessageId = getWahaMessageId(providerPayload);
      const duration = (performance.now() - startTime).toFixed(1);
      log.info(
        `[WA/SendMsg] WAHA accepted message for ${chatId} in ${duration}ms`,
      );

      return NextResponse.json(
        {
          status: "accepted",
          providerMessageId,
          data: {
            id:
              providerMessageId ??
              `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            phone: phone || chatId,
            chat_id: chatId,
            role: "assistant",
            content,
            created_at: new Date().toISOString(),
            image_url: null,
          },
        },
        { status: 201 },
      );
    } catch (error) {
      if (didTimeout || controller.signal.aborted) {
        log.warn(`[WA/SendMsg] WAHA did not confirm message for ${chatId} within 10 seconds`);
        return NextResponse.json(
          {
            status: "unconfirmed",
            message:
              "WhatsApp belum mengonfirmasi pengiriman dalam 10 detik. Periksa riwayat chat sebelum mengirim ulang.",
          },
          { status: 504 },
        );
      }

      const providerRejected = getWahaSendErrorCode(error) === "WAHA_REJECTED";
      const message = providerRejected
        ? "WhatsApp menolak pengiriman pesan."
        : "Status pengiriman belum dapat dipastikan. Periksa riwayat chat sebelum mengirim ulang.";
      log.error(`[WA/SendMsg] ${message}`, error);
      return NextResponse.json(
        {
          status: providerRejected ? "failed" : "unconfirmed",
          message,
        },
        { status: 502 },
      );
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    }
  } catch (error: any) {
    const authErr = handleAuthError(error);
    if (authErr) return authErr;

    const duration = (performance.now() - startTime).toFixed(1);
    log.error(
      `[WA/SendMsg] Failed after ${duration}ms:`,
      error.message || error,
    );
    return NextResponse.json(
      { status: "failed", message: "Permintaan pengiriman WhatsApp gagal diproses." },
      { status: 500 },
    );
  }
}
