# Cutover skema Analisis AI Keuangan

Migrasi `20261130100000_financial_ai_analysis` menambah dua tabel privat untuk hasil analisis dan status baca. Release lama tetap dapat memakai tabel yang sudah ada saat migrasi berlangsung. Helper cutover memeriksa hash dari skema lama, skema kandidat, dan SQL yang ditinjau. Helper juga memeriksa riwayat Prisma dan memastikan struktur tabel lama cocok dengan fingerprint tercatat.

## Jalankan di POS VPS

1. Selesaikan **POS CI** untuk SHA tujuan. Catat SHA yang sedang aktif dari `sudo pos-release status` dan ID run serta artefak CI dari push yang sudah diperiksa. Kerjakan `dev` dulu, lalu ulangi untuk `prod` setelah dev sehat.
2. Pasang `scripts/deploy/weekly_financial_cutover.py` dan `scripts/deploy/probe-weekly-financial-cutover.cjs` ke `/usr/local/lib/pos-deploy/` sebagai `root:root` dengan mode `0644`. Helper memakai `pos_release.py` dan `probe-db.cjs` yang sudah terpasang. Di shell VPS, isi variabel dari bukti langkah sebelumnya.

```bash
sudo /usr/bin/python3 /usr/local/lib/pos-deploy/weekly_financial_cutover.py \
  preflight "$target" "$base_sha" "$sha" "$run_id" "$artifact_id"
```

3. Pastikan hasil menunjukkan `phase=ready` dan migrasi yang dimaksud. Konfirmasi cadangan database terbaru. Jalankan pada waktu beban rendah karena pembuatan foreign key dapat menunggu penulis tabel terkait.

```bash
sudo /usr/bin/python3 /usr/local/lib/pos-deploy/weekly_financial_cutover.py \
  apply "$target" "$base_sha" "$sha" "$run_id" "$artifact_id"
```

4. Helper memakai lock deployment yang sudah ada, memeriksa profil database target, menerapkan `pnpm db:migrate:dev` atau `pnpm db:migrate:prod`, lalu menjalankan canary dan promosi standar setelah struktur baru lulus pemeriksaan. Periksa SHA aktif, kesehatan web dan worker, serta jalur ringkasan mingguan sebelum melanjutkan.

## Pulihkan operasi yang terputus

Jalankan `recover` dengan argumen yang sama bila rilis terputus saat pergantian layanan. Helper memakai jurnal target yang sudah tercatat dan memverifikasi struktur database sebelum mengembalikan layanan lama. Jalankan kembali `apply` dengan identitas kandidat yang sama setelah memperbaiki penyebabnya. Bila riwayat migrasi menunjukkan percobaan yang belum selesai, tinjau riwayat Prisma dan isi database sebelum mengulang.

Penjaga deployment standar akan menahan promosi pada perubahan fingerprint atau hash skema. Catatan rilis lama tetap menyimpan fingerprint aslinya. Rollback standar baru dapat memilih rilis lain setelah tersedia rilis sehat dengan fingerprint yang sama.
