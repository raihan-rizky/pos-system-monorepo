# Riwayat dan percobaan ulang analisis bulanan

Buka **Laporan Keuangan → Laporan Lengkap → Bulan ini** atau buka analisis bulanan di **Pak Teladan**. Panel menampilkan satu hasil tersimpan, dimulai dari yang terbaru. Gunakan **Lebih lama** dan **Lebih baru** untuk membuka hasil lain termasuk lintas bulan. Periode, waktu simpan, dan sumber angka mengikuti hasil yang dibuka.

Kartu **Pelanggan** menampilkan jumlah pelanggan terdaftar yang memiliki nota sah dan persentase pelanggan yang memiliki sedikitnya dua nota sah pada periode tersebut. Klik angka untuk melihat sumber. Setiap hasil menampilkan kartu dan angka yang tersimpan saat hasil dibuat.

Angka yang sudah terverifikasi langsung disimpan jika ringkasan AI gagal. Job retry mengambil hasil yang masih terbaru, paling cepat lima menit setelah kegagalan, dan mencoba sekali dengan model yang sama. Ringkasan yang berhasil dilengkapi pada revisi yang sama beserta posisi riwayat dan sumber aslinya. Jika percobaan gagal lagi, panel menampilkan **Ringkasan AI belum tersedia**. Pengguna berizin dapat memilih **Analisis AI Keseluruhan** untuk membuat hasil baru.

## Pengoperasian di VPS

Sesudah rilis web yang mendukung perintah ini aktif, pasang runner dan unit dari rilis tersebut. Timer analisis bulanan harian tetap memakai jadwal 00.25 WIB. Timer retry memeriksa hasil yang jatuh tempo setiap menit.

```sh
sudo install -m 0644 scripts/deploy/weekly_financial_analysis.py /usr/local/lib/pos-deploy/
sudo install -m 0644 scripts/deploy/pos-financial-analysis-monthly-retry.service scripts/deploy/pos-financial-analysis-monthly-retry.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now pos-financial-analysis-monthly-retry.timer
systemctl list-timers --all pos-financial-analysis-monthly-retry.timer
sudo journalctl -u pos-financial-analysis-monthly-retry.service
```
