import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { bundleReactHarness, web } from "../../../product-stock-groups/__tests__/browser-harness.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");
const fixtureRole = {
  name: "surat-jalan-fixture-role",
  setup(build) {
    build.onResolve({ filter: /^@\/components\/providers\/RoleProvider$/ }, args => ({ path: args.path, namespace: "fixture-role" }));
    build.onLoad({ filter: /.*/, namespace: "fixture-role" }, () => ({
      contents: `export const useRole = () => ({
        canPerform: (resource, action) => resource === "customer" && action === "read",
      });`,
      loader: "js",
    }));
  },
};
const bundle = await bundleReactHarness(`
  import React,{useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
  import {SuratJalanReceiptEditor} from './features/surat-jalan/components/SuratJalanReceiptEditor';
  import {createSuratJalan,updateSuratJalanDocument} from './features/surat-jalan/api/surat-jalan-api';
  import './components/receipt-print.css';
  import './components/draft-receipt-print.css';
  const transaction={id:'txn-1',invoiceNumber:'INV-CONTOH',customerName:'Pelanggan Contoh',status:'COMPLETED',stockDeductionSource:'TRANSACTION',items:[{id:'line-1',productId:'paper',printingServiceId:null,productName:'Kertas HVS A4',quantity:10,unit:'rim'},{id:'line-2',productId:'pen',printingServiceId:null,productName:'Pulpen',quantity:5,unit:'pak'}]};
  const initial={transaction,suratJalan:[],remainingItems:[],eligibility:{eligible:true},progress:{totalQuantity:15,deliveredQuantity:0,pendingQuantity:0,remainingQuantity:15}};
  function Harness(){const [data,setData]=useState(initial);const [open,setOpen]=useState(true);const [canUpdate,setCanUpdate]=useState(true);const [canReadMain,setCanReadMain]=useState(false);window.setCanUpdate=setCanUpdate;window.setBundle=setData;window.setEditorOpen=setOpen;window.enableMain=setCanReadMain;
    async function save(record,changes){const saved=record?await updateSuratJalanDocument(record.id,{...changes,expectedUpdatedAt:record.updatedAt}):await createSuratJalan({transactionId:'txn-1',...changes});setData(current=>({...current,suratJalan:[saved]}));return saved;}
    async function refreshMain(){const response=await fetch('/bundle'); setData(await response.json());}
    return <><button onClick={()=>setOpen(true)}>Buka surat jalan</button>{open&&<SuratJalanReceiptEditor bundle={data} canCreate={true} canUpdate={canUpdate} canReadMain={canReadMain} canEditMain={canReadMain} onRefreshMain={refreshMain} store={{name:'TOKO TELADAN',address:'Jl. Temu Putih No.30 Cilegon',phone:'0254 393022'}} onSave={save} onClose={()=>setOpen(false)}/>}</>;
  }
  window.prints=[];
  window.print=()=>{
    window.lastPrintCss=document.getElementById('invoice-print-page-size')?.textContent;
    window.prints.push(document.querySelector('#surat-jalan-print, #print-main-receipt').innerText);
  };
  createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><Harness/></QueryClientProvider>);
`, ["features/surat-jalan/components/SuratJalanReceiptEditor.tsx", "features/surat-jalan/components/SuratJalanMainReceipt.tsx", "features/surat-jalan/components/SuratJalanDocument.tsx", "app/(main)/history/components/TransactionCartEditor.tsx", "components/PrintItemTable.tsx", "components/InvoicePrintModal.tsx", "components/RegularReceiptPreview.tsx", "app/(main)/history/components/ReceiptCustomerNameField.tsx", "../../packages/ui/src/Modal.tsx"], [fixtureRole]);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.setDefaultTimeout(7000);
  const errors = [];
  const requests = [];
  let failSave = false;
  let saved;
  let releaseSave;
  let holdSave = false;
  let mainBundle;
  const receiptRequests = [];
  const customerSearches = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("http://localhost:3004/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/fixture") return route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="id"><body><script>window.process={env:{NODE_ENV:"production"}};</script><div id="root"></div></body></html>' });
    if (url.pathname === "/api/customers") {
      const search = url.searchParams.get("search") ?? "";
      customerSearches.push(search);
      const customer = { id: "pelanggan-terdaftar", name: "Toko Maju", company: "Usaha Contoh", type: "UMUM" };
      const data = customer.name.toLowerCase().includes(search.toLowerCase()) ? [customer] : [];
      return route.fulfill({ json: { data, pagination: { total: data.length, totalPages: 1, page: 1, limit: 20 } } });
    }
    if (url.pathname === "/images/logo_teladan.png") return route.fulfill({ contentType: "image/png", body: await readFile(path.join(web,"public/images/logo_teladan.png")) });
    if (url.pathname.startsWith("/fonts/print/")) return route.fulfill({ contentType: "font/woff2", body: await readFile(path.join(web, "public/fonts/print", path.basename(url.pathname))) });
    if (url.pathname === "/api/products") return route.fulfill({ json: {
      data: url.searchParams.get("search") === "Akrilik" ? [
        { id: "paint", sku: "CAT-01", name: "Cat Akrilik", price: 7500, unit: "kaleng", imageUrl: "/images/logo_teladan.png" },
      ] : [],
    } });
    if (url.pathname === "/api/settings/price-rounding") return route.fulfill({ json: {} });
    if (url.pathname === "/api/transactions/txn-1") return route.fulfill({ json: mainBundle.transaction });
    if (url.pathname === "/bundle") return route.fulfill({ json: mainBundle });
    if (url.pathname === "/api/transactions/txn-1/items") {
      const body = route.request().postDataJSON();
      receiptRequests.push(body);
      const shipment = mainBundle.suratJalan[0];
      if (!body.receiptEdit.preview) {
        const [line] = body.items;
        mainBundle.transaction = { ...mainBundle.transaction, customerName: body.receiptEdit.customerName ?? mainBundle.transaction.customerName, receiptVersion: "revised", items: [{ ...line, id: line.sourceItemId }] };
        mainBundle.suratJalan = [{
          ...shipment, updatedAt: "2026-12-02T06:00:00.000Z",
          items: [{ ...shipment.items[0], quantity: line.quantity, productId: line.productId, productName: line.productName, unit: line.unit }],
        }];
      }
      return route.fulfill({ json: { success: true, shipments: [{ id: shipment.id, number: shipment.number, status: shipment.status, cancelled: false }] } });
    }
    if (route.request().method() === "POST" || route.request().method() === "PATCH") {
      const body = route.request().postDataJSON(); requests.push({ method: route.request().method(), body });
      await new Promise(resolve => setTimeout(resolve, 70));
      if (holdSave) await new Promise(resolve => { releaseSave = resolve; });
      if (failSave) return route.fulfill({ status:409,json:{message:"Surat jalan sudah diubah pengguna lain. Muat data terbaru."} });
      saved={id:'sj-1',transactionId:'txn-1',updatedAt:'2026-11-05T04:00:00.000Z',number:'SJ-CONTOH-001',status:'CONFIRMED',recipientName:body.recipientName,createdAt:'2026-11-05T03:00:00.000Z',confirmedAt:'2026-11-05T04:00:00.000Z',sequence:1,items:Object.entries(body.quantities).filter(([,qty])=>qty>0).map(([id,qty])=>({id:'sj-'+id,transactionItemId:id,productId:id==='line-1'?'paper':'pen',productName:body.documentNames[id].trim(),quantity:qty,unit:id==='line-1'?'rim':'pak',keterangan:body.keterangan[id].trim()}))};
      return route.fulfill({json:saved});
    }
    return route.fulfill({status:404});
  });
  await page.goto("http://localhost:3004/fixture");
  await page.addStyleTag({content:bundle.css});
  await page.addScriptTag({content:bundle.script});
  const recipient=page.getByLabel("Penerima",{exact:true});
  try {
    await recipient.waitFor();
  } catch (error) {
    throw new Error(`Editor Surat Jalan gagal dimuat. Browser: ${errors.join("; ") || "tanpa error JavaScript"}`, { cause: error });
  }
  assert.equal(await recipient.inputValue(),"Pelanggan Contoh");
  assert.equal(await page.getByRole("button",{name:"Buat Surat Jalan",exact:true}).count(),0);
  assert.equal(await page.getByText("TOTAL INVOICE",{exact:true}).count(),0);
  assert.equal(requests.length,0);
  const receipt = page.locator("#surat-jalan-print");
  await page.getByRole("button", { name: "Simpan & Cetak", exact: true }).click();
  const initialPrintSettings = page.getByRole("dialog", { name: "Pengaturan Cetak Surat Jalan" });
  await initialPrintSettings.getByRole("button", { name: /Half A4/ }).waitFor();
  assert.equal(requests.length, 0, "opening paper settings does not save the shipment");
  await page.keyboard.press("Escape");
  await initialPrintSettings.waitFor({ state: "hidden" });
  assert.equal(await page.getByRole("dialog", { name: "Surat Jalan", exact: true }).count(), 1);
  const confirmDeliveryPrint = initialPrintSettings.getByRole("button", { name: "Cetak", exact: true });
  const beginDeliveryPrint = async (button = "Cetak") => {
    await page.getByRole("button", { name: button, exact: true }).click();
    await confirmDeliveryPrint.click();
  };
  const itemRows = receipt.locator("tbody > tr");
  const addBlankRow = receipt.getByRole("button", { name: "Tambah baris kosong" });
  await addBlankRow.click();
  await addBlankRow.press("Enter");
  assert.equal(await itemRows.count(), 4);
  assert.deepEqual(await itemRows.last().locator("td").allTextContents(), ["", "", "", ""]);
  const lastRowBox = await itemRows.last().boundingBox();
  const addRowBox = await addBlankRow.boundingBox();
  assert.equal(Math.round(addRowBox.width), 44, "the row action has a comfortable touch target");
  assert.ok(Math.abs(addRowBox.x + addRowBox.width / 2 - (lastRowBox.x + lastRowBox.width / 2)) < 2);
  assert.ok(Math.abs(addRowBox.y + addRowBox.height / 2 - (lastRowBox.y + lastRowBox.height)) < 2);
  assert.deepEqual(await receipt.getByRole("columnheader").allTextContents(), ["NO.", "BANYAKNYA", "NAMA BARANG", "KETERANGAN"]);
  assert.equal(await receipt.getByText("Pengirim", { exact: true }).count(), 1);
  assert.match(await receipt.innerText(), /Kendaraan.*No\. Polisi/s);
  assert.match(await receipt.evaluate(element => getComputedStyle(element).fontFamily), /Source Sans 3/);
  assert.match(await receipt.getByRole("heading", { name: "SURAT JALAN", exact: true }).evaluate(element => getComputedStyle(element).fontFamily), /Barlow Condensed/);
  const loadedFonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter(font => font.status === "loaded").map(font => font.family).sort();
  });
  assert.deepEqual(loadedFonts, ["Barlow Condensed", "Source Sans 3"]);
  const ink = await receipt.evaluate(element => ({
    store: getComputedStyle(element.querySelector("h3")).color,
    title: getComputedStyle(element.querySelector("h2")).color,
    border: getComputedStyle(element.querySelector("td")).borderTopColor,
    table: getComputedStyle(element.querySelector("th")).color,
  }));
  assert.ok(Object.values(ink).every(color => color === "rgb(46, 49, 146)"));
  await recipient.fill("Gudang Contoh");
  await page.getByLabel("Nama barang 1",{exact:true}).fill("Kertas untuk rapat");
  await page.getByLabel("Jumlah barang 1",{exact:true}).fill("7");
  await page.getByLabel("Keterangan barang 1",{exact:true}).fill("Lantai 2");
  await page.getByLabel("Jumlah barang 2",{exact:true}).fill("0");
  await page.getByRole("button",{name:"Simpan & Cetak",exact:true}).click();
  await confirmDeliveryPrint.evaluate(button=>{button.click();button.click();});
  await page.waitForFunction(()=>window.prints.length===1);
  assert.equal(requests.length,1);
  assert.equal(requests[0].method,"POST");
  assert.deepEqual(requests[0].body.quantities,{"line-1":7,"line-2":0});
  assert.equal(requests[0].body.documentNames["line-1"],"Kertas untuk rapat");
  assert.equal(requests[0].body.recipientName,"Gudang Contoh");
  assert.match((await page.evaluate(()=>window.prints))[0],/SJ-CONTOH-001/);
  assert.match(await page.evaluate(() => window.lastPrintCss), /@page surat-jalan \{ size: 215mm 165mm;/);
  assert.equal(await itemRows.count(), 3, "canonical rows and the handwriting space stay together for printing");
  await beginDeliveryPrint();
  await initialPrintSettings.waitFor({ state: "hidden" });
  assert.equal(requests.length,1);
  assert.equal(await page.evaluate(()=>window.prints.length),2);

  failSave=true;
  await page.getByLabel("Jumlah barang 1",{exact:true}).fill("6");
  await beginDeliveryPrint("Simpan & Cetak");
  await page.getByRole("alert").filter({hasText:"sudah diubah"}).waitFor();
  assert.equal(await page.getByLabel("Jumlah barang 1",{exact:true}).inputValue(),"6");
  assert.equal(await page.evaluate(()=>window.prints.length),2);
  await page.getByRole("button",{name:"Tutup",exact:true}).click();
  await page.getByRole("button",{name:"Lanjut edit",exact:true}).click();
  assert.equal(await page.getByLabel("Jumlah barang 1",{exact:true}).inputValue(),"6");
  await page.getByLabel("Jumlah barang 1",{exact:true}).focus();
  await page.getByLabel("Jumlah barang 1",{exact:true}).fill("5");
  await page.keyboard.press("Escape");
  assert.equal(await page.getByLabel("Jumlah barang 1",{exact:true}).inputValue(),"6");
  assert.equal(await page.getByRole("dialog").count(),1);
  await page.getByRole("button",{name:"Tutup",exact:true}).click();
  await page.getByRole("button",{name:"Buang perubahan",exact:true}).click();
  await page.getByRole("button",{name:"Buka surat jalan",exact:true}).click();
  assert.equal(await page.getByLabel("Jumlah barang 1",{exact:true}).inputValue(),"7");
  await page.evaluate(()=>window.setCanUpdate(false));
  await page.waitForFunction(()=>document.querySelector('[aria-label="Jumlah barang 1"]').readOnly);
  assert.equal(await itemRows.count(), 1, "reopening resets the print layout");
  await addBlankRow.click();
  await beginDeliveryPrint();
  await initialPrintSettings.waitFor({ state: "hidden" });
  assert.equal(requests.length,2);

  await page.setViewportSize({width:390,height:844});
  const fits=await page.evaluate(()=>({page:document.documentElement.scrollWidth<=innerWidth,dialog:[...document.querySelectorAll('[role="dialog"]')].every(el=>el.scrollWidth<=el.clientWidth)}));
  assert.deepEqual(fits,{page:true,dialog:true});
  await page.emulateMedia({media:"print"});
  assert.equal(await addBlankRow.isVisible(), false);
  assert.equal(await page.getByRole("dialog", { includeHidden: true }).evaluate(dialog => getComputedStyle(dialog).animationName), "none", "opening the dialog must not fade the printed page");
  assert.equal(await itemRows.last().isVisible(), true);
  assert.deepEqual(await itemRows.last().locator("td").allTextContents(), ["", "", "", ""]);
  assert.equal(await receipt.getByRole("columnheader").first().evaluate(element => getComputedStyle(element).color), ink.title);
  const printState=await page.evaluate(()=>({editableVisible:[...document.querySelectorAll('#surat-jalan-print input,#surat-jalan-print textarea')].some(el=>getComputedStyle(el).display!=="none"),content:document.getElementById('surat-jalan-print').innerText,overflow:getComputedStyle(document.getElementById('surat-jalan-print')).overflow,appHidden:getComputedStyle(document.getElementById('root')).display==="none"}));
  assert.equal(printState.editableVisible,false);
  assert.match(printState.content,/Kertas untuk rapat/);
  assert.match(printState.content,/Lantai 2/);
  assert.equal(printState.overflow,"visible");
  assert.equal(printState.appHidden,true,"application layout must not occupy blank printed pages");
  await page.emulateMedia({media:"screen"});
  await page.setViewportSize({width:1280,height:1000});
  await page.evaluate(()=>window.setCanUpdate(true));
  const output = process.env.POS_PRINT_ARTIFACTS_DIR;
  if (output) {
    await mkdir(output, { recursive: true });
    await receipt.screenshot({ path: path.join(output, "surat-jalan-preview.png") });
  }
  await page.getByRole("button",{name:"Pengiriman baru",exact:true}).click();
  assert.equal(await page.getByLabel("Jumlah barang 1",{exact:true}).inputValue(),"3");
  assert.equal(await page.getByLabel("Jumlah barang 2",{exact:true}).inputValue(),"5");
  await page.getByLabel("Jumlah barang 1",{exact:true}).fill("");
  const beforeInvalid=requests.length;
  await page.getByRole("button",{name:"Simpan & Cetak",exact:true}).click();
  await page.getByRole("alert").filter({hasText:"Periksa jumlah"}).waitFor();
  assert.equal(requests.length,beforeInvalid);
  await page.getByLabel("Jumlah barang 1",{exact:true}).fill("2");
  await page.getByLabel("Pilih surat jalan",{exact:true}).selectOption("sj-1");
  await page.getByRole("button",{name:"Lanjut edit",exact:true}).click();
  assert.equal(await page.getByLabel("Jumlah barang 1",{exact:true}).inputValue(),"2");
  await page.getByLabel("Pilih surat jalan",{exact:true}).selectOption("sj-1");
  await page.getByRole("button",{name:"Buang perubahan",exact:true}).click();
  assert.equal(await page.getByLabel("Jumlah barang 1",{exact:true}).inputValue(),"7");

  // A background refresh cannot erase edits or replace the version being edited.
  await page.getByLabel("Keterangan barang 1",{exact:true}).fill("Catatan lokal");
  await page.evaluate(()=>window.setBundle(current=>({...current,suratJalan:current.suratJalan.map(record=>({...record,recipientName:"Pembaruan dari server",updatedAt:"2026-11-05T05:00:00.000Z"}))})));
  assert.equal(await page.getByLabel("Keterangan barang 1",{exact:true}).inputValue(),"Catatan lokal");
  assert.equal(await page.getByLabel("Penerima",{exact:true}).inputValue(),"Gudang Contoh");

  // Saves disable close/switch; an externally unmounted editor never prints late.
  failSave=false;holdSave=true;
  const printsBeforeLate=await page.evaluate(()=>window.prints.length);
  await beginDeliveryPrint("Simpan & Cetak");
  await page.waitForFunction(()=>document.querySelector('[aria-label="Pilih surat jalan"]').disabled);
  await initialPrintSettings.getByRole("button",{name:"Tutup modal",exact:true}).click();
  assert.equal(await page.getByRole("dialog").count(),2);
  await page.evaluate(()=>window.setEditorOpen(false));
  while(!releaseSave) await new Promise(resolve=>setTimeout(resolve,20));
  releaseSave();
  await page.waitForResponse(response=>response.request().method()==="PATCH"&&response.status()===200);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(()=>window.prints.length),printsBeforeLate);

  // Latest active selection, pending reservations, closed rows, and long print output.
  const longItems=Array.from({length:42},(_,index)=>({...saved.items[0],id:`sj-long-${index}`,transactionItemId:`long-${index}`,productName:`Barang contoh panjang ${index+1} dengan nama yang membungkus ke baris berikutnya`,quantity:1,keterangan:`Keterangan contoh ${index+1} untuk memeriksa hasil cetak.`}));
  await page.evaluate(({saved,longItems})=>window.setBundle(current=>({...current,
    transaction:{...current.transaction,items:longItems.map(item=>({...item,id:item.transactionItemId,printingServiceId:null,quantity:10}))},
    suratJalan:[{...saved,id:"closed",sequence:99,status:"CANCELLED"},{...saved,id:"pending",number:"SJ-PENDING",sequence:2,status:"PENDING",items:longItems},{...saved,id:"older",sequence:1,items:longItems.map(item=>({...item,quantity:2}))}]
  })),{saved,longItems});
  await page.getByRole("button",{name:"Buka surat jalan",exact:true}).click();
  assert.equal(await page.getByLabel("Pilih surat jalan",{exact:true}).inputValue(),"pending");
  await page.getByLabel("Pilih surat jalan",{exact:true}).selectOption("closed");
  assert.equal(await page.getByLabel("Jumlah barang 1",{exact:true}).getAttribute("readonly"),"");
  await page.getByLabel("Pilih surat jalan",{exact:true}).selectOption("pending");
  assert.equal(await itemRows.count(), 42, "switching documents resets the print layout");
  await addBlankRow.click();
  await page.getByRole("button", { name: "Cetak", exact: true }).click();
  await initialPrintSettings.getByRole("button", { name: /^A4 / }).click();
  await initialPrintSettings.getByRole("button", { name: "Landscape", exact: true }).click();
  await initialPrintSettings.getByText("297mm × 210mm", { exact: true }).waitFor();
  await initialPrintSettings.getByRole("button", { name: "Portrait", exact: true }).click();
  await confirmDeliveryPrint.click();
  await initialPrintSettings.waitFor({ state: "hidden" });
  const a4PrintCss = await page.evaluate(() => window.lastPrintCss);
  assert.match(a4PrintCss, /@page surat-jalan \{ size: 210mm 297mm;/);
  const pageSizeStyle = await page.addStyleTag({ content: a4PrintCss });
  await page.emulateMedia({media:"print"});
  assert.equal(await itemRows.count(), 43);
  const pdf = await page.pdf({ path: output && path.join(output, "surat-jalan-long.pdf"), preferCSSPageSize: true, printBackground: true });
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  const mediaBoxes = [...pdf.toString("latin1").matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)];
  assert.ok(mediaBoxes.length > 1, "the selected size still allows multiple pages");
  for (const [, width, height] of mediaBoxes) {
    assert.ok(Math.abs(Number(width) - 595.28) < 2 && Math.abs(Number(height) - 841.89) < 2,
      `expected A4 portrait, got ${width} × ${height} pt`);
  }
  await pageSizeStyle.evaluate(style => style.remove());
  assert.match(await page.locator("#surat-jalan-print").innerText(),/Barang contoh panjang 42/);
  await page.emulateMedia({media:"screen"});
  await page.getByRole("button",{name:"Tutup",exact:true}).click();
  await page.evaluate(saved=>window.setBundle(current=>({...current,transaction:{...current.transaction,items:[{...saved.items[0],id:saved.items[0].transactionItemId,quantity:10,printingServiceId:null}]},suratJalan:[saved]})),saved);
  await page.getByRole("button",{name:"Buka surat jalan",exact:true}).click();
  holdSave=false;
  await page.getByLabel("Nama barang 1",{exact:true}).fill("Nama dari editor");
  const beforeRefreshSave=await page.evaluate(()=>window.prints.length);
  await beginDeliveryPrint("Simpan & Cetak");
  await page.waitForFunction(count=>window.prints.length===count+1,beforeRefreshSave);
  await page.evaluate(()=>window.setBundle(current=>({...current,suratJalan:current.suratJalan.map(record=>({...record,updatedAt:"2026-11-05T06:00:00.000Z",items:record.items.map(item=>({...item,productName:"Nama dari pengguna lain",quantity:5}))}))})));
  await page.waitForFunction(()=>document.querySelector('[aria-label="Jumlah barang 1"]').value==="5");
  assert.equal(await page.getByLabel("Nama barang 1",{exact:true}).inputValue(),"Nama dari pengguna lain");
  const beforeRefreshedPrint=requests.length;
  await beginDeliveryPrint();
  await initialPrintSettings.waitFor({ state: "hidden" });
  assert.equal(requests.length,beforeRefreshedPrint);
  await page.emulateMedia({media:"print"});
  assert.match(await page.locator("#surat-jalan-print").innerText(),/Nama dari pengguna lain/);
  await page.emulateMedia({media:"screen"});
  await page.getByRole("button",{name:"Tutup",exact:true}).click();
  const receiptItem = { id: "line-1", productId: "paper", productName: "Kertas HVS A4", quantity: 4, unit: "rim", unitPrice: 7500, subtotal: 30000, printingServiceId: null, product: { unit: "rim" } };
  mainBundle = {
    transaction: { id: "txn-1", receiptVersion: "v1", invoiceNumber: "INV-CONTOH", customerId: "pelanggan-awal", customerName: "Pelanggan Contoh", subtotal: 30000, total: 30000, amountPaid: 30000, change: 0, paymentMethod: "CASH", status: "COMPLETED", invoiceDate: "2026-12-03T02:00:00.000Z", stockDeductionSource: "TRANSACTION", items: [receiptItem] },
    eligibility: { eligible: false }, remainingItems: [], progress: {},
    suratJalan: [{ ...saved, id: "approved", status: "CONFIRMED", number: "SJ-CONTOH-002", items: [{ ...receiptItem, transactionItemId: receiptItem.id, id: "sj-line" }] }],
  };
  await page.evaluate(bundle => { window.setBundle(bundle); window.enableMain(true); }, mainBundle);
  await page.getByRole("button",{name:"Buka surat jalan",exact:true}).click();
  const documents = page.getByLabel("Pilih dokumen", {exact:true});
  await documents.selectOption("main");
  const mainPreview = page.locator("#print-main-receipt");
  await mainPreview.getByText("FAKTUR PENJUALAN", { exact: true }).waitFor();
  assert.match(await mainPreview.innerText(), /Pelanggan Contoh/);
  assert.match(await mainPreview.innerText(), /30\.000/);
  assert.equal(await receipt.count(), 0);
  await page.getByRole("button", { name: "Cetak Invoice", exact: true }).click();
  const invoiceSettings = page.getByRole("dialog", { name: "Pengaturan Cetak Invoice" });
  await invoiceSettings.getByRole("button", { name: "Cetak", exact: true }).click();
  await invoiceSettings.waitFor({ state: "hidden" });
  assert.match((await page.evaluate(() => window.prints)).at(-1), /FAKTUR PENJUALAN/);
  const mainPrintStyle = await page.addStyleTag({ content: await page.evaluate(() => window.lastPrintCss) });
  await page.evaluate(() => {
    const otherReceipt = document.createElement("div");
    otherReceipt.id = "print-receipt";
    otherReceipt.textContent = "Nota lain yang masih terbuka";
    document.body.appendChild(otherReceipt);
  });
  await page.emulateMedia({ media: "print" });
  assert.equal(await mainPreview.isVisible(), true);
  assert.equal(await page.locator("#print-receipt").isVisible(), false);
  const invoicePdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  assert.equal([...invoicePdf.toString("latin1").matchAll(/\/Type\s*\/Page\b/g)].length, 1);
  await page.emulateMedia({ media: "screen" });
  await page.locator("#print-receipt").evaluate(element => element.remove());
  await mainPrintStyle.evaluate(style => style.remove());
  const editMain = page.getByRole("button", {name:"Edit Struk Utama",exact:true});
  await editMain.waitFor();
  if (output) {
    const dialog = page.getByRole("dialog");
    await dialog.evaluate(element => Promise.allSettled(element.getAnimations().map(animation => animation.finished)));
    const bounds = await dialog.boundingBox();
    await page.screenshot({
      path: path.join(output, "pratinjau-nota-struk-utama.png"),
      clip: { ...bounds, height: Math.min(bounds.height, 412) },
    });
  }
  await editMain.click();
  const receiptPicker = page.getByRole("button", { name: "Nama pelanggan di nota", exact: true });
  await receiptPicker.click();
  await page.getByRole("button", { name: /^Pelanggan Umum/ }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Tambah pelanggan baru", exact: true }).count(), 0);
  await page.getByLabel("Cari pelanggan terdaftar", { exact: true }).fill("maju");
  await page.waitForFunction(() => performance.getEntriesByType("resource").some(entry => entry.name.includes("search=maju")));
  await page.getByRole("button", { name: /^Toko Maju/ }).click();
  await receiptPicker.getByText("Toko Maju", { exact: true }).waitFor();
  assert.ok(customerSearches.includes("maju"));
  await receiptPicker.click();
  await page.getByRole("button", { name: "Ketik nama di nota", exact: true }).click();
  await page.getByLabel("Ketik nama di nota", { exact: true }).fill("Gudang Nota Contoh");
  await page.getByRole("button", { name: "Gunakan nama ini", exact: true }).click();
  await receiptPicker.getByText("Gudang Nota Contoh", { exact: true }).waitFor();
  await page.getByRole("button", {name:"Kurangi Kertas HVS A4",exact:true}).click();
  await documents.selectOption("approved");
  await page.getByRole("button", {name:"Lanjut edit",exact:true}).click();
  await page.getByRole("button", {name:"Simpan perubahan",exact:true}).click();
  await page.getByText("SJ-CONTOH-002 · Disetujui", {exact:true}).waitFor();
  assert.equal(receiptRequests.length, 1);
  await page.getByRole("button", {name:"Simpan dan perbarui Surat Jalan",exact:true}).click();
  await page.getByRole("button", {name:"Edit Struk Utama",exact:true}).waitFor();
  assert.deepEqual(receiptRequests.map(body => [body.receiptEdit.preview, body.items[0].quantity]), [[true, 3], [false, 3]]);
  assert.equal(receiptRequests[1].receiptEdit.customerName, "Gudang Nota Contoh");
  assert.equal(Object.hasOwn(receiptRequests[1].receiptEdit, "customerId"), false);
  assert.equal(mainBundle.transaction.customerId, "pelanggan-awal");
  await mainPreview.getByText("Gudang Nota Contoh", { exact: true }).waitFor();
  await documents.selectOption("approved");
  assert.equal(await page.getByLabel("Jumlah barang 1",{exact:true}).inputValue(),"3");
  await beginDeliveryPrint();
  await initialPrintSettings.waitFor({ state: "hidden" });
  assert.match((await page.evaluate(() => window.prints)).at(-1), /SJ-CONTOH-002/);
  await documents.selectOption("main");
  await editMain.click();
  await page.getByRole("button", {name:"Ganti Kertas HVS A4",exact:true}).click();
  await page.getByPlaceholder("Cari barang pengganti...").fill("Akrilik");
  await page.getByRole("button", {name:/Cat Akrilik/}).click();
  await page.getByRole("button", {name:"Simpan perubahan",exact:true}).click();
  await page.getByRole("button", {name:"Simpan dan perbarui Surat Jalan",exact:true}).click();
  await editMain.waitFor();
  const replacement = receiptRequests.at(-1).items[0];
  assert.match(await page.locator("#print-main-receipt").innerText(), /Cat Akrilik/);
  assert.equal(replacement.sourceItemId, "line-1");
  assert.equal(replacement.productId, "paint");
  await documents.selectOption("approved");
  assert.equal(await page.getByLabel("Nama barang 1",{exact:true}).inputValue(),"Cat Akrilik");
  assert.deepEqual(errors,[]);
  process.stdout.write("PASS: Surat Jalan inline editing, print, mobile, conflicts, and approved shipment refresh after the main receipt changes\n");
} finally { await browser.close(); }
