# Analisis Keuangan Bulanan

Analisis di Laporan Keuangan dan Pak Teladan menampilkan Penjualan & Pemasukan, Pengeluaran, Arus Kas, Piutang & Hutang, Pelanggan, dan Sales. Setiap area berisi dua temuan, badge status, dan badge cakupan. Jika periode pembanding kosong, temuan memakai bukti periode berjalan. Status **Data terbatas** muncul saat data periode berjalan belum cukup.

## Pelanggan dan Sales

- **Pelanggan bertransaksi** menghitung ID pelanggan terdaftar yang memiliki nota penjualan sah pada periode. **Pelanggan berulang** memiliki minimal dua nota berbeda dalam periode tersebut. Nota anonim masuk cakupan total nota.
- **Cakupan Sales** membagi jumlah nota yang memiliki Sales dengan semua nota sah. Atribusi menggunakan ID Sales, dengan nama tercatat sebagai cadangan untuk nota lama. **Kontribusi Sales teratas** membagi omzet Sales dengan omzet seluruh nota sah. Omzet memakai nilai setelah diskon dan sebelum pajak.
- Pemasukan manual tetap tampil di Penjualan & Pemasukan. Data HPP tidak diperlukan untuk metrik Pelanggan dan Sales.

## Snapshot dan sumber angka

- Hasil bulanan disimpan sebagai revisi. Klik angka di temuan atau saran untuk membuka rincian versi tersebut. Tautan lama tetap bisa membuka revisi yang masih tersedia saat migrasi.
- **Sumber berubah** muncul saat catatan atau nilai pendukung berbeda dari snapshot. **Lihat perubahan** membandingkan angka tersimpan dan terkini. Pemeriksaan perubahan berjalan tanpa panggilan AI. Pengguna berizin dapat membuat versi baru bila diperlukan.
- Jenis sumber dibedakan dengan warna dan label. Nomor nota membuka pratinjau struk. Catatan atau transfer manual membuka rincian sumber. Revisi lama yang belum menyimpan struk menawarkan **Buka struk terkini**.
- Saran menampilkan **tindakan**, angka sumber, dan tujuan. Efek visual mengikuti prioritas dan pengaturan pengurangan animasi perangkat.

## Penerapan

Jalankan migrasi `20261201090000_monthly_analysis_revisions` sebelum mengaktifkan kode baru. Migrasi menyalin hasil bulanan yang masih ada ke tabel revisi. Akses ke snapshot dan struk mengikuti izin analisis serta ruang lingkup toko.
