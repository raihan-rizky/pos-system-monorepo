import type { ActivitySignal } from "./listener";

type StreamEvent = ActivitySignal | "heartbeat";

type Options = {
  signal: AbortSignal;
  canRead: () => Promise<boolean>;
  subscribe: (listener: (signal: ActivitySignal) => void) => () => void;
};

function encodeEvent(event: StreamEvent): string {
  if (event === "heartbeat") return ": keepalive\n\n";
  if (event === "ready") return "retry: 3000\nevent: ready\ndata: {}\n\n";
  return `event: ${event}\ndata: {}\n\n`;
}

export function createActivityStream({ signal, canRead, subscribe }: Options): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let cleanup: (() => void) | undefined;
  let flushAvailable: (() => void) | undefined;

  return new ReadableStream({
    start(controller) {
      if (signal.aborted) {
        controller.close();
        return;
      }
      let closed = false;
      const heartbeat = setInterval(() => schedule("heartbeat"), 20_000);
      const sessionLimit = setTimeout(close, 5 * 60_000);
      const subscription: { unsubscribe?: () => void } = {};
      let pending: StreamEvent | undefined;
      let flushing = false;

      function close(): void {
        if (closed) return;
        dispose();
        controller.close();
      }

      function dispose(): void {
        closed = true;
        signal.removeEventListener("abort", close);
        clearInterval(heartbeat);
        clearTimeout(sessionLimit);
        subscription.unsubscribe?.();
      }

      async function flush(): Promise<void> {
        if (flushing || closed) return;
        flushing = true;
        try {
          while (pending && !closed && (controller.desiredSize ?? 0) > 0) {
            const event = pending;
            pending = undefined;
            if (!await canRead()) {
              close();
              return;
            }
            if (closed) return;
            controller.enqueue(encoder.encode(encodeEvent(event)));
          }
        } catch {
          close();
        } finally {
          flushing = false;
        }
      }

      function schedule(event: StreamEvent): void {
        if (closed) return;
        if (!pending || event === "ready" || event === "offline" || (event === "activity" && pending === "heartbeat")) {
          pending = event;
        }
        void flush();
      }

      cleanup = dispose;
      flushAvailable = () => { if (pending) void flush(); };
      signal.addEventListener("abort", close, { once: true });
      try {
        subscription.unsubscribe = subscribe(schedule);
        if (closed) subscription.unsubscribe();
      } catch {
        close();
      }
      heartbeat.unref();
      sessionLimit.unref();
    },
    pull() {
      flushAvailable?.();
    },
    cancel() {
      cleanup?.();
    },
  });
}
