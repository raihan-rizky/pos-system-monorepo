# Status Tempo pada nota

Tanggal: 2026-12-01

## Temuan

Nota reguler menentukan tulisan status dari status siklus transaksi. Transaksi Tempo dapat berstatus `COMPLETED` meskipun nilai `amountPaid` masih di bawah `total`, sehingga preview nota menampilkan `LUNAS` walaupun masih ada piutang. Jalur PDF sudah menghitung sisa tagihan Tempo dengan benar.

Pada nota percetakan, dokumen cetaknya tidak menampilkan watermark pembayaran `LUNAS`. Namun, tabel tinjauan koreksi nota percetakan memakai status transaksi saja dan juga dapat menyebut transaksi Tempo bersaldo sebagai `Lunas`.

## Perbaikan

Preview nota reguler kini menampilkan `BELUM LUNAS` jika metode pembayaran adalah Tempo, status transaksi masih aktif (`COMPLETED` atau `DP`), dan total tagihan melebihi jumlah yang telah dibayar. Tempo yang sudah terbayar penuh tetap menampilkan `LUNAS`.

Tabel tinjauan koreksi nota percetakan kini membaca sisa piutang. Label berubah menjadi `Belum lunas` saat status transaksi `COMPLETED` masih memiliki saldo, dan peringatan bahwa piutang muncul kembali hanya ditampilkan jika transaksi sebelumnya memang sudah lunas.

## Verifikasi

- Tes preview nota reguler gagal sebelum perbaikan: Tempo dengan sisa tagihan tampil sebagai `LUNAS`.
- Enam suite terkait preview nota reguler, PDF, watermark nota percetakan, dan tinjauan koreksi lulus: 164 tes.
- `pnpm --filter @pos/web type-check` lulus.
- `git diff --check` lulus.
- Tidak ada perubahan skema atau migrasi database.
