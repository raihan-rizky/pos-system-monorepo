"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { createClient } from "@/utils/supabase/client";
import { getWahaMessageId, getWahaMessageKey } from "@/lib/wa-message-identity";

export interface WaContact {
  id: string;
  phone: string;
  name: string | null;
  picture: string | null;
  role: string;
  content: string;
  created_at: string;
  image_url: string | null;
}

export interface WaMessage {
  id: string;
  phone: string;
  chat_id?: string;
  role: string;
  content: string;
  created_at: string;
  image_url: string | null;
}

type WaHistory = {
  data: WaMessage[];
  historyStatus?: "loaded" | "partial";
};

type WaReplyResult = {
  status: "accepted";
  providerMessageId: string | null;
  data: WaMessage;
};

export class WaReplyError extends Error {
  constructor(
    message: string,
    readonly outcome: "failed" | "unconfirmed",
  ) {
    super(message);
  }
}

type WahaId =
  | string
  | {
      _serialized?: string;
      fromMe?: boolean;
      remote?: string;
      id?: string;
    };

type WahaRealtimePayload = {
  id?: WahaId;
  key?: { id?: string; fromMe?: boolean; remoteJid?: string };
  from?: string | { _serialized?: string };
  to?: string | { _serialized?: string };
  fromMe?: boolean;
  body?: string;
  type?: string;
  timestamp?: number;
  t?: number;
  messageTimestamp?: number;
  hasMedia?: boolean;
  media?: { url?: string } | null;
  pushName?: string | null;
  _data?: Partial<WahaRealtimePayload>;
};

type SupabaseBroadcast<T> = { payload: T };

function extractWaId(
  value: WahaId | string | { _serialized?: string } | undefined | null,
) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value._serialized || "";
}

function normalizeChatId(chatId: string) {
  return chatId.endsWith("@s.whatsapp.net")
    ? chatId.replace("@s.whatsapp.net", "@c.us")
    : chatId;
}

function getRealtimeMessage(payload: WahaRealtimePayload): WaMessage | null {
  const data = payload._data || payload;
  const id = payload.id || data.id;
  const fromMe =
    (typeof id === "object" ? id?.fromMe : undefined) ??
    payload.key?.fromMe ??
    data.key?.fromMe ??
    payload.fromMe ??
    data.fromMe ??
    false;

  const remoteFromId = typeof id === "object" ? id.remote : undefined;
  const remoteFromKey = payload.key?.remoteJid || data.key?.remoteJid;
  const rawChatId =
    remoteFromId ||
    remoteFromKey ||
    (fromMe
      ? extractWaId(payload.to || data.to)
      : extractWaId(payload.from || data.from));

  const chatId = normalizeChatId(rawChatId);
  if (!chatId) return null;

  const rawTimestamp =
    payload.timestamp ||
    data.timestamp ||
    payload.t ||
    data.t ||
    payload.messageTimestamp ||
    data.messageTimestamp;
  const timestampMs = rawTimestamp
    ? rawTimestamp < 1e11
      ? rawTimestamp * 1000
      : rawTimestamp
    : Date.now();

  const messageId = getWahaMessageId(payload) ?? `realtime-${chatId}-${timestampMs}`;
  const hasMedia =
    payload.hasMedia ||
    data.hasMedia ||
    (data.type && data.type !== "chat" && data.type !== "notification_template");
  const content = payload.body || data.body || (hasMedia ? "[Media]" : "");
  const imageUrl =
    payload.media?.url ||
    data.media?.url ||
    (hasMedia ? `waha_fallback:${messageId}` : null);

  return {
    id: messageId,
    phone: chatId.split("@")[0],
    chat_id: chatId,
    role: fromMe ? "assistant" : "user",
    content,
    created_at: new Date(timestampMs).toISOString(),
    image_url: imageUrl,
  };
}

export function mergeWaMessages(cached: WaMessage[], incoming: WaMessage[]) {
  const byId = new Map<string, WaMessage>();
  for (const message of cached) byId.set(getWahaMessageKey(message.id), message);
  for (const message of incoming) byId.set(getWahaMessageKey(message.id), message);

  return [...byId.values()].sort(
    (left, right) => Date.parse(left.created_at) - Date.parse(right.created_at),
  );
}

async function fetchWaHistory(chatId: string): Promise<WaHistory> {
  const response = await fetch(
    `/api/wa/messages?chatId=${encodeURIComponent(chatId)}`,
    { cache: "no-store" },
  );
  if (!response.ok) throw new Error("Riwayat percakapan belum bisa dimuat.");
  const history = (await response.json()) as WaHistory;
  if (!Array.isArray(history?.data)) throw new Error("Riwayat percakapan belum bisa dimuat.");
  return history;
}

export function useWaHistoryCheck() {
  const queryClient = useQueryClient();
  return async (chatId: string) => {
    const history = await fetchWaHistory(chatId);
    queryClient.setQueryData<WaMessage[]>(["wa-messages", chatId], (cached) =>
      mergeWaMessages(cached ?? [], history.data),
    );
    return history.historyStatus === "loaded";
  };
}

function upsertContact(
  contacts: WaContact[] | undefined,
  incoming: WaMessage,
  name?: string | null,
) {
  const chatId = incoming.chat_id || `${incoming.phone}@c.us`;
  const existing = (contacts || []).find((contact) => contact.id === chatId);
  const nextContact: WaContact = {
    id: existing?.id || chatId,
    phone: incoming.phone,
    name: existing?.name || name || incoming.phone,
    picture: existing?.picture || null,
    role: incoming.role,
    content: incoming.image_url ? "[Media]" : incoming.content,
    created_at: incoming.created_at,
    image_url: incoming.image_url,
  };

  return [
    nextContact,
    ...(contacts || []).filter((contact) => contact.id !== nextContact.id),
  ].sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

export function useWaContacts() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_E2E === "1") return;

    const supabase = createClient();
    const channel = supabase
      .channel("waha-webhook")
      .on(
        "broadcast",
        { event: "new-message" },
        (event: SupabaseBroadcast<WahaRealtimePayload>) => {
          const message = getRealtimeMessage(event.payload);
          if (message) {
            queryClient.setQueryData<WaContact[]>(["wa-contacts"], (old) =>
              upsertContact(
                old,
                message,
                event.payload.pushName || event.payload._data?.pushName,
              ),
            );
          }
          void queryClient.invalidateQueries({ queryKey: ["wa-contacts"] });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  return useQuery({
    queryKey: ["wa-contacts"],
    queryFn: async (): Promise<WaContact[]> => {
      const res = await fetch("/api/wa/contacts");
      if (!res.ok) throw new Error("Failed to fetch WA contacts");
      const json = await res.json();
      return json.data;
    },
    staleTime: 1000,
    refetchInterval: 3000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
}

export function useWaMessages(chatId: string | null) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!chatId || chatId === "0") return;
    if (process.env.NEXT_PUBLIC_E2E === "1") return;

    const supabase = createClient();
    const channel = supabase
      .channel("waha-webhook")
      .on(
        "broadcast",
        { event: "new-message" },
        (event: SupabaseBroadcast<WahaRealtimePayload>) => {
          const message = getRealtimeMessage(event.payload);
          if (!message) return;

          const incomingChatId = message.chat_id || `${message.phone}@c.us`;

          if (incomingChatId === chatId) {
            queryClient.setQueryData<WaMessage[]>(
              ["wa-messages", chatId],
              (old) => mergeWaMessages(old ?? [], [message]),
            );
          }
          queryClient.setQueryData<WaContact[]>(["wa-contacts"], (old) =>
            upsertContact(
              old,
              message,
              event.payload.pushName || event.payload._data?.pushName,
            ),
          );
          void queryClient.invalidateQueries({
            queryKey: ["wa-messages", chatId],
          });
          void queryClient.invalidateQueries({ queryKey: ["wa-contacts"] });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [chatId, queryClient]);

  return useQuery({
    queryKey: ["wa-messages", chatId],
    queryFn: async (): Promise<WaMessage[]> => {
      if (!chatId || chatId === "0") return [];
      const { data } = await fetchWaHistory(chatId);
      const cached = queryClient.getQueryData<WaMessage[]>(["wa-messages", chatId]);
      return mergeWaMessages(cached ?? [], data);
    },
    enabled: !!chatId,
    staleTime: 1000,
    refetchInterval: chatId ? 2500 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
}

export function useSendMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: { chatId: string; content: string }): Promise<WaReplyResult> => {
      let response: Response;
      try {
        response = await fetch("/api/wa/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(vars),
        });
      } catch {
        throw new WaReplyError("Hasil pengiriman belum diketahui.", "unconfirmed");
      }

      const result = await response.json().catch(() => null);
      if (response.ok && result?.status === "accepted" && result.data) return result;

      const rejected = response.status >= 400 && response.status < 500 && response.status !== 408;
      const outcome = result?.status === "failed" || result?.status === "unconfirmed"
        ? result.status
        : rejected ? "failed" : "unconfirmed";
      const message = typeof result?.message === "string" ? result.message
        : outcome === "failed" ? "Balasan gagal dikirim." : "Hasil pengiriman belum diketahui.";
      throw new WaReplyError(message, outcome);
    },
    onSuccess: (response, vars) => {
      if (!response.providerMessageId) return;
      queryClient.setQueryData<WaMessage[]>(["wa-messages", vars.chatId], (cached) =>
        mergeWaMessages([response.data], cached ?? []),
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["wa-contacts"] });
    },
  });
}

export function useAutoReplyStatus() {
  return useQuery({
    queryKey: ["wa-auto-reply"],
    queryFn: async (): Promise<boolean> => {
      const res = await fetch("/api/wa/auto-reply");
      if (!res.ok) throw new Error("Failed to fetch auto-reply status");
      const json = await res.json();
      return json.isAutoReplyOn;
    },
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
  });
}

export function useToggleAutoReply() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (enable: boolean) => {
      const res = await fetch("/api/wa/auto-reply", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enable }),
      });
      if (!res.ok) {
        throw new Error("Failed to update auto-reply status");
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["wa-auto-reply"], data.isAutoReplyOn);
    },
  });
}
