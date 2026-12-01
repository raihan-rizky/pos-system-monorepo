# Ringkasan Keuangan 7 Minggu

Panduan ini menjelaskan ringkasan arsip. Untuk jadwal terbaru, buka [Analisis keuangan dengan periode setara](./analisis-keuangan-periode-setara-2026-12-01.md).

Owner dan Admin dapat membuka ringkasan tersimpan di Laporan Keuangan dan Pak Teladan. Kesimpulan memiliki satu badge utama. Profitabilitas, Arus Kas, serta Piutang & Utang masing-masing memiliki badge, temuan singkat, dan grafik tujuh pekan. Pilih **Analisis grafik** untuk melihat nilai pekan tertentu. Status yang dipakai adalah Membaik, Stabil, Sinyal Campuran, Perlu Perhatian, dan Data Terbatas.

Ikon grafik di atas Pak Teladan menampilkan angka **1** jika ringkasan terbaru belum dibaca akun tersebut. Bilah notifikasi umum memiliki penghitung sendiri. Membaca ringkasan menyimpan status baca untuk akun tersebut.

## Periode dan izin

- Pada rilis awal setiap Senin pukul **07.00 WIB**, VPS memproses tujuh pekan Senin–Minggu yang sudah selesai. Timer mengejar jadwal terakhir yang terlewat.
- Ringkasan mingguan memakai angka agregat POS dan temuan singkat dari ringkasan terakhir yang tersimpan untuk toko yang sama. GPT 6 Luna Max melalui 9Router mendapat satu permintaan per toko dan periode yang diklaim. Nilai yang belum lengkap dapat kosong pada grafik.
- Di **Tren Omzet, Cost & Laba Kotor**, **Analisis AI** mengikuti tanggal report yang dipilih. Membuka hasil tersimpan menggunakan hasil terakhir untuk tanggal tersebut. **Analisis ulang** membuat hasil baru dan mempertahankan hasil lama saat percobaan gagal.
- Di **Pengaturan → RBAC**, **Analisis AI Keuangan** memiliki izin **Buka analisis tersimpan** serta **Buat dan ulangi analisis grafik**. Ringkasan mingguan juga memakai izin data transaksi, piutang, pemasukan, pengeluaran, dan utang pemasok.

## Operasional VPS

Migrasi basis data `20261130100000_financial_ai_analysis` menambah tabel hasil dan penanda baca. Ringkasan menyimpan temuan terstruktur, titik grafik, periode, model, dan waktu pembuatan. Pengembangan memakai layanan manual dan production memakai layanan dengan timer persisten.

Untuk memeriksa penjadwalan production, jalankan `systemctl list-timers --all pos-financial-analysis-weekly.timer` di VPS. Catatan `journalctl -u pos-financial-analysis-weekly.service` memuat hitungan hasil tersimpan, dilewati, dan gagal. Satu kegagalan toko tetap memungkinkan toko lain diproses.
