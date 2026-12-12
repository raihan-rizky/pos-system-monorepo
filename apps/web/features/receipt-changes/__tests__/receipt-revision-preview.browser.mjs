import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";

const repo = process.cwd();
const web = path.join(repo, "apps/web");
const require = createRequire(path.join(web, "package.json"));
const esbuild = require(require.resolve("esbuild", { paths: [path.join(repo, "node_modules/.pnpm/node_modules")] }));
const { chromium, expect } = require("@playwright/test");
const postcss = require("postcss");
const tailwindcss = require("tailwindcss");
const tailwindConfig = require("tailwindcss/loadConfig")(path.join(web, "tailwind.config.ts"));
tailwindConfig.content = tailwindConfig.content.map(pattern => path.resolve(web, pattern).replaceAll("\\", "/"));
const css = await postcss([tailwindcss(tailwindConfig)]).process(
  await readFile(path.join(web, "app/globals.css"), "utf8"), { from: path.join(web, "app/globals.css") },
);
const bundle = await esbuild.build({
  stdin: { contents: `
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {ReceiptRevisionPreview} from './features/receipt-changes/components/ReceiptRevisionPreview';
    import {receiptChanges,receiptSnapshot} from './features/receipt-changes/__tests__/receipt-change-fixture';
    const document={customerName:'Pelanggan contoh',customerPhone:'',customerId:null,date:'2026-12-12',note:'Catatan lama',completionDate:'',completionTime:'',receiver:'',setter:'',signatory:'',lines:[{id:'1',name:'Cetak contoh',material:'Kertas',quantity:2,price:20000,stockLink:null}]};
    const before={...receiptSnapshot,printingReceipt:{number:'NT-CONTOH',subcategory:'PERCETAKAN',document}};
    const printing=[{id:'printing-revision',actorName:'Pemilik contoh',createdAt:'2026-12-12T02:00:00Z',before,after:{...before,printingReceipt:{...before.printingReceipt,document:{...document,note:'Catatan baru di lampiran'}}}}];
    function Harness(){const [mode,setMode]=useState(null);return <><h1>Data contoh pengujian pratinjau</h1>
      <button onClick={()=>setMode('regular')}>Buka contoh reguler</button><button onClick={()=>setMode('printing')}>Buka contoh percetakan</button><button onClick={()=>setMode('missing')}>Buka revisi hilang</button>
      {mode&&<ReceiptRevisionPreview key={mode} changes={mode==='printing'?printing:receiptChanges} initialChangeId={mode==='missing'?'missing':mode==='printing'?'printing-revision':'revision-1'} onClose={()=>setMode(null)} store={{name:'TOKO CONTOH',address:'Alamat contoh',phone:'000000'}} fullRevisionHref={id=>'/history/receipt-changes/example?change='+id}/>}</>}
    createRoot(window.document.getElementById('root')).render(<Harness/>);
  `, resolveDir: web, loader: "tsx" },
  bundle: true, write: false, outfile: "receipt-preview.js", platform: "browser", format: "iife", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Data contoh pratinjau nota</title><style>${css.css}\n${bundle.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? ''}</style></head><body><main id="root"></main><script>${bundle.outputFiles.find(file => file.path.endsWith('.js')).text}</script></body></html>`;
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const errors = [];
    const requests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (request.url().includes("/api/")) requests.push({ url: request.url(), method: request.method() }); });
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/images/")) return route.fulfill({ contentType: "image/png", body: await readFile(path.join(web, "public", url.pathname)) });
      return route.fulfill({ contentType: "text/html", body: html });
    });
    await page.goto("http://localhost:4381/");
    assert.deepEqual(errors, [], "The browser harness must load before testing the preview");
    await page.locator("#root button").first().waitFor({ timeout: 5000 }).catch(async error => {
      throw new Error(`${error.message}\n${JSON.stringify({ errors, body: (await page.locator("body").innerText()).slice(0,1000) })}`);
    });
    const trigger = page.getByRole("button", { name: "Buka contoh reguler", exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Pratinjau perubahan nota" });
    await expect(dialog).toBeVisible({ timeout: 5000 });
    const note = dialog.locator('[data-receipt-target="transaction:note"]');
    await expect(note).toHaveText("Ambil pukul 16.00");
    await expect(note).toHaveAttribute("data-revision-mark", "changed");
    await dialog.getByRole("button", { name: "Sebelum", exact: true }).click();
    await expect(note).toHaveText("Ambil di toko");
    await dialog.locator('button[data-preview-change="transaction:note"]').click();
    await expect(note).toBeFocused();
    await expect(note).toHaveAttribute("data-revision-active", "true");
    await dialog.locator('button[data-preview-change="transaction:note"]').click();
    await expect(note).toBeFocused();
    await dialog.getByRole("checkbox", { name: "Tandai perubahan" }).uncheck();
    await expect(note).not.toHaveAttribute("data-revision-mark");
    await dialog.locator('button[data-preview-change="transaction:note"]').click();
    await expect(note).toBeFocused();
    await expect(dialog.getByRole("checkbox", { name: "Tandai perubahan" })).toBeChecked();
    await expect(note).toHaveAttribute("data-revision-mark", "changed");
    await dialog.getByRole("button", { name: "Sesudah", exact: true }).click();
    await dialog.getByLabel("Pilih revisi", { exact: true }).selectOption("revision-2");
    await expect(dialog.locator('[data-receipt-target="item:0:quantity"]')).toContainText("3");
    const scale = dialog.getByLabel("Skala pratinjau", { exact: true });
    const initialScale = Number.parseInt(await scale.textContent(), 10);
    await dialog.getByRole("button", { name: "Perbesar struk", exact: true }).click();
    assert.ok(Number.parseInt(await scale.textContent(), 10) > initialScale);
    await dialog.getByRole("button", { name: "Perkecil struk", exact: true }).click();
    await dialog.getByRole("button", { name: "Sesuaikan lebar", exact: true }).click();
    assert.equal(Number.parseInt(await scale.textContent(), 10), initialScale);
    await expect(dialog.getByRole("link", { name: "Buka rincian perubahan" })).toHaveAttribute("href", "/history/receipt-changes/example?change=revision-2");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "The page must not overflow horizontally");
    const overflow = await dialog.evaluate(element => ({
      width: element.clientWidth, scrollWidth: element.scrollWidth,
      overflowing: [...element.querySelectorAll('*')].filter(child => child.getBoundingClientRect().right > element.getBoundingClientRect().right + 1).slice(0, 10).map(child => ({ tag: child.tagName, className: child.className, width: child.getBoundingClientRect().width, right: child.getBoundingClientRect().right })),
    }));
    await page.keyboard.press("Tab");
    assert.ok(await dialog.evaluate(element => element.contains(document.activeElement)), "Keyboard focus must remain in the modal");
    if (process.env.RECEIPT_PREVIEW_SCREENSHOT_DIR) {
      await mkdir(process.env.RECEIPT_PREVIEW_SCREENSHOT_DIR, { recursive: true });
      await dialog.screenshot({ path: path.join(process.env.RECEIPT_PREVIEW_SCREENSHOT_DIR, `pratinjau-struk-${width}.png`) });
    }
    assert.ok(overflow.scrollWidth <= overflow.width + 1, `The dialog must not overflow horizontally: ${JSON.stringify(overflow)}`);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await page.getByRole("button", { name: "Buka contoh percetakan" }).click();
    const appendix = dialog.locator('[data-receipt-appendix-field="supplemental-note"]');
    await expect(appendix.first()).toBeVisible();
    await expect(appendix.last()).toContainText("Catatan baru di lampiran");
    await dialog.locator('button[data-preview-field="printingNote"]').click();
    await expect(appendix.first()).toBeFocused();
    await expect(appendix.first()).toHaveAttribute("data-revision-mark", "changed");
    assert.equal(await dialog.locator(".printing-receipt-pages input,.printing-receipt-pages textarea").count(), 0);
    await dialog.getByRole("button", { name: "Tutup pratinjau" }).click();
    await page.getByRole("button", { name: "Buka revisi hilang" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Revisi yang diminta tidak ditemukan");
    assert.equal(await dialog.locator('[data-receipt-target="transaction:note"]').count(), 0);
    await dialog.getByLabel("Pilih revisi", { exact: true }).selectOption("revision-1");
    await expect(dialog.locator('[data-receipt-target="transaction:note"]')).toHaveText("Ambil pukul 16.00");
    await page.keyboard.press("Escape");
    assert.deepEqual(requests, [], "Opening and comparing historical receipts must not fetch or mutate transactions");
    assert.deepEqual(errors, [], "The preview must not produce browser errors");
    process.stdout.write(`PASS ${width}px: exact revision, before/after, marks, field focus, zoom, appendix, missing revision, keyboard, return focus, no transaction requests\n`);
    await page.close();
  }
} finally { await browser.close(); }
