import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import path from "node:path";

const repo=process.cwd();
const web=path.join(repo,"apps/web");
const require=createRequire(path.join(web,"package.json"));
const {build}=require(require.resolve("esbuild",{paths:[path.join(repo,"node_modules/.pnpm/node_modules")]}));
const {chromium,expect}=require("@playwright/test");
const config=require("tailwindcss/loadConfig")(path.join(web,"tailwind.config.ts"));
config.content=config.content.map(pattern=>path.resolve(web,pattern).replaceAll("\\","/"));
const css=await require("postcss")([require("tailwindcss")(config)]).process(await readFile(path.join(web,"app/globals.css"),"utf8"),{from:path.join(web,"app/globals.css")});
const bundle=await build({
  stdin:{contents:`
    import React,{useState} from 'react';import{createRoot}from'react-dom/client';
    import{QueryClient,QueryClientProvider}from'@tanstack/react-query';
    import{ReceiptModal}from'./components/ReceiptModal';
    import{PrintingReceiptModal}from'./features/printing-receipts/components/PrintingReceiptModal';
    import{ReceiptChangesPage}from'./features/receipt-changes/components/ReceiptChangesPage';
    import{receiptChanges,receiptSnapshot}from'./features/receipt-changes/__tests__/receipt-change-fixture';
    window.fixture=receiptChanges;
    window.access={role:'OWNER',userId:'owner-1',storeId:'store-1',authorizationFingerprint:'one',isOfflineSession:false,canPerform:()=>false};
    const transaction={...receiptSnapshot,id:'invoice-example',createdAt:receiptSnapshot.invoiceDate};
    const receipt={id:'receipt-example',transactionId:transaction.id,number:'NT-CONTOH',subcategory:'PERCETAKAN',transaction,document:{date:'2026-12-12',customerName:'Contoh',customerPhone:'',note:'',completionDate:'',completionTime:'',receiver:'',setter:'',signatory:'',lines:[]}};
    function Harness(){const[mode,setMode]=useState('regular');window.mode=setMode;return <QueryClientProvider client={client}>
      <h1>Data contoh pengujian</h1>
      {mode==='regular'&&<ReceiptModal open onClose={()=>setMode('closed')} transaction={transaction}/>}
      {mode==='printing'&&<PrintingReceiptModal open onClose={()=>setMode('closed')} receipt={receipt} transaction={transaction} onReceiptUpdated={()=>{}}/>}
      {mode==='page'&&<ReceiptChangesPage transactionId={transaction.id} initialChangeId="revision-1" returnTo="/history?tab=aktivitas&source=receipt_change&section=note"/>}
    </QueryClientProvider>};const client=new QueryClient({defaultOptions:{queries:{retry:false}}});createRoot(document.getElementById('root')).render(<Harness/>);
  `,resolveDir:web,loader:"tsx"},alias:{"@":web},bundle:true,write:false,outfile:"preview-integration.js",platform:"browser",format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"',"process.env":"{}"},
  plugins:[{name:"external-services",setup(builder){
    builder.onResolve({filter:/^\/fonts\//},args=>({path:args.path,external:true}));
    builder.onResolve({filter:/providers\/RoleProvider$/},()=>({path:"role",namespace:"fixtures"}));
    builder.onResolve({filter:/useReceiptTax$/},()=>({path:"tax",namespace:"fixtures"}));
    builder.onResolve({filter:/SuratJalanBundleButton$/},()=>({path:"delivery",namespace:"fixtures"}));
    builder.onResolve({filter:/InvoicePrintModal$/},()=>({path:"print",namespace:"fixtures"}));
    builder.onResolve({filter:/export-pdf$/},()=>({path:"pdf",namespace:"fixtures"}));
    builder.onLoad({filter:/.*/,namespace:"fixtures"},({path:name})=>({loader:"tsx",resolveDir:web,contents:{
      role:`import{useSyncExternalStore}from'react';const listeners=new Set();window.changeAccess=value=>{window.access={...window.access,...value};listeners.forEach(f=>f())};export function useRole(){return useSyncExternalStore(f=>{listeners.add(f);return()=>listeners.delete(f)},()=>window.access,()=>window.access)}`,
      tax:`export const useReceiptTax=(transaction)=>({transaction,ready:true,saving:false,invalid:false,loading:false,ensureSaved:async()=>{window.taxSaved=(window.taxSaved||0)+1},canEdit:false});`,
      delivery:`export const SuratJalanBundleButton=()=> <button>Cetak Surat Jalan</button>;`,
      print:`export const InvoicePrintModal=({open})=>open?<div role="status">Pilihan ukuran cetak terbuka</div>:null;`,
      pdf:`export const downloadPrintingReceiptPdf=async()=>{window.pdfCalled=true};export const printPrintingReceiptPdf=async()=>{window.pdfCalled=true};`,
    }[name]}));
  }}],
});
const html=`<!doctype html><html lang="id"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.css}\n${bundle.outputFiles.find(f=>f.path.endsWith('.css'))?.text??''}</style></head><body><div id="root"></div><script>${bundle.outputFiles.find(f=>f.path.endsWith('.js')).text}</script></body></html>`;
const browser=await chromium.launch({headless:true});
try{
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
  const errors=[];const requests=[];let status=200;let delayed=false;let pending;let fixture;
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.includes('/api/')) requests.push({path:url.pathname,method:route.request().method()});
    if(url.pathname.endsWith('/receipt-changes')){
      if(delayed) await new Promise(resolve=>{pending=resolve});
      return route.fulfill({status,json:status===200?{data:{changes:fixture}}:{message:'Gagal contoh'}}).catch(()=>{});
    }
    if(url.pathname==='/api/settings/store')return route.fulfill({json:{name:'TOKO CONTOH',address:'Alamat contoh',phone:'000'}});
    if(url.pathname.startsWith('/images/'))return route.fulfill({contentType:'image/png',body:await readFile(path.join(web,'public',url.pathname))});
    if(url.pathname.startsWith('/fonts/'))return route.fulfill({contentType:'font/woff2',body:await readFile(path.join(web,'public',url.pathname))});
    return route.fulfill({contentType:'text/html',body:html});
  });
  await page.goto('http://receipt-preview.test/');
  fixture=await page.evaluate(()=>window.fixture);
  const entry=page.getByRole('button',{name:'Perubahan nota',exact:true});
  await expect(entry).toBeVisible().catch(async error=>{throw new Error(`${error.message}\n${JSON.stringify({errors,body:(await page.locator('body').innerText()).slice(0,1400)})}`)});
  assert.equal(requests.filter(r=>r.path.endsWith('/receipt-changes')).length,0,'Audit history must load only when requested');
  delayed=true;
  await entry.click();
  const preview=page.getByRole('dialog',{name:'Pratinjau perubahan nota',exact:true});
  await expect(preview.getByRole('status').filter({hasText:'Memuat riwayat perubahan nota'})).toHaveText('Memuat riwayat perubahan nota…');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect.poll(()=>typeof pending).toBe('function');pending();delayed=false;
  await expect(preview.locator('[data-receipt-target="item:0:quantity"]')).toHaveText('3');
  await page.keyboard.press('Escape');
  await expect(entry).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  assert.equal(await page.evaluate(()=>window.taxSaved||0),0);
  await page.getByRole('button',{name:'Cetak Invoice',exact:true}).click();
  await expect(page.getByRole('status')).toHaveText('Pilihan ukuran cetak terbuka');
  assert.equal(await page.evaluate(()=>window.taxSaved),1,'Normal print must retain tax save flow');
  await page.evaluate(()=>window.mode('printing'));
  await expect(entry).toBeVisible();await entry.click();await expect(preview).toBeVisible();
  await page.keyboard.press('Escape');await expect(entry).toBeFocused();
  await page.getByRole('button',{name:'Cetak',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.pdfCalled),true,'Existing printing PDF action remains connected');
  status=500;await entry.click();await expect(preview.getByRole('alert')).toContainText('belum dapat dimuat');
  status=200;await preview.getByRole('button',{name:'Coba lagi'}).click();
  await expect(preview.locator('[data-receipt-target="item:0:quantity"]')).toHaveText('3');
  await page.evaluate(()=>window.changeAccess({role:'CASHIER'}));
  await expect(preview).toHaveCount(0);await expect(entry).toHaveCount(0);
  const reads=requests.filter(r=>r.path.endsWith('/receipt-changes')).length;
  await page.evaluate(()=>window.mode('regular'));await expect(entry).toHaveCount(0);
  assert.equal(requests.filter(r=>r.path.endsWith('/receipt-changes')).length,reads);
  await page.evaluate(()=>window.changeAccess({role:'OWNER',storeId:'store-2',authorizationFingerprint:'two'}));
  status=403;await entry.click();await expect(preview.getByRole('alert')).toContainText('Akses perubahan nota tidak tersedia');
  assert.equal(await preview.locator('[data-receipt-target]').count(),0,'No old receipt survives denied access');
  await page.keyboard.press('Escape');status=200;
  await page.evaluate(()=>window.mode('page'));
  await expect(page.getByRole('link',{name:'Kembali ke Riwayat'})).toHaveAttribute('href','/history?tab=aktivitas&source=receipt_change&section=note');
  await page.getByRole('button',{name:'Pratinjau struk',exact:true}).click();
  await expect(preview.locator('[data-receipt-target="transaction:note"]')).toHaveText('Ambil pukul 16.00');
  await expect(preview.getByLabel('Pilih revisi',{exact:true})).toHaveValue('revision-1');
  await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Pratinjau struk',exact:true})).toBeFocused();
  assert.deepEqual(requests.filter(r=>r.method!=='GET'),[],'Historical preview must never mutate transactions');
  assert.deepEqual(errors,[]);
  process.stdout.write(`PASS ${width}px: lazy audit, one modal, focus return, roles/store switch, denied/error/retry, page return, original printing actions\n`);
  await page.close();
 }
}finally{await browser.close()}
