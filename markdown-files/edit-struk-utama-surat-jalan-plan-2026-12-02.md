# Rencana implementasi edit Struk Utama dari Surat Jalan

Desain disetujui pada 2 Desember 2026 (WIB).

1. Uji aturan pembagian melalui `planReceiptShipmentSync` di fitur Surat Jalan. Gunakan ID baris transaksi, susun alokasi dari dokumen yang masih aktif, dan kembalikan hanya dokumen yang terdampak. Uji Surat Jalan tunggal, pengiriman bertahap, penggantian satuan dan pembatalan.
2. Hubungkan rencana sinkronisasi ke API item transaksi. Tulis dan uji perubahan barang, Surat Jalan, revisi, dan stok sebagai satu transaksi. Perbarui relasi historis dan tambahkan migrasi Prisma. Uji izin serta kegagalan stok atau versi.
3. Gunakan dropdown Dokumen untuk membuka Struk Utama dan gunakan kembali editor keranjang transaksi. Terapkan penanganan perubahan yang belum disimpan, izin berdasarkan bagian, serta pemuatan ulang dari server setelah simpan. Uji alur membuka, mengedit, menyimpan, dan kembali ke Surat Jalan.
4. Perbarui Bantuan, katalog AI Assistant, Catatan Perubahan dan dokumentasi. Jalankan tes terarah, cek tipe dan validasi Prisma. Untuk perubahan server, verifikasi bahwa proses gagal menyimpan bersama saat salah satu penulisan gagal.

Pengujian berjalan melalui Vitest di paket `@pos/web`. Prisma dipakai melalui `@pos/db`. Gunakan cabang kerja aktif yang sudah memuat perubahan Surat Jalan sebelumnya dan pertahankan pekerjaan lain di cabang tersebut.
