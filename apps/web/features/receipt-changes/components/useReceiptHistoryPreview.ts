"use client";
import { useEffect, useState } from "react";
import { useRole } from "@/components/providers/RoleProvider";
import { loadReceiptChangeHistory } from "../lib/receipt-history-client";
import type { ReceiptChangeRecord } from "../types";
import type { ReceiptPreviewStore } from "./ReceiptSnapshotSheet";

export function useReceiptHistoryPreview(transactionId: string | null | undefined, open: boolean) {
  const {role, userId, storeId, authorizationFingerprint, isOfflineSession} = useRole();
  const allowed = role === "OWNER" && Boolean(userId) && !isOfflineSession && Boolean(transactionId);
  const scope = JSON.stringify([userId, storeId, authorizationFingerprint, transactionId]);
  const [requested, setRequested] = useState<string | null>(null);
  const [returnFocus, setReturnFocus] = useState(false);
  useEffect(() => { setRequested(null); setReturnFocus(false); }, [open, scope, allowed]);
  return {
    allowed, active: open && allowed && requested === scope, scope, returnFocus,
    show: () => { if (allowed && open) { setRequested(scope); setReturnFocus(false); } },
    close: () => { setRequested(null); setReturnFocus(true); },
  };
}

export function useReceiptChangeHistory(transactionId: string, enabled: boolean, scope: string) {
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([scope, transactionId, retry]);
  const [state, setState] = useState<{key: string; changes: ReceiptChangeRecord[] | null; error: string}>({key:"", changes:null, error:""});
  useEffect(() => {
    if (!enabled) { setState({key:"", changes:null, error:""}); return; }
    const controller = new AbortController();
    setState({key, changes:null, error:""});
    void loadReceiptChangeHistory(transactionId, controller.signal).then(changes => {
      if (!controller.signal.aborted) setState({key, changes, error:""});
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({key, changes:null, error:error instanceof Error && !(error instanceof TypeError) ? error.message : "Koneksi belum tersedia. Periksa koneksi Anda, lalu coba lagi."});
    });
    return () => controller.abort();
  }, [enabled, key, transactionId]);
  const current = enabled && key === state.key ? state : {changes:null, error:""};
  return {...current, loading: enabled && !current.changes && !current.error, reload: () => setRetry(value => value + 1)};
}

export function useReceiptPreviewStore(enabled: boolean, scope: string) {
  const [state, setState] = useState<{scope: string; store?: ReceiptPreviewStore}>({scope:""});
  useEffect(() => {
    if (!enabled) { setState({scope:""}); return; }
    const controller = new AbortController();
    void fetch("/api/settings/store", {cache:"no-store", signal:controller.signal}).then(async response => {
      if (!response.ok) return;
      const value = await response.json();
      if (!controller.signal.aborted && typeof value?.name === "string") setState({scope, store:{name:value.name, address:typeof value.address === "string" ? value.address : null, phone:typeof value.phone === "string" ? value.phone : null}});
    }).catch(() => { /* The preview explicitly identifies missing store information. */ });
    return () => controller.abort();
  }, [enabled, scope]);
  return enabled && state.scope === scope ? state.store : undefined;
}
