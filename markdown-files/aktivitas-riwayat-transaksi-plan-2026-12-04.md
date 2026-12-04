# Aktivitas Riwayat Transaksi dan Pembaruan Langsung

**Tujuan**
Setiap aktivitas bisnis yang tertaut ke transaksi masuk ke Riwayat toko dan muncul di perangkat yang sedang membuka tab Aktivitas. Entri baru memperoleh animasi singkat sesuai jenisnya.

**Arsitektur**
Penulis mencatat aktivitas dalam transaksi PostgreSQL yang menyimpan perubahan bisnis. Notifikasi PostgreSQL setelah commit membangunkan stream Server-Sent Events per toko. Browser memuat ulang data lewat API berizin dan menyorot entri yang baru diterima.

**Spesifikasi**
[Desain Aktivitas di Riwayat Transaksi](aktivitas-riwayat-transaksi-design-2026-12-04.md).

## Penyimpanan, retensi, dan izin

- [ ] Uji penambahan dua bulan kalender WIB, batas kedaluwarsa persis, akhir bulan, tahun kabisat, serta pembersihan aktivitas saja.
- [ ] Buat model `TransactionActivity` pada `packages/db/prisma/schema.prisma` dan migrasi aditif. Simpan toko, ID transaksi historis, nomor invoice, sumber, tipe, pelaku, label, ringkasan, transisi, waktu, dan kunci pengulangan jika sumber menyediakan identitas stabil. Indeks feed, detail, dan retensi menggunakan toko dan cap waktu.
- [ ] Tambahkan metadata dan default `resource / transaction.activity / read` pada katalog RBAC. Uji Owner, penolakan default semua role lain, pemberian izin, serta perlindungan `/history`, kedua endpoint baca, dan stream. Migrasi menyisipkan default yang belum ada.
- [ ] Daftarkan job pg_cron pos-transaction-activity-retention pada database dev dan produksi di pos-vps. Jalankan fungsi purge pukul 00.10 WIB, filter pembacaan tepat pada batas kedaluwarsa, dan uji pembatasan penghapusan pada tabel aktivitas.

## Pencatatan event

- [ ] Siapkan `recordTransactionActivity(tx, input)` di `apps/web/features/transaction-activity/server/record.ts`. Uji pemetaan data pelaku, transaksi, waktu, kunci ulang, dan rollback. Tulis menggunakan klien transaksi pemanggil.
- [ ] Tambahkan event di batas perubahan POS, draft, sinkronisasi offline, persetujuan, edit dan koreksi, pembayaran, void dan pemulihan, refund dan hapus. Uji perubahan sukses, gagal, serta pengulangan.
- [ ] Teruskan jurnal yang sudah memiliki identitas bisnis dan relasi invoice untuk dokumen, pembayaran tertaut, stok, dan produksi. Uji status, operasi dari jalur alternatif, dan pengelompokan kejadian yang mempunyai efek turunan.
- [ ] Perubahan mulai tercatat saat versi baru aktif. Invoice lama memperoleh entri saat aktivitas barunya terjadi.

## API dan pembaruan langsung

- [ ] Uji `GET /api/transactions/activity` dengan `search`, `source`, `kind`, `actor`, `dateFrom`, `dateTo` dan `cursor`. Hasil berupa `{ data, nextCursor, days }`. Hari mengikuti WIB dan cursor memakai waktu serta ID.
- [ ] Uji `GET /api/transactions/[id]/activity` dengan `cursor`. Feed dan timeline menyediakan `{ id, transactionId, invoiceNumber, occurredAt, source, kind, actorName, label, summary, previousValue, nextValue }`.
- [ ] Uji `GET /api/transactions/activity/stream` dengan event `ready` dan `activity`. Perangkat lain pada toko yang sama menerima invalidasi setelah commit. Toko lain dan role tanpa izin tidak menerima event. Saat koneksi kembali, UI membaca ulang data sehingga aktivitas selama putus sambungan ikut termuat.
- [ ] Uji cleanup koneksi, backoff, dan pemulihan koneksi PostgreSQL. Gunakan satu listener database per proses web. Kirim notifikasi tanpa detail transaksi dan gunakan API baca untuk mengambil isi log.

## Antarmuka dan animasi

- [ ] Integrasikan tab ke halaman `/history` dengan pola visual mockup. Buka feed dengan `?tab=aktivitas` untuk pengguna berizin. Uji tab tersembunyi dan tampilan awal Transaksi bagi yang tidak berizin.
- [ ] Buat rel tanggal, filter, feed yang dapat dimuat bertahap, dan timeline yang bekerja pada invoice terhapus. Uji pemulihan fokus, keyboard, serta tata letak desktop dan ponsel.
- [ ] Hubungkan EventSource saat feed terbuka. Animasikan ID baru yang memang cocok dengan tampilan aktif, memakai aksen sumber dan transisi opacity/transform. Uji bahwa pemuatan awal, penggantian filter, reconnect berulang, dan reduced motion tidak memicu animasi berulang.
- [ ] Perbarui Bantuan, katalog AI Assistant, dokumentasi fitur, dan Catatan Perubahan bertanggal rilis WIB.

## Verifikasi dan publikasi

- [ ] Jalankan tes yang relevan, lint, type-check, dan GitNexus detect-changes sebelum commit. Terapkan ketentuan lifecycle server pengembangan di AGENTS.
- [ ] Ikuti skill push-all. Publikasikan commit ke dev untuk menghasilkan artefak POS CI. Verifikasi artefak di pos-vps, jalankan migrasi dev, periksa jadwal retensi, lalu aktifkan dan verifikasi deploy serta pembaruan lintas sesi. Setelah dev lulus, bawa perubahan yang sama ke tip main dan ulangi langkah untuk produksi.
