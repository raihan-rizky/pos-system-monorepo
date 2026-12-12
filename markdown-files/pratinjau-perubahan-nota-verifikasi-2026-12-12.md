# Verifikasi pratinjau perubahan nota — 2026-12-12

## Status

Implementasi UI, integrasi, Bantuan, dan migrasi sudah diperiksa secara terfokus. Schema DEV telah dimigrasi; PRODUKSI belum. Push, CI, deployment, dan backfill masih berjalan sebagai tahap rilis. Hasil terbaru ada pada bagian Pembaruan verifikasi. Mode antislop During dipilih pengguna (jawaban 1).

## Perubahan

- Preview struk memakai snapshot revisi, bukan transaksi saat ini. Tampilan mempertahankan faktur Teladan dan template percetakan.
- Sebelum/Sesudah, pilihan revisi, penanda bernomor, total turunan, klik rincian menuju field, zoom dan sesuaikan lebar.
- Owner dapat menyaring Perubahan nota per bagian dan membuka revisi yang tepat dari timeline, halaman perubahan, serta modal struk reguler/percetakan.
- Riwayat dimuat ketika diminta, dibatalkan ketika konteks berubah, tanpa menyimpan salinan audit di cache bersama. Dialog induk disembunyikan selama pratinjau.
- URL Aktivitas menyimpan filter dan pilihan transaksi. Return path dibatasi ke /history?tab=aktivitas. ID revisi hilang tidak diganti otomatis.
- Bantuan, workflow FAQ 50/61, dan catatan rilis ditambahkan. Gambar catatan rilis berasal dari renderer nyata dengan data contoh.

## Catatan checkpoint awal

- Task 3: 22 tes komponen lulus. Browser 1440/390px lulus versi/revisi, penanda, fokus field, zoom, lampiran percetakan, ID hilang, Escape/fokus kembali, tanpa request transaksi.
- Task 4: tes entry 13 lulus; loader dan return halaman 7 lulus; browser URL filter 1 lulus.
- Regresi UI: 28 assertion tes lulus tetapi teardown Chromium melewati batas 10 detik saat memori host tertekan; batas teardown dinaikkan menjadi 60 detik. Belum boleh disebut suite lulus sampai run baru selesai.
- TypeScript seluruh web sempat dibatalkan saat memori fisik bebas tinggal 0,4 GiB. Run terbaru masih dipantau; tidak ada klaim lulus.
- Harness integrasi diperbaiki untuk public font assets, process.env yang biasanya diinjeksi Next, dan locator role=status yang juga mencocokkan output skala.

## Antislop Delivery Gate pada checkpoint awal

Tabel ini mempertahankan catatan sebelum verifikasi selesai. Hasil per aturan yang terbaru ada di [antislop-perubahan-nota-2026-12-12.md](antislop-perubahan-nota-2026-12-12.md).

| Pemeriksaan | Hasil | Bukti / tindak lanjut |
| --- | --- | --- |
| Identitas produk dan hierarki | PASS | Faktur putih, logo Teladan, garis merah, kontrol biru; screenshot desktop ditinjau |
| Data contoh yang jujur | PASS | Pelanggan contoh / TOKO CONTOH, tidak memakai data pelanggan produksi |
| Responsive preview | PASS | Chromium 1440 dan 390px, tidak ada overflow horizontal dialog atau halaman |
| Interaksi preview | PASS | Revisi, Sebelum/Sesudah, penanda, klik field, zoom, fit |
| Keyboard/fokus preview | PASS | Modal containment, Escape, fokus trigger kembali, fokus field sesuai ringkasan |
| Target sentuh | PASS | Kontrol baru minimal 44px; field kertas bukan kontrol utama |
| Gerak dan preferensi pengguna | PASS | Tidak ada animasi baru; reduced-motion diterapkan |
| Warna tidak menjadi satu-satunya petunjuk | PASS | Penanda bernomor, label sebelum/sesudah, garis putus-putus total turunan |
| Kontras | PENDING | Ukur kombinasi warna kontrol dan penanda, dokumentasikan rasio |
| Empty/error/permission/loading | PENDING | Model dan static tests lulus; browser integrasi end-to-end masih berjalan |
| Pergantian akun/toko | PENDING | Verifikasi pembersihan data dan pemuatan tertunda di browser |
| Cetak yang sudah ada | PENDING | Verifikasi jalur simpan pajak dan export PDF dari modal asal |
| Seluruh filter/kembali/refresh | PENDING | URL filter lulus; restorasi pilihan dan pagination perlu run tambahan |
| Type/lint/regresi penuh | PENDING | Tidak menggunakan pnpm build atau Turbo type-check dengan dependency build |
| Deployment | PENDING | CI exact-SHA, migrasi, backfill, schema checksum, Coolify belum diverifikasi |

## Batasan lingkungan

Headroom MCP tidak tersedia. Output diperiksa dalam potongan terbatas dan log lokal. GitNexus CLI dipakai; indeks empat commit tertinggal dan FTS tidak tersedia. Tidak ada alat subagent/reviewer terpapar, sehingga review terpisah dilakukan sendiri. Database lokal/produksi belum terhubung; hanya .env.example ditemukan di checkout asal. Jangan melewati guard database deployment.

## Pembaruan verifikasi 14.43 WIB

- Perubahan nota terhubung ke preview snapshot, filter bagian, dan halaman revisi yang tepat. Tes browser desktop/mobile dari Task 3/4 lulus, termasuk 12 tes Aktivitas dan dua ukuran layar modal.
- Ringkasan Total naik/turun/tetap diperbaiki dengan RED 2 kegagalan lalu GREEN 9 tes. Pemeriksaan browser tambahan untuk teks ini sedang diselesaikan; run sebelumnya timeout saat menyiapkan bundel, sebelum tes dijalankan.
- Regresi kontrak visual Bantuan diperbaiki dengan test yang gagal lebih dulu. Tes akhir Bantuan, panduan preview, dan changelog: 60 lulus (help-final-smoke.log). Screenshot panduan memakai data contoh, 1380 x 868px.
- PostgreSQL nyata sementara: tiga tes audit/backfill lulus setelah menemukan dan memperbaiki CHECK source yang belum menerima receipt_change. Dua tes aktivitas lama juga lulus (postgres-activity-final.log). Migrasi sekarang atomik, mempertahankan baris lama, menerima jenis baru, dan tetap membatasi sumber lain.
- TypeScript scoped terbaru lulus (final-types.log, exit 0), mencakup semua file TS/TSX yang berubah dan dependensinya. ESLint 0 error; satu directive yang tidak diperlukan sudah dihapus. Full-web TypeScript belum diklaim lulus.
- Run pnpm test menyeluruh dihentikan karena obsolete setelah perbaikan Bantuan dan banyak timeout lokal; belum ada klaim full-suite lulus. CI exact-SHA masih wajib sebelum promosi produksi.
- Antislop Delivery Gate lengkap ada di antislop-perubahan-nota-2026-12-12.md; pengukuran kontras minimum 5,82:1.
- Review terpisah seluruh branch menemukan tiga kekurangan yang sudah diperbaiki: ringkasan selisih total, kontrak visual Bantuan, dan constraint PostgreSQL. Tool subagent tidak tersedia; review dilakukan sendiri, bukan dianggap review independen.
- GitNexus compare terhadap origin/main: 51 file/102 simbol, risiko low, 0 proses terindeks. Indeks tertinggal empat commit; file baru diperiksa manual. Headroom MCP tetap tidak tersedia.
- SSH pos-vps-new sudah terhubung. Migrasi DEV sudah diterapkan dan diverifikasi: empat kolom, constraint diperluas, satu catatan migrasi. Backup schema /var/backups/pos-receipt-preview-20261212/dev-activity-schema.sql. Checksum schema CI dev diperbarui ke f520489eb6c4eccb96a991a69e0245f576a4a6335a1e9ca95f66eff997af55f8.
- Database PRODUKSI belum dimigrasi; backfill belum dijalankan pada kedua lingkungan; kode belum dipush. Backfill menunggu aplikasi baru agar UI lama tidak menerima jenis aktivitas yang belum dikenalnya.
- Remote dev saat fetch terakhir: 0461c8d53ecbb0d28651bf51ba0ab940ba062935; main tetap 1f6736b737075be91e41bf8a39b793de55949892. Integrasi harus mempertahankan perubahan cleanup terbaru di dev.
