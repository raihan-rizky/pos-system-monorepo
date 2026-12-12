"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReceiptChangeRecord } from "../types";
import { buildReceiptRevisionPreviewModel, type ReceiptPreviewChange, type ReceiptPreviewSide } from "../lib/receipt-preview-model";
import { formatReceiptDate } from "../lib/receipt-comparison";
import { getPrintingReceiptLayout } from "../../printing-receipts/layout";
import { PrintingReceiptView } from "../../printing-receipts/components/PrintingReceiptView";
import { ReceiptSnapshotSheet, type ReceiptPreviewStore } from "./ReceiptSnapshotSheet";
import styles from "./ReceiptRevisionPreview.module.css";

export type ReceiptRevisionPreviewProps = {
  changes: readonly ReceiptChangeRecord[];
  initialChangeId?: string;
  initialSide?: ReceiptPreviewSide;
  onClose: () => void;
  fullRevisionHref?: (id: string) => string | null;
  store?: ReceiptPreviewStore;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
};
function findFields(root: HTMLElement): Map<string, HTMLElement[]> {
  const fields = new Map<string, HTMLElement[]>();
  root.querySelectorAll<HTMLElement>("[data-receipt-target], [data-receipt-field], [data-receipt-appendix-field]").forEach(element => {
    const key = element.dataset.receiptTarget ?? (element.dataset.receiptField !== undefined ? `printing:${element.dataset.receiptField}` : `printing-appendix:${element.dataset.receiptAppendixField}`);
    fields.set(key, [...(fields.get(key) ?? []), element]);
  });
  return fields;
}

export function ReceiptRevisionPreview({ changes, initialChangeId, initialSide = "after", onClose, fullRevisionHref, store, loading = false, error, onRetry }: ReceiptRevisionPreviewProps) {
  const titleId = useId();
  const revisionControlId = useId();
  const [selectedId, setSelectedId] = useState(initialChangeId ?? changes.at(-1)?.id ?? "");
  const [side, setSide] = useState<ReceiptPreviewSide>(initialSide);
  const [marks, setMarks] = useState(true);
  const [activeChange, setActiveChange] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const [paperHeight, setPaperHeight] = useState(624);
  const [renderedTargets, setRenderedTargets] = useState<Set<string> | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const fieldElements = useRef(new Map<string, HTMLElement[]>());
  const pendingFocus = useRef<string | null>(null);
  const selected = changes.find(change => change.id === selectedId);
  const model = useMemo(() => selected ? buildReceiptRevisionPreviewModel(selected) : null, [selected]);
  const version = model?.versions[side];
  const printing = version?.printing;
  const paperWidth = printing ? getPrintingReceiptLayout(printing.receipt.subcategory).width * 4 : 794;
  const fitScale = width ? Math.min(1, Math.max(.1, (width - 32) / paperWidth)) : 1;
  const scale = zoom ?? fitScale;
  const revisionNumber = changes.findIndex(change => change.id === selectedId) + 1;
  const fullHref = selected && fullRevisionHref?.(selected.id);
  const targetsFor = (change: ReceiptPreviewChange, requestedSide = side) => requestedSide === "before" ? change.beforeTargets : change.afterTargets;
  const summaryId = (index: number) => `${titleId}-change-${index}`;

  useEffect(() => {
    if (initialChangeId !== undefined) { setSelectedId(initialChangeId); setActiveChange(null); }
  }, [initialChangeId]);
  useEffect(() => {
    if (initialChangeId === undefined && !selectedId && changes.length) setSelectedId(changes.at(-1)!.id);
  }, [changes, selectedId, initialChangeId]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      dialog?.close();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const paper = paperRef.current;
    if (!viewport || !paper) return;
    const measure = () => { setWidth(viewport.clientWidth); setPaperHeight(paper.scrollHeight); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(paper);
    return () => observer.disconnect();
  }, [version, paperWidth]);

  useLayoutEffect(() => {
    const paper = paperRef.current;
    const fields = paper ? findFields(paper) : new Map<string, HTMLElement[]>();
    fieldElements.current = fields;
    setRenderedTargets(new Set(fields.keys()));
    if (!model) return;
    const marked = new Map<HTMLElement, { changes: ReceiptPreviewChange[]; descriptions: string[] }>();
    for (const elements of fields.values()) for (const element of elements) {
      element.removeAttribute("data-revision-mark");
      element.removeAttribute("data-revision-number");
      element.removeAttribute("data-revision-active");
      if (element.dataset.revisionFocusable) {
        element.removeAttribute("tabindex");
        element.removeAttribute("aria-describedby");
        element.removeAttribute("data-revision-focusable");
      }
    }
    if (marks) model.changes.forEach((change, index) => {
      const targetKeys = side === "before" ? change.beforeTargets : change.afterTargets;
      for (const key of targetKeys) for (const element of fields.get(key) ?? []) {
        const entry = marked.get(element) ?? { changes: [], descriptions: [] };
        entry.changes.push(change);
        entry.descriptions.push(`${titleId}-change-${index}`);
        marked.set(element, entry);
      }
    });
    for (const [element, entry] of marked) {
      const direct = entry.changes.find(change => !change.derived);
      element.dataset.revisionMark = direct?.kind ?? "derived";
      const numbers = entry.changes.flatMap(change => change.number === null ? [] : [change.number]);
      if (numbers.length) element.dataset.revisionNumber = [...new Set(numbers)].join(", ");
      if (entry.changes.some(change => change.id === activeChange)) element.dataset.revisionActive = "true";
      element.tabIndex = -1;
      element.dataset.revisionFocusable = "true";
      element.setAttribute("aria-describedby", entry.descriptions.join(" "));
    }
    if (pendingFocus.current) {
      const change = model.changes.find(item => item.id === pendingFocus.current);
      const keys = change ? side === "before" ? change.beforeTargets : change.afterTargets : [];
      const target = keys.flatMap(key => fields.get(key) ?? [])[0];
      if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: "nearest", inline: "nearest" }); }
      pendingFocus.current = null;
    }
  }, [model, side, marks, activeChange, titleId]);

  function reveal(change: ReceiptPreviewChange) {
    const currentTargets = targetsFor(change);
    const targetSide = currentTargets.length ? side : side === "before" ? "after" : "before";
    // Focus after annotation updates: removing tabindex from the previously
    // focused field during that update causes browsers to drop its focus.
    if (activeChange !== change.id || targetSide !== side || !marks) {
      pendingFocus.current = change.id;
    }
    setMarks(true);
    setActiveChange(change.id);
    if (pendingFocus.current) {
      setSide(targetSide);
      return;
    }
    const target = currentTargets.flatMap(key => fieldElements.current.get(key) ?? [])[0];
    if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  }

  return <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className={styles.layout}>
      <header className={styles.header}>
        <div><h2 id={titleId}>Pratinjau perubahan nota</h2><p>{selected ? <>Revisi {revisionNumber} dari {changes.length} · {selected.actorName} · {formatReceiptDate(selected.createdAt)}</> : "Pilih revisi nota yang ingin diperiksa"}</p></div>
        <button type="button" className={styles.close} aria-label="Tutup pratinjau" onClick={onClose}>×</button>
      </header>
      <div className={styles.toolbar}>
        <div className={styles.revision}><label htmlFor={revisionControlId}>Pilih revisi</label>
          <select id={revisionControlId} value={selected ? selectedId : ""} disabled={!changes.length} onChange={event => { setSelectedId(event.target.value); setActiveChange(null); setRenderedTargets(null); }}>
            {!selected && <option value="">Pilih revisi yang tersedia</option>}
            {changes.map((change, index) => <option key={change.id} value={change.id}>Revisi {index + 1} · {change.actorName} · {formatReceiptDate(change.createdAt)}</option>)}
          </select>
        </div>
        <div className={styles.versions} role="group" aria-label="Versi struk">
          <button type="button" aria-pressed={side === "before"} disabled={!model} onClick={() => setSide("before")}>Sebelum</button>
          <button type="button" aria-pressed={side === "after"} disabled={!model} onClick={() => setSide("after")}>Sesudah</button>
        </div>
        <label className={styles.toggle}><input type="checkbox" checked={marks} disabled={!model?.comparisonAvailable} onChange={event => setMarks(event.target.checked)} />Tandai perubahan</label>
        <div className={styles.zoom} role="group" aria-label="Ukuran pratinjau">
          <button type="button" aria-label="Perkecil struk" disabled={!version?.available || scale <= .2} onClick={() => setZoom(Math.max(.2, scale - .1))}>−</button>
          <output aria-label="Skala pratinjau" aria-live="polite">{Math.round(scale * 100)}%</output>
          <button type="button" aria-label="Perbesar struk" disabled={!version?.available || scale >= 2} onClick={() => setZoom(Math.min(2, scale + .1))}>+</button>
          <button type="button" className={styles.fit} disabled={!version?.available} onClick={() => setZoom(null)}>Sesuaikan lebar</button>
        </div>
      </div>
      <div className={styles.body}>
        <div ref={viewportRef} className={styles.canvas} tabIndex={0} role="region" aria-label="Pratinjau struk, gunakan kontrol ukuran untuk memperbesar" data-preview-side={side}>
          {loading ? <div className={styles.notice} role="status">Memuat riwayat perubahan nota…</div>
            : error ? <div className={styles.notice} role="alert"><h3>Pratinjau belum dapat dimuat</h3><p>{error}</p>{onRetry && <button type="button" className={styles.retry} onClick={onRetry}>Coba lagi</button>}</div>
            : !changes.length ? <div className={styles.notice} role="status"><h3>Belum ada perubahan nota yang tercatat</h3><p>Pratinjau akan tersedia setelah revisi nota tersimpan.</p></div>
            : !selected ? <div className={styles.notice} role="alert"><h3>Revisi yang diminta tidak ditemukan</h3><p>Pilih revisi lain yang tersedia untuk melihat struknya.</p></div>
              : !version?.available ? <div className={styles.notice} role="status"><h3>Pratinjau versi ini belum tersedia</h3><p>Data versi ini belum lengkap atau formatnya belum didukung. Nilai yang tidak tersimpan tidak dapat ditampilkan.</p><p>Coba versi {side === "before" ? "sesudah" : "sebelum"} atau buka rincian perubahan.</p></div>
                : <div className={styles.paperFrame} style={{ width: paperWidth * scale, height: paperHeight * scale }}>
                  <div ref={paperRef} className={styles.paper} style={{ width: paperWidth, transform: `scale(${scale})` }}>
                    {printing ? <PrintingReceiptView receipt={printing.receipt} transaction={printing.payment} />
                      : <ReceiptSnapshotSheet snapshot={version.snapshot!} store={store} changedTargets={model?.changes.flatMap(change => targetsFor(change))} />}
                  </div>
                </div>}
        </div>
        <aside className={styles.changes} aria-label="Ringkasan perubahan">
          <div className={styles.changesHeader}><h3>Perubahan pada revisi ini</h3><p>{model?.comparisonAvailable ? `${model.changeCount} rincian berubah. Pilih rincian untuk menemukannya pada struk.` : "Perbandingan tersedia bila kedua versi tersimpan lengkap."}</p></div>
          {model?.comparisonAvailable && <>
            <ol>{model.changes.map((change, index) => {
              if (change.derived) return null;
              const currentTargets = targetsFor(change);
              const opposite = side === "before" ? change.afterTargets : change.beforeTargets;
              const onOtherSide = !currentTargets.length && opposite.length > 0;
              const canReveal = onOtherSide || currentTargets.some(key => !renderedTargets || renderedTargets.has(key));
              const content = <><span className={styles.changeTitle}><span className={styles.number} aria-hidden="true">{change.number}</span><span className={styles.changeLabel}>{change.label}</span></span>
                <span className={styles.groupTitle}>{change.title}{change.kind === "added" ? " · Ditambahkan" : change.kind === "removed" ? " · Dihapus" : ""}</span>
                <span className={styles.values}><span><small>Sebelum</small>{change.before || "Belum ada"}</span><span className={styles.afterValue}><small>Sesudah</small>{change.after || "Tidak ada lagi"}</span></span>
                {!canReveal && <span className={styles.hint}>Rincian ini tidak tercetak pada struk.</span>}
                {onOtherSide && <span className={styles.hint}>Lihat pada versi {side === "before" ? "sesudah" : "sebelum"}.</span>}</>;
              return <li key={change.id} id={summaryId(index)} className={styles.change}>
                {canReveal ? <button type="button" className={styles.summaryButton} data-preview-change={change.id} data-preview-field={change.fieldKey} aria-label={`Lihat ${change.label} pada struk`} aria-pressed={activeChange === change.id} onClick={() => reveal(change)}>{content}</button>
                  : <div className={styles.summaryText} data-preview-change={change.id}>{content}</div>}
              </li>;
            })}</ol>
            {!model.changeCount && <p className={styles.notice}>Tidak ada perbedaan isi struk pada revisi ini.</p>}
            {model.changes.some(change => change.derived) && <section className={styles.derived}><h4>Total yang ikut berubah</h4><ul>{model.changes.map((change, index) => change.derived && <li key={change.id} id={summaryId(index)}>{change.title}: {change.label}<div>{change.before} menjadi <strong>{change.after}</strong></div></li>)}</ul></section>}
          </>}
          {model?.unmappedDocumentChanges && <p className={styles.notice}>Ada rincian dokumen tambahan yang belum dapat ditandai pada struk. Rincian lengkap tetap tersedia di halaman perubahan.</p>}
        </aside>
      </div>
      <footer className={styles.footer}><p>{store ? "Tampilan toko mengikuti pengaturan saat ini. " : "Identitas toko belum dimuat. "}Isi nota mengikuti versi yang tersimpan.</p>
        {fullHref && <a href={fullHref}>Buka rincian perubahan</a>}
      </footer>
    </div>
  </dialog>;
}
