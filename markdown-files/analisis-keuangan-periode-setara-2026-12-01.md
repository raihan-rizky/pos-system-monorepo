# Analisis keuangan dengan periode setara

Buka **Laporan Keuangan → Laporan Lengkap** dan pilih salah satu filter cepat. Tanggal di panel analisis menunjukkan cakupan hasil yang terakhir disimpan. Laporan pada filter cepat menampilkan data sampai tanggal yang dipilih.

| Filter | Hasil otomatis | Pembanding |
| --- | --- | --- |
| **7 hari** | Senin pukul 07.00 WIB, untuk tujuh hari penuh terakhir | Tujuh hari penuh sebelumnya |
| **Bulan ini** | Setiap pukul 00.25 WIB, dari tanggal 1 sampai hari yang baru selesai | Jumlah hari yang sama sejak tanggal 1 bulan sebelumnya |

Contoh untuk 3 Desember 2026 pukul 00.25 WIB. Job bulanan membandingkan total 1–2 Desember dengan total 1–2 November. Pada tanggal 1 pukul 00.25 WIB, job menyimpan hasil akhir bulan sebelumnya. Analisis otomatis untuk bulan baru tersedia setelah tanggal 1 selesai.

Jika bulan lalu lebih pendek, total bulan berjalan tetap mencakup seluruh periode laporan. Persentase perubahan memakai hari yang tersedia di kedua bulan. Contohnya, total Desember bisa mencakup tanggal 1–31 dan persentase memakai 1–30 Desember dibanding 1–30 November. Panel menampilkan kedua rentang.

Pengguna berizin bisa memilih **Analisis AI Keseluruhan** untuk memperbarui angka berjalan. Persentase manual juga memakai hari WIB yang sudah selesai. Jika pembanding belum tersedia atau bernilai nol, baca nominal dari periode berjalan. Klik angka yang tebal untuk menelusuri sumber. Satu temuan cukup ketika data pada suatu area terbatas.

## Pengoperasian di VPS

Setelah rilis web baru aktif di `pos-vps`, pasang runner dan unit dari rilis yang sama. Profil development dapat menjalankan runner dengan argumen `dev monthly` untuk verifikasi manual.

```sh
sudo install -m 0644 scripts/deploy/weekly_financial_analysis.py /usr/local/lib/pos-deploy/
sudo install -m 0644 scripts/deploy/pos-financial-analysis-monthly.service scripts/deploy/pos-financial-analysis-monthly.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now pos-financial-analysis-monthly.timer
systemctl list-timers --all pos-financial-analysis-weekly.timer pos-financial-analysis-monthly.timer
sudo journalctl -u pos-financial-analysis-monthly.service
```

Job yang lama menjalankan mode mingguan sebagai bawaan. Penghitung log `saved`, `skipped`, dan `failed` menunjukkan hasil per toko. Jadwal bulanan dapat mengejar eksekusi terakhir apabila VPS melewatkan waktu timer. Izin baca dan pembuatan memakai RBAC Analisis AI Keuangan yang sudah dipakai kedua panel.
