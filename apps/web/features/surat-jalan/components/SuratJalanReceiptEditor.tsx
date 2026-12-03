"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Modal } from "@pos/ui";
import { Printer, Plus } from "lucide-react";
import type { SuratJalanBundle } from "../api/surat-jalan-api";
import type { SuratJalanRecord } from "../types/surat-jalan";
import { getDocumentQuantityLimits, type SuratJalanDocumentChanges } from "../helpers/surat-jalan-document";
import { SuratJalanDocument, type SuratJalanDocumentRow, type SuratJalanStoreIdentity } from "./SuratJalanDocument";
import { SuratJalanMainReceipt } from "./SuratJalanMainReceipt";
import { InvoicePrintModal } from "@/components/InvoicePrintModal";

interface EditorValues { recipientName: string; rows: SuratJalanDocumentRow[] }
type DocumentAction = { record: SuratJalanRecord | null } | "close" | "main";

function valuesForDocument(bundle: SuratJalanBundle, record: SuratJalanRecord | null, records: SuratJalanRecord[]): EditorValues {
  const limits = getDocumentQuantityLimits(bundle.transaction.items, records);
  return {
    recipientName: record?.recipientName ?? bundle.transaction.customerName ?? "Pelanggan Umum",
    rows: record ? record.items.map(item => {
      const line = bundle.transaction.items.find(line => line.id === item.transactionItemId);
      return {
        id: item.transactionItemId ?? item.id,
        originalName: line?.documentName || line?.productName || item.productName,
        productName: item.productName, quantity: String(item.quantity), unit: item.unit, keterangan: item.keterangan ?? "",
      };
    }) : bundle.transaction.items.filter(item => item.productId && (limits[item.id] ?? 0) > 0).map(item => ({
      id: item.id, originalName: item.documentName || item.productName, productName: item.documentName || item.productName,
      quantity: String(limits[item.id]), unit: item.unit, keterangan: "",
    })),
  };
}

function initialDocument(bundle: SuratJalanBundle, id?: string) {
  return bundle.suratJalan.find(record => record.id === id) ?? [...bundle.suratJalan]
    .filter(record => ["PENDING", "CONFIRMED"].includes(record.status))
    .sort((a, b) => b.sequence - a.sequence || b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export function SuratJalanReceiptEditor({ bundle, initialRecordId, store, canCreate, canUpdate, canReadMain, canEditMain, onRefreshMain, onSave, onApprove, onClose }: {
  bundle: SuratJalanBundle;
  initialRecordId?: string;
  store: SuratJalanStoreIdentity;
  canCreate: boolean;
  canUpdate: boolean;
  canReadMain?: boolean;
  canEditMain?: boolean;
  onRefreshMain?: () => Promise<void>;
  onSave: (record: SuratJalanRecord | null, changes: SuratJalanDocumentChanges) => Promise<SuratJalanRecord>;
  onApprove?: (record: SuratJalanRecord) => Promise<SuratJalanRecord>;
  onClose: () => void;
}) {
  const [record, setRecord] = useState<SuratJalanRecord | null>(() => initialDocument(bundle, initialRecordId));
  const [savedRecords, setSavedRecords] = useState<Record<string, SuratJalanRecord>>({});
  const records = useMemo(() => {
    const byId = new Map(bundle.suratJalan.map(item => [item.id, item]));
    for (const local of Object.values(savedRecords)) {
      const server = byId.get(local.id);
      if (!server || Date.parse(local.updatedAt ?? local.createdAt) > Date.parse(server.updatedAt ?? server.createdAt)) byId.set(local.id, local);
    }
    return [...byId.values()];
  }, [bundle.suratJalan, savedRecords]);
  const [values, setValues] = useState(() => valuesForDocument(bundle, record, records));
  const [baseline, setBaseline] = useState(values);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [date] = useState(() => new Date().toISOString());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showMain, setShowMain] = useState(false);
  const [showPrintSettings, setShowPrintSettings] = useState(false);
  const [mainDirty, setMainDirty] = useState(false);
  const [mainSaving, setMainSaving] = useState(false);
  const [mainStale, setMainStale] = useState(false);
  const mainBusy = useRef(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const [pendingAction, setPendingAction] = useState<DocumentAction | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(values) !== JSON.stringify(baseline);
  const hasUnsavedChanges = showMain ? mainDirty : dirty;
  const working = saving || mainSaving;
  const parentClosed = ["VOIDED", "REFUNDED"].includes(bundle.transaction.status);
  const currentStatus = records.find(item => item.id === record?.id)?.status ?? record?.status;
  const editable = !saving && !parentClosed && (record ? canUpdate && ["PENDING", "CONFIRMED"].includes(currentStatus ?? "") : canCreate && bundle.eligibility.eligible);
  const limits = getDocumentQuantityLimits(bundle.transaction.items, records, record?.id);
  const draftLimits = getDocumentQuantityLimits(bundle.transaction.items, records);
  const canStartNew = canCreate && !parentClosed && Object.values(draftLimits).some(quantity => quantity > 0) && (bundle.eligibility.eligible || record !== null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    const latest = record && records.find(item => item.id === record.id);
    if (!dirty && !busy.current && latest && latest !== record) {
      const nextValues = valuesForDocument(bundle, latest, records);
      setRecord(latest); setValues(nextValues); setBaseline(nextValues); setError("");
    }
  }, [bundle, records, record, dirty]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => { if (hasUnsavedChanges || busy.current || mainBusy.current) event.preventDefault(); };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [hasUnsavedChanges]);

  const choose = (next: SuratJalanRecord | null) => {
    const nextValues = valuesForDocument(bundle, next, records);
    setRecord(next); setValues(nextValues); setBaseline(nextValues); setError("");
    setPreviewVersion(version => version + 1);
  };
  const applyAction = (action: DocumentAction) => {
    if (action === "close") {
      onClose();
      return;
    }
    if (action === "main") {
      choose(record);
      setShowMain(true);
      return;
    }
    setShowMain(false);
    setMainDirty(false);
    choose(action.record);
  };
  const requestAction = (action: DocumentAction) => {
    if (busy.current || mainBusy.current || showPrintSettings) return;
    if (hasUnsavedChanges) setPendingAction(action);
    else applyAction(action);
  };
  const applyCanonical = (saved: SuratJalanRecord) => {
    const nextValues = valuesForDocument(bundle, saved, records);
    setSavedRecords(current => ({ ...current, [saved.id]: saved }));
    setRecord(saved); setValues(nextValues); setBaseline(nextValues); setError("");
  };
  const readChanges = () => {
    const recipientName = values.recipientName.trim();
    const quantities = Object.fromEntries(values.rows.map(row => [row.id, row.quantity.trim() === "" ? NaN : Number(row.quantity.replace(",", "."))]));
    if (!recipientName) { setError("Isi nama penerima terlebih dahulu."); return; }
    if (values.rows.some(row => !Number.isFinite(quantities[row.id]) || quantities[row.id] < 0 || quantities[row.id] > (limits[row.id] ?? 0) + 1e-8)) {
      setError("Periksa jumlah barang. Isi angka nol atau lebih, sesuai batas pengiriman."); return;
    }
    if (!Object.values(quantities).some(quantity => quantity > 0)) { setError("Pilih sedikitnya satu barang untuk dikirim."); return; }
    if (values.rows.some(row => quantities[row.id] > 0 && !row.productName.trim())) { setError("Nama barang yang dikirim wajib diisi."); return; }
    return { recipientName, quantities,
      documentNames: Object.fromEntries(values.rows.map(row => [row.id, row.productName.trim()])),
      keterangan: Object.fromEntries(values.rows.map(row => [row.id, row.keterangan.trim()])),
    };
  };
  const openPrintSettings = () => {
    if ((record && !dirty) || (editable && readChanges())) {
      setError("");
      setShowPrintSettings(true);
    }
  };
  const saveAndPrint = async () => {
    if (busy.current || pendingAction) return false;
    if (record && !dirty) return true;
    if (!editable) return false;
    const changes = readChanges();
    if (!changes) return false;
    busy.current = true; setSaving(true); setError("");
    try {
      const saved = await onSave(record, changes);
      if (!mounted.current) return false;
      flushSync(() => { applyCanonical(saved); setSaving(false); });
      return true;
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : "Surat jalan belum berhasil disimpan. Silakan coba lagi.");
      return false;
    } finally { busy.current = false; if (mounted.current) setSaving(false); }
  };
  const approve = async () => {
    if (!record || !onApprove || busy.current || dirty) return;
    busy.current = true; setSaving(true); setError("");
    try { const saved = await onApprove(record); if (mounted.current) applyCanonical(saved); }
    catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : "Approval belum berhasil. Silakan coba lagi."); }
    finally { busy.current = false; if (mounted.current) setSaving(false); }
  };

  return (
    <Modal open onClose={() => requestAction("close")} title={showMain ? "Dokumen Transaksi" : "Surat Jalan"} size="5xl" className="sj-editor-modal">
      <div className="sj-editor" ref={content} aria-busy={working} inert={showPrintSettings} onKeyDown={event => {
        if (event.key !== "Tab") return;
        const dialog = content.current?.closest('[role="dialog"]');
        const controls = Array.from(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),input,textarea,[tabindex="0"]') ?? []).filter(element => element.offsetParent !== null);
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}>
        <div className="sj-editor-toolbar surat-jalan-print-hide">
          <div className="sj-document-choice"><label htmlFor="sj-document-choice">Dokumen</label><select id="sj-document-choice" aria-label={canReadMain ? "Pilih dokumen" : "Pilih surat jalan"} value={showMain ? "main" : record?.id ?? "draft"} disabled={working || mainStale || showPrintSettings || !!pendingAction} onChange={event => {
            const target = event.target.value;
            requestAction(target === "main" ? "main" : { record: records.find(item => item.id === target) ?? null });
          }}>
            {canReadMain && <option value="main">Struk Utama</option>}
            {(!record || showMain && canStartNew) && <option value="draft">Pengiriman baru</option>}
            {[...records].sort((a, b) => b.sequence - a.sequence).map(item => <option key={item.id} value={item.id}>{item.number}{item.status === "PENDING" ? " · Menunggu approval" : item.status === "CANCELLED" ? " · Dibatalkan" : item.status === "REJECTED" ? " · Ditolak" : ""}</option>)}
          </select></div>
          {!showMain && record && canStartNew && <button className="sj-secondary-button" type="button" disabled={working || !!pendingAction} onClick={() => requestAction({ record: null })}><Plus size={15} />Pengiriman baru</button>}
        </div>
        {showMain && canReadMain && onRefreshMain ? <SuratJalanMainReceipt
          transaction={bundle.transaction} canEdit={Boolean(canEditMain)} disabled={Boolean(pendingAction) || showPrintSettings}
          onDirtyChange={setMainDirty} onBusyChange={next => { mainBusy.current = next; setMainSaving(next); }}
          onStaleChange={setMainStale} onRefresh={onRefreshMain} onPrint={() => setShowPrintSettings(true)}
        /> : <>
        <div className="sj-editor-guidance surat-jalan-print-hide">
          <p>{editable ? "Klik langsung pada penerima, nama barang, jumlah, atau keterangan untuk mengedit." : saving ? "Sedang menyimpan surat jalan…" : "Dokumen ini hanya dapat dilihat dan dicetak."}</p>
          {editable && <span>Jumlah 0 tidak disertakan saat disimpan. Nama barang hanya berubah di surat jalan ini.</span>}
          {record?.status === "PENDING" && <p>Menunggu approval. Dokumen dapat dicetak sebelum disetujui.</p>}
          {record?.status === "CANCELLED" && record.rejectionReason && <p>{record.rejectionReason}</p>}
          {editable && bundle.transaction.stockDeductionSource === "SURAT_JALAN" && <p className="sj-stock-notice">Transaksi lama: perubahan jumlah pada dokumen yang disetujui juga menyesuaikan stok gudang.</p>}
          {!record && !bundle.eligibility.eligible && <p>Invoice ini belum memenuhi syarat untuk surat jalan baru.</p>}
        </div>
        <SuratJalanDocument key={previewVersion} store={store} number={record?.number ?? "Otomatis setelah disimpan"} date={record?.confirmedAt || record?.createdAt || date} recipientName={values.recipientName} rows={values.rows} limits={limits} readOnly={!editable || !!pendingAction} printingBusy={saving || !!pendingAction}
          onRecipientChange={value => setValues(current => ({ ...current, recipientName: value }))}
          onRowChange={(id, field, value) => setValues(current => ({ ...current, rows: current.rows.map(row => row.id === id ? { ...row, [field]: value } : row) }))} />
        </>}
        <div className="sj-editor-actions surat-jalan-print-hide">
          {!showMain && error && <p role="alert" className="sj-error">{error}</p>}
          {pendingAction && <div role="alertdialog" aria-label="Perubahan belum disimpan" className="sj-discard-prompt"><p>Perubahan belum disimpan. Buang perubahan ini?</p><div><button type="button" className="sj-secondary-button" onClick={() => setPendingAction(null)} autoFocus>Lanjut edit</button><button type="button" className="sj-secondary-button" onClick={() => { setPendingAction(null); applyAction(pendingAction); }}>Buang perubahan</button></div></div>}
          <div className="sj-action-buttons"><span className="sj-save-state" aria-live="polite">{working ? "Memproses…" : hasUnsavedChanges ? "Ada perubahan belum disimpan" : showMain || record ? "Dokumen tersimpan" : "Draf belum disimpan"}</span>
            <button type="button" className="sj-secondary-button" disabled={working || !!pendingAction} onClick={() => requestAction("close")}>Tutup</button>
            {!showMain && record?.status === "PENDING" && canUpdate && onApprove && <button type="button" className="sj-secondary-button" disabled={saving || dirty || !!pendingAction} onClick={approve}>Setujui surat jalan</button>}
            {!showMain && <button type="button" className="sj-primary-button" onClick={openPrintSettings} disabled={saving || showPrintSettings || !!pendingAction || ((!record || dirty) && (!editable || !values.rows.length))}><Printer size={16} />{saving ? "Menyimpan…" : record && !dirty ? "Cetak" : "Simpan & Cetak"}</button>}
          </div>
        </div>
      </div>
      <InvoicePrintModal
        open={showPrintSettings}
        onClose={() => setShowPrintSettings(false)}
        document={showMain ? "main-receipt" : "surat-jalan"}
        beforePrint={showMain ? undefined : saveAndPrint}
      />
    </Modal>
  );
}
