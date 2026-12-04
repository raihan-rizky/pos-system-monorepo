# Aktivitas di Riwayat Transaksi

Buka **Operasi → Riwayat → Aktivitas** atau langsung ke [tab Aktivitas](/history?tab=aktivitas). Daftar menampilkan perubahan yang tercatat di toko aktif, termasuk transaksi, pembayaran, nota, Surat Jalan, serta aktivitas stok dan produksi yang tertaut ke invoice.

## Cara menggunakan

1. Pilih **Aktivitas** di samping tab **Transaksi**.
2. Cari nomor invoice atau saring menurut jenis aktivitas, pelaku, dan rentang tanggal WIB. Pilih satu tanggal pada deret tanggal untuk menyaring dengan cepat.
3. Pilih entri untuk membuka **Timeline invoice**. Timeline menampilkan aktivitas invoice yang masih berlaku, termasuk entri di luar filter daftar. Gunakan **Hanya invoice ini** untuk menerapkan nomor invoice sebagai pencarian, atau **Tutup timeline** untuk kembali ke daftar.

Waktu kejadian mengikuti WIB. Entri menunjukkan jenis, sumber, pelaku, dan ringkasan perubahan. Proses otomatis yang tidak memiliki pelaku terverifikasi ditampilkan sebagai **Sistem**. Aktivitas yang tercatat setelah rilis juga dapat muncul untuk invoice lama.

## Akses dan pembaruan

Owner memiliki akses bawaan. Di **Pengaturan → RBAC**, Owner dapat memberi role lain akses halaman **Riwayat** dan izin **Lihat aktivitas transaksi**. Tab Aktivitas hanya muncul saat kedua izin tersedia. Akses ke daftar, timeline, dan koneksi pembaruan selalu diperiksa dari sesi dan toko aktif.

Daftar dan timeline diperbarui otomatis. Status **Menyambungkan kembali** muncul saat koneksi langsung terputus. Aplikasi mencoba menyambung kembali dan memuat aktivitas terbaru. Jika daftar gagal dimuat, gunakan **Coba lagi**. Entri baru diberi animasi singkat dengan warna sumber aktivitas. Pengaturan Kurangi Gerakan di perangkat menonaktifkan animasi tersebut.

## Penyimpanan dan retensi

Pencatatan dimulai saat fitur dirilis. Aktivitas terlihat selama dua bulan kalender WIB sejak dicatat. Jika bulan tujuan lebih pendek, kedaluwarsa jatuh pada hari terakhir bulan tersebut di jam yang sama. Misalnya aktivitas 31 Juli pukul 10.00 WIB berakhir pada 30 September pukul 10.00 WIB.

Migrasi Prisma `20261204010000_transaction_activity` menyediakan tabel aktivitas dan setelan awal izin. Permintaan daftar dan timeline mengecualikan entri tepat pada waktu kedaluwarsa. Job pg_cron `pos-transaction-activity-retention` pada database dev dan produksi di `pos-vps` membersihkan entri kedaluwarsa setiap pukul 00.10 WIB. Job memanggil `public.pos_purge_transaction_activities()` dan hanya menghapus baris aktivitas. Jurnal sumber mengikuti kebijakan fitur asalnya.

## Penerapan

Rilis memakai artefak POS CI dari commit yang dipublikasikan pada branch tujuan. Alat cutover memeriksa hash schema dan file SQL yang ditinjau, riwayat Prisma, target database, hak akses, dan jadwal. Setelah migrasi dijalankan memakai profil dev atau produksi, operator memeriksa kesiapan versi lama pada skema tambahan, mengonfirmasi jadwal retensi, lalu mengaktifkan artefak setelah canary lulus. Rilis dev diverifikasi sebelum proses produksi dimulai.
