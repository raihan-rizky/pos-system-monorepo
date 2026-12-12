import { createRequire } from "node:module";
import { resolve } from "node:path";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import loadConfig from "tailwindcss/loadConfig";
import { chromium, expect as browserExpect, type Browser, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TransactionActivityEvent } from "../../types";

const feedPath = "/api/transactions/activity";
const timelinePath = "/api/transactions/removed-transaction/activity";

const deleted: TransactionActivityEvent = {
  id: "deleted-1",
  transactionId: "removed-transaction",
  invoiceNumber: "INV-LAMA",
  occurredAt: "2026-12-03T17:30:00.000Z",
  source: "transaction",
  kind: "deleted",
  actorName: "Nadia Putri",
  label: "Transaksi dihapus",
  summary: "Invoice duplikat dihapus.",
  previousValue: "Void",
  nextValue: "Dihapus",
};
const payment: TransactionActivityEvent = {
  ...deleted,
  id: "payment-1",
  occurredAt: "2026-12-03T17:34:00.000Z",
  source: "payment",
  kind: "received",
  label: "Pembayaran diterima",
  summary: "Pembayaran dicatat.",
  previousValue: null,
  nextValue: null,
};
const other: TransactionActivityEvent = {
  ...deleted,
  id: "draft-1",
  invoiceNumber: "DRAFT-MULA",
  occurredAt: "2026-12-03T11:02:00.000Z",
  source: "transaction",
  kind: "draft",
  actorName: "Dimas Pratama",
  label: "Draft dibuat",
};

async function notify(page: Page, event: "ready" | "activity" | "offline" | "error") {
  await page.evaluate((type) => window.dispatchEvent(new Event("test-stream-" + type)), event);
}

describe.skipIf(process.env.ACTIVITY_BROWSER_TEST !== "1")("Aktivitas Riwayat di browser", () => {
  let browser: Browser;
  let script: string;
  let styles: string;

  beforeAll(async () => {
    const requireFromVitest = createRequire(require.resolve("vitest/package.json"));
    const { build } = requireFromVitest("esbuild") as {
      build: (options: Record<string, unknown>) => Promise<{ outputFiles: { path: string; text: string }[] }>;
    };
    const bundle = await build({
      stdin: {
        contents: `
          import { createRoot } from "react-dom/client";
          import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
          import { TransactionActivityView } from "./features/transaction-activity/components/TransactionActivityView";
          const root = createRoot(document.getElementById("root"));
          window.closeActivity = () => root.unmount();
          document.documentElement.dataset.streamClosed = "0";
          class TestEventSource extends EventTarget {
            static CLOSED = 2;
            readyState = 0;
            signals = ["ready", "activity", "offline", "error"].map(type => {
              const forward = () => this.dispatchEvent(new Event(type));
              window.addEventListener("test-stream-" + type, forward);
              return () => window.removeEventListener("test-stream-" + type, forward);
            });
            close() {
              this.readyState = 2;
              this.signals.forEach(remove => remove());
              document.documentElement.dataset.streamClosed = "1";
            }
          }
          window.EventSource = TestEventSource;
          window.activityAccess = {role:"OWNER",userId:"owner-1",storeId:"store-a",authorizationFingerprint:"first"};
          window.switchActivityAccess = next => {window.activityAccess={...window.activityAccess,...next};window.dispatchEvent(new Event("test-access"))};
          const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
          root.render(<QueryClientProvider client={queryClient}>
            <TransactionActivityView userId="owner-1" storeId="store-a" canViewReceiptChanges />
          </QueryClientProvider>);
        `,
        resolveDir: process.cwd(),
        sourcefile: "activity-browser.tsx",
        loader: "tsx",
      },
      alias: { "@": process.cwd() },
      loader: { ".module.css": "local-css" },
      jsx: "automatic",
      bundle: true,
      write: false,
      platform: "browser",
      format: "iife",
      outdir: "out",
      plugins: [{name:"role-context",setup(builder: {
        onResolve: (options:{filter:RegExp}, callback:()=>{path:string;namespace:string})=>void;
        onLoad: (options:{filter:RegExp;namespace:string}, callback:()=>{loader:string;resolveDir:string;contents:string})=>void;
      }) {
        builder.onResolve({filter:/providers\/RoleProvider$/},()=>({path:"role",namespace:"test-role"}));
        builder.onLoad({filter:/.*/,namespace:"test-role"},()=>({loader:"js",resolveDir:process.cwd(),contents:`import {useSyncExternalStore} from 'react';export function useRole(){return useSyncExternalStore(callback=>{window.addEventListener('test-access',callback);return()=>window.removeEventListener('test-access',callback)},()=>window.activityAccess,()=>window.activityAccess)}`}));
      }}],
    });
    script = bundle.outputFiles.find((file) => file.path.endsWith(".js"))!.text;
    const theme = loadConfig(resolve("tailwind.config.ts"));
    const utilityStyles = await postcss([tailwindcss({
      ...theme,
      content: [
        "features/transaction-activity/components/*.tsx",
        "../../packages/ui/src/Button.tsx",
      ],
    })]).process("@tailwind base; @tailwind utilities;", { from: undefined });
    styles = utilityStyles.css + bundle.outputFiles.find((file) => file.path.endsWith(".css"))!.text;
    browser = await chromium.launch({ headless: true });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
  }, 60_000);

  async function open({
    viewport = { width: 1280, height: 800 },
    reducedMotion = "no-preference",
    initialStatus = 200,
    pageSize = 50,
    entries = [deleted, other],
    advanceClock = false,
    location = "/",
  }: {
    viewport?: { width: number; height: number };
    reducedMotion?: "reduce" | "no-preference";
    initialStatus?: number;
    pageSize?: number;
    entries?: TransactionActivityEvent[];
    advanceClock?: boolean;
    location?: string;
  } = {}) {
    const page = await browser.newPage({ viewport, reducedMotion });
    const clockTime = new Date("2026-12-03T17:30:00.000Z");
    if (advanceClock) await page.clock.install({ time: clockTime });
    else await page.clock.setFixedTime(clockTime);
    const server = { entries, status: initialStatus, feedReads: 0, timelineReads: 0 };
    const requests: URL[] = [];
    await page.route("http://activity.test/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/" || url.pathname === "/history") {
        await route.fulfill({ contentType: "text/html", body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>' });
        return;
      }
      requests.push(url);
      if (server.status !== 200) {
        await route.fulfill({ status: server.status, json: {} });
        return;
      }
      if (url.pathname === timelinePath) {
        server.timelineReads += 1;
        await route.fulfill({ json: { data: server.entries, nextCursor: null } });
        return;
      }

      server.feedReads += 1;
      const search = url.searchParams.get("search")?.toLowerCase() ?? "";
      const actor = url.searchParams.get("actor")?.toLowerCase() ?? "";
      const kind = url.searchParams.get("kind");
      const source = url.searchParams.get("source");
      const dateFrom = url.searchParams.get("dateFrom");
      const dateTo = url.searchParams.get("dateTo");
      const matches = server.entries.filter((entry) => (!search || entry.invoiceNumber?.toLowerCase().includes(search))
        && entry.actorName.toLowerCase().includes(actor)
        && (!kind || kind === entry.kind)
        && (!source || source === entry.source));
      const day = (entry: typeof deleted) => entry.id === other.id ? "2026-12-03" : "2026-12-04";
      const data = matches.filter((entry) => (!dateFrom || dateFrom <= day(entry)) && (!dateTo || dateTo >= day(entry)));
      const cursor = url.searchParams.get("cursor");
      const start = cursor ? data.findIndex((entry) => entry.id === cursor) + 1 : 0;
      const pageEntries = data.slice(start, start + pageSize);
      await route.fulfill({ json: {
        data: pageEntries,
        nextCursor: data.length > start + pageSize ? pageEntries.at(-1)?.id : null,
        days: [1, 2, 3, 4].map((index) => {
          const date = "2026-12-0" + index;
          return { date, count: matches.filter((entry) => day(entry) === date).length };
        }),
        kinds: [{ source: "payment", kind: "received", label: "Pembayaran diterima" }],
      } });
    });
    await page.goto(`http://activity.test${location}`);
    await page.addScriptTag({ content: script });
    await page.addStyleTag({ content: styles });
    return { page, server, requests };
  }

  it("menyegarkan feed dan timeline terbuka setelah notifikasi tanpa animasi saat pemuatan awal", async () => {
    const { page, server } = await open();
    try {
      const initialRow = page.getByRole("button", { name: /Transaksi dihapus/ });
      await browserExpect(initialRow).toBeVisible();
      expect(await initialRow.evaluate((button) => button.getAnimations().length)).toBe(0);
      await initialRow.click();
      const dialog = page.getByRole("dialog", { name: "Timeline invoice" });
      await browserExpect(dialog.getByText("Draft dibuat")).toBeVisible();
      await notify(page, "ready");
      await expect.poll(() => server.feedReads).toBeGreaterThanOrEqual(2);
      await expect.poll(() => server.timelineReads).toBeGreaterThanOrEqual(2);
      expect(await initialRow.evaluate((button) => button.getAnimations().length)).toBe(0);

      server.entries.unshift(payment);
      await notify(page, "activity");
      const newRow = page.getByRole("button", { name: /Pembayaran diterima/ });
      await browserExpect(newRow).toBeVisible();
      await browserExpect(dialog.getByText("Pembayaran diterima")).toBeVisible();
      expect(await newRow.evaluate((button) => button.getAnimations({ subtree: true }).length)).toBeGreaterThan(0);
      await newRow.evaluate((button) => Promise.all(button.getAnimations({ subtree: true }).map((animation) => animation.finished)));
      await notify(page, "error");
      await notify(page, "ready");
      await expect.poll(() => server.feedReads).toBeGreaterThanOrEqual(4);
      expect(await newRow.evaluate((button) => button.getAnimations({ subtree: true }).length)).toBe(0);

      await page.evaluate(() => (window as unknown as { closeActivity: () => void }).closeActivity());
      await browserExpect(page.locator("html")).toHaveAttribute("data-stream-closed", "1");
    } finally {
      await page.close();
    }
  }, 15_000);

  it("mengirim filter pilihan dan memakai tanggal kalender WIB tanpa animasi baris lama", async () => {
    const { page, requests } = await open();
    try {
      const invoice = page.getByRole("button", { name: /Transaksi dihapus/ });
      await browserExpect(invoice).toBeVisible();
      await browserExpect(page.getByRole("button", { name: /4 Desember 2026, 1 aktivitas/ })).toBeVisible();
      const day = page.getByRole("button", { name: /3 Desember 2026, 1 aktivitas/ });
      await day.click();
      await browserExpect(day).toHaveAttribute("aria-pressed", "true");
      await browserExpect(invoice).toHaveCount(0);
      expect(requests.some(({ searchParams }) => searchParams.get("dateFrom") === "2026-12-03"
        && searchParams.get("dateTo") === "2026-12-03")).toBe(true);

      await page.getByRole("button", { name: "Hapus filter" }).click();
      await browserExpect(invoice).toBeVisible();
      expect(await invoice.evaluate((button) => button.getAnimations({ subtree: true }).length)).toBe(0);

      await page.getByRole("searchbox", { name: "Pelaku aktivitas" }).fill("NaDiA");
      await page.getByRole("combobox", { name: "Jenis aktivitas" }).selectOption({ label: "Pembayaran diterima" });
      await browserExpect(page.getByText("Tidak ada hasil", { exact: true })).toBeVisible();
      await expect.poll(() => requests.some(({ searchParams }) => searchParams.get("actor") === "NaDiA"
        && searchParams.get("source") === "payment" && searchParams.get("kind") === "received")).toBe(true);
    } finally {
      await page.close();
    }
  }, 15_000);

  it("menyimpan filter bagian nota di URL dan menghapusnya saat sumber diganti", async () => {
    const { page, requests } = await open();
    try {
      await page.getByRole("combobox", { name: "Jenis aktivitas" }).selectOption("receipt_change");
      await page.getByRole("combobox", { name: "Bagian nota yang berubah" }).selectOption("note");
      await expect.poll(() => requests.some(url => url.searchParams.get("section") === "note")).toBe(true);
      await browserExpect(page).toHaveURL(/source=receipt_change.*section=note/);
      await page.getByRole("combobox", { name: "Jenis aktivitas" }).selectOption("payment");
      await browserExpect(page).toHaveURL(/source=payment/);
      expect(new URL(page.url()).searchParams.has("section")).toBe(false);
      await page.getByRole("button", { name: "Hapus filter" }).click();
      await browserExpect(page).toHaveURL(/\/history\?tab=aktivitas$/);
    } finally { await page.close(); }
  }, 15_000);

  it("menghapus akses audit dan pilihan saat identitas atau toko berubah", async () => {
    const audit: TransactionActivityEvent = {...deleted,id:"audit-1",source:"receipt_change",kind:"updated",label:"Nota diperbarui",receiptChangeId:"revision-1"};
    const {page}=await open({entries:[audit,deleted]});
    try {
      await browserExpect(page.getByRole("button",{name:/Nota diperbarui/})).toBeVisible();
      await page.evaluate(()=> (window as unknown as {switchActivityAccess:(value:unknown)=>void}).switchActivityAccess({role:"CASHIER",authorizationFingerprint:"second"}));
      await browserExpect(page.getByRole("button",{name:/Nota diperbarui/})).toHaveCount(0);
      expect(await page.getByRole("combobox",{name:"Jenis aktivitas"}).locator('option[value="receipt_change"]').count()).toBe(0);
      await page.getByRole("searchbox",{name:"Cari nomor invoice"}).fill("INV-LAMA");
      await page.evaluate(()=> (window as unknown as {switchActivityAccess:(value:unknown)=>void}).switchActivityAccess({userId:"other-user",storeId:"store-b",authorizationFingerprint:"third"}));
      await browserExpect(page.getByRole("searchbox",{name:"Cari nomor invoice"})).toHaveValue("");
      expect(new URL(page.url()).searchParams.has("transactionId")).toBe(false);
    }finally{await page.close()}
  },15_000);

  it("memulihkan filter dan pilihan timeline dari URL tanpa memilih revisi lain", async () => {
    const {page,requests}=await open({location:"/history?tab=aktivitas&search=INV-LAMA&source=transaction&actor=Nadia&transactionId=removed-transaction&activityId=deleted-1"});
    try {
      await browserExpect(page.getByRole("searchbox",{name:"Cari nomor invoice"})).toHaveValue("INV-LAMA");
      await browserExpect(page.getByRole("searchbox",{name:"Pelaku aktivitas"})).toHaveValue("Nadia");
      await browserExpect(page.getByRole("dialog",{name:"Timeline invoice"})).toBeVisible();
      expect(requests.some(url=>url.pathname===timelinePath)).toBe(true);
      await page.getByRole("button",{name:"Tutup timeline"}).click();
      expect(new URL(page.url()).searchParams.has("activityId")).toBe(false);
      await page.evaluate(()=>{history.pushState(null,'','/history?tab=aktivitas&source=payment');window.dispatchEvent(new PopStateEvent('popstate'))});
      await browserExpect(page.getByRole("combobox",{name:"Jenis aktivitas"})).toHaveValue("payment");
      await browserExpect(page.getByRole("searchbox",{name:"Cari nomor invoice"})).toHaveValue("");
    }finally{await page.close()}
  },15_000);

  it("menjelaskan dampak total di baris aktivitas dan timeline pada layar kecil", async () => {
    const audit: TransactionActivityEvent = { ...deleted, id: "audit-total", source: "receipt_change", kind: "updated", label: "Nota diperbarui", receiptChangeId: "revision-1", receiptChangeSections: ["pricing"], receiptTotalBefore: 10000, receiptTotalAfter: 12000 };
    const { page } = await open({ viewport: { width: 390, height: 844 }, entries: [audit] });
    try {
      const row = page.getByRole("button", { name: /Nota diperbarui/ });
      await browserExpect(row).toContainText("Total naik Rp 2.000");
      await row.click();
      const dialog = page.getByRole("dialog", { name: "Timeline invoice" });
      await browserExpect(dialog.getByText("Total naik Rp 2.000", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    } finally { await page.close(); }
  }, 15_000);

  it("membuka modal invoice terhapus di layar kecil dan mengembalikan fokus saat Escape", async () => {
    const { page } = await open({ viewport: { width: 360, height: 720 } });
    try {
      const row = page.getByRole("button", { name: /Transaksi dihapus/ });
      await row.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Timeline invoice" });
      await browserExpect(dialog.getByText("INV-LAMA", { exact: true })).toBeVisible();
      await browserExpect(dialog.getByRole("button", { name: "Tutup timeline" })).toBeFocused();
      expect(await dialog.evaluate((element) => element.matches(":modal"))).toBe(true);
      await page.keyboard.press("Escape");
      await browserExpect(dialog).toHaveCount(0);
      await browserExpect(row).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally {
      await page.close();
    }
  }, 15_000);

  it("memuat aktivitas baru tanpa menjalankan animasi saat preferensi gerak dikurangi", async () => {
    const { page, server } = await open({ reducedMotion: "reduce" });
    try {
      await browserExpect(page.getByRole("button", { name: /Transaksi dihapus/ })).toBeVisible();
      server.entries.unshift(payment);
      await notify(page, "activity");
      const row = page.getByRole("button", { name: /Pembayaran diterima/ });
      await browserExpect(row).toBeVisible();
      expect(await row.evaluate((button) => button.getAnimations({ subtree: true }).length)).toBe(0);
    } finally {
      await page.close();
    }
  }, 15_000);

  it("mempertahankan aktivitas yang sudah dimuat saat pembaruan sementara gagal", async () => {
    const { page, server } = await open({ pageSize: 1 });
    try {
      const earlier = page.getByRole("button", { name: /Draft dibuat/ });
      await browserExpect(earlier).toHaveCount(0);
      await page.getByRole("button", { name: "Muat sebelumnya" }).click();
      await browserExpect(earlier).toBeVisible();

      server.status = 500;
      await notify(page, "activity");
      const retry = page.getByRole("button", { name: "Coba lagi" });
      await browserExpect(retry).toBeVisible();
      await browserExpect(earlier).toBeVisible();

      server.status = 200;
      await retry.click();
      await browserExpect(retry).toHaveCount(0);
      await browserExpect(earlier).toBeVisible();
    } finally {
      await page.close();
    }
  }, 15_000);

  it("memakai pembacaan berkala saat listener database terputus dan menunggu ready di stream yang sama", async () => {
    const { page, server } = await open({ advanceClock: true });
    try {
      await browserExpect(page.getByRole("button", { name: /Transaksi dihapus/ })).toBeVisible();
      await notify(page, "ready");
      await browserExpect(page.getByText("Langsung", { exact: true })).toBeVisible();
      await expect.poll(() => server.feedReads).toBeGreaterThanOrEqual(2);
      const readsBeforeOffline = server.feedReads;

      await notify(page, "offline");
      await browserExpect(page.getByText("Menyambungkan kembali", { exact: true })).toBeVisible();
      await browserExpect(page.locator("html")).toHaveAttribute("data-stream-closed", "0");
      await expect.poll(() => server.feedReads).toBeGreaterThan(readsBeforeOffline);
      server.entries.unshift(payment);
      await page.clock.fastForward(31_000);
      await browserExpect(page.getByRole("button", { name: /Pembayaran diterima/ })).toBeVisible();
      await browserExpect(page.getByText("Menyambungkan kembali", { exact: true })).toBeVisible();
      await notify(page, "ready");
      await browserExpect(page.getByText("Langsung", { exact: true })).toBeVisible();
    } finally {
      await page.close();
    }
  }, 15_000);

  it("memakai label status Indonesia tanpa mengubah nomor dokumen dan nominal pada timeline", async () => {
    const entries: TransactionActivityEvent[] = [
      { ...deleted, source: "production", kind: "production.status-changed", previousValue: "PRINTING", nextValue: "READY_PICKUP" },
      { ...payment, previousValue: "Rp20.000", nextValue: "Rp0" },
      { ...other, source: "document", kind: "document.invoice-date", previousValue: "PRINTING", nextValue: "INV-BARU" },
    ];
    const { page } = await open({ entries });
    try {
      await page.getByRole("button", { name: /Transaksi dihapus/ }).click();
      const timeline = page.getByRole("dialog", { name: "Timeline invoice" });
      await browserExpect(timeline.getByText("Sedang diproduksi", { exact: true })).toBeVisible();
      await browserExpect(timeline.getByText("Siap diambil", { exact: true })).toBeVisible();
      await browserExpect(timeline.getByText("PRINTING", { exact: true })).toHaveCount(1);
      await browserExpect(timeline.getByText("INV-BARU", { exact: true })).toBeVisible();
      await browserExpect(timeline.getByText("Rp20.000", { exact: true })).toBeVisible();
    } finally {
      await page.close();
    }
  }, 15_000);

  it("menghapus aktivitas kedaluwarsa dari feed dan timeline yang masih terbuka", async () => {
    const expiresAt = "2026-12-03T17:35:00.000Z";
    const expiring = { ...deleted, expiresAt };
    const { page, server } = await open({ advanceClock: true, entries: [expiring, other] });
    try {
      const row = page.getByRole("button", { name: /Transaksi dihapus/ });
      await row.click();
      const dialog = page.getByRole("dialog", { name: "Timeline invoice" });
      const timelineEntry = dialog.getByText("Transaksi dihapus", { exact: true });
      await browserExpect(timelineEntry).toBeVisible();
      await notify(page, "ready");
      await expect.poll(() => server.timelineReads).toBeGreaterThanOrEqual(2);

      const beforeExpiry = Date.parse(expiresAt) - 1000;
      await page.clock.pauseAt(beforeExpiry);
      await browserExpect(row).toBeVisible();
      await browserExpect(timelineEntry).toBeVisible();
      const baseline = { feed: server.feedReads, timeline: server.timelineReads };

      await page.clock.runFor(1000);
      await browserExpect(row).toHaveCount(0);
      await browserExpect(timelineEntry).toHaveCount(0);
      await browserExpect(dialog.getByText("Draft dibuat", { exact: true })).toBeVisible();
      await expect.poll(() => server.feedReads).toBeGreaterThan(baseline.feed);
      await expect.poll(() => server.timelineReads).toBeGreaterThan(baseline.timeline);
    } finally {
      await page.close();
    }
  }, 15_000);

  it("menawarkan percobaan ulang dan menghapus data dari tampilan saat akses dicabut", async () => {
    const { page, server } = await open({ initialStatus: 500 });
    try {
      const retry = page.getByRole("button", { name: "Coba lagi" });
      await browserExpect(retry).toBeVisible();
      server.status = 200;
      await retry.click();
      await browserExpect(page.getByRole("button", { name: /Transaksi dihapus/ })).toBeVisible();

      server.status = 403;
      await notify(page, "activity");
      await browserExpect(page.getByRole("button", { name: /Transaksi dihapus/ })).toHaveCount(0);
      await browserExpect(page.locator("html")).toHaveAttribute("data-stream-closed", "1");
    } finally {
      await page.close();
    }
  }, 15_000);
});
