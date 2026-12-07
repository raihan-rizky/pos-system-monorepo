# Keterangan Belanja Transfer di Excel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tampilkan catatan belanja manual, nama penerima, dan Transfer pada dua bagian laporan Excel bulanan tanpa ID transaksi.

**Architecture:** Tandai data pembelian yang berasal dari belanja transfer manual dan bawa teks keterangannya ke data pembayaran. Susun label Excel dari teks tersebut sambil mempertahankan referensi internal untuk keperluan laporan.

**Tech Stack:** TypeScript, Vitest, `xlsx-js-style` yang sudah dipakai pembuat workbook.

**Spec:** [2026-12-07-manual-transfer-export-description-design.md](../specs/2026-12-07-manual-transfer-export-description-design.md)

## Global Constraints
- Isi kolom menggunakan bahasa Indonesia dan mengikuti contoh `Beli map dan pulpen · WAWAN · Transfer`.
- Keterangan kosong menggunakan label `Belanja manual`.
- Pertahankan referensi untuk pembelian dan pembayaran giro lain.
- Jangan menambahkan dependency.
- Perubahan berdampak lokal, jadi tidak perlu entri Catatan Perubahan, revisi halaman Bantuan, atau revisi katalog workflow.

## Review Focus
- Keterangan manual kosong harus tetap menghasilkan label yang dapat dikenali.
- Ekspor dengan basis Keuangan dan ringkasan pengeluaran harus menampilkan format yang sama.
- Pembelian biasa dan giro harus tetap menampilkan referensi dan label sebelumnya.

---

### Task 1: Tampilkan keterangan belanja manual pada kedua bagian ekspor

**Files:**
- Modify: `apps/web/features/financial-report/helpers/monthly-report-types.ts`
- Modify: `apps/web/features/financial-report/helpers/monthly-report-core.ts`
- Modify: `apps/web/features/financial-report/helpers/monthly-keuangan-activity.ts`
- Modify: `apps/web/features/financial-report/helpers/monthly-workbook.ts`
- Modify: `apps/web/features/financial-report/helpers/__tests__/manual-monthly-report.test.ts`

**Interfaces:**
- Pertahankan referensi internal pada `MonthlyExpense.purchase.reference` dan `MonthlyPurchasePayment.reference`.
- Tambahkan `manualTransfer?: true` dan `manualTransferDescription?: string` pada data `MonthlyExpense.purchase`, serta `manualTransferDescription?: string` pada `MonthlyPurchasePayment`.

- [x] **Step 1: Tulis tes yang gagal**

Tambahkan tes pada `manual-monthly-report.test.ts` yang menerapkan aktivitas transfer manual ke laporan dan memeriksa kedua bagian `PENGELUARAN BELANJA`. Pastikan catatan terisi menghasilkan `Beli map dan pulpen · WAWAN · Transfer`, keterangan kosong menghasilkan `Belanja manual · WAWAN · Transfer`, dan ID `manual-transfer-` tidak muncul pada kedua keterangan.

- [x] **Step 2: Jalankan tes untuk memastikan gagal**

Run: `pnpm --filter @pos/web test -- features/financial-report/helpers/__tests__/manual-monthly-report.test.ts`
Expected: FAIL karena ekspor masih memakai referensi internal dan belum menerapkan format keterangan manual.

- [x] **Step 3: Bawa informasi belanja manual ke representasi laporan**

Tandai pembelian sebagai transfer manual di `monthly-report-core.ts` dan isi `manualTransferDescription` dengan teks keterangan atau `Belanja manual` jika kosong. Di `monthly-keuangan-activity.ts`, isi `manualTransferDescription` untuk sumber `MANUAL_TRANSFER_PURCHASE` dengan pola yang sama. Pertahankan referensi ID pada bidang referensi.

- [x] **Step 4: Susun keterangan pada workbook**

Di `monthly-workbook.ts`, gunakan keterangan belanja, nama pemasok atau penerima, dan metode bayar untuk baris transfer manual pada tabel Via Transfer dan Pengeluaran Belanja Tercatat. Gunakan label lama untuk baris lain.

- [x] **Step 5: Jalankan tes terarah untuk memastikan lulus**

Run: `pnpm --filter @pos/web test -- features/financial-report/helpers/__tests__/manual-monthly-report.test.ts`
Expected: PASS, termasuk pemeriksaan terhadap kedua format keterangan dan data pembelian biasa yang sudah ada.

- [x] **Step 6: Verifikasi tipe dan perubahan**

Run: `pnpm --filter @pos/web type-check`
Expected: PASS tanpa galat TypeScript.

Periksa `git diff --check` dan jalankan ulang `pnpm --filter @pos/web test -- features/financial-report/helpers/__tests__/manual-monthly-report.test.ts` setelah perubahan final.

## Hasil Eksekusi

- Tes laporan manual dan workbook terkait lulus 36/36. Tes regresi akhir lulus 9/9.
- `tsc --noEmit` lulus. `git diff --check` bersih.
- Suite penuh mencatat 7.789 tes lulus dan 476 dilewati. Empat berkas gagal memulai tes browser karena executable Chromium Playwright belum tersedia.
- Perintah langsung Vitest dan TypeScript dipakai karena `pnpm` menghentikan eksekusi saat dependency build scripts belum disetujui.
