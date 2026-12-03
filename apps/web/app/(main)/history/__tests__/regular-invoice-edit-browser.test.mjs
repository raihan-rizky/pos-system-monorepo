import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const web = path.join(root, "apps/web");
const require = createRequire(path.join(web, "package.json"));
const esbuild = require(require.resolve("esbuild", { paths: [path.join(root, "node_modules/.pnpm/node_modules")] }));
const { chromium } = require("@playwright/test");
const postcss = require("postcss");
const tailwind = require("tailwindcss");
const loadConfig = require("tailwindcss/loadConfig");

const fixtures = {
  "next/dynamic": "export default () => () => null;",
  "@/components/providers/RoleProvider": `export const useRole = () => ({ role: window.exampleRole, canPerform: (resource, action) =>
    (resource === 'transaction' && action === 'update') ||
    (resource === 'customer' && action === 'read' && window.exampleRole !== 'SALES') ||
    (resource === 'customer' && action === 'create' && window.exampleRole === 'OWNER') });`,
  "@/hooks/useProducts": "export const useCategories = () => ({ data: [] });",
  "@/hooks/useTransactions": `export const useTransactionHistory = () => ({ data: { data: window.exampleTransactions, pagination: { total: 1, totalPages: 1 } }, isLoading: false });
    export const useTransaction = (id) => { window.selectedTransaction = id; return { data: null }; };
    export const useUpdateTransaction = () => ({ mutateAsync: async (payload) => {
      window.receiptUpdates.push(payload);
      if (window.failNextReceiptSave) {
        window.failNextReceiptSave = false;
        throw new Error('Gagal menyimpan transaksi');
      }
      return { ...payload, customerName: payload.customerName || null };
    } });
    export const useUpdateTransactionInvoiceDate = () => ({ mutateAsync: async () => ({}) });
    export const useDeleteTransaction = () => ({ mutateAsync: async () => ({}) });
    export const useRejectTransaction = () => ({ mutateAsync: async () => ({}) });`,
  "@/features/surat-jalan/components/SuratJalanBundleButton": "export const SuratJalanBundleButton = () => null; export const isTransactionEligibleForSuratJalan = () => true;",
  "@/features/surat-jalan/components/SuratJalanCreateModal": "export const SuratJalanCreateModal = () => null;",
  "@/components/ReceiptModal": "export const ReceiptModal = () => null;",
  "./components/TransactionCartEditor": "export const TransactionCartEditor = () => null;",
  "./components/ApproveModal": "export const ApproveModal = () => null;",
  "@/features/printing-receipts/components/PrintingReceiptApprovalModal": "export const PrintingReceiptApprovalModal = () => null;",
  "@/features/printing-receipts/components/PrintingReceiptTransactionModal": "export const PrintingReceiptTransactionModal = () => null;",
  "@/features/transactions-draft/components/ApproveDraftDialog": "export const ApproveDraftDialog = () => null;",
  "./components/TransactionNoteModal": "export const TransactionNoteModal = () => null;",
  "@/features/transaction-history/components/TransactionBuktiModal": "export default () => null;",
};

const bundle = await esbuild.build({
  stdin: {
    contents: `import React from 'react'; import { createRoot } from 'react-dom/client';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import HistoryClientPage from './app/(main)/history/HistoryClientPage';
      window.receiptUpdates = [];
      const transaction = { id:'tx-example', invoiceNumber:'INV-CONTOH', draftNumber:null,
        subtotal:81000, discount:0, tax:0, total:81000, paymentMethod:'CASH', amountPaid:81000,
        change:0, cashierId:'cashier', customerId:'customer-original', customerName:'Pelanggan Contoh', salesName:null,
        salespersonId:null, note:null, status:'COMPLETED', createdAt:'2026-10-29T03:00:00Z', items:[] };
      window.exampleTransactions = [transaction, { ...transaction, id:'tx-legacy', invoiceNumber:'INV-LAMA',
        customerId:null, status:'DP', amountPaid:10000 }];
      const queryClient = new QueryClient();
      queryClient.setQueryData(['transaction', transaction.id], transaction);
      window.cachedReceipt = () => queryClient.getQueryData(['transaction', transaction.id]);
      createRoot(document.getElementById('root')).render(<QueryClientProvider client={queryClient}><HistoryClientPage /></QueryClientProvider>);`,
    resolveDir: web,
    loader: "tsx",
  },
  bundle: true, write: false, jsx: "automatic", outdir: "bundle", platform: "browser", format: "iife",
  define: { "process.env": "{}", "process.env.NODE_ENV": '"development"' },
  tsconfig: path.join(web, "tsconfig.json"),
  plugins: [{ name: "fixtures", setup(build) {
    build.onResolve({ filter: /.*/ }, args => fixtures[args.path] ? { path: args.path, namespace: "fixture" } : undefined);
    build.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: fixtures[args.path], loader: "tsx", resolveDir: web }));
  } }],
});

const source = await readFile(path.join(web, "app/(main)/history/HistoryClientPage.tsx"), "utf8");
const menuSource = await readFile(path.join(web, "app/(main)/history/TransactionActionMenu.tsx"), "utf8");
const config = loadConfig(path.join(web, "tailwind.config.ts"));
const css = await postcss([tailwind({ ...config, content: [
  { raw: source + menuSource, extension: "tsx" },
  path.join(web, "app/(main)/history/components/*.tsx"),
  path.join(root, "packages/ui/src/**/*.{ts,tsx}"),
] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><style>html,body{margin:0}${css.css}</style></head><body><div id="root"></div><script>${bundle.outputFiles.find(file => file.path.endsWith(".js")).text}</script></body></html>`;

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const role of ["OWNER", "CASHIER", "SALES"]) {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.addInitScript((role) => { window.exampleRole = role; }, role);
    const errors = [];
    const customerSearches = [];
    const customerCreations = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
      if (url.pathname === "/api/salespersons") return route.fulfill({ contentType: "application/json", body: '{"data":[]}' });
      if (url.pathname === "/api/customers") {
        if (route.request().method() === "POST") {
          const input = route.request().postDataJSON();
          customerCreations.push(input);
          if (customerCreations.length === 1) {
            return route.fulfill({ status: 409, json: { message: "Nomor HP sudah terdaftar" } });
          }
          return route.fulfill({ status: 201, json: { id: "customer-new", name: input.name } });
        }
        const search = url.searchParams.get("search") ?? "";
        customerSearches.push(search);
        const customer = { id: "customer-registered", name: "Toko Sinar", company: "Toko Contoh" };
        const data = customer.name.toLowerCase().includes(search.toLowerCase()) ? [customer] : [];
        return route.fulfill({ json: { data, pagination: { total: data.length } } });
      }
      return route.fulfill({ status: 404, body: "" });
    });
    await page.goto("http://history-edit.test");
    const entry = width >= 768 ? page.locator("tbody tr").filter({ hasText: "INV-CONTOH" }) : page.locator('div[role="button"]').filter({ hasText: "INV-CONTOH" }).first();
    const view = entry.getByRole("button", { name: "Lihat Struk", exact: true });
    const edit = entry.getByRole("button", { name: "Ubah", exact: true });
    await edit.waitFor({ timeout: 5000 }).catch(async error => {
      console.error({ role, width, errors, body: (await page.locator("body").innerText()).slice(0, 1600) });
      throw error;
    });
    assert.equal(await view.evaluate(button => button.nextElementSibling?.textContent), "Ubah");
    const viewBox = await view.boundingBox();
    const editBox = await edit.boundingBox();
    assert.ok(viewBox && editBox && Math.abs(viewBox.y - editBox.y) < 1, "Ubah harus sejajar dengan Lihat Struk");
    await entry.getByRole("button", { name: "Pilihan aksi" }).click();
    const menu = page.locator("[data-placement]");
    await menu.getByRole("button", { name: "Upload Bukti Transaksi" }).waitFor();
    assert.equal(await menu.getByRole("button", { name: "Ubah", exact: true }).count(), 0);
    await entry.getByRole("button", { name: "Pilihan aksi" }).click();
    await edit.click();
    await page.getByRole("heading", { name: "Ubah Transaksi", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Void", exact: true }).last().isEnabled(), role === "OWNER", `${role}: hanya Owner/Admin boleh mengubah status dari formulir edit`);
    assert.equal(await page.evaluate(() => window.selectedTransaction), null, "editing must not also open the receipt");
    const receiptPicker = page.getByRole("button", { name: "Nama pelanggan di nota", exact: true });
    await receiptPicker.getByText("Pelanggan Contoh", { exact: true }).waitFor({ timeout: 3000 });
    await receiptPicker.press("Enter");
    await page.getByRole("button", { name: /^Pelanggan Umum/ }).waitFor();
    await page.getByRole("heading", { name: "Ubah Transaksi", exact: true }).click();
    assert.equal(await receiptPicker.getAttribute("aria-expanded"), "false");
    await receiptPicker.press("Enter");
    const searchCustomer = page.getByLabel("Cari pelanggan terdaftar", { exact: true });
    const addCustomer = page.getByRole("button", { name: "Tambah pelanggan baru" });
    assert.equal(await searchCustomer.count(), role === "SALES" ? 0 : 1);
    assert.equal(await addCustomer.count(), role === "OWNER" ? 1 : 0);

    if (role === "OWNER" && width < 768) {
      await addCustomer.click();
      const newName = page.getByLabel("Nama pelanggan baru", { exact: true });
      const newPhone = page.getByLabel("No. WhatsApp (opsional)", { exact: true });
      await newName.fill(" Toko Baru ");
      await newPhone.fill(" 081200001234 ");
      assert.equal(await page.getByRole("button", { name: "Simpan Perubahan", exact: true }).isEnabled(), false);
      await page.getByRole("button", { name: "Simpan pelanggan baru" }).click();
      await page.getByText("Nomor HP sudah terdaftar", { exact: true }).waitFor();
      assert.equal(await newName.inputValue(), " Toko Baru ");
      await receiptPicker.getByText("Pelanggan Contoh", { exact: true }).waitFor();
      await newPhone.fill(" 081200001235 ");
      await page.getByRole("button", { name: "Simpan pelanggan baru" }).click();
      await newName.waitFor({ state: "hidden" });
      await receiptPicker.getByText("Toko Baru", { exact: true }).waitFor();
      assert.deepEqual(customerCreations.map(customer => customer.name), ["Toko Baru", "Toko Baru"]);
      assert.deepEqual(customerCreations.map(customer => customer.phone), ["081200001234", "081200001235"]);
      assert.deepEqual(await page.evaluate(() => window.receiptUpdates), []);
    } else if (role !== "SALES") {
      await searchCustomer.fill("sinar");
      await page.waitForFunction(() => performance.getEntriesByType("resource").some(entry => entry.name.includes("search=sinar")));
      const customer = page.getByRole("button", { name: /Toko Sinar/ });
      if (role === "OWNER" && process.env.CAPTURE_RECEIPT_CUSTOMER_CHANGELOG === "1") {
        await customer.waitFor();
        await receiptPicker.locator("xpath=..").screenshot({
          path: path.join(web, "public/images/changelog/pilihan-pelanggan-editor-nota-2026-12-03.png"),
        });
      }
      await customer.focus();
      await customer.press("Enter");
      await receiptPicker.getByText("Toko Sinar", { exact: true }).waitFor();
      assert.equal(await receiptPicker.getAttribute("aria-expanded"), "false");
      assert.ok(customerSearches.includes("sinar"));
      assert.deepEqual(customerCreations, []);
    } else {
      await page.getByRole("button", { name: "Ketik nama di nota" }).click();
      await page.getByLabel("Ketik nama di nota", { exact: true }).fill("Nama ketikan");
      await page.getByRole("button", { name: "Gunakan nama ini" }).click();
      await receiptPicker.getByText("Nama ketikan", { exact: true }).waitFor();
      assert.deepEqual(customerSearches, []);
    }

    const saveReceipt = page.getByRole("button", { name: "Simpan Perubahan", exact: true });
    if (role === "OWNER" && width < 768) {
      await page.evaluate(() => { window.failNextReceiptSave = true; });
      await saveReceipt.click();
      await page.getByText("Gagal menyimpan transaksi", { exact: true }).waitFor();
      await receiptPicker.getByText("Toko Baru", { exact: true }).waitFor();
    }
    await saveReceipt.click();
    await page.getByRole("heading", { name: "Ubah Transaksi" }).waitFor({ state: "hidden" });
    const updates = await page.evaluate(() => window.receiptUpdates);
    assert.equal(updates.length, role === "OWNER" && width < 768 ? 2 : 1);
    const update = updates.at(-1);
    const expectedName = role === "SALES" ? "Nama ketikan" : role === "OWNER" && width < 768 ? "Toko Baru" : "Toko Sinar";
    assert.equal(update.customerName, expectedName);
    assert.equal(Object.hasOwn(update, "customerId"), false);
    const cachedReceipt = await page.evaluate(() => window.cachedReceipt());
    assert.equal(cachedReceipt.customerName, expectedName);
    assert.equal(cachedReceipt.customerId, "customer-original");
    assert.equal(customerCreations.length, role === "OWNER" && width < 768 ? 2 : 0);

    if (role === "OWNER" && width >= 768) {
      await page.locator("tbody tr").filter({ hasText: "INV-LAMA" }).getByRole("button", { name: "Ubah", exact: true }).click();
      assert.equal(await receiptPicker.isEnabled(), false);
      assert.equal(await searchCustomer.count(), 0);
      assert.equal(await addCustomer.count(), 0);
      await page.getByRole("button", { name: "Simpan Perubahan", exact: true }).click();
      await page.getByRole("heading", { name: "Ubah Transaksi" }).waitFor({ state: "hidden" });
      const legacyUpdate = await page.evaluate(() => window.receiptUpdates.at(-1));
      assert.equal(Object.hasOwn(legacyUpdate, "customerName"), false);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  }
  process.stdout.write("Regular invoice edit action: desktop and mobile passed.\n");
} finally {
  await browser.close();
}
