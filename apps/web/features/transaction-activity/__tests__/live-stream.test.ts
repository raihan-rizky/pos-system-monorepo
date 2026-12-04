import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { ActivityNotifier, type ActivityPgClient } from "../server/listener";
import { createActivityStream } from "../server/live-stream";

const decode = (value?: Uint8Array) => new TextDecoder().decode(value);

describe("stream Aktivitas", () => {
  it("mengirim invalidasi tanpa detail transaksi dan menutup stream saat izin dicabut", async () => {
    const abort = new AbortController();
    const unsubscribe = vi.fn();
    let notify: () => void = () => {};
    const canRead = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const stream = createActivityStream({
      signal: abort.signal, canRead,
      subscribe(listener) { listener("ready"); notify = () => listener("activity"); return unsubscribe; },
    });
    const reader = stream.getReader();
    expect(decode((await reader.read()).value)).toContain("event: ready");
    notify();
    expect(decode((await reader.read()).value)).toBe("event: activity\ndata: {}\n\n");
    notify();
    expect(await reader.read()).toMatchObject({ done: true });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("melepaskan langganan saat koneksi browser dibatalkan", async () => {
    const abort = new AbortController();
    const unsubscribe = vi.fn();
    const reader = createActivityStream({
      signal: abort.signal, canRead: async () => true,
      subscribe(listener) { listener("ready"); return unsubscribe; },
    }).getReader();
    await reader.read();
    abort.abort();
    expect(await reader.read()).toMatchObject({ done: true });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("menyimpan invalidasi terbaru saat browser belum membaca event ready", async () => {
    const abort = new AbortController();
    let notify: () => void = () => {};
    const authorized = vi.fn().mockResolvedValue(true);
    const stream = createActivityStream({
      signal: abort.signal,
      canRead: authorized,
      subscribe(listener) {
        listener("ready");
        notify = () => listener("activity");
        return () => {};
      },
    });
    notify();
    notify();
    const reader = stream.getReader();
    expect(decode((await reader.read()).value)).toContain("event: ready");
    expect(decode((await reader.read()).value)).toContain("event: activity");
    abort.abort();
    expect(authorized).toHaveBeenCalledTimes(2);
  }, 350);

  it("melaporkan putus sambungan database dan kesiapan setelah tersambung kembali", async () => {
    const abort = new AbortController();
    let signalActivity: (event: "ready" | "offline") => void = () => {};
    const reader = createActivityStream({
      signal: abort.signal, canRead: async () => true,
      subscribe(listener) { signalActivity = listener; return () => {}; },
    }).getReader();
    signalActivity("offline");
    expect(decode((await reader.read()).value)).toBe("event: offline\ndata: {}\n\n");
    signalActivity("ready");
    expect(decode((await reader.read()).value)).toContain("event: ready");
    abort.abort();
  });
});

describe("notifikasi PostgreSQL Aktivitas", () => {
  it("memakai satu listener untuk beberapa toko dan membatasi invalidasi sesuai toko", async () => {
    const events = new EventEmitter();
    const client = {
      connect: vi.fn().mockResolvedValue(undefined),
      query: vi.fn().mockResolvedValue(undefined),
      end: vi.fn().mockResolvedValue(undefined),
      on: events.on.bind(events),
    };
    const factory = vi.fn(() => client as unknown as ActivityPgClient);
    const notifier = new ActivityNotifier(factory);
    const notifyA = vi.fn();
    const notifyB = vi.fn();
    const stopA = notifier.subscribe("toko-a", notifyA);
    const stopB = notifier.subscribe("toko-b", notifyB);
    await vi.waitFor(() => expect(notifyA).toHaveBeenCalledTimes(1));
    expect(notifyA).toHaveBeenCalledWith("ready");
    expect(factory).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledWith("LISTEN pos_transaction_activity");
    events.emit("notification", { channel: "pos_transaction_activity", payload: "toko-a" });
    expect(notifyA).toHaveBeenCalledTimes(2);
    expect(notifyA).toHaveBeenLastCalledWith("activity");
    expect(notifyB).toHaveBeenCalledTimes(1);
    stopA();
    expect(client.end).not.toHaveBeenCalled();
    stopB();
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it("memberitahu pemutusan, memakai koneksi baru, dan mengirim ready lagi", async () => {
    vi.useFakeTimers();
    const clients = Array.from({ length: 2 }, () => {
      const events = new EventEmitter();
      return { events, connect: vi.fn().mockResolvedValue(undefined), end: vi.fn().mockResolvedValue(undefined),
        query: vi.fn().mockResolvedValue(undefined), on: events.on.bind(events) };
    });
    const factory = vi.fn(() => clients[factory.mock.calls.length - 1] as unknown as ActivityPgClient);
    const listener = vi.fn();
    const notifier = new ActivityNotifier(factory);
    const stop = notifier.subscribe("toko-a", listener);
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(listener.mock.calls).toEqual([["ready"]]);
      clients[0].events.emit("error", new Error("connection interrupted"));
      expect(listener.mock.calls).toEqual([["ready"], ["offline"]]);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(listener.mock.calls).toEqual([["ready"], ["offline"], ["ready"]]);
      expect(factory).toHaveBeenCalledTimes(2);
    } finally {
      stop();
      vi.useRealTimers();
    }
  });
});
