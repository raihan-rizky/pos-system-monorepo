import React from "react";
import { AlertCircle, CheckCheck, MessageCircle, Search, Send, UserRound } from "lucide-react";

import { GuideTarget } from "../GuideTarget";
import { PreviewPageRoot } from "../PreviewPrimitives";
import type { PreviewContext } from "../types";

export function WhatsAppPreview(ctx: PreviewContext) {
  const showUnconfirmedStatus = ctx.state === "whatsapp-unconfirmed";

  return (
    <PreviewPageRoot ctx={ctx} className="bg-[#f4f7f4] p-3 sm:p-6">
      <GuideTarget
        ctx={ctx}
        target="wa-inbox"
        className="mx-auto flex min-h-[660px] max-w-5xl flex-col overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-200 bg-white px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <MessageCircle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-extrabold text-surface-950 sm:text-xl">WA Live Chat</h1>
              <p className="text-xs text-surface-500">Kelola percakapan dan balasan pelanggan</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            WhatsApp terhubung
          </span>
        </header>

        <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(220px,0.8fr)_minmax(0,1.7fr)]">
          <aside className="border-b border-surface-200 bg-white md:border-b-0 md:border-r">
            <div className="px-4 pb-2 pt-4">
              <h2 className="text-sm font-bold text-surface-900">Percakapan</h2>
            </div>
            <div className="mx-3 mb-3 flex items-center gap-2 rounded-lg border border-surface-200 bg-surface-50 px-3 py-2 text-xs text-surface-400">
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              Cari percakapan
            </div>
            <div className="mx-2 flex items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800" aria-hidden="true">
                P
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-surface-900">Pelanggan Contoh</p>
                <p className="mt-1 truncate text-[11px] text-surface-500">Halo, produknya tersedia?</p>
              </div>
              <span className="text-[10px] text-surface-400">09.40</span>
            </div>
            <p className="mx-4 mt-3 text-[10px] text-surface-400">Data percakapan ini hanya contoh.</p>
          </aside>

          <section className="flex min-w-0 flex-col bg-[#f8faf8]">
            <header className="flex items-center gap-3 border-b border-surface-200 bg-white px-4 py-3 sm:px-5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-100 text-surface-600" aria-hidden="true">
                <UserRound className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-bold text-surface-900">Pelanggan Contoh</h2>
                <p className="text-[11px] text-surface-500">Percakapan demo</p>
              </div>
            </header>

            <div className="flex min-h-[270px] flex-1 flex-col gap-3 p-4 sm:p-5">
              <div className="max-w-[85%] self-start rounded-2xl rounded-tl-sm border border-surface-200 bg-white px-3.5 py-2.5 shadow-sm">
                <p className="text-xs leading-relaxed text-surface-800">Halo, produknya tersedia?</p>
                <p className="mt-1 text-right text-[9px] text-surface-400">09.40</p>
              </div>
              <div className="max-w-[85%] self-end rounded-2xl rounded-tr-sm bg-emerald-100 px-3.5 py-2.5 shadow-sm">
                <p className="text-xs leading-relaxed text-emerald-950">Bisa kami siapkan untuk diambil sore ini.</p>
                <p className="mt-1 flex items-center justify-end gap-1 text-[9px] text-emerald-800">
                  09.41 <CheckCheck className="h-3 w-3" aria-hidden="true" />
                </p>
              </div>

              {showUnconfirmedStatus ? (
                <GuideTarget
                  ctx={ctx}
                  target="wa-unknown-status"
                  className="ml-auto w-full max-w-[460px] rounded-xl border border-amber-200 bg-white p-3 shadow-sm sm:p-4"
                >
                  <div className="flex items-center gap-2 text-amber-900">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <p className="text-xs font-bold">Belum terkonfirmasi</p>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-surface-700">Balasan: “Saya ingin memesan satu.”</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-surface-500">
                    Riwayat belum bisa diperiksa. Pesan mungkin sudah masuk.
                  </p>
                  <button
                    type="button"
                    disabled
                    className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg border border-surface-200 bg-white px-3 text-xs font-bold text-surface-700"
                  >
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                    Periksa percakapan
                  </button>
                </GuideTarget>
              ) : null}
            </div>

            <div className="border-t border-surface-200 bg-white p-3 sm:p-4">
              <GuideTarget ctx={ctx} target="wa-send" className="mx-auto max-w-3xl rounded-xl border border-surface-200 bg-surface-50 p-3">
                <p className="mb-2 block text-[10px] font-semibold uppercase tracking-wide text-surface-500">
                  Balasan WhatsApp
                </p>
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex min-h-10 min-w-0 flex-1 items-center rounded-full border border-surface-200 bg-white px-4 text-xs text-surface-400">
                    Ketik balasan untuk pelanggan ini...
                  </div>
                  <button
                    type="button"
                    disabled
                    className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full bg-emerald-600 px-4 text-xs font-bold text-white shadow-sm"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    Kirim balasan
                  </button>
                </div>
              </GuideTarget>
            </div>
          </section>
        </div>
      </GuideTarget>
    </PreviewPageRoot>
  );
}
