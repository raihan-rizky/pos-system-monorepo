import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ReceiptModal } from "@/components/ReceiptModal";
import { PrintingReceiptModal } from "@/features/printing-receipts/components/PrintingReceiptModal";
import type { Transaction } from "@/hooks/useTransactions";
import type { PrintingReceipt } from "@/features/printing-receipts/types";
import { receiptSnapshot } from "./receipt-change-fixture";

const state = vi.hoisted(() => ({role:"OWNER"}));
vi.mock("@/components/providers/RoleProvider", () => ({useRole: () => ({...state,userId:"owner-1",storeId:"store-1",authorizationFingerprint:"access-1",isOfflineSession:false,canPerform:()=>false})}));
vi.mock("@/hooks/useSettings", () => ({useStoreSettings:()=>({data:{name:"Toko contoh",address:"Alamat contoh",phone:"000"}})}));
vi.mock("@pos/ui", () => ({Modal:({open,children}:{open:boolean;children:React.ReactNode})=>open?<div>{children}</div>:null,Button:({children}:{children:React.ReactNode})=><button>{children}</button>}));
vi.mock("@/features/surat-jalan/components/SuratJalanBundleButton", () => ({SuratJalanBundleButton:()=> <button>Cetak Surat Jalan</button>}));
vi.mock("@/components/InvoicePrintModal", () => ({InvoicePrintModal:()=>null}));
vi.mock("@/features/transaction-tax/hooks/useReceiptTax", () => ({useReceiptTax:(transaction:Transaction)=>({transaction,ready:true,saving:false,invalid:false,canEdit:false})}));
const transaction = {...receiptSnapshot,id:"transaction-1",createdAt:receiptSnapshot.invoiceDate} as unknown as Transaction;
const receipt = {id:"receipt-1",number:"NT-CONTOH",subcategory:"PERCETAKAN",transactionId:"transaction-1",createdAt:receiptSnapshot.invoiceDate,document:{customerName:"Pelanggan contoh",customerPhone:"",date:"2026-12-12",note:"",completionDate:"",completionTime:"",receiver:"",setter:"",signatory:"",lines:[]},transaction} as unknown as PrintingReceipt;
function render(printing=false) {
  return renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}>{printing
    ? <PrintingReceiptModal open receipt={receipt} transaction={transaction} onClose={()=>{}} onReceiptUpdated={()=>{}} />
    : <ReceiptModal open transaction={transaction} onClose={()=>{}} />}</QueryClientProvider>);
}
describe("receipt modal history access", () => {
  it.each([false,true])("offers Owner history from the receipt preview (printing %s)", printing => {
    state.role="OWNER";
    const html=render(printing);
    expect(html).toContain("Perubahan nota");
    expect(html).toContain(printing ? "Cetak" : "Cetak Invoice");
  });
  it.each(["ADMIN","CASHIER","SALES"])("hides audit access for %s", role => {
    state.role=role;
    expect(render()).not.toContain("Perubahan nota");
    expect(render(true)).not.toContain("Perubahan nota");
  });
});
