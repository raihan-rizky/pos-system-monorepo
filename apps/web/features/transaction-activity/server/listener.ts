import { Client } from "pg";
import { getLogger } from "@/lib/logger";

export type ActivityPgClient = Pick<Client, "connect" | "end" | "query" | "on">;
export type ActivitySignal = "ready" | "activity" | "offline";
type Subscriber = (signal: ActivitySignal) => void;
const log = getLogger("transaction-activity:listener");
const channel = "pos_transaction_activity";

export class ActivityNotifier {
  private readonly listeners = new Map<string, Set<Subscriber>>();
  private client: ActivityPgClient | null = null;
  private ready = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retryDelayMs = 1_000;

  constructor(private readonly createClient: () => ActivityPgClient) {}

  subscribe(storeId: string, subscriber: Subscriber): () => void {
    const subscribers = this.listeners.get(storeId) ?? new Set();
    subscribers.add(subscriber);
    this.listeners.set(storeId, subscribers);
    if (this.ready) this.notify([subscriber], "ready");
    else if (this.retryTimer) this.notify([subscriber], "offline");
    else if (!this.client) void this.connect();
    return () => {
      subscribers.delete(subscriber);
      if (subscribers.size === 0 && this.listeners.get(storeId) === subscribers) this.listeners.delete(storeId);
      if (!this.listeners.size) this.disconnect();
    };
  }

  private async connect(): Promise<void> {
    if (!this.listeners.size) return;
    const client = this.createClient();
    this.client = client;
    client.on("notification", ({ channel: name, payload }) => {
      if (this.client === client && this.ready && name === channel && payload) {
        this.notify(this.listeners.get(payload), "activity");
      }
    });
    client.on("error", () => this.retry(client));
    client.on("end", () => this.retry(client));
    try {
      await client.connect();
      if (this.client !== client) return;
      await client.query("LISTEN pos_transaction_activity");
      if (this.client !== client) return;
      this.retryDelayMs = 1_000;
      this.ready = true;
      for (const subscribers of this.listeners.values()) this.notify(subscribers, "ready");
    } catch {
      this.retry(client);
    }
  }

  private notify(subscribers: Iterable<Subscriber> | undefined, signal: ActivitySignal): void {
    if (!subscribers) return;
    for (const notify of subscribers) {
      try {
        notify(signal);
      } catch {
        log.warn("transaction-activity.subscriber.failed");
      }
    }
  }

  private retry(client: ActivityPgClient): void {
    if (this.client !== client) return;
    this.client = null;
    this.ready = false;
    void client.end().catch(() => {});
    if (!this.listeners.size) return;
    for (const subscribers of this.listeners.values()) this.notify(subscribers, "offline");
    log.warn("transaction-activity.listener.reconnecting", { delayMs: this.retryDelayMs });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.connect();
    }, this.retryDelayMs);
    this.retryTimer.unref();
    this.retryDelayMs = Math.min(this.retryDelayMs * 2, 15_000);
  }

  private disconnect(): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.retryDelayMs = 1_000;
    this.ready = false;
    const client = this.client;
    this.client = null;
    if (client) void client.end().catch(() => {});
  }
}

const processActivity = globalThis as typeof globalThis & { posTransactionActivityNotifier?: ActivityNotifier };
export const activityNotifier = processActivity.posTransactionActivityNotifier ??= new ActivityNotifier(() =>
  new Client({
    connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
    application_name: "pos-transaction-activity",
    connectionTimeoutMillis: 5_000,
    keepAlive: true,
  }),
);
