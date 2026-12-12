import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  approveSuratJalan,
  fetchSuratJalanBundle,
  fetchSuratJalans,
  markSuratJalan,
  type MarkSuratJalanInput,
} from "../api/surat-jalan-api";


export function suratJalanBundleKey(transactionId: string) {
  return ["surat-jalan", "bundle", transactionId] as const;
}

export function useSuratJalanBundle(transactionId: string, enabled = true) {
  return useQuery({
    queryKey: suratJalanBundleKey(transactionId),
    queryFn: () => fetchSuratJalanBundle(transactionId),
    enabled: enabled && Boolean(transactionId),
  });
}



export function useApproveSuratJalan(transactionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (suratJalanId: string) => approveSuratJalan(suratJalanId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: suratJalanBundleKey(transactionId),
      });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["transaction-history"] });
      queryClient.invalidateQueries({ queryKey: ["transaction-history"] });
    },
  });
}

export function useSuratJalans(limit = 50, offset = 0) {
  return useQuery({
    queryKey: ["surat-jalans", limit, offset],
    queryFn: () => fetchSuratJalans(limit, offset),
  });
}

export function useGlobalApproveSuratJalan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (suratJalanId: string) => approveSuratJalan(suratJalanId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["surat-jalans"] });
      queryClient.invalidateQueries({ queryKey: ["surat-jalan"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["transaction-history"] });
    },
  });
}

export function useGlobalMarkSuratJalan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: MarkSuratJalanInput) => markSuratJalan(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["surat-jalans"] });
      queryClient.invalidateQueries({ queryKey: ["surat-jalan"] });
      queryClient.invalidateQueries({ queryKey: ["inventory-management", "summary"] });
    },
  });
}
