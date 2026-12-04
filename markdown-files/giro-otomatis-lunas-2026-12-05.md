# Giro otomatis lunas

Giro Pembelian dengan riwayat terverifikasi dan Giro dari Belanja Terdahulu dilunasi di catatan aplikasi saat mencapai tanggal jatuh tempo dalam WIB. Pembayaran yang sudah tercatat mengurangi sisa yang dilunasi. Pada pembelian dengan beberapa Giro, setiap termin mengikuti tanggalnya sendiri.

Tanggal yang diubah sebelum pelunasan menjadi tanggal yang dipakai otomatis. Contoh: Giro 7 Desember yang dipindah ke 9 Januari tetap terbuka pada Desember. Laporan Januari mencatat pelunasan pada 9 Januari. Untuk jadwal yang sudah dilunasi, periksa riwayat dan gunakan koreksi pembayaran yang sesuai.

Pembayaran yang sudah dicatat untuk tanggal mendatang tetap mengikuti tanggalnya. Pelunasan otomatis hanya mencatat sisa yang belum tercakup. Catatan otomatis tidak dapat dipakai sebagai bukti pengembalian dana atau kredit pemasok.

Timer VPS berjalan setiap hari pukul 00.05 WIB. Panel Giro dan laporan bulanan juga menyelesaikan Giro yang terlewat. Proses berulang memakai kunci pembayaran yang sama. Jadwal pembelian dan catatan pengeluaran tetap memakai alur laporan yang ada. Pelunasan aplikasi tidak mengirim instruksi pembayaran ke bank.

## Operasional

Pasang `giro_due_reconciliation.py` di `/usr/local/lib/pos-deploy/` dan unit `pos-giro-reconciliation@.service` serta `pos-giro-reconciliation@.timer` di `/etc/systemd/system/`. Jalankan `systemctl daemon-reload` dan aktifkan instance timer `@dev` atau `@prod` setelah rilis aktif di lingkungan tersebut. Periksa hasil layanan dan jadwal berikutnya dengan `systemctl show` dan `systemctl list-timers`. Pelunasan menggunakan tabel pembayaran yang sudah tersedia tanpa migrasi baru.
