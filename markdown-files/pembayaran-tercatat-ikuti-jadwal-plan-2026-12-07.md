# Rencana implementasi pembayaran tercatat mengikuti jadwal

> Jalankan langkah dengan Superpowers test-driven-development. Uji perilaku baru sebelum mengubah kode produksi.

**Tujuan** Tambah pembayaran manual, pencocokan ulang catatan dari jadwal, dan pemilihan periode Transfer berdasarkan tanggal bayar yang tersimpan.

**Arsitektur** Simpan pilihan dan tanggal jadwal di pembelian. Gunakan audit koreksi dan buku pembayaran pemasok untuk menyimpan catatan efektif. Teruskan tanggal bayar melalui pengakuan pengeluaran ke Excel.

**Teknologi** Next.js, React, TypeScript, Prisma, PostgreSQL, dan Vitest.

**Spesifikasi** [Desain pembayaran tercatat](pembayaran-tercatat-ikuti-jadwal-design-2026-12-07.md)

## Batasan dan fokus pengujian

- Izin koreksi dan ruang lingkup toko berlaku di server. Pembayaran lama mengikuti data lama sampai pengguna menyimpan koreksi.
- Periksa percobaan ulang, satu catatan lama dengan dua tahap baru, perubahan melintasi akhir bulan WIB, pengaturan yang dilepas, dan tanggal Transfer kosong saat sinkronisasi.
- Gunakan test runner dari workspace. Jalankan lint dan type-check tanpa mengubah aset server Next.js.

## Tahap kerja

- [x] Tambahkan uji untuk payload koreksi yang memuat mode, tanggal jadwal, dan pembayaran baru. Perluas tipe dan validasi koreksi, lalu tambahkan migrasi untuk pilihan mode dan tanggal Transfer.
- [x] Uji rencana pembayaran yang mencocokkan tahap Transfer dan Giro, penggantian catatan lama, dan identitas pembayaran yang sama pada percobaan ulang. Simpan catatan tambahan pada buku pembayaran pemasok dan alokasinya pada audit koreksi.
- [x] Uji modal dengan centang aktif secara default, tanggal bayar Transfer di jadwal, dan penambahan catatan saat centang dilepas. Hubungkan pratinjau dan penyimpanan ke kontrak koreksi yang sama.
- [x] Uji Transfer Rp26.850.000 pada 18 November lalu 1 Desember di ekspor bulanan, termasuk saldo akhir November. Verifikasi pembayaran Giro terjadwal dihitung sekali.
- [x] Perbarui Bantuan, katalog alur AI, dan Catatan Perubahan. Jalankan pengujian fitur, lint, type-check, peninjauan perubahan, dan pemeriksaan regresi.

## Hasil verifikasi lokal

- 172 tes terarah lulus. Semua lima kegagalan dalam run regresi workspace yang berjalan selama perbaikan lulus saat diuji ulang dengan kode akhir.
- Sebelas tes PostgreSQL terarah lulus, termasuk serialisasi Excel, perubahan periode, audit setelah penerimaan, serta rekonsiliasi Giro tanpa pembayaran ganda. Run integrasi lama yang lebih luas masih mencatat kegagalan pada skenario jatuh tempo dan penguncian stok.
- Uji Chrome pada desktop dan ponsel, ESLint berkas yang berubah, pemeriksaan TypeScript langsung, dan `git diff --check` lulus.
