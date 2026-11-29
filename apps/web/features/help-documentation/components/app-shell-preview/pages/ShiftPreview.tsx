import React from "react";
import { Clock, Edit2, Receipt, TrendingUp, Wallet } from "lucide-react";

import { GuideTarget } from "../GuideTarget";
import {
  PreviewField,
  PreviewMetric,
  PreviewModal,
  PreviewPageRoot,
} from "../PreviewPrimitives";
import type { PreviewContext } from "../types";

export function ShiftPreview(ctx: PreviewContext) {
  const openModal = ctx.state === "shift-open-modal";
  const closeModal = ctx.state === "shift-close-modal";
  const editModal = ctx.state === "shift-edit-modal";
  const activeShift = !openModal;

  return (
    <PreviewPageRoot ctx={ctx} className="bg-surface-50/40">
      <GuideTarget ctx={ctx} target="shift-primary" className="min-h-[980px]">
        <header className="border-b border-surface-200 bg-white px-4 py-4 sm:px-6">
          <h1 className="text-xl font-extrabold tracking-tight text-surface-900 sm:text-2xl">
            Riwayat Shift Kasir
          </h1>
        </header>

        <div className="space-y-4 p-4 sm:space-y-5 sm:px-6 sm:py-5">
          {activeShift ? (
            <GuideTarget
              ctx={ctx}
              target="shift-close"
              className="overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm sm:grid sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
            >
              <section className="flex min-w-0 flex-col justify-between gap-6 border-t-4 border-brand-400 bg-surface-900 px-5 py-5 text-white sm:px-6 sm:py-6">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-surface-100">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-brand-400" />
                    Shift Aktif
                  </h2>
                  <span
                    className="inline-flex items-center gap-1.5 font-mono text-sm tabular-nums text-surface-200"
                    aria-label="Durasi 6j 24m"
                  >
                    <Clock className="h-4 w-4" aria-hidden="true" />
                    6j 24m
                  </span>
                </div>
                <dl>
                  <dt className="text-sm font-medium text-surface-200">Saldo perkiraan</dt>
                  <dd className="mt-1 break-words font-mono text-3xl font-bold leading-tight tracking-tight tabular-nums sm:text-4xl">
                    Rp3.240.000
                  </dd>
                </dl>
                <p className="min-w-0 text-sm text-surface-200">
                  <span className="font-semibold text-white">Dewi</span>
                  <span className="mx-2 text-surface-400" aria-hidden="true">·</span>
                  Mulai 10 Jul, 08:00
                </p>
              </section>
              <section className="flex min-w-0 flex-col justify-center gap-4 px-5 py-5 sm:px-6 sm:py-6">
                <dl className="space-y-3 border-b border-dashed border-surface-200 pb-4 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <dt className="text-surface-600">Modal awal</dt>
                    <dd className="font-mono font-semibold tabular-nums text-surface-900">Rp500.000</dd>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <dt className="text-surface-600">Kas bersih masuk</dt>
                    <dd className="font-mono font-semibold tabular-nums text-surface-900">Rp2.740.000</dd>
                  </div>
                </dl>
                <span className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-surface-200 bg-surface-100 px-4 py-2.5 text-sm font-bold text-surface-800 transition-colors hover:bg-surface-200 sm:w-auto sm:self-end">
                  Tutup Shift
                </span>
              </section>
            </GuideTarget>
          ) : (
            <GuideTarget
              ctx={ctx}
              target="shift-open"
              className="rounded-2xl border border-dashed border-brand-200 bg-brand-50/40 p-6 text-center sm:p-7"
            >
              <Wallet className="mx-auto h-9 w-9 text-brand-600" />
              <h2 className="mt-3 text-lg font-black">Belum ada shift aktif</h2>
              <p className="mt-1 text-sm text-surface-500">
                Mulai shift untuk mencatat modal dan transaksi kas.
              </p>
              <span className="mt-4 inline-block rounded-xl bg-brand-600 px-5 py-3 text-sm font-bold text-white">
                Mulai Shift
              </span>
            </GuideTarget>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <PreviewMetric label="Total Shift" value="24" icon={Receipt} tone="blue" />
            <PreviewMetric label="Total Selisih" value="−Rp35.000" icon={TrendingUp} tone="amber" />
            <PreviewMetric label="Rata-rata Durasi" value="5j 42m" icon={Clock} />
          </div>

          <GuideTarget
            ctx={ctx}
            target="shift-history"
            className="overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm"
          >
            <div className="flex items-center gap-2 border-b p-4">
              <Receipt className="h-4 w-4" />
              <div>
                <h2 className="text-sm font-black">Riwayat Shift</h2>
                <p className="text-xs text-surface-500">24 shift tercatat</p>
              </div>
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[980px] border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-surface-200 bg-surface-50/80 text-surface-600">
                    {[
                      "Waktu Mulai",
                      "Waktu Selesai",
                      "Modal awal",
                      "Saldo perkiraan",
                      "Uang fisik",
                      "Selisih",
                      "Kasir",
                      "Catatan",
                      "Status",
                      "Aksi",
                    ].map((label) => (
                      <th key={label} scope="col" className="px-4 py-3 font-semibold">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100 text-surface-700">
                  {["Dewi", "Rizal", "Nadia"].map((name, index) => (
                    <tr key={name} className="hover:bg-surface-50/60">
                      <td className="px-4 py-3.5 tabular-nums whitespace-nowrap">10 Jul · 08:00</td>
                      <td className="px-4 py-3.5 tabular-nums whitespace-nowrap">
                        <span className="block">10 Jul · 16:0{index}</span>
                        <span className="mt-0.5 block text-xs text-surface-500">6j 24m</span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums">Rp500.000</td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums">Rp3.240.000</td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums">Rp3.240.000</td>
                      <td className="px-4 py-3.5 text-right tabular-nums">Rp0</td>
                      <td className="px-4 py-3.5 font-medium">{name}</td>
                      <td className="px-4 py-3.5 text-surface-500">Shift pagi</td>
                      <td className="px-4 py-3.5 text-center">
                        <span className="rounded-full bg-surface-100 px-2.5 py-1 text-xs font-semibold text-surface-700">
                          Ditutup
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        {index === 0 ? (
                          editModal ? (
                            <span className="text-brand-700"><Edit2 className="h-4 w-4" /></span>
                          ) : (
                            <GuideTarget ctx={ctx} target="shift-edit" className="text-brand-700">
                              <Edit2 className="h-4 w-4" />
                            </GuideTarget>
                          )
                        ) : <span>—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-3 p-4 md:hidden">
              {["Dewi", "Rizal", "Nadia"].map((name, index) => (
                <article key={name} className="rounded-xl border border-surface-200 bg-white p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-bold text-surface-900">{name}</h3>
                      <p className="mt-0.5 text-xs text-surface-600">10 Jul · 08:00–16:0{index}</p>
                    </div>
                    <span className="rounded-full bg-surface-100 px-2.5 py-1 text-xs font-semibold text-surface-700">
                      Ditutup
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-surface-600">Durasi kerja · 6j 24m</p>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg bg-surface-50 p-3 text-xs">
                    <div>
                      <dt className="text-surface-600">Modal awal</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-surface-900">Rp500.000</dd>
                    </div>
                    <div>
                      <dt className="text-surface-600">Saldo perkiraan</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-surface-900">Rp3.240.000</dd>
                    </div>
                    <div>
                      <dt className="text-surface-600">Uang fisik</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-surface-900">Rp3.240.000</dd>
                    </div>
                    <div>
                      <dt className="text-surface-600">Selisih</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-surface-900">Rp0</dd>
                    </div>
                  </dl>
                  <div className="mt-3 flex items-center justify-between gap-3 border-t border-surface-100 pt-3">
                    <span className="min-w-0 truncate text-xs text-surface-500">Shift pagi</span>
                    {index === 0 ? (
                      <span className="text-brand-700"><Edit2 className="h-4 w-4" /></span>
                    ) : <span className="text-surface-400">—</span>}
                  </div>
                </article>
              ))}
            </div>
          </GuideTarget>
        </div>
      </GuideTarget>

      {openModal ? (
        <PreviewModal ctx={ctx} target="shift-opening-cash" title="Mulai Shift">
          <PreviewField label="Modal Laci" value="Rp500.000" />
        </PreviewModal>
      ) : null}
      {closeModal ? (
        <PreviewModal ctx={ctx} target="shift-closing-cash" title="Tutup Shift Kasir">
          <div className="space-y-4">
            <section className="overflow-hidden rounded-xl border border-surface-200 bg-surface-50">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 pt-4">
                <h3 className="text-sm font-bold text-surface-900">Rekap laci</h3>
                <p className="text-xs text-surface-600">Mulai 10 Jul, 08:00</p>
              </div>
              <div className="space-y-2 p-4 text-sm">
                <PreviewField label="Modal awal" value="Rp500.000" />
                <PreviewField label="Kas bersih masuk" value="Rp2.740.000" />
                <PreviewField label="Saldo perkiraan" value="Rp3.240.000" />
              </div>
            </section>
            <div className="grid gap-3 sm:grid-cols-2">
              <PreviewField label="Uang fisik di laci" value="Rp3.200.000" />
              <div className="min-w-0 rounded-xl border border-surface-200 bg-white px-3 py-2.5">
                <p className="text-sm font-medium text-surface-700">Selisih</p>
                <output className="block break-words font-mono text-lg font-bold tabular-nums text-red-700">
                  −Rp40.000
                </output>
                <p className="text-xs font-medium text-red-700">Kas kurang</p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <span className="flex-1 rounded-xl border border-surface-200 px-4 py-2.5 text-center text-sm font-semibold text-surface-700">
                Batal
              </span>
              <span className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-center text-sm font-bold text-white">
                Akhiri Shift
              </span>
            </div>
          </div>
        </PreviewModal>
      ) : null}
      {editModal ? (
        <PreviewModal ctx={ctx} target="shift-edit" title="Ubah Shift">
          <div className="grid grid-cols-2 gap-4">
            <PreviewField label="Kasir" value="Dewi" />
            <PreviewField label="Modal Laci" value="Rp500.000" />
            <PreviewField label="Tutup Laci" value="Rp3.240.000" />
            <PreviewField label="Catatan" value="Shift pagi" />
          </div>
        </PreviewModal>
      ) : null}
    </PreviewPageRoot>
  );
}

